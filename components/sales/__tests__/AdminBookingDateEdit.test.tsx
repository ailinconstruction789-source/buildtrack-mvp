import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminUpdateBookingDate, isStrictAdminRole } from '@/lib/sales/adminBookingDate';
import SalesKanban from '../SalesKanban';
import SalesDashboardExcelStyle from '../SalesDashboardExcelStyle';

const SALE_UUID = '11111111-1111-4111-8111-111111111111';
const LEAD_UUID = '22222222-2222-4222-8222-222222222222';
const CANCEL_LEAD_UUID = '33333333-3333-4333-8333-333333333333';

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@/lib/sales/fetchWithoutLimit', () => ({
  fetchSalesWithoutLimit: mocks.read,
}));

vi.mock('@/hooks/useSalesStaffOptions', () => ({
  useSalesStaffOptions: () => [],
}));

vi.mock('../DailyVisitsScheduleView', () => ({ default: () => null }));

vi.mock('@/lib/sales/sampleHouseHelper', () => ({
  isSampleHouse: () => false,
  isPlotEligibleForSampleHouse: () => false,
  toggleSampleHouse: vi.fn(),
  fetchTodayInspectionStatus: async () => null,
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
  LabelList: () => null,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const data = table === 'projects' ? [{ id: 'p1', name: 'ไอลิน6', is_closed: false }] : [];
      const response = Promise.resolve({ data, error: null });
      const query: any = {
        select: () => query,
        eq: () => query,
        order: () => query,
        in: () => query,
        maybeSingle: async () => ({ data: null, error: null }),
        then: response.then.bind(response),
      };
      return query;
    },
    rpc: (...args: unknown[]) => mocks.rpc(...args),
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));

