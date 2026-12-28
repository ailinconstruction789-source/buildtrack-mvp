import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeInclusiveDayCount,
  computeProratedRent,
  formatProratedPeriodLabel,
  saveRentalInstallmentTerms,
} from '@/lib/sales/rentalContractEdit';
import RentalPaymentLedgerModal from '../RentalPaymentLedgerModal';

const state = vi.hoisted(() => ({
  contract: {
    id: 'rc-exp-1',
    lead_id: 'lead-exp-1',
    project_name: 'ไอลิน6',
    plot_id: 'AL6-06',
    plot_name: '6',
    tenant_name: 'John Foreigner',
    tenant_phone: '0811112222',
    agent_name: 'Sales Bell',
    program_type: 'program_a' as const,
    monthly_rent: 30000,
    security_deposit: 60000,
    advance_rent: 30000,
    lease_duration_months: 12,
    lease_start_date: '2026-09-24',
    lease_end_date: '2027-09-23',
    status: 'Active' as const,
    created_at: '2026-09-24T00:00:00Z',
  },
  persistedPayments: [
    {
      id: 'pay-2',
      contract_id: 'rc-exp-1',
      plot_id: 'AL6-06',
      project_name: 'ไอลิน6',
      tenant_name: 'John Foreigner',
      period_month: 2,
      period_label: 'งวดที่ 2 (ต.ค. 2569)',
      due_date: '2026-10-24',
      amount_due: 30000,
      amount_paid: 30000,
      savings_amount: 0,
      paid_date: '2026-10-24T12:00:00Z',
      payment_status: 'Paid',
      payment_method: 'transfer',
      slip_url: 'https://example.com/slip.jpg',
    },
  ] as any[],
  writes: [] as Array<{ action: 'insert' | 'update'; payload: any }>,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn((table: string) => {
      let action: 'select' | 'insert' | 'update' = 'select';
      let payload: any = null;
      let eqFilters: Record<string, any> = {};
      let isNullCol: string | null = null;

      const chain: any = {
        select: () => chain,
        eq: (col: string, val: any) => {
          eqFilters[col] = val;
          return chain;
        },
        in: () => chain,
        is: (col: string, val: any) => {
          if (val === null) isNullCol = col;
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        insert: (rows: any[]) => {
          action = 'insert';
          payload = rows[0];
          return chain;
        },
        update: (p: any) => {
          action = 'update';
          payload = p;
          return chain;
        },
        maybeSingle: () => {
          if (table === 'rental_contracts') {
            return Promise.resolve({ data: state.contract, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        single: () => {
          if (table === 'rental_payments' && action === 'insert') {
            const created = { ...payload, id: `pay-new-${payload.period_month}` };
            state.writes.push({ action: 'insert', payload: created });
            state.persistedPayments = [
              ...state.persistedPayments.filter((p) => p.period_month !== created.period_month),
              created,
            ];
            return Promise.resolve({ data: { id: created.id }, error: null });
          }
          if (table === 'rental_payments' && action === 'update') {
            state.writes.push({ action: 'update', payload });
            state.persistedPayments = state.persistedPayments.map((p) =>
              p.id === eqFilters.id ? { ...p, ...payload } : p
            );
            return Promise.resolve({ data: { id: eqFilters.id }, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then: (resolve: any, reject?: any) => {
          if (table === 'rental_payments') {
            const rows = isNullCol === 'contract_id' ? [] : state.persistedPayments;
            return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return chain;
    }),
  },
}));

beforeEach(() => {
  state.writes = [];
  state.persistedPayments = [
    {
      id: 'pay-2',
      contract_id: 'rc-exp-1',
      plot_id: 'AL6-06',
      project_name: 'ไอลิน6',
      tenant_name: 'John Foreigner',
      period_month: 2,
      period_label: 'งวดที่ 2 (ต.ค. 2569)',
      due_date: '2026-10-24',
      amount_due: 30000,
      amount_paid: 30000,
      savings_amount: 0,
      paid_date: '2026-10-24T12:00:00Z',
      payment_status: 'Paid',
      payment_method: 'transfer',
      slip_url: 'https://example.com/slip.jpg',
    },
  ];
});

afterEach(() => {
  cleanup();
});

describe('Per-installment pro-rate and save helpers', () => {
  it('computes inclusive days, pro-rated rent, and Thai period label for 24-30 Sep', () => {
    expect(computeInclusiveDayCount('2026-09-24', '2026-09-30')).toEqual({
      days: 7,
      daysInMonth: 30,
    });
    expect(computeProratedRent(30000, 7, 30)).toBe(7000);
    expect(computeProratedRent(28000, 7, 30)).toBe(6533.33);
    expect(formatProratedPeriodLabel(1, '2026-09-24', '2026-09-30')).toBe(
      'งวดที่ 1 (24-30 ก.ย. 2569)'
    );
  });

  it('syncs amount_paid on Paid installment when syncPaidAmount=true and preserves when false', async () => {
    const writes: any[] = [];
    const mockSb = {
      from: () => ({
        update: (payload: any) => {
          writes.push(payload);
          return {
            eq: () => ({
              eq: () => ({
                select: () => ({
                  single: () => Promise.resolve({ data: { id: 'pay-paid-1' }, error: null }),
                }),
              }),
            }),
          };
        },
      }),
    };

    const paidPeriod: any = {
      id: 'pay-paid-1',
      contract_id: 'rc-1',
      period_month: 1,
      period_label: 'งวดที่ 1 (ก.ย. 2569)',
      due_date: '2026-09-24',
      amount_due: 30000,
      amount_paid: 30000,
      payment_status: 'Paid',
      paid_date: '2026-09-24T12:00:00Z',
    };

    const resSync = await saveRentalInstallmentTerms(mockSb, state.contract, paidPeriod, {
      amountDue: 7500,
      periodLabel: 'งวดที่ 1 (24-30 ก.ย. 2569)',
      dueDate: '2026-09-24',
      syncPaidAmount: true,
    });
    expect(resSync.success).toBe(true);
    expect(writes[0].amount_due).toBe(7500);
    expect(writes[0].amount_paid).toBe(7500);
    expect(writes[0].payment_status).toBe('Paid');

    const resNoSync = await saveRentalInstallmentTerms(mockSb, state.contract, paidPeriod, {
      amountDue: 8000,
      periodLabel: 'งวดที่ 1 (24-30 ก.ย. 2569)',
      dueDate: '2026-09-24',
      syncPaidAmount: false,
    });
    expect(resNoSync.success).toBe(true);
    expect(writes[1].amount_due).toBe(8000);
    expect(writes[1].amount_paid).toBe(30000);
  });
});

describe('RentalPaymentLedgerModal - Per-Installment Rent Editing UX', () => {
  it('allows Sales staff to calculate pro-rated 1st period (24-30 Sep), manually adjust the number, and save', async () => {
    const onSaved = vi.fn();
    render(
      <RentalPaymentLedgerModal
        isOpen={true}
        onClose={vi.fn()}
        contractId="rc-exp-1"
        user={{ id: 'u-sales', username: 'Sales Bell', role: 'Sales' }}
        onSaved={onSaved}
      />
    );

    const editPeriod1Btn = await screen.findByRole('button', {
      name: /แก้ไขค่างวด งวดที่ 1 \(ก\.ย\./i,
    });
    fireEvent.click(editPeriod1Btn);

    // Apply pro-rate helper (2026-09-24 to 2026-09-30 = 7/30 days => 7,000)
    fireEvent.click(screen.getByRole('button', { name: /นำยอดเฉลี่ยรายวัน/i }));

    const amountInput = screen.getByLabelText(/ยอดค่าเช่างวดนี้/i);
    const labelInput = screen.getByLabelText(/ชื่อรอบ \/ คำอธิบายงวด/i);
    expect(amountInput).toHaveValue('7,000');
    expect(labelInput).toHaveValue('งวดที่ 1 (24-30 ก.ย. 2569)');

    // Staff manually overrides to 7,500
    fireEvent.change(amountInput, { target: { value: '7500' } });
    expect(amountInput).toHaveValue('7,500');

    fireEvent.click(screen.getByRole('button', { name: /บันทึกการแก้ไขงวดนี้/i }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalled();
      expect(screen.getByText('฿7,500')).toBeInTheDocument();
      expect(screen.getByText('งวดที่ 1 (24-30 ก.ย. 2569)')).toBeInTheDocument();
    });
    expect(state.writes[0]).toMatchObject({
      action: 'insert',
      payload: expect.objectContaining({
        period_month: 1,
        amount_due: 7500,
        period_label: 'งวดที่ 1 (24-30 ก.ย. 2569)',
      }),
    });
  });

  it('allows editing an already Paid installment and displays paid-amount sync toggle', async () => {
    render(
      <RentalPaymentLedgerModal
        isOpen={true}
        onClose={vi.fn()}
        contractId="rc-exp-1"
        user={{ id: 'u-sales', username: 'Sales Bell', role: 'Sales' }}
      />
    );

    const editPaidBtn = await screen.findByRole('button', {
      name: /แก้ไขค่างวด งวดที่ 2/i,
    });
    fireEvent.click(editPaidBtn);

    expect(
      screen.getByText(/งวดนี้ชำระแล้ว — ปรับยอดรับชำระจริงให้ตรงกับยอดค่าเช่าใหม่ด้วย/i)
    ).toBeInTheDocument();

    const amountInput = screen.getByLabelText(/ยอดค่าเช่างวดนี้/i);
    fireEvent.change(amountInput, { target: { value: '28500' } });
    fireEvent.click(screen.getByRole('button', { name: /บันทึกการแก้ไขงวดนี้/i }));

    await waitFor(() => {
      expect(state.writes[0]).toMatchObject({
        action: 'update',
        payload: expect.objectContaining({
          amount_due: 28500,
          amount_paid: 28500,
          payment_status: 'Paid',
        }),
      });
    });
  });

  it('hides installment edit buttons for read-only Owner role', async () => {
    render(
      <RentalPaymentLedgerModal
        isOpen={true}
        onClose={vi.fn()}
        contractId="rc-exp-1"
        user={{ id: 'u-owner', username: 'Owner', role: 'Owner' }}
      />
    );

    await screen.findByText(/งวดที่ 1 \(ก\.ย\./);
    expect(screen.queryByRole('button', { name: /แก้ไขค่างวด/i })).not.toBeInTheDocument();
  });
});
