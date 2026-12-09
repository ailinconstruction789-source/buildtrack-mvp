'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Dispatch, type SetStateAction } from 'react';
import dynamic from 'next/dynamic';
import { supabase } from '@/lib/supabase';
import { canEditSalesRole, getLeadStage } from '@/lib/sales/leadStage';
import { classifySalesDeal, getSalesDealConflictMessage } from '@/lib/sales/dealClassification';
import { customerDealDetails, customerDealSummary, extractAgreedPrices } from '@/lib/sales/customerDealDetails';
import SalesOverlay from './SalesOverlay';
import PostBookingLink from './PostBookingLink';
import { crmSaleCustomer } from '@/lib/sales/saleCustomer';
import { customerDealReadApi } from '@/lib/sales/customerDealReadClient';
import type { CustomerHistoryDate } from '@/lib/sales/customerHistory';
import CustomerHistoryTimeline from './CustomerHistoryTimeline';
import { bangkokToday } from '@/lib/sales/actionFilters';
import { SALES_BANK_NAMES, CASH_BANK_OPTION } from '@/lib/sales/banks';
import { broadcastSalesSync, subscribeToSalesSync } from '@/lib/sales/salesSyncBroadcast';
import { createTxRequestId, translateSalesTxError } from '@/lib/sales/rentalTxClient';
import { salesDealStages as stages, salesDealNextStages, salesDealPaymentMethodOf, salesDealLeadStatus, salesDealContractStatus, salesDealTransitionError, salesDealStageOf as stageOf } from '@/lib/sales/dealStatus';
import {
  buildTransferPromoDecisionPatch,
  formatShortThaiDate,
  getDefaultTransferPromoDecision,
  partitionPlotPromotions,
  type TransferPromoDecision,
  type TransferPromoRowLike,
} from '@/lib/promotions/transferPromotions';
const CustomerDealDetailsEditor = dynamic(() => import('./CustomerDealDetailsEditor'), {
  loading: () => <p role="status">กำลังเปิดฟอร์มแก้ข้อมูล…</p>,
});

interface Props {
  lead: Record<string, unknown>;
  currentUser?: { id?: string; role?: string; username?: string; displayName?: string } | null;
  onClose: () => void;
  onSaved: (notice: string) => void;
  renderEditor?: (editor: SalesDealEditorModel) => ReactNode;
}
type Row = Record<string, unknown>;
export interface SalesDealDraft { name: string; phone: string; occupation: string; price: string; bank: string; method: 'cash' | 'mortgage'; agentName?: string; landOfficePrice?: string }
type Draft = SalesDealDraft;
export interface SalesDealEditorModel {
  draft: Draft; setDraft: Dispatch<SetStateAction<Draft>>;
  initial: string; target: string; setTarget: Dispatch<SetStateAction<string>>;
  note: string; setNote: Dispatch<SetStateAction<string>>;
  reason: string; setReason: Dispatch<SetStateAction<string>>;
  eventDate: string; setEventDate: Dispatch<SetStateAction<string>>;
  handoverDate: string; setHandoverDate: Dispatch<SetStateAction<string>>;
  savedHandoverDate: string;
  canEditHandoverDate: boolean;
  saveHandoverDate: (dateOverride?: string) => Promise<void>;
  savingHandoverDate: boolean;
  choices: string[]; busy: boolean; loading: boolean; locked: boolean; editable: boolean; canSave: boolean;
  error: string; resolved: { leadId: string | null; saleId: string | null; plotId?: string | null } | null;
  save: (options?: { confirmedBySubmit?: boolean }) => Promise<void>;
  conflictNotice?: string | null;
  resolveConflict?: () => void;
  protectedSale?: { id: string; stage: string; editingAvailable?: boolean } | null;
  lockReason?: 'protected_crm' | 'read_only_role' | 'terminal_stage' | 'missing_record' | null;
  changed?: boolean;
}
const leadColumns = 'id,customer_name,phone,occupation,agent_name,status,crm_status,deal_type,rental_status,active_rental_contract_id,rental_program,notes,project_name,interested_plot_id,interested_plot_name,transferred_date,updated_at';
const saleColumns = 'id,lead_id,plot_id,booking_route,crm_stage,contract_status,sale_price,land_office_price,bank_name,payment_method,project_interest_id,external_booking_id,transferred_at,crm_handover_at,updated_at';
const str = (value: unknown) => value == null ? '' : String(value);
function draftOf(lead: Row | null, sale: Row | null): Draft {
  const details = customerDealDetails(lead?.notes);
  const agreed = extractAgreedPrices(lead?.notes);
  const crm = sale ? crmSaleCustomer(sale) : null;
  const leadLandPrice = str((lead as any)?.landOfficePrice ?? (lead as any)?.land_office_price);
  const landPrice = str(sale?.land_office_price) || leadLandPrice || (agreed.landAppraisalPrice !== null ? String(agreed.landAppraisalPrice) : '');
  return {
    name: str(lead?.customer_name ?? crm?.name),
    phone: str(lead?.phone ?? crm?.phone),
    occupation: str(lead?.occupation),
    price: str(sale?.sale_price ?? details.salePrice ?? (agreed.salePrice !== null ? agreed.salePrice : '')),
    bank: str(sale?.bank_name) || details.bank,
    method: salesDealPaymentMethodOf(sale?.payment_method ? sale : { notes: lead?.notes, bank_name: str(sale?.bank_name) || details.bank }),
    agentName: str(lead?.agent_name),
    landOfficePrice: landPrice,
  };
}

function extractInitialEventDate(record: Record<string, unknown> | null | undefined): string {
  const raw = (record as any)?.transferred_date || (record as any)?.transferredDate || (record as any)?.transferred_at || (record as any)?.transferredAt || (record as any)?.eventDate || (record as any)?.transactionDate;
  if (!raw) return bangkokToday(new Date());
  return typeof raw === 'string' && raw.includes('T') ? raw.split('T')[0] : String(raw);
}

function extractInitialHandoverDate(...sources: Array<Record<string, unknown> | null | undefined>): string {
  for (const src of sources) {
    const raw = (src as any)?.crm_handover_at || (src as any)?.handover_completed_at || (src as any)?.handover_date || (src as any)?.handoverDate || (src as any)?.crm_handover_date;
    if (raw) {
      return typeof raw === 'string' && raw.includes('T') ? raw.split('T')[0] : String(raw);
    }
  }
  return '';
}

