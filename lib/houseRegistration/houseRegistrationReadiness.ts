import { supabase } from '@/lib/supabase';

export type HouseRegistrationTaskKind = 'aluminum_4_sides' | 'door_back_door';

export type HouseRegistrationSlotKey = 'front' | 'back' | 'left' | 'right' | 'back_door';

export interface HouseRegistrationSlotSpec {
  key: HouseRegistrationSlotKey;
  column:
    | 'front_photo_url'
    | 'back_photo_url'
    | 'left_photo_url'
    | 'right_photo_url'
    | 'back_door_photo_url';
  label: string;
  shortLabel: string;
  taskKind: HouseRegistrationTaskKind;
}

export const ALUMINUM_PHOTO_SLOTS: readonly HouseRegistrationSlotSpec[] = [
  { key: 'front', column: 'front_photo_url', label: 'ด้านหน้าบ้าน', shortLabel: 'ด้านหน้า', taskKind: 'aluminum_4_sides' },
  { key: 'back', column: 'back_photo_url', label: 'ด้านหลังบ้าน', shortLabel: 'ด้านหลัง', taskKind: 'aluminum_4_sides' },
  { key: 'left', column: 'left_photo_url', label: 'ด้านซ้ายบ้าน', shortLabel: 'ด้านซ้าย', taskKind: 'aluminum_4_sides' },
  { key: 'right', column: 'right_photo_url', label: 'ด้านขวาบ้าน', shortLabel: 'ด้านขวา', taskKind: 'aluminum_4_sides' },
];

export const BACK_DOOR_PHOTO_SLOTS: readonly HouseRegistrationSlotSpec[] = [
  {
    key: 'back_door',
    column: 'back_door_photo_url',
    label: 'ติดตั้งประตูด้านหลัง',
    shortLabel: 'ประตูด้านหลัง',
    taskKind: 'door_back_door',
  },
];

export const ALL_HOUSE_REGISTRATION_SLOTS: readonly HouseRegistrationSlotSpec[] = [
  ...ALUMINUM_PHOTO_SLOTS,
  ...BACK_DOOR_PHOTO_SLOTS,
];

export interface PlotHouseRegistrationReadiness {
  plot_id: string;
  project_name: string | null;
  front_photo_url: string | null;
  back_photo_url: string | null;
  left_photo_url: string | null;
  right_photo_url: string | null;
  back_door_photo_url: string | null;
  aluminum_completed_once: boolean;
  back_door_completed_once: boolean;
  aluminum_task_template_id: string | null;
  door_task_template_id: string | null;
  aluminum_submitted_at: string | null;
  aluminum_submitted_by: string | null;
  back_door_submitted_at: string | null;
  back_door_submitted_by: string | null;
  ready_at: string | null;
  notified_at: string | null;
  notified_recipients: string[];
  updated_at?: string;
}

export interface HouseRegistrationRecipient {
  id: string;
  username: string;
  label: string;
  is_active: boolean;
  created_by?: string | null;
  created_at?: string;
}

export const HOUSE_REGISTRATION_NOTIF_MARKER = '[พร้อมขอทะเบียนบ้าน]';

export function isHouseRegistrationNotification(message?: string | null): boolean {
  const text = String(message || '');
  return text.includes(HOUSE_REGISTRATION_NOTIF_MARKER) || text.includes('พร้อมขอทะเบียนบ้าน');
}

/**
 * Matches the two exact construction tasks verified in `task_templates`:
 * 1. "งานหน้าต่าง และประตูอลูมิเนียม" -> 'aluminum_4_sides'
 * 2. "งานติดตั้งบานประตู" -> 'door_back_door'
 * Strictly excludes unrelated door tasks (e.g. ประตูเหล็กเลื่อน, ทาสีรั้วเหล็กและประตูเหล็ก, เทรางประตูเลื่อน).
 */
