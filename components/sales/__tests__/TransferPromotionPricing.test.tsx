import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SalesDealStatusModal, { type SalesDealEditorModel } from '../SalesDealStatusModal';
import TransferPromotionPricingPanel from '../TransferPromotionPricingPanel';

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
const ownerUser = { id: 'U2', username: 'BOSS', role: 'Owner' };

function makeTableHandler(state: {
  lead: any;
  sale: any;
  plot: any;
  promos: any[];
  history?: any[];
  salesUpdateEmpty?: boolean;
}) {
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
      then: (resolve: (v: unknown) => unknown) => {
        if (table === 'plot_promotions') {
          return Promise.resolve({ data: state.promos, error: null }).then(resolve);
        }
        return Promise.resolve({ data: [], error: null }).then(resolve);
      },
      update: (payload: any) => {
        mocks.updates.push({ table, payload });
        const emptySales = table === 'sales' && state.salesUpdateEmpty;
        const customRes = emptySales
          ? { data: [], error: null }
          : { data: [{ id: state.sale?.id || state.plot?.id || state.lead?.id || 'row-1' }], error: null };
        const updChain: any = {
          eq: () => updChain,
          is: () => updChain,
          select: () => ({
            single: () => Promise.resolve(emptySales ? { data: null, error: null } : { data: { id: state.sale?.id || state.lead?.id || 'row-1' }, error: null }),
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
            single: () => Promise.resolve({ data: { id: 'new-1' }, error: null }),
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

describe('Transfer promotions display, net price calculation, and post-handover price editing', () => {
  it('displays booking discounts, freebies, transfer-day promos and calculates net price with extra transfer discount', async () => {
    const state = {
      lead: {
        id: 'L1',
        customer_name: 'คุณสมชาย',
        phone: '0812345678',
        occupation: '',
        agent_name: 'PIEW',
        status: 'Contracted',
        crm_status: 'Transfer Pending — รอโอน',
        notes: '',
        project_name: 'ไอลิน6',
        interested_plot_id: 'AL6-10',
        interested_plot_name: '10',
        booking_date: '2026-11-01T05:00:00Z',
        updated_at: '2026-11-10T05:00:00Z',
      },
      sale: {
        id: 'S1',
        lead_id: 'L1',
        plot_id: 'AL6-10',
        crm_stage: 'transfer_pending',
        contract_status: 'Contracted',
        sale_price: 3500000,
        land_office_price: 3600000,
        bank_name: 'กสิกรไทย',
        payment_method: 'mortgage',
        updated_at: '2026-11-10T05:00:00Z',
      },
      plot: { id: 'AL6-10', selling_price: 3600000, handover_completed_at: null },
      promos: [
        {
          id: 'p-book',
          plot_id: 'AL6-10',
          category: 'ส่วนลดวันจอง',
          item_name: 'ส่วนลดเงินสดจองภายใน 72 ชม.',
          cash_value: 100000,
          remarks: '[ส่วนลดวันจอง] หักตอนจอง ฿100,000 บาท',
          status: 'installed',
        },
        {
          id: 'p-free',
          plot_id: 'AL6-10',
          category: 'ของแถม',
          item_name: 'แอร์ห้องนอน 12,000 BTU',
          quantity: 2,
          status: 'pending',
        },
        {
          id: 'p-tr',
          plot_id: 'AL6-10',
          category: 'โปรโอน',
          item_name: 'ส่วนลดโอนภายใน 30 วัน',
          condition_label: 'โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง',
          cash_value: 50000,
          claim_mode: 'cash',
          status: 'pending',
        },
      ],
    };
    mocks.from.mockImplementation(makeTableHandler(state));

    const onSaved = vi.fn();
    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L1', saleId: 'S1', bookingDate: '2026-11-01' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    const stageSelect = await screen.findByRole('combobox', { name: 'สถานะหลังจอง' });
    await waitFor(() => expect(stageSelect).not.toBeDisabled());
    fireEvent.change(stageSelect, { target: { value: 'transferred' } });

    // Shows booking discount (not double-deducted), freebies, and transfer-day promo
    expect(await screen.findByText(/ส่วนลดเงินสดจองภายใน 72 ชม\./)).toBeInTheDocument();
    expect(screen.getByText(/หักรวมในราคาตกลงแล้ว/)).toBeInTheDocument();
    expect(screen.getByText('แอร์ห้องนอน 12,000 BTU')).toBeInTheDocument();
    expect(screen.getByText(/ส่วนลดโอนภายใน 30 วัน/)).toBeInTheDocument();

    // Set transfer date within 30 days of booking (2026-11-01) -> promo becomes eligible
    fireEvent.change(screen.getByLabelText('วันที่ทำรายการ'), { target: { value: '2026-11-20' } });

    // Apply transfer-day discount (฿50,000) + extra transfer discount (฿20,000)
    fireEvent.click(await screen.findByRole('button', { name: /หักส่วนลด ฿50,000 จากราคาขาย/ }));
    fireEvent.change(screen.getByLabelText('ส่วนลดพิเศษเพิ่มเติม ณ วันโอน (บาท)'), { target: { value: '20000' } });
    fireEvent.change(screen.getByLabelText('รายละเอียดส่วนลดเพิ่มเติม'), { target: { value: 'ช่วยค่าโอนพิเศษ' } });

    // Net price = 3,500,000 - 50,000 - 20,000 = 3,430,000 (booking discount 100,000 NOT double-deducted!)
    const summary = screen.getByTestId('transfer-net-price-summary');
    expect(summary.textContent).toContain('3,430,000');

    // Confirm and save
    fireEvent.click(screen.getByLabelText('ยืนยันรายการ'));
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());

    const saleUpdate = mocks.updates.find((u) => u.table === 'sales');
    expect(saleUpdate?.payload.sale_price).toBe(3430000);

    const leadUpdate = mocks.updates.find((u) => u.table === 'leads');
    expect(leadUpdate?.payload.notes).toContain('ช่วยค่าโอนพิเศษ');
    expect(leadUpdate?.payload.notes).toContain('20,000');

    const extraPromoInsert = mocks.inserts.find((i) => i.table === 'plot_promotions');
    expect(extraPromoInsert).toBeDefined();
  });

  it('allows Sales/Admin to edit transfer price and add retroactive discount on already-handed-over deals (Lead & Project Map)', async () => {
    const state = {
      lead: {
        id: 'L2',
        customer_name: 'กาญจนาวดี หงษ์ทอง',
        status: 'Handover',
        crm_status: 'Handover — ส่งมอบบ้านแล้ว',
        project_name: 'โยริว',
        interested_plot_id: 'YR-39',
        transferred_date: '2026-11-13T05:00:00Z',
        notes: 'เดิม',
        updated_at: '2026-11-25T05:00:00Z',
      },
      sale: {
        id: 'S2',
        lead_id: 'L2',
        plot_id: 'YR-39',
        crm_stage: 'handover',
        contract_status: 'Transferred',
        sale_price: 2080000,
        land_office_price: 2200000,
        transferred_at: '2026-11-13T05:00:00Z',
        crm_handover_at: '2026-11-25T05:00:00Z',
        updated_at: '2026-11-25T05:00:00Z',
      },
      plot: { id: 'YR-39', selling_price: 2150000, handover_completed_at: '2026-11-25T05:00:00Z' },
      promos: [
        { id: 'p-1', plot_id: 'YR-39', category: 'ของแถม', item_name: 'ฟรีค่าโอน', status: 'installed' },
      ],
    };
    mocks.from.mockImplementation(makeTableHandler(state));

    const captured: { editor: SalesDealEditorModel | null } = { editor: null };
    const onSaved = vi.fn();

    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L2', saleId: 'S2', crmStage: 'handover' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
        renderEditor={(editor) => {
          captured.editor = editor;
          return (
            <TransferPromotionPricingPanel
              price={editor.draft.price}
              landOfficePrice={editor.draft.landOfficePrice || ''}
              plotSellingPrice={editor.plotSellingPrice}
              eventDate={editor.eventDate}
              partitionedPromos={editor.partitionedPromos}
              transferPromoDecisions={editor.transferPromoDecisions}
              onDecisionChange={editor.onTransferPromoDecisionChange}
              transferPromoOverrideReasons={editor.transferPromoOverrideReasons}
              onOverrideReasonChange={editor.onTransferPromoOverrideReasonChange}
              appliedTransferDiscountIds={editor.appliedTransferDiscountIds}
              onToggleApplyTransferDiscount={editor.onToggleApplyTransferDiscount}
              extraTransferDiscount={editor.extraTransferDiscount}
              onExtraTransferDiscountChange={editor.onExtraTransferDiscountChange}
              extraTransferDiscountNote={editor.extraTransferDiscountNote}
              onExtraTransferDiscountNoteChange={editor.onExtraTransferDiscountNoteChange}
              appliedTransferDiscountTotal={editor.appliedTransferDiscountTotal}
              appliedExtraDiscount={editor.appliedExtraDiscount}
              isHandoverStage={true}
              showPriceInputs={true}
              onPriceChange={(val) => editor.setDraft({ ...editor.draft, price: val })}
              onLandOfficePriceChange={(val) => editor.setDraft({ ...editor.draft, landOfficePrice: val })}
              canSaveStandalone={editor.canEditTransferPricing}
              savingStandalone={editor.savingTransferPricing}
              onSaveStandalone={() => void editor.saveTransferPricing()}
            />
          );
        }}
      />
    );

    await waitFor(() => expect(captured.editor?.canEditTransferPricing).toBe(true));
    expect(await screen.findByText('ฟรีค่าโอน')).toBeInTheDocument();

    // Add retroactive extra discount of 30,000 -> price drops from 2,080,000 to 2,050,000
    fireEvent.change(screen.getByLabelText('ส่วนลดพิเศษเพิ่มเติม ณ วันโอน (บาท)'), { target: { value: '30000' } });
    fireEvent.change(screen.getByLabelText('รายละเอียดส่วนลดเพิ่มเติม'), { target: { value: 'ส่วนลดเพิ่มเติมหลังโอน' } });
    fireEvent.change(screen.getByLabelText('ราคา ทด.13 (หลังโอน)'), { target: { value: '2180000' } });

    fireEvent.click(screen.getByRole('button', { name: /บันทึกราคาโอน \/ ส่วนลด/ }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.stringContaining('2,050,000')));

    const saleUpdate = mocks.updates.find((u) => u.table === 'sales');
    expect(saleUpdate?.payload.sale_price).toBe(2050000);
    expect(saleUpdate?.payload.land_office_price).toBe(2180000);
    // Stage remains untouched
    expect(saleUpdate?.payload.crm_stage).toBeUndefined();
  });

  it('keeps post-handover pricing read-only for Owner role', async () => {
    const state = {
      lead: {
        id: 'L3',
        customer_name: 'ลูกค้าทดสอบ',
        status: 'Handover',
        crm_status: 'Handover — ส่งมอบบ้านแล้ว',
        project_name: 'โยริว',
        interested_plot_id: 'YR-39',
      },
      sale: {
        id: 'S3',
        lead_id: 'L3',
        plot_id: 'YR-39',
        crm_stage: 'handover',
        contract_status: 'Transferred',
        sale_price: 2080000,
      },
      plot: { id: 'YR-39', selling_price: 2150000 },
      promos: [],
    };
    mocks.from.mockImplementation(makeTableHandler(state));

    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L3', saleId: 'S3', crmStage: 'handover' }}
        currentUser={ownerUser}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    );

    await screen.findByText(/รายการนี้ดูรายละเอียดได้ตามสิทธิ์เดิม/);
    expect(screen.queryByRole('button', { name: /บันทึกราคาโอน/ })).not.toBeInTheDocument();
  });

  it('auto-deducts cash discount on clicking อนุมัติสิทธิ์ (even if previously approved without deducting) and prevents double-deduction once stamped', async () => {
    const state = {
      lead: {
        id: 'L4',
        customer_name: 'คุณลูกค้า โปรโอน 7 วัน',
        phone: '0899999999',
        occupation: '',
        agent_name: 'PIEW',
        status: 'Transferred',
        crm_status: 'Transferred — โอนกรรมสิทธิ์แล้ว',
        notes: '',
        project_name: 'ไอลิน6',
        interested_plot_id: 'AL6-20',
        interested_plot_name: '20',
        transferred_date: '2026-11-30T05:00:00Z',
        updated_at: '2026-11-30T05:00:00Z',
      },
      sale: {
        id: 'S4',
        lead_id: 'L4',
        plot_id: 'AL6-20',
        crm_stage: 'transferred',
        contract_status: 'Transferred',
        sale_price: 3804000,
        land_office_price: 4040000,
        bank_name: 'กสิกรไทย',
        payment_method: 'mortgage',
        transferred_at: '2026-11-30T05:00:00Z',
        updated_at: '2026-11-30T05:00:00Z',
      },
      plot: { id: 'AL6-20', selling_price: 3954000, handover_completed_at: null },
      promos: [
        {
          id: 'p-tr-20k',
          plot_id: 'AL6-20',
          category: 'ส่วนลดโปรโมชั่น',
          item_name: 'ส่วนลดไม่รับ โปรโอนหลังอนุมัติ 7 วัน (บ้านสองชั้น)',
          condition_label: 'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
          cash_value: 20000,
          claim_mode: 'discount',
          status: 'installed',
          // Previously approved without deducting from sale_price
          remarks: 'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ | เงื่อนไขวันโอน ฿20,000 บาท [อนุมัติสิทธิ์วันโอน 30 พ.ย. 2569 โดย PIEW]',
        },
        {
          id: 'p-tr-already-deducted',
          plot_id: 'AL6-20',
          category: 'ส่วนลดโปรโมชั่น',
          item_name: 'ส่วนลดโอนที่หักไปแล้ว',
          condition_label: 'โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง',
          cash_value: 10000,
          claim_mode: 'discount',
          status: 'installed',
          remarks: 'โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง | เงื่อนไขวันโอน ฿10,000 บาท [อนุมัติสิทธิ์วันโอน 30 พ.ย. 2569 โดย PIEW] [หักจากราคาขายแล้ว -฿10,000]',
        },
      ],
    };
    mocks.from.mockImplementation(makeTableHandler(state));

    const onSaved = vi.fn();
    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L4', saleId: 'S4' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    // Wait for promos to load
    expect(await screen.findByText(/ส่วนลดไม่รับ โปรโอนหลังอนุมัติ 7 วัน/)).toBeInTheDocument();
    // Already-deducted promo shows badge and NO deduction button
    expect(screen.getByText(/✓ หักจากราคาขายแล้ว \(-฿10,000\)/)).toBeInTheDocument();
    // Previously-approved-but-not-yet-deducted 20,000 promo still shows deduct button
    expect(screen.getByRole('button', { name: /หักส่วนลด ฿20,000 จากราคาขาย/ })).toBeInTheDocument();

    // Clicking ✅ อนุมัติสิทธิ์ on the 20,000 promo automatically deducts 20,000: 3,804,000 -> 3,784,000
    const approveButtons = screen.getAllByRole('button', { name: /อนุมัติสิทธิ์/ });
    fireEvent.click(approveButtons[0]);
    expect(screen.getByTestId('transfer-net-price-summary').textContent).toContain('3,784,000');

    // Clicking ❌ ตัดสิทธิ์ automatically restores 3,804,000
    const forfeitButtons = screen.getAllByRole('button', { name: /ตัดสิทธิ์/ });
    fireEvent.click(forfeitButtons[0]);
    expect(screen.getByTestId('transfer-net-price-summary').textContent).toContain('3,804,000');

    // Click ✅ อนุมัติสิทธิ์ again -> 3,784,000, then save
    fireEvent.click(approveButtons[0]);
    expect(screen.getByTestId('transfer-net-price-summary').textContent).toContain('3,784,000');

    // Clicking ✅ อนุมัติสิทธิ์ on the already-deducted 10,000 promo must NOT double-deduct
    fireEvent.click(approveButtons[1]);
    expect(screen.getByTestId('transfer-net-price-summary').textContent).toContain('3,784,000');

    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());

    const saleUpdate = mocks.updates.find((u) => u.table === 'sales');
    expect(saleUpdate?.payload.sale_price).toBe(3784000);

    const promoUpdates = mocks.updates.filter((u) => u.table === 'plot_promotions');
    const updated20k = promoUpdates.find((u) => String(u.payload?.remarks || '').includes('20,000'));
    expect(updated20k?.payload.remarks).toContain('[หักจากราคาขายแล้ว -฿20,000]');
  });

  it('detects 0-row legacy_import sales update, falls back to ensure_lead_sale_record RPC, and hides re-deduct button on stamped promos', async () => {
    const state = {
      lead: {
        id: 'L5',
        customer_name: 'คุณลูกค้า Legacy Import',
        phone: '0811111111',
        occupation: '',
        agent_name: 'PIEW',
        status: 'Transferred',
        crm_status: 'Transferred — โอนกรรมสิทธิ์แล้ว',
        notes: '',
        project_name: 'ไอลิน6',
        interested_plot_id: 'AL6-21',
        interested_plot_name: '21',
        transferred_date: '2026-11-30T05:00:00Z',
        updated_at: '2026-11-30T05:00:00Z',
      },
      sale: {
        id: 'S5',
        lead_id: 'L5',
        plot_id: 'AL6-21',
        booking_route: 'legacy_import',
        crm_stage: 'transferred',
        contract_status: 'Transferred',
        sale_price: 3804000,
        land_office_price: 4040000,
        bank_name: 'กสิกรไทย',
        payment_method: 'mortgage',
        transferred_at: '2026-11-30T05:00:00Z',
        updated_at: '2026-11-30T05:00:00Z',
      },
      plot: { id: 'AL6-21', selling_price: 3954000, handover_completed_at: null },
      promos: [
        {
          id: 'p-not-deducted',
          plot_id: 'AL6-21',
          category: 'ส่วนลดโปรโมชั่น',
          item_name: 'ส่วนลดไม่รับ โปรโอนหลังอนุมัติ 7 วัน (บ้านสองชั้น)',
          condition_label: 'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
          cash_value: 20000,
          claim_mode: 'discount',
          status: 'installed',
          remarks: 'เงื่อนไขวันโอน ฿20,000 บาท',
        },
        {
          id: 'p-already-stamped',
          plot_id: 'AL6-21',
          category: 'ส่วนลดโปรโมชั่น',
          item_name: 'ส่วนลดวันโอนที่หักไปแล้ว',
          condition_label: 'โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง',
          cash_value: 10000,
          claim_mode: 'discount',
          status: 'installed',
          remarks: 'เงื่อนไขวันโอน ฿10,000 บาท [อนุมัติสิทธิ์วันโอน 30 พ.ย. 2569 โดย PIEW] [หักจากราคาขายแล้ว -฿10,000]',
        },
      ],
      salesUpdateEmpty: true,
    };
    mocks.from.mockImplementation(makeTableHandler(state));
    mocks.rpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'ensure_lead_sale_record') {
        return { data: { sale_id: 'S5' }, error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    });

    const onSaved = vi.fn();
    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L5', saleId: 'S5' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    expect(await screen.findByText(/✓ หักจากราคาขายแล้ว \(-฿10,000\)/)).toBeInTheDocument();
    // No re-deduct button should exist to prevent accidental double-deduction
    expect(screen.queryByRole('button', { name: 'หักอีกครั้ง' })).not.toBeInTheDocument();

    // Approve the un-deducted 20,000 promo -> 3,804,000 -> 3,784,000
    const approveButtons = screen.getAllByRole('button', { name: /อนุมัติสิทธิ์/ });
    fireEvent.click(approveButtons[0]);
    expect(screen.getByTestId('transfer-net-price-summary').textContent).toContain('3,784,000');

    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());

    expect(mocks.rpc).toHaveBeenCalledWith(
      'ensure_lead_sale_record',
      expect.objectContaining({
        p_lead_id: 'L5',
        p_plot_id: 'AL6-21',
        p_sale_price: 3784000,
        p_stage: 'transferred',
      })
    );
  });

  it('aborts and does NOT stamp plot_promotions when all sales update paths fail (0 rows + no RPC)', async () => {
    const state = {
      lead: {
        id: 'L6',
        customer_name: 'คุณลูกค้า สิทธิ์ถูกบล็อก',
        phone: '0822222222',
        occupation: '',
        agent_name: 'PIEW',
        status: 'Transferred',
        crm_status: 'Transferred — โอนกรรมสิทธิ์แล้ว',
        notes: '',
        project_name: 'ไอลิน6',
        interested_plot_id: 'AL6-22',
        interested_plot_name: '22',
        transferred_date: '2026-11-30T05:00:00Z',
        updated_at: '2026-11-30T05:00:00Z',
      },
      sale: {
        id: 'S6',
        lead_id: null,
        plot_id: 'AL6-22',
        booking_route: 'legacy_import',
        crm_stage: 'transferred',
        contract_status: 'Transferred',
        sale_price: 3804000,
        land_office_price: 4040000,
        bank_name: 'กสิกรไทย',
        payment_method: 'mortgage',
        transferred_at: '2026-11-30T05:00:00Z',
        updated_at: '2026-11-30T05:00:00Z',
      },
      plot: { id: 'AL6-22', selling_price: 3954000, handover_completed_at: null },
      promos: [
        {
          id: 'p-blocked',
          plot_id: 'AL6-22',
          category: 'ส่วนลดโปรโมชั่น',
          item_name: 'ส่วนลดไม่รับ โปรโอนหลังอนุมัติ 7 วัน (บ้านสองชั้น)',
          condition_label: 'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
          cash_value: 20000,
          claim_mode: 'discount',
          status: 'installed',
          remarks: 'เงื่อนไขวันโอน ฿20,000 บาท',
        },
      ],
      salesUpdateEmpty: true,
    };
    mocks.from.mockImplementation(makeTableHandler(state));

    const onSaved = vi.fn();
    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L6', saleId: 'S6' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    expect(await screen.findByText(/ส่วนลดไม่รับ โปรโอนหลังอนุมัติ 7 วัน/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /อนุมัติสิทธิ์/ }));
    expect(screen.getByTestId('transfer-net-price-summary').textContent).toContain('3,784,000');

    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/ไม่พบรายการขายหรือไม่มีสิทธิ์อัปเดต/);
    expect(onSaved).not.toHaveBeenCalled();
    // plot_promotions MUST NOT have been falsely stamped!
    expect(mocks.updates.filter((u) => u.table === 'plot_promotions')).toHaveLength(0);
  });

  it('allows Sales to transition transfer_pending -> transferred on an unlinked legacy_import sale via update_sale_deal_status RPC and persists land_office_price', async () => {
    const state = {
      lead: {
        id: 'L7',
        customer_name: 'คุณลูกค้า รอโอน -> โอน',
        phone: '0833333333',
        occupation: '',
        agent_name: 'PIEW',
        status: 'Contracted',
        crm_status: 'Transfer Pending — รอโอน',
        notes: '',
        project_name: 'ไอลิน6',
        interested_plot_id: 'AL6-25',
        interested_plot_name: '25',
        transferred_date: null,
        updated_at: '2026-12-20T05:00:00Z',
      },
      sale: {
        id: 'S7',
        lead_id: null,
        plot_id: 'AL6-25',
        booking_route: 'legacy_import',
        crm_stage: 'transfer_pending',
        contract_status: 'Contracted',
        sale_price: 3500000,
        land_office_price: null,
        bank_name: 'กสิกรไทย',
        payment_method: 'mortgage',
        transferred_at: null,
        updated_at: '2026-12-20T05:00:00Z',
      },
      plot: { id: 'AL6-25', selling_price: 3650000, land_appraisal_price: 3750000, handover_completed_at: null },
      promos: [],
      salesUpdateEmpty: true,
    };
    mocks.from.mockImplementation(makeTableHandler(state));
    mocks.rpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'update_sale_deal_status') {
        return {
          data: {
            sale_id: 'S7',
            crm_stage: 'transferred',
            contract_status: 'Transferred',
            land_office_price: 3750000,
            plot_updated: true,
          },
          error: null,
        };
      }
      return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    });

    const onSaved = vi.fn();
    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L7', saleId: 'S7' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    const stageSelect = await screen.findByRole('combobox', { name: 'สถานะหลังจอง' });
    await waitFor(() => expect(stageSelect).not.toBeDisabled());

    // landOfficePrice should be pre-populated from plots.land_appraisal_price instead of blank
    const landInput = screen.getByRole('textbox', { name: 'ราคา ทด.13 (ประเมินที่ดิน)' }) as HTMLInputElement;
    expect(landInput.value).toBe('3,750,000');

    // Transition to transferred WITHOUT re-typing landOfficePrice
    fireEvent.change(stageSelect, { target: { value: 'transferred' } });
    fireEvent.change(screen.getByLabelText(/วันที่โอนกรรมสิทธิ์/), { target: { value: '2026-12-22' } });
    fireEvent.click(screen.getByLabelText('ยืนยันรายการ'));
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());

    expect(mocks.rpc).toHaveBeenCalledWith(
      'update_sale_deal_status',
      expect.objectContaining({
        p_sale_id: 'S7',
        p_crm_stage: 'transferred',
        p_contract_status: 'Transferred',
        p_land_office_price: 3750000,
        p_update_land_office_price: true,
      })
    );
  });

  it('allows editing pre-populated plot land_appraisal_price without triggering a false field conflict', async () => {
    const state = {
      lead: {
        id: 'L8',
        customer_name: 'คุณลูกค้า แก้ ทด.13',
        phone: '0844444444',
        occupation: '',
        agent_name: 'PIEW',
        status: 'Contracted',
        crm_status: 'Transfer Pending — รอโอน',
        notes: '',
        project_name: 'ไอลิน6',
        interested_plot_id: 'AL6-26',
        interested_plot_name: '26',
        transferred_date: null,
        updated_at: '2026-12-20T05:00:00Z',
      },
      sale: {
        id: 'S8',
        lead_id: 'L8',
        plot_id: 'AL6-26',
        crm_stage: 'transfer_pending',
        contract_status: 'Contracted',
        sale_price: 3500000,
        land_office_price: null,
        bank_name: 'กสิกรไทย',
        payment_method: 'mortgage',
        transferred_at: null,
        updated_at: '2026-12-20T05:00:00Z',
      },
      plot: { id: 'AL6-26', selling_price: 3650000, land_appraisal_price: 3750000, handover_completed_at: null },
      promos: [],
    };
    mocks.from.mockImplementation(makeTableHandler(state));

    const onSaved = vi.fn();
    render(
      <SalesDealStatusModal
        lead={{ ...state.lead, leadId: 'L8', saleId: 'S8' }}
        currentUser={salesUser}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    const landInput = await screen.findByRole('textbox', { name: 'ราคา ทด.13 (ประเมินที่ดิน)' }) as HTMLInputElement;
    await waitFor(() => expect(landInput).not.toBeDisabled());
    expect(landInput.value).toBe('3,750,000');

    fireEvent.change(landInput, { target: { value: '3900000' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    const saleUpdate = mocks.updates.find((u) => u.table === 'sales');
    expect(saleUpdate?.payload.land_office_price).toBe(3900000);
  });
});
