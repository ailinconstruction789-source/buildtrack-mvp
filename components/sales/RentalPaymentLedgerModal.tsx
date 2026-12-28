"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { 
  CreditCard, 
  XCircle, 
  Calendar, 
  CheckCircle2, 
  Clock, 
  AlertCircle, 
  DollarSign, 
  PiggyBank, 
  Receipt, 
  FileText, 
  Sparkles, 
  Upload, 
  Check, 
  X, 
  User, 
  Home, 
  Eye, 
  ChevronRight,
  TrendingUp,
  AlertTriangle,
  Printer,
  Smartphone,
  Wrench,
  Image as ImageIcon,
  Trash2,
  Loader2,
  Pencil,
  Calculator
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import CurrencyInput from '@/components/ui/CurrencyInput';
import { canEditSalesRole } from '@/lib/sales/leadStage';
import { broadcastSalesSync } from '@/lib/sales/salesSyncBroadcast';
import {
  computeInclusiveDayCount,
  computeProratedRent,
  formatProratedPeriodLabel,
  saveRentalInstallmentTerms,
} from '@/lib/sales/rentalContractEdit';
import { 
  RentalContract, 
  RentalPaymentRecord, 
  RENTAL_PROGRAM_DETAILS,
  RentalReceiptData
} from '@/types/sales';
import { 
  generateMonthlyPaymentSchedule, 
  calculateRentalPaymentSummary,
  generateReceiptNumber
} from '@/lib/rentalHelper';
import RentalReceiptModal from './RentalReceiptModal';
import TenantPortalModal from './TenantPortalModal';
import RentalMaintenanceModal from './RentalMaintenanceModal';
import SalesOverlay from './SalesOverlay';

interface RentalPaymentLedgerModalProps {
  isOpen: boolean;
  onClose: () => void;
  contractId?: string | null;
  plotId?: string | null;
  projectName?: string;
  lead?: any | null;
  plot?: any | null;
  user?: any;
  onSaved?: () => void;
}

