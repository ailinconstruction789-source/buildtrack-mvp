import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isExternalProject } from '@/lib/projectUtils';
import { isRelevantExecutiveProject } from '@/lib/constructionReportsIndex';
import {
  diffCalendarDays,
  getBangkokDayWindow,
  toBangkokDateString,
  type BangkokDayWindow,
} from './bangkokDate';
import type {
  DailySummaryPhotoFeed,
  DailySummaryPhotoItem,
  DailySummaryReport,
  ProjectConstructionMetrics,
  SalesProjectStockSummary,
  SalesSummaryMetrics,
  TransferScheduleItem,
  UrgentAlertItem,
} from './dailySummaryTypes';
import { buildUnifiedBookingRecords } from './lineBookings';
import { extractValidLinePhotoUrls, formatBangkokTimeLabel } from './linePhotoFlex';

export interface RawProjectRow {
  id?: string | number;
  name?: string | null;
  is_closed?: boolean | null;
  is_external?: boolean | null;
  layout_data?: unknown;
}

export interface RawPlotRow {
  id: string | number;
  plot_name?: string | null;
  project_name?: string | null;
  house_type_id?: string | number | null;
  is_completed?: boolean | null;
  progress?: number | null;
  sale_status?: string | null;
  has_customer?: boolean | null;
  foreman_name?: string | null;
  highlight_note?: string | null;
  rental_program?: string | null;
  current_tenant_name?: string | null;
  lease_start_date?: string | null;
  paused_for_sale_at?: string | null;
  registration_date?: string | null;
  handover_cycle?: number | null;
  handover_status?: string | null;
  handover_completed_at?: string | null;
  handover_foreman_name?: string | null;
  inspection_round1_date?: string | null;
  inspection_round1_status?: string | null;
  inspection_round2_date?: string | null;
  inspection_round2_status?: string | null;
  permit_status?: string | null;
  permit_date?: string | null;
  registration_status?: string | null;
  water_meter_status?: string | null;
  water_meter_date?: string | null;
  water_meter_installed_date?: string | null;
  water_meter_meter_no?: string | null;
  water_meter_image_url?: string | null;
  electric_meter_status?: string | null;
  electric_meter_date?: string | null;
  electric_meter_installed_date?: string | null;
  electric_meter_meter_no?: string | null;
  electric_meter_image_url?: string | null;
}

export interface RawHouseTypeRow {
  id: string | number;
  type_name?: string | null;
  is_infrastructure?: boolean | null;
}

export interface RawRentalContractRow {
  id?: string | number;
  lead_id?: string | number | null;
  plot_id?: string | number | null;
  plot_name?: string | null;
  project_name?: string | null;
  status?: string | null;
  program_type?: string | null;
  rental_program?: string | null;
  tenant_name?: string | null;
  agent_name?: string | null;
  booking_date?: string | null;
  lease_start_date?: string | null;
  lease_end_date?: string | null;
  created_at?: string | null;
}

export interface RawTaskTemplateRow {
  id: string | number;
  house_type_id?: string | number | null;
  task_name?: string | null;
  cost?: number | string | null;
  require_qc?: boolean | null;
  is_progress_counted?: boolean | null;
}

export interface RawAssignmentRow {
  plot_id: string | number;
  task_template_id: string | number;
  current_progress?: number | null;
  is_excluded?: boolean | null;
  latest_action?: string | null;
  latest_role?: string | null;
  latest_update_created_at?: string | null;
}

export interface RawScheduleRow {
  plot_id: string | number;
  task_template_id: string | number;
  planned_start?: string | null;
  planned_end?: string | null;
}

export interface RawTaskUpdateRow {
  plot_id: string | number;
  task_template_id: string | number;
  progress?: number | null;
  action?: string | null;
  role?: string | null;
  created_at: string;
  is_worker_present?: boolean | null;
  image_url?: string | string[] | null;
  updated_by?: string | null;
  created_by?: string | null;
  username?: string | null;
}

export interface RawInspectionQueueRow {
  plot_id: string | number;
  task_template_id: string | number;
  project_name?: string | null;
  task_name?: string | null;
  foreman?: string | null;
  isUrgent?: boolean | null;
  statusFor?: string | null;
  created_at?: string | null;
}

export interface RawQcInspectionRow {
  id?: string;
  plot_id: string | number;
  task_template_id: string | number;
  document_status?: string | null;
  inspection_result?: string | null;
  overall_result?: string | null;
  submitted_at?: string | null;
  approved_at?: string | null;
  inspected_at?: string | null;
  created_at?: string | null;
  photo_urls?: string[] | string | null;
  inspector_name?: string | null;
  submitted_by?: string | null;
}

export interface RawQcLeaveRow {
  id?: string;
  applicant_username?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  status?: string | null;
}

export interface RawDefectRow {
  id?: string;
  plot_id: string | number;
  description?: string | null;
  status?: string | null;
  created_at?: string | null;
  planned_start?: string | null;
  planned_end?: string | null;
  progress?: number | null;
  foreman_name?: string | null;
  defect_stage?: string | null;
  handover_cycle?: number | null;
  inspection_round?: number | null;
  image_url?: string | string[] | null;
  reporter_name?: string | null;
  reported_by?: string | null;
}

export interface RawDefectUpdateRow {
  id?: string | number;
  defect_id?: string | number | null;
  plot_id?: string | number | null;
  progress?: number | null;
  note?: string | null;
  action?: string | null;
  created_by?: string | null;
  image_urls?: string | string[] | null;
  image_url?: string | string[] | null;
  created_at?: string | null;
}

export interface RawMaterialRequestRow {
  id?: string;
  plot_id: string | number;
  status?: string | null;
  requested_at?: string | null;
}

export interface RawLeadRow {
  id: string | number;
  project_name?: string | null;
  customer_name?: string | null;
  agent_name?: string | null;
  closing_agent?: string | null;
  created_by_agent?: string | null;
  status?: string | null;
  crm_status?: string | null;
  auto_status?: string | null;
  lost_reason?: string | null;
  lost_reason_detail?: string | null;
  notes?: string | null;
  expected_transfer_date?: string | null;
  deal_type?: string | null;
  rental_program?: string | null;
  rental_status?: string | null;
  rental_start_date?: string | null;
  active_rental_contract_id?: string | null;
  lead_date?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  contacted_date?: string | null;
  appointment_date?: string | null;
  actual_visit_date?: string | null;
  booking_date?: string | null;
  booking_amount?: number | string | null;
  contract_date?: string | null;
  loan_approved_date?: string | null;
  transferred_date?: string | null;
  cancelled_at?: string | null;
  cancelled_date?: string | null;
  interested_plot_id?: string | number | null;
  interested_plot_name?: string | null;
}

export interface RawSaleRow {
  id: string | number;
  lead_id?: string | number | null;
  plot_id?: string | number | null;
  plot_name?: string | null;
  project_name?: string | null;
  customer_name?: string | null;
  agent_name?: string | null;
  owner_name?: string | null;
  contract_status?: string | null;
  crm_stage?: string | null;
  bank_status?: string | null;
  notes?: string | null;
  booking_route?: string | null;
  booked_at?: string | null;
  deal_type?: string | null;
  rental_program?: string | null;
  rental_status?: string | null;
  rental_start_date?: string | null;
  contract_date?: string | null;
  expected_transfer_date?: string | null;
  transferred_at?: string | null;
  cancelled_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface RawLeadVisitRow {
  id?: string | number;
  lead_id?: string | number | null;
  project_name?: string | null;
  visit_date?: string | null;
  visited_at?: string | null;
  created_at?: string | null;
}

export interface RawCustomerVoiceRow {
  id?: string | number;
  project_name?: string | null;
  customer_name?: string | null;
  survey_date?: string | null;
  created_at?: string | null;
  score_average?: number | string | null;
}

export interface DailySummaryRawData {
  projects: RawProjectRow[];
  plots: RawPlotRow[];
  houseTypes?: RawHouseTypeRow[];
  rentalContracts?: RawRentalContractRow[];
  taskTemplates: RawTaskTemplateRow[];
  assignments: RawAssignmentRow[];
  schedules: RawScheduleRow[];
  todayUpdates: RawTaskUpdateRow[];
  recentUpdatesBeforeToday: RawTaskUpdateRow[];
  inspectionQueue: RawInspectionQueueRow[];
  qcInspections: RawQcInspectionRow[];
  qcLeaves: RawQcLeaveRow[];
  defects: RawDefectRow[];
  defectUpdates?: RawDefectUpdateRow[];
  materialRequests: RawMaterialRequestRow[];
  leads: RawLeadRow[];
  sales: RawSaleRow[];
  leadVisits: RawLeadVisitRow[];
  customerVoices: RawCustomerVoiceRow[];
}

export interface DailySummaryOptions {
  reportDate?: string | Date;
  projectFilter?: string | null;
  appUrl?: string | null;
}

/**
 * Creates a server-side Supabase client for cron/webhook tasks.
 * Prefers SUPABASE_SERVICE_ROLE_KEY so server-side aggregation can read all tables regardless of RLS.
 */
export function createLineSummarySupabaseClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error('Missing Supabase credentials (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)');
  }
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