describe('Admin-only booking date editing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.read.mockImplementation(async (table: string) => {
      if (table === 'plots') {
        return [
          {
            id: 'plot-1',
            project_name: 'ไอลิน6',
            plot_name: '12',
            selling_price: 3500000,
            land_appraisal_price: 3200000,
            sale_status: 'ready_for_sale',
          },
          {
            id: 'plot-2',
            project_name: 'ไอลิน6',
            plot_name: '15',
            selling_price: 3000000,
            land_appraisal_price: 2900000,
            sale_status: 'ready_for_sale',
          },
        ];
      }
      if (table === 'sales') {
        return [
          {
            id: SALE_UUID,
            lead_id: LEAD_UUID,
            plot_id: 'plot-1',
            customer_name: 'คุณสมชาย ใจดี',
            crm_stage: 'booked',
            contract_status: 'Reserved',
            booked_at: '2026-10-05T05:00:00+00:00',
            expected_transfer_date: '2026-10-30',
            sale_price: 3500000,
          },
        ];
      }
      if (table === 'leads') {
        return [
          {
            id: LEAD_UUID,
            customer_name: 'คุณสมชาย ใจดี',
            project_name: 'ไอลิน6',
            status: 'Reserved',
            booking_date: '2026-10-05T05:00:00+00:00',
            interested_plot_id: 'plot-1',
            interested_plot_name: '12',
          },
          {
            id: CANCEL_LEAD_UUID,
            customer_name: 'คุณยกเลิก ตัวอย่าง',
            project_name: 'ไอลิน6',
            status: 'Cancelled',
            crm_status: 'Cancelled — ยกเลิกจอง',
            booking_date: '2026-10-08T05:00:00+00:00',
            interested_plot_id: 'plot-2',
            interested_plot_name: '15',
            notes: 'วันที่ยกเลิก: 2026-10-12',
          },
        ];
      }
      return [];
    });
    mocks.rpc.mockImplementation(async (fnName: string, params: any) => {
      if (fnName === 'admin_update_booking_date') {
        return {
          data: {
            sale_id: params.p_sale_id,
            lead_id: params.p_lead_id,
            booking_date: params.p_booking_date,
            booked_at: `${params.p_booking_date}T05:00:00+00:00`,
          },
          error: null,
        };
      }
      return { data: null, error: { message: 'CRM_PROJECT_SALES_SETUP_REQUIRED' } };
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('strictly allows only Admin role in isStrictAdminRole', () => {
    expect(isStrictAdminRole('Admin')).toBe(true);
    expect(isStrictAdminRole('admin')).toBe(true);
    expect(isStrictAdminRole('Owner')).toBe(false);
    expect(isStrictAdminRole('Sales')).toBe(false);
    expect(isStrictAdminRole('sales_manager')).toBe(false);
    expect(isStrictAdminRole('')).toBe(false);
    expect(isStrictAdminRole(undefined)).toBe(false);
  });

  it('translates server ADMIN_BOOKING_DATE_FORBIDDEN error in adminUpdateBookingDate', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'ADMIN_BOOKING_DATE_FORBIDDEN' } });
    await expect(
      adminUpdateBookingDate({ bookingDate: '2026-09-28', saleId: SALE_UUID, leadId: LEAD_UUID })
    ).rejects.toThrow(/เฉพาะผู้ดูแลระบบ \(Admin\) เท่านั้น/);
  });

  it('allows ONLY Admin (not Owner or Sales) to edit booking date in SalesKanban Booked tab', async () => {
    // 1. Owner cannot edit booking date
    const { rerender } = render(
      <SalesKanban project={{ name: 'ไอลิน6' }} user={{ id: 'u-owner', role: 'Owner' }} initialTab="booked" />
    );
    await screen.findByText('คุณสมชาย ใจดี');
    expect(screen.queryByLabelText(/วันที่จองของ คุณสมชาย ใจดี/)).toBeNull();
    expect(screen.getByText('2026-10-05')).toBeInTheDocument();

    // 2. Sales cannot edit booking date
    rerender(
      <SalesKanban project={{ name: 'ไอลิน6' }} user={{ id: 'u-sales', role: 'Sales' }} initialTab="booked" />
    );
    expect(screen.queryByLabelText(/วันที่จองของ คุณสมชาย ใจดี/)).toBeNull();

    // 3. Admin CAN edit booking date — changing input does NOT auto-save until clicking บันทึก
    rerender(
      <SalesKanban project={{ name: 'ไอลิน6' }} user={{ id: 'u-admin', role: 'Admin' }} initialTab="booked" />
    );
    const bookingInput = (await screen.findByLabelText(/วันที่จองของ คุณสมชาย ใจดี/)) as HTMLInputElement;
    expect(bookingInput.value).toBe('2026-10-05');

    fireEvent.change(bookingInput, { target: { value: '2026-09-28' } });
    // Still drafting: RPC must NOT be called yet
    expect(mocks.rpc).not.toHaveBeenCalledWith('admin_update_booking_date', expect.anything());

    // Clicking cancel reverts draft without saving
    fireEvent.click(screen.getByLabelText('ยกเลิกวันที่จองของ คุณสมชาย ใจดี'));
    expect(bookingInput.value).toBe('2026-10-05');
    expect(mocks.rpc).not.toHaveBeenCalledWith('admin_update_booking_date', expect.anything());

    // Change again and explicitly click บันทึก -> triggers RPC
    fireEvent.change(bookingInput, { target: { value: '2026-09-28' } });
    fireEvent.click(screen.getByLabelText('บันทึกวันที่จองของ คุณสมชาย ใจดี'));
    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith('admin_update_booking_date', {
        p_booking_date: '2026-09-28',
        p_sale_id: SALE_UUID,
        p_lead_id: LEAD_UUID,
      });
    });
  });

  it('allows Admin (and NOT non-admin) to edit booking dates inside Dashboard Bookings modal including cancelled bookings', async () => {
    // 1. Non-admin sees read-only dates in Bookings modal
    const { unmount } = render(<SalesDashboardExcelStyle isActive={true} isAdmin={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'มุมมองละเอียด' }));
    await waitFor(() => {
      expect(screen.getByText('ยอดลูกค้าจองสะสม')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('ยอดลูกค้าจองสะสม'));
    await waitFor(() => {
      const heading = screen.getByText(/รายชื่อลูกค้าจองสะสม/);
      const modal = within(heading.closest('.rounded-3xl') as HTMLElement);
      expect(modal.getByText('คุณสมชาย ใจดี')).toBeInTheDocument();
      expect(modal.queryByLabelText(/วันที่จองของ คุณสมชาย ใจดี/)).toBeNull();
    });
    unmount();

    // 2. Admin sees editable booking date inputs for both active AND cancelled rows
    render(<SalesDashboardExcelStyle isActive={true} isAdmin={true} />);
    fireEvent.click(await screen.findByRole('button', { name: 'มุมมองละเอียด' }));
    await waitFor(() => {
      expect(screen.getByText('ยอดลูกค้าจองสะสม')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('ยอดลูกค้าจองสะสม'));

    await waitFor(() => {
      const heading = screen.getByText(/รายชื่อลูกค้าจองสะสม/);
      const modal = within(heading.closest('.rounded-3xl') as HTMLElement);
      expect(modal.getByLabelText('วันที่จองของ คุณสมชาย ใจดี')).toBeInTheDocument();
      expect(modal.getByLabelText('วันที่จองของ คุณยกเลิก ตัวอย่าง')).toBeInTheDocument();
    });

    const cancelInput = screen.getByLabelText('วันที่จองของ คุณยกเลิก ตัวอย่าง') as HTMLInputElement;
    expect(cancelInput.value).toBe('2026-10-08');
    fireEvent.change(cancelInput, { target: { value: '2026-09-30' } });
    // Must not auto-save on change
    expect(mocks.rpc).not.toHaveBeenCalledWith('admin_update_booking_date', expect.anything());

    fireEvent.click(screen.getByLabelText('บันทึกวันที่จองของ คุณยกเลิก ตัวอย่าง'));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith('admin_update_booking_date', {
        p_booking_date: '2026-09-30',
        p_sale_id: null,
        p_lead_id: CANCEL_LEAD_UUID,
      });
    });
  });
});
