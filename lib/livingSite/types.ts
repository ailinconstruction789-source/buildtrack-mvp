/**
 * Living Construction Site - Type Definitions
 * Represents the decoupled world data model, simulation states,
 * procedural building stages, characters, and navigation.
 */

export type BuildingStageName =
  | 'foundation' // ฐานราก/ตอม่อ
  | 'structure'  // เสาและคาน
  | 'masonry'    // ผนังและงานก่อฉาบ
  | 'roofing'    // โครงสร้างหลังคาและมุงกระเบื้อง
  | 'finishing'  // ประตู หน้าต่าง ทาสี งานสถาปัตย์
  | 'completed'; // บ้านสร้างเสร็จสมบูรณ์

export interface StageProgress {
  foundation: number; // 0 - 100%
  structure: number;  // 0 - 100%
  masonry: number;    // 0 - 100%
  roofing: number;    // 0 - 100%
  finishing: number;  // 0 - 100%
}

export type BusinessState =
  | 'unassigned'         // ยังไม่ได้รับมอบหมาย
  | 'assigned'           // ได้รับมอบหมายแล้ว (รอเริ่ม)
  | 'in_progress'        // กำลังดำเนินการ
  | 'resting'            // กำลังพัก
  | 'waiting_material'   // รอวัสดุ
  | 'waiting_inspection' // รอตอบรับการตรวจ
  | 'inspecting'         // กำลังตรวจงาน
  | 'blocked'            // ติดปัญหา / ดีเฟกต์
  | 'completed';         // เสร็จสมบูรณ์

export type SimulationActivity =
  | 'idle'               // ยืนพัก/พูดคุย
  | 'walking'            // กำลังเดินตามเส้นทางนำทาง A*
  | 'working_trowel'     // ฉาบปูน/ก่ออิฐ
  | 'working_hammer'     // ตอกตะปู/ขึ้นโครงสร้าง/ไม้แบบ
  | 'working_steel'      // ผูกเหล็ก/เชื่อมโครงเหล็ก/ฐานราก
  | 'working_mep'        // เดินท่อ/ระบบไฟฟ้า/ประปา (MEP)
  | 'working_paint'      // ทาสี/งานสถาปัตย์ตกแต่ง
  | 'working_inspect'    // ถือคลิปบอร์ด/ตรวจงาน (QC/วิศวกร/โฟร์แมน)
  | 'resting'            // นั่งพักที่ศาลาพักคนงาน
  | 'waiting_material'   // ยืนรอตรวจสต็อกที่ลานวัสดุ
  | 'blocked_warning';   // ติดขัดมีข้อความเตือน

export type WorkerRole =
  | 'foreman'    // โฟร์แมนควบคุมงาน (หมวกขาว)
  | 'engineer'   // วิศวกรโครงการ (หมวกขาว + แท็บเล็ต)
  | 'qc'         // ฝ่ายตรวจสอบคุณภาพ (หมวกเขียว + คลิปบอร์ด)
  | 'mason'      // ช่างก่อ/ฉาบ (หมวกเหลือง/ส้ม)
  | 'carpenter'  // ช่างไม้/โครงสร้าง (หมวกเหลือง)
  | 'steel'      // ช่างเหล็ก (หมวกเหลือง)
  | 'mep';       // ช่างระบบไฟฟ้า/ประปา (หมวกน้ำเงิน)

export type SiteFreshness = 'fresh' | 'recent' | 'stale' | 'historical';

export type ActivityEventType =
  | 'work'              // รายงานความคืบหน้างานก่อสร้าง
  | 'inspection_req'    // ส่งงาน 100% รอวิศวกร/QC ตรวจ
  | 'inspection_pass'   // ผ่านการตรวจสอบ
  | 'inspection_reject' // ไม่ผ่านการตรวจ / แจ้งแก้ไข
  | 'defect_new'        // เปิดรายการดีเฟกต์ใหม่
  | 'defect_fix'        // กำลังแก้ไขดีเฟกต์
  | 'defect_done';      // ปิดรายการดีเฟกต์

export interface ActivityMarker {
  id: string;
  plotId: string;
  actorId: string;
  actorName: string;
  role: WorkerRole;
  timeStr: string;
  timeIso: string;
  actionText: string;
  reporterName?: string;
  isTeam?: boolean;
}

