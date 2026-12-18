import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import {
  buildOverdueAmountMap,
  computeOverdueRentalPeriods,
} from '@/lib/rentalHelper';
import RentalAlertsWidget from '../RentalAlertsWidget';

const { mockContracts, mockPayments } = vi.hoisted(() => ({
  mockContracts: { current: [] as Record<string, unknown>[] },
  mockPayments: { current: [] as Record<string, unknown>[] },
}));

vi.mock('@/lib/supabase', () => {
  const makeBuilder = (rows: Record<string, unknown>[]) => {
    const builder: Record<string, unknown> = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      then: (resolve: (value: { data: Record<string, unknown>[]; error: null }) => void) =>
        resolve({ data: rows, error: null }),
    };
    return builder;
  };

  return {
    supabase: {
      from: vi.fn((table: string) => {
        if (table === 'rental_contracts') return makeBuilder(mockContracts.current);
        if (table === 'rental_payments') return makeBuilder(mockPayments.current);
        return makeBuilder([]);
      }),
    },
  };
});

describe('Rental Overdue Detection (Schedule + Persisted Payments)', () => {
  beforeEach(() => {
    mockContracts.current = [];
    mockPayments.current = [];
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('detects unpaid past-due installments even when rental_payments has no row for that period', () => {
    const contracts = [
      {
        id: 'contract-p03',
        plot_id: 'plot-3',
        plot_name: '3',
        project_name: 'ไอลิน6',
        tenant_name: 'นางสาวเศรษฐีภัลภา ธนบดีปัญญษกุล',
        tenant_phone: '085-5189889',
        program_type: 'program_a' as const,
        monthly_rent: 28000,
        lease_duration_months: 12,
        lease_start_date: '2026-11-01',
        lease_end_date: '2027-10-31',
        status: 'Active' as const,
      },
    ];

    // Only period 1 has been recorded as Paid; period 2 (due 2026-12-01) has NO row in DB yet
    const persistedPayments = [
      {
        id: 'pay-m1',
        contract_id: 'contract-p03',
        plot_id: 'plot-3',
        period_month: 1,
        due_date: '2026-11-01',
        amount_due: 28000,
        amount_paid: 28000,
        payment_status: 'Paid' as const,
      },
    ];

    const overdue = computeOverdueRentalPeriods(contracts, persistedPayments, '2026-12-18');
    expect(overdue).toHaveLength(1);
    expect(overdue[0]).toMatchObject({
      contractId: 'contract-p03',
      plotName: '3',
      projectName: 'ไอลิน6',
      periodMonth: 2,
      dueDate: '2026-12-01',
      remainingAmount: 28000,
    });

    const amountMap = buildOverdueAmountMap(overdue);
    expect(amountMap['contract-p03']).toBe(28000);
  });

  it('includes Renewed contracts, ignores Cancelled/MovedOut, deducts partial payments, and isolates payments by contract_id', () => {
    const contracts = [
      {
        id: 'contract-renewed',
        plot_id: 'plot-10',
        plot_name: '10',
        project_name: 'ไอลิน6',
        tenant_name: 'ผู้เช่าต่อสัญญา',
        program_type: 'program_a' as const,
        monthly_rent: 20000,
        lease_duration_months: 12,
        lease_start_date: '2026-12-01',
        lease_end_date: '2027-11-30',
        status: 'Renewed' as const,
      },
      {
        id: 'contract-old',
        plot_id: 'plot-10',
        plot_name: '10',
        project_name: 'ไอลิน6',
        tenant_name: 'ผู้เช่าเก่า',
        program_type: 'program_a' as const,
        monthly_rent: 20000,
        lease_duration_months: 12,
        lease_start_date: '2025-12-01',
        lease_end_date: '2026-11-30',
        status: 'MovedOut' as const,
      },
    ];

    const payments = [
      // Partial payment stored as Pending before due date passed -> becomes Overdue with remaining 15,000
      {
        id: 'pay-partial',
        contract_id: 'contract-renewed',
        plot_id: 'plot-10',
        period_month: 1,
        due_date: '2026-12-01',
        amount_due: 20000,
        amount_paid: 5000,
        payment_status: 'Pending' as const,
      },
      // Paid row for old contract on same plot must NOT mark the renewed contract paid
      {
        id: 'pay-old',
        contract_id: 'contract-old',
        plot_id: 'plot-10',
        period_month: 1,
        due_date: '2025-12-01',
        amount_due: 20000,
        amount_paid: 20000,
        payment_status: 'Paid' as const,
      },
    ];

    const overdue = computeOverdueRentalPeriods(contracts, payments, '2026-12-18');
    expect(overdue).toHaveLength(1);
    expect(overdue[0].contractId).toBe('contract-renewed');
    expect(overdue[0].remainingAmount).toBe(15000);
  });

  it('shows schedule-derived overdue alerts in RentalAlertsWidget even when rental_payments only has Paid rows', async () => {
    mockContracts.current = [
      {
        id: 'contract-p03',
        plot_id: 'plot-3',
        plot_name: '3',
        project_name: 'ไอลิน6',
        tenant_name: 'นางสาวเศรษฐีภัลภา ธนบดีปัญญษกุล',
        tenant_phone: '085-5189889',
        program_type: 'program_a',
        monthly_rent: 28000,
        lease_duration_months: 12,
        lease_start_date: '2026-11-01',
        lease_end_date: '2027-10-31',
        status: 'Active',
      },
    ];
    mockPayments.current = [
      {
        id: 'pay-m1',
        contract_id: 'contract-p03',
        plot_id: 'plot-3',
        period_month: 1,
        due_date: '2026-11-01',
        amount_due: 28000,
        amount_paid: 28000,
        payment_status: 'Paid',
      },
    ];

    render(<RentalAlertsWidget projectName="all" />);

    await waitFor(() => {
      expect(screen.getByText(/ค้างชำระค่าเช่า งวดที่ 2/)).toBeInTheDocument();
      expect(screen.getByText(/นางสาวเศรษฐีภัลภา ธนบดีปัญญษกุล/)).toBeInTheDocument();
      expect(screen.getByText(/ค้างชำระ \(1\)/)).toBeInTheDocument();
    });
  });
});
