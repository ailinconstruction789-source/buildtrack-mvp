import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SalesDealStatusModal, { type SalesDealEditorModel } from '../SalesDealStatusModal';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  updates: [] as { table: string; payload: any }[],
  inserts: [] as { table: string; payload: any }[],
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: mocks.from,
    rpc: mocks.rpc,
  },
}));

vi.mock('@/lib/sales/customerDealReadClient', () => ({
  customerDealReadApi: { read: vi.fn() },
}));

const salesUser = { id: 'U1', username: 'PIEW', role: 'Sales' };

function makeTableHandler(
  state: {
    lead: any;
    sale: any;
    plot: any;
    history?: any[];
    saleUpdateResult?: { data?: any; error?: any };
    plotUpdateResult?: { data?: any; error?: any };
  }
) {
  return (table: string) => {
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      neq: () => chain,
      is: () => chain,
      order: () => chain,
      limit: () => {
        if (table === 'sales') return Promise.resolve({ data: state.sale ? [state.sale] : [], error: null });
        if (table === 'status_history') return Promise.resolve({ data: state.history || [], error: null });
        return Promise.resolve({ data: [], error: null });
      },
      single: () => {
        if (table === 'leads') return Promise.resolve({ data: state.lead, error: null });
        if (table === 'sales') return Promise.resolve({ data: state.sale, error: null });
        return Promise.resolve({ data: { id: 'row-1' }, error: null });
      },
      maybeSingle: () => {
        if (table === 'plots') return Promise.resolve({ data: state.plot, error: null });
        if (table === 'leads') return Promise.resolve({ data: state.lead, error: null });
        return Promise.resolve({ data: null, error: null });
      },
      update: (payload: any) => {
        mocks.updates.push({ table, payload });
        const customRes =
          table === 'sales' && state.saleUpdateResult
            ? state.saleUpdateResult
            : table === 'plots' && state.plotUpdateResult
            ? state.plotUpdateResult
            : { data: [{ id: state.sale?.id || state.plot?.id || state.lead?.id || 'row-1' }], error: null };
        const updChain: any = {
          eq: () => updChain,
          is: () => updChain,
          select: () => ({
            single: () => Promise.resolve({ data: { id: state.sale?.id || state.lead?.id || 'row-1' }, error: customRes.error || null }),
            then: (resolve: (v: unknown) => unknown) => Promise.resolve(customRes).then(resolve),
          }),
          then: (resolve: (v: unknown) => unknown) => Promise.resolve(customRes).then(resolve),
        };
        return updChain;
      },
      insert: (payload: any) => {
        mocks.inserts.push({ table, payload });
        const insChain: any = {
          select: () => ({
            single: () => Promise.resolve({ data: { id: 'hist-new' }, error: null }),
          }),
          then: (resolve: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve),
        };
        return insChain;
      },
    };
    return chain;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updates.length = 0;
  mocks.inserts.length = 0;
  mocks.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
});

afterEach(() => {
  cleanup();
});

