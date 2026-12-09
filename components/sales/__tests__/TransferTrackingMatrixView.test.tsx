import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import TransferTrackingMatrixView from '../TransferTrackingMatrixView';

function getCurrentBangkokYM() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = Number(parts.find(p => p.type === 'year')?.value) || new Date().getFullYear();
  const month = Number(parts.find(p => p.type === 'month')?.value) || (new Date().getMonth() + 1);
  return { year, month, ym: `${year}-${String(month).padStart(2, '0')}` };
}

// Mock Supabase
vi.mock('@/lib/supabase', () => {
  const chain: any = {
    order: vi.fn().mockImplementation(() => chain),
    range: vi.fn().mockImplementation(() => Promise.resolve({ data: [{ name: 'ไอลิน สันทราย', is_closed: false }, { name: 'ไอลิน 4', is_closed: false }] })),
    eq: vi.fn().mockImplementation(() => chain),
    in: vi.fn().mockImplementation(() => Promise.resolve({ data: [] })),
    then: (resolve: any) => Promise.resolve({ data: [{ name: 'ไอลิน สันทราย', is_closed: false }, { name: 'ไอลิน 4', is_closed: false }] }).then(resolve)
  };
  return {
    supabase: {
      from: vi.fn(() => ({
        select: vi.fn(() => chain)
      }))
    }
  };
});

