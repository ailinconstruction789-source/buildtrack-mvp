'use client';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  User,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ContractDraft,
  ContractDraftPayload,
  ContractFlowType,
  ContractLayoutWarning,
  ContractorEmployer,
  ContractorRecord,
  ContractTemplateVariables,
  EmployerDocument,
  HiringCompanyDocument,
  ProjectContractDocument,
  ProjectContractProfile,
  ProjectLandDeed,
  WorkType,
  WorkTypeGroup,
} from '@/types/contracts';
import {
  calculateEndDateFromDuration,
  calculateInclusiveDurationDays,
  formatThaiContractDate,
  getTodayBangkokIso,
  parseIsoDate,
} from '@/lib/contracts/contractDateUtils';
import {
  findDuplicateContractors,
  formatDeedNumbers,
  formatEmployerAddress,
  formatEmployerDisplayName,
  validateContractDraftPayload,
} from '@/lib/contracts/contractValidation';
import {
  getPrivateDocumentSignedUrl,
  issueContractorContract,
  requestContractPreview,
  saveContractDraft,
} from '@/lib/contracts/contractService';
import { EmployerFormModal } from '../contractors/EmployerManagement';
import ProjectContractDocuments from '../contractors/ProjectContractDocuments';

const STEP_LABELS = [
  '1. ข้อมูลช่าง',
  '2. เลือกนายจ้าง',
  '3. โครงการ & เอกสาร',
  '4. รายละเอียดสัญญา',
  '5. ตรวจสอบ PDF',
  '6. ยืนยันออกสัญญา',
];

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ct-${crypto.randomUUID()}`;
  }
  return `ct-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export interface ContractWizardProps {
  isOpen: boolean;
  onClose: () => void;
  flowType: ContractFlowType;
  targetContractor?: ContractorRecord | null;
  resumeDraft?: ContractDraft | null;
  prefillPayload?: Partial<ContractDraftPayload> | null;
  contractors: ContractorRecord[];
  employers: ContractorEmployer[];
  employerDocuments?: EmployerDocument[];
  hiringCompanyDocuments?: HiringCompanyDocument[];
  workTypeGroups: WorkTypeGroup[];
  workTypes: WorkType[];
  projects: Array<{ name: string; is_closed?: boolean }>;
  plots: Array<{ id: string; plot_name?: string; project_name: string }>;
  projectProfiles: ProjectContractProfile[];
  landDeeds: ProjectLandDeed[];
  projectDocuments: ProjectContractDocument[];
  actorUsername: string;
  onRefreshHub: () => Promise<void>;
  onSuccessComplete: (result: { contractId: string; contractNumber: string; contractorId: number }) => void;
}

