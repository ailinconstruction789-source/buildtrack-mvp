import {
  formatThaiDateLabel,
  parseConditionLabelToConfig,
} from './conditionBuilder';
import { isPartialPromoDiscountRow } from './promotionCatalog';

export type TransferPromoEligibility =
  | 'on_track'
  | 'urgent'
  | 'expired'
  | 'awaiting_trigger'
  | 'approved'
  | 'forfeited';

export type TransferPromoDecision = 'approve' | 'forfeit' | 'override';

export interface TransferPromoRowLike {
  id?: string;
  plot_id?: string;
  category?: string | null;
  item_name?: string | null;
  quantity?: number | null;
  status?: string | null;
  delivery_date?: string | null;
  remarks?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  condition_label?: string | null;
  cash_value?: number | null;
  claim_mode?: string | null;
  section?: string | null;
  promotion_set_name?: string | null;
}

export interface TransferDateAnchors {
  bookingDate?: string | null;
  contractDate?: string | null;
  loanApprovedDate?: string | null;
  /** Reference date to evaluate against (defaults to Bangkok today; on transfer day pass eventDate) */
  referenceDate?: string | null;
}

export interface EvaluatedTransferPromotion {
  row: TransferPromoRowLike;
  conditionText: string;
  ruleType:
    | 'before_date'
    | 'within_after_booking'
    | 'within_after_loan_approved'
    | 'within_after_contract'
    | 'other';
  deadlineDateStr: string | null;
  deadlineThaiLabel: string | null;
  daysRemaining: number | null;
  eligibility: TransferPromoEligibility;
  statusBadgeText: string;
  cashValue: number;
  isCashOrDiscount: boolean;
  anchorMissingLabel: string | null;
  isAlreadyDecided: boolean;
  isDiscountAlreadyDeducted: boolean;
  decidedMode: 'approved' | 'override' | 'forfeited' | null;
}

export interface PartitionedPlotPromotions {
  /** Standard physical freebies (counted toward installation progress %) */
  regularFreebies: TransferPromoRowLike[];
  /** Immediate booking-day discounts (already deducted on booking day, e.g. 72h ฿50,000) */
  bookingDayDiscounts: TransferPromoRowLike[];
  /** Transfer-conditioned promotions (e.g. transfer within 30d / 7d / before Dec 31) */
  transferConditioned: EvaluatedTransferPromotion[];
  /** Legacy full-cash-in-lieu row (บ้านเปล่าไม่รับของแถมทั้งหมด) */
  legacyFullCashRow: TransferPromoRowLike | null;
  /** Previously forfeited items */
  forfeitedRows: TransferPromoRowLike[];
}

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

