import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: any) => <div>{children}</div>,
  ComposedChart: ({ children }: any) => <div>{children}</div>,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  Legend: () => null,
  Area: () => null,
  Line: () => null,
  Bar: () => null,
  LabelList: () => null,
}));

const mockPlots = [
  { id: 'p-1', plot_name: '1', project_name: 'ไอลิน 4', selling_price: 4000000, land_appraisal_price: 4500000 },
  { id: 'p-2', plot_name: '2', project_name: 'ไอลิน 6', selling_price: 3500000, land_appraisal_price: 3800000 },
  { id: 'p-3', plot_name: '3', project_name: 'ไอลิน 6', selling_price: 3000000, land_appraisal_price: 3200000 },
  { id: 'p-4', plot_name: '4', project_name: 'ไอลิน 4', selling_price: 4500000, land_appraisal_price: 4500000, sale_status: 'rented', monthly_rent: 25000 },
  { id: 'p-5', plot_name: '5', project_name: 'ไอลิน 4', selling_price: 5000000, land_appraisal_price: 5000000, has_customer: false, sale_status: 'available' },
];

const mockSales = [
  {
    saleId: 's-1',
    plotId: 'p-1',
    plotName: '1',
    projectName: 'ไอลิน 4',
    customerName: 'คุณโอนแล้ว หนึ่ง',
    ownerName: 'Sales A',
    salePrice: 4000000,
    tdPrice: 4500000,
    stage: 'transferred',
    bookedAt: '2026-01-10T00:00:00Z',
    transferredAt: '2026-03-15T00:00:00Z',
  },
  {
    saleId: 's-2',
    plotId: 'p-2',
    plotName: '2',
    projectName: 'ไอลิน 6',
    customerName: 'คุณนัดโอน สอง',
    ownerName: 'Sales B',
    salePrice: 3500000,
    tdPrice: 3800000,
    stage: 'booked',
    bookedAt: '2026-10-01T00:00:00Z',
    expectedTransferDate: '2026-12-30',
  },
  {
    saleId: 's-3',
    plotId: 'p-3',
    plotName: '3',
    projectName: 'ไอลิน 6',
    customerName: 'คุณรอโอนปีหน้า สาม',
    ownerName: 'Sales B',
    salePrice: 3000000,
    tdPrice: 3200000,
    stage: 'booked',
    bookedAt: '2026-11-15T00:00:00Z',
    expectedTransferDate: '2027-02-15',
  },
];

const mockRentalContracts = [
  {
    id: 'rc-1',
    plot_id: 'p-4',
    plot_name: '4',
    project_name: 'ไอลิน 4',
    tenant_name: 'คุณผู้เช่า สี่',
    status: 'Active',
    program_type: 'program_a',
    monthly_rent: 25000,
    lease_start_date: '2026-06-01',
    created_at: '2026-05-25T00:00:00Z',
  },
];

const mockProjects = [
  { name: 'ไอลิน 4', is_closed: false },
  { name: 'ไอลิน 6', is_closed: false },
];

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const dataMap: Record<string, any[]> = {
        plots: mockPlots,
        house_types: [],
        projects: mockProjects,
        leads: [],
        rental_contracts: mockRentalContracts,
        sales: [],
      };
      const result: any = Promise.resolve({ data: dataMap[table] || [], error: null });
      result.select = () => result;
      result.order = () => result;
      result.range = () => result;
      result.in = () => result;
      result.eq = () => result;
      return result;
    },
    rpc: (name: string, params: { p_project_name: string }) => {
      if (name === 'crm_v2_project_sales') {
        return Promise.resolve({
          data: { rows: mockSales.filter((s) => s.projectName === params.p_project_name), hasMore: false },
          error: null,
        });
      }
      if (name === 'crm_v2_excel_evidence') {
        return Promise.resolve({
          data: { legacyVisits: [], completedVisits: [], unassignedLegacyVisits: [] },
          error: null,
        });
      }
      if (name === 'crm_v2_excel_booking_amounts') {
        return Promise.resolve({ data: { rows: [] }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  },
}));

import SalesDashboardExcelStyle from '../SalesDashboardExcelStyle';

