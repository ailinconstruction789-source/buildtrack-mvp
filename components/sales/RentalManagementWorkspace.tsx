"use client";

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  Key, 
  Search, 
  Filter, 
  Plus, 
  Home, 
  Phone, 
  Calendar, 
  Clock, 
  CreditCard, 
  TrendingUp, 
  PiggyBank, 
  Building2, 
  CheckCircle2, 
  AlertTriangle, 
  RefreshCw, 
  FileText, 
  Share2, 
  Wrench, 
  Smartphone, 
  Trash2, 
  ChevronRight, 
  ExternalLink, 
  DollarSign, 
  ShieldCheck, 
  AlertCircle,
  LayoutGrid,
  List,
  Sparkles,
  ArrowRight,
  Receipt,
  BookmarkCheck,
  FileCheck,
  X,
  Info,
  User,
  Pencil,
  Save,
  Loader2
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { 
  RentalContract, 
  RentalProgramType, 
  RENTAL_PROGRAM_DETAILS, 
  Lead 
} from '@/types/sales';
import RentalContractModal from './RentalContractModal';
import RentalPaymentLedgerModal from './RentalPaymentLedgerModal';
import RentalActionModal from './RentalActionModal';
import RentalMaintenanceModal from './RentalMaintenanceModal';
import TenantPortalModal from './TenantPortalModal';
import AdminDeleteCustomerModal from './AdminDeleteCustomerModal';
import RentalReceiptModal from './RentalReceiptModal';
import {
  buildOverdueAmountMap,
  computeOverdueRentalPeriods,
  generateMonthlyPaymentSchedule,
  getBangkokTodayDateStr,
  parseRentalInceptionDetails,
  RentalInceptionDetails,
} from '@/lib/rentalHelper';
import {
  classifySalesDeal,
  RENTAL_SIGN_CONTRACT_BUTTON_LABEL,
  resolveCanonicalPlotId,
} from '@/lib/sales/dealClassification';
import CancelRentalBookingModal from './CancelRentalBookingModal';
import { canEditSalesRole } from '@/lib/sales/leadStage';
import { isAdminWriteRole } from '@/lib/sales/rentalTxClient';
import { broadcastSalesSync, subscribeToSalesSync } from '@/lib/sales/salesSyncBroadcast';
import { getDeviceSwrMemory, readDeviceSwrCache, writeDeviceSwrCache } from '@/lib/cache/deviceSwrCache';
import { appAlert } from '@/lib/ui/appDialog';
import CurrencyInput from '@/components/ui/CurrencyInput';
import {
  computeGrossUp5Pct,
  updateRentalInceptionFinancials,
  type RentalInceptionEditTarget,
} from '@/lib/sales/rentalContractEdit';

interface RentalWorkspaceCachePayload {
  contracts: RentalContract[];
  pendingContractsByLeadId: Record<string, RentalContract>;
  orphanPendingContracts: RentalContract[];
  bookedLeads: Lead[];
  overdueMap: Record<string, number>;
}

export interface RentalInceptionDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  details: RentalInceptionDetails | null;
  contract?: RentalInceptionEditTarget | null;
  canEdit?: boolean;
  onSaved?: (updatedDetails: RentalInceptionDetails) => void | Promise<void>;
}

