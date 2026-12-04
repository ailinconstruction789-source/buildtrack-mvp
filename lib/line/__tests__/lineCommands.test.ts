import { describe, expect, it } from 'vitest';
import type { DailySummaryRawData } from '../dailySummaryData';
import {
  buildDelayedPlotsReport,
  buildExpectedTransfersReport,
  buildFollowUpReport,
  buildHandoverDefectsReport,
  buildMonthlyBookingsReport,
  buildMonthlyTransfersReport,
  buildPlotDetailReport,
  buildQcCommandReport,
  buildStockReport,
  parseLineCommand,
} from '../lineCommands';
import {
  formatBookingsCommand,
  formatDelayedPlotsCommand,
  formatExpectedTransfersCommand,
  formatFollowUpCommand,
  formatHandoverDefectsCommand,
  formatHelpCommand,
  formatPlotDetailCommand,
  formatQcCommand,
  formatStockCommand,
  formatTransfersCommand,
} from '../lineCommandFormatters';

function buildFixtureData(): DailySummaryRawData {
  return {
    projects: [
      { name: 'ไอลิน6', is_closed: false, is_external: false },
      { name: 'ไอลิน 4', is_closed: false, is_external: false },
      { name: 'ไอลิน 2', is_closed: true, is_external: false },
      { name: 'บ้านคุณโอ', is_closed: false, is_external: true },
    ],
    plots: [
      {
        id: 'A6-12',
        plot_name: 'A-12',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        sale_status: 'booked',
        has_customer: true,
        foreman_name: 'ช่างต้น',
        handover_foreman_name: 'ช่างบอย',
        inspection_round1_date: '2026-11-25',
        inspection_round1_status: 'กำลังแก้ไข',
      },
      {
        id: 'A6-15',
        plot_name: 'A-15',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        sale_status: 'ready_for_sale',
        has_customer: false,
        foreman_name: 'ช่างเอก',
      },
      {
        id: 'A4-09',
        plot_name: 'C-09',
        project_name: 'ไอลิน 4',
        house_type_id: 'ht1',
        is_completed: false,
        sale_status: 'booked',
        has_customer: true,
        foreman_name: 'ช่างกบ',
      },
      {
        id: 'A4-10',
        plot_name: 'C-10',
        project_name: 'ไอลิน 4',
        house_type_id: 'ht1',
        is_completed: true,
        sale_status: 'transferred',
        has_customer: true,
      },
      {
        id: 'EXT-1',
        plot_name: 'O-01',
        project_name: 'บ้านคุณโอ',
        house_type_id: 'ht1',
        is_completed: false,
      },
    ],
    taskTemplates: [
      { id: 't1', house_type_id: 'ht1', task_name: 'งานโครงสร้าง', cost: 100, is_progress_counted: true },
      { id: 't2', house_type_id: 'ht1', task_name: 'งานทาสี', cost: 100, is_progress_counted: true },
    ],
    assignments: [
      { plot_id: 'A6-12', task_template_id: 't1', current_progress: 100 },
      { plot_id: 'A6-12', task_template_id: 't2', current_progress: 60 },
      { plot_id: 'A6-15', task_template_id: 't1', current_progress: 100 },
      { plot_id: 'A6-15', task_template_id: 't2', current_progress: 100 },
      { plot_id: 'A4-09', task_template_id: 't1', current_progress: 100 },
      { plot_id: 'A4-09', task_template_id: 't2', current_progress: 100 },
    ],
    schedules: [
      { plot_id: 'A6-12', task_template_id: 't1', planned_start: '2026-10-01', planned_end: '2026-10-20' },
      { plot_id: 'A6-12', task_template_id: 't2', planned_start: '2026-10-21', planned_end: '2026-11-28' }, // 100% planned -> delayed (80% vs 100%)
    ],
    todayUpdates: [],
    recentUpdatesBeforeToday: [],
    inspectionQueue: [
      {
        plot_id: 'A6-12',
        task_template_id: 't1',
        project_name: 'ไอลิน6',
        task_name: 'งานโครงสร้าง',
        foreman: 'ช่างต้น',
        statusFor: 'QC',
        created_at: '2026-11-24T10:00:00+07:00', // 6 days ago on 2026-11-30
      },
      {
        plot_id: 'A4-09',
        task_template_id: 't1',
        project_name: 'ไอลิน 4',
        task_name: 'งานโครงสร้าง',
        statusFor: 'QC',
        created_at: '2026-11-20T10:00:00+07:00', // should be EXCLUDED from /qc (not ไอลิน 6+)
      },
    ],
    qcInspections: [
      {
        id: 'qi1',
        plot_id: 'A6-12',
        task_template_id: 't2',
        document_status: 'pending_pe',
        submitted_at: '2026-11-28T10:00:00+07:00',
      },
    ],
    qcLeaves: [],
    defects: [
      {
        id: 'd1',
        plot_id: 'A6-12',
        description: 'เก็บสีผนังห้องนอนใหญ่',
        status: 'open',
        planned_end: '2026-11-28', // overdue on 2026-11-30
        progress: 40,
        foreman_name: 'ช่างบอย',
      },
      {
        id: 'd2',
        plot_id: 'A6-12',
        description: 'ปรับบานพับประตูหน้า',
        status: 'resolved',
        progress: 100,
      },
      {
        id: 'd3',
        plot_id: 'A4-09',
        description: 'ยาแนวห้องน้ำชั้นล่าง',
        status: 'open',
        planned_end: '2026-12-02',
        progress: 50,
      },
    ],
    materialRequests: [],
    leads: [
      {
        id: 'l1',
        project_name: 'ไอลิน6',
        customer_name: 'คุณลูกค้าลับมาก',
        agent_name: 'Bell',
        status: 'Contracted',
        crm_status: 'Loan Approved — สินเชื่อผ่าน',
        lead_date: '2026-11-05T10:00:00+07:00',
        contacted_date: '2026-11-05T11:00:00+07:00',
        booking_date: '2026-11-10T10:00:00+07:00',
        interested_plot_id: 'A6-12',
      },
      {
        id: 'l2',
        project_name: 'ไอลิน 4',
        customer_name: 'คุณวิชัยส่วนตัว',
        agent_name: 'Aom',
        status: 'Transferred',
        crm_status: 'Transferred / Won — โอนกรรมสิทธิ์สำเร็จ',
        lead_date: '2026-10-10T10:00:00+07:00',
        contacted_date: '2026-10-10T11:00:00+07:00',
        transferred_date: '2026-11-20T10:00:00+07:00',
        interested_plot_id: 'A4-10',
      },
      {
        id: 'l3',
        project_name: 'ไอลิน 4',
        customer_name: 'คุณสมชายค้างโอน',
        agent_name: 'Bell',
        status: 'Contracted',
        booking_date: '2026-10-01T10:00:00+07:00',
        interested_plot_id: 'A4-09',
      },
      {
        id: 'l4',
        project_name: 'ไอลิน6',
        customer_name: 'คุณลีดยังไม่โทร',
        agent_name: 'Aom',
        status: 'New',
        lead_date: '2026-11-27T10:00:00+07:00', // >24h uncontacted -> SLA breach
        contacted_date: null,
        appointment_date: '2026-11-30T14:00:00+07:00', // appointment today
      },
      {
        id: 'l5',
        project_name: 'ไอลิน6',
        customer_name: 'คุณยกเลิก',
        agent_name: 'Bell',
        status: 'Cancelled',
        crm_status: 'Cancelled — ยกเลิกจอง',
        updated_at: '2026-11-18T10:00:00+07:00',
      },
      {
        id: 'l-ext',
        project_name: 'บ้านคุณโอ',
        customer_name: 'คุณงานนอก',
        agent_name: 'Admin',
        status: 'Transferred',
        transferred_date: '2026-11-25T10:00:00+07:00',
        interested_plot_id: 'EXT-1',
      },
    ],
    sales: [
      {
        id: 's1',
        lead_id: 'l1',
        plot_id: 'A6-12',
        contract_status: 'Contracted',
        bank_status: 'Approved',
        expected_transfer_date: '2026-11-30', // expected today (in current month)
        created_at: '2026-11-10T10:00:00+07:00',
      },
      {
        id: 's2',
        lead_id: 'l2',
        plot_id: 'A4-10',
        contract_status: 'Transferred',
        bank_status: 'Approved',
        expected_transfer_date: '2026-11-20',
        transferred_at: '2026-11-20T10:00:00+07:00',
        created_at: '2026-10-15T10:00:00+07:00',
      },
      {
        id: 's3',
        lead_id: 'l3',
        plot_id: 'A4-09',
        contract_status: 'Contracted',
        bank_status: 'Pre-approved',
        expected_transfer_date: '2026-10-25', // OVERDUE from prior month!
        created_at: '2026-10-01T10:00:00+07:00',
      },
    ],
    leadVisits: [],
    customerVoices: [],
  };
}

