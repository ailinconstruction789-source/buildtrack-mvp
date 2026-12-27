import React from 'react';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import WaitingForTransferDetails from '../WaitingForTransferDetails';
import SalesDealStatusModal from '../SalesDealStatusModal';

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  write: vi.fn(),
  context: vi.fn(),
  promoRowsByPlot: {} as Record<string, any[]>,
}));

vi.mock('@/lib/sales/customerDealReadClient', () => ({
  customerDealReadApi: { read: mocks.context },
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(),
    from: vi.fn((table: string) => {
      let payload: unknown;
      const filters: Record<string, unknown> = {};
      const query: any = {
        select: () => query,
        insert: (v: unknown) => {
          payload = v;
          return query;
        },
        update: (v: unknown) => {
          payload = v;
          return query;
        },
        eq: (k: string, v: unknown) => {
          filters[k] = v;
          return query;
        },
        in: (k: string, v: unknown) => {
          filters[`in:${k}`] = v;
          return query;
        },
        is: (k: string, v: unknown) => {
          filters[k] = v;
          return query;
        },
        neq: (k: string, v: unknown) => {
          filters[`neq:${k}`] = v;
          return query;
        },
        limit: () => query,
        single: () =>
          payload ? mocks.write(table, payload, filters) : mocks.read(table, filters),
        then: (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) => {
          if (table === 'plot_promotions' && !payload) {
            const plotId = filters.plot_id as string | undefined;
            const plotIds = filters['in:plot_id'] as string[] | undefined;
            const data = plotId
              ? mocks.promoRowsByPlot[plotId] || []
              : plotIds
              ? plotIds.flatMap((id) => mocks.promoRowsByPlot[id] || [])
              : [];
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          }
          if (payload) {
            return Promise.resolve(mocks.write(table, payload, filters)).then(resolve, reject);
          }
          if (
            [
              'plots',
              'plot_task_assignments',
              'task_templates',
              'vw_plot_overall_status',
              'defects',
              'defect_updates',
              'task_updates',
            ].includes(table)
          ) {
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          }
          return Promise.resolve(mocks.read(table, filters)).then(resolve, reject);
        },
      };
      return query;
    }),
  },
}));

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.promoRowsByPlot = {};
  mocks.context.mockRejectedValue(new Error('fixture unavailable'));
});