/** Lead and native Project Map share all post-booking progress and confirmation rules. */
export default function SalesDealStatusModal(props: Props) {
  const { lead, currentUser } = props;
  return <DealEditor key={JSON.stringify([lead.leadId || lead.id, lead.saleId, currentUser?.id || currentUser?.username, currentUser?.role])} {...props} />;
}
function DealEditor({ lead, currentUser, onClose, onSaved, renderEditor }: Props) {
  const [initial, setInitial] = useState(stageOf(lead));
  const [target, setTarget] = useState(stageOf(lead));
  const [draft, setDraftState] = useState<Draft>(() => draftOf(lead, null));
  const [baseline, setBaselineState] = useState<Draft | null>(null);
  const originalBaseline = useRef<Draft | null>(null);
  const serverSnapshot = useRef<{ stage: string; values: Draft; leadStage: string | null } | null>(null);
  const dirtyFieldsRef = useRef<Set<keyof Draft>>(new Set());
  const draftRef = useRef<Draft>(draft);
  draftRef.current = draft;
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [eventDate, setEventDateState] = useState(() => extractInitialEventDate(lead));
  const initialEventDateRef = useRef<string>(extractInitialEventDate(lead));
  const isEventDateDirtyRef = useRef(false);
  const setEventDate = useCallback((valOrUpdater: any) => {
    setEventDateState(prev => {
      const next = typeof valOrUpdater === 'function' ? valOrUpdater(prev) : valOrUpdater;
      isEventDateDirtyRef.current = Boolean(initialEventDateRef.current && next !== initialEventDateRef.current);
      return next;
    });
  }, []);
  const [handoverDate, setHandoverDateState] = useState(() => extractInitialHandoverDate(lead));
  const [savedHandoverDate, setSavedHandoverDate] = useState(() => extractInitialHandoverDate(lead));
  const initialHandoverDateRef = useRef<string>(extractInitialHandoverDate(lead));
  const isHandoverDateDirtyRef = useRef(false);
  const setHandoverDate = useCallback((valOrUpdater: any) => {
    setHandoverDateState(prev => {
      const next = typeof valOrUpdater === 'function' ? valOrUpdater(prev) : valOrUpdater;
      isHandoverDateDirtyRef.current = next !== initialHandoverDateRef.current;
      return next;
    });
  }, []);
  const [savingHandoverDate, setSavingHandoverDate] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [cancelCategory, setCancelCategory] = useState('booking_cancelled');
  const [busy, setBusy] = useState(false);
  const [editingCrmDetails, setEditingCrmDetails] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [protectedSale, setProtectedSale] = useState<{ id: string; stage: string; details: Draft; method: unknown; history?: CustomerHistoryDate[]; editingAvailable?: boolean } | null>(null);
  const [resolved, setResolved] = useState<{ leadId: string | null; saleId: string | null; plotId?: string | null } | null>(null);

  // 🎯 Transfer-Day Conditioned Promotions Verification State (lazy-loaded ONLY when target === 'transferred')
  const [transferPromoRows, setTransferPromoRows] = useState<TransferPromoRowLike[]>([]);
  const [transferPromoDecisions, setTransferPromoDecisions] = useState<Record<string, TransferPromoDecision>>({});
  const [transferPromoOverrideReasons, setTransferPromoOverrideReasons] = useState<Record<string, string>>({});
  const [appliedTransferDiscountIds, setAppliedTransferDiscountIds] = useState<string[]>([]);
  const manualDecisionKeysRef = useRef<Set<string>>(new Set());
  const progress = useRef<{
    lead: boolean;
    sale: boolean;
    history: boolean;
    payload: { target: string; note: string; draft: Draft; reason: string; eventDate: string; handoverDate: string; confirmed: boolean; cancelCategory: string; occurredAt: string } | null;
    effectiveValues?: {
      price: number | null;
      bank: string;
      method: string;
      landOfficePrice: number | null;
      serverStage: string;
    } | null;
  }>({ lead: false, sale: false, history: false, payload: null, effectiveValues: null });
  const leadInitial = useRef<string | null>(null);
  const cancelSnapshot = useRef<{ saleId: string; plotId: string; leadId: string | null; expectedSaleUpdatedAt: string | null; expectedLeadUpdatedAt: string | null } | null>(null);
  const cancelAttempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const requestSeq = useRef(0);

  const setDraft = useCallback((nextDraftOrUpdater: any) => {
    setDraftState(prev => {
      const incoming = typeof nextDraftOrUpdater === 'function' ? nextDraftOrUpdater(prev) : nextDraftOrUpdater;
      if (incoming && typeof incoming === 'object') {
        if ('customer_name' in incoming && !('name' in incoming)) (incoming as any).name = (incoming as any).customer_name;
        if ('sale_price' in incoming && !('price' in incoming)) (incoming as any).price = (incoming as any).sale_price;
        if ('bank_name' in incoming && !('bank' in incoming)) (incoming as any).bank = (incoming as any).bank_name;
        if ('payment_method' in incoming && !('method' in incoming)) (incoming as any).method = (incoming as any).payment_method;
      }
      const next = { ...prev, ...incoming };
      draftRef.current = next;
      const base = originalBaseline.current || baseline;
      if (base) {
        for (const key of Object.keys(incoming || {}) as (keyof Draft)[]) {
          if (next[key] !== base[key]) {
            dirtyFieldsRef.current.add(key);
          } else {
            dirtyFieldsRef.current.delete(key);
          }
        }
      }
      return next;
    });
  }, [baseline]);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const leadId = (lead.leadId !== undefined)
    ? (typeof lead.leadId === 'string' && lead.leadId ? lead.leadId : null)
    : (typeof lead.id === 'string' && lead.id && !String(lead.id).startsWith('registry-') ? lead.id : null);
  const suppliedSaleId = typeof lead.saleId === 'string' && lead.saleId ? lead.saleId : null;
  const projectName = str(lead.project_name || lead.projectName || lead.interest);
  const modalPlotId = str(
    lead.plot || lead.plotId || lead.plot_id ||
    (Array.isArray(lead.interests) ? (lead.interests[0] as Row)?.plotId : null) ||
    lead.interested_plot_name || lead.interested_plot_id
  );
  const actorId = str(currentUser?.id);
  const initialDeal = classifySalesDeal(lead);
  const rentalBlockedMessage = initialDeal.isRentalPending
    ? 'รายการนี้เป็นการจองเช่ารอทำสัญญา กรุณาใช้เมนู "ทำสัญญาเช่าจริง" ในขั้นตอนการเช่า ไม่สามารถบันทึกเป็นการขายจากหน้าต่างนี้ได้'
    : initialDeal.isRentalActive
      ? 'รายการนี้เป็นสัญญาเช่าที่มีผลอยู่ กรุณาใช้เมนู "จัดการสัญญาเช่า" (หากต้องการเปลี่ยนเป็นซื้อต้องใช้ขั้นตอนเปลี่ยนเช่าเป็นซื้อโดยเฉพาะ)'
      : initialDeal.isConflict
        ? 'ข้อมูลประเภทดีลขัดแย้ง ไม่สามารถบันทึกผ่านหน้าต่างสถานะการขายได้'
        : null;
  const terminal = initialDeal.blocksPurchaseModal || !['booked', 'transferred', 'loan'].includes(getLeadStage(lead)) || initial === 'handover';
  const editable = canEditSalesRole(currentUser?.role) && !terminal && Boolean(leadId || suppliedSaleId);
  const effectiveTransferPlotId = str(resolved?.plotId || modalPlotId);

  // Lazy-load plot's transfer-conditioned promotions ONLY when the user selects stage = 'transferred'
  useEffect(() => {
    if (target !== 'transferred' || loading || !editable || !effectiveTransferPlotId) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const table = supabase.from('plot_promotions') as any;
        if (!table || typeof table.select !== 'function') return;
        const res = await table.select('*').eq('plot_id', effectiveTransferPlotId);
        if (cancelled) return;
        const rows = Array.isArray(res?.data) ? (res.data as TransferPromoRowLike[]) : [];
        setTransferPromoRows(rows);
      } catch {
        if (!cancelled) setTransferPromoRows([]);
      }
    })();
    return () => { cancelled = true; };
  }, [target, loading, editable, effectiveTransferPlotId]);

  const evaluatedTransferPromos = useMemo(() => {
    if (target !== 'transferred' || transferPromoRows.length === 0) return [];
    const anchors = {
      bookingDate: str((lead as any)?.bookingDate || (lead as any)?.bookedAt || (lead as any)?.createdDate || (lead as any)?.created_at) || null,
      contractDate: str((lead as any)?.contractDate || (lead as any)?.contractedAt || (lead as any)?.contracted_at) || null,
      loanApprovedDate: str((lead as any)?.loanApprovedDate || (lead as any)?.loanApprovedAt || (lead as any)?.loan_approved_at) || null,
      referenceDate: eventDate || null,
    };
    return partitionPlotPromotions(transferPromoRows, anchors).transferConditioned;
  }, [target, transferPromoRows, lead, eventDate]);

  // Keep auto-suggested decisions synced with actual transfer date unless user manually chose one
  useEffect(() => {
    if (evaluatedTransferPromos.length === 0) return;
    setTransferPromoDecisions((prev) => {
      const next = { ...prev };
      evaluatedTransferPromos.forEach((tp, idx) => {
        const key = String(tp.row.id || idx);
        if (!manualDecisionKeysRef.current.has(key)) {
          next[key] = getDefaultTransferPromoDecision(tp);
        }
      });
      return next;
    });
  }, [evaluatedTransferPromos]);

  const handleToggleApplyTransferDiscount = (key: string, amount: number) => {
    if (amount <= 0) return;
    const isApplied = appliedTransferDiscountIds.includes(key);
    const currentNum = Number(String(draft.price || '').replace(/,/g, '')) || 0;
    const nextPrice = isApplied ? currentNum + amount : Math.max(0, currentNum - amount);
    setDraft({ ...draft, price: String(nextPrice) });
    setAppliedTransferDiscountIds((prev) =>
      isApplied ? prev.filter((id) => id !== key) : [...prev, key]
    );
  };

  // Subscribe to cross-tab / in-window sync events to keep open editor updated
  useEffect(() => {
    const unsub = subscribeToSalesSync(detail => {
      const matchLead = Boolean(detail?.leadId && detail.leadId === leadId);
      const matchSale = Boolean(detail?.saleId && detail.saleId === suppliedSaleId);
      const isGeneral = !detail?.leadId && !detail?.saleId;
      if (isGeneral || matchLead || matchSale) {
        setRefreshTrigger(t => t + 1);
      }
    }, 200);
    return unsub;
  }, [leadId, suppliedSaleId]);

  const eventDateChanged = Boolean(initialEventDateRef.current && eventDate && eventDate !== initialEventDateRef.current);
  const needsStatusSync = Boolean((leadInitial.current && leadInitial.current !== target) || (lead && (lead as any).status !== salesDealLeadStatus(target)));
  const changed = Boolean((originalBaseline.current || baseline) && (target !== initial || needsStatusSync || eventDateChanged || note.trim() || reason.trim() || dirtyFieldsRef.current.size > 0));
  const isDirtyRef = useRef(changed);
  isDirtyRef.current = changed;
  const initialRef = useRef(initial);
  initialRef.current = initial;
  const targetRef = useRef(target);
  targetRef.current = target;
  const noteRef = useRef(note);
  noteRef.current = note;
  const reasonRef = useRef(reason);
  reasonRef.current = reason;
  const confirmedRef = useRef(confirmed);
  confirmedRef.current = confirmed;

  // Auto-default handoverDate to today ONLY when transitioning into 'handover' from another stage
  useEffect(() => {
    if (target === 'handover' && initial !== 'handover' && !handoverDate) {
      setHandoverDateState(bangkokToday(new Date()));
    }
  }, [target, initial, handoverDate]);

  const isHandoverDateManageable = initial === 'handover' && canEditSalesRole(currentUser?.role) && Boolean(leadId || suppliedSaleId);

  useEffect(() => {
    const currentReq = ++requestSeq.current;
    setLoading(true); setResolved(null); setProtectedSale(null); setError('');
    cancelSnapshot.current = null;
    if (!editable && !suppliedSaleId && !isHandoverDateManageable) { setLoading(false); return; }
    let cancelled = false;
    const controller = new AbortController();
    async function load() {
      try {
        let currentLead: Row | null = null, currentSale: Row | null = null;
        if (leadId) {
          const result = await supabase.from('leads').select(leadColumns).eq('id', leadId).single();
          if (result.error) throw result.error;
          currentLead = result.data;
          if (!currentLead || currentLead.id !== leadId) throw new Error('สถานะลูกค้าเปลี่ยนแล้ว กรุณาปิดและโหลดข้อมูลล่าสุด');
          const latestDeal = classifySalesDeal(currentLead);
          if (latestDeal.blocksPurchaseModal) {
            throw new Error(
              latestDeal.isRentalPending
                ? 'รายการนี้ถูกเปลี่ยนเป็นการจองเช่ารอทำสัญญาแล้ว กรุณาใช้เมนูทำสัญญาเช่าจริงแทนหน้าต่างสถานะการขาย'
                : latestDeal.isRentalActive
                  ? 'รายการนี้เป็นสัญญาเช่าที่ใช้งานอยู่แล้ว กรุณาใช้เมนูจัดการสัญญาเช่า (หากต้องการเปลี่ยนเป็นซื้อให้ใช้ขั้นตอนเปลี่ยนเช่าเป็นซื้อโดยเฉพาะ)'
                  : 'ข้อมูลประเภทดีลขัดแย้งหรือสิ้นสุดการเช่าแล้ว ไม่สามารถบันทึกเป็นการขายจากหน้าต่างนี้ได้'
            );
          }
          if (!['booked', 'transferred', 'loan'].includes(getLeadStage(currentLead))) throw new Error('สถานะลูกค้าเปลี่ยนแล้ว กรุณาปิดและโหลดข้อมูลล่าสุด');
        }
        if (cancelled || currentReq !== requestSeq.current) return;
        if (suppliedSaleId) {
          const result = await supabase.from('sales').select(saleColumns).eq('id', suppliedSaleId).single();
          if (result.error) throw result.error;
          currentSale = result.data;
          if (!currentSale || currentSale.id !== suppliedSaleId) throw new Error('ไม่พบรายการขาย');
        } else if (leadId) {
          // Resolve by relationship only, never by customer name or a plot alias.
          const result = await supabase.from('sales').select(saleColumns).eq('lead_id', leadId).neq('contract_status', 'Cancelled').limit(2);
          if (result.error) throw result.error;
          if ((result.data?.length || 0) > 1) throw new Error('พบหลายรายการขาย กรุณาเลือกรายการที่ต้องการจาก Project Map');
          currentSale = result.data?.[0] || null;
          if (!currentSale) {
            const rawPlot = str(
              lead.plot || lead.plotId || lead.plot_id ||
              (Array.isArray(lead.interests) ? (lead.interests[0] as Row)?.plotId : null) ||
              currentLead?.interested_plot_id || currentLead?.interested_plot_name
            );
            const cleanPlot = rawPlot ? rawPlot.replace(/^(AL\d+|YR|K\d+พิเศษ|K\d+|ไอลิน\s*\d+|ไอยริว|กานต์รวี\s*\d+)-?/i, '').trim() : '';
            const candidatePlotName = str(currentLead?.interested_plot_name || lead.plotName || cleanPlot || rawPlot);
            const proj = projectName || str(currentLead?.project_name);
            let plotSaleRes = rawPlot
              ? await supabase.from('sales').select(saleColumns).eq('plot_id', rawPlot).neq('contract_status', 'Cancelled').limit(2)
              : null;
            if (cancelled || currentReq !== requestSeq.current) return;
            if ((!plotSaleRes?.data || plotSaleRes.data.length === 0) && cleanPlot && cleanPlot !== rawPlot) {
              plotSaleRes = await supabase.from('sales').select(saleColumns).eq('plot_id', cleanPlot).neq('contract_status', 'Cancelled').limit(2);
              if (cancelled || currentReq !== requestSeq.current) return;
            }
            if ((!plotSaleRes?.data || plotSaleRes.data.length === 0) && candidatePlotName && proj) {
              const pRes = await supabase.from('plots').select('id').eq('plot_name', candidatePlotName).eq('project_name', proj).maybeSingle();
              if (cancelled || currentReq !== requestSeq.current) return;
              if (pRes?.data?.id && pRes.data.id !== rawPlot && pRes.data.id !== cleanPlot) {
                plotSaleRes = await supabase.from('sales').select(saleColumns).eq('plot_id', pRes.data.id).neq('contract_status', 'Cancelled').limit(2);
                if (cancelled || currentReq !== requestSeq.current) return;
              }
            }
            if (plotSaleRes?.error) throw plotSaleRes.error;
            if ((plotSaleRes?.data?.length || 0) > 1) throw new Error('พบหลายรายการขาย กรุณาเลือกรายการที่ต้องการจาก Project Map');
            if (plotSaleRes?.data?.length === 1) {
              const candidateSale = plotSaleRes.data[0];
              if (!candidateSale.lead_id || candidateSale.lead_id === leadId) {
                currentSale = candidateSale;
              }
            }
          }
        }
        if (cancelled || currentReq !== requestSeq.current) return;
        const loadedDeal = classifySalesDeal({
          ...(currentLead || lead),
          saleId: currentSale?.id ?? suppliedSaleId ?? null,
          contract_status: currentSale?.contract_status ?? (lead as any)?.contract_status ?? null,
        });
        if (loadedDeal.isConflict) {
          throw new Error(getSalesDealConflictMessage(loadedDeal.reason));
        }
        if (loadedDeal.blocksPurchaseModal) {
          throw new Error(
            loadedDeal.isRentalPending
              ? 'รายการนี้เป็นการจองเช่ารอทำสัญญา กรุณาใช้เมนูทำสัญญาเช่าจริงแทนหน้าต่างสถานะการขาย'
              : loadedDeal.isRentalActive
                ? 'รายการนี้เป็นสัญญาเช่าที่ใช้งานอยู่ กรุณาใช้เมนูจัดการสัญญาเช่า'
                : 'ข้อมูลประเภทดีลขัดแย้งหรือสิ้นสุดการเช่าแล้ว ไม่สามารถบันทึกเป็นการขายจากหน้าต่างนี้ได้'
          );
        }
        const isLegacyUnlinkedSale = Boolean(currentSale && !currentSale.lead_id && leadId);
        const isProtected = Boolean(currentSale && !isLegacyUnlinkedSale && currentSale.booking_route !== 'legacy_import' && (currentSale.project_interest_id || currentSale.external_booking_id));
        if (currentSale && isProtected) {
          setProtectedSale({ id: str(currentSale.id), stage: stageOf(currentSale),
            details: draftOf(currentSale.lead_id === leadId ? currentLead : null, currentSale), method: currentSale.payment_method });
          try {
            const context = await customerDealReadApi.read({ saleId: str(currentSale.id), projectName }, { signal: controller.signal });
            if (cancelled || currentReq !== requestSeq.current) return;
            setProtectedSale({ id: context.deal.id, stage: context.deal.stage, method: context.deal.paymentMethod,
              details: { name: context.customer.name, phone: context.customer.phone || '', occupation: '',
                price: str(context.deal.salePrice), bank: context.deal.bankName || '', method: context.deal.paymentMethod || 'mortgage',
                landOfficePrice: str((context.deal as any).landOfficePrice || (context.deal as any).land_office_price || currentSale?.land_office_price || '') }, history: context.history, editingAvailable: context.detailsEditingAvailable });
          } catch {
            if (!cancelled && currentReq === requestSeq.current) setError('อ่านสถานะดีลได้ แต่ข้อมูลลูกค้าและประวัติ CRM ยังโหลดไม่ได้ กรุณาลองเปิดใหม่ ลูกค้าเก่าไม่ต้องสร้าง Lead ย้อนหลัง');
          }
          return;
        }
        if (currentSale && (!['booked', 'transferred', 'loan'].includes(getLeadStage({ status: currentSale.contract_status }))
          || (leadId && currentSale.lead_id && currentSale.lead_id !== leadId))) throw new Error('รายการขายไม่ตรงกับลูกค้าหรือสถานะล่าสุด กรุณาโหลดใหม่');
        const stage = currentSale?.crm_stage === 'handover'
          ? 'handover'
          : stageOf((isLegacyUnlinkedSale && currentLead) ? currentLead : (currentSale || currentLead || lead));
        const currentLeadStage = currentLead ? stageOf(currentLead) : null;
        leadInitial.current = currentLeadStage;
        const values = draftOf(currentLead, currentSale);
        serverSnapshot.current = { stage, values, leadStage: currentLeadStage };

        const isWorkflowDirty = targetRef.current !== initialRef.current || isEventDateDirtyRef.current || noteRef.current.trim() !== '' || reasonRef.current.trim() !== '';
        const hasCustomerFieldDraft = dirtyFieldsRef.current.size > 0;
        const hasLocalChanges = Boolean(originalBaseline.current && (hasCustomerFieldDraft || isWorkflowDirty));

        const serverEventDate = extractInitialEventDate(currentLead || currentSale || lead);
        if (!hasLocalChanges) {
          originalBaseline.current = { ...values };
          setBaselineState({ ...values });
          setDraftState({ ...values });
          draftRef.current = { ...values };
          dirtyFieldsRef.current.clear();
          setInitial(stage);
          setTarget(stage);
          setCancelCategory(stage === 'loan_rejected' ? 'final_loan_rejection' : stage === 'downpayment' ? 'downpayment_abandoned' : 'booking_cancelled');
          setConflictNotice(null);
          if (serverEventDate) {
            setEventDateState(serverEventDate);
            initialEventDateRef.current = serverEventDate;
            isEventDateDirtyRef.current = false;
          }
        } else {
          if (!isEventDateDirtyRef.current && serverEventDate) {
            setEventDateState(serverEventDate);
            initialEventDateRef.current = serverEventDate;
          }
          const base = originalBaseline.current || { ...values };
          let fieldConflict: string | null = null;
          const fieldNames: Record<keyof Draft, string> = {
            name: 'ชื่อลูกค้า', phone: 'เบอร์โทรศัพท์', occupation: 'อาชีพ',
            agentName: 'พนักงานขาย', price: 'ราคาขายสุทธิ', bank: 'ธนาคาร',
            method: 'วิธีชำระเงิน', landOfficePrice: 'ราคาประเมิน'
          };

          const curDraft = draftRef.current;
          const mergedDraft = { ...curDraft };
          for (const key of Object.keys(values) as (keyof Draft)[]) {
            if (!dirtyFieldsRef.current.has(key)) {
              (mergedDraft as any)[key] = values[key];
              (base as any)[key] = values[key];
            } else {
              if (values[key] !== base[key]) {
                if (values[key] === curDraft[key]) {
                  (base as any)[key] = values[key];
                  dirtyFieldsRef.current.delete(key);
                } else {
                  if (!fieldConflict) {
                    fieldConflict = `ข้อมูล ${fieldNames[key]} มีการเปลี่ยนแปลงในระบบ (ค่าในระบบ: "${values[key] || 'ว่าง'}") ในระหว่างที่คุณแก้ไข กรุณาตรวจสอบก่อนบันทึก`;
                  }
                }
              }
            }
          }

          draftRef.current = mergedDraft;
          setDraftState(mergedDraft);
          setBaselineState({ ...base });

          if (stage !== initialRef.current) {
            const stageLabel = stages.find(s => s.id === stage)?.label || stage;
            setConflictNotice(`สถานะของลูกค้าในระบบเปลี่ยนเป็น "${stageLabel}" ในระหว่างที่คุณแก้ไข กรุณาตรวจสอบสถานะและเลือกขั้นตอนที่ต้องการดำเนินการต่อ`);
          } else if (fieldConflict) {
            setConflictNotice(fieldConflict);
          } else {
            setConflictNotice(null);
          }
        }
        const resolvedPlot = currentSale?.plot_id || currentLead?.interested_plot_id || currentLead?.interested_plot_name || modalPlotId || null;

        // Resolve existing handover date from sale, lead, or plots.handover_completed_at
        let serverHandoverDate = extractInitialHandoverDate(currentSale, currentLead, lead);
        if (!serverHandoverDate && resolvedPlot) {
          try {
            const pTable = supabase.from('plots') as any;
            if (pTable && typeof pTable.select === 'function') {
              const pRes = await pTable.select('handover_completed_at').eq('id', resolvedPlot).maybeSingle();
              if (!cancelled && currentReq === requestSeq.current && pRes?.data?.handover_completed_at) {
                serverHandoverDate = extractInitialHandoverDate(pRes.data);
              }
            }
          } catch {
            // Optional fallback when plots table does not expose handover_completed_at in mocks
          }
        }
        if (!cancelled && currentReq === requestSeq.current) {
          setSavedHandoverDate(serverHandoverDate || '');
          if (!isHandoverDateDirtyRef.current && serverHandoverDate) {
            setHandoverDateState(serverHandoverDate);
            initialHandoverDateRef.current = serverHandoverDate;
          }
        }

        // A plot/name fallback is useful for display, but is not a cancellation identity.
        if (currentSale?.id && currentSale.plot_id && (suppliedSaleId === currentSale.id || (leadId && currentSale.lead_id === leadId))
          && (!leadId || currentSale.lead_id === leadId)) {
          let linkedLead = currentLead;
          if (currentSale.lead_id && !linkedLead) {
            const result = await supabase.from('leads').select('id,updated_at').eq('id', currentSale.lead_id).single();
            if (cancelled || currentReq !== requestSeq.current) return;
            if (!result.error && result.data?.id === currentSale.lead_id) linkedLead = result.data;
          }
          if (!currentSale.lead_id || linkedLead?.id === currentSale.lead_id) {
            cancelSnapshot.current = {
              saleId: str(currentSale.id), plotId: str(currentSale.plot_id), leadId: currentSale.lead_id ? str(currentSale.lead_id) : null,
              expectedSaleUpdatedAt: currentSale.updated_at == null ? null : str(currentSale.updated_at),
              expectedLeadUpdatedAt: linkedLead?.updated_at == null ? null : str(linkedLead.updated_at),
            };
          }
        }
        setResolved({ leadId, saleId: currentSale ? str(currentSale.id) : null, plotId: resolvedPlot ? str(resolvedPlot) : null });
      } catch (failure) {
        if (!cancelled && currentReq === requestSeq.current) setError(failure instanceof Error ? failure.message : (failure as { message?: string })?.message || 'โหลดข้อมูลล่าสุดไม่สำเร็จ');
      } finally { if (!cancelled && currentReq === requestSeq.current) setLoading(false); }
    }
    void load();
    return () => { cancelled = true; controller.abort(); };
  }, [editable, leadId, suppliedSaleId, projectName, actorId, lead.status, lead.crm_status, lead.crm_stage, (lead as any).updated_at, refreshTrigger]);
  const choices = [initial, ...salesDealNextStages(initial, draft.method)];
  const lifecycle = ['transferred', 'handover', 'cancelled'].includes(target);
  const reasonRequired = target !== initial && ['loan_rejected', 'cancelled'].includes(target);
  async function save(options?: { confirmedBySubmit?: boolean }) {
    if (!editable || !resolved || !baseline || inFlight.current || (!changed && !progress.current.payload)) return;
    if (conflictNotice) { setError("สถานะของลูกค้าในระบบเปลี่ยนไปแล้ว กรุณายอมรับสถานะใหม่หรือตรวจสอบรายการก่อนบันทึก"); return; }
    if (!choices.includes(target)) { setError('ขั้นตอนนี้ไม่ตรงกับสถานะปัจจุบันหรือวิธีชำระเงิน'); return; }
    if (resolved.leadId && !str(draft.name).trim()) { setError('กรุณาระบุชื่อลูกค้า'); return; }
    const price = str(draft.price).trim() ? Number(String(draft.price).replace(/,/g, '')) : null;
    if ((price !== null && (!Number.isFinite(price) || price < 0)) || (baseline.price && price === null) || /[\r\n]/.test(str(draft.bank))) { setError('กรุณาระบุราคาขายเป็นตัวเลขที่ไม่ติดลบ และธนาคารในบรรทัดเดียว'); return; }
    const submittedConfirmation = confirmed || options?.confirmedBySubmit === true;
    const appraisal = str(draft.landOfficePrice).trim() ? Number(String(draft.landOfficePrice).replace(/,/g, '')) : null;
    if (appraisal !== null && (!Number.isFinite(appraisal) || appraisal < 0)) { setError('กรุณาระบุราคาประเมินเป็นตัวเลขที่ไม่ติดลบ'); return; }
    const currentTargetPlotId = resolved.plotId || modalPlotId || null;
    const activeTransitionDate = target === 'handover' ? (handoverDate || bangkokToday(new Date())) : eventDate;
    const transitionError = salesDealTransitionError(initial, target, draft.method, {
      bank: str(draft.bank),
      reason,
      date: activeTransitionDate,
      confirmed: submittedConfirmation,
      saleId: resolved.saleId,
      plotId: currentTargetPlotId,
      hasPlot: Boolean(currentTargetPlotId),
    });
    if (transitionError) { setError(transitionError); return; }
    inFlight.current = true; setBusy(true); setError('');
    const submitted = progress.current.payload || {
      target,
      note: note.trim(),
      draft: { ...draft },
      reason: reason.trim(),
      eventDate,
      handoverDate: handoverDate || bangkokToday(new Date()),
      confirmed: submittedConfirmation,
      cancelCategory,
      occurredAt: new Date().toISOString(),
    };
    const option = stages.find(s => s.id === submitted.target)!;
    const stageChanged = submitted.target !== initial;
    progress.current.payload = submitted;
    try {
      if (submitted.target === 'cancelled') {
        const identity = cancelSnapshot.current;
        if (!identity) throw new Error('ยังยืนยันรายการขายและแปลงที่เชื่อมกับลูกค้าไม่ได้ กรุณาเปิดรายการขายที่ตรงกันก่อนยกเลิก');
        const salePatch: Row = {}, leadPatch: Row = {};
        if (dirtyFieldsRef.current.has('price')) salePatch.sale_price = price;
        if (dirtyFieldsRef.current.has('landOfficePrice')) salePatch.land_office_price = appraisal;
        if (dirtyFieldsRef.current.has('bank')) salePatch.bank_name = draft.bank.trim() || null;
        if (dirtyFieldsRef.current.has('method')) salePatch.payment_method = draft.method;
        for (const [key, column] of [['name', 'customer_name'], ['phone', 'phone'], ['occupation', 'occupation'], ['agentName', 'agent_name']] as const) {
          if (identity.leadId && dirtyFieldsRef.current.has(key)) leadPatch[column] = draft[key]?.trim() || null;
        }
        const payload = { ...identity, reason: submitted.reason, category: submitted.cancelCategory, eventDate: submitted.eventDate, note: submitted.note, salePatch, leadPatch };
        const fingerprint = JSON.stringify(payload);
        if (cancelAttempt.current?.fingerprint !== fingerprint) cancelAttempt.current = { fingerprint, id: createTxRequestId() };
        const requestId = cancelAttempt.current.id;
        const { data, error: failure } = await supabase.rpc('sales_tx_cancel_purchase', { p_request_id: requestId, p_payload: payload });
        if (failure) throw translateSalesTxError(failure);
        if (data?.command !== 'purchase_cancel' || data.requestId !== requestId || data.saleId !== identity.saleId
          || data.plotId !== identity.plotId || data.leadId !== identity.leadId || typeof data.plotReleased !== 'boolean') {
          throw new Error('ยังไม่ได้รับผลยืนยันการยกเลิกรายการขายนี้ กรุณาตรวจสอบหรือลองบันทึกอีกครั้ง');
        }
        broadcastSalesSync({ type: 'sales_deal_saved', saleId: identity.saleId, plotId: identity.plotId, leadId: identity.leadId, timestamp: Date.now() });
        if (mounted.current) {
          progress.current.payload = null;
          onSaved(data.plotReleased ? 'ยกเลิกการจองและคืนแปลงแล้ว' : 'ยกเลิกการจองแล้ว แปลงยังมีผู้ถือสิทธิ์');
        }
        return;
      }
      let currentLead: Row | null = null, currentSale: Row | null = null;
      let isLegacySale = false;
      const assertNoFieldConflict = (keys: readonly (keyof ReturnType<typeof draftOf>)[], latest: ReturnType<typeof draftOf>) => {
        for (const key of keys) {
          if (dirtyFieldsRef.current.has(key) && latest[key] !== originalBaseline.current?.[key] && latest[key] !== submitted.draft[key]) {
            throw new Error('ข้อมูลถูกแก้ไขจากผู้ใช้อื่นในช่องเดียวกัน กรุณาปิดและโหลดข้อมูลล่าสุด');
          }
        }
      };
      if (resolved.leadId && !progress.current.lead) {
        const result = await supabase.from('leads').select(leadColumns).eq('id', resolved.leadId).single();
        if (result.error) throw result.error;
        currentLead = result.data;
        if (!currentLead || currentLead.id !== resolved.leadId) throw new Error('สถานะลูกค้าเปลี่ยนแล้ว กรุณาปิดและโหลดข้อมูลล่าสุด');
        const latestDeal = classifySalesDeal(currentLead);
        if (latestDeal.blocksPurchaseModal) {
          throw new Error(
            latestDeal.isRentalPending
              ? 'รายการนี้เป็นการจองเช่ารอทำสัญญา ไม่สามารถบันทึกเป็นการขายหรือสร้างรายการขายจากหน้าต่างนี้ได้ กรุณาใช้เมนูทำสัญญาเช่าจริง'
              : latestDeal.isRentalActive
                ? 'รายการนี้เป็นสัญญาเช่าที่ใช้งานอยู่ ไม่สามารถบันทึกเป็นการขายจากหน้าต่างนี้ได้ กรุณาใช้ขั้นตอนเปลี่ยนเช่าเป็นซื้อในเมนูจัดการสัญญาเช่า'
                : 'ข้อมูลประเภทดีลขัดแย้งหรือสิ้นสุดการเช่าแล้ว ไม่สามารถบันทึกเป็นการขายจากหน้าต่างนี้ได้'
          );
        }
        if (!['booked', 'transferred', 'loan'].includes(getLeadStage(currentLead)) || stageOf(currentLead) !== leadInitial.current) throw new Error('สถานะลูกค้าเปลี่ยนแล้ว กรุณาปิดและโหลดข้อมูลล่าสุด');
        const latest = draftOf(currentLead, null);
        assertNoFieldConflict(resolved.saleId ? ['name', 'phone', 'occupation', 'agentName'] : ['name', 'phone', 'occupation', 'agentName', 'price', 'bank', 'method'], latest);
      }
      if (!mounted.current) return;
      if (resolved.saleId && !progress.current.sale) {
        const result = await supabase.from('sales').select(saleColumns).eq('id', resolved.saleId).single();
        if (result.error) throw result.error;
        currentSale = result.data;
        isLegacySale = Boolean(!currentSale?.lead_id && resolved.leadId);
        const isProtectedSale = Boolean(currentSale && !isLegacySale && currentSale.booking_route !== 'legacy_import' && (currentSale.project_interest_id || currentSale.external_booking_id));
        if (!currentSale || isProtectedSale || currentSale.id !== resolved.saleId || !['booked', 'transferred', 'loan'].includes(getLeadStage({ status: currentSale.contract_status })) || (!isLegacySale && stageOf(currentSale) !== initial)
          || (resolved.leadId && currentSale.lead_id && currentSale.lead_id !== resolved.leadId)) throw new Error('สถานะรายการขายเปลี่ยนแล้ว กรุณาปิดและโหลดข้อมูลล่าสุด');
        assertNoFieldConflict(['price', 'bank', 'method', 'landOfficePrice'], draftOf(currentLead, currentSale));
        const combinedDeal = classifySalesDeal({
          ...(currentLead || lead),
          saleId: currentSale?.id ?? suppliedSaleId ?? null,
          contract_status: currentSale?.contract_status ?? (lead as any)?.contract_status ?? null,
        });
        if (combinedDeal.isConflict) {
          throw new Error(getSalesDealConflictMessage(combinedDeal.reason));
        }
        if (combinedDeal.blocksPurchaseModal) {
          throw new Error(
            combinedDeal.isRentalPending
              ? 'รายการนี้เป็นการจองเช่ารอทำสัญญา ไม่สามารถบันทึกเป็นการขายหรือสร้างรายการขายจากหน้าต่างนี้ได้ กรุณาใช้เมนูทำสัญญาเช่าจริง'
              : combinedDeal.isRentalActive
                ? 'รายการนี้เป็นสัญญาเช่าที่ใช้งานอยู่ ไม่สามารถบันทึกเป็นการขายจากหน้าต่างนี้ได้ กรุณาใช้ขั้นตอนเปลี่ยนเช่าเป็นซื้อในเมนูจัดการสัญญาเช่า'
                : 'ข้อมูลประเภทดีลขัดแย้งหรือสิ้นสุดการเช่าแล้ว ไม่สามารถบันทึกเป็นการขายจากหน้าต่างนี้ได้'
          );
        }
      }
      if (!mounted.current) return;

      if (!progress.current.effectiveValues) {
        const latest = draftOf(currentLead, currentSale);
        const pick = <K extends keyof typeof latest>(k: K) => dirtyFieldsRef.current.has(k) ? submitted.draft[k] : latest[k];
        const parseNum = (v: string | undefined) => v?.trim() ? Number(v.replace(/,/g, '')) : null;
        progress.current.effectiveValues = {
          price: parseNum(pick('price')),
          bank: pick('bank'),
          method: pick('method'),
          landOfficePrice: parseNum(pick('landOfficePrice')),
          serverStage: stageOf((isLegacySale && currentLead) ? currentLead : (currentSale || currentLead || lead))
        };
      }
      const {
        price: effectivePrice,
        bank: effectiveBank,
        method: effectiveMethod,
        landOfficePrice: effectiveLandOfficePrice,
        serverStage: currentServerStage
      } = progress.current.effectiveValues;

      const effectiveChoices = [currentServerStage, ...salesDealNextStages(currentServerStage, effectiveMethod)];
      if (!effectiveChoices.includes(submitted.target)) {
        throw new Error(`วิธีชำระเงินหรือสถานะในระบบไม่ตรงกับขั้นตอนที่เลือก (${effectiveMethod === 'cash' ? 'เงินสด' : 'กู้ธนาคาร'})`);
      }

      const targetPlotId = currentSale?.plot_id || currentLead?.interested_plot_id || (lead as any)?.plot || (lead as any)?.plotId || (lead as any)?.interested_plot_name || resolved.plotId || modalPlotId;
      const submittedLifecycleDate = submitted.target === 'handover' ? submitted.handoverDate : submitted.eventDate;

      const effectiveTransitionError = salesDealTransitionError(currentServerStage, submitted.target, effectiveMethod, {
        bank: str(effectiveBank),
        reason: submitted.reason,
        date: submittedLifecycleDate,
        confirmed: submitted.confirmed,
        saleId: resolved.saleId,
        plotId: targetPlotId,
        hasPlot: Boolean(targetPlotId),
      });
      if (effectiveTransitionError) {
        throw new Error(effectiveTransitionError);
      }

      const targetContractStatus = salesDealContractStatus(submitted.target);
      const saleNeedsStatusSync = Boolean(currentSale && currentSale.contract_status !== targetContractStatus);

      let activeSaleId = resolved.saleId;
      if (!activeSaleId && resolved.leadId && targetPlotId) {
        const latestDealGuard = classifySalesDeal(currentLead || lead);
        if (latestDealGuard.blocksPurchaseModal) {
          throw new Error('รายการนี้เป็นดีลเช่าหรือมีสถานะขัดแย้ง ไม่อนุญาตให้สร้างรายการขายจากหน้าต่างนี้');
        }
        const { data: ensureRes, error: ensureErr } = await supabase.rpc('ensure_lead_sale_record', {
          p_lead_id: resolved.leadId,
          p_plot_id: targetPlotId,
          p_sale_price: effectivePrice || null,
          p_land_office_price: effectiveLandOfficePrice || null,
          p_bank_name: effectiveBank || null,
          p_payment_method: effectiveMethod || 'mortgage',
          p_stage: submitted.target,
          p_event_date: ['transferred', 'handover', 'cancelled'].includes(submitted.target) ? new Date(submittedLifecycleDate + 'T12:00:00+07:00').toISOString() : new Date().toISOString()
        });
        if (ensureErr) throw ensureErr;
        if (ensureRes && typeof ensureRes === 'object' && (ensureRes as any).sale_id) {
          activeSaleId = (ensureRes as any).sale_id;
          resolved.saleId = activeSaleId;
          progress.current.sale = true;
        }
      }

      if (activeSaleId && !progress.current.sale) {
        const patch: Row = {};
        if (stageChanged || saleNeedsStatusSync) Object.assign(patch, { crm_stage: submitted.target, contract_status: targetContractStatus });
        if (dirtyFieldsRef.current.has('method') && submitted.draft.method !== originalBaseline.current?.method) patch.payment_method = submitted.draft.method;
        const stamp = ['transferred', 'handover', 'cancelled'].includes(submitted.target) ? new Date(submittedLifecycleDate + 'T12:00:00+07:00').toISOString() : new Date().toISOString();
        if ((stageChanged || saleNeedsStatusSync || eventDateChanged) && submitted.target === 'contracted') patch.contracted_at = stamp;
        if ((stageChanged || saleNeedsStatusSync || eventDateChanged || submitted.target === 'transferred') && submitted.target === 'transferred') patch.transferred_at = stamp;
        if ((stageChanged || saleNeedsStatusSync || isHandoverDateDirtyRef.current || submitted.target === 'handover') && submitted.target === 'handover') patch.crm_handover_at = stamp;
        if (dirtyFieldsRef.current.has('price') && submitted.draft.price !== originalBaseline.current?.price) patch.sale_price = submitted.draft.price.trim() ? Number(submitted.draft.price.replace(/,/g, '')) : null;
        if (dirtyFieldsRef.current.has('landOfficePrice') && submitted.draft.landOfficePrice !== originalBaseline.current?.landOfficePrice) patch.land_office_price = submitted.draft.landOfficePrice?.trim() ? Number(submitted.draft.landOfficePrice.replace(/,/g, '')) : null;
        if (dirtyFieldsRef.current.has('bank') && submitted.draft.bank !== originalBaseline.current?.bank) patch.bank_name = submitted.draft.bank.trim() || null;
        if (Object.keys(patch).length) {
          let query = supabase.from('sales').update(patch).eq('id', activeSaleId);
          for (const key of ['crm_stage', 'contract_status', 'updated_at'] as const) query = currentSale?.[key] == null ? query.is(key, null) : query.eq(key, currentSale[key]);
          if (currentSale?.payment_method != null) query = query.eq('payment_method', currentSale.payment_method);
          if (isLegacySale || currentSale?.booking_route === 'legacy_import') {
            const { error: failure } = await query;
            if (failure) throw failure;
          } else {
            const { data, error: failure } = await query.select('id').single();
            if (failure) throw failure;
            if (!data?.id) throw new Error('ไม่พบรายการขายที่สามารถอัปเดตได้');
          }
          progress.current.sale = true;
        }
        if (!mounted.current) return;
      }

      const targetLeadStatus = salesDealLeadStatus(submitted.target);
      const leadNeedsStatusSync = Boolean(currentLead && currentLead.status !== targetLeadStatus);
      if (resolved.leadId && !progress.current.lead) {
        const stamp = new Date().toISOString();
        const dealPrice = effectivePrice;
        const dealBank = effectiveBank;
        const dealMethod = effectiveMethod;
        const transferPromoNoteLines =
          submitted.target === 'transferred' && evaluatedTransferPromos.length > 0
            ? evaluatedTransferPromos.map((tp, idx) => {
                const key = String(tp.row.id || idx);
                const decision = transferPromoDecisions[key] || getDefaultTransferPromoDecision(tp);
                const label =
                  decision === 'forfeit'
                    ? '❌ ตัดสิทธิ์ (เลยกำหนด)'
                    : decision === 'override'
                    ? `🟡 อนุโลมให้สิทธิ์ (${transferPromoOverrideReasons[key]?.trim() || 'ผู้บริหารอนุมัติ'})`
                    : '✅ อนุมัติสิทธิ์วันโอน';
                return `• โปรเงื่อนไขวันโอน [${tp.row.item_name}]: ${label}`;
              })
            : [];
        const dateNoteLine = submitted.target === 'handover'
          ? `\n• วันที่รับมอบบ้าน: ${submitted.handoverDate}`
          : lifecycle
            ? `\n• วันที่ทำรายการ: ${submitted.eventDate}`
            : '';
        const added = `[${stamp} อัปเดตข้อมูลการขาย โดย ${currentUser?.username || currentUser?.displayName || 'ฝ่ายขาย'}] ${option.label}\n${customerDealSummary(dealPrice, dealBank, effectiveLandOfficePrice)}\n• วิธีชำระเงิน: ${dealMethod === 'cash' ? 'เงินสด' : 'กู้ธนาคาร'}${submitted.reason ? '\n• เหตุผล: ' + submitted.reason : ''}${dateNoteLine}${transferPromoNoteLines.length > 0 ? '\n' + transferPromoNoteLines.join('\n') : ''}${submitted.note ? '\n' + submitted.note : ''}`;
        const patch: Row = { notes: `${added}\n\n${str(currentLead?.notes)}`, updated_at: stamp };
        if (stageChanged || leadInitial.current !== submitted.target || leadNeedsStatusSync) Object.assign(patch, { status: targetLeadStatus, crm_status: option.label });
        if ((stageChanged || leadNeedsStatusSync || eventDateChanged || !currentLead?.transferred_date || submitted.target === 'transferred') && submitted.target === 'transferred') patch.transferred_date = new Date(submitted.eventDate + 'T12:00:00+07:00').toISOString();
        for (const [key, column] of [['name', 'customer_name'], ['phone', 'phone'], ['occupation', 'occupation'], ['agentName', 'agent_name']] as const) {
          if (dirtyFieldsRef.current.has(key)) patch[column] = submitted.draft[key]?.trim() || null;
        }
        let query = supabase.from('leads').update(patch).eq('id', resolved.leadId);
        query = currentLead?.updated_at == null ? query.is('updated_at', null) : query.eq('updated_at', currentLead.updated_at);
        const { data, error: failure } = await query.select('id').single();
        if (failure) throw failure;
        if (!data?.id) throw new Error('ข้อมูลลูกค้าหรือประวัติในระบบเปลี่ยนไปแล้ว กรุณาโหลดข้อมูลล่าสุด');
        progress.current.lead = true;
      }
      if (!mounted.current) return;
      const isLifecycleTarget = ['transferred', 'handover', 'cancelled'].includes(submitted.target);
      const historyCreatedAt = isLifecycleTarget ? new Date(submittedLifecycleDate + 'T12:00:00+07:00').toISOString() : submitted.occurredAt;
      const needsHistoryEntry = stageChanged || leadNeedsStatusSync || saleNeedsStatusSync || eventDateChanged || isHandoverDateDirtyRef.current || (!resolved.leadId && submitted.note) || (submitted.target === 'transferred') || (submitted.target === 'handover');
      if (!progress.current.history && needsHistoryEntry) {
        const baseCheckQ = supabase.from('status_history')
          .select('id,created_at')
          .eq('entity_type', resolved.leadId ? 'lead' : 'sale')
          .eq('entity_id', resolved.leadId || resolved.saleId)
          .eq('new_status', submitted.target);
        const checkQ = await ((baseCheckQ as any).order ? (baseCheckQ as any).order('created_at', { ascending: false }).limit(1) : baseCheckQ.limit(1));

        const recordedStamp = submitted.occurredAt || new Date().toISOString();
        const detail = [
          submitted.reason,
          submitted.note,
          effectiveBank ? `ธนาคาร: ${effectiveBank}` : '',
          `วิธีชำระเงิน: ${effectiveMethod === 'cash' ? 'เงินสด' : 'กู้ธนาคาร'}`,
          effectiveLandOfficePrice ? `ราคา ทด.13: ฿${effectiveLandOfficePrice.toLocaleString('th-TH')}` : '',
          `[บันทึกเข้าระบบ: ${recordedStamp}]`
        ].filter(Boolean).join(' | ');

        if (checkQ.data && Array.isArray(checkQ.data) && checkQ.data.length > 0) {
          const existingHistoryId = checkQ.data[0].id;
          if (eventDateChanged || checkQ.data[0].created_at !== historyCreatedAt) {
            await supabase.from('status_history').update({
              created_at: historyCreatedAt,
              changed_by: `${currentUser?.username || currentUser?.displayName || 'ฝ่ายขาย'}${detail ? ' (' + detail + ')' : ''}`
            }).eq('id', existingHistoryId);
          }
          progress.current.history = true;
        } else {
          const result = await supabase.from('status_history').insert({
            entity_type: resolved.leadId ? 'lead' : 'sale', entity_id: resolved.leadId || resolved.saleId,
            old_status: initial, new_status: submitted.target,
            changed_by: `${currentUser?.username || currentUser?.displayName || 'ฝ่ายขาย'}${detail ? ' (' + detail + ')' : ''}`,
            created_at: historyCreatedAt,
          }).select('id').single();
          if (result.error) throw result.error;
          if (!result.data?.id) throw new Error('บันทึกประวัติสถานะยังไม่สำเร็จ');
          progress.current.history = true;
        }
      }

      if (targetPlotId && (stageChanged || leadNeedsStatusSync || saleNeedsStatusSync || submitted.target === 'transferred' || submitted.target === 'handover')) {
        if (submitted.target === 'transferred') {
          try {
            await supabase.from('plots').update({ sale_status: 'transferred', has_customer: true }).eq('id', targetPlotId);
          } catch {}

          // Persist Transfer-Day Promotion Decisions (Approve / Forfeit / Override)
          if (evaluatedTransferPromos.length > 0) {
            const actorLabel = currentUser?.displayName || currentUser?.username || 'ฝ่ายขาย';
            for (let idx = 0; idx < evaluatedTransferPromos.length; idx++) {
              const tp = evaluatedTransferPromos[idx];
              if (!tp.row.id) continue;
              const key = String(tp.row.id);
              const decision = transferPromoDecisions[key] || getDefaultTransferPromoDecision(tp);
              const promoPatch = buildTransferPromoDecisionPatch(tp, decision, {
                transferDateStr: submitted.eventDate,
                actorLabel,
                overrideReason: transferPromoOverrideReasons[key],
              });
              try {
                await supabase.from('plot_promotions').update(promoPatch).eq('id', tp.row.id);
              } catch (promoErr) {
                console.warn('Transfer promo status update notice:', promoErr);
              }
            }
          }
        } else if (submitted.target === 'handover') {
          try {
            const handoverStamp = new Date(submitted.handoverDate + 'T12:00:00+07:00').toISOString();
            await supabase.from('plots').update({ handover_completed_at: handoverStamp, handover_status: 'completed' }).eq('id', targetPlotId);
          } catch {}
        }
      }
      if (typeof window !== 'undefined') {
        broadcastSalesSync({ type: 'sales_deal_saved', timestamp: Date.now() });
      }
      progress.current.payload = null;
      progress.current.effectiveValues = null;
      dirtyFieldsRef.current.clear();
      originalBaseline.current = { ...submitted.draft };
      setBaselineState({ ...submitted.draft });
      initialEventDateRef.current = submitted.eventDate;
      isEventDateDirtyRef.current = false;
      initialHandoverDateRef.current = submitted.handoverDate;
      isHandoverDateDirtyRef.current = false;
      if (submitted.target === 'handover') {
        setSavedHandoverDate(submitted.handoverDate);
      }
      if (mounted.current) onSaved(`อัปเดตข้อมูลลูกค้าและการขายแล้ว${stageChanged ? ` — ${option.label}` : ''}`);
    } catch (failure) {
      if (!mounted.current) return;
      let message = failure instanceof Error ? failure.message : (failure as { message?: string })?.message || 'บันทึกไม่สำเร็จ';
      if ((failure as any)?.code === 'PGRST116' || message.includes('multiple (or no) rows returned') || message.includes('0 rows')) {
        message = 'ข้อมูลถูกแก้ไขจากผู้ใช้อื่นก่อนบันทึก กรุณาโหลดข้อมูลล่าสุด';
      }
      const partial = progress.current.lead || progress.current.sale || progress.current.history;
      setError(`${partial ? 'บันทึกบางส่วนแล้ว ยังไม่ครบ: ' : ''}${message}${partial ? ' กดลองบันทึกต่อโดยไม่เปลี่ยนข้อมูล' : ''}`);
      if (!partial) {
        progress.current.payload = null;
        progress.current.effectiveValues = null;
      }
    } finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }

  const canEditHandoverDate = Boolean(
    canEditSalesRole(currentUser?.role) &&
    !protectedSale &&
    !loading &&
    initial === 'handover' &&
    Boolean(resolved?.saleId || resolved?.plotId || resolved?.leadId || modalPlotId)
  );

  async function saveHandoverDate(dateOverride?: string) {
    const chosenDate = (dateOverride ?? handoverDate ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(chosenDate)) {
      setError('กรุณาระบุวันที่รับมอบบ้านให้ถูกต้อง');
      return;
    }
    if (!canEditHandoverDate || inFlight.current || savingHandoverDate) return;

    inFlight.current = true;
    setSavingHandoverDate(true);
    setError('');
    try {
      const handoverStamp = new Date(chosenDate + 'T12:00:00+07:00').toISOString();
      const nowIso = new Date().toISOString();
      const actorLabel = currentUser?.username || currentUser?.displayName || 'ฝ่ายขาย';
      const targetPlotId = resolved?.plotId || modalPlotId || null;

      const execVerifiedUpdate = async (
        table: 'sales' | 'plots',
        payload: Record<string, unknown>,
        id: string
      ): Promise<{ saved: boolean; errorMessage: string | null }> => {
        try {
          const builder = supabase.from(table).update(payload).eq('id', id) as any;
          const selectBuilder = builder && typeof builder.select === 'function' ? builder.select('id') : null;
          const useSelect = Boolean(selectBuilder && typeof selectBuilder.then === 'function');
          const res = useSelect ? await selectBuilder : await builder;
          if (res?.error) {
            return { saved: false, errorMessage: res.error.message || `อัปเดต ${table} ไม่สำเร็จ` };
          }
          if (useSelect && Array.isArray(res?.data) && res.data.length === 0) {
            return { saved: false, errorMessage: `ไม่พบรายการหรือไม่มีสิทธิ์อัปเดตตาราง ${table}` };
          }
          return { saved: true, errorMessage: null };
        } catch (err) {
          return { saved: false, errorMessage: err instanceof Error ? err.message : `อัปเดต ${table} ไม่สำเร็จ` };
        }
      };

      let saleSaved = false;
      let plotSaved = false;
      let saleErrorMessage: string | null = null;
      let plotErrorMessage: string | null = null;

      // 1a. Prefer SECURITY DEFINER RPC (handles sealed/external-cutover & legacy sales cleanly)
      if (resolved?.saleId && typeof (supabase as any).rpc === 'function') {
        try {
          const rpcRes = await supabase.rpc('update_sale_handover_date', {
            p_sale_id: resolved.saleId,
            p_handover_date: chosenDate,
          });
          if (!rpcRes?.error) {
            saleSaved = true;
            if ((rpcRes?.data as any)?.plot_updated) {
              plotSaved = true;
            }
          } else {
            const msg = String(rpcRes.error.message || '');
            const code = String((rpcRes.error as any).code || '');
            const isMissingRpc =
              code === '42883' ||
              code === 'PGRST202' ||
              /could not find the function|does not exist/i.test(msg);
            if (!isMissingRpc) {
              saleErrorMessage = msg || saleErrorMessage;
            }
          }
        } catch {
          // Fallback below when RPC is unavailable
        }
      }

      // 1b. Direct sales.crm_handover_at update (Native Sidebar path)
      if (!saleSaved && resolved?.saleId) {
        const directRes = await execVerifiedUpdate(
          'sales',
          { crm_handover_at: handoverStamp, updated_at: nowIso },
          resolved.saleId
        );
        if (directRes.saved) {
          saleSaved = true;
        } else if (directRes.errorMessage) {
          saleErrorMessage = directRes.errorMessage;
        }
      }

      // 1c. Fallback via ensure_lead_sale_record RPC (issues scoped sale_tx_write_permits for linked sales)
      if (!saleSaved && resolved?.leadId && targetPlotId && typeof (supabase as any).rpc === 'function') {
        try {
          const ensureRes = await supabase.rpc('ensure_lead_sale_record', {
            p_lead_id: resolved.leadId,
            p_plot_id: targetPlotId,
            p_sale_price: null,
            p_land_office_price: null,
            p_bank_name: null,
            p_payment_method: null,
            p_stage: 'handover',
            p_event_date: handoverStamp,
          });
          if (!ensureRes?.error) {
            saleSaved = true;
          } else if (!saleErrorMessage && ensureRes.error.message) {
            saleErrorMessage = ensureRes.error.message;
          }
        } catch {
          // non-fatal; plots.handover_completed_at sync below still runs
        }
      }

      // 2. Always sync plots.handover_completed_at (allowed by stock guard since has_customer & sale_status are unchanged)
      if (targetPlotId) {
        const plotRes = await execVerifiedUpdate(
          'plots',
          { handover_completed_at: handoverStamp, handover_status: 'completed' },
          targetPlotId
        );
        if (plotRes.saved) {
          plotSaved = true;
        } else if (plotRes.errorMessage) {
          plotErrorMessage = plotRes.errorMessage;
        }
      }

      // Never report fake success if neither sales nor plots persisted the date
      if (!saleSaved && !plotSaved) {
        throw new Error(
          saleErrorMessage ||
            plotErrorMessage ||
            'ไม่สามารถบันทึกวันที่รับมอบบ้านลงฐานข้อมูลได้ กรุณาตรวจสอบสิทธิ์หรือลองใหม่อีกครั้ง'
        );
      }

      // 3. Upsert status_history for handover stage (fall back to insert if update is blocked by RLS)
      if (resolved?.leadId || resolved?.saleId) {
        try {
          const entityType = resolved?.leadId ? 'lead' : 'sale';
          const entityId = resolved?.leadId || resolved?.saleId;
          const baseCheckQ = supabase
            .from('status_history')
            .select('id,created_at')
            .eq('entity_type', entityType)
            .eq('entity_id', entityId)
            .eq('new_status', 'handover');
          const checkQ = await ((baseCheckQ as any).order ? (baseCheckQ as any).order('created_at', { ascending: false }).limit(1) : baseCheckQ.limit(1));
          let historyUpdated = false;
          if (checkQ?.data && Array.isArray(checkQ.data) && checkQ.data.length > 0) {
            const upd = await supabase
              .from('status_history')
              .update({
                created_at: handoverStamp,
                changed_by: `${actorLabel} (อัปเดตวันที่รับมอบบ้าน: ${chosenDate})`,
              })
              .eq('id', checkQ.data[0].id);
            historyUpdated = !upd?.error;
          }
          if (!historyUpdated) {
            await supabase.from('status_history').insert({
              entity_type: entityType,
              entity_id: entityId,
              old_status: 'transferred',
              new_status: 'handover',
              changed_by: `${actorLabel} (บันทึกวันที่รับมอบบ้าน: ${chosenDate})`,
              created_at: handoverStamp,
            });
          }
        } catch {
          // non-blocking history update
        }
      }

      // 4. Append handover date note to leads without touching stage or transfer date
      if (resolved?.leadId) {
        try {
          const leadRes = await supabase.from('leads').select('id,notes').eq('id', resolved.leadId).maybeSingle();
          const prevNotes = str(leadRes?.data?.notes);
          const noteLine = `[${nowIso} 🔑 บันทึกวันที่รับมอบบ้าน โดย ${actorLabel}]\n• วันที่รับมอบบ้าน: ${chosenDate}`;
          await supabase
            .from('leads')
            .update({ notes: prevNotes ? `${noteLine}\n\n${prevNotes}` : noteLine, updated_at: nowIso })
            .eq('id', resolved.leadId);
        } catch {
          // non-blocking lead note
        }
      }

      if (typeof window !== 'undefined') {
        broadcastSalesSync({ type: 'sales_deal_saved', saleId: resolved?.saleId || undefined, leadId: resolved?.leadId || undefined, timestamp: Date.now() });
      }
      setHandoverDateState(chosenDate);
      setSavedHandoverDate(chosenDate);
      initialHandoverDateRef.current = chosenDate;
      isHandoverDateDirtyRef.current = false;
      if (mounted.current) onSaved(`บันทึกวันที่รับมอบบ้าน (${chosenDate}) เรียบร้อยแล้ว`);
    } catch (failure) {
      if (mounted.current) {
        setError(failure instanceof Error ? failure.message : (failure as { message?: string })?.message || 'บันทึกวันที่รับมอบบ้านไม่สำเร็จ');
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setSavingHandoverDate(false);
    }
  }
  const locked = busy || loading || !resolved || Boolean(progress.current.payload);
  const field = (key: keyof Draft, label: string, disabled = false) => <label className="block text-sm font-semibold">{label}<input aria-label={label} value={draft[key]} disabled={locked || disabled} onChange={e => setDraft({ ...draft, [key]: e.target.value })} className="block w-full border rounded-xl p-2 mt-1 disabled:bg-slate-50" /></label>;
  const resolveConflict = () => {
    const authoritative = serverSnapshot.current;
    const freshStage = authoritative?.stage || stageOf(lead);
    if (authoritative?.leadStage) {
      leadInitial.current = authoritative.leadStage;
    }
    setInitial(freshStage);
    setTarget(freshStage);
    setConfirmed(false);
    if (authoritative?.values && originalBaseline.current) {
      originalBaseline.current = { ...authoritative.values };
      setBaselineState({ ...authoritative.values });
      setDraftState(cur => {
        const next = { ...cur };
        for (const key of Object.keys(authoritative.values) as (keyof Draft)[]) {
          if (!dirtyFieldsRef.current.has(key)) {
            (next as any)[key] = authoritative.values[key];
          }
        }
        draftRef.current = next;
        return next;
      });
    }
    const serverEventDate = extractInitialEventDate((authoritative?.values as any) || lead);
    if (serverEventDate) {
      setEventDateState(serverEventDate);
      initialEventDateRef.current = serverEventDate;
      isEventDateDirtyRef.current = false;
    }
    setConflictNotice(null);
    setError("");
  };
  const canSave = Boolean(editable && !protectedSale && !busy && !loading && resolved && (changed || progress.current.payload) && !conflictNotice);
  const lockReason: SalesDealEditorModel['lockReason'] = protectedSale
    ? 'protected_crm'
    : !canEditSalesRole(currentUser?.role)
    ? 'read_only_role'
    : terminal
    ? 'terminal_stage'
    : !Boolean(leadId || suppliedSaleId)
    ? 'missing_record'
    : null;
  const protectedSummary = protectedSale
    ? { id: protectedSale.id, stage: protectedSale.stage, editingAvailable: protectedSale.editingAvailable }
    : null;
  if (renderEditor) return renderEditor({ draft: protectedSale ? { ...draft, ...protectedSale.details } : draft, setDraft,
    initial: protectedSale?.stage || initial, target: protectedSale?.stage || target, setTarget,
    note, setNote, reason, setReason, eventDate, setEventDate,
    handoverDate, setHandoverDate, savedHandoverDate, canEditHandoverDate, saveHandoverDate, savingHandoverDate,
    choices: protectedSale ? [protectedSale.stage] : choices,
    busy, loading, locked: locked || !editable || Boolean(protectedSale), editable: editable && !protectedSale,
    error, resolved, canSave, save, conflictNotice, resolveConflict,
    protectedSale: protectedSummary, lockReason, changed });
  return <SalesOverlay role="dialog" aria-modal="true" aria-label="สถานะหลังจอง" className="fixed inset-0 z-[300] bg-slate-950/70 flex items-center justify-center p-4">
    <div className="bg-white rounded-2xl w-full max-w-lg p-5 space-y-4 max-h-[90vh] overflow-y-auto">
      <div className="flex justify-between gap-3"><h2 className="font-bold">{editable && !protectedSale ? 'อัปเดตข้อมูลลูกค้าและการขาย' : 'รายละเอียดสถานะลูกค้า'}</h2><button type="button" disabled={busy} onClick={onClose} className="text-sm font-bold">ปิด</button></div>
      {conflictNotice && (
        <div role="alert" className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 flex items-center justify-between gap-2">
          <span>⚠️ {conflictNotice}</span>
          <button type="button" onClick={resolveConflict} className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-[11px] shrink-0 cursor-pointer">ยอมรับสถานะใหม่</button>
        </div>
      )}
      <p className="text-sm">{str(lead.customer_name || lead.name)} · {str(lead.project_name || lead.interest)}</p>
      <p className="text-xs text-slate-600">แปลง: {str(lead.interested_plot_name || lead.interested_plot_id || lead.plotName || lead.plot || 'ยังไม่ระบุ')}</p>
      {loading && <p role="status">กำลังโหลดข้อมูลล่าสุด…</p>}
      {protectedSale ? <section aria-label="รายละเอียดรายการขาย CRM" className="space-y-3">
        <p className="text-sm text-amber-900">{protectedSale.editingAvailable
          ? 'ข้อมูลต้นทางของ CRM ยังคงเดิม การแก้ข้อมูลปัจจุบันใช้คำสั่งเซิร์ฟเวอร์ที่ตรวจสิทธิ์และบันทึกประวัติ'
          : 'รายการขายนี้อยู่ใน CRM ที่ป้องกันการเขียนโดยตรง ข้อมูลด้านล่างอ่านได้อย่างเดียว งานหลังจองต้องใช้คำสั่งฝั่งเซิร์ฟเวอร์ที่ได้รับอนุญาต'}</p>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div><dt className="font-semibold">ชื่อลูกค้า</dt><dd>{protectedSale.details.name || 'ยังไม่ระบุ'}</dd></div>
          <div><dt className="font-semibold">เบอร์โทรศัพท์</dt><dd>{protectedSale.details.phone || 'ยังไม่ระบุ'}</dd></div>
          <div><dt className="font-semibold">สถานะปัจจุบัน</dt><dd>{stages.find(stage => stage.id === protectedSale.stage)?.label || protectedSale.stage}</dd></div>
          <div><dt className="font-semibold">ราคาขายสุทธิ</dt><dd>{protectedSale.details.price === '' ? 'ยังไม่ระบุ' : Number(protectedSale.details.price).toLocaleString('th-TH') + ' บาท'}</dd></div>
          <div><dt className="font-semibold">ราคา ทด.13</dt><dd>{protectedSale.details.landOfficePrice ? Number(protectedSale.details.landOfficePrice).toLocaleString('th-TH') + ' บาท' : 'ยังไม่ระบุ'}</dd></div>
          <div><dt className="font-semibold">ธนาคาร</dt><dd>{protectedSale.details.bank || 'ยังไม่ระบุ'}</dd></div>
          <div><dt className="font-semibold">วิธีชำระเงิน</dt><dd>{protectedSale.method === 'cash' ? 'เงินสด' : protectedSale.method === 'mortgage' ? 'กู้ธนาคาร' : 'ยังไม่มีหลักฐานวิธีชำระเงิน'}</dd></div>
        </dl>
        {protectedSale.history && <CustomerHistoryTimeline history={protectedSale.history} />}
        <p className="text-xs text-slate-500">ลูกค้าเก่าเก็บประวัติจากดีลเดิมได้ แม้ไม่มี Lead หรือวันที่บางขั้นตอน</p>
        {editingCrmDetails ? <>
          <CustomerDealDetailsEditor saleId={protectedSale.id} projectName={projectName} currentUserId={actorId}
            onBusyChange={setBusy} onSaved={() => onSaved('อัปเดตข้อมูลลูกค้าและดีล CRM แล้ว')} />
          <button type="button" disabled={busy} onClick={() => setEditingCrmDetails(false)} className="text-sm font-semibold disabled:opacity-50">ปิดการแก้ข้อมูล</button>
        </> : <>
          {protectedSale.editingAvailable === true && canEditSalesRole(currentUser?.role) && <button type="button" disabled={loading || busy || !projectName || !actorId}
            onClick={() => setEditingCrmDetails(true)} className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold disabled:opacity-50">แก้ข้อมูลลูกค้า ราคา และธนาคาร</button>}
          <PostBookingLink saleId={protectedSale.id} label="เปิดประวัติและงานหลังจอง →" />
        </>}
      </section> : editable ? <>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{field('name', 'ชื่อลูกค้า', !resolved?.leadId)}{field('phone', 'เบอร์โทรศัพท์', !resolved?.leadId)}{field('occupation', 'อาชีพ', !resolved?.leadId)}{field('price', 'ราคาขายสุทธิ')}{field('landOfficePrice', 'ราคา ทด.13 (ประเมินที่ดิน)')}<label className="block text-sm font-semibold">ธนาคาร / วิธีชำระเงิน<select aria-label="ธนาคาร" value={draft.bank} disabled={locked} onChange={e => { setDraft({ ...draft, bank: e.target.value, method: e.target.value === CASH_BANK_OPTION ? 'cash' : 'mortgage' }); setTarget(initial); setConfirmed(false); }} className="block w-full border rounded-xl p-2 mt-1 disabled:bg-slate-50">
          <option value="">-- เลือกธนาคาร/เงินสด --</option>
          {SALES_BANK_NAMES.map(bank => <option key={bank} value={bank}>{bank}</option>)}
          <option value={CASH_BANK_OPTION}>💵 ซื้อเงินสด</option>
          {baseline?.bank && !SALES_BANK_NAMES.includes(baseline.bank) && baseline.bank !== CASH_BANK_OPTION && <option value={baseline.bank}>{baseline.bank}</option>}
        </select></label>
        <label className="block text-sm font-semibold">วิธีชำระเงิน<select aria-label="วิธีชำระเงิน" value={draft.method} disabled={locked} onChange={e => { const method = e.target.value as Draft['method']; setDraft({ ...draft, method, bank: method === 'cash' ? CASH_BANK_OPTION : draft.bank === CASH_BANK_OPTION ? '' : draft.bank }); setTarget(initial); setConfirmed(false); }} className="block w-full border rounded-xl p-2 mt-1"><option value="mortgage">กู้ธนาคาร</option><option value="cash">เงินสด</option></select></label></div>
        {!loading && resolved && !resolved.leadId && <p className="text-xs text-slate-600">รายการนี้ยังไม่เชื่อมกับ Lead จึงแก้ชื่อและเบอร์โทรจากหน้าจัดการลูกค้าเดิม หมายเหตุที่กรอกจะอยู่ในประวัติสถานะรายการขาย</p>}
        <label className="block text-sm font-semibold">สถานะหลังจอง<select aria-label="สถานะหลังจอง" className="block w-full border rounded-xl p-2 mt-1" value={target} disabled={locked} onChange={e => { setTarget(e.target.value); setConfirmed(false); }}>{choices.map(id => <option key={id} value={id}>{stages.find(s => s.id === id)?.label || id}</option>)}</select></label>
        <label className="block text-sm">หมายเหตุ<textarea aria-label="หมายเหตุสถานะ" value={note} disabled={locked} onChange={e => setNote(e.target.value)} className="block w-full border rounded-xl p-2" /></label>
        {reasonRequired && <label className="block text-sm font-semibold">เหตุผล<textarea aria-label="เหตุผล" value={reason} disabled={locked} onChange={e => { setReason(e.target.value); setConfirmed(false); }} className="block w-full border rounded-xl p-2 mt-1" /></label>}
        {target !== initial && target === 'cancelled' && <label className="block text-sm font-semibold">ประเภทการยกเลิก<select aria-label="ประเภทการยกเลิก" value={cancelCategory} disabled={locked} onChange={e => { setCancelCategory(e.target.value); setConfirmed(false); }} className="block w-full border rounded-xl p-2 mt-1"><option value="booking_cancelled">ยกเลิกจอง</option><option value="downpayment_abandoned">ยุติการผ่อนดาวน์</option><option value="final_loan_rejection">สินเชื่อไม่ผ่านและยุติการซื้อ</option><option value="other">เหตุผลอื่น</option></select></label>}
        {lifecycle && <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
          {target === 'transferred' && (
            <div className="bg-white/95 rounded-xl p-3 border border-amber-300 shadow-sm text-xs space-y-1.5">
              <div className="font-bold text-slate-800 text-sm mb-1 flex items-center justify-between">
                <span>ข้อมูลราคาในการโอนกรรมสิทธิ์</span>
                <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">ขั้นตอนโอน</span>
              </div>
              <div className="flex justify-between items-center text-slate-700 py-0.5 border-b border-slate-100">
                <span>ราคาขายสุทธิ (ตกลง):</span>
                <span className="font-bold text-slate-900">{draft.price ? `฿${Number(draft.price.replace(/,/g, '')).toLocaleString('th-TH')} บาท` : 'ยังไม่ระบุ'}</span>
              </div>
              <div className="flex justify-between items-center text-slate-700 py-0.5">
                <span>📑 ยอด ทด.13 (ราคาจดทะเบียนที่ดิน):</span>
                <span className="font-bold text-blue-700">{draft.landOfficePrice ? `฿${Number(draft.landOfficePrice.replace(/,/g, '')).toLocaleString('th-TH')} บาท` : <span className="text-amber-700 font-medium">ยังไม่ระบุ (สามารถระบุด้านบนได้)</span>}</span>
              </div>
            </div>
          )}

          {/* 🎯 Transfer-Day Conditioned Promotions Verification Panel */}
          {target === 'transferred' && evaluatedTransferPromos.length > 0 && (
            <div className="bg-white rounded-xl p-3 border-2 border-indigo-200 shadow-xs space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-1 border-b border-indigo-100 pb-2">
                <span className="text-xs font-black text-indigo-950">
                  🎯 ตรวจสิทธิ์โปรเงื่อนไขวันโอน ({evaluatedTransferPromos.length} รายการ)
                </span>
                <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                  เทียบกับวันโอน: {formatShortThaiDate(eventDate) || eventDate}
                </span>
              </div>

              <div className="space-y-2">
                {evaluatedTransferPromos.map((tp, idx) => {
                  const key = String(tp.row.id || idx);
                  const decision = transferPromoDecisions[key] || getDefaultTransferPromoDecision(tp);
                  const isDiscountApplied = appliedTransferDiscountIds.includes(key);
                  const statusTone =
                    tp.eligibility === 'expired'
                      ? 'bg-rose-100 text-rose-900 border-rose-300'
                      : tp.eligibility === 'on_track' || tp.eligibility === 'urgent' || tp.eligibility === 'approved'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : tp.eligibility === 'forfeited'
                      ? 'bg-slate-200 text-slate-600 border-slate-300'
                      : 'bg-indigo-50 text-indigo-800 border-indigo-200';

                  return (
                    <div
                      key={key}
                      className={`p-2.5 rounded-xl border space-y-2 ${
                        decision === 'forfeit'
                          ? 'bg-slate-50 border-slate-200'
                          : decision === 'override'
                          ? 'bg-amber-50/60 border-amber-300'
                          : 'bg-emerald-50/40 border-emerald-200'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-1.5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-black text-slate-900">
                              {tp.isCashOrDiscount ? '💵' : '🎁'} {tp.row.item_name}
                            </span>
                            {tp.cashValue > 0 && (
                              <span className="text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                ฿{tp.cashValue.toLocaleString('th-TH')}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] font-semibold text-slate-600 mt-0.5">
                            เงื่อนไข: {tp.conditionText}
                          </p>
                        </div>

                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-lg border shrink-0 w-fit ${statusTone}`}>
                          {tp.eligibility === 'expired'
                            ? `🔴 เลยกำหนด ${Math.abs(tp.daysRemaining || 0)} วัน`
                            : tp.eligibility === 'on_track' || tp.eligibility === 'urgent'
                            ? `🟢 โอนทันกำหนด (${tp.deadlineThaiLabel})`
                            : tp.statusBadgeText}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => {
                            manualDecisionKeysRef.current.add(key);
                            setTransferPromoDecisions((prev) => ({ ...prev, [key]: 'approve' }));
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                            decision === 'approve'
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                          }`}
                        >
                          ✅ อนุมัติสิทธิ์
                        </button>
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => {
                            manualDecisionKeysRef.current.add(key);
                            setTransferPromoDecisions((prev) => ({ ...prev, [key]: 'forfeit' }));
                            if (isDiscountApplied) {
                              handleToggleApplyTransferDiscount(key, tp.cashValue);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                            decision === 'forfeit'
                              ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-rose-50'
                          }`}
                        >
                          ❌ ตัดสิทธิ์
                        </button>
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => {
                            manualDecisionKeysRef.current.add(key);
                            setTransferPromoDecisions((prev) => ({ ...prev, [key]: 'override' }));
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                            decision === 'override'
                              ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50'
                          }`}
                        >
                          🟡 อนุโลม
                        </button>

                        {tp.isCashOrDiscount &&
                          tp.cashValue > 0 &&
                          (decision === 'approve' || decision === 'override') &&
                          !tp.isAlreadyDecided && (
                            <button
                              type="button"
                              disabled={locked}
                              onClick={() => handleToggleApplyTransferDiscount(key, tp.cashValue)}
                              className={`ml-auto px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                                isDiscountApplied
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-indigo-50 text-indigo-800 border-indigo-300 hover:bg-indigo-100'
                              }`}
                            >
                              {isDiscountApplied
                                ? `✓ หัก ฿${tp.cashValue.toLocaleString('th-TH')} จากราคาขายแล้ว (กดเพื่อยกเลิก)`
                                : `💰 หักส่วนลด ฿${tp.cashValue.toLocaleString('th-TH')} จากราคาขาย`}
                            </button>
                          )}
                      </div>

                      {decision === 'override' && (
                        <input
                          type="text"
                          disabled={locked}
                          aria-label={`เหตุผลอนุโลม ${tp.row.item_name}`}
                          value={transferPromoOverrideReasons[key] || ''}
                          onChange={(e) =>
                            setTransferPromoOverrideReasons((prev) => ({
                              ...prev,
                              [key]: e.target.value,
                            }))
                          }
                          placeholder="ระบุเหตุผลการอนุโลม เช่น ธนาคารอนุมัติช้า / ผู้บริหารอนุมัติ..."
                          className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-amber-300 rounded-lg"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {target === 'handover' ? (
            <label className="block text-sm font-semibold text-sky-900">
              🔑 วันที่รับมอบบ้าน (ระบุย้อนหลังได้)
              <input
                aria-label="วันที่รับมอบบ้าน"
                type="date"
                value={handoverDate}
                disabled={locked}
                onChange={e => { setHandoverDate(e.target.value); setConfirmed(false); }}
                className="block w-full border border-sky-300 bg-white rounded-xl p-2 mt-1"
              />
            </label>
          ) : (
            <label className="block text-sm font-semibold">
              {target === 'transferred' ? '🗓️ วันที่โอนกรรมสิทธิ์ (ระบุย้อนหลังได้)' : 'วันที่ทำรายการ'}
              <input
                aria-label="วันที่ทำรายการ"
                type="date"
                value={eventDate}
                disabled={locked}
                onChange={e => { setEventDate(e.target.value); setConfirmed(false); }}
                className="block w-full border rounded-xl p-2 mt-1"
              />
            </label>
          )}
          <label className="flex gap-2 text-sm"><input type="checkbox" aria-label="ยืนยันรายการ" checked={confirmed} disabled={locked} onChange={e => setConfirmed(e.target.checked)} />ยืนยัน{stages.find(stage => stage.id === target)?.label} สำหรับลูกค้าและแปลงนี้</label>
          {!resolved?.saleId && (resolved?.plotId || modalPlotId) && (
            <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg flex items-center gap-1.5 font-medium">
              ✨ ระบบจะเชื่อมโยงรายการขายสำหรับแปลง {resolved?.plotId || modalPlotId} ให้อัตโนมัติเมื่อกดบันทึก
            </p>
          )}
          {!resolved?.saleId && !(resolved?.plotId || modalPlotId) && (
            <p className="text-sm text-red-700 font-medium">
              ยังไม่มีรายการขายและยังไม่ระบุแปลงที่ดิน กรุณาระบุแปลงก่อนบันทึกขั้นตอนนี้
            </p>
          )}
        </div>}
        <p className="text-xs text-slate-500">แสดงเฉพาะขั้นถัดไปที่ทำได้ เงินสดข้ามสินเชื่อ หลังโอนทำได้เฉพาะส่งมอบ ไม่บันทึกการจองใหม่</p>
      </> : rentalBlockedMessage ? (
        <p role="alert" className="text-sm font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">{rentalBlockedMessage}</p>
      ) : (
        <div className="space-y-3">
          {canEditHandoverDate && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-2.5">
              {eventDate && (
                <p className="text-xs font-semibold text-slate-600">
                  🗓️ วันที่โอนกรรมสิทธิ์: <span className="text-slate-900 font-bold">{eventDate}</span>
                </p>
              )}
              <label className="block text-sm font-semibold text-sky-900">
                🔑 วันที่รับมอบบ้าน (ระบุย้อนหลังได้)
                <input
                  aria-label="วันที่รับมอบบ้าน"
                  type="date"
                  value={handoverDate}
                  disabled={savingHandoverDate}
                  onChange={e => setHandoverDate(e.target.value)}
                  className="block w-full border border-sky-300 bg-white rounded-xl p-2 mt-1 text-slate-800"
                />
              </label>
              <button
                type="button"
                disabled={savingHandoverDate || !handoverDate}
                onClick={() => void saveHandoverDate()}
                className="bg-sky-600 hover:bg-sky-700 text-white rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {savingHandoverDate ? 'กำลังบันทึกวันที่รับมอบบ้าน…' : 'บันทึกวันที่รับมอบบ้าน'}
              </button>
            </div>
          )}
          <p className="text-sm text-slate-600">รายการนี้ดูรายละเอียดได้ตามสิทธิ์เดิม รายการส่งมอบแล้วหรือยกเลิกแล้วไม่เปิดแก้ขั้นตอนจากฟอร์มนี้</p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {editable && !protectedSale && <button type="button" disabled={!canSave} onClick={() => void save()} className="bg-amber-500 rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-50">{busy ? 'กำลังบันทึก…' : 'บันทึกข้อมูล'}</button>}
    </div>
  </SalesOverlay>;
}
