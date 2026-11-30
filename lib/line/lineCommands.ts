import { isExternalProject } from '@/lib/projectUtils';
import { isRelevantExecutiveProject } from '@/lib/constructionReportsIndex';
import {
  diffCalendarDays,
  getBangkokDayWindow,
  toBangkokDateString,
} from './bangkokDate';
import {
  buildInspectionQueueFallback,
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

export type ParsedLineCommand =
  | { kind: 'summary' }
  | { kind: 'qc' }
  | { kind: 'transfers' }
  | { kind: 'bookings' }
  | { kind: 'expected_transfers' }
  | { kind: 'handover_defects' }
  | { kind: 'delayed' }
  | { kind: 'stock' }
  | { kind: 'follow_up' }
  | { kind: 'plot_detail'; query: string }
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
    case '/เก็บงาน':
      return rest ? null : { kind: 'handover_defects' };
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
  agentName: string | null;
}

export interface MonthlyBookingsReport {
  reportDate: string;
  monthLabel: string;
  bookingsCount: number;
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
  daysDiffFromToday: number; // <0 = overdue, 0 = today, >0 = upcoming
  isOverdue: boolean;
  houseProgressPct: number;
  openDefectsCount: number;
  bankStatus: string | null;
  agentName: string | null;
}

export interface ExpectedTransfersReport {
  reportDate: string;
  monthLabel: string;
  plannedThisMonthTotal: number;
  alreadyTransferredThisMonth: number;
  pendingThisMonth: ExpectedTransferDetailItem[];
  overdueFromPrior: ExpectedTransferDetailItem[];
}

export interface HandoverPlotDefectPlan {
  plotId: string;
  projectName: string;
  plotLabel: string;
  expectedDate: string;
  daysDiffFromToday: number;
  isOverdueTransfer: boolean;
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
}

export interface PlotDetailReport {
  reportDate: string;
  query: string;
  matches: PlotDetailItem[];
  totalMatched: number;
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
    constructionNames: construction.map((p) => String(p.name)).sort((a, b) => a.localeCompare(b, 'th')),
    constructionKeys,
    openCommercialNames: openCommercial.map((p) => String(p.name)),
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

  qcItems.sort((a, b) => b.waitingDays - a.waitingDays || a.plotLabel.localeCompare(b.plotLabel, 'th'));
  peItems.sort((a, b) => b.waitingDays - a.waitingDays || a.plotLabel.localeCompare(b.plotLabel, 'th'));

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
    if (isCancelledStatus(sale.contract_status, sale.crm_stage)) continue;

    const tDay = toBangkokDateString(sale.transferred_at || lead?.transferred_date);
    if (!tDay || tDay < window.monthStartStr || tDay > monthEndStr) continue;