describe('parseLineCommand', () => {
  it('parses all supported slash commands and strictly rejects non-slash text', () => {
    expect(parseLineCommand('สรุปวันนี้')).toBeNull();
    expect(parseLineCommand('qc')).toBeNull();
    expect(parseLineCommand('เก็บงานหน่อย')).toBeNull();
    expect(parseLineCommand('/unknown')).toBeNull();

    expect(parseLineCommand('/สรุป')).toEqual({ kind: 'summary' });
    expect(parseLineCommand('/สรุปวันนี้')).toEqual({ kind: 'summary' });
    expect(parseLineCommand('/summary')).toEqual({ kind: 'summary' });
    expect(parseLineCommand('/qc')).toEqual({ kind: 'qc' });
    expect(parseLineCommand('/QC')).toEqual({ kind: 'qc' });
    expect(parseLineCommand('/โอน')).toEqual({ kind: 'transfers' });
    expect(parseLineCommand('/จอง')).toEqual({ kind: 'bookings' });
    expect(parseLineCommand('/คาดโอน')).toEqual({ kind: 'expected_transfers' });
    expect(parseLineCommand('/เก็บงาน')).toEqual({ kind: 'handover_defects' });
    expect(parseLineCommand('/ล่าช้า')).toEqual({ kind: 'delayed' });
    expect(parseLineCommand('/สต็อก')).toEqual({ kind: 'stock' });
    expect(parseLineCommand('/ว่าง')).toEqual({ kind: 'stock' });
    expect(parseLineCommand('/ติดตาม')).toEqual({ kind: 'follow_up' });
    expect(parseLineCommand('/แปลง A-12')).toEqual({ kind: 'plot_detail', query: 'A-12' });
    expect(parseLineCommand('/แปลง')).toEqual({ kind: 'plot_detail', query: '' });
    expect(parseLineCommand('/คำสั่ง')).toEqual({ kind: 'help' });
    expect(parseLineCommand('/help')).toEqual({ kind: 'help' });
    expect(parseLineCommand('/groupid')).toEqual({ kind: 'group_id' });
  });
});