interface FilterableQuery<T> {
  eq(column: string, value: unknown): FilterableQuery<T>;
  gte(column: string, value: unknown): FilterableQuery<T>;
  lte(column: string, value: unknown): FilterableQuery<T>;
  lt(column: string, value: unknown): FilterableQuery<T>;
  in(column: string, values: unknown[]): FilterableQuery<T>;
  order(column: string, options?: { ascending?: boolean }): FilterableQuery<T>;
  range(from: number, to: number): PromiseLike<{ data: T[] | null; error: { code?: string; message: string } | null }>;
}

function isMissingColumnError(error: { code?: string; message: string }): boolean {
  const msg = String(error.message || '').toLowerCase();
  const code = String(error.code || '');
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('column') && msg.includes('does not exist')) ||
    (msg.includes('could not find') && msg.includes('column'))
  );
}

async function fetchAllRows<T>(
  supabase: SupabaseClient,
  table: string,
  select: string,
  options?: {
    optional?: boolean;
    fallbackSelect?: string;
    orderBy?: string;
    ascending?: boolean;
    applyFilter?: (query: FilterableQuery<T>) => FilterableQuery<T>;
    chunkSize?: number;
  },
): Promise<T[]> {
  const chunkSize = options?.chunkSize ?? 1000;
  const fallbackSelect = options?.fallbackSelect ?? '*';
  let activeSelect = select;
  let activeOrderBy = options?.orderBy;
  const ascending = options?.ascending ?? false;
  let rows: T[] = [];
  let from = 0;

  while (true) {
    let query = supabase.from(table).select(activeSelect) as unknown as FilterableQuery<T>;
    if (options?.applyFilter) {
      query = options.applyFilter(query);
    }
    if (activeOrderBy) {
      query = query.order(activeOrderBy, { ascending });
      if (activeOrderBy !== 'id') {
        query = query.order('id', { ascending });
      }
    }

    const { data, error } = await query.range(from, from + chunkSize - 1);
    if (error) {
      if (activeOrderBy && isMissingColumnError(error) && error.message.includes(activeOrderBy)) {
        activeOrderBy = undefined;
        rows = [];
        from = 0;
        continue;
      }
      // If a specific optional column does not exist on this DB, retry with fallbackSelect ('*')
      if (activeSelect !== fallbackSelect && isMissingColumnError(error)) {
        activeSelect = fallbackSelect;
        rows = [];
        from = 0;
        continue;
      }
      if (options?.optional) {
        return [];
      }
      throw new Error(`Failed querying ${table}: ${error.message}`);
    }

    const batch = Array.isArray(data) ? data : [];
    rows.push(...batch);
    if (batch.length < chunkSize) break;
    from += chunkSize;
  }

  return rows;
}

async function safeSelectProjects(supabase: SupabaseClient): Promise<RawProjectRow[]> {
  const { data, error } = await supabase
    .from('projects')
    .select('name, is_closed, is_external, layout_data');
  if (!error && data) return data as RawProjectRow[];

  // Fallback to '*' if optional columns (e.g. is_external / is_closed) differ on this DB
  const fallback = await supabase.from('projects').select('*');
  if (fallback.error) throw new Error(`Failed querying projects: ${fallback.error.message}`);
  return (fallback.data || []) as RawProjectRow[];
}

export function isPlotCompleted(plot: RawPlotRow): boolean {
  return Boolean(plot?.is_completed) || plot?.sale_status === 'transferred';
}

export function isDefectOpen(defect: RawDefectRow): boolean {
  const status = String(defect?.status || '').toLowerCase().trim();
  return !['resolved', 'closed', 'completed', 'done', 'cancelled'].includes(status);
}

export function isCancelledStatus(status: unknown, crmStatus?: unknown): boolean {
  const s = String(status || '').toLowerCase();
  const c = String(crmStatus || '').toLowerCase();
  return (
    s.includes('cancel') ||
    s.includes('lost') ||
    c.includes('ยกเลิก') ||
    c.includes('lost') ||
    c.includes('ยุติ')
  );
}

export function isTransferredStatus(status: unknown, crmStatus?: unknown, crmStage?: unknown): boolean {
  const s = String(status || '').toLowerCase();
  const c = String(crmStatus || '').toLowerCase();
  const st = String(crmStage || '').toLowerCase();
  return (
    s === 'transferred' ||
    s === 'handover' ||
    st === 'transferred' ||
    st === 'handover' ||
    c.includes('โอนกรรมสิทธิ์') ||
    c.includes('transferred')
  );
}

export function computeTaskPlannedProgress(plannedStart: unknown, plannedEnd: unknown, todayStr: string): number {
  const startStr = toBangkokDateString(plannedStart as string | null);
  const endStr = toBangkokDateString(plannedEnd as string | null);
  if (!startStr || !endStr) return 0;
  if (todayStr >= endStr) return 100;
  if (todayStr <= startStr) return 0;
  const totalDays = diffCalendarDays(startStr, endStr);
  if (totalDays <= 0) return 100;
  const elapsedDays = diffCalendarDays(startStr, todayStr);
  return Math.max(0, Math.min(100, (elapsedDays / totalDays) * 100));
}

function isQcApprovalAction(action: string): boolean {
  return (
    action.includes('QC อนุมัติ') ||
    action.includes('QC ผ่าน') ||
    action.includes('PE อนุมัติ') ||
    (action.includes('QC') && (action.includes('อนุมัติ') || action.includes('ผ่าน')))
  );
}

function isQcRejectionAction(action: string): boolean {
  return (
    action.includes('ไม่อนุมัติ') ||
    action.includes('ไม่ผ่าน') ||
    action.includes('แจ้งแก้ไข') ||
    action.includes('ตีกลับ')
  );
}

export function buildInspectionQueueFallback(
  assignments: RawAssignmentRow[],
  plotById: Map<string, RawPlotRow>,
): RawInspectionQueueRow[] {
  const items: RawInspectionQueueRow[] = [];
  for (const a of assignments) {
    if (a.is_excluded) continue;
    const plot = plotById.get(String(a.plot_id));
    if (!plot) continue;
    const progress = Number(a.current_progress) || 0;
    const action = String(a.latest_action || '');
    const role = String(a.latest_role || '');

    let statusFor: string | null = null;
    if (progress === 100 && (action === 'ส่งงาน 100%' || role === 'Foreman')) {
      statusFor = 'Site Engineer';
    } else if (progress === 100 && action === 'Site Engineer อนุมัติ') {
      statusFor = 'QC';
    } else if (progress === 95 && isQcRejectionAction(action)) {
      statusFor = 'Rework';
    }

    if (statusFor) {
      items.push({
        plot_id: a.plot_id,
        task_template_id: a.task_template_id,
        project_name: plot.project_name,
        foreman: plot.foreman_name,
        statusFor,
        created_at: a.latest_update_created_at,
      });
    }
  }
  return items;
}

function emptyConstructionMetrics(projectName: string): ProjectConstructionMetrics {
  return {
    projectName,
    totalPlots: 0,
    activePlots: 0,
    completedPlots: 0,
    actualProgressPct: 0,
    plannedProgressPct: 0,
    variancePct: 0,
    todayDeltaPct: 0,
    delayedPlots: 0,
    plotsWithWorkersToday: 0,
    plotsWithoutWorkersToday: 0,
    plotsUpdatedToday: 0,
    qcEnteredToday: 0,
    qcInspectedToday: 0,
    qcPassedToday: 0,
    qcRejectedToday: 0,
    qcBacklogTotal: 0,
    qcBacklogOverdue3Days: 0,
    sePendingCount: 0,
    reworkPendingCount: 0,
    pePendingCount: 0,
  };
}

