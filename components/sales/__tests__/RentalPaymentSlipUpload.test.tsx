import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const uploadMock = vi.fn();
const getPublicUrlMock = vi.fn();
const insertedPayloads: any[] = [];
let storedPayments: any[] = [];

const sampleContract = {
  id: 'contract-slip-1',
  lead_id: 'lead-slip-1',
  plot_id: 'plot-3',
  plot_name: '3',
  project_name: 'ไอลิน 4',
  tenant_name: 'นางสาวเศรษฐีภัสภา ธนบดีปัญญษกุล',
  tenant_phone: '0890001111',
  agent_name: 'Bell',
  program_type: 'program_a',
  monthly_rent: 28000,
  security_deposit: 56000,
  advance_rent: 28000,
  savings_per_month: 0,
  accumulated_savings: 0,
  base_price: 3500000,
  lease_duration_months: 2,
  lease_start_date: '2026-11-01',
  lease_end_date: '2026-12-31',
  status: 'Active',
  created_at: '2026-11-01T00:00:00Z',
};

vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: vi.fn(() => ({
        upload: uploadMock,
        getPublicUrl: getPublicUrlMock,
      })),
    },
    from: vi.fn((table: string) => {
      const filters: Array<[string, any]> = [];
      const chain: any = {
        select: () => chain,
        eq: (col: string, val: any) => {
          filters.push([col, val]);
          return chain;
        },
        in: () => chain,
        is: (col: string, val: any) => {
          filters.push([col, val]);
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        maybeSingle: () => {
          if (table === 'rental_contracts') return Promise.resolve({ data: sampleContract, error: null });
          return Promise.resolve({ data: null, error: null });
        },
        insert: (rows: any[]) => {
          const row = { ...rows[0], id: `pay-${insertedPayloads.length + 1}` };
          insertedPayloads.push(row);
          storedPayments = [...storedPayments, row];
          return {
            select: () => ({
              single: () => Promise.resolve({ data: { id: row.id }, error: null }),
            }),
          };
        },
        update: (payload: any) => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                single: () => {
                  storedPayments = storedPayments.map(p => ({ ...p, ...payload }));
                  return Promise.resolve({ data: { id: storedPayments[0]?.id || 'pay-1' }, error: null });
                },
              }),
            }),
          }),
        }),
        then: (resolve: (val: any) => void) => {
          if (table === 'rental_payments') {
            const isUnlinked = filters.some(([col, val]) => col === 'contract_id' && val === null);
            return resolve({ data: isUnlinked ? [] : storedPayments, error: null });
          }
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    }),
  },
}));

import RentalPaymentLedgerModal from '../RentalPaymentLedgerModal';