describe('LINE slash command reports & privacy guarantee', () => {
  const reportDate = '2026-11-30';

  it('generates /qc scoped to ไอลิน 6+ only', () => {
    const raw = buildFixtureData();
    const report = buildQcCommandReport(raw, reportDate);
    expect(report.projectNames).toEqual(['ไอลิน6']);
    expect(report.qcPendingCount).toBe(1);
    expect(report.qcOverdue3Days).toBe(1);
    expect(report.pePendingCount).toBe(1);

    const text = formatQcCommand(report);
    expect(text).toContain('แปลง A-12 — งานโครงสร้าง (ค้าง 6 วัน');
    expect(text).toContain('รอ PE อนุมัติ (1 งาน)');
    expect(text).not.toContain('C-09');
  });

  it('generates /โอน and /จอง for current month excluding external sites and hiding customer names', () => {
    const raw = buildFixtureData();

    const transfers = buildMonthlyTransfersReport(raw, reportDate);
    expect(transfers.totalCount).toBe(1);
    const transfersText = formatTransfersCommand(transfers);
    expect(transfersText).toContain('[ไอลิน 4] แปลง C-10 (20 พ.ย. | เซลล์: Aom)');
    expect(transfersText).not.toContain('คุณวิชัยส่วนตัว');
    expect(transfersText).not.toContain('บ้านคุณโอ');

    const bookings = buildMonthlyBookingsReport(raw, reportDate);
    expect(bookings.bookingsCount).toBe(1);
    expect(bookings.cancellationsCount).toBe(1);
    expect(bookings.netBookingsCount).toBe(0);
    const bookingsText = formatBookingsCommand(bookings);
    expect(bookingsText).toContain('[ไอลิน6] แปลง A-12');
    expect(bookingsText).toContain('เซลล์: Bell');
    expect(bookingsText).not.toContain('คุณลูกค้าลับมาก');
  });

  it('generates /คาดโอน and /เก็บงาน matching Transfer Tracking Matrix (current month waiting + transferred + rental, excluding prior-month overdue)', () => {
    const raw = buildFixtureData();
    // Add a lead-notes-only expected transfer plot (no sales row) and a rental plot in current month
    raw.plots.push(
      {
        id: 'A6-20',
        plot_name: 'A-20',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        sale_status: 'booked',
        has_customer: true,
        highlight_note: 'ลูกค้า: คุณโน้ต (จองแล้ว)',
      },
      {
        id: 'A6-09',
        plot_name: 'A-09',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        sale_status: 'ready_for_sale',
        rental_program: 'program_a',
        lease_start_date: '2026-11-15',
        highlight_note: 'เช่า: Rent (เช่า) (คุณผู้เช่าลับ)',
      },
    );
    raw.leads.push({
      id: 'l-note',
      project_name: 'ไอลิน6',
      customer_name: 'คุณโน้ต',
      agent_name: 'Aom',
      status: 'Booked',
      notes: '• คาดโอน: 28 พ.ย. 2569',
      interested_plot_id: 'A6-20',
    });

    const expected = buildExpectedTransfersReport(raw, reportDate);
    // Current month (Nov 2026):
    // - waiting: A6-12 (from sales.expected_transfer_date) + A6-20 (from leads.notes) = 2
    // - transferred: A4-10 = 1
    // - rental: A6-09 = 1
    // - prior-month overdue A4-09 (2026-10-25) MUST be excluded!
    expect(expected.totalInMatrix).toBe(4);
    expect(expected.waiting.map((w) => w.plotLabel)).toEqual(['A-12', 'A-20']);
    expect(expected.transferred.map((t) => t.plotLabel)).toEqual(['C-10']);
    expect(expected.rental.map((r) => r.plotLabel)).toEqual(['A-09']);

    const expText = formatExpectedTransfersCommand(expected);
    expect(expText).toContain('รวมทั้งหมดในตาราง: 4 แปลง');
    expect(expText).toContain('บ้านขาย (3): รอโอน 2 | โอนแล้ว 1 | 🔑 บ้านเช่า: 1');
    expect(expText).toContain('[ไอลิน6] แปลง A-12');
    expect(expText).toContain('[ไอลิน6] แปลง A-20');
    expect(expText).toContain('[ไอลิน 4] แปลง C-10');
    expect(expText).toContain('[ไอลิน6] แปลง A-09');
    expect(expText).not.toContain('C-09'); // prior-month overdue excluded
    expect(expText).not.toContain('คุณผู้เช่าลับ');
    expect(expText).not.toContain('คุณโน้ต');

    // /เก็บงาน targets current month waiting purchase plots (A-20 and A-12)
    const handover = buildHandoverDefectsReport(raw, reportDate);
    expect(handover.totalTargetPlots).toBe(2);
    expect(handover.plotsWithOpenDefects).toBe(1);
    expect(handover.totalOpenDefects).toBe(1);
    expect(handover.totalOverdueDefects).toBe(1);

    const handoverText = formatHandoverDefectsCommand(handover);
    expect(handoverText).toContain('FM: ช่างบอย');
    expect(handoverText).toContain('ตรวจรับ: รอบ 1: 25 พ.ย. (กำลังแก้ไข)');
    expect(handoverText).toContain('🔴 เลยแผน 1');
    expect(handoverText).toContain('เก็บสีผนังห้องนอนใหญ่');
    expect(handoverText).not.toContain('C-09');
  });

  it('generates /ล่าช้า, /สต็อก, /ติดตาม, /แปลง, and /คำสั่ง without exposing PII', () => {
    const raw = buildFixtureData();

    const delayed = buildDelayedPlotsReport(raw, reportDate);
    expect(delayed.totalDelayed).toBe(1);
    expect(formatDelayedPlotsCommand(delayed)).toContain('แปลง A-12: ทำได้ 80% / แผน 100% (-20%');

    const stock = buildStockReport(raw, reportDate);
    expect(stock.totalAvailable).toBe(1); // A6-15
    expect(stock.totalBookedOrPending).toBe(2); // A6-12 + A4-09
    expect(stock.totalTransferred).toBe(1); // A4-10
    const stockText = formatStockCommand(stock);
    expect(stockText).toContain('ว่างพร้อมขาย: 1 แปลง | ติดจอง/รอโอน: 2 แปลง');
    expect(stockText).not.toContain('บ้านคุณโอ');

    const followUp = buildFollowUpReport(raw, reportDate);
    expect(followUp.slaBreachTotal).toBe(1);
    expect(followUp.appointmentsTodayTotal).toBe(1);
    const followText = formatFollowUpCommand(followUp);
    expect(followText).toContain('Aom (1)');
    expect(followText).not.toContain('คุณลีดยังไม่โทร');

    const plotDetail = buildPlotDetailReport(raw, 'A-12', reportDate);
    expect(plotDetail.matches).toHaveLength(1);
    const plotText = formatPlotDetailCommand(plotDetail);
    expect(plotText).toContain('[ไอลิน6] แปลง A-12');
    expect(plotText).toContain('FM เก็บงาน: ช่างบอย');
    expect(plotText).toContain('แบงก์: Approved');
    expect(plotText).not.toContain('คุณลูกค้าลับมาก');

    expect(formatHelpCommand()).toContain('/เก็บงาน');
  });

  it('finds plot ไอลิน 4-52 even when stale inquiry leads or undated sales exist, and sorts naturally by project -> plot number', () => {
    const raw = buildFixtureData();
    raw.plots.push(
      {
        id: 'ไอลิน 4-52',
        plot_name: '52',
        project_name: 'ไอลิน 4',
        house_type_id: 'ht1',
        is_completed: false,
        sale_status: 'ready_for_sale',
        has_customer: false,
        highlight_note: 'ลูกค้า: คุณสมปอง จริงจัง (จองแล้ว)',
      },
      {
        id: 'ไอลิน 4-9',
        plot_name: '9',
        project_name: 'ไอลิน 4',
        house_type_id: 'ht1',
        is_completed: false,
        sale_status: 'booked',
        has_customer: true,
      },
      {
        id: 'A6-2',
        plot_name: '2',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        sale_status: 'booked',
        has_customer: true,
      },
      {
        id: 'A6-10',
        plot_name: '10',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        sale_status: 'booked',
        has_customer: true,
      },
    );

    // Put OLD stale inquiry lead BEFORE the real buyer to simulate unsorted DB rows
    raw.leads.unshift({
      id: 'l-old-inquiry-52',
      project_name: 'ไอลิน 4',
      customer_name: 'ลูกค้าเก่าแค่ทัก',
      status: 'Follow-up',
      interested_plot_name: '52',
      created_at: '2026-08-01T10:00:00+07:00',
    });
    raw.leads.push({
      id: 'l-real-buyer-52',
      project_name: 'ไอลิน 4',
      customer_name: 'คุณสมปอง จริงจัง',
      agent_name: 'Bell',
      status: 'Booked',
      notes: '• คาดโอน: 20 ธ.ค. 2569',
      created_at: '2026-12-01T10:00:00+07:00',
    });

    // Put an older undated sale row before a newer dated sale row for plot 52
    raw.sales.unshift({
      id: 's-old-52',
      plot_id: 'ไอลิน 4-52',
      contract_status: 'Reserved',
      expected_transfer_date: null,
      created_at: '2026-09-01T10:00:00+07:00',
    });
    raw.sales.push(
      {
        id: 's-a4-9',
        plot_id: 'ไอลิน 4-9',
        contract_status: 'Reserved',
        expected_transfer_date: '2026-12-25',
        created_at: '2026-12-02T10:00:00+07:00',
      },
      {
        id: 's-a6-10',
        plot_id: 'A6-10',
        contract_status: 'Reserved',
        expected_transfer_date: '2026-12-10',
        created_at: '2026-12-02T10:00:00+07:00',
      },
      {
        id: 's-a6-2',
        plot_id: 'A6-2',
        contract_status: 'Reserved',
        expected_transfer_date: '2026-12-28',
        created_at: '2026-12-02T10:00:00+07:00',
      },
    );

    const decReport = buildExpectedTransfersReport(raw, '2026-12-04');
    // Must find ไอลิน 4-52 AND sort naturally: ไอลิน 4 (9 -> 52), then ไอลิน6 (2 -> 10)
    expect(decReport.waiting.map((w) => `${w.projectName}:${w.plotLabel}`)).toEqual([
      'ไอลิน 4:9',
      'ไอลิน 4:52',
      'ไอลิน6:2',
      'ไอลิน6:10',
    ]);
  });
});
