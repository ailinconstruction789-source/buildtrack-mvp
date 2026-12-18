import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import TenantPortalModal from '../TenantPortalModal';
import {
  DEFAULT_RENTAL_BILLING_SETTINGS,
  RENTAL_BILLING_STORAGE_KEY,
  clearRentalBillingSettingsCache,
} from '@/lib/sales/rentalBillingSettings';
import type { RentalContract, RentalPaymentRecord } from '@/types/sales';

const { mockMaybeSingle } = vi.hoisted(() => ({
  mockMaybeSingle: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn((table: string) => {
      if (table === 'rental_billing_settings') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: mockMaybeSingle,
            })),
          })),
        };
      }
      return {
        select: vi.fn(() => Promise.resolve({ data: [], error: null })),
      };
    }),
  },
}));

const sampleContract: RentalContract = {
  id: 'contract-p03',
  project_name: 'ไอลิน6',
  plot_id: 'plot-3',
  plot_name: '3',
  tenant_name: 'นางสาวเศรษฐีภัลภา ธนบดีปัญญษกุล',
  tenant_phone: '085-5189889',
  agent_name: 'ทีมขาย',
  program_type: 'program_a',
  monthly_rent: 28000,
  security_deposit: 56000,
  advance_rent: 28000,
  savings_per_month: 0,
  accumulated_savings: 0,
  base_price: 0,
  lease_duration_months: 24,
  lease_start_date: '2026-11-01',
  lease_end_date: '2028-10-31',
  status: 'Active',
  created_at: '2026-11-01T00:00:00Z',
};

describe('TenantPortalModal Component', () => {
  beforeEach(() => {
    clearRentalBillingSettingsCache();
    window.localStorage.removeItem(RENTAL_BILLING_STORAGE_KEY);
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: 'default',
        company_name: DEFAULT_RENTAL_BILLING_SETTINGS.companyName,
        company_address: DEFAULT_RENTAL_BILLING_SETTINGS.companyAddress,
        tax_id: DEFAULT_RENTAL_BILLING_SETTINGS.taxId,
        logo_text: 'AL',
        contact_phone: '',
        bank_name: 'ธนาคารกสิกรไทย (KBANK)',
        bank_account_no: '111-2-33344-5',
        bank_account_name: DEFAULT_RENTAL_BILLING_SETTINGS.companyName,
        bank_branch: 'สาขาสันทราย เชียงใหม่',
      },
      error: null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('does NOT show "ชำระค่าเช่าครบทุกงวดแล้ว!" when 0/24 paid and renders company bank instead of mock 0812345678 QR', async () => {
    render(
      <TenantPortalModal
        isOpen={true}
        onClose={vi.fn()}
        contract={sampleContract}
        payments={[]}
      />
    );

    expect(screen.getByText('0 / 24 งวด (0%)')).toBeInTheDocument();
    expect(screen.queryByText(/ชำระค่าเช่าครบทุกงวดแล้ว/)).not.toBeInTheDocument();
    expect(screen.getByText(/งวดที่ 1/)).toBeInTheDocument();
    expect(screen.queryByText(/0812345678/)).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('111-2-33344-5')).toBeInTheDocument();
      expect(screen.getByText(DEFAULT_RENTAL_BILLING_SETTINGS.companyName)).toBeInTheDocument();
    });
  });

  it('shows "ชำระค่าเช่าครบทุกงวดแล้ว!" only when all 24/24 installments are paid', () => {
    const allPaid: RentalPaymentRecord[] = Array.from({ length: 24 }, (_, idx) => ({
      id: `pay-${idx + 1}`,
      contract_id: sampleContract.id,
      period_month: idx + 1,
      period_label: `งวดที่ ${idx + 1}`,
      due_date: '2026-11-01',
      amount_due: 28000,
      amount_paid: 28000,
      payment_status: 'Paid',
    }));

    render(
      <TenantPortalModal
        isOpen={true}
        onClose={vi.fn()}
        contract={sampleContract}
        payments={allPaid}
      />
    );

    expect(screen.getByText('24 / 24 งวด (100%)')).toBeInTheDocument();
    expect(screen.getByText(/ชำระค่าเช่าครบทุกงวดแล้ว/)).toBeInTheDocument();
  });
});