export function normalizeProjectKey(name: unknown): string {
  return String(name || '').trim().replace(/\s+/g, '').toLowerCase();
}

/** Natural Thai numeric comparison for project names (e.g. ไอลิน 3 < ไอลิน 4 < ไอลิน6 < โยริว). */
export function compareProjectName(a: string | null | undefined, b: string | null | undefined): number {
  const cleanA = String(a || '').trim().replace(/\s+/g, '');
  const cleanB = String(b || '').trim().replace(/\s+/g, '');
  return cleanA.localeCompare(cleanB, 'th', { numeric: true, sensitivity: 'base' });
}

/** Natural numeric comparison for plot labels (e.g. 2 < 6 < 9 < 10 < 52, A-2 < A-12). */
export function comparePlotLabel(a: string | null | undefined, b: string | null | undefined): number {
  const cleanA = String(a || '').trim();
  const cleanB = String(b || '').trim();
  return cleanA.localeCompare(cleanB, 'th', { numeric: true, sensitivity: 'base' });
}

/** Sorts items consistently by project name (natural Thai) then plot label (natural numeric). */
export function compareProjectPlot(
  a: { projectName?: string | null; plotLabel?: string | null },
  b: { projectName?: string | null; plotLabel?: string | null },
): number {
  return compareProjectName(a.projectName, b.projectName) || comparePlotLabel(a.plotLabel, b.plotLabel);
}

/**
 * Pure computation engine: converts raw Supabase rows into a structured DailySummaryReport.
 * - Construction & QC scope: active commercial projects from ไอลิน 6 onwards (excludes legacy, closed, and external sites).
 * - Sales scope: all open commercial projects with remaining unsold/pending-transfer plots (excludes closed & external sites).
 * Exported for deterministic unit testing.
 */
