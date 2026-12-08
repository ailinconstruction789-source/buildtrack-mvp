import { describe, expect, it } from 'vitest';
import type { DailySummaryRawData } from '../dailySummaryData';
import { parseLineCommand } from '../lineCommands';
import {
  buildForemanReport,
  buildPlotPhotosReport,
  buildScopedHandoverDefectsReport,
  buildTodayPhotosReport,
  buildWorkersTodayReport,
  formatForemanCommand,
  formatPlotPhotosCommand,
  formatPlotPhotosFlex,
  formatScopedHandoverDefectsCommand,
  formatScopedHandoverDefectsFlex,
  formatTodayPhotosCommand,
  formatTodayPhotosFlex,
  formatWorkersTodayCommand,
  resolveDefectIdsForScopedHandover,
} from '../lineSiteCommands';

function buildSiteFixture(): DailySummaryRawData {
  return {
    projects: [
      { name: 'ไอลิน6', is_closed: false, is_external: false },
      { name: 'ไอลิน 4', is_closed: false, is_external: false },
      { name: 'บ้านคุณโอ', is_closed: false, is_external: true },
    ],
    plots: [
      {
        id: 'A6-13',
        plot_name: '13',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        foreman_name: 'ช่างต้น',
        water_meter_image_url: 'https://cdn.example.com/meters/a6-13-water.jpg',
        water_meter_meter_no: 'W-13',
        water_meter_installed_date: '2026-12-01',
      },
      {
        id: 'A6-14',
        plot_name: '14',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        foreman_name: 'ช่างต้น',
      },
      {
        id: 'A6-20',
        plot_name: '20',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        foreman_name: 'ช่างเอก',
      },
      {
        id: 'A4-13',
        plot_name: '13',
        project_name: 'ไอลิน 4',
        house_type_id: 'ht1',
        is_completed: false,
        handover_foreman_name: 'ช่างบอย',
      },
      {
        id: 'EXT-1',
        plot_name: 'O-1',
        project_name: 'บ้านคุณโอ',
        house_type_id: 'ht1',
        is_completed: false,
        foreman_name: 'ช่างนอก',
      },
    ],
    taskTemplates: [
      { id: 't1', house_type_id: 'ht1', task_name: 'งานโครงสร้าง', cost: 100, is_progress_counted: true },
      { id: 't2', house_type_id: 'ht1', task_name: 'งานทาสี', cost: 100, is_progress_counted: true },
    ],
    assignments: [
      { plot_id: 'A6-13', task_template_id: 't1', current_progress: 100 },
      { plot_id: 'A6-13', task_template_id: 't2', current_progress: 80 }, // 90%
      { plot_id: 'A6-14', task_template_id: 't1', current_progress: 100 },
      { plot_id: 'A6-14', task_template_id: 't2', current_progress: 40 }, // 70%
      { plot_id: 'A6-20', task_template_id: 't1', current_progress: 50 },
      { plot_id: 'A6-20', task_template_id: 't2', current_progress: 0 }, // 25%
    ],
    schedules: [
      { plot_id: 'A6-13', task_template_id: 't1', planned_start: '2026-10-01', planned_end: '2026-11-01' },
      { plot_id: 'A6-13', task_template_id: 't2', planned_start: '2026-11-01', planned_end: '2026-12-20' },
      // A6-14 planned 100% by 2026-12-08 vs 70% actual -> delayed!
      { plot_id: 'A6-14', task_template_id: 't1', planned_start: '2026-10-01', planned_end: '2026-11-01' },
      { plot_id: 'A6-14', task_template_id: 't2', planned_start: '2026-11-01', planned_end: '2026-12-08' },
      // A6-20 on track
      { plot_id: 'A6-20', task_template_id: 't1', planned_start: '2026-12-01', planned_end: '2026-12-30' },
      { plot_id: 'A6-20', task_template_id: 't2', planned_start: '2027-01-01', planned_end: '2027-01-30' },
    ],
    todayUpdates: [
      {
        plot_id: 'A6-13',
        task_template_id: 't2',
        progress: 80,
        action: 'อัปเดตงาน',
        role: 'Foreman',
        created_at: '2026-12-08T10:30:00+07:00',
        is_worker_present: true,
        updated_by: 'ช่างต้น',
        image_url: 'https://cdn.example.com/a6-13/today-paint.jpg',
      },
      {
        plot_id: 'A6-20',
        task_template_id: 't1',
        progress: 50,
        action: 'อัปเดตงาน',
        role: 'Foreman',
        created_at: '2026-12-08T11:00:00+07:00',
        is_worker_present: false, // explicitly no workers present
      },
    ],
    recentUpdatesBeforeToday: [],
    inspectionQueue: [
      { plot_id: 'A6-13', task_template_id: 't2', project_name: 'ไอลิน6', statusFor: 'QC', created_at: '2026-12-07T10:00:00+07:00' },
      { plot_id: 'A6-14', task_template_id: 't1', project_name: 'ไอลิน6', statusFor: 'Rework', created_at: '2026-12-06T10:00:00+07:00' },
    ],
    qcInspections: [
      {
        id: 'qi-1',
        plot_id: 'A6-13',
        task_template_id: 't1',
        document_status: 'approved',
        inspection_result: 'pass',
        approved_at: '2026-12-05T14:00:00+07:00',
        photo_urls: ['https://cdn.example.com/a6-13/qc-struct.png'],
      },
    ],
    qcLeaves: [],
    defects: [
      {
        id: 'd-a4',
        plot_id: 'A4-13',
        description: 'เก็บสีขอบหน้าต่าง',
        status: 'open',
        created_at: '2026-12-08T09:00:00+07:00',
        foreman_name: 'ช่างบอย',
        image_url: 'https://cdn.example.com/a4-13/defect-today.jpg',
      },
    ],
    defectUpdates: [],
    materialRequests: [],
    leads: [],
    sales: [],
    leadVisits: [],
    customerVoices: [],
  };
}