export interface InspectionQueueItem {
  id: string;
  plotId: string;
  plotName: string;
  taskTemplateId: string;
  taskName: string;
  progress: number;
  latestAction: string;
  statusFor: 'Site Engineer' | 'QC' | 'Rework';
  isRejected: boolean;
  isUrgent: boolean;
  waitDurationText: string;
  reportedAt: string;
  reporterName?: string;
  contractorName?: string;
}

export interface AttentionPoint {
  id: string;
  plotId: string;
  plotName: string;
  type: 'defect' | 'pending_inspection' | 'rework' | 'blocked';
  title: string;
  subtitle: string;
  severity: 'critical' | 'warning' | 'info';
  waitDurationText: string;
  targetTaskId?: string;
  timestamp: string;
}

export interface SiteActivityEvent {
  id: string;
  sourceRecordId: string;
  sourceType: 'task_update' | 'defect' | 'inspection_queue' | 'assignment';
  plotId: string;
  plotName: string;
  taskTemplateId?: string;
  taskName: string;
  // Truthful Actor & Reporter separation:
  actorType: 'person' | 'team';
  actorId: string;
  actorName: string;
  actorRole: WorkerRole;
  actorRoleLabel: string;
  actorColor: string;
  isTeam: boolean;
  teamName?: string;
  reporterName: string;
  reporterRole?: string;
  isUnknownTeam?: boolean;
  // Timestamps (Bangkok UTC+7)
  eventTime: string; // ISO string of event
  reportTime: string; // ISO string of submission
  timeLabel: string; // Formatted 'HH:mm น.'
  dateLabel: string; // 'YYYY-MM-DD' in Asia/Bangkok
  // Action details
  activityType: ActivityEventType;
  actionTitle: string;
  description: string;
  progress?: number;
  isWorkerPresent?: boolean;
  photoUrls: string[];
  freshness: SiteFreshness;
}

export type SiteDisplayMode = 'presentation' | 'inspection';

export interface NavPoint {
  x: number;
  z: number;
}

export interface EntranceGatePlacement {
  x: number;
  z: number;
  rotationY: number;
}

export interface NavNode {
  gx: number;
  gz: number;
  walkable: boolean;
  cost: number;
  type: 'road' | 'path' | 'grass' | 'obstacle' | 'building' | 'workspot' | 'rest' | 'storage';
}

export interface SiteCharacter {
  id: string;
  name: string;
  role: WorkerRole;
  roleLabel: string;
  teamId: string;
  teamName: string;
  color: string;
  currentPlotId?: string;
  targetPlotId?: string;
  // World spatial coordinates
  x: number;
  y: number;
  z: number;
  rotationY: number;
  // Simulation & Business State
  businessState: BusinessState;
  simActivity: SimulationActivity;
  // Navigation
  path: NavPoint[];
  pathIndex: number;
  speed: number;
  targetPos?: NavPoint;
  // Work detail & UI metadata
  taskName: string;
  actionDetail: string;
  speechText: string;
  lastReportTime: string;
  photoUrl?: string;
  isSimulated: boolean;
  reporterName?: string;
  isTeam?: boolean;
  actorType?: 'person' | 'team';
  isUnknownTeam?: boolean;
  freshness?: SiteFreshness;
  sourceEventId?: string;
  /** Whether this character is stationed at a plot's prototype foreman_anchor */
  isPinnedToPrototypeAnchor?: boolean;
  prototypeAnchorPlotId?: string;
  /** Runtime Sims-style social huddle flags (populated during active nearby work chat) */
  isSocialHuddle?: boolean;
  huddlePartnerId?: string;
  huddleThoughtText?: string;
}

export type PrototypeModelKey = 'single_storey_prototype' | 'two_storey_prototype';

export type PrototypeMatchBasis =
  | 'explicit_house_type_id'
  | 'provisional_floor_count'
  | 'unmatched_missing_data'
  | 'unmatched_unknown_house_type'
  | 'unmatched_infrastructure'
  | 'out_of_experiment_scope'
  | 'experiment_disabled';

export type PrototypeMatchConfidence =
  | 'high_explicit_id'
  | 'provisional_floor_count'
  | 'none';