describe('Transfer-Conditioned Promotions Integration (Waiting View + Transfer-Day Verification)', () => {
  it('WaitingForTransferDetails separates regular freebie % from booking discounts and shows transfer-conditioned countdowns', async () => {
    mocks.promoRowsByPlot['AL6-05'] = [
      {
        id: 'p-std-1',
        plot_id: 'AL6-05',
        category: 'ห้องนอนมาสเตอร์',
        item_name: 'แอร์ ขนาด 12,000 BTU',
        quantity: 1,
        status: 'installed',
      },
      {
        id: 'p-72h',
        plot_id: 'AL6-05',
        category: 'ส่วนลดโปรโมชั่น',
        item_name: 'โปรจองด่วน 72 ชม.',
        quantity: 1,
        status: 'installed',
        remarks: 'ลดทันทีตั้งแต่วันจอง ฿50,000 บาท',
      },
      {
        id: 'p-dec',
        plot_id: 'AL6-05',
        category: 'ส่วนลดโปรโมชั่น',
        item_name: 'โปรประจำเดือน ธ.ค. 69 (โอนภายในสิ้นปี)',
        quantity: 1,
        status: 'pending',
        remarks: 'โอนกรรมสิทธิ์ภายในวันที่ 31 ธันวาคม 2569 | เงื่อนไขวันโอน ฿50,000 บาท',
      },
      {
        id: 'p-7d',
        plot_id: 'AL6-05',
        category: 'ห้องครัว',
        item_name: 'ตู้เย็น ขนาด 13.1 คิว',
        quantity: 1,
        status: 'pending',
        remarks: 'โปร: โปรโอนหลังอนุมัติ 7 วัน | เงื่อนไข: โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
      },
    ];

    await act(async () => {
      render(
        <WaitingForTransferDetails
          plots={[
            {
              id: 'AL6-05',
              plot_name: 'AL6-05',
              project_name: 'ไอลิน6',
              selling_price: 3000000,
              progress: 100,
              sale_status: 'Waiting',
              house_types: { type_name: 'บ้านเดี่ยว 2 ชั้น' },
              activeSale: { saleId: 'S1', customerName: 'คุณทดสอบ รอโอน', stage: 'loan_approved' },
            },
          ]}
          validRecords={[
            {
              id: 'S1',
              plot_id: 'AL6-05',
              customer_name: 'คุณทดสอบ รอโอน',
              expectedTransfer: '2026-12-25',
              transferDate: null,
              status: 'Reserved',
              createdDate: '2026-12-01',
            },
          ]}
        />
      );
    });

    // Regular freebies progress counts ONLY the 1 physical standard freebie (1/1 = 100%)
    expect(screen.getByText(/ติดตั้งครบแล้ว 100% \(1\/1 ชิ้น\)/)).toBeInTheDocument();
    // Booking-day 72h discount is shown separately
    expect(screen.getByText(/โปรจองด่วน 72 ชม\./)).toBeInTheDocument();
    // Transfer-conditioned promotions appear in the dedicated countdown section
    expect(screen.getByText(/โปรเงื่อนไขวันโอน \(ตรวจสิทธิ์ ณ วันโอน • 2 รายการ\)/)).toBeInTheDocument();
    expect(screen.getByText(/โปรประจำเดือน ธ\.ค\. 69/)).toBeInTheDocument();
    expect(screen.getByText(/ตู้เย็น ขนาด 13\.1 คิว/)).toBeInTheDocument();
    expect(screen.getByText(/รอเริ่มนับหลังสินเชื่ออนุมัติ/)).toBeInTheDocument();
  });

  it('SalesDealStatusModal evaluates transfer-day promo against actual transfer date, supports 1-click discount deduction, and persists plot_promotions decision', async () => {
    mocks.promoRowsByPlot['AL6-05'] = [
      {
        id: 'tp-dec-1',
        plot_id: 'AL6-05',
        category: 'ส่วนลดโปรโมชั่น',
        item_name: 'โปรประจำเดือน ธ.ค. 69 (โอนภายในสิ้นปี)',
        quantity: 1,
        status: 'pending',
        remarks: 'โอนกรรมสิทธิ์ภายในวันที่ 31 ธันวาคม 2569 | เงื่อนไขวันโอน ฿50,000 บาท',
      },
    ];

    const freshLead = {
      id: 'L1',
      customer_name: 'คุณลูกค้า โอนบ้าน',
      phone: '0812345678',
      occupation: 'Engineer',
      status: 'Contracted',
      crm_status: 'รอโอน',
      interested_plot_id: 'AL6-05',
      notes: 'initial notes',
      updated_at: 'v1',
    };
    const freshSale = {
      id: 'S1',
      lead_id: 'L1',
      plot_id: 'AL6-05',
      crm_stage: 'transfer_pending',
      contract_status: 'Contracted',
      sale_price: 2950000,
      bank_name: 'กสิกรไทย',
      payment_method: 'mortgage',
      updated_at: 'sv1',
    };

    mocks.read.mockImplementation((table: string) => {
      if (table === 'leads') return Promise.resolve({ data: { ...freshLead }, error: null });
      if (table === 'sales') return Promise.resolve({ data: { ...freshSale }, error: null });
      if (table === 'status_history') return Promise.resolve({ data: [], error: null });
      return Promise.resolve({ data: [], error: null });
    });
    mocks.write.mockImplementation((table: string) =>
      Promise.resolve({ data: { id: table === 'leads' ? 'L1' : 'S1' }, error: null })
    );

    const onSaved = vi.fn();

    render(
      <SalesDealStatusModal
        lead={{
          leadId: 'L1',
          saleId: 'S1',
          plotId: 'AL6-05',
          status: 'Contracted',
          crmStage: 'transfer_pending',
          customer_name: 'คุณลูกค้า โอนบ้าน',
        }}
        currentUser={{ id: 'U1', role: 'Sales', username: 'Sales Bell', displayName: 'Sales Bell' }}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    // Wait for modal ready
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'สถานะหลังจอง' })).not.toBeDisabled();
    });

    // Switch stage to "transferred" (โอนกรรมสิทธิ์)
    fireEvent.change(screen.getByRole('combobox', { name: 'สถานะหลังจอง' }), {
      target: { value: 'transferred' },
    });

    // Transfer-conditioned promotion panel appears
    await waitFor(() => {
      expect(screen.getByText(/ตรวจสิทธิ์โปรเงื่อนไขวันโอน \(1 รายการ\)/)).toBeInTheDocument();
      expect(screen.getByText(/โปรประจำเดือน ธ\.ค\. 69/)).toBeInTheDocument();
    });

    // Set actual transfer date BEFORE deadline (2026-12-28 <= 2026-12-31)
    fireEvent.change(screen.getByLabelText('วันที่ทำรายการ'), {
      target: { value: '2026-12-28' },
    });

    await waitFor(() => {
      expect(screen.getByText(/โอนทันกำหนด/)).toBeInTheDocument();
    });

    // Click 1-click discount deduction button -> 2,950,000 - 50,000 = 2,900,000
    fireEvent.click(screen.getByRole('button', { name: /หักส่วนลด ฿50,000 จากราคาขาย/i }));
    expect(screen.getByRole('textbox', { name: 'ราคาขายสุทธิ' })).toHaveValue('2,900,000');

    // Confirm and save
    fireEvent.click(screen.getByRole('checkbox', { name: 'ยืนยันรายการ' }));
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledOnce();
    });

    // Verify plot_promotions row was updated with approved transfer-day status & tag
    expect(mocks.write).toHaveBeenCalledWith(
      'plot_promotions',
      expect.objectContaining({
        status: 'installed',
        remarks: expect.stringContaining('[อนุมัติสิทธิ์วันโอน'),
      }),
      { id: 'tp-dec-1' }
    );
  });
});