describe('Section 1 site-monitoring LINE slash commands', () => {
  it('parses /รูปวันนี้, /รูป, /ช่างเข้า, /วันนี้, /โฟร์แมน, /fm commands cleanly', () => {
    expect(parseLineCommand('/รูปวันนี้')).toEqual({ kind: 'photos_today', rawArgs: '' });
    expect(parseLineCommand('/รูปวันนี้ ไอลิน6')).toEqual({ kind: 'photos_today', rawArgs: 'ไอลิน6' });
    expect(parseLineCommand('/รูป ไอลิน6 13')).toEqual({ kind: 'plot_photos', rawArgs: 'ไอลิน6 13' });
    expect(parseLineCommand('/รูป')).toEqual({ kind: 'plot_photos', rawArgs: '' });
    expect(parseLineCommand('/ช่างเข้า')).toEqual({ kind: 'workers_today', rawArgs: '' });
    expect(parseLineCommand('/วันนี้ ไอลิน6')).toEqual({ kind: 'workers_today', rawArgs: 'ไอลิน6' });
    expect(parseLineCommand('/โฟร์แมน')).toEqual({ kind: 'foreman', query: '' });
    expect(parseLineCommand('/fm ช่างต้น')).toEqual({ kind: 'foreman', query: 'ช่างต้น' });
  });

  it('builds /รูปวันนี้ for all open projects and filtered by project with Flex Carousel', () => {
    const raw = buildSiteFixture();

    // All projects: includes A6-13 construction photo + A4-13 defect photo = 2 photos
    const allReport = buildTodayPhotosReport(raw, '', {
      reportDate: '2026-12-08',
      appUrl: 'https://buildtrack.vercel.app',
    });
    expect(allReport.photoFeed.totalPhotosToday).toBe(2);
    expect(allReport.photoFeed.uniquePlotsCount).toBe(2);
    const allText = formatTodayPhotosCommand(allReport);
    expect(allText).toContain('รวมทั้งหมด: 2 รูป จาก 2 แปลง');
    expect(allText).toContain('[ไอลิน 4] แปลง 13');
    expect(allText).toContain('[ไอลิน6] แปลง 13');
    const allFlex = formatTodayPhotosFlex(allReport);
    expect(allFlex?.type).toBe('flex');

    // Filtered to ไอลิน 4 only -> 1 photo
    const a4Report = buildTodayPhotosReport(raw, 'ไอลิน 4', { reportDate: '2026-12-08' });
    expect(a4Report.projectFilter).toBe('ไอลิน 4');
    expect(a4Report.photoFeed.totalPhotosToday).toBe(1);
    expect(formatTodayPhotosCommand(a4Report)).toContain('ขอบเขต: โครงการ ไอลิน 4');
  });

  it('builds /รูป <โครงการ> <แปลง> with historical updates, QC, meter photos, and handles ambiguous plots', () => {
    const raw = buildSiteFixture();

    // Ambiguous plot number "13" exists in both ไอลิน6 and ไอลิน 4
    const ambig = buildPlotPhotosReport(raw, '13', { reportDate: '2026-12-08' });
    expect(ambig.status).toBe('ambiguous');
    const ambigText = formatPlotPhotosCommand(ambig);
    expect(ambigText).toContain('/รูป ไอลิน 4 13');
    expect(ambigText).toContain('/รูป ไอลิน6 13');
    expect(formatPlotPhotosFlex(ambig)).toBeNull();

    // Specific plot "/รูป ไอลิน6 13" with historical photo from 3 days ago
    const specific = buildPlotPhotosReport(raw, 'ไอลิน6 13', {
      reportDate: '2026-12-08',
      plotTaskUpdates: [
        {
          plot_id: 'A6-13',
          task_template_id: 't1',
          progress: 100,
          action: 'อัปเดตงาน',
          role: 'Foreman',
          created_at: '2026-12-04T09:00:00+07:00',
          updated_by: 'ช่างต้น',
          image_url: 'https://cdn.example.com/a6-13/hist-struct.jpg',
        },
      ],
    });
    expect(specific.status).toBe('found');
    expect(specific.projectName).toBe('ไอลิน6');
    expect(specific.plotLabel).toBe('13');
    // 4 photos: today paint (Dec 8) -> QC pass (Dec 5) -> hist struct (Dec 4) -> water meter (Dec 1)
    expect(specific.photoFeed.totalPhotosToday).toBe(4);
    expect(specific.photoFeed.items.map((i) => i.url)).toEqual([
      'https://cdn.example.com/a6-13/today-paint.jpg',
      'https://cdn.example.com/a6-13/qc-struct.png',
      'https://cdn.example.com/a6-13/hist-struct.jpg',
      'https://cdn.example.com/meters/a6-13-water.jpg',
    ]);

    const specificText = formatPlotPhotosCommand(specific);
    expect(specificText).toContain('รูปล่าสุด | [ไอลิน6] แปลง 13');
    expect(specificText).toContain('พบทั้งหมด 4 รูป');
    const flex = formatPlotPhotosFlex(specific);
    expect(flex?.type).toBe('flex');
  });

  it('builds /ช่างเข้า showing plots with workers vs silent/delayed plots', () => {
    const raw = buildSiteFixture();
    const report = buildWorkersTodayReport(raw, '', '2026-12-08');

    expect(report.withWorkers.map((w) => w.plotLabel)).toEqual(['13']);
    expect(report.withWorkers[0].photoCountToday).toBe(1);
    expect(report.withoutWorkers.map((w) => w.plotLabel)).toEqual(['14', '20']);
    expect(report.withoutWorkers[0].isDelayed).toBe(true); // 14 is delayed

    const text = formatWorkersTodayCommand(report);
    expect(text).toContain('มีช่างเข้า: 1/3 แปลง | เงียบ/ไม่มีช่างเข้า: 2 แปลง');
    expect(text).toContain('แปลง 13 (90%): งานทาสี | FM: ช่างต้น 📸1');
    expect(text).toContain('🔴14, 20');
  });

  it('builds /โฟร์แมน overview and individual foreman drill-down', () => {
    const raw = buildSiteFixture();

    const overview = buildForemanReport(raw, '', '2026-12-08');
    expect(overview.mode).toBe('overview');
    expect(overview.foremen.map((f) => f.foremanName)).toEqual(['ช่างต้น', 'ช่างเอก']);
    expect(overview.foremen[0]).toMatchObject({
      activePlotsCount: 2,
      plotsWithWorkersToday: 1,
      delayedPlotsCount: 1,
      qcPendingCount: 1,
      reworkCount: 1,
    });

    const overviewText = formatForemanCommand(overview);
    expect(overviewText).toContain('ช่างต้น: 2 แปลง (เข้าวันนี้ 1/2) | ล่าช้า 1 · QC 1 · Rework 1');
    expect(overviewText).toContain('ช่างเอก: 1 แปลง (เข้าวันนี้ 0/1)');

    // Drill-down by partial name "ต้น"
    const detail = buildForemanReport(raw, 'ต้น', '2026-12-08');
    expect(detail.mode).toBe('detail');
    expect(detail.foremen).toHaveLength(1);
    const detailText = formatForemanCommand(detail);
    expect(detailText).toContain('ภาระงานโฟร์แมน: ช่างต้น');
    expect(detailText).toContain('👷 แปลง 13: 90%');
    expect(detailText).toContain('⚪ แปลง 14: 70% (แผน 100%) | 🔴 ล่าช้า, Rework 1');
  });

  it('supports /เก็บงาน <โครงการ> and /เก็บงาน <โครงการ> <แปลง> with open-first photos and Flex Carousel', () => {
    expect(parseLineCommand('/เก็บงาน')).toEqual({ kind: 'handover_defects' });
    expect(parseLineCommand('/เก็บงาน ไอลิน6')).toEqual({
      kind: 'handover_defects',
      rawArgs: 'ไอลิน6',
    });
    expect(parseLineCommand('/เก็บงาน ไอลิน6 13,14')).toEqual({
      kind: 'handover_defects',
      rawArgs: 'ไอลิน6 13,14',
    });

    const raw = buildSiteFixture();
    raw.defects.push(
      {
        id: 'd-open-13',
        plot_id: 'A6-13',
        description: 'เก็บสีผนังห้องโถง',
        status: 'open',
        progress: 60,
        planned_end: '2026-12-06', // overdue on 2026-12-08
        created_at: '2026-12-04T10:00:00+07:00',
        foreman_name: 'ช่างบอย',
        image_url: 'https://cdn.example.com/a6-13/defect-initial.jpg',
      },
      {
        id: 'd-done-13',
        plot_id: 'A6-13',
        description: 'ปรับบานพับประตูหน้า',
        status: 'resolved',
        progress: 100,
        created_at: '2026-12-02T10:00:00+07:00',
        image_url: 'https://cdn.example.com/a6-13/defect-resolved.jpg',
      },
    );

    const defectIds = resolveDefectIdsForScopedHandover(raw, 'ไอลิน6 13');
    expect(defectIds).toEqual(['d-open-13', 'd-done-13']);

    // Selected plot mode (works for ANY plot in project, not just expected-transfer plots!)
    const selReport = buildScopedHandoverDefectsReport(raw, 'ไอลิน6 13', {
      reportDate: '2026-12-08',
      appUrl: 'https://buildtrack.vercel.app',
      defectUpdates: [
        {
          id: 'du-open-1',
          defect_id: 'd-open-13',
          progress: 60,
          created_by: 'ช่างบอย',
          created_at: '2026-12-07T15:00:00+07:00',
          image_urls: 'https://cdn.example.com/a6-13/defect-progress.jpg',
        },
      ],
    });
    expect(selReport.mode).toBe('selected_plots');
    expect(selReport.totalOpenDefects).toBe(1);
    expect(selReport.totalOverdueDefects).toBe(1);
    expect(selReport.totalResolvedDefects).toBe(1);
    // Open defect photos MUST come BEFORE resolved defect photo!
    expect(selReport.photoFeed.items.map((i) => i.url)).toEqual([
      'https://cdn.example.com/a6-13/defect-progress.jpg',
      'https://cdn.example.com/a6-13/defect-initial.jpg',
      'https://cdn.example.com/a6-13/defect-resolved.jpg',
    ]);

    const selText = formatScopedHandoverDefectsCommand(selReport);
    expect(selText).toContain('รายละเอียดเก็บงาน & Defect | โครงการ ไอลิน6');
    expect(selText).toContain('ค้างแก้: 1 รายการ (🔴 เลยแผน: 1) | เสร็จแล้ว: 1 รายการ');
    expect(selText).toContain('มีรูปจุดเก็บงาน: 3 รูป');
    expect(selText).toContain('🔴 เก็บสีผนังห้องโถง (60% | กำหนด 6 ธ.ค. (เลยแผน)) 📸');
    expect(selText).toContain('✅ ปรับบานพับประตูหน้า (เสร็จแล้ว) 📸');

    const selFlex = formatScopedHandoverDefectsFlex(selReport);
    expect(selFlex?.type).toBe('flex');

    // Whole project mode `/เก็บงาน ไอลิน6`
    const projReport = buildScopedHandoverDefectsReport(raw, 'ไอลิน6', {
      reportDate: '2026-12-08',
    });
    expect(projReport.mode).toBe('project_all');
    expect(projReport.plots.map((p) => p.plotLabel)).toEqual(['13']);
    const projText = formatScopedHandoverDefectsCommand(projReport);
    expect(projText).toContain('สรุปจุดเก็บงานค้าง | โครงการ ไอลิน6');
    expect(projText).toContain('แปลง 13: ค้าง 1 รายการ (🔴 เลยแผน 1)');
    expect(formatScopedHandoverDefectsFlex(projReport)?.type).toBe('flex');
  });
});
