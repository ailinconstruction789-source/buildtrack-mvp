// ==============================================================================
// ⏱️ BUILDTRACK: QC INSPECTION TIME INTERVAL ANALYSIS SERVICE
// lib/qc/qcTimeAnalysisService.ts
//
// ข้อความอธิบายบนแท็บ:
// "วิเคราะห์ช่วงเวลาระหว่างส่งผลตรวจ โดยช่วงเวลาอาจรวมการตรวจ การเคลื่อนย้าย การรอ และกิจกรรมระหว่างงาน"
//
// นิยาม:
// "เวลาส่ง" = เวลาที่ QC กดส่งผลตรวจแต่ละงาน (submitted_at)
// ไม่ใช่เวลา SE ส่งงานเข้าคิว, ไม่ใช่เวลาเริ่มแบบฟอร์ม, ไม่ใช่เวลา PE อนุมัติ
// ==============================================================================

import { supabase } from '@/lib/supabase';

export type QCTransitionType = 'first_of_day' | 'same_plot' | 'moving_plot' | 'cross_project' | 'unknown';
export type QCTimeMarker = 'rapid' | 'long_gap' | 'normal' | 'none';

export interface QCTimeThresholds {
  rapidThresholdSeconds: number; // default: 60 seconds
  longGapThresholdMinutes: number; // default: 30 minutes
}

export const DEFAULT_QC_TIME_THRESHOLDS: QCTimeThresholds = {
  rapidThresholdSeconds: 60,
  longGapThresholdMinutes: 30,
};

export interface RawQCInspectionRecord {
  id: string;
  project_name: string;
  plot_id: string;
  task_template_id: string;
  task_name: string;
  round_number?: number;
  inspector_id?: string | null;
  inspector_name: string;
  inspector_role?: string | null;
  document_status: string;
  inspection_result?: string | null;
  submitted_at: string; // ISO String (must be non-null)
  created_at?: string;
  photo_urls?: string[] | any;
  resubmission_count?: number;
}

export interface QCTimeIntervalItem {
  id: string; // inspection id
  task_name: string;
  project_name: string;
  plot_id: string;
  round_number: number;
  inspector_name: string;
  inspector_role: string;
  document_status: string;
  inspection_result: string;
  submitted_at: string; // ISO
  submitted_at_bkk: string; // "14:15:20"
  submitted_date_bkk: string; // "2026-11-20"

  // Predecessor Info (Within same QC and same Bangkok Date)
  has_previous: boolean;
  prev_id: string | null;
  prev_task_name: string | null;
  prev_project_name: string | null;
  prev_plot_id: string | null;
  prev_submitted_at: string | null;
  prev_submitted_at_bkk: string | null;

  // Interval & Transition
  diff_seconds: number | null; // null for first of day
  diff_formatted: string;
  transition_type: QCTransitionType;
  transition_label: string;

  // Interval Marker & Explanations
  marker: QCTimeMarker;
  marker_label: string;
  marker_explanation: string;
  is_simultaneous: boolean; // diff_seconds === 0
}

export interface TransitionMetricSummary {
  sampleCount: number;
  medianSeconds: number | null;
  averageSeconds: number | null;
  minSeconds: number | null;
  maxSeconds: number | null;
}

export interface QCTimeIntervalSummary {
  scopeNotice: string;
  totalInspectionsWithTime: number;
  totalUniquePlots: number;
  earliestSubmittedTimeBkk: string | null;
  latestSubmittedTimeBkk: string | null;
  totalIntervalsCalculated: number; // N - 1

  // Transition Counts & Medians
  samePlot: TransitionMetricSummary;
  movingPlot: TransitionMetricSummary;
  crossProject: TransitionMetricSummary;
  unknownTransitionCount: number;

  // Marker Counts
  rapidCount: number; // < 60s
  longGapCount: number; // >= 30m
  normalCount: number;
  insufficientDataCount: number;

  // Applied Thresholds
  appliedThresholds: QCTimeThresholds;
}

export interface QCTimeIntervalFilters {
  date?: string; // YYYY-MM-DD in BKK time, or 'all'
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  inspectorName?: string; // specific QC or 'all'
  projectName?: string; // specific project or 'all'
  transitionType?: 'all' | 'same_plot' | 'moving_plot' | 'cross_project';
  marker?: 'all' | 'rapid' | 'long_gap' | 'normal';
  searchQuery?: string;
}