export function computeDailySummaryReport(
  raw: DailySummaryRawData,
  options: DailySummaryOptions = {},
): DailySummaryReport {
  const window: BangkokDayWindow = getBangkokDayWindow(options.reportDate);
  const projectFilter = options.projectFilter?.trim() || null;
  const projectFilterKey = projectFilter ? normalizeProjectKey(projectFilter) : null;

  // 1A. Construction & QC scope: active commercial projects from ไอลิน 6 onwards
  const constructionProjects = (raw.projects || []).filter((proj) => {
    if (!proj?.name) return false;
    if (projectFilterKey) return normalizeProjectKey(proj.name) === projectFilterKey;
    if (proj.is_closed) return false;
    if (!isRelevantExecutiveProject(proj.name)) return false;
    if (isExternalProject(proj)) return false;
    return true;
  });

  const activeProjectNames = new Set(constructionProjects.map((p) => String(p.name)));
  if (activeProjectNames.size === 0 && projectFilter) {
    activeProjectNames.add(projectFilter);
  }
  const constructionProjectKeys = new Set(Array.from(activeProjectNames).map(normalizeProjectKey));

  // 1B. Sales scope: all open non-external projects that still have unsold / non-transferred plots
  const openCommercialProjects = (raw.projects || []).filter((proj) => {
    if (!proj?.name) return false;
    if (projectFilterKey) return normalizeProjectKey(proj.name) === projectFilterKey;
    if (proj.is_closed) return false;
    if (isExternalProject(proj)) return false;
    return true;
  });

  const salesStockByProject: SalesProjectStockSummary[] = [];
  for (const proj of openCommercialProjects) {
    const pName = String(proj.name);
    const pKey = normalizeProjectKey(pName);
    const projPlots = (raw.plots || []).filter((pl) => normalizeProjectKey(pl.project_name) === pKey);
    const totalPlots = projPlots.length;
    const transferredPlots = projPlots.filter((pl) => isPlotCompleted(pl)).length;
    const remainingPlots = Math.max(0, totalPlots - transferredPlots);

    // Include if it still has plots remaining to sell/transfer, or is an active construction project / explicitly filtered
    if (remainingPlots > 0 || constructionProjectKeys.has(pKey) || projectFilterKey !== null) {
      salesStockByProject.push({
        projectName: pName,
        totalPlots,
        transferredPlots,
        remainingPlots,
      });
    }
  }
  // Sort sales projects by remaining plots descending, then Thai name
  salesStockByProject.sort(
    (a, b) => b.remainingPlots - a.remainingPlots || a.projectName.localeCompare(b.projectName, 'th'),
  );

  const salesProjectNames = new Set(salesStockByProject.map((p) => p.projectName));
  if (salesProjectNames.size === 0 && projectFilter) {
    salesProjectNames.add(projectFilter);
  }
  const salesProjectKeys = new Set(Array.from(salesProjectNames).map(normalizeProjectKey));
  const totalRemainingPlots = salesStockByProject.reduce((sum, p) => sum + p.remainingPlots, 0);

  // Scoped plots for Construction (ไอลิน 6+) vs Sales (all open commercial projects with remaining stock)
  const scopedPlots = (raw.plots || []).filter((p) =>
    constructionProjectKeys.has(normalizeProjectKey(p.project_name)),
  );
  const plotById = new Map<string, RawPlotRow>();
  for (const plot of scopedPlots) {
    plotById.set(String(plot.id), plot);
  }

  const salesPlotById = new Map<string, RawPlotRow>();
  for (const plot of raw.plots || []) {
    const pKey = normalizeProjectKey(plot.project_name);
    if (salesProjectKeys.has(pKey) || constructionProjectKeys.has(pKey)) {
      salesPlotById.set(String(plot.id), plot);
    }
  }

  // Group templates by house_type_id
  const templatesByHouseType = new Map<string, RawTaskTemplateRow[]>();
  for (const t of raw.taskTemplates || []) {
    const htId = String(t.house_type_id);
    const list = templatesByHouseType.get(htId);
    if (list) list.push(t);
    else templatesByHouseType.set(htId, [t]);
  }

  // Index assignments & schedules by plot_id -> task_template_id (for both construction & sales plots)
  const assignmentByPlotTask = new Map<string, RawAssignmentRow>();
  for (const a of raw.assignments || []) {
    if (!salesPlotById.has(String(a.plot_id))) continue;
    assignmentByPlotTask.set(`${a.plot_id}::${a.task_template_id}`, a);
  }

  const scheduleByPlotTask = new Map<string, RawScheduleRow>();
  for (const s of raw.schedules || []) {
    if (!plotById.has(String(s.plot_id))) continue;
    scheduleByPlotTask.set(`${s.plot_id}::${s.task_template_id}`, s);
  }

  // Track latest progress before today (for calculating today's progress delta)
  const latestProgressBeforeToday = new Map<string, { progress: number; time: number }>();
  for (const u of raw.recentUpdatesBeforeToday || []) {
    if (!plotById.has(String(u.plot_id))) continue;
    const tMs = Date.parse(u.created_at);
    if (!Number.isFinite(tMs) || tMs >= window.startMs) continue;
    const key = `${u.plot_id}::${u.task_template_id}`;
    const prev = latestProgressBeforeToday.get(key);
    if (!prev || tMs > prev.time) {
      latestProgressBeforeToday.set(key, { progress: Number(u.progress) || 0, time: tMs });
    }
  }

  // Today's updates scoped to active plots and within Bangkok today
  const scopedTodayUpdates = (raw.todayUpdates || []).filter((u) => {
    if (!plotById.has(String(u.plot_id))) return false;
    const dStr = toBangkokDateString(u.created_at);
    return dStr === window.dateStr;
  });

  const tasksUpdatedToday = new Set<string>();
  const tasksWithWorkProgressToday = new Set<string>();
  for (const u of scopedTodayUpdates) {
    const key = `${u.plot_id}::${u.task_template_id}`;
    tasksUpdatedToday.add(key);
    const action = String(u.action || '');
    const role = String(u.role || '');
    const isReviewOnlyAction =
      role === 'QC' ||
      role === 'PE' ||
      action === 'Site Engineer อนุมัติ' ||
      isQcApprovalAction(action) ||
      isQcRejectionAction(action);
    if (!isReviewOnlyAction) {
      tasksWithWorkProgressToday.add(key);
    }
  }

  // Compute plot-level actual, planned, and start-of-day progress
  interface PlotProgressStat {
    plot: RawPlotRow;
    actualPct: number;
    plannedPct: number;
    startOfDayPct: number;
    weight: number;
    isDelayed: boolean;
    isCompleted: boolean;
  }

  const plotStats = new Map<string, PlotProgressStat>();
  for (const plot of scopedPlots) {
    const plotId = String(plot.id);
    const templates = templatesByHouseType.get(String(plot.house_type_id)) || [];

    let totalCost = 0;
    let weightedActual = 0;
    let weightedPlanned = 0;
    let weightedStartOfDay = 0;
    let countedTasks = 0;

    for (const tmpl of templates) {
      if (tmpl.is_progress_counted === false) continue;
      const key = `${plotId}::${tmpl.id}`;
      const assign = assignmentByPlotTask.get(key);
      if (assign?.is_excluded) continue;

      countedTasks++;
      const cost = Number(tmpl.cost) > 0 ? Number(tmpl.cost) : 1;
      const actualProg = Number(assign?.current_progress) || 0;
      const sched = scheduleByPlotTask.get(key);
      const plannedProg = sched
        ? computeTaskPlannedProgress(sched.planned_start, sched.planned_end, window.dateStr)
        : 0;

      // Estimate progress at 00:00 today
      let startProg = actualProg;
      if (tasksUpdatedToday.has(key)) {
        const before = latestProgressBeforeToday.get(key);
        if (before) {
          startProg = before.progress;
        } else if (tasksWithWorkProgressToday.has(key)) {
          startProg = 0;
        }
      }

      totalCost += cost;
      weightedActual += actualProg * cost;
      weightedPlanned += plannedProg * cost;
      weightedStartOfDay += startProg * cost;
    }

    const completed = isPlotCompleted(plot);
    const actualPct =
      totalCost > 0
        ? weightedActual / totalCost
        : completed
          ? 100
          : Number(plot.progress) || 0;
    const plannedPct = totalCost > 0 ? weightedPlanned / totalCost : completed ? 100 : 0;
    const startOfDayPct = totalCost > 0 ? weightedStartOfDay / totalCost : actualPct;

    const isDelayed =
      !completed &&
      plot.sale_status !== 'ready_for_sale' &&
      actualPct < 100 &&
      countedTasks > 0 &&
      plannedPct > 0 &&
      actualPct + 0.5 < plannedPct;

    plotStats.set(plotId, {
      plot,
      actualPct,
      plannedPct,
      startOfDayPct,
      weight: totalCost > 0 ? totalCost : 1,
      isDelayed,
      isCompleted: completed || actualPct >= 100,
    });
  }

  // Worker presence per plot today
  const workerPresentByPlot = new Map<string, boolean>();
  for (const u of scopedTodayUpdates) {
    const plotId = String(u.plot_id);
    const present = u.is_worker_present !== false;
    if (present || !workerPresentByPlot.has(plotId)) {
      workerPresentByPlot.set(plotId, present);
    }
  }

  // Inspection queue (prefer vw_inspection_queue, fallback to assignments)
  const queueRows =
    raw.inspectionQueue && raw.inspectionQueue.length > 0
      ? raw.inspectionQueue.filter((q) => plotById.has(String(q.plot_id)))
      : buildInspectionQueueFallback(raw.assignments || [], plotById);

  // QC inspections pending PE & today's form submissions
  const scopedQcInspections = (raw.qcInspections || []).filter((qi) =>
    plotById.has(String(qi.plot_id)),
  );

  // Count QC events today from task_updates (deduplicated per plot+task+outcome)
  const qcEnteredKeysByProject = new Map<string, Set<string>>();
  const qcPassedKeysByProject = new Map<string, Set<string>>();
  const qcRejectedKeysByProject = new Map<string, Set<string>>();

  const addKey = (map: Map<string, Set<string>>, proj: string, key: string) => {
    let set = map.get(proj);
    if (!set) {
      set = new Set();
      map.set(proj, set);
    }
    set.add(key);
  };

  for (const u of scopedTodayUpdates) {
    const plot = plotById.get(String(u.plot_id));
    if (!plot) continue;
    const projName = String(plot.project_name);
    const taskKey = `${u.plot_id}::${u.task_template_id}`;
    const action = String(u.action || '');
    const role = String(u.role || '');

    if (action === 'Site Engineer อนุมัติ') {
      addKey(qcEnteredKeysByProject, projName, taskKey);
    }

    if (role === 'QC' || role === 'PE' || action.includes('QC') || action.includes('PE อนุมัติ')) {
      if (isQcRejectionAction(action)) {
        addKey(qcRejectedKeysByProject, projName, taskKey);
      } else if (isQcApprovalAction(action)) {
        addKey(qcPassedKeysByProject, projName, taskKey);
      }
    }
  }

  for (const qi of scopedQcInspections) {
    const plot = plotById.get(String(qi.plot_id));
    if (!plot) continue;
    const inspectedDay = toBangkokDateString(
      qi.submitted_at || qi.approved_at || qi.inspected_at || qi.created_at,
    );
    if (inspectedDay !== window.dateStr) continue;
    if (qi.document_status === 'draft') continue;
    const projName = String(plot.project_name);
    const taskKey = `${qi.plot_id}::${qi.task_template_id}`;
    const result = qi.inspection_result ?? qi.overall_result;
    if (result === 'failed' || qi.document_status === 'rejected') {
      addKey(qcRejectedKeysByProject, projName, taskKey);
    } else if (result === 'passed' || qi.document_status === 'approved') {
      addKey(qcPassedKeysByProject, projName, taskKey);
    }
  }

  // Aggregate construction metrics per project
  const projectsList = Array.from(activeProjectNames).sort(compareProjectName);
  const projectsConstruction: ProjectConstructionMetrics[] = [];

  let overallWeight = 0;
  let overallActualSum = 0;
  let overallPlannedSum = 0;
  let overallStartSum = 0;
  const overall = emptyConstructionMetrics('ภาพรวมทุกโครงการ');

  const threeDaysMs = 3 * 86_400_000;
  const referenceNowMs = window.endMs;

  for (const projName of projectsList) {
    const m = emptyConstructionMetrics(projName);
    let projWeight = 0;
    let projActualSum = 0;
    let projPlannedSum = 0;
    let projStartSum = 0;

    for (const stat of plotStats.values()) {
      if (String(stat.plot.project_name) !== projName) continue;
      m.totalPlots++;
      if (stat.isCompleted) m.completedPlots++;
      else m.activePlots++;

      if (stat.isDelayed) m.delayedPlots++;

      projWeight += stat.weight;
      projActualSum += stat.actualPct * stat.weight;
      projPlannedSum += stat.plannedPct * stat.weight;
      projStartSum += stat.startOfDayPct * stat.weight;

      const plotId = String(stat.plot.id);
      if (workerPresentByPlot.has(plotId)) {
        m.plotsUpdatedToday++;
        if (workerPresentByPlot.get(plotId)) m.plotsWithWorkersToday++;
        else m.plotsWithoutWorkersToday++;
      }
    }

    if (projWeight > 0) {
      m.actualProgressPct = projActualSum / projWeight;
      m.plannedProgressPct = projPlannedSum / projWeight;
      m.variancePct = m.actualProgressPct - m.plannedProgressPct;
      m.todayDeltaPct = Math.max(0, m.actualProgressPct - projStartSum / projWeight);
    }

    overallWeight += projWeight;
    overallActualSum += projActualSum;
    overallPlannedSum += projPlannedSum;
    overallStartSum += projStartSum;

    const enteredSet = qcEnteredKeysByProject.get(projName);
    const passedSet = qcPassedKeysByProject.get(projName);
    const rejectedSet = qcRejectedKeysByProject.get(projName);
    m.qcEnteredToday = enteredSet?.size || 0;
    m.qcPassedToday = passedSet?.size || 0;
    m.qcRejectedToday = rejectedSet?.size || 0;
    const inspectedUnion = new Set<string>([
      ...(passedSet ? Array.from(passedSet) : []),
      ...(rejectedSet ? Array.from(rejectedSet) : []),
    ]);
    m.qcInspectedToday = inspectedUnion.size;

    for (const q of queueRows) {
      const plot = plotById.get(String(q.plot_id));
      if (!plot || String(plot.project_name) !== projName) continue;
      if (q.statusFor === 'QC') {
        m.qcBacklogTotal++;
        const createdMs = Date.parse(q.created_at || '');
        if (Number.isFinite(createdMs) && referenceNowMs - createdMs >= threeDaysMs) {
          m.qcBacklogOverdue3Days++;
        }
      } else if (q.statusFor === 'Site Engineer') {
        m.sePendingCount++;
      } else if (q.statusFor === 'Rework') {
        m.reworkPendingCount++;
      }
    }

    for (const qi of scopedQcInspections) {
      const plot = plotById.get(String(qi.plot_id));
      if (!plot || String(plot.project_name) !== projName) continue;
      if (qi.document_status === 'pending_pe') {
        m.pePendingCount++;
      }
    }

    overall.totalPlots += m.totalPlots;
    overall.activePlots += m.activePlots;
    overall.completedPlots += m.completedPlots;
    overall.delayedPlots += m.delayedPlots;
    overall.plotsWithWorkersToday += m.plotsWithWorkersToday;
    overall.plotsWithoutWorkersToday += m.plotsWithoutWorkersToday;
    overall.plotsUpdatedToday += m.plotsUpdatedToday;
    overall.qcEnteredToday += m.qcEnteredToday;
    overall.qcInspectedToday += m.qcInspectedToday;
    overall.qcPassedToday += m.qcPassedToday;
    overall.qcRejectedToday += m.qcRejectedToday;
    overall.qcBacklogTotal += m.qcBacklogTotal;
    overall.qcBacklogOverdue3Days += m.qcBacklogOverdue3Days;
    overall.sePendingCount += m.sePendingCount;
    overall.reworkPendingCount += m.reworkPendingCount;
    overall.pePendingCount += m.pePendingCount;

    if (m.totalPlots > 0 || projectFilter) {
      projectsConstruction.push(m);
    }
  }

  if (overallWeight > 0) {
    overall.actualProgressPct = overallActualSum / overallWeight;
    overall.plannedProgressPct = overallPlannedSum / overallWeight;
    overall.variancePct = overall.actualProgressPct - overall.plannedProgressPct;
    overall.todayDeltaPct = Math.max(0, overall.actualProgressPct - overallStartSum / overallWeight);
  }

  // 2. Open defects per plot (across both construction & sales projects for accurate transfer readiness & alerts)
  const openDefectsByPlot = new Map<string, number>();
  for (const d of raw.defects || []) {
    if (!salesPlotById.has(String(d.plot_id))) continue;
    if (!isDefectOpen(d)) continue;
    const pid = String(d.plot_id);
    openDefectsByPlot.set(pid, (openDefectsByPlot.get(pid) || 0) + 1);
  }

  const computeActualProgressForPlot = (plot: RawPlotRow | null | undefined): number => {
    if (!plot) return 0;
    const cached = plotStats.get(String(plot.id));
    if (cached) return cached.actualPct;
    const templates = templatesByHouseType.get(String(plot.house_type_id)) || [];
    let totalCost = 0;
    let weightedActual = 0;
    for (const tmpl of templates) {
      if (tmpl.is_progress_counted === false) continue;
      const assign = assignmentByPlotTask.get(`${plot.id}::${tmpl.id}`);
      if (assign?.is_excluded) continue;
      const cost = Number(tmpl.cost) > 0 ? Number(tmpl.cost) : 1;
      totalCost += cost;
      weightedActual += (Number(assign?.current_progress) || 0) * cost;
    }
    if (totalCost > 0) return weightedActual / totalCost;
    return isPlotCompleted(plot) ? 100 : Number(plot.progress) || 0;
  };

  // 3. Sales & CRM metrics (all open commercial projects with remaining unsold/pending-transfer plots, excluding external)
  const matchesSalesScope = (projName: unknown): boolean => {
    const clean = String(projName || '').trim();
    if (!clean) return !projectFilter;
    if (isExternalProject(clean, raw.projects)) return false;
    const key = normalizeProjectKey(clean);
    if (projectFilterKey) return key === projectFilterKey;
    if (salesProjectKeys.size === 0) return true;
    return salesProjectKeys.has(key);
  };

  const leadById = new Map<string, RawLeadRow>();
  for (const lead of raw.leads || []) {
    leadById.set(String(lead.id), lead);
  }

  const scopedLeads = (raw.leads || []).filter((lead) => matchesSalesScope(lead.project_name));

  let leadsToday = 0;
  let leadsMtd = 0;
  const visitedLeadIdsToday = new Set<string>();
  let loanApprovedToday = 0;
  let slaBreachCount = 0;

  const twentyFourHoursAgoMs = window.endMs - 24 * 60 * 60 * 1000;

  for (const lead of scopedLeads) {
    const leadDay = toBangkokDateString(lead.lead_date || lead.created_at);
    if (leadDay === window.dateStr) leadsToday++;
    if (leadDay && leadDay >= window.monthStartStr && leadDay <= window.dateStr) leadsMtd++;

    const visitDay = toBangkokDateString(lead.actual_visit_date);
    if (visitDay === window.dateStr) {
      visitedLeadIdsToday.add(String(lead.id));
    }

    const cancelled = isCancelledStatus(lead.status, lead.crm_status);

    const loanDay = toBangkokDateString(lead.loan_approved_date);
    if (loanDay === window.dateStr) loanApprovedToday++;

    if (!cancelled && !isTransferredStatus(lead.status, lead.crm_status)) {
      if (!lead.contacted_date) {
        const createdMs = Date.parse(lead.lead_date || lead.created_at || '');
        if (Number.isFinite(createdMs) && createdMs <= twentyFourHoursAgoMs) {
          slaBreachCount++;
        }
      }
    }
  }

  // Unified Gross bookings, cancellations, and transfers (1:1 parity with SalesDashboardExcelStyle)
  const unifiedBookings = buildUnifiedBookingRecords(raw, matchesSalesScope);
  const bookedTodayRecords = unifiedBookings.filter((r) => r.bookDate === window.dateStr);
  const bookingsTodayRent = bookedTodayRecords.filter((r) => r.isRental).length;
  const bookingsTodayBuy = bookedTodayRecords.length - bookingsTodayRent;

  const bookedMtdRecords = unifiedBookings.filter(
    (r) => r.bookDate !== null && r.bookDate >= window.monthStartStr && r.bookDate <= window.dateStr,
  );
  const bookingsMtdRent = bookedMtdRecords.filter((r) => r.isRental).length;
  const bookingsMtdBuy = bookedMtdRecords.length - bookingsMtdRent;

  const cancellationsToday = unifiedBookings.filter((r) => r.cancelDate === window.dateStr).length;
  const cancellationsMtd = unifiedBookings.filter(
    (r) => r.cancelDate !== null && r.cancelDate >= window.monthStartStr && r.cancelDate <= window.dateStr,
  ).length;
  const transfersMtd = unifiedBookings.filter(
    (r) => r.transferDate !== null && r.transferDate >= window.monthStartStr && r.transferDate <= window.dateStr,
  ).length;

  let extraVisitsToday = 0;
  for (const v of raw.leadVisits || []) {
    const vDay = toBangkokDateString(v.visited_at || v.visit_date || v.created_at);
    if (vDay !== window.dateStr) continue;
    if (v.project_name && !matchesSalesScope(v.project_name)) continue;
    const lid = v.lead_id ? String(v.lead_id) : null;
    if (lid && visitedLeadIdsToday.has(lid)) continue;
    extraVisitsToday++;
  }

  const transfersTodayMap = new Map<string, TransferScheduleItem>();
  const upcomingTransfersMap = new Map<string, TransferScheduleItem>();

  for (const sale of raw.sales || []) {
    const plot = sale.plot_id ? salesPlotById.get(String(sale.plot_id)) : null;
    const lead = sale.lead_id ? leadById.get(String(sale.lead_id)) : null;
    const projName = String(plot?.project_name || lead?.project_name || sale.project_name || '').trim();
    if (!matchesSalesScope(projName)) continue;

    const cancelled =
      isCancelledStatus(sale.contract_status, sale.crm_stage) ||
      Boolean(sale.cancelled_at) ||
      isCancelledStatus(lead?.status, lead?.crm_status);
    const transferred = isTransferredStatus(sale.contract_status, lead?.crm_status, sale.crm_stage);

    if (cancelled) {
      continue;
    }

    const actualTransferDay = toBangkokDateString(sale.transferred_at || lead?.transferred_date);
    const expectedTransferDay = toBangkokDateString(sale.expected_transfer_date);

    const plotId = String(sale.plot_id || sale.id);
    const plotLabel = String(plot?.plot_name || plot?.id || lead?.interested_plot_name || 'ไม่ระบุแปลง');
    const houseProgressPct = computeActualProgressForPlot(plot);
    const openDefectsCount = plot ? openDefectsByPlot.get(String(plot.id)) || 0 : 0;
    const isHouseReady =
      ((plot ? isPlotCompleted(plot) : false) || houseProgressPct >= 100) && openDefectsCount === 0;

    const isTransferredToday = actualTransferDay === window.dateStr;
    const isExpectedToday = !transferred && expectedTransferDay === window.dateStr;

    if (isTransferredToday || isExpectedToday) {
      transfersTodayMap.set(plotId, {
        plotId,
        plotLabel,
        projectName: projName || 'ไม่ระบุโครงการ',
        customerName: lead?.customer_name || null,
        expectedTransferDate: expectedTransferDay,
        actualTransferDate: actualTransferDay,
        isTransferredToday,
        isExpectedToday,
        daysUntilTransfer: 0,
        houseProgressPct,
        openDefectsCount,
        isHouseReady,
        bankStatus: sale.bank_status || null,
      });
    } else if (
      !transferred &&
      expectedTransferDay &&
      expectedTransferDay >= window.tomorrowStr &&
      expectedTransferDay <= window.plus7DaysStr
    ) {
      upcomingTransfersMap.set(plotId, {
        plotId,
        plotLabel,
        projectName: projName || 'ไม่ระบุโครงการ',
        customerName: lead?.customer_name || null,
        expectedTransferDate: expectedTransferDay,
        actualTransferDate: null,
        isTransferredToday: false,
        isExpectedToday: false,
        daysUntilTransfer: diffCalendarDays(window.dateStr, expectedTransferDay),
        houseProgressPct,
        openDefectsCount,
        isHouseReady,
        bankStatus: sale.bank_status || null,
      });
    }
  }

  for (const lead of scopedLeads) {
    const tDay = toBangkokDateString(lead.transferred_date);
    if (tDay !== window.dateStr) continue;
    const pid = String(lead.interested_plot_id || lead.id);
    if (transfersTodayMap.has(pid)) continue;
    const plot = lead.interested_plot_id ? salesPlotById.get(String(lead.interested_plot_id)) : null;
    transfersTodayMap.set(pid, {
      plotId: pid,
      plotLabel: String(plot?.plot_name || lead.interested_plot_name || 'ไม่ระบุแปลง'),
      projectName: String(plot?.project_name || lead.project_name || 'ไม่ระบุโครงการ'),
      customerName: lead.customer_name || null,
      expectedTransferDate: null,
      actualTransferDate: tDay,
      isTransferredToday: true,
      isExpectedToday: false,
      daysUntilTransfer: 0,
      houseProgressPct: 100,
      openDefectsCount: plot ? openDefectsByPlot.get(String(plot.id)) || 0 : 0,
      isHouseReady: true,
      bankStatus: 'Approved',
    });
  }

  const transfersToday = Array.from(transfersTodayMap.values()).sort(compareProjectPlot);
  const upcomingTransfers7Days = Array.from(upcomingTransfersMap.values()).sort(
    (a, b) => compareProjectPlot(a, b) || (a.daysUntilTransfer ?? 99) - (b.daysUntilTransfer ?? 99),
  );

  // 4. Customer voices today (alert-only for low scores)
  let customerVoicesToday = 0;
  let lowScoreVoicesToday = 0;
  for (const cv of raw.customerVoices || []) {
    if (!matchesSalesScope(cv.project_name)) continue;
    const cvDay = toBangkokDateString(cv.survey_date || cv.created_at);
    if (cvDay !== window.dateStr) continue;
    customerVoicesToday++;
    if (cv.score_average !== null && cv.score_average !== undefined && Number(cv.score_average) < 3.5) {
      lowScoreVoicesToday++;
    }
  }

  // 5. Build Urgent Alerts (Alert-only — never noisy when 0)
  const urgentAlerts: UrgentAlertItem[] = [];

  for (const t of [...transfersToday, ...upcomingTransfers7Days]) {
    if (t.isTransferredToday) continue;
    if (t.openDefectsCount > 0) {
      const whenLabel =
        t.daysUntilTransfer === 0 ? 'นัดโอนวันนี้' : `นัดโอนใน ${t.daysUntilTransfer} วัน`;
      urgentAlerts.push({
        severity: 'high',
        category: 'defect_transfer',
        message: `แปลง ${t.plotLabel} (${t.projectName}) ค้างแก้ Defect ${t.openDefectsCount} รายการ (${whenLabel})`,
      });
    }
  }

  const pendingMaterials = (raw.materialRequests || []).filter(
    (mr) => plotById.has(String(mr.plot_id)) && String(mr.status || '').toLowerCase() === 'requested',
  );
  if (pendingMaterials.length > 0) {
    urgentAlerts.push({
      severity: 'medium',
      category: 'material_request',
      message: `มีคำขอเบิกวัสดุรอดำเนินการ ${pendingMaterials.length} รายการ`,
    });
  }

  const activeLeaves = (raw.qcLeaves || []).filter((lv) => {
    if (lv.status !== 'approved') return false;
    const start = toBangkokDateString(lv.start_date);
    const end = toBangkokDateString(lv.end_date);
    if (!start || !end) return false;
    return (
      (start <= window.dateStr && end >= window.dateStr) ||
      (start <= window.tomorrowStr && end >= window.tomorrowStr)
    );
  });
  if (activeLeaves.length > 0) {
    const names = Array.from(
      new Set(activeLeaves.map((l) => l.applicant_username).filter(Boolean)),
    ).join(', ');
    urgentAlerts.push({
      severity: 'medium',
      category: 'qc_leave',
      message: `QC ลางานวันนี้/พรุ่งนี้ (${activeLeaves.length} รายการ): ${names}`,
    });
  }

  if (lowScoreVoicesToday > 0) {
    urgentAlerts.push({
      severity: 'high',
      category: 'customer_voice',
      message: `ผลสำรวจลูกค้าวันนี้มีคะแนนต่ำกว่าเกณฑ์ (<3.5) จำนวน ${lowScoreVoicesToday} ราย (จากทั้งหมด ${customerVoicesToday} ราย)`,
    });
  }

  // 5B. Collect today's site / QC (ไอลิน 6+) and handover-defect (all open sales projects) photos
  const taskNameById = new Map<string, string>();
  for (const t of raw.taskTemplates || []) {
    if (t.task_name) taskNameById.set(String(t.id), String(t.task_name));
  }
  const defectById = new Map<string, RawDefectRow>();
  for (const d of raw.defects || []) {
    if (d.id) defectById.set(String(d.id), d);
  }

  interface CandidatePhoto extends DailySummaryPhotoItem {
    sortMs: number;
    priority: number; // higher = shown earlier within same plot
  }

  const seenPhotoUrls = new Set<string>();
  const photoCandidates: CandidatePhoto[] = [];

  const pushPhotoCandidate = (entry: Omit<CandidatePhoto, 'url'>, rawUrls: unknown) => {
    const urls = extractValidLinePhotoUrls(rawUrls);
    for (const url of urls) {
      if (seenPhotoUrls.has(url)) continue;
      seenPhotoUrls.add(url);
      photoCandidates.push({ ...entry, url });
    }
  };

  // (a) Today's QC inspection photos (active construction projects)
  for (const qi of scopedQcInspections) {
    const plot = plotById.get(String(qi.plot_id));
    if (!plot) continue;
    const inspTs = qi.approved_at || qi.submitted_at || qi.inspected_at || qi.created_at;
    if (toBangkokDateString(inspTs) !== window.dateStr) continue;

    const rawRes = String(qi.inspection_result || qi.overall_result || '').toLowerCase();
    const isRejected = rawRes === 'fail' || rawRes === 'failed' || rawRes === 'reject' || rawRes === 'rejected';
    const isPassed =
      rawRes === 'pass' ||
      rawRes === 'passed' ||
      rawRes === 'approved' ||
      rawRes === 'conditional' ||
      qi.document_status === 'approved';

    const category: DailySummaryPhotoItem['category'] = isRejected
      ? 'qc_reject'
      : isPassed
        ? 'qc_pass'
        : 'qc';
    const badgeLabel = isRejected ? '🔴 QC แก้ไข' : isPassed ? '🔍 QC ผ่าน' : '🔍 QC';
    const badgeColor = isRejected ? '#DC2626' : isPassed ? '#16A34A' : '#0284C7';
    const taskName = taskNameById.get(String(qi.task_template_id)) || 'ตรวจ QC';
    const actorName = String(qi.inspector_name || qi.submitted_by || 'QC').trim() || 'QC';

    pushPhotoCandidate(
      {
        category,
        badgeLabel,
        badgeColor,
        projectName: String(plot.project_name || ''),
        plotLabel: String(plot.plot_name || plot.id),
        title: taskName,
        progressPct: null,
        actorName,
        timeLabel: formatBangkokTimeLabel(inspTs),
        sortMs: Date.parse(inspTs || '') || 0,
        priority: isRejected ? 3 : 2,
      },
      qi.photo_urls,
    );
  }

  // (b) Today's handover / defect photos across all open sales projects (Option 1)
  for (const du of raw.defectUpdates || []) {
    if (toBangkokDateString(du.created_at) !== window.dateStr) continue;
    const defect = du.defect_id ? defectById.get(String(du.defect_id)) : undefined;
    const pid = du.plot_id ?? defect?.plot_id;
    const plot = pid !== null && pid !== undefined ? salesPlotById.get(String(pid)) : undefined;
    if (!plot) continue;

    const title = String(defect?.description || du.note || du.action || 'เก็บงาน / แก้ Defect').trim();
    const actorName =
      String(du.created_by || defect?.foreman_name || plot.handover_foreman_name || plot.foreman_name || '').trim() ||
      null;
    const pct =
      du.progress !== null && du.progress !== undefined && Number.isFinite(Number(du.progress))
        ? Number(du.progress)
        : null;

    pushPhotoCandidate(
      {
        category: 'defect',
        badgeLabel: '🔧 เก็บงาน',
        badgeColor: '#EA580C',
        projectName: String(plot.project_name || ''),
        plotLabel: String(plot.plot_name || plot.id),
        title,
        progressPct: pct,
        actorName,
        timeLabel: formatBangkokTimeLabel(du.created_at),
        sortMs: Date.parse(du.created_at || '') || 0,
        priority: 2,
      },
      du.image_urls ?? du.image_url,
    );
  }

  for (const d of raw.defects || []) {
    if (toBangkokDateString(d.created_at) !== window.dateStr) continue;
    const plot = salesPlotById.get(String(d.plot_id));
    if (!plot) continue;
    const title = String(d.description || 'แจ้งจุดเก็บงาน / Defect').trim();
    const actorName =
      String(d.foreman_name || d.reporter_name || d.reported_by || plot.handover_foreman_name || '').trim() || null;
    const pct =
      d.progress !== null && d.progress !== undefined && Number.isFinite(Number(d.progress))
        ? Number(d.progress)
        : null;

    pushPhotoCandidate(
      {
        category: 'defect',
        badgeLabel: '🔧 เก็บงาน',
        badgeColor: '#EA580C',
        projectName: String(plot.project_name || ''),
        plotLabel: String(plot.plot_name || plot.id),
        title,
        progressPct: pct,
        actorName,
        timeLabel: formatBangkokTimeLabel(d.created_at),
        sortMs: Date.parse(d.created_at || '') || 0,
        priority: 2,
      },
      d.image_url,
    );
  }

  // (c) Today's construction progress photos (active construction projects)
  for (const u of scopedTodayUpdates) {
    const plot = plotById.get(String(u.plot_id));
    if (!plot) continue;
    const actionStr = String(u.action || '');
    const roleStr = String(u.role || '');
    const isQcRej = isQcRejectionAction(actionStr);
    const isQcApp = isQcApprovalAction(actionStr);

    const category: DailySummaryPhotoItem['category'] = isQcRej
      ? 'qc_reject'
      : isQcApp
        ? 'qc_pass'
        : roleStr === 'QC'
          ? 'qc'
          : 'construction';
    const badgeLabel = isQcRej
      ? '🔴 QC แก้ไข'
      : isQcApp
        ? '🔍 QC ผ่าน'
        : roleStr === 'QC'
          ? '🔍 QC'
          : '🏗️ หน้างาน';
    const badgeColor = isQcRej
      ? '#DC2626'
      : isQcApp
        ? '#16A34A'
        : roleStr === 'QC'
          ? '#0284C7'
          : '#2563EB';
    const taskName = taskNameById.get(String(u.task_template_id)) || actionStr || 'อัปเดตงานก่อสร้าง';
    const actorName =
      String(u.updated_by || u.created_by || u.username || plot.foreman_name || roleStr || '').trim() || null;
    const pct =
      u.progress !== null && u.progress !== undefined && Number.isFinite(Number(u.progress))
        ? Number(u.progress)
        : null;

    pushPhotoCandidate(
      {
        category,
        badgeLabel,
        badgeColor,
        projectName: String(plot.project_name || ''),
        plotLabel: String(plot.plot_name || plot.id),
        title: taskName,
        progressPct: pct,
        actorName,
        timeLabel: formatBangkokTimeLabel(u.created_at),
        sortMs: Date.parse(u.created_at || '') || 0,
        priority: isQcRej ? 3 : isQcApp ? 2 : 1,
      },
      u.image_url,
    );
  }

  // Group by plot (natural project → plot order) and round-robin select up to 10 diverse highlight cards
  const photosByPlotKey = new Map<string, CandidatePhoto[]>();
  for (const cand of photoCandidates) {
    const pKey = `${cand.projectName}::${cand.plotLabel}`;
    const list = photosByPlotKey.get(pKey);
    if (list) list.push(cand);
    else photosByPlotKey.set(pKey, [cand]);
  }

  const orderedPlotQueues = Array.from(photosByPlotKey.values())
    .map((list) =>
      list.sort((a, b) => b.priority - a.priority || b.sortMs - a.sortMs),
    )
    .sort((a, b) => compareProjectPlot(a[0], b[0]));

  const selectedPhotoItems: DailySummaryPhotoItem[] = [];
  const maxHighlightCards = 10;
  let round = 0;
  while (selectedPhotoItems.length < maxHighlightCards) {
    let addedInRound = false;
    for (const queue of orderedPlotQueues) {
      if (selectedPhotoItems.length >= maxHighlightCards) break;
      const item = queue[round];
      if (!item) continue;
      selectedPhotoItems.push({
        url: item.url,
        category: item.category,
        badgeLabel: item.badgeLabel,
        badgeColor: item.badgeColor,
        projectName: item.projectName,
        plotLabel: item.plotLabel,
        title: item.title,
        progressPct: item.progressPct,
        actorName: item.actorName,
        timeLabel: item.timeLabel,
      });
      addedInRound = true;
    }
    if (!addedInRound) break;
    round++;
  }

  const todayPhotos: DailySummaryPhotoFeed = {
    totalPhotosToday: photoCandidates.length,
    uniquePlotsCount: photosByPlotKey.size,
    items: selectedPhotoItems,
  };

  const sales: SalesSummaryMetrics = {
    includedProjects: salesStockByProject,
    totalRemainingPlots,
    leadsToday,
    visitsToday: visitedLeadIdsToday.size + extraVisitsToday,
    bookingsToday: bookedTodayRecords.length,
    bookingsTodayBuy,
    bookingsTodayRent,
    cancellationsToday,
    loanApprovedToday,
    bookingsMtd: bookedMtdRecords.length,
    bookingsMtdBuy,
    bookingsMtdRent,
    cancellationsMtd,
    transfersMtd,
    leadsMtd,
    slaBreachCount,
    transfersToday,
    upcomingTransfers7Days,
    customerVoicesToday,
    lowScoreVoicesToday,
  };

  return {
    reportDate: window.dateStr,
    generatedAt: new Date().toISOString(),
    projectFilter,
    overallConstruction: overall,
    projectsConstruction,
    sales,
    urgentAlerts,
    todayPhotos,
    appUrl: options.appUrl ?? null,
  };
}