export type PrototypeStageDisplayMode = 'completed_only' | 'prototype_preview';

export interface PrototypeExperimentConfig {
  /** Master toggle for the prototype 3D house experiment (opt-in / reversible) */
  enabled: boolean;
  /**
   * How construction progress stages interact with completed GLB prototype models:
   * - 'completed_only': Only render GLB on plots with currentStage === 'completed' (100%);
   *   keep procedural stage meshes for foundation/structure/masonry/roofing/finishing.
   * - 'prototype_preview': Explicit preview mode to inspect matched prototype exteriors
   *   on experimental plots while preserving true underlying stage/progress data.
   */
  stageMode: PrototypeStageDisplayMode;
  /**
   * Whether to allow provisional matching by verified floor_count (1 or 2) when house_type_id
   * is not in the explicit ID registry. Always flagged clearly as provisional.
   */
  allowProvisionalFloorCountMatch: boolean;
  /** Optional whitelist of plot IDs included in the experiment (null/undefined = all eligible plots in current project) */
  allowedPlotIds?: string[] | null;
}

export interface PrototypeMatchDecision {
  matched: boolean;
  modelKey: PrototypeModelKey | null;
  modelLabel: string;
  assetPath: string | null;
  matchBasis: PrototypeMatchBasis;
  confidence: PrototypeMatchConfidence;
  isProvisionalFloorMatch: boolean;
  shouldRenderInScene: boolean;
  stageDeferredReason: string | null;
  reason: string;
  houseTypeId: string | null;
  houseTypeName: string;
  floorCount: number | null;
}

export interface PrototypeWorldAnchors {
  modelKey: PrototypeModelKey;
  uniformScale: number;
  rotationRad: number;
  facingDirection: 'north' | 'east' | 'south' | 'west';
  entranceLocal: { x: number; y: number; z: number };
  foremanLocal: { x: number; y: number; z: number };
  entranceWorld: { x: number; y: number; z: number };
  foremanWorld: { x: number; y: number; z: number };
  foremanFacingRotationRad: number;
}

export interface PrototypePlotFitReport {
  modelKey: PrototypeModelKey;
  uniformScale: number;
  rawSlabWidthM: number;
  rawSlabDepthM: number;
  rawEnvelopeWidthM: number;
  rawEnvelopeDepthM: number;
  sceneSlabWidth: number;
  sceneSlabDepth: number;
  sceneEnvelopeWidth: number;
  sceneEnvelopeDepth: number;
  plotParcelWidth: number;
  plotParcelDepth: number;
  fitsSlabInParcel: boolean;
  fitsEnvelopeInParcel: boolean;
  exceedsRawNominalDimensions: boolean;
  fitStatusText: string;
}

export interface SiteTeam {
  id: string;
  name: string;
  trade: string;
  leaderName: string;
  leaderRole: WorkerRole;
  color: string;
  assignedPlotId?: string;
  businessState: BusinessState;
  memberCount: number;
}

export type PlotOccupancyVisualStatus =
  | 'unassigned'
  | 'available'
  | 'booked'
  | 'transferred'
  | 'handover'
  | 'rental_pending'
  | 'rented';

