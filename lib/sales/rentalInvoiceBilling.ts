import { supabase } from '@/lib/supabase';
import type { RentalReceiptData, RentalWithholdingTaxMode } from '@/types/sales';
import type { RentalBillingSettings } from '@/lib/sales/rentalBillingSettings';

export interface RentalContractBillingProfile {
  billingTenantName: string;
  tenantAddress: string;
  tenantTaxId: string;
  houseNumber: string;
  withholdingTaxMode: RentalWithholdingTaxMode;
  invoiceRemarks: string;
}

export interface RentalInvoiceCalculationInput {
  baseRent: number;
  withholdingTaxMode: RentalWithholdingTaxMode;
  waterFee?: number;
  electricityFee?: number;
  otherFee?: number;
  previousBalance?: number;
  discountAmount?: number;
  securityDeposit?: number;
  amountReceived?: number;
}

export interface RentalInvoiceCalculationResult {
  rentDisplay: number;
  waterFee: number;
  electricityFee: number;
  otherFee: number;
  previousBalance: number;
  discountAmount: number;
  securityDeposit: number;
  totalDue: number;
  withholdingTaxRate: number;
  withholdingTaxAmount: number;
  netPayable: number;
  amountReceived: number;
  balance: number;
}

export const DEFAULT_CONTRACT_BILLING_PROFILE: RentalContractBillingProfile = {
  billingTenantName: '',
  tenantAddress: '',
  tenantTaxId: '',
  houseNumber: '',
  withholdingTaxMode: 'none',
  invoiceRemarks: '',
};