describe('RentalPaymentLedgerModal - Slip / Cash Receipt Proof Upload & Missing Slip Warnings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertedPayloads.length = 0;
    storedPayments = [];
    uploadMock.mockResolvedValue({ error: null });
    getPublicUrlMock.mockReturnValue({
      data: { publicUrl: 'https://cdn.example.com/task_images/rental-slips/slip-123.jpg' },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('allows saving a rental payment without a slip while warning before save, after save, and persistently on the row', async () => {
    render(
      <RentalPaymentLedgerModal
        isOpen={true}
        onClose={vi.fn()}
        contractId="contract-slip-1"
        user={{ username: 'admin' }}
      />
    );

    const recordBtns = await screen.findAllByRole('button', { name: '+ บันทึกรับเงิน' });
    fireEvent.click(recordBtns[0]);

    // Before saving without slip: amber warning visible in modal
    expect(
      screen.getByText(/แจ้งเตือน: ยังไม่มีสลิปการโอน \(สามารถบันทึกก่อนแล้วมาแนบสลิปภายหลังได้\)/)
    ).toBeInTheDocument();

    // Save without uploading a slip
    fireEvent.click(screen.getByRole('button', { name: /✓ บันทึกรับเงิน/ }));

    // Saved payload has slip_url: null, post-save warning banner & row badge appear
    await waitFor(() => {
      expect(insertedPayloads).toHaveLength(1);
      expect(insertedPayloads[0].slip_url).toBeNull();
    });

    expect(await screen.findByText(/แต่ยังไม่มีสลิปการโอน/)).toBeInTheDocument();
    expect(screen.getByText('ยังไม่มีสลิป')).toBeInTheDocument();
  });

  it('requires proof photo upload for cash payments too, uploads to task_images, previews, and saves slip_url', async () => {
    render(
      <RentalPaymentLedgerModal
        isOpen={true}
        onClose={vi.fn()}
        contractId="contract-slip-1"
        user={{ username: 'admin' }}
      />
    );

    const recordBtns = await screen.findAllByRole('button', { name: '+ บันทึกรับเงิน' });
    fireEvent.click(recordBtns[0]);

    // Switch payment method to cash
    const methodSelect = screen.getByDisplayValue('โอนเงินผ่านบัญชีธนาคาร (Transfer)');
    fireEvent.change(methodSelect, { target: { value: 'cash' } });

    // Cash-specific upload prompt and warning shown
    expect(
      screen.getByText(/แจ้งเตือน: ยังไม่มีรูปหลักฐานการรับเงินสด/)
    ).toBeInTheDocument();

    // Upload cash proof photo
    const fileInput = screen.getByLabelText('อัปโหลดรูปหลักฐานการรับเงินสด') as HTMLInputElement;
    const cashPhoto = new File(['cash-bytes'], 'cash-proof.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [cashPhoto] } });

    await waitFor(() => {
      expect(uploadMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText('แนบรูปหลักฐานรับเงินสดแล้ว')).toBeInTheDocument();
    });

    // Missing-slip warning disappears once uploaded
    expect(screen.queryByText(/แจ้งเตือน: ยังไม่มีรูปหลักฐานการรับเงินสด/)).toBeNull();

    // Submit payment and verify uploaded URL is persisted
    fireEvent.click(screen.getByRole('button', { name: /✓ บันทึกรับเงิน/ }));
    await waitFor(() => {
      expect(insertedPayloads).toHaveLength(1);
      expect(insertedPayloads[0].payment_method).toBe('cash');
      expect(insertedPayloads[0].slip_url).toBe(
        'https://cdn.example.com/task_images/rental-slips/slip-123.jpg'
      );
    });

    // Paid row shows cash proof attached badge instead of missing warning
    expect(await screen.findByText('มีรูปรับเงินแล้ว')).toBeInTheDocument();
    expect(screen.queryByText('ยังไม่มีรูปรับเงิน')).toBeNull();
    // Auto-opened Official Receipt modal after saving full payment
    expect(await screen.findByText(/ใบเสร็จรับเงินค่าเช่า \(Official Receipt\)/)).toBeInTheDocument();
  });

  it('does not auto-open the receipt modal when the user unchecks ออกใบเสร็จรับเงินทันทีหลังบันทึก', async () => {
    render(
      <RentalPaymentLedgerModal
        isOpen={true}
        onClose={vi.fn()}
        contractId="contract-slip-1"
        user={{ username: 'admin' }}
      />
    );

    const recordBtns = await screen.findAllByRole('button', { name: '+ บันทึกรับเงิน' });
    fireEvent.click(recordBtns[0]);

    const autoReceiptCheckbox = screen.getByRole('checkbox', { name: /ออกใบเสร็จรับเงินทันทีหลังบันทึก/ });
    expect(autoReceiptCheckbox).toBeChecked();
    fireEvent.click(autoReceiptCheckbox);
    expect(autoReceiptCheckbox).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /✓ บันทึกรับเงิน/ }));
    await waitFor(() => {
      expect(insertedPayloads).toHaveLength(1);
    });
    expect(screen.queryByText(/ใบเสร็จรับเงินค่าเช่า \(Official Receipt\)/)).toBeNull();
  });
});
