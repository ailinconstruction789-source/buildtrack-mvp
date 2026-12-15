import { HousePlot, SiteCharacter } from './types';
import { isCharacterActivelyWorking, resolveWorkActivityForTask } from './eventModel';

export type ThoughtBubbleTone = 'urgent' | 'inspect' | 'work' | 'walk';

export interface WorkerThoughtContent {
  icon: string;
  text: string;
  tone: ThoughtBubbleTone;
  isUrgent: boolean;
}

export interface ScheduledThoughtBubble {
  charId: string;
  charName: string;
  roleLabel: string;
  worldX: number;
  worldY: number;
  worldZ: number;
  icon: string;
  text: string;
  tone: ThoughtBubbleTone;
  opacity: number;
  isPinnedSelection: boolean;
  isUrgent: boolean;
}

/**
 * Formats a concise Sims-style thought (icon + 2–4 Thai words) reflecting
 * what the character is actively doing right now on site.
 */
export function formatWorkerThoughtBubble(
  char: SiteCharacter,
  houses: HousePlot[]
): WorkerThoughtContent {
  const house = houses.find(
    h => h.id === char.targetPlotId || h.id === char.currentPlotId || h.plotName === char.currentPlotId
  );
  const plotLabel = house?.plotName ? `${house.plotName}` : '';

  if (char.businessState === 'blocked' || char.simActivity === 'blocked_warning') {
    return {
      icon: '⚠️',
      text: plotLabel ? `ติดปัญหา ${plotLabel}!` : 'ติดปัญหาหน้างาน!',
      tone: 'urgent',
      isUrgent: true
    };
  }

  if (char.isSocialHuddle && char.huddleThoughtText) {
    return {
      icon: '💬',
      text: char.huddleThoughtText,
      tone: 'inspect',
      isUrgent: false
    };
  }

  if (char.simActivity === 'waiting_material') {
    return {
      icon: '📦',
      text: 'หยิบวัสดุเตรียมงาน',
      tone: 'work',
      isUrgent: false
    };
  }

  if (char.simActivity === 'walking') {
    if (char.role === 'qc') {
      return {
        icon: '🔍',
        text: plotLabel ? `ไปตรวจ QC ${plotLabel}` : 'เดินตรวจ QC',
        tone: 'inspect',
        isUrgent: false
      };
    }
    if (char.role === 'engineer') {
      return {
        icon: '📐',
        text: plotLabel ? `ไปดูงาน ${plotLabel}` : 'เดินตรวจโครงสร้าง',
        tone: 'inspect',
        isUrgent: false
      };
    }
    if (char.role === 'foreman') {
      return {
        icon: '📋',
        text: plotLabel ? `เดินคุมงาน ${plotLabel}` : 'เดินตรวจหน้างาน',
        tone: 'inspect',
        isUrgent: false
      };
    }
    if (char.speechText?.includes('วัสดุ')) {
      return {
        icon: '📦',
        text: char.speechText.includes('กลับ') ? `ขนวัสดุกลับ ${plotLabel}`.trim() : 'ไปหยิบวัสดุ',
        tone: 'walk',
        isUrgent: false
      };
    }
    return {
      icon: '🚶',
      text: plotLabel ? `ขยับจุด ${plotLabel}` : 'ย้ายจุดทำงาน',
      tone: 'walk',
      isUrgent: false
    };
  }

  const activity =
    char.simActivity && char.simActivity.startsWith('working_')
      ? char.simActivity
      : resolveWorkActivityForTask(char.role, char.taskName, char.actionDetail);

  switch (activity) {
    case 'working_inspect': {
      if (char.role === 'qc') {
        const hasDefect = Boolean(house && house.defectCount > 0);
        return {
          icon: hasDefect ? '🔎' : '✅',
          text: plotLabel
            ? hasDefect
              ? `ตรวจแก้ ${plotLabel}`
              : `ตรวจ QC ${plotLabel}`
            : 'ตรวจเช็ก QC',
          tone: 'inspect',
          isUrgent: hasDefect
        };
      }
      if (char.role === 'engineer') {
        return {
          icon: '📐',
          text: plotLabel ? `ตรวจแบบ ${plotLabel}` : 'ตรวจโครงสร้าง',
          tone: 'inspect',
          isUrgent: false
        };
      }
      return {
        icon: '📋',
        text: plotLabel ? `คุมงาน ${plotLabel}` : 'คุมความเรียบร้อย',
        tone: 'inspect',
        isUrgent: false
      };
    }
    case 'working_paint':
      return {
        icon: '🎨',
        text: plotLabel ? `ทาสี/เก็บงาน ${plotLabel}` : 'ทาสี/สถาปัตย์',
        tone: 'work',
        isUrgent: false
      };
    case 'working_mep':
      return {
        icon: '⚡',
        text: plotLabel ? `เดินระบบ ${plotLabel}` : 'เดินไฟ/ประปา',
        tone: 'work',
        isUrgent: false
      };
    case 'working_steel':
      return {
        icon: '🔩',
        text: plotLabel ? `ผูกเหล็ก ${plotLabel}` : 'งานโครงเหล็ก',
        tone: 'work',
        isUrgent: false
      };
    case 'working_hammer':
      return {
        icon: '🔨',
        text: plotLabel ? `ไม้แบบ/หลังคา ${plotLabel}` : 'งานไม้แบบ',
        tone: 'work',
        isUrgent: false
      };
    default:
      return {
        icon: '🧱',
        text: plotLabel ? `ก่อฉาบ ${plotLabel}` : 'งานก่ออิฐฉาบปูน',
        tone: 'work',
        isUrgent: false
      };
  }
}

