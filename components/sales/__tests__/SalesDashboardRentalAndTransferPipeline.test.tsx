import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import SalesDashboardExcelStyle from '../SalesDashboardExcelStyle';

vi.mock('@/lib/sales/fetchWithoutLimit', () => ({
  fetchSalesWithoutLimit: vi.fn(async (table: string) => {
    if (table === 'plots') {
      return [
        {
          id: 'plot-sale-waiting-1',
          plot_name: '10',
          selling_price: 3500000,
          land_appraisal_price: 3200000,
          project_name: 'ไอลิน6',
          sale_status: 'ready_for_sale'
        },
        {
          id: 'plot-sale-waiting-november',
          plot_name: '63',
          selling_price: 3000000,
          land_appraisal_price: 2800000,
          project_name: 'ไอลิน 4',
          sale_status: 'ready_for_sale'
        },
        {
          id: 'plot-sale-waiting-unscheduled',
          plot_name: '42',
          selling_price: 3800000,
          land_appraisal_price: 3500000,
          project_name: 'ไอลิน6',
          sale_status: 'ready_for_sale'
        },
        {
          id: 'plot-yorio-35',
          plot_name: '35',
          selling_price: 2500000,
          land_appraisal_price: 2000000,
          project_name: 'โยริว',
          sale_status: 'ready_for_sale'
        },
        {
          id: 'plot-yorio-42',
          plot_name: '42',
          selling_price: 2600000,
          land_appraisal_price: 2100000,
          project_name: 'โยริว',
          sale_status: 'ready_for_sale'
        },
        {
          id: 'plot-ailin6-44',
          plot_name: '44',
          selling_price: 3000000,
          land_appraisal_price: 2800000,
          project_name: 'ไอลิน6',
          sale_status: 'ready_for_sale'
        }
      ];
    }
    if (table === 'leads') {
      return [
        {
          id: 'lead-sale-1',
          customer_name: 'คุณสมชาย ใจดี',
          project_name: 'ไอลิน6',
          status: 'Reserved',
          deal_type: 'sale',
          booking_date: '2026-10-05T05:00:00+00:00',
          interested_plot_id: 'plot-sale-waiting-1',
          interested_plot_name: '10',
          expected_transfer_date: '2026-10-28',
          notes: 'รอโอนปลายเดือน ต.ค. 2569'
        },
        {
          id: 'lead-sale-november',
          customer_name: 'คุณเทพวรรณ ขยันทำ',
          project_name: 'ไอลิน 4',
          status: 'Booked',
          deal_type: 'sale',
          booking_date: '2026-10-15T05:00:00+00:00',
          interested_plot_id: 'plot-sale-waiting-november',
          interested_plot_name: '63',
          notes: '• คาดโอน: 2026-11-30'
        },
        {
          id: 'lead-sale-unscheduled',
          customer_name: 'คุณมธุริยา เชื้อนุ่น',
          project_name: 'ไอลิน6',
          status: 'Reserved',
          deal_type: 'sale',
          booking_date: '2026-09-26T05:00:00+00:00',
          interested_plot_id: 'plot-sale-waiting-unscheduled',
          interested_plot_name: '42',
          notes: 'รอยื่นสินเชื่อ'
        },
        {
          id: 'lead-rent-oct-contracted',
          customer_name: 'บจก.อาร์ติแฟคท์',
          project_name: 'โยริว',
          status: 'Rented',
          deal_type: 'rent',
          rental_status: 'Active',
          rental_start_date: '2026-10-01',
          contract_date: '2026-10-01',
          interested_plot_id: 'plot-yorio-35',
          interested_plot_name: '35',
          notes: 'ทำสัญญาเช่า 1 ต.ค. 69'
        },
        {
          id: 'lead-rent-pending',
          customer_name: 'คุณวิชัย ลูกค้าเช่า',
          project_name: 'โยริว',
          status: 'Reserved',
          deal_type: 'rent',
          rental_status: 'PendingContract',
          booking_date: '2026-10-10T05:00:00+00:00',
          interested_plot_id: 'plot-yorio-42',
          interested_plot_name: '42',
          notes: 'รอทำสัญญาเช่า'
        },
        {
          id: 'lead-rent-prior-active',
          customer_name: 'คุณนภา ผู้เช่าเก่า',
          project_name: 'ไอลิน6',
          status: 'Rented',
          deal_type: 'rent',
          rental_status: 'Active',
          rental_start_date: '2026-07-01',
          contract_date: '2026-07-01',
          interested_plot_id: 'plot-ailin6-44',
          interested_plot_name: '44',
          notes: 'เริ่มเช่า ก.ค. 69'
        }
      ];
    }
    return [];
  })
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn((table: string) => ({
      select: vi.fn(() => ({
        in: vi.fn(() => Promise.resolve({ data: [], error: null })),
        order: vi.fn(() => Promise.resolve({
          data: table === 'projects' ? [{ id: 'p1', name: 'ไอลิน6', is_closed: false }, { id: 'p2', name: 'โยริว', is_closed: false }, { id: 'p3', name: 'ไอลิน 4', is_closed: false }] : [],
          error: null
        })),
        then: vi.fn((resolve: (val: any) => void) => {
          if (table === 'projects') {
            resolve({ data: [{ id: 'p1', name: 'ไอลิน6', is_closed: false }, { id: 'p2', name: 'โยริว', is_closed: false }, { id: 'p3', name: 'ไอลิน 4', is_closed: false }], error: null });
          } else if (table === 'rental_contracts') {
            resolve({
              data: [
                {
                  id: 'rc-yorio-35',
                  plot_id: 'plot-yorio-35',
                  plot_name: '35',
                  project_name: 'โยริว',
                  status: 'Active',
                  lease_start_date: '2026-10-01',
                  tenant_name: 'บจก.อาร์ติแฟคท์'
                },
                {
                  id: 'rc-ailin-44',
                  plot_id: 'plot-ailin6-44',
                  plot_name: '44',
                  project_name: 'ไอลิน6',
                  status: 'Active',
                  lease_start_date: '2026-07-01',
                  tenant_name: 'คุณนภา ผู้เช่าเก่า'
                }
              ],
              error: null
            });
          } else {
            resolve({ data: [], error: null });
          }
        })
      }))
    })),
    rpc: vi.fn(async () => ({
      data: null,
      error: { message: 'CRM_PROJECT_SALES_SETUP_REQUIRED' }
    }))
  }
}));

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
  LabelList: () => null
}));

