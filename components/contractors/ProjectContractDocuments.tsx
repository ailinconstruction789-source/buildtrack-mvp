'use client';
import React, { useMemo, useState } from 'react';
import {
  Building2,
  Camera,
  Check,
  Edit2,
  ExternalLink,
  FileText,
  History,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  HiringCompanyDocument,
  HiringCompanyDocumentType,
  ProjectContractDocument,
  ProjectContractProfile,
  ProjectDocumentCategory,
  ProjectLandDeed,
} from '@/types/contracts';
import {
  formatDeedNumbers,
  validateUploadFile,
} from '@/lib/contracts/contractValidation';
import {
  deleteHiringCompanyDocument,
  deleteLandDeed,
  getPrivateDocumentSignedUrl,
  saveLandDeed,
  saveProjectContractProfile,
  updateHiringCompanyDocumentMeta,
  updateProjectDocumentMeta,
  uploadHiringCompanyDocument,
  uploadProjectContractDocument,
} from '@/lib/contracts/contractService';
import { formatThaiDateSafe } from '@/lib/contracts/contractDateUtils';

export const HIRING_COMPANY_DOC_TYPES: Array<{ value: HiringCompanyDocumentType; label: string }> = [
  { value: 'company_cert', label: 'หนังสือรับรองบริษัท' },
  { value: 'signatory_id', label: 'สำเนาบัตรประชาชนผู้มีอำนาจลงนาม' },
  { value: 'vat_cert', label: 'ใบทะเบียนภาษีมูลค่าเพิ่ม (ภ.พ.20)' },
  { value: 'other', label: 'เอกสารฝั่งผู้ว่าจ้างอื่น ๆ' },
];

export const PROJECT_DOC_CATEGORIES: Array<{ value: ProjectDocumentCategory; label: string }> = [
  { value: 'land_deed', label: 'โฉนดที่ดิน' },
  { value: 'site_plan', label: 'ผังโครงการ' },
  { value: 'house_plan', label: 'ผังลงแปลนบ้าน' },
  { value: 'construction_std', label: 'แบบมาตรฐานก่อสร้างจริง' },
  { value: 'material_spec', label: 'ใบกำหนดมาตรฐานวัสดุก่อสร้าง' },
  { value: 'work_procedure', label: 'รายละเอียดขั้นตอนการปฏิบัติงาน' },
  { value: 'quotation', label: 'ใบเสนอราคา' },
  { value: 'other', label: 'เอกสารอื่น ๆ' },
];

interface ProjectContractDocumentsProps {
  projects: Array<{ name: string; is_closed?: boolean }>;
  plots: Array<{ id: string; plot_name?: string; project_name: string }>;
  projectProfiles: ProjectContractProfile[];
  landDeeds: ProjectLandDeed[];
  projectDocuments: ProjectContractDocument[];
  hiringCompanyDocuments?: HiringCompanyDocument[];
  initialProjectName?: string;
  onRefresh: () => Promise<void>;
}

