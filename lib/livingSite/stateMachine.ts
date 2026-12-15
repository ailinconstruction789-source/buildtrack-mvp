import {
  SiteCharacter,
  BusinessState,
  SimulationActivity,
  NavPoint,
  HousePlot,
  SiteEnvironment,
  GridCellInfo
} from './types';
import { NavigationGrid } from './navigation';
import { resolveWorkActivityForTask, computePlotStandingSlot } from './eventModel';

interface WorkerRoutineState {
  elapsedSec: number;
  nextMoveSec: number;
  spotIndex: number;
  patrolIndex: number;
  isFetchingMaterial: boolean;
  homePlotId?: string;
}

interface ActiveHuddleRecord {
  partnerId: string;
  remainingSec: number;
  thoughtText: string;
  restoreRotationY: number;
}

const HUDDLE_LINES_BY_ROLE: Record<string, string[]> = {
  qc: ['เช็กจุดนี้เรียบร้อยครับ', 'เก็บมุมนี้เพิ่มนิดนะ'],
  engineer: ['ระดับตรงแบบเป๊ะเลย', 'จุดนี้ตรวจผ่านครับ'],
  foreman: ['รับทราบ เดี๋ยวคุมต่อให้', 'จุดนี้พร้อมตรวจแล้ว'],
  default: ['กำลังเก็บงานให้ครับ', 'เรียบร้อยแล้วครับพี่']
};

