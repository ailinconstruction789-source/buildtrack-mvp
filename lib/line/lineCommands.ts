import { isExternalProject } from '@/lib/projectUtils';
import { isRelevantExecutiveProject } from '@/lib/constructionReportsIndex';
import { extractExpectedTransferDate } from '@/lib/sales/customerDealDetails';
import {
  addCalendarDays,
  diffCalendarDays,
  getBangkokDayWindow,
  toBangkokDateString,
} from './bangkokDate';
import {
  buildInspectionQueueFallback,
  comparePlotLabel,
  compareProjectName,
  compareProjectPlot,
  computeTaskPlannedProgress,
  isCancelledStatus,
  isDefectOpen,
  isPlotCompleted,
  isTransferredStatus,
  normalizeProjectKey,
  type DailySummaryRawData,
  type RawLeadRow,
  type RawPlotRow,
  type RawSaleRow,
} from './dailySummaryData';
import { buildUnifiedBookingRecords } from './lineBookings';
import { extractValidLinePhotoUrls } from './linePhotoFlex';

export type AdminDocType = 'permit' | 'registration' | 'water_meter' | 'electric_meter';
export type TransferReadinessRange = 'month' | 'next_7_days' | 'invalid';

export type ParsedLineCommand =
  | { kind: 'summary' }
  | { kind: 'qc' }
  | { kind: 'transfers' }
  | { kind: 'bookings' }
  | { kind: 'expected_transfers' }
  | { kind: 'transfer_readiness'; range: TransferReadinessRange; rawArgs: string }
  | { kind: 'handover_defects'; rawArgs?: string }
  | { kind: 'delayed' }
  | { kind: 'stock' }
  | { kind: 'follow_up' }
  | { kind: 'plot_detail'; query: string }
  | { kind: 'completed_houses'; rawArgs: string }
  | { kind: 'admin_doc'; docType: AdminDocType; rawArgs: string }
  | { kind: 'photos_today'; rawArgs: string }
  | { kind: 'plot_photos'; rawArgs: string }
  | { kind: 'workers_today'; rawArgs: string }
  | { kind: 'foreman'; query: string }
  | { kind: 'help' }
  | { kind: 'group_id' };

/**
 * Strictly parses LINE slash commands.
 * Any text NOT starting with "/" returns null so normal group conversations never trigger the bot.
 */
export function parseLineCommand(rawText: string): ParsedLineCommand | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed.startsWith('/')) return null;

  const firstSpace = trimmed.search(/\s/);
  const head = (firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace)).toLowerCase();
  const rest = firstSpace === -1 ? '' : trimmed.slice(firstSpace).trim();

  switch (head) {
    case '/สรุป':
    case '/สรุปวันนี้':
    case '/สรุปรายวัน':
    case '/summary':
      return rest ? null : { kind: 'summary' };
    case '/qc':
      return rest ? null : { kind: 'qc' };
    case '/โอน':
      return rest ? null : { kind: 'transfers' };
    case '/จอง':
      return rest ? null : { kind: 'bookings' };
    case '/คาดโอน':
      return rest ? null : { kind: 'expected_transfers' };
    case '/พร้อมโอน': {
      if (!rest) {
        return { kind: 'transfer_readiness', range: 'month', rawArgs: '' };
      }
      if (rest.replace(/\s+/g, '') === '7วัน') {
        return { kind: 'transfer_readiness', range: 'next_7_days', rawArgs: rest };
      }
      return { kind: 'transfer_readiness', range: 'invalid', rawArgs: rest };
    }
    case '/พร้อมโอน7วัน':
      return rest
        ? { kind: 'transfer_readiness', range: 'invalid', rawArgs: rest }
        : { kind: 'transfer_readiness', range: 'next_7_days', rawArgs: '7วัน' };
    case '/เก็บงาน':
      return rest ? { kind: 'handover_defects', rawArgs: rest } : { kind: 'handover_defects' };
    case '/ล่าช้า':
      return rest ? null : { kind: 'delayed' };
    case '/สต็อก':
    case '/ว่าง':
      return rest ? null : { kind: 'stock' };
    case '/ติดตาม':
    case '/lead':
      return rest ? null : { kind: 'follow_up' };
    case '/แปลง':
    case '/plot':
      return { kind: 'plot_detail', query: rest };
    case '/บ้านเสร็จ':
      return { kind: 'completed_houses', rawArgs: rest };
    case '/ทะเบียนบ้าน':
      return { kind: 'admin_doc', docType: 'registration', rawArgs: rest };
    case '/ใบอนุญาต':
      return { kind: 'admin_doc', docType: 'permit', rawArgs: rest };
    case '/มิเตอร์น้ำ':
    case '/ประปา':
      return { kind: 'admin_doc', docType: 'water_meter', rawArgs: rest };
    case '/มิเตอร์ไฟ':
    case '/มิเตอร์ไฟฟ้า':
    case '/ไฟฟ้า':
      return { kind: 'admin_doc', docType: 'electric_meter', rawArgs: rest };
    case '/รูปวันนี้':
    case '/photos_today':
      return { kind: 'photos_today', rawArgs: rest };
    case '/รูป':
    case '/photo':
    case '/photos':
      return { kind: 'plot_photos', rawArgs: rest };
    case '/ช่างเข้า':
    case '/วันนี้':
    case '/workers':
      return { kind: 'workers_today', rawArgs: rest };
    case '/โฟร์แมน':
    case '/fm':
    case '/foreman':
      return { kind: 'foreman', query: rest };
    case '/คำสั่ง':
    case '/เมนู':
    case '/help':
      return rest ? null : { kind: 'help' };
    case '/groupid':
      return rest ? null : { kind: 'group_id' };
    default:
      return null;
  }
}

export interface QcQueueDetailItem {
  projectName: string;
  plotLabel: string;
  taskName: string;
  foremanName: string | null;
  waitingDays: number;
  statusFor: 'QC' | 'Site Engineer' | 'Rework' | 'PE';
}

export interface QcCommandReport {
  reportDate: string;
  projectNames: string[];
  qcPendingCount: number;
  qcOverdue3Days: number;
  pePendingCount: number;
  sePendingCount: number;
  reworkCount: number;
  qcItems: QcQueueDetailItem[];
  peItems: QcQueueDetailItem[];
}

export interface MonthlyTransferItem {
  projectName: string;
  plotLabel: string;
  transferDate: string;
  agentName: string | null;
}

export interface MonthlyTransfersReport {
  reportDate: string;
  monthLabel: string;
  totalCount: number;
  byProject: Array<{ projectName: string; count: number }>;
  items: MonthlyTransferItem[];
}

export interface MonthlyBookingItem {
  projectName: string;
  plotLabel: string;
  bookingDate: string;
  stageLabel: string;
  isRental: boolean;
  isCancelled: boolean;
  agentName: string | null;
}

export interface MonthlyBookingsReport {
  reportDate: string;
  monthLabel: string;
  bookingsCount: number;
  purchaseBookingsCount: number;
  rentalBookingsCount: number;
  cancellationsCount: number;
  netBookingsCount: number;
  byProject: Array<{ projectName: string; count: number }>;
  items: MonthlyBookingItem[];
}

export interface ExpectedTransferDetailItem {
  plotId: string;
  projectName: string;
  plotLabel: string;
  expectedDate: string;
  actualTransferDate: string | null;
  daysDiffFromToday: number;
  isTransferred: boolean;
  isRental: boolean;
  isRentalContracted: boolean;
  houseProgressPct: number;
  openDefectsCount: number;
  bankStatus: string | null;
  agentName: string | null;
}

export interface ExpectedTransfersReport {
  reportDate: string;
  monthLabel: string;
  totalInMatrix: number;
  waiting: ExpectedTransferDetailItem[];
  transferred: ExpectedTransferDetailItem[];
  rental: ExpectedTransferDetailItem[];
}

export type TransferReadinessStatus = 'ready' | 'follow_up' | 'verify';

export interface TransferReadinessItem {
  plotId: string;
  projectName: string;
  plotLabel: string;
  expectedDate: string;
  daysDiffFromToday: number;
  status: TransferReadinessStatus;
  followUpItems: string[];
  verifyItems: string[];
  agentName: string | null;
  foremanName: string | null;
}

export interface TransferReadinessReport {
  reportDate: string;
  range: TransferReadinessRange;
  rawArgs: string;
  startDate: string;
  endDate: string;
  items: TransferReadinessItem[];
}

export interface HandoverPlotDefectPlan {
  plotId: string;
  projectName: string;
  plotLabel: string;
  expectedDate: string;
  daysDiffFromToday: number;
  foremanName: string | null;
  handoverStatus: string | null;
  round1Date: string | null;
  round1Status: string | null;
  round2Date: string | null;
  round2Status: string | null;
  totalDefects: number;
  openDefects: number;
  resolvedDefects: number;
  overdueDefects: number;
  avgDefectProgressPct: number;
  urgentDefectNotes: string[];
}

export interface HandoverDefectsReport {
  reportDate: string;
  monthLabel: string;
  totalTargetPlots: number;
  plotsWithOpenDefects: number;
  totalOpenDefects: number;
  totalOverdueDefects: number;
  plots: HandoverPlotDefectPlan[];
}

export interface DelayedPlotItem {
  projectName: string;
  plotLabel: string;
  actualPct: number;
  plannedPct: number;
  variancePct: number;
  foremanName: string | null;
}

export interface DelayedPlotsReport {
  reportDate: string;
  projectNames: string[];
  totalDelayed: number;
  items: DelayedPlotItem[];
}

export interface StockProjectRow {
  projectName: string;
  totalPlots: number;
  availablePlots: number;
  bookedOrPendingPlots: number;
  transferredPlots: number;
}

export interface StockReport {
  reportDate: string;
  totalAvailable: number;
  totalBookedOrPending: number;
  totalTransferred: number;
  projects: StockProjectRow[];
}

export interface FollowUpReport {
  reportDate: string;
  slaBreachTotal: number;
  slaByAgent: Array<{ agentName: string; count: number }>;
  appointmentsToday: Array<{ projectName: string; agentName: string; count: number }>;
  appointmentsTomorrow: Array<{ projectName: string; agentName: string; count: number }>;
  appointmentsTodayTotal: number;
  appointmentsTomorrowTotal: number;
}

export interface PlotDetailItem {
  plotId: string;
  projectName: string;
  plotLabel: string;
  foremanName: string | null;
  handoverForemanName: string | null;
  actualPct: number;
  plannedPct: number;
  variancePct: number;
  qcPendingCount: number;
  sePendingCount: number;
  reworkCount: number;
  openDefectsCount: number;
  overdueDefectsCount: number;
  round1Date: string | null;
  round1Status: string | null;
  round2Date: string | null;
  round2Status: string | null;
  saleStatusLabel: string;
  bankStatus: string | null;
  expectedTransferDate: string | null;
  agentName: string | null;
  permitBadge: string;
  registrationBadge: string;
  waterMeterBadge: string;
  electricMeterBadge: string;
}

