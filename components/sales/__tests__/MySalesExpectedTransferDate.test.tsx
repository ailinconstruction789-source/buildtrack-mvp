import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MySalesWorkspace from '../MySalesWorkspace';

const SALE_BOOKED_ID = 'aaaa1111-1111-4111-8111-111111111111';
const LEAD_BOOKED_ID = 'bbbb2222-2222-4222-8222-222222222222';
const SALE_TRANS_ID = 'cccc3333-3333-4333-8333-333333333333';
const LEAD_TRANS_ID = 'dddd4444-4444-4444-8444-444444444444';

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  rpc: vi.fn(),
  leadUpdate: vi.fn(),
}));

vi.mock('@/lib/sales/fetchWithoutLimit', () => ({
  fetchSalesWithoutLimit: mocks.read,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const response = Promise.resolve({ data: [], error: null });
      const query: any = {
        select: () => query,
        eq: () => query,
        order: () => query,
        limit: () => query,
        in: () => query,
        maybeSingle: async () => ({
          data: table === 'leads' ? { notes: 'เดิม' } : null,
          error: null,
        }),
        update: (payload: unknown) => {
          mocks.leadUpdate(table, payload);
          return query;
        },
        then: response.then.bind(response),
      };
      return query;
    },
    rpc: (...args: unknown[]) => mocks.rpc(...args),
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));

describe('MySalesWorkspace expected transfer date editing (shared with SalesKanban)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    mocks.read.mockImplementation(async (table: string) => {
      if (table === 'plots') {
        return [
          { id: 'plot-1', project_name: 'ไอลิน6', plot_name: '12', selling_price: 3500000 },
          { id: 'plot-2', project_name: 'ไอลิน6', plot_name: '18', selling_price: 3800000 },
        ];
      }
      if (table === 'leads') {
        return [
          {
            id: LEAD_BOOKED_ID,
            customer_name: 'คุณจอง ซื้อบ้าน',
            phone: '0811111111',
            project_name: 'ไอลิน6',
            interested_plot_name: '12',
            status: 'Booked',
            crm_status: 'วางเงินจองแปลงแล้ว',
            sales_owner: 'PIEW',
            booking_date: '2026-12-01T05:00:00+00:00',
            notes: 'รอยื่นกู้',
          },
          {
            id: LEAD_TRANS_ID,
            customer_name: 'คุณโอน สำเร็จแล้ว',
            phone: '0822222222',
            project_name: 'ไอลิน6',
            interested_plot_name: '18',
            status: 'Transferred',
            crm_status: 'โอนกรรมสิทธิ์แล้ว',
            sales_owner: 'PIEW',
            booking_date: '2026-11-10T05:00:00+00:00',
            transferred_date: '2026-12-02T05:00:00+00:00',
            notes: '',
          },
        ];
      }
      if (table === 'sales') {
        return [
          {
            id: SALE_BOOKED_ID,
            lead_id: LEAD_BOOKED_ID,
            plot_id: 'plot-1',
            customer_name: 'คุณจอง ซื้อบ้าน',
            crm_stage: 'booked',
            contract_status: 'Reserved',
            booked_at: '2026-12-01T05:00:00+00:00',
            expected_transfer_date: '2026-12-20',
            sale_price: 3500000,
          },
          {
            id: SALE_TRANS_ID,
            lead_id: LEAD_TRANS_ID,
            plot_id: 'plot-2',
            customer_name: 'คุณโอน สำเร็จแล้ว',
            crm_stage: 'transferred',
            contract_status: 'Transferred',
            booked_at: '2026-11-10T05:00:00+00:00',
            transferred_at: '2026-12-02T05:00:00+00:00',
            expected_transfer_date: null,
            sale_price: 3800000,
          },
        ];
      }
      return [];
    });

    mocks.rpc.mockImplementation(async (fnName: string, params: any) => {
      if (fnName === 'update_sale_expected_transfer_date') {
        return {
          data: {
            id: params.p_sale_id,
            expected_transfer_date: params.p_expected_transfer_date,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('allows Sales to edit expected transfer date in วางจองแล้ว and โอนกรรมสิทธิ์แล้ว tabs via confirm button + shared RPC', async () => {
    render(
      <MySalesWorkspace
        currentUser={{ id: 'u-sales', username: 'PIEW', role: 'Sales' }}
        projects={[{ id: 'p1', name: 'ไอลิน6' }]}
      />
    );

    // Switch to วางจองแล้ว tab
    const bookedTabBtn = await screen.findByRole('button', { name: /🏷️ วางจองแล้ว/ });
    fireEvent.click(bookedTabBtn);

    const input = (await screen.findByLabelText('วันคาดโอนของ คุณจอง ซื้อบ้าน')) as HTMLInputElement;
    expect(input.value).toBe('2026-12-20');

    // Changing date does NOT auto-save while scrolling/selecting
    fireEvent.change(input, { target: { value: '2026-12-28' } });
    expect(mocks.rpc).not.toHaveBeenCalledWith('update_sale_expected_transfer_date', expect.anything());

    // Cancel reverts draft without saving
    fireEvent.click(screen.getByLabelText('ยกเลิกวันคาดโอนของ คุณจอง ซื้อบ้าน'));
    expect(input.value).toBe('2026-12-20');
    expect(mocks.rpc).not.toHaveBeenCalledWith('update_sale_expected_transfer_date', expect.anything());

    // Change and explicitly click บันทึก -> calls shared SalesKanban RPC
    fireEvent.change(input, { target: { value: '2026-12-28' } });
    fireEvent.click(screen.getByLabelText('บันทึกวันคาดโอนของ คุณจอง ซื้อบ้าน'));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith('update_sale_expected_transfer_date', {
        p_sale_id: SALE_BOOKED_ID,
        p_expected_transfer_date: '2026-12-28',
      });
    });
    expect(mocks.leadUpdate).toHaveBeenCalledWith('leads', expect.objectContaining({ notes: expect.stringContaining('2026-12-28') }));

    // Also works on โอนกรรมสิทธิ์แล้ว tab
    fireEvent.click(screen.getByRole('button', { name: /🏡 โอนกรรมสิทธิ์แล้ว/ }));
    const transInput = (await screen.findByLabelText('วันคาดโอนของ คุณโอน สำเร็จแล้ว')) as HTMLInputElement;
    expect(transInput.value).toBe('');
    fireEvent.change(transInput, { target: { value: '2026-12-05' } });
    fireEvent.click(screen.getByLabelText('บันทึกวันคาดโอนของ คุณโอน สำเร็จแล้ว'));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith('update_sale_expected_transfer_date', {
        p_sale_id: SALE_TRANS_ID,
        p_expected_transfer_date: '2026-12-05',
      });
    });
  });

  it('shows read-only expected transfer date for Owner role', async () => {
    render(
      <MySalesWorkspace
        currentUser={{ id: 'u-owner', username: 'OWNER', role: 'Owner' }}
        projects={[{ id: 'p1', name: 'ไอลิน6' }]}
      />
    );

    const allTeamBtn = await screen.findByRole('button', { name: /ลูกค้าทั้งหมดในทีม/ });
    fireEvent.click(allTeamBtn);
    fireEvent.click(screen.getByRole('button', { name: /🏷️ วางจองแล้ว/ }));

    await screen.findByText('คุณจอง ซื้อบ้าน');
    expect(screen.queryByLabelText('วันคาดโอนของ คุณจอง ซื้อบ้าน')).toBeNull();
    expect(screen.getByText('2026-12-20')).toBeInTheDocument();
  });
});