export function getHouseRegistrationTaskKind(taskName?: string | null): HouseRegistrationTaskKind | null {
  const normalized = String(taskName || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return null;

  if (
    normalized === 'งานหน้าต่าง และประตูอลูมิเนียม' ||
    normalized === 'งานหน้าต่างและประตูอลูมิเนียม' ||
    (/(?:อลูมิเนียม|อะลูมิเนียม)/.test(normalized) &&
      /(?:หน้าต่าง|ประตู)/.test(normalized) &&
      !/(?:ทาสี|รั้ว|เหล็กเลื่อน|ทำความสะอาด)/.test(normalized))
  ) {
    return 'aluminum_4_sides';
  }

  if (
    normalized === 'งานติดตั้งบานประตู' ||
    (normalized.includes('ติดตั้งบานประตู') && !/(?:เหล็ก|รั้ว|เลื่อน|ทาสี)/.test(normalized))
  ) {
    return 'door_back_door';
  }

  return null;
}

export function getSlotsForTaskKind(taskKind: HouseRegistrationTaskKind | null): readonly HouseRegistrationSlotSpec[] {
  if (taskKind === 'aluminum_4_sides') return ALUMINUM_PHOTO_SLOTS;
  if (taskKind === 'door_back_door') return BACK_DOOR_PHOTO_SLOTS;
  return [];
}

export function getReadinessPhotoUrl(
  record: PlotHouseRegistrationReadiness | null | undefined,
  slotKey: HouseRegistrationSlotKey,
): string | null {
  if (!record) return null;
  const spec = ALL_HOUSE_REGISTRATION_SLOTS.find((s) => s.key === slotKey);
  if (!spec) return null;
  const value = record[spec.column];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

export function countReadinessPhotos(record: PlotHouseRegistrationReadiness | null | undefined): {
  aluminumCount: number;
  backDoorCount: number;
  totalCount: number;
  isAllFiveComplete: boolean;
} {
  const aluminumCount = ALUMINUM_PHOTO_SLOTS.filter((s) => Boolean(getReadinessPhotoUrl(record, s.key))).length;
  const backDoorCount = BACK_DOOR_PHOTO_SLOTS.filter((s) => Boolean(getReadinessPhotoUrl(record, s.key))).length;
  const totalCount = aluminumCount + backDoorCount;
  return {
    aluminumCount,
    backDoorCount,
    totalCount,
    isAllFiveComplete: aluminumCount === 4 && backDoorCount === 1,
  };
}

export interface ForemanGateCheckInput {
  isForeman: boolean;
  taskKind: HouseRegistrationTaskKind | null;
  targetProgress: number;
  isWorkerPresent: boolean;
  existingRecord: PlotHouseRegistrationReadiness | null | undefined;
  stagedSlotKeys: ReadonlySet<HouseRegistrationSlotKey>;
}

export interface ForemanGateCheckResult {
  blocked: boolean;
  alreadySatisfiedOnce: boolean;
  missingSlots: HouseRegistrationSlotSpec[];
  message: string;
}

/**
 * Enforces the 100% submission photo gate ONLY for Foreman, and ONLY ONCE per plot/task.
 * If Foreman already submitted the required photos once (and the task was later rejected back to 95%),
 * re-submitting 100% is NOT blocked.
 */
export function checkForemanHouseReg100Gate(input: ForemanGateCheckInput): ForemanGateCheckResult {
  const { isForeman, taskKind, targetProgress, isWorkerPresent, existingRecord, stagedSlotKeys } = input;
  if (!taskKind) {
    return { blocked: false, alreadySatisfiedOnce: false, missingSlots: [], message: '' };
  }

  const alreadySatisfiedOnce =
    taskKind === 'aluminum_4_sides'
      ? Boolean(existingRecord?.aluminum_completed_once) ||
        ALUMINUM_PHOTO_SLOTS.every((s) => Boolean(getReadinessPhotoUrl(existingRecord, s.key)))
      : Boolean(existingRecord?.back_door_completed_once) ||
        Boolean(getReadinessPhotoUrl(existingRecord, 'back_door'));

  const requiredSlots = getSlotsForTaskKind(taskKind);
  const missingSlots = requiredSlots.filter(
    (slot) => !getReadinessPhotoUrl(existingRecord, slot.key) && !stagedSlotKeys.has(slot.key),
  );

  // Only Foreman is locked, only when worker is present, only at 100%, and only if never satisfied before
  if (!isForeman || !isWorkerPresent || targetProgress < 100 || alreadySatisfiedOnce || missingSlots.length === 0) {
    return {
      blocked: false,
      alreadySatisfiedOnce,
      missingSlots: alreadySatisfiedOnce ? [] : missingSlots,
      message: '',
    };
  }

  const missingLabels = missingSlots.map((s) => s.shortLabel).join(', ');
  const message =
    taskKind === 'aluminum_4_sides'
      ? `กรุณาอัปโหลดรูปบ้านครบทั้ง 4 ทิศ (งานอลูมิเนียม) ก่อนส่งงาน 100% (ยังขาด: ${missingLabels})`
      : `กรุณาอัปโหลดรูปงานติดตั้งประตูด้านหลังก่อนส่งงาน 100%`;

  return {
    blocked: true,
    alreadySatisfiedOnce: false,
    missingSlots,
    message,
  };
}

export function formatHouseRegChatCaption(slotKeys: HouseRegistrationSlotKey[]): string {
  if (slotKeys.length === 0) return '';
  const labels = slotKeys
    .map((key) => ALL_HOUSE_REGISTRATION_SLOTS.find((s) => s.key === key)?.shortLabel)
    .filter(Boolean);
  if (labels.length === 0) return '';
  return `📸 รูปขอทะเบียนบ้าน: ${labels.join(', ')}`;
}

function isMissingTableError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('plot_house_registration_readiness') ||
    msg.includes('house_registration_recipients')
  );
}