export interface PlotDetailReport {
  reportDate: string;
  query: string;
  matches: PlotDetailItem[];
  totalMatched: number;
}

export interface CompletedHousePlotItem {
  plotLabel: string;
  found: boolean;
  isCompleted: boolean;
  isTransferred: boolean;
  actualPct: number;
  saleStatusLabel: string;
  qcPendingCount: number;
}

export interface CompletedHousesReport {
  reportDate: string;
  rawArgs: string;
  projectName: string | null;
  availableProjects: string[];
  mode: 'project_all' | 'selected_plots';
  totalPlotsInProject: number;
  completedNotTransferred: CompletedHousePlotItem[];
  transferred: CompletedHousePlotItem[];
  selectedItems: CompletedHousePlotItem[];
}

export type AdminDocBucket = 'done' | 'paid' | 'in_progress' | 'not_started';

export interface AdminDocPlotItem {
  plotLabel: string;
  found: boolean;
  bucket: AdminDocBucket;
  docStatusLabel: string;
  docIcon: string;
  docDate: string | null;
  meterNo: string | null;
  imageUrl?: string | null;
  isHouseCompleted: boolean;
  actualPct: number;
}

export interface AdminDocReport {
  reportDate: string;
  docType: AdminDocType;
  rawArgs: string;
  projectName: string | null;
  availableProjects: string[];
  mode: 'project_all' | 'selected_plots';
  totalPlotsInProject: number;
  doneItems: AdminDocPlotItem[];
  paidItems: AdminDocPlotItem[];
  inProgressItems: AdminDocPlotItem[];
  notStartedCount: number;
  completedHouseNotStarted: AdminDocPlotItem[];
  selectedItems: AdminDocPlotItem[];
}

const THAI_FULL_MONTHS = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
] as const;

function getThaiMonthLabel(dateStr: string): string {
  const [yStr, mStr] = dateStr.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const mLabel = THAI_FULL_MONTHS[m - 1] ?? mStr;
  const beYear = y < 2400 ? y + 543 : y;
  return `${mLabel} ${beYear}`;
}

