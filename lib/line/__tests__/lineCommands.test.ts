import { describe, expect, it } from 'vitest';
import type { DailySummaryRawData } from '../dailySummaryData';
import {
  buildAdminDocReport,
  buildCompletedHousesReport,
  buildDelayedPlotsReport,
  buildExpectedTransfersReport,
  buildFollowUpReport,
  buildHandoverDefectsReport,
  buildMonthlyBookingsReport,
  buildMonthlyTransfersReport,
  buildPlotDetailReport,
  buildQcCommandReport,
  buildStockReport,
  buildTransferReadinessReport,
  parseLineCommand,
  parseProjectAndPlotsArg,
} from '../lineCommands';
import {
  formatAdminDocCommand,
  formatAdminDocPhotoFlex,
  formatBookingsCommand,
  formatCompletedHousesCommand,
  formatDelayedPlotsCommand,
  formatExpectedTransfersCommand,
  formatFollowUpCommand,
  formatHandoverDefectsCommand,
  formatHelpCommand,
  formatPlotDetailCommand,
  formatQcCommand,
  formatStockCommand,
  formatTransferReadinessCommand,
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
    expect(parseLineCommand('/บ้านเสร็จ ไอลิน6 13,14,15')).toEqual({
      kind: 'completed_houses',
      rawArgs: 'ไอลิน6 13,14,15',
    });
    expect(parseLineCommand('/ทะเบียนบ้าน ไอลิน6')).toEqual({
      kind: 'admin_doc',
      docType: 'registration',
      rawArgs: 'ไอลิน6',
    });
    expect(parseLineCommand('/ใบอนุญาต ไอลิน 4 52,68')).toEqual({
      kind: 'admin_doc',
      docType: 'permit',
      rawArgs: 'ไอลิน 4 52,68',
    });
    expect(parseLineCommand('/มิเตอร์น้ำ ไอลิน6')).toEqual({
      kind: 'admin_doc',
      docType: 'water_meter',
      rawArgs: 'ไอลิน6',
    });
    expect(parseLineCommand('/ประปา ไอลิน6 12,13')).toEqual({
      kind: 'admin_doc',
      docType: 'water_meter',
      rawArgs: 'ไอลิน6 12,13',
    });
    expect(parseLineCommand('/มิเตอร์ไฟ ไอลิน6')).toEqual({
      kind: 'admin_doc',
      docType: 'electric_meter',
      rawArgs: 'ไอลิน6',
    });
    expect(parseLineCommand('/ไฟฟ้า ไอลิน6 13,14')).toEqual({
      kind: 'admin_doc',
      docType: 'electric_meter',
      rawArgs: 'ไอลิน6 13,14',
    });
  });

  it('parses project name (with or without spaces) and comma/leading-comma plot lists', () => {
    const projects = ['ไอลิน6', 'ไอลิน 4', 'โยริว'];
    expect(parseProjectAndPlotsArg('ไอลิน6', projects)).toEqual({
      projectName: 'ไอลิน6',
      requestedPlots: [],
    });
    expect(parseProjectAndPlotsArg('ไอลิน 6 13,14,15,16,17,18', projects)).toEqual({
      projectName: 'ไอลิน6',
      requestedPlots: ['13', '14', '15', '16', '17', '18'],
    });
    expect(parseProjectAndPlotsArg('ไอลิน6 ,12,13,14,15', projects)).toEqual({
      projectName: 'ไอลิน6',
      requestedPlots: ['12', '13', '14', '15'],
    });
    expect(parseProjectAndPlotsArg('ไอลิน 4 52, 68, 82', projects)).toEqual({
      projectName: 'ไอลิน 4',
      requestedPlots: ['52', '68', '82'],
    });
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

  it('generates /บ้านเสร็จ for whole project and selected comma-separated plots with progress %', () => {
    const raw = buildFixtureData();
    raw.plots.push(
      { id: 'A6-13', plot_name: '13', project_name: 'ไอลิน6', house_type_id: 'ht1', is_completed: false, sale_status: 'ready_for_sale' },
      { id: 'A6-14', plot_name: '14', project_name: 'ไอลิน6', house_type_id: 'ht1', is_completed: false, sale_status: 'active' },
      { id: 'A6-1', plot_name: '1', project_name: 'ไอลิน6', house_type_id: 'ht1', is_completed: true, sale_status: 'transferred' },
    );
    raw.assignments.push(
      { plot_id: 'A6-13', task_template_id: 't1', current_progress: 100 },
      { plot_id: 'A6-13', task_template_id: 't2', current_progress: 100 },
      { plot_id: 'A6-14', task_template_id: 't1', current_progress: 100 },
      { plot_id: 'A6-14', task_template_id: 't2', current_progress: 50 }, // 75%
    );

    const allRep = buildCompletedHousesReport(raw, 'ไอลิน6', '2026-12-05');
    expect(allRep.projectName).toBe('ไอลิน6');
    expect(allRep.completedNotTransferred.map((i) => i.plotLabel)).toEqual(['13', 'A-15']);
    expect(allRep.transferred.map((i) => i.plotLabel)).toEqual(['1']);
    const allText = formatCompletedHousesCommand(allRep);
    expect(allText).toContain('สรุปบ้านสร้างเสร็จ | โครงการ ไอลิน6');
    expect(allText).toContain('แปลง 13, A-15');
    expect(allText).toContain('แปลง 1');

    const selRep = buildCompletedHousesReport(raw, 'ไอลิน 6 13,14,99', '2026-12-05');
    expect(selRep.mode).toBe('selected_plots');
    const selText = formatCompletedHousesCommand(selRep);
    expect(selText).toContain('ตรวจ 3 แปลง: เสร็จแล้ว 1 หลัง | ยังไม่เสร็จ 1 หลัง | ไม่พบ 1');
    expect(selText).toContain('✅ แปลง 13: เสร็จแล้ว (100% | พร้อมขาย)');
    expect(selText).toContain('🏗️ แปลง 14: 75%');
    expect(selText).toContain('❓ แปลง 99: ไม่พบในโครงการ ไอลิน6');
  });

  it('generates /ทะเบียนบ้าน, /ใบอนุญาต, /มิเตอร์น้ำ, /มิเตอร์ไฟ with construction status and whole/selected modes', () => {
    const raw = buildFixtureData();
    raw.plots.push(
      {
        id: 'A6-13',
        plot_name: '13',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        sale_status: 'ready_for_sale',
        registration_status: 'Received',
        permit_status: 'Received',
        water_meter_status: 'Installed',
        water_meter_meter_no: 'W-101',
        electric_meter_status: 'Paid',
      },
      {
        id: 'A6-14',
        plot_name: '14',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        sale_status: 'active',
        registration_status: 'Waiting',
        permit_status: 'Submitting',
        water_meter_status: 'NotStarted',
        electric_meter_status: 'NotStarted',
      },
    );
    raw.assignments.push(
      { plot_id: 'A6-13', task_template_id: 't1', current_progress: 100 },
      { plot_id: 'A6-13', task_template_id: 't2', current_progress: 100 },
      { plot_id: 'A6-14', task_template_id: 't1', current_progress: 100 },
      { plot_id: 'A6-14', task_template_id: 't2', current_progress: 60 }, // 80%
    );

    // Whole project /ทะเบียนบ้าน ไอลิน6
    const regAll = buildAdminDocReport(raw, 'registration', 'ไอลิน6', '2026-12-05');
    expect(regAll.doneItems.map((i) => i.plotLabel)).toEqual(['13']);
    expect(regAll.inProgressItems.map((i) => i.plotLabel)).toEqual(['14']);
    // A-15 is 100% completed in fixture but registration_status is not started -> flagged!
    expect(regAll.completedHouseNotStarted.map((i) => i.plotLabel)).toEqual(['A-15']);
    const regAllText = formatAdminDocCommand(regAll);
    expect(regAllText).toContain('สถานะทะเบียนบ้าน | โครงการ ไอลิน6');
    expect(regAllText).toContain('บ้านเสร็จ 100% (1): แปลง 13');
    expect(regAllText).toContain('แปลง 14: รอผล (ก่อสร้าง 80%)');
    expect(regAllText).toContain('บ้านเสร็จ 100% แต่ยังไม่ดำเนินการทะเบียนบ้าน (1 แปลง)');
    expect(regAllText).toContain('แปลง A-15');

    // Selected plots /มิเตอร์ไฟ ไอลิน6 13,14
    const elecSel = buildAdminDocReport(raw, 'electric_meter', 'ไอลิน6 13,14', '2026-12-05');
    const elecSelText = formatAdminDocCommand(elecSel);
    expect(elecSelText).toContain('เช็กมิเตอร์ไฟฟ้า | โครงการ ไอลิน6');
    expect(elecSelText).toContain('💳 แปลง 13: จ่ายเงินแล้ว (รอติดตั้ง) | บ้านเสร็จ 100% ✅');
    expect(elecSelText).toContain('⚪ แปลง 14: ยังไม่ดำเนินการ | ก่อสร้าง 80%');

    // Water meter with meter no
    const waterSel = buildAdminDocReport(raw, 'water_meter', 'ไอลิน6 ,13,14', '2026-12-05');
    const waterSelText = formatAdminDocCommand(waterSel);
    expect(waterSelText).toContain('✅ แปลง 13: ติดตั้งแล้ว [เลข: W-101] | บ้านเสร็จ 100% ✅');

    // /แปลง includes 4-doc badges
    const detail = buildPlotDetailReport(raw, 'ไอลิน6 13', '2026-12-05');
    expect(formatPlotDetailCommand(detail)).toContain('เอกสาร/มิเตอร์: ใบอนุญาต ✅ | ทะเบียนบ้าน ✅ | น้ำ ✅ | ไฟ 💳');
  });

  it('aligns /จอง with SalesDashboard Gross bookings, buy/rent split, deduplication, and zero PII', () => {
    const raw = buildFixtureData();
    raw.plots.push(
      { id: 'ไอลิน 4-52', plot_name: '52', project_name: 'ไอลิน 4', house_type_id: 'ht1', is_completed: false },
      { id: 'A6-30', plot_name: 'A-30', project_name: 'ไอลิน6', house_type_id: 'ht1', is_completed: false },
      { id: 'A6-31', plot_name: 'A-31', project_name: 'ไอลิน6', house_type_id: 'ht1', is_completed: false },
    );
    raw.leads.push(
      // Booked in Dec with mismatched interested_plot_id vs sale.plot_id -> count ONCE
      {
        id: 'l-dec-buy',
        project_name: 'ไอลิน 4',
        customer_name: 'คุณความลับซื้อ',
        agent_name: 'Aom',
        status: 'Booked',
        booking_date: '2026-12-02',
        interested_plot_id: '52',
      },
      // Booked in Dec & later cancelled in Dec -> counted in Gross AND cancellations
      {
        id: 'l-dec-cancel',
        project_name: 'ไอลิน6',
        customer_name: 'คุณความลับยกเลิก',
        agent_name: 'Bell',
        status: 'Cancelled',
        crm_status: 'Cancelled — ยกเลิกจอง',
        booking_date: '2026-12-03',
        notes: '[2026-12-06T10:00:00+07:00] Cancelled — ยกเลิกจอง',
        interested_plot_id: 'A6-30',
      },
      // Rental booking in Dec
      {
        id: 'l-dec-rent',
        project_name: 'ไอลิน6',
        customer_name: 'คุณความลับเช่า',
        agent_name: 'Bell',
        status: 'Rented',
        deal_type: 'rent',
        rental_status: 'Active',
        booking_date: '2026-12-04',
        interested_plot_id: 'A6-31',
      },
    );
    raw.sales.push({
      id: 's-dec-buy',
      lead_id: 'l-dec-buy',
      plot_id: 'ไอลิน 4-52',
      contract_status: 'Reserved',
      booked_at: '2026-12-02',
      created_at: '2026-12-02T10:00:00+07:00',
    });

    const bookings = buildMonthlyBookingsReport(raw, '2026-12-08');
    expect(bookings.bookingsCount).toBe(3);
    expect(bookings.purchaseBookingsCount).toBe(2);
    expect(bookings.rentalBookingsCount).toBe(1);
    expect(bookings.cancellationsCount).toBe(1);
    expect(bookings.netBookingsCount).toBe(2);

    const text = formatBookingsCommand(bookings);
    expect(text).toContain('จองรวม: 3 แปลง (ซื้อ 2 | เช่า 1) | ยกเลิก: 1 | สุทธิ: 2 แปลง');
    expect(text).toContain('[ไอลิน 4] แปลง 52 (2 ธ.ค. | จองแล้ว | เซลล์: Aom)');
    expect(text).toContain('[ไอลิน6] แปลง A-30 (3 ธ.ค. | ยกเลิกจอง | เซลล์: Bell)');
    expect(text).toContain('[ไอลิน6] แปลง A-31 (4 ธ.ค. | 🔑 ทำสัญญาเช่าแล้ว | เซลล์: Bell)');
    expect(text).not.toContain('คุณความลับซื้อ');
    expect(text).not.toContain('คุณความลับยกเลิก');
    expect(text).not.toContain('คุณความลับเช่า');
  });

  it('attaches Flex photo carousel on /มิเตอร์น้ำ and /มิเตอร์ไฟ when meter photos exist', () => {
    const raw = buildFixtureData();
    raw.plots.push(
      {
        id: 'A6-40',
        plot_name: '40',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: true,
        water_meter_status: 'Installed',
        water_meter_meter_no: 'W-401',
        water_meter_installed_date: '2026-12-05',
        water_meter_image_url: 'https://cdn.example.com/meters/water-40.jpg',
        electric_meter_status: 'Installed',
        electric_meter_meter_no: 'E-401',
        electric_meter_installed_date: '2026-12-06',
        electric_meter_image_url: 'https://cdn.example.com/meters/elec-40.png',
      },
      {
        id: 'A6-41',
        plot_name: '41',
        project_name: 'ไอลิน6',
        house_type_id: 'ht1',
        is_completed: false,
        water_meter_status: 'Paid',
        water_meter_image_url: null,
        electric_meter_status: 'NotStarted',
        electric_meter_image_url: null,
      },
    );

    // Selected plots /มิเตอร์น้ำ ไอลิน6 40,41
    const waterReport = buildAdminDocReport(raw, 'water_meter', 'ไอลิน6 40,41', '2026-12-08');
    const waterText = formatAdminDocCommand(waterReport);
    expect(waterText).toContain('แปลง 40: ติดตั้งแล้ว [เลข: W-401] 📸');
    expect(waterText).toContain('มีรูปถ่ายมิเตอร์น้ำประปา: 1 แปลง (ดูการ์ดรูปด้านล่าง)');

    const waterFlex = formatAdminDocPhotoFlex(waterReport);
    expect(waterFlex).not.toBeNull();
    expect(waterFlex?.type).toBe('flex');
    expect(waterFlex?.altText).toContain('มิเตอร์น้ำ');
    const waterBubbles = (waterFlex?.contents as { contents: Array<{ hero: { url: string } }> }).contents;
    expect(waterBubbles).toHaveLength(1);
    expect(waterBubbles[0].hero.url).toBe('https://cdn.example.com/meters/water-40.jpg');

    // Whole project /มิเตอร์ไฟ ไอลิน6
    const elecReport = buildAdminDocReport(raw, 'electric_meter', 'ไอลิน6', '2026-12-08');
    const elecText = formatAdminDocCommand(elecReport);
    expect(elecText).toContain('มีรูปถ่ายมิเตอร์ไฟฟ้า: 1 แปลง (ดูการ์ดรูปด้านล่าง)');
    const elecFlex = formatAdminDocPhotoFlex(elecReport);
    expect(elecFlex).not.toBeNull();
    const elecBubbles = (elecFlex?.contents as { contents: Array<{ hero: { url: string } }> }).contents;
    expect(elecBubbles).toHaveLength(1);
    expect(elecBubbles[0].hero.url).toBe('https://cdn.example.com/meters/elec-40.png');

    // Non-meter doc (/ทะเบียนบ้าน) returns null flex
    const regReport = buildAdminDocReport(raw, 'registration', 'ไอลิน6 40', '2026-12-08');
    expect(formatAdminDocPhotoFlex(regReport)).toBeNull();
  });

  it('parses /พร้อมโอน, /พร้อมโอน 7วัน, /พร้อมโอน 7 วัน, and invalid params cleanly', () => {
    expect(parseLineCommand('พร้อมโอน')).toBeNull();
    expect(parseLineCommand('/พร้อมโอน')).toEqual({
      kind: 'transfer_readiness',
      range: 'month',
      rawArgs: '',
    });
    expect(parseLineCommand('/พร้อมโอน 7วัน')).toEqual({
      kind: 'transfer_readiness',
      range: 'next_7_days',
      rawArgs: '7วัน',
    });
    expect(parseLineCommand('/พร้อมโอน 7 วัน')).toEqual({
      kind: 'transfer_readiness',
      range: 'next_7_days',
      rawArgs: '7 วัน',
    });
    expect(parseLineCommand('/พร้อมโอน 30วัน')).toEqual({
      kind: 'transfer_readiness',
      range: 'invalid',
      rawArgs: '30วัน',
    });

    const invalidText = formatTransferReadinessCommand(
      buildTransferReadinessReport(buildFixtureData(), 'invalid', '30วัน', '2026-12-08'),
    );
    expect(invalidText).toContain('/พร้อมโอน');
    expect(invalidText).toContain('/พร้อมโอน 7วัน');
    expect(formatHelpCommand()).toContain('/พร้อมโอน');
    expect(formatHelpCommand()).toContain('/พร้อมโอน 7วัน');
  });

  it('builds /พร้อมโอน for current month (including overdue in-month, sorting oldest->newest, excluding transferred/rental/cancelled, handling ready/follow_up/verify)', () => {
    const raw: DailySummaryRawData = {
      ...buildFixtureData(),
      projects: [
        { name: 'ไอลิน6', is_closed: false, is_external: false },
        { name: 'ไอลิน 4', is_closed: false, is_external: false },
        { name: 'บ้านคุณโอ', is_closed: false, is_external: true },
      ],
      plots: [
        // 1) Overdue in Dec (2026-12-05 on reportDate 2026-12-08 -> เลยกำหนด 3 วัน): 2 open defects + electric meter Waiting
        {
          id: 'P-13',
          plot_name: '13',
          project_name: 'ไอลิน6',
          house_type_id: 'ht1',
          is_completed: false,
          sale_status: 'booked',
          has_customer: true,
          handover_foreman_name: 'ช่างบอย',
          permit_status: 'Received',
          registration_status: 'Received',
          water_meter_status: 'Installed',
          electric_meter_status: 'Waiting',
        },
        // 2) Ready to transfer on 2026-12-13 (all confirmed complete + loan approved)
        {
          id: 'P-15',
          plot_name: '15',
          project_name: 'ไอลิน6',
          house_type_id: 'ht1',
          is_completed: false,
          sale_status: 'ready_for_sale',
          has_customer: true,
          foreman_name: 'ช่างต้น',
          permit_status: 'Received',
          registration_status: 'Received',
          water_meter_status: 'Installed',
          electric_meter_status: 'Installed',
        },
        // 3) Missing bank status on 2026-12-14 -> ต้องตรวจสอบเพิ่ม — สถานะสินเชื่อ
        {
          id: 'P-18',
          plot_name: '18',
          project_name: 'ไอลิน6',
          house_type_id: 'ht1',
          is_completed: false,
          sale_status: 'ready_for_sale',
          has_customer: true,
          permit_status: 'Received',
          registration_status: 'Received',
          water_meter_status: 'Installed',
          electric_meter_status: 'Installed',
        },
        // 4) Cash buyer on 2026-12-20 with all docs/meters done -> พร้อมโอน (no loan required!)
        {
          id: 'P-22',
          plot_name: '22',
          project_name: 'ไอลิน 4',
          house_type_id: 'ht1',
          is_completed: false,
          sale_status: 'ready_for_sale',
          has_customer: true,
          permit_status: 'Received',
          registration_status: 'Received',
          water_meter_status: 'Installed',
          electric_meter_status: 'Installed',
        },
        // 5) Transferred plot in Dec -> MUST BE EXCLUDED
        {
          id: 'P-TR',
          plot_name: '90',
          project_name: 'ไอลิน6',
          house_type_id: 'ht1',
          is_completed: true,
          sale_status: 'transferred',
          has_customer: true,
        },
        // 6) Rental plot in Dec -> MUST BE EXCLUDED
        {
          id: 'P-RENT',
          plot_name: '91',
          project_name: 'ไอลิน6',
          house_type_id: 'ht1',
          is_completed: false,
          sale_status: 'rented',
          rental_program: 'program_a',
          lease_start_date: '2026-12-10',
        },
        // 7) Cancelled deal in Dec -> MUST BE EXCLUDED
        {
          id: 'P-CAN',
          plot_name: '92',
          project_name: 'ไอลิน6',
          house_type_id: 'ht1',
          is_completed: false,
          sale_status: 'booked',
          has_customer: true,
        },
        // 8) External site in Dec -> MUST BE EXCLUDED
        {
          id: 'P-EXT',
          plot_name: 'O-1',
          project_name: 'บ้านคุณโอ',
          house_type_id: 'ht1',
          is_completed: false,
          sale_status: 'booked',
          has_customer: true,
        },
      ],
      assignments: [
        { plot_id: 'P-13', task_template_id: 't1', current_progress: 100 },
        { plot_id: 'P-13', task_template_id: 't2', current_progress: 100 },
        { plot_id: 'P-15', task_template_id: 't1', current_progress: 100 },
        { plot_id: 'P-15', task_template_id: 't2', current_progress: 100 },
        { plot_id: 'P-18', task_template_id: 't1', current_progress: 100 },
        { plot_id: 'P-18', task_template_id: 't2', current_progress: 100 },
        { plot_id: 'P-22', task_template_id: 't1', current_progress: 100 },
        { plot_id: 'P-22', task_template_id: 't2', current_progress: 100 },
      ],
      inspectionQueue: [],
      defects: [
        { id: 'def1', plot_id: 'P-13', status: 'open', description: 'เก็บสีผนัง' },
        { id: 'def2', plot_id: 'P-13', status: 'in_progress', description: 'ปรับประตู' },
      ],
      leads: [
        { id: 'ld-13', project_name: 'ไอลิน6', customer_name: 'ความลับ13', agent_name: 'Aom', status: 'Contracted', interested_plot_id: 'P-13' },
        { id: 'ld-15', project_name: 'ไอลิน6', customer_name: 'ความลับ15', agent_name: 'Bell', status: 'Contracted', interested_plot_id: 'P-15' },
        { id: 'ld-18', project_name: 'ไอลิน6', customer_name: 'ความลับ18', agent_name: 'Aom', status: 'Contracted', interested_plot_id: 'P-18' },
        { id: 'ld-22', project_name: 'ไอลิน 4', customer_name: 'ความลับ22', agent_name: 'Bell', status: 'Contracted', notes: 'ลูกค้าซื้อเงินสด', interested_plot_id: 'P-22' },
        { id: 'ld-can', project_name: 'ไอลิน6', customer_name: 'ความลับยกเลิก', status: 'Cancelled', crm_status: 'Cancelled — ยกเลิกจอง', interested_plot_id: 'P-CAN' },
      ],
      sales: [
        { id: 'sl-18', lead_id: 'ld-18', plot_id: 'P-18', contract_status: 'Contracted', expected_transfer_date: '2026-12-14', created_at: '2026-12-01T10:00:00+07:00' },
        { id: 'sl-15', lead_id: 'ld-15', plot_id: 'P-15', contract_status: 'Contracted', bank_status: 'Approved', expected_transfer_date: '2026-12-13', created_at: '2026-12-01T10:00:00+07:00' },
        { id: 'sl-13', lead_id: 'ld-13', plot_id: 'P-13', contract_status: 'Contracted', bank_status: 'Approved', expected_transfer_date: '2026-12-05', created_at: '2026-12-01T10:00:00+07:00' },
        { id: 'sl-22', lead_id: 'ld-22', plot_id: 'P-22', contract_status: 'Contracted', expected_transfer_date: '2026-12-20', created_at: '2026-12-01T10:00:00+07:00' },
        { id: 'sl-tr', plot_id: 'P-TR', contract_status: 'Transferred', expected_transfer_date: '2026-12-10', transferred_at: '2026-12-06', created_at: '2026-11-15T10:00:00+07:00' },
        { id: 'sl-can', lead_id: 'ld-can', plot_id: 'P-CAN', contract_status: 'Cancelled', expected_transfer_date: '2026-12-12', cancelled_at: '2026-12-04', created_at: '2026-11-20T10:00:00+07:00' },
        { id: 'sl-ext', plot_id: 'P-EXT', contract_status: 'Contracted', expected_transfer_date: '2026-12-11', created_at: '2026-12-01T10:00:00+07:00' },
      ],
    };

    const report = buildTransferReadinessReport(raw, 'month', '', '2026-12-08');
    expect(report.startDate).toBe('2026-12-01');
    expect(report.endDate).toBe('2026-12-31');
    // Strictly sorted oldest -> newest: 13 (Dec 5), 15 (Dec 13), 18 (Dec 14), 22 (Dec 20)
    expect(report.items.map((i) => i.plotLabel)).toEqual(['13', '15', '18', '22']);

    expect(report.items[0]).toMatchObject({
      plotLabel: '13',
      daysDiffFromToday: -3,
      status: 'follow_up',
      followUpItems: ['Defect ค้าง 2 รายการ', 'มิเตอร์ไฟอยู่ระหว่างดำเนินการ'],
      agentName: 'Aom',
      foremanName: 'ช่างบอย',
    });
    expect(report.items[1]).toMatchObject({ plotLabel: '15', status: 'ready' });
    expect(report.items[2]).toMatchObject({
      plotLabel: '18',
      status: 'verify',
      verifyItems: ['สถานะสินเชื่อ'],
    });
    expect(report.items[3]).toMatchObject({ plotLabel: '22', status: 'ready' }); // cash buyer!

    const text = formatTransferReadinessCommand(report);
    expect(text).toContain('🏠 ความพร้อมโอน | 1–31 ธ.ค. | 4 แปลง');
    expect(text).toContain('• ไอลิน6 แปลง 13 · 5 ธ.ค. (เลยกำหนด 3 วัน)');
    expect(text).toContain('ต้องติดตาม — Defect ค้าง 2 รายการ · มิเตอร์ไฟอยู่ระหว่างดำเนินการ');
    expect(text).toContain('ผู้รับผิดชอบ: เซลล์ Aom · โฟร์แมน ช่างบอย');
    expect(text).toContain('• ไอลิน6 แปลง 15 · 13 ธ.ค. (อีก 5 วัน)\n  พร้อมโอน');
    expect(text).toContain('• ไอลิน6 แปลง 18 · 14 ธ.ค. (อีก 6 วัน)\n  ต้องตรวจสอบเพิ่ม — สถานะสินเชื่อ');
    // Never expose customer names or excluded plots
    expect(text).not.toContain('ความลับ13');
    expect(text).not.toContain('แปลง 90');
    expect(text).not.toContain('แปลง 91');
    expect(text).not.toContain('แปลง 92');
    expect(text).not.toContain('บ้านคุณโอ');
  });

  it('builds /พร้อมโอน 7วัน across month boundary, across year boundary, and empty range cleanly', () => {
    const base = buildFixtureData();
    const mkPlot = (id: string, name: string) => ({
      id,
      plot_name: name,
      project_name: 'ไอลิน6',
      house_type_id: 'ht1',
      is_completed: false,
      sale_status: 'ready_for_sale',
      has_customer: true,
      permit_status: 'Received',
      registration_status: 'Received',
      water_meter_status: 'Installed',
      electric_meter_status: 'Installed',
    });

    // Cross-month: today = 2026-11-28 -> window = 2026-11-28 .. 2026-12-04 (inclusive)
    const crossMonthRaw: DailySummaryRawData = {
      ...base,
      plots: [mkPlot('M-0', '10'), mkPlot('M-1', '11'), mkPlot('M-2', '12'), mkPlot('M-3', '13')],
      assignments: [],
      inspectionQueue: [],
      defects: [],
      leads: [],
      sales: [
        { id: 'sm0', plot_id: 'M-0', contract_status: 'Contracted', bank_status: 'Approved', expected_transfer_date: '2026-11-27' }, // before window
        { id: 'sm1', plot_id: 'M-1', contract_status: 'Contracted', bank_status: 'Approved', expected_transfer_date: '2026-11-28' }, // today (day 0)
        { id: 'sm2', plot_id: 'M-2', contract_status: 'Contracted', bank_status: 'Approved', expected_transfer_date: '2026-12-04' }, // +6 days (next month!)
        { id: 'sm3', plot_id: 'M-3', contract_status: 'Contracted', bank_status: 'Approved', expected_transfer_date: '2026-12-05' }, // +7 days -> outside
      ],
    };
    const crossMonth = buildTransferReadinessReport(crossMonthRaw, 'next_7_days', '7วัน', '2026-11-28');
    expect(crossMonth.startDate).toBe('2026-11-28');
    expect(crossMonth.endDate).toBe('2026-12-04');
    expect(crossMonth.items.map((i) => i.plotLabel)).toEqual(['11', '12']);
    const crossMonthText = formatTransferReadinessCommand(crossMonth);
    expect(crossMonthText).toContain('🏠 ความพร้อมโอน | 28 พ.ย.–4 ธ.ค. | 2 แปลง');
    expect(crossMonthText).toContain('แปลง 11 · 28 พ.ย. (วันนี้)');
    expect(crossMonthText).toContain('แปลง 12 · 4 ธ.ค. (อีก 6 วัน)');

    // Cross-year: today = 2026-12-28 -> window = 2026-12-28 .. 2027-01-03 (inclusive)
    const crossYearRaw: DailySummaryRawData = {
      ...base,
      plots: [mkPlot('Y-1', '21'), mkPlot('Y-2', '22'), mkPlot('Y-3', '23')],
      assignments: [],
      inspectionQueue: [],
      defects: [],
      leads: [],
      sales: [
        { id: 'sy1', plot_id: 'Y-1', contract_status: 'Contracted', bank_status: 'Approved', expected_transfer_date: '2026-12-28' },
        { id: 'sy2', plot_id: 'Y-2', contract_status: 'Contracted', bank_status: 'Approved', expected_transfer_date: '2027-01-03' }, // +6 days next year!
        { id: 'sy3', plot_id: 'Y-3', contract_status: 'Contracted', bank_status: 'Approved', expected_transfer_date: '2027-01-04' }, // +7 days -> outside
      ],
    };
    const crossYear = buildTransferReadinessReport(crossYearRaw, 'next_7_days', '7 วัน', '2026-12-28');
    expect(crossYear.startDate).toBe('2026-12-28');
    expect(crossYear.endDate).toBe('2027-01-03');
    expect(crossYear.items.map((i) => i.plotLabel)).toEqual(['21', '22']);
    const crossYearText = formatTransferReadinessCommand(crossYear);
    expect(crossYearText).toContain('🏠 ความพร้อมโอน | 28 ธ.ค. 2569–3 ม.ค. 2570 | 2 แปลง');
    expect(crossYearText).toContain('แปลง 22 · 3 ม.ค. (อีก 6 วัน)');

    // Empty state
    const emptyReport = buildTransferReadinessReport(
      { ...crossYearRaw, sales: [] },
      'next_7_days',
      '7วัน',
      '2026-12-28',
    );
    const emptyText = formatTransferReadinessCommand(emptyReport);
    expect(emptyText).toContain('🏠 ความพร้อมโอน | 28 ธ.ค. 2569–3 ม.ค. 2570 | 0 แปลง');
    expect(emptyText).toContain('ไม่พบรายการรอโอนในช่วง 28 ธ.ค. 2569–3 ม.ค. 2570');
  });
});