function getTodayBangkokDateStr(): string {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60000;
  const bkk = new Date(utc + 7 * 3600000);
  const y = bkk.getFullYear();
  const m = String(bkk.getMonth() + 1).padStart(2, '0');
  const d = String(bkk.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeToIsoDateStr(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === 'ยังไม่ระบุ' || trimmed === 'ยังไม่โอน' || trimmed === 'โอนแล้ว') {
    return null;
  }
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortThaiDate(isoDateStr?: string | null): string {
  if (!isoDateStr) return '';
  const m = isoDateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return formatThaiDateLabel(isoDateStr);
  const y = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const d = Number(m[3]);
  if (monthIdx < 0 || monthIdx > 11) return isoDateStr;
  return `${d} ${THAI_MONTHS_SHORT[monthIdx]} ${y + 543}`;
}

function addDaysToIsoDate(isoDateStr: string, days: number): string {
  const [y, m, d] = isoDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / (1000 * 60 * 60 * 24));
}

export function isLegacyFullCashPromoRow(row: TransferPromoRowLike): boolean {
  const cat = String(row.category || '').trim();
  const name = String(row.item_name || '').trim();
  return (
    cat === 'เปลี่ยนเป็นเงินสด' ||
    cat === 'cash_discount' ||
    name.includes('เปลี่ยนเป็นส่วนลดเงินสด') ||
    name.includes('เปลี่ยนเป็นเงินสด')
  );
}

export function isForfeitedPromoRow(row: TransferPromoRowLike): boolean {
  const st = String(row.status || '').trim().toLowerCase();
  const remarks = String(row.remarks || '');
  return st === 'forfeited' || st === 'cancelled' || remarks.includes('[ตัดสิทธิ์');
}

export function isApprovedTransferPromoRow(row: TransferPromoRowLike): boolean {
  const remarks = String(row.remarks || '');
  return (
    remarks.includes('[อนุมัติสิทธิ์วันโอน') ||
    remarks.includes('[อนุมัติส่งมอบวันโอน') ||
    remarks.includes('[อนุโลมสิทธิ์วันโอน')
  );
}

export function isTransferDiscountDeductedRow(row: TransferPromoRowLike): boolean {
  const remarks = String(row.remarks || '');
  return remarks.includes('[หักจากราคาขายแล้ว');
}

export function extractConditionTextFromPromoRow(row: TransferPromoRowLike): string {
  if (row.condition_label && row.condition_label.trim()) {
    return row.condition_label.trim();
  }
  const remarks = String(row.remarks || '').trim();
  if (!remarks) return '';

  // Format 1: "โปร: ... | เงื่อนไข: โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง"
  const condMatch = remarks.match(/เงื่อนไข:\s*([^|\[\n]+)/);
  if (condMatch && condMatch[1].trim()) {
    return condMatch[1].trim();
  }

  // Format 2: "โอนกรรมสิทธิ์ภายในวันที่ 31 ธันวาคม 2569 | เงื่อนไขวันโอน ฿50,000 บาท"
  const beforePipe = remarks.split('|')[0]?.trim() || '';
  if (beforePipe.includes('โอน') && !beforePipe.startsWith('โปร:')) {
    return beforePipe.replace(/\[.*?\]/g, '').trim();
  }

  return '';
}

export function extractCashValueFromPromoRow(row: TransferPromoRowLike): number {
  if (typeof row.cash_value === 'number' && row.cash_value > 0) {
    return row.cash_value;
  }
  const remarks = String(row.remarks || '');
  const bahtMatch = remarks.match(/฿\s*([\d,]+)/);
  if (bahtMatch) {
    const parsed = Number(bahtMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function isTransferConditionedPromoRow(row: TransferPromoRowLike): boolean {
  if (isLegacyFullCashPromoRow(row)) return false;
  const cond = extractConditionTextFromPromoRow(row);
  const remarks = String(row.remarks || '');
  const name = String(row.item_name || '');

  // Explicitly marked as transfer-day condition
  if (remarks.includes('เงื่อนไขวันโอน')) return true;

  // Condition text starts with or contains transfer rules (โอนภายใน / โอนกรรมสิทธิ์ / โอนหลัง)
  if (cond && /โอน/.test(cond) && !/จองบ้าน.*72\s*ชั่วโมง/.test(cond)) {
    return true;
  }

  // Fallback for older rows where transfer condition appears directly in item name
  if (/โปรโอน|โอนภายใน|โอนหลังอนุมัติ/.test(name) && !remarks.includes('ลดทันทีวันจอง')) {
    return true;
  }

  return false;
}

export function isBookingDayDiscountPromoRow(row: TransferPromoRowLike): boolean {
  if (isLegacyFullCashPromoRow(row)) return false;
  if (isTransferConditionedPromoRow(row)) return false;
  if (isPartialPromoDiscountRow(row)) return true;
  const cat = String(row.category || '').trim();
  const remarks = String(row.remarks || '');
  return (
    cat.includes('ส่วนลด') ||
    remarks.includes('[ส่วนลดพิเศษวันโอน]') ||
    remarks.includes('[ส่วนลดวันจอง]') ||
    row.claim_mode === 'cash'
  );
}

/**
 * Evaluates a single transfer-conditioned promotion row against booking/contract/loan-approval dates
 * and a reference date (today in waiting view, or actual transfer date in transfer modal).
 */
export function evaluateTransferPromotionDeadline(
  row: TransferPromoRowLike,
  anchors: TransferDateAnchors = {}
): EvaluatedTransferPromotion {
  const conditionText = extractConditionTextFromPromoRow(row) || 'เงื่อนไขวันโอน';
  const cfg = parseConditionLabelToConfig(conditionText);
  const refDate = normalizeToIsoDateStr(anchors.referenceDate) || getTodayBangkokDateStr();
  const bookingDate =
    normalizeToIsoDateStr(anchors.bookingDate) || normalizeToIsoDateStr(row.created_at);
  const contractDate = normalizeToIsoDateStr(anchors.contractDate);
  const loanApprovedDate = normalizeToIsoDateStr(anchors.loanApprovedDate);

  const isCashOrDiscount =
    isPartialPromoDiscountRow(row) ||
    row.claim_mode === 'discount' ||
    row.claim_mode === 'cash';
  const cashValue = extractCashValueFromPromoRow(row);

  let deadlineDateStr: string | null = null;
  let ruleType: EvaluatedTransferPromotion['ruleType'] = 'other';
  let anchorMissingLabel: string | null = null;

  if (cfg.rule === 'before_date' && cfg.deadline_date) {
    ruleType = 'before_date';
    deadlineDateStr = normalizeToIsoDateStr(cfg.deadline_date);
  } else if (cfg.rule === 'within_after_booking') {
    ruleType = 'within_after_booking';
    const rawVal = Math.max(1, Number(cfg.duration_value) || 30);
    const days = cfg.duration_unit === 'hours' ? Math.ceil(rawVal / 24) : rawVal;
    if (bookingDate) {
      deadlineDateStr = addDaysToIsoDate(bookingDate, days);
    } else {
      anchorMissingLabel = 'ไม่พบวันที่จอง';
    }
  } else if (cfg.rule === 'within_after_loan_approved') {
    ruleType = 'within_after_loan_approved';
    const rawVal = Math.max(1, Number(cfg.duration_value) || 7);
    const days = cfg.duration_unit === 'hours' ? Math.ceil(rawVal / 24) : rawVal;
    if (loanApprovedDate) {
      deadlineDateStr = addDaysToIsoDate(loanApprovedDate, days);
    } else {
      anchorMissingLabel = 'รอเริ่มนับหลังสินเชื่ออนุมัติ';
    }
  } else if (cfg.rule === 'within_after_contract') {
    ruleType = 'within_after_contract';
    const rawVal = Math.max(1, Number(cfg.duration_value) || 14);
    const days = cfg.duration_unit === 'hours' ? Math.ceil(rawVal / 24) : rawVal;
    if (contractDate) {
      deadlineDateStr = addDaysToIsoDate(contractDate, days);
    } else {
      anchorMissingLabel = 'รอเริ่มนับหลังทำสัญญา';
    }
  }

  const deadlineThaiLabel = deadlineDateStr ? formatShortThaiDate(deadlineDateStr) : null;
  const daysRemaining = deadlineDateStr ? diffDaysIso(refDate, deadlineDateStr) : null;

  const remarks = String(row.remarks || '');
  const isForfeited = isForfeitedPromoRow(row);
  const isOverride = remarks.includes('[อนุโลมสิทธิ์วันโอน');
  const isApproved = isApprovedTransferPromoRow(row) || (isCashOrDiscount && row.status === 'installed' && !isForfeited);

  let eligibility: TransferPromoEligibility;
  let statusBadgeText: string;
  let decidedMode: EvaluatedTransferPromotion['decidedMode'] = null;

  if (isForfeited) {
    eligibility = 'forfeited';
    decidedMode = 'forfeited';
    statusBadgeText = '❌ ตัดสิทธิ์แล้ว (เลยกำหนด)';
  } else if (isOverride) {
    eligibility = 'approved';
    decidedMode = 'override';
    statusBadgeText = '🟡 อนุโลมให้สิทธิ์แล้ว';
  } else if (isApproved) {
    eligibility = 'approved';
    decidedMode = 'approved';
    statusBadgeText = isCashOrDiscount ? '✅ อนุมัติส่วนลดวันโอนแล้ว' : '✅ อนุมัติส่งมอบแล้ว';
  } else if (daysRemaining === null) {
    eligibility = 'awaiting_trigger';
    statusBadgeText = `⏳ ${anchorMissingLabel || 'รอตรวจสอบวันโอน'}`;
  } else if (daysRemaining < 0) {
    eligibility = 'expired';
    statusBadgeText = `🔴 เลยกำหนด ${Math.abs(daysRemaining)} วัน (ครบ ${deadlineThaiLabel})`;
  } else if (daysRemaining <= 5) {
    eligibility = 'urgent';
    statusBadgeText =
      daysRemaining === 0
        ? `🟡 วันสุดท้าย! (${deadlineThaiLabel})`
        : `🟡 ใกล้หมดสิทธิ์ เหลือ ${daysRemaining} วัน (ครบ ${deadlineThaiLabel})`;
  } else {
    eligibility = 'on_track';
    statusBadgeText = `🟢 เหลือ ${daysRemaining} วัน (ครบ ${deadlineThaiLabel})`;
  }

  return {
    row,
    conditionText,
    ruleType,
    deadlineDateStr,
    deadlineThaiLabel,
    daysRemaining,
    eligibility,
    statusBadgeText,
    cashValue,
    isCashOrDiscount,
    anchorMissingLabel,
    isAlreadyDecided: decidedMode !== null,
    isDiscountAlreadyDeducted: isTransferDiscountDeductedRow(row) && !isForfeited,
    decidedMode,
  };
}

/**
 * Splits a plot's `plot_promotions` rows cleanly into:
 * - regularFreebies (counted toward normal installation progress %)
 * - bookingDayDiscounts (already deducted on booking day, shown as separate badges)
 * - transferConditioned (evaluated with deadline & countdown, kept separate until transfer)
 * - legacyFullCashRow (บ้านเปล่า)
 * - forfeitedRows (ตัดสิทธิ์)
 */
export function partitionPlotPromotions(
  rows: TransferPromoRowLike[] = [],
  anchors: TransferDateAnchors = {}
): PartitionedPlotPromotions {
  const regularFreebies: TransferPromoRowLike[] = [];
  const bookingDayDiscounts: TransferPromoRowLike[] = [];
  const transferConditioned: EvaluatedTransferPromotion[] = [];
  const forfeitedRows: TransferPromoRowLike[] = [];
  let legacyFullCashRow: TransferPromoRowLike | null = null;

  rows.forEach((row) => {
    if (isLegacyFullCashPromoRow(row)) {
      legacyFullCashRow = row;
      return;
    }

    if (isTransferConditionedPromoRow(row)) {
      const evaluated = evaluateTransferPromotionDeadline(row, anchors);
      transferConditioned.push(evaluated);
      if (evaluated.eligibility === 'forfeited') {
        forfeitedRows.push(row);
      }
      // Once a physical transfer-conditioned freebie has been explicitly approved/overridden,
      // also include it in regularFreebies? No — keep it clearly visible in the Transfer section
      // so there's never duplicate rendering on the same card!
      return;
    }

    if (isForfeitedPromoRow(row)) {
      forfeitedRows.push(row);
      return;
    }

    if (isBookingDayDiscountPromoRow(row)) {
      bookingDayDiscounts.push(row);
      return;
    }

    regularFreebies.push(row);
  });

  return {
    regularFreebies,
    bookingDayDiscounts,
    transferConditioned,
    legacyFullCashRow,
    forfeitedRows,
  };
}

/**
 * Suggests the default transfer-day decision for each transfer-conditioned promotion
 * based on whether actualTransferDate <= deadlineDateStr.
 */
export function getDefaultTransferPromoDecision(
  evaluated: EvaluatedTransferPromotion
): TransferPromoDecision {
  if (evaluated.decidedMode === 'forfeited') return 'forfeit';
  if (evaluated.decidedMode === 'override') return 'override';
  if (evaluated.decidedMode === 'approved') return 'approve';
  if (evaluated.eligibility === 'expired') return 'forfeit';
  return 'approve';
}

/**
 * Builds the `plot_promotions` update payload when confirming a transfer-day decision
 * (อนุมัติสิทธิ์ / ตัดสิทธิ์ / อนุโลมให้สิทธิ์).
 */
export function buildTransferPromoDecisionPatch(
  evaluated: EvaluatedTransferPromotion,
  decision: TransferPromoDecision,
  options: {
    transferDateStr: string;
    actorLabel?: string;
    overrideReason?: string;
    discountDeducted?: boolean;
  }
): {
  status: string;
  delivery_date?: string | null;
  remarks: string;
  updated_at: string;
} {
  const nowIso = new Date().toISOString();
  const thaiTransferDate = formatShortThaiDate(options.transferDateStr) || options.transferDateStr;
  const actor = (options.actorLabel || 'ฝ่ายขาย').trim();

  // Strip any previous decision/deduction tag cleanly before appending the latest tag
  const cleanBaseRemarks = String(evaluated.row.remarks || '')
    .replace(/\s*\[(อนุมัติสิทธิ์วันโอน|อนุมัติส่งมอบวันโอน|อนุโลมสิทธิ์วันโอน|ตัดสิทธิ์วันโอน|หักจากราคาขายแล้ว)[^\]]*\]/g, '')
    .trim();

  const shouldTagDeducted = Boolean(
    options.discountDeducted &&
    (decision === 'approve' || decision === 'override') &&
    evaluated.isCashOrDiscount &&
    evaluated.cashValue > 0
  );
  const deductedTag = shouldTagDeducted
    ? ` [หักจากราคาขายแล้ว -฿${evaluated.cashValue.toLocaleString('th-TH')}]`
    : '';
  const appendTag = (tag: string) =>
    `${cleanBaseRemarks ? `${cleanBaseRemarks} ${tag}` : tag}${deductedTag}`;

  if (decision === 'forfeit') {
    return {
      status: 'forfeited',
      delivery_date: null,
      remarks: appendTag(`[ตัดสิทธิ์วันโอน ${thaiTransferDate} โดย ${actor}]`),
      updated_at: nowIso,
    };
  }

  if (decision === 'override') {
    const reasonText = (options.overrideReason || '').trim() || 'ผู้บริหารอนุมัติอนุโลม';
    return {
      status: evaluated.isCashOrDiscount ? 'installed' : evaluated.row.status === 'installed' ? 'installed' : 'pending',
      delivery_date: evaluated.isCashOrDiscount
        ? new Date(`${options.transferDateStr}T12:00:00+07:00`).toISOString()
        : evaluated.row.delivery_date || null,
      remarks: appendTag(`[อนุโลมสิทธิ์วันโอน ${thaiTransferDate} โดย ${actor}: ${reasonText}]`),
      updated_at: nowIso,
    };
  }

  // decision === 'approve'
  if (evaluated.isCashOrDiscount) {
    return {
      status: 'installed',
      delivery_date: new Date(`${options.transferDateStr}T12:00:00+07:00`).toISOString(),
      remarks: appendTag(`[อนุมัติสิทธิ์วันโอน ${thaiTransferDate} โดย ${actor}]`),
      updated_at: nowIso,
    };
  }

  return {
    status: evaluated.row.status === 'installed' ? 'installed' : 'pending',
    delivery_date: evaluated.row.delivery_date || null,
    remarks: appendTag(`[อนุมัติส่งมอบวันโอน ${thaiTransferDate} โดย ${actor}]`),
    updated_at: nowIso,
  };
}