export default function ContractWizard({
  isOpen,
  onClose,
  flowType,
  targetContractor,
  resumeDraft,
  prefillPayload,
  contractors,
  employers,
  employerDocuments = [],
  hiringCompanyDocuments = [],
  workTypeGroups,
  workTypes,
  projects,
  plots,
  projectProfiles,
  landDeeds,
  projectDocuments,
  actorUsername,
  onRefreshHub,
  onSuccessComplete,
}: ContractWizardProps) {
  const todayIso = useMemo(() => getTodayBangkokIso(), []);
  const defaultEndIso = useMemo(() => calculateEndDateFromDuration(todayIso, 365) || todayIso, [todayIso]);

  const [step, setStep] = useState<number>(resumeDraft?.current_step || 1);
  const [draftId, setDraftId] = useState<string | null>(resumeDraft?.id || null);
  const [idempotencyKey] = useState<string>(
    resumeDraft?.idempotency_key || generateIdempotencyKey()
  );

  const [form, setForm] = useState<ContractDraftPayload>(() => {
    const initEmployerId =
      resumeDraft?.payload?.employer_id ||
      prefillPayload?.employer_id ||
      targetContractor?.current_employer_id ||
      '';
    const initEmpDocIds = initEmployerId
      ? employerDocuments.filter((d) => d.employer_id === initEmployerId).map((d) => d.id)
      : [];
    const initCompanyDocIds = hiringCompanyDocuments
      .filter((d) => d.is_active)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((d) => d.id);

    const base: ContractDraftPayload = {
      flow_type: resumeDraft?.flow_type || flowType,
      contractor_id: resumeDraft?.contractor_id ?? targetContractor?.id ?? null,
      worker_name: targetContractor?.name || '',
      worker_phone: targetContractor?.phone || '',
      worker_notes: targetContractor?.notes || '',
      primary_work_type_id: targetContractor?.primary_work_type_id || '',
      employer_id: targetContractor?.current_employer_id || '',
      project_name: '',
      plot_ids: [],
      selected_deed_ids: [],
      selected_document_ids: [],
      selected_employer_document_ids: initEmpDocIds,
      selected_hiring_company_document_ids: initCompanyDocIds,
      work_type_id: targetContractor?.primary_work_type_id || '',
      contract_date: todayIso,
      contract_location: 'ณ สำนักงานโครงการ',
      start_date: todayIso,
      end_date: defaultEndIso,
      duration_days: 365,
      date_input_mode: 'start_end',
      parent_contract_id: null,
    };
    return {
      ...base,
      ...(prefillPayload || {}),
      ...(resumeDraft?.payload || {}),
    };
  });

  const [employerSearch, setEmployerSearch] = useState('');
  const [addEmployerOpen, setAddEmployerOpen] = useState(false);
  const [projectSetupOpen, setProjectSetupOpen] = useState(false);

  // Preview state
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewData, setPreviewData] = useState<{
    pdfUrl: string;
    pageCount: number;
    warnings: ContractLayoutWarning[];
    variables: ContractTemplateVariables;
  } | null>(null);
  const [previewZoom, setPreviewZoom] = useState<number>(100);

  // Save/Submit state
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftSavedNotice, setDraftSavedNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [issuedResult, setIssuedResult] = useState<{
    contract_id: string;
    contract_number: string;
    contractor_id: number;
    docx_path?: string;
    pdf_path?: string;
    bundled_pdf_path?: string | null;
  } | null>(null);

  // Cleanup preview blob URL on unmount/update
  React.useEffect(() => {
    return () => {
      if (previewData?.pdfUrl) URL.revokeObjectURL(previewData.pdfUrl);
    };
  }, [previewData?.pdfUrl]);

  const activeWorkTypes = useMemo(
    () => workTypes.filter((w) => w.is_active).sort((a, b) => a.sort_order - b.sort_order),
    [workTypes]
  );

  const duplicateWorkers = useMemo(
    () =>
      form.flow_type === 'new_contractor'
        ? findDuplicateContractors(contractors, form.worker_name, form.worker_phone)
        : { exactMatch: [], possibleMatches: [] },
    [form.flow_type, contractors, form.worker_name, form.worker_phone]
  );

  const filteredEmployers = useMemo(() => {
    const q = employerSearch.trim().toLowerCase();
    return employers.filter((e) => {
      if (!e.is_active && e.id !== form.employer_id) return false;
      if (!q) return true;
      const full = `${e.prefix}${e.first_name} ${e.last_name}`.toLowerCase();
      return full.includes(q) || (e.phone || '').toLowerCase().includes(q) || formatEmployerAddress(e).toLowerCase().includes(q);
    });
  }, [employers, employerSearch, form.employer_id]);

  const selectedEmployer = useMemo(
    () => employers.find((e) => e.id === form.employer_id) || null,
    [employers, form.employer_id]
  );

  const selectedProjectProfile = useMemo(
    () => projectProfiles.find((p) => p.project_name === form.project_name) || null,
    [projectProfiles, form.project_name]
  );

  const projectPlots = useMemo(
    () => plots.filter((p) => p.project_name === form.project_name),
    [plots, form.project_name]
  );

  const projectDeeds = useMemo(
    () => landDeeds.filter((d) => d.project_name === form.project_name && d.is_active),
    [landDeeds, form.project_name]
  );

  const projectDocs = useMemo(
    () =>
      projectDocuments
        .filter((d) => d.project_name === form.project_name && d.is_current)
        .sort((a, b) => a.sort_order - b.sort_order),
    [projectDocuments, form.project_name]
  );

  const selectedWorkType = useMemo(
    () => workTypes.find((w) => w.id === form.work_type_id) || null,
    [workTypes, form.work_type_id]
  );

  const activeHiringCompanyDocs = useMemo(
    () =>
      hiringCompanyDocuments
        .filter((d) => d.is_active)
        .sort((a, b) => a.sort_order - b.sort_order),
    [hiringCompanyDocuments]
  );

  const selectedEmployerDocs = useMemo(
    () => employerDocuments.filter((d) => d.employer_id === form.employer_id),
    [employerDocuments, form.employer_id]
  );

  // When a new employer is created with documents inside Wizard, auto-select its uploaded docs cleanly
  const [autoSelectEmployerId, setAutoSelectEmployerId] = useState<string | null>(null);
  if (autoSelectEmployerId && autoSelectEmployerId === form.employer_id) {
    const newDocs = employerDocuments.filter((d) => d.employer_id === autoSelectEmployerId);
    if (newDocs.length > 0) {
      setAutoSelectEmployerId(null);
      setForm((prev) => ({
        ...prev,
        selected_employer_document_ids: newDocs.map((d) => d.id),
      }));
    }
  }

  const handleSelectEmployer = (employerId: string) => {
    const docsForEmployer = employerDocuments.filter((d) => d.employer_id === employerId);
    setForm((prev) => ({
      ...prev,
      employer_id: employerId,
      selected_employer_document_ids: docsForEmployer.map((d) => d.id),
    }));
  };

  const selectedHiringCompanyDocIds = form.selected_hiring_company_document_ids || [];
  const selectedEmployerDocIds = form.selected_employer_document_ids || [];
  const totalSelectedAttachmentsCount =
    selectedHiringCompanyDocIds.length +
    selectedEmployerDocIds.length +
    form.selected_document_ids.length;

  if (!isOpen) return null;

  // CRITICAL: Switching project MUST clear previous project's plots, deeds & documents!
  const handleSelectProject = (newProjectName: string) => {
    const prof = projectProfiles.find((p) => p.project_name === newProjectName);
    const matchingDeeds = landDeeds.filter((d) => d.project_name === newProjectName && d.is_active);
    const matchingDocs = projectDocuments
      .filter((d) => d.project_name === newProjectName && d.is_current)
      .sort((a, b) => a.sort_order - b.sort_order);

    setForm((prev) => ({
      ...prev,
      project_name: newProjectName,
      plot_ids: [],
      selected_deed_ids: matchingDeeds.map((d) => d.id),
      selected_document_ids: matchingDocs.map((d) => d.id),
      contract_location: prof?.default_contract_location || prev.contract_location || 'ณ สำนักงานโครงการ',
    }));
  };

  const handleStartDateChange = (newStart: string) => {
    setForm((prev) => {
      if (prev.date_input_mode === 'start_duration') {
        const nextEnd = calculateEndDateFromDuration(newStart, prev.duration_days || 1);
        return { ...prev, start_date: newStart, end_date: nextEnd || prev.end_date };
      }
      const nextDays = calculateInclusiveDurationDays(newStart, prev.end_date);
      return { ...prev, start_date: newStart, duration_days: nextDays ?? prev.duration_days };
    });
  };

  const handleEndDateChange = (newEnd: string) => {
    setForm((prev) => {
      const nextDays = calculateInclusiveDurationDays(prev.start_date, newEnd);
      return { ...prev, end_date: newEnd, duration_days: nextDays ?? 0 };
    });
  };

  const handleDurationDaysChange = (val: string) => {
    const num = parseInt(val, 10);
    setForm((prev) => {
      if (!Number.isFinite(num) || num < 1) {
        return { ...prev, duration_days: 0 };
      }
      const nextEnd = calculateEndDateFromDuration(prev.start_date, num);
      return {
        ...prev,
        duration_days: num,
        end_date: nextEnd || prev.end_date,
      };
    });
  };

  const validation = validateContractDraftPayload(form, { requireDeeds: false });

  const canProceedFromStep = (s: number): { ok: boolean; reason?: string } => {
    if (s === 1) {
      if (!form.worker_name.trim()) return { ok: false, reason: 'กรุณาระบุชื่อช่างตัวจริง' };
      if (!form.worker_phone.replace(/\D/g, '') || form.worker_phone.replace(/\D/g, '').length < 9) {
        return { ok: false, reason: 'กรุณาระบุเบอร์โทรศัพท์ช่างให้ถูกต้อง' };
      }
      if (!form.primary_work_type_id) return { ok: false, reason: 'กรุณาเลือกประเภทช่าง' };
      return { ok: true };
    }
    if (s === 2) {
      if (!form.employer_id) return { ok: false, reason: 'กรุณาเลือกหรือเพิ่มนายจ้าง (คู่สัญญาฝ่ายผู้รับจ้าง)' };
      return { ok: true };
    }
    if (s === 3) {
      if (!form.project_name) return { ok: false, reason: 'กรุณาเลือกโครงการก่อสร้าง' };
      if (!selectedProjectProfile) {
        return { ok: false, reason: 'โครงการนี้ยังไม่ได้ตั้งค่าข้อมูลที่ตั้งสำหรับทำสัญญา กรุณากดปุ่มตั้งค่าข้อมูลโครงการ' };
      }
      return { ok: true };
    }
    if (s === 4) {
      if (!validation.valid) {
        return { ok: false, reason: Object.values(validation.errors)[0] };
      }
      return { ok: true };
    }
    return { ok: true };
  };

  const loadPdfPreview = async () => {
    setPreviewLoading(true);
    setPreviewError('');
    try {
      const res = await requestContractPreview(form);
      const bytes = Uint8Array.from(atob(res.pdfBase64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const pdfUrl = URL.createObjectURL(blob);
      setPreviewData((prev) => {
        if (prev?.pdfUrl) URL.revokeObjectURL(prev.pdfUrl);
        return {
          pdfUrl,
          pageCount: res.pageCount,
          warnings: res.warnings,
          variables: res.variables,
        };
      });
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'ไม่สามารถสร้างตัวอย่าง PDF ได้');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleGoToStep = async (nextStep: number) => {
    if (nextStep > step) {
      const check = canProceedFromStep(step);
      if (!check.ok) {
        setSubmitError(check.reason || 'กรุณากรอกข้อมูลให้ครบถ้วน');
        return;
      }
    }
    setSubmitError('');
    setStep(nextStep);
    if (nextStep === 5) {
      await loadPdfPreview();
    }
  };

  const handleSaveDraft = async () => {
    setSavingDraft(true);
    setDraftSavedNotice('');
    setSubmitError('');
    try {
      const saved = await saveContractDraft({
        id: draftId,
        flow_type: form.flow_type,
        contractor_id: form.contractor_id,
        idempotency_key: idempotencyKey,
        current_step: step,
        payload: form,
        created_by: actorUsername,
      });
      setDraftId(saved.id);
      setDraftSavedNotice('บันทึกฉบับร่างเรียบร้อยแล้ว สามารถปิดหน้าต่างแล้วกลับมาทำต่อได้');
      await onRefreshHub();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'บันทึกฉบับร่างไม่สำเร็จ');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleIssueContract = async () => {
    if (submitting) return;
    if (!validation.valid) {
      setSubmitError(Object.values(validation.errors)[0] || 'ข้อมูลไม่ครบถ้วน');
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await issueContractorContract({
        ...form,
        idempotency_key: idempotencyKey,
        draft_id: draftId,
      });
      setIssuedResult(res);
      await onRefreshHub();
      onSuccessComplete({
        contractId: res.contract_id,
        contractNumber: res.contract_number,
        contractorId: res.contractor_id,
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? `${err.message} — ระบบยังไม่ได้เปิดใช้งานช่างรายใหม่ คุณสามารถตรวจสอบแล้วกดลองใหม่ได้โดยไม่เกิดข้อมูลซ้ำ`
          : 'เกิดข้อผิดพลาดในการออกสัญญา กรุณาลองใหม่อีกครั้ง'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadGenerated = async (storagePath?: string | null, fileName?: string) => {
    if (!storagePath) return;
    try {
      const url = await getPrivateDocumentSignedUrl(storagePath, fileName);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'ไม่สามารถดาวน์โหลดเอกสารได้');
    }
  };

  const moveAttachmentOrder = (docId: string, dir: -1 | 1) => {
    setForm((prev) => {
      const list = [...prev.selected_document_ids];
      const idx = list.indexOf(docId);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= list.length) return prev;
      [list[idx], list[target]] = [list[target], list[idx]];
      return { ...prev, selected_document_ids: list };
    });
  };

  return (
    <div className="fixed inset-0 z-[230] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl max-h-[95vh] flex flex-col border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-black tracking-tight flex items-center gap-2">
              <FileCheck2 size={20} className="text-emerald-400" />
              {form.flow_type === 'new_contractor'
                ? 'เพิ่มช่างใหม่และจัดทำสัญญาจ้างช่าง'
                : form.flow_type === 'existing_contractor'
                ? `จัดทำสัญญาให้ช่างเดิม: ${form.worker_name}`
                : `สร้างสัญญาเพิ่มเติม: ${form.worker_name}`}
            </h2>
            <p className="text-[11px] text-slate-300">
              {form.flow_type === 'new_contractor'
                ? 'เมื่อยืนยันสร้างสัญญาสำเร็จ ระบบจะเปิดใช้งานช่างเข้าสู่ BuildTrack ทันที (สถานะสัญญารอลงนาม)'
                : 'เชื่อมกับ Contractor ID เดิมโดยไม่สร้างรายชื่อช่างซ้ำ'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {/* Stepper */}
        {!issuedResult && (
          <div className="px-4 sm:px-6 py-3 bg-slate-50 border-b border-slate-200 overflow-x-auto shrink-0">
            <div className="flex items-center gap-1.5 min-w-[620px]">
              {STEP_LABELS.map((label, idx) => {
                const sNum = idx + 1;
                const isCurrent = step === sNum;
                const isDone = step > sNum;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      if (sNum <= step) void handleGoToStep(sNum);
                    }}
                    className={`flex-1 py-2 px-2.5 rounded-xl text-xs font-bold transition-all text-center whitespace-nowrap ${
                      isCurrent
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : isDone
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-pointer'
                        : 'bg-white text-slate-400 border border-slate-200 cursor-default'
                    }`}
                  >
                    {isDone ? '✓ ' : ''}
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {draftSavedNotice && (
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold flex items-center justify-between">
              <span>✓ {draftSavedNotice}</span>
              <button onClick={() => setDraftSavedNotice('')}><X size={14} /></button>
            </div>
          )}

          {submitError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-start gap-2">
              <AlertTriangle size={16} className="shrink-0 mt-0.5" />
              <span className="flex-1">{submitError}</span>
              <button onClick={() => setSubmitError('')}><X size={14} /></button>
            </div>
          )}

          {/* SUCCESS SCREEN */}
          {issuedResult ? (
            <div className="py-6 text-center space-y-5 max-w-xl mx-auto">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 size={36} />
              </div>
              <div>
                <h3 className="text-xl font-black text-slate-800">สร้างสัญญาจ้างช่างสำเร็จ!</h3>
                <p className="text-sm text-slate-600 mt-1">
                  เลขที่สัญญาภายในระบบ: <strong className="text-emerald-700">{issuedResult.contract_number}</strong>
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  เปิดใช้งานช่าง <strong>{form.worker_name}</strong> ในระบบ BuildTrack เรียบร้อยแล้ว · สถานะสัญญา: <strong className="text-amber-700">รอลงนาม</strong>
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  onClick={() =>
                    handleDownloadGenerated(
                      issuedResult.docx_path,
                      `${issuedResult.contract_number}_${form.worker_name}.docx`
                    )
                  }
                  className="px-4 py-3 rounded-2xl bg-blue-600 text-white font-bold text-sm hover:bg-blue-700 flex items-center justify-center gap-2 shadow-sm"
                >
                  <Download size={16} /> ดาวน์โหลด Word (.docx)
                </button>
                <button
                  onClick={() =>
                    handleDownloadGenerated(
                      issuedResult.pdf_path,
                      `${issuedResult.contract_number}_${form.worker_name}.pdf`
                    )
                  }
                  className="px-4 py-3 rounded-2xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 flex items-center justify-center gap-2 shadow-sm"
                >
                  <Download size={16} /> ดาวน์โหลด PDF สัญญา
                </button>
                {issuedResult.bundled_pdf_path && (
                  <button
                    onClick={() =>
                      handleDownloadGenerated(
                        issuedResult.bundled_pdf_path,
                        `${issuedResult.contract_number}_${form.worker_name}_พร้อมเอกสารแนบ.pdf`
                      )
                    }
                    className="sm:col-span-2 px-4 py-3 rounded-2xl bg-slate-900 text-white font-bold text-sm hover:bg-slate-800 flex items-center justify-center gap-2 shadow-sm"
                  >
                    <Download size={16} /> ดาวน์โหลด PDF พร้อมเอกสารแนบท้ายสัญญา
                  </button>
                )}
              </div>

              <button
                onClick={onClose}
                className="px-6 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm hover:bg-slate-200"
              >
                ปิดหน้าต่างและกลับสู่หน้าจัดการช่าง
              </button>
            </div>
          ) : (
            <>
              {/* ==================== STEP 1: WORKER INFO ==================== */}
              {step === 1 && (
                <div className="space-y-4 max-w-2xl mx-auto">
                  <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
                    <p className="font-black flex items-center gap-1.5">
                      <User size={15} /> ข้อมูลช่างผู้ปฏิบัติงานจริง (Worker)
                    </p>
                    <p className="mt-1">
                      ชื่อช่างตัวจริงนี้จะแสดงในระบบ BuildTrack (มอบหมายงาน, ตารางงาน, QC, คิวตั้งเบิก) แยกจากชื่อนายจ้างผู้เป็นคู่สัญญาในขั้นตอนถัดไป
                    </p>
                  </div>

                  {form.flow_type === 'new_contractor' &&
                    (duplicateWorkers.exactMatch.length > 0 || duplicateWorkers.possibleMatches.length > 0) && (
                      <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs space-y-1.5">
                        <p className="font-black flex items-center gap-1.5">
                          <AlertTriangle size={16} className="text-amber-600" />
                          คำเตือน: พบรายชื่อช่างที่อาจมีอยู่ในระบบแล้ว (ระบบจะไม่รวมบุคคลให้อัตโนมัติ)
                        </p>
                        <ul className="list-disc list-inside space-y-0.5">
                          {[...duplicateWorkers.exactMatch, ...duplicateWorkers.possibleMatches]
                            .slice(0, 4)
                            .map((c) => (
                              <li key={c.id}>
                                <strong>{c.name}</strong> ({c.phone || 'ไม่ระบุเบอร์'}) — ID #{c.id}
                              </li>
                            ))}
                        </ul>
                        <p className="text-[11px] text-amber-800">
                          หากเป็นช่างคนเดียวกัน กรุณาปิดหน้านี้แล้วกดปุ่ม &ldquo;ทำสัญญา&rdquo; หรือ &ldquo;สร้างสัญญาเพิ่มเติม&rdquo; จากรายชื่อช่างเดิม
                        </p>
                      </div>
                    )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">ชื่อช่างตัวจริง *</label>
                      <input
                        type="text"
                        value={form.worker_name}
                        disabled={form.flow_type !== 'new_contractor'}
                        onChange={(e) => setForm({ ...form, worker_name: e.target.value })}
                        placeholder="เช่น ช่างอ่อง"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold outline-none focus:border-emerald-500 disabled:opacity-70"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">เบอร์โทรศัพท์ช่าง *</label>
                      <input
                        type="tel"
                        value={form.worker_phone}
                        onChange={(e) => setForm({ ...form, worker_phone: e.target.value })}
                        placeholder="08X-XXX-XXXX"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">ประเภทช่าง / ประเภทงานหลัก *</label>
                    <select
                      value={form.primary_work_type_id}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          primary_work_type_id: e.target.value,
                          work_type_id: e.target.value,
                        })
                      }
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold outline-none focus:border-emerald-500"
                    >
                      <option value="">-- เลือกประเภทช่าง --</option>
                      {workTypeGroups.map((g) => {
                        const groupItems = activeWorkTypes.filter((w) => w.group_id === g.id);
                        if (groupItems.length === 0) return null;
                        return (
                          <optgroup key={g.id} label={g.name}>
                            {groupItems.map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.display_name} ({w.contract_work_name})
                              </option>
                            ))}
                          </optgroup>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">หมายเหตุช่าง (ถ้ามี)</label>
                    <textarea
                      rows={2}
                      value={form.worker_notes || ''}
                      onChange={(e) => setForm({ ...form, worker_notes: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              )}

              {/* ==================== STEP 2: SELECT EMPLOYER ==================== */}
              {step === 2 && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                    <ShieldAlert size={18} className="text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-black">ข้อสำคัญ: นายจ้างที่เลือกจะเป็น “ผู้รับจ้าง” และผู้ลงลายมือชื่อในเอกสารสัญญา</p>
                      <p className="mt-0.5">
                        ชื่อช่างตัวจริง (<strong>{form.worker_name}</strong>) จะแสดงในระบบ BuildTrack ส่วนชื่อในสัญญาจะเป็นชื่อนายจ้างที่เป็นคู่สัญญาจริงเท่านั้น
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={employerSearch}
                        onChange={(e) => setEmployerSearch(e.target.value)}
                        placeholder="ค้นหานายจ้างเดิมจากชื่อ เบอร์โทร หรือที่อยู่..."
                        className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:border-emerald-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddEmployerOpen(true)}
                      className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 flex items-center justify-center gap-1.5"
                    >
                      <Plus size={16} /> เพิ่มนายจ้างใหม่ทันที
                    </button>
                  </div>

                  {filteredEmployers.length === 0 ? (
                    <div className="text-center py-8 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                      <Users className="mx-auto text-slate-300 mb-2" size={32} />
                      <p className="text-sm font-bold text-slate-500">ยังไม่พบนายจ้างในระบบ</p>
                      <button
                        type="button"
                        onClick={() => setAddEmployerOpen(true)}
                        className="mt-2 px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs"
                      >
                        + เพิ่มนายจ้างคนแรก
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[340px] overflow-y-auto pr-1">
                      {filteredEmployers.map((emp) => {
                        const isSelected = form.employer_id === emp.id;
                        const empName = formatEmployerDisplayName(emp).signatureName;
                        const empWorkers = contractors.filter((c) => c.current_employer_id === emp.id);
                        return (
                          <button
                            key={emp.id}
                            type="button"
                            onClick={() => handleSelectEmployer(emp.id)}
                            className={`text-left p-4 rounded-2xl border-2 transition-all ${
                              isSelected
                                ? 'border-emerald-600 bg-emerald-50/50 shadow-sm'
                                : 'border-slate-200 bg-white hover:border-emerald-300'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-black text-slate-800 text-sm">{empName}</p>
                              {isSelected && (
                                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                                  <Check size={12} />
                                </span>
                              )}
                            </div>
                            {emp.phone && <p className="text-xs text-slate-500 mt-0.5">โทร {emp.phone}</p>}
                            <p className="text-xs text-slate-600 mt-1">บ้านเลขที่ {formatEmployerAddress(emp)}</p>
                            <p className="text-[11px] font-bold text-slate-500 mt-2">
                              ช่างในสังกัดปัจจุบัน ({empWorkers.length} คน):{' '}
                              {empWorkers.length > 0 ? empWorkers.map((w) => w.name).join(', ') : 'ยังไม่มี'}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {selectedEmployer && (
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs space-y-1">
                      <p className="font-black text-emerald-900">ยืนยันข้อมูลคู่สัญญาฝ่ายผู้รับจ้าง:</p>
                      <p className="text-slate-800">
                        <strong>ชื่อผู้รับจ้างในสัญญา:</strong> {formatEmployerDisplayName(selectedEmployer).signatureName}
                      </p>
                      <p className="text-slate-700">
                        <strong>ที่อยู่ผู้รับจ้าง:</strong> บ้านเลขที่ {formatEmployerAddress(selectedEmployer)}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* ==================== STEP 3: PROJECT, DEEDS & ATTACHMENTS ==================== */}
              {step === 3 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">เลือกโครงการก่อสร้าง *</label>
                      <select
                        value={form.project_name}
                        onChange={(e) => handleSelectProject(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-black outline-none focus:border-emerald-500"
                      >
                        <option value="">-- เลือกโครงการ --</option>
                        {projects.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name} {p.is_closed ? '(ปิดโครงการ)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-end">
                      {form.project_name && (
                        <button
                          type="button"
                          onClick={() => setProjectSetupOpen(true)}
                          className="w-full px-4 py-3 rounded-xl bg-slate-800 text-white font-bold text-xs sm:text-sm hover:bg-slate-900 flex items-center justify-center gap-2"
                        >
                          <Building2 size={16} /> ตั้งค่าที่ตั้ง / เพิ่มโฉนด / อัปโหลดเอกสารโครงการนี้
                        </button>
                      )}
                    </div>
                  </div>

                  {form.project_name && (
                    <>
                      {!selectedProjectProfile ? (
                        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <p className="font-black">โครงการ &ldquo;{form.project_name}&rdquo; ยังไม่ได้ตั้งค่าที่ตั้งสำหรับออกสัญญา</p>
                            <p className="mt-0.5">กดปุ่มด้านขวาเพื่อเพิ่มข้อมูลโครงการได้ทันที โดยไม่สูญเสียข้อมูลช่างที่กรอกไว้</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setProjectSetupOpen(true)}
                            className="px-4 py-2 rounded-xl bg-amber-600 text-white font-bold text-xs shrink-0"
                          >
                            เพิ่มข้อมูลโครงการทันที
                          </button>
                        </div>
                      ) : (
                        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                          <p className="font-black text-slate-800">{selectedProjectProfile.contract_project_name}</p>
                          <p className="text-slate-600">
                            ที่ตั้ง: {[selectedProjectProfile.address_no, selectedProjectProfile.moo ? `หมู่ที่ ${selectedProjectProfile.moo}` : '', `ตำบล${selectedProjectProfile.subdistrict}`, `อำเภอ${selectedProjectProfile.district}`, `จังหวัด${selectedProjectProfile.province}`].filter(Boolean).join(' ')}
                          </p>
                        </div>
                      )}

                      {/* Optional Plot Selection (supports project-level when empty) */}
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5">
                          บ้าน / แปลงที่เกี่ยวข้อง (เว้นว่างไว้ได้หากเป็นสัญญาระดับโครงการทั้งโครงการ) — เลือกแล้ว {form.plot_ids.length} แปลง
                        </label>
                        <div className="max-h-28 overflow-y-auto p-2.5 bg-slate-50 rounded-2xl border border-slate-200 flex flex-wrap gap-1.5">
                          {projectPlots.length === 0 ? (
                            <span className="text-xs text-slate-400 italic">ไม่มีแปลงในโครงการนี้ (ใช้เป็นสัญญาระดับโครงการ)</span>
                          ) : (
                            projectPlots.map((pl) => {
                              const selected = form.plot_ids.includes(pl.id);
                              return (
                                <button
                                  key={pl.id}
                                  type="button"
                                  onClick={() =>
                                    setForm((prev) => ({
                                      ...prev,
                                      plot_ids: selected
                                        ? prev.plot_ids.filter((id) => id !== pl.id)
                                        : [...prev.plot_ids, pl.id],
                                    }))
                                  }
                                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                    selected
                                      ? 'bg-blue-600 text-white border-blue-600'
                                      : 'bg-white text-slate-600 border-slate-200'
                                  }`}
                                >
                                  {pl.plot_name || pl.id}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>

                      {/* Deed Selector */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-slate-600">
                            เลือกโฉนดที่ดินที่จะระบุในสัญญา (เลือกทั้งหมดหรือเฉพาะบางโฉนด)
                          </label>
                          {projectDeeds.length > 0 && (
                            <div className="flex gap-2 text-xs font-bold">
                              <button
                                type="button"
                                onClick={() => setForm((p) => ({ ...p, selected_deed_ids: projectDeeds.map((d) => d.id) }))}
                                className="text-emerald-700 hover:underline"
                              >
                                เลือกทั้งหมด
                              </button>
                              <button
                                type="button"
                                onClick={() => setForm((p) => ({ ...p, selected_deed_ids: [] }))}
                                className="text-slate-500 hover:underline"
                              >
                                ล้างที่เลือก
                              </button>
                            </div>
                          )}
                        </div>
                        {projectDeeds.length === 0 ? (
                          <p className="text-xs text-amber-700 bg-amber-50 p-3 rounded-xl border border-amber-200">
                            ยังไม่มีเลขโฉนดในโครงการนี้ (สามารถกดปุ่มตั้งค่าโครงการด้านบนเพื่อเพิ่มเลขโฉนดได้ทันที)
                          </p>
                        ) : (
                          <>
                            <div className="flex flex-wrap gap-2">
                              {projectDeeds.map((d) => {
                                const checked = form.selected_deed_ids.includes(d.id);
                                return (
                                  <button
                                    key={d.id}
                                    type="button"
                                    onClick={() =>
                                      setForm((prev) => ({
                                        ...prev,
                                        selected_deed_ids: checked
                                          ? prev.selected_deed_ids.filter((id) => id !== d.id)
                                          : [...prev.selected_deed_ids, d.id],
                                      }))
                                    }
                                    className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
                                      checked
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-white text-slate-700 border-slate-200'
                                    }`}
                                  >
                                    {checked && <Check size={13} />} โฉนดเลขที่ {d.deed_number}
                                  </button>
                                );
                              })}
                            </div>
                            <p className="text-xs font-bold text-emerald-700">
                              ข้อความที่จะใส่ในข้อ 1:{' '}
                              {formatDeedNumbers(projectDeeds.filter((d) => form.selected_deed_ids.includes(d.id))) || '(ไม่ระบุเลขโฉนด)'}
                            </p>
                          </>
                        )}
                      </div>

                      {/* Attachment Selector & Reorder */}
                      <div className="space-y-2">
                        <label className="block text-xs font-bold text-slate-600">
                          เลือกไฟล์แนบท้ายสัญญาและจัดลำดับ ({form.selected_document_ids.length} / {projectDocs.length} ไฟล์)
                        </label>
                        {projectDocs.length === 0 ? (
                          <p className="text-xs text-slate-400 italic">ยังไม่มีเอกสารแนบในโครงการนี้</p>
                        ) : (
                          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                            {projectDocs.map((doc) => {
                              const selectedIdx = form.selected_document_ids.indexOf(doc.id);
                              const checked = selectedIdx >= 0;
                              return (
                                <div
                                  key={doc.id}
                                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                                    checked ? 'bg-emerald-50/50 border-emerald-300' : 'bg-white border-slate-200'
                                  }`}
                                >
                                  <label className="flex items-center gap-2.5 cursor-pointer min-w-0 flex-1">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setForm((prev) => ({
                                          ...prev,
                                          selected_document_ids: checked
                                            ? prev.selected_document_ids.filter((id) => id !== doc.id)
                                            : [...prev.selected_document_ids, doc.id],
                                        }))
                                      }
                                      className="rounded text-emerald-600"
                                    />
                                    <span className="font-bold text-slate-800 truncate">
                                      {checked ? `#${selectedIdx + 1} ` : ''}
                                      {doc.title} (v{doc.version_number})
                                    </span>
                                  </label>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {checked && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => moveAttachmentOrder(doc.id, -1)}
                                          disabled={selectedIdx === 0}
                                          className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-bold disabled:opacity-30"
                                        >
                                          ↑
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => moveAttachmentOrder(doc.id, 1)}
                                          disabled={selectedIdx === form.selected_document_ids.length - 1}
                                          className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-bold disabled:opacity-30"
                                        >
                                          ↓
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const url = await getPrivateDocumentSignedUrl(doc.storage_path);
                                        window.open(url, '_blank', 'noopener,noreferrer');
                                      }}
                                      className="px-2 py-1 rounded bg-blue-50 text-blue-700 font-bold flex items-center gap-1"
                                    >
                                      <ExternalLink size={11} /> ดูตัวอย่าง
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      {/* Party Documents: Hiring Company + Employer (Optional for printing together) */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                        {/* Hiring Company Docs */}
                        <div className="p-3.5 rounded-2xl bg-indigo-50/50 border border-indigo-200 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-indigo-900">
                              เอกสารฝั่งผู้ว่าจ้าง ({selectedHiringCompanyDocIds.length}/{activeHiringCompanyDocs.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => setProjectSetupOpen(true)}
                              className="text-[11px] font-bold text-indigo-700 hover:underline"
                            >
                              + เพิ่ม/จัดการ
                            </button>
                          </div>
                          {activeHiringCompanyDocs.length === 0 ? (
                            <p className="text-[11px] text-slate-500 italic">
                              ยังไม่มีเอกสารฝั่งผู้ว่าจ้าง (ไม่บังคับ สามารถพิมพ์สัญญาได้ตามปกติหรือมาเพิ่มภายหลังได้)
                            </p>
                          ) : (
                            <div className="space-y-1 max-h-36 overflow-y-auto">
                              {activeHiringCompanyDocs.map((doc) => {
                                const checked = selectedHiringCompanyDocIds.includes(doc.id);
                                return (
                                  <div key={doc.id} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-indigo-100 text-xs">
                                    <label className="flex items-center gap-2 cursor-pointer min-w-0 flex-1">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setForm((prev) => {
                                            const cur = prev.selected_hiring_company_document_ids || [];
                                            return {
                                              ...prev,
                                              selected_hiring_company_document_ids: checked
                                                ? cur.filter((id) => id !== doc.id)
                                                : [...cur, doc.id],
                                            };
                                          })
                                        }
                                        className="rounded text-indigo-600"
                                      />
                                      <span className="font-bold text-slate-700 truncate">{doc.title}</span>
                                    </label>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const url = await getPrivateDocumentSignedUrl(doc.storage_path);
                                        window.open(url, '_blank', 'noopener,noreferrer');
                                      }}
                                      className="text-[11px] font-bold text-blue-600 shrink-0 hover:underline"
                                    >
                                      ดู
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Employer Docs */}
                        <div className="p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-200 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-emerald-900">
                              เอกสารนายจ้างที่เลือก ({selectedEmployerDocIds.length}/{selectedEmployerDocs.length})
                            </span>
                            {selectedEmployer && (
                              <span className="text-[10px] font-bold text-emerald-700 truncate max-w-[160px]">
                                {formatEmployerDisplayName(selectedEmployer).signatureName}
                              </span>
                            )}
                          </div>
                          {selectedEmployerDocs.length === 0 ? (
                            <p className="text-[11px] text-slate-500 italic">
                              ยังไม่มีเอกสารนายจ้างนี้ (ไม่บังคับ สามารถออกสัญญาได้ปกติ หรือไปเพิ่ม/แก้ไขในทะเบียนนายจ้างภายหลังได้)
                            </p>
                          ) : (
                            <div className="space-y-1 max-h-36 overflow-y-auto">
                              {selectedEmployerDocs.map((doc) => {
                                const checked = selectedEmployerDocIds.includes(doc.id);
                                return (
                                  <div key={doc.id} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-emerald-100 text-xs">
                                    <label className="flex items-center gap-2 cursor-pointer min-w-0 flex-1">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setForm((prev) => {
                                            const cur = prev.selected_employer_document_ids || [];
                                            return {
                                              ...prev,
                                              selected_employer_document_ids: checked
                                                ? cur.filter((id) => id !== doc.id)
                                                : [...cur, doc.id],
                                            };
                                          })
                                        }
                                        className="rounded text-emerald-600"
                                      />
                                      <span className="font-bold text-slate-700 truncate">{doc.title}</span>
                                    </label>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const url = await getPrivateDocumentSignedUrl(doc.storage_path);
                                        window.open(url, '_blank', 'noopener,noreferrer');
                                      }}
                                      className="text-[11px] font-bold text-blue-600 shrink-0 hover:underline"
                                    >
                                      ดู
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* ==================== STEP 4: CONTRACT DETAILS ==================== */}
              {step === 4 && (
                <div className="space-y-4 max-w-2xl mx-auto">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">ประเภทงานในสัญญานี้ *</label>
                      <select
                        value={form.work_type_id}
                        onChange={(e) => setForm({ ...form, work_type_id: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold"
                      >
                        <option value="">-- เลือกประเภทงาน --</option>
                        {workTypeGroups.map((g) => {
                          const groupItems = activeWorkTypes.filter((w) => w.group_id === g.id);
                          if (groupItems.length === 0) return null;
                          return (
                            <optgroup key={g.id} label={g.name}>
                              {groupItems.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.display_name} → {w.contract_title}
                                </option>
                              ))}
                            </optgroup>
                          );
                        })}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">สถานที่ทำสัญญา *</label>
                      <input
                        type="text"
                        value={form.contract_location}
                        onChange={(e) => setForm({ ...form, contract_location: e.target.value })}
                        placeholder="ณ สำนักงานโครงการ"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">วันที่ทำสัญญา *</label>
                    <input
                      type="date"
                      value={form.contract_date}
                      onChange={(e) => setForm({ ...form, contract_date: e.target.value })}
                      className="w-full sm:w-64 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold"
                    />
                    {parseIsoDate(form.contract_date) && (
                      <p className="text-xs text-emerald-700 font-bold mt-1">
                        ในเอกสาร: {formatThaiContractDate(form.contract_date).fullWithPrefix}
                      </p>
                    )}
                  </div>

                  {/* Date calculation mode toggle */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                        <Calendar size={15} className="text-emerald-600" /> ระยะเวลาปฏิบัติงานตามสัญญา (นับรวมวันเริ่มและวันสิ้นสุด)
                      </span>
                      <div className="flex rounded-xl bg-white border border-slate-200 p-0.5 text-xs font-bold">
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, date_input_mode: 'start_end' })}
                          className={`px-3 py-1 rounded-lg ${form.date_input_mode !== 'start_duration' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
                        >
                          กำหนดวันเริ่ม–วันสิ้นสุด
                        </button>
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, date_input_mode: 'start_duration' })}
                          className={`px-3 py-1 rounded-lg ${form.date_input_mode === 'start_duration' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
                        >
                          กำหนดวันเริ่ม+จำนวนวัน
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1">วันที่เริ่มงาน *</label>
                        <input
                          type="date"
                          value={form.start_date}
                          onChange={(e) => handleStartDateChange(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold"
                        />
                        {parseIsoDate(form.start_date) && (
                          <p className="text-[11px] text-slate-500 mt-1">
                            {formatThaiContractDate(form.start_date).withoutPrefix}
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1">
                          วันที่สิ้นสุดงาน * {form.date_input_mode === 'start_duration' && '(คำนวณอัตโนมัติ)'}
                        </label>
                        <input
                          type="date"
                          value={form.end_date}
                          readOnly={form.date_input_mode === 'start_duration'}
                          onChange={(e) => handleEndDateChange(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold read-only:bg-slate-100"
                        />
                        {parseIsoDate(form.end_date) && (
                          <p className="text-[11px] text-slate-500 mt-1">
                            {formatThaiContractDate(form.end_date).withoutPrefix}
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1">
                          จำนวนวันตามสัญญา * {form.date_input_mode !== 'start_duration' && '(คำนวณอัตโนมัติ)'}
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={form.duration_days || ''}
                          readOnly={form.date_input_mode !== 'start_duration'}
                          onChange={(e) => handleDurationDaysChange(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-black text-emerald-700 read-only:bg-slate-100"
                        />
                      </div>
                    </div>

                    {validation.errors.end_date && (
                      <p className="text-xs font-bold text-rose-600">⚠ {validation.errors.end_date}</p>
                    )}
                  </div>
                </div>
              )}

              {/* ==================== STEP 5: REAL PDF PREVIEW ==================== */}
              {step === 5 && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Verification Panel (Separate from PDF!) */}
                  <div className="lg:col-span-4 space-y-3">
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                      <h4 className="font-black text-slate-800 text-sm border-b border-slate-200 pb-2">
                        ข้อมูลตรวจสอบก่อนออกสัญญา
                      </h4>
                      <div>
                        <span className="text-slate-400 font-bold block">ช่างผู้ปฏิบัติงานจริง (BuildTrack)</span>
                        <span className="font-black text-slate-800">{form.worker_name} ({form.worker_phone})</span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-bold block">นายจ้าง / ผู้รับจ้างในเอกสารสัญญา</span>
                        <span className="font-black text-emerald-700">
                          {selectedEmployer ? formatEmployerDisplayName(selectedEmployer).signatureName : '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-bold block">ประเภทงาน</span>
                        <span className="font-bold text-slate-800">{selectedWorkType?.contract_title || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-bold block">โครงการ & โฉนด</span>
                        <span className="font-bold text-slate-800 block">{selectedProjectProfile?.contract_project_name}</span>
                        <span className="text-slate-600">
                          {formatDeedNumbers(projectDeeds.filter((d) => form.selected_deed_ids.includes(d.id))) || 'ไม่ระบุเลขโฉนด'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-bold block">ระยะเวลาสัญญา</span>
                        <span className="font-bold text-slate-800">
                          {parseIsoDate(form.start_date) ? formatThaiContractDate(form.start_date).shortThai : '-'} –{' '}
                          {parseIsoDate(form.end_date) ? formatThaiContractDate(form.end_date).shortThai : '-'} ({form.duration_days} วัน)
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-bold block">เอกสารแนบท้าย ({totalSelectedAttachmentsCount} ไฟล์)</span>
                        {totalSelectedAttachmentsCount === 0 ? (
                          <span className="text-slate-400 italic">ไม่มีไฟล์แนบเพิ่มเติม (พิมพ์ตัวสัญญา 3 หน้าได้ปกติ)</span>
                        ) : (
                          <ul className="list-disc list-inside text-slate-600 space-y-0.5 mt-0.5">
                            {selectedHiringCompanyDocIds.map((id) => {
                              const d = activeHiringCompanyDocs.find((x) => x.id === id);
                              return <li key={`hc-${id}`}>ผู้ว่าจ้าง: {d?.title || id}</li>;
                            })}
                            {selectedEmployerDocIds.map((id) => {
                              const d = selectedEmployerDocs.find((x) => x.id === id);
                              return <li key={`emp-${id}`}>นายจ้าง: {d?.title || id}</li>;
                            })}
                            {form.selected_document_ids.map((id) => {
                              const d = projectDocs.find((x) => x.id === id);
                              return <li key={`prj-${id}`}>{d?.title || id}</li>;
                            })}
                          </ul>
                        )}
                      </div>
                    </div>

                    {previewData?.warnings && previewData.warnings.length > 0 && (
                      <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs space-y-1">
                        <p className="font-black flex items-center gap-1.5">
                          <AlertTriangle size={15} className="text-amber-600" /> คำเตือนการจัดหน้า (ไม่แสดงในไฟล์สัญญาจริง)
                        </p>
                        {previewData.warnings.map((w, i) => (
                          <p key={i}>• {w.message}</p>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Real PDF Frame */}
                  <div className="lg:col-span-8 flex flex-col bg-slate-100 rounded-2xl border border-slate-200 overflow-hidden min-h-[520px]">
                    <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                        <FileText size={15} className="text-emerald-600" />
                        ตัวอย่างเอกสาร PDF จริง {previewData ? `(${previewData.pageCount} หน้า)` : ''}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewZoom((z) => Math.max(60, z - 15))}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200"
                          title="ย่อ"
                        >
                          <ZoomOut size={14} />
                        </button>
                        <span className="text-xs font-bold w-10 text-center">{previewZoom}%</span>
                        <button
                          type="button"
                          onClick={() => setPreviewZoom((z) => Math.min(160, z + 15))}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200"
                          title="ขยาย"
                        >
                          <ZoomIn size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void loadPdfPreview()}
                          disabled={previewLoading}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold flex items-center gap-1"
                        >
                          <RefreshCw size={12} className={previewLoading ? 'animate-spin' : ''} /> โหลดใหม่
                        </button>
                        {previewData?.pdfUrl && (
                          <a
                            href={previewData.pdfUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-xs font-bold flex items-center gap-1"
                          >
                            <Printer size={12} /> เปิดเต็มจอ
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="flex-1 overflow-auto p-3 flex items-center justify-center">
                      {previewLoading ? (
                        <div className="text-center py-16 space-y-2">
                          <Loader2 size={32} className="animate-spin text-emerald-600 mx-auto" />
                          <p className="text-xs font-bold text-slate-500">กำลังสร้างตัวอย่าง PDF จริงจากแม่แบบสัญญา 17 ข้อ...</p>
                        </div>
                      ) : previewError ? (
                        <div className="text-center py-12 space-y-2 max-w-sm">
                          <AlertTriangle size={32} className="text-rose-500 mx-auto" />
                          <p className="text-xs font-bold text-rose-700">{previewError}</p>
                          <button
                            type="button"
                            onClick={() => void loadPdfPreview()}
                            className="px-4 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold"
                          >
                            ลองสร้างตัวอย่างอีกครั้ง
                          </button>
                        </div>
                      ) : previewData?.pdfUrl ? (
                        <iframe
                          src={`${previewData.pdfUrl}#zoom=${previewZoom}`}
                          title="Contract PDF Preview"
                          className="w-full h-[500px] bg-white rounded-xl border border-slate-300 shadow-sm"
                        />
                      ) : null}
                    </div>
                  </div>
                </div>
              )}

              {/* ==================== STEP 6: FINAL CONFIRMATION ==================== */}
              {step === 6 && (
                <div className="max-w-2xl mx-auto space-y-4">
                  <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2">
                    <h4 className="font-black text-emerald-900 text-base">ตรวจสอบครั้งสุดท้ายก่อนยืนยันออกสัญญา</h4>
                    <p className="text-xs text-emerald-800 leading-relaxed">
                      เมื่อกดปุ่ม <strong>“ยืนยันสร้างสัญญาและเพิ่มช่าง”</strong> ระบบจะสร้างเลขที่สัญญาอัตโนมัติ สร้างไฟล์ Word + PDF + PDF พร้อมเอกสารแนบ บันทึก Snapshot แบบถาวร และเปิดใช้งานช่างเข้าสู่ระบบ BuildTrack ทันทีโดยไม่ต้องรออัปโหลดฉบับลงนาม
                    </p>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 text-sm">
                    <div className="p-3.5 flex justify-between gap-4">
                      <span className="text-slate-500 font-semibold">ช่างผู้ปฏิบัติงานจริง</span>
                      <span className="font-black text-slate-800">{form.worker_name} ({form.worker_phone})</span>
                    </div>
                    <div className="p-3.5 flex justify-between gap-4">
                      <span className="text-slate-500 font-semibold">นายจ้าง (ผู้รับจ้างในสัญญา)</span>
                      <span className="font-black text-emerald-700">
                        {selectedEmployer ? formatEmployerDisplayName(selectedEmployer).signatureName : '-'}
                      </span>
                    </div>
                    <div className="p-3.5 flex justify-between gap-4">
                      <span className="text-slate-500 font-semibold">ประเภทงาน / หัวข้อสัญญา</span>
                      <span className="font-bold text-slate-800">{selectedWorkType?.contract_title}</span>
                    </div>
                    <div className="p-3.5 flex justify-between gap-4">
                      <span className="text-slate-500 font-semibold">โครงการ</span>
                      <span className="font-bold text-slate-800">{selectedProjectProfile?.contract_project_name}</span>
                    </div>
                    <div className="p-3.5 flex justify-between gap-4">
                      <span className="text-slate-500 font-semibold">เลขที่โฉนด</span>
                      <span className="font-bold text-slate-800">
                        {formatDeedNumbers(projectDeeds.filter((d) => form.selected_deed_ids.includes(d.id))) || '-'}
                      </span>
                    </div>
                    <div className="p-3.5 flex justify-between gap-4">
                      <span className="text-slate-500 font-semibold">ระยะเวลาสัญญา</span>
                      <span className="font-bold text-slate-800">
                        {formatThaiContractDate(form.start_date).shortThai} – {formatThaiContractDate(form.end_date).shortThai} ({form.duration_days} วัน)
                      </span>
                    </div>
                    <div className="p-3.5 flex justify-between gap-4">
                      <span className="text-slate-500 font-semibold">ไฟล์แนบท้ายสัญญา</span>
                      <span className="font-bold text-slate-800 text-right">
                        {totalSelectedAttachmentsCount} รายการ
                        {totalSelectedAttachmentsCount > 0 && (
                          <span className="block text-[11px] font-normal text-slate-500">
                            ผู้ว่าจ้าง {selectedHiringCompanyDocIds.length} · นายจ้าง {selectedEmployerDocIds.length} · โครงการ {form.selected_document_ids.length}
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Controls */}
        {!issuedResult && (
          <div className="px-4 sm:px-6 py-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => void handleGoToStep(step - 1)}
                  disabled={submitting}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs sm:text-sm hover:bg-slate-200 flex items-center gap-1.5"
                >
                  <ArrowLeft size={16} /> ย้อนกลับ
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={savingDraft || submitting}
                className="px-4 py-2.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 font-bold text-xs sm:text-sm hover:bg-blue-100 flex items-center gap-1.5"
              >
                {savingDraft ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                บันทึกฉบับร่าง
              </button>
            </div>

            {step < 6 ? (
              <button
                type="button"
                onClick={() => void handleGoToStep(step + 1)}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs sm:text-sm hover:bg-emerald-700 flex items-center gap-1.5 shadow-sm"
              >
                ถัดไป <ArrowRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleIssueContract}
                disabled={submitting}
                className="px-6 py-3 rounded-xl bg-emerald-600 text-white font-black text-xs sm:text-sm hover:bg-emerald-700 flex items-center gap-2 shadow-lg disabled:opacity-50"
              >
                {submitting ? <Loader2 size={16} className="animate-spin" /> : <FileCheck2 size={16} />}
                {form.flow_type === 'new_contractor'
                  ? 'ยืนยันสร้างสัญญาและเพิ่มช่าง'
                  : 'ยืนยันออกสัญญาจ้างช่าง'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Inline Add Employer Modal (without losing wizard state!) */}
      <EmployerFormModal
        isOpen={addEmployerOpen}
        onClose={() => setAddEmployerOpen(false)}
        existingEmployers={employers}
        existingDocuments={employerDocuments}
        actorUsername={actorUsername}
        onSaved={(newEmp) => {
          setForm((prev) => ({
            ...prev,
            employer_id: newEmp.id,
            selected_employer_document_ids: [],
          }));
          setAutoSelectEmployerId(newEmp.id);
          void onRefreshHub();
        }}
        onDocumentsChanged={onRefreshHub}
      />

      {/* Inline Project Setup Modal (without losing wizard state!) */}
      {projectSetupOpen && (
        <div className="fixed inset-0 z-[270] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto border border-slate-200">
            <div className="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between z-10">
              <h3 className="text-base font-black text-slate-800">
                ตั้งค่าเอกสารผู้ว่าจ้าง ข้อมูลโครงการ โฉนด และเอกสารแนบ: {form.project_name}
              </h3>
              <button
                onClick={() => setProjectSetupOpen(false)}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold text-xs"
              >
                เสร็จสิ้นและกลับไปทำสัญญา
              </button>
            </div>
            <div className="p-5">
              <ProjectContractDocuments
                projects={projects}
                plots={plots}
                projectProfiles={projectProfiles}
                landDeeds={landDeeds}
                projectDocuments={projectDocuments}
                hiringCompanyDocuments={hiringCompanyDocuments}
                initialProjectName={form.project_name}
                onRefresh={async () => {
                  await onRefreshHub();
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