function getMonthEndStr(dateStr: string): string {
  const [y, m] = dateStr.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${dateStr.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;
}

function getScopedProjects(raw: DailySummaryRawData) {
  const openCommercial = (raw.projects || []).filter(
    (p) => p?.name && !p.is_closed && !isExternalProject(p),
  );
  const construction = openCommercial.filter((p) => isRelevantExecutiveProject(p.name));

  const constructionKeys = new Set(construction.map((p) => normalizeProjectKey(p.name)));
  const salesKeys = new Set(openCommercial.map((p) => normalizeProjectKey(p.name)));

  return {
    constructionNames: construction.map((p) => String(p.name)).sort(compareProjectName),
    constructionKeys,
    openCommercialNames: openCommercial.map((p) => String(p.name)).sort(compareProjectName),
    salesKeys,
  };
}

function createPlotProgressCalculator(raw: DailySummaryRawData, todayStr: string) {
  const templatesByHouseType = new Map<string, DailySummaryRawData['taskTemplates']>();
  for (const t of raw.taskTemplates || []) {
    const key = String(t.house_type_id);
    const list = templatesByHouseType.get(key);
    if (list) list.push(t);
    else templatesByHouseType.set(key, [t]);
  }

  const assignMap = new Map<string, DailySummaryRawData['assignments'][number]>();
  for (const a of raw.assignments || []) {
    assignMap.set(`${a.plot_id}::${a.task_template_id}`, a);
  }

  const schedMap = new Map<string, DailySummaryRawData['schedules'][number]>();
  for (const s of raw.schedules || []) {
    schedMap.set(`${s.plot_id}::${s.task_template_id}`, s);
  }

  return (plot: RawPlotRow | null | undefined) => {
    if (!plot) return { actualPct: 0, plannedPct: 0, countedTasks: 0 };
    const templates = templatesByHouseType.get(String(plot.house_type_id)) || [];
    let totalCost = 0;
    let weightedActual = 0;
    let weightedPlanned = 0;
    let countedTasks = 0;

    for (const tmpl of templates) {
      if (tmpl.is_progress_counted === false) continue;
      const key = `${plot.id}::${tmpl.id}`;
      const assign = assignMap.get(key);
      if (assign?.is_excluded) continue;

      countedTasks++;
      const cost = Number(tmpl.cost) > 0 ? Number(tmpl.cost) : 1;
      const actualProg = Number(assign?.current_progress) || 0;
      const sched = schedMap.get(key);
      const plannedProg = sched
        ? computeTaskPlannedProgress(sched.planned_start, sched.planned_end, todayStr)
        : 0;

      totalCost += cost;
      weightedActual += actualProg * cost;
      weightedPlanned += plannedProg * cost;
    }

    const completed = isPlotCompleted(plot);
    const actualPct =
      totalCost > 0 ? weightedActual / totalCost : completed ? 100 : Number(plot.progress) || 0;
    const plannedPct = totalCost > 0 ? weightedPlanned / totalCost : completed ? 100 : 0;
    return { actualPct, plannedPct, countedTasks };
  };
}

function buildSalesPlotAndLeadMaps(raw: DailySummaryRawData, salesKeys: Set<string>) {
  const plotById = new Map<string, RawPlotRow>();
  for (const p of raw.plots || []) {
    if (salesKeys.has(normalizeProjectKey(p.project_name))) {
      plotById.set(String(p.id), p);
    }
  }
  const leadById = new Map<string, RawLeadRow>();
  for (const l of raw.leads || []) {
    leadById.set(String(l.id), l);
  }

  const matchesSales = (projName: unknown): boolean => {
    const clean = String(projName || '').trim();
    if (!clean) return false;
    if (isExternalProject(clean, raw.projects)) return false;
    return salesKeys.has(normalizeProjectKey(clean));
  };

  return { plotById, leadById, matchesSales };
}

function getSaleStageLabel(sale?: RawSaleRow | null, lead?: RawLeadRow | null): string {
  const status = String(sale?.contract_status || lead?.status || '').toLowerCase();
  const stage = String(sale?.crm_stage || '').toLowerCase();
  const crm = String(lead?.crm_status || '');
  const bank = String(sale?.bank_status || '').toLowerCase();

  if (isTransferredStatus(status, crm, stage)) return 'โอนแล้ว';
  if (isCancelledStatus(status, crm)) return 'ยกเลิกจอง';
  if (stage === 'transfer_pending' || crm.includes('รอโอน')) return 'รอโอน';
  if (stage === 'loan_approved' || bank === 'approved' || crm.includes('สินเชื่อผ่าน')) {
    return 'สินเชื่อผ่าน';
  }
  if (stage === 'loan_rejected' || bank === 'rejected' || crm.includes('ไม่ผ่าน')) {
    return 'สินเชื่อไม่ผ่าน';
  }
  if (stage === 'loan_submitted' || bank === 'pre-approved' || crm.includes('Pre-Approval')) {
    return 'ยื่นสินเชื่อ';
  }
  if (status === 'contracted' || stage === 'contracted' || crm.includes('ทำสัญญา')) {
    return 'ทำสัญญาแล้ว';
  }
  return 'จองแล้ว';
}

function resolveAgentName(lead?: RawLeadRow | null): string | null {
  const name = (lead?.closing_agent || lead?.agent_name || '').trim();
  return name || null;
}

export function buildQcCommandReport(
  raw: DailySummaryRawData,
  reportDate?: string | Date,
): QcCommandReport {
  const window = getBangkokDayWindow(reportDate);
  const { constructionNames, constructionKeys } = getScopedProjects(raw);

  const plotById = new Map<string, RawPlotRow>();
  for (const p of raw.plots || []) {
    if (constructionKeys.has(normalizeProjectKey(p.project_name))) {
      plotById.set(String(p.id), p);
    }
  }

  const taskNameById = new Map<string, string>();
  for (const t of raw.taskTemplates || []) {
    taskNameById.set(String(t.id), String(t.task_name || 'ไม่ระบุงาน'));
  }

  const queueRows =
    raw.inspectionQueue && raw.inspectionQueue.length > 0
      ? raw.inspectionQueue.filter((q) => plotById.has(String(q.plot_id)))
      : buildInspectionQueueFallback(raw.assignments || [], plotById);

  let qcPendingCount = 0;
  let qcOverdue3Days = 0;
  let sePendingCount = 0;
  let reworkCount = 0;
  const qcItems: QcQueueDetailItem[] = [];

  for (const q of queueRows) {
    const plot = plotById.get(String(q.plot_id));
    if (!plot) continue;
    const createdDay = toBangkokDateString(q.created_at);
    const waitingDays = createdDay ? Math.max(0, diffCalendarDays(createdDay, window.dateStr)) : 0;

    if (q.statusFor === 'QC') {
      qcPendingCount++;
      if (waitingDays >= 3) qcOverdue3Days++;
      qcItems.push({
        projectName: String(plot.project_name || ''),
        plotLabel: String(plot.plot_name || plot.id),
        taskName: String(q.task_name || taskNameById.get(String(q.task_template_id)) || 'ไม่ระบุงาน'),
        foremanName: (q.foreman || plot.foreman_name || '').trim() || null,
        waitingDays,
        statusFor: 'QC',
      });
    } else if (q.statusFor === 'Site Engineer') {
      sePendingCount++;
    } else if (q.statusFor === 'Rework') {
      reworkCount++;
    }
  }

  const peItems: QcQueueDetailItem[] = [];
  for (const qi of raw.qcInspections || []) {
    if (qi.document_status !== 'pending_pe') continue;
    const plot = plotById.get(String(qi.plot_id));
    if (!plot) continue;
    const createdDay = toBangkokDateString(qi.submitted_at || qi.created_at);
    const waitingDays = createdDay ? Math.max(0, diffCalendarDays(createdDay, window.dateStr)) : 0;
    peItems.push({
      projectName: String(plot.project_name || ''),
      plotLabel: String(plot.plot_name || plot.id),
      taskName: taskNameById.get(String(qi.task_template_id)) || 'ไม่ระบุงาน',
      foremanName: (plot.foreman_name || '').trim() || null,
      waitingDays,
      statusFor: 'PE',
    });
  }

  qcItems.sort((a, b) => compareProjectPlot(a, b) || b.waitingDays - a.waitingDays);
  peItems.sort((a, b) => compareProjectPlot(a, b) || b.waitingDays - a.waitingDays);

  return {
    reportDate: window.dateStr,
    projectNames: constructionNames,
    qcPendingCount,
    qcOverdue3Days,
    pePendingCount: peItems.length,
    sePendingCount,
    reworkCount,
    qcItems,
    peItems,
  };
}

export function buildMonthlyTransfersReport(
  raw: DailySummaryRawData,
  reportDate?: string | Date,
): MonthlyTransfersReport {
  const window = getBangkokDayWindow(reportDate);
  const monthEndStr = getMonthEndStr(window.dateStr);
  const { salesKeys } = getScopedProjects(raw);
  const { plotById, leadById, matchesSales } = buildSalesPlotAndLeadMaps(raw, salesKeys);

  const itemsByKey = new Map<string, MonthlyTransferItem>();

  for (const sale of raw.sales || []) {
    const plot = sale.plot_id ? plotById.get(String(sale.plot_id)) : null;
    const lead = sale.lead_id ? leadById.get(String(sale.lead_id)) : null;
    const projName = String(plot?.project_name || lead?.project_name || '').trim();
    if (!matchesSales(projName)) continue;
    if (isCancelledStatus(sale.contract_status, sale.crm_stage) || sale.cancelled_at) continue;

    const tDay = toBangkokDateString(sale.transferred_at || lead?.transferred_date);
    if (!tDay || tDay < window.monthStartStr || tDay > monthEndStr) continue;

    const key = sale.plot_id ? `plot:${sale.plot_id}` : `sale:${sale.id}`;
    if (!itemsByKey.has(key)) {
      itemsByKey.set(key, {
        projectName: projName,
        plotLabel: String(plot?.plot_name || plot?.id || lead?.interested_plot_name || 'ไม่ระบุแปลง'),
        transferDate: tDay,
        agentName: resolveAgentName(lead),
      });
    }
  }

  for (const lead of raw.leads || []) {
    if (!matchesSales(lead.project_name)) continue;
    if (isCancelledStatus(lead.status, lead.crm_status)) continue;
    const tDay = toBangkokDateString(lead.transferred_date);
    if (!tDay || tDay < window.monthStartStr || tDay > monthEndStr) continue;
    const key = lead.interested_plot_id ? `plot:${lead.interested_plot_id}` : `lead:${lead.id}`;
    if (itemsByKey.has(key)) continue;
    const plot = lead.interested_plot_id ? plotById.get(String(lead.interested_plot_id)) : null;
    itemsByKey.set(key, {
      projectName: String(plot?.project_name || lead.project_name || ''),
      plotLabel: String(plot?.plot_name || lead.interested_plot_name || 'ไม่ระบุแปลง'),
      transferDate: tDay,
      agentName: resolveAgentName(lead),
    });
  }

  const items = Array.from(itemsByKey.values()).sort(
    (a, b) => compareProjectPlot(a, b) || a.transferDate.localeCompare(b.transferDate),
  );

  const countByProj = new Map<string, number>();
  for (const item of items) {
    countByProj.set(item.projectName, (countByProj.get(item.projectName) || 0) + 1);
  }
  const byProject = Array.from(countByProj.entries())
    .map(([projectName, count]) => ({ projectName, count }))
    .sort((a, b) => compareProjectName(a.projectName, b.projectName));

  return {
    reportDate: window.dateStr,
    monthLabel: getThaiMonthLabel(window.dateStr),
    totalCount: items.length,
    byProject,
    items,
  };
}

export function buildMonthlyBookingsReport(
  raw: DailySummaryRawData,
  reportDate?: string | Date,
): MonthlyBookingsReport {
  const window = getBangkokDayWindow(reportDate);
  const { salesKeys } = getScopedProjects(raw);
  const { matchesSales } = buildSalesPlotAndLeadMaps(raw, salesKeys);

  // Unified Gross bookings & cancellations (1:1 parity with SalesDashboardExcelStyle & /สรุป)
  const unified = buildUnifiedBookingRecords(raw, matchesSales);

  const bookedMtd = unified.filter(
    (r) => r.bookDate !== null && r.bookDate >= window.monthStartStr && r.bookDate <= window.dateStr,
  );
  const cancelledMtdCount = unified.filter(
    (r) => r.cancelDate !== null && r.cancelDate >= window.monthStartStr && r.cancelDate <= window.dateStr,
  ).length;

  const items: MonthlyBookingItem[] = bookedMtd
    .map((r) => ({
      projectName: r.projectName,
      plotLabel: r.plotLabel,
      bookingDate: r.bookDate as string,
      stageLabel: r.stageLabel,
      isRental: r.isRental,
      isCancelled: r.isCancelled,
      agentName: r.agentName,
    }))
    .sort((a, b) => compareProjectPlot(a, b) || a.bookingDate.localeCompare(b.bookingDate));

  const rentalBookingsCount = items.filter((i) => i.isRental).length;
  const purchaseBookingsCount = items.length - rentalBookingsCount;

  const countByProj = new Map<string, number>();
  for (const item of items) {
    countByProj.set(item.projectName, (countByProj.get(item.projectName) || 0) + 1);
  }
  const byProject = Array.from(countByProj.entries())
    .map(([projectName, count]) => ({ projectName, count }))
    .sort((a, b) => compareProjectName(a.projectName, b.projectName));

  return {
    reportDate: window.dateStr,
    monthLabel: getThaiMonthLabel(window.dateStr),
    bookingsCount: items.length,
    purchaseBookingsCount,
    rentalBookingsCount,
    cancellationsCount: cancelledMtdCount,
    netBookingsCount: items.length - cancelledMtdCount,
    byProject,
    items,
  };
}

function extractMatrixExpectedDate(text?: string | null): string | null {
  if (!text) return null;
  const parsedCrm = extractExpectedTransferDate(text);
  if (parsedCrm) return parsedCrm;

  const isoMatch = text.match(
    /(?:\[วันคาดว่าจะโอน:\s*([0-9]{4}-[0-9]{2}-[0-9]{2})\]|(?:วัน)?คาด(?:ว่าจะ|การณ์)?โอน[:\s]*(\d{4})-(\d{2})-(\d{2}))/,
  );
  if (isoMatch) {
    return isoMatch[1] || `${isoMatch[2]}-${isoMatch[3]}-${isoMatch[4]}`;
  }

  const months: Record<string, string> = {
    'ม.ค.': '01', 'ก.พ.': '02', 'มี.ค.': '03', 'เม.ย.': '04', 'พ.ค.': '05', 'มิ.ย.': '06',
    'ก.ค.': '07', 'ส.ค.': '08', 'ก.ย.': '09', 'ต.ค.': '10', 'พ.ย.': '11', 'ธ.ค.': '12',
  };
  const match = text.match(/(?:คาดโอน|โอน|นัดโอน)\s*([0-9]{1,2})\s*([^\s]+)\s*([0-9]{2,4})/);
  if (match) {
    const day = String(match[1]).padStart(2, '0');
    const mName = match[2];
    let mNum = months[mName];
    if (!mNum) {
      const foundKey = Object.keys(months).find((k) => mName.includes(k.replace('.', '')));
      if (foundKey) mNum = months[foundKey];
    }
    let year = Number(match[3]);
    if (year < 100) year += 2500;
    if (year > 2500) year -= 543;
    if (mNum) return `${year}-${mNum}-${day}`;
  }
  return null;
}

/** Internal join helper only (mirrors TransferTrackingMatrixView); customer names are never exposed in outputs. */
function extractHighlightNoteCustomerName(note?: string | null): string | null {
  if (!note) return null;
  const mCust = note.match(/ลูกค้า:\s*([^(]+)/);
  if (mCust) return mCust[1].trim();
  const mRent = note.match(/(?:เช่า|จองเช่า):[^(]*\(([^)]+)\)/);
  if (mRent) return mRent[1].trim();
  return null;
}

function isMatrixRentalPlot(plot: RawPlotRow): boolean {
  return Boolean(
    plot.current_tenant_name ||
      plot.rental_program ||
      (plot.sale_status || '').toLowerCase() === 'rented' ||
      (plot.highlight_note && /เช่า:|จองเช่า:/i.test(plot.highlight_note)),
  );
}

interface ResolvedTransferCandidate {
  plot: RawPlotRow;
  plotId: string;
  projectName: string;
  plotLabel: string;
  effectiveSale?: RawSaleRow;
  lead?: RawLeadRow;
  isRental: boolean;
  isRentalContracted: boolean;
  isCancelled: boolean;
  isTransferred: boolean;
  expectedTransferDate: string | null;
  rentalLeaseStartDate: string | null;
  actualTransferDate: string | null;
  actualPct: number;
  countedTasks: number;
  openDefectsCount: number;
  defectForeman: string | null;
}

/**
 * Shared candidate collector matching TransferTrackingMatrixView (ตารางติดตามบ้านรอโอน):
 * - Open, non-external projects and non-infrastructure plots
 * - Extracts expected transfer dates from sales, leads, lead notes, sale notes, and plot highlight_note
 * - Resolves rental, cancelled, and transferred flags consistently for both `/คาดโอน` and `/พร้อมโอน`
 */
function collectTransferCandidates(
  raw: DailySummaryRawData,
  window: ReturnType<typeof getBangkokDayWindow>,
): {
  plotById: Map<string, RawPlotRow>;
  candidates: ResolvedTransferCandidate[];
} {
  const { salesKeys } = getScopedProjects(raw);
  const { plotById, leadById } = buildSalesPlotAndLeadMaps(raw, salesKeys);
  const calcProgress = createPlotProgressCalculator(raw, window.dateStr);

  const houseTypeById = new Map<string, { type_name?: string | null; is_infrastructure?: boolean | null }>();
  for (const ht of raw.houseTypes || []) {
    houseTypeById.set(String(ht.id), ht);
  }

  const openDefectsByPlot = new Map<string, number>();
  const defectForemanByPlot = new Map<string, string>();
  for (const d of raw.defects || []) {
    if (!isDefectOpen(d)) continue;
    const pid = String(d.plot_id);
    const plot = plotById.get(pid);
    if (
      plot &&
      plot.handover_cycle !== undefined &&
      plot.handover_cycle !== null &&
      d.handover_cycle !== undefined &&
      d.handover_cycle !== null &&
      d.handover_cycle !== plot.handover_cycle
    ) {
      continue;
    }
    openDefectsByPlot.set(pid, (openDefectsByPlot.get(pid) || 0) + 1);
    const fm = (d.foreman_name || '').trim();
    if (fm && !defectForemanByPlot.has(pid)) {
      defectForemanByPlot.set(pid, fm);
    }
  }

  const byNewestCreated = (
    a: { created_at?: string | null; updated_at?: string | null },
    b: { created_at?: string | null; updated_at?: string | null },
  ) => {
    const tA = Date.parse(a.created_at || a.updated_at || '') || 0;
    const tB = Date.parse(b.created_at || b.updated_at || '') || 0;
    return tB - tA;
  };

  const allSales = [...(raw.sales || [])].sort(byNewestCreated);
  const allLeads = [...(raw.leads || [])].sort(byNewestCreated);
  const allRentals = raw.rentalContracts || [];

  const candidates: ResolvedTransferCandidate[] = [];

  for (const plot of plotById.values()) {
    const ht = plot.house_type_id ? houseTypeById.get(String(plot.house_type_id)) : undefined;
    if (ht?.is_infrastructure || ht?.type_name === 'สาธารณูปโภค') continue;

    const pProjKey = normalizeProjectKey(plot.project_name);
    const plotLabel = String(plot.plot_name || plot.id);

    // Match sale (strict project guard matching TransferTrackingMatrixView; newest-first)
    const matchedSales = allSales.filter((s) => {
      const sPlot = s.plot_id ? plotById.get(String(s.plot_id)) : null;
      const saleProj = s.project_name || sPlot?.project_name;
      if (saleProj && normalizeProjectKey(saleProj) !== pProjKey) return false;

      if (String(s.plot_id) === String(plot.id)) return true;
      if (saleProj && normalizeProjectKey(saleProj) === pProjKey) {
        if (String(s.plot_id) === String(plot.plot_name)) return true;
        if (s.plot_name && String(s.plot_name) === String(plot.plot_name)) return true;
        if (String(s.plot_id) === `${plot.project_name}-${plot.plot_name}`) return true;
      }
      return false;
    });

    const activeSales = matchedSales.filter((s) => {
      if (isCancelledStatus(s.contract_status, s.crm_stage) || Boolean(s.cancelled_at)) {
        return false;
      }
      const linkedLead = s.lead_id ? leadById.get(String(s.lead_id)) : undefined;
      if (linkedLead && (isCancelledStatus(linkedLead.status, linkedLead.crm_status) || Boolean(linkedLead.cancelled_at))) {
        return false;
      }
      return true;
    });

    // Prefer the newest active sale with an expected transfer date, falling back to the newest active sale
    const effectiveSale =
      activeSales.find((s) => Boolean(toBangkokDateString(s.expected_transfer_date))) ||
      activeSales[0];

    // Match lead (newest-first; prioritize exact buyer name from highlight_note over stale inquiry leads)
    const custFromPlot = extractHighlightNoteCustomerName(plot.highlight_note);
    const saleLead = effectiveSale?.lead_id
      ? leadById.get(String(effectiveSale.lead_id))
      : undefined;

    const sameProjectAllLeads = allLeads.filter(
      (l) => !l.project_name || normalizeProjectKey(l.project_name) === pProjKey,
    );
    const sameProjectActiveLeads = sameProjectAllLeads.filter(
      (l) => !isCancelledStatus(l.status, l.crm_status) && !l.cancelled_at,
    );

    const highlightLead = custFromPlot
      ? sameProjectActiveLeads.find(
          (l) => l.customer_name && l.customer_name.trim() === custFromPlot.trim(),
        )
      : undefined;

    const matchesPlotLead = (l: RawLeadRow): boolean => {
      if (l.interested_plot_id && String(l.interested_plot_id) === String(plot.id)) return true;
      if (l.interested_plot_name && String(l.interested_plot_name) === String(plot.plot_name)) return true;
      if (l.interested_plot_id && String(l.interested_plot_id) === `${plot.project_name}-${plot.plot_name}`) {
        return true;
      }
      return false;
    };

    const plotMatchingLeads = sameProjectActiveLeads.filter(matchesPlotLead);
    const plotMatchingAllLeads = sameProjectAllLeads.filter(matchesPlotLead);

    const plotLead =
      plotMatchingLeads.find((l) =>
        Boolean(
          toBangkokDateString(l.expected_transfer_date) ||
            extractMatrixExpectedDate(l.notes) ||
            l.booking_date ||
            l.transferred_date,
        ),
      ) || plotMatchingLeads[0];

    const lead = saleLead || highlightLead || plotLead;

    // Match rental contract
    const rentalContract = allRentals
      .filter((rc) => {
        if (['Cancelled', 'MovedOut'].includes(rc.status || '')) return false;
        if (rc.project_name && normalizeProjectKey(rc.project_name) !== pProjKey) return false;
        return (
          String(rc.plot_id) === String(plot.id) ||
          (rc.plot_name && String(rc.plot_name) === String(plot.plot_name))
        );
      })
      .sort((a, b) => Date.parse(b.created_at || '') - Date.parse(a.created_at || ''))[0];

    const isRental =
      isMatrixRentalPlot(plot) ||
      Boolean(rentalContract) ||
      ['rent', 'rent_to_own'].includes((effectiveSale?.deal_type || lead?.deal_type || '').toLowerCase()) ||
      ['active', 'renewed', 'pendingcontract'].includes((lead?.rental_status || '').toLowerCase());

    const isCancelled =
      !isRental &&
      ((matchedSales.length > 0 && activeSales.length === 0 && !lead) ||
        (matchedSales.length === 0 &&
          plotMatchingAllLeads.length > 0 &&
          plotMatchingLeads.length === 0 &&
          !highlightLead));

    // Qualification check (mirrors TransferTrackingMatrixView lines 240-246)
    const isReservedOrTransferred = [
      'booked',
      'contracted',
      'reserved',
      'transfer_pending',
      'transferred',
    ].includes((plot.sale_status || '').toLowerCase());
    const hasHighlightActivity = Boolean(
      plot.highlight_note && /(ลูกค้า:|จอง:|โอน|เช่า:)/i.test(plot.highlight_note),
    );
    const extractLeadExpectedDate = (l?: RawLeadRow | null): string | null =>
      l
        ? toBangkokDateString(l.expected_transfer_date) || extractMatrixExpectedDate(l.notes)
        : null;

    const expectedTransferDate =
      toBangkokDateString(effectiveSale?.expected_transfer_date) ||
      extractLeadExpectedDate(saleLead) ||
      extractLeadExpectedDate(highlightLead) ||
      extractLeadExpectedDate(plotLead) ||
      extractMatrixExpectedDate(effectiveSale?.notes) ||
      extractMatrixExpectedDate(plot.highlight_note) ||
      null;

    const qualified =
      isRental ||
      Boolean(plot.has_customer) ||
      isReservedOrTransferred ||
      activeSales.length > 0 ||
      hasHighlightActivity ||
      Boolean(expectedTransferDate);
    if (!qualified) continue;

    const isPlotTransferred =
      Boolean(plot.is_completed) || (plot.sale_status || '').toLowerCase() === 'transferred';
    const isSaleTransferred = Boolean(
      effectiveSale &&
        (isTransferredStatus(effectiveSale.contract_status, undefined, effectiveSale.crm_stage) ||
          Boolean(effectiveSale.transferred_at)),
    );
    const isLeadTransferred = Boolean(
      lead && (isTransferredStatus(lead.status, lead.crm_status) || Boolean(lead.transferred_date)),
    );
    const isNoteTransferred = Boolean(plot.highlight_note && /โอนแล้ว/i.test(plot.highlight_note));
    const isTransferred = isRental
      ? false
      : isPlotTransferred || isSaleTransferred || isLeadTransferred || isNoteTransferred;

    const isRentalContracted = !isRental
      ? false
      : Boolean(
          (rentalContract &&
            ['active', 'renewed', 'convertedtobuy'].includes((rentalContract.status || 'active').toLowerCase())) ||
            (plot.sale_status || '').toLowerCase() === 'rented' ||
            Boolean(lead?.active_rental_contract_id) ||
            ['active', 'rented', 'contracted'].includes((lead?.rental_status || '').toLowerCase()) ||
            Boolean(plot.lease_start_date && plot.current_tenant_name) ||
            Boolean(
              plot.highlight_note &&
                /เช่า:/i.test(plot.highlight_note) &&
                !/จองเช่า:/i.test(plot.highlight_note),
            ),
        );

    const rentalLeaseStartDate = isRental
      ? toBangkokDateString(rentalContract?.lease_start_date) ||
        toBangkokDateString(plot.lease_start_date) ||
        toBangkokDateString(lead?.rental_start_date) ||
        expectedTransferDate ||
        null
      : null;

    const actualTransferDate =
      toBangkokDateString(effectiveSale?.transferred_at) ||
      toBangkokDateString(lead?.transferred_date) ||
      (isPlotTransferred ? toBangkokDateString(plot.paused_for_sale_at) : null) ||
      (isPlotTransferred ? toBangkokDateString(plot.handover_completed_at) : null) ||
      (isPlotTransferred ? toBangkokDateString(plot.registration_date) : null) ||
      (isPlotTransferred ? expectedTransferDate : null);

    const { actualPct, countedTasks } = calcProgress(plot);

    candidates.push({
      plot,
      plotId: String(plot.id),
      projectName: String(plot.project_name || ''),
      plotLabel,
      effectiveSale,
      lead,
      isRental,
      isRentalContracted,
      isCancelled,
      isTransferred,
      expectedTransferDate,
      rentalLeaseStartDate,
      actualTransferDate,
      actualPct,
      countedTasks,
      openDefectsCount: openDefectsByPlot.get(String(plot.id)) || 0,
      defectForeman: defectForemanByPlot.get(String(plot.id)) || null,
    });
  }

  return { plotById, candidates };
}

/**
 * Mirrors TransferTrackingMatrixView (ตารางติดตามบ้านรอโอน) for the current Bangkok month:
 * - Starts from qualified non-infrastructure plots in open, non-external projects
 * - Extracts expected transfer dates from sales, leads, lead notes, sale notes, and plot highlight_note
 * - Separates current month rows into waiting (รอโอน), transferred (โอนแล้ว), and rental (บ้านเช่า)
 * - Excludes prior-month overdue plots so totals match the Transfer Tracking Matrix default month view 1:1
 */
export function buildExpectedTransfersReport(
  raw: DailySummaryRawData,
  reportDate?: string | Date,
): ExpectedTransfersReport {
  const window = getBangkokDayWindow(reportDate);
  const currentMonthPrefix = window.dateStr.slice(0, 7); // YYYY-MM
  const { candidates } = collectTransferCandidates(raw, window);

  const waiting: ExpectedTransferDetailItem[] = [];
  const transferred: ExpectedTransferDetailItem[] = [];
  const rental: ExpectedTransferDetailItem[] = [];

  for (const c of candidates) {
    if (c.isCancelled) continue;

    // Filter strictly to current Bangkok month (YYYY-MM), matching TransferTrackingMatrixView default view
    const targetMonthDate = c.isRental ? c.rentalLeaseStartDate : c.expectedTransferDate;
    if (!targetMonthDate || !targetMonthDate.startsWith(currentMonthPrefix)) continue;

    const item: ExpectedTransferDetailItem = {
      plotId: c.plotId,
      projectName: c.projectName,
      plotLabel: c.plotLabel,
      expectedDate: targetMonthDate,
      actualTransferDate: c.actualTransferDate,
      daysDiffFromToday: diffCalendarDays(window.dateStr, targetMonthDate),
      isTransferred: c.isTransferred,
      isRental: c.isRental,
      isRentalContracted: c.isRentalContracted,
      houseProgressPct: c.actualPct,
      openDefectsCount: c.openDefectsCount,
      bankStatus: c.effectiveSale?.bank_status || null,
      agentName: resolveAgentName(c.lead),
    };

    if (c.isRental) {
      rental.push(item);
    } else if (c.isTransferred) {
      transferred.push(item);
    } else {
      waiting.push(item);
    }
  }

  const sortItems = (a: ExpectedTransferDetailItem, b: ExpectedTransferDetailItem) =>
    compareProjectPlot(a, b) || a.expectedDate.localeCompare(b.expectedDate);

  waiting.sort(sortItems);
  transferred.sort(sortItems);
  rental.sort(sortItems);

  return {
    reportDate: window.dateStr,
    monthLabel: getThaiMonthLabel(window.dateStr),
    totalInMatrix: waiting.length + transferred.length + rental.length,
    waiting,
    transferred,
    rental,
  };
}

/**
 * Evaluates transfer readiness for waiting purchase plots in either:
 * - `month` (`/พร้อมโอน`): first to last day of current Bangkok month (including overdue in current month)
 * - `next_7_days` (`/พร้อมโอน 7วัน`): Bangkok today through +6 days inclusive (supports cross-month/cross-year)
 */
export function buildTransferReadinessReport(
  raw: DailySummaryRawData,
  range: TransferReadinessRange,
  rawArgs = '',
  reportDate?: string | Date,
): TransferReadinessReport {
  const window = getBangkokDayWindow(reportDate);
  const startDate = range === 'next_7_days' ? window.dateStr : window.monthStartStr;
  const endDate =
    range === 'next_7_days' ? addCalendarDays(window.dateStr, 6) : getMonthEndStr(window.dateStr);

  if (range === 'invalid') {
    return {
      reportDate: window.dateStr,
      range,
      rawArgs: (rawArgs || '').trim(),
      startDate,
      endDate,
      items: [],
    };
  }

  const { plotById, candidates } = collectTransferCandidates(raw, window);

  const queueRows =
    raw.inspectionQueue && raw.inspectionQueue.length > 0
      ? raw.inspectionQueue.filter((q) => plotById.has(String(q.plot_id)))
      : buildInspectionQueueFallback(raw.assignments || [], plotById);

  const qcCountByPlot = new Map<string, number>();
  const reworkCountByPlot = new Map<string, number>();
  for (const q of queueRows) {
    const pid = String(q.plot_id);
    if (q.statusFor === 'QC') qcCountByPlot.set(pid, (qcCountByPlot.get(pid) || 0) + 1);
    else if (q.statusFor === 'Rework') {
      reworkCountByPlot.set(pid, (reworkCountByPlot.get(pid) || 0) + 1);
    }
  }

  const items: TransferReadinessItem[] = [];

  for (const c of candidates) {
    if (c.isRental || c.isCancelled || c.isTransferred) continue;
    if (!c.expectedTransferDate) continue;
    if (c.expectedTransferDate < startDate || c.expectedTransferDate > endDate) continue;

    const plot = c.plot;
    const sale = c.effectiveSale;
    const lead = c.lead;

    const followUpItems: string[] = [];
    const verifyItems: string[] = [];

    // 1. Construction progress & QC/Rework
    const hasProgressData =
      c.countedTasks > 0 ||
      Boolean(plot.is_completed) ||
      (plot.sale_status || '').toLowerCase() === 'ready_for_sale' ||
      plot.handover_status === 'completed' ||
      (plot.progress !== null && plot.progress !== undefined);
    const isHouseCompleted = isHouseConstructionCompleted(plot, c.actualPct);

    if (!isHouseCompleted) {
      if (hasProgressData) {
        followUpItems.push(`งานก่อสร้าง ${Math.round(c.actualPct)}%`);
      } else {
        verifyItems.push('ความคืบหน้าก่อสร้าง');
      }
    }

    const reworkCount = reworkCountByPlot.get(c.plotId) || 0;
    const qcPendingCount = qcCountByPlot.get(c.plotId) || 0;
    if (reworkCount > 0) {
      followUpItems.push(`งานแก้ Rework ${reworkCount} งาน`);
    }
    if (qcPendingCount > 0) {
      followUpItems.push(`รอตรวจ QC ${qcPendingCount} งาน`);
    }

    // 2. Open Defects (current handover cycle)
    if (c.openDefectsCount > 0) {
      followUpItems.push(`Defect ค้าง ${c.openDefectsCount} รายการ`);
    }

    // 3. Documents (Permit & House Registration)
    const permitDoc = evaluateAdminDocStatus(plot, 'permit');
    if (permitDoc.bucket !== 'done') {
      if (plot.permit_status && plot.permit_status.trim()) {
        followUpItems.push(
          permitDoc.bucket === 'in_progress'
            ? 'ใบอนุญาตก่อสร้างอยู่ระหว่างดำเนินการ'
            : 'ใบอนุญาตก่อสร้างยังไม่ดำเนินการ',
        );
      } else {
        verifyItems.push('ใบอนุญาตก่อสร้าง');
      }
    }

    const regDoc = evaluateAdminDocStatus(plot, 'registration');
    if (regDoc.bucket !== 'done') {
      if (plot.registration_status && plot.registration_status.trim()) {
        followUpItems.push(
          regDoc.bucket === 'in_progress'
            ? 'ทะเบียนบ้านอยู่ระหว่างดำเนินการ'
            : 'ทะเบียนบ้านยังไม่ดำเนินการ',
        );
      } else {
        verifyItems.push('ทะเบียนบ้าน');
      }
    }

    // 4. Water & Electric Meters
    const waterDoc = evaluateAdminDocStatus(plot, 'water_meter');
    if (waterDoc.bucket !== 'done') {
      if (plot.water_meter_status && plot.water_meter_status.trim()) {
        followUpItems.push(
          waterDoc.bucket === 'paid'
            ? 'มิเตอร์น้ำจ่ายแล้วรอติดตั้ง'
            : waterDoc.bucket === 'in_progress'
              ? 'มิเตอร์น้ำอยู่ระหว่างดำเนินการ'
              : 'มิเตอร์น้ำยังไม่ดำเนินการ',
        );
      } else {
        verifyItems.push('มิเตอร์น้ำ');
      }
    }

    const elecDoc = evaluateAdminDocStatus(plot, 'electric_meter');
    if (elecDoc.bucket !== 'done') {
      if (plot.electric_meter_status && plot.electric_meter_status.trim()) {
        followUpItems.push(
          elecDoc.bucket === 'paid'
            ? 'มิเตอร์ไฟจ่ายแล้วรอติดตั้ง'
            : elecDoc.bucket === 'in_progress'
              ? 'มิเตอร์ไฟอยู่ระหว่างดำเนินการ'
              : 'มิเตอร์ไฟยังไม่ดำเนินการ',
        );
      } else {
        verifyItems.push('มิเตอร์ไฟ');
      }
    }

    // 5. Loan / Bank status (cash buyers skip loan requirement)
    const dealText = [
      sale?.bank_status,
      sale?.crm_stage,
      sale?.notes,
      lead?.crm_status,
      lead?.notes,
    ]
      .filter(Boolean)
      .join(' ');
    const isCashBuyer = /เงินสด|ซื้อสด|\bcash\b/i.test(dealText);

    if (!isCashBuyer) {
      const bankRaw = String(sale?.bank_status || '').trim();
      const stageLower = String(sale?.crm_stage || '').trim().toLowerCase();
      const leadCrm = String(lead?.crm_status || '').trim();

      const isPreApproved = /pre[- ]?approv/i.test(bankRaw);
      const isRejected =
        /reject|fail|ไม่ผ่าน/i.test(bankRaw) ||
        stageLower === 'loan_rejected' ||
        /ไม่ผ่าน|loan rejected/i.test(leadCrm);
      const isLoanApproved =
        !isRejected &&
        !isPreApproved &&
        (/approved|pass|ผ่าน|อนุมัติ/i.test(bankRaw) ||
          stageLower === 'loan_approved' ||
          stageLower === 'transfer_pending' ||
          Boolean(lead?.loan_approved_date) ||
          /สินเชื่อผ่าน|loan approved|รอโอน|transfer.?pending/i.test(leadCrm));
      const isLoanPending =
        !isRejected &&
        !isLoanApproved &&
        (isPreApproved ||
          /pending|submit|process|wait|ยื่น|รอ|พิจารณา/i.test(bankRaw) ||
          ['loan_submitted', 'loan_processing', 'document_prep'].includes(stageLower) ||
          /ยื่นกู้|pre-approval|เตรียมเอกสาร|รอผลสินเชื่อ/i.test(leadCrm));

      if (isRejected) {
        followUpItems.push('สินเชื่อไม่ผ่าน');
      } else if (isLoanPending) {
        followUpItems.push(
          isPreApproved ? 'สินเชื่ออยู่ระหว่างดำเนินการ (Pre-approved)' : 'สินเชื่ออยู่ระหว่างดำเนินการ',
        );
      } else if (!isLoanApproved) {
        verifyItems.push('สถานะสินเชื่อ');
      }
    }

    const status: TransferReadinessStatus =
      followUpItems.length > 0 ? 'follow_up' : verifyItems.length > 0 ? 'verify' : 'ready';

    const agentName =
      resolveAgentName(lead) ||
      String(sale?.agent_name || sale?.owner_name || '').trim() ||
      null;
    const foremanName =
      String(plot.handover_foreman_name || c.defectForeman || plot.foreman_name || '').trim() ||
      null;

    items.push({
      plotId: c.plotId,
      projectName: c.projectName,
      plotLabel: c.plotLabel,
      expectedDate: c.expectedTransferDate,
      daysDiffFromToday: diffCalendarDays(window.dateStr, c.expectedTransferDate),
      status,
      followUpItems,
      verifyItems,
      agentName,
      foremanName,
    });
  }

  // Sort oldest expected transfer date -> newest, tie-breaking by project -> plot naturally
  items.sort((a, b) => a.expectedDate.localeCompare(b.expectedDate) || compareProjectPlot(a, b));

  return {
    reportDate: window.dateStr,
    range,
    rawArgs: (rawArgs || '').trim(),
    startDate,
    endDate,
    items,
  };
}

export function buildHandoverDefectsReport(
  raw: DailySummaryRawData,
  reportDate?: string | Date,
): HandoverDefectsReport {
  const window = getBangkokDayWindow(reportDate);
  const expected = buildExpectedTransfersReport(raw, reportDate);
  const { salesKeys } = getScopedProjects(raw);
  const { plotById } = buildSalesPlotAndLeadMaps(raw, salesKeys);

  const defectsByPlot = new Map<string, DailySummaryRawData['defects']>();
  for (const d of raw.defects || []) {
    const pid = String(d.plot_id);
    const plot = plotById.get(pid);
    if (
      plot &&
      plot.handover_cycle !== undefined &&
      plot.handover_cycle !== null &&
      d.handover_cycle !== undefined &&
      d.handover_cycle !== null &&
      d.handover_cycle !== plot.handover_cycle
    ) {
      continue;
    }
    const list = defectsByPlot.get(pid);
    if (list) list.push(d);
    else defectsByPlot.set(pid, [d]);
  }

  const targetTransfers = expected.waiting;
  const plots: HandoverPlotDefectPlan[] = [];
  let plotsWithOpenDefects = 0;
  let totalOpenDefects = 0;
  let totalOverdueDefects = 0;

  for (const t of targetTransfers) {
    const plot = plotById.get(t.plotId);
    const plotDefects = defectsByPlot.get(t.plotId) || [];
    const openList = plotDefects.filter(isDefectOpen);
    const resolvedDefects = plotDefects.length - openList.length;

    let overdueDefects = 0;
    let progressSum = 0;
    const urgentDefectNotes: string[] = [];

    for (const d of openList) {
      progressSum += Number(d.progress) || 0;
      const planEnd = toBangkokDateString(d.planned_end);
      const isLate = Boolean(planEnd && planEnd < window.dateStr);
      if (isLate) overdueDefects++;

      const desc = String(d.description || '').trim();
      if (desc && urgentDefectNotes.length < 3) {
        const shortDesc = desc.length > 36 ? `${desc.slice(0, 36)}…` : desc;
        urgentDefectNotes.push(isLate ? `🔴 ${shortDesc}` : shortDesc);
      }
    }

    const avgDefectProgressPct =
      openList.length > 0 ? Math.round(progressSum / openList.length) : 100;

    if (openList.length > 0) plotsWithOpenDefects++;
    totalOpenDefects += openList.length;
    totalOverdueDefects += overdueDefects;

    const defectForeman = openList.find((d) => d.foreman_name)?.foreman_name;
    const foremanName =
      (plot?.handover_foreman_name || defectForeman || plot?.foreman_name || '').trim() || null;

    plots.push({
      plotId: t.plotId,
      projectName: t.projectName,
      plotLabel: t.plotLabel,
      expectedDate: t.expectedDate,
      daysDiffFromToday: t.daysDiffFromToday,
      foremanName,
      handoverStatus: plot?.handover_status || null,
      round1Date: toBangkokDateString(plot?.inspection_round1_date),
      round1Status: plot?.inspection_round1_status || null,
      round2Date: toBangkokDateString(plot?.inspection_round2_date),
      round2Status: plot?.inspection_round2_status || null,
      totalDefects: plotDefects.length,
      openDefects: openList.length,
      resolvedDefects,
      overdueDefects,
      avgDefectProgressPct,
      urgentDefectNotes,
    });
  }

  return {
    reportDate: window.dateStr,
    monthLabel: expected.monthLabel,
    totalTargetPlots: plots.length,
    plotsWithOpenDefects,
    totalOpenDefects,
    totalOverdueDefects,
    plots,
  };
}

export function buildDelayedPlotsReport(
  raw: DailySummaryRawData,
  reportDate?: string | Date,
): DelayedPlotsReport {
  const window = getBangkokDayWindow(reportDate);
  const { constructionNames, constructionKeys } = getScopedProjects(raw);
  const calcProgress = createPlotProgressCalculator(raw, window.dateStr);

  const items: DelayedPlotItem[] = [];
  for (const plot of raw.plots || []) {
    if (!constructionKeys.has(normalizeProjectKey(plot.project_name))) continue;
    if (isPlotCompleted(plot) || plot.sale_status === 'ready_for_sale') continue;

    const { actualPct, plannedPct, countedTasks } = calcProgress(plot);
    if (countedTasks === 0 || actualPct >= 100 || plannedPct <= 0) continue;
    if (actualPct + 0.5 >= plannedPct) continue;

    items.push({
      projectName: String(plot.project_name || ''),
      plotLabel: String(plot.plot_name || plot.id),
      actualPct,
      plannedPct,
      variancePct: actualPct - plannedPct,
      foremanName: (plot.foreman_name || '').trim() || null,
    });
  }

  items.sort((a, b) => compareProjectPlot(a, b) || a.variancePct - b.variancePct);

  return {
    reportDate: window.dateStr,
    projectNames: constructionNames,
    totalDelayed: items.length,
    items,
  };
}

export function buildStockReport(
  raw: DailySummaryRawData,
  reportDate?: string | Date,
): StockReport {
  const window = getBangkokDayWindow(reportDate);
  const { openCommercialNames } = getScopedProjects(raw);

  // Active non-cancelled, non-transferred sale plots
  const activeBookedPlotIds = new Set<string>();
  for (const sale of raw.sales || []) {
    if (!sale.plot_id) continue;
    if (isCancelledStatus(sale.contract_status, sale.crm_stage)) continue;
    if (isTransferredStatus(sale.contract_status, undefined, sale.crm_stage)) continue;
    activeBookedPlotIds.add(String(sale.plot_id));
  }

  const projects: StockProjectRow[] = [];
  let totalAvailable = 0;
  let totalBookedOrPending = 0;
  let totalTransferred = 0;

  for (const projName of openCommercialNames) {
    const pKey = normalizeProjectKey(projName);
    const pPlots = (raw.plots || []).filter((pl) => normalizeProjectKey(pl.project_name) === pKey);
    if (pPlots.length === 0) continue;

    let availablePlots = 0;
    let bookedOrPendingPlots = 0;
    let transferredPlots = 0;

    for (const pl of pPlots) {
      if (isPlotCompleted(pl)) {
        transferredPlots++;
        continue;
      }
      const status = String(pl.sale_status || '').toLowerCase();
      const isBooked =
        activeBookedPlotIds.has(String(pl.id)) ||
        Boolean(pl.has_customer) ||
        ['booked', 'reserved', 'contracted', 'transfer_pending', 'rented', 'sold'].includes(status);

      if (isBooked) bookedOrPendingPlots++;
      else availablePlots++;
    }

    if (availablePlots + bookedOrPendingPlots === 0) continue;

    totalAvailable += availablePlots;
    totalBookedOrPending += bookedOrPendingPlots;
    totalTransferred += transferredPlots;
    projects.push({
      projectName: projName,
      totalPlots: pPlots.length,
      availablePlots,
      bookedOrPendingPlots,
      transferredPlots,
    });
  }

  projects.sort((a, b) => compareProjectName(a.projectName, b.projectName));

  return {
    reportDate: window.dateStr,
    totalAvailable,
    totalBookedOrPending,
    totalTransferred,
    projects,
  };
}

export function buildFollowUpReport(
  raw: DailySummaryRawData,
  reportDate?: string | Date,
): FollowUpReport {
  const window = getBangkokDayWindow(reportDate);
  const { salesKeys } = getScopedProjects(raw);
  const { matchesSales } = buildSalesPlotAndLeadMaps(raw, salesKeys);

  const twentyFourHoursAgoMs = window.endMs - 24 * 60 * 60 * 1000;
  const slaAgentCounts = new Map<string, number>();
  const apptTodayMap = new Map<string, { projectName: string; agentName: string; count: number }>();
  const apptTomorrowMap = new Map<string, { projectName: string; agentName: string; count: number }>();

  let slaBreachTotal = 0;
  let appointmentsTodayTotal = 0;
  let appointmentsTomorrowTotal = 0;

  for (const lead of raw.leads || []) {
    if (!matchesSales(lead.project_name)) continue;
    if (isCancelledStatus(lead.status, lead.crm_status)) continue;
    if (isTransferredStatus(lead.status, lead.crm_status)) continue;

    const agent = resolveAgentName(lead) || 'ไม่ระบุเซลล์';
    const proj = String(lead.project_name || 'ไม่ระบุโครงการ').trim();

    if (!lead.contacted_date) {
      const createdMs = Date.parse(lead.lead_date || lead.created_at || '');
      if (Number.isFinite(createdMs) && createdMs <= twentyFourHoursAgoMs) {
        slaBreachTotal++;
        slaAgentCounts.set(agent, (slaAgentCounts.get(agent) || 0) + 1);
      }
    }

    const apptDay = toBangkokDateString(lead.appointment_date);
    if (apptDay === window.dateStr) {
      appointmentsTodayTotal++;
      const k = `${proj}::${agent}`;
      const cur = apptTodayMap.get(k);
      if (cur) cur.count++;
      else apptTodayMap.set(k, { projectName: proj, agentName: agent, count: 1 });
    } else if (apptDay === window.tomorrowStr) {
      appointmentsTomorrowTotal++;
      const k = `${proj}::${agent}`;
      const cur = apptTomorrowMap.get(k);
      if (cur) cur.count++;
      else apptTomorrowMap.set(k, { projectName: proj, agentName: agent, count: 1 });
    }
  }

  const slaByAgent = Array.from(slaAgentCounts.entries())
    .map(([agentName, count]) => ({ agentName, count }))
    .sort((a, b) => b.count - a.count || a.agentName.localeCompare(b.agentName, 'th'));

  const sortAppt = (a: { count: number; projectName: string }, b: { count: number; projectName: string }) =>
    b.count - a.count || a.projectName.localeCompare(b.projectName, 'th');

  return {
    reportDate: window.dateStr,
    slaBreachTotal,
    slaByAgent,
    appointmentsToday: Array.from(apptTodayMap.values()).sort(sortAppt),
    appointmentsTomorrow: Array.from(apptTomorrowMap.values()).sort(sortAppt),
    appointmentsTodayTotal,
    appointmentsTomorrowTotal,
  };
}

function normalizePlotSearch(val: unknown): string {
  return String(val || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
}

export function buildPlotDetailReport(
  raw: DailySummaryRawData,
  query: string,
  reportDate?: string | Date,
): PlotDetailReport {
  const window = getBangkokDayWindow(reportDate);
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return { reportDate: window.dateStr, query: '', matches: [], totalMatched: 0 };
  }

  const { salesKeys } = getScopedProjects(raw);
  const { plotById, leadById } = buildSalesPlotAndLeadMaps(raw, salesKeys);
  const calcProgress = createPlotProgressCalculator(raw, window.dateStr);

  const tokens = cleanQuery.split(/\s+/).filter(Boolean);
  const normFull = normalizePlotSearch(cleanQuery);

  const allPlots = Array.from(plotById.values());
  const exactMatches: RawPlotRow[] = [];
  const partialMatches: RawPlotRow[] = [];

  for (const plot of allPlots) {
    const pNameNorm = normalizePlotSearch(plot.plot_name || plot.id);
    const pIdNorm = normalizePlotSearch(plot.id);
    const projNorm = normalizePlotSearch(plot.project_name);
    const combined = `${projNorm}${pNameNorm}`;

    if (pNameNorm === normFull || pIdNorm === normFull) {
      exactMatches.push(plot);
      continue;
    }

    // Support queries like "/แปลง ไอลิน6 A-12" or "/แปลง 12"
    const allTokensMatch = tokens.every((tok) => {
      const nt = normalizePlotSearch(tok);
      return nt && (pNameNorm.includes(nt) || pIdNorm.includes(nt) || projNorm.includes(nt) || combined.includes(nt));
    });
    if (allTokensMatch) {
      partialMatches.push(plot);
    }
  }

  const matchedPlots = (exactMatches.length > 0 ? exactMatches : partialMatches).sort((a, b) =>
    compareProjectPlot(
      { projectName: a.project_name, plotLabel: String(a.plot_name || a.id) },
      { projectName: b.project_name, plotLabel: String(b.plot_name || b.id) },
    ),
  );

  const queueRows =
    raw.inspectionQueue && raw.inspectionQueue.length > 0
      ? raw.inspectionQueue
      : buildInspectionQueueFallback(raw.assignments || [], plotById);

  // Active sale lookup per plot (prefer newest non-cancelled sale)
  const saleByPlot = new Map<string, RawSaleRow>();
  for (const s of raw.sales || []) {
    if (!s.plot_id) continue;
    if (isCancelledStatus(s.contract_status, s.crm_stage) || s.cancelled_at) continue;
    if (!saleByPlot.has(String(s.plot_id))) {
      saleByPlot.set(String(s.plot_id), s);
    }
  }

  const matches: PlotDetailItem[] = matchedPlots.slice(0, 3).map((plot) => {
    const pid = String(plot.id);
    const { actualPct, plannedPct } = calcProgress(plot);

    let qcPendingCount = 0;
    let sePendingCount = 0;
    let reworkCount = 0;
    for (const q of queueRows) {
      if (String(q.plot_id) !== pid) continue;
      if (q.statusFor === 'QC') qcPendingCount++;
      else if (q.statusFor === 'Site Engineer') sePendingCount++;
      else if (q.statusFor === 'Rework') reworkCount++;
    }

    let openDefectsCount = 0;
    let overdueDefectsCount = 0;
    for (const d of raw.defects || []) {
      if (String(d.plot_id) !== pid || !isDefectOpen(d)) continue;
      openDefectsCount++;
      const planEnd = toBangkokDateString(d.planned_end);
      if (planEnd && planEnd < window.dateStr) overdueDefectsCount++;
    }

    const sale = saleByPlot.get(pid);
    const lead = sale?.lead_id ? leadById.get(String(sale.lead_id)) : undefined;

    let saleStatusLabel = 'ว่างพร้อมขาย';
    if (isPlotCompleted(plot)) {
      saleStatusLabel = 'โอนกรรมสิทธิ์แล้ว ✅';
    } else if (sale) {
      saleStatusLabel = getSaleStageLabel(sale, lead);
    } else if (plot.has_customer || plot.sale_status === 'booked') {
      saleStatusLabel = 'มีลูกค้าจองแล้ว';
    } else if (plot.sale_status === 'ready_for_sale') {
      saleStatusLabel = 'บ้านพร้อมขาย (ว่าง)';
    }

    return {
      plotId: pid,
      projectName: String(plot.project_name || ''),
      plotLabel: String(plot.plot_name || plot.id),
      foremanName: (plot.foreman_name || '').trim() || null,
      handoverForemanName: (plot.handover_foreman_name || '').trim() || null,
      actualPct,
      plannedPct,
      variancePct: actualPct - plannedPct,
      qcPendingCount,
      sePendingCount,
      reworkCount,
      openDefectsCount,
      overdueDefectsCount,
      round1Date: toBangkokDateString(plot.inspection_round1_date),
      round1Status: plot.inspection_round1_status || null,
      round2Date: toBangkokDateString(plot.inspection_round2_date),
      round2Status: plot.inspection_round2_status || null,
      saleStatusLabel,
      bankStatus: sale?.bank_status || null,
      expectedTransferDate: toBangkokDateString(sale?.expected_transfer_date),
      agentName: resolveAgentName(lead),
      permitBadge: evaluateAdminDocStatus(plot, 'permit').icon,
      registrationBadge: evaluateAdminDocStatus(plot, 'registration').icon,
      waterMeterBadge: evaluateAdminDocStatus(plot, 'water_meter').icon,
      electricMeterBadge: evaluateAdminDocStatus(plot, 'electric_meter').icon,
    };
  });

  return {
    reportDate: window.dateStr,
    query: cleanQuery,
    matches,
    totalMatched: matchedPlots.length,
  };
}

function evaluateAdminDocStatus(
  plot: RawPlotRow,
  docType: AdminDocType,
): {
  bucket: AdminDocBucket;
  label: string;
  icon: string;
  date: string | null;
  meterNo: string | null;
} {
  if (docType === 'water_meter' || docType === 'electric_meter') {
    const isWater = docType === 'water_meter';
    const rawStatus = String(
      (isWater ? plot.water_meter_status : plot.electric_meter_status) || 'NotStarted',
    ).trim();
    const imgUrl = isWater ? plot.water_meter_image_url : plot.electric_meter_image_url;
    const meterNo = (isWater ? plot.water_meter_meter_no : plot.electric_meter_meter_no) || null;
    const date = toBangkokDateString(
      isWater
        ? plot.water_meter_installed_date || plot.water_meter_date
        : plot.electric_meter_installed_date || plot.electric_meter_date,
    );

    if (rawStatus === 'Received') {
      return { bucket: 'done', label: 'ได้รับแล้ว', icon: '✅', date, meterNo };
    }
    if (rawStatus === 'Installed' || Boolean(imgUrl)) {
      return { bucket: 'done', label: 'ติดตั้งแล้ว', icon: '✅', date, meterNo };
    }
    if (rawStatus === 'Paid') {
      return { bucket: 'paid', label: 'จ่ายเงินแล้ว (รอติดตั้ง)', icon: '💳', date, meterNo };
    }
    if (rawStatus === 'Waiting') {
      return { bucket: 'in_progress', label: 'รอผล', icon: '🟠', date, meterNo };
    }
    if (rawStatus === 'Submitting') {
      return { bucket: 'in_progress', label: 'กำลังยื่นเรื่อง', icon: '🟡', date, meterNo };
    }
    return { bucket: 'not_started', label: 'ยังไม่ดำเนินการ', icon: '⚪', date: null, meterNo };
  }

  const isPermit = docType === 'permit';
  const rawStatus = String(
    (isPermit ? plot.permit_status : plot.registration_status) || 'NotStarted',
  ).trim();
  const date = toBangkokDateString(isPermit ? plot.permit_date : plot.registration_date);

  if (rawStatus === 'Received') {
    return { bucket: 'done', label: 'ได้รับแล้ว', icon: '✅', date, meterNo: null };
  }
  if (rawStatus === 'Waiting') {
    return { bucket: 'in_progress', label: 'รอผล', icon: '🟠', date, meterNo: null };
  }
  if (rawStatus === 'Submitting') {
    return { bucket: 'in_progress', label: 'กำลังยื่นเอกสาร', icon: '🟡', date, meterNo: null };
  }
  return { bucket: 'not_started', label: 'ยังไม่ดำเนินการ', icon: '⚪', date: null, meterNo: null };
}

/**
 * Matches a known project name prefix (ignoring spaces, e.g. "ไอลิน 6" === "ไอลิน6")
 * and extracts optional comma/space-separated plot numbers after it.
 */
export function parseProjectAndPlotsArg(
  rawArgs: string,
  knownProjectNames: string[],
): { projectName: string | null; requestedPlots: string[] } {
  const trimmed = (rawArgs || '').trim();
  if (!trimmed) {
    return { projectName: null, requestedPlots: [] };
  }

  // Sort candidates longest normalized key first so e.g. "ไอลิน 4" beats any shorter prefix
  const candidates = [...knownProjectNames].sort(
    (a, b) => normalizeProjectKey(b).length - normalizeProjectKey(a).length,
  );

  for (const projName of candidates) {
    const targetKey = normalizeProjectKey(projName);
    if (!targetKey) continue;

    let acc = '';
    let idx = 0;
    while (idx < trimmed.length && acc.length < targetKey.length) {
      const ch = trimmed[idx];
      if (!/\s/.test(ch)) {
        acc += ch.toLowerCase();
      }
      idx++;
    }

    if (acc === targetKey) {
      const nextChar = idx < trimmed.length ? trimmed[idx] : '';
      if (nextChar === '' || /[\s,]/.test(nextChar)) {
        const rest = trimmed.slice(idx).trim();
        const plotTokens = rest
          .split(/[\s,]+/)
          .map((t) => t.trim())
          .filter(Boolean);
        // Deduplicate while preserving unique plot numbers
        const seen = new Set<string>();
        const unique: string[] = [];
        for (const tok of plotTokens) {
          const nk = normalizePlotSearch(tok);
          if (nk && !seen.has(nk)) {
            seen.add(nk);
            unique.push(tok);
          }
        }
        return { projectName: projName, requestedPlots: unique };
      }
    }
  }

  return { projectName: null, requestedPlots: [] };
}

function getAllSelectableProjects(raw: DailySummaryRawData): {
  openCommercialNames: string[];
  allProjectNames: string[];
} {
  const { openCommercialNames } = getScopedProjects(raw);
  const allNamesSet = new Set<string>(openCommercialNames);
  for (const p of raw.projects || []) {
    if (p?.name && !isExternalProject(p)) {
      allNamesSet.add(String(p.name));
    }
  }
  return {
    openCommercialNames,
    allProjectNames: Array.from(allNamesSet).sort(compareProjectName),
  };
}

function getProjectNonInfraPlots(raw: DailySummaryRawData, projectName: string): RawPlotRow[] {
  const pKey = normalizeProjectKey(projectName);
  const houseTypeById = new Map<string, { type_name?: string | null; is_infrastructure?: boolean | null }>();
  for (const ht of raw.houseTypes || []) {
    houseTypeById.set(String(ht.id), ht);
  }
  return (raw.plots || [])
    .filter((pl) => {
      if (normalizeProjectKey(pl.project_name) !== pKey) return false;
      const ht = pl.house_type_id ? houseTypeById.get(String(pl.house_type_id)) : undefined;
      if (ht?.is_infrastructure || ht?.type_name === 'สาธารณูปโภค') return false;
      return true;
    })
    .sort((a, b) => comparePlotLabel(String(a.plot_name || a.id), String(b.plot_name || b.id)));
}

function findPlotInProject(projectPlots: RawPlotRow[], token: string): RawPlotRow | undefined {
  const normTok = normalizePlotSearch(token);
  if (!normTok) return undefined;
  return (
    projectPlots.find(
      (p) =>
        normalizePlotSearch(p.plot_name || p.id) === normTok ||
        normalizePlotSearch(p.id) === normTok,
    ) ||
    projectPlots.find((p) => {
      const label = normalizePlotSearch(p.plot_name || p.id);
      return label.endsWith(normTok) && /^\d+$/.test(normTok);
    })
  );
}

function isHouseConstructionCompleted(plot: RawPlotRow, actualPct: number): boolean {
  return (
    isPlotCompleted(plot) ||
    actualPct >= 100 ||
    (plot.sale_status || '').toLowerCase() === 'ready_for_sale' ||
    plot.handover_status === 'completed'
  );
}

export function buildCompletedHousesReport(
  raw: DailySummaryRawData,
  rawArgs: string,
  reportDate?: string | Date,
): CompletedHousesReport {
  const window = getBangkokDayWindow(reportDate);
  const { openCommercialNames, allProjectNames } = getAllSelectableProjects(raw);
  const { projectName, requestedPlots } = parseProjectAndPlotsArg(rawArgs, allProjectNames);

  if (!projectName) {
    return {
      reportDate: window.dateStr,
      rawArgs: (rawArgs || '').trim(),
      projectName: null,
      availableProjects: openCommercialNames,
      mode: 'project_all',
      totalPlotsInProject: 0,
      completedNotTransferred: [],
      transferred: [],
      selectedItems: [],
    };
  }

  const projectPlots = getProjectNonInfraPlots(raw, projectName);
  const plotById = new Map<string, RawPlotRow>(projectPlots.map((p) => [String(p.id), p]));
  const calcProgress = createPlotProgressCalculator(raw, window.dateStr);

  const queueRows =
    raw.inspectionQueue && raw.inspectionQueue.length > 0
      ? raw.inspectionQueue
      : buildInspectionQueueFallback(raw.assignments || [], plotById);

  const qcCountByPlot = new Map<string, number>();
  for (const q of queueRows) {
    if (q.statusFor !== 'QC') continue;
    const pid = String(q.plot_id);
    if (!plotById.has(pid)) continue;
    qcCountByPlot.set(pid, (qcCountByPlot.get(pid) || 0) + 1);
  }

  const activeSaleByPlot = new Map<string, RawSaleRow>();
  for (const s of raw.sales || []) {
    if (!s.plot_id) continue;
    if (isCancelledStatus(s.contract_status, s.crm_stage) || s.cancelled_at) continue;
    if (!activeSaleByPlot.has(String(s.plot_id))) {
      activeSaleByPlot.set(String(s.plot_id), s);
    }
  }

  const buildItem = (plot: RawPlotRow): CompletedHousePlotItem => {
    const pid = String(plot.id);
    const { actualPct } = calcProgress(plot);
    const transferred = isPlotCompleted(plot);
    const completed = isHouseConstructionCompleted(plot, actualPct);
    const sale = activeSaleByPlot.get(pid);

    let saleStatusLabel = 'ว่างพร้อมขาย';
    if (transferred) {
      saleStatusLabel = 'โอนแล้ว';
    } else if (isMatrixRentalPlot(plot)) {
      saleStatusLabel = 'เช่า';
    } else if (sale || plot.has_customer || ['booked', 'reserved', 'contracted', 'transfer_pending'].includes((plot.sale_status || '').toLowerCase())) {
      saleStatusLabel = 'จอง/รอโอน';
    } else if ((plot.sale_status || '').toLowerCase() === 'ready_for_sale' || completed) {
      saleStatusLabel = 'พร้อมขาย';
    }

    return {
      plotLabel: String(plot.plot_name || plot.id),
      found: true,
      isCompleted: completed,
      isTransferred: transferred,
      actualPct: completed ? 100 : Math.round(actualPct),
      saleStatusLabel,
      qcPendingCount: qcCountByPlot.get(pid) || 0,
    };
  };

  if (requestedPlots.length > 0) {
    const selectedItems = requestedPlots
      .map((tok): CompletedHousePlotItem => {
        const matched = findPlotInProject(projectPlots, tok);
        if (!matched) {
          return {
            plotLabel: tok,
            found: false,
            isCompleted: false,
            isTransferred: false,
            actualPct: 0,
            saleStatusLabel: '',
            qcPendingCount: 0,
          };
        }
        return buildItem(matched);
      })
      .sort((a, b) => comparePlotLabel(a.plotLabel, b.plotLabel));

    return {
      reportDate: window.dateStr,
      rawArgs: (rawArgs || '').trim(),
      projectName,
      availableProjects: openCommercialNames,
      mode: 'selected_plots',
      totalPlotsInProject: projectPlots.length,
      completedNotTransferred: [],
      transferred: [],
      selectedItems,
    };
  }

  const completedNotTransferred: CompletedHousePlotItem[] = [];
  const transferred: CompletedHousePlotItem[] = [];

  for (const plot of projectPlots) {
    const item = buildItem(plot);
    if (!item.isCompleted) continue;
    if (item.isTransferred) transferred.push(item);
    else completedNotTransferred.push(item);
  }

  return {
    reportDate: window.dateStr,
    rawArgs: (rawArgs || '').trim(),
    projectName,
    availableProjects: openCommercialNames,
    mode: 'project_all',
    totalPlotsInProject: projectPlots.length,
    completedNotTransferred,
    transferred,
    selectedItems: [],
  };
}

export function buildAdminDocReport(
  raw: DailySummaryRawData,
  docType: AdminDocType,
  rawArgs: string,
  reportDate?: string | Date,
): AdminDocReport {
  const window = getBangkokDayWindow(reportDate);
  const { openCommercialNames, allProjectNames } = getAllSelectableProjects(raw);
  const { projectName, requestedPlots } = parseProjectAndPlotsArg(rawArgs, allProjectNames);

  if (!projectName) {
    return {
      reportDate: window.dateStr,
      docType,
      rawArgs: (rawArgs || '').trim(),
      projectName: null,
      availableProjects: openCommercialNames,
      mode: 'project_all',
      totalPlotsInProject: 0,
      doneItems: [],
      paidItems: [],
      inProgressItems: [],
      notStartedCount: 0,
      completedHouseNotStarted: [],
      selectedItems: [],
    };
  }

  const projectPlots = getProjectNonInfraPlots(raw, projectName);
  const calcProgress = createPlotProgressCalculator(raw, window.dateStr);

  const buildDocItem = (plot: RawPlotRow): AdminDocPlotItem => {
    const { actualPct } = calcProgress(plot);
    const isHouseCompleted = isHouseConstructionCompleted(plot, actualPct);
    const doc = evaluateAdminDocStatus(plot, docType);
    const rawImg =
      docType === 'water_meter'
        ? plot.water_meter_image_url
        : docType === 'electric_meter'
          ? plot.electric_meter_image_url
          : null;
    const imageUrl = extractValidLinePhotoUrls(rawImg)[0] || null;
    return {
      plotLabel: String(plot.plot_name || plot.id),
      found: true,
      bucket: doc.bucket,
      docStatusLabel: doc.label,
      docIcon: doc.icon,
      docDate: doc.date,
      meterNo: doc.meterNo,
      imageUrl,
      isHouseCompleted,
      actualPct: isHouseCompleted ? 100 : Math.round(actualPct),
    };
  };

  if (requestedPlots.length > 0) {
    const selectedItems = requestedPlots
      .map((tok): AdminDocPlotItem => {
        const matched = findPlotInProject(projectPlots, tok);
        if (!matched) {
          return {
            plotLabel: tok,
            found: false,
            bucket: 'not_started',
            docStatusLabel: 'ไม่พบแปลงในโครงการ',
            docIcon: '❓',
            docDate: null,
            meterNo: null,
            imageUrl: null,
            isHouseCompleted: false,
            actualPct: 0,
          };
        }
        return buildDocItem(matched);
      })
      .sort((a, b) => comparePlotLabel(a.plotLabel, b.plotLabel));

    return {
      reportDate: window.dateStr,
      docType,
      rawArgs: (rawArgs || '').trim(),
      projectName,
      availableProjects: openCommercialNames,
      mode: 'selected_plots',
      totalPlotsInProject: projectPlots.length,
      doneItems: [],
      paidItems: [],
      inProgressItems: [],
      notStartedCount: 0,
      completedHouseNotStarted: [],
      selectedItems,
    };
  }

  const doneItems: AdminDocPlotItem[] = [];
  const paidItems: AdminDocPlotItem[] = [];
  const inProgressItems: AdminDocPlotItem[] = [];
  const completedHouseNotStarted: AdminDocPlotItem[] = [];
  let notStartedCount = 0;

  for (const plot of projectPlots) {
    const item = buildDocItem(plot);
    if (item.bucket === 'done') {
      doneItems.push(item);
    } else if (item.bucket === 'paid') {
      paidItems.push(item);
    } else if (item.bucket === 'in_progress') {
      inProgressItems.push(item);
    } else {
      notStartedCount++;
      if (item.isHouseCompleted) {
        completedHouseNotStarted.push(item);
      }
    }
  }

  return {
    reportDate: window.dateStr,
    docType,
    rawArgs: (rawArgs || '').trim(),
    projectName,
    availableProjects: openCommercialNames,
    mode: 'project_all',
    totalPlotsInProject: projectPlots.length,
    doneItems,
    paidItems,
    inProgressItems,
    notStartedCount,
    completedHouseNotStarted,
    selectedItems: [],
  };
}
