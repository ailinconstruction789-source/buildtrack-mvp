"use client";

import React, { useRef, useState, useEffect } from 'react';
import { 
  Receipt, 
  Printer, 
  Share2, 
  Download, 
  X, 
  Building2, 
  CheckCircle2, 
  Calendar, 
  CreditCard, 
  QrCode, 
  Copy, 
  FileText,
  Clock,
  Home,
  User,
  ShieldCheck,
  Sparkles,
  Settings,
  Check,
  Upload,
  Trash2,
  Loader2,
  PenTool
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { RentalReceiptData, RentalWithholdingTaxMode, RENTAL_PROGRAM_DETAILS } from '@/types/sales';
import { formatThaiBahtText } from '@/lib/rentalHelper';
import {
  DEFAULT_RENTAL_BILLING_SETTINGS,
  type RentalBillingSettings,
  canEditRentalBillingSettings,
  loadRentalBillingSettings,
  readCachedRentalBillingSettings,
  saveRentalBillingSettings,
} from '@/lib/sales/rentalBillingSettings';
import {
  type RentalContractBillingProfile,
  calculateRentalInvoiceTotals,
  formatInvoiceMoney,
  normalizeWithholdingTaxMode,
  printRentalReceiptPdf,
  readCachedContractBillingProfile,
  sanitizeContractBillingProfile,
  saveContractBillingProfile,
} from '@/lib/sales/rentalInvoiceBilling';
import SalesOverlay from './SalesOverlay';
import { appAlert } from '@/lib/ui/appDialog';

interface RentalReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: RentalReceiptData | null;
  userRole?: string | null;
  actorName?: string | null;
  onBillingProfileSaved?: (profile: RentalContractBillingProfile) => void;
}

function mergeSettingsWithReceiptData(
  base: RentalBillingSettings,
  data: RentalReceiptData | null,
  fromDb: boolean,
  hasLocalOverride: boolean
): RentalBillingSettings {
  if (!data) return base;

  const usePropHeader = !fromDb && !hasLocalOverride;

  return {
    ...base,
    companyName:
      usePropHeader && data.companyName
        ? data.companyName
        : base.companyName || data.companyName || DEFAULT_RENTAL_BILLING_SETTINGS.companyName,
    companyAddress:
      usePropHeader && data.companyAddress !== undefined
        ? data.companyAddress
        : base.companyAddress,
    taxId:
      usePropHeader && data.taxId !== undefined
        ? data.taxId
        : base.taxId,
    logoText:
      usePropHeader && data.logoText
        ? data.logoText
        : base.logoText || DEFAULT_RENTAL_BILLING_SETTINGS.logoText,
    contactPhone:
      usePropHeader && data.contactPhone !== undefined
        ? data.contactPhone
        : base.contactPhone,
    bankName: base.bankName || data.bankName || DEFAULT_RENTAL_BILLING_SETTINGS.bankName,
    bankAccountNo: base.bankAccountNo || data.bankAccountNo || '',
    bankAccountName:
      (usePropHeader && data.bankAccountName)
        ? data.bankAccountName
        : base.bankAccountName || data.bankAccountName || base.companyName || DEFAULT_RENTAL_BILLING_SETTINGS.bankAccountName,
    bankBranch:
      (usePropHeader && data.bankBranch !== undefined)
        ? data.bankBranch
        : base.bankBranch,
  };
}