export async function fetchPlotHouseRegistrationReadiness(
  plotId: string,
): Promise<{ data: PlotHouseRegistrationReadiness | null; tableMissing: boolean }> {
  const { data, error } = await supabase
    .from('plot_house_registration_readiness')
    .select('*')
    .eq('plot_id', plotId)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return { data: null, tableMissing: true };
    }
    throw error;
  }

  return { data: (data as PlotHouseRegistrationReadiness | null) ?? null, tableMissing: false };
}

export async function fetchAllHouseRegistrationReadiness(): Promise<{
  map: Record<string, PlotHouseRegistrationReadiness>;
  tableMissing: boolean;
}> {
  const { data, error } = await supabase.from('plot_house_registration_readiness').select('*');

  if (error) {
    if (isMissingTableError(error)) {
      return { map: {}, tableMissing: true };
    }
    throw error;
  }

  const map: Record<string, PlotHouseRegistrationReadiness> = {};
  for (const row of (data || []) as PlotHouseRegistrationReadiness[]) {
    map[row.plot_id] = row;
  }
  return { map, tableMissing: false };
}

export async function upsertHouseRegistrationPhotos(params: {
  plotId: string;
  projectName?: string | null;
  taskKind: HouseRegistrationTaskKind;
  taskTemplateId?: string | null;
  uploadedBy: string;
  slotUrls: Partial<Record<HouseRegistrationSlotKey, string>>;
  existingRecord?: PlotHouseRegistrationReadiness | null;
}): Promise<{
  record: PlotHouseRegistrationReadiness | null;
  notified: boolean;
  notifiedRecipients: string[];
  tableMissing?: boolean;
}> {
  const { plotId, projectName, taskKind, taskTemplateId, uploadedBy, slotUrls, existingRecord } = params;

  const current =
    existingRecord !== undefined
      ? existingRecord
      : (await fetchPlotHouseRegistrationReadiness(plotId)).data;

  const mergedFront = slotUrls.front ?? current?.front_photo_url ?? null;
  const mergedBack = slotUrls.back ?? current?.back_photo_url ?? null;
  const mergedLeft = slotUrls.left ?? current?.left_photo_url ?? null;
  const mergedRight = slotUrls.right ?? current?.right_photo_url ?? null;
  const mergedBackDoor = slotUrls.back_door ?? current?.back_door_photo_url ?? null;

  const nowIso = new Date().toISOString();
  const hasAll4Aluminum = Boolean(mergedFront && mergedBack && mergedLeft && mergedRight);
  const hasBackDoor = Boolean(mergedBackDoor);

  const payload: Record<string, any> = {
    plot_id: plotId,
    project_name: projectName ?? current?.project_name ?? null,
    front_photo_url: mergedFront,
    back_photo_url: mergedBack,
    left_photo_url: mergedLeft,
    right_photo_url: mergedRight,
    back_door_photo_url: mergedBackDoor,
    aluminum_completed_once: Boolean(current?.aluminum_completed_once) || hasAll4Aluminum,
    back_door_completed_once: Boolean(current?.back_door_completed_once) || hasBackDoor,
    updated_at: nowIso,
  };

  if (taskKind === 'aluminum_4_sides') {
    payload.aluminum_task_template_id = taskTemplateId ? String(taskTemplateId) : current?.aluminum_task_template_id ?? null;
    if (hasAll4Aluminum && !current?.aluminum_submitted_at) {
      payload.aluminum_submitted_at = nowIso;
      payload.aluminum_submitted_by = uploadedBy;
    }
  } else if (taskKind === 'door_back_door') {
    payload.door_task_template_id = taskTemplateId ? String(taskTemplateId) : current?.door_task_template_id ?? null;
    if (hasBackDoor && !current?.back_door_submitted_at) {
      payload.back_door_submitted_at = nowIso;
      payload.back_door_submitted_by = uploadedBy;
    }
  }

  const { data: savedRow, error: upsertError } = await supabase
    .from('plot_house_registration_readiness')
    .upsert(payload, { onConflict: 'plot_id' })
    .select('*')
    .single();

  if (upsertError) {
    if (isMissingTableError(upsertError)) {
      return { record: null, notified: false, notifiedRecipients: [], tableMissing: true };
    }
    throw upsertError;
  }

  let notified = false;
  let notifiedRecipients: string[] = [];
  let finalRecord = savedRow as PlotHouseRegistrationReadiness;

  if (hasAll4Aluminum && hasBackDoor && !finalRecord.notified_at) {
    const { data: rpcData, error: rpcError } = await supabase.rpc('notify_house_registration_ready', {
      p_plot_id: plotId,
      p_triggered_by: uploadedBy,
    });
    if (!rpcError && rpcData && typeof rpcData === 'object') {
      const res = rpcData as { notified?: boolean; recipients?: string[] };
      notified = Boolean(res.notified);
      notifiedRecipients = Array.isArray(res.recipients) ? res.recipients : [];
      if (notified) {
        const refreshed = await fetchPlotHouseRegistrationReadiness(plotId);
        if (refreshed.data) finalRecord = refreshed.data;
      }
    }
  }

  return { record: finalRecord, notified, notifiedRecipients };
}