export function roundMoney2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatInvoiceMoney(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function normalizeWithholdingTaxMode(raw?: string | null): RentalWithholdingTaxMode {
  if (raw === 'gross_up_5' || raw === 'deduct_5' || raw === 'none') return raw;
  return 'none';
}

export function calculateRentalInvoiceTotals(
  input: RentalInvoiceCalculationInput
): RentalInvoiceCalculationResult {
  const baseRent = Math.max(0, Number(input.baseRent) || 0);
  const mode = normalizeWithholdingTaxMode(input.withholdingTaxMode);
  const waterFee = roundMoney2(Math.max(0, Number(input.waterFee) || 0));
  const electricityFee = roundMoney2(Math.max(0, Number(input.electricityFee) || 0));
  const otherFee = roundMoney2(Math.max(0, Number(input.otherFee) || 0));
  const previousBalance = roundMoney2(Math.max(0, Number(input.previousBalance) || 0));
  const discountAmount = roundMoney2(Math.max(0, Number(input.discountAmount) || 0));
  const securityDeposit = roundMoney2(Math.max(0, Number(input.securityDeposit) || 0));
  const amountReceived = roundMoney2(Math.max(0, Number(input.amountReceived) || 0));

  let rentDisplay = roundMoney2(baseRent);
  let withholdingTaxRate = 0;
  let withholdingTaxAmount = 0;

  if (mode === 'gross_up_5') {
    rentDisplay = roundMoney2(baseRent / 0.95);
    withholdingTaxRate = 0.05;
    // Ensure rentDisplay - withholdingTaxAmount equals exact baseRent (e.g. 15,263.16 - 763.16 = 14,500.00)
    withholdingTaxAmount = roundMoney2(rentDisplay - roundMoney2(baseRent));
  } else if (mode === 'deduct_5') {
    rentDisplay = roundMoney2(baseRent);
    withholdingTaxRate = 0.05;
    withholdingTaxAmount = roundMoney2(rentDisplay * 0.05);
  }

  const totalDue = roundMoney2(
    Math.max(
      0,
      rentDisplay + waterFee + electricityFee + otherFee + previousBalance + securityDeposit - discountAmount
    )
  );
  const netPayable = roundMoney2(Math.max(0, totalDue - withholdingTaxAmount));
  const balance = roundMoney2(Math.max(0, netPayable - amountReceived));

  return {
    rentDisplay,
    waterFee,
    electricityFee,
    otherFee,
    previousBalance,
    discountAmount,
    securityDeposit,
    totalDue,
    withholdingTaxRate,
    withholdingTaxAmount,
    netPayable,
    amountReceived,
    balance,
  };
}

export function getContractBillingStorageKey(contractId: string): string {
  return `buildtrack:rental-contract-billing:v1:${contractId}`;
}

export function sanitizeContractBillingProfile(
  partial?: Partial<RentalContractBillingProfile> | null
): RentalContractBillingProfile {
  return {
    billingTenantName: String(partial?.billingTenantName ?? '').trim(),
    tenantAddress: String(partial?.tenantAddress ?? '').trim(),
    tenantTaxId: String(partial?.tenantTaxId ?? '').trim(),
    houseNumber: String(partial?.houseNumber ?? '').trim(),
    withholdingTaxMode: normalizeWithholdingTaxMode(partial?.withholdingTaxMode),
    invoiceRemarks: String(partial?.invoiceRemarks ?? '').trim(),
  };
}

export function readCachedContractBillingProfile(
  contractId?: string | null
): RentalContractBillingProfile | null {
  if (!contractId || typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(getContractBillingStorageKey(contractId));
    if (!raw) return null;
    return sanitizeContractBillingProfile(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeCachedContractBillingProfile(
  contractId: string,
  profile: RentalContractBillingProfile
): void {
  if (!contractId || typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(getContractBillingStorageKey(contractId), JSON.stringify(profile));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export async function saveContractBillingProfile(
  contractId: string | null | undefined,
  input: Partial<RentalContractBillingProfile>
): Promise<{
  profile: RentalContractBillingProfile;
  syncedToDb: boolean;
  error?: string;
}> {
  const profile = sanitizeContractBillingProfile(input);
  if (!contractId) {
    return { profile, syncedToDb: false, error: 'ไม่มีรหัสสัญญาเช่า' };
  }

  writeCachedContractBillingProfile(contractId, profile);

  try {
    const { data, error } = await supabase
      .from('rental_contracts')
      .update({
        billing_tenant_name: profile.billingTenantName || null,
        tenant_address: profile.tenantAddress || null,
        tenant_tax_id: profile.tenantTaxId || null,
        house_number: profile.houseNumber || null,
        withholding_tax_mode: profile.withholdingTaxMode,
        invoice_remarks: profile.invoiceRemarks || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', contractId)
      .select('id')
      .maybeSingle();

    if (!error && data?.id) {
      return { profile, syncedToDb: true };
    }

    // Fallback to SECURITY DEFINER RPC when RLS restricts direct update
    if (typeof supabase.rpc === 'function') {
      const { error: rpcError } = await supabase.rpc('update_rental_contract_billing_profile', {
        p_contract_id: contractId,
        p_billing_tenant_name: profile.billingTenantName || null,
        p_tenant_address: profile.tenantAddress || null,
        p_tenant_tax_id: profile.tenantTaxId || null,
        p_house_number: profile.houseNumber || null,
        p_withholding_tax_mode: profile.withholdingTaxMode,
        p_invoice_remarks: profile.invoiceRemarks || null,
      });
      if (!rpcError) {
        return { profile, syncedToDb: true };
      }
      return {
        profile,
        syncedToDb: false,
        error: rpcError.message || error?.message || 'อัปเดตฐานข้อมูลไม่สำเร็จ',
      };
    }

    return {
      profile,
      syncedToDb: false,
      error: error?.message || 'ไม่พบสัญญาเช่าในฐานข้อมูล',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'อัปเดตฐานข้อมูลไม่สำเร็จ';
    return { profile, syncedToDb: false, error: msg };
  }
}

function escapePrintHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildRentalReceiptPrintHtml(params: {
  data: RentalReceiptData;
  billingSettings: RentalBillingSettings;
  contractProfile: RentalContractBillingProfile;
  calc: RentalInvoiceCalculationResult;
  thaiBaht: string;
}): string {
  const { data, billingSettings, contractProfile, calc, thaiBaht } = params;
  const isReceipt = data.receiptType === 'receipt';
  const effectiveTenantName = contractProfile.billingTenantName || data.tenantName;
  const docTitle = `${isReceipt ? 'ใบเสร็จรับเงิน' : 'ใบแจ้งหนี้'}_${data.receiptNo}`;
  const houseDisplay = contractProfile.houseNumber
    ? `บ้านเลขที่ ${contractProfile.houseNumber} (แปลง ${data.plotName})`
    : `แปลง ${data.plotName} (${data.projectName})`;
  const rentNoteHouse = contractProfile.houseNumber
    ? `บ้านเลขที่ ${contractProfile.houseNumber}`
    : `แปลง ${data.plotName}`;

  const bankBranchFormatted = billingSettings.bankBranch
    ? ` · ${billingSettings.bankBranch.startsWith('สาขา') ? billingSettings.bankBranch : `สาขา ${billingSettings.bankBranch}`}`
    : '';

  const extraRowsHtml = [
    data.savingsAmount
      ? `<tr class="row-savings">
          <td class="c-center c-amber">★</td>
          <td>
            <div class="item-title c-amber-dark">เงินสะสมซื้อบ้าน (Program B Rent-to-Own)</div>
            <div class="item-sub c-amber">สะสมหักลดราคาบ้านเมื่อเปลี่ยนเป็นซื้อ</div>
          </td>
          <td class="c-right c-amber-dark">${escapePrintHtml(data.periodLabel)}</td>
          <td class="c-right c-mono c-bold c-amber-dark">(฿${formatInvoiceMoney(data.savingsAmount)})</td>
        </tr>`
      : '',
    data.securityDeposit
      ? `<tr>
          <td class="c-center c-muted">7</td>
          <td>
            <div class="item-title">เงินประกันความเสียหาย (Security Deposit)</div>
            <div class="item-sub">เงินประกันคืนเมื่อสิ้นสุดสัญญาเช่า</div>
          </td>
          <td class="c-right c-muted">แรกเข้า</td>
          <td class="c-right c-mono c-bold">฿${formatInvoiceMoney(data.securityDeposit)}</td>
        </tr>`
      : '',
  ].join('');

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>${escapePrintHtml(docTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;500;600;700;800;900&display=swap" rel="stylesheet" />
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }
    * {
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 210mm;
      background: #ffffff;
      color: #1e293b;
      font-family: "Noto Sans Thai", "Sarabun", "Tahoma", -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 11px;
      line-height: 1.35;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .page {
      width: 210mm;
      min-height: 296mm;
      padding: 10mm 12mm 9mm 12mm;
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 10px;
      page-break-after: avoid;
      break-after: avoid;
    }
    .watermark {
      position: absolute;
      right: 14mm;
      top: 11mm;
      opacity: 0.13;
      pointer-events: none;
      border: 3px solid ${isReceipt ? '#059669' : '#2563eb'};
      color: ${isReceipt ? '#059669' : '#2563eb'};
      font-weight: 900;
      font-size: 22px;
      padding: 3px 12px;
      border-radius: 12px;
      text-transform: uppercase;
      transform: rotate(-11deg);
    }
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      padding-bottom: 10px;
      border-bottom: 2px solid #0f172a;
    }
    .brand-row {
      display: flex;
      align-items: flex-start;
      gap: 9px;
      max-width: 115mm;
    }
    .logo-badge {
      width: 30px;
      height: 30px;
      border-radius: 9px;
      background: #1e3a8a;
      color: #ffffff;
      font-weight: 900;
      font-size: 13px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .company-name {
      font-size: 14px;
      font-weight: 900;
      color: #0f172a;
      line-height: 1.2;
      margin: 0 0 2px 0;
    }
    .meta-line {
      font-size: 9.5px;
      color: #475569;
      line-height: 1.35;
      margin: 0;
    }
    .project-sub {
      font-size: 9.5px;
      color: #64748b;
      margin: 4px 0 0 0;
    }
    .doc-title-box {
      text-align: right;
      flex-shrink: 0;
    }
    .doc-title {
      font-size: 16px;
      font-weight: 900;
      color: #1e3a8a;
      text-transform: uppercase;
      margin: 0 0 2px 0;
    }
    .doc-no {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 10.5px;
      color: #334155;
    }
    .doc-date {
      font-size: 10px;
      color: #475569;
    }
    .doc-due {
      font-size: 10px;
      color: #e11d48;
      font-weight: 700;
    }
    .info-card {
      display: grid;
      grid-template-columns: 1.25fr 1fr;
      gap: 12px;
      padding: 10px 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
    }
    .info-label {
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      color: #94a3b8;
      margin-bottom: 3px;
    }
    .info-main {
      font-size: 12.5px;
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 3px;
    }
    .info-row {
      font-size: 10px;
      color: #475569;
      line-height: 1.4;
    }
    .info-right {
      text-align: right;
    }
    .table-wrap {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      overflow: hidden;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 10.5px;
    }
    thead {
      background: #0f172a;
      color: #ffffff;
    }
    th {
      padding: 7px 10px;
      font-weight: 700;
      font-size: 10px;
      text-align: left;
    }
    td {
      padding: 6px 10px;
      border-bottom: 1px solid #f1f5f9;
      vertical-align: middle;
    }
    tbody tr:last-child td {
      border-bottom: none;
    }
    .item-title {
      font-weight: 700;
      color: #1e293b;
    }
    .item-sub {
      font-size: 9px;
      color: #64748b;
    }
    .row-savings { background: #fffbeb; }
    .c-center { text-align: center; }
    .c-right { text-align: right; }
    .c-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-variant-numeric: tabular-nums; }
    .c-bold { font-weight: 700; }
    .c-muted { color: #94a3b8; }
    .c-rose { color: #e11d48; }
    .c-amber { color: #d97706; }
    .c-amber-dark { color: #92400e; }
    tfoot td {
      padding: 6.5px 10px;
      border-top: 1px solid #e2e8f0;
      border-bottom: none;
      font-weight: 700;
    }
    .tfoot-total { background: #f8fafc; border-top: 2px solid #cbd5e1; color: #0f172a; }
    .tfoot-wht { background: #fffbeb; color: #78350f; }
    .tfoot-received { background: ${isReceipt ? '#ecfdf5' : '#ffffff'}; color: ${isReceipt ? '#065f46' : '#475569'}; }
    .tfoot-balance { background: #eff6ff; border-top: 1.5px solid #bfdbfe; color: #1e3a8a; font-size: 12px; font-weight: 900; }
    .baht-box {
      padding: 7px 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10.5px;
    }
    .bank-box {
      padding: 10px 12px;
      background: linear-gradient(90deg, #eff6ff 0%, #eef2ff 60%, #f8fafc 100%);
      border: 1px solid #bfdbfe;
      border-radius: 12px;
    }
    .bank-heading {
      font-size: 10.5px;
      font-weight: 800;
      color: #1e3a8a;
      margin-bottom: 6px;
    }
    .bank-inner {
      background: #ffffff;
      border: 1px solid #dbeafe;
      border-radius: 10px;
      padding: 8px 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    .bank-name {
      font-size: 11px;
      font-weight: 800;
      color: #1e293b;
    }
    .bank-acc {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 13px;
      font-weight: 900;
      color: #1d4ed8;
      letter-spacing: 0.04em;
      margin: 1px 0;
    }
    .bank-holder {
      font-size: 10px;
      color: #475569;
    }
    .bank-due-box {
      text-align: right;
      flex-shrink: 0;
    }
    .bank-due-label {
      font-size: 9px;
      font-weight: 700;
      color: #94a3b8;
      text-transform: uppercase;
    }
    .bank-due-amt {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 14px;
      font-weight: 900;
      color: #1e40af;
    }
    .bank-due-note {
      font-size: 8.5px;
      color: #94a3b8;
    }
    .remarks-box {
      padding: 7px 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      font-size: 10px;
      color: #334155;
    }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      padding-top: 10px;
      border-top: 1px solid #e2e8f0;
      text-align: center;
      margin-top: auto;
    }
    .sig-title {
      font-size: 10px;
      color: #64748b;
    }
    .sig-img-wrap {
      height: 44px;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      padding-bottom: 3px;
    }
    .sig-img {
      max-height: 42px;
      max-width: 155px;
      object-fit: contain;
    }
    .sig-line {
      border-bottom: 1px solid #cbd5e1;
      width: 74%;
      margin: 0 auto 4px auto;
    }
    .sig-name {
      font-size: 10.5px;
      font-weight: 700;
      color: #1e293b;
    }
    .doc-footer {
      text-align: center;
      font-size: 9px;
      color: #94a3b8;
      padding-top: 2px;
    }
  </style>
</head>
<body>
  <div class="page">
    <div class="watermark">${isReceipt ? 'PAID / ชำระแล้ว' : 'INVOICE / เรียกเก็บ'}</div>

    <div class="doc-header">
      <div>
        <div class="brand-row">
          <div class="logo-badge">${escapePrintHtml(billingSettings.logoText || 'AL')}</div>
          <div>
            <h1 class="company-name">${escapePrintHtml(billingSettings.companyName)}</h1>
            ${billingSettings.companyAddress ? `<p class="meta-line">${escapePrintHtml(billingSettings.companyAddress)}</p>` : ''}
            ${billingSettings.taxId ? `<p class="meta-line">เลขประจำตัวผู้เสียภาษี: <span class="c-mono c-bold">${escapePrintHtml(billingSettings.taxId)}</span></p>` : ''}
            ${billingSettings.contactPhone ? `<p class="meta-line">โทรศัพท์ / Phone: <span class="c-mono c-bold">${escapePrintHtml(billingSettings.contactPhone)}</span></p>` : ''}
          </div>
        </div>
        <p class="project-sub">โครงการ: <strong>${escapePrintHtml(data.projectName)}</strong> | สำนักงานขาย &amp; บริหารงานเช่า</p>
      </div>

      <div class="doc-title-box">
        <div class="doc-title">${isReceipt ? 'ใบเสร็จรับเงิน (RECEIPT)' : 'ใบแจ้งหนี้ (INVOICE)'}</div>
        <div class="doc-no">เลขที่ / No: <strong>${escapePrintHtml(data.receiptNo)}</strong></div>
        <div class="doc-date">วันที่ออกเอกสาร: <strong>${escapePrintHtml(data.issueDate)}</strong></div>
        ${data.dueDate ? `<div class="doc-due">กำหนดชำระ / Due: <strong>${escapePrintHtml(data.dueDate)}</strong></div>` : ''}
      </div>
    </div>

    <div class="info-card">
      <div>
        <div class="info-label">ข้อมูลผู้เช่า / TENANT:</div>
        <div class="info-main">${escapePrintHtml(effectiveTenantName)}</div>
        ${contractProfile.tenantAddress ? `<div class="info-row">ที่อยู่ / Address: <strong>${escapePrintHtml(contractProfile.tenantAddress)}</strong></div>` : ''}
        ${contractProfile.tenantTaxId ? `<div class="info-row">เลขผู้เสียภาษี / Tax ID: <span class="c-mono c-bold">${escapePrintHtml(contractProfile.tenantTaxId)}</span></div>` : ''}
        <div class="info-row">เบอร์โทรศัพท์: <span class="c-mono c-bold">${escapePrintHtml(data.tenantPhone || '-')}</span></div>
      </div>
      <div class="info-right">
        <div class="info-label">รายละเอียดแปลง / PROPERTY:</div>
        <div class="info-main">${escapePrintHtml(houseDisplay)}</div>
        <div class="info-row">โครงการ / Project: <strong>${escapePrintHtml(data.projectName)}</strong></div>
        <div class="info-row">รอบค่าเช่า / Period: <strong>${escapePrintHtml(data.periodLabel)}</strong></div>
        <div class="info-row">โปรแกรม: <strong>${escapePrintHtml(data.programName)} (${escapePrintHtml(data.programCode)})</strong></div>
      </div>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th class="c-center" style="width: 38px;">ลำดับ</th>
            <th>รายการ (Description)</th>
            <th class="c-right" style="width: 115px;">งวดที่ / รอบ</th>
            <th class="c-right" style="width: 112px;">จำนวนเงิน (บาท)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="c-center c-muted c-mono">1</td>
            <td>
              <div class="item-title">ค่าเช่า / Rent</div>
              <div class="item-sub">${escapePrintHtml(data.periodLabel)} (${escapePrintHtml(rentNoteHouse)})${contractProfile.withholdingTaxMode === 'gross_up_5' ? ' • รวมภาษีหัก ณ ที่จ่าย 5%' : ''}</div>
            </td>
            <td class="c-right">${escapePrintHtml(data.periodLabel)}</td>
            <td class="c-right c-mono c-bold">฿${formatInvoiceMoney(calc.rentDisplay)}</td>
          </tr>
          <tr>
            <td class="c-center c-muted c-mono">2</td>
            <td>ค่าน้ำ / Water</td>
            <td class="c-right c-muted">-</td>
            <td class="c-right c-mono">${formatInvoiceMoney(calc.waterFee)}</td>
          </tr>
          <tr>
            <td class="c-center c-muted c-mono">3</td>
            <td>ค่าไฟ / Electricity</td>
            <td class="c-right c-muted">-</td>
            <td class="c-right c-mono">${formatInvoiceMoney(calc.electricityFee)}</td>
          </tr>
          <tr>
            <td class="c-center c-muted c-mono">4</td>
            <td>ค่าใช้จ่ายอื่น / Other</td>
            <td class="c-right c-muted">-</td>
            <td class="c-right c-mono">${formatInvoiceMoney(calc.otherFee)}</td>
          </tr>
          <tr>
            <td class="c-center c-muted c-mono">5</td>
            <td>ยอดค้างเดิม / Previous balance</td>
            <td class="c-right c-muted">-</td>
            <td class="c-right c-mono">${formatInvoiceMoney(calc.previousBalance)}</td>
          </tr>
          <tr>
            <td class="c-center c-muted c-mono">6</td>
            <td>ส่วนลด / Discount (-)</td>
            <td class="c-right c-muted">-</td>
            <td class="c-right c-mono c-rose">${calc.discountAmount > 0 ? `-${formatInvoiceMoney(calc.discountAmount)}` : formatInvoiceMoney(0)}</td>
          </tr>
          ${extraRowsHtml}
        </tbody>
        <tfoot>
          <tr class="tfoot-total">
            <td colspan="3" class="c-right">ยอดรวม / Total due:</td>
            <td class="c-right c-mono">฿${formatInvoiceMoney(calc.totalDue)}</td>
          </tr>
          ${calc.withholdingTaxAmount > 0 ? `
          <tr class="tfoot-wht">
            <td colspan="3" class="c-right">5% Withholding Tax / ภาษีหัก ณ ที่จ่าย 5%:</td>
            <td class="c-right c-mono">฿${formatInvoiceMoney(calc.withholdingTaxAmount)}</td>
          </tr>` : ''}
          <tr class="tfoot-received">
            <td colspan="3" class="c-right">รับชำระแล้ว / Amount received:</td>
            <td class="c-right c-mono">฿${formatInvoiceMoney(calc.amountReceived)}</td>
          </tr>
          <tr class="tfoot-balance">
            <td colspan="3" class="c-right">คงเหลือ / Balance:</td>
            <td class="c-right c-mono">฿${formatInvoiceMoney(calc.balance)}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <div class="baht-box">
      <span style="color:#64748b;">จำนวนเงินตัวอักษร:</span>
      <strong>(${escapePrintHtml(thaiBaht)})</strong>
    </div>

    ${!isReceipt ? `
    <div class="bank-box">
      <div class="bank-heading">ช่องทางการชำระเงิน (โอนเข้าบัญชีบริษัท)</div>
      <div class="bank-inner">
        <div>
          <div class="bank-name">${escapePrintHtml(billingSettings.bankName)}</div>
          <div class="bank-acc">${escapePrintHtml(billingSettings.bankAccountNo || '-')}</div>
          <div class="bank-holder">ชื่อบัญชี: <strong>${escapePrintHtml(billingSettings.bankAccountName)}</strong>${escapePrintHtml(bankBranchFormatted)}</div>
        </div>
        <div class="bank-due-box">
          <div class="bank-due-label">ยอดชำระตามใบแจ้งหนี้</div>
          <div class="bank-due-amt">฿${formatInvoiceMoney(calc.balance)}</div>
          <div class="bank-due-note">* กรุณาส่งสลิปยืนยันหลังโอน</div>
        </div>
      </div>
    </div>` : ''}

    <div class="remarks-box">
      <strong>Remarks / หมายเหตุ:</strong> ${escapePrintHtml(contractProfile.invoiceRemarks || '-')}
    </div>

    <div class="signatures">
      <div>
        <div class="sig-title">ผู้จัดทำ / Prepared by · ผู้รับเงิน</div>
        <div class="sig-img-wrap">
          ${billingSettings.preparedBySignatureUrl ? `<img class="sig-img" src="${escapePrintHtml(billingSettings.preparedBySignatureUrl)}" alt="ลายเซ็นต์ผู้จัดทำ" />` : ''}
        </div>
        <div class="sig-line"></div>
        <div class="sig-name">${billingSettings.preparedByName ? `(${escapePrintHtml(billingSettings.preparedByName)})` : '( ........................................ )'}</div>
      </div>
      <div>
        <div class="sig-title">ผู้รับเงิน / Received by · ผู้เช่า</div>
        <div class="sig-img-wrap"></div>
        <div class="sig-line"></div>
        <div class="sig-name">(${escapePrintHtml(effectiveTenantName)})</div>
      </div>
    </div>

    <div class="doc-footer">
      เอกสารนี้ออกโดย ${escapePrintHtml(billingSettings.companyName)}${billingSettings.contactPhone ? ` • ติดต่อฝ่ายบริหารโครงการโทร ${escapePrintHtml(billingSettings.contactPhone)}` : ''}
    </div>
  </div>
</body>
</html>`;
}

export function printRentalReceiptPdf(params: {
  data: RentalReceiptData;
  billingSettings: RentalBillingSettings;
  contractProfile: RentalContractBillingProfile;
  calc: RentalInvoiceCalculationResult;
  thaiBaht: string;
}): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;

  const html = buildRentalReceiptPrintHtml(params);
  const isReceipt = params.data.receiptType === 'receipt';
  const pdfTitle = `${isReceipt ? 'ใบเสร็จรับเงิน' : 'ใบแจ้งหนี้'}_${params.data.receiptNo}`;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const frameWin = iframe.contentWindow;
  const frameDoc = iframe.contentDocument || frameWin?.document;
  if (!frameWin || !frameDoc) {
    iframe.remove();
    return false;
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  let cleanedUp = false;
  const previousParentTitle = document.title;
  const cleanupFrame = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    document.title = previousParentTitle;
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  const triggerPrint = () => {
    try {
      document.title = pdfTitle;
      frameWin.focus();
      frameWin.addEventListener?.('afterprint', cleanupFrame, { once: true });
      frameWin.print();
    } finally {
      window.setTimeout(cleanupFrame, 1500);
    }
  };

  // Wait for fonts + signature image to finish loading (capped at 2.5s) before opening print dialog
  const waitPromises: Promise<unknown>[] = [];
  const fontsReady = (frameDoc as Document & { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
  if (fontsReady && typeof fontsReady.then === 'function') {
    waitPromises.push(fontsReady.catch(() => undefined));
  }
  const imgs = Array.from(frameDoc.querySelectorAll('img'));
  imgs.forEach((img) => {
    if (!img.complete) {
      waitPromises.push(
        new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        })
      );
    }
  });

  const timeoutPromise = new Promise<void>((resolve) => window.setTimeout(resolve, 2500));
  Promise.race([Promise.all(waitPromises), timeoutPromise]).then(() => {
    window.setTimeout(triggerPrint, 60);
  });

  return true;
}

