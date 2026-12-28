import type { RentalContract, RentalPaymentRecord, RentalProgramType } from '@/types/sales';
import { getBangkokTodayDateStr, type RentalInceptionDetails } from '@/lib/rentalHelper';

export interface RentalInceptionEditTarget {
  id: string;
  lead_id?: string | null;
  project_name: string;
  plot_id: string;
  plot_name?: string | null;
  tenant_name: string;
  program_type?: RentalProgramType | null;
  status?: string | null;
  notes?: string | null;
  monthly_rent?: number | null;
  booking_amount?: number | null;
  contract_fee?: number | null;
  security_deposit?: number | null;
  advance_rent?: number | null;
  rawLead?: { id?: string; notes?: string | null } | null;
}

export interface RentalInceptionEditInput {
  tenantName: string;
  monthlyRent: number;
  bookingAmount: number;
  contractFee: number;
  securityDeposit: number;
  advanceRent: number;
  syncUnpaidPayments: boolean;
}

export interface RentalInceptionEditResult {
  success: boolean;
  error?: string;
  updatedDetails?: RentalInceptionDetails;
  warnings?: string[];
}

export function roundBaht(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/**
 * Gross-up a net monthly rent amount so that after deducting 5% withholding tax,
 * the landlord still receives the target net amount (net / 0.95).
 */
export function computeGrossUp5Pct(netAmount: number): number {
  if (!Number.isFinite(netAmount) || netAmount <= 0) return 0;
  return roundBaht(netAmount / 0.95);
}

function formatTagMoney(amount: number): string {
  const rounded = roundBaht(Math.max(0, amount));
  const isInt = Math.abs(rounded - Math.round(rounded)) < 0.005;
  return rounded.toLocaleString('en-US', {
    minimumFractionDigits: isInt ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function replaceOrAppendTag(notes: string, pattern: RegExp, replacement: string): string {
  if (pattern.test(notes)) {
    return notes.replace(pattern, replacement);
  }
  const trimmed = notes.trim();
  return trimmed ? `${trimmed} ${replacement}` : replacement;
}

/**
 * Keeps structured inception tags in `notes` synchronized with edited financial amounts
 * so `parseRentalInceptionDetails` always reads the latest values even when optional
 * columns like `booking_amount` or `contract_fee` are not present on `rental_contracts`.
 */
export function upsertRentalInceptionNotes(
  existingNotes: string | null | undefined,
  values: {
    bookingAmount: number;
    contractFee: number;
    securityDeposit: number;
    advanceRent: number;
  }
): string {
  let next = String(existingNotes || '').trim();

  next = replaceOrAppendTag(
    next,
    /\[เงินจอง:\s*[\d,.]+\s*บ\.?\]/,
    `[เงินจอง: ${formatTagMoney(values.bookingAmount)} บ.]`
  );

  next = replaceOrAppendTag(
    next,
    /\[ค่าทำสัญญา:\s*[\d,.]+\s*บ\.?\]/,
    `[ค่าทำสัญญา: ${formatTagMoney(values.contractFee)} บ.]`
  );

  next = replaceOrAppendTag(
    next,
    /\[เงินประกัน(?:\s*\d+\s*เดือน)?:\s*[\d,.]+\s*บ\.?\]/,
    `[เงินประกัน: ${formatTagMoney(values.securityDeposit)} บ.]`
  );

  if (values.advanceRent > 0) {
    next = next.replace(/\[ไม่เก็บค่าเช่าล่วงหน้า\]\s*/g, '').trim();
    next = replaceOrAppendTag(
      next,
      /\[ค่าเช่าล่วงหน้า(?:\s*\d+\s*เดือน)?:\s*[\d,.]+\s*บ\.?\]/,
      `[ค่าเช่าล่วงหน้า: ${formatTagMoney(values.advanceRent)} บ.]`
    );
  } else {
    next = next.replace(/\[ค่าเช่าล่วงหน้า(?:\s*\d+\s*เดือน)?:\s*[\d,.]+\s*บ\.?\]\s*/g, '').trim();
    if (!next.includes('[ไม่เก็บค่าเช่าล่วงหน้า]')) {
      next = next ? `${next} [ไม่เก็บค่าเช่าล่วงหน้า]` : '[ไม่เก็บค่าเช่าล่วงหน้า]';
    }
  }

  return next.replace(/\s{2,}/g, ' ').trim();
}

function isMissingColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('column') && (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}

/**
 * Updates tenant name and financial inception terms on a rental contract and
 * synchronizes related records across `rental_payments`, `plots`, and `leads`.
 */
export async function updateRentalInceptionFinancials(
  supabaseClient: any,
  target: RentalInceptionEditTarget,
  input: RentalInceptionEditInput,
  currentDetails?: RentalInceptionDetails | null
): Promise<RentalInceptionEditResult> {
  const cleanTenantName = input.tenantName.trim();
  if (!cleanTenantName) {
    return { success: false, error: 'กรุณาระบุชื่อผู้เช่า' };
  }

  const monthlyRent = roundBaht(input.monthlyRent);
  const bookingAmount = roundBaht(input.bookingAmount);
  const contractFee = roundBaht(input.contractFee);
  const securityDeposit = roundBaht(input.securityDeposit);
  const advanceRent = roundBaht(input.advanceRent);

  if (
    monthlyRent < 0 ||
    bookingAmount < 0 ||
    contractFee < 0 ||
    securityDeposit < 0 ||
    advanceRent < 0
  ) {
    return { success: false, error: 'จำนวนเงินต้องไม่ติดลบ' };
  }

  const nowIso = new Date().toISOString();
  const hasRealContract = Boolean(target.id && !String(target.id).startsWith('lead-booking-'));
  const previousTenantName = (target.tenant_name || currentDetails?.tenantName || '').trim();
  const previousMonthlyRent = roundBaht(Number(target.monthly_rent ?? currentDetails?.monthlyRent ?? 0));
  const tenantChanged = cleanTenantName !== previousTenantName;
  const rentChanged = Math.abs(monthlyRent - previousMonthlyRent) >= 0.005;

  const updatedContractNotes = upsertRentalInceptionNotes(target.notes, {
    bookingAmount,
    contractFee,
    securityDeposit,
    advanceRent,
  });

  const warnings: string[] = [];

  try {
    // 1. Update rental_contracts (primary record when contract exists)
    if (hasRealContract) {
      const fullContractPatch: Record<string, any> = {
        tenant_name: cleanTenantName,
        monthly_rent: monthlyRent,
        security_deposit: securityDeposit,
        advance_rent: advanceRent,
        booking_amount: bookingAmount,
        contract_fee: contractFee,
        notes: updatedContractNotes,
        updated_at: nowIso,
      };

      const { error: contractErr } = await supabaseClient
        .from('rental_contracts')
        .update(fullContractPatch)
        .eq('id', target.id);

      if (contractErr) {
        if (isMissingColumnError(contractErr)) {
          // Retry without optional booking_amount / contract_fee columns (already saved in notes tags)
          const corePatch = {
            tenant_name: cleanTenantName,
            monthly_rent: monthlyRent,
            security_deposit: securityDeposit,
            advance_rent: advanceRent,
            notes: updatedContractNotes,
            updated_at: nowIso,
          };
          const { error: retryErr } = await supabaseClient
            .from('rental_contracts')
            .update(corePatch)
            .eq('id', target.id);
          if (retryErr) {
            return { success: false, error: retryErr.message || 'ไม่สามารถอัปเดตสัญญาเช่าได้' };
          }
        } else {
          return { success: false, error: contractErr.message || 'ไม่สามารถอัปเดตสัญญาเช่าได้' };
        }
      }

      // 2. Sync rental_payments:
      //    - Update tenant_name on all installments for this contract when tenant changed
      //    - Update amount_due ONLY on unpaid installments (Pending / Overdue) when opted in
      if (tenantChanged) {
        const { error: payNameErr } = await supabaseClient
          .from('rental_payments')
          .update({ tenant_name: cleanTenantName, updated_at: nowIso })
          .eq('contract_id', target.id);
        if (payNameErr) {
          warnings.push(`อัปเดตชื่อผู้เช่าในตารางค่างวดไม่สำเร็จ: ${payNameErr.message}`);
        }
      }

      if (input.syncUnpaidPayments && rentChanged) {
        const { error: payAmtErr } = await supabaseClient
          .from('rental_payments')
          .update({ amount_due: monthlyRent, updated_at: nowIso })
          .eq('contract_id', target.id)
          .in('payment_status', ['Pending', 'Overdue']);
        if (payAmtErr) {
          warnings.push(`อัปเดตยอดค่างวดที่ยังไม่ชำระไม่สำเร็จ: ${payAmtErr.message}`);
        }
      }
    }

    // 3. Sync plots (only when contract is still occupying the plot)
    const isTerminalStatus = ['MovedOut', 'Cancelled', 'ConvertedToBuy'].includes(
      String(target.status || '')
    );
    if (target.plot_id && target.project_name && !isTerminalStatus) {
      const plotPatch: Record<string, any> = {
        current_tenant_name: cleanTenantName,
        monthly_rent: monthlyRent,
        security_deposit: securityDeposit,
      };
      const { error: plotErr } = await supabaseClient
        .from('plots')
        .update(plotPatch)
        .eq('id', target.plot_id)
        .eq('project_name', target.project_name);
      if (plotErr) {
        warnings.push(`อัปเดตข้อมูลบนแผนผังแปลงไม่สำเร็จ: ${plotErr.message}`);
      }
    }

    // 4. Sync leads (always sync customer_name + rental_monthly_rent + rental_deposit when linked)
    const leadId = target.lead_id || target.rawLead?.id || null;
    if (leadId) {
      const leadNotes = !hasRealContract
        ? upsertRentalInceptionNotes(target.rawLead?.notes ?? target.notes, {
            bookingAmount,
            contractFee,
            securityDeposit,
            advanceRent,
          })
        : undefined;

      const fullLeadPatch: Record<string, any> = {
        customer_name: cleanTenantName,
        rental_monthly_rent: monthlyRent,
        rental_deposit: securityDeposit,
        updated_at: nowIso,
      };
      if (!hasRealContract) {
        fullLeadPatch.booking_amount = bookingAmount;
        if (leadNotes !== undefined) fullLeadPatch.notes = leadNotes;
      }

      const { error: leadErr } = await supabaseClient
        .from('leads')
        .update(fullLeadPatch)
        .eq('id', leadId);

      if (leadErr) {
        if (isMissingColumnError(leadErr)) {
          const coreLeadPatch: Record<string, any> = {
            customer_name: cleanTenantName,
            rental_monthly_rent: monthlyRent,
            rental_deposit: securityDeposit,
          };
          if (!hasRealContract && leadNotes !== undefined) {
            coreLeadPatch.notes = leadNotes;
          }
          const { error: retryLeadErr } = await supabaseClient
            .from('leads')
            .update(coreLeadPatch)
            .eq('id', leadId);
          if (retryLeadErr) {
            if (!hasRealContract) {
              return { success: false, error: retryLeadErr.message || 'ไม่สามารถอัปเดตข้อมูล Lead ได้' };
            }
            warnings.push(`อัปเดตข้อมูล Lead ไม่สำเร็จ: ${retryLeadErr.message}`);
          }
        } else {
          if (!hasRealContract) {
            return { success: false, error: leadErr.message || 'ไม่สามารถอัปเดตข้อมูล Lead ได้' };
          }
          warnings.push(`อัปเดตข้อมูล Lead ไม่สำเร็จ: ${leadErr.message}`);
        }
      }
    }

    const updatedDetails: RentalInceptionDetails = {
      ...(currentDetails || {}),
      plotName: currentDetails?.plotName ?? target.plot_name ?? target.plot_id,
      projectName: currentDetails?.projectName ?? target.project_name,
      tenantName: cleanTenantName,
      monthlyRent,
      bookingAmount,
      contractFee,
      securityDeposit,
      advanceRent,
      programType: (currentDetails?.programType ?? target.program_type ?? 'program_a') as RentalProgramType,
    };

    return {
      success: true,
      updatedDetails,
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'เกิดข้อผิดพลาดในการบันทึกการแก้ไขสัญญาเช่า',
    };
  }
}

// ============================================================================
// 📅 Per-Installment Rent Adjustment & Pro-rate Helpers (แก้ไขค่างวดรายงวด)
// ============================================================================
const THAI_SHORT_MONTHS = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

function parseIsoDateYmd(dateStr: string): { year: number; month: number; day: number } | null {
  const clean = String(dateStr || '').trim().split('T')[0];
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day };
}

/**
 * Computes inclusive calendar days between startDate and endDate (e.g. 24-30 Sep = 7 days)
 * and total calendar days in startDate's month (e.g. 30 for September).
 */
export function computeInclusiveDayCount(
  startDateStr: string,
  endDateStr: string
): { days: number; daysInMonth: number } | null {
  const start = parseIsoDateYmd(startDateStr);
  const end = parseIsoDateYmd(endDateStr);
  if (!start || !end) return null;
  const startMs = Date.UTC(start.year, start.month - 1, start.day);
  const endMs = Date.UTC(end.year, end.month - 1, end.day);
  if (endMs < startMs) return null;
  const days = Math.round((endMs - startMs) / (24 * 60 * 60 * 1000)) + 1;
  const daysInMonth = new Date(Date.UTC(start.year, start.month, 0)).getUTCDate();
  return { days, daysInMonth };
}

/**
 * Computes pro-rated rent rounded to 2 decimal places: (monthlyRent / daysInMonth) * daysOccupied.
 */
export function computeProratedRent(
  monthlyRent: number,
  daysOccupied: number,
  daysInMonth: number = 30
): number {
  if (!Number.isFinite(monthlyRent) || monthlyRent <= 0) return 0;
  if (!Number.isFinite(daysOccupied) || daysOccupied <= 0) return 0;
  if (!Number.isFinite(daysInMonth) || daysInMonth <= 0) return 0;
  return roundBaht((monthlyRent / daysInMonth) * daysOccupied);
}

/**
 * Formats a clear Thai period label for a custom/pro-rated date span,
 * e.g. "งวดที่ 1 (24-30 ก.ย. 2569)".
 */
export function formatProratedPeriodLabel(
  periodMonth: number,
  startDateStr: string,
  endDateStr: string
): string {
  const start = parseIsoDateYmd(startDateStr);
  const end = parseIsoDateYmd(endDateStr);
  if (!start || !end) return `งวดที่ ${periodMonth}`;
  const startMonthLabel = THAI_SHORT_MONTHS[start.month - 1] || '';
  const endMonthLabel = THAI_SHORT_MONTHS[end.month - 1] || '';
  const startThaiYear = start.year + 543;
  const endThaiYear = end.year + 543;

  if (start.year === end.year && start.month === end.month) {
    return `งวดที่ ${periodMonth} (${start.day}-${end.day} ${startMonthLabel} ${startThaiYear})`;
  }
  if (start.year === end.year) {
    return `งวดที่ ${periodMonth} (${start.day} ${startMonthLabel}-${end.day} ${endMonthLabel} ${startThaiYear})`;
  }
  return `งวดที่ ${periodMonth} (${start.day} ${startMonthLabel} ${startThaiYear}-${end.day} ${endMonthLabel} ${endThaiYear})`;
}

export interface SaveRentalInstallmentInput {
  amountDue: number;
  periodLabel: string;
  dueDate: string;
  notes?: string;
  syncPaidAmount?: boolean;
  recordedBy?: string;
}

export interface SaveRentalInstallmentResult {
  success: boolean;
  error?: string;
  updatedPeriod?: RentalPaymentRecord;
}

/**
 * Saves edited terms (amount_due, period_label, due_date, notes) for a single installment
 * in `rental_payments` (inserting if it was a virtual schedule row, or updating if persisted).
 * Supports editing both unpaid (Pending/Overdue) and already Paid installments.
 */
export async function saveRentalInstallmentTerms(
  supabaseClient: any,
  contract: Pick<RentalContract, 'id' | 'lead_id' | 'plot_id' | 'plot_name' | 'project_name' | 'tenant_name' | 'program_type' | 'savings_per_month'>,
  period: RentalPaymentRecord,
  input: SaveRentalInstallmentInput
): Promise<SaveRentalInstallmentResult> {
  const amountDue = roundBaht(input.amountDue);
  const periodLabel = input.periodLabel.trim();
  const dueDate = String(input.dueDate || '').trim().split('T')[0];

  if (!Number.isFinite(amountDue) || amountDue < 0) {
    return { success: false, error: 'ยอดค่าเช่าต้องเป็นตัวเลขและไม่ติดลบ' };
  }
  if (!periodLabel) {
    return { success: false, error: 'กรุณาระบุชื่อรอบ / คำอธิบายงวด' };
  }
  if (!parseIsoDateYmd(dueDate)) {
    return { success: false, error: 'กรุณาระบุวันครบกำหนดชำระให้ถูกต้อง' };
  }

  const nowIso = new Date().toISOString();
  const todayStr = getBangkokTodayDateStr();
  const wasPaid = period.payment_status === 'Paid';
  const wasWaived = period.payment_status === 'Waived';
  const existingAmountPaid = roundBaht(Number(period.amount_paid || 0));
  const nextAmountPaid = wasPaid && input.syncPaidAmount ? amountDue : existingAmountPaid;

  let nextStatus: RentalPaymentRecord['payment_status'];
  if (wasPaid) {
    nextStatus = 'Paid';
  } else if (wasWaived) {
    nextStatus = 'Waived';
  } else if (nextAmountPaid >= amountDue && amountDue > 0) {
    nextStatus = 'Paid';
  } else if (dueDate < todayStr) {
    nextStatus = 'Overdue';
  } else {
    nextStatus = 'Pending';
  }

  const savingsNum =
    period.savings_amount !== undefined && period.savings_amount !== null
      ? Number(period.savings_amount)
      : contract.program_type === 'program_b' && nextStatus === 'Paid'
      ? Number(contract.savings_per_month || 5000)
      : 0;

  const payload = {
    contract_id: contract.id,
    lead_id: contract.lead_id || null,
    plot_id: contract.plot_id,
    plot_name: contract.plot_name || contract.plot_id,
    project_name: contract.project_name,
    tenant_name: contract.tenant_name,
    period_month: period.period_month,
    period_label: periodLabel,
    due_date: dueDate,
    amount_due: amountDue,
    amount_paid: nextAmountPaid,
    savings_amount: savingsNum,
    paid_date: period.paid_date || null,
    payment_status: nextStatus,
    payment_method: period.payment_method || null,
    slip_url: period.slip_url || null,
    notes: input.notes?.trim() || null,
    recorded_by: period.recorded_by || input.recordedBy || 'ทีมงาน',
    updated_at: nowIso,
  };

  try {
    const query = period.id
      ? supabaseClient
          .from('rental_payments')
          .update(payload)
          .eq('id', period.id)
          .eq('contract_id', contract.id)
      : supabaseClient.from('rental_payments').insert([{ ...payload, created_at: nowIso }]);

    const { data, error } = await query.select('id').single();
    if (error) {
      return { success: false, error: error.message || 'ไม่สามารถบันทึกการแก้ไขงวดค่าเช่าได้' };
    }
    if (!data?.id) {
      return { success: false, error: 'ไม่พบรายการงวดค่าเช่าที่บันทึกได้' };
    }

    const updatedPeriod: RentalPaymentRecord = {
      ...period,
      ...payload,
      id: String(data.id),
      payment_status: nextStatus,
    };

    return { success: true, updatedPeriod };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'เกิดข้อผิดพลาดในการบันทึกการแก้ไขงวดค่าเช่า',
    };
  }
}