describe('TransferTrackingMatrixView Component', () => {
  it('renders the header and month selectors defaulting to current month without unscheduled checkbox', () => {
    const { year, month } = getCurrentBangkokYM();
    render(<TransferTrackingMatrixView />);
    
    expect(screen.getByText(/ตารางติดตามบ้านรอโอน/i)).toBeDefined();
    expect(screen.getByText(/^เดือน:$/)).toBeDefined();
    expect(screen.getByText(/^ถึงเดือน:$/)).toBeDefined();
    expect(screen.getByText(/Export Excel/i)).toBeDefined();
    expect(screen.getAllByText(/ดูทุกเดือน/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/รวมแปลงรอโอนยังไม่ระบุวัน/i)).toBeNull();
    expect(screen.getByText('ลำดับ')).toBeDefined();
    expect(screen.getByText(/แปลง \(Plot & Picture\)/i)).toBeDefined();

    const selects = screen.getAllByRole('combobox') as HTMLSelectElement[];
    expect(selects[0].value).toBe(String(month));
    expect(selects[1].value).toBe(String(year));
    expect(selects[2].value).toBe(String(month));
    expect(selects[3].value).toBe(String(year));
  });

  it('renders quick status tabs including waiting and rental', () => {
    render(<TransferTrackingMatrixView />);
    expect(screen.getAllByText(/รอโอนกรรมสิทธิ์/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/บ้านเช่า/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/โอนสำเร็จแล้ว/i).length).toBeGreaterThanOrEqual(1);
  });

  it('renders project dropdown with projects passed via props and includes ลำดับ column', async () => {
    const sampleProjects = [
      { name: 'ไอลิน 3', is_closed: false },
      { name: 'ไอลิน 4', is_closed: false },
      { name: 'โครงการปิดแล้ว', is_closed: true }
    ];
    render(<TransferTrackingMatrixView projects={sampleProjects} />);

    expect(screen.getByText('ทุกโครงการ (All Projects)')).toBeDefined();
    expect(screen.getByText('ไอลิน 3')).toBeDefined();
    expect(screen.getByText('ไอลิน 4')).toBeDefined();
    expect(screen.queryByText('โครงการปิดแล้ว')).toBeNull();
    expect(screen.getByText('ลำดับ')).toBeDefined();
  });

  it('correctly qualifies and displays transferred plots and excludes waiting plots without expected transfer date', async () => {
    const { supabase } = await import('@/lib/supabase');
    const mockSupabase = supabase as any;
    const { ym } = getCurrentBangkokYM();

    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'projects') {
        return {
          select: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [{ name: 'ไอลิน 6', is_closed: false }] })
          })
        };
      }
      if (table === 'plots') {
        const plotData = [
          {
            id: 'plot-1',
            plot_name: '17',
            project_name: 'ไอลิน 6',
            sale_status: 'transferred',
            has_customer: true,
            highlight_note: 'ลูกค้า: คุณ OLE (โอนแล้ว)',
            created_at: '2026-05-13T08:00:00Z',
            house_types: { type_name: 'บ้านเดี่ยว', is_infrastructure: false }
          },
          {
            id: 'plot-2',
            plot_name: '18',
            project_name: 'ไอลิน 6',
            sale_status: 'sold',
            has_customer: true,
            highlight_note: 'ลูกค้า: คุณสมชาย (รอโอน)',
            created_at: '2026-05-13T08:00:00Z',
            house_types: { type_name: 'บ้านเดี่ยว', is_infrastructure: false }
          },
          {
            id: 'plot-3',
            plot_name: '19',
            project_name: 'ไอลิน 6',
            sale_status: 'sold',
            has_customer: true,
            highlight_note: 'ลูกค้า: คุณสมหญิง (รอโอน)',
            created_at: '2026-05-13T08:00:00Z',
            house_types: { type_name: 'บ้านเดี่ยว', is_infrastructure: false }
          },
          {
            id: 'plot-4',
            plot_name: '20',
            project_name: 'ไอลิน 6',
            sale_status: 'transferred',
            has_customer: true,
            highlight_note: 'ลูกค้า: คุณเอก (โอนแล้ว)',
            created_at: '2026-05-13T08:00:00Z',
            house_types: { type_name: 'บ้านเดี่ยว', is_infrastructure: false }
          }
        ];
        const chain: any = {
          then: (resolve: any) => Promise.resolve({ data: plotData }).then(resolve),
          eq: vi.fn().mockResolvedValue({ data: plotData }),
          in: vi.fn().mockResolvedValue({ data: plotData }),
          order: vi.fn().mockResolvedValue({ data: plotData })
        };
        return {
          select: vi.fn().mockReturnValue(chain)
        };
      }
      if (table === 'sales') {
        const salesRows = [
          {
            plot_id: 'plot-1',
            expected_transfer_date: `${ym}-15`,
            transferred_at: `${ym}-15T10:00:00Z`,
            contract_status: 'Transferred',
            crm_stage: 'transferred'
          },
          {
            plot_id: 'plot-2',
            expected_transfer_date: null,
            transferred_at: null,
            contract_status: 'Contracted',
            crm_stage: 'transfer_pending'
          },
          {
            plot_id: 'plot-3',
            expected_transfer_date: `${ym}-20`,
            transferred_at: null,
            contract_status: 'Contracted',
            crm_stage: 'transfer_pending'
          },
          {
            plot_id: 'plot-4',
            expected_transfer_date: null,
            transferred_at: `${ym}-22T10:00:00Z`,
            contract_status: 'Transferred',
            crm_stage: 'transferred'
          }
        ];
        const chain: any = {
          then: (resolve: any) => Promise.resolve({ data: salesRows }).then(resolve),
          order: vi.fn().mockReturnThis(),
          range: vi.fn().mockResolvedValue({ data: salesRows }),
        };
        return {
          select: vi.fn().mockReturnValue(chain)
        };
      }
      return {
        select: vi.fn(() => {
          const emptyChain: any = {
            then: (resolve: any) => Promise.resolve({ data: [] }).then(resolve),
            order: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockReturnThis(),
            range: vi.fn().mockResolvedValue({ data: [] }),
          };
          return emptyChain;
        })
      };
    });

    render(<TransferTrackingMatrixView initialProjectName="ไอลิน 6" />);

    // Wait for the transferred plot (17) and scheduled waiting plot (19) to render
    expect(await screen.findByText('17')).toBeDefined();
    expect(await screen.findByText('19')).toBeDefined();
    // Unscheduled waiting plot (18) and unscheduled transferred plot (20) must NOT be displayed
    expect(screen.queryByText('18')).toBeNull();
    expect(screen.queryByText('20')).toBeNull();

    // Verify "โอนแล้ว" badge appears
    const transferredBadges = await screen.findAllByText('โอนแล้ว');
    expect(transferredBadges.length).toBeGreaterThanOrEqual(1);

    // Verify tab counters
    expect(screen.getByText(/โอนสำเร็จแล้ว \(1\)/i)).toBeDefined();
    expect(screen.getByText(/รอโอนกรรมสิทธิ์ \(1\)/i)).toBeDefined();

    // Even when toggling "ดูทุกเดือน (All)", unscheduled plots (18, 20) must stay excluded
    const allMonthsCheckbox = screen.getByRole('checkbox');
    fireEvent.click(allMonthsCheckbox);
    expect(screen.queryByText('18')).toBeNull();
    expect(screen.queryByText('20')).toBeNull();
    expect(screen.getByText('17')).toBeDefined();
    expect(screen.getByText('19')).toBeDefined();
  });

  it('displays rental plots using lease_start_date with ทำสัญญาแล้ว / รอทำสัญญา badges and keeps them separate from transferred count', async () => {
    const { supabase } = await import('@/lib/supabase');
    const mockSupabase = supabase as any;
    const { year, month, ym } = getCurrentBangkokYM();
    const expectedDMY = `01/${String(month).padStart(2, '0')}/${year}`;

    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'projects') {
        return {
          select: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [{ name: 'ไอยริว', is_closed: false }] })
          })
        };
      }
      if (table === 'plots') {
        const plotData = [
          {
            id: 'plot-rent-1',
            plot_name: '42',
            project_name: 'ไอยริว',
            sale_status: 'Rented',
            has_customer: true,
            current_tenant_name: 'นายภาคภูมิญา อุ่นเรือน',
            lease_start_date: `${ym}-01`,
            highlight_note: 'เช่า: นายภาคภูมิญา อุ่นเรือน',
            created_at: '2026-05-13T08:00:00Z',
            house_types: { type_name: 'โมจิ', is_infrastructure: false }
          },
          {
            id: 'plot-rent-2',
            plot_name: '43',
            project_name: 'ไอยริว',
            sale_status: 'available',
            has_customer: true,
            highlight_note: 'จองเช่า: (คุณทดสอบ) คาดโอน ' + `${ym}-01`,
            created_at: '2026-05-13T08:00:00Z',
            house_types: { type_name: 'โมจิ', is_infrastructure: false }
          }
        ];
        const chain: any = {
          then: (resolve: any) => Promise.resolve({ data: plotData }).then(resolve),
          eq: vi.fn().mockResolvedValue({ data: plotData }),
          in: vi.fn().mockResolvedValue({ data: plotData }),
          order: vi.fn().mockResolvedValue({ data: plotData })
        };
        return { select: vi.fn().mockReturnValue(chain) };
      }
      if (table === 'rental_contracts') {
        const rcRows = [
          {
            id: 'rc-1',
            plot_id: 'plot-rent-1',
            plot_name: '42',
            project_name: 'ไอยริว',
            tenant_name: 'นายภาคภูมิญา อุ่นเรือน',
            status: 'Active',
            lease_start_date: `${ym}-01`,
            created_at: `${ym}-01T08:00:00Z`
          }
        ];
        return {
          select: vi.fn().mockReturnValue({
            in: vi.fn().mockResolvedValue({ data: rcRows })
          })
        };
      }
      return {
        select: vi.fn(() => {
          const emptyChain: any = {
            then: (resolve: any) => Promise.resolve({ data: [] }).then(resolve),
            order: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockReturnThis(),
            range: vi.fn().mockResolvedValue({ data: [] }),
          };
          return emptyChain;
        })
      };
    });

    render(<TransferTrackingMatrixView initialProjectName="ไอยริว" />);

    expect(await screen.findByText('42')).toBeDefined();
    expect(await screen.findByText('43')).toBeDefined();
    expect(screen.getByText('ทำสัญญาแล้ว')).toBeDefined();
    expect(screen.getByText(`ทำสัญญาแล้ว (${expectedDMY})`)).toBeDefined();
    expect(screen.getByText('รอทำสัญญา')).toBeDefined();
    expect(screen.getByText(`คาดเริ่มเช่า: ${expectedDMY}`)).toBeDefined();

    // Contracted rental shows lease_start_date in วันที่รับมอบ; pending rental stays '-'
    const row42 = screen.getByText('42').closest('tr')!;
    const row43 = screen.getByText('43').closest('tr')!;
    const row42Cells = Array.from(row42.querySelectorAll('td')).map(td => td.textContent?.trim());
    const row43Cells = Array.from(row43.querySelectorAll('td')).map(td => td.textContent?.trim());
    expect(row42Cells[8]).toBe(expectedDMY);
    expect(row43Cells[8]).toBe('-');

    // Rental plots must be counted under บ้านเช่า (2) and NOT under โอนสำเร็จแล้ว (0) or รอโอนกรรมสิทธิ์ (0)
    expect(screen.getByText(/บ้านเช่า \(2\)/i)).toBeDefined();
    expect(screen.getByText(/โอนสำเร็จแล้ว \(0\)/i)).toBeDefined();
    expect(screen.getByText(/รอโอนกรรมสิทธิ์ \(0\)/i)).toBeDefined();

    // Clicking the read-only โอน / สัญญา badge must NOT change status
    const signedBadge = screen.getByText('ทำสัญญาแล้ว');
    fireEvent.click(signedBadge.closest('td')!);
    expect(screen.getByText('ทำสัญญาแล้ว')).toBeDefined();
  });

  it('excludes cancelled sales, cancelled leads, stale highlight_note, and out-of-sync sales whose linked lead is Cancelled (e.g. แปลง 52 ไอลิน 4), while keeping re-booked plots', async () => {
    const { supabase } = await import('@/lib/supabase');
    const mockSupabase = supabase as any;
    const { ym } = getCurrentBangkokYM();

    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'projects') {
        return {
          select: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [{ name: 'ไอลิน 4', is_closed: false }] })
          })
        };
      }
      if (table === 'plots') {
        const plotData = [
          // Plot 52: Cancelled sale + cancelled lead + stale has_customer/highlight_note
          {
            id: 'ไอลิน 4-52',
            plot_name: '52',
            project_name: 'ไอลิน 4',
            sale_status: 'Booked',
            has_customer: true,
            highlight_note: `ลูกค้า: คุณเก่า คาดโอน ${ym}-15`,
            house_types: { type_name: 'บ้านเดี่ยว', is_infrastructure: false }
          },
          // Plot 53: Out-of-sync sale (still Reserved) whose linked lead is Cancelled
          {
            id: 'ไอลิน 4-53',
            plot_name: '53',
            project_name: 'ไอลิน 4',
            sale_status: 'ready_for_sale',
            has_customer: true,
            highlight_note: 'จอง: คุณยกเลิกฝั่งลีด',
            house_types: { type_name: 'บ้านเดี่ยว', is_infrastructure: false }
          },
          // Plot 54: Cancelled sale + new Visit-only lead (not booked yet) + stale note
          {
            id: 'ไอลิน 4-54',
            plot_name: '54',
            project_name: 'ไอลิน 4',
            sale_status: 'ready_for_sale',
            has_customer: false,
            highlight_note: `จอง: คุณเก่า2 คาดโอน ${ym}-18`,
            house_types: { type_name: 'บ้านเดี่ยว', is_infrastructure: false }
          },
          // Plot 55: Cancelled first customer, then re-booked by active new customer B
          {
            id: 'ไอลิน 4-55',
            plot_name: '55',
            project_name: 'ไอลิน 4',
            sale_status: 'ready_for_sale',
            has_customer: true,
            highlight_note: 'จอง: คุณใหม่',
            house_types: { type_name: 'บ้านเดี่ยว', is_infrastructure: false }
          }
        ];
        const chain: any = {
          then: (resolve: any) => Promise.resolve({ data: plotData }).then(resolve),
          eq: vi.fn().mockResolvedValue({ data: plotData }),
          in: vi.fn().mockResolvedValue({ data: plotData }),
          order: vi.fn().mockResolvedValue({ data: plotData })
        };
        return { select: vi.fn().mockReturnValue(chain) };
      }
      if (table === 'sales') {
        const salesRows = [
          {
            id: 'sale-52',
            lead_id: 'lead-52',
            plot_id: 'ไอลิน 4-52',
            project_name: 'ไอลิน 4',
            expected_transfer_date: `${ym}-15`,
            contract_status: 'Cancelled',
            crm_stage: 'cancelled',
            cancelled_at: `${ym}-02T08:00:00Z`
          },
          {
            id: 'sale-53',
            lead_id: 'lead-53',
            plot_id: 'ไอลิน 4-53',
            project_name: 'ไอลิน 4',
            expected_transfer_date: `${ym}-16`,
            contract_status: 'Reserved',
            crm_stage: 'booked'
          },
          {
            id: 'sale-54',
            lead_id: 'lead-54-old',
            plot_id: 'ไอลิน 4-54',
            project_name: 'ไอลิน 4',
            expected_transfer_date: `${ym}-18`,
            contract_status: 'cancelled',
            crm_stage: 'cancelled'
          },
          {
            id: 'sale-55-old',
            lead_id: 'lead-55-old',
            plot_id: 'ไอลิน 4-55',
            project_name: 'ไอลิน 4',
            expected_transfer_date: `${ym}-10`,
            contract_status: 'Cancelled',
            crm_stage: 'cancelled'
          },
          {
            id: 'sale-55-new',
            lead_id: 'lead-55-new',
            plot_id: 'ไอลิน 4-55',
            project_name: 'ไอลิน 4',
            expected_transfer_date: `${ym}-25`,
            contract_status: 'Contracted',
            crm_stage: 'transfer_pending'
          }
        ];
        const chain: any = {
          then: (resolve: any) => Promise.resolve({ data: salesRows }).then(resolve),
          order: vi.fn().mockReturnThis(),
          range: vi.fn().mockResolvedValue({ data: salesRows }),
        };
        return { select: vi.fn().mockReturnValue(chain) };
      }
      if (table === 'leads') {
        const leadRows = [
          {
            id: 'lead-52',
            customer_name: 'คุณเก่า',
            project_name: 'ไอลิน 4',
            interested_plot_id: 'ไอลิน 4-52',
            interested_plot_name: '52',
            status: 'Cancelled',
            expected_transfer_date: `${ym}-15`
          },
          {
            id: 'lead-53',
            customer_name: 'คุณยกเลิกฝั่งลีด',
            project_name: 'ไอลิน 4',
            interested_plot_id: 'ไอลิน 4-53',
            interested_plot_name: '53',
            status: 'Cancelled',
            expected_transfer_date: `${ym}-16`
          },
          {
            id: 'lead-54-old',
            customer_name: 'คุณเก่า2',
            project_name: 'ไอลิน 4',
            interested_plot_id: 'ไอลิน 4-54',
            interested_plot_name: '54',
            status: 'Cancelled'
          },
          {
            id: 'lead-54-visit',
            customer_name: 'คุณเยี่ยมชม',
            project_name: 'ไอลิน 4',
            interested_plot_id: 'ไอลิน 4-54',
            interested_plot_name: '54',
            status: 'Visit'
          },
          {
            id: 'lead-55-old',
            customer_name: 'คุณเก่า55',
            project_name: 'ไอลิน 4',
            interested_plot_id: 'ไอลิน 4-55',
            interested_plot_name: '55',
            status: 'Cancelled'
          },
          {
            id: 'lead-55-new',
            customer_name: 'คุณใหม่',
            project_name: 'ไอลิน 4',
            interested_plot_id: 'ไอลิน 4-55',
            interested_plot_name: '55',
            status: 'Contracted',
            booking_date: `${ym}-01`,
            expected_transfer_date: `${ym}-25`
          }
        ];
        const chain: any = {
          then: (resolve: any) => Promise.resolve({ data: leadRows }).then(resolve),
          order: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          range: vi.fn().mockResolvedValue({ data: leadRows }),
        };
        return { select: vi.fn().mockReturnValue(chain) };
      }
      return {
        select: vi.fn(() => {
          const emptyChain: any = {
            then: (resolve: any) => Promise.resolve({ data: [] }).then(resolve),
            order: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockReturnThis(),
            range: vi.fn().mockResolvedValue({ data: [] }),
          };
          return emptyChain;
        })
      };
    });

    render(<TransferTrackingMatrixView initialProjectName="ไอลิน 4" />);

    // Re-booked plot 55 MUST appear with new customer
    expect(await screen.findByText('55')).toBeDefined();
    expect(screen.getByText(/คุณใหม่/)).toBeDefined();

    // Cancelled plots 52, 53, 54 MUST NOT appear
    expect(screen.queryByText('52')).toBeNull();
    expect(screen.queryByText('53')).toBeNull();
    expect(screen.queryByText('54')).toBeNull();
    expect(screen.queryByText(/คุณเก่า/)).toBeNull();
    expect(screen.queryByText(/คุณยกเลิกฝั่งลีด/)).toBeNull();
    expect(screen.queryByText(/คุณเยี่ยมชม/)).toBeNull();
    expect(screen.getByText(/รอโอนกรรมสิทธิ์ \(1\)/i)).toBeDefined();
  });

  it('treats Handover lead/sale deals as transferred (โอนแล้ว) instead of รอโอน and displays actual transfer + handover dates', async () => {
    const { supabase } = await import('@/lib/supabase');
    const { ym } = getCurrentBangkokYM();
    const currentMonthDate = `${ym}-13`;
    const currentMonthHandover = `${ym}-25`;

    const plotRows = [
      {
        id: 'YR-39',
        plot_name: '39',
        project_name: 'โยริว',
        sale_status: 'reserved',
        has_customer: true,
        progress: 100,
        is_completed: true,
        handover_status: 'completed',
        handover_completed_at: `${currentMonthHandover}T05:00:00.000Z`,
        highlight_note: 'จอง: กาญจนาวดี หงษ์ทอง',
        house_types: { type_name: 'โมริ', is_infrastructure: false },
      },
    ];

    const saleRows = [
      {
        id: 'sale-yr-39',
        plot_id: 'YR-39',
        lead_id: 'lead-yr-39',
        contract_status: 'Contracted',
        crm_stage: 'handover',
        transferred_at: `${currentMonthDate}T05:00:00.000Z`,
        crm_handover_at: `${currentMonthHandover}T05:00:00.000Z`,
        expected_transfer_date: currentMonthDate,
        plots: { id: 'YR-39', plot_name: '39', project_name: 'โยริว' },
      },
    ];

    const leadRows = [
      {
        id: 'lead-yr-39',
        customer_name: 'กาญจนาวดี หงษ์ทอง',
        project_name: 'โยริว',
        interested_plot_id: 'YR-39',
        interested_plot_name: '39',
        status: 'Handover',
        crm_status: 'Handover — ส่งมอบบ้านแล้ว',
        transferred_date: `${currentMonthDate}T05:00:00.000Z`,
      },
    ];

    vi.mocked(supabase.from).mockImplementation((table: string): any => {
      if (table === 'projects') {
        return {
          select: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [{ name: 'โยริว', is_closed: false }] }),
            then: (resolve: any) => Promise.resolve({ data: [{ name: 'โยริว', is_closed: false }] }).then(resolve),
          }),
        };
      }
      if (table === 'plots') {
        const chain: any = {
          then: (resolve: any) => Promise.resolve({ data: plotRows }).then(resolve),
          eq: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
        };
        return { select: vi.fn().mockReturnValue(chain) };
      }
      if (table === 'sales') {
        const chain: any = {
          then: (resolve: any) => Promise.resolve({ data: saleRows }).then(resolve),
          order: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          range: vi.fn().mockResolvedValue({ data: saleRows }),
        };
        return { select: vi.fn().mockReturnValue(chain) };
      }
      if (table === 'leads') {
        const chain: any = {
          then: (resolve: any) => Promise.resolve({ data: leadRows }).then(resolve),
          order: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          range: vi.fn().mockResolvedValue({ data: leadRows }),
        };
        return { select: vi.fn().mockReturnValue(chain) };
      }
      return {
        select: vi.fn(() => {
          const emptyChain: any = {
            then: (resolve: any) => Promise.resolve({ data: [] }).then(resolve),
            order: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockReturnThis(),
            range: vi.fn().mockResolvedValue({ data: [] }),
          };
          return emptyChain;
        }),
      };
    });

    render(<TransferTrackingMatrixView initialProjectName="โยริว" />);

    expect(await screen.findByText('39')).toBeDefined();
    expect(screen.getByText(/โอนสำเร็จแล้ว \(1\)/i)).toBeDefined();
    expect(screen.getByText(/รอโอนกรรมสิทธิ์ \(0\)/i)).toBeDefined();
    expect(screen.queryByText(/^รอโอน$/)).toBeNull();
    expect(screen.getByText(new RegExp(`โอนแล้ว \\(13/`))).toBeDefined();
  });
});
