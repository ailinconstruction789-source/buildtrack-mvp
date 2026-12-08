import { isRelevantExecutiveProject } from '@/lib/constructionReportsIndex';
import { isExternalProject } from '@/lib/projectUtils';
import { formatThaiShortDate, getBangkokDayWindow, toBangkokDateString } from './bangkokDate';
import {
  buildInspectionQueueFallback,
  comparePlotLabel,
  compareProjectName,
  compareProjectPlot,
  computeDailySummaryReport,
  computeTaskPlannedProgress,
  isDefectOpen,
  isPlotCompleted,
  normalizeProjectKey,
  type DailySummaryRawData,
  type RawDefectRow,
  type RawDefectUpdateRow,
  type RawPlotRow,
  type RawTaskUpdateRow,
} from './dailySummaryData';
import type { DailySummaryPhotoFeed, DailySummaryPhotoItem } from './dailySummaryTypes';
import { parseProjectAndPlotsArg } from './lineCommands';
import type { LineFlexMessage } from './lineMessagingClient';
import {
  buildDailyPhotosFlexMessage,
  extractValidLinePhotoUrls,
  formatBangkokTimeLabel,
} from './linePhotoFlex';

function fmtPct(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

function normalizePlotSearch(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function isQcApprovalText(action?: string | null): boolean {
  const text = String(action || '').toLowerCase();
  return text.includes('qc อนุมัติ') || text.includes('qc ผ่าน') || text.includes('qc pass');
}

function isQcRejectionText(action?: string | null): boolean {
  const text = String(action || '').toLowerCase();
  return text.includes('qc ส่งกลับ') || text.includes('ตีกลับ') || text.includes('rework');
}

function getSelectableProjects(raw: DailySummaryRawData) {
  const openCommercial = (raw.projects || []).filter(
    (p) => p?.name && !p.is_closed && !isExternalProject(p),
  );
  const construction = openCommercial.filter((p) => isRelevantExecutiveProject(p.name));

  const allNonExternal = (raw.projects || []).filter((p) => p?.name && !isExternalProject(p));

  return {
    openCommercialNames: openCommercial.map((p) => String(p.name)).sort(compareProjectName),
    constructionNames: construction.map((p) => String(p.name)).sort(compareProjectName),
    constructionKeys: new Set(construction.map((p) => normalizeProjectKey(p.name))),
    allProjectNames: Array.from(new Set(allNonExternal.map((p) => String(p.name)))).sort(
      compareProjectName,
    ),
  };
}

function isInfraPlot(
  plot: RawPlotRow,
  houseTypeById: Map<string, { type_name?: string | null; is_infrastructure?: boolean | null }>,
): boolean {
  const ht = plot.house_type_id ? houseTypeById.get(String(plot.house_type_id)) : undefined;
  return Boolean(ht?.is_infrastructure || ht?.type_name === 'สาธารณูปโภค');
}

function createProgressCalculator(raw: DailySummaryRawData, todayStr: string) {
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

  return (plot: RawPlotRow) => {
    const templates = templatesByHouseType.get(String(plot.house_type_id)) || [];
    let totalCost = 0;
    let weightedActual = 0;
    let weightedPlanned = 0;

    for (const tmpl of templates) {
      if (tmpl.is_progress_counted === false) continue;
      const key = `${plot.id}::${tmpl.id}`;
      const assign = assignMap.get(key);
      if (assign?.is_excluded) continue;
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
    return { actualPct, plannedPct };
  };
}

// ============================================================================
// 1. /รูปวันนี้ [โครงการ]
// ============================================================================

export interface TodayPhotosReport {
  reportDate: string;
  rawArgs: string;
  projectFilter: string | null;
  projectNotFound: boolean;
  availableProjects: string[];
  photoFeed: DailySummaryPhotoFeed;
  plotsBreakdown: Array<{
    projectName: string;
    plotLabel: string;
    photoCount: number;
    latestTitle: string;
  }>;
  appUrl: string | null;
}

export function buildTodayPhotosReport(
  raw: DailySummaryRawData,
  rawArgs = '',
  options: { reportDate?: string | Date; appUrl?: string | null } = {},
): TodayPhotosReport {
  const window = getBangkokDayWindow(options.reportDate);
  const { openCommercialNames, allProjectNames } = getSelectableProjects(raw);
  const trimmedArgs = (rawArgs || '').trim();

  let projectFilter: string | null = null;
  if (trimmedArgs) {
    const parsed = parseProjectAndPlotsArg(trimmedArgs, allProjectNames);
    if (!parsed.projectName) {
      return {
        reportDate: window.dateStr,
        rawArgs: trimmedArgs,
        projectFilter: null,
        projectNotFound: true,
        availableProjects: openCommercialNames,
        photoFeed: { totalPhotosToday: 0, uniquePlotsCount: 0, items: [] },
        plotsBreakdown: [],
        appUrl: options.appUrl ?? null,
      };
    }
    projectFilter = parsed.projectName;
  }

  const summary = computeDailySummaryReport(raw, {
    reportDate: window.dateStr,
    projectFilter,
    appUrl: options.appUrl ?? null,
  });

  const photoFeed: DailySummaryPhotoFeed = summary.todayPhotos ?? {
    totalPhotosToday: 0,
    uniquePlotsCount: 0,
    items: [],
  };

  const byPlot = new Map<
    string,
    { projectName: string; plotLabel: string; photoCount: number; latestTitle: string }
  >();
  for (const item of photoFeed.items) {
    const key = `${item.projectName}::${item.plotLabel}`;
    const existing = byPlot.get(key);
    if (existing) {
      existing.photoCount++;
    } else {
      byPlot.set(key, {
        projectName: item.projectName,
        plotLabel: item.plotLabel,
        photoCount: 1,
        latestTitle: item.title,
      });
    }
  }

  const plotsBreakdown = Array.from(byPlot.values()).sort(compareProjectPlot);

  return {
    reportDate: window.dateStr,
    rawArgs: trimmedArgs,
    projectFilter,
    projectNotFound: false,
    availableProjects: openCommercialNames,
    photoFeed,
    plotsBreakdown,
    appUrl: options.appUrl ?? null,
  };
}

export function formatTodayPhotosCommand(r: TodayPhotosReport): string {
  if (r.projectNotFound) {
    const list = r.availableProjects.length > 0 ? r.availableProjects.join(', ') : 'ไอลิน6, ไอลิน 4';
    return [
      `❌ ไม่พบโครงการ "${r.rawArgs}"`,
      `• พิมพ์ /รูปวันนี้ (ดูทุกโครงการ) หรือ /รูปวันนี้ ไอลิน6`,
      `โครงการที่เปิดอยู่: ${list}`,
    ].join('\n');
  }

  const dateLabel = formatThaiShortDate(r.reportDate, true);
  const scopeLabel = r.projectFilter ? `โครงการ ${r.projectFilter}` : 'ภาพรวมทุกโครงการ';

  if (r.photoFeed.totalPhotosToday === 0) {
    return [
      `📸 รูปอัปเดตหน้างานวันนี้ | ${dateLabel}`,
      `ขอบเขต: ${scopeLabel}`,
      '',
      'ยังไม่มีการอัปโหลดรูปหน้างาน / QC / เก็บงานในวันนี้ครับ',
    ].join('\n');
  }

  const lines: string[] = [
    `📸 รูปอัปเดตหน้างานวันนี้ | ${dateLabel}`,
    `ขอบเขต: ${scopeLabel}`,
    `• รวมทั้งหมด: ${r.photoFeed.totalPhotosToday} รูป จาก ${r.photoFeed.uniquePlotsCount} แปลง (แสดงการ์ดรูปด้านล่าง ${r.photoFeed.items.length} รูป)`,
    '',
    '📋 แปลงที่อัปเดตรูปวันนี้:',
  ];

  for (const p of r.plotsBreakdown.slice(0, 15)) {
    const projPrefix = r.projectFilter ? '' : `[${p.projectName}] `;
    lines.push(`  • ${projPrefix}แปลง ${p.plotLabel} — ${p.latestTitle}`);
  }
  if (r.plotsBreakdown.length > 15) {
    lines.push(`  … และอีก ${r.plotsBreakdown.length - 15} แปลง`);
  }

  return lines.join('\n');
}

export function formatTodayPhotosFlex(r: TodayPhotosReport): LineFlexMessage | null {
  if (r.projectNotFound || r.photoFeed.items.length === 0) return null;
  return buildDailyPhotosFlexMessage(r.photoFeed, r.reportDate, r.appUrl);
}

// ============================================================================
// 2. /รูป <โครงการ> <เลขแปลง> (หรือ /รูป <เลขแปลง>)
// ============================================================================

export interface ResolvedPlotPhotoTarget {
  status: 'empty' | 'not_found' | 'ambiguous' | 'found';
  plot?: RawPlotRow;
  defectIds: string[];
  ambiguousMatches: Array<{ projectName: string; plotLabel: string }>;
  availableProjects: string[];
}

/**
 * Resolves a single plot from `/รูป <โครงการ> <แปลง>` or `/รูป <แปลง>` before fetching historical photos.
 */
export function resolveSinglePlotForPhotos(
  raw: DailySummaryRawData,
  rawArgs: string,
): ResolvedPlotPhotoTarget {
  const trimmed = (rawArgs || '').trim();
  const { openCommercialNames, allProjectNames } = getSelectableProjects(raw);

  if (!trimmed) {
    return {
      status: 'empty',
      defectIds: [],
      ambiguousMatches: [],
      availableProjects: openCommercialNames,
    };
  }

  const houseTypeById = new Map<string, { type_name?: string | null; is_infrastructure?: boolean | null }>();
  for (const ht of raw.houseTypes || []) {
    houseTypeById.set(String(ht.id), ht);
  }

  const nonExternalPlots = (raw.plots || []).filter(
    (p) => p?.project_name && !isExternalProject(p.project_name, raw.projects) && !isInfraPlot(p, houseTypeById),
  );

  const parsed = parseProjectAndPlotsArg(trimmed, allProjectNames);
  let matches: RawPlotRow[] = [];

  if (parsed.projectName && parsed.requestedPlots.length > 0) {
    const projKey = normalizeProjectKey(parsed.projectName);
    const targetTok = normalizePlotSearch(parsed.requestedPlots[0]);
    const projPlots = nonExternalPlots.filter((p) => normalizeProjectKey(p.project_name) === projKey);

    const exact = projPlots.find(
      (p) =>
        normalizePlotSearch(p.plot_name || p.id) === targetTok ||
        normalizePlotSearch(p.id) === targetTok,
    );
    if (exact) {
      matches = [exact];
    } else if (/^\d+$/.test(targetTok)) {
      matches = projPlots.filter((p) => normalizePlotSearch(p.plot_name || p.id).endsWith(targetTok));
    }
  } else {
    const qNorm = normalizePlotSearch(trimmed);
    const exactMatches = nonExternalPlots.filter(
      (p) =>
        normalizePlotSearch(p.plot_name || p.id) === qNorm ||
        normalizePlotSearch(p.id) === qNorm ||
        normalizePlotSearch(`${p.project_name}${p.plot_name || p.id}`) === qNorm,
    );
    matches = exactMatches;
  }

  if (matches.length === 0) {
    return {
      status: 'not_found',
      defectIds: [],
      ambiguousMatches: [],
      availableProjects: openCommercialNames,
    };
  }

  // Prefer open commercial projects if multiple projects share the same plot number
  if (matches.length > 1) {
    const openKeys = new Set(openCommercialNames.map(normalizeProjectKey));
    const openOnly = matches.filter((p) => openKeys.has(normalizeProjectKey(p.project_name)));
    if (openOnly.length === 1) {
      matches = openOnly;
    } else if (openOnly.length > 1) {
      matches = openOnly;
    }
  }

  if (matches.length > 1) {
    return {
      status: 'ambiguous',
      defectIds: [],
      ambiguousMatches: matches
        .map((p) => ({
          projectName: String(p.project_name || ''),
          plotLabel: String(p.plot_name || p.id),
        }))
        .sort(compareProjectPlot),
      availableProjects: openCommercialNames,
    };
  }

  const plot = matches[0];
  const pid = String(plot.id);
  const defectIds = (raw.defects || [])
    .filter((d) => String(d.plot_id) === pid && d.id)
    .map((d) => String(d.id));

  return {
    status: 'found',
    plot,
    defectIds,
    ambiguousMatches: [],
    availableProjects: openCommercialNames,
  };
}

export interface PlotPhotosReport {
  reportDate: string;
  rawArgs: string;
  status: 'empty' | 'not_found' | 'ambiguous' | 'found';
  projectName: string | null;
  plotLabel: string | null;
  actualPct: number;
  foremanName: string | null;
  ambiguousMatches: Array<{ projectName: string; plotLabel: string }>;
  availableProjects: string[];
  photoFeed: DailySummaryPhotoFeed;
  appUrl: string | null;
}

export function buildPlotPhotosReport(
  raw: DailySummaryRawData,
  rawArgs: string,
  options: {
    reportDate?: string | Date;
    appUrl?: string | null;
    plotTaskUpdates?: RawTaskUpdateRow[];
    plotDefectUpdates?: RawDefectUpdateRow[];
  } = {},
): PlotPhotosReport {
  const window = getBangkokDayWindow(options.reportDate);
  const resolved = resolveSinglePlotForPhotos(raw, rawArgs);

  if (resolved.status !== 'found' || !resolved.plot) {
    return {
      reportDate: window.dateStr,
      rawArgs: (rawArgs || '').trim(),
      status: resolved.status,
      projectName: null,
      plotLabel: null,
      actualPct: 0,
      foremanName: null,
      ambiguousMatches: resolved.ambiguousMatches,
      availableProjects: resolved.availableProjects,
      photoFeed: { totalPhotosToday: 0, uniquePlotsCount: 0, items: [] },
      appUrl: options.appUrl ?? null,
    };
  }

  const plot = resolved.plot;
  const pid = String(plot.id);
  const projectName = String(plot.project_name || '');
  const plotLabel = String(plot.plot_name || plot.id);
  const calcProgress = createProgressCalculator(raw, window.dateStr);
  const { actualPct } = calcProgress(plot);

  const taskNameById = new Map<string, string>();
  for (const t of raw.taskTemplates || []) {
    if (t.task_name) taskNameById.set(String(t.id), String(t.task_name));
  }

  const plotDefects = (raw.defects || []).filter((d) => String(d.plot_id) === pid);
  const defectById = new Map<string, RawDefectRow>();
  for (const d of plotDefects) {
    if (d.id) defectById.set(String(d.id), d);
  }

  interface DatedPhoto extends DailySummaryPhotoItem {
    sortMs: number;
  }

  const seenUrls = new Set<string>();
  const allPhotos: DatedPhoto[] = [];

  const formatDateAndTime = (iso?: string | null): string | null => {
    const dayStr = toBangkokDateString(iso);
    if (!dayStr) return null;
    const dShort = formatThaiShortDate(dayStr, false);
    const tLabel = formatBangkokTimeLabel(iso);
    return tLabel ? `${dShort} ${tLabel}` : dShort;
  };

  const addPhotos = (entry: Omit<DatedPhoto, 'url'>, rawUrls: unknown) => {
    for (const url of extractValidLinePhotoUrls(rawUrls)) {
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
      allPhotos.push({ ...entry, url });
    }
  };

  // 1. Historical + today task_updates for this plot
  const combinedTaskUpdates: RawTaskUpdateRow[] = [
    ...(options.plotTaskUpdates || []),
    ...(raw.todayUpdates || []).filter((u) => String(u.plot_id) === pid),
  ].sort((a, b) => (Date.parse(b.created_at || '') || 0) - (Date.parse(a.created_at || '') || 0));

  for (const u of combinedTaskUpdates) {
    if (String(u.plot_id) !== pid) continue;
    const actionStr = String(u.action || '');
    const roleStr = String(u.role || '');
    const isQcRej = isQcRejectionText(actionStr);
    const isQcApp = isQcApprovalText(actionStr);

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
      String(u.updated_by || u.created_by || u.username || plot.foreman_name || roleStr || '').trim() ||
      null;
    const pct =
      u.progress !== null && u.progress !== undefined && Number.isFinite(Number(u.progress))
        ? Number(u.progress)
        : null;

    addPhotos(
      {
        category,
        badgeLabel,
        badgeColor,
        projectName,
        plotLabel,
        title: taskName,
        progressPct: pct,
        actorName,
        timeLabel: formatDateAndTime(u.created_at),
        sortMs: Date.parse(u.created_at || '') || 0,
      },
      u.image_url,
    );
  }

  // 2. QC inspections for this plot
  for (const qi of raw.qcInspections || []) {
    if (String(qi.plot_id) !== pid) continue;
    const ts = qi.approved_at || qi.submitted_at || qi.inspected_at || qi.created_at;
    const rawRes = String(qi.inspection_result || qi.overall_result || '').toLowerCase();
    const isRejected = rawRes === 'fail' || rawRes === 'failed' || rawRes === 'reject' || rawRes === 'rejected';
    const isPassed =
      rawRes === 'pass' ||
      rawRes === 'passed' ||
      rawRes === 'approved' ||
      rawRes === 'conditional' ||
      qi.document_status === 'approved';

    addPhotos(
      {
        category: isRejected ? 'qc_reject' : isPassed ? 'qc_pass' : 'qc',
        badgeLabel: isRejected ? '🔴 QC แก้ไข' : isPassed ? '🔍 QC ผ่าน' : '🔍 QC',
        badgeColor: isRejected ? '#DC2626' : isPassed ? '#16A34A' : '#0284C7',
        projectName,
        plotLabel,
        title: taskNameById.get(String(qi.task_template_id)) || 'ตรวจ QC',
        progressPct: null,
        actorName: String(qi.inspector_name || qi.submitted_by || 'QC').trim() || 'QC',
        timeLabel: formatDateAndTime(ts),
        sortMs: Date.parse(ts || '') || 0,
      },
      qi.photo_urls,
    );
  }

  // 3. Defect updates & defects for this plot
  const combinedDefectUpdates: RawDefectUpdateRow[] = [
    ...(options.plotDefectUpdates || []),
    ...(raw.defectUpdates || []).filter(
      (du) => String(du.plot_id || '') === pid || (du.defect_id && defectById.has(String(du.defect_id))),
    ),
  ];

  for (const du of combinedDefectUpdates) {
    const defect = du.defect_id ? defectById.get(String(du.defect_id)) : undefined;
    if (String(du.plot_id || '') !== pid && !defect) continue;
    const pct =
      du.progress !== null && du.progress !== undefined && Number.isFinite(Number(du.progress))
        ? Number(du.progress)
        : null;
    addPhotos(
      {
        category: 'defect',
        badgeLabel: '🔧 เก็บงาน',
        badgeColor: '#EA580C',
        projectName,
        plotLabel,
        title: String(defect?.description || du.note || du.action || 'เก็บงาน / แก้ Defect').trim(),
        progressPct: pct,
        actorName:
          String(du.created_by || defect?.foreman_name || plot.handover_foreman_name || '').trim() ||
          null,
        timeLabel: formatDateAndTime(du.created_at),
        sortMs: Date.parse(du.created_at || '') || 0,
      },
      du.image_urls ?? du.image_url,
    );
  }

  for (const d of plotDefects) {
    const pct =
      d.progress !== null && d.progress !== undefined && Number.isFinite(Number(d.progress))
        ? Number(d.progress)
        : null;
    addPhotos(
      {
        category: 'defect',
        badgeLabel: '🔧 เก็บงาน',
        badgeColor: '#EA580C',
        projectName,
        plotLabel,
        title: String(d.description || 'แจ้งจุดเก็บงาน / Defect').trim(),
        progressPct: pct,
        actorName:
          String(d.foreman_name || d.reporter_name || d.reported_by || plot.handover_foreman_name || '').trim() ||
          null,
        timeLabel: formatDateAndTime(d.created_at),
        sortMs: Date.parse(d.created_at || '') || 0,
      },
      d.image_url,
    );
  }

  // 4. Water & electric meter photos if present
  if (plot.water_meter_image_url) {
    const wDate = plot.water_meter_installed_date || plot.water_meter_date;
    addPhotos(
      {
        category: 'construction',
        badgeLabel: '💧 มิเตอร์น้ำ',
        badgeColor: '#0284C7',
        projectName,
        plotLabel,
        title: plot.water_meter_meter_no ? `มิเตอร์น้ำ [เลข: ${plot.water_meter_meter_no}]` : 'ติดตั้งมิเตอร์น้ำ',
        progressPct: null,
        actorName: null,
        timeLabel: formatDateAndTime(wDate),
        sortMs: Date.parse(wDate || '') || 1,
      },
      plot.water_meter_image_url,
    );
  }

  if (plot.electric_meter_image_url) {
    const eDate = plot.electric_meter_installed_date || plot.electric_meter_date;
    addPhotos(
      {
        category: 'construction',
        badgeLabel: '⚡ มิเตอร์ไฟ',
        badgeColor: '#D97706',
        projectName,
        plotLabel,
        title: plot.electric_meter_meter_no
          ? `มิเตอร์ไฟ [เลข: ${plot.electric_meter_meter_no}]`
          : 'ติดตั้งมิเตอร์ไฟ',
        progressPct: null,
        actorName: null,
        timeLabel: formatDateAndTime(eDate),
        sortMs: Date.parse(eDate || '') || 1,
      },
      plot.electric_meter_image_url,
    );
  }

  // Newest first, top 10 for Flex Carousel
  allPhotos.sort((a, b) => b.sortMs - a.sortMs);
  const top10: DailySummaryPhotoItem[] = allPhotos.slice(0, 10).map((p) => ({
    url: p.url,
    category: p.category,
    badgeLabel: p.badgeLabel,
    badgeColor: p.badgeColor,
    projectName: p.projectName,
    plotLabel: p.plotLabel,
    title: p.title,
    progressPct: p.progressPct,
    actorName: p.actorName,
    timeLabel: p.timeLabel,
  }));

  return {
    reportDate: window.dateStr,
    rawArgs: (rawArgs || '').trim(),
    status: 'found',
    projectName,
    plotLabel,
    actualPct: Math.round(actualPct),
    foremanName: (plot.foreman_name || '').trim() || null,
    ambiguousMatches: [],
    availableProjects: resolved.availableProjects,
    photoFeed: {
      totalPhotosToday: allPhotos.length,
      uniquePlotsCount: allPhotos.length > 0 ? 1 : 0,
      items: top10,
    },
    appUrl: options.appUrl ?? null,
  };
}

export function formatPlotPhotosCommand(r: PlotPhotosReport): string {
  if (r.status === 'empty') {
    const list = r.availableProjects.length > 0 ? r.availableProjects.join(', ') : 'ไอลิน6, ไอลิน 4';
    return [
      'ℹ️ กรุณาระบุโครงการและเลขแปลงที่ต้องการดูรูป เช่น:',
      '• /รูป ไอลิน6 13',
      '• /รูป ไอลิน 4 52',
      '• /รูปวันนี้ (ดูรูปอัปเดตวันนี้ทุกแปลง)',
      `โครงการที่เปิดอยู่: ${list}`,
    ].join('\n');
  }

  if (r.status === 'not_found') {
    return [
      `❌ ไม่พบแปลง "${r.rawArgs}"`,
      'ลองพิมพ์ระบุชื่อโครงการพร้อมเลขแปลง เช่น /รูป ไอลิน6 13',
    ].join('\n');
  }

  if (r.status === 'ambiguous') {
    const choices = r.ambiguousMatches
      .slice(0, 8)
      .map((m) => `  • /รูป ${m.projectName} ${m.plotLabel}`);
    return [
      `ℹ️ พบเลขแปลง "${r.rawArgs}" ในหลายโครงการ กรุณาระบุชื่อโครงการด้วยครับ:`,
      ...choices,
    ].join('\n');
  }

  const fmText = r.foremanName ? ` | โฟร์แมน: ${r.foremanName}` : '';
  const header = [
    `📸 รูปล่าสุด | [${r.projectName}] แปลง ${r.plotLabel}`,
    `• ก่อสร้างสะสม: ${fmtPct(r.actualPct)}${fmText}`,
  ];

  if (r.photoFeed.items.length === 0) {
    header.push('', 'ยังไม่มีรูปภาพที่อัปโหลดในระบบสำหรับแปลงนี้ครับ');
    return header.join('\n');
  }

  header.push(
    `• พบทั้งหมด ${r.photoFeed.totalPhotosToday} รูป (แสดงล่าสุด ${r.photoFeed.items.length} รูปในการ์ดด้านล่าง)`,
    '',
    '📋 รายการรูปล่าสุด:',
  );

  for (const item of r.photoFeed.items.slice(0, 6)) {
    const pctPart = item.progressPct !== null ? ` (${Math.round(item.progressPct)}%)` : '';
    const timePart = item.timeLabel ? ` • ${item.timeLabel}` : '';
    header.push(`  • ${item.badgeLabel}: ${item.title}${pctPart}${timePart}`);
  }

  return header.join('\n');
}

export function formatPlotPhotosFlex(r: PlotPhotosReport): LineFlexMessage | null {
  if (r.status !== 'found' || r.photoFeed.items.length === 0) return null;
  return buildDailyPhotosFlexMessage(r.photoFeed, r.reportDate, r.appUrl);
}

// ============================================================================
// 3. /ช่างเข้า [โครงการ] (หรือ /วันนี้ [โครงการ])
// ============================================================================

export interface WorkerPlotAttendanceItem {
  projectName: string;
  plotLabel: string;
  foremanName: string | null;
  actualPct: number;
  plannedPct: number;
  isDelayed: boolean;
  tasksUpdatedToday: string[];
  photoCountToday: number;
}

export interface WorkersTodayReport {
  reportDate: string;
  rawArgs: string;
  projectFilter: string | null;
  projectNotFound: boolean;
  projectNames: string[];
  availableProjects: string[];
  withWorkers: WorkerPlotAttendanceItem[];
  withoutWorkers: WorkerPlotAttendanceItem[];
}

export function buildWorkersTodayReport(
  raw: DailySummaryRawData,
  rawArgs = '',
  reportDate?: string | Date,
): WorkersTodayReport {
  const window = getBangkokDayWindow(reportDate);
  const { constructionNames, constructionKeys, openCommercialNames, allProjectNames } =
    getSelectableProjects(raw);
  const trimmedArgs = (rawArgs || '').trim();

  let projectFilter: string | null = null;
  let targetKeys = constructionKeys;
  let projectNames = constructionNames;

  if (trimmedArgs) {
    const parsed = parseProjectAndPlotsArg(trimmedArgs, allProjectNames);
    if (!parsed.projectName) {
      return {
        reportDate: window.dateStr,
        rawArgs: trimmedArgs,
        projectFilter: null,
        projectNotFound: true,
        projectNames: [],
        availableProjects: openCommercialNames,
        withWorkers: [],
        withoutWorkers: [],
      };
    }
    projectFilter = parsed.projectName;
    targetKeys = new Set([normalizeProjectKey(parsed.projectName)]);
    projectNames = [parsed.projectName];
  }

  const houseTypeById = new Map<string, { type_name?: string | null; is_infrastructure?: boolean | null }>();
  for (const ht of raw.houseTypes || []) {
    houseTypeById.set(String(ht.id), ht);
  }

  const taskNameById = new Map<string, string>();
  for (const t of raw.taskTemplates || []) {
    if (t.task_name) taskNameById.set(String(t.id), String(t.task_name));
  }

  const updatesByPlot = new Map<string, RawTaskUpdateRow[]>();
  for (const u of raw.todayUpdates || []) {
    if (toBangkokDateString(u.created_at) !== window.dateStr) continue;
    const pid = String(u.plot_id);
    const list = updatesByPlot.get(pid);
    if (list) list.push(u);
    else updatesByPlot.set(pid, [u]);
  }

  const calcProgress = createProgressCalculator(raw, window.dateStr);
  const withWorkers: WorkerPlotAttendanceItem[] = [];
  const withoutWorkers: WorkerPlotAttendanceItem[] = [];

  for (const plot of raw.plots || []) {
    if (!targetKeys.has(normalizeProjectKey(plot.project_name))) continue;
    if (isInfraPlot(plot, houseTypeById)) continue;
    if (isPlotCompleted(plot)) continue;

    const { actualPct, plannedPct } = calcProgress(plot);
    if (actualPct >= 100) continue;

    const pid = String(plot.id);
    const updates = updatesByPlot.get(pid) || [];
    const hasWorkers = updates.some((u) => u.is_worker_present !== false);

    const taskSet = new Set<string>();
    const photoSet = new Set<string>();
    for (const u of updates) {
      const tName = taskNameById.get(String(u.task_template_id)) || String(u.action || '').trim();
      if (tName) taskSet.add(tName);
      for (const url of extractValidLinePhotoUrls(u.image_url)) {
        photoSet.add(url);
      }
    }

    const item: WorkerPlotAttendanceItem = {
      projectName: String(plot.project_name || ''),
      plotLabel: String(plot.plot_name || plot.id),
      foremanName: (plot.foreman_name || '').trim() || null,
      actualPct: Math.round(actualPct),
      plannedPct: Math.round(plannedPct),
      isDelayed: plannedPct - actualPct >= 5,
      tasksUpdatedToday: Array.from(taskSet),
      photoCountToday: photoSet.size,
    };

    if (hasWorkers) withWorkers.push(item);
    else withoutWorkers.push(item);
  }

  withWorkers.sort(compareProjectPlot);
  withoutWorkers.sort(compareProjectPlot);

  return {
    reportDate: window.dateStr,
    rawArgs: trimmedArgs,
    projectFilter,
    projectNotFound: false,
    projectNames,
    availableProjects: openCommercialNames,
    withWorkers,
    withoutWorkers,
  };
}

export function formatWorkersTodayCommand(r: WorkersTodayReport): string {
  if (r.projectNotFound) {
    const list = r.availableProjects.length > 0 ? r.availableProjects.join(', ') : 'ไอลิน6, ไอลิน 4';
    return [
      `❌ ไม่พบโครงการ "${r.rawArgs}"`,
      `• พิมพ์ /ช่างเข้า (ดูโครงการก่อสร้างหลัก) หรือ /ช่างเข้า ไอลิน6`,
      `โครงการที่เปิดอยู่: ${list}`,
    ].join('\n');
  }

  const dateLabel = formatThaiShortDate(r.reportDate, true);
  const scope = r.projectNames.length > 0 ? r.projectNames.join(', ') : 'ไอลิน 6+';
  const showProj = r.projectNames.length > 1;
  const totalActive = r.withWorkers.length + r.withoutWorkers.length;

  const lines: string[] = [
    `👷 เช็กช่างเข้าหน้างานวันนี้ | ${dateLabel}`,
    `โครงการ: ${scope}`,
    `• มีช่างเข้า: ${r.withWorkers.length}/${totalActive} แปลง | เงียบ/ไม่มีช่างเข้า: ${r.withoutWorkers.length} แปลง`,
  ];

  if (r.withWorkers.length > 0) {
    lines.push('', `✅ มีช่างเข้าวันนี้ (${r.withWorkers.length} แปลง):`);
    for (const item of r.withWorkers.slice(0, 25)) {
      const proj = showProj ? `[${item.projectName}] ` : '';
      const taskText =
        item.tasksUpdatedToday.length > 0
          ? item.tasksUpdatedToday.slice(0, 2).join(', ')
          : 'อัปเดตหน้างาน';
      const fm = item.foremanName ? ` | FM: ${item.foremanName}` : '';
      const photo = item.photoCountToday > 0 ? ` 📸${item.photoCountToday}` : '';
      lines.push(
        `  • ${proj}แปลง ${item.plotLabel} (${fmtPct(item.actualPct)}): ${taskText}${fm}${photo}`,
      );
    }
    if (r.withWorkers.length > 25) {
      lines.push(`  … และอีก ${r.withWorkers.length - 25} แปลง`);
    }
  } else {
    lines.push('', '⚪ ยังไม่มีรายงานช่างเข้าหน้างานในวันนี้');
  }

  if (r.withoutWorkers.length > 0) {
    const delayedSilent = r.withoutWorkers.filter((i) => i.isDelayed);
    lines.push(
      '',
      `⏸️ ไม่มีช่างเข้าวันนี้ (${r.withoutWorkers.length} แปลง${delayedSilent.length > 0 ? ` | 🔴 ล่าช้า ${delayedSilent.length}` : ''}):`,
    );
    const compactLabels = r.withoutWorkers.slice(0, 35).map((item) => {
      const proj = showProj ? `[${item.projectName}] ` : '';
      return `${item.isDelayed ? '🔴' : ''}${proj}${item.plotLabel}`;
    });
    lines.push(`  แปลง ${compactLabels.join(', ')}`);
    if (r.withoutWorkers.length > 35) {
      lines.push(`  … และอีก ${r.withoutWorkers.length - 35} แปลง`);
    }
  }

  return lines.join('\n');
}

// ============================================================================
// 4. /โฟร์แมน [ชื่อ] (หรือ /fm [ชื่อ])
// ============================================================================

export interface ForemanPlotSummary {
  projectName: string;
  plotLabel: string;
  actualPct: number;
  plannedPct: number;
  isDelayed: boolean;
  hasWorkerToday: boolean;
  qcPendingCount: number;
  reworkCount: number;
  openDefectsCount: number;
}

export interface ForemanSummaryItem {
  foremanName: string;
  activePlotsCount: number;
  completedPlotsCount: number;
  plotsWithWorkersToday: number;
  delayedPlotsCount: number;
  avgActualPct: number;
  qcPendingCount: number;
  reworkCount: number;
  openDefectsCount: number;
  plots: ForemanPlotSummary[];
}

export interface ForemanReport {
  reportDate: string;
  query: string;
  projectNames: string[];
  mode: 'overview' | 'detail';
  foremen: ForemanSummaryItem[];
  availableForemen: string[];
}

export function buildForemanReport(
  raw: DailySummaryRawData,
  query = '',
  reportDate?: string | Date,
): ForemanReport {
  const window = getBangkokDayWindow(reportDate);
  const { constructionNames, constructionKeys } = getSelectableProjects(raw);

  const houseTypeById = new Map<string, { type_name?: string | null; is_infrastructure?: boolean | null }>();
  for (const ht of raw.houseTypes || []) {
    houseTypeById.set(String(ht.id), ht);
  }

  const scopedPlots = (raw.plots || []).filter(
    (p) => constructionKeys.has(normalizeProjectKey(p.project_name)) && !isInfraPlot(p, houseTypeById),
  );
  const plotById = new Map<string, RawPlotRow>(scopedPlots.map((p) => [String(p.id), p]));

  const queueRows =
    raw.inspectionQueue && raw.inspectionQueue.length > 0
      ? raw.inspectionQueue.filter((q) => plotById.has(String(q.plot_id)))
      : buildInspectionQueueFallback(raw.assignments || [], plotById);

  const qcByPlot = new Map<string, number>();
  const reworkByPlot = new Map<string, number>();
  for (const q of queueRows) {
    const pid = String(q.plot_id);
    if (q.statusFor === 'QC') qcByPlot.set(pid, (qcByPlot.get(pid) || 0) + 1);
    else if (q.statusFor === 'Rework') reworkByPlot.set(pid, (reworkByPlot.get(pid) || 0) + 1);
  }

  const openDefectsByPlot = new Map<string, number>();
  for (const d of raw.defects || []) {
    const pid = String(d.plot_id);
    if (!plotById.has(pid) || !isDefectOpen(d)) continue;
    openDefectsByPlot.set(pid, (openDefectsByPlot.get(pid) || 0) + 1);
  }

  const workerPlotsToday = new Set<string>();
  for (const u of raw.todayUpdates || []) {
    if (toBangkokDateString(u.created_at) !== window.dateStr) continue;
    if (u.is_worker_present === false) continue;
    workerPlotsToday.add(String(u.plot_id));
  }

  const calcProgress = createProgressCalculator(raw, window.dateStr);
  const byForeman = new Map<
    string,
    {
      foremanName: string;
      completedPlotsCount: number;
      plots: ForemanPlotSummary[];
    }
  >();

  for (const plot of scopedPlots) {
    const fmName = (plot.foreman_name || '').trim() || 'ยังไม่ระบุโฟร์แมน';
    let entry = byForeman.get(fmName);
    if (!entry) {
      entry = { foremanName: fmName, completedPlotsCount: 0, plots: [] };
      byForeman.set(fmName, entry);
    }

    const { actualPct, plannedPct } = calcProgress(plot);
    if (isPlotCompleted(plot) || actualPct >= 100) {
      entry.completedPlotsCount++;
      continue;
    }

    const pid = String(plot.id);
    entry.plots.push({
      projectName: String(plot.project_name || ''),
      plotLabel: String(plot.plot_name || plot.id),
      actualPct: Math.round(actualPct),
      plannedPct: Math.round(plannedPct),
      isDelayed: plannedPct - actualPct >= 5,
      hasWorkerToday: workerPlotsToday.has(pid),
      qcPendingCount: qcByPlot.get(pid) || 0,
      reworkCount: reworkByPlot.get(pid) || 0,
      openDefectsCount: openDefectsByPlot.get(pid) || 0,
    });
  }

  const allForemen: ForemanSummaryItem[] = Array.from(byForeman.values())
    .filter((f) => f.plots.length > 0)
    .map((f) => {
      f.plots.sort(compareProjectPlot);
      const activePlotsCount = f.plots.length;
      const avgActualPct =
        activePlotsCount > 0
          ? Math.round(f.plots.reduce((sum, p) => sum + p.actualPct, 0) / activePlotsCount)
          : 0;
      return {
        foremanName: f.foremanName,
        activePlotsCount,
        completedPlotsCount: f.completedPlotsCount,
        plotsWithWorkersToday: f.plots.filter((p) => p.hasWorkerToday).length,
        delayedPlotsCount: f.plots.filter((p) => p.isDelayed).length,
        avgActualPct,
        qcPendingCount: f.plots.reduce((sum, p) => sum + p.qcPendingCount, 0),
        reworkCount: f.plots.reduce((sum, p) => sum + p.reworkCount, 0),
        openDefectsCount: f.plots.reduce((sum, p) => sum + p.openDefectsCount, 0),
        plots: f.plots,
      };
    })
    .sort(
      (a, b) =>
        b.activePlotsCount - a.activePlotsCount ||
        a.foremanName.localeCompare(b.foremanName, 'th'),
    );

  const trimmedQuery = (query || '').trim();
  const availableForemen = allForemen
    .map((f) => f.foremanName)
    .filter((n) => n !== 'ยังไม่ระบุโฟร์แมน');

  if (!trimmedQuery) {
    return {
      reportDate: window.dateStr,
      query: '',
      projectNames: constructionNames,
      mode: 'overview',
      foremen: allForemen,
      availableForemen,
    };
  }

  const qLower = trimmedQuery.toLowerCase();
  const matched = allForemen.filter((f) => f.foremanName.toLowerCase().includes(qLower));

  return {
    reportDate: window.dateStr,
    query: trimmedQuery,
    projectNames: constructionNames,
    mode: 'detail',
    foremen: matched,
    availableForemen,
  };
}

export function formatForemanCommand(r: ForemanReport): string {
  const dateLabel = formatThaiShortDate(r.reportDate, true);
  const scope = r.projectNames.length > 0 ? r.projectNames.join(', ') : 'ไอลิน 6+';
  const showProj = r.projectNames.length > 1;

  if (r.mode === 'detail') {
    if (r.foremen.length === 0) {
      const namesHint =
        r.availableForemen.length > 0
          ? `รายชื่อโฟร์แมนที่ดูแลงานอยู่: ${r.availableForemen.join(', ')}`
          : 'ยังไม่มีข้อมูลโฟร์แมนในระบบ';
      return [`❌ ไม่พบโฟร์แมนชื่อ "${r.query}"`, namesHint].join('\n');
    }

    const lines: string[] = [];
    for (const fm of r.foremen.slice(0, 3)) {
      if (lines.length > 0) lines.push('');
      lines.push(
        `👷 ภาระงานโฟร์แมน: ${fm.foremanName} | ${dateLabel}`,
        `• กำลังสร้าง: ${fm.activePlotsCount} แปลง (เฉลี่ย ${fmtPct(fm.avgActualPct)}) | เข้าวันนี้: ${fm.plotsWithWorkersToday}/${fm.activePlotsCount}`,
        `• ล่าช้า: ${fm.delayedPlotsCount} | QC ค้าง: ${fm.qcPendingCount} | Rework: ${fm.reworkCount}${fm.openDefectsCount > 0 ? ` | Defect: ${fm.openDefectsCount}` : ''}`,
        '',
        '📋 รายการแปลงที่ดูแล:',
      );
      for (const p of fm.plots.slice(0, 25)) {
        const proj = showProj ? `[${p.projectName}] ` : '';
        const crewIcon = p.hasWorkerToday ? '👷' : '⚪';
        const extras: string[] = [];
        if (p.isDelayed) extras.push('🔴 ล่าช้า');
        if (p.qcPendingCount > 0) extras.push(`QC ${p.qcPendingCount}`);
        if (p.reworkCount > 0) extras.push(`Rework ${p.reworkCount}`);
        if (p.openDefectsCount > 0) extras.push(`Defect ${p.openDefectsCount}`);
        const extraStr = extras.length > 0 ? ` | ${extras.join(', ')}` : '';
        lines.push(
          `  ${crewIcon} ${proj}แปลง ${p.plotLabel}: ${fmtPct(p.actualPct)} (แผน ${fmtPct(p.plannedPct)})${extraStr}`,
        );
      }
      if (fm.plots.length > 25) {
        lines.push(`  … และอีก ${fm.plots.length - 25} แปลง`);
      }
    }
    return lines.join('\n');
  }

  const lines: string[] = [
    `👷 สรุปภาระงานรายโฟร์แมน | ${dateLabel}`,
    `โครงการ: ${scope}`,
  ];

  if (r.foremen.length === 0) {
    lines.push('', 'ไม่พบแปลงที่อยู่ระหว่างก่อสร้างในโครงการหลัก');
    return lines.join('\n');
  }

  lines.push('');
  for (const fm of r.foremen) {
    const flags: string[] = [];
    if (fm.delayedPlotsCount > 0) flags.push(`ล่าช้า ${fm.delayedPlotsCount}`);
    if (fm.qcPendingCount > 0) flags.push(`QC ${fm.qcPendingCount}`);
    if (fm.reworkCount > 0) flags.push(`Rework ${fm.reworkCount}`);
    if (fm.openDefectsCount > 0) flags.push(`Defect ${fm.openDefectsCount}`);
    const flagStr = flags.length > 0 ? ` | ${flags.join(' · ')}` : '';
    lines.push(
      `• ${fm.foremanName}: ${fm.activePlotsCount} แปลง (เข้าวันนี้ ${fm.plotsWithWorkersToday}/${fm.activePlotsCount})${flagStr}`,
    );
  }

  if (r.availableForemen.length > 0) {
    lines.push('', `💡 ดูรายแปลงพิมพ์: /โฟร์แมน ${r.availableForemen[0]}`);
  }

  return lines.join('\n');
}

// ============================================================================
// 5. /เก็บงาน <โครงการ> [เลขแปลง] (พร้อมการ์ดรูป Defect + รูปอัปเดตเก็บงาน)
// ============================================================================

export interface ScopedDefectItemDetail {
  id: string;
  description: string;
  isOpen: boolean;
  isOverdue: boolean;
  progressPct: number;
  plannedEnd: string | null;
  foremanName: string | null;
  photoCount: number;
}

export interface ScopedHandoverPlotDetail {
  plotLabel: string;
  found: boolean;
  foremanName: string | null;
  round1Date: string | null;
  round1Status: string | null;
  round2Date: string | null;
  round2Status: string | null;
  openCount: number;
  overdueCount: number;
  resolvedCount: number;
  avgOpenProgressPct: number;
  defects: ScopedDefectItemDetail[];
}

export interface ScopedHandoverDefectsReport {
  reportDate: string;
  rawArgs: string;
  projectName: string | null;
  availableProjects: string[];
  mode: 'project_all' | 'selected_plots';
  totalOpenDefects: number;
  totalOverdueDefects: number;
  totalResolvedDefects: number;
  plots: ScopedHandoverPlotDetail[];
  photoFeed: DailySummaryPhotoFeed;
  appUrl: string | null;
}

function findMatchingPlotInProject(projectPlots: RawPlotRow[], token: string): RawPlotRow | undefined {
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

function matchesHandoverCycle(plot: RawPlotRow, d: RawDefectRow): boolean {
  if (
    plot.handover_cycle !== undefined &&
    plot.handover_cycle !== null &&
    d.handover_cycle !== undefined &&
    d.handover_cycle !== null &&
    d.handover_cycle !== plot.handover_cycle
  ) {
    return false;
  }
  return true;
}

/**
 * Resolves all defect IDs on plots targeted by `/เก็บงาน <โครงการ> [เลขแปลง]` so historical
 * `defect_updates` (progress photos) can be fetched in a single query.
 */
export function resolveDefectIdsForScopedHandover(
  raw: DailySummaryRawData,
  rawArgs: string,
): string[] {
  const { allProjectNames } = getSelectableProjects(raw);
  const { projectName, requestedPlots } = parseProjectAndPlotsArg(rawArgs, allProjectNames);
  if (!projectName) return [];

  const houseTypeById = new Map<string, { type_name?: string | null; is_infrastructure?: boolean | null }>();
  for (const ht of raw.houseTypes || []) {
    houseTypeById.set(String(ht.id), ht);
  }

  const pKey = normalizeProjectKey(projectName);
  const projectPlots = (raw.plots || []).filter(
    (pl) => normalizeProjectKey(pl.project_name) === pKey && !isInfraPlot(pl, houseTypeById),
  );

  const targetPlots =
    requestedPlots.length > 0
      ? requestedPlots
          .map((tok) => findMatchingPlotInProject(projectPlots, tok))
          .filter((p): p is RawPlotRow => Boolean(p))
      : projectPlots;

  const targetPlotById = new Map<string, RawPlotRow>(targetPlots.map((p) => [String(p.id), p]));
  const ids: string[] = [];
  for (const d of raw.defects || []) {
    if (!d.id) continue;
    const plot = targetPlotById.get(String(d.plot_id));
    if (!plot || !matchesHandoverCycle(plot, d)) continue;
    ids.push(String(d.id));
  }
  return ids;
}

export function buildScopedHandoverDefectsReport(
  raw: DailySummaryRawData,
  rawArgs: string,
  options: {
    reportDate?: string | Date;
    appUrl?: string | null;
    defectUpdates?: RawDefectUpdateRow[];
  } = {},
): ScopedHandoverDefectsReport {
  const window = getBangkokDayWindow(options.reportDate);
  const { openCommercialNames, allProjectNames } = getSelectableProjects(raw);
  const { projectName, requestedPlots } = parseProjectAndPlotsArg(rawArgs, allProjectNames);

  if (!projectName) {
    return {
      reportDate: window.dateStr,
      rawArgs: (rawArgs || '').trim(),
      projectName: null,
      availableProjects: openCommercialNames,
      mode: 'project_all',
      totalOpenDefects: 0,
      totalOverdueDefects: 0,
      totalResolvedDefects: 0,
      plots: [],
      photoFeed: { totalPhotosToday: 0, uniquePlotsCount: 0, items: [] },
      appUrl: options.appUrl ?? null,
    };
  }

  const houseTypeById = new Map<string, { type_name?: string | null; is_infrastructure?: boolean | null }>();
  for (const ht of raw.houseTypes || []) {
    houseTypeById.set(String(ht.id), ht);
  }

  const pKey = normalizeProjectKey(projectName);
  const projectPlots = (raw.plots || [])
    .filter((pl) => normalizeProjectKey(pl.project_name) === pKey && !isInfraPlot(pl, houseTypeById))
    .sort((a, b) => comparePlotLabel(String(a.plot_name || a.id), String(b.plot_name || b.id)));

  // Index merged defect_updates by defect_id (newest-first)
  const updatesByDefectId = new Map<string, RawDefectUpdateRow[]>();
  const allDefectUpdates: RawDefectUpdateRow[] = [
    ...(options.defectUpdates || []),
    ...(raw.defectUpdates || []),
  ].sort((a, b) => (Date.parse(b.created_at || '') || 0) - (Date.parse(a.created_at || '') || 0));

  for (const du of allDefectUpdates) {
    if (!du.defect_id) continue;
    const did = String(du.defect_id);
    const list = updatesByDefectId.get(did);
    if (list) list.push(du);
    else updatesByDefectId.set(did, [du]);
  }

  const defectsByPlotId = new Map<string, RawDefectRow[]>();
  for (const d of raw.defects || []) {
    const pid = String(d.plot_id);
    const list = defectsByPlotId.get(pid);
    if (list) list.push(d);
    else defectsByPlotId.set(pid, [d]);
  }

  const formatDateAndTime = (iso?: string | null): string | null => {
    const dayStr = toBangkokDateString(iso);
    if (!dayStr) return null;
    const dShort = formatThaiShortDate(dayStr, false);
    const tLabel = formatBangkokTimeLabel(iso);
    return tLabel ? `${dShort} ${tLabel}` : dShort;
  };

  interface RankedDefectPhoto extends DailySummaryPhotoItem {
    isOpen: boolean;
    isOverdue: boolean;
    isProgressUpdate: boolean;
    sortMs: number;
  }

  const mode: 'project_all' | 'selected_plots' =
    requestedPlots.length > 0 ? 'selected_plots' : 'project_all';

  const seenGlobalPhotoUrls = new Set<string>();
  const photosByPlotLabel = new Map<string, RankedDefectPhoto[]>();

  const buildPlotEntry = (plot: RawPlotRow): ScopedHandoverPlotDetail => {
    const pid = String(plot.id);
    const plotLabel = String(plot.plot_name || plot.id);
    const rawDefects = (defectsByPlotId.get(pid) || []).filter((d) => matchesHandoverCycle(plot, d));

    const defectItems: ScopedDefectItemDetail[] = [];
    const plotPhotos: RankedDefectPhoto[] = [];
    let openCount = 0;
    let overdueCount = 0;
    let resolvedCount = 0;
    let openProgressSum = 0;
    let firstDefectForeman: string | null = null;

    // Sort defects: open first (overdue first, newest first), then resolved (newest first)
    const sortedDefects = [...rawDefects].sort((a, b) => {
      const aOpen = isDefectOpen(a) ? 1 : 0;
      const bOpen = isDefectOpen(b) ? 1 : 0;
      if (aOpen !== bOpen) return bOpen - aOpen;
      const aLate = aOpen && a.planned_end && (toBangkokDateString(a.planned_end) || '') < window.dateStr ? 1 : 0;
      const bLate = bOpen && b.planned_end && (toBangkokDateString(b.planned_end) || '') < window.dateStr ? 1 : 0;
      if (aLate !== bLate) return bLate - aLate;
      return (Date.parse(b.created_at || '') || 0) - (Date.parse(a.created_at || '') || 0);
    });

    for (const d of sortedDefects) {
      const open = isDefectOpen(d);
      const planEnd = toBangkokDateString(d.planned_end);
      const isOverdue = Boolean(open && planEnd && planEnd < window.dateStr);
      const pct = Number.isFinite(Number(d.progress)) ? Math.round(Number(d.progress)) : open ? 0 : 100;
      const fm = (d.foreman_name || '').trim() || null;
      if (open && fm && !firstDefectForeman) firstDefectForeman = fm;

      if (open) {
        openCount++;
        openProgressSum += pct;
        if (isOverdue) overdueCount++;
      } else {
        resolvedCount++;
      }

      const desc = String(d.description || 'จุดเก็บงาน / Defect').trim();
      const defectPhotoUrlsSeen = new Set<string>();

      const pushPhoto = (
        url: string,
        opts: {
          isProgressUpdate: boolean;
          badgeLabel: string;
          badgeColor: string;
          progressPct: number | null;
          actorName: string | null;
          ts?: string | null;
        },
      ) => {
        if (seenGlobalPhotoUrls.has(url)) return;
        seenGlobalPhotoUrls.add(url);
        defectPhotoUrlsSeen.add(url);
        plotPhotos.push({
          url,
          category: 'defect',
          badgeLabel: opts.badgeLabel,
          badgeColor: opts.badgeColor,
          projectName,
          plotLabel,
          title: desc,
          progressPct: opts.progressPct,
          actorName: opts.actorName,
          timeLabel: formatDateAndTime(opts.ts),
          isOpen: open,
          isOverdue,
          isProgressUpdate: opts.isProgressUpdate,
          sortMs: Date.parse(opts.ts || '') || 0,
        });
      };

      // (1) Progress update photos (newest first)
      const updates = d.id ? updatesByDefectId.get(String(d.id)) || [] : [];
      for (const du of updates) {
        const urls = extractValidLinePhotoUrls(du.image_urls ?? du.image_url);
        const duPct =
          du.progress !== null && du.progress !== undefined && Number.isFinite(Number(du.progress))
            ? Number(du.progress)
            : pct;
        const actor =
          String(du.created_by || fm || plot.handover_foreman_name || plot.foreman_name || '').trim() ||
          null;
        for (const url of urls) {
          pushPhoto(url, {
            isProgressUpdate: true,
            badgeLabel: open ? (isOverdue ? '🔴 เก็บงาน (เลยแผน)' : '🔧 อัปเดตเก็บงาน') : '✅ เก็บงานเสร็จแล้ว',
            badgeColor: open ? (isOverdue ? '#DC2626' : '#EA580C') : '#16A34A',
            progressPct: duPct,
            actorName: actor,
            ts: du.created_at,
          });
        }
      }

      // (2) Initial defect report photos
      const initialUrls = extractValidLinePhotoUrls(d.image_url);
      const reporter =
        String(fm || d.reporter_name || d.reported_by || plot.handover_foreman_name || '').trim() || null;
      for (const url of initialUrls) {
        pushPhoto(url, {
          isProgressUpdate: false,
          badgeLabel: open ? (isOverdue ? '🔴 จุดแจ้ง (เลยแผน)' : '📌 จุดแจ้ง Defect') : '✅ จุดแจ้ง (แก้แล้ว)',
          badgeColor: open ? (isOverdue ? '#DC2626' : '#D97706') : '#16A34A',
          progressPct: pct,
          actorName: reporter,
          ts: d.created_at,
        });
      }

      defectItems.push({
        id: String(d.id || `${pid}-${defectItems.length}`),
        description: desc,
        isOpen: open,
        isOverdue,
        progressPct: pct,
        plannedEnd: planEnd,
        foremanName: fm,
        photoCount: defectPhotoUrlsSeen.size,
      });
    }

    if (plotPhotos.length > 0) {
      photosByPlotLabel.set(plotLabel, plotPhotos);
    }

    return {
      plotLabel,
      found: true,
      foremanName:
        String(plot.handover_foreman_name || firstDefectForeman || plot.foreman_name || '').trim() ||
        null,
      round1Date: toBangkokDateString(plot.inspection_round1_date),
      round1Status: plot.inspection_round1_status || null,
      round2Date: toBangkokDateString(plot.inspection_round2_date),
      round2Status: plot.inspection_round2_status || null,
      openCount,
      overdueCount,
      resolvedCount,
      avgOpenProgressPct: openCount > 0 ? Math.round(openProgressSum / openCount) : 100,
      defects: defectItems,
    };
  };

  let plots: ScopedHandoverPlotDetail[] = [];

  if (mode === 'selected_plots') {
    plots = requestedPlots
      .map((tok): ScopedHandoverPlotDetail => {
        const matched = findMatchingPlotInProject(projectPlots, tok);
        if (!matched) {
          return {
            plotLabel: tok,
            found: false,
            foremanName: null,
            round1Date: null,
            round1Status: null,
            round2Date: null,
            round2Status: null,
            openCount: 0,
            overdueCount: 0,
            resolvedCount: 0,
            avgOpenProgressPct: 0,
            defects: [],
          };
        }
        return buildPlotEntry(matched);
      })
      .sort((a, b) => comparePlotLabel(a.plotLabel, b.plotLabel));
  } else {
    plots = projectPlots
      .map(buildPlotEntry)
      .filter((p) => p.openCount > 0)
      .sort((a, b) => comparePlotLabel(a.plotLabel, b.plotLabel));
  }

  // Select up to 10 highlight photos:
  // - Always prioritize open defects over resolved defects
  // - Round-robin across plots so multiple plots are all represented!
  const allCollectedPhotos: RankedDefectPhoto[] = [];
  const plotQueues: RankedDefectPhoto[][] = [];
  for (const p of plots) {
    if (!p.found) continue;
    const list = photosByPlotLabel.get(p.plotLabel);
    if (!list || list.length === 0) continue;
    // Open first, then overdue first, then progress updates before initial, then newest first
    const sorted = [...list].sort(
      (a, b) =>
        Number(b.isOpen) - Number(a.isOpen) ||
        Number(b.isOverdue) - Number(a.isOverdue) ||
        Number(b.isProgressUpdate) - Number(a.isProgressUpdate) ||
        b.sortMs - a.sortMs,
    );
    allCollectedPhotos.push(...sorted);
    plotQueues.push(sorted);
  }

  const selectedPhotoItems: DailySummaryPhotoItem[] = [];
  const maxCards = 10;
  let round = 0;
  while (selectedPhotoItems.length < maxCards) {
    let added = false;
    for (const queue of plotQueues) {
      if (selectedPhotoItems.length >= maxCards) break;
      const cand = queue[round];
      if (!cand) continue;
      selectedPhotoItems.push({
        url: cand.url,
        category: cand.category,
        badgeLabel: cand.badgeLabel,
        badgeColor: cand.badgeColor,
        projectName: cand.projectName,
        plotLabel: cand.plotLabel,
        title: cand.title,
        progressPct: cand.progressPct,
        actorName: cand.actorName,
        timeLabel: cand.timeLabel,
      });
      added = true;
    }
    if (!added) break;
    round++;
  }

  const totalOpenDefects = plots.reduce((s, p) => s + p.openCount, 0);
  const totalOverdueDefects = plots.reduce((s, p) => s + p.overdueCount, 0);
  const totalResolvedDefects = plots.reduce((s, p) => s + p.resolvedCount, 0);

  return {
    reportDate: window.dateStr,
    rawArgs: (rawArgs || '').trim(),
    projectName,
    availableProjects: openCommercialNames,
    mode,
    totalOpenDefects,
    totalOverdueDefects,
    totalResolvedDefects,
    plots,
    photoFeed: {
      totalPhotosToday: allCollectedPhotos.length,
      uniquePlotsCount: plotQueues.length,
      items: selectedPhotoItems,
    },
    appUrl: options.appUrl ?? null,
  };
}

export function formatScopedHandoverDefectsCommand(r: ScopedHandoverDefectsReport): string {
  if (!r.projectName) {
    const projectList =
      r.availableProjects.length > 0 ? r.availableProjects.join(', ') : 'ไอลิน6, ไอลิน 4';
    return [
      `❌ ไม่พบโครงการ "${r.rawArgs}"`,
      '• /เก็บงาน (ดูแปลงรอโอนเดือนนี้ทุกโครงการ)',
      '• /เก็บงาน ไอลิน6 (ดูจุดเก็บงานค้างทั้งโครงการ + รูป)',
      '• /เก็บงาน ไอลิน6 13 หรือ /เก็บงาน ไอลิน6 13,14 (เจาะดูรายแปลง + รูป)',
      `โครงการที่เปิดอยู่: ${projectList}`,
    ].join('\n');
  }

  const dateLabel = formatThaiShortDate(r.reportDate, true);

  if (r.mode === 'selected_plots') {
    const lines: string[] = [
      `🔧 รายละเอียดเก็บงาน & Defect | โครงการ ${r.projectName} (${dateLabel})`,
      `• ค้างแก้: ${r.totalOpenDefects} รายการ${r.totalOverdueDefects > 0 ? ` (🔴 เลยแผน: ${r.totalOverdueDefects})` : ''} | เสร็จแล้ว: ${r.totalResolvedDefects} รายการ`,
    ];

    if (r.photoFeed.totalPhotosToday > 0) {
      lines.push(
        `• 📸 มีรูปจุดเก็บงาน: ${r.photoFeed.totalPhotosToday} รูป (แสดงการ์ดรูปด้านล่าง ${r.photoFeed.items.length} รูป)`,
      );
    }

    for (const p of r.plots) {
      lines.push('');
      if (!p.found) {
        lines.push(`❓ แปลง ${p.plotLabel}: ไม่พบในโครงการ ${r.projectName}`);
        continue;
      }

      const fm = p.foremanName ? ` | FM: ${p.foremanName}` : '';
      const statusBadge =
        p.openCount > 0
          ? `ค้าง ${p.openCount} รายการ (เฉลี่ย ${p.avgOpenProgressPct}%)`
          : p.resolvedCount > 0
            ? `แก้ครบแล้ว ${p.resolvedCount} รายการ ✅`
            : 'ไม่มีรายการ Defect ✅';

      lines.push(`• แปลง ${p.plotLabel}: ${statusBadge}${fm}`);

      const rounds: string[] = [];
      if (p.round1Date) {
        rounds.push(
          `รอบ 1: ${formatThaiShortDate(p.round1Date, false)}${p.round1Status ? ` (${p.round1Status})` : ''}`,
        );
      }
      if (p.round2Date) {
        rounds.push(
          `รอบ 2: ${formatThaiShortDate(p.round2Date, false)}${p.round2Status ? ` (${p.round2Status})` : ''}`,
        );
      }
      if (rounds.length > 0) {
        lines.push(`  ตรวจรับ: ${rounds.join(' | ')}`);
      }

      const openList = p.defects.filter((d) => d.isOpen);
      const resolvedList = p.defects.filter((d) => !d.isOpen);

      for (const d of openList.slice(0, 10)) {
        const icon = d.isOverdue ? '🔴' : '🔧';
        const plan = d.plannedEnd
          ? ` | กำหนด ${formatThaiShortDate(d.plannedEnd, false)}${d.isOverdue ? ' (เลยแผน)' : ''}`
          : '';
        const photo = d.photoCount > 0 ? ' 📸' : '';
        lines.push(`  ${icon} ${d.description} (${d.progressPct}%${plan})${photo}`);
      }
      if (openList.length > 10) {
        lines.push(`  … และค้างแก้อีก ${openList.length - 10} รายการ`);
      }

      if (resolvedList.length > 0) {
        const shownResolved = resolvedList.slice(0, 3);
        for (const d of shownResolved) {
          const photo = d.photoCount > 0 ? ' 📸' : '';
          lines.push(`  ✅ ${d.description} (เสร็จแล้ว)${photo}`);
        }
        if (resolvedList.length > 3) {
          lines.push(`  … และเสร็จแล้วอีก ${resolvedList.length - 3} รายการ`);
        }
      }
    }

    return lines.join('\n');
  }

  // Project-wide mode (`/เก็บงาน ไอลิน6`)
  const lines: string[] = [
    `🔧 สรุปจุดเก็บงานค้าง | โครงการ ${r.projectName} (${dateLabel})`,
    `• แปลงที่มี Defect ค้าง: ${r.plots.length} แปลง | รวมค้างแก้: ${r.totalOpenDefects} รายการ${r.totalOverdueDefects > 0 ? ` (🔴 เลยแผน: ${r.totalOverdueDefects})` : ''}`,
  ];

  if (r.photoFeed.totalPhotosToday > 0) {
    lines.push(
      `• 📸 มีรูปจุดเก็บงาน: ${r.photoFeed.totalPhotosToday} รูป (แสดงการ์ดรูปด้านล่าง ${r.photoFeed.items.length} รูป)`,
    );
  }

  if (r.plots.length === 0) {
    lines.push('', `✅ ไม่มี Defect ค้างแก้ไขในโครงการ ${r.projectName} ขณะนี้`);
    return lines.join('\n');
  }

  lines.push('');
  for (const p of r.plots.slice(0, 20)) {
    const fm = p.foremanName ? ` | FM: ${p.foremanName}` : '';
    const overdueTag = p.overdueCount > 0 ? ` (🔴 เลยแผน ${p.overdueCount})` : '';
    const topNotes = p.defects
      .filter((d) => d.isOpen)
      .slice(0, 2)
      .map((d) => `${d.isOverdue ? '🔴' : ''}${d.description.slice(0, 28)}`)
      .join(', ');
    lines.push(
      `• แปลง ${p.plotLabel}: ค้าง ${p.openCount} รายการ${overdueTag} — เฉลี่ย ${p.avgOpenProgressPct}%${fm}`,
    );
    if (topNotes) {
      lines.push(`  จุดแก้: ${topNotes}`);
    }
  }
  if (r.plots.length > 20) {
    lines.push(`… และอีก ${r.plots.length - 20} แปลง`);
  }

  lines.push('', `💡 เจาะดูรายแปลง+รูปทั้งหมดพิมพ์: /เก็บงาน ${r.projectName} ${r.plots[0].plotLabel}`);
  return lines.join('\n');
}

export function formatScopedHandoverDefectsFlex(
  r: ScopedHandoverDefectsReport,
): LineFlexMessage | null {
  if (!r.projectName || r.photoFeed.items.length === 0) return null;
  return buildDailyPhotosFlexMessage(r.photoFeed, r.reportDate, r.appUrl);
}