export interface HousePlot {
  id: string;
  plotName: string;
  houseType: string;
  houseTypeId?: string | number | null;
  isInfrastructure?: boolean;
  floorCount?: number | null; // 1 = Single storey, 2 = Two storeys, null = Unspecified
  stageDetailsComplete?: boolean; // Truthful flag: whether stage detail has per-floor breakdown
  // 2D Grid cells belonging to this plot parcel
  cells?: { x: number; y: number }[];
  isFragmented?: boolean;
  // Spatial anchor of the plot parcel
  gridX: number;
  gridZ: number;
  worldX: number;
  worldZ: number;
  width: number;
  depth: number;
  rotation: number;
  parcelCenterX?: number;
  parcelCenterZ?: number;
  parcelWidth?: number;
  parcelDepth?: number;
  // Decoupled Building Dimensions (from house_type, NOT plot size)
  buildingWidth?: number;
  buildingDepth?: number;
  isBuildingDimensionEstimated?: boolean;
  buildingDimensionLabel?: string;
  roofColor?: string | number;
  // Placed building world coordinates & relative offsets
  buildingWorldX?: number;
  buildingWorldZ?: number;
  placementOffset?: { x: number; z: number };
  placementRotation?: number;
  facingDirection?: 'north' | 'east' | 'south' | 'west';
  isPlacementValid?: boolean;
  placementViolationText?: string;
  // Construction stage
  currentStage: BuildingStageName;
  stageProgress: StageProgress;
  overallProgress: number; // 0 - 100%
  // Associated entities
  assignedTeamId?: string;
  assignedTeamName?: string;
  activeWorkerIds: string[];
  // Daily activity snapshot (for current selected date)
  todayHasActivity?: boolean;
  todayActionText?: string;
  todayActorName?: string;
  todayIcon?: string;
  defectCount: number;
  defects: {
    id: string;
    title: string;
    severity: 'minor' | 'major' | 'critical';
    status: 'open' | 'in_progress' | 'resolved';
  }[];
  lastUpdateText: string;
  lastUpdateTime: string;
  latestPhotoUrl?: string;
  // Inspection & Exploration cues
  pendingInspections?: InspectionQueueItem[];
  activityMarkers?: ActivityMarker[];
  hasPendingInspection?: boolean;
  hasOpenDefects?: boolean;
  hasRework?: boolean;
  hasPunchListPlan?: boolean;
  hasGrassLandscaped?: boolean;
  occupancyStatus?: PlotOccupancyVisualStatus;
  isSampleHouse?: boolean;
  attentionPriority?: 'critical' | 'warning' | 'info' | null;
  // Access points
  entrancePos: NavPoint;
  workSpots: NavPoint[];
  // Prototype 3D Model Experiment Metadata
  prototypeMatch?: PrototypeMatchDecision;
  prototypeWorldAnchors?: PrototypeWorldAnchors | null;
  prototypePlotFit?: PrototypePlotFitReport | null;
}

export interface GridCellInfo {
  gx: number;
  gy: number;
  worldX: number;
  worldZ: number;
  adj?: { top: boolean; bottom: boolean; left: boolean; right: boolean };
}

export interface SiteFacility {
  id: string;
  name: string;
  type: string;
  worldX: number;
  worldZ: number;
  width: number;
  depth: number;
  isDemo: boolean;
  source: 'demo_facility' | 'project_infrastructure';
  description?: string;
}

export interface SiteEnvironment {
  width: number;
  depth: number;
  gridCols?: number;
  gridRows?: number;
  cellSize?: number;
  scaleMetersPerCell?: number | null;
  scaleLabel?: string;
  isScaleSimulated?: boolean;
  // Real grid cells from mapGrid
  roadCells?: GridCellInfo[];
  parkCells?: GridCellInfo[];
  unassignedCells?: GridCellInfo[];
  demoDecorationsEnabled?: boolean;
  facilities?: SiteFacility[];
  restArea: {
    x: number;
    z: number;
    width: number;
    depth: number;
    label: string;
  };
  storageArea: {
    x: number;
    z: number;
    width: number;
    depth: number;
    label: string;
  };
  entranceGate: {
    x: number;
    z: number;
    label: string;
  };
  roads: {
    startX: number;
    startZ: number;
    endX: number;
    endZ: number;
    width: number;
  }[];
  trees: { x: number; z: number; scale: number }[];
  scaffoldings: { x: number; z: number; plotId: string }[];
  materialPallets: { x: number; z: number; type: 'bricks' | 'rebar' | 'timber' | 'pipes' }[];
}

export interface HousePlacementConfig {
  plotId: string;
  offsetX: number;
  offsetZ: number;
  rotation: number;
  facing: 'north' | 'east' | 'south' | 'west';
}

export interface LivingSiteWorld {
  projectName: string;
  dateStr: string;
  isDemoMode: boolean;
  environment: SiteEnvironment;
  houses: HousePlot[];
  characters: SiteCharacter[];
  teams: SiteTeam[];
  updatedAt: string;
  events?: SiteActivityEvent[];
  attentionPoints?: AttentionPoint[];
  pendingInspections?: InspectionQueueItem[];
}

export type GraphicQuality = 'low' | 'medium' | 'high';