/**
 * Fetches live operational raw tables from Supabase (shared by daily summary & interactive slash commands).
 */
export async function fetchDailySummaryRawData(
  supabase: SupabaseClient,
  options: DailySummaryOptions = {},
): Promise<DailySummaryRawData> {
  const window = getBangkokDayWindow(options.reportDate);

  const [
    projects,
    plots,
    houseTypes,
    rentalContracts,
    taskTemplates,
    assignments,
    schedules,
    todayUpdates,
    inspectionQueue,
    qcInspections,
    qcLeaves,
    defects,
    defectUpdates,
    materialRequests,
    leads,
    sales,
    leadVisits,
    customerVoices,
  ] = await Promise.all([
    safeSelectProjects(supabase),
    fetchAllRows<RawPlotRow>(
      supabase,
      'plots',
      'id, plot_name, project_name, house_type_id, is_completed, sale_status, has_customer, foreman_name, highlight_note, rental_program, current_tenant_name, lease_start_date, paused_for_sale_at, registration_date, registration_status, permit_status, permit_date, water_meter_status, water_meter_date, water_meter_installed_date, water_meter_meter_no, water_meter_image_url, electric_meter_status, electric_meter_date, electric_meter_installed_date, electric_meter_meter_no, electric_meter_image_url, handover_cycle, handover_status, handover_completed_at, handover_foreman_name, inspection_round1_date, inspection_round1_status, inspection_round2_date, inspection_round2_status',
    ),
    fetchAllRows<RawHouseTypeRow>(supabase, 'house_types', 'id, type_name, is_infrastructure', {
      optional: true,
    }),
    fetchAllRows<RawRentalContractRow>(
      supabase,
      'rental_contracts',
      '*',
      { optional: true },
    ),
    fetchAllRows<RawTaskTemplateRow>(
      supabase,
      'task_templates',
      'id, house_type_id, task_name, cost, is_progress_counted',
    ),
    fetchAllRows<RawAssignmentRow>(
      supabase,
      'plot_task_assignments',
      'plot_id, task_template_id, current_progress, is_excluded, latest_action, latest_role, latest_update_created_at',
    ),
    fetchAllRows<RawScheduleRow>(
      supabase,
      'plot_task_schedules',
      'plot_id, task_template_id, planned_start, planned_end',
      { optional: true },
    ),
    fetchAllRows<RawTaskUpdateRow>(
      supabase,
      'task_updates',
      '*',
      {
        applyFilter: (q) => q.gte('created_at', window.startIso).lte('created_at', window.endIso),
      },
    ),
    fetchAllRows<RawInspectionQueueRow>(
      supabase,
      'vw_inspection_queue',
      'plot_id, task_template_id, project_name, task_name, foreman, isUrgent, statusFor, created_at',
      { optional: true },
    ),
    fetchAllRows<RawQcInspectionRow>(
      supabase,
      'qc_inspections',
      'id, plot_id, task_template_id, document_status, inspection_result, submitted_at, approved_at, created_at, photo_urls, inspector_name',
      { optional: true },
    ),
    fetchAllRows<RawQcLeaveRow>(
      supabase,
      'qc_leave_requests',
      'id, applicant_username, start_date, end_date, status',
      {
        optional: true,
        applyFilter: (q) => q.eq('status', 'approved').gte('end_date', window.dateStr),
      },
    ),
    fetchAllRows<RawDefectRow>(
      supabase,
      'defects',
      'id, plot_id, description, status, created_at, planned_start, planned_end, progress, foreman_name, defect_stage, handover_cycle, inspection_round, image_url, reporter_name',
      { optional: true },
    ),
    fetchAllRows<RawDefectUpdateRow>(
      supabase,
      'defect_updates',
      '*',
      {
        optional: true,
        applyFilter: (q) => q.gte('created_at', window.startIso).lte('created_at', window.endIso),
      },
    ),
    fetchAllRows<RawMaterialRequestRow>(
      supabase,
      'task_material_requests',
      'id, plot_id, status, requested_at',
      {
        optional: true,
        applyFilter: (q) => q.eq('status', 'requested'),
      },
    ),
    fetchAllRows<RawLeadRow>(
      supabase,
      'leads',
      '*',
      { optional: true, orderBy: 'created_at', ascending: false },
    ),
    fetchAllRows<RawSaleRow>(
      supabase,
      'sales',
      '*',
      { optional: true, orderBy: 'created_at', ascending: false },
    ),
    fetchAllRows<RawLeadVisitRow>(
      supabase,
      'lead_visits',
      'id, lead_id, project_name, visit_date, visited_at, created_at',
      {
        optional: true,
        applyFilter: (q) => q.gte('created_at', window.startIso).lte('created_at', window.endIso),
      },
    ),
    fetchAllRows<RawCustomerVoiceRow>(
      supabase,
      'customer_voices',
      'id, project_name, customer_name, survey_date, created_at, score_average',
      {
        optional: true,
        applyFilter: (q) => q.gte('created_at', window.startIso).lte('created_at', window.endIso),
      },
    ),
  ]);

  const updatedPlotIds = Array.from(new Set(todayUpdates.map((u) => String(u.plot_id))));
  const recentUpdatesBeforeToday =
    updatedPlotIds.length > 0
      ? await fetchAllRows<RawTaskUpdateRow>(
          supabase,
          'task_updates',
          'plot_id, task_template_id, progress, created_at',
          {
            optional: true,
            applyFilter: (q) =>
              q.in('plot_id', updatedPlotIds).lt('created_at', window.startIso),
          },
        )
      : [];

  return {
    projects,
    plots,
    houseTypes,
    rentalContracts,
    taskTemplates,
    assignments,
    schedules,
    todayUpdates,
    recentUpdatesBeforeToday,
    inspectionQueue,
    qcInspections,
    qcLeaves,
    defects,
    defectUpdates,
    materialRequests,
    leads,
    sales,
    leadVisits,
    customerVoices,
  };
}