/**
 * Format timestamp to Bangkok Date (YYYY-MM-DD)
 */
export function getBangkokDateStr(dateOrIso: string | Date): string {
  try {
    const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return '';
  }
}

/**
 * Format timestamp to Bangkok Time (HH:mm:ss)
 */
export function getBangkokTimeStr(dateOrIso: string | Date): string {
  try {
    const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
    if (isNaN(d.getTime())) return '-';
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return '-';
  }
}

/**
 * Format interval duration in seconds to human readable Thai string
 */
export function formatIntervalDuration(seconds: number | null): string {
  if (seconds === null || seconds === undefined) {
    return 'ไม่มีรายการก่อนหน้า';
  }
  if (seconds === 0) {
    return '0 วินาที (เวลาส่งตรงกัน)';
  }

  const s = Math.round(seconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const remSecs = s % 60;

  if (hrs > 0) {
    if (mins > 0 && remSecs > 0) return `${hrs} ชม. ${mins} นาที ${remSecs} วินาที`;
    if (mins > 0) return `${hrs} ชม. ${mins} นาที`;
    return `${hrs} ชม. ${remSecs} วินาที`;
  }

  if (mins > 0) {
    if (remSecs > 0) return `${mins} นาที ${remSecs} วินาที`;
    return `${mins} นาที`;
  }

  return `${remSecs} วินาที`;
}

/**
 * Calculate median of a list of numbers
 */
export function calculateMedian(numbers: number[]): number | null {
  if (!numbers || numbers.length === 0) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Calculate average of a list of numbers
 */
export function calculateAverage(numbers: number[]): number | null {
  if (!numbers || numbers.length === 0) return null;
  const sum = numbers.reduce((acc, curr) => acc + curr, 0);
  return Math.round(sum / numbers.length);
}

/**
 * Determine transition type between two inspections
 */
export function determineTransitionType(
  curr: { project_name?: string; plot_id?: string },
  prev: { project_name?: string; plot_id?: string } | null
): { type: QCTransitionType; label: string } {
  if (!prev) {
    return { type: 'first_of_day', label: 'งานแรกของวัน' };
  }

  const currProj = (curr.project_name || '').trim();
  const prevProj = (prev.project_name || '').trim();
  const currPlot = String(curr.plot_id || '').trim();
  const prevPlot = String(prev.plot_id || '').trim();

  if (!currProj || !prevProj || !currPlot || !prevPlot) {
    return { type: 'unknown', label: 'ไม่ทราบข้อมูลแปลง' };
  }

  // Same project check must come FIRST, because plot numbers like "15" can exist in multiple projects!
  if (currProj !== prevProj) {
    return { type: 'cross_project', label: 'ข้ามโครงการ' };
  }

  if (currPlot === prevPlot) {
    return { type: 'same_plot', label: 'หลังเดิม' };
  }

  return { type: 'moving_plot', label: 'ย้ายแปลง' };
}

/**
 * Classify interval marker with explanations
 */
export function classifyIntervalMarker(
  diffSeconds: number | null,
  thresholds: QCTimeThresholds = DEFAULT_QC_TIME_THRESHOLDS
): { marker: QCTimeMarker; label: string; explanation: string } {
  if (diffSeconds === null) {
    return {
      marker: 'none',
      label: 'งานแรกของวัน',
      explanation: 'งานแรกที่ส่งในวันนั้นของผู้ตรวจ ไม่มีรายการก่อนหน้าสำหรับเปรียบเทียบ',
    };
  }

  if (diffSeconds < thresholds.rapidThresholdSeconds) {
    return {
      marker: 'rapid',
      label: 'ส่งผลติดกัน',
      explanation: 'อาจมีการตรวจไว้ก่อนแล้วทยอยส่ง หรือส่งซ้ำ ควรดูรายละเอียดประกอบ',
    };
  }

  if (diffSeconds >= thresholds.longGapThresholdMinutes * 60) {
    return {
      marker: 'long_gap',
      label: 'เว้นช่วงนาน',
      explanation: 'อาจรวมการรอ พัก เดินทาง หรือภารกิจอื่น ยังระบุสาเหตุจากเวลาอย่างเดียวไม่ได้',
    };
  }

  return {
    marker: 'normal',
    label: 'ปกติ',
    explanation: 'ช่วงเวลาห่างอยู่ในเกณฑ์ทั่วไปของการทำงาน',
  };
}

/**
 * Pure function: build structured time interval records from raw inspections
 */
export function buildQCTimeIntervalRecords(
  records: RawQCInspectionRecord[],
  thresholds: QCTimeThresholds = DEFAULT_QC_TIME_THRESHOLDS
): QCTimeIntervalItem[] {
  // 1. Filter out items without valid submitted_at (ignore unsubmitted drafts)
  const validRecords = records.filter(r => Boolean(r && r.submitted_at && !isNaN(new Date(r.submitted_at).getTime())));

  // 2. Deduplicate: if an inspection ID appears multiple times, keep the latest submitted_at
  const dedupMap = new Map<string, RawQCInspectionRecord>();
  validRecords.forEach(r => {
    const existing = dedupMap.get(r.id);
    if (!existing) {
      dedupMap.set(r.id, r);
    } else {
      const existingTime = new Date(existing.submitted_at).getTime();
      const newTime = new Date(r.submitted_at).getTime();
      if (newTime >= existingTime) {
        dedupMap.set(r.id, {
          ...r,
          resubmission_count: (existing.resubmission_count || 1) + 1,
        });
      }
    }
  });

  const uniqueList = Array.from(dedupMap.values());

  // 3. Group by: QC Inspector Name + Bangkok Date
  // Note: Inspector Name and Date in Asia/Bangkok define the sequence boundary.
  const groups = new Map<string, RawQCInspectionRecord[]>();
  uniqueList.forEach(item => {
    const bkkDate = getBangkokDateStr(item.submitted_at);
    const inspector = (item.inspector_name || 'ไม่ระบุชื่อ').trim();
    const groupKey = `${inspector}:::${bkkDate}`;

    if (!groups.has(groupKey)) {
      groups.set(groupKey, []);
    }
    groups.get(groupKey)!.push(item);
  });

  const allResultItems: QCTimeIntervalItem[] = [];

  // 4. Sort each group chronologically by submitted_at ASC, tie-breaker id ASC
  groups.forEach((groupItems) => {
    groupItems.sort((a, b) => {
      const timeDiff = new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime();
      if (timeDiff !== 0) return timeDiff;
      return String(a.id).localeCompare(String(b.id));
    });

    let prevItem: RawQCInspectionRecord | null = null;

    for (let i = 0; i < groupItems.length; i++) {
      const curr = groupItems[i];
      const submittedDateBkk = getBangkokDateStr(curr.submitted_at);
      const submittedTimeBkk = getBangkokTimeStr(curr.submitted_at);

      let diffSeconds: number | null = null;
      let prevSubmittedTimeBkk: string | null = null;

      if (prevItem) {
        const prevMs = new Date(prevItem.submitted_at).getTime();
        const currMs = new Date(curr.submitted_at).getTime();
        diffSeconds = Math.max(0, Math.round((currMs - prevMs) / 1000));
        prevSubmittedTimeBkk = getBangkokTimeStr(prevItem.submitted_at);
      }

      const { type: transitionType, label: transitionLabel } = determineTransitionType(curr, prevItem);
      const { marker, label: markerLabel, explanation: markerExplanation } = classifyIntervalMarker(diffSeconds, thresholds);

      allResultItems.push({
        id: curr.id,
        task_name: curr.task_name,
        project_name: curr.project_name,
        plot_id: curr.plot_id,
        round_number: curr.round_number || 1,
        inspector_name: curr.inspector_name,
        inspector_role: curr.inspector_role || 'QC',
        document_status: curr.document_status,
        inspection_result: curr.inspection_result || 'passed',
        submitted_at: curr.submitted_at,
        submitted_at_bkk: submittedTimeBkk,
        submitted_date_bkk: submittedDateBkk,

        has_previous: Boolean(prevItem),
        prev_id: prevItem ? prevItem.id : null,
        prev_task_name: prevItem ? prevItem.task_name : null,
        prev_project_name: prevItem ? prevItem.project_name : null,
        prev_plot_id: prevItem ? prevItem.plot_id : null,
        prev_submitted_at: prevItem ? prevItem.submitted_at : null,
        prev_submitted_at_bkk: prevSubmittedTimeBkk,

        diff_seconds: diffSeconds,
        diff_formatted: formatIntervalDuration(diffSeconds),
        transition_type: transitionType,
        transition_label: transitionLabel,

        marker,
        marker_label: markerLabel,
        marker_explanation: markerExplanation,
        is_simultaneous: diffSeconds === 0,
      });

      prevItem = curr;
    }
  });

  // 5. Final global sort by submitted_at ASC, id ASC
  return allResultItems.sort((a, b) => {
    const timeDiff = new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime();
    if (timeDiff !== 0) return timeDiff;
    return String(a.id).localeCompare(String(b.id));
  });
}

/**
 * Pure function: Calculate summary metrics from interval items
 */
export function calculateQCTimeIntervalSummary(
  items: QCTimeIntervalItem[],
  thresholds: QCTimeThresholds = DEFAULT_QC_TIME_THRESHOLDS
): QCTimeIntervalSummary {
  const scopeNotice = 'วิเคราะห์เฉพาะแบบฟอร์มใหม่ (QC Inspection V2) โดยใช้เวลาส่งผลตรวจ (submitted_at) เป็นฐาน';

  if (!items || items.length === 0) {
    return {
      scopeNotice,
      totalInspectionsWithTime: 0,
      totalUniquePlots: 0,
      earliestSubmittedTimeBkk: null,
      latestSubmittedTimeBkk: null,
      totalIntervalsCalculated: 0,
      samePlot: { sampleCount: 0, medianSeconds: null, averageSeconds: null, minSeconds: null, maxSeconds: null },
      movingPlot: { sampleCount: 0, medianSeconds: null, averageSeconds: null, minSeconds: null, maxSeconds: null },
      crossProject: { sampleCount: 0, medianSeconds: null, averageSeconds: null, minSeconds: null, maxSeconds: null },
      unknownTransitionCount: 0,
      rapidCount: 0,
      longGapCount: 0,
      normalCount: 0,
      insufficientDataCount: 0,
      appliedThresholds: thresholds,
    };
  }

  const uniquePlots = new Set<string>();
  items.forEach(it => {
    uniquePlots.add(`${it.project_name}:::${it.plot_id}`);
  });

  const earliestSubmittedTimeBkk = items[0]?.submitted_at_bkk || null;
  const latestSubmittedTimeBkk = items[items.length - 1]?.submitted_at_bkk || null;

  // Collect intervals by category (IMPORTANT: first_of_day has null and is NEVER included in medians/averages!)
  const samePlotSeconds: number[] = [];
  const movingPlotSeconds: number[] = [];
  const crossProjectSeconds: number[] = [];
  let unknownCount = 0;
  let rapidCount = 0;
  let longGapCount = 0;
  let normalCount = 0;
  let intervalsCalculated = 0;
  let insufficientDataCount = 0;

  items.forEach(it => {
    if (it.diff_seconds === null) {
      // First item of day: valid inspection, but no predecessor
      return;
    }

    intervalsCalculated++;

    if (it.marker === 'rapid') rapidCount++;
    else if (it.marker === 'long_gap') longGapCount++;
    else if (it.marker === 'normal') normalCount++;

    if (it.transition_type === 'same_plot') {
      samePlotSeconds.push(it.diff_seconds);
    } else if (it.transition_type === 'moving_plot') {
      movingPlotSeconds.push(it.diff_seconds);
    } else if (it.transition_type === 'cross_project') {
      crossProjectSeconds.push(it.diff_seconds);
    } else {
      unknownCount++;
      insufficientDataCount++;
    }
  });

  const buildMetric = (arr: number[]): TransitionMetricSummary => {
    if (arr.length === 0) {
      return { sampleCount: 0, medianSeconds: null, averageSeconds: null, minSeconds: null, maxSeconds: null };
    }
    return {
      sampleCount: arr.length,
      medianSeconds: calculateMedian(arr),
      averageSeconds: calculateAverage(arr),
      minSeconds: Math.min(...arr),
      maxSeconds: Math.max(...arr),
    };
  };

  return {
    scopeNotice,
    totalInspectionsWithTime: items.length,
    totalUniquePlots: uniquePlots.size,
    earliestSubmittedTimeBkk,
    latestSubmittedTimeBkk,
    totalIntervalsCalculated: intervalsCalculated,
    samePlot: buildMetric(samePlotSeconds),
    movingPlot: buildMetric(movingPlotSeconds),
    crossProject: buildMetric(crossProjectSeconds),
    unknownTransitionCount: unknownCount,
    rapidCount,
    longGapCount,
    normalCount,
    insufficientDataCount,
    appliedThresholds: thresholds,
  };
}

/**
 * Filter items by UI controls without altering precomputed interval integrity
 */
export function filterQCTimeIntervalItems(
  items: QCTimeIntervalItem[],
  filters: QCTimeIntervalFilters
): QCTimeIntervalItem[] {
  return items.filter(it => {
    // 1. Date filter (BKK Date)
    if (filters.date && filters.date !== 'all') {
      if (it.submitted_date_bkk !== filters.date) return false;
    }
    if (filters.startDate && it.submitted_date_bkk < filters.startDate) return false;
    if (filters.endDate && it.submitted_date_bkk > filters.endDate) return false;

    // 2. Inspector filter
    if (filters.inspectorName && filters.inspectorName !== 'all') {
      if (it.inspector_name.toLowerCase() !== filters.inspectorName.toLowerCase()) return false;
    }

    // 3. Project filter
    if (filters.projectName && filters.projectName !== 'all') {
      if (it.project_name.toLowerCase() !== filters.projectName.toLowerCase()) return false;
    }

    // 4. Transition type filter
    if (filters.transitionType && filters.transitionType !== 'all') {
      if (it.transition_type !== filters.transitionType) return false;
    }

    // 5. Marker filter
    if (filters.marker && filters.marker !== 'all') {
      if (it.marker !== filters.marker) return false;
    }

    // 6. Search query
    if (filters.searchQuery && filters.searchQuery.trim()) {
      const q = filters.searchQuery.toLowerCase().trim();
      const matchTask = it.task_name.toLowerCase().includes(q);
      const matchPlot = String(it.plot_id).toLowerCase().includes(q);
      const matchProj = it.project_name.toLowerCase().includes(q);
      const matchInsp = it.inspector_name.toLowerCase().includes(q);
      if (!matchTask && !matchPlot && !matchProj && !matchInsp) return false;
    }

    return true;
  });
}

/**
 * Fetch inspections from Supabase with robust pagination and null checking
 */
export async function fetchQCInspectionTimeRecords(params?: {
  startDateBkk?: string;
  endDateBkk?: string;
  projectName?: string;
  inspectorName?: string;
}): Promise<{ data: RawQCInspectionRecord[]; error?: string; isTruncated?: boolean }> {
  try {
    const allRecords: RawQCInspectionRecord[] = [];
    const PAGE_SIZE = 1000;
    let from = 0;
    let hasMore = true;

    // Query builder
    while (hasMore) {
      let query = supabase
        .from('qc_inspections')
        .select('id, project_name, plot_id, task_template_id, task_name, round_number, inspector_id, inspector_name, inspector_role, document_status, inspection_result, submitted_at, created_at, photo_urls')
        .not('submitted_at', 'is', null);

      if (params?.projectName && params.projectName !== 'all') {
        query = query.eq('project_name', params.projectName);
      }
      if (params?.inspectorName && params.inspectorName !== 'all') {
        query = query.eq('inspector_name', params.inspectorName);
      }

      // If BKK date range is supplied, expand by +/- 1 day to ensure full timezone overlap
      if (params?.startDateBkk) {
        const startUtcEstimate = new Date(`${params.startDateBkk}T00:00:00+07:00`).toISOString();
        query = query.gte('submitted_at', startUtcEstimate);
      }
      if (params?.endDateBkk) {
        const endUtcEstimate = new Date(`${params.endDateBkk}T23:59:59.999+07:00`).toISOString();
        query = query.lte('submitted_at', endUtcEstimate);
      }

      query = query
        .order('submitted_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      const { data, error } = await query;
      if (error) {
        console.error('Error fetching qc_inspections for time analysis:', error);
        return { data: [], error: error.message };
      }

      if (data && data.length > 0) {
        allRecords.push(...(data as RawQCInspectionRecord[]));
        if (data.length < PAGE_SIZE) {
          hasMore = false;
        } else {
          from += PAGE_SIZE;
        }
      } else {
        hasMore = false;
      }
    }

    return { data: allRecords, isTruncated: false };
  } catch (err: any) {
    console.error('Unexpected error in fetchQCInspectionTimeRecords:', err);
    return { data: [], error: err?.message || 'ไม่สามารถโหลดข้อมูลเวลาการตรวจ QC ได้' };
  }
}