export default function ProjectContractDocuments({
  projects,
  plots,
  projectProfiles,
  landDeeds,
  projectDocuments,
  hiringCompanyDocuments = [],
  initialProjectName,
  onRefresh,
}: ProjectContractDocumentsProps) {
  const [selectedProject, setSelectedProject] = useState<string>(
    initialProjectName || projects[0]?.name || ''
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingDeed, setSavingDeed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const currentProfile = useMemo(
    () => projectProfiles.find((p) => p.project_name === selectedProject) || null,
    [projectProfiles, selectedProject]
  );

  const [profileForm, setProfileForm] = useState({
    contract_project_name: '',
    address_no: '',
    moo: '',
    subdistrict: '',
    district: '',
    province: 'เชียงใหม่',
    postal_code: '',
    default_contract_location: 'ณ สำนักงานโครงการ',
    notes: '',
  });

  const [syncedProfileKey, setSyncedProfileKey] = useState<string>('');
  const currentProfileKey = `${selectedProject}::${currentProfile?.updated_at || 'none'}`;
  if (selectedProject && syncedProfileKey !== currentProfileKey) {
    setSyncedProfileKey(currentProfileKey);
    setProfileForm({
      contract_project_name:
        currentProfile?.contract_project_name ||
        (selectedProject.startsWith('โครงการ') ? selectedProject : `โครงการ${selectedProject}`),
      address_no: currentProfile?.address_no || '',
      moo: currentProfile?.moo || '',
      subdistrict: currentProfile?.subdistrict || '',
      district: currentProfile?.district || '',
      province: currentProfile?.province || 'เชียงใหม่',
      postal_code: currentProfile?.postal_code || '',
      default_contract_location: currentProfile?.default_contract_location || 'ณ สำนักงานโครงการ',
      notes: currentProfile?.notes || '',
    });
  }

  // Deed form state
  const [deedModalOpen, setDeedModalOpen] = useState(false);
  const [editingDeed, setEditingDeed] = useState<ProjectLandDeed | null>(null);
  const [deletingDeedTarget, setDeletingDeedTarget] = useState<ProjectLandDeed | null>(null);
  const [deletingDeed, setDeletingDeed] = useState(false);
  const [deedForm, setDeedForm] = useState({
    deed_number: '',
    land_number: '',
    survey_page: '',
    location_detail: '',
    related_plot_ids: [] as string[],
    notes: '',
  });

  // Upload state
  const [uploadCategory, setUploadCategory] = useState<ProjectDocumentCategory>('land_deed');
  const [uploadDeedId, setUploadDeedId] = useState<string>('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [showVersionHistoryFor, setShowVersionHistoryFor] = useState<string | null>(null);
  const [renamingDocId, setRenamingDocId] = useState<string | null>(null);
  const [renamingTitle, setRenamingTitle] = useState('');

  // Hiring Company Documents state (ฝั่งผู้ว่าจ้าง — บริษัท สมสมัยพร็อพเพอร์ตี้ จำกัด)
  const [hcDocType, setHcDocType] = useState<HiringCompanyDocumentType>('company_cert');
  const [hcTitle, setHcTitle] = useState('');
  const [uploadingHc, setUploadingHc] = useState(false);
  const [editingHcId, setEditingHcId] = useState<string | null>(null);
  const [editingHcTitle, setEditingHcTitle] = useState('');
  const [editingHcType, setEditingHcType] = useState<HiringCompanyDocumentType>('company_cert');
  const [deletingHcTarget, setDeletingHcTarget] = useState<HiringCompanyDocument | null>(null);
  const [deletingHc, setDeletingHc] = useState(false);

  const sortedHiringCompanyDocs = useMemo(
    () =>
      [...hiringCompanyDocuments]
        .filter((d) => d.is_active)
        .sort((a, b) => a.sort_order - b.sort_order),
    [hiringCompanyDocuments]
  );

  const projectPlots = useMemo(
    () => plots.filter((p) => p.project_name === selectedProject),
    [plots, selectedProject]
  );

  const projectDeeds = useMemo(
    () => landDeeds.filter((d) => d.project_name === selectedProject && d.is_active),
    [landDeeds, selectedProject]
  );

  const currentProjectDocs = useMemo(
    () =>
      projectDocuments
        .filter((d) => d.project_name === selectedProject && d.is_current)
        .sort((a, b) => a.sort_order - b.sort_order),
    [projectDocuments, selectedProject]
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    if (!profileForm.contract_project_name.trim() || !profileForm.subdistrict.trim() || !profileForm.district.trim() || !profileForm.province.trim()) {
      setFeedback({ type: 'error', text: 'กรุณากรอกชื่อโครงการในสัญญา ตำบล อำเภอ และจังหวัดให้ครบถ้วน' });
      return;
    }
    setSavingProfile(true);
    setFeedback(null);
    try {
      await saveProjectContractProfile({
        project_name: selectedProject,
        ...profileForm,
      });
      await onRefresh();
      setFeedback({ type: 'success', text: 'บันทึกข้อมูลโครงการสำหรับจัดทำสัญญาเรียบร้อยแล้ว' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ' });
    } finally {
      setSavingProfile(false);
    }
  };

  const openDeedModal = (deed?: ProjectLandDeed) => {
    setEditingDeed(deed || null);
    setDeedForm({
      deed_number: deed?.deed_number || '',
      land_number: deed?.land_number || '',
      survey_page: deed?.survey_page || '',
      location_detail: deed?.location_detail || '',
      related_plot_ids: deed?.related_plot_ids || [],
      notes: deed?.notes || '',
    });
    setDeedModalOpen(true);
  };

  const handleSaveDeed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !deedForm.deed_number.trim()) return;
    setSavingDeed(true);
    setFeedback(null);
    try {
      await saveLandDeed(
        {
          project_name: selectedProject,
          ...deedForm,
          is_active: true,
        },
        editingDeed?.id || null
      );
      setDeedModalOpen(false);
      await onRefresh();
      setFeedback({ type: 'success', text: 'บันทึกข้อมูลโฉนดที่ดินเรียบร้อยแล้ว' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'บันทึกโฉนดไม่สำเร็จ' });
    } finally {
      setSavingDeed(false);
    }
  };

  const handleConfirmDeleteDeed = async () => {
    if (!deletingDeedTarget) return;
    setDeletingDeed(true);
    setFeedback(null);
    try {
      const removedNumber = deletingDeedTarget.deed_number;
      await deleteLandDeed(deletingDeedTarget.id);
      if (uploadDeedId === deletingDeedTarget.id) {
        setUploadDeedId('');
      }
      setDeletingDeedTarget(null);
      await onRefresh();
      setFeedback({ type: 'success', text: `ลบข้อมูลโฉนดเลขที่ ${removedNumber} เรียบร้อยแล้ว` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'ลบข้อมูลโฉนดไม่สำเร็จ' });
    } finally {
      setDeletingDeed(false);
    }
  };

  const handleMultiFileUpload = async (
    files: FileList | null,
    overrideCategory?: ProjectDocumentCategory,
    overrideDeedId?: string | null,
    replaceDocId?: string | null
  ) => {
    if (!files || files.length === 0 || !selectedProject) return;
    setUploading(true);
    setFeedback(null);
    try {
      let uploadedCount = 0;
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const check = validateUploadFile({ name: f.name, type: f.type, size: f.size });
        if (!check.valid) throw new Error(`${f.name}: ${check.error}`);
        const cat = overrideCategory || uploadCategory;
        const deedId = overrideDeedId !== undefined ? overrideDeedId : (cat === 'land_deed' ? uploadDeedId || null : null);
        const title =
          files.length === 1 && uploadTitle.trim() && !replaceDocId
            ? uploadTitle.trim()
            : f.name.replace(/\.[^.]+$/, '');
        await uploadProjectContractDocument({
          file: f,
          project_name: selectedProject,
          category: cat,
          title,
          land_deed_id: deedId,
          replace_document_id: replaceDocId || null,
          sort_order: currentProjectDocs.length + i + 1,
        });
        uploadedCount++;
      }
      setUploadTitle('');
      await onRefresh();
      setFeedback({ type: 'success', text: `อัปโหลดเอกสารสำเร็จ ${uploadedCount} ไฟล์` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'อัปโหลดไฟล์ไม่สำเร็จ' });
    } finally {
      setUploading(false);
    }
  };

  const handleOpenDoc = async (doc: ProjectContractDocument, download = false) => {
    try {
      const url = await getPrivateDocumentSignedUrl(doc.storage_path, download ? doc.file_name : undefined);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'เปิดเอกสารไม่สำเร็จ' });
    }
  };

  const handleSaveRename = async (docId: string) => {
    if (!renamingTitle.trim()) return;
    try {
      await updateProjectDocumentMeta(docId, { title: renamingTitle.trim() });
      setRenamingDocId(null);
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'เปลี่ยนชื่อไม่สำเร็จ' });
    }
  };

  const handleReorder = async (doc: ProjectContractDocument, dir: -1 | 1) => {
    const idx = currentProjectDocs.findIndex((d) => d.id === doc.id);
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= currentProjectDocs.length) return;
    const other = currentProjectDocs[swapIdx];
    await Promise.all([
      updateProjectDocumentMeta(doc.id, { sort_order: swapIdx + 1 }),
      updateProjectDocumentMeta(other.id, { sort_order: idx + 1 }),
    ]);
    await onRefresh();
  };

  // Hiring Company document handlers
  const handleUploadHiringCompanyDocs = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingHc(true);
    setFeedback(null);
    try {
      let count = 0;
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const check = validateUploadFile({ name: f.name, type: f.type, size: f.size });
        if (!check.valid) throw new Error(`${f.name}: ${check.error}`);
        const title =
          files.length === 1 && hcTitle.trim() ? hcTitle.trim() : f.name.replace(/\.[^.]+$/, '');
        await uploadHiringCompanyDocument({
          file: f,
          doc_type: hcDocType,
          title,
          sort_order: sortedHiringCompanyDocs.length + i + 1,
        });
        count++;
      }
      setHcTitle('');
      await onRefresh();
      setFeedback({ type: 'success', text: `อัปโหลดเอกสารฝั่งผู้ว่าจ้างสำเร็จ ${count} ไฟล์` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'อัปโหลดเอกสารฝั่งผู้ว่าจ้างไม่สำเร็จ',
      });
    } finally {
      setUploadingHc(false);
    }
  };

  const handleOpenHiringCompanyDoc = async (doc: HiringCompanyDocument) => {
    try {
      const url = await getPrivateDocumentSignedUrl(doc.storage_path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'เปิดเอกสารไม่สำเร็จ' });
    }
  };

  const handleSaveHcEdit = async (docId: string) => {
    if (!editingHcTitle.trim()) return;
    try {
      await updateHiringCompanyDocumentMeta(docId, {
        title: editingHcTitle.trim(),
        doc_type: editingHcType,
      });
      setEditingHcId(null);
      await onRefresh();
      setFeedback({ type: 'success', text: 'แก้ไขข้อมูลเอกสารฝั่งผู้ว่าจ้างเรียบร้อยแล้ว' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'แก้ไขไม่สำเร็จ' });
    }
  };

  const handleReorderHc = async (doc: HiringCompanyDocument, dir: -1 | 1) => {
    const idx = sortedHiringCompanyDocs.findIndex((d) => d.id === doc.id);
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= sortedHiringCompanyDocs.length) return;
    const other = sortedHiringCompanyDocs[swapIdx];
    await Promise.all([
      updateHiringCompanyDocumentMeta(doc.id, { sort_order: swapIdx + 1 }),
      updateHiringCompanyDocumentMeta(other.id, { sort_order: idx + 1 }),
    ]);
    await onRefresh();
  };

  const handleConfirmDeleteHc = async () => {
    if (!deletingHcTarget) return;
    setDeletingHc(true);
    setFeedback(null);
    try {
      const removedTitle = deletingHcTarget.title;
      await deleteHiringCompanyDocument(deletingHcTarget.id);
      setDeletingHcTarget(null);
      await onRefresh();
      setFeedback({ type: 'success', text: `ลบเอกสารฝั่งผู้ว่าจ้าง "${removedTitle}" เรียบร้อยแล้ว` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'ลบเอกสารไม่สำเร็จ' });
    } finally {
      setDeletingHc(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 0. Hiring Company Documents (Reusable across all projects & contracts) */}
      <div className="bg-white rounded-2xl border border-indigo-200 p-5 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="font-black text-slate-800 text-sm flex items-center gap-2">
              <ShieldCheck size={16} className="text-indigo-600" />
              เอกสารประกอบฝั่งผู้ว่าจ้าง (บริษัท สมสมัยพร็อพเพอร์ตี้ จำกัด)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              ตั้งค่าครั้งเดียวใช้ซ้ำได้กับสัญญาทุกฉบับ (ไม่บังคับ — ถ้ามีระบบจะรวมให้เวลาพิมพ์สัญญา และสามารถเพิ่ม/แก้ไข/ลบทีหลังได้ตลอดเวลา)
            </p>
          </div>
          <span className="self-start sm:self-center text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">
            {sortedHiringCompanyDocs.length} ไฟล์
          </span>
        </div>

        <div className="p-3.5 rounded-2xl bg-indigo-50/50 border border-indigo-100 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">ประเภทเอกสารฝั่งผู้ว่าจ้าง</label>
            <select
              value={hcDocType}
              onChange={(e) => setHcDocType(e.target.value as HiringCompanyDocumentType)}
              className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
            >
              {HIRING_COMPANY_DOC_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">ชื่อเอกสาร (กรณีอัปโหลด 1 ไฟล์)</label>
            <input
              type="text"
              value={hcTitle}
              onChange={(e) => setHcTitle(e.target.value)}
              placeholder="เช่น หนังสือรับรองบริษัท สมสมัยฯ"
              className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-4 flex gap-1.5">
            <label className="flex-1 cursor-pointer px-3 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-indigo-700">
              {uploadingHc ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              อัปโหลดไฟล์
              <input
                type="file"
                multiple
                accept=".pdf,image/jpeg,image/png"
                onChange={(e) => {
                  void handleUploadHiringCompanyDocs(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
                disabled={uploadingHc}
              />
            </label>
            <label className="cursor-pointer px-3 py-2 rounded-xl bg-white border border-indigo-200 text-indigo-700 font-bold text-xs flex items-center justify-center gap-1 hover:bg-indigo-50" title="ถ่ายภาพจากมือถือ">
              <Camera size={14} />
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => {
                  void handleUploadHiringCompanyDocs(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
                disabled={uploadingHc}
              />
            </label>
          </div>
        </div>

        {sortedHiringCompanyDocs.length === 0 ? (
          <p className="text-xs text-slate-400 italic text-center py-3 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            ยังไม่มีเอกสารฝั่งผู้ว่าจ้าง (ไม่บังคับ สามารถออกสัญญาและพิมพ์ได้ตามปกติ หรือกลับมาเพิ่มภายหลังได้)
          </p>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
            {sortedHiringCompanyDocs.map((doc, idx) => {
              const typeLabel =
                HIRING_COMPANY_DOC_TYPES.find((t) => t.value === doc.doc_type)?.label || doc.doc_type;
              return (
                <div key={doc.id} className="p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  {editingHcId === doc.id ? (
                    <div className="flex flex-wrap items-center gap-2 flex-1">
                      <input
                        type="text"
                        value={editingHcTitle}
                        onChange={(e) => setEditingHcTitle(e.target.value)}
                        className="flex-1 min-w-[160px] border border-indigo-400 rounded-lg px-2.5 py-1 text-xs font-bold"
                      />
                      <select
                        value={editingHcType}
                        onChange={(e) => setEditingHcType(e.target.value as HiringCompanyDocumentType)}
                        className="border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold"
                      >
                        {HIRING_COMPANY_DOC_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleSaveHcEdit(doc.id)}
                        className="px-2.5 py-1 bg-indigo-600 text-white rounded-lg text-xs font-bold"
                      >
                        บันทึก
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingHcId(null)}
                        className="px-2 py-1 bg-slate-100 text-slate-600 rounded-lg text-xs"
                      >
                        ยกเลิก
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-black px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
                            {typeLabel}
                          </span>
                          <span className="font-bold text-sm text-slate-800 truncate">{doc.title}</span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {doc.file_name} · {(doc.file_size / 1024).toFixed(0)} KB · อัปโหลด {formatThaiDateSafe(doc.created_at)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleReorderHc(doc, -1)}
                          disabled={idx === 0}
                          className="px-2 py-1 rounded-lg bg-slate-50 text-slate-600 text-xs font-bold disabled:opacity-30"
                          title="เลื่อนขึ้น"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReorderHc(doc, 1)}
                          disabled={idx === sortedHiringCompanyDocs.length - 1}
                          className="px-2 py-1 rounded-lg bg-slate-50 text-slate-600 text-xs font-bold disabled:opacity-30"
                          title="เลื่อนลง"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenHiringCompanyDoc(doc)}
                          className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 font-bold text-xs flex items-center gap-1 hover:bg-blue-100"
                        >
                          <ExternalLink size={12} /> ดู
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingHcId(doc.id);
                            setEditingHcTitle(doc.title);
                            setEditingHcType(doc.doc_type);
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
                          title="แก้ไขชื่อ/ประเภทเอกสาร"
                          aria-label={`แก้ไขเอกสารฝั่งผู้ว่าจ้าง ${doc.title}`}
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingHcTarget(doc)}
                          className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                          title="ลบเอกสารฝั่งผู้ว่าจ้าง"
                          aria-label={`ลบเอกสารฝั่งผู้ว่าจ้าง ${doc.title}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Project Selector */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-1">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Building2 size={20} />
          </div>
          <div className="flex-1">
            <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400">
              เลือกโครงการจากทะเบียน BuildTrack
            </label>
            <select
              value={selectedProject}
              onChange={(e) => {
                setSelectedProject(e.target.value);
                setUploadDeedId('');
                setFeedback(null);
              }}
              className="w-full sm:w-80 mt-0.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-black text-slate-800 outline-none focus:border-blue-500"
            >
              {projects.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} {p.is_closed ? '(ปิดโครงการ)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="text-xs font-bold text-slate-500 flex flex-wrap gap-2">
          <span className={`px-2.5 py-1 rounded-full ${currentProfile ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
            {currentProfile ? '✓ ตั้งค่าที่ตั้งโครงการแล้ว' : '⚠ ยังไม่ได้ตั้งค่าที่ตั้งโครงการ'}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
            โฉนด {projectDeeds.length} ฉบับ · เอกสาร {currentProjectDocs.length} ไฟล์
          </span>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <span>{feedback.text}</span>
          <button onClick={() => setFeedback(null)}><X size={14} /></button>
        </div>
      )}

      {/* 1. Project Contract Profile */}
      <form onSubmit={handleSaveProfile} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h4 className="font-black text-slate-800 text-sm flex items-center gap-2">
            <MapPin size={16} className="text-emerald-600" /> ข้อมูลที่ตั้งโครงการสำหรับจัดทำสัญญา (ตั้งค่าครั้งเดียวใช้ได้กับช่างทุกคน)
          </h4>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-bold text-slate-600 mb-1">ชื่อโครงการที่ใช้ในสัญญา *</label>
            <input
              type="text"
              value={profileForm.contract_project_name}
              onChange={(e) => setProfileForm({ ...profileForm, contract_project_name: e.target.value })}
              placeholder="เช่น โครงการไอลิน 6 สันพระเนตร"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">สถานที่ทำสัญญาเริ่มต้น *</label>
            <input
              type="text"
              value={profileForm.default_contract_location}
              onChange={(e) => setProfileForm({ ...profileForm, default_contract_location: e.target.value })}
              placeholder="ณ สำนักงานโครงการ"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">เลขที่ตั้ง (ถ้ามี)</label>
            <input
              type="text"
              value={profileForm.address_no}
              onChange={(e) => setProfileForm({ ...profileForm, address_no: e.target.value })}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">หมู่ที่</label>
            <input
              type="text"
              value={profileForm.moo}
              onChange={(e) => setProfileForm({ ...profileForm, moo: e.target.value })}
              placeholder="7"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">ตำบล *</label>
            <input
              type="text"
              value={profileForm.subdistrict}
              onChange={(e) => setProfileForm({ ...profileForm, subdistrict: e.target.value })}
              placeholder="สันพระเนตร"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">อำเภอ *</label>
            <input
              type="text"
              value={profileForm.district}
              onChange={(e) => setProfileForm({ ...profileForm, district: e.target.value })}
              placeholder="สันทราย"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">จังหวัด *</label>
            <input
              type="text"
              value={profileForm.province}
              onChange={(e) => setProfileForm({ ...profileForm, province: e.target.value })}
              placeholder="เชียงใหม่"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">รหัสไปรษณีย์</label>
            <input
              type="text"
              value={profileForm.postal_code}
              onChange={(e) => setProfileForm({ ...profileForm, postal_code: e.target.value })}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 flex items-center gap-2"
          >
            {savingProfile ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
            บันทึกข้อมูลโครงการ
          </button>
        </div>
      </form>

      {/* 2. Land Deeds (Multi-Deed + Multi-File per Deed) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="font-black text-slate-800 text-sm">ทะเบียนโฉนดที่ดินประจำโครงการ ({projectDeeds.length} ฉบับ)</h4>
            {projectDeeds.length > 0 && (
              <p className="text-xs text-emerald-700 font-bold mt-0.5">
                ข้อความโฉนดรวม: {formatDeedNumbers(projectDeeds)}
              </p>
            )}
          </div>
          <button
            onClick={() => openDeedModal()}
            className="px-3.5 py-2 rounded-xl bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 hover:bg-slate-900"
          >
            <Plus size={14} /> เพิ่มเลขโฉนด
          </button>
        </div>

        {projectDeeds.length === 0 ? (
          <p className="text-xs text-slate-400 italic py-4 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
            ยังไม่มีโฉนดที่ดินในโครงการนี้ กด &ldquo;เพิ่มเลขโฉนด&rdquo; เพื่อบันทึก (หนึ่งโครงการรองรับหลายโฉนด)
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {projectDeeds.map((deed) => {
              const deedFiles = currentProjectDocs.filter((d) => d.land_deed_id === deed.id);
              return (
                <div key={deed.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h5 className="font-black text-slate-800 text-sm">โฉนดเลขที่ {deed.deed_number}</h5>
                      <p className="text-xs text-slate-500">
                        {deed.land_number ? `เลขที่ดิน ${deed.land_number} · ` : ''}
                        {deed.survey_page ? `หน้าสำรวจ ${deed.survey_page}` : ''}
                      </p>
                      {deed.related_plot_ids.length > 0 && (
                        <p className="text-[11px] text-blue-700 font-bold mt-0.5">
                          แปลงที่เกี่ยวข้อง: {deed.related_plot_ids.join(', ')}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openDeedModal(deed)}
                        className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-blue-600 hover:border-blue-200"
                        title="แก้ไขข้อมูลโฉนด"
                        aria-label={`แก้ไขโฉนดเลขที่ ${deed.deed_number}`}
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingDeedTarget(deed)}
                        className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                        title="ลบข้อมูลโฉนด"
                        aria-label={`ลบโฉนดเลขที่ ${deed.deed_number}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Files linked to this deed */}
                  <div className="space-y-1.5">
                    {deedFiles.length === 0 ? (
                      <p className="text-[11px] text-amber-700 font-semibold">⚠ ยังไม่ได้อัปโหลดไฟล์โฉนด (ด้านหน้า/ด้านหลัง)</p>
                    ) : (
                      deedFiles.map((df) => (
                        <div key={df.id} className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs">
                          <span className="truncate font-semibold text-slate-700">{df.title} (v{df.version_number})</span>
                          <button
                            onClick={() => handleOpenDoc(df)}
                            className="text-blue-600 font-bold text-[11px] shrink-0 ml-2 hover:underline"
                          >
                            เปิดดู
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 hover:bg-emerald-50 hover:text-emerald-700">
                      <Upload size={12} /> อัปโหลดไฟล์โฉนด
                      <input
                        type="file"
                        multiple
                        accept=".pdf,image/jpeg,image/png"
                        onChange={(e) => {
                          void handleMultiFileUpload(e.target.files, 'land_deed', deed.id);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 hover:bg-blue-50 hover:text-blue-700">
                      <Camera size={12} /> ถ่ายภาพจากมือถือ
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => {
                          void handleMultiFileUpload(e.target.files, 'land_deed', deed.id);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. General Project Documents & Attachments */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h4 className="font-black text-slate-800 text-sm flex items-center gap-2">
          <FileText size={16} className="text-blue-600" /> คลังเอกสารประกอบโครงการสำหรับแนบท้ายสัญญา (รองรับเวอร์ชัน)
        </h4>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-bold text-slate-500 mb-1">ประเภทเอกสาร</label>
            <select
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value as ProjectDocumentCategory)}
              className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
            >
              {PROJECT_DOC_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </div>
          {uploadCategory === 'land_deed' && (
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-bold text-slate-500 mb-1">เชื่อมกับเลขโฉนด</label>
              <select
                value={uploadDeedId}
                onChange={(e) => setUploadDeedId(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
              >
                <option value="">-- ไม่ระบุโฉนด --</option>
                {projectDeeds.map((d) => (
                  <option key={d.id} value={d.id}>โฉนดเลขที่ {d.deed_number}</option>
                ))}
              </select>
            </div>
          )}
          <div className={uploadCategory === 'land_deed' ? 'sm:col-span-3' : 'sm:col-span-6'}>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">ชื่อเอกสาร (กรณีอัปโหลด 1 ไฟล์)</label>
            <input
              type="text"
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              placeholder="เช่น ผังลงแปลนบ้าน ไอลิน 6"
              className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-3 flex gap-1.5">
            <label className="flex-1 cursor-pointer px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-emerald-700">
              {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              เลือกหลายไฟล์
              <input
                type="file"
                multiple
                accept=".pdf,image/jpeg,image/png"
                onChange={(e) => {
                  void handleMultiFileUpload(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
                disabled={uploading}
              />
            </label>
          </div>
        </div>

        {currentProjectDocs.length === 0 ? (
          <p className="text-xs text-slate-400 italic text-center py-6">ยังไม่มีเอกสารแนบในโครงการนี้</p>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
            {currentProjectDocs.map((doc, idx) => {
              const catLabel = PROJECT_DOC_CATEGORIES.find((c) => c.value === doc.category)?.label || doc.category;
              const linkedDeed = projectDeeds.find((d) => d.id === doc.land_deed_id);
              const rootId = doc.parent_document_id || doc.id;
              const allVersions = projectDocuments
                .filter((d) => d.id === rootId || d.parent_document_id === rootId)
                .sort((a, b) => b.version_number - a.version_number);

              return (
                <div key={doc.id} className="p-3.5 bg-white space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {renamingDocId === doc.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={renamingTitle}
                            onChange={(e) => setRenamingTitle(e.target.value)}
                            className="flex-1 border border-emerald-400 rounded-lg px-2.5 py-1 text-xs font-bold"
                          />
                          <button onClick={() => handleSaveRename(doc.id)} className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-xs font-bold">
                            บันทึก
                          </button>
                          <button onClick={() => setRenamingDocId(null)} className="px-2 py-1 bg-slate-100 text-slate-600 rounded-lg text-xs">
                            ยกเลิก
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-black px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                            {catLabel}
                          </span>
                          {linkedDeed && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">
                              โฉนด {linkedDeed.deed_number}
                            </span>
                          )}
                          <span className="font-bold text-sm text-slate-800 truncate">{doc.title}</span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                            v{doc.version_number}
                          </span>
                        </div>
                      )}
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {doc.file_name} · {(doc.file_size / 1024).toFixed(0)} KB · อัปโหลด {formatThaiDateSafe(doc.created_at)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 flex-wrap shrink-0">
                      <button
                        onClick={() => handleReorder(doc, -1)}
                        disabled={idx === 0}
                        className="px-2 py-1 rounded-lg bg-slate-50 text-slate-600 text-xs font-bold disabled:opacity-30"
                        title="เลื่อนขึ้น"
                      >
                        ↑
                      </button>
                      <button
                        onClick={() => handleReorder(doc, 1)}
                        disabled={idx === currentProjectDocs.length - 1}
                        className="px-2 py-1 rounded-lg bg-slate-50 text-slate-600 text-xs font-bold disabled:opacity-30"
                        title="เลื่อนลง"
                      >
                        ↓
                      </button>
                      <button
                        onClick={() => handleOpenDoc(doc, false)}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 font-bold text-xs flex items-center gap-1 hover:bg-blue-100"
                      >
                        <ExternalLink size={12} /> ดู
                      </button>
                      <button
                        onClick={() => {
                          setRenamingDocId(doc.id);
                          setRenamingTitle(doc.title);
                        }}
                        className="p-1.5 rounded-lg bg-slate-50 text-slate-600 hover:bg-slate-200"
                        title="แก้ไขชื่อเอกสาร"
                      >
                        <Edit2 size={13} />
                      </button>
                      <label
                        className="cursor-pointer px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-700 font-bold text-xs flex items-center gap-1 hover:bg-amber-100"
                        title="เปลี่ยนไฟล์เป็นเวอร์ชันใหม่ (เก็บเวอร์ชันเดิมไว้ย้อนหลัง)"
                      >
                        <RefreshCw size={12} /> อัปเดตเวอร์ชัน
                        <input
                          type="file"
                          accept=".pdf,image/jpeg,image/png"
                          onChange={(e) => {
                            void handleMultiFileUpload(e.target.files, doc.category, doc.land_deed_id, doc.id);
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>
                      {allVersions.length > 1 && (
                        <button
                          onClick={() => setShowVersionHistoryFor(showVersionHistoryFor === doc.id ? null : doc.id)}
                          className="px-2 py-1.5 rounded-lg bg-slate-100 text-slate-600 font-bold text-xs flex items-center gap-1"
                        >
                          <History size={12} /> ({allVersions.length})
                        </button>
                      )}
                    </div>
                  </div>

                  {showVersionHistoryFor === doc.id && (
                    <div className="mt-2 pl-4 border-l-2 border-slate-200 space-y-1">
                      {allVersions.map((v) => (
                        <div key={v.id} className="text-[11px] text-slate-500 flex items-center justify-between">
                          <span>
                            v{v.version_number} {v.is_current ? '(ปัจจุบัน)' : '(เวอร์ชันเดิม)'} — {v.file_name} ({formatThaiDateSafe(v.created_at)})
                          </span>
                          <button onClick={() => handleOpenDoc(v)} className="text-blue-600 font-bold hover:underline">
                            เปิดดู
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add/Edit Land Deed Modal */}
      {deedModalOpen && (
        <div className="fixed inset-0 z-[260] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg p-6 border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-slate-800">
                {editingDeed ? 'แก้ไขข้อมูลโฉนดที่ดิน' : 'เพิ่มโฉนดที่ดินใหม่'}
              </h3>
              <button onClick={() => setDeedModalOpen(false)} className="p-2 rounded-xl text-slate-400 hover:bg-slate-100">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveDeed} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">เลขที่โฉนด *</label>
                <input
                  type="text"
                  value={deedForm.deed_number}
                  onChange={(e) => setDeedForm({ ...deedForm, deed_number: e.target.value })}
                  placeholder="เช่น 1545"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">เลขที่ดิน (ถ้ามี)</label>
                  <input
                    type="text"
                    value={deedForm.land_number}
                    onChange={(e) => setDeedForm({ ...deedForm, land_number: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">หน้าสำรวจ (ถ้ามี)</label>
                  <input
                    type="text"
                    value={deedForm.survey_page}
                    onChange={(e) => setDeedForm({ ...deedForm, survey_page: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">รายละเอียดตำแหน่งที่ดิน</label>
                <input
                  type="text"
                  value={deedForm.location_detail}
                  onChange={(e) => setDeedForm({ ...deedForm, location_detail: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm"
                />
              </div>
              {projectPlots.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    บ้านหรือแปลงที่เกี่ยวข้อง (เลือกได้หลายแปลง)
                  </label>
                  <div className="max-h-32 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200 flex flex-wrap gap-1.5">
                    {projectPlots.map((pl) => {
                      const active = deedForm.related_plot_ids.includes(pl.id);
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() =>
                            setDeedForm((prev) => ({
                              ...prev,
                              related_plot_ids: active
                                ? prev.related_plot_ids.filter((id) => id !== pl.id)
                                : [...prev.related_plot_ids, pl.id],
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-400'
                          }`}
                        >
                          {pl.plot_name || pl.id}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">หมายเหตุ</label>
                <textarea
                  rows={2}
                  value={deedForm.notes}
                  onChange={(e) => setDeedForm({ ...deedForm, notes: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setDeedModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm">
                  ยกเลิก
                </button>
                <button type="submit" disabled={savingDeed} className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold text-sm flex items-center gap-1.5">
                  {savingDeed && <Loader2 size={14} className="animate-spin" />} บันทึกโฉนด
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Land Deed Confirmation Modal */}
      {deletingDeedTarget && (
        <div className="fixed inset-0 z-[270] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 border border-slate-200 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <Trash2 size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-800">ยืนยันการลบข้อมูลโฉนด</h3>
                  <p className="text-xs font-bold text-rose-600 mt-0.5">
                    โฉนดเลขที่ {deletingDeedTarget.deed_number}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !deletingDeed && setDeletingDeedTarget(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100"
                disabled={deletingDeed}
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2 text-xs text-slate-600 bg-slate-50 rounded-2xl p-3.5 border border-slate-200">
              <p>
                ต้องการลบข้อมูลโฉนดเลขที่ <strong className="text-slate-800">{deletingDeedTarget.deed_number}</strong> ออกจากโครงการ{' '}
                <strong className="text-slate-800">{selectedProject}</strong> ใช่หรือไม่?
              </p>
              {currentProjectDocs.filter((d) => d.land_deed_id === deletingDeedTarget.id).length > 0 && (
                <p className="text-amber-700 font-semibold">
                  หมายเหตุ: มีไฟล์เอกสารที่เชื่อมกับโฉนดนี้จำนวน{' '}
                  {currentProjectDocs.filter((d) => d.land_deed_id === deletingDeedTarget.id).length} ไฟล์
                  ไฟล์จะยังคงอยู่ในคลังเอกสารโครงการ (ไม่ถูกลบ) เพื่อรักษาหลักฐานย้อนหลัง
                </p>
              )}
              <p className="text-slate-500">
                สัญญาที่ออกไปแล้วจะยังคงเก็บเลขที่โฉนดเดิมใน Snapshot ตามปกติ และไม่กระทบเอกสารเดิม
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletingDeedTarget(null)}
                disabled={deletingDeed}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm hover:bg-slate-200"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteDeed}
                disabled={deletingDeed}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold text-sm hover:bg-rose-700 flex items-center gap-1.5 disabled:opacity-60"
              >
                {deletingDeed ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                ยืนยันลบโฉนด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Hiring Company Document Confirmation Modal */}
      {deletingHcTarget && (
        <div className="fixed inset-0 z-[270] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 border border-slate-200 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <Trash2 size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-800">ยืนยันการลบเอกสารฝั่งผู้ว่าจ้าง</h3>
                  <p className="text-xs font-bold text-rose-600 mt-0.5">{deletingHcTarget.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !deletingHc && setDeletingHcTarget(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100"
                disabled={deletingHc}
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-slate-600 bg-slate-50 rounded-2xl p-3.5 border border-slate-200">
              ต้องการลบเอกสาร <strong className="text-slate-800">{deletingHcTarget.title}</strong> ออกจากคลังเอกสารฝั่งผู้ว่าจ้างใช่หรือไม่?
              สัญญาที่ออกไปแล้วจะยังคงเก็บเอกสารฉบับเดิมไว้ตามปกติ และสามารถอัปโหลดใหม่ภายหลังได้
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletingHcTarget(null)}
                disabled={deletingHc}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm hover:bg-slate-200"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteHc}
                disabled={deletingHc}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold text-sm hover:bg-rose-700 flex items-center gap-1.5 disabled:opacity-60"
              >
                {deletingHc ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                ยืนยันลบเอกสาร
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
