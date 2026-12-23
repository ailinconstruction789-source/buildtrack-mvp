export type MobileSectionId =
  | 'portfolio'
  | 'pipeline'
  | 'monthly'
  | 'ytd'
  | 'project_chart'
  | 'project_table'
  | 'agent_performance'
  | 'cumulative_charts'
  | 'waiting_details'
  | 'customer_list';

export type DesktopSectionId =
  | 'kpi_row'
  | 'project_chart'
  | 'project_table'
  | 'agent_performance'
  | 'cumulative_charts'
  | 'waiting_details'
  | 'customer_list';

export type DesktopKpiColumnId = 'ytd' | 'monthly' | 'right_stack';
export type DesktopRightCardId = 'pipeline' | 'portfolio';

export interface DashboardLayoutState {
  mobileOrder: MobileSectionId[];
  desktopSections: DesktopSectionId[];
  desktopKpiColumns: DesktopKpiColumnId[];
  desktopRightStack: DesktopRightCardId[];
}

export const DEFAULT_MOBILE_ORDER: readonly MobileSectionId[] = [
  'portfolio',
  'pipeline',
  'monthly',
  'ytd',
  'project_chart',
  'project_table',
  'agent_performance',
  'cumulative_charts',
  'waiting_details',
  'customer_list',
] as const;

export const DEFAULT_DESKTOP_SECTIONS: readonly DesktopSectionId[] = [
  'kpi_row',
  'project_chart',
  'project_table',
  'agent_performance',
  'cumulative_charts',
  'waiting_details',
  'customer_list',
] as const;

export const DEFAULT_DESKTOP_KPI_COLUMNS: readonly DesktopKpiColumnId[] = [
  'ytd',
  'monthly',
  'right_stack',
] as const;

export const DEFAULT_DESKTOP_RIGHT_STACK: readonly DesktopRightCardId[] = [
  'pipeline',
  'portfolio',
] as const;

export const DASHBOARD_SECTION_LABELS: Record<
  MobileSectionId | DesktopSectionId | DesktopKpiColumnId,
  string
> = {
  portfolio: 'สรุปมูลค่าพอร์ตบ้าน',
  pipeline: 'ภาพรวมการโอน & สัญญาเดือนนี้',
  monthly: 'สรุปประจำเดือน',
  ytd: 'ยอดสะสมประจำปี',
  right_stack: 'ภาพรวมโอน & สรุปมูลค่าพอร์ตบ้าน',
  kpi_row: 'แถวการ์ดสรุปภาพรวม (KPI)',
  project_chart: 'กราฟยอดจองและโอนแต่ละโครงการ',
  project_table: 'ตารางสรุปรายโครงการ & กราฟเปรียบเทียบ',
  agent_performance: 'ตารางสรุปผลงานฝ่ายขาย',
  cumulative_charts: 'กราฟยอดสะสมรายเดือน',
  waiting_details: 'รายละเอียดบ้านที่รอโอน (Waiting for Transfer)',
  customer_list: 'รายชื่อลูกค้า (Customer List)',
};

export function createDefaultDashboardLayout(): DashboardLayoutState {
  return {
    mobileOrder: [...DEFAULT_MOBILE_ORDER],
    desktopSections: [...DEFAULT_DESKTOP_SECTIONS],
    desktopKpiColumns: [...DEFAULT_DESKTOP_KPI_COLUMNS],
    desktopRightStack: [...DEFAULT_DESKTOP_RIGHT_STACK],
  };
}

export function normalizeOrder<T extends string>(
  candidate: unknown,
  defaults: readonly T[]
): T[] {
  if (!Array.isArray(candidate)) return [...defaults];
  const validSet = new Set<string>(defaults);
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of candidate) {
    if (typeof item === 'string' && validSet.has(item) && !seen.has(item)) {
      seen.add(item);
      result.push(item as T);
    }
  }
  for (const def of defaults) {
    if (!seen.has(def)) {
      result.push(def);
    }
  }
  return result;
}

export function moveOrderItem<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const nextIndex = index + delta;
  if (index < 0 || index >= list.length || nextIndex < 0 || nextIndex >= list.length) {
    return [...list];
  }
  const copy = [...list];
  const [moved] = copy.splice(index, 1);
  copy.splice(nextIndex, 0, moved);
  return copy;
}

export function reorderOrderItems<T>(list: readonly T[], fromId: T, toId: T): T[] {
  if (fromId === toId) return [...list];
  const fromIdx = list.indexOf(fromId);
  const toIdx = list.indexOf(toId);
  if (fromIdx === -1 || toIdx === -1) return [...list];
  const copy = [...list];
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);
  return copy;
}

export function getDashboardLayoutStorageKey(scope?: string | null): string {
  const safeScope = (scope || 'default').trim() || 'default';
  return `buildtrack:sales-excel-layout:v1:${safeScope}`;
}

export function loadDashboardLayout(scope?: string | null): DashboardLayoutState {
  const fallback = createDefaultDashboardLayout();
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(getDashboardLayoutStorageKey(scope));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      mobileOrder: normalizeOrder(parsed.mobileOrder, DEFAULT_MOBILE_ORDER),
      desktopSections: normalizeOrder(parsed.desktopSections, DEFAULT_DESKTOP_SECTIONS),
      desktopKpiColumns: normalizeOrder(parsed.desktopKpiColumns, DEFAULT_DESKTOP_KPI_COLUMNS),
      desktopRightStack: normalizeOrder(parsed.desktopRightStack, DEFAULT_DESKTOP_RIGHT_STACK),
    };
  } catch {
    return fallback;
  }
}

export function saveDashboardLayout(
  state: DashboardLayoutState,
  scope?: string | null
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      getDashboardLayoutStorageKey(scope),
      JSON.stringify(state)
    );
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