/**
 * Fetches live operational data from Supabase and builds the DailySummaryReport.
 */
export async function collectDailySummaryReport(
  supabase: SupabaseClient,
  options: DailySummaryOptions = {},
): Promise<DailySummaryReport> {
  const window = getBangkokDayWindow(options.reportDate);
  const raw = await fetchDailySummaryRawData(supabase, options);

  const resolvedAppUrl =
    options.appUrl ??
    process.env.NEXT_PUBLIC_APP_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : null);

  return computeDailySummaryReport(raw, {
    reportDate: window.dateStr,
    projectFilter: options.projectFilter,
    appUrl: resolvedAppUrl,
  });
}

/**
 * Fetches recent historical task_updates and defect_updates for a single plot (used by `/รูป <โครงการ> <แปลง>`).
 */
export async function fetchPlotPhotoHistory(
  supabase: SupabaseClient,
  plotId: string | number,
  defectIds: string[] = [],
): Promise<{ taskUpdates: RawTaskUpdateRow[]; defectUpdates: RawDefectUpdateRow[] }> {
  const pid = String(plotId);

  const [taskRes, defectRes] = await Promise.all([
    supabase
      .from('task_updates')
      .select('*')
      .eq('plot_id', pid)
      .order('created_at', { ascending: false })
      .limit(80),
    defectIds.length > 0
      ? supabase
          .from('defect_updates')
          .select('*')
          .in('defect_id', defectIds)
          .order('created_at', { ascending: false })
          .limit(60)
      : Promise.resolve({ data: [] as RawDefectUpdateRow[], error: null }),
  ]);

  return {
    taskUpdates: !taskRes.error && Array.isArray(taskRes.data) ? (taskRes.data as RawTaskUpdateRow[]) : [],
    defectUpdates:
      !defectRes.error && Array.isArray(defectRes.data) ? (defectRes.data as RawDefectUpdateRow[]) : [],
  };
}

/**
 * Fetches recent historical defect_updates for a set of defect IDs (used by `/เก็บงาน <โครงการ> [แปลง]`).
 */
export async function fetchDefectUpdatesByDefectIds(
  supabase: SupabaseClient,
  defectIds: string[],
): Promise<RawDefectUpdateRow[]> {
  const uniqueIds = Array.from(new Set(defectIds.filter(Boolean))).slice(0, 150);
  if (uniqueIds.length === 0) return [];

  const { data, error } = await supabase
    .from('defect_updates')
    .select('*')
    .in('defect_id', uniqueIds)
    .order('created_at', { ascending: false })
    .limit(120);

  return !error && Array.isArray(data) ? (data as RawDefectUpdateRow[]) : [];
}