export async function fetchHouseRegistrationRecipients(): Promise<{
  recipients: HouseRegistrationRecipient[];
  tableMissing: boolean;
}> {
  const { data, error } = await supabase
    .from('house_registration_recipients')
    .select('*')
    .order('username', { ascending: true });

  if (error) {
    if (isMissingTableError(error)) {
      return { recipients: [], tableMissing: true };
    }
    throw error;
  }
  return { recipients: (data || []) as HouseRegistrationRecipient[], tableMissing: false };
}

export async function addHouseRegistrationRecipient(
  username: string,
  createdBy: string,
  label = 'ผู้รับผิดชอบขอทะเบียนบ้าน',
): Promise<HouseRegistrationRecipient> {
  const clean = username.trim();
  if (!clean) throw new Error('กรุณาระบุชื่อผู้ใช้งาน (Username)');
  const { data, error } = await supabase
    .from('house_registration_recipients')
    .upsert(
      { username: clean, label, is_active: true, created_by: createdBy },
      { onConflict: 'username' },
    )
    .select('*')
    .single();

  if (error) throw error;
  return data as HouseRegistrationRecipient;
}

export async function removeHouseRegistrationRecipient(id: string): Promise<void> {
  const { error } = await supabase.from('house_registration_recipients').delete().eq('id', id);
  if (error) throw error;
}