describe('CeoExecutiveSummary inside SalesDashboardExcelStyle', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-29T05:00:00Z'));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('renders CEO Executive Summary by default with Hero KPIs, Donut, Transfer Plan, Rental Strip, and keeps lower sections intact', async () => {
    render(<SalesDashboardExcelStyle isActive={true} />);

    // Default mode shows CEO summary + lower Grand Total table
    const ceoSummary = await screen.findByTestId('ceo-executive-summary');
    expect(within(ceoSummary).getByText('ภาพรวมธุรกิจไอลิน')).toBeInTheDocument();

    // 4 segmented tabs
    expect(within(ceoSummary).getByRole('tab', { name: 'ภาพรวม' })).toHaveAttribute('aria-selected', 'true');
    expect(within(ceoSummary).getByRole('tab', { name: 'รายเดือน' })).toBeInTheDocument();
    expect(within(ceoSummary).getByRole('tab', { name: 'รายไตรมาส' })).toBeInTheDocument();
    expect(within(ceoSummary).getByRole('tab', { name: 'รายโครงการ' })).toBeInTheDocument();

    // Hero KPIs: total portfolio = 20.00 ล้านบาท (5 หลัง), transferred(1) + scheduledIn2026(1) = 2 หลัง
    expect(within(ceoSummary).getByText('20.00')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('5 หลัง รวมทั้ง 4 สถานะ')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('คาดการณ์โอนปี 2569')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('ราคาขาย 7.50 ล้านบาท')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('8.30')).toBeInTheDocument();

    // Portfolio status donut & 4 status rows
    expect(within(ceoSummary).getByText('สถานะบ้าน')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('รอโอน + บ้านว่าง')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('3 หลัง')).toBeInTheDocument();

    // Next-year transfer plan (2570)
    expect(within(ceoSummary).getByText('แผนโอนปี 2570')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('2 / 100 หลัง')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('6.50 / 300 ล้าน')).toBeInTheDocument();

    // Monthly rental income strip (25,000 ฿)
    expect(within(ceoSummary).getByText('ค่าเช่ารวมต่อเดือน')).toBeInTheDocument();
    expect(within(ceoSummary).getAllByText('25,000 ฿').length).toBeGreaterThanOrEqual(1);

    // Marketing & sales funnel strip (Lead / เข้าชม / จอง / ยกเลิก) with monthly/yearly toggle
    const funnelStrip = within(ceoSummary).getByTestId('ceo-funnel-strip');
    expect(within(funnelStrip).getByText('สรุปการตลาดและยอดขาย')).toBeInTheDocument();
    expect(within(funnelStrip).getByRole('button', { name: /ประจำเดือน \(ธ\.ค\.\)/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(funnelStrip).getByText('ยอด Lead ใหม่')).toBeInTheDocument();
    expect(within(funnelStrip).getByText('ยอดเข้าชม')).toBeInTheDocument();
    expect(within(funnelStrip).getByText('ยอดจอง')).toBeInTheDocument();
    expect(within(funnelStrip).getByText('ยอดยกเลิก')).toBeInTheDocument();

    // Switch funnel strip to YTD (สะสมปี 2569) and click ยอดจองสะสม to verify drilldown modal opens
    fireEvent.click(within(funnelStrip).getByRole('button', { name: 'สะสมปี 2569' }));
    expect(within(funnelStrip).getByText('ยอด Lead สะสม')).toBeInTheDocument();
    expect(within(funnelStrip).getByText('ยอดจองสะสม')).toBeInTheDocument();
    fireEvent.click(within(funnelStrip).getByText('ยอดจองสะสม'));
    expect(screen.getByText('รายชื่อลูกค้าจองสะสม ปี 2026')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));

    // Lower sections remain intact below the summary
    expect(screen.getByText('Grand Total')).toBeInTheDocument();
    expect(screen.getByText('ยอดจองและโอนประจำเดือน แต่ละโครงการ')).toBeInTheDocument();
  });

  it('supports switching to Monthly, Quarterly, and Project tabs with status filter and plot drilldown modal', async () => {
    render(<SalesDashboardExcelStyle isActive={true} />);
    const ceoSummary = await screen.findByTestId('ceo-executive-summary');

    // Switch to Monthly tab
    fireEvent.click(within(ceoSummary).getByRole('tab', { name: 'รายเดือน' }));
    expect(within(ceoSummary).getByText('ยอดโอนรายเดือน ปี 2569')).toBeInTheDocument();

    // Default filter "โอนแล้ว" -> 1 unit (4,000,000 sale, 4,500,000 TD) in มี.ค.
    expect(within(ceoSummary).getAllByText('4,000,000').length).toBeGreaterThanOrEqual(1);
    expect(within(ceoSummary).getAllByText('4,500,000').length).toBeGreaterThanOrEqual(1);

    // Switch filter to "รวมนัดโอน / รอโอน" -> includes Dec scheduled transfer (2 units, 7,500,000)
    fireEvent.change(within(ceoSummary).getByLabelText('กรองสถานะการโอน'), {
      target: { value: 'with_scheduled' },
    });
    expect(within(ceoSummary).getAllByText('7,500,000').length).toBeGreaterThanOrEqual(1);

    // Click มี.ค. row -> opens plot drilldown dialog
    const marchRow = within(ceoSummary).getByText('มี.ค.').closest('tr')!;
    fireEvent.click(marchRow);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/มี\.ค\. ปี 2569 • 1 หลัง/)).toBeInTheDocument();
    expect(within(dialog).getByText(/ไอลิน 4 แปลง 1/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'ปิดหน้าต่างสรุป' }));

    // Switch to Quarterly tab
    fireEvent.click(within(ceoSummary).getByRole('tab', { name: 'รายไตรมาส' }));
    expect(within(ceoSummary).getByText('ยอดโอนรายไตรมาส ปี 2569')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('Q1')).toBeInTheDocument();

    // Switch to Project tab
    fireEvent.click(within(ceoSummary).getByRole('tab', { name: 'รายโครงการ' }));
    expect(within(ceoSummary).getByText('ยอดโอนรายโครงการ ปี 2569')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('ไอลิน 4')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('ไอลิน 6')).toBeInTheDocument();
  });

  it('allows customizing next-year transfer targets and switching to detailed sales view mode', async () => {
    render(<SalesDashboardExcelStyle isActive={true} cacheUserScope="ceo-test-user" />);
    const ceoSummary = await screen.findByTestId('ceo-executive-summary');

    // Open target editor and update target to 50 units / 150M
    fireEvent.click(within(ceoSummary).getByRole('button', { name: 'ปรับเป้าโอนประจำปี' }));
    const inputs = within(ceoSummary).getAllByRole('spinbutton');
    fireEvent.change(inputs[0], { target: { value: '50' } });
    fireEvent.change(inputs[1], { target: { value: '150' } });
    fireEvent.click(within(ceoSummary).getByRole('button', { name: /บันทึกเป้า/ }));

    expect(within(ceoSummary).getByText('2 / 50 หลัง')).toBeInTheDocument();
    expect(within(ceoSummary).getByText('6.50 / 150 ล้าน')).toBeInTheDocument();

    // Open rental list modal
    fireEvent.click(within(ceoSummary).getByRole('button', { name: /ดูทั้ง 1 รายการ/ }));
    const rentalDialog = screen.getByRole('dialog');
    expect(within(rentalDialog).getByText(/คุณผู้เช่า สี่/)).toBeInTheDocument();
    expect(within(rentalDialog).getByText('300,000 ฿')).toBeInTheDocument();
    fireEvent.click(within(rentalDialog).getByRole('button', { name: 'ปิดหน้าต่างสรุป' }));

    // Open portfolio modal and click รอโอน row -> opens full plot drilldown table on top
    fireEvent.click(within(ceoSummary).getByRole('button', { name: /มูลค่าบ้านทั้งหมด/ }));
    const portfolioDialog = screen.getByRole('dialog');
    fireEvent.click(within(portfolioDialog).getByRole('button', { name: /รอโอน/ }));
    const waitingModalHeading = screen.getByText(/บ้านรอโอนกรรมสิทธิ์ ปี 2569/);
    const waitingModal = within(waitingModalHeading.closest('.rounded-3xl') as HTMLElement);
    expect(waitingModal.getByText('คุณนัดโอน สอง')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));

    // Closing the plot detail modal keeps the portfolio summary dialog open underneath
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByText('มูลค่าบ้านทั้งหมด ปี 2569')).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ปิดหน้าต่างสรุป' }));

    // Toggle to detailed mode -> reveals operational YTD/Monthly cards & จัดเรียงการ์ด
    fireEvent.click(screen.getByRole('button', { name: 'มุมมองละเอียด' }));
    expect(screen.queryByTestId('ceo-executive-summary')).not.toBeInTheDocument();
    expect(screen.getByText('ยอดสะสมประจำปี 2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /จัดเรียงการ์ด/ })).toBeInTheDocument();

    // Toggle back to CEO mode
    fireEvent.click(screen.getByRole('button', { name: 'มุมมองผู้บริหาร' }));
    expect(screen.getByTestId('ceo-executive-summary')).toBeInTheDocument();
  }, 15000);
});