export default function RentalReceiptModal({
  isOpen,
  onClose,
  data,
  userRole,
  actorName,
  onBillingProfileSaved,
}: RentalReceiptModalProps) {
  const printRef = useRef<HTMLDivElement>(null);

  const canEdit = userRole === undefined ? true : canEditRentalBillingSettings(userRole);

  const resolveInitialContractProfile = (receipt: RentalReceiptData | null): RentalContractBillingProfile => {
    const cached = readCachedContractBillingProfile(receipt?.contractId);
    return sanitizeContractBillingProfile({
      billingTenantName: receipt?.billingTenantName ?? cached?.billingTenantName ?? '',
      tenantAddress: receipt?.tenantAddress ?? cached?.tenantAddress ?? '',
      tenantTaxId: receipt?.tenantTaxId ?? cached?.tenantTaxId ?? '',
      houseNumber: receipt?.houseNumber ?? cached?.houseNumber ?? '',
      withholdingTaxMode: normalizeWithholdingTaxMode(
        receipt?.withholdingTaxMode ?? cached?.withholdingTaxMode ?? 'none'
      ),
      invoiceRemarks: receipt?.notes ?? cached?.invoiceRemarks ?? '',
    });
  };

  const [billingSettings, setBillingSettings] = useState<RentalBillingSettings>(() => {
    const cached = readCachedRentalBillingSettings();
    return mergeSettingsWithReceiptData(cached.settings, data, false, cached.hasLocalOverride);
  });
  const [draftSettings, setDraftSettings] = useState<RentalBillingSettings>(billingSettings);
  const [contractProfile, setContractProfile] = useState<RentalContractBillingProfile>(() =>
    resolveInitialContractProfile(data)
  );
  const [draftContractProfile, setDraftContractProfile] = useState<RentalContractBillingProfile>(contractProfile);
  const [waterFeeInput, setWaterFeeInput] = useState<string>(() => String(data?.waterFee ?? 0));
  const [electricityFeeInput, setElectricityFeeInput] = useState<string>(() => String(data?.electricityFee ?? 0));
  const [otherFeeInput, setOtherFeeInput] = useState<string>(() => String(data?.otherFee ?? 0));
  const [previousBalanceInput, setPreviousBalanceInput] = useState<string>(() => String(data?.previousBalance ?? 0));
  const [discountInput, setDiscountInput] = useState<string>(() => String(data?.discountAmount ?? 0));
  const [amountReceivedInput, setAmountReceivedInput] = useState<string>(() => {
    if (!data) return '0';
    if (data.receiptType === 'receipt') {
      return String(data.paidAmount ?? data.amountReceived ?? data.totalAmount ?? 0);
    }
    return String(data.amountReceived ?? 0);
  });

  const [isEditingHeader, setIsEditingHeader] = useState(false);
  const [isEditingBank, setIsEditingBank] = useState(false);
  const [isEditingTenantBilling, setIsEditingTenantBilling] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingSignature, setUploadingSignature] = useState(false);
  const [signatureUploadError, setSignatureUploadError] = useState<string | null>(null);
  const [savingContractProfile, setSavingContractProfile] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const signatureFileInputRef = useRef<HTMLInputElement | null>(null);

  const isEditingRef = useRef(false);

  useEffect(() => {
    isEditingRef.current = isEditingHeader || isEditingBank;
  }, [isEditingHeader, isEditingBank]);

  useEffect(() => {
    if (!isOpen || !data) return;
    const initialProfile = resolveInitialContractProfile(data);
    setContractProfile(initialProfile);
    setDraftContractProfile(initialProfile);
    setWaterFeeInput(String(data.waterFee ?? 0));
    setElectricityFeeInput(String(data.electricityFee ?? 0));
    setOtherFeeInput(String(data.otherFee ?? 0));
    setPreviousBalanceInput(String(data.previousBalance ?? 0));
    setDiscountInput(String(data.discountAmount ?? 0));
    setAmountReceivedInput(
      data.receiptType === 'receipt'
        ? String(data.paidAmount ?? data.amountReceived ?? data.totalAmount ?? 0)
        : String(data.amountReceived ?? 0)
    );
    setIsEditingTenantBilling(false);
  }, [isOpen, data]);

  useEffect(() => {
    if (!isOpen || !data) return;

    const cached = readCachedRentalBillingSettings();
    let cancelled = false;
    loadRentalBillingSettings().then((res) => {
      if (cancelled) return;
      const merged = mergeSettingsWithReceiptData(res.settings, data, res.fromDb, cached.hasLocalOverride);
      setBillingSettings(merged);
      if (!isEditingRef.current) {
        setDraftSettings(merged);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, data]);

  const handleOpenHeaderEditor = () => {
    setSaveFeedback(null);
    setSignatureUploadError(null);
    if (!isEditingHeader) {
      setDraftSettings(billingSettings);
    }
    setIsEditingHeader((prev) => !prev);
  };

  const handleSignatureFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setSignatureUploadError('รองรับเฉพาะไฟล์รูปภาพ (.png, .jpg, .webp)');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setSignatureUploadError('ไฟล์รูปลายเซ็นต์มีขนาดใหญ่เกิน 5MB กรุณาเลือกรูปที่เล็กลง');
      return;
    }

    setUploadingSignature(true);
    setSignatureUploadError(null);
    try {
      const rawExt = file.name.split('.').pop()?.toLowerCase() || (file.type === 'image/png' ? 'png' : 'jpg');
      const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : 'png';
      const filePath = `billing-signatures/prepared-by-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`;

      const { error: uploadError } = await supabase.storage
        .from('task_images')
        .upload(filePath, file, { contentType: file.type || 'image/png', upsert: false });
      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase.storage.from('task_images').getPublicUrl(filePath);
      if (!publicUrlData?.publicUrl) {
        throw new Error('ไม่สามารถสร้างลิงก์รูปลายเซ็นต์ได้');
      }
      setDraftSettings((prev) => ({ ...prev, preparedBySignatureUrl: publicUrlData.publicUrl }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || 'อัปโหลดรูปลายเซ็นต์ไม่สำเร็จ';
      setSignatureUploadError(`อัปโหลดรูปลายเซ็นต์ไม่สำเร็จ: ${msg}`);
    } finally {
      setUploadingSignature(false);
    }
  };

  const handleOpenBankEditor = () => {
    setSaveFeedback(null);
    if (!isEditingBank) {
      setDraftSettings(billingSettings);
    }
    setIsEditingBank((prev) => !prev);
  };

  const handleOpenTenantBillingEditor = () => {
    setSaveFeedback(null);
    if (!isEditingTenantBilling) {
      setDraftContractProfile(contractProfile);
    }
    setIsEditingTenantBilling((prev) => !prev);
  };

  const handleSaveContractProfile = async () => {
    setSavingContractProfile(true);
    setSaveFeedback(null);
    const sanitized = sanitizeContractBillingProfile(draftContractProfile);
    setContractProfile(sanitized);
    setDraftContractProfile(sanitized);

    if (!data?.contractId) {
      setSavingContractProfile(false);
      setIsEditingTenantBilling(false);
      setSaveFeedback({
        type: 'success',
        text: 'อัปเดตข้อมูลใบแจ้งหนี้สำหรับรอบนี้เรียบร้อยแล้ว',
      });
      return;
    }

    const result = await saveContractBillingProfile(data.contractId, sanitized);
    setSavingContractProfile(false);
    setContractProfile(result.profile);
    setDraftContractProfile(result.profile);
    onBillingProfileSaved?.(result.profile);

    if (result.syncedToDb) {
      setSaveFeedback({
        type: 'success',
        text: 'บันทึกข้อมูลผู้เช่า / ภาษีหัก ณ ที่จ่าย 5% ผูกกับสัญญาเช่าลงฐานข้อมูลแล้ว (ใช้ได้ทุกเดือนและทุกเครื่อง)',
      });
      setIsEditingTenantBilling(false);
    } else {
      setSaveFeedback({
        type: 'warning',
        text: `บันทึกข้อมูลไว้ในเครื่องนี้แล้ว แต่ยังซิงค์ขึ้นฐานข้อมูลไม่ได้${result.error ? ` (${result.error})` : ''}`,
      });
    }
  };

  const handleSaveSettings = async (closeTarget: 'header' | 'bank') => {
    setSavingSettings(true);
    setSaveFeedback(null);
    const result = await saveRentalBillingSettings(draftSettings, actorName || userRole || null);
    setSavingSettings(false);
    setBillingSettings(result.settings);
    setDraftSettings(result.settings);

    if (result.syncedToDb) {
      setSaveFeedback({
        type: 'success',
        text: 'บันทึกข้อมูลลงระบบแล้ว (ซิงค์ใช้งานร่วมกันทุกโครงการและทุกเครื่อง)',
      });
      if (closeTarget === 'header') setIsEditingHeader(false);
      if (closeTarget === 'bank') setIsEditingBank(false);
    } else {
      setSaveFeedback({
        type: 'warning',
        text: `บันทึกไว้ในเครื่องนี้แล้ว แต่ยังซิงค์ขึ้นฐานข้อมูลไม่ได้${result.error ? ` (${result.error})` : ''}`,
      });
    }
  };

  const handleCopyAccountNo = () => {
    if (!billingSettings.bankAccountNo) return;
    navigator.clipboard?.writeText(billingSettings.bankAccountNo);
    setCopiedAccount(true);
    setTimeout(() => setCopiedAccount(false), 2000);
  };

  if (!isOpen || !data) return null;

  const isReceipt = data.receiptType === 'receipt';
  const activeBillingSettings = isEditingHeader ? draftSettings : billingSettings;
  const activeProfile = isEditingTenantBilling ? draftContractProfile : contractProfile;
  const effectiveTenantName = activeProfile.billingTenantName || data.tenantName;
  const calc = calculateRentalInvoiceTotals({
    baseRent: data.rentAmount,
    withholdingTaxMode: activeProfile.withholdingTaxMode,
    waterFee: parseFloat(waterFeeInput) || 0,
    electricityFee: parseFloat(electricityFeeInput) || 0,
    otherFee: parseFloat(otherFeeInput) || 0,
    previousBalance: parseFloat(previousBalanceInput) || 0,
    discountAmount: parseFloat(discountInput) || 0,
    securityDeposit: data.securityDeposit || 0,
    amountReceived: parseFloat(amountReceivedInput) || 0,
  });
  const effectivePayableForWords = isReceipt ? calc.amountReceived : calc.balance;
  const thaiBaht = formatThaiBahtText(effectivePayableForWords);

  const handlePrint = () => {
    const printed = printRentalReceiptPdf({
      data,
      billingSettings: activeBillingSettings,
      contractProfile: activeProfile,
      calc,
      thaiBaht,
    });
    if (!printed) {
      window.print();
    }
  };

  const handleCopySummary = () => {
    const text = `
📄 [${isReceipt ? 'ใบเสร็จรับเงินค่าเช่า' : 'ใบแจ้งหนี้ค่าเช่า'}] ${data.projectName}
🏢 ${billingSettings.companyName}
━━━━━━━━━━━━━━━━━━
เลขที่: ${data.receiptNo}
ผู้เช่า: ${effectiveTenantName}${data.tenantPhone ? ` (${data.tenantPhone})` : ''}${activeProfile.tenantTaxId ? `\nเลขผู้เสียภาษีผู้เช่า: ${activeProfile.tenantTaxId}` : ''}
บ้าน/แปลง: ${activeProfile.houseNumber ? `บ้านเลขที่ ${activeProfile.houseNumber} (` : ''}แปลง ${data.plotName}${activeProfile.houseNumber ? ')' : ''}
งวด: ${data.periodLabel}
ค่าเช่า: ฿${formatInvoiceMoney(calc.rentDisplay)} บาท${calc.withholdingTaxAmount > 0 ? `\nหัก ณ ที่จ่าย 5%: -฿${formatInvoiceMoney(calc.withholdingTaxAmount)} บาท` : ''}
${isReceipt ? `ยอดชำระแล้ว: ฿${formatInvoiceMoney(calc.amountReceived)}` : `ยอดคงเหลือชำระสุทธิ: ฿${formatInvoiceMoney(calc.balance)}`} บาท (${thaiBaht})
สถานะ: ${data.paymentStatus === 'Paid' ? 'ชำระเรียบร้อยแล้ว ✅' : 'รอชำระเงิน ⏳'}
${!isReceipt ? `
🏦 ช่องทางการชำระเงิน (โอนเข้าบัญชีบริษัท):
ธนาคาร: ${billingSettings.bankName}
เลขที่บัญชี: ${billingSettings.bankAccountNo || 'กรุณาติดต่อสอบถามฝ่ายการเงิน'}
ชื่อบัญชี: ${billingSettings.bankAccountName}${billingSettings.bankBranch ? ` (${billingSettings.bankBranch})` : ''}
* เมื่อโอนชำระแล้ว กรุณาส่งสลิปหลักฐานยืนยันทางช่องทางนี้
` : ''}━━━━━━━━━━━━━━━━━━
${billingSettings.companyName}
    `.trim();

    navigator.clipboard.writeText(text);
    appAlert('📋 คัดลอกข้อความสรุปใบเสร็จ/ใบแจ้งหนี้แล้ว พร้อมวางส่งใน LINE!');
  };

  return (
    <SalesOverlay printable className="fixed inset-0 z-[350] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto animate-fade-in">
      {/* Print styles (fallback for direct Ctrl+P: remove browser header/footer & fit 1 A4 page) */}
      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          body * {
            visibility: hidden;
          }
          #rental-printable-doc, #rental-printable-doc * {
            visibility: visible;
          }
          #rental-printable-doc {
            position: fixed;
            left: 0;
            top: 0;
            width: 210mm;
            margin: 0;
            padding: 10mm 12mm;
            box-shadow: none !important;
            border: none !important;
            overflow: visible !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}} />

      <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[95vh]">
        
        {/* Top Control Bar (Hidden on print) */}
        <div className="no-print bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-950 text-white px-5 py-3.5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-blue-500/20 text-cyan-300 rounded-xl border border-cyan-400/30">
              <Receipt size={18} />
            </div>
            <div>
              <h3 className="font-black text-sm text-white flex items-center gap-1.5">
                {isReceipt ? 'ใบเสร็จรับเงินค่าเช่า (Official Receipt)' : 'ใบแจ้งหนี้ค่าเช่า (Rental Invoice)'}
              </h3>
              <p className="text-[10px] text-blue-200/80">
                เลขที่: <b className="font-mono text-white">{data.receiptNo}</b> • แปลง {data.plotName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={handleOpenTenantBillingEditor}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                    isEditingTenantBilling
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-white/10 hover:bg-white/20 text-emerald-200'
                  }`}
                  title="ตั้งค่าที่อยู่ผู้เช่า เลขผู้เสียภาษี บ้านเลขที่ หัก ณ ที่จ่าย 5% และค่าน้ำ/ไฟ"
                >
                  <FileText size={13} /> ข้อมูลผู้เช่า / ภาษี 5%
                </button>
                <button
                  type="button"
                  onClick={handleOpenHeaderEditor}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                    isEditingHeader
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-white/10 hover:bg-white/20 text-amber-200'
                  }`}
                  title="แก้ไขชื่อบริษัท ที่อยู่ และเลขผู้เสียภาษีบนหัวเอกสาร (ใช้ร่วมกันทุกโครงการ)"
                >
                  <Settings size={13} /> หัวเอกสาร
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleCopySummary}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-cyan-200 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
              title="คัดลอกข้อความส่งทาง LINE"
            >
              <Share2 size={13} /> แชร์ LINE
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1 shadow-sm transition-colors cursor-pointer"
            >
              <Printer size={13} /> พิมพ์ / PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-white/70 hover:text-white transition-colors cursor-pointer p-1"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div className="p-6 sm:p-8 overflow-y-auto flex-1 bg-slate-50/50 space-y-4">
          {saveFeedback && (
            <div
              className={`no-print px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                saveFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              <span>{saveFeedback.text}</span>
              <button
                type="button"
                onClick={() => setSaveFeedback(null)}
                className="text-current/70 hover:text-current cursor-pointer"
                aria-label="ปิดการแจ้งเตือน"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {canEdit && isEditingTenantBilling && (
            <div className="no-print bg-white p-4 rounded-2xl border border-emerald-200 shadow-sm space-y-3.5 animate-in fade-in">
              <div className="flex items-center justify-between">
                <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <FileText size={15} className="text-emerald-700" />
                  <span>ตั้งค่าข้อมูลผู้เช่า (นิติบุคคล / ภาษีหัก ณ ที่จ่าย 5%) &amp; ค่าใช้จ่ายเพิ่มเติม</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditingTenantBilling(false)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="ปิดฟอร์มตั้งค่าผู้เช่าและภาษี"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 text-xs">
                <div className="sm:col-span-6">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    ชื่อสำหรับออกเอกสาร / ชื่อบริษัท (เว้นว่างจะใช้ชื่อผู้เช่าเดิม: {data.tenantName})
                  </label>
                  <input
                    type="text"
                    value={draftContractProfile.billingTenantName}
                    placeholder="เช่น บริษัท อาร์ติแฟค ดีไซน์ กรุ๊ป(เซรามิกส์) จำกัด"
                    onChange={(e) =>
                      setDraftContractProfile({ ...draftContractProfile, billingTenantName: e.target.value })
                    }
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-bold text-slate-800"
                  />
                </div>
                <div className="sm:col-span-6">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    ที่อยู่ผู้เช่า / บริษัท (Address)
                  </label>
                  <textarea
                    rows={2}
                    value={draftContractProfile.tenantAddress}
                    placeholder="เช่น 2044/28-33 ชั้นที่ 2 ถนนเพชรบุรีตัดใหม่ แขวงบางกะปิ เขตห้วยขวาง กรุงเทพมหานคร 10310"
                    onChange={(e) =>
                      setDraftContractProfile({ ...draftContractProfile, tenantAddress: e.target.value })
                    }
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-medium text-slate-800"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    เลขประจำตัวผู้เสียภาษีผู้เช่า (Tax ID)
                  </label>
                  <input
                    type="text"
                    value={draftContractProfile.tenantTaxId}
                    placeholder="เช่น 0 1055 65007 06 1"
                    onChange={(e) =>
                      setDraftContractProfile({ ...draftContractProfile, tenantTaxId: e.target.value })
                    }
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-mono font-bold text-slate-800"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    บ้านเลขที่ (House No.)
                  </label>
                  <input
                    type="text"
                    value={draftContractProfile.houseNumber}
                    placeholder="เช่น 212/35 หรือ 162/6"
                    onChange={(e) =>
                      setDraftContractProfile({ ...draftContractProfile, houseNumber: e.target.value })
                    }
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-mono font-bold text-slate-800"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    ภาษีหัก ณ ที่จ่าย 5% (Withholding Tax)
                  </label>
                  <select
                    aria-label="ภาษีหัก ณ ที่จ่าย 5%"
                    value={draftContractProfile.withholdingTaxMode}
                    onChange={(e) =>
                      setDraftContractProfile({
                        ...draftContractProfile,
                        withholdingTaxMode: e.target.value as RentalWithholdingTaxMode,
                      })
                    }
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-bold text-slate-800 bg-white"
                  >
                    <option value="none">ไม่หัก ณ ที่จ่าย (บุคคลธรรมดา)</option>
                    <option value="gross_up_5">หัก ณ ที่จ่าย 5% — แบบ Gross-up (รับสุทธิเต็มตามค่าเช่าสัญญา)</option>
                    <option value="deduct_5">หัก ณ ที่จ่าย 5% — หัก 5% จากยอดค่าเช่าตรง</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    หมายเหตุ (Remarks)
                  </label>
                  <input
                    type="text"
                    value={draftContractProfile.invoiceRemarks}
                    placeholder="หมายเหตุท้ายเอกสาร..."
                    onChange={(e) =>
                      setDraftContractProfile({ ...draftContractProfile, invoiceRemarks: e.target.value })
                    }
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-medium text-slate-800"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-black text-slate-700">
                  รายการเพิ่มเติมของรอบนี้ (ทศนิยม 2 ตำแหน่ง)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">ค่าน้ำ / Water</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={waterFeeInput}
                      onChange={(e) => setWaterFeeInput(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-mono font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">ค่าไฟ / Electricity</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={electricityFeeInput}
                      onChange={(e) => setElectricityFeeInput(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-mono font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">ค่าใช้จ่ายอื่น / Other</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={otherFeeInput}
                      onChange={(e) => setOtherFeeInput(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-mono font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">ยอดค้างเดิม / Previous</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={previousBalanceInput}
                      onChange={(e) => setPreviousBalanceInput(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-mono font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">ส่วนลด / Discount (-)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={discountInput}
                      onChange={(e) => setDiscountInput(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-mono font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">รับชำระแล้ว / Received</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={amountReceivedInput}
                      onChange={(e) => setAmountReceivedInput(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-mono font-bold text-slate-800"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsEditingTenantBilling(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold cursor-pointer"
                >
                  ปิด
                </button>
                <button
                  type="button"
                  disabled={savingContractProfile}
                  onClick={handleSaveContractProfile}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Check size={13} />
                  <span>{savingContractProfile ? 'กำลังบันทึก...' : 'บันทึกข้อมูลผู้เช่า & ภาษี'}</span>
                </button>
              </div>
            </div>
          )}

          {canEdit && isEditingHeader && (
            <div className="no-print bg-white p-4 rounded-2xl border border-amber-200 shadow-sm space-y-3 animate-in fade-in">
              <div className="flex items-center justify-between">
                <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <Building2 size={15} className="text-blue-700" />
                  <span>ตั้งค่าหัวเอกสารบริษัท (ใช้ร่วมกันทุกโครงการและซิงค์ทุกเครื่อง)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditingHeader(false)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="ปิดฟอร์มตั้งค่าหัวเอกสาร"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 text-xs">
                <div className="sm:col-span-1">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">ตัวย่อโลโก้</label>
                  <input
                    type="text"
                    maxLength={6}
                    value={draftSettings.logoText}
                    placeholder="AL"
                    onChange={(e) => setDraftSettings({ ...draftSettings, logoText: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-black text-slate-800 uppercase text-center"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">ชื่อบริษัท</label>
                  <input
                    type="text"
                    value={draftSettings.companyName}
                    placeholder="เช่น บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด"
                    onChange={(e) => setDraftSettings({ ...draftSettings, companyName: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-bold text-slate-800"
                  />
                </div>
                <div className="sm:col-span-6">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">ที่อยู่สำนักงาน</label>
                  <input
                    type="text"
                    value={draftSettings.companyAddress}
                    placeholder="เช่น 51 หมู่ที่ 1 ตำบลสันทรายหลวง อำเภอสันทราย จังหวัดเชียงใหม่ 50210"
                    onChange={(e) => setDraftSettings({ ...draftSettings, companyAddress: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-medium text-slate-800"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">เลขประจำตัวผู้เสียภาษี</label>
                  <input
                    type="text"
                    value={draftSettings.taxId}
                    placeholder="เช่น 0505560008767"
                    onChange={(e) => setDraftSettings({ ...draftSettings, taxId: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-mono font-bold text-slate-800"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">เบอร์ติดต่อท้ายเอกสาร (เว้นว่างได้หากไม่แสดง)</label>
                  <input
                    type="text"
                    value={draftSettings.contactPhone}
                    placeholder="เว้นว่างไว้หากยังไม่ต้องการแสดง"
                    onChange={(e) => setDraftSettings({ ...draftSettings, contactPhone: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-medium text-slate-800"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    ชื่อผู้จัดทำ / ผู้รับเงิน (ใต้เส้นเซ็น • เว้นว่างเพื่อเซ็นเขียนเอง)
                  </label>
                  <input
                    type="text"
                    value={draftSettings.preparedByName}
                    placeholder="เช่น นางสาวสมใจ ใจดี หรือ ฝ่ายการเงิน"
                    onChange={(e) => setDraftSettings({ ...draftSettings, preparedByName: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-bold text-slate-800"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    ลายเซ็นต์ผู้จัดทำ / ผู้รับเงิน (รองรับ PNG โปร่งใส / JPG)
                  </label>
                  <input
                    ref={signatureFileInputRef}
                    type="file"
                    accept="image/*"
                    aria-label="อัปโหลดรูปลายเซ็นต์ผู้จัดทำ"
                    disabled={savingSettings || uploadingSignature}
                    onChange={handleSignatureFileUpload}
                    className="hidden"
                  />
                  {draftSettings.preparedBySignatureUrl ? (
                    <div className="flex items-center gap-2 p-1.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <img
                        src={draftSettings.preparedBySignatureUrl}
                        alt="ตัวอย่างลายเซ็นต์ผู้จัดทำ"
                        className="h-9 max-w-[110px] object-contain bg-white border border-slate-200 rounded px-1"
                      />
                      <div className="flex items-center gap-1 ml-auto">
                        <button
                          type="button"
                          disabled={savingSettings || uploadingSignature}
                          onClick={() => signatureFileInputRef.current?.click()}
                          className="px-2 py-1 rounded bg-white hover:bg-indigo-50 border border-slate-200 text-indigo-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Upload size={11} /> เปลี่ยน
                        </button>
                        <button
                          type="button"
                          disabled={savingSettings || uploadingSignature}
                          onClick={() => setDraftSettings({ ...draftSettings, preparedBySignatureUrl: '' })}
                          className="px-2 py-1 rounded bg-white hover:bg-rose-50 border border-slate-200 text-rose-600 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title="ลบลายเซ็นต์"
                        >
                          <Trash2 size={11} /> ลบ
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={savingSettings || uploadingSignature}
                      onClick={() => signatureFileInputRef.current?.click()}
                      className="w-full py-1.5 px-2.5 border border-dashed border-indigo-300 hover:border-indigo-500 bg-indigo-50/40 hover:bg-indigo-50 rounded-lg text-indigo-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {uploadingSignature ? (
                        <>
                          <Loader2 size={13} className="animate-spin" /> กำลังอัปโหลดลายเซ็นต์...
                        </>
                      ) : (
                        <>
                          <PenTool size={13} /> อัปโหลดรูปลายเซ็นต์
                        </>
                      )}
                    </button>
                  )}
                  {signatureUploadError && (
                    <div role="alert" className="mt-1 text-[10px] font-bold text-rose-600">
                      {signatureUploadError}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsEditingHeader(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={savingSettings || uploadingSignature}
                  onClick={() => handleSaveSettings('header')}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Check size={13} />
                  <span>{uploadingSignature ? 'กำลังอัปโหลด...' : savingSettings ? 'กำลังบันทึก...' : 'บันทึกหัวเอกสาร'}</span>
                </button>
              </div>
            </div>
          )}

          <div 
            id="rental-printable-doc"
            ref={printRef}
            className="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6 text-slate-800 text-xs relative overflow-hidden"
          >
            {/* Watermark badge for Paid / Invoice */}
            <div className="absolute right-6 top-6 opacity-15 pointer-events-none select-none">
              {isReceipt ? (
                <div className="border-4 border-emerald-600 text-emerald-600 font-black text-3xl px-4 py-1.5 rounded-2xl uppercase rotate-[-12deg]">
                  PAID / ชำระแล้ว
                </div>
              ) : (
                <div className="border-4 border-blue-600 text-blue-600 font-black text-3xl px-4 py-1.5 rounded-2xl uppercase rotate-[-12deg]">
                  INVOICE / เรียกเก็บ
                </div>
              )}
            </div>

            {/* Header: Company & Document Info */}
            <div className="flex flex-col sm:flex-row justify-between items-start gap-4 pb-5 border-b-2 border-slate-900">
              <div className="space-y-1.5 max-w-md">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-blue-900 text-white flex items-center justify-center font-black text-sm shrink-0">
                    {billingSettings.logoText || 'AL'}
                  </div>
                  <div className="space-y-0.5">
                    <h2 className="font-black text-base text-slate-900 leading-tight">
                      {billingSettings.companyName}
                    </h2>
                    {billingSettings.companyAddress && (
                      <p className="text-[10px] text-slate-600 leading-snug">
                        {billingSettings.companyAddress}
                      </p>
                    )}
                    {billingSettings.taxId && (
                      <p className="text-[10px] text-slate-600 leading-snug">
                        เลขประจำตัวผู้เสียภาษี:{' '}
                        <span className="font-mono font-semibold text-slate-700">{billingSettings.taxId}</span>
                      </p>
                    )}
                    {billingSettings.contactPhone && (
                      <p className="text-[10px] text-slate-600 leading-snug">
                        โทรศัพท์ / Phone:{' '}
                        <span className="font-mono font-semibold text-slate-700">{billingSettings.contactPhone}</span>
                      </p>
                    )}
                  </div>
                </div>
                <p className="text-[10px] text-slate-500">
                  โครงการ: <b>{data.projectName}</b> | สำนักงานขาย & บริหารงานเช่า
                </p>
              </div>

              <div className="sm:text-right space-y-0.5">
                <div className="font-black text-lg text-blue-900 uppercase">
                  {isReceipt ? 'ใบเสร็จรับเงิน (RECEIPT)' : 'ใบแจ้งหนี้ (INVOICE)'}
                </div>
                <div className="font-mono text-xs text-slate-700">
                  เลขที่ / No: <b>{data.receiptNo}</b>
                </div>
                <div className="text-[11px] text-slate-500">
                  วันที่ออกเอกสาร: <b>{data.issueDate}</b>
                </div>
                {data.dueDate && (
                  <div className="text-[11px] text-rose-600 font-bold">
                    กำหนดชำระ / Due: <b>{data.dueDate}</b>
                  </div>
                )}
              </div>
            </div>

            {/* Bill To & Property Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-slate-50/80 rounded-2xl border border-slate-200">
              <div className="space-y-1">
                <div className="text-[10px] uppercase font-bold text-slate-400">ข้อมูลผู้เช่า / Tenant:</div>
                <div className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                  <User size={14} className="text-blue-600 shrink-0" /> <span>{effectiveTenantName}</span>
                </div>
                {activeProfile.tenantAddress && (
                  <div className="text-slate-600 text-[11px] leading-snug">
                    ที่อยู่ / Address: <span className="font-medium text-slate-700">{activeProfile.tenantAddress}</span>
                  </div>
                )}
                {activeProfile.tenantTaxId && (
                  <div className="text-slate-600 text-[11px]">
                    เลขผู้เสียภาษี / Tax ID: <span className="font-mono font-bold text-slate-800">{activeProfile.tenantTaxId}</span>
                  </div>
                )}
                <div className="text-slate-600 text-[11px]">
                  เบอร์โทรศัพท์: <span className="font-mono font-semibold">{data.tenantPhone || 'ไม่มีข้อมูล'}</span>
                </div>
              </div>

              <div className="space-y-1 sm:text-right">
                <div className="text-[10px] uppercase font-bold text-slate-400">รายละเอียดแปลง / Property:</div>
                <div className="font-bold text-slate-900 text-sm flex items-center sm:justify-end gap-1.5">
                  <Home size={14} className="text-emerald-600 shrink-0" />
                  <span>
                    {activeProfile.houseNumber
                      ? `บ้านเลขที่ ${activeProfile.houseNumber} (แปลง ${data.plotName})`
                      : `แปลง ${data.plotName} (${data.projectName})`}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">
                  โครงการ / Project: <b className="text-slate-800">{data.projectName}</b>
                </div>
                <div className="text-[11px] text-slate-600">
                  รอบค่าเช่า / Period: <b className="text-slate-800">{data.periodLabel}</b>
                </div>
                <div className="text-[11px] text-slate-600">
                  โปรแกรม: <b className="text-indigo-900">{data.programName} ({data.programCode})</b>
                </div>
              </div>
            </div>

            {/* Itemized Table */}
            <div className="border border-slate-200 rounded-2xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-900 text-white font-bold text-[11px]">
                  <tr>
                    <th className="p-3 w-12 text-center">ลำดับ</th>
                    <th className="p-3">รายการ (Description)</th>
                    <th className="p-3 text-right">งวดที่ / รอบ</th>
                    <th className="p-3 text-right w-36">จำนวนเงิน (บาท)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="p-2.5 text-center text-slate-400 font-mono">1</td>
                    <td className="p-2.5">
                      <div className="font-bold text-slate-800">ค่าเช่า / Rent</div>
                      <div className="text-[10px] text-slate-500">
                        {data.periodLabel} ({activeProfile.houseNumber ? `บ้านเลขที่ ${activeProfile.houseNumber}` : `แปลง ${data.plotName}`})
                        {activeProfile.withholdingTaxMode === 'gross_up_5' && ' • รวมภาษีหัก ณ ที่จ่าย 5%'}
                      </div>
                    </td>
                    <td className="p-2.5 text-right font-medium text-slate-600">{data.periodLabel}</td>
                    <td className="p-2.5 text-right font-mono font-bold text-slate-900">
                      ฿{formatInvoiceMoney(calc.rentDisplay)}
                    </td>
                  </tr>

                  <tr>
                    <td className="p-2.5 text-center text-slate-400 font-mono">2</td>
                    <td className="p-2.5 font-medium text-slate-700">ค่าน้ำ / Water</td>
                    <td className="p-2.5 text-right text-slate-400">-</td>
                    <td className="p-2.5 text-right font-mono font-semibold text-slate-700">
                      {formatInvoiceMoney(calc.waterFee)}
                    </td>
                  </tr>

                  <tr>
                    <td className="p-2.5 text-center text-slate-400 font-mono">3</td>
                    <td className="p-2.5 font-medium text-slate-700">ค่าไฟ / Electricity</td>
                    <td className="p-2.5 text-right text-slate-400">-</td>
                    <td className="p-2.5 text-right font-mono font-semibold text-slate-700">
                      {formatInvoiceMoney(calc.electricityFee)}
                    </td>
                  </tr>

                  <tr>
                    <td className="p-2.5 text-center text-slate-400 font-mono">4</td>
                    <td className="p-2.5 font-medium text-slate-700">ค่าใช้จ่ายอื่น / Other</td>
                    <td className="p-2.5 text-right text-slate-400">-</td>
                    <td className="p-2.5 text-right font-mono font-semibold text-slate-700">
                      {formatInvoiceMoney(calc.otherFee)}
                    </td>
                  </tr>

                  <tr>
                    <td className="p-2.5 text-center text-slate-400 font-mono">5</td>
                    <td className="p-2.5 font-medium text-slate-700">ยอดค้างเดิม / Previous balance</td>
                    <td className="p-2.5 text-right text-slate-400">-</td>
                    <td className="p-2.5 text-right font-mono font-semibold text-slate-700">
                      {formatInvoiceMoney(calc.previousBalance)}
                    </td>
                  </tr>

                  <tr>
                    <td className="p-2.5 text-center text-slate-400 font-mono">6</td>
                    <td className="p-2.5 font-medium text-slate-700">ส่วนลด / Discount (-)</td>
                    <td className="p-2.5 text-right text-slate-400">-</td>
                    <td className="p-2.5 text-right font-mono font-semibold text-rose-600">
                      {calc.discountAmount > 0 ? `-${formatInvoiceMoney(calc.discountAmount)}` : formatInvoiceMoney(0)}
                    </td>
                  </tr>

                  {data.savingsAmount ? (
                    <tr className="bg-amber-50/50">
                      <td className="p-2.5 text-center text-amber-500 font-mono">★</td>
                      <td className="p-2.5">
                        <div className="font-bold text-amber-900 flex items-center gap-1">
                          <Sparkles size={13} className="text-amber-600" /> เงินสะสมซื้อบ้าน (Program B Rent-to-Own)
                        </div>
                        <div className="text-[10px] text-amber-700">สะสมหักลดราคาบ้านเมื่อเปลี่ยนเป็นซื้อ</div>
                      </td>
                      <td className="p-2.5 text-right font-medium text-amber-800">{data.periodLabel}</td>
                      <td className="p-2.5 text-right font-mono font-bold text-amber-900">
                        (฿{formatInvoiceMoney(data.savingsAmount)})
                      </td>
                    </tr>
                  ) : null}

                  {data.securityDeposit ? (
                    <tr>
                      <td className="p-2.5 text-center text-slate-400 font-mono">7</td>
                      <td className="p-2.5">
                        <div className="font-bold text-slate-800">เงินประกันความเสียหาย (Security Deposit)</div>
                        <div className="text-[10px] text-slate-500">เงินประกันคืนเมื่อสิ้นสุดสัญญาเช่า</div>
                      </td>
                      <td className="p-2.5 text-right font-medium text-slate-600">แรกเข้า</td>
                      <td className="p-2.5 text-right font-mono font-bold text-slate-900">
                        ฿{formatInvoiceMoney(data.securityDeposit)}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
                <tfoot className="bg-slate-50/80 font-bold border-t-2 border-slate-200">
                  <tr>
                    <td colSpan={3} className="p-2.5 text-right text-slate-700">
                      ยอดรวม / Total due:
                    </td>
                    <td className="p-2.5 text-right font-mono text-xs sm:text-sm text-slate-900 font-black">
                      ฿{formatInvoiceMoney(calc.totalDue)}
                    </td>
                  </tr>
                  {calc.withholdingTaxAmount > 0 && (
                    <tr className="bg-amber-50/70 text-amber-950">
                      <td colSpan={3} className="p-2.5 text-right text-xs">
                        5% Withholding Tax / ภาษีหัก ณ ที่จ่าย 5%:
                      </td>
                      <td className="p-2.5 text-right font-mono text-xs sm:text-sm font-black text-amber-800">
                        ฿{formatInvoiceMoney(calc.withholdingTaxAmount)}
                      </td>
                    </tr>
                  )}
                  <tr className={isReceipt ? 'bg-emerald-50 text-emerald-900' : 'bg-white text-slate-600'}>
                    <td colSpan={3} className="p-2.5 text-right text-xs">
                      รับชำระแล้ว / Amount received:
                    </td>
                    <td className={`p-2.5 text-right font-mono text-xs sm:text-sm font-black ${isReceipt ? 'text-emerald-700' : 'text-slate-700'}`}>
                      ฿{formatInvoiceMoney(calc.amountReceived)}
                    </td>
                  </tr>
                  <tr className="bg-blue-50/80 border-t border-blue-200">
                    <td colSpan={3} className="p-3 text-right text-blue-950 font-black">
                      คงเหลือ / Balance:
                    </td>
                    <td className="p-3 text-right font-mono text-sm sm:text-base text-blue-900 font-black">
                      ฿{formatInvoiceMoney(calc.balance)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Thai Baht in Words */}
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
              <span className="text-slate-500 text-[11px]">จำนวนเงินตัวอักษร:</span>
              <span className="font-bold text-slate-900 text-xs">({thaiBaht})</span>
            </div>

            {/* Payment Company Bank Account (If Invoice or Unpaid) */}
            {!isReceipt && (
              <div className="p-4 bg-gradient-to-r from-blue-50 via-indigo-50/60 to-slate-50 rounded-2xl border border-blue-200/90 shadow-2xs space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-blue-900 flex items-center gap-2 text-xs">
                    <Building2 size={16} className="text-blue-700" />
                    <span>ช่องทางการชำระเงิน (โอนเข้าบัญชีบริษัท)</span>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleOpenBankEditor}
                      className="no-print text-[10px] font-bold text-blue-700 hover:text-blue-900 bg-white hover:bg-blue-100 border border-blue-200 px-2 py-0.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                      title="แก้ไขข้อมูลบัญชีธนาคารของบริษัท"
                    >
                      <Settings size={11} />
                      <span>{isEditingBank ? 'ปิดฟอร์ม' : 'แก้ไขเลขบัญชี'}</span>
                    </button>
                  )}
                </div>

                {/* Edit Form (Inline toggle, hidden on print) */}
                {canEdit && isEditingBank && (
                  <div className="no-print p-3 bg-white rounded-xl border border-blue-200 space-y-2.5 animate-in fade-in">
                    <div className="text-[11px] font-black text-slate-800">
                      ⚙️ กำหนดข้อมูลบัญชีธนาคารของบริษัท (ใช้ร่วมกันทุกโครงการและทุกเครื่อง)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">ธนาคาร</label>
                        <select
                          value={draftSettings.bankName}
                          onChange={(e) => setDraftSettings({ ...draftSettings, bankName: e.target.value })}
                          className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-bold text-slate-800 bg-white"
                        >
                          <option value="ธนาคารกสิกรไทย (KBANK)">ธนาคารกสิกรไทย (KBANK)</option>
                          <option value="ธนาคารไทยพาณิชย์ (SCB)">ธนาคารไทยพาณิชย์ (SCB)</option>
                          <option value="ธนาคารกรุงเทพ (BBL)">ธนาคารกรุงเทพ (BBL)</option>
                          <option value="ธนาคารกรุงไทย (KTB)">ธนาคารกรุงไทย (KTB)</option>
                          <option value="ธนาคารกรุงศรีอยุธยา (BAY)">ธนาคารกรุงศรีอยุธยา (BAY)</option>
                          <option value="ธนาคารทหารไทยธนชาต (TTB)">ธนาคารทหารไทยธนชาต (TTB)</option>
                          <option value="ธนาคารออมสิน (GSB)">ธนาคารออมสิน (GSB)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">เลขที่บัญชี</label>
                        <input
                          type="text"
                          value={draftSettings.bankAccountNo}
                          placeholder="เช่น 123-4-56789-0"
                          onChange={(e) => setDraftSettings({ ...draftSettings, bankAccountNo: e.target.value })}
                          className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-bold text-slate-800 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">ชื่อบัญชี</label>
                        <input
                          type="text"
                          value={draftSettings.bankAccountName}
                          placeholder="เช่น บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด"
                          onChange={(e) => setDraftSettings({ ...draftSettings, bankAccountName: e.target.value })}
                          className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-bold text-slate-800"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">สาขา (ถ้ามี)</label>
                        <input
                          type="text"
                          value={draftSettings.bankBranch || ''}
                          placeholder="เช่น สันทราย เชียงใหม่"
                          onChange={(e) => setDraftSettings({ ...draftSettings, bankBranch: e.target.value })}
                          className="w-full border border-slate-300 rounded-lg p-1.5 text-xs font-bold text-slate-800"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setIsEditingBank(false)}
                        className="px-3 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-[11px] font-bold cursor-pointer"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="button"
                        disabled={savingSettings}
                        onClick={() => handleSaveSettings('bank')}
                        className="px-3 py-1 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Check size={12} />
                        <span>{savingSettings ? 'กำลังบันทึก...' : 'บันทึกเลขบัญชี'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Display Bank Card */}
                <div className="bg-white p-3.5 rounded-xl border border-blue-100 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-sm shrink-0 shadow-xs">
                      🏦
                    </div>
                    <div>
                      <div className="font-extrabold text-xs text-slate-800">{billingSettings.bankName}</div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="font-mono font-black text-sm text-blue-700 tracking-wider">
                          {billingSettings.bankAccountNo || 'ยังไม่ได้ระบุเลขที่บัญชี (กดปุ่มแก้ไขเลขบัญชี)'}
                        </span>
                        {billingSettings.bankAccountNo && (
                          <button
                            type="button"
                            onClick={handleCopyAccountNo}
                            className="no-print px-2 py-0.5 text-[10px] font-bold rounded bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 transition-colors flex items-center gap-1 cursor-pointer"
                            title="คัดลอกเลขบัญชี"
                          >
                            {copiedAccount ? <CheckCircle2 size={11} className="text-emerald-600" /> : <Copy size={11} />}
                            <span>{copiedAccount ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
                          </button>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 font-medium">
                        ชื่อบัญชี: <b className="text-slate-700">{billingSettings.bankAccountName}</b>
                        {billingSettings.bankBranch
                          ? ` · ${billingSettings.bankBranch.startsWith('สาขา') ? billingSettings.bankBranch : `สาขา ${billingSettings.bankBranch}`}`
                          : ''}
                      </div>
                    </div>
                  </div>

                  <div className="text-left sm:text-right border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100">
                    <span className="text-[10px] text-slate-400 block font-bold uppercase tracking-wider">ยอดชำระตามใบแจ้งหนี้</span>
                    <span className="font-black text-base text-blue-800 font-mono">
                      ฿{formatInvoiceMoney(calc.balance)}
                    </span>
                    <span className="text-[9px] text-slate-400 block mt-0.5 font-medium">* กรุณาส่งสลิปยืนยันหลังโอน</span>
                  </div>
                </div>
              </div>
            )}

            {/* Remarks / หมายเหตุ */}
            <div className="px-3.5 py-2.5 bg-slate-50/70 rounded-xl border border-slate-200/80 text-[11px]">
              <span className="font-bold text-slate-600">Remarks / หมายเหตุ:</span>{' '}
              <span className="text-slate-700">{activeProfile.invoiceRemarks || '-'}</span>
            </div>

            {/* Signatures */}
            <div className="grid grid-cols-2 gap-8 pt-6 border-t border-slate-200 text-center">
              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-500">ผู้จัดทำ / Prepared by · ผู้รับเงิน</div>
                <div className="h-14 flex items-end justify-center pb-1">
                  {activeBillingSettings.preparedBySignatureUrl && (
                    <img
                      src={activeBillingSettings.preparedBySignatureUrl}
                      alt="ลายเซ็นต์ผู้จัดทำ"
                      className="max-h-14 max-w-[180px] object-contain mx-auto"
                    />
                  )}
                </div>
                <div className="border-b border-slate-300 w-3/4 mx-auto"></div>
                <div className="text-[11px] font-bold text-slate-800 pt-1">
                  {activeBillingSettings.preparedByName
                    ? `(${activeBillingSettings.preparedByName})`
                    : '( ........................................ )'}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-500">ผู้รับเงิน / Received by · ผู้เช่า</div>
                <div className="h-14 flex items-end justify-center pb-1"></div>
                <div className="border-b border-slate-300 w-3/4 mx-auto"></div>
                <div className="text-[11px] font-bold text-slate-800 pt-1">({effectiveTenantName})</div>
              </div>
            </div>

            {/* Footer Notice */}
            <div className="text-[10px] text-slate-400 text-center pt-2">
              เอกสารนี้ออกโดย {billingSettings.companyName}
              {billingSettings.contactPhone ? ` • ติดต่อฝ่ายบริหารโครงการโทร ${billingSettings.contactPhone}` : ''}
            </div>

          </div>
        </div>

      </div>
    </SalesOverlay>
  );
}