    const key = sale.plot_id ? `plot:${sale.plot_id}` : `sale:${sale.id}`;
    itemsByKey.set(key, {
      projectName: projName,
      plotLabel: String(plot?.plot_name || plot?.id || lead?.interested_plot_name || 'ไม่ระบุแปลง'),
      transferDate: tDay,
      agentName: resolveAgentName(lead),
    });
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
    (a, b) => b.transferDate.localeCompare(a.transferDate) || a.plotLabel.localeCompare(b.plotLabel, 'th'),
  );

  const countByProj = new Map<string, number>();
  for (const item of items) {
    countByProj.set(item.projectName, (countByProj.get(item.projectName) || 0) + 1);
  }
  const byProject = Array.from(countByProj.entries())
    .map(([projectName, count]) => ({ projectName, count }))
    .sort((a, b) => b.count - a.count || a.projectName.localeCompare(b.projectName, 'th'));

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
  const monthEndStr = getMonthEndStr(window.dateStr);
  const { salesKeys } = getScopedProjects(raw);
  const { plotById, leadById, matchesSales } = buildSalesPlotAndLeadMaps(raw, salesKeys);

  const itemsByKey = new Map<string, MonthlyBookingItem>();
  const cancelledKeys = new Set<string>();

  for (const sale of raw.sales || []) {
    const plot = sale.plot_id ? plotById.get(String(sale.plot_id)) : null;
    const lead = sale.lead_id ? leadById.get(String(sale.lead_id)) : null;
    const projName = String(plot?.project_name || lead?.project_name || '').trim();
    if (!matchesSales(projName)) continue;

    const key = sale.plot_id ? `plot:${sale.plot_id}` : `sale:${sale.id}`;
    if (isCancelledStatus(sale.contract_status, sale.crm_stage)) {
      const updDay = toBangkokDateString(sale.updated_at || sale.created_at);
      if (updDay && updDay >= window.monthStartStr && updDay <= monthEndStr) {
        cancelledKeys.add(key);
      }
      continue;
    }

    const bDay = toBangkokDateString(lead?.booking_date || sale.created_at);
    if (!bDay || bDay < window.monthStartStr || bDay > monthEndStr) continue;

    itemsByKey.set(key, {
      projectName: projName,
      plotLabel: String(plot?.plot_name || plot?.id || lead?.interested_plot_name || 'ไม่ระบุแปลง'),
      bookingDate: bDay,
      stageLabel: getSaleStageLabel(sale, lead),
      agentName: resolveAgentName(lead),
    });
  }

  for (const lead of raw.leads || []) {
    if (!matchesSales(lead.project_name)) continue;
    const key = lead.interested_plot_id ? `plot:${lead.interested_plot_id}` : `lead:${lead.id}`;
    if (isCancelledStatus(lead.status, lead.crm_status)) {
      const updDay = toBangkokDateString(lead.updated_at);
      if (updDay && updDay >= window.monthStartStr && updDay <= monthEndStr) {
        cancelledKeys.add(key);
      }
      continue;
    }

    const bDay = toBangkokDateString(lead.booking_date);
    if (!bDay || bDay < window.monthStartStr || bDay > monthEndStr) continue;
    if (itemsByKey.has(key)) continue;

    const plot = lead.interested_plot_id ? plotById.get(String(lead.interested_plot_id)) : null;
    itemsByKey.set(key, {
      projectName: String(plot?.project_name || lead.project_name || ''),
      plotLabel: String(plot?.plot_name || lead.interested_plot_name || 'ไม่ระบุแปลง'),
      bookingDate: bDay,
      stageLabel: getSaleStageLabel(null, lead),
      agentName: resolveAgentName(lead),
    });
  }

  const items = Array.from(itemsByKey.values()).sort(
    (a, b) => b.bookingDate.localeCompare(a.bookingDate) || a.plotLabel.localeCompare(b.plotLabel, 'th'),
  );

  const countByProj = new Map<string, number>();
  for (const item of items) {
    countByProj.set(item.projectName, (countByProj.get(item.projectName) || 0) + 1);
  }
  const byProject = Array.from(countByProj.entries())
    .map(([projectName, count]) => ({ projectName, count }))
    .sort((a, b) => b.count - a.count || a.projectName.localeCompare(b.projectName, 'th'));

  return {
    reportDate: window.dateStr,
    monthLabel: getThaiMonthLabel(window.dateStr),
    bookingsCount: items.length,
    cancellationsCount: cancelledKeys.size,
    netBookingsCount: items.length - cancelledKeys.size,
    byProject,
    items,
  };
}