export const RentalInceptionDetailModal = React.memo(function RentalInceptionDetailModal({
  isOpen,
  onClose,
  details,
  contract,
  canEdit = false,
  onSaved,
}: RentalInceptionDetailModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [tenantNameInput, setTenantNameInput] = useState('');
  const [monthlyRentInput, setMonthlyRentInput] = useState('');
  const [bookingAmountInput, setBookingAmountInput] = useState('');
  const [contractFeeInput, setContractFeeInput] = useState('');
  const [securityDepositInput, setSecurityDepositInput] = useState('');
  const [advanceRentInput, setAdvanceRentInput] = useState('');
  const [syncUnpaidPayments, setSyncUnpaidPayments] = useState(true);

  useEffect(() => {
    if (!isOpen || !details) return;
    setIsEditing(false);
    setSaving(false);
    setEditError('');
    setSaveNotice('');
    setTenantNameInput(details.tenantName || contract?.tenant_name || '');
    setMonthlyRentInput(String(details.monthlyRent ?? contract?.monthly_rent ?? 0));
    setBookingAmountInput(String(details.bookingAmount ?? contract?.booking_amount ?? 0));
    setContractFeeInput(String(details.contractFee ?? contract?.contract_fee ?? 0));
    setSecurityDepositInput(String(details.securityDeposit ?? contract?.security_deposit ?? 0));
    setAdvanceRentInput(String(details.advanceRent ?? contract?.advance_rent ?? 0));
    setSyncUnpaidPayments(true);
  }, [isOpen, details, contract]);

  if (!isOpen || !details) return null;

  const canModifyContract = Boolean(canEdit && contract);
  const hasRealContract = Boolean(contract?.id && !String(contract.id).startsWith('lead-booking-'));

  const handleStartEdit = () => {
    setEditError('');
    setSaveNotice('');
    setTenantNameInput(details.tenantName || contract?.tenant_name || '');
    setMonthlyRentInput(String(details.monthlyRent ?? contract?.monthly_rent ?? 0));
    setBookingAmountInput(String(details.bookingAmount ?? contract?.booking_amount ?? 0));
    setContractFeeInput(String(details.contractFee ?? contract?.contract_fee ?? 0));
    setSecurityDepositInput(String(details.securityDeposit ?? contract?.security_deposit ?? 0));
    setAdvanceRentInput(String(details.advanceRent ?? contract?.advance_rent ?? 0));
    setSyncUnpaidPayments(true);
    setIsEditing(true);
  };

  const handleApplyGrossUp5Pct = () => {
    const base = parseFloat(monthlyRentInput) || 0;
    if (base <= 0) return;
    const grossed = computeGrossUp5Pct(base);
    setMonthlyRentInput(String(grossed));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contract || saving) return;
    setEditError('');
    setSaveNotice('');
    setSaving(true);
    try {
      const result = await updateRentalInceptionFinancials(
        supabase,
        contract,
        {
          tenantName: tenantNameInput,
          monthlyRent: parseFloat(monthlyRentInput) || 0,
          bookingAmount: parseFloat(bookingAmountInput) || 0,
          contractFee: parseFloat(contractFeeInput) || 0,
          securityDeposit: parseFloat(securityDepositInput) || 0,
          advanceRent: parseFloat(advanceRentInput) || 0,
          syncUnpaidPayments,
        },
        details
      );

      if (!result.success || !result.updatedDetails) {
        setEditError(result.error || 'ไม่สามารถบันทึกการแก้ไขได้');
        return;
      }

      broadcastSalesSync({
        type: 'rental_contract_updated',
        projectName: contract.project_name,
        plotId: contract.plot_id,
        leadId: contract.lead_id,
      });
      if (onSaved) {
        await onSaved(result.updatedDetails);
      }
      setIsEditing(false);
      setSaveNotice(
        result.warnings && result.warnings.length > 0
          ? `บันทึกสัญญาเช่าแล้ว (แจ้งเตือน: ${result.warnings.join(', ')})`
          : 'บันทึกชื่อผู้เช่าและข้อมูลราคาเช่าเรียบร้อยแล้ว'
      );
    } finally {
      setSaving(false);
    }
  };

  const formatDateDisplay = (dateStr?: string | null): string => {
    if (!dateStr || dateStr === '-') return '-';
    try {
      const cleanDate = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
      const parts = cleanDate.split('-');
      if (parts.length === 3 && parts[0].length === 4) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
      return cleanDate;
    } catch {
      return dateStr;
    }
  };

  const programInfo = details.programType 
    ? (RENTAL_PROGRAM_DETAILS[details.programType] || RENTAL_PROGRAM_DETAILS.program_a)
    : RENTAL_PROGRAM_DETAILS.program_a;

  // Total cash collected at inception (live preview during edit)
  const bookingAmt = isEditing ? (parseFloat(bookingAmountInput) || 0) : (details.bookingAmount || 0);
  const contractFeeAmt = isEditing ? (parseFloat(contractFeeInput) || 0) : (details.contractFee || 0);
  const depositAmt = isEditing ? (parseFloat(securityDepositInput) || 0) : (details.securityDeposit || 0);
  const advanceRentAmt = isEditing ? (parseFloat(advanceRentInput) || 0) : (details.advanceRent || 0);
  const contractDayCash = contractFeeAmt + depositAmt + advanceRentAmt;
  const totalInceptionCash = Math.round((bookingAmt + contractDayCash) * 100) / 100;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div 
        className="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-amber-600 via-amber-700 to-amber-800 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-white/10 rounded-2xl backdrop-blur-md">
              <FileCheck size={22} className="text-amber-200" />
            </div>
            <div>
              <h2 className="text-lg font-black tracking-tight">ข้อมูลการเช่า & การเงินตั้งต้น</h2>
              <p className="text-xs text-amber-100 font-medium">
                สรุปประวัติวันจอง สัญญา และยอดเงินแรกเข้าครบ 7 รายการ
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-5 overflow-y-auto">
          {saveNotice && !isEditing && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              <span>{saveNotice}</span>
            </div>
          )}

          {isEditing ? (
            <form id="rental-inception-edit-form" onSubmit={handleSaveEdit} className="space-y-4">
              {/* Identity Context Banner */}
              <div className="p-3.5 bg-amber-50/70 rounded-2xl border border-amber-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-black text-amber-950">
                  <Home size={16} className="text-amber-600" />
                  <span>{details.projectName || 'ไม่ระบุโครงการ'} • แปลง {details.plotName || '-'}</span>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-white border border-amber-200 text-amber-800">
                  {programInfo.name}
                </span>
              </div>

              {editError && (
                <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700 flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              {/* Tenant Name */}
              <div>
                <label htmlFor="inception-edit-tenant-name" className="block text-xs font-bold text-slate-800 mb-1">
                  ชื่อผู้เช่า / ชื่อบริษัท *
                </label>
                <input
                  id="inception-edit-tenant-name"
                  type="text"
                  required
                  disabled={saving}
                  value={tenantNameInput}
                  onChange={(e) => setTenantNameInput(e.target.value)}
                  placeholder="เช่น บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด"
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none disabled:bg-slate-100"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  เมื่อบันทึก ระบบจะอัปเดตชื่อในสัญญาเช่า, แผนผังแปลง, ตารางค่างวด และ Lead ให้ตรงกันทั้งหมด
                </p>
              </div>

              {/* Monthly Rent + Gross-up 5% helper */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="inception-edit-monthly-rent" className="text-xs font-bold text-slate-800">
                    ค่าเช่ารายเดือน (บาท) *
                  </label>
                  <button
                    type="button"
                    disabled={saving || (parseFloat(monthlyRentInput) || 0) <= 0}
                    onClick={handleApplyGrossUp5Pct}
                    className="px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[10px] font-black text-indigo-800 transition-colors cursor-pointer disabled:opacity-40"
                    title="คำนวณรวมภาษีหัก ณ ที่จ่าย 5% (ยอดสุทธิ ÷ 0.95)"
                  >
                    ⚡ คำนวณรวม 5% (÷ 0.95)
                  </button>
                </div>
                <CurrencyInput
                  id="inception-edit-monthly-rent"
                  required
                  disabled={saving}
                  value={monthlyRentInput}
                  onValueChange={setMonthlyRentInput}
                  placeholder="เช่น 35,789.47"
                  className="w-full bg-white border-2 border-indigo-300 rounded-xl px-3.5 py-2.5 text-sm font-black font-mono text-indigo-950 focus:ring-2 focus:ring-indigo-500 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              {/* Financial Inception Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="inception-edit-booking-amount" className="block text-xs font-bold text-amber-900 mb-1">
                    3. ค่าจอง / เงินจองเช่า (บาท)
                  </label>
                  <CurrencyInput
                    id="inception-edit-booking-amount"
                    disabled={saving}
                    value={bookingAmountInput}
                    onValueChange={setBookingAmountInput}
                    placeholder="0"
                    className="w-full bg-amber-50/40 border border-amber-300 rounded-xl px-3 py-2 text-xs font-black font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="inception-edit-contract-fee" className="block text-xs font-bold text-purple-900 mb-1">
                    5. ค่าทำสัญญา (Contract Fee)
                  </label>
                  <CurrencyInput
                    id="inception-edit-contract-fee"
                    disabled={saving}
                    value={contractFeeInput}
                    onValueChange={setContractFeeInput}
                    placeholder="0"
                    className="w-full bg-purple-50/40 border border-purple-300 rounded-xl px-3 py-2 text-xs font-black font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-purple-500 focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="inception-edit-security-deposit" className="block text-xs font-bold text-emerald-900 mb-1">
                    6. เงินประกันความเสียหาย (บาท)
                  </label>
                  <CurrencyInput
                    id="inception-edit-security-deposit"
                    disabled={saving}
                    value={securityDepositInput}
                    onValueChange={setSecurityDepositInput}
                    placeholder="0"
                    className="w-full bg-emerald-50/40 border border-emerald-300 rounded-xl px-3 py-2 text-xs font-black font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="inception-edit-advance-rent" className="block text-xs font-bold text-slate-800 mb-1">
                    7. ค่าเช่าล่วงหน้า (บาท)
                  </label>
                  <CurrencyInput
                    id="inception-edit-advance-rent"
                    disabled={saving}
                    value={advanceRentInput}
                    onValueChange={setAdvanceRentInput}
                    placeholder="0"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-black font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:outline-none disabled:bg-slate-100"
                  />
                </div>
              </div>

              {/* Sync Unpaid Payments Toggle */}
              {hasRealContract && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-50/70 border border-blue-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncUnpaidPayments}
                    disabled={saving}
                    onChange={(e) => setSyncUnpaidPayments(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <div className="text-xs">
                    <span className="font-bold text-blue-950 block">
                      อัปเดตยอดค่างวดที่ยังไม่ชำระ (Pending / Overdue) ให้ตรงกับค่าเช่ารายเดือนใหม่
                    </span>
                    <span className="text-[10px] text-blue-700">
                      จะไม่แก้ไขยอดของงวดที่รับชำระเงินไปแล้ว (Paid) เพื่อคงประวัติรับเงินเดิม
                    </span>
                  </div>
                </label>
              )}

              {/* Live Total Preview */}
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between">
                <span className="text-xs font-bold text-amber-900">รวมเงินรับวันแรกเข้าทั้งหมด (ใหม่):</span>
                <span className="text-lg font-black font-mono text-amber-950">
                  ฿{totalInceptionCash.toLocaleString(undefined, { minimumFractionDigits: Number.isInteger(totalInceptionCash) ? 0 : 2, maximumFractionDigits: 2 })} บ.
                </span>
              </div>
            </form>
          ) : (
            <>
              {/* Identity Header Card */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-500">
                    <Building2 size={14} className="text-slate-400" /> {details.projectName || 'ไม่ระบุโครงการ'}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                    details.programType === 'program_a'
                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                      : details.programType === 'program_b'
                      ? 'bg-amber-50 text-amber-900 border-amber-300'
                      : 'bg-purple-50 text-purple-800 border-purple-200'
                  }`}>
                    {programInfo.name}
                  </span>
                </div>
                
                <div className="flex items-baseline justify-between gap-2 pt-1 border-t border-slate-200/60">
                  <div className="text-xl font-black text-slate-900 flex items-center gap-2 shrink-0">
                    <Home size={18} className="text-amber-600" />
                    แปลง {details.plotName || '-'}
                  </div>
                  <div className="text-xs font-bold text-slate-700 flex items-center gap-1 text-right">
                    <User size={14} className="text-slate-400 shrink-0" />
                    <span>{details.tenantName || 'ไม่ระบุผู้เช่า'}</span>
                  </div>
                </div>
              </div>

              {/* 7 Key Financial Inception Items */}
              <div className="space-y-3">
                <div className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                  <Info size={14} className="text-amber-600" />
                  สรุปเงื่อนไขการเงิน 7 รายการหลัก
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  
                  {/* 1. แปลงที่ */}
                  <div className="p-3 bg-slate-50/80 rounded-xl border border-slate-200/70 space-y-0.5">
                    <div className="text-[11px] text-slate-500 font-bold flex items-center gap-1">
                      <Home size={13} className="text-slate-400" /> 1. แปลงที่ & โครงการ
                    </div>
                    <div className="text-sm font-black text-slate-900 font-mono">
                      แปลง {details.plotName || '-'}
                    </div>
                    <div className="text-[10px] text-slate-400">{details.projectName || '-'}</div>
                  </div>

                  {/* 2. วันที่จอง */}
                  <div className="p-3 bg-slate-50/80 rounded-xl border border-slate-200/70 space-y-0.5">
                    <div className="text-[11px] text-slate-500 font-bold flex items-center gap-1">
                      <Calendar size={13} className="text-amber-600" /> 2. วันที่จองเช่า
                    </div>
                    <div className="text-sm font-black text-slate-900 font-mono">
                      {formatDateDisplay(details.bookingDate)}
                    </div>
                    <div className="text-[10px] text-slate-400">วันชำระเงินจอง</div>
                  </div>

                  {/* 3. ค่าจองเท่าไหร่ */}
                  <div className="p-3 bg-amber-50/50 rounded-xl border border-amber-200 space-y-0.5">
                    <div className="text-[11px] text-amber-800 font-bold flex items-center gap-1">
                      <DollarSign size={13} className="text-amber-600" /> 3. ค่าจอง (เงินจองเช่า)
                    </div>
                    <div className="text-base font-black text-amber-950 font-mono">
                      {details.bookingAmount !== null && details.bookingAmount !== undefined
                        ? `฿${details.bookingAmount.toLocaleString()} บ.`
                        : '-'}
                    </div>
                    <div className="text-[10px] text-amber-700">ถือครองสิทธิ์แปลง</div>
                  </div>

                  {/* 4. วันที่ทำสัญญา */}
                  <div className="p-3 bg-slate-50/80 rounded-xl border border-slate-200/70 space-y-0.5">
                    <div className="text-[11px] text-slate-500 font-bold flex items-center gap-1">
                      <Clock size={13} className="text-blue-600" /> 4. วันที่ทำสัญญา
                    </div>
                    <div className="text-sm font-black text-slate-900 font-mono">
                      {formatDateDisplay(details.contractDate)}
                    </div>
                    <div className="text-[10px] text-slate-400">วันลงนามสัญญาเช่าจริง</div>
                  </div>

                  {/* 5. ค่าทำสัญญาเท่าไหร่ */}
                  <div className="p-3 bg-purple-50/60 rounded-xl border border-purple-200 space-y-0.5">
                    <div className="text-[11px] text-purple-900 font-bold flex items-center gap-1">
                      <FileCheck size={13} className="text-purple-600" /> 5. ค่าทำสัญญา (Contract Fee)
                    </div>
                    <div className="text-base font-black text-purple-950 font-mono">
                      {details.contractFee !== null && details.contractFee !== undefined
                        ? details.contractFee === 0
                          ? '฿0 บ. (ไม่มีค่าสัญญา - เฉพาะแบบ C)'
                          : `฿${details.contractFee.toLocaleString()} บ.`
                        : details.programType !== 'program_c'
                        ? '฿0 บ. (ไม่มีค่าสัญญา - เฉพาะแบบ C)'
                        : '-'}
                    </div>
                    <div className="text-[10px] text-purple-700">
                      {details.programType === 'program_c' ? 'ค่าธรรมเนียมสัญญาเช่าออมบ้าน' : 'เงื่อนไขเฉพาะ Program C'}
                    </div>
                  </div>

                  {/* 6. เงินประกันเท่าไหร่ */}
                  <div className="p-3 bg-slate-50/80 rounded-xl border border-slate-200/70 space-y-0.5">
                    <div className="text-[11px] text-slate-500 font-bold flex items-center gap-1">
                      <ShieldCheck size={13} className="text-emerald-600" /> 6. เงินประกันความเสียหาย
                    </div>
                    <div className="text-base font-black text-slate-900 font-mono">
                      {details.securityDeposit !== null && details.securityDeposit !== undefined
                        ? `฿${details.securityDeposit.toLocaleString()} บ.`
                        : '-'}
                    </div>
                    <div className="text-[10px] text-slate-400">เงินประกันคืนเมื่อย้ายออก</div>
                  </div>

                  {/* 7. ค่าล่วงหน้าเท่าไหร่ */}
                  <div className="p-3 bg-slate-50/80 rounded-xl border border-slate-200/70 space-y-0.5 sm:col-span-2">
                    <div className="text-[11px] text-slate-500 font-bold flex items-center gap-1">
                      <CreditCard size={13} className="text-indigo-600" /> 7. ค่าเช่าล่วงหน้า
                    </div>
                    <div className="text-base font-black text-slate-900 font-mono">
                      {details.advanceRent !== null && details.advanceRent !== undefined
                        ? details.advanceRent === 0
                          ? '฿0 บ. (ไม่เก็บค่าเช่าล่วงหน้า)'
                          : `฿${details.advanceRent.toLocaleString()} บ.`
                        : '-'}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {details.monthlyRent ? `(ค่าเช่ารายเดือน: ฿${details.monthlyRent.toLocaleString()} บ./ด.)` : ''}
                    </div>
                  </div>

                </div>
              </div>

              {/* Bottom Total Inception Cash Banner */}
              {totalInceptionCash > 0 && (
                <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <span className="text-xs font-bold text-amber-900 flex items-center gap-1">
                        <CheckCircle2 size={14} className="text-amber-600" /> รวมเงินรับวันแรกเข้าทั้งหมด
                      </span>
                      <span className="text-[10px] text-amber-700 block">
                        (เงินจอง + ค่าสัญญา + เงินประกัน + ค่าเช่าล่วงหน้า)
                      </span>
                    </div>
                    <div className="text-xl font-black text-amber-950 font-mono">
                      ฿{totalInceptionCash.toLocaleString()} <span className="text-xs font-normal text-amber-800">บ.</span>
                    </div>
                  </div>

                  {/* Sub-breakdown: เงินจอง vs ยอดชำระวันสัญญา */}
                  <div className="pt-2 border-t border-amber-200/80 grid grid-cols-2 gap-2 text-[11px] font-semibold">
                    <div className="bg-amber-100/70 p-2 rounded-xl text-amber-900 flex flex-col">
                      <span className="text-[10px] text-amber-700 font-normal">ชำระแล้ว (เงินจอง):</span>
                      <span className="font-black font-mono text-xs">฿{bookingAmt.toLocaleString()} บ.</span>
                    </div>
                    <div className="bg-amber-200/60 p-2 rounded-xl text-amber-950 flex flex-col">
                      <span className="text-[10px] text-amber-800 font-normal">ยอดชำระวันสัญญา:</span>
                      <span className="font-black font-mono text-xs">฿{contractDayCash.toLocaleString()} บ.</span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          {isEditing ? (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setIsEditing(false);
                  setEditError('');
                }}
                className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                form="rental-inception-edit-form"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors cursor-pointer flex items-center gap-1.5 shadow-sm disabled:opacity-50"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                {saving ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
              </button>
            </>
          ) : (
            <>
              <div>
                {canModifyContract && (
                  <button
                    type="button"
                    onClick={handleStartEdit}
                    className="px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold text-xs transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <Pencil size={13} />
                    แก้ไขชื่อผู้เช่า / ราคาเช่า
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-colors cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
});

export type RentalWorkspaceItem = RentalContract & {
  isPendingBooking?: boolean;
  booking_amount?: number;
  booking_date?: string | null;
  rawLead?: Lead;
  inception?: RentalInceptionDetails;
};

interface RentalManagementWorkspaceProps {
  projects?: any[];
  plots?: any[];
  user?: any;
  selectedProjectName?: string;
  cacheUserScope?: string;
  onNavigateToAnalytics?: () => void;
  onNavigateToAlerts?: () => void;
}

export default function RentalManagementWorkspace({
  projects = [],
  plots = [],
  user,
  selectedProjectName,
  cacheUserScope,
  onNavigateToAnalytics,
  onNavigateToAlerts
}: RentalManagementWorkspaceProps) {
  const effectiveCacheScope = cacheUserScope ?? String(user?.authUserId || user?.id || user?.username || '');
  const initialProject = selectedProjectName || 'all';
  const initialRentalWsCache = useMemo(
    () => (effectiveCacheScope ? getDeviceSwrMemory<RentalWorkspaceCachePayload>('rental_workspace', effectiveCacheScope, initialProject) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [contracts, setContracts] = useState<RentalContract[]>(() => initialRentalWsCache?.data.contracts ?? []);
  const [pendingContractsByLeadId, setPendingContractsByLeadId] = useState<Record<string, RentalContract>>(() => initialRentalWsCache?.data.pendingContractsByLeadId ?? {});
  const [orphanPendingContracts, setOrphanPendingContracts] = useState<RentalContract[]>(() => initialRentalWsCache?.data.orphanPendingContracts ?? []);
  const [bookedLeads, setBookedLeads] = useState<Lead[]>(() => initialRentalWsCache?.data.bookedLeads ?? []);
  const [cancelRentalTarget, setCancelRentalTarget] = useState<Record<string, any> | null>(null);
  const cancellingLeadId = cancelRentalTarget ? String(cancelRentalTarget.leadId || cancelRentalTarget.id || '') : null;
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProject, setSelectedProject] = useState<string>(initialProject);
  const [statusFilter, setStatusFilter] = useState<'all' | 'Active' | 'PendingContract' | 'expiring' | 'overdue' | 'ConvertedToBuy' | 'MovedOut' | 'Cancelled'>('all');
  const [programFilter, setProgramFilter] = useState<'all' | RentalProgramType>('all');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');

  // Overdue payment map by plot_id or contract_id
  const [overdueMap, setOverdueMap] = useState<Record<string, number>>(() => initialRentalWsCache?.data.overdueMap ?? {});

  // Modals state
  const [contractModal, setContractModal] = useState<{
    isOpen: boolean;
    lead: Lead | null;
    plotId: string | null;
    defaultMode?: 'booking' | 'contract';
  }>({
    isOpen: false,
    lead: null,
    plotId: null,
    defaultMode: undefined,
  });

  const [ledgerModal, setLedgerModal] = useState<{ 
    isOpen: boolean; 
    contractId?: string; 
    plotId?: string; 
    plot?: any;
    lead?: any;
    projectName?: string;
  }>({
    isOpen: false
  });

  const [actionModal, setActionModal] = useState<{
    isOpen: boolean;
    lead?: Lead | null;
    plot?: any | null;
    contractId?: string;
  }>({
    isOpen: false
  });

  const [maintenanceModal, setMaintenanceModal] = useState<{
    isOpen: boolean;
    plotId?: string | null;
    plotName?: string | null;
    projectName?: string;
    lead?: Lead | null;
  }>({
    isOpen: false
  });

  const [portalModal, setPortalModal] = useState<{
    isOpen: boolean;
    contract: RentalContract | null;
    payments: any[];
  }>({
    isOpen: false,
    contract: null,
    payments: []
  });

  const [deleteModal, setDeleteModal] = useState<{
    isOpen: boolean;
    lead: Lead | null;
  }>({
    isOpen: false,
    lead: null
  });

  const [inceptionModal, setInceptionModal] = useState<{
    isOpen: boolean;
    details: RentalInceptionDetails | null;
    contract: RentalWorkspaceItem | null;
  }>({
    isOpen: false,
    details: null,
    contract: null,
  });

  const openInceptionModal = (contractItem: RentalWorkspaceItem, details: RentalInceptionDetails) => {
    setInceptionModal({
      isOpen: true,
      details,
      contract: contractItem,
    });
  };

  const canWriteSales = canEditSalesRole(user?.role);
  const isAdmin = isAdminWriteRole(user?.role);

  // Fetch all rental contracts and overdue payments (with Memory + IndexedDB SWR cache)
  const fetchContractsData = useCallback(async (background?: unknown) => {
    const isBackground = background === true;
    if (!isBackground) setLoading(true);
    try {
      // 1. Fetch contracts
      let query = supabase.from('rental_contracts').select('*').order('created_at', { ascending: false });
      if (selectedProject && selectedProject !== 'all') {
        query = query.eq('project_name', selectedProject);
      }
      const { data: contractList, error: contractErr } = await query;
      if (contractErr) throw contractErr;

      const allContracts = contractList || [];
      const pendingRows = allContracts.filter((c: any) => c.status === 'PendingContract');
      const nonPendingRows = allContracts.filter((c: any) => c.status !== 'PendingContract');
      const pendingByLead: Record<string, RentalContract> = {};
      pendingRows.forEach((c: any) => {
        if (c.lead_id && !pendingByLead[c.lead_id]) {
          pendingByLead[c.lead_id] = c;
        }
      });

      setContracts(nonPendingRows);
      setPendingContractsByLeadId(pendingByLead);

      // 2. Compute overdue payments from Active/Renewed schedules + persisted rental_payments
      const todayStr = getBangkokTodayDateStr();
      const activeContracts = nonPendingRows.filter((c: any) => ['Active', 'Renewed'].includes(c.status));
      const activeContractIds = activeContracts.map((c: any) => c.id).filter(Boolean);

      let paymentRows: any[] = [];
      if (activeContractIds.length > 0) {
        let paymentsQuery: any = supabase
          .from('rental_payments')
          .select('id, contract_id, plot_id, period_month, period_label, due_date, amount_due, amount_paid, payment_status');

        if (typeof paymentsQuery.in === 'function') {
          paymentsQuery = paymentsQuery.in('contract_id', activeContractIds);
        } else if (selectedProject && selectedProject !== 'all' && typeof paymentsQuery.eq === 'function') {
          paymentsQuery = paymentsQuery.eq('project_name', selectedProject);
        }

        const { data: fetchedPayments } = await paymentsQuery;
        paymentRows = fetchedPayments || [];
      }

      const overduePeriods = computeOverdueRentalPeriods(activeContracts, paymentRows, todayStr);
      const ovMap = buildOverdueAmountMap(overduePeriods);
      setOverdueMap(ovMap);

      // 3. Fetch rental booking leads (PendingContract) classified via shared dealClassification helper
      let nextBookedLeads: Lead[] = [];
      let nextOrphans: RentalContract[] = pendingRows;
      try {
        let bookedLeadsQuery = supabase
          .from('leads')
          .select('*')
          .or('rental_status.eq.PendingContract,and(deal_type.eq.rent,status.eq.Reserved)')
          .order('booking_date', { ascending: false, nullsFirst: false });

        if (selectedProject && selectedProject !== 'all') {
          bookedLeadsQuery = bookedLeadsQuery.eq('project_name', selectedProject);
        }

        const { data: leadsData } = await bookedLeadsQuery;
        const activeLeadIds = new Set(
          nonPendingRows
            .filter((c: any) => ['Active', 'Renewed'].includes(c.status))
            .map((c: any) => c.lead_id)
            .filter(Boolean)
        );
        const pendingList = (leadsData || []).filter((l: any) => {
          if (activeLeadIds.has(l.id)) return false;
          return classifySalesDeal(l).isRentalPending;
        });
        const pendingLeadIds = new Set(pendingList.map((l: any) => l.id).filter(Boolean));
        nextBookedLeads = pendingList as Lead[];
        nextOrphans = pendingRows.filter((c: any) => !c.lead_id || !pendingLeadIds.has(c.lead_id));
        setBookedLeads(nextBookedLeads);
        setOrphanPendingContracts(nextOrphans);
      } catch (leadErr) {
        console.warn('Could not fetch booked rental leads:', leadErr);
        setBookedLeads([]);
        setOrphanPendingContracts(pendingRows);
      }

      if (effectiveCacheScope) {
        await writeDeviceSwrCache<RentalWorkspaceCachePayload>('rental_workspace', effectiveCacheScope, selectedProject, {
          contracts: nonPendingRows,
          pendingContractsByLeadId: pendingByLead,
          orphanPendingContracts: nextOrphans,
          bookedLeads: nextBookedLeads,
          overdueMap: ovMap,
        });
      }

    } catch (err) {
      console.error('Error fetching rental contracts:', err);
    } finally {
      setLoading(false);
    }
  }, [selectedProject, effectiveCacheScope]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (effectiveCacheScope) {
        const cached = await readDeviceSwrCache<RentalWorkspaceCachePayload>('rental_workspace', effectiveCacheScope, selectedProject);
        if (!cancelled && cached) {
          setContracts(cached.data.contracts);
          setPendingContractsByLeadId(cached.data.pendingContractsByLeadId);
          setOrphanPendingContracts(cached.data.orphanPendingContracts);
          setBookedLeads(cached.data.bookedLeads);
          setOverdueMap(cached.data.overdueMap);
          void fetchContractsData(true);
          return;
        }
      }
      if (!cancelled) void fetchContractsData(false);
    })();
    return () => { cancelled = true; };
  }, [fetchContractsData, effectiveCacheScope, selectedProject]);

  useEffect(() => {
    return subscribeToSalesSync(() => {
      void fetchContractsData(true);
    });
  }, [fetchContractsData]);

  const handleCancelPendingRental = useCallback((item: RentalWorkspaceItem) => {
    if (!canWriteSales) {
      appAlert('บัญชีของคุณมีสิทธิ์ดูข้อมูลอย่างเดียว ไม่สามารถยกเลิกการจองเช่าได้');
      return;
    }
    const targetLeadId = item.lead_id || item.rawLead?.id;
    if (!targetLeadId) return;

    const pendingContract = pendingContractsByLeadId[targetLeadId] || orphanPendingContracts.find(c => c.id === item.id);
    setCancelRentalTarget({
      ...(item.rawLead || {}),
      id: targetLeadId,
      leadId: targetLeadId,
      customer_name: item.tenant_name || item.rawLead?.customer_name,
      status: item.rawLead?.status || 'Reserved',
      deal_type: item.rawLead?.deal_type || 'rent',
      rental_status: item.rawLead?.rental_status || 'PendingContract',
      interested_plot_id: item.plot_id || item.rawLead?.interested_plot_id,
      interested_plot_name: item.plot_name || item.rawLead?.interested_plot_name,
      project_name: item.project_name || item.rawLead?.project_name,
      pending_rental_contract_id: pendingContract?.id || null,
      contract_deal_revision: (pendingContract as any)?.deal_revision || null,
    });
  }, [canWriteSales, orphanPendingContracts, pendingContractsByLeadId]);

  // Expiry check helper (days remaining)
  const getRemainingDays = (endDateStr?: string | null): number => {
    if (!endDateStr) return 999;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const end = new Date(endDateStr);
    end.setHours(0, 0, 0, 0);
    return Math.ceil((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  };

  // Helper to format ISO dates to readable DD/MM/YYYY
  const formatDateDisplay = (dateStr?: string | null): string => {
    if (!dateStr || dateStr === '-') return '-';
    try {
      const cleanDate = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
      const parts = cleanDate.split('-');
      if (parts.length === 3 && parts[0].length === 4) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
      return cleanDate;
    } catch {
      return dateStr;
    }
  };

  // Map pending rental booking leads (+ any orphan PendingContract rows) into workspace items without duplicates
  const bookedItems = useMemo<RentalWorkspaceItem[]>(() => {
    const leadItems: RentalWorkspaceItem[] = bookedLeads.map((lead) => {
      const matchedContract = pendingContractsByLeadId[lead.id];
      const inception = parseRentalInceptionDetails(lead);
      const fee = inception.contractFee !== null && inception.contractFee !== undefined
        ? inception.contractFee
        : (lead.rental_program === 'program_c' ? (Number((lead as any).rental_contract_fee || 20000)) : 0);

      const enrichedLead = matchedContract
        ? ({
            ...lead,
            pending_rental_contract_id: matchedContract.id,
            contract_deal_revision: (matchedContract as any).deal_revision || null,
          } as Lead)
        : lead;

      return {
        id: matchedContract?.id || `lead-booking-${lead.id}`,
        lead_id: lead.id,
        plot_id: matchedContract?.plot_id || lead.interested_plot_id || '',
        plot_name: matchedContract?.plot_name || lead.interested_plot_name || lead.interested_plot_id || 'N/A',
        project_name: matchedContract?.project_name || lead.project_name || '',
        tenant_name: lead.customer_name || matchedContract?.tenant_name || 'ไม่ระบุชื่อ',
        tenant_phone: lead.phone || matchedContract?.tenant_phone || '',
        agent_name: lead.agent_name || lead.sales_owner || lead.salesOwner || matchedContract?.agent_name || '',
        program_type: ((lead.rental_program || matchedContract?.program_type) as RentalProgramType) || 'program_a',
        monthly_rent: Number(lead.rental_monthly_rent || matchedContract?.monthly_rent || 0),
        security_deposit: Number(lead.rental_deposit || matchedContract?.security_deposit || 0),
        advance_rent: Number(matchedContract?.advance_rent || 0),
        contract_fee: fee,
        booking_amount: Number(lead.booking_amount || 0),
        booking_date: lead.booking_date || null,
        lease_duration_months: Number(matchedContract?.lease_duration_months || 12),
        lease_start_date: lead.rental_start_date || matchedContract?.lease_start_date || lead.booking_date || '-',
        lease_end_date: matchedContract?.lease_end_date || '-',
        status: 'PendingContract' as any,
        accumulated_savings: 0,
        created_at: (lead as any).created_at || matchedContract?.created_at || new Date().toISOString(),
        isPendingBooking: true,
        rawLead: enrichedLead,
        inception
      };
    });

    const orphanItems: RentalWorkspaceItem[] = orphanPendingContracts.map((c) => ({
      ...c,
      isPendingBooking: true,
      inception: parseRentalInceptionDetails(c),
    }));

    return [...leadItems, ...orphanItems];
  }, [bookedLeads, orphanPendingContracts, pendingContractsByLeadId]);

  // Memoized enriched contracts with inception pre-parsed to eliminate regex overhead in render & filter loops
  const enrichedContracts = useMemo<RentalWorkspaceItem[]>(() => {
    return contracts.map((c) => ({
      ...c,
      inception: parseRentalInceptionDetails(c)
    }));
  }, [contracts]);

  // Filtered Contracts
  const filteredContracts = useMemo<RentalWorkspaceItem[]>(() => {
    let sourceItems: RentalWorkspaceItem[] = [];
    if (statusFilter === 'PendingContract') {
      sourceItems = bookedItems;
    } else if (statusFilter === 'all') {
      sourceItems = [...enrichedContracts, ...bookedItems];
    } else {
      sourceItems = enrichedContracts;
    }

    return sourceItems.filter((c) => {
      // 1. Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = c.tenant_name?.toLowerCase().includes(q);
        const matchesPhone = c.tenant_phone?.includes(q);
        const matchesPlot = (c.plot_name || c.plot_id)?.toLowerCase().includes(q);
        const matchesProject = c.project_name?.toLowerCase().includes(q);
        if (!matchesName && !matchesPhone && !matchesPlot && !matchesProject) return false;
      }

      // 2. Program Filter
      if (programFilter !== 'all' && c.program_type !== programFilter) {
        return false;
      }

      // 3. Status Filter
      if (statusFilter === 'all') return true;
      if (statusFilter === 'PendingContract') return !!c.isPendingBooking;
      if (statusFilter === 'Active') return ['Active', 'Renewed'].includes(c.status);
      if (statusFilter === 'ConvertedToBuy') return c.status === 'ConvertedToBuy';
      if (statusFilter === 'MovedOut') return c.status === 'MovedOut';
      if (statusFilter === 'Cancelled') return c.status === 'Cancelled';
      if (statusFilter === 'expiring') {
        const days = getRemainingDays(c.lease_end_date);
        return ['Active', 'Renewed'].includes(c.status) && days <= 60 && days >= 0;
      }
      if (statusFilter === 'overdue') {
        const hasOverdue = (overdueMap[c.id] || 0) > 0;
        return ['Active', 'Renewed'].includes(c.status) && hasOverdue;
      }

      return true;
    });
  }, [enrichedContracts, bookedItems, searchQuery, programFilter, statusFilter, overdueMap]);

  // Aggregate KPI summary
  const summary = useMemo(() => {
    let activeCount = 0;
    let totalMonthlyRevenue = 0;
    let totalSavingsPool = 0;
    let totalContractFees = 0;
    let expiringCount = 0;
    let overdueCount = 0;

    enrichedContracts.forEach((c) => {
      if (['Active', 'Renewed'].includes(c.status)) {
        activeCount++;
        totalMonthlyRevenue += Number(c.monthly_rent || 0);
        totalSavingsPool += Number(c.accumulated_savings || 0);
        const inception = c.inception;
        const fee = inception?.contractFee !== null && inception?.contractFee !== undefined
          ? Number(inception.contractFee)
          : (Number(c.contract_fee || 0) > 0 ? Number(c.contract_fee) : (c.program_type === 'program_c' ? 20000 : 0));
        totalContractFees += fee;

        const days = getRemainingDays(c.lease_end_date);
        if (days <= 60 && days >= 0) expiringCount++;
        if ((overdueMap[c.id] || 0) > 0) overdueCount++;
      }
    });

    const pendingCount = bookedLeads.length;
    const totalBookingDeposits = bookedLeads.reduce((s, l) => s + Number(l.booking_amount || 0), 0);

    return {
      activeCount,
      totalMonthlyRevenue,
      totalSavingsPool,
      totalContractFees,
      expiringCount,
      overdueCount,
      pendingCount,
      totalBookingDeposits
    };
  }, [enrichedContracts, overdueMap, bookedLeads]);

  // Open Portal with fetched payments
  const handleOpenPortal = async (contract: RentalContract) => {
    try {
      const { data: payments } = await supabase
        .from('rental_payments')
        .select('*')
        .eq('contract_id', contract.id)
        .order('period_month', { ascending: true });

      setPortalModal({
        isOpen: true,
        contract,
        payments: generateMonthlyPaymentSchedule(contract, payments || [])
      });
    } catch (e) {
      setPortalModal({
        isOpen: true,
        contract,
        payments: generateMonthlyPaymentSchedule(contract, [])
      });
    }
  };

  return (
    <div className="w-full h-full bg-slate-50 overflow-y-auto p-4 md:p-6 space-y-6">
      
      {/* 🌟 Top Header & Quick Links */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-gradient-to-br from-amber-500 to-amber-700 text-white rounded-2xl shadow-md shadow-amber-500/20">
              <Key size={22} className="stroke-[2.5]" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                Ailin Rental Management
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/80 font-bold">
                  ระบบงานเช่า & ผ่อนตรง
                </span>
              </h1>
              <p className="text-xs text-slate-500">
                บริหารสัญญาเช่าครบวงจร (Program A/B/C) • บันทึกค่างวด • แปลงเป็นซื้อ • แจ้งซ่อม • Portal ผู้เช่า
              </p>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          {onNavigateToAnalytics && (
            <button
              onClick={onNavigateToAnalytics}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <TrendingUp size={15} className="text-blue-600" /> วิเคราะห์พอร์ต & Yield
            </button>
          )}

          {onNavigateToAlerts && (
            <button
              onClick={onNavigateToAlerts}
              className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200/70 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <AlertCircle size={15} className="text-rose-600" /> แจ้งเตือนด่วน ({summary.expiringCount + summary.overdueCount})
            </button>
          )}

          {canWriteSales && (
            <button
              onClick={() => setContractModal({ isOpen: true, lead: null, plotId: null, defaultMode: 'contract' })}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-amber-600/20 transition-all cursor-pointer hover:scale-102"
            >
              <Plus size={16} strokeWidth={3} /> ทำสัญญาเช่าใหม่
            </button>
          )}
        </div>
      </div>

      {/* 🚀 KPI Summary Ribbon */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        
        {/* Active Leases */}
        <div className="bg-white p-4.5 rounded-2xl border border-slate-200/90 shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold">
            <span className="flex items-center gap-1.5 text-slate-700">
              <Home size={16} className="text-blue-600" /> สัญญาที่กำลังเช่าอยู่
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-mono font-bold">
              Active
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900 font-mono">
            {summary.activeCount} <span className="text-xs font-normal text-slate-500">สัญญา</span>
          </div>
          <p className="text-[11px] text-slate-500">
            จากทั้งหมด {contracts.length} สัญญาทุกสถานะ
          </p>
        </div>

        {/* Pending Rental Bookings */}
        <div 
          onClick={() => setStatusFilter(statusFilter === 'PendingContract' ? 'all' : 'PendingContract')}
          className={`bg-white p-4.5 rounded-2xl border transition-all cursor-pointer space-y-1.5 ${
            statusFilter === 'PendingContract'
              ? 'border-amber-500 bg-amber-50/50 ring-2 ring-amber-500/20 shadow-xs'
              : 'border-amber-200/90 bg-amber-50/20 shadow-2xs hover:border-amber-400'
          }`}
          title="คลิกเพื่อกรองเฉพาะรายการจองเช่ารอทำสัญญา"
        >
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="flex items-center gap-1.5 text-amber-900">
              <BookmarkCheck size={16} className="text-amber-600" /> จองเช่ารอทำสัญญา
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-mono font-bold">
              Pending
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-amber-950 font-mono">
            {summary.pendingCount} <span className="text-xs font-normal text-amber-800">แปลง</span>
          </div>
          <p className="text-[11px] text-amber-700 font-mono">
            {summary.totalBookingDeposits > 0 
              ? `เงินจอง ฿${summary.totalBookingDeposits.toLocaleString()} บ.` 
              : 'รอแปลงสัญญา'}
          </p>
        </div>

        {/* Monthly Recurring Rent */}
        <div className="bg-white p-4.5 rounded-2xl border border-slate-200/90 shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold">
            <span className="flex items-center gap-1.5 text-emerald-800">
              <TrendingUp size={16} className="text-emerald-600" /> กระแสเงินสดค่าเช่า/ด.
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold">
              Monthly
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-emerald-950 font-mono">
            ฿{summary.totalMonthlyRevenue.toLocaleString()} <span className="text-xs font-normal text-emerald-700">บ./ด.</span>
          </div>
          <p className="text-[11px] text-slate-500">
            ประมาณการ ฿{(summary.totalMonthlyRevenue * 12).toLocaleString()} บ./ปี
          </p>
        </div>

        {/* Total Contract Fees */}
        <div className="bg-white p-4.5 rounded-2xl border border-purple-200 bg-purple-50/20 shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between text-purple-900 text-xs font-bold">
            <span className="flex items-center gap-1.5">
              <FileCheck size={16} className="text-purple-600" /> รวมค่าทำสัญญา
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-100 text-purple-900 font-bold">
              Fees
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-purple-950 font-mono">
            ฿{summary.totalContractFees.toLocaleString()} <span className="text-xs font-normal text-purple-800">บาท</span>
          </div>
          <p className="text-[11px] text-purple-700">
            ค่าธรรมเนียมสัญญาเช่าที่จัดเก็บ
          </p>
        </div>

        {/* Rent to Own Pool */}
        <div className="bg-white p-4.5 rounded-2xl border border-amber-200 bg-amber-50/20 shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between text-amber-800 text-xs font-bold">
            <span className="flex items-center gap-1.5">
              <PiggyBank size={16} className="text-amber-600" /> ยอดสะสมดาวน์ (แบบ B)
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold">
              Rent to Own
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-amber-950 font-mono">
            ฿{summary.totalSavingsPool.toLocaleString()} <span className="text-xs font-normal text-amber-800">บาท</span>
          </div>
          <p className="text-[11px] text-amber-800">
            เตรียมแปลงเป็นเงินดาวน์ซื้อบ้าน
          </p>
        </div>

        {/* Urgent Action Needed */}
        <div className="bg-white p-4.5 rounded-2xl border border-rose-200 bg-rose-50/20 shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between text-rose-800 text-xs font-bold">
            <span className="flex items-center gap-1.5">
              <AlertTriangle size={16} className="text-rose-600" /> รายการที่ต้องติดตาม
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 font-bold">
              Urgent
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-rose-950 font-mono">
            {summary.expiringCount + summary.overdueCount} <span className="text-xs font-normal text-rose-800">รายการ</span>
          </div>
          <p className="text-[11px] text-rose-700">
            ใกล้หมดอายุ {summary.expiringCount} • ค้างจ่าย {summary.overdueCount}
          </p>
        </div>

      </div>

      {/* 🔍 Search & Filters Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-3.5">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          
          {/* Search Input */}
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="ค้นหาชื่อผู้เช่า, เบอร์โทร, แปลงบ้าน, หรือโครงการ..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
            />
          </div>

          {/* Project Selector */}
          <div className="flex items-center gap-2 shrink-0">
            <Building2 size={16} className="text-slate-400 shrink-0" />
            <select
              value={selectedProject}
              onChange={(e) => setSelectedProject(e.target.value)}
              className="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 cursor-pointer"
            >
              <option value="all">ทุกโครงการ (All Projects)</option>
              {projects.map((p) => (
                <option key={p.id || p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>

            {/* Refresh */}
            <button
              onClick={fetchContractsData}
              disabled={loading}
              className="p-2.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              title="รีเฟรชข้อมูล"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>

            {/* View Mode Toggle */}
            <div className="flex items-center p-1 bg-slate-100 rounded-xl">
              <button
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'table' ? 'bg-white shadow-xs text-slate-900 font-bold' : 'text-slate-500 hover:text-slate-900'
                }`}
                title="ตาราง (Table View)"
              >
                <List size={16} />
              </button>
              <button
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'grid' ? 'bg-white shadow-xs text-slate-900 font-bold' : 'text-slate-500 hover:text-slate-900'
                }`}
                title="การ์ด (Grid View)"
              >
                <LayoutGrid size={16} />
              </button>
            </div>
          </div>

        </div>

        {/* Sub-Filters: Status & Program */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
          
          {/* Status Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-400 font-bold text-[11px] mr-1">สถานะ:</span>
            {[
              { id: 'all', label: 'ทั้งหมด' },
              { id: 'Active', label: 'กำลังเช่า' },
              { 
                id: 'PendingContract', 
                label: summary.pendingCount > 0 ? `🟡 จองเช่า (${summary.pendingCount})` : 'จองเช่า', 
                color: 'text-amber-800 bg-amber-50 border-amber-300' 
              },
              { id: 'expiring', label: `ใกล้หมดอายุ (${summary.expiringCount})`, color: 'text-amber-700 bg-amber-50 border-amber-200' },
              { id: 'overdue', label: `ค้างชำระ (${summary.overdueCount})`, color: 'text-rose-700 bg-rose-50 border-rose-200' },
              { id: 'ConvertedToBuy', label: 'เปลี่ยนเป็นซื้อแล้ว' },
              { id: 'MovedOut', label: 'ย้ายออกแล้ว' },
              { id: 'Cancelled', label: 'ยกเลิก' },
            ].map((tab: any) => {
              const isActive = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-slate-900 text-white shadow-xs'
                      : tab.color || 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Program Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-bold text-[11px]">โปรแกรม:</span>
            <button
              onClick={() => setProgramFilter('all')}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                programFilter === 'all' ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              ทั้งหมด
            </button>
            <button
              onClick={() => setProgramFilter('program_a')}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                programFilter === 'program_a' ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-700 border border-blue-200/60 hover:bg-blue-100'
              }`}
            >
              แบบ A: เช่าทั่วไป
            </button>
            <button
              onClick={() => setProgramFilter('program_b')}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                programFilter === 'program_b' ? 'bg-amber-600 text-white' : 'bg-amber-50 text-amber-800 border border-amber-200/60 hover:bg-amber-100'
              }`}
            >
              แบบ B: เช่าซื้อ
            </button>
            <button
              onClick={() => setProgramFilter('program_c')}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                programFilter === 'program_c' ? 'bg-purple-600 text-white' : 'bg-purple-50 text-purple-700 border border-purple-200/60 hover:bg-purple-100'
              }`}
            >
              แบบ C: เช่าออม
            </button>
          </div>

        </div>
      </div>

      {/* 📄 Content Area: Table or Grid */}
      {loading ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-16 text-center text-slate-400">
          <RefreshCw size={28} className="animate-spin mx-auto mb-3 text-amber-500" />
          <div className="font-bold text-slate-700 text-sm">กำลังโหลดข้อมูลสัญญาเช่า...</div>
          <div className="text-xs text-slate-400 mt-1">โปรดรอสักครู่</div>
        </div>
      ) : filteredContracts.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-16 text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200">
            <Key size={28} />
          </div>
          <div className="font-bold text-slate-800 text-base">ไม่พบสัญญาเช่าที่ตรงตามเงื่อนไข</div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            คุณสามารถกดปุ่ม "ทำสัญญาเช่าใหม่" ด้านบนเพื่อเริ่มบันทึกข้อมูลสัญญาเช่าหลังแรกได้ทันที
          </p>
          {canWriteSales && (
            <button
              onClick={() => setContractModal({ isOpen: true, lead: null, plotId: null, defaultMode: 'contract' })}
              className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-md shadow-amber-600/20 transition-all cursor-pointer"
            >
              <Plus size={16} /> ทำสัญญาเช่าใหม่
            </button>
          )}
        </div>
      ) : viewMode === 'table' ? (
        
        /* 📊 Table View */
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-black uppercase text-[10px] tracking-wider">
                  <th className="py-3.5 px-4">แปลง / โครงการ</th>
                  <th className="py-3.5 px-4">ผู้เช่า / ติดต่อ</th>
                  <th className="py-3.5 px-4">โปรแกรมเช่า</th>
                  <th className="py-3.5 px-4 text-right">ค่าเช่า / ด.</th>
                  <th className="py-3.5 px-4">ระยะเวลาสัญญา</th>
                  <th className="py-3.5 px-4 text-center">สถานะ</th>
                  <th className="py-3.5 px-4 text-right">จัดการสัญญา</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {filteredContracts.map((contract) => {
                  const programInfo = RENTAL_PROGRAM_DETAILS[contract.program_type] || RENTAL_PROGRAM_DETAILS.program_a;
                  const daysRemaining = getRemainingDays(contract.lease_end_date);
                  const isExpiring = ['Active', 'Renewed'].includes(contract.status) && daysRemaining <= 60 && daysRemaining >= 0;
                  const overdueAmount = overdueMap[contract.id] || 0;
                  const isOverdue = ['Active', 'Renewed'].includes(contract.status) && overdueAmount > 0;
                  const inception = contract.inception || parseRentalInceptionDetails(contract.rawLead || contract);
                  const effectiveContractFee = inception.contractFee !== null && inception.contractFee !== undefined
                    ? Number(inception.contractFee)
                    : (Number(contract.contract_fee || 0) > 0 ? Number(contract.contract_fee) : (contract.program_type === 'program_c' ? 20000 : 0));

                  if (contract.isPendingBooking) {
                    return (
                      <tr key={contract.id} className="hover:bg-amber-50/60 bg-amber-50/20 transition-colors border-l-4 border-l-amber-500">
                        {/* Plot & Project */}
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <Home size={14} className="text-amber-600" />
                            <span>แปลง {contract.plot_name || contract.plot_id}</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold">
                              จองเช่า
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {contract.project_name}
                          </div>
                        </td>

                        {/* Tenant Info */}
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900">
                            {contract.tenant_name}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                            {contract.tenant_phone && (
                              <a 
                                href={`tel:${contract.tenant_phone}`}
                                className="text-emerald-700 hover:underline flex items-center gap-0.5 font-mono"
                              >
                                <Phone size={11} /> {contract.tenant_phone}
                              </a>
                            )}
                            {contract.agent_name && (
                              <span className="text-slate-400">
                                (เซลล์: {contract.agent_name})
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Program Badge */}
                        <td className="py-3.5 px-4">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                            contract.program_type === 'program_a'
                              ? 'bg-blue-50 text-blue-800 border-blue-200'
                              : contract.program_type === 'program_b'
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : 'bg-purple-50 text-purple-800 border-purple-200'
                          }`}>
                            {programInfo.name}
                          </span>
                          {(contract.booking_amount || 0) > 0 && (
                            <div className="text-[10px] text-amber-800 font-mono mt-1 font-bold">
                              เงินจอง: ฿{(contract.booking_amount || 0).toLocaleString()} บ.
                            </div>
                          )}
                        </td>

                        {/* Monthly Rent */}
                        <td className="py-3.5 px-4 text-right">
                          <div className="font-bold font-mono text-slate-900 text-sm">
                            ฿{Number(contract.monthly_rent || 0).toLocaleString()}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            มัดจำตกลง: ฿{Number(contract.security_deposit || 0).toLocaleString()}
                          </div>
                          {contract.program_type === 'program_c' && (
                            <button
                              type="button"
                              onClick={() => openInceptionModal(contract, inception)}
                              className="text-[10px] text-purple-700 font-mono font-bold mt-0.5 hover:underline cursor-pointer flex items-center justify-end gap-1 ml-auto"
                              title="คลิกดูข้อมูลการเช่า & การเงินตั้งต้น (7 รายการ)"
                            >
                              <FileCheck size={11} className="text-purple-600" />
                              ค่าสัญญา: ฿{(contract.contract_fee || 20000).toLocaleString()}
                            </button>
                          )}
                        </td>

                        {/* Booking Date / Start Date */}
                        <td className="py-3.5 px-4">
                          <div className="text-slate-700 font-mono text-[11px]">
                            จอง: {formatDateDisplay(contract.booking_date)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            เริ่มเช่า: {formatDateDisplay(contract.lease_start_date)}
                          </div>
                        </td>

                        {/* Status */}
                        <td className="py-3.5 px-4 text-center">
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                            🟡 จองเช่า (รอทำสัญญา)
                          </span>
                        </td>

                        {/* Actions */}
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              aria-label="ดูข้อมูลการเงินตั้งต้น"
                              onClick={() => openInceptionModal(contract, inception)}
                              className="p-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 font-bold transition-colors cursor-pointer border border-purple-200/60"
                              title="ดูข้อมูลการเงินตั้งต้น 7 รายการ (วันจอง เงินจอง วันสัญญา ค่าสัญญา ประกัน ล่วงหน้า)"
                            >
                              <FileCheck size={14} />
                            </button>
                            {canWriteSales && (
                              <button
                                type="button"
                                onClick={() => setContractModal({
                                  isOpen: true,
                                  lead: contract.rawLead || null,
                                  plotId: resolveCanonicalPlotId(contract.rawLead || contract, plots) || contract.plot_id,
                                  defaultMode: 'contract',
                                })}
                                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white font-bold text-xs flex items-center gap-1 shadow-xs transition-all cursor-pointer"
                                title="ทำสัญญาเช่าจริงจากข้อมูลจอง"
                              >
                                <FileText size={13} /> {RENTAL_SIGN_CONTRACT_BUTTON_LABEL}
                              </button>
                            )}
                            {canWriteSales && contract.lead_id && (
                              <button
                                type="button"
                                disabled={cancellingLeadId === contract.lead_id}
                                onClick={() => handleCancelPendingRental(contract)}
                                className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
                                title="ยกเลิกการจองเช่าและคืนแปลง"
                              >
                                {cancellingLeadId === contract.lead_id ? 'กำลังยกเลิก...' : 'ยกเลิกจอง'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={contract.id} className="hover:bg-slate-50/80 transition-colors">
                      
                      {/* Plot & Project */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <Home size={14} className="text-slate-400" />
                          <span>แปลง {contract.plot_name || contract.plot_id}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {contract.project_name}
                        </div>
                      </td>

                      {/* Tenant Info */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">
                          {contract.tenant_name}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                          {contract.tenant_phone && (
                            <a 
                              href={`tel:${contract.tenant_phone}`}
                              className="text-emerald-700 hover:underline flex items-center gap-0.5 font-mono"
                            >
                              <Phone size={11} /> {contract.tenant_phone}
                            </a>
                          )}
                          {contract.agent_name && (
                            <span className="text-slate-400">
                              (เซลล์: {contract.agent_name})
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Program Badge */}
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                          contract.program_type === 'program_a'
                            ? 'bg-blue-50 text-blue-800 border-blue-200'
                            : contract.program_type === 'program_b'
                            ? 'bg-amber-50 text-amber-800 border-amber-300'
                            : 'bg-purple-50 text-purple-800 border-purple-200'
                        }`}>
                          {programInfo.name}
                        </span>

                        {contract.program_type === 'program_b' && (contract.accumulated_savings || 0) > 0 && (
                          <div className="text-[10px] text-amber-800 font-mono mt-1 font-bold">
                            สะสมดาวน์: ฿{(contract.accumulated_savings || 0).toLocaleString()}
                          </div>
                        )}
                      </td>

                      {/* Monthly Rent */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="font-bold font-mono text-slate-900 text-sm">
                          ฿{Number(contract.monthly_rent || 0).toLocaleString()}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          ประกัน: ฿{Number(contract.security_deposit || 0).toLocaleString()}
                        </div>
                        {((effectiveContractFee > 0) || contract.program_type === 'program_c') && (
                          <button
                            type="button"
                            onClick={() => openInceptionModal(contract, inception)}
                            className="text-[10px] text-purple-700 font-mono font-bold mt-0.5 hover:underline cursor-pointer flex items-center justify-end gap-1 ml-auto"
                            title="คลิกดูข้อมูลการเช่า & การเงินตั้งต้น (7 รายการ)"
                          >
                            <FileCheck size={11} className="text-purple-600" />
                            ค่าสัญญา: ฿{effectiveContractFee.toLocaleString()}
                          </button>
                        )}
                      </td>

                      {/* Lease Duration & Expiry */}
                      <td className="py-3.5 px-4">
                        <div className="text-slate-700 font-mono text-[11px]">
                          {formatDateDisplay(contract.lease_start_date)} <span className="text-slate-400">ถึง</span> {formatDateDisplay(contract.lease_end_date)}
                        </div>
                        {['Active', 'Renewed'].includes(contract.status) && (
                          <div className={`text-[10px] font-bold mt-0.5 ${
                            daysRemaining <= 30
                              ? 'text-rose-600 animate-pulse'
                              : daysRemaining <= 60
                              ? 'text-amber-600'
                              : 'text-slate-400'
                          }`}>
                            {daysRemaining < 0
                              ? `หมดอายุแล้ว ${Math.abs(daysRemaining)} วัน`
                              : `เหลืออีก ${daysRemaining} วัน`}
                          </div>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4 text-center">
                        {isOverdue ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200 animate-pulse">
                            ⚠️ ค้างชำระ (฿{overdueAmount.toLocaleString()})
                          </span>
                        ) : isExpiring ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300">
                            ⏳ สัญญาใกล้หมด
                          </span>
                        ) : ['Active', 'Renewed'].includes(contract.status) ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 size={11} /> กำลังเช่า
                          </span>
                        ) : contract.status === 'ConvertedToBuy' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            🎉 ซื้อบ้านแล้ว
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                            {contract.status}
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          
                          {/* 📋 ข้อมูลการเช่า & การเงินตั้งต้น 7 รายการ */}
                          <button
                            type="button"
                            aria-label="ดูข้อมูลการเงินตั้งต้น"
                            onClick={() => openInceptionModal(contract, inception)}
                            className="p-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 font-bold transition-colors cursor-pointer border border-purple-200/60"
                            title="ดูข้อมูลการเงินตั้งต้น 7 รายการ (Inception Details)"
                          >
                            <FileCheck size={15} />
                          </button>

                          {/* 💳 ตารางค่างวด & รับเงิน */}
                          <button
                            type="button"
                            onClick={() => setLedgerModal({
                              isOpen: true,
                              contractId: contract.id,
                              plotId: contract.plot_id,
                              projectName: contract.project_name,
                              plot: { id: contract.plot_id, plot_name: contract.plot_name, project_name: contract.project_name },
                              lead: contract.lead_id ? { id: contract.lead_id, customer_name: contract.tenant_name, phone: contract.tenant_phone || undefined } : null
                            })}
                            className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition-colors cursor-pointer"
                            title="เปิดตารางค่างวด & บันทึกรับชำระเงิน"
                          >
                            <CreditCard size={15} className="text-emerald-700" />
                          </button>

                          {/* ⚡ ดำเนินการ (ต่อสัญญา/ซื้อบ้าน/ย้ายออก) */}
                          <button
                            type="button"
                            disabled={!canWriteSales || !['Active', 'Renewed'].includes(contract.status)}
                            onClick={() => setActionModal({
                              isOpen: true,
                              contractId: contract.id,
                              plot: { id: contract.plot_id, plot_name: contract.plot_name, project_name: contract.project_name },
                              lead: contract.lead_id ? { id: contract.lead_id, customer_name: contract.tenant_name, phone: contract.tenant_phone || undefined } as any : null
                            })}
                            className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            title="ดำเนินการ: เปลี่ยนเป็นซื้อบ้าน / ต่อสัญญา / ย้ายออก"
                          >
                            <Key size={15} className="text-amber-700" />
                          </button>

                          {/* 🔧 แจ้งซ่อมบำรุง */}
                          <button
                            type="button"
                            onClick={() => setMaintenanceModal({
                              isOpen: true,
                              plotId: contract.plot_id,
                              plotName: contract.plot_name || undefined,
                              projectName: contract.project_name,
                              lead: contract.lead_id ? { id: contract.lead_id, customer_name: contract.tenant_name, phone: contract.tenant_phone || undefined } as any : null
                            })}
                            className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition-colors cursor-pointer"
                            title="บันทึกแจ้งซ่อมระหว่างเช่า (Maintenance)"
                          >
                            <Wrench size={15} className="text-blue-700" />
                          </button>

                          {/* 📱 Mobile Portal ผู้เช่า */}
                          <button
                            type="button"
                            onClick={() => handleOpenPortal(contract)}
                            className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition-colors cursor-pointer"
                            title="เปิดดูหน้า Portal ผู้เช่า (Mobile & PromptPay QR)"
                          >
                            <Smartphone size={15} className="text-purple-700" />
                          </button>

                          {/* 🗑️ ลบข้อมูลลูกค้าที่สิ้นสุดแล้ว (เฉพาะ Admin — ห้ามใช้แทนการยกเลิกจองหรือย้ายออก) */}
                          {isAdmin && contract.lead_id && ['Cancelled', 'MovedOut'].includes(contract.status) && (
                            <button
                              type="button"
                              onClick={() => setDeleteModal({
                                isOpen: true,
                                lead: {
                                  id: contract.lead_id || '',
                                  customer_name: contract.tenant_name,
                                  interested_plot_id: contract.plot_id,
                                  interested_plot_name: contract.plot_name,
                                  project_name: contract.project_name,
                                  phone: contract.tenant_phone || ''
                                } as any
                              })}
                              className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 transition-colors cursor-pointer"
                              title="ลบข้อมูลลูกค้าที่สิ้นสุดแล้ว (Admin)"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}

                        </div>
                      </td>

                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        
        /* 📱 Grid View */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredContracts.map((contract) => {
            const programInfo = RENTAL_PROGRAM_DETAILS[contract.program_type] || RENTAL_PROGRAM_DETAILS.program_a;
            const daysRemaining = getRemainingDays(contract.lease_end_date);
            const isExpiring = ['Active', 'Renewed'].includes(contract.status) && daysRemaining <= 60 && daysRemaining >= 0;
            const overdueAmount = overdueMap[contract.id] || 0;
            const isOverdue = ['Active', 'Renewed'].includes(contract.status) && overdueAmount > 0;
            const inception = contract.inception || parseRentalInceptionDetails(contract.rawLead || contract);
            const effectiveContractFee = inception.contractFee !== null && inception.contractFee !== undefined
              ? Number(inception.contractFee)
              : (Number(contract.contract_fee || 0) > 0 ? Number(contract.contract_fee) : (contract.program_type === 'program_c' ? 20000 : 0));

            if (contract.isPendingBooking) {
              return (
                <div
                  key={contract.id}
                  className="bg-white rounded-3xl border border-amber-300 shadow-xs p-5 space-y-4 hover:shadow-md transition-shadow relative overflow-hidden flex flex-col justify-between border-t-4 border-t-amber-500"
                >
                  {/* Top Program Banner */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                        contract.program_type === 'program_a'
                          ? 'bg-blue-50 text-blue-800 border-blue-200'
                          : contract.program_type === 'program_b'
                          ? 'bg-amber-50 text-amber-900 border-amber-300'
                          : 'bg-purple-50 text-purple-800 border-purple-200'
                      }`}>
                        {programInfo.name}
                      </span>
                      <h3 className="font-black text-slate-900 text-base mt-1.5 flex items-center gap-1.5">
                        <Home size={16} className="text-amber-600" />
                        แปลง {contract.plot_name || contract.plot_id}
                      </h3>
                      <p className="text-xs text-slate-400">{contract.project_name}</p>
                    </div>

                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                      🟡 จองเช่า
                    </span>
                  </div>

                  {/* Tenant Details Box */}
                  <div className="p-3 bg-amber-50/40 rounded-2xl space-y-1.5 border border-amber-100">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                      <span>{contract.tenant_name}</span>
                      {contract.tenant_phone && (
                        <a href={`tel:${contract.tenant_phone}`} className="text-emerald-700 hover:underline flex items-center gap-1 font-mono text-[11px]">
                          <Phone size={12} /> {contract.tenant_phone}
                        </a>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-amber-200/60 font-mono">
                      <span>วันที่จอง: {formatDateDisplay(contract.booking_date)}</span>
                      <span>เริ่มเช่า: {formatDateDisplay(contract.lease_start_date)}</span>
                    </div>
                  </div>

                  {/* Financial Overview */}
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 bg-slate-50/80 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 block">ค่าเช่าตกลง</span>
                      <span className="font-black text-slate-900 font-mono text-sm">
                        ฿{Number(contract.monthly_rent || 0).toLocaleString()}
                      </span>
                      {contract.program_type === 'program_c' && (
                        <button
                          type="button"
                          onClick={() => openInceptionModal(contract, inception)}
                          className="text-[10px] text-purple-700 font-mono font-bold block mt-1 hover:underline cursor-pointer text-left"
                          title="คลิกดูข้อมูลการเช่า & การเงินตั้งต้น (7 รายการ)"
                        >
                          ค่าสัญญา: ฿{(contract.contract_fee || 20000).toLocaleString()}
                        </button>
                      )}
                    </div>

                    <div className="p-2.5 bg-amber-50/80 rounded-xl border border-amber-200">
                      <span className="text-[10px] text-amber-700 font-bold block">เงินจองเช่าที่ชำระ</span>
                      <span className="font-black font-mono text-sm text-amber-950">
                        ฿{Number(contract.booking_amount || 0).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Action Button Strip */}
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5 text-xs">
                    <button
                      type="button"
                      aria-label="ดูข้อมูลการเงินตั้งต้น"
                      onClick={() => openInceptionModal(contract, inception)}
                      className="p-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 transition-colors cursor-pointer"
                      title="ดูข้อมูลการเงินตั้งต้น 7 รายการ (Inception Details)"
                    >
                      <FileCheck size={15} />
                    </button>
                    {canWriteSales && (
                      <button
                        type="button"
                        onClick={() => setContractModal({
                          isOpen: true,
                          lead: contract.rawLead || null,
                          plotId: resolveCanonicalPlotId(contract.rawLead || contract, plots) || contract.plot_id,
                          defaultMode: 'contract',
                        })}
                        className="flex-1 py-2 px-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer shadow-xs"
                      >
                        <FileText size={14} /> {RENTAL_SIGN_CONTRACT_BUTTON_LABEL}
                      </button>
                    )}
                    {canWriteSales && contract.lead_id && (
                      <button
                        type="button"
                        disabled={cancellingLeadId === contract.lead_id}
                        onClick={() => handleCancelPendingRental(contract)}
                        className="py-2 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold transition-colors cursor-pointer disabled:opacity-50"
                        title="ยกเลิกการจองเช่าและคืนแปลง"
                      >
                        {cancellingLeadId === contract.lead_id ? 'กำลังยกเลิก...' : 'ยกเลิกจอง'}
                      </button>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={contract.id}
                className="bg-white rounded-3xl border border-slate-200/90 shadow-2xs p-5 space-y-4 hover:shadow-md transition-shadow relative overflow-hidden flex flex-col justify-between"
              >
                {/* Top Program Banner */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                      contract.program_type === 'program_a'
                        ? 'bg-blue-50 text-blue-800 border-blue-200'
                        : contract.program_type === 'program_b'
                        ? 'bg-amber-50 text-amber-900 border-amber-300'
                        : 'bg-purple-50 text-purple-800 border-purple-200'
                    }`}>
                      {programInfo.name}
                    </span>
                    <h3 className="font-black text-slate-900 text-base mt-1.5 flex items-center gap-1.5">
                      <Home size={16} className="text-amber-600" />
                      แปลง {contract.plot_name || contract.plot_id}
                    </h3>
                    <p className="text-xs text-slate-400">{contract.project_name}</p>
                  </div>

                  {/* Status Tag */}
                  <div>
                    {isOverdue ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200 animate-pulse">
                        ค้างชำระ ฿{overdueAmount.toLocaleString()}
                      </span>
                    ) : isExpiring ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300">
                        ใกล้หมดใน {daysRemaining} วัน
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {contract.status}
                      </span>
                    )}
                  </div>
                </div>

                {/* Tenant Details Box */}
                <div className="p-3 bg-slate-50 rounded-2xl space-y-1.5 border border-slate-100">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                    <span>{contract.tenant_name}</span>
                    {contract.tenant_phone && (
                      <a href={`tel:${contract.tenant_phone}`} className="text-emerald-700 hover:underline flex items-center gap-1 font-mono text-[11px]">
                        <Phone size={12} /> {contract.tenant_phone}
                      </a>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200/60 font-mono">
                    <span>สัญญา: {formatDateDisplay(contract.lease_start_date)} ~ {formatDateDisplay(contract.lease_end_date)}</span>
                    <span>({contract.lease_duration_months} ด.)</span>
                  </div>
                </div>

                {/* Financial Overview */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 bg-slate-50/80 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-400 block">ค่าเช่ารายเดือน</span>
                    <span className="font-black text-slate-900 font-mono text-sm">
                      ฿{Number(contract.monthly_rent || 0).toLocaleString()}
                    </span>
                    {((effectiveContractFee > 0) || contract.program_type === 'program_c') && (
                      <button
                        type="button"
                        onClick={() => openInceptionModal(contract, inception)}
                        className="text-[10px] text-purple-700 font-mono font-bold block mt-1 hover:underline cursor-pointer text-left"
                        title="คลิกดูข้อมูลการเช่า & การเงินตั้งต้น (7 รายการ)"
                      >
                        ค่าสัญญา: ฿{effectiveContractFee.toLocaleString()}
                      </button>
                    )}
                  </div>

                  <div className="p-2.5 bg-slate-50/80 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-400 block">
                      {contract.program_type === 'program_b' ? 'ยอดสะสมดาวน์' : 'เงินประกันการเช่า'}
                    </span>
                    <span className="font-black font-mono text-sm text-slate-900">
                      ฿{contract.program_type === 'program_b' 
                        ? Number(contract.accumulated_savings || 0).toLocaleString() 
                        : Number(contract.security_deposit || 0).toLocaleString()}
                    </span>
                  </div>
                </div>

                {/* Action Button Strip */}
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5 text-xs">
                  <button
                    type="button"
                    aria-label="ดูข้อมูลการเงินตั้งต้น"
                    onClick={() => openInceptionModal(contract, inception)}
                    className="p-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 transition-colors cursor-pointer"
                    title="ดูข้อมูลการเงินตั้งต้น 7 รายการ (Inception Details)"
                  >
                    <FileCheck size={15} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setLedgerModal({
                      isOpen: true,
                      contractId: contract.id,
                      plotId: contract.plot_id,
                      projectName: contract.project_name,
                      plot: { id: contract.plot_id, plot_name: contract.plot_name, project_name: contract.project_name },
                      lead: contract.lead_id ? { id: contract.lead_id, customer_name: contract.tenant_name, phone: contract.tenant_phone || undefined } : null
                    })}
                    className="flex-1 py-2 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer shadow-xs"
                  >
                    <CreditCard size={14} /> ตารางค่างวด
                  </button>

                  <button
                    type="button"
                    disabled={!canWriteSales || !['Active', 'Renewed'].includes(contract.status)}
                    onClick={() => setActionModal({
                      isOpen: true,
                      contractId: contract.id,
                      plot: { id: contract.plot_id, plot_name: contract.plot_name, project_name: contract.project_name },
                      lead: contract.lead_id ? { id: contract.lead_id, customer_name: contract.tenant_name, phone: contract.tenant_phone || undefined } as any : null
                    })}
                    className="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    title="ดำเนินการสัญญา (ซื้อบ้าน/ต่อสัญญา/ย้ายออก)"
                  >
                    <Key size={15} />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenPortal(contract)}
                    className="p-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 transition-colors cursor-pointer"
                    title="Portal ผู้เช่า (Mobile)"
                  >
                    <Smartphone size={15} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setMaintenanceModal({
                      isOpen: true,
                      plotId: contract.plot_id,
                      plotName: contract.plot_name || undefined,
                      projectName: contract.project_name,
                      lead: contract.lead_id ? { id: contract.lead_id, customer_name: contract.tenant_name, phone: contract.tenant_phone || undefined } as any : null
                    })}
                    className="p-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition-colors cursor-pointer"
                    title="แจ้งซ่อมบำรุง"
                  >
                    <Wrench size={15} />
                  </button>
                </div>

              </div>
            );
          })}
        </div>
      )}

      {/* 🌟 Modal 1: Rental Contract Creation */}
      {contractModal.isOpen && (
        <RentalContractModal
          isOpen={contractModal.isOpen}
          onClose={() => setContractModal({ isOpen: false, lead: null, plotId: null, defaultMode: undefined })}
          lead={contractModal.lead}
          plotId={contractModal.plotId}
          defaultMode={contractModal.defaultMode}
          projectName={selectedProject !== 'all' ? selectedProject : (contractModal.lead?.project_name || 'ไอลิน สันทราย 2')}
          user={user}
          onSaved={fetchContractsData}
        />
      )}

      {/* 🌟 Modal 2: Rental Payment Ledger */}
      {ledgerModal.isOpen && (
        <RentalPaymentLedgerModal
          isOpen={ledgerModal.isOpen}
          onClose={() => setLedgerModal({ isOpen: false })}
          contractId={ledgerModal.contractId}
          plotId={ledgerModal.plotId}
          projectName={ledgerModal.projectName || selectedProject}
          plot={ledgerModal.plot}
          lead={ledgerModal.lead}
          user={user}
          onSaved={fetchContractsData}
        />
      )}

      {/* 🌟 Modal 3: Rental Action (Convert to Buy / Renew / Move Out) */}
      {actionModal.isOpen && (
        <RentalActionModal
          isOpen={actionModal.isOpen}
          onClose={() => setActionModal({ isOpen: false })}
          contractId={actionModal.contractId}
          lead={actionModal.lead}
          plot={actionModal.plot}
          user={user}
          onSaved={fetchContractsData}
        />
      )}

      {/* 🌟 Modal 4: Rental Maintenance Tickets */}
      {maintenanceModal.isOpen && (
        <RentalMaintenanceModal
          isOpen={maintenanceModal.isOpen}
          onClose={() => setMaintenanceModal({ isOpen: false })}
          plotId={maintenanceModal.plotId}
          plotName={maintenanceModal.plotName}
          projectName={maintenanceModal.projectName || selectedProject}
          lead={maintenanceModal.lead}
          user={user}
          onSaved={fetchContractsData}
        />
      )}

      {/* 🌟 Modal 5: Tenant Portal Mobile Preview */}
      {portalModal.isOpen && (
        <TenantPortalModal
          isOpen={portalModal.isOpen}
          onClose={() => setPortalModal({ isOpen: false, contract: null, payments: [] })}
          contract={portalModal.contract}
          payments={portalModal.payments}
          onOpenMaintenance={() => {
            if (portalModal.contract) {
              setPortalModal({ isOpen: false, contract: null, payments: [] });
              setMaintenanceModal({
                isOpen: true,
                plotId: portalModal.contract.plot_id,
                plotName: portalModal.contract.plot_name,
                projectName: portalModal.contract.project_name
              });
            }
          }}
        />
      )}

      {/* 🌟 Modal 6: Admin Cascading Deletion */}
      {deleteModal.isOpen && deleteModal.lead && (
        <AdminDeleteCustomerModal
          isOpen={deleteModal.isOpen}
          onClose={() => setDeleteModal({ isOpen: false, lead: null })}
          lead={deleteModal.lead}
          user={user}
          onDeleted={fetchContractsData}
        />
      )}

      {/* 🌟 Modal 7: Rental Inception Financial Details */}
      {inceptionModal.isOpen && (
        <RentalInceptionDetailModal
          isOpen={inceptionModal.isOpen}
          onClose={() => setInceptionModal({ isOpen: false, details: null, contract: null })}
          details={inceptionModal.details}
          contract={inceptionModal.contract}
          canEdit={canWriteSales}
          onSaved={async (updatedDetails) => {
            setInceptionModal((prev) => ({
              ...prev,
              details: updatedDetails,
              contract: prev.contract
                ? {
                    ...prev.contract,
                    tenant_name: updatedDetails.tenantName || prev.contract.tenant_name,
                    monthly_rent: updatedDetails.monthlyRent ?? prev.contract.monthly_rent,
                    booking_amount: updatedDetails.bookingAmount ?? prev.contract.booking_amount,
                    contract_fee: updatedDetails.contractFee ?? prev.contract.contract_fee,
                    security_deposit: updatedDetails.securityDeposit ?? prev.contract.security_deposit,
                    advance_rent: updatedDetails.advanceRent ?? prev.contract.advance_rent,
                  }
                : null,
            }));
            await fetchContractsData(true);
          }}
        />
      )}

      {/* 🚫 Shared Cancel Rental Booking Reason Modal */}
      <CancelRentalBookingModal
        isOpen={Boolean(cancelRentalTarget)}
        lead={cancelRentalTarget}
        actorId={user?.displayName || user?.username || user?.id || 'Sales'}
        actorRole={user?.role}
        canManage={canWriteSales}
        onClose={() => setCancelRentalTarget(null)}
        onCompleted={async result => {
          if (result.shouldRefresh) {
            await fetchContractsData();
          }
          if (result.message) {
            appAlert(result.message);
          }
        }}
        onReloadRequired={async () => {
          await fetchContractsData();
        }}
      />

    </div>
  );
}