describe('SalesDashboard Card 3 Pipeline - Sales vs Rental Separation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Fixture data uses October 2026 dates (2026-10-28 waiting transfer, 2026-10-01 lease start)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T05:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('correctly separates monthly sales transfers from rental contracts and pending bookings', async () => {
    render(<SalesDashboardExcelStyle isActive={true} />);

    fireEvent.click(await screen.findByRole('button', { name: 'มุมมองละเอียด' }));

    await waitFor(() => {
      expect(screen.getByText(/ภาพรวมการโอน & สัญญาเดือนนี้/)).toBeInTheDocument();
    });

    // 1. Sales Side: No sales transferred this month (โอนแล้ว: 0), 1 sale waiting (รอโอน: 1)
    expect(screen.getByText(/🏡 ฝั่งขายบ้าน \(กรรมสิทธิ์\)/)).toBeInTheDocument();
    
    // Look for transfer status badges
    await waitFor(() => {
      expect(screen.getByText(/โอนแล้ว \(0\)/)).toBeInTheDocument();
      expect(screen.getByText(/รอโอน \(1\)/)).toBeInTheDocument();
      expect(screen.getByText(/• ไอลิน6-10/)).toBeInTheDocument();
      // Plots scheduled for November (ไอลิน 4-63) or unscheduled (ไอลิน6-42) must NOT appear in October's waiting list
      expect(screen.queryByText(/• ไอลิน 4-63/)).toBeNull();
      expect(screen.queryByText(/• ไอลิน6-42/)).toBeNull();
    });

    // 2. Rental Side: 1 contract signed this month (โยริว-35), 1 pending booking (โยริว-42)
    // Prior active lease (ไอลิน6-44 from July) should NOT appear in ทำสัญญาเดือนนี้ or จองเช่า
    expect(screen.getByText(/🔑 ฝั่งบ้านเช่า \(Ailin Rental\)/)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/ทำสัญญา \(1\)/)).toBeInTheDocument();
      expect(screen.getByText(/จองเช่า \(1\)/)).toBeInTheDocument();
      expect(screen.getByText(/• โยริว-35/)).toBeInTheDocument();
      expect(screen.getByText(/• โยริว-42/)).toBeInTheDocument();
      // Prior active lease from July 2026 must not be listed in current month's contract list or pending list
      expect(screen.queryByText(/• ไอลิน6-44/)).toBeNull();
    });
  });

  it('displays YTD house status summary (โอน+รอโอน, เช่าทำสัญญาแล้ว A/B/C, จองเช่า A/B/C, บ้านว่าง) and opens drilldown modal on click', async () => {
    render(<SalesDashboardExcelStyle isActive={true} />);

    fireEvent.click(await screen.findByRole('button', { name: 'มุมมองละเอียด' }));

    let ytdSection!: HTMLElement;
    await waitFor(() => {
      const heading = screen.getByText(/สรุปสถานะบ้าน \(คลิกดูรายแปลง\)/);
      ytdSection = heading.parentElement as HTMLElement;
      expect(ytdSection).toBeInTheDocument();
    });

    const ytdScope = within(ytdSection);

    // 0. Top total button "บ้านทั้งหมด ปี 2026" (6 = 6 มีลูกค้า + 0 ไม่มีลูกค้า) & "บ้านที่มีลูกค้า" (6)
    const allHousesBtn = ytdScope.getByRole('button', { name: /🏘️ บ้านทั้งหมด ปี 2026/i });
    expect(allHousesBtn.textContent).toContain('6');
    fireEvent.click(allHousesBtn);
    await waitFor(() => {
      const heading = screen.getByText('บ้านทั้งหมด ปี 2026');
      const modal = within(heading.closest('.rounded-3xl') as HTMLElement);
      expect(modal.getByText('คุณสมชาย ใจดี')).toBeInTheDocument();
      expect(modal.getByText('บจก.อาร์ติแฟคท์')).toBeInTheDocument();
      expect(modal.getByText('คุณวิชัย ลูกค้าเช่า')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));

    const customerOccupiedBtn = ytdScope.getByRole('button', { name: /👥 บ้านที่มีลูกค้า/i });
    expect(customerOccupiedBtn.textContent).toContain('6');
    fireEvent.click(customerOccupiedBtn);
    await waitFor(() => {
      const heading = screen.getByText('บ้านที่มีลูกค้า ปี 2026');
      const modal = within(heading.closest('.rounded-3xl') as HTMLElement);
      expect(modal.getByText('คุณสมชาย ใจดี')).toBeInTheDocument();
      expect(modal.getByText('คุณนภา ผู้เช่าเก่า')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));

    // 1. Click "โอนสำเร็จ + รอโอน" -> shows the 3 waiting purchase plots
    const salesCommittedBtn = ytdScope.getByRole('button', { name: /โอนสำเร็จ \+ รอโอน/i });
    expect(salesCommittedBtn.textContent).toContain('3');
    fireEvent.click(salesCommittedBtn);

    await waitFor(() => {
      const heading = screen.getByText(/บ้านโอนสำเร็จ \+ รอโอน ปี 2026/);
      const modal = within(heading.closest('.rounded-3xl') as HTMLElement);
      expect(modal.getByText('คุณสมชาย ใจดี')).toBeInTheDocument();
      expect(modal.getByText('คุณเทพวรรณ ขยันทำ')).toBeInTheDocument();
      expect(modal.getByText('คุณมธุริยา เชื้อนุ่น')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));

    // 2. Click "เช่าทำสัญญาแล้ว" -> shows both active rental contracts (โยริว-35 & ไอลิน6-44)
    const rentContractedBtn = ytdScope.getByRole('button', { name: /🔑 เช่าทำสัญญาแล้ว/i });
    expect(rentContractedBtn.textContent).toContain('2');
    fireEvent.click(rentContractedBtn);

    await waitFor(() => {
      const heading = screen.getByText('บ้านเช่าทำสัญญาแล้ว (Active)');
      const modal = within(heading.closest('.rounded-3xl') as HTMLElement);
      expect(modal.getByText('บจก.อาร์ติแฟคท์')).toBeInTheDocument();
      expect(modal.getByText('คุณนภา ผู้เช่าเก่า')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));

    // 3. Click "จองเช่า (รอทำสัญญา)" -> shows pending rental booking (โยริว-42)
    const rentPendingBtn = ytdScope.getByRole('button', { name: /📝 จองเช่า \(รอทำสัญญา\)/i });
    expect(rentPendingBtn.textContent).toContain('1');
    fireEvent.click(rentPendingBtn);

    await waitFor(() => {
      const heading = screen.getByText('จองเช่า (รอทำสัญญา)');
      const modal = within(heading.closest('.rounded-3xl') as HTMLElement);
      expect(modal.getByText('คุณวิชัย ลูกค้าเช่า')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));

    // 4. Verify 3 program buttons (แบบ A / แบบ B / แบบ C) and บ้านว่างพร้อมขาย/เช่า button exist
    expect(ytdScope.getAllByText('แบบ A').length).toBe(2);
    expect(ytdScope.getAllByText('แบบ B').length).toBe(2);
    expect(ytdScope.getAllByText('แบบ C').length).toBe(2);
    const vacantBtn = ytdScope.getByRole('button', { name: /บ้านว่างพร้อมขาย\/เช่า/i });
    expect(vacantBtn.textContent).toContain('0');
  }, 15000);

  it('opens monthly booking (buy/rent), transfer, cancellation, and monthly house status drilldown modals from Card 2', async () => {
    render(<SalesDashboardExcelStyle isActive={true} />);

    fireEvent.click(await screen.findByRole('button', { name: 'มุมมองละเอียด' }));

    await waitFor(() => {
      expect(screen.getByTitle('คลิกเพื่อดูรายชื่อลูกค้าจองประจำเดือนนี้')).toBeInTheDocument();
    });

    const monthlyBookTrigger = screen.getByTitle('คลิกเพื่อดูรายชื่อลูกค้าจองประจำเดือนนี้');
    expect(monthlyBookTrigger.textContent).toContain('3'); // Oct bookings: สมชาย, เทพวรรณ (buy), วิชัย (rent)
    fireEvent.click(monthlyBookTrigger);

    await waitFor(() => {
      const heading = screen.getByText(/รายชื่อลูกค้าจอง ประจำเดือน 10\/2026/);
      const modal = within(heading.closest('.rounded-3xl') as HTMLElement);
      expect(modal.getByText('คุณสมชาย ใจดี')).toBeInTheDocument();
      expect(modal.getByText('คุณเทพวรรณ ขยันทำ')).toBeInTheDocument();
      expect(modal.getByText('คุณวิชัย ลูกค้าเช่า')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));

    const monthlyRentBookTrigger = screen.getByTitle('คลิกเพื่อดูรายชื่อลูกค้าจองเช่าประจำเดือนนี้');
    expect(monthlyRentBookTrigger.textContent).toContain('1');
    fireEvent.click(monthlyRentBookTrigger);

    await waitFor(() => {
      const heading = screen.getByText(/รายชื่อลูกค้าจองเช่า \(Rental\) ประจำเดือน 10\/2026/);
      const modal = within(heading.closest('.rounded-3xl') as HTMLElement);
      expect(modal.getByText('คุณวิชัย ลูกค้าเช่า')).toBeInTheDocument();
      expect(modal.queryByText('คุณสมชาย ใจดี')).toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));

    expect(screen.getByTitle('คลิกเพื่อดูรายชื่อบ้านโอนประจำเดือนนี้')).toBeInTheDocument();
    expect(screen.getByTitle('คลิกเพื่อดูรายชื่อลูกค้ายกเลิกประจำเดือนนี้')).toBeInTheDocument();

    // Monthly house status summary (โอนสำเร็จ + รอโอน, เช่าทำสัญญาแล้ว A/B/C, จองเช่า A/B/C)
    const monthlyStatusSection = screen.getByText(/สรุปสถานะบ้านประจำเดือน \(คลิกดูรายแปลง\)/).parentElement as HTMLElement;
    const mScope = within(monthlyStatusSection);

    const monthSalesBtn = mScope.getByTitle('คลิกดูรายแปลงโอนสำเร็จและรอโอนประจำเดือนนี้');
    expect(monthSalesBtn.textContent).toContain('1'); // Oct expected transfer: ไอลิน6-10 (คุณสมชาย ใจดี)
    fireEvent.click(monthSalesBtn);
    await waitFor(() => {
      const heading = screen.getByText(/บ้านโอนสำเร็จ \+ รอโอน ประจำเดือน 10\/2026/);
      const modal = within(heading.closest('.rounded-3xl') as HTMLElement);
      expect(modal.getByText('คุณสมชาย ใจดี')).toBeInTheDocument();
      expect(modal.queryByText('คุณเทพวรรณ ขยันทำ')).toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));

    const monthRentContractBtn = mScope.getByTitle('คลิกดูรายแปลงเช่าทำสัญญาแล้วประจำเดือนนี้');
    expect(monthRentContractBtn.textContent).toContain('1'); // Oct contract: โยริว-35 (บจก.อาร์ติแฟคท์)
    fireEvent.click(monthRentContractBtn);
    await waitFor(() => {
      const heading = screen.getByText(/เช่าทำสัญญาแล้ว ประจำเดือน 10\/2026/);
      const modal = within(heading.closest('.rounded-3xl') as HTMLElement);
      expect(modal.getByText('บจก.อาร์ติแฟคท์')).toBeInTheDocument();
      expect(modal.queryByText('คุณนภา ผู้เช่าเก่า')).toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));

    const monthRentPendingBtn = mScope.getByTitle('คลิกดูรายแปลงจองเช่า (รอทำสัญญา) ประจำเดือนนี้');
    expect(monthRentPendingBtn.textContent).toContain('1'); // Oct pending rent: โยริว-42 (คุณวิชัย)
    expect(mScope.getAllByText('แบบ A').length).toBe(2);
    expect(mScope.getAllByText('แบบ B').length).toBe(2);
    expect(mScope.getAllByText('แบบ C').length).toBe(2);
  }, 15000);

  it('includes rental plots matching TransferTrackingMatrixView for the selected month inside WaitingForTransferDetails', async () => {
    render(<SalesDashboardExcelStyle isActive={true} />);

    let waitingSection!: HTMLElement;
    await waitFor(() => {
      const heading = screen.getByText('รายละเอียดบ้านที่รอโอน (Waiting for Transfer)');
      waitingSection = heading.closest('.mt-8.mb-6') as HTMLElement;
      expect(waitingSection).toBeInTheDocument();
    });

    const wScope = within(waitingSection);

    // Selected month = October 2026:
    // - Sales (1): ไอลิน6-10 (expected_transfer_date = 2026-10-28)
    // - Rental matching TransferTrackingMatrixView (1): โยริว-35 (lease_start_date = 2026-10-01)
    // - Excluded rentals: ไอลิน6-44 (lease_start_date = 2026-07-01, other month) and โยริว-42 (no lease/expected date)
    expect(wScope.getByRole('button', { name: /📌 ทั้งหมด \(2\)/ })).toBeInTheDocument();
    expect(wScope.getByRole('button', { name: /🔑 บ้านรอโอนขาย \(1\)/ })).toBeInTheDocument();
    expect(wScope.getByRole('button', { name: /🏷️ บ้านเช่า \(1\)/ })).toBeInTheDocument();

    // Both the sales plot and the October rental plot are visible under ทั้งหมด
    expect(wScope.getByText(/โครงการ ไอลิน6 - แปลง 10/)).toBeInTheDocument();
    expect(wScope.getByText(/โครงการ โยริว - แปลง 35/)).toBeInTheDocument();
    expect(wScope.getAllByText(/บจก\.อาร์ติแฟคท์/).length).toBeGreaterThanOrEqual(1);
    expect(wScope.getByText(/1 ต\.ค\. 2569/)).toBeInTheDocument();
    expect(wScope.queryByText(/โครงการ ไอลิน6 - แปลง 44/)).toBeNull();
    expect(wScope.queryByText(/โครงการ โยริว - แปลง 42/)).toBeNull();

    // Switch to 🏷️ บ้านเช่า tab -> shows only โยริว-35
    fireEvent.click(wScope.getByRole('button', { name: /🏷️ บ้านเช่า \(1\)/ }));
    expect(wScope.getByText(/โครงการ โยริว - แปลง 35/)).toBeInTheDocument();
    expect(wScope.queryByText(/โครงการ ไอลิน6 - แปลง 10/)).toBeNull();
  }, 15000);
});