describe('SalesDealStatusModal handover date support (Lead & Project Map)', () => {
  it('records custom handoverDate separately from transfer date when transitioning transferred -> handover', async () => {
    const state = {
      lead: {
        id: 'L1',
        customer_name: 'กาญจนาวดี หงษ์ทอง',
        phone: '0812345678',
        occupation: '',
        agent_name: 'PIEW',
        status: 'Transferred',
        crm_status: 'โอนกรรมสิทธิ์แล้ว',
        notes: '',
        project_name: 'โยริว',
        interested_plot_id: 'YR-39',
        interested_plot_name: '39',
        transferred_date: '2026-11-13T05:00:00Z',
        updated_at: '2026-11-13T05:00:00Z',
      },
      sale: {
        id: 'S1',
        lead_id: 'L1',
        plot_id: 'YR-39',
        crm_stage: 'transferred',
        contract_status: 'Transferred',
        sale_price: 2080000,
        land_office_price: 2200000,
        bank_name: 'กสิกรไทย',
        payment_method: 'mortgage',
        transferred_at: '2026-11-13T05:00:00Z',
        crm_handover_at: null,
        updated_at: '2026-11-13T05:00:00Z',
      },
      plot: { id: 'YR-39', handover_completed_at: null },
      history: [],
    };
    mocks.from.mockImplementation(makeTableHandler(state));

    const onSaved = vi.fn();
    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L1', saleId: 'S1' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    const stageSelect = await screen.findByRole('combobox', { name: 'สถานะหลังจอง' });
    await waitFor(() => expect(stageSelect).not.toBeDisabled());

    fireEvent.change(stageSelect, { target: { value: 'handover' } });

    const handoverInput = await screen.findByLabelText('วันที่รับมอบบ้าน');
    fireEvent.change(handoverInput, { target: { value: '2026-11-20' } });
    fireEvent.click(screen.getByLabelText('ยืนยันรายการ'));
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());

    const saleUpdate = mocks.updates.find(u => u.table === 'sales');
    expect(saleUpdate?.payload).toMatchObject({
      crm_stage: 'handover',
      contract_status: 'Transferred',
    });
    expect(saleUpdate?.payload.crm_handover_at).toContain('2026-11-20');
    expect(saleUpdate?.payload.transferred_at).toBeUndefined();

    const plotUpdate = mocks.updates.find(u => u.table === 'plots');
    expect(plotUpdate?.payload).toMatchObject({
      handover_status: 'completed',
    });
    expect(plotUpdate?.payload.handover_completed_at).toContain('2026-11-20');

    const leadUpdate = mocks.updates.find(u => u.table === 'leads');
    expect(leadUpdate?.payload.notes).toContain('วันที่รับมอบบ้าน: 2026-11-20');
    expect(leadUpdate?.payload.transferred_date).toBeUndefined();
  });

  it('allows setting or editing handoverDate on an already-handed-over deal in Lead modal without unlocking stage', async () => {
    const state = {
      lead: {
        id: 'L2',
        customer_name: 'กาญจนาวดี หงษ์ทอง',
        phone: '',
        occupation: '',
        agent_name: 'PIEW',
        status: 'Transferred',
        crm_status: 'ส่งมอบบ้านแล้ว',
        notes: 'เดิม',
        project_name: 'โยริว',
        interested_plot_id: 'YR-39',
        interested_plot_name: '39',
        transferred_date: '2026-11-13T05:00:00Z',
        updated_at: '2026-11-13T05:00:00Z',
      },
      sale: {
        id: 'S2',
        lead_id: 'L2',
        plot_id: 'YR-39',
        crm_stage: 'handover',
        contract_status: 'Transferred',
        sale_price: 2080000,
        land_office_price: 2200000,
        bank_name: 'กสิกรไทย',
        payment_method: 'mortgage',
        transferred_at: '2026-11-13T05:00:00Z',
        crm_handover_at: null,
        updated_at: '2026-11-13T05:00:00Z',
      },
      plot: { id: 'YR-39', handover_completed_at: null },
      history: [],
    };
    mocks.from.mockImplementation(makeTableHandler(state));

    const onSaved = vi.fn();
    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L2', saleId: 'S2', crmStage: 'handover' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    const handoverInput = await screen.findByLabelText('วันที่รับมอบบ้าน');
    expect(handoverInput).toBeEnabled();
    expect(screen.queryByRole('combobox', { name: 'สถานะหลังจอง' })).not.toBeInTheDocument();

    fireEvent.change(handoverInput, { target: { value: '2026-11-25' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกวันที่รับมอบบ้าน' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('บันทึกวันที่รับมอบบ้าน (2026-11-25) เรียบร้อยแล้ว'));

    const saleUpdate = mocks.updates.find(u => u.table === 'sales');
    expect(saleUpdate?.payload.crm_handover_at).toContain('2026-11-25');
    expect(saleUpdate?.payload.crm_stage).toBeUndefined();

    const plotUpdate = mocks.updates.find(u => u.table === 'plots');
    expect(plotUpdate?.payload.handover_completed_at).toContain('2026-11-25');
    expect(plotUpdate?.payload.handover_status).toBe('completed');
  });

  it('exposes handoverDate and saveHandoverDate to renderEditor (Project Map) for already-handed-over deals', async () => {
    const state = {
      lead: {
        id: 'L3',
        customer_name: 'กาญจนาวดี หงษ์ทอง',
        status: 'Transferred',
        crm_status: 'ส่งมอบบ้านแล้ว',
        project_name: 'โยริว',
        interested_plot_id: 'YR-39',
        transferred_date: '2026-11-13T05:00:00Z',
        updated_at: '2026-11-13T05:00:00Z',
      },
      sale: {
        id: 'S3',
        lead_id: 'L3',
        plot_id: 'YR-39',
        crm_stage: 'handover',
        contract_status: 'Transferred',
        transferred_at: '2026-11-13T05:00:00Z',
        crm_handover_at: '2026-11-18T05:00:00Z',
        updated_at: '2026-11-18T05:00:00Z',
      },
      plot: { id: 'YR-39', handover_completed_at: '2026-11-18T05:00:00Z' },
      history: [{ id: 'h1', created_at: '2026-11-18T05:00:00Z' }],
    };
    mocks.from.mockImplementation(makeTableHandler(state));

    const captured: { editor: SalesDealEditorModel | null } = { editor: null };
    const onSaved = vi.fn();

    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L3', saleId: 'S3', crmStage: 'handover' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
        renderEditor={editor => {
          captured.editor = editor;
          return (
            <div>
              <input
                aria-label="วันที่รับมอบบ้าน"
                type="date"
                value={editor.handoverDate}
                disabled={!editor.canEditHandoverDate}
                onChange={e => editor.setHandoverDate(e.target.value)}
              />
              <button type="button" onClick={() => void editor.saveHandoverDate()}>
                บันทึกวันรับมอบ
              </button>
            </div>
          );
        }}
      />
    );

    const input = await screen.findByLabelText('วันที่รับมอบบ้าน') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('2026-11-18'));
    expect(captured.editor?.lockReason).toBe('terminal_stage');
    expect(captured.editor?.canEditHandoverDate).toBe(true);

    fireEvent.change(input, { target: { value: '2026-11-22' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกวันรับมอบ' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(mocks.updates.find(u => u.table === 'sales')?.payload.crm_handover_at).toContain('2026-11-22');
    expect(mocks.updates.find(u => u.table === 'status_history')?.payload.created_at).toContain('2026-11-22');
  });

  it('persists handoverDate via plots.handover_completed_at when direct sales update is sealed by cutover guard', async () => {
    const state = {
      lead: {
        id: 'L4',
        customer_name: 'กาญจนาวดี หงษ์ทอง',
        status: 'Transferred',
        crm_status: 'ส่งมอบบ้านแล้ว',
        project_name: 'โยริว',
        interested_plot_id: 'YR-39',
        transferred_date: '2026-11-13T05:00:00Z',
        updated_at: '2026-11-13T05:00:00Z',
      },
      sale: {
        id: 'S4',
        lead_id: null,
        plot_id: 'YR-39',
        booking_route: 'legacy_import',
        crm_stage: 'handover',
        contract_status: 'Transferred',
        transferred_at: '2026-11-13T05:00:00Z',
        crm_handover_at: null,
        updated_at: '2026-11-13T05:00:00Z',
      },
      plot: { id: 'YR-39', handover_completed_at: null },
      history: [],
      saleUpdateResult: { data: null, error: { message: 'EXTERNAL_CUTOVER_SALES_SEALED' } },
      plotUpdateResult: { data: [{ id: 'YR-39' }], error: null },
    };
    mocks.from.mockImplementation(makeTableHandler(state));

    const captured: { editor: SalesDealEditorModel | null } = { editor: null };
    const onSaved = vi.fn();

    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L4', saleId: 'S4', crmStage: 'handover' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
        renderEditor={editor => {
          captured.editor = editor;
          return (
            <div>
              <input
                aria-label="วันที่รับมอบบ้าน"
                type="date"
                value={editor.handoverDate}
                onChange={e => editor.setHandoverDate(e.target.value)}
              />
              <button type="button" onClick={() => void editor.saveHandoverDate()}>
                บันทึกวันรับมอบ
              </button>
              {editor.error && <p role="alert">{editor.error}</p>}
            </div>
          );
        }}
      />
    );

    const input = await screen.findByLabelText('วันที่รับมอบบ้าน') as HTMLInputElement;
    await waitFor(() => expect(captured.editor?.canEditHandoverDate).toBe(true));
    // Already-handed-over deal with no DB handover date should NOT fake today's date as savedHandoverDate
    expect(captured.editor?.savedHandoverDate).toBe('');
    expect(input.value).toBe('');

    fireEvent.change(input, { target: { value: '2026-11-28' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกวันรับมอบ' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('บันทึกวันที่รับมอบบ้าน (2026-11-28) เรียบร้อยแล้ว'));
    expect(mocks.updates.find(u => u.table === 'plots')?.payload.handover_completed_at).toContain('2026-11-28');
    expect(captured.editor?.savedHandoverDate).toBe('2026-11-28');
  });

  it('surfaces a visible error instead of faking success when neither sales nor plots can be updated', async () => {
    const state = {
      lead: {
        id: 'L5',
        customer_name: 'ลูกค้าทดสอบ',
        status: 'Transferred',
        crm_status: 'ส่งมอบบ้านแล้ว',
        project_name: 'โยริว',
        interested_plot_id: 'YR-39',
        transferred_date: '2026-11-13T05:00:00Z',
        updated_at: '2026-11-13T05:00:00Z',
      },
      sale: {
        id: 'S5',
        lead_id: 'L5',
        plot_id: 'YR-39',
        crm_stage: 'handover',
        contract_status: 'Transferred',
        transferred_at: '2026-11-13T05:00:00Z',
        crm_handover_at: null,
        updated_at: '2026-11-13T05:00:00Z',
      },
      plot: { id: 'YR-39', handover_completed_at: null },
      history: [],
      saleUpdateResult: { data: [], error: null },
      plotUpdateResult: { data: [], error: null },
    };
    mocks.from.mockImplementation(makeTableHandler(state));

    const onSaved = vi.fn();
    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L5', saleId: 'S5', crmStage: 'handover' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    const handoverInput = await screen.findByLabelText('วันที่รับมอบบ้าน');
    fireEvent.change(handoverInput, { target: { value: '2026-11-29' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกวันที่รับมอบบ้าน' }));

    const alertEl = await screen.findByRole('alert');
    expect(alertEl.textContent).toContain('ไม่มีสิทธิ์อัปเดตตาราง sales');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('allows Sales to transition an unlinked legacy_import sale to handover via update_sale_handover_date RPC when direct sales.update returns 0 rows', async () => {
    const state = {
      lead: {
        id: 'L6',
        customer_name: 'ลูกค้า Legacy Handover',
        phone: '0891234567',
        occupation: '',
        agent_name: 'PIEW',
        status: 'Transferred',
        crm_status: 'โอนกรรมสิทธิ์แล้ว',
        notes: '',
        project_name: 'ไอลิน6',
        interested_plot_id: 'AL6-30',
        interested_plot_name: '30',
        transferred_date: '2026-11-13T05:00:00Z',
        updated_at: '2026-11-13T05:00:00Z',
      },
      sale: {
        id: 'S6',
        lead_id: null,
        plot_id: 'AL6-30',
        booking_route: 'legacy_import',
        crm_stage: 'transferred',
        contract_status: 'Transferred',
        sale_price: 3500000,
        land_office_price: 3600000,
        bank_name: 'กสิกรไทย',
        payment_method: 'mortgage',
        transferred_at: '2026-11-13T05:00:00Z',
        crm_handover_at: null,
        updated_at: '2026-11-13T05:00:00Z',
      },
      plot: { id: 'AL6-30', handover_completed_at: null },
      history: [],
      saleUpdateResult: { data: [], error: null },
      plotUpdateResult: { data: [], error: null },
    };
    mocks.from.mockImplementation(makeTableHandler(state));
    mocks.rpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'update_sale_handover_date') {
        return { data: { sale_id: 'S6', plot_id: 'AL6-30', crm_stage: 'handover', handover_date: '2026-12-16', plot_updated: true }, error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    });

    const onSaved = vi.fn();
    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L6', saleId: 'S6' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    const stageSelect = await screen.findByRole('combobox', { name: 'สถานะหลังจอง' });
    await waitFor(() => expect(stageSelect).not.toBeDisabled());

    fireEvent.change(stageSelect, { target: { value: 'handover' } });
    const handoverInput = await screen.findByLabelText('วันที่รับมอบบ้าน');
    fireEvent.change(handoverInput, { target: { value: '2026-12-16' } });
    fireEvent.click(screen.getByLabelText('ยืนยันรายการ'));
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(mocks.rpc).toHaveBeenCalledWith('update_sale_handover_date', {
      p_sale_id: 'S6',
      p_handover_date: '2026-12-16',
    });
  });

  it('allows Sales to edit handover date via update_sale_handover_date RPC without requiring direct plots write RLS', async () => {
    const state = {
      lead: {
        id: 'L7',
        customer_name: 'ลูกค้า แก้วันรับมอบ',
        status: 'Transferred',
        crm_status: 'ส่งมอบบ้านแล้ว',
        project_name: 'ไอลิน6',
        interested_plot_id: 'AL6-31',
        transferred_date: '2026-11-13T05:00:00Z',
        updated_at: '2026-11-13T05:00:00Z',
      },
      sale: {
        id: 'S7',
        lead_id: null,
        plot_id: 'AL6-31',
        booking_route: 'legacy_import',
        crm_stage: 'handover',
        contract_status: 'Transferred',
        transferred_at: '2026-11-13T05:00:00Z',
        crm_handover_at: '2026-12-01T05:00:00Z',
        updated_at: '2026-12-01T05:00:00Z',
      },
      plot: { id: 'AL6-31', handover_completed_at: '2026-12-01T05:00:00Z' },
      history: [],
      saleUpdateResult: { data: [], error: null },
      plotUpdateResult: { data: [], error: null },
    };
    mocks.from.mockImplementation(makeTableHandler(state));
    mocks.rpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'update_sale_handover_date') {
        return { data: { sale_id: 'S7', plot_id: 'AL6-31', crm_stage: 'handover', handover_date: '2026-12-16', plot_updated: true }, error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    });

    const onSaved = vi.fn();
    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L7', saleId: 'S7', crmStage: 'handover' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    const handoverInput = await screen.findByLabelText('วันที่รับมอบบ้าน');
    fireEvent.change(handoverInput, { target: { value: '2026-12-16' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกวันที่รับมอบบ้าน' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('บันทึกวันที่รับมอบบ้าน (2026-12-16) เรียบร้อยแล้ว'));
    expect(mocks.rpc).toHaveBeenCalledWith('update_sale_handover_date', {
      p_sale_id: 'S7',
      p_handover_date: '2026-12-16',
    });
    // Should not attempt unnecessary direct plots.update when RPC already updated plots
    expect(mocks.updates.filter((u) => u.table === 'plots')).toHaveLength(0);
  });
});
