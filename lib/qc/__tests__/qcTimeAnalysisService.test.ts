import { describe, it, expect } from 'vitest';
import {
  buildQCTimeIntervalRecords,
  calculateQCTimeIntervalSummary,
  filterQCTimeIntervalItems,
  determineTransitionType,
  classifyIntervalMarker,
  formatIntervalDuration,
  getBangkokDateStr,
  getBangkokTimeStr,
  calculateMedian,
  RawQCInspectionRecord,
  DEFAULT_QC_TIME_THRESHOLDS
} from '../qcTimeAnalysisService';

describe('qcTimeAnalysisService - Core Calculations & Time Study', () => {
  it('correctly formats Bangkok dates and times', () => {
    // 2026-11-20T02:12:14Z = 09:12:14 BKK (UTC+7)
    const iso1 = '2026-11-20T02:12:14.000Z';
    expect(getBangkokDateStr(iso1)).toBe('2026-11-20');
    expect(getBangkokTimeStr(iso1)).toBe('09:12:14');

    // Cross-midnight UTC check: 2026-11-19T17:05:00Z = 2026-11-20T00:05:00 BKK
    const iso2 = '2026-11-19T17:05:00.000Z';
    expect(getBangkokDateStr(iso2)).toBe('2026-11-20');
    expect(getBangkokTimeStr(iso2)).toBe('00:05:00');

    // Just before midnight: 2026-11-19T16:59:00Z = 2026-11-19T23:59:00 BKK
    const iso3 = '2026-11-19T16:59:00.000Z';
    expect(getBangkokDateStr(iso3)).toBe('2026-11-19');
    expect(getBangkokTimeStr(iso3)).toBe('23:59:00');
  });

  it('correctly determines transition types', () => {
    // 1. Same plot (same project and same plot id)
    const same = determineTransitionType(
      { project_name: 'ไอลิน6', plot_id: '57' },
      { project_name: 'ไอลิน6', plot_id: '57' }
    );
    expect(same.type).toBe('same_plot');
    expect(same.label).toBe('หลังเดิม');

    // 2. Moving plot (same project, different plot id)
    const moving = determineTransitionType(
      { project_name: 'ไอลิน6', plot_id: '58' },
      { project_name: 'ไอลิน6', plot_id: '57' }
    );
    expect(moving.type).toBe('moving_plot');
    expect(moving.label).toBe('ย้ายแปลง');

    // 3. Cross project (different project, even if plot id is identical)
    const crossSamePlot = determineTransitionType(
      { project_name: 'ไอลิน5', plot_id: '15' },
      { project_name: 'ไอลิน6', plot_id: '15' }
    );
    expect(crossSamePlot.type).toBe('cross_project');
    expect(crossSamePlot.label).toBe('ข้ามโครงการ');

    // 4. Missing / Unknown
    const unknown = determineTransitionType(
      { project_name: '', plot_id: '15' },
      { project_name: 'ไอลิน6', plot_id: '15' }
    );
    expect(unknown.type).toBe('unknown');

    // 5. First of day (no previous)
    const first = determineTransitionType(
      { project_name: 'ไอลิน6', plot_id: '15' },
      null
    );
    expect(first.type).toBe('first_of_day');
    expect(first.label).toBe('งานแรกของวัน');
  });

  it('correctly classifies interval markers according to thresholds', () => {
    // < 60s -> rapid
    const rapid = classifyIntervalMarker(45, DEFAULT_QC_TIME_THRESHOLDS);
    expect(rapid.marker).toBe('rapid');
    expect(rapid.label).toBe('ส่งผลติดกัน');

    // >= 30m (1800s) -> long_gap
    const longGap = classifyIntervalMarker(1800, DEFAULT_QC_TIME_THRESHOLDS);
    expect(longGap.marker).toBe('long_gap');
    expect(longGap.label).toBe('เว้นช่วงนาน');

    // In between (e.g. 5m = 300s) -> normal
    const normal = classifyIntervalMarker(300, DEFAULT_QC_TIME_THRESHOLDS);
    expect(normal.marker).toBe('normal');
    expect(normal.label).toBe('ปกติ');

    // First of day (null) -> none
    const none = classifyIntervalMarker(null, DEFAULT_QC_TIME_THRESHOLDS);
    expect(none.marker).toBe('none');
  });

  it('formats interval durations in human-readable Thai', () => {
    expect(formatIntervalDuration(null)).toBe('ไม่มีรายการก่อนหน้า');
    expect(formatIntervalDuration(0)).toBe('0 วินาที (เวลาส่งตรงกัน)');
    expect(formatIntervalDuration(45)).toBe('45 วินาที');
    expect(formatIntervalDuration(431)).toBe('7 นาที 11 วินาที');
    expect(formatIntervalDuration(10567)).toBe('2 ชม. 56 นาที 7 วินาที');
  });

  it('correctly calculates medians for odd and even sample sizes', () => {
    expect(calculateMedian([])).toBeNull();
    expect(calculateMedian([10])).toBe(10);
    expect(calculateMedian([50, 10, 30])).toBe(30); // sorted: 10, 30, 50
    expect(calculateMedian([40, 10, 30, 20])).toBe(25); // sorted: 10, 20, 30, 40 -> avg(20,30) = 25
  });

  it('accurately reproduces and analyzes real Nov 20, 2026 inspection sequence', () => {
    const rawData: RawQCInspectionRecord[] = [
      {
        id: '1',
        project_name: 'ไอลิน6',
        plot_id: '57',
        task_template_id: 't-paint',
        task_name: 'ค่าแรงงานทาสีบ้าน และ รั้วปูน งวด 40%',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T02:12:14.000Z', // 09:12:14 BKK
      },
      {
        id: '2',
        project_name: 'ไอลิน6',
        plot_id: '57',
        task_template_id: 't-clean1',
        task_name: 'งานทำความสะอาด ครั้งที่ 1',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T02:19:25.000Z', // 09:19:25 BKK (+7m 11s = 431s)
      },
      {
        id: '3',
        project_name: 'ไอลิน6',
        plot_id: '57',
        task_template_id: 't-sink',
        task_name: 'งานติดตั้งบานซิงค์เคาน์เตอร์ห้องครัว',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T02:24:35.000Z', // 09:24:35 BKK (+5m 10s = 310s)
      },
      {
        id: '4',
        project_name: 'ไอลิน6',
        plot_id: '57',
        task_template_id: 't-tank',
        task_name: 'งานติดตั้งถังเก็บน้ำ และ ปั้มน้ำ',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T02:29:03.000Z', // 09:29:03 BKK (+4m 28s = 268s)
      },
      {
        id: '5',
        project_name: 'ไอลิน6',
        plot_id: '58',
        task_template_id: 't-tank2',
        task_name: 'งานติดตั้งถังเก็บน้ำ และ ปั้มน้ำ',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T02:35:16.000Z', // 09:35:16 BKK (+6m 13s = 373s)
      },
      {
        id: '6',
        project_name: 'ไอลิน6',
        plot_id: '61',
        task_template_id: 't-trim',
        task_name: 'งานติดตั้งบัวกันเปื้อน และกันเปื้อนวงกบ',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T03:49:29.000Z', // 10:49:29 BKK
      },
      {
        id: '7',
        project_name: 'ไอลิน6',
        plot_id: '62',
        task_template_id: 't-window',
        task_name: 'งานหน้าต่าง และประตูอลูมิเนียม',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T06:45:36.000Z', // 13:45:36 BKK (+2h 56m 7s = 10567s)
      },
      {
        id: '8',
        project_name: 'ไอลิน6',
        plot_id: '15',
        task_template_id: 't-clean15',
        task_name: 'งานทำความสะอาด',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T10:34:09.000Z', // 17:34:09 BKK
      },
      {
        id: '9',
        project_name: 'ไอลิน6',
        plot_id: '15',
        task_template_id: 't-clean15_2',
        task_name: 'งานทำความสะอาด ครั้งที่ 2',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T10:34:27.000Z', // 17:34:27 BKK (+18s)
      },
    ];

    const results = buildQCTimeIntervalRecords(rawData);
    expect(results).toHaveLength(9);

    // Item 1: First of day
    expect(results[0].id).toBe('1');
    expect(results[0].has_previous).toBe(false);
    expect(results[0].diff_seconds).toBeNull();
    expect(results[0].transition_type).toBe('first_of_day');
    expect(results[0].diff_formatted).toBe('ไม่มีรายการก่อนหน้า');

    // Item 2: Same plot 57 -> 57, 431s (7m 11s)
    expect(results[1].id).toBe('2');
    expect(results[1].transition_type).toBe('same_plot');
    expect(results[1].diff_seconds).toBe(431);
    expect(results[1].diff_formatted).toBe('7 นาที 11 วินาที');
    expect(results[1].marker).toBe('normal');

    // Item 3: Same plot 57 -> 57, 310s (5m 10s)
    expect(results[2].id).toBe('3');
    expect(results[2].transition_type).toBe('same_plot');
    expect(results[2].diff_seconds).toBe(310);
    expect(results[2].diff_formatted).toBe('5 นาที 10 วินาที');

    // Item 4: Same plot 57 -> 57, 268s (4m 28s)
    expect(results[3].id).toBe('4');
    expect(results[3].transition_type).toBe('same_plot');
    expect(results[3].diff_seconds).toBe(268);
    expect(results[3].diff_formatted).toBe('4 นาที 28 วินาที');

    // Item 5: Moving plot 57 -> 58, 373s (6m 13s)
    expect(results[4].id).toBe('5');
    expect(results[4].transition_type).toBe('moving_plot');
    expect(results[4].diff_seconds).toBe(373);
    expect(results[4].diff_formatted).toBe('6 นาที 13 วินาที');

    // Item 7: Long gap between Plot 61 and Plot 62 (2h 56m 7s = 10567s)
    expect(results[6].id).toBe('7');
    expect(results[6].transition_type).toBe('moving_plot');
    expect(results[6].diff_seconds).toBe(10567);
    expect(results[6].marker).toBe('long_gap');
    expect(results[6].marker_label).toBe('เว้นช่วงนาน');

    // Item 9: Rapid submission 17:34:09 -> 17:34:27 (18 seconds)
    expect(results[8].id).toBe('9');
    expect(results[8].diff_seconds).toBe(18);
    expect(results[8].diff_formatted).toBe('18 วินาที');
    expect(results[8].marker).toBe('rapid');
    expect(results[8].marker_label).toBe('ส่งผลติดกัน');

    // Summary verification
    const summary = calculateQCTimeIntervalSummary(results);
    expect(summary.totalInspectionsWithTime).toBe(9);
    expect(summary.totalIntervalsCalculated).toBe(8); // N - 1
    expect(summary.samePlot.sampleCount).toBe(4); // items 2, 3, 4, 9
    expect(summary.movingPlot.sampleCount).toBe(4); // items 5, 6, 7, 8
    expect(summary.rapidCount).toBe(1); // item 9
    expect(summary.longGapCount).toBe(3); // item 6 (10:49 - 09:35 is 1h 14m), item 7 (13:45 - 10:49 is 2h 56m), and item 8 (17:34 - 13:45 is 3h 48m)
  });

  it('does NOT connect different QCs or different dates', () => {
    const rawData: RawQCInspectionRecord[] = [
      // QC A on Day 1 (Nov 19 BKK)
      {
        id: 'qc-a-day1',
        project_name: 'ไอลิน6',
        plot_id: '10',
        task_template_id: 't-1',
        task_name: 'งาน A',
        inspector_name: 'QC-A',
        document_status: 'approved',
        submitted_at: '2026-11-19T09:00:00.000Z', // Nov 19 16:00 BKK
      },
      // QC A on Day 2 (Nov 20 BKK)
      {
        id: 'qc-a-day2',
        project_name: 'ไอลิน6',
        plot_id: '10',
        task_template_id: 't-2',
        task_name: 'งาน B',
        inspector_name: 'QC-A',
        document_status: 'approved',
        submitted_at: '2026-11-20T02:00:00.000Z', // Nov 20 09:00 BKK
      },
      // QC B on Day 2 (Nov 20 BKK)
      {
        id: 'qc-b-day2',
        project_name: 'ไอลิน6',
        plot_id: '10',
        task_template_id: 't-3',
        task_name: 'งาน C',
        inspector_name: 'QC-B',
        document_status: 'approved',
        submitted_at: '2026-11-20T02:10:00.000Z', // Nov 20 09:10 BKK
      },
    ];

    const results = buildQCTimeIntervalRecords(rawData);

    // QC-A Day 1 must be first of day
    const qcA1 = results.find(r => r.id === 'qc-a-day1')!;
    expect(qcA1.has_previous).toBe(false);
    expect(qcA1.diff_seconds).toBeNull();

    // QC-A Day 2 must ALSO be first of day (NOT connected to yesterday's task!)
    const qcA2 = results.find(r => r.id === 'qc-a-day2')!;
    expect(qcA2.has_previous).toBe(false);
    expect(qcA2.diff_seconds).toBeNull();

    // QC-B Day 2 must ALSO be first of day (NOT connected to QC-A's task!)
    const qcB2 = results.find(r => r.id === 'qc-b-day2')!;
    expect(qcB2.has_previous).toBe(false);
    expect(qcB2.diff_seconds).toBeNull();
  });

  it('filters items without altering precalculated interval integrity', () => {
    const rawData: RawQCInspectionRecord[] = [
      {
        id: '1',
        project_name: 'ไอลิน6',
        plot_id: '10',
        task_template_id: 't-1',
        task_name: 'งานฐานราก',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T02:00:00.000Z', // 09:00 BKK
      },
      {
        id: '2',
        project_name: 'ไอลิน6',
        plot_id: '11',
        task_template_id: 't-2',
        task_name: 'งานเสา',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T02:30:00.000Z', // 09:30 BKK (+30m = 1800s)
      },
      {
        id: '3',
        project_name: 'ไอลิน6',
        plot_id: '12',
        task_template_id: 't-3',
        task_name: 'งานคาน',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T02:40:00.000Z', // 09:40 BKK (+10m = 600s)
      },
    ];

    const allItems = buildQCTimeIntervalRecords(rawData);

    // If user filters to show only item 3 (or searches for 'งานคาน')
    const filtered = filterQCTimeIntervalItems(allItems, { searchQuery: 'งานคาน' });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].id).toBe('3');

    // Crucial: item 3 STILL has interval 600s (relative to item 2), NOT 2400s (relative to item 1)!
    expect(filtered[0].diff_seconds).toBe(600);
    expect(filtered[0].prev_task_name).toBe('งานเสา');
  });

  it('handles resubmissions of the same inspection ID cleanly by deduplication', () => {
    const rawData: RawQCInspectionRecord[] = [
      {
        id: 'insp-dup',
        project_name: 'ไอลิน6',
        plot_id: '10',
        task_template_id: 't-1',
        task_name: 'งานฝ้า',
        inspector_name: 'TOR',
        document_status: 'submitted',
        submitted_at: '2026-11-20T02:00:00.000Z', // earlier submit
      },
      {
        id: 'insp-dup',
        project_name: 'ไอลิน6',
        plot_id: '10',
        task_template_id: 't-1',
        task_name: 'งานฝ้า',
        inspector_name: 'TOR',
        document_status: 'approved',
        submitted_at: '2026-11-20T02:15:00.000Z', // latest re-submit
      },
    ];

    const results = buildQCTimeIntervalRecords(rawData);
    expect(results).toHaveLength(1);
    expect(results[0].submitted_at).toBe('2026-11-20T02:15:00.000Z');
  });
});
