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
  Check
} from 'lucide-react';
import { RentalReceiptData, RENTAL_PROGRAM_DETAILS } from '@/types/sales';
import { formatThaiBahtText } from '@/lib/rentalHelper';
import {
  DEFAULT_RENTAL_BILLING_SETTINGS,
  type RentalBillingSettings,
  canEditRentalBillingSettings,
  loadRentalBillingSettings,
  readCachedRentalBillingSettings,
  saveRentalBillingSettings,
} from '@/lib/sales/rentalBillingSettings';
import SalesOverlay from './SalesOverlay';
import { appAlert } from '@/lib/ui/appDialog';

interface RentalReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: RentalReceiptData | null;
  userRole?: string | null;
  actorName?: string | null;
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
}: RentalReceiptModalProps) {
  const printRef = useRef<HTMLDivElement>(null);

  const canEdit = userRole === undefined ? true : canEditRentalBillingSettings(userRole);

  const [billingSettings, setBillingSettings] = useState<RentalBillingSettings>(() => {
    const cached = readCachedRentalBillingSettings();
    return mergeSettingsWithReceiptData(cached.settings, data, false, cached.hasLocalOverride);
  });
  const [draftSettings, setDraftSettings] = useState<RentalBillingSettings>(billingSettings);
  const [isEditingHeader, setIsEditingHeader] = useState(false);
  const [isEditingBank, setIsEditingBank] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);
  const [copiedAccount, setCopiedAccount] = useState(false);

  const isEditingRef = useRef(false);

  useEffect(() => {
    isEditingRef.current = isEditingHeader || isEditingBank;
  }, [isEditingHeader, isEditingBank]);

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
    if (!isEditingHeader) {
      setDraftSettings(billingSettings);
    }
    setIsEditingHeader((prev) => !prev);
  };

  const handleOpenBankEditor = () => {
    setSaveFeedback(null);
    if (!isEditingBank) {
      setDraftSettings(billingSettings);
    }
    setIsEditingBank((prev) => !prev);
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
  const thaiBaht = formatThaiBahtText(data.paidAmount ?? data.totalAmount);

  const handlePrint = () => {
    window.print();
  };

  const handleCopySummary = () => {
    const text = `
📄 [${isReceipt ? 'ใบเสร็จรับเงินค่าเช่า' : 'ใบแจ้งหนี้ค่าเช่า'}] ${data.projectName}
🏢 ${billingSettings.companyName}
━━━━━━━━━━━━━━━━━━
เลขที่: ${data.receiptNo}
ผู้เช่า: ${data.tenantName} (${data.tenantPhone || '-'})
แปลง/บ้าน: แปลง ${data.plotName}
งวด: ${data.periodLabel}
ยอดเงิน: ฿${(data.paidAmount ?? data.totalAmount).toLocaleString()} บาท (${thaiBaht})
สถานะ: ${data.paymentStatus === 'Paid' ? 'ชำระเรียบร้อยแล้ว ✅' : 'รอชำระเงิน ⏳'}
${!isReceipt ? `
🏦 ช่องทางการชำระเงิน (โอนเข้าบัญชีบริษัท):
ธนาคาร: ${billingSettings.bankName}
เลขที่บัญชี: ${billingSettings.bankAccountNo || 'กรุณาติดต่อสอบถามฝ่ายการเงิน'}
ชื่อบัญชี: ${billingSettings.bankAccountName}${billingSettings.bankBranch ? ` (${billingSettings.bankBranch})` : ''}
* เมื่อโอนชำระแล้ว กรุณาส่งสลิปหลักฐานยืนยันทางช่องทางนี้
` : ''}
━━━━━━━━━━━━━━━━━━
${billingSettings.companyName}
    `.trim();

    navigator.clipboard.writeText(text);
    appAlert('📋 คัดลอกข้อความสรุปใบเสร็จ/ใบแจ้งหนี้แล้ว พร้อมวางส่งใน LINE!');
  };

  return (
    <SalesOverlay printable className="fixed inset-0 z-[350] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto animate-fade-in">
      {/* Print styles */}
      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          body * {
            visibility: hidden;
          }
          #rental-printable-doc, #rental-printable-doc * {
            visibility: visible;
          }
          #rental-printable-doc {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            margin: 0;
            padding: 20px;
            box-shadow: none !important;
            border: none !important;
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

          <div className="flex items-center gap-2">
            {canEdit && (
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
                  disabled={savingSettings}
                  onClick={() => handleSaveSettings('header')}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Check size={13} />
                  <span>{savingSettings ? 'กำลังบันทึก...' : 'บันทึกหัวเอกสาร'}</span>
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
                  <User size={14} className="text-blue-600" /> {data.tenantName}
                </div>
                <div className="text-slate-600 text-[11px]">
                  เบอร์โทรศัพท์: <span className="font-mono font-semibold">{data.tenantPhone || 'ไม่มีข้อมูล'}</span>
                </div>
              </div>

              <div className="space-y-1 sm:text-right">
                <div className="text-[10px] uppercase font-bold text-slate-400">รายละเอียดแปลง / Property:</div>
                <div className="font-bold text-slate-900 text-sm flex items-center sm:justify-end gap-1.5">
                  <Home size={14} className="text-emerald-600" /> แปลง {data.plotName} ({data.projectName})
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
                    <th className="p-3 text-right">งวดที่</th>
                    <th className="p-3 text-right w-32">จำนวนเงิน (บาท)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="p-3 text-center text-slate-400 font-mono">1</td>
                    <td className="p-3">
                      <div className="font-bold text-slate-800">ค่าเช่าบ้านพักอาศัยประจำงวด</div>
                      <div className="text-[10px] text-slate-500">{data.periodLabel} (แปลง {data.plotName})</div>
                    </td>
                    <td className="p-3 text-right font-medium text-slate-600">{data.periodLabel}</td>
                    <td className="p-3 text-right font-mono font-bold text-slate-900">
                      ฿{data.rentAmount.toLocaleString()}
                    </td>
                  </tr>

                  {data.savingsAmount ? (
                    <tr className="bg-amber-50/50">
                      <td className="p-3 text-center text-amber-500 font-mono">2</td>
                      <td className="p-3">
                        <div className="font-bold text-amber-900 flex items-center gap-1">
                          <Sparkles size={13} className="text-amber-600" /> เงินสะสมซื้อบ้าน (Program B Rent-to-Own)
                        </div>
                        <div className="text-[10px] text-amber-700">สะสมหักลดราคาบ้านเมื่อเปลี่ยนเป็นซื้อ</div>
                      </td>
                      <td className="p-3 text-right font-medium text-amber-800">{data.periodLabel}</td>
                      <td className="p-3 text-right font-mono font-bold text-amber-900">
                        (฿{data.savingsAmount.toLocaleString()})
                      </td>
                    </tr>
                  ) : null}

                  {data.securityDeposit ? (
                    <tr>
                      <td className="p-3 text-center text-slate-400 font-mono">3</td>
                      <td className="p-3">
                        <div className="font-bold text-slate-800">เงินประกันความเสียหาย (Security Deposit)</div>
                        <div className="text-[10px] text-slate-500">เงินประกันคืนเมื่อสิ้นสุดสัญญาเช่า</div>
                      </td>
                      <td className="p-3 text-right font-medium text-slate-600">แรกเข้า</td>
                      <td className="p-3 text-right font-mono font-bold text-slate-900">
                        ฿{data.securityDeposit.toLocaleString()}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
                <tfoot className="bg-slate-50/80 font-bold border-t-2 border-slate-200">
                  <tr>
                    <td colSpan={3} className="p-3 text-right text-slate-700">
                      ยอดรวมสุทธิ / Total Amount:
                    </td>
                    <td className="p-3 text-right font-mono text-sm text-blue-900 font-black">
                      ฿{data.totalAmount.toLocaleString()}
                    </td>
                  </tr>
                  {isReceipt && data.paidAmount !== undefined && (
                    <tr className="bg-emerald-50 text-emerald-900">
                      <td colSpan={3} className="p-2.5 text-right text-xs">
                        จำนวนเงินที่ชำระแล้ว / Paid Amount:
                      </td>
                      <td className="p-2.5 text-right font-mono text-sm font-black text-emerald-700">
                        ฿{data.paidAmount.toLocaleString()}
                      </td>
                    </tr>
                  )}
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
                      ฿{data.totalAmount.toLocaleString()}
                    </span>
                    <span className="text-[9px] text-slate-400 block mt-0.5 font-medium">* กรุณาส่งสลิปยืนยันหลังโอน</span>
                  </div>
                </div>
              </div>
            )}

            {/* Signatures */}
            <div className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200 text-center">
              <div className="space-y-12">
                <div className="text-[11px] text-slate-500">ผู้รับเงิน / ผู้มีอำนาจลงนาม</div>
                <div className="border-b border-slate-300 w-3/4 mx-auto"></div>
                <div className="text-[11px] font-bold text-slate-800">({data.agentName || 'ตัวแทนโครงการ'})</div>
              </div>

              <div className="space-y-12">
                <div className="text-[11px] text-slate-500">ผู้เช่า / ผู้ชำระเงิน</div>
                <div className="border-b border-slate-300 w-3/4 mx-auto"></div>
                <div className="text-[11px] font-bold text-slate-800">({data.tenantName})</div>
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