function hashSeed(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 33 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/**
 * Merges incoming `world.characters` with the currently simulated live characters so
 * routine React re-renders (e.g. thought bubble updates, UI clicks, filter changes)
 * NEVER reset or teleport walking characters back to their initial spawn coordinates.
 *
 * Resets position only when a character is newly added, pinned to a prototype anchor,
 * or its underlying source event / business state changed (e.g. Replay time scrubbing or project switch).
 */
export function mergeLiveCharactersWithWorld(
  prevLive: SiteCharacter[],
  nextWorld: SiteCharacter[]
): SiteCharacter[] {
  if (!prevLive || prevLive.length === 0) {
    return nextWorld.map(c => ({ ...c, path: [...(c.path || [])] }));
  }

  const prevById = new Map<string, SiteCharacter>();
  for (const c of prevLive) {
    prevById.set(c.id, c);
  }

  return nextWorld.map(incoming => {
    const existing = prevById.get(incoming.id);
    if (!existing) {
      return { ...incoming, path: [...(incoming.path || [])] };
    }

    // If pinned to prototype anchor or underlying real event / business state changed, accept fresh coordinates
    const sameEvent = (existing.sourceEventId || '') === (incoming.sourceEventId || '');
    const sameBusiness = existing.businessState === incoming.businessState;
    if (incoming.isPinnedToPrototypeAnchor || !sameEvent || !sameBusiness) {
      return { ...incoming, path: [...(incoming.path || [])] };
    }

    return {
      ...incoming,
      x: Number.isFinite(existing.x) ? existing.x : incoming.x,
      y: Number.isFinite(existing.y) ? existing.y : incoming.y,
      z: Number.isFinite(existing.z) ? existing.z : incoming.z,
      rotationY: Number.isFinite(existing.rotationY) ? existing.rotationY : incoming.rotationY,
      path: existing.path ? [...existing.path] : [],
      pathIndex: existing.pathIndex || 0,
      simActivity: existing.simActivity,
      currentPlotId: existing.currentPlotId ?? incoming.currentPlotId,
      targetPlotId: existing.targetPlotId ?? incoming.targetPlotId,
      targetPos: existing.targetPos ?? incoming.targetPos,
      speechText: existing.speechText || incoming.speechText,
      isSocialHuddle: existing.isSocialHuddle,
      huddlePartnerId: existing.huddlePartnerId,
      huddleThoughtText: existing.huddleThoughtText
    };
  });
}

/**
 * State Machine and Simulation Engine.
 * Governs character behaviors, path progression, perimeter work routines,
 * supervisor road patrols, business transitions, and realistic speech/action messages.
 */
export class SimulationStateMachine {
  private navGrid: NavigationGrid;
  private environment: SiteEnvironment;
  private houses: HousePlot[];
  private routines: Map<string, WorkerRoutineState> = new Map();
  private activeHuddles: Map<string, ActiveHuddleRecord> = new Map();
  private huddleCooldowns: Map<string, number> = new Map();

  constructor(navGrid: NavigationGrid, environment: SiteEnvironment, houses: HousePlot[]) {
    this.navGrid = navGrid;
    this.environment = environment;
    this.houses = houses;
  }

  public updateWorld(houses: HousePlot[], environment: SiteEnvironment) {
    this.houses = houses;
    this.environment = environment;
  }

  private getOrInitRoutine(char: SiteCharacter): WorkerRoutineState {
    let state = this.routines.get(char.id);
    if (!state) {
      const seed = hashSeed(char.id);
      // Stagger initial move times (2.5s - 7.5s) so workers don't all start walking at the same second
      const initialWait = 2.5 + (seed % 50) * 0.1;
      state = {
        elapsedSec: 0,
        nextMoveSec: initialWait,
        spotIndex: seed % 4,
        patrolIndex: seed % Math.max(1, this.houses.length),
        isFetchingMaterial: false,
        homePlotId: char.currentPlotId || char.targetPlotId
      };
      this.routines.set(char.id, state);
    } else if (!state.homePlotId && (char.currentPlotId || char.targetPlotId)) {
      state.homePlotId = char.currentPlotId || char.targetPlotId;
    }
    return state;
  }

  /**
   * Picks a walkable front standing slot spaced deterministically by character ID
   * so multiple inspectors/workers arriving at the same plot stand side-by-side.
   */
  public pickStandingSlotForPlot(house: HousePlot, charId: string): NavPoint | undefined {
    const preferred = hashSeed(charId) % 3;
    const candidateSlots = [preferred, (preferred + 1) % 3, (preferred + 2) % 3, 3, 4];
    for (const slotIdx of candidateSlots) {
      const slot = computePlotStandingSlot(house, slotIdx);
      if (this.navGrid.isWorldWalkable(slot.x, slot.z)) {
        return slot;
      }
    }
    if (this.navGrid.isWorldWalkable(house.entrancePos.x, house.entrancePos.z)) {
      return house.entrancePos;
    }
    return this.getPerimeterWorkSpots(house)[0];
  }

  /**
   * Computes 4 clean exterior perimeter work spots around an active house (front, east, west, back-side)
   * safely outside the building slab so workers walk around the walls without clipping inside.
   */
  public getPerimeterWorkSpots(house: HousePlot): NavPoint[] {
    const cx = house.buildingWorldX ?? (house.worldX + (house.placementOffset?.x || 0));
    const cz = house.buildingWorldZ ?? (house.worldZ + (house.placementOffset?.z || 0));
    const halfW = (house.buildingWidth || house.width * 0.72) / 2;
    const halfD = (house.buildingDepth || house.depth * 0.72) / 2;
    const margin = 0.75;

    const candidates: NavPoint[] = [
      { x: cx, z: cz + halfD + margin },               // South front wall
      { x: cx + halfW + margin, z: cz + 0.3 },         // East side wall
      { x: cx - halfW - margin, z: cz + 0.3 },         // West side wall
      { x: cx + halfW * 0.45, z: cz + halfD + margin } // Front-right work corner
    ];

    // Prefer explicit workSpots if provided, merged with perimeter points,
    // strictly keeping only walkable in-project coordinates (never stepping onto off-project unassigned land)
    const combined: NavPoint[] = [];
    for (const sp of [...(house.workSpots || []), house.entrancePos, ...candidates]) {
      if (!sp || !this.navGrid.isWorldWalkable(sp.x, sp.z)) continue;
      const tooClose = combined.some(p => Math.hypot(p.x - sp.x, p.z - sp.z) < 1.1);
      if (!tooClose) {
        combined.push(sp);
      }
      if (combined.length >= 4) break;
    }
    return combined;
  }

  /**
   * Returns active construction plots eligible for supervisor/QC road patrol.
   */
  private getActivePatrolPlots(): HousePlot[] {
    return this.houses.filter(
      h =>
        (h.overallProgress > 0 && h.overallProgress < 100 && h.currentStage !== 'completed') ||
        h.hasPendingInspection ||
        h.defectCount > 0
    );
  }

  /**
   * Computes heading angle facing directly toward the target house center.
   */
  private faceHouseCenter(char: SiteCharacter, house: HousePlot | undefined): void {
    if (!house) return;
    const cx = house.buildingWorldX ?? (house.worldX + (house.placementOffset?.x || 0));
    const cz = house.buildingWorldZ ?? (house.worldZ + (house.placementOffset?.z || 0));
    const dx = cx - char.x;
    const dz = cz - char.z;
    if (Math.hypot(dx, dz) > 0.1) {
      char.rotationY = Math.atan2(dx, dz);
    }
  }

  /**
   * Update character simulation for a frame tick (dt in seconds).
   */
  public updateCharacter(
    char: SiteCharacter,
    dt: number,
    onSpeechChange?: (text: string) => void,
    allCharacters?: SiteCharacter[]
  ): SiteCharacter {
    const updated = { ...char };

    // 0. If character is pinned to a plot's prototype foreman_anchor, keep them stationed
    // at that house instance's world foreman_anchor facing entrance_anchor.
    if (updated.isPinnedToPrototypeAnchor && updated.prototypeAnchorPlotId) {
      const anchoredHouse = this.houses.find(h => h.id === updated.prototypeAnchorPlotId);
      if (anchoredHouse?.prototypeWorldAnchors) {
        updated.x = anchoredHouse.prototypeWorldAnchors.foremanWorld.x;
        updated.y = 0;
        updated.z = anchoredHouse.prototypeWorldAnchors.foremanWorld.z;
        updated.rotationY = anchoredHouse.prototypeWorldAnchors.foremanFacingRotationRad;
        updated.path = [];
        updated.pathIndex = 0;
        updated.simActivity = 'working_inspect';
      }
      return updated;
    }

    // 1. If character has a path and is walking, move them along waypoints
    if (updated.path && updated.path.length > 0 && updated.pathIndex < updated.path.length) {
      const targetWaypoint = updated.path[updated.pathIndex];
      const dx = targetWaypoint.x - updated.x;
      const dz = targetWaypoint.z - updated.z;
      const dist = Math.hypot(dx, dz);

      // Facing direction
      if (dist > 0.05) {
        updated.rotationY = Math.atan2(dx, dz);
      }

      const moveStep = updated.speed * dt;

      if (dist <= moveStep) {
        // Reached current waypoint
        updated.x = targetWaypoint.x;
        updated.z = targetWaypoint.z;
        updated.pathIndex++;

        // If completed all waypoints
        if (updated.pathIndex >= updated.path.length) {
          updated.path = [];
          updated.pathIndex = 0;
          this.onArrivedAtDestination(updated);
        }
      } else {
        // Step forward along path
        updated.x += (dx / dist) * moveStep;
        updated.z += (dz / dist) * moveStep;
        updated.simActivity = 'walking';
      }
      return updated;
    }

    // 2. Stationary Activity behaviors
    this.updateStationaryActivity(updated, dt, allCharacters);

    return updated;
  }

  /**
   * Called when character reaches final waypoint of their current route.
   */
  private onArrivedAtDestination(char: SiteCharacter) {
    const routine = this.getOrInitRoutine(char);

    if (char.targetPlotId) {
      char.currentPlotId = char.targetPlotId;
    }

    const arrivedHouse = this.houses.find(
      h => h.id === char.currentPlotId || h.id === char.targetPlotId
    );

    if (routine.isFetchingMaterial) {
      // Arrived at material yard: briefly pick up materials, then return to home plot
      char.simActivity = 'waiting_material';
      char.speechText = 'หยิบวัสดุ/อุปกรณ์เตรียมกลับไปทำงานที่แปลง';
      routine.elapsedSec = 0;
      routine.nextMoveSec = 2.6;
      return;
    }

    // Orient toward the building wall when arriving at an active plot
    if (arrivedHouse && (char.businessState === 'in_progress' || char.businessState === 'inspecting' || char.businessState === 'waiting_inspection')) {
      this.faceHouseCenter(char, arrivedHouse);
    }

    switch (char.businessState) {
      case 'in_progress': {
        const resolved = resolveWorkActivityForTask(char.role, char.taskName, char.actionDetail);
        char.simActivity = resolved;
        switch (resolved) {
          case 'working_inspect':
            char.speechText = arrivedHouse ? `ตรวจความเรียบร้อยแปลง ${arrivedHouse.plotName}` : 'ตรวจสอบความเรียบร้อยหน้างาน';
            break;
          case 'working_paint':
            char.speechText = 'กำลังทาสีและเก็บงานสถาปัตย์';
            break;
          case 'working_mep':
            char.speechText = 'กำลังเดินท่อและติดตั้งระบบไฟฟ้า/ประปา';
            break;
          case 'working_steel':
            char.speechText = 'กำลังผูกเหล็กและเชื่อมโครงเหล็ก';
            break;
          case 'working_hammer':
            char.speechText = 'กำลังประกอบแบบหล่อและโครงสร้าง';
            break;
          default:
            char.speechText = 'กำลังก่ออิฐและฉาบปูนผนัง';
            break;
        }
        break;
      }

      case 'resting':
        char.simActivity = 'resting';
        char.speechText = 'พักดื่มน้ำและคลายร้อน';
        break;

      case 'waiting_material':
        char.simActivity = 'waiting_material';
        char.speechText = 'รอรถขนส่งวัสดุและตรวจสต็อก';
        break;

      case 'waiting_inspection':
      case 'inspecting':
        char.simActivity = 'working_inspect';
        char.speechText = arrivedHouse
          ? `ถือแบบแปลนตรวจเช็กแปลง ${arrivedHouse.plotName}`
          : 'ถือแบบแปลนตรวจเช็กความถูกต้อง';
        break;

      case 'blocked':
        char.simActivity = 'blocked_warning';
        char.speechText = 'ติดปัญหาหน้างาน รอหัวหน้าสั่งการ';
        break;

      default:
        char.simActivity = 'idle';
        char.speechText = 'พร้อมปฏิบัติหน้าที่';
        break;
    }

    // Schedule next natural routine movement
    routine.elapsedSec = 0;
    const jitter = (hashSeed(`${char.id}_${routine.spotIndex}_${routine.patrolIndex}`) % 35) * 0.1;
    routine.nextMoveSec = 5.5 + jitter;
  }

  /**
   * Handle stationary micro-actions, perimeter work spot rotation, and supervisor road patrols.
   */
  private updateStationaryActivity(char: SiteCharacter, dt: number, allCharacters?: SiteCharacter[]) {
    // If business state changed externally while idle, trigger routing
    if (char.businessState === 'resting' && char.simActivity !== 'resting') {
      this.routeToRestArea(char);
      return;
    } else if (char.businessState === 'waiting_material' && char.simActivity !== 'waiting_material') {
      this.routeToStorageArea(char);
      return;
    } else if (char.businessState === 'in_progress' && char.simActivity === 'resting') {
      if (char.targetPlotId) {
        this.routeToHouse(char, char.targetPlotId);
      }
      return;
    }

    // Autonomous lively routines apply ONLY to active on-site workers & inspectors
    if (
      char.businessState !== 'in_progress' &&
      char.businessState !== 'inspecting' &&
      char.businessState !== 'waiting_inspection'
    ) {
      return;
    }

    // Pause autonomous relocation while character is actively chatting in a social huddle
    if (this.activeHuddles.has(char.id)) {
      return;
    }

    const routine = this.getOrInitRoutine(char);
    routine.elapsedSec += dt;
    if (routine.elapsedSec < routine.nextMoveSec) {
      return;
    }
    routine.elapsedSec = 0;

    // 1. Supervisor / QC / Engineer Road Patrol across active plots
    const isSupervisor =
      char.role === 'foreman' || char.role === 'qc' || char.role === 'engineer';

    if (isSupervisor) {
      const patrolPlots = this.getActivePatrolPlots();
      if (patrolPlots.length > 0) {
        // Avoid walking toward a plot already claimed/targeted by another moving supervisor
        const claimedPlots = new Set<string>();
        if (allCharacters) {
          for (const other of allCharacters) {
            if (other.id === char.id) continue;
            if (other.targetPlotId) claimedPlots.add(other.targetPlotId);
            else if (other.currentPlotId) claimedPlots.add(other.currentPlotId);
          }
        }

        // First pass prefers unclaimed plots; second pass falls back to any other active plot
        for (let pass = 0; pass < 2; pass++) {
          for (let attempt = 0; attempt < patrolPlots.length; attempt++) {
            routine.patrolIndex = (routine.patrolIndex + 1) % patrolPlots.length;
            const nextPlot = patrolPlots[routine.patrolIndex];
            if (nextPlot.id === char.currentPlotId && patrolPlots.length > 1) {
              continue;
            }
            if (pass === 0 && claimedPlots.has(nextPlot.id) && patrolPlots.length > 1) {
              continue;
            }

            // Prefer a role/actor-spaced road-facing standing slot so multiple inspectors never stack on one spot
            const targetSpot = this.pickStandingSlotForPlot(nextPlot, char.id);
            if (!targetSpot) continue;

            const path = this.navGrid.findPath({ x: char.x, z: char.z }, targetSpot);
            if (path.length > 0) {
              char.path = path;
              char.pathIndex = 0;
              char.targetPlotId = nextPlot.id;
              char.simActivity = 'walking';
              char.speechText = `กำลังเดินตรวจงานแปลง ${nextPlot.plotName}`;
              routine.nextMoveSec = 6.5 + (hashSeed(`${char.id}_${routine.patrolIndex}`) % 30) * 0.1;
              return;
            }
          }
        }
      }
      routine.nextMoveSec = 6.0;
      return;
    }

    // 2. Trade Worker Micro-Routine around their assigned active house (+ occasional material pickup)
    const homePlotId = routine.homePlotId || char.currentPlotId || char.targetPlotId;
    const homeHouse = this.houses.find(h => h.id === homePlotId || h.plotName === homePlotId);
    if (!homeHouse || homeHouse.currentStage === 'completed' || homeHouse.overallProgress >= 100) {
      routine.nextMoveSec = 8.0;
      return;
    }

    // If worker just finished grabbing materials at storage yard, return to their home house
    if (routine.isFetchingMaterial) {
      routine.isFetchingMaterial = false;
      const spots = this.getPerimeterWorkSpots(homeHouse);
      const returnSpot = spots[routine.spotIndex % spots.length] || homeHouse.entrancePos;
      const path = this.navGrid.findPath({ x: char.x, z: char.z }, returnSpot);
      if (path.length > 0) {
        char.path = path;
        char.pathIndex = 0;
        char.targetPlotId = homeHouse.id;
        char.simActivity = 'walking';
        char.speechText = `นำวัสดุกลับไปทำงานแปลง ${homeHouse.plotName}`;
        return;
      }
    }

    routine.spotIndex++;

    // Every 4th cycle in demo mode (when storage yard exists), take a realistic trip to grab materials
    const canFetchMaterials =
      Boolean(this.environment.demoDecorationsEnabled) &&
      Boolean(this.environment.storageArea) &&
      this.environment.storageArea.width > 0 &&
      routine.spotIndex % 4 === 0;

    if (canFetchMaterials) {
      const storage = this.environment.storageArea;
      const offset = ((hashSeed(char.id) % 5) - 2) * 0.6;
      const matTarget: NavPoint = { x: storage.x + offset, z: storage.z - storage.depth * 0.35 };
      const path = this.navGrid.findPath({ x: char.x, z: char.z }, matTarget);
      if (path.length > 0) {
        routine.isFetchingMaterial = true;
        char.path = path;
        char.pathIndex = 0;
        char.targetPlotId = homeHouse.id;
        char.simActivity = 'walking';
        char.speechText = 'เดินไปหยิบวัสดุที่ลานเก็บวัสดุ';
        return;
      }
    }

    // Move to the next perimeter work spot around the SAME house (walks around exterior walls via A*)
    const spots = this.getPerimeterWorkSpots(homeHouse);
    if (spots.length > 1) {
      const nextSpot = spots[routine.spotIndex % spots.length];
      if (Math.hypot(nextSpot.x - char.x, nextSpot.z - char.z) > 0.6) {
        const path = this.navGrid.findPath({ x: char.x, z: char.z }, nextSpot);
        if (path.length > 0) {
          char.path = path;
          char.pathIndex = 0;
          char.targetPlotId = homeHouse.id;
          char.simActivity = 'walking';
          char.speechText = `ขยับจุดทำงานรอบแปลง ${homeHouse.plotName}`;
          return;
        }
      }
    }

    routine.nextMoveSec = 6.0;
  }

  /**
   * Command character to route towards a specific house plot.
   */
  public routeToHouse(char: SiteCharacter, plotId: string): boolean {
    const house = this.houses.find(h => h.id === plotId || h.plotName === plotId);
    if (!house) return false;

    // Pick an available spaced standing slot or entrance
    const target = this.pickStandingSlotForPlot(house, char.id) || (house.workSpots.length > 0 ? house.workSpots[0] : house.entrancePos);
    const path = this.navGrid.findPath({ x: char.x, z: char.z }, target);

    if (path.length > 0) {
      char.path = path;
      char.pathIndex = 0;
      char.targetPlotId = house.id;
      char.currentPlotId = undefined;
      char.simActivity = 'walking';
      char.speechText = `กำลังเดินทางไปแปลง ${house.plotName}`;
      return true;
    }
    return false;
  }

  /**
   * Command character to route towards the site rest pavilion.
   */
  public routeToRestArea(char: SiteCharacter): boolean {
    const rest = this.environment.restArea;
    // Offset slightly so workers don't pile on identical coordinate
    const offsetX = (Math.random() - 0.5) * (rest.width * 0.6);
    const offsetZ = (Math.random() - 0.5) * (rest.depth * 0.6);
    const target: NavPoint = { x: rest.x + offsetX, z: rest.z + offsetZ };

    const path = this.navGrid.findPath({ x: char.x, z: char.z }, target);
    if (path.length > 0) {
      char.path = path;
      char.pathIndex = 0;
      char.businessState = 'resting';
      char.simActivity = 'walking';
      char.speechText = 'เดินไปจุดพักคนงาน';
      return true;
    }
    return false;
  }

  /**
   * Command character to route towards the storage yard.
   */
  public routeToStorageArea(char: SiteCharacter): boolean {
    const storage = this.environment.storageArea;
    const offsetX = (Math.random() - 0.5) * (storage.width * 0.6);
    const offsetZ = (Math.random() - 0.5) * (storage.depth * 0.6);
    const target: NavPoint = { x: storage.x + offsetX, z: storage.z + offsetZ };

    const path = this.navGrid.findPath({ x: char.x, z: char.z }, target);
    if (path.length > 0) {
      char.path = path;
      char.pathIndex = 0;
      char.businessState = 'waiting_material';
      char.simActivity = 'walking';
      char.speechText = 'เดินทางไปลานเก็บวัสดุ';
      return true;
    }
    return false;
  }

  /**
   * Set business state with clean FSM validation and trigger appropriate actions.
   */
  public transitionBusinessState(char: SiteCharacter, newState: BusinessState) {
    if (char.businessState === newState) return;

    char.businessState = newState;

    switch (newState) {
      case 'resting':
        this.routeToRestArea(char);
        break;
      case 'waiting_material':
        this.routeToStorageArea(char);
        break;
      case 'in_progress':
        if (char.targetPlotId) {
          this.routeToHouse(char, char.targetPlotId);
        } else {
          char.simActivity = 'idle';
          char.speechText = 'ได้รับมอบหมายงานแล้ว';
        }
        break;
      case 'inspecting':
        if (char.targetPlotId) {
          this.routeToHouse(char, char.targetPlotId);
        } else {
          char.simActivity = 'working_inspect';
        }
        break;
      case 'blocked':
        char.path = [];
        char.pathIndex = 0;
        char.simActivity = 'blocked_warning';
        char.speechText = 'ติดปัญหาดีเฟกต์หน้างาน';
        break;
      case 'completed':
        char.simActivity = 'idle';
        char.speechText = 'งานประจำวันเสร็จสมบูรณ์';
        break;
      default:
        char.simActivity = 'idle';
        break;
    }
  }

  /**
   * Sims-style social huddle controller:
   * When a supervisor (QC / Site Engineer / Foreman) or co-located worker stands near
   * another stationary teammate at the same plot, they briefly turn toward each other
   * (~3.4s), nod/gesture, and exchange a short work-chat thought before resuming work.
   */
  public updateSocialInteractions(characters: SiteCharacter[], dt: number): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0.016;

    // 1. Tick pair cooldowns
    for (const [pairKey, rem] of this.huddleCooldowns.entries()) {
      const next = rem - safeDt;
      if (next <= 0) {
        this.huddleCooldowns.delete(pairKey);
      } else {
        this.huddleCooldowns.set(pairKey, next);
      }
    }

    const byId = new Map<string, SiteCharacter>();
    for (const c of characters) {
      byId.set(c.id, c);
    }

    const makePairKey = (idA: string, idB: string) => (idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`);
    const isEligibleStationary = (c: SiteCharacter | undefined): c is SiteCharacter => {
      if (!c) return false;
      if (c.isPinnedToPrototypeAnchor) return false;
      if (!Number.isFinite(c.x) || !Number.isFinite(c.z)) return false;
      if (
        c.simActivity === 'walking' ||
        c.simActivity === 'resting' ||
        c.simActivity === 'blocked_warning' ||
        c.businessState === 'blocked' ||
        c.businessState === 'resting'
      ) {
        return false;
      }
      return true;
    };

    // 2. Tick & validate currently active huddles
    const endedIds = new Set<string>();
    for (const [id, rec] of this.activeHuddles.entries()) {
      if (endedIds.has(id)) continue;
      const self = byId.get(id);
      const partner = byId.get(rec.partnerId);
      const stillValid =
        isEligibleStationary(self) &&
        isEligibleStationary(partner) &&
        Math.hypot(partner.x - self.x, partner.z - self.z) <= 3.0;

      rec.remainingSec -= safeDt;
      if (!stillValid || rec.remainingSec <= 0) {
        if (self) {
          self.rotationY = rec.restoreRotationY;
        }
        const partnerRec = this.activeHuddles.get(rec.partnerId);
        if (partner && partnerRec) {
          partner.rotationY = partnerRec.restoreRotationY;
        }
        this.activeHuddles.delete(id);
        this.activeHuddles.delete(rec.partnerId);
        endedIds.add(id);
        endedIds.add(rec.partnerId);
        this.huddleCooldowns.set(makePairKey(id, rec.partnerId), 16);
      }
    }

    // 3. Discover new nearby stationary pairs for natural brief work chats
    const isSupervisorRole = (role: SiteCharacter['role']) =>
      role === 'qc' || role === 'engineer' || role === 'foreman';

    for (let i = 0; i < characters.length; i++) {
      const a = characters[i];
      if (!isEligibleStationary(a) || this.activeHuddles.has(a.id)) continue;

      for (let j = i + 1; j < characters.length; j++) {
        const b = characters[j];
        if (!isEligibleStationary(b) || this.activeHuddles.has(b.id)) continue;

        const samePlot = Boolean(a.currentPlotId && b.currentPlotId && a.currentPlotId === b.currentPlotId);
        if (!samePlot && !isSupervisorRole(a.role) && !isSupervisorRole(b.role)) continue;

        const dist = Math.hypot(b.x - a.x, b.z - a.z);
        if (dist < 0.45 || dist > 2.4) continue;

        const pairKey = makePairKey(a.id, b.id);
        if (this.huddleCooldowns.has(pairKey)) continue;

        const linesA = HUDDLE_LINES_BY_ROLE[a.role] || HUDDLE_LINES_BY_ROLE.default;
        const linesB = HUDDLE_LINES_BY_ROLE[b.role] || HUDDLE_LINES_BY_ROLE.default;
        const seed = hashSeed(`${pairKey}_${Math.round(a.x * 10)}`);

        this.activeHuddles.set(a.id, {
          partnerId: b.id,
          remainingSec: 3.4,
          thoughtText: linesA[seed % linesA.length],
          restoreRotationY: a.rotationY
        });
        this.activeHuddles.set(b.id, {
          partnerId: a.id,
          remainingSec: 3.4,
          thoughtText: linesB[(seed + 1) % linesB.length],
          restoreRotationY: b.rotationY
        });
        break;
      }
    }

    // 4. Apply huddle orientation & runtime thought fields cleanly
    for (const c of characters) {
      const rec = this.activeHuddles.get(c.id);
      if (rec) {
        const partner = byId.get(rec.partnerId);
        if (partner) {
          c.rotationY = Math.atan2(partner.x - c.x, partner.z - c.z);
        }
        c.isSocialHuddle = true;
        c.huddlePartnerId = rec.partnerId;
        c.huddleThoughtText = rec.thoughtText;
      } else {
        c.isSocialHuddle = false;
        c.huddlePartnerId = undefined;
        c.huddleThoughtText = undefined;
      }
    }
  }
}

/**
 * Soft personal-space separation solver for 3D characters on the ground plane (X-Z).
 * Smoothly pushes apart any pair of active characters closer than `minDistance` so
 * co-located workers/inspectors stand side-by-side instead of clipping through each other.
 * Respects `navGrid.isWorldWalkable` when provided so nobody is pushed into walls or off-site.
 */
export function resolveCharacterSeparation(
  characters: SiteCharacter[],
  dt: number,
  minDistance = 1.15,
  navGrid?: Pick<NavigationGrid, 'isWorldWalkable'> | null
): void {
  const n = characters.length;
  if (n < 2) return;

  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0.016;
  const maxStep = Math.max(0.12, Math.min(0.55, safeDt * 5.2));
  const passZoneDist = minDistance + 0.45;

  for (let i = 0; i < n; i++) {
    const a = characters[i];
    if (a.isPinnedToPrototypeAnchor || !Number.isFinite(a.x) || !Number.isFinite(a.z)) continue;

    for (let j = i + 1; j < n; j++) {
      const b = characters[j];
      if (b.isPinnedToPrototypeAnchor || !Number.isFinite(b.x) || !Number.isFinite(b.z)) continue;

      let dx = b.x - a.x;
      let dz = b.z - a.z;
      let dist = Math.hypot(dx, dz);

      const aWalking = a.simActivity === 'walking';
      const bWalking = b.simActivity === 'walking';

      // Soft right-hand lateral passing avoidance when walking characters approach each other
      if (dist >= minDistance && dist < passZoneDist && (aWalking || bWalking)) {
        const sidestep = Math.min(0.12, safeDt * 1.45);
        if (aWalking) {
          // Right-hand side of heading (rotationY where forward is [sin(y), cos(y)])
          const rx = -Math.cos(a.rotationY);
          const rz = Math.sin(a.rotationY);
          const nx = a.x + rx * sidestep;
          const nz = a.z + rz * sidestep;
          if (!navGrid || navGrid.isWorldWalkable(nx, nz)) {
            a.x = nx;
            a.z = nz;
          }
        }
        if (bWalking) {
          const rx = -Math.cos(b.rotationY);
          const rz = Math.sin(b.rotationY);
          const nx = b.x + rx * sidestep;
          const nz = b.z + rz * sidestep;
          if (!navGrid || navGrid.isWorldWalkable(nx, nz)) {
            b.x = nx;
            b.z = nz;
          }
        }
        continue;
      }

      if (dist >= minDistance) continue;

      // Exact or near-exact overlap: choose deterministic direction so pair separates cleanly
      if (dist < 0.001) {
        const angle = ((hashSeed(`${a.id}_${b.id}`) % 12) / 12) * Math.PI * 2;
        dx = Math.cos(angle);
        dz = Math.sin(angle);
        dist = 1;
      }

      const ux = dx / dist;
      const uz = dz / dist;
      const overlap = minDistance - (dist === 1 && Math.hypot(b.x - a.x, b.z - a.z) < 0.001 ? 0 : dist);
      const step = Math.min(overlap, maxStep);

      // Gently bias separation toward the moving character when one is walking past a stationary worker
      const aWeight = aWalking && !bWalking ? 0.78 : !aWalking && bWalking ? 0.22 : 0.5;
      const bWeight = 1 - aWeight;

      const candAx = a.x - ux * step * aWeight;
      const candAz = a.z - uz * step * aWeight;
      const candBx = b.x + ux * step * bWeight;
      const candBz = b.z + uz * step * bWeight;

      const aWalkable = !navGrid || navGrid.isWorldWalkable(candAx, candAz);
      const bWalkable = !navGrid || navGrid.isWorldWalkable(candBx, candBz);

      if (aWalkable && bWalkable) {
        a.x = candAx;
        a.z = candAz;
        b.x = candBx;
        b.z = candBz;
      } else if (aWalkable) {
        const fullAx = a.x - ux * step;
        const fullAz = a.z - uz * step;
        if (!navGrid || navGrid.isWorldWalkable(fullAx, fullAz)) {
          a.x = fullAx;
          a.z = fullAz;
        } else {
          a.x = candAx;
          a.z = candAz;
        }
      } else if (bWalkable) {
        const fullBx = b.x + ux * step;
        const fullBz = b.z + uz * step;
        if (!navGrid || navGrid.isWorldWalkable(fullBx, fullBz)) {
          b.x = fullBx;
          b.z = fullBz;
        } else {
          b.x = candBx;
          b.z = candBz;
        }
      } else {
        // Fallback when both sit inside a tight doorway margin: apply small symmetrical separation so they never stack
        const tiny = step * 0.45;
        a.x -= ux * tiny;
        a.z -= uz * tiny;
        b.x += ux * tiny;
        b.z += uz * tiny;
      }
    }
  }
}

export interface SiteVehicleState {
  id: string;
  vehicleKind?: 'pickup' | 'resident_car';
  variantIndex: number;
  x: number;
  z: number;
  rotationY: number;
  speed: number;
  path: NavPoint[];
  pathIndex: number;
  pauseSec: number;
  isYielding: boolean;
  yieldElapsedSec: number;
  yieldBypassSec: number;
  stopIndex: number;
  currentNodeKey?: string;
  recentNodeKeys?: string[];
  tripCount?: number;
}

interface RoadGraphNode {
  key: string;
  gx: number;
  gy: number;
  x: number;
  z: number;
  neighbors: string[];
}

/**
 * Lightweight road-bound vehicle controller (site pickup trucks + driving resident sedan cars).
 * Drives strictly along a 4-directional centerline graph of real project roads
 * (zero diagonal corner-cutting into house plots), varies routes across all streets,
 * pauses briefly along active construction zones / occupied homes, and politely yields for workers.
 */
export class SiteVehicleController {
  private navGrid: NavigationGrid;
  private roadGraph: Map<string, RoadGraphNode> = new Map();
  private connectedKeys: string[] = [];
  private priorityKeys: Set<string> = new Set();
  private occupiedHomeKeys: string[] = [];
  private gateNodeKey: string | null = null;
  private demoRoadNodes: RoadGraphNode[] = [];
  private vehicles: SiteVehicleState[] = [];

  constructor(
    navGrid: NavigationGrid,
    environment: SiteEnvironment,
    houses: HousePlot[],
    maxVehicles = 1,
    maxResidentCars = 0,
    gatePos?: { x: number; z: number } | null
  ) {
    this.navGrid = navGrid;
    this.buildRoadCenterlineGraph(environment, houses, gatePos);
    this.spawnVehicles(maxVehicles, maxResidentCars);
  }

  public setGatePosition(gatePos?: { x: number; z: number } | null): void {
    if (!gatePos || this.roadGraph.size === 0) {
      this.gateNodeKey = null;
      return;
    }
    let bestKey: string | null = null;
    let bestDist = Infinity;
    for (const node of this.roadGraph.values()) {
      const d = Math.hypot(node.x - gatePos.x, node.z - gatePos.z);
      if (d < bestDist) {
        bestDist = d;
        bestKey = node.key;
      }
    }
    this.gateNodeKey = bestKey;
  }

  private buildRoadCenterlineGraph(
    environment: SiteEnvironment,
    houses: HousePlot[],
    gatePos?: { x: number; z: number } | null
  ): void {
    this.roadGraph.clear();
    this.connectedKeys = [];
    this.priorityKeys.clear();
    this.occupiedHomeKeys = [];
    this.gateNodeKey = null;
    this.demoRoadNodes = [];

    if (environment.roadCells && environment.roadCells.length > 0) {
      // 1. Register exact road tile centers (gx, gy -> worldX, worldZ)
      const cellMap = new Map<string, RoadGraphNode>();
      for (const rc of environment.roadCells) {
        const key = `${rc.gx},${rc.gy}`;
        if (!cellMap.has(key)) {
          cellMap.set(key, {
            key,
            gx: rc.gx,
            gy: rc.gy,
            x: rc.worldX,
            z: rc.worldZ,
            neighbors: []
          });
        }
      }

      // 2. Connect strictly orthogonal 4-directional road neighbors (N/S/E/W only — zero diagonal clipping!)
      const dirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const node of cellMap.values()) {
        for (const [dx, dy] of dirs) {
          const nKey = `${node.gx + dx},${node.gy + dy}`;
          if (cellMap.has(nKey)) {
            node.neighbors.push(nKey);
          }
        }
      }

      // 3. Find the largest connected road component so trucks never spawn on isolated stubs
      const visited = new Set<string>();
      let largestComp: string[] = [];
      for (const startKey of cellMap.keys()) {
        if (visited.has(startKey)) continue;
        const comp: string[] = [];
        const queue: string[] = [startKey];
        visited.add(startKey);
        while (queue.length > 0) {
          const cur = queue.shift()!;
          comp.push(cur);
          const n = cellMap.get(cur);
          if (!n) continue;
          for (const nb of n.neighbors) {
            if (!visited.has(nb)) {
              visited.add(nb);
              queue.push(nb);
            }
          }
        }
        if (comp.length > largestComp.length) {
          largestComp = comp;
        }
      }

      for (const k of largestComp) {
        const node = cellMap.get(k);
        if (node) {
          this.roadGraph.set(k, node);
        }
      }
      this.connectedKeys = largestComp;

      // Mark road cells adjacent to active construction plots as interesting delivery stops
      const cellSize = environment.cellSize || 4.0;
      const activeHouses = houses.filter(h => h.overallProgress < 100 || h.defectCount > 0 || h.hasPunchListPlan);
      for (const h of activeHouses) {
        let bestKey: string | null = null;
        let bestDist = Infinity;
        for (const node of this.roadGraph.values()) {
          const d = Math.hypot(node.x - h.entrancePos.x, node.z - h.entrancePos.z);
          if (d < bestDist) {
            bestDist = d;
            bestKey = node.key;
          }
        }
        if (bestKey && bestDist <= cellSize * 2.5) {
          this.priorityKeys.add(bestKey);
        }
      }

      // Mark road cells adjacent to occupied (transferred/handover/rented) homes for resident cars
      const occupiedSet = new Set<string>();
      const occupiedHouses = houses.filter(
        h => h.occupancyStatus === 'transferred' || h.occupancyStatus === 'handover' || h.occupancyStatus === 'rented'
      );
      for (const h of occupiedHouses) {
        let bestKey: string | null = null;
        let bestDist = Infinity;
        for (const node of this.roadGraph.values()) {
          const d = Math.hypot(node.x - h.entrancePos.x, node.z - h.entrancePos.z);
          if (d < bestDist) {
            bestDist = d;
            bestKey = node.key;
          }
        }
        if (bestKey && bestDist <= cellSize * 2.6) {
          occupiedSet.add(bestKey);
        }
      }
      this.occupiedHomeKeys = Array.from(occupiedSet);
      this.setGatePosition(gatePos);
      return;
    }

    // Demo fallback: build exact orthogonal centerline graph from demo straight road segments
    if (environment.roads && environment.roads.length > 0) {
      const step = 4.0;
      const pointMap = new Map<string, RoadGraphNode>();
      const quantKey = (x: number, z: number) => `${Math.round(x / step)},${Math.round(z / step)}`;

      for (const seg of environment.roads) {
        const isVertical = Math.abs(seg.endX - seg.startX) < Math.abs(seg.endZ - seg.startZ);
        if (isVertical) {
          const x = Math.round(seg.startX / step) * step;
          const minZ = Math.min(seg.startZ, seg.endZ);
          const maxZ = Math.max(seg.startZ, seg.endZ);
          for (let z = minZ; z <= maxZ + 0.1; z += step) {
            const qz = Math.round(z / step) * step;
            const gx = Math.round(x / step);
            const gy = Math.round(qz / step);
            const key = quantKey(x, qz);
            if (!pointMap.has(key)) {
              pointMap.set(key, { key, gx, gy, x, z: qz, neighbors: [] });
            }
          }
        } else {
          const z = Math.round(seg.startZ / step) * step;
          const minX = Math.min(seg.startX, seg.endX);
          const maxX = Math.max(seg.startX, seg.endX);
          for (let x = minX; x <= maxX + 0.1; x += step) {
            const qx = Math.round(x / step) * step;
            const gx = Math.round(qx / step);
            const gy = Math.round(z / step);
            const key = quantKey(qx, z);
            if (!pointMap.has(key)) {
              pointMap.set(key, { key, gx, gy, x: qx, z, neighbors: [] });
            }
          }
        }
      }

      const dirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const node of pointMap.values()) {
        for (const [dx, dy] of dirs) {
          const nKey = `${node.gx + dx},${node.gy + dy}`;
          if (pointMap.has(nKey)) {
            node.neighbors.push(nKey);
          }
        }
      }

      for (const [k, n] of pointMap.entries()) {
        this.roadGraph.set(k, n);
        this.connectedKeys.push(k);
        this.demoRoadNodes.push(n);
      }

      // Demo mode: collect occupied home adjacent road nodes + entrance gate node
      const occupiedSet = new Set<string>();
      const occupiedHouses = houses.filter(
        h => h.occupancyStatus === 'transferred' || h.occupancyStatus === 'handover' || h.occupancyStatus === 'rented'
      );
      for (const h of occupiedHouses) {
        let bestKey: string | null = null;
        let bestDist = Infinity;
        for (const node of this.roadGraph.values()) {
          const d = Math.hypot(node.x - h.entrancePos.x, node.z - h.entrancePos.z);
          if (d < bestDist) {
            bestDist = d;
            bestKey = node.key;
          }
        }
        if (bestKey && bestDist <= 14) {
          occupiedSet.add(bestKey);
        }
      }
      this.occupiedHomeKeys = Array.from(occupiedSet);
      this.setGatePosition(gatePos || environment.entranceGate || null);
    }
  }

  /**
   * 4-directional BFS along the road centerline graph.
   * Compresses straight runs while strictly preserving every 90-degree intersection turn
   * so vehicles ALWAYS stay dead-center on the road and never clip house corners.
   */
  private findRoadCenterlinePath(startKey: string, endKey: string): NavPoint[] {
    if (startKey === endKey || !this.roadGraph.has(startKey) || !this.roadGraph.has(endKey)) {
      return [];
    }

    const parent = new Map<string, string | null>();
    const queue: string[] = [startKey];
    parent.set(startKey, null);

    let found = false;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur === endKey) {
        found = true;
        break;
      }
      const node = this.roadGraph.get(cur);
      if (!node) continue;
      for (const nb of node.neighbors) {
        if (!parent.has(nb)) {
          parent.set(nb, cur);
          queue.push(nb);
        }
      }
    }

    if (!found) return [];

    const keys: string[] = [];
    let cur: string | null | undefined = endKey;
    while (cur) {
      keys.unshift(cur);
      cur = parent.get(cur);
    }

    // Compress collinear straight segments while keeping EVERY 90-degree corner node intact
    const waypoints: NavPoint[] = [];
    for (let i = 1; i < keys.length; i++) {
      const prev = this.roadGraph.get(keys[i - 1])!;
      const curr = this.roadGraph.get(keys[i])!;
      const next = i + 1 < keys.length ? this.roadGraph.get(keys[i + 1])! : null;

      const isCorner =
        !next ||
        (curr.gx - prev.gx !== next.gx - curr.gx) ||
        (curr.gy - prev.gy !== next.gy - curr.gy);

      if (isCorner) {
        waypoints.push({ x: curr.x, z: curr.z });
      }
    }

    return waypoints;
  }

  private pickNextRoadDestination(
    currentKey: string,
    recentKeys: string[],
    seedSalt: number,
    vehicleKind: 'pickup' | 'resident_car' = 'pickup'
  ): string | null {
    if (this.connectedKeys.length < 2) return null;
    const curNode = this.roadGraph.get(currentKey);
    if (!curNode) return this.connectedKeys[0];

    // Resident cars commute naturally between occupied homes and the main entrance gate (or outer road ends)
    if (vehicleKind === 'resident_car') {
      const atGate = Boolean(this.gateNodeKey && currentKey === this.gateNodeKey);
      if (!atGate && this.gateNodeKey && this.roadGraph.has(this.gateNodeKey) && seedSalt % 2 === 0) {
        return this.gateNodeKey;
      }
      const otherHomes = this.occupiedHomeKeys.filter(k => k !== currentKey && this.roadGraph.has(k));
      if (otherHomes.length > 0) {
        const idx = hashSeed(`res_${currentKey}_${seedSalt}_${otherHomes.length}`) % otherHomes.length;
        return otherHomes[idx];
      }
      if (this.gateNodeKey && this.gateNodeKey !== currentKey && this.roadGraph.has(this.gateNodeKey)) {
        return this.gateNodeKey;
      }
    }

    const recentSet = new Set(recentKeys);

    // Filter candidates far enough away across different streets & not recently visited
    const farCandidates = this.connectedKeys.filter(k => {
      if (k === currentKey || recentSet.has(k)) return false;
      const n = this.roadGraph.get(k)!;
      const manhattan = Math.abs(n.gx - curNode.gx) + Math.abs(n.gy - curNode.gy);
      return manhattan >= 4;
    });

    const pool =
      farCandidates.length > 0
        ? farCandidates
        : this.connectedKeys.filter(k => k !== currentKey && !recentSet.has(k));
    const finalPool = pool.length > 0 ? pool : this.connectedKeys.filter(k => k !== currentKey);
    if (finalPool.length === 0) return null;

    // Mix active-site road stops and full-village exploration across all alleys
    const priorityInPool = finalPool.filter(k => this.priorityKeys.has(k));
    const usePriority = priorityInPool.length > 0 && seedSalt % 3 === 0;
    const chosenPool = usePriority ? priorityInPool : finalPool;

    const idx = hashSeed(`${currentKey}_${seedSalt}_${chosenPool.length}`) % chosenPool.length;
    return chosenPool[idx];
  }

  private spawnVehicles(maxVehicles: number, maxResidentCars = 0): void {
    if (this.connectedKeys.length < 3) return;

    if (maxVehicles > 0) {
      const count = Math.min(maxVehicles, this.connectedKeys.length >= 16 ? 2 : 1);
      for (let i = 0; i < count; i++) {
        const startIdx = Math.floor((i * this.connectedKeys.length) / count) % this.connectedKeys.length;
        const startKey = this.connectedKeys[startIdx];
        const startNode = this.roadGraph.get(startKey);
        if (!startNode) continue;

        const destKey = this.pickNextRoadDestination(startKey, [startKey], i * 17 + 3, 'pickup');
        if (!destKey) continue;

        const path = this.findRoadCenterlinePath(startKey, destKey);
        if (path.length === 0) continue;

        const heading = Math.atan2(path[0].x - startNode.x, path[0].z - startNode.z);
        this.vehicles.push({
          id: `site_truck_${i + 1}`,
          vehicleKind: 'pickup',
          variantIndex: i,
          x: startNode.x,
          z: startNode.z,
          rotationY: Number.isFinite(heading) ? heading : 0,
          speed: 2.55 + i * 0.25,
          path,
          pathIndex: 0,
          pauseSec: i * 1.8,
          isYielding: false,
          yieldElapsedSec: 0,
          yieldBypassSec: 0,
          stopIndex: 0,
          currentNodeKey: destKey,
          recentNodeKeys: [startKey, destKey],
          tripCount: 1
        });
      }
    }

    // Spawn driving resident sedan cars ONLY when the project actually has occupied homes
    if (maxResidentCars > 0 && this.occupiedHomeKeys.length > 0 && this.connectedKeys.length >= 6) {
      const resCount = Math.min(maxResidentCars, this.occupiedHomeKeys.length >= 4 ? 2 : 1);
      for (let i = 0; i < resCount; i++) {
        const startKey = this.occupiedHomeKeys[i % this.occupiedHomeKeys.length];
        const startNode = this.roadGraph.get(startKey);
        if (!startNode) continue;

        const destKey = this.pickNextRoadDestination(startKey, [startKey], i * 29 + 2, 'resident_car');
        if (!destKey) continue;

        const path = this.findRoadCenterlinePath(startKey, destKey);
        if (path.length === 0) continue;

        const heading = Math.atan2(path[0].x - startNode.x, path[0].z - startNode.z);
        this.vehicles.push({
          id: `resident_car_${i + 1}`,
          vehicleKind: 'resident_car',
          variantIndex: i,
          x: startNode.x,
          z: startNode.z,
          rotationY: Number.isFinite(heading) ? heading : 0,
          speed: 3.05 + i * 0.2,
          path,
          pathIndex: 0,
          pauseSec: 2.2 + i * 2.4,
          isYielding: false,
          yieldElapsedSec: 0,
          yieldBypassSec: 0,
          stopIndex: 0,
          currentNodeKey: destKey,
          recentNodeKeys: [startKey, destKey],
          tripCount: 1
        });
      }
    }
  }

  public getVehicles(): SiteVehicleState[] {
    return this.vehicles;
  }

  public update(dt: number, characters: SiteCharacter[]): SiteVehicleState[] {
    if (this.vehicles.length === 0) return this.vehicles;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.2) : 0.016;

    for (const v of this.vehicles) {
      if (v.pauseSec > 0) {
        v.pauseSec = Math.max(0, v.pauseSec - safeDt);
        v.isYielding = false;
        continue;
      }

      if (!v.path || v.pathIndex >= v.path.length) {
        if (this.connectedKeys.length < 2) continue;
        const fromKey = v.currentNodeKey || this.connectedKeys[0];
        const recent = v.recentNodeKeys || [fromKey];
        const nextTrip = (v.tripCount || 0) + 1;
        const destKey = this.pickNextRoadDestination(
          fromKey,
          recent,
          nextTrip * 31 + v.variantIndex * 13,
          v.vehicleKind || 'pickup'
        );

        if (destKey) {
          const p = this.findRoadCenterlinePath(fromKey, destKey);
          if (p.length > 0) {
            v.path = p;
            v.pathIndex = 0;
            v.currentNodeKey = destKey;
            v.tripCount = nextTrip;
            v.recentNodeKeys = [...recent.slice(-4), destKey];
          } else {
            v.pauseSec = 2.0;
            continue;
          }
        } else {
          v.pauseSec = 2.0;
          continue;
        }
      }

      const target = v.path[v.pathIndex];
      const dx = target.x - v.x;
      const dz = target.z - v.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 0.08) {
        v.x = target.x;
        v.z = target.z;
        v.pathIndex++;
        if (v.pathIndex >= v.path.length) {
          v.pauseSec = 2.6; // Brief delivery / site check stop on road centerline
        }
        continue;
      }

      const ux = dx / dist;
      const uz = dz / dist;

      if (v.yieldBypassSec > 0) {
        v.yieldBypassSec = Math.max(0, v.yieldBypassSec - safeDt);
      }

      // Politely yield ONLY if a character is directly inside the narrow front lane corridor
      // (ignores workers safely standing on the sidewalk beside the road, and never deadlocks permanently)
      let blockedByWorker = false;
      if (v.yieldBypassSec <= 0) {
        for (let i = 0; i < characters.length; i++) {
          const c = characters[i];
          const cdx = c.x - v.x;
          const cdz = c.z - v.z;
          const forwardDist = cdx * ux + cdz * uz;
          const lateralDist = Math.abs(cdx * -uz + cdz * ux);
          if (forwardDist > 0.15 && forwardDist < 2.15 && lateralDist < 0.72) {
            blockedByWorker = true;
            break;
          }
        }
      }

      if (blockedByWorker) {
        v.yieldElapsedSec += safeDt;
        if (v.yieldElapsedSec >= 2.0) {
          // Stationary worker won't move: smoothly bypass so truck never gets permanently stuck
          v.yieldElapsedSec = 0;
          v.yieldBypassSec = 3.5;
          v.isYielding = false;
        } else {
          v.isYielding = true;
          continue;
        }
      } else {
        v.yieldElapsedSec = 0;
        v.isYielding = false;
      }

      const desiredYaw = Math.atan2(dx, dz);
      const yawDiff = Math.atan2(Math.sin(desiredYaw - v.rotationY), Math.cos(desiredYaw - v.rotationY));
      // Turn briskly at 90-degree road intersections so cab never drifts sideways into plots
      v.rotationY += yawDiff * Math.min(1, safeDt * 12.0);

      const step = Math.min(dist, v.speed * safeDt);
      v.x += ux * step;
      v.z += uz * step;
    }

    return this.vehicles;
  }
}

export interface NeighborhoodWalkerState {
  id: string;
  withDog: boolean;
  x: number;
  z: number;
  rotationY: number;
  speed: number;
  waypoints: NavPoint[];
  waypointIndex: number;
  phase: number;
}

/**
 * Lightweight controller for village joggers & resident dog-walkers strolling peacefully
 * along roadside curbs (offset cleanly to the sidewalk margin so they never block center-lane trucks).
 */
export class NeighborhoodWalkerController {
  private walkers: NeighborhoodWalkerState[] = [];

  constructor(environment: SiteEnvironment, houses: HousePlot[], maxWalkers = 2) {
    if (maxWalkers <= 0) return;
    const hasResidents =
      Boolean(environment.demoDecorationsEnabled) ||
      houses.some(
        h =>
          h.occupancyStatus === 'transferred' ||
          h.occupancyStatus === 'handover' ||
          h.occupancyStatus === 'rented' ||
          h.currentStage === 'completed'
      );
    if (!hasResidents) return;

    const loops = this.buildSidewalkLoops(environment);
    if (loops.length === 0) return;

    const count = Math.min(maxWalkers, loops.length);
    for (let i = 0; i < count; i++) {
      const wps = loops[i];
      if (wps.length < 2) continue;
      const start = wps[0];
      const next = wps[1];
      const heading = Math.atan2(next.x - start.x, next.z - start.z);
      this.walkers.push({
        id: i === 0 ? 'neighborhood_dog_walker_1' : `neighborhood_jogger_${i}`,
        withDog: i === 0,
        x: start.x,
        z: start.z,
        rotationY: Number.isFinite(heading) ? heading : 0,
        speed: i === 0 ? 1.15 : 1.75, // Dog-walker strolls gently; jogger moves briskly
        waypoints: wps,
        waypointIndex: 1,
        phase: i * 2.1
      });
    }
  }

  private buildSidewalkLoops(environment: SiteEnvironment): NavPoint[][] {
    const loops: NavPoint[][] = [];

    if (environment.roadCells && environment.roadCells.length >= 6) {
      const cellSize = environment.cellSize || 4.0;
      const curbOff = cellSize * 0.34;
      const byRow = new Map<number, GridCellInfo[]>();
      const byCol = new Map<number, GridCellInfo[]>();

      for (const rc of environment.roadCells) {
        if (!byRow.has(rc.gy)) byRow.set(rc.gy, []);
        byRow.get(rc.gy)!.push(rc);
        if (!byCol.has(rc.gx)) byCol.set(rc.gx, []);
        byCol.get(rc.gx)!.push(rc);
      }

      // Extract longest contiguous straight roadside runs for smooth out-and-back sidewalk strolls
      const straightRuns: NavPoint[][] = [];
      for (const cells of byRow.values()) {
        if (cells.length < 4) continue;
        const sorted = [...cells].sort((a, b) => a.gx - b.gx);
        let run: GridCellInfo[] = [sorted[0]];
        for (let i = 1; i < sorted.length; i++) {
          if (sorted[i].gx === sorted[i - 1].gx + 1) {
            run.push(sorted[i]);
          } else {
            if (run.length >= 4) {
              const first = run[0];
              const last = run[run.length - 1];
              straightRuns.push([
                { x: first.worldX, z: first.worldZ + curbOff },
                { x: last.worldX, z: last.worldZ + curbOff },
                { x: last.worldX, z: last.worldZ - curbOff },
                { x: first.worldX, z: first.worldZ - curbOff }
              ]);
            }
            run = [sorted[i]];
          }
        }
        if (run.length >= 4) {
          const first = run[0];
          const last = run[run.length - 1];
          straightRuns.push([
            { x: first.worldX, z: first.worldZ + curbOff },
            { x: last.worldX, z: last.worldZ + curbOff },
            { x: last.worldX, z: last.worldZ - curbOff },
            { x: first.worldX, z: first.worldZ - curbOff }
          ]);
        }
      }

      for (const cells of byCol.values()) {
        if (cells.length < 4) continue;
        const sorted = [...cells].sort((a, b) => a.gy - b.gy);
        let run: GridCellInfo[] = [sorted[0]];
        for (let i = 1; i < sorted.length; i++) {
          if (sorted[i].gy === sorted[i - 1].gy + 1) {
            run.push(sorted[i]);
          } else {
            if (run.length >= 4) {
              const first = run[0];
              const last = run[run.length - 1];
              straightRuns.push([
                { x: first.worldX + curbOff, z: first.worldZ },
                { x: last.worldX + curbOff, z: last.worldZ },
                { x: last.worldX - curbOff, z: last.worldZ },
                { x: first.worldX - curbOff, z: first.worldZ }
              ]);
            }
            run = [sorted[i]];
          }
        }
        if (run.length >= 4) {
          const first = run[0];
          const last = run[run.length - 1];
          straightRuns.push([
            { x: first.worldX + curbOff, z: first.worldZ },
            { x: last.worldX + curbOff, z: last.worldZ },
            { x: last.worldX - curbOff, z: last.worldZ },
            { x: first.worldX - curbOff, z: first.worldZ }
          ]);
        }
      }

      // Sort longest scenic street walks first
      straightRuns.sort((a, b) => {
        const lenA = Math.hypot(a[1].x - a[0].x, a[1].z - a[0].z);
        const lenB = Math.hypot(b[1].x - b[0].x, b[1].z - b[0].z);
        return lenB - lenA;
      });
      return straightRuns.slice(0, 2);
    }

    // Demo fallback: stroll cleanly along the south and north cross-road sidewalks
    if (environment.roads && environment.roads.length > 0) {
      loops.push([
        { x: -20, z: 9.4 },
        { x: 20, z: 9.4 },
        { x: 20, z: 6.6 },
        { x: -20, z: 6.6 }
      ]);
      loops.push([
        { x: 18, z: -4.6 },
        { x: -18, z: -4.6 },
        { x: -18, z: -7.4 },
        { x: 18, z: -7.4 }
      ]);
    }

    return loops;
  }

  public getWalkers(): NeighborhoodWalkerState[] {
    return this.walkers;
  }

  public update(dt: number): NeighborhoodWalkerState[] {
    if (this.walkers.length === 0) return this.walkers;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.2) : 0.016;

    for (const w of this.walkers) {
      const target = w.waypoints[w.waypointIndex];
      if (!target) continue;
      const dx = target.x - w.x;
      const dz = target.z - w.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 0.12) {
        w.waypointIndex = (w.waypointIndex + 1) % w.waypoints.length;
        continue;
      }

      const desiredYaw = Math.atan2(dx, dz);
      const yawDiff = Math.atan2(Math.sin(desiredYaw - w.rotationY), Math.cos(desiredYaw - w.rotationY));
      w.rotationY += yawDiff * Math.min(1, safeDt * 8.0);

      const step = Math.min(dist, w.speed * safeDt);
      w.x += (dx / dist) * step;
      w.z += (dz / dist) * step;
    }

    return this.walkers;
  }
}