export function buildExpectedTransfersReport(
  raw: DailySummaryRawData,
  reportDate?: string | Date,
): ExpectedTransfersReport {
  const window = getBangkokDayWindow(reportDate);
  const monthEndStr = getMonthEndStr(window.dateStr);
  const { salesKeys } = getScopedProjects(raw);
  const { plotById, leadById, matchesSales } = buildSalesPlotAndLeadMaps(raw, salesKeys);
  const calcProgress = createPlotProgressCalculator(raw, window.dateStr);

  const openDefectsByPlot = new Map<string, number>();
  for (const d of raw.defects || []) {
    if (!isDefectOpen(d)) continue;
    const pid = String(d.plot_id);
    openDefectsByPlot.set(pid, (openDefectsByPlot.get(pid) || 0) + 1);
  }

  const pendingThisMonthMap = new Map<string, ExpectedTransferDetailItem>();
  const overdueMap = new Map<string, ExpectedTransferDetailItem>();
  const transferredThisMonthKeys = new Set<string>();

  for (const sale of raw.sales || []) {
    const plot = sale.plot_id ? plotById.get(String(sale.plot_id)) : null;
    const lead = sale.lead_id ? leadById.get(String(sale.lead_id)) : null;
    const projName = String(plot?.project_name || lead?.project_name || '').trim();
    if (!matchesSales(projName)) continue;
    if (isCancelledStatus(sale.contract_status, sale.crm_stage)) continue;

    const expectedDay = toBangkokDateString(sale.expected_transfer_date);
    if (!expectedDay) continue;

    const transferred = isTransferredStatus(sale.contract_status, lead?.crm_status, sale.crm_stage);
    const key = sale.plot_id ? `plot:${sale.plot_id}` : `sale:${sale.id}`;

    if (transferred) {
      if (expectedDay >= window.monthStartStr && expectedDay <= monthEndStr) {
        transferredThisMonthKeys.add(key);
      }
      continue;
    }

    const daysDiff = diffCalendarDays(window.dateStr, expectedDay);
    const isOverdue = expectedDay < window.dateStr;
    const isInThisMonth = expectedDay >= window.monthStartStr && expectedDay <= monthEndStr;

    if (!isOverdue && !isInThisMonth) continue;

    const { actualPct } = calcProgress(plot);
    const plotId = String(sale.plot_id || sale.id);
    const item: ExpectedTransferDetailItem = {
      plotId,
      projectName: projName,
      plotLabel: String(plot?.plot_name || plot?.id || lead?.interested_plot_name || 'ไม่ระบุแปลง'),
      expectedDate: expectedDay,
      daysDiffFromToday: daysDiff,
      isOverdue,
      houseProgressPct: actualPct,
      openDefectsCount: plot ? openDefectsByPlot.get(String(plot.id)) || 0 : 0,
      bankStatus: sale.bank_status || null,
      agentName: resolveAgentName(lead),
    };

    if (isOverdue) {
      overdueMap.set(key, item);
    } else {
      pendingThisMonthMap.set(key, item);
    }
  }

  const overdueFromPrior = Array.from(overdueMap.values()).sort(
    (a, b) => a.expectedDate.localeCompare(b.expectedDate) || a.plotLabel.localeCompare(b.plotLabel, 'th'),
  );
  const pendingThisMonth = Array.from(pendingThisMonthMap.values()).sort(
    (a, b) => a.expectedDate.localeCompare(b.expectedDate) || a.plotLabel.localeCompare(b.plotLabel, 'th'),
  );

  // Count how many overdue plots also fell inside this month (e.g. earlier days of the same month)
  const overdueInsideThisMonth = overdueFromPrior.filter(
    (i) => i.expectedDate >= window.monthStartStr && i.expectedDate <= monthEndStr,
  ).length;

  return {
    reportDate: window.dateStr,
    monthLabel: getThaiMonthLabel(window.dateStr),
    plannedThisMonthTotal:
      transferredThisMonthKeys.size + pendingThisMonth.length + overdueInsideThisMonth,
    alreadyTransferredThisMonth: transferredThisMonthKeys.size,
    pendingThisMonth,
    overdueFromPrior,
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
    const list = defectsByPlot.get(pid);
    if (list) list.push(d);
    else defectsByPlot.set(pid, [d]);
  }

  const targetTransfers = [...expected.overdueFromPrior, ...expected.pendingThisMonth];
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
      openList.length > 0 ? Math.round(progressSum / openList.length) : plotDefects.length > 0 ? 100 : 100;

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
      isOverdueTransfer: t.isOverdue,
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

  items.sort((a, b) => a.variancePct - b.variancePct || a.plotLabel.localeCompare(b.plotLabel, 'th'));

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

  projects.sort(
    (a, b) => b.availablePlots - a.availablePlots || a.projectName.localeCompare(b.projectName, 'th'),
  );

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

  const matchedPlots = exactMatches.length > 0 ? exactMatches : partialMatches;

  const queueRows =
    raw.inspectionQueue && raw.inspectionQueue.length > 0
      ? raw.inspectionQueue
      : buildInspectionQueueFallback(raw.assignments || [], plotById);

  // Active sale lookup per plot (prefer latest non-cancelled sale)
  const saleByPlot = new Map<string, RawSaleRow>();
  for (const s of raw.sales || []) {
    if (!s.plot_id) continue;
    if (isCancelledStatus(s.contract_status, s.crm_stage)) continue;
    saleByPlot.set(String(s.plot_id), s);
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
    };
  });

  return {
    reportDate: window.dateStr,
    query: cleanQuery,
    matches,
    totalMatched: matchedPlots.length,
  };
}