/**
 * Smooth envelope (0 -> 1 -> 1 -> 0) for a single Sims-style pop-up cycle.
 */
function computePopOpacity(phaseSec: number, cycleSec: number): number {
  const fadeIn = 0.35;
  const holdEnd = cycleSec - 0.55;
  const visibleEnd = cycleSec - 0.1;
  if (phaseSec < 0 || phaseSec >= visibleEnd) return 0;
  if (phaseSec < fadeIn) return Math.min(1, phaseSec / fadeIn);
  if (phaseSec <= holdEnd) return 1;
  return Math.max(0, 1 - (phaseSec - holdEnd) / (visibleEnd - holdEnd));
}

export interface SelectThoughtBubblesParams {
  characters: SiteCharacter[];
  houses: HousePlot[];
  timeSec: number;
  camZoom: number;
  enabled: boolean;
  selectedCharacterId?: string;
  followedCharacterId?: string;
  maxConcurrent?: number;
  farZoomThreshold?: number;
}

/**
 * Selects up to `maxConcurrent` (default 2) Sims-style thought bubbles with:
 * - Immediate display for selected/followed character
 * - Priority for urgent/blocked workers
 * - Far-zoom LOD suppression for routine bubbles so the project overview stays uncluttered
 * - Smooth staggered rotation (4.2s cycle, 2.1s slot stagger) among active workers
 */
export function selectVisibleThoughtBubbles({
  characters,
  houses,
  timeSec,
  camZoom,
  enabled,
  selectedCharacterId,
  followedCharacterId,
  maxConcurrent = 2,
  farZoomThreshold = 52
}: SelectThoughtBubblesParams): ScheduledThoughtBubble[] {
  if (!enabled || maxConcurrent <= 0 || characters.length === 0) {
    return [];
  }

  const activeChars = characters.filter(isCharacterActivelyWorking);
  if (activeChars.length === 0) return [];

  const isFarZoom = camZoom > farZoomThreshold;
  const chosen: ScheduledThoughtBubble[] = [];
  const chosenIds = new Set<string>();

  const toScheduled = (
    char: SiteCharacter,
    opacity: number,
    isPinnedSelection: boolean
  ): ScheduledThoughtBubble => {
    const content = formatWorkerThoughtBubble(char, houses);
    return {
      charId: char.id,
      charName: char.name.split(' ')[0] || char.name,
      roleLabel: char.roleLabel,
      worldX: char.x,
      worldY: 1.55,
      worldZ: char.z,
      icon: content.icon,
      text: content.text,
      tone: content.tone,
      opacity,
      isPinnedSelection,
      isUrgent: content.isUrgent
    };
  };

  // 1. Always show selected or followed character immediately
  const focusId = selectedCharacterId || followedCharacterId;
  if (focusId) {
    const focused = activeChars.find(c => c.id === focusId);
    if (focused) {
      chosen.push(toScheduled(focused, 1, true));
      chosenIds.add(focused.id);
    }
  }

  // 2. Prioritize urgent / blocked workers (visible even at far zoom)
  for (const char of activeChars) {
    if (chosen.length >= maxConcurrent) break;
    if (chosenIds.has(char.id)) continue;
    const content = formatWorkerThoughtBubble(char, houses);
    if (content.isUrgent) {
      chosen.push(toScheduled(char, 1, false));
      chosenIds.add(char.id);
    }
  }

  // 3. At far overview zoom, keep scene clean — do not pop routine bubbles
  if (isFarZoom || chosen.length >= maxConcurrent) {
    return chosen;
  }

  // 3b. Surface 1 active Sims social huddle chat naturally when zoomed in
  const chatting = activeChars.find(
    c => c.isSocialHuddle && c.huddleThoughtText && !chosenIds.has(c.id)
  );
  if (chatting && chosen.length < maxConcurrent) {
    chosen.push(toScheduled(chatting, 0.96, false));
    chosenIds.add(chatting.id);
  }

  // 4. Staggered Sims-style rotation across remaining active workers
  const pool = activeChars.filter(c => !chosenIds.has(c.id));
  if (pool.length === 0) return chosen;

  const cycleSec = 4.2;
  const slotsNeeded = Math.min(maxConcurrent - chosen.length, pool.length);

  for (let slot = 0; slot < slotsNeeded; slot++) {
    const offsetSec = slot * (cycleSec / 2);
    const shiftedTime = Math.max(0, timeSec + offsetSec);
    const cycleIndex = Math.floor(shiftedTime / cycleSec);
    const phaseSec = shiftedTime - cycleIndex * cycleSec;
    const opacity = computePopOpacity(phaseSec, cycleSec);
    if (opacity <= 0.02) continue;

    // Pick deterministic worker for this slot without colliding with another active slot
    let idx = (cycleIndex * slotsNeeded + slot) % pool.length;
    let candidate = pool[idx];
    if (chosenIds.has(candidate.id) && pool.length > 1) {
      idx = (idx + 1) % pool.length;
      candidate = pool[idx];
    }
    if (chosenIds.has(candidate.id)) continue;

    chosen.push(toScheduled(candidate, Number(opacity.toFixed(2)), false));
    chosenIds.add(candidate.id);
  }

  return chosen;
}