export default function RentalPaymentLedgerModal({
  isOpen,
  onClose,
  contractId,
  plotId,
  projectName = 'ไอลิน สันทราย 2',
  lead,
  plot,
  user,
  onSaved
}: RentalPaymentLedgerModalProps) {
  const [contract, setContract] = useState<RentalContract | null>(null);
  const [payments, setPayments] = useState<RentalPaymentRecord[]>([]);
  const [unlinkedPayments, setUnlinkedPayments] = useState<RentalPaymentRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const loadVersion = useRef(0);
  const busy = useRef(false);
  const saveProgress = useRef<{ period: number; completed: number; steps: (() => Promise<void>)[] } | null>(null);
  const scope = `${isOpen}:${contractId || lead?.active_rental_contract_id || ''}:${plotId || plot?.id || ''}:${lead?.id || ''}:${user?.id || user?.username || ''}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;


  // Advanced Feature Modals State
  const [receiptModalData, setReceiptModalData] = useState<RentalReceiptData | null>(null);
  const [showTenantPortal, setShowTenantPortal] = useState(false);
  const [showMaintenanceModal, setShowMaintenanceModal] = useState(false);

  // Quick Payment Dialog State
  const [paymentDialog, setPaymentDialog] = useState<{
    isOpen: boolean;
    period: any | null;
  }>({ isOpen: false, period: null });

  const [payDate, setPayDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [payAmount, setPayAmount] = useState<string>('');
  const [payMethod, setPayMethod] = useState<'transfer' | 'cash' | 'credit_card' | 'other'>('transfer');
  const [payNotes, setPayNotes] = useState<string>('');
  const [slipUrl, setSlipUrl] = useState<string>('');
  const [uploadingSlip, setUploadingSlip] = useState(false);
  const [slipUploadError, setSlipUploadError] = useState<string | null>(null);
  const [slipWarningBanner, setSlipWarningBanner] = useState<string | null>(null);
  const [autoOpenReceipt, setAutoOpenReceipt] = useState<boolean>(true);
  const [viewingSlip, setViewingSlip] = useState<{ url: string; isCash: boolean } | null>(null);
  const slipFileInputRef = useRef<HTMLInputElement | null>(null);

  // Per-Installment Edit Dialog State (e.g. prorated 1st month 24-30 Sep or fixing rent typo)
  const [editPeriodDialog, setEditPeriodDialog] = useState<{
    isOpen: boolean;
    period: RentalPaymentRecord | null;
  }>({ isOpen: false, period: null });
  const [editAmountDue, setEditAmountDue] = useState<string>('');
  const [editPeriodLabel, setEditPeriodLabel] = useState<string>('');
  const [editDueDate, setEditDueDate] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [editSyncPaidAmount, setEditSyncPaidAmount] = useState<boolean>(true);
  const [prorateStartDate, setProrateStartDate] = useState<string>('');
  const [prorateEndDate, setProrateEndDate] = useState<string>('');
  const [editPeriodSaving, setEditPeriodSaving] = useState<boolean>(false);
  const [editPeriodError, setEditPeriodError] = useState<string | null>(null);

  const canEditInstallments = user?.role != null ? canEditSalesRole(user.role) : true;

  // Contract-specific history must never merge another tenancy on the same plot.
  const fetchData = useCallback(async () => {
    const version = ++loadVersion.current;
    const requestScope = scope;
    const isCurrent = () => version === loadVersion.current && requestScope === currentScope.current;
    setLoading(true);
    setErrorMsg(null);
    try {
      const exactId = contractId || lead?.active_rental_contract_id;
      const targetPlotId = plotId || plot?.id;
      if (!exactId && !targetPlotId && !lead?.id) throw new Error('กรุณาระบุสัญญา ลูกค้า หรือแปลง');
      let query = supabase.from('rental_contracts').select('*');
      if (exactId) query = query.eq('id', exactId);
      else {
        query = query.in('status', ['Active', 'Renewed']);
        query = targetPlotId ? query.eq('plot_id', targetPlotId) : query.eq('lead_id', lead.id);
      }
      const { data: contractData, error: contractError } = await query.order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (contractError) throw contractError;
      if (!contractData?.id) throw new Error('ไม่พบสัญญาเช่า กรุณาตรวจสอบสัญญาก่อนบันทึกรับเงิน');
      const [linkedResult, unlinkedResult] = await Promise.all([
        supabase.from('rental_payments').select('*').eq('contract_id', contractData.id)
          .order('period_month', { ascending: true }),
        supabase.from('rental_payments').select('*').is('contract_id', null)
          .eq('plot_id', contractData.plot_id).eq('project_name', contractData.project_name)
          .order('period_month', { ascending: true })
      ]);
      const { data, error } = linkedResult;
      if (error) throw error;
      if (unlinkedResult.error) throw unlinkedResult.error;
      if (isCurrent()) {
        setContract(contractData);
        setPayments(generateMonthlyPaymentSchedule(contractData, data || []));
        setUnlinkedPayments(unlinkedResult.data || []);
      }
      return true;
    } catch (error) {
      if (isCurrent()) setErrorMsg(error instanceof Error ? error.message : (error as { message?: string })?.message || 'ไม่สามารถโหลดประวัติการชำระเงินได้');
      return false;
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [scope, contractId, lead?.active_rental_contract_id, lead?.id, plotId, plot?.id]);

  useEffect(() => {
    saveProgress.current = null;
    busy.current = false;
    setSubmitting(false);
    setContract(null);
    setPayments([]);
    setUnlinkedPayments([]);
    setPaymentDialog({ isOpen: false, period: null });
    setEditPeriodDialog({ isOpen: false, period: null });
    setEditPeriodError(null);
    setEditPeriodSaving(false);
    setReceiptModalData(null);
    setViewingSlip(null);
    setSlipWarningBanner(null);
    setSlipUploadError(null);
    setUploadingSlip(false);
    if (isOpen) void fetchData();
    return () => { ++loadVersion.current; };
  }, [isOpen, fetchData]);

  // Financial summary
  const summary = useMemo(() => {
    return calculateRentalPaymentSummary(payments);
  }, [payments]);

  const missingSlipPaidCount = useMemo(
    () => payments.filter(p => p.payment_status === 'Paid' && !p.slip_url).length,
    [payments]
  );

  if (!isOpen) return null;

  const currentProgram = contract ? RENTAL_PROGRAM_DETAILS[contract.program_type] : null;

  const compressSlipImage = (file: File): Promise<File> => {
    return new Promise((resolve) => {
      // Keep small crisp slips (<= 300KB) untouched; only compress large camera photos
      if (
        file.size <= 300 * 1024 ||
        typeof window === 'undefined' ||
        typeof document === 'undefined' ||
        !file.type.startsWith('image/')
      ) {
        return resolve(file);
      }
      if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        return resolve(file);
      }
      let settled = false;
      const finish = (out: File) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(fallbackTimer);
        resolve(out);
      };
      const objUrl = URL.createObjectURL(file);
      const fallbackTimer = window.setTimeout(() => {
        URL.revokeObjectURL(objUrl);
        finish(file);
      }, 3000);
      const img = new window.Image();
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        try {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (!ctx) return finish(file);
          const MAX_DIM = 1400;
          let { width, height } = img;
          if (width > MAX_DIM || height > MAX_DIM) {
            if (width > height) {
              height = Math.round((height * MAX_DIM) / width);
              width = MAX_DIM;
            } else {
              width = Math.round((width * MAX_DIM) / height);
              height = MAX_DIM;
            }
          }
          canvas.width = width;
          canvas.height = height;
          ctx.drawImage(img, 0, 0, width, height);
          const outputName = file.name.replace(/\.(heic|heif|png|webp)$/i, '.jpg');
          canvas.toBlob(
            (blob) => {
              canvas.width = 0;
              canvas.height = 0;
              if (!blob) return finish(file);
              try {
                finish(new File([blob], outputName, { type: 'image/jpeg', lastModified: Date.now() }));
              } catch {
                finish(file);
              }
            },
            'image/jpeg',
            0.78
          );
        } catch {
          finish(file);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        finish(file);
      };
      img.src = objUrl;
    });
  };

  const handleSlipFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !contract || !paymentDialog.period) return;
    if (!file.type.startsWith('image/')) {
      setSlipUploadError('รองรับเฉพาะไฟล์รูปภาพ (.jpg, .png, .webp)');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setSlipUploadError('ไฟล์รูปมีขนาดใหญ่เกิน 15MB กรุณาเลือกรูปที่เล็กลง');
      return;
    }

    const requestScope = currentScope.current;
    setUploadingSlip(true);
    setSlipUploadError(null);
    try {
      const processedFile = await compressSlipImage(file);
      const rawExt = processedFile.name.split('.').pop()?.toLowerCase() || 'jpg';
      const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : 'jpg';
      const safeContractId = String(contract.id || 'contract').replace(/[^a-zA-Z0-9-_]/g, '') || 'contract';
      const filePath = `rental-slips/${safeContractId}/period-${paymentDialog.period.period_month}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`;

      const { error: uploadError } = await supabase.storage
        .from('task_images')
        .upload(filePath, processedFile, { contentType: processedFile.type || 'image/jpeg', upsert: false });
      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase.storage.from('task_images').getPublicUrl(filePath);
      if (!publicUrlData?.publicUrl) {
        throw new Error('ไม่สามารถสร้างลิงก์รูปภาพได้');
      }
      if (requestScope === currentScope.current) {
        setSlipUrl(publicUrlData.publicUrl);
      }
    } catch (err) {
      if (requestScope === currentScope.current) {
        const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || 'อัปโหลดรูปไม่สำเร็จ กรุณาลองใหม่';
        setSlipUploadError(`อัปโหลดรูปไม่สำเร็จ: ${msg}`);
      }
    } finally {
      if (requestScope === currentScope.current) {
        setUploadingSlip(false);
      }
    }
  };

  // Open Per-Installment Edit Dialog (allows manual amount override & optional pro-rate calculation)
  const handleOpenEditPeriodDialog = (period: RentalPaymentRecord) => {
    if (loading || !contract || !canEditInstallments) return;
    setEditPeriodError(null);
    setEditPeriodDialog({ isOpen: true, period });
    setEditAmountDue(String(period.amount_due ?? contract.monthly_rent ?? 0));
    setEditPeriodLabel(period.period_label || `งวดที่ ${period.period_month}`);
    const cleanDue = String(period.due_date || new Date().toISOString().split('T')[0]).split('T')[0];
    setEditDueDate(cleanDue);
    setEditNotes(period.notes || '');
    setEditSyncPaidAmount(true);

    // Pre-fill pro-rate range from due date to end of that month for quick 1-click calculation
    const parts = cleanDue.split('-').map(Number);
    if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
      const lastDay = new Date(Date.UTC(parts[0], parts[1], 0)).getUTCDate();
      setProrateStartDate(cleanDue);
      setProrateEndDate(`${parts[0]}-${String(parts[1]).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
    } else {
      setProrateStartDate(cleanDue);
      setProrateEndDate(cleanDue);
    }
  };

  const proratePreview = useMemo(() => {
    if (!contract || !prorateStartDate || !prorateEndDate) return null;
    const span = computeInclusiveDayCount(prorateStartDate, prorateEndDate);
    if (!span) return null;
    const amount = computeProratedRent(Number(contract.monthly_rent || 0), span.days, span.daysInMonth);
    return { ...span, amount };
  }, [contract, prorateStartDate, prorateEndDate]);

  const handleApplyProrate = () => {
    if (!editPeriodDialog.period || !proratePreview) return;
    setEditAmountDue(String(proratePreview.amount));
    setEditPeriodLabel(
      formatProratedPeriodLabel(editPeriodDialog.period.period_month, prorateStartDate, prorateEndDate)
    );
    if (!editNotes.trim()) {
      setEditNotes(`คิดค่าเช่าเฉลี่ย ${proratePreview.days}/${proratePreview.daysInMonth} วัน`);
    }
  };

  const handleSaveEditPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contract || !editPeriodDialog.period || editPeriodSaving) return;
    const requestScope = currentScope.current;
    setEditPeriodSaving(true);
    setEditPeriodError(null);
    try {
      const result = await saveRentalInstallmentTerms(supabase, contract, editPeriodDialog.period, {
        amountDue: parseFloat(editAmountDue) || 0,
        periodLabel: editPeriodLabel,
        dueDate: editDueDate,
        notes: editNotes,
        syncPaidAmount: editSyncPaidAmount,
        recordedBy: user?.username || user?.displayName || user?.email || 'ทีมงาน',
      });

      if (!result.success || !result.updatedPeriod) {
        if (requestScope === currentScope.current) {
          setEditPeriodError(result.error || 'ไม่สามารถบันทึกการแก้ไขค่างวดได้');
        }
        return;
      }

      if (requestScope === currentScope.current) {
        setPayments((current) =>
          current.map((item) =>
            item.period_month === result.updatedPeriod!.period_month ? result.updatedPeriod! : item
          )
        );
        setEditPeriodDialog({ isOpen: false, period: null });
      }
      broadcastSalesSync({
        type: 'rental_payment_updated',
        projectName: contract.project_name,
        plotId: contract.plot_id,
        leadId: contract.lead_id,
      });
      await fetchData();
      onSaved?.();
    } finally {
      if (requestScope === currentScope.current) {
        setEditPeriodSaving(false);
      }
    }
  };

  // Open Payment Dialog for a specific installment
  const handleOpenPaymentDialog = (period: any) => {
    if (loading || !contract || !['Active', 'Renewed'].includes(contract.status)) return;
    if (saveProgress.current && saveProgress.current.period !== period.period_month) {
      setErrorMsg('กรุณาบันทึกส่วนที่เหลือของค่างวดเดิมให้ครบก่อน');
      return;
    }
    setPaymentDialog({ isOpen: true, period });
    setPayDate(period.paid_date ? period.paid_date.split('T')[0] : new Date().toISOString().split('T')[0]);
    setPayAmount((period.amount_paid > 0 ? period.amount_paid : period.amount_due).toString());
    setPayMethod(period.payment_method || 'transfer');
    setPayNotes(period.notes || '');
    setSlipUrl(period.slip_url || '');
    setSlipUploadError(null);
    setAutoOpenReceipt(true);
  };

  // Resume after an acknowledged primary payment write; do not insert it again.
  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentDialog.period || !contract || busy.current || loading) return;
    const requestScope = currentScope.current;
    const period = paymentDialog.period;
    if (saveProgress.current && saveProgress.current.period !== period.period_month) {
      setErrorMsg('กรุณาบันทึกส่วนที่เหลือของค่างวดเดิมให้ครบก่อน');
      return;
    }
    busy.current = true;
    setSubmitting(true);
    setErrorMsg(null);
    let progress = saveProgress.current;
    try {
      if (!progress) {
        const parsedAmount = parseFloat(payAmount) || 0;
        const now = new Date().toISOString();
        const isPaid = parsedAmount >= period.amount_due;
        const savingsNum = contract.program_type === 'program_b' && isPaid ? contract.savings_per_month || 5000 : 0;
        const statusValue = isPaid ? 'Paid' : parsedAmount > 0 || period.due_date >= now.split('T')[0] ? 'Pending' : 'Overdue';
        const payload = {
          contract_id: contract.id, lead_id: contract.lead_id || null,
          plot_id: contract.plot_id, plot_name: contract.plot_name || contract.plot_id,
          project_name: contract.project_name, tenant_name: contract.tenant_name,
          period_month: period.period_month, period_label: period.period_label,
          due_date: period.due_date, amount_due: period.amount_due, amount_paid: parsedAmount,
          savings_amount: savingsNum, paid_date: parsedAmount > 0 ? payDate + 'T12:00:00Z' : null,
          payment_status: statusValue, payment_method: payMethod, slip_url: slipUrl.trim() || null,
          notes: payNotes.trim() || null, recorded_by: user?.username || user?.email || 'ทีมงาน', updated_at: now
        };
        const steps: (() => Promise<void>)[] = [async () => {
          const query = period.id
            ? supabase.from('rental_payments').update(payload).eq('id', period.id).eq('contract_id', contract.id)
            : supabase.from('rental_payments').insert([{ ...payload, created_at: now }]);
          const { data, error } = await query.select('id').single();
          if (error) throw error;
          if (!data?.id) throw new Error('ไม่พบค่างวดที่บันทึกได้');
          if (requestScope === currentScope.current) {
            setPayments(current => current.map(item => item.period_month === period.period_month
              ? { ...item, ...payload, id: data.id, payment_status: statusValue as RentalPaymentRecord['payment_status'] }
              : item));
          }
        }];
        if (contract.program_type === 'program_b') {
          let totalSavings = 0;
          steps.push(async () => {
            const { data, error } = await supabase.from('rental_payments').select('savings_amount, payment_status')
              .eq('payment_status', 'Paid').eq('contract_id', contract.id);
            if (error) throw error;
            totalSavings = (data || []).reduce((sum, item) => sum + Number(item.savings_amount || 0), 0);
          });
          steps.push(async () => {
            const { data, error } = await supabase.from('rental_contracts').update({ accumulated_savings: totalSavings })
              .eq('id', contract.id).select('id').single();
            if (error) throw error;
            if (!data?.id) throw new Error('อัปเดตยอดสะสมของสัญญาไม่สำเร็จ');
          });
          if (contract.lead_id) steps.push(async () => {
            const { data, error } = await supabase.from('leads').update({ rental_accumulated_savings: totalSavings })
              .eq('id', contract.lead_id!).select('id').single();
            if (error) throw error;
            if (!data?.id) throw new Error('อัปเดตยอดสะสมของลูกค้าไม่สำเร็จ');
          });
        }
        progress = { period: period.period_month, completed: 0, steps };
        saveProgress.current = progress;
      }
      while (progress.completed < progress.steps.length) {
        if (requestScope !== currentScope.current) return;
        await progress.steps[progress.completed]();
        progress.completed++;
      }
      if (requestScope !== currentScope.current) return;
      saveProgress.current = null;
      const parsedFinalAmount = parseFloat(payAmount) || 0;
      const isFinalPaid = parsedFinalAmount >= period.amount_due;
      const savedWithoutSlip = parsedFinalAmount > 0 && !slipUrl.trim();
      const savedAsCash = payMethod === 'cash';
      const savedPeriodForReceipt: RentalPaymentRecord = {
        ...period,
        contract_id: contract.id,
        amount_paid: parsedFinalAmount,
        savings_amount: contract.program_type === 'program_b' && isFinalPaid ? contract.savings_per_month || 5000 : 0,
        paid_date: parsedFinalAmount > 0 ? payDate + 'T12:00:00Z' : null,
        payment_status: isFinalPaid ? 'Paid' : period.payment_status,
        payment_method: payMethod,
        slip_url: slipUrl.trim() || null,
        notes: payNotes.trim() || null,
      };
      setPaymentDialog({ isOpen: false, period: null });
      if (savedWithoutSlip) {
        setSlipWarningBanner(
          savedAsCash
            ? `บันทึกค่างวด ${period.period_label} แล้ว แต่ยังไม่มีรูปหลักฐานการรับเงินสด (กดปุ่ม "แก้ไข / สลิป" เพื่ออัปโหลดแนบภายหลังได้)`
            : `บันทึกค่างวด ${period.period_label} แล้ว แต่ยังไม่มีสลิปการโอน (กดปุ่ม "แก้ไข / สลิป" เพื่ออัปโหลดแนบภายหลังได้)`
        );
      } else {
        setSlipWarningBanner(null);
      }
      const refreshed = await fetchData();
      if (!refreshed) {
        setErrorMsg('บันทึกค่างวดสำเร็จแล้ว แต่โหลดประวัติล่าสุดไม่สำเร็จ กรุณาปิดแล้วเปิดตารางใหม่ ไม่ต้องบันทึกซ้ำ');
      } else if (isFinalPaid && autoOpenReceipt) {
        handleOpenReceipt(savedPeriodForReceipt);
      }
      onSaved?.();
    } catch (error) {
      if (requestScope === currentScope.current) {
        const detail = error instanceof Error ? error.message : (error as { message?: string })?.message || 'บันทึกการชำระเงินไม่สำเร็จ';
        if (progress && progress.completed > 0) {
          setErrorMsg('บันทึกค่างวดแล้ว แต่ข้อมูลประกอบยังไม่ครบ: ' + detail + ' กดบันทึกอีกครั้งเพื่อทำเฉพาะส่วนที่เหลือ');
        } else {
          saveProgress.current = null;
          setErrorMsg(detail);
        }
      }
    } finally {
      if (requestScope === currentScope.current) {
        busy.current = false;
        setSubmitting(false);
      }
    }
  };

  // Open Receipt / Invoice Modal
  const handleOpenReceipt = (period: RentalPaymentRecord) => {
    if (!contract) return;
    const isPaid = period.payment_status === 'Paid';
    const rcNo = generateReceiptNumber(isPaid ? 'receipt' : 'invoice', period.period_month, contract.plot_name || contract.plot_id);
    const receiptData: RentalReceiptData = {
      contractId: contract.id,
      receiptNo: rcNo,
      receiptType: isPaid ? 'receipt' : 'invoice',
      issueDate: isPaid && period.paid_date ? period.paid_date.split('T')[0] : new Date().toISOString().split('T')[0],
      dueDate: period.due_date,
      projectName: contract.project_name || projectName,
      plotName: contract.plot_name || contract.plot_id,
      houseNumber: contract.house_number || undefined,
      tenantName: contract.tenant_name,
      billingTenantName: contract.billing_tenant_name || undefined,
      tenantPhone: contract.tenant_phone || undefined,
      tenantAddress: contract.tenant_address || undefined,
      tenantTaxId: contract.tenant_tax_id || undefined,
      periodLabel: period.period_label,
      programName: currentProgram?.name || 'เช่าบ้าน',
      programCode: currentProgram?.code || 'A',
      rentAmount: period.amount_due,
      withholdingTaxMode: contract.withholding_tax_mode || 'none',
      savingsAmount: period.savings_amount,
      totalAmount: period.amount_due,
      paidAmount: isPaid ? (period.amount_paid || period.amount_due) : undefined,
      amountReceived: isPaid ? (period.amount_paid || period.amount_due) : (period.amount_paid || 0),
      paymentMethod: period.payment_method || 'transfer',
      paymentStatus: period.payment_status as any,
      agentName: user?.username || contract.agent_name || 'ตัวแทนโครงการ',
      notes: contract.invoice_remarks || period.notes || undefined,
    };
    setReceiptModalData(receiptData);
  };

  return (
    <SalesOverlay className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto animate-fade-in">
      <div className="bg-white rounded-3xl max-w-4xl w-full shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-950 text-white px-6 py-5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-500/20 text-cyan-300 rounded-2xl border border-cyan-400/30">
              <CreditCard size={22} className="animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-black text-lg text-white">
                  💳 ตารางติดตามการจ่ายค่าเช่ารายเดือน
                </h3>
                {currentProgram && (
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${currentProgram.badgeColor}`}>
                    {currentProgram.name}
                  </span>
                )}
                <span className="text-[10px] bg-cyan-400/20 text-cyan-200 font-bold px-2 py-0.5 rounded-full border border-cyan-400/30">
                  แปลง {contract?.plot_name || contract?.plot_id}
                </span>
              </div>
              <p className="text-xs text-blue-200/80 mt-0.5">
                ผู้เช่า: <b className="text-white">{contract?.tenant_name}</b> ({contract?.tenant_phone || 'ไม่มีเบอร์'}) • ค่าเช่า ฿{Number(contract?.monthly_rent || 0).toLocaleString()} บ./เดือน
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMaintenanceModal(true)}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-cyan-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Wrench size={14} /> แจ้งซ่อม
            </button>
            <button
              type="button"
              onClick={() => setShowTenantPortal(true)}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            >
              <Smartphone size={14} /> หน้าดูผู้เช่า
            </button>
            <button 
              type="button" 
              onClick={onClose} 
              className="text-white/70 hover:text-white transition-colors cursor-pointer p-1"
            >
              <XCircle size={22} />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl flex items-center gap-2 font-medium text-xs">
              <AlertCircle size={16} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {unlinkedPayments.length > 0 && (
            <details className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs">
              <summary className="font-bold text-amber-900 cursor-pointer">
                ประวัติเดิมที่ยังไม่ระบุสัญญา ({unlinkedPayments.length}) — อ่านอย่างเดียว
              </summary>
              <p className="text-amber-800 mt-2">รายการของแปลงและโครงการเดียวกัน ยังไม่ยืนยันว่าเป็นสัญญานี้ จึงแสดงแยกและไม่รวมยอดของสัญญาปัจจุบัน</p>
              <div className="overflow-x-auto mt-2">
                <table className="w-full text-left">
                  <thead><tr><th>ผู้เช่า</th><th>งวด</th><th>วันที่รับเงิน</th><th>ยอดรับ</th><th>สถานะ</th></tr></thead>
                  <tbody>{unlinkedPayments.map((item, index) => (
                    <tr key={item.id || index}>
                      <td>{item.tenant_name || '-'}</td><td>{item.period_label || item.period_month}</td>
                      <td>{item.paid_date?.split('T')[0] || '-'}</td>
                      <td>{Number(item.amount_paid || 0).toLocaleString()}</td><td>{item.payment_status}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </details>
          )}

          {/* 📊 KPI Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {/* Paid Count */}
            <div className="p-3.5 bg-emerald-50/80 border border-emerald-200 rounded-2xl">
              <div className="flex items-center justify-between text-[11px] font-bold text-emerald-800 mb-1">
                <span>ชำระแล้ว (Paid)</span>
                <CheckCircle2 size={15} className="text-emerald-600" />
              </div>
              <div className="text-xl font-black text-emerald-950 font-mono">
                {summary.paidPeriods} <span className="text-xs font-normal text-emerald-700">/ {summary.totalPeriods} งวด</span>
              </div>
              <div className="text-[10px] text-emerald-700 mt-0.5">
                ยอดรับแล้ว: ฿{summary.totalAmountPaid.toLocaleString()} บ.
              </div>
            </div>

            {/* Pending Count */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                <span>รอชำระ (Pending)</span>
                <Clock size={15} className="text-slate-500" />
              </div>
              <div className="text-xl font-black text-slate-900 font-mono">
                {summary.pendingPeriods} <span className="text-xs font-normal text-slate-500">งวด</span>
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                คงเหลือ: ฿{summary.totalRemaining.toLocaleString()} บ.
              </div>
            </div>

            {/* Overdue Count */}
            <div className={`p-3.5 rounded-2xl border ${
              summary.hasOverdue 
                ? 'bg-rose-50 border-rose-200 text-rose-900' 
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}>
              <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                <span className={summary.hasOverdue ? 'text-rose-700' : 'text-slate-700'}>
                  ค้างชำระ (Overdue)
                </span>
                <AlertTriangle size={15} className={summary.hasOverdue ? 'text-rose-600 animate-pulse' : 'text-slate-400'} />
              </div>
              <div className={`text-xl font-black font-mono ${summary.hasOverdue ? 'text-rose-700' : 'text-slate-900'}`}>
                {summary.overduePeriods} <span className="text-xs font-normal">งวด</span>
              </div>
              <div className={`text-[10px] mt-0.5 ${summary.hasOverdue ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
                {summary.hasOverdue ? '⚠️ มีงวดเกินกำหนดชำระ' : 'สถานะปกติ ไม่มีค้าง'}
              </div>
            </div>

            {/* Program B Savings or Program C Discount */}
            <div className="p-3.5 bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-200 rounded-2xl">
              <div className="flex items-center justify-between text-[11px] font-bold text-amber-900 mb-1">
                <span>เงินออมสะสม (แบบ B)</span>
                <PiggyBank size={15} className="text-amber-600" />
              </div>
              <div className="text-xl font-black text-amber-950 font-mono">
                ฿{summary.totalAccumulatedSavings.toLocaleString()}
              </div>
              <div className="text-[10px] text-amber-700 mt-0.5">
                {contract?.program_type === 'program_b' ? 'สะสม +5,000 บ./งวดที่จ่าย' : 'โปรแกรม A / C'}
              </div>
            </div>
          </div>

          {/* ⚠️ Missing Slip Warning Banner (Post-save or Persistent for Paid Periods without Slip) */}
          {(slipWarningBanner || missingSlipPaidCount > 0) && (
            <div
              role="status"
              className="p-3 bg-amber-50 border border-amber-300 rounded-2xl flex items-start justify-between gap-3 text-xs text-amber-950"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  {slipWarningBanner && (
                    <div className="font-bold text-amber-950">{slipWarningBanner}</div>
                  )}
                  {missingSlipPaidCount > 0 && (
                    <div className="font-semibold text-amber-800">
                      ⚠️ มีค่างวดที่ชำระแล้วแต่ยังไม่มีสลิป/รูปรับเงินจำนวน <span className="font-black">{missingSlipPaidCount} งวด</span> — กดปุ่ม &ldquo;แก้ไข / สลิป&rdquo; เพื่ออัปโหลดแนบภายหลังได้
                    </div>
                  )}
                </div>
              </div>
              {slipWarningBanner && (
                <button
                  type="button"
                  onClick={() => setSlipWarningBanner(null)}
                  className="text-amber-600 hover:text-amber-900 p-0.5 cursor-pointer shrink-0"
                  aria-label="ปิดแจ้งเตือนสลิป"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          )}

          {/* 📋 Monthly Installment Table */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
            <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
              <h4 className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                <Receipt size={14} className="text-blue-600" />
                รายการค่างวดสัญญาเช่า (ทั้งหมด {summary.totalPeriods} งวด)
              </h4>
              <span className="text-[11px] text-slate-500">
                กำหนดชำระทุกวันที่ {contract?.lease_start_date ? new Date(contract.lease_start_date).getDate() : 1} ของเดือน
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100/70 text-slate-600 font-bold border-b border-slate-200 text-[11px]">
                  <tr>
                    <th className="px-3.5 py-2.5">งวดที่ / เดือน</th>
                    <th className="px-3.5 py-2.5">วันครบกำหนด (Due Date)</th>
                    <th className="px-3.5 py-2.5">ยอดค่าเช่า</th>
                    {contract?.program_type === 'program_b' && (
                      <th className="px-3.5 py-2.5 text-amber-800">เงินสะสมดาวน์</th>
                    )}
                    <th className="px-3.5 py-2.5">วันที่ชำระจริง</th>
                    <th className="px-3.5 py-2.5">สถานะ</th>
                    <th className="px-3.5 py-2.5 text-right">ดำเนินการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((period) => {
                    const isPaid = period.payment_status === 'Paid';
                    const isOverdue = period.payment_status === 'Overdue';

                    return (
                      <tr 
                        key={period.period_month} 
                        className={`hover:bg-slate-50/80 transition-colors ${
                          isOverdue ? 'bg-rose-50/40' : (isPaid ? 'bg-emerald-50/20' : '')
                        }`}
                      >
                        {/* Period Label */}
                        <td className="px-3.5 py-3 font-bold text-slate-900">
                          {period.period_label}
                        </td>

                        {/* Due Date */}
                        <td className="px-3.5 py-3 text-slate-600 font-mono">
                          {period.due_date}
                        </td>

                        {/* Amount Due */}
                        <td className="px-3.5 py-3 font-mono font-bold text-slate-800">
                          <div className="flex items-center gap-1.5">
                            <span>฿{Number(period.amount_due).toLocaleString()}</span>
                            {contract && Math.abs(Number(period.amount_due) - Number(contract.monthly_rent || 0)) >= 0.01 && (
                              <span
                                className="px-1.5 py-0.5 rounded-md text-[9px] font-sans font-bold bg-amber-100 text-amber-800 border border-amber-200"
                                title={`ปรับยอดเฉพาะงวด (ค่าเช่าปกติ ฿${Number(contract.monthly_rent || 0).toLocaleString()} บ./ด.)`}
                              >
                                ปรับยอด
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Program B Savings */}
                        {contract?.program_type === 'program_b' && (
                          <td className="px-3.5 py-3 font-mono font-bold text-amber-700">
                            {isPaid ? `+฿${Number(period.savings_amount || 5000).toLocaleString()}` : '-'}
                          </td>
                        )}

                        {/* Paid Date */}
                        <td className="px-3.5 py-3 text-slate-600">
                          {period.paid_date ? (
                            <span className="font-mono text-emerald-700 font-bold">
                              {new Date(period.paid_date).toLocaleDateString('th-TH')}
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>

                        {/* Payment Status Badge */}
                        <td className="px-3.5 py-3">
                          {isPaid ? (
                            <div className="flex flex-col items-start gap-1">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                <CheckCircle2 size={11} /> ชำระแล้ว
                              </span>
                              {!period.slip_url ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                  <AlertTriangle size={10} /> {period.payment_method === 'cash' ? 'ยังไม่มีรูปรับเงิน' : 'ยังไม่มีสลิป'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                  <ImageIcon size={10} /> {period.payment_method === 'cash' ? 'มีรูปรับเงินแล้ว' : 'มีสลิปแล้ว'}
                                </span>
                              )}
                            </div>
                          ) : isOverdue ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 animate-pulse">
                              <AlertTriangle size={11} /> ค้างชำระ / เกินกำหนด
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              <Clock size={11} /> รอชำระ
                            </span>
                          )}
                        </td>

                        {/* Action Buttons */}
                        <td className="px-3.5 py-3 text-right space-x-1.5 whitespace-nowrap">
                          {period.slip_url && (
                            <button
                              type="button"
                              onClick={() => setViewingSlip({ url: period.slip_url || '', isCash: period.payment_method === 'cash' })}
                              className="p-1 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                              title={period.payment_method === 'cash' ? 'ดูรูปหลักฐานการรับเงินสด' : 'ดูสลิปการโอน'}
                            >
                              <Eye size={15} />
                            </button>
                          )}
                          {canEditInstallments && contract && ['Active', 'Renewed'].includes(contract.status) && (
                            <button
                              type="button"
                              disabled={loading}
                              aria-label={`แก้ไขค่างวด ${period.period_label}`}
                              onClick={() => handleOpenEditPeriodDialog(period)}
                              className="px-2 py-1 text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-xl text-xs font-bold transition-colors cursor-pointer border border-amber-200 inline-flex items-center gap-1 disabled:opacity-50"
                              title="แก้ไขยอดค่าเช่า / ช่วงวันที่ของงวดนี้"
                            >
                              <Pencil size={12} /> แก้ยอด
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenReceipt(period)}
                            className="px-2.5 py-1 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl text-xs font-bold transition-colors cursor-pointer border border-indigo-200 inline-flex items-center gap-1"
                            title={isPaid ? 'พิมพ์ใบเสร็จรับเงิน' : 'ออกใบแจ้งหนี้ค่าเช่า'}
                          >
                            <Printer size={12} /> {isPaid ? 'ใบเสร็จ' : 'ใบแจ้งหนี้'}
                          </button>
                          <button
                            type="button"
                            disabled={loading || !contract || !['Active', 'Renewed'].includes(contract.status)}
                            onClick={() => handleOpenPaymentDialog(period)}
                            className={`px-3 py-1 rounded-xl font-bold text-xs shadow-2xs transition-all cursor-pointer ${
                              isPaid
                                ? 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                                : isOverdue
                                  ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-600/20'
                                  : 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/20'
                            }`}
                          >
                            {isPaid ? 'แก้ไข / สลิป' : '+ บันทึกรับเงิน'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-xs text-slate-500">
            ระบบจะอัปเดตเงินออมสะสมและประวัติใน Supabase อัตโนมัติทุกครั้งที่บันทึก
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs transition-colors cursor-pointer"
          >
            ปิดหน้าต่าง
          </button>
        </div>

        {/* 💳 Quick Payment Record Dialog */}
        {paymentDialog.isOpen && paymentDialog.period && (
          <SalesOverlay className="fixed inset-0 z-[350] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
            <div className="bg-white rounded-2xl max-w-md w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden my-auto">
              <div className="bg-gradient-to-r from-blue-900 to-indigo-900 text-white p-4 flex items-center justify-between shrink-0">
                <div>
                  <h4 className="font-bold text-sm text-white flex items-center gap-1.5">
                    <Receipt size={16} /> บันทึกรับเงินค่าเช่า: {paymentDialog.period.period_label}
                  </h4>
                  <p className="text-[11px] text-blue-200/80 mt-0.5">
                    แปลง {contract?.plot_name || contract?.plot_id} ({contract?.tenant_name})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPaymentDialog({ isOpen: false, period: null })}
                  className="text-white/70 hover:text-white cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSavePayment} className="p-5 space-y-3.5 text-xs overflow-y-auto flex-1">
                {/* Due Date & Expected Rent */}
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex justify-between items-center text-xs">
                  <div>
                    <span className="text-[10px] text-slate-500 block">วันครบกำหนด (Due Date)</span>
                    <span className="font-bold text-slate-800 font-mono">{paymentDialog.period.due_date}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 block">ค่าเช่าที่ต้องชำระ</span>
                    <span className="font-black text-blue-700 font-mono">฿{Number(paymentDialog.period.amount_due).toLocaleString()} บ.</span>
                  </div>
                </div>

                {/* Paid Date */}
                <div>
                  <label className="block text-slate-700 font-bold mb-1">วันที่รับชำระจริง *</label>
                  <input
                        disabled={submitting || (saveProgress.current?.completed || 0) > 0}
                    type="date"
                    required
                    value={payDate}
                    onChange={e => setPayDate(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                {/* Amount Paid */}
                <div>
                  <label className="block text-slate-700 font-bold mb-1">จำนวนเงินที่ได้รับ (บาท) *</label>
                  <CurrencyInput
                    disabled={submitting || (saveProgress.current?.completed || 0) > 0}
                    required
                    value={payAmount}
                    onValueChange={setPayAmount}
                    placeholder="เช่น 15,000"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-black text-sm text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono"
                  />
                </div>

                {/* Payment Method */}
                <div>
                  <label className="block text-slate-700 font-bold mb-1">ช่องทางการชำระเงิน *</label>
                  <select
                        disabled={submitting || (saveProgress.current?.completed || 0) > 0}
                    value={payMethod}
                    onChange={e => setPayMethod(e.target.value as any)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  >
                    <option value="transfer">โอนเงินผ่านบัญชีธนาคาร (Transfer)</option>
                    <option value="cash">เงินสด (Cash)</option>
                    <option value="credit_card">บัตรเครดิต (Credit Card)</option>
                    <option value="other">อื่นๆ (Other)</option>
                  </select>
                </div>

                {/* Slip / Cash Proof Image Upload + URL fallback */}
                <div className="space-y-2">
                  <label className="block text-slate-700 font-bold">
                    {payMethod === 'cash'
                      ? 'รูปหลักฐานการรับเงินสด (อัปโหลดรูป)'
                      : 'รูปสลิปการโอน / หลักฐานชำระเงิน (อัปโหลดรูป)'}
                  </label>

                  <input
                    ref={slipFileInputRef}
                    type="file"
                    accept="image/*"
                    aria-label={payMethod === 'cash' ? 'อัปโหลดรูปหลักฐานการรับเงินสด' : 'อัปโหลดรูปสลิปการโอน'}
                    disabled={submitting || uploadingSlip || (saveProgress.current?.completed || 0) > 0}
                    onChange={handleSlipFileUpload}
                    className="hidden"
                  />

                  {slipUrl.trim() ? (
                    <div className="p-2.5 bg-emerald-50/60 border border-emerald-200 rounded-xl space-y-2">
                      <div className="relative bg-white border border-slate-200 rounded-lg overflow-hidden flex items-center justify-center p-1.5">
                        <img
                          src={slipUrl}
                          alt={payMethod === 'cash' ? 'รูปหลักฐานการรับเงินสด' : 'รูปสลิปการโอน'}
                          className="max-h-36 w-auto object-contain rounded"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-emerald-800 flex items-center gap-1">
                          <CheckCircle2 size={13} className="text-emerald-600" />
                          {payMethod === 'cash' ? 'แนบรูปหลักฐานรับเงินสดแล้ว' : 'แนบสลิปเรียบร้อยแล้ว'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingSlip({ url: slipUrl, isCash: payMethod === 'cash' })}
                            className="px-2 py-1 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 text-blue-700 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye size={12} /> ดูเต็ม
                          </button>
                          <button
                            type="button"
                            disabled={submitting || uploadingSlip || (saveProgress.current?.completed || 0) > 0}
                            onClick={() => slipFileInputRef.current?.click()}
                            className="px-2 py-1 rounded-lg bg-white hover:bg-indigo-50 border border-slate-200 text-indigo-700 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Upload size={12} /> เปลี่ยนรูป
                          </button>
                          <button
                            type="button"
                            disabled={submitting || uploadingSlip || (saveProgress.current?.completed || 0) > 0}
                            onClick={() => setSlipUrl('')}
                            className="px-2 py-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 text-rose-600 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            title="ลบรูป"
                          >
                            <Trash2 size={12} /> ลบ
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={submitting || uploadingSlip || (saveProgress.current?.completed || 0) > 0}
                        onClick={() => slipFileInputRef.current?.click()}
                        className="w-full py-3 px-3 border-2 border-dashed border-blue-300 hover:border-blue-500 bg-blue-50/40 hover:bg-blue-50 rounded-xl text-blue-800 font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {uploadingSlip ? (
                          <>
                            <Loader2 size={15} className="animate-spin text-blue-600" />
                            <span>กำลังอัปโหลดรูป...</span>
                          </>
                        ) : (
                          <>
                            <Upload size={15} className="text-blue-600" />
                            <span>
                              {payMethod === 'cash'
                                ? 'อัปโหลดรูปหลักฐานการรับเงินสด'
                                : 'อัปโหลดรูปสลิปการโอน'}
                            </span>
                          </>
                        )}
                      </button>

                      <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xl flex items-start gap-2 text-[11px] text-amber-900 font-semibold">
                        <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                        <span>
                          {payMethod === 'cash'
                            ? 'แจ้งเตือน: ยังไม่มีรูปหลักฐานการรับเงินสด (สามารถบันทึกก่อนแล้วมาแนบรูปภายหลังได้)'
                            : 'แจ้งเตือน: ยังไม่มีสลิปการโอน (สามารถบันทึกก่อนแล้วมาแนบสลิปภายหลังได้)'}
                        </span>
                      </div>
                    </>
                  )}

                  {slipUploadError && (
                    <div role="alert" className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-[11px] font-bold text-rose-700">
                      {slipUploadError}
                    </div>
                  )}

                  <input
                    disabled={submitting || uploadingSlip || (saveProgress.current?.completed || 0) > 0}
                    type="url"
                    value={slipUrl}
                    onChange={e => setSlipUrl(e.target.value)}
                    placeholder="หรือวางลิงก์รูปภาพสลิป / หลักฐาน (https://...)"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-1.5 font-medium text-[11px] focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono text-slate-600"
                  />
                </div>

                {/* Notes */}
                <div>
                  <label className="block text-slate-700 font-bold mb-1">หมายเหตุเพิ่มเติม</label>
                  <input
                        disabled={submitting || (saveProgress.current?.completed || 0) > 0}
                    type="text"
                    value={payNotes}
                    onChange={e => setPayNotes(e.target.value)}
                    placeholder="เช่น ชำระตรงเวลา, บัญชีกสิกรไทย"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-medium text-xs focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                {/* Auto-open Official Receipt toggle */}
                <label className="flex items-center gap-2 p-2.5 bg-indigo-50/70 border border-indigo-200/80 rounded-xl cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoOpenReceipt}
                    disabled={submitting || uploadingSlip || (saveProgress.current?.completed || 0) > 0}
                    onChange={e => setAutoOpenReceipt(e.target.checked)}
                    className="w-4 h-4 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                  />
                  <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                    <Printer size={13} className="text-indigo-600 shrink-0" />
                    ออกใบเสร็จรับเงินทันทีหลังบันทึก (เมื่อชำระครบ)
                  </span>
                </label>

                {/* Actions */}
                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentDialog({ isOpen: false, period: null })}
                    className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || uploadingSlip || loading}
                    className="flex-1 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold rounded-xl shadow-md transition-all cursor-pointer disabled:opacity-50"
                  >
                    {uploadingSlip ? 'กำลังอัปโหลดรูป...' : submitting ? 'กำลังบันทึก...' : '✓ บันทึกรับเงิน'}
                  </button>
                </div>
              </form>
            </div>
          </SalesOverlay>
        )}

        {/* ✏️ Sub-Modal: Edit Specific Installment Amount / Label / Due Date */}
        {editPeriodDialog.isOpen && editPeriodDialog.period && contract && (
          <SalesOverlay
            className="fixed inset-0 z-[360] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-fade-in"
            onClick={() => { if (!editPeriodSaving) setEditPeriodDialog({ isOpen: false, period: null }); }}
          >
            <div
              className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-gradient-to-r from-amber-600 to-orange-600 px-5 py-4 flex items-center justify-between text-white">
                <div>
                  <h4 className="font-black text-sm flex items-center gap-1.5">
                    <Pencil size={15} /> แก้ไขค่างวด: งวดที่ {editPeriodDialog.period.period_month}
                  </h4>
                  <p className="text-[11px] text-amber-100 mt-0.5">
                    ค่าเช่าปกติตามสัญญา: ฿{Number(contract.monthly_rent || 0).toLocaleString()} บ./เดือน
                  </p>
                </div>
                <button
                  type="button"
                  disabled={editPeriodSaving}
                  onClick={() => setEditPeriodDialog({ isOpen: false, period: null })}
                  className="text-white/80 hover:text-white cursor-pointer disabled:opacity-50"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveEditPeriod} className="p-5 space-y-3.5 text-xs max-h-[78vh] overflow-y-auto">
                {editPeriodError && (
                  <div role="alert" className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 font-bold flex items-center gap-2">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>{editPeriodError}</span>
                  </div>
                )}

                {/* Optional Pro-rate Helper (e.g. 24-30 Sep = 7/30 days) */}
                <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-indigo-950 text-[11px] flex items-center gap-1">
                      <Calculator size={13} className="text-indigo-600" />
                      ตัวช่วยคิดค่าเช่าเฉลี่ยรายวัน (ไม่บังคับ)
                    </span>
                    {proratePreview && (
                      <span className="text-[10px] font-black text-indigo-700 bg-white px-2 py-0.5 rounded-full border border-indigo-200">
                        {proratePreview.days}/{proratePreview.daysInMonth} วัน = ฿{proratePreview.amount.toLocaleString()}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="prorate-start-date" className="block text-[10px] font-bold text-indigo-900 mb-0.5">
                        วันเริ่มอยู่จริง
                      </label>
                      <input
                        id="prorate-start-date"
                        type="date"
                        disabled={editPeriodSaving}
                        value={prorateStartDate}
                        onChange={(e) => setProrateStartDate(e.target.value)}
                        className="w-full bg-white border border-indigo-200 rounded-lg px-2 py-1.5 text-[11px] font-mono text-slate-800"
                      />
                    </div>
                    <div>
                      <label htmlFor="prorate-end-date" className="block text-[10px] font-bold text-indigo-900 mb-0.5">
                        ถึงวันที่
                      </label>
                      <input
                        id="prorate-end-date"
                        type="date"
                        disabled={editPeriodSaving}
                        value={prorateEndDate}
                        onChange={(e) => setProrateEndDate(e.target.value)}
                        className="w-full bg-white border border-indigo-200 rounded-lg px-2 py-1.5 text-[11px] font-mono text-slate-800"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={editPeriodSaving || !proratePreview}
                    onClick={handleApplyProrate}
                    className="w-full py-1.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] transition-colors cursor-pointer disabled:opacity-40"
                  >
                    ⚡ นำยอดเฉลี่ยรายวัน + ช่วงวันที่ใส่ในช่องด้านล่าง
                  </button>
                </div>

                {/* Manual Rent Amount for This Period */}
                <div>
                  <label htmlFor="edit-period-amount-due" className="block text-slate-800 font-bold mb-1">
                    ยอดค่าเช่างวดนี้ (บาท) * <span className="text-[10px] font-normal text-slate-500">(กรอกเลขเองได้อิสระ)</span>
                  </label>
                  <CurrencyInput
                    id="edit-period-amount-due"
                    required
                    disabled={editPeriodSaving}
                    value={editAmountDue}
                    onValueChange={setEditAmountDue}
                    placeholder="เช่น 7,000"
                    className="w-full bg-white border-2 border-amber-300 rounded-xl px-3 py-2 font-black text-sm text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none font-mono"
                  />
                </div>

                {/* Period Label */}
                <div>
                  <label htmlFor="edit-period-label" className="block text-slate-700 font-bold mb-1">
                    ชื่อรอบ / คำอธิบายงวด * <span className="text-[10px] font-normal text-slate-500">(แสดงในใบแจ้งหนี้ & ใบเสร็จ)</span>
                  </label>
                  <input
                    id="edit-period-label"
                    type="text"
                    required
                    disabled={editPeriodSaving}
                    value={editPeriodLabel}
                    onChange={(e) => setEditPeriodLabel(e.target.value)}
                    placeholder="เช่น งวดที่ 1 (24-30 ก.ย. 2569)"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-800 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  />
                </div>

                {/* Due Date */}
                <div>
                  <label htmlFor="edit-period-due-date" className="block text-slate-700 font-bold mb-1">
                    วันครบกำหนดชำระ (Due Date) *
                  </label>
                  <input
                    id="edit-period-due-date"
                    type="date"
                    required
                    disabled={editPeriodSaving}
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-mono font-medium text-slate-800 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  />
                </div>

                {/* Notes */}
                <div>
                  <label htmlFor="edit-period-notes" className="block text-slate-700 font-bold mb-1">
                    หมายเหตุงวดนี้
                  </label>
                  <input
                    id="edit-period-notes"
                    type="text"
                    disabled={editPeriodSaving}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="เช่น ลูกค้าเข้าอยู่ก่อน 24-30 ก.ย. คิดเฉลี่ย 7 วัน"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-medium text-slate-800 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  />
                </div>

                {/* Paid Period Sync Option */}
                {editPeriodDialog.period.payment_status === 'Paid' && (
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editSyncPaidAmount}
                      disabled={editPeriodSaving}
                      onChange={(e) => setEditSyncPaidAmount(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer shrink-0"
                    />
                    <div className="text-[11px]">
                      <span className="font-bold text-amber-950 block">
                        งวดนี้ชำระแล้ว — ปรับยอดรับชำระจริงให้ตรงกับยอดค่าเช่าใหม่ด้วย
                      </span>
                      <span className="text-[10px] text-amber-800">
                        ยอดรับเดิม: ฿{Number(editPeriodDialog.period.amount_paid || 0).toLocaleString()} บ. (เอาติ๊กออกหากต้องการคงยอดรับจริงเดิมไว้)
                      </span>
                    </div>
                  </label>
                )}

                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={editPeriodSaving}
                    onClick={() => setEditPeriodDialog({ isOpen: false, period: null })}
                    className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={editPeriodSaving}
                    className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl shadow-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {editPeriodSaving ? 'กำลังบันทึก...' : '✓ บันทึกการแก้ไขงวดนี้'}
                  </button>
                </div>
              </form>
            </div>
          </SalesOverlay>
        )}

        {/* View Slip Modal */}
        {viewingSlip && (
          <SalesOverlay className="fixed inset-0 z-[400] flex items-center justify-center bg-black/80 p-4 animate-fade-in" onClick={() => setViewingSlip(null)}>
            <div className="relative max-w-lg w-full bg-white rounded-2xl overflow-hidden p-2" onClick={e => e.stopPropagation()}>
              <div className="flex justify-between items-center p-2">
                <span className="font-bold text-xs text-slate-800">
                  {viewingSlip.isCash ? 'รูปหลักฐานการรับเงินสด' : 'สลิปการโอนเงิน'}
                </span>
                <button type="button" onClick={() => setViewingSlip(null)} className="text-slate-400 hover:text-slate-600">
                  <X size={18} />
                </button>
              </div>
              <img src={viewingSlip.url} alt={viewingSlip.isCash ? 'Cash Receipt Proof' : 'Slip'} className="w-full max-h-[70vh] object-contain rounded-xl" />
            </div>
          </SalesOverlay>
        )}

      </div>

      {/* 📄 Rental Receipt & Invoice Modal */}
      {receiptModalData && (
        <RentalReceiptModal
          isOpen={!!receiptModalData}
          onClose={() => setReceiptModalData(null)}
          data={receiptModalData}
          userRole={user?.role}
          actorName={user?.username || user?.displayName || null}
          onBillingProfileSaved={(profile) => {
            setContract((prev) =>
              prev
                ? {
                    ...prev,
                    billing_tenant_name: profile.billingTenantName || null,
                    tenant_address: profile.tenantAddress || null,
                    tenant_tax_id: profile.tenantTaxId || null,
                    house_number: profile.houseNumber || null,
                    withholding_tax_mode: profile.withholdingTaxMode,
                    invoice_remarks: profile.invoiceRemarks || null,
                  }
                : prev
            );
          }}
        />
      )}

      {/* 📱 Tenant Portal Modal */}
      {showTenantPortal && (
        <TenantPortalModal
          isOpen={showTenantPortal}
          onClose={() => setShowTenantPortal(false)}
          contract={contract}
          payments={payments}
          onOpenMaintenance={() => setShowMaintenanceModal(true)}
        />
      )}

      {/* 🔧 Rental Maintenance & Repair Modal */}
      {showMaintenanceModal && (
        <RentalMaintenanceModal
          isOpen={showMaintenanceModal}
          onClose={() => setShowMaintenanceModal(false)}
          plotId={contract?.plot_id}
          plotName={contract?.plot_name}
          projectName={contract?.project_name || projectName}
          lead={lead || (contract ? {
            id: contract.lead_id || '',
            customer_name: contract.tenant_name,
            phone: contract.tenant_phone || '',
            project_name: contract.project_name,
            interested_plot_id: contract.plot_id,
            interested_plot_name: contract.plot_name || contract.plot_id,
            created_at: contract.created_at || ''
          } : null)}
          user={user}
          onSaved={fetchData}
        />
      )}

    </SalesOverlay>
  );
}

