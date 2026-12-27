import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeGrossUp5Pct,
  updateRentalInceptionFinancials,
  upsertRentalInceptionNotes,
} from '@/lib/sales/rentalContractEdit';
import { parseRentalInceptionDetails } from '@/lib/rentalHelper';
import { RentalInceptionDetailModal } from '../RentalManagementWorkspace';

const mocks = vi.hoisted(() => ({
  updates: [] as Array<{ table: string; payload: any; filters: Record<string, any> }>,
  contractError: null as any,
}));

function makeSupabaseMock() {
  return {
    from: vi.fn((table: string) => {
      const filters: Record<string, any> = {};
      let payload: any = null;
      const chain: any = {
        update: (p: any) => {
          payload = p;
          return chain;
        },
        eq: (col: string, val: any) => {
          filters[col] = val;
          return chain;
        },
        in: (col: string, val: any) => {
          filters[`in:${col}`] = val;
          return chain;
        },
        then: (resolve: any, reject?: any) => {
          mocks.updates.push({ table, payload, filters: { ...filters } });
          if (table === 'rental_contracts' && mocks.contractError) {
            const err = mocks.contractError;
            mocks.contractError = null;
            return Promise.resolve({ data: null, error: err }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return chain;
    }),
  };
}

vi.mock('@/lib/supabase', () => ({
  supabase: makeSupabaseMock(),
}));

beforeEach(() => {
  mocks.updates = [];
  mocks.contractError = null;
});

afterEach(() => {
  cleanup();
});

describe('rentalContractEdit helpers', () => {
  it('computes 5% withholding tax gross-up accurately', () => {
    expect(computeGrossUp5Pct(34000)).toBe(35789.47);
    expect(computeGrossUp5Pct(19000)).toBe(20000);
    expect(computeGrossUp5Pct(0)).toBe(0);
  });

  it('upserts structured inception tags in notes and round-trips through parseRentalInceptionDetails', () => {
    const notes = upsertRentalInceptionNotes('ลูกค้าขอเปลี่ยนคู่สัญญาเป็นบริษัท [เงินจอง: 34,000 บ.] [ไม่เก็บค่าเช่าล่วงหน้า]', {
      bookingAmount: 35789.47,
      contractFee: 0,
      securityDeposit: 66206.53,
      advanceRent: 35789.47,
    });

    expect(notes).toContain('ลูกค้าขอเปลี่ยนคู่สัญญาเป็นบริษัท');
    expect(notes).not.toContain('[ไม่เก็บค่าเช่าล่วงหน้า]');
    expect(notes).toContain('[เงินจอง: 35,789.47 บ.]');
    expect(notes).toContain('[เงินประกัน: 66,206.53 บ.]');
    expect(notes).toContain('[ค่าเช่าล่วงหน้า: 35,789.47 บ.]');

    const parsed = parseRentalInceptionDetails({
      tenant_name: 'บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด',
      monthly_rent: 35789.47,
      security_deposit: 66206.53,
      advance_rent: 35789.47,
      program_type: 'program_a',
      notes,
    });
    expect(parsed.bookingAmount).toBe(35789.47);
    expect(parsed.securityDeposit).toBe(66206.53);
    expect(parsed.advanceRent).toBe(35789.47);
    expect(parsed.contractFee).toBe(0);
  });

  it('syncs rental_contracts, unpaid rental_payments, plots, and leads on save', async () => {
    const sb = makeSupabaseMock();
    const res = await updateRentalInceptionFinancials(
      sb,
      {
        id: 'rc-1',
        lead_id: 'lead-1',
        project_name: 'ไอลิน6',
        plot_id: 'AL6-06',
        plot_name: '6',
        tenant_name: 'นายธรรมนูญ พุ่มจำปา',
        program_type: 'program_a',
        status: 'Active',
        monthly_rent: 34000,
        security_deposit: 68000,
        advance_rent: 34000,
        notes: 'หมายเหตุเดิม',
      },
      {
        tenantName: 'บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด',
        monthlyRent: 35789.47,
        bookingAmount: 35789.47,
        contractFee: 0,
        securityDeposit: 66206.53,
        advanceRent: 35789.47,
        syncUnpaidPayments: true,
      }
    );

    expect(res.success).toBe(true);
    expect(res.updatedDetails?.tenantName).toBe('บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด');
    expect(res.updatedDetails?.monthlyRent).toBe(35789.47);

    // 1. rental_contracts updated
    const contractUpdate = mocks.updates.find((u) => u.table === 'rental_contracts');
    expect(contractUpdate?.payload.tenant_name).toBe('บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด');
    expect(contractUpdate?.payload.monthly_rent).toBe(35789.47);
    expect(contractUpdate?.payload.security_deposit).toBe(66206.53);
    expect(contractUpdate?.payload.advance_rent).toBe(35789.47);

    // 2. rental_payments: tenant_name updated on all rows, amount_due ONLY on Pending/Overdue
    const payUpdates = mocks.updates.filter((u) => u.table === 'rental_payments');
    expect(payUpdates).toHaveLength(2);
    expect(payUpdates[0].payload.tenant_name).toBe('บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด');
    expect(payUpdates[1].payload.amount_due).toBe(35789.47);
    expect(payUpdates[1].filters['in:payment_status']).toEqual(['Pending', 'Overdue']);

    // 3. plots updated
    const plotUpdate = mocks.updates.find((u) => u.table === 'plots');
    expect(plotUpdate?.payload).toEqual({
      current_tenant_name: 'บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด',
      monthly_rent: 35789.47,
      security_deposit: 66206.53,
    });

    // 4. leads updated
    const leadUpdate = mocks.updates.find((u) => u.table === 'leads');
    expect(leadUpdate?.payload).toMatchObject({
      customer_name: 'บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด',
      rental_monthly_rent: 35789.47,
      rental_deposit: 66206.53,
    });
  });

  it('retries rental_contracts update without optional columns on PGRST204 schema error', async () => {
    mocks.contractError = { code: 'PGRST204', message: "Could not find the 'booking_amount' column" };
    const sb = makeSupabaseMock();
    const res = await updateRentalInceptionFinancials(
      sb,
      {
        id: 'rc-2',
        project_name: 'ไอลิน6',
        plot_id: 'AL6-06',
        tenant_name: 'เดิม',
        status: 'MovedOut',
        monthly_rent: 34000,
      },
      {
        tenantName: 'ใหม่',
        monthlyRent: 34000,
        bookingAmount: 10000,
        contractFee: 0,
        securityDeposit: 68000,
        advanceRent: 34000,
        syncUnpaidPayments: true,
      }
    );

    expect(res.success).toBe(true);
    const contractUpdates = mocks.updates.filter((u) => u.table === 'rental_contracts');
    expect(contractUpdates).toHaveLength(2);
    expect(contractUpdates[1].payload).not.toHaveProperty('booking_amount');
    expect(contractUpdates[1].payload.notes).toContain('[เงินจอง: 10,000 บ.]');
    // MovedOut contract should NOT overwrite plot's current tenant
    expect(mocks.updates.some((u) => u.table === 'plots')).toBe(false);
  });
});

describe('RentalInceptionDetailModal editing UX', () => {
  const sampleDetails = {
    plotName: '6',
    projectName: 'ไอลิน6',
    tenantName: 'นายธรรมนูญ พุ่มจำปา',
    bookingDate: '2026-10-02',
    bookingAmount: 34000,
    contractDate: '2026-10-19',
    contractFee: 0,
    securityDeposit: 68000,
    advanceRent: 34000,
    monthlyRent: 34000,
    programType: 'program_a' as const,
  };

  const sampleContract = {
    id: 'rc-6',
    lead_id: 'lead-6',
    project_name: 'ไอลิน6',
    plot_id: 'AL6-06',
    plot_name: '6',
    tenant_name: 'นายธรรมนูญ พุ่มจำปา',
    program_type: 'program_a' as const,
    status: 'Active',
    monthly_rent: 34000,
    booking_amount: 34000,
    contract_fee: 0,
    security_deposit: 68000,
    advance_rent: 34000,
    notes: '',
  };

  it('hides edit button for read-only roles (canEdit=false)', () => {
    render(
      <RentalInceptionDetailModal
        isOpen={true}
        onClose={vi.fn()}
        details={sampleDetails}
        contract={sampleContract}
        canEdit={false}
      />
    );
    expect(screen.queryByRole('button', { name: /แก้ไขชื่อผู้เช่า/i })).not.toBeInTheDocument();
  });

  it('allows editing tenant name, using +5% gross-up button, editing inception amounts, and saving', async () => {
    const onSaved = vi.fn();
    render(
      <RentalInceptionDetailModal
        isOpen={true}
        onClose={vi.fn()}
        details={sampleDetails}
        contract={sampleContract}
        canEdit={true}
        onSaved={onSaved}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /แก้ไขชื่อผู้เช่า \/ ราคาเช่า/i }));

    const tenantInput = screen.getByLabelText(/ชื่อผู้เช่า \/ ชื่อบริษัท/i);
    const rentInput = screen.getByLabelText(/ค่าเช่ารายเดือน \(บาท\)/i);
    expect(tenantInput).toHaveValue('นายธรรมนูญ พุ่มจำปา');
    expect(rentInput).toHaveValue('34,000');

    fireEvent.change(tenantInput, { target: { value: 'บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด' } });
    fireEvent.click(screen.getByRole('button', { name: /คำนวณรวม 5%/i }));

    await waitFor(() => {
      expect(rentInput).toHaveValue('35,789.47');
    });

    fireEvent.click(screen.getByRole('button', { name: /บันทึกการแก้ไข/i }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantName: 'บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด',
          monthlyRent: 35789.47,
        })
      );
    });
  });
});
