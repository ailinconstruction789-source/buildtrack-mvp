import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import RentalReceiptModal from '../RentalReceiptModal';
import {
  DEFAULT_RENTAL_BILLING_SETTINGS,
  RENTAL_BILLING_STORAGE_KEY,
  canEditRentalBillingSettings,
  clearRentalBillingSettingsCache,
} from '@/lib/sales/rentalBillingSettings';
import type { RentalReceiptData } from '@/types/sales';

const { mockMaybeSingle, mockUpsert } = vi.hoisted(() => ({
  mockMaybeSingle: vi.fn(),
  mockUpsert: vi.fn(),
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
          upsert: mockUpsert,
        };
      }
      return {
        select: vi.fn(() => Promise.resolve({ data: [], error: null })),
      };
    }),
  },
}));

const baseInvoiceData: RentalReceiptData = {
  receiptNo: 'INV-202612-P03-M02',
  receiptType: 'invoice',
  issueDate: '2026-12-18',
  dueDate: '2026-12-01',
  projectName: 'ไอลิน6',
  plotName: '3',
  tenantName: 'นางสาวเศรษฐีภัลภา ธนบดีปัญญษกุล',
  tenantPhone: '085-5189889',
  periodLabel: 'งวดที่ 2 (ธ.ค. 2569)',
  programName: 'Rent (เช่า)',
  programCode: 'A',
  rentAmount: 28000,
  totalAmount: 28000,
  paymentMethod: 'transfer',
  paymentStatus: 'Pending',
  agentName: 'ทีมขาย',
};

describe('Rental Billing Settings & Invoice Header', () => {
  beforeEach(() => {
    clearRentalBillingSettingsCache();
    window.localStorage.removeItem(RENTAL_BILLING_STORAGE_KEY);
    window.localStorage.removeItem('buildtrack_rental_company_bank');
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockUpsert.mockImplementation((payload: Record<string, unknown>) => ({
      select: vi.fn(() => ({
        maybeSingle: vi.fn().mockResolvedValue({ data: payload, error: null }),
      })),
    }));
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('allows only Admin, Owner, and Sales to edit billing settings', () => {
    expect(canEditRentalBillingSettings('Admin')).toBe(true);
    expect(canEditRentalBillingSettings('Owner')).toBe(true);
    expect(canEditRentalBillingSettings('Sales')).toBe(true);
    expect(canEditRentalBillingSettings('sales')).toBe(true);
    expect(canEditRentalBillingSettings('Site Engineer')).toBe(false);
    expect(canEditRentalBillingSettings('Foreman')).toBe(false);
    expect(canEditRentalBillingSettings('QC')).toBe(false);
    expect(canEditRentalBillingSettings('')).toBe(false);
  });

  it('renders real default company header with AL badge, address, tax ID, and no mock phone or BuildTrack MVP', () => {
    render(
      <RentalReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        data={baseInvoiceData}
        userRole="Sales"
      />
    );

    expect(screen.getByText('AL')).toBeInTheDocument();
    expect(screen.queryByText('BT')).not.toBeInTheDocument();
    expect(screen.getAllByText(DEFAULT_RENTAL_BILLING_SETTINGS.companyName).length).toBeGreaterThan(0);
    expect(screen.getByText(DEFAULT_RENTAL_BILLING_SETTINGS.companyAddress)).toBeInTheDocument();
    expect(screen.getByText('0505560008767')).toBeInTheDocument();
    expect(screen.queryByText(/BuildTrack MVP/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/081-xxx-xxxx/)).not.toBeInTheDocument();
    expect(screen.queryByText(/สาขา สาขา/)).not.toBeInTheDocument();
  });

  it('hides edit controls for non-privileged roles like Site Engineer', () => {
    render(
      <RentalReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        data={baseInvoiceData}
        userRole="Site Engineer"
      />
    );

    expect(screen.queryByRole('button', { name: /หัวเอกสาร/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /แก้ไขเลขบัญชี/i })).not.toBeInTheDocument();
  });

  it('allows Admin/Owner/Sales to edit header settings and persist to Supabase', async () => {
    render(
      <RentalReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        data={baseInvoiceData}
        userRole="Admin"
        actorName="ADMIN_TEST"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /หัวเอกสาร/i }));

    const companyInput = screen.getByDisplayValue(DEFAULT_RENTAL_BILLING_SETTINGS.companyName);
    fireEvent.change(companyInput, { target: { value: 'บริษัท สมสมัย โฮลดิ้ง จำกัด' } });

    const phoneInput = screen.getByPlaceholderText(/เว้นว่างไว้หากยังไม่ต้องการแสดง/);
    fireEvent.change(phoneInput, { target: { value: '053-123-456' } });

    fireEvent.click(screen.getByRole('button', { name: /บันทึกหัวเอกสาร/i }));

    await waitFor(() => {
      expect(mockUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'default',
          company_name: 'บริษัท สมสมัย โฮลดิ้ง จำกัด',
          logo_text: 'AL',
          tax_id: '0505560008767',
          contact_phone: '053-123-456',
          updated_by: 'ADMIN_TEST',
        }),
        { onConflict: 'id' }
      );
    });

    expect(screen.getByText('บริษัท สมสมัย โฮลดิ้ง จำกัด')).toBeInTheDocument();
    expect(screen.getByText(/ติดต่อฝ่ายบริหารโครงการโทร 053-123-456/)).toBeInTheDocument();
  });

  it('loads saved company and bank settings from Supabase when available', async () => {
    mockMaybeSingle.mockResolvedValueOnce({
      data: {
        id: 'default',
        company_name: 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด',
        company_address: '51 หมู่ที่ 1 ตำบลสันทรายหลวง อำเภอสันทราย จังหวัดเชียงใหม่ 50210',
        tax_id: '0505560008767',
        logo_text: 'AL',
        contact_phone: '',
        bank_name: 'ธนาคารกสิกรไทย (KBANK)',
        bank_account_no: '111-2-33344-5',
        bank_account_name: 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด',
        bank_branch: 'สาขาสันทราย เชียงใหม่',
      },
      error: null,
    });

    render(
      <RentalReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        data={baseInvoiceData}
        userRole="Owner"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('111-2-33344-5')).toBeInTheDocument();
    });
  });
});
