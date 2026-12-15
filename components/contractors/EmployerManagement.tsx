'use client';
import React, { useMemo, useState } from 'react';
import {
  Building2,
  Camera,
  Check,
  Edit2,
  Eye,
  FileText,
  Loader2,
  Phone,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import type {
  ContractorContract,
  ContractorEmployer,
  ContractorRecord,
  EmployerDocument,
  EmployerDocumentType,
} from '@/types/contracts';
import {
  findDuplicateEmployers,
  formatEmployerAddress,
  formatEmployerDisplayName,
  validateEmployerInput,
  validateUploadFile,
} from '@/lib/contracts/contractValidation';
import {
  deleteEmployerDocument,
  getPrivateDocumentSignedUrl,
  saveEmployerRecord,
  toggleEmployerActive,
  updateEmployerDocumentMeta,
  uploadEmployerDocument,
} from '@/lib/contracts/contractService';
import { formatThaiDateSafe } from '@/lib/contracts/contractDateUtils';
import { ContractStatusBadge } from '../contracts/ContractStatusBadge';
import { appConfirm } from '@/lib/ui/appDialog';

const PREFIX_OPTIONS = ['นาย', 'นาง', 'นางสาว', 'หจก.', 'บจก.'];

export const EMPLOYER_DOC_TYPE_LABELS: Record<EmployerDocumentType, string> = {
  id_doc: 'สำเนาบัตรประชาชน / ยืนยันตัวตน',
  employer_doc: 'เอกสารการเป็นนายจ้าง / ทะเบียนบ้าน',
  other: 'เอกสารอื่นที่เกี่ยวข้อง',
};

interface PendingEmployerDoc {
  localId: string;
  file: File;
  doc_type: EmployerDocumentType;
  title: string;
}

export interface EmployerFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingEmployers: ContractorEmployer[];
  existingDocuments?: EmployerDocument[];
  editingEmployer?: ContractorEmployer | null;
  actorUsername: string;
  onSaved: (employer: ContractorEmployer) => void;
  onDocumentsChanged?: () => Promise<void>;
}

export function EmployerFormModal({
  isOpen,
  onClose,
  existingEmployers,
  existingDocuments = [],
  editingEmployer,
  actorUsername,
  onSaved,
  onDocumentsChanged,
}: EmployerFormModalProps) {
  const [form, setForm] = useState({
    prefix: editingEmployer?.prefix || 'นาย',
    first_name: editingEmployer?.first_name || '',
    last_name: editingEmployer?.last_name || '',
    phone: editingEmployer?.phone || '',
    house_no: editingEmployer?.house_no || '',
    moo: editingEmployer?.moo || '',
    village: editingEmployer?.village || '',
    soi: editingEmployer?.soi || '',
    road: editingEmployer?.road || '',
    subdistrict: editingEmployer?.subdistrict || '',
    district: editingEmployer?.district || '',
    province: editingEmployer?.province || 'เชียงใหม่',
    postal_code: editingEmployer?.postal_code || '',
    notes: editingEmployer?.notes || '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');

  // Pending documents queued during add/edit
  const [pendingDocs, setPendingDocs] = useState<PendingEmployerDoc[]>([]);
  const [newDocType, setNewDocType] = useState<EmployerDocumentType>('id_doc');
  const [newDocTitle, setNewDocTitle] = useState('');
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editingDocTitle, setEditingDocTitle] = useState('');
  const [editingDocType, setEditingDocType] = useState<EmployerDocumentType>('id_doc');
  const [docBusyId, setDocBusyId] = useState<string | null>(null);

  const [formKey, setFormKey] = useState<string>('');
  const nextKey = isOpen ? editingEmployer?.id || 'new' : 'closed';
  if (formKey !== nextKey) {
    setFormKey(nextKey);
    if (isOpen) {
      setForm({
        prefix: editingEmployer?.prefix || 'นาย',
        first_name: editingEmployer?.first_name || '',
        last_name: editingEmployer?.last_name || '',
        phone: editingEmployer?.phone || '',
        house_no: editingEmployer?.house_no || '',
        moo: editingEmployer?.moo || '',
        village: editingEmployer?.village || '',
        soi: editingEmployer?.soi || '',
        road: editingEmployer?.road || '',
        subdistrict: editingEmployer?.subdistrict || '',
        district: editingEmployer?.district || '',
        province: editingEmployer?.province || 'เชียงใหม่',
        postal_code: editingEmployer?.postal_code || '',
        notes: editingEmployer?.notes || '',
      });
      setErrors({});
      setServerError('');
      setPendingDocs([]);
      setNewDocType('id_doc');
      setNewDocTitle('');
      setEditingDocId(null);
    }
  }

  const duplicates = useMemo(
    () =>
      findDuplicateEmployers(
        existingEmployers,
        form.first_name,
        form.last_name,
        form.phone,
        editingEmployer?.id
      ),
    [existingEmployers, form.first_name, form.last_name, form.phone, editingEmployer?.id]
  );

  const currentEmployerDocs = useMemo(
    () => (editingEmployer ? existingDocuments.filter((d) => d.employer_id === editingEmployer.id) : []),
    [editingEmployer, existingDocuments]
  );

  if (!isOpen) return null;

  const handleQueueFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setServerError('');
    const added: PendingEmployerDoc[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const check = validateUploadFile({ name: f.name, type: f.type, size: f.size });
      if (!check.valid) {
        setServerError(`${f.name}: ${check.error || 'ไฟล์ไม่รองรับ'}`);
        return;
      }
      const title =
        files.length === 1 && newDocTitle.trim()
          ? newDocTitle.trim()
          : f.name.replace(/\.[^.]+$/, '');
      added.push({
        localId: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
        file: f,
        doc_type: newDocType,
        title,
      });
    }
    setPendingDocs((prev) => [...prev, ...added]);
    setNewDocTitle('');
  };

  const handleSaveExistingDocEdit = async (docId: string) => {
    if (!editingDocTitle.trim()) return;
    setDocBusyId(docId);
    setServerError('');
    try {
      await updateEmployerDocumentMeta(docId, {
        title: editingDocTitle.trim(),
        doc_type: editingDocType,
      });
      setEditingDocId(null);
      if (onDocumentsChanged) await onDocumentsChanged();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'แก้ไขข้อมูลเอกสารไม่สำเร็จ');
    } finally {
      setDocBusyId(null);
    }
  };

  const handleDeleteExistingDoc = async (doc: EmployerDocument) => {
    if (!(await appConfirm(`ยืนยันลบเอกสาร "${doc.title}" ออกจากทะเบียนนายจ้าง?`))) return;
    setDocBusyId(doc.id);
    setServerError('');
    try {
      await deleteEmployerDocument(doc.id);
      if (onDocumentsChanged) await onDocumentsChanged();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'ลบเอกสารไม่สำเร็จ');
    } finally {
      setDocBusyId(null);
    }
  };

  const handleOpenExistingDoc = async (doc: EmployerDocument) => {
    try {
      const url = await getPrivateDocumentSignedUrl(doc.storage_path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'เปิดเอกสารไม่สำเร็จ');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateEmployerInput(form);
    if (!check.valid) {
      setErrors(check.errors);
      return;
    }
    setSaving(true);
    setServerError('');
    try {
      const saved = await saveEmployerRecord(
        {
          ...form,
          is_active: editingEmployer ? editingEmployer.is_active : true,
          created_by: actorUsername,
        },
        editingEmployer?.id || null
      );

      if (pendingDocs.length > 0) {
        const failedNames: string[] = [];
        for (const item of pendingDocs) {
          try {
            await uploadEmployerDocument({
              file: item.file,
              employer_id: saved.id,
              doc_type: item.doc_type,
              title: item.title.trim() || item.file.name,
            });
          } catch {
            failedNames.push(item.title || item.file.name);
          }
        }
        if (failedNames.length > 0) {
          onSaved(saved);
          setServerError(
            `บันทึกข้อมูลนายจ้างแล้ว แต่อัปโหลดเอกสารไม่สำเร็จ: ${failedNames.join(', ')} (สามารถเข้าไปอัปโหลดเพิ่มภายหลังได้)`
          );
          setSaving(false);
          return;
        }
      }

      onSaved(saved);
      onClose();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'บันทึกข้อมูลนายจ้างไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[260] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto border border-slate-200">
        <div className="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between z-10">
          <div>
            <h3 className="text-lg font-black text-slate-800">
              {editingEmployer ? 'แก้ไขข้อมูลนายจ้าง (ผู้รับจ้างตามสัญญา)' : 'เพิ่มนายจ้างใหม่ (ผู้รับจ้างตามสัญญา)'}
            </h3>
            <p className="text-xs text-slate-500">
              ข้อมูลนายจ้างจะถูกใช้เป็นชื่อคู่สัญญาฝ่ายผู้รับจ้างและผู้ลงลายมือชื่อในเอกสารสัญญา
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {duplicates.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex gap-2.5 items-start">
              <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
              <div>
                <p className="font-bold">พบข้อมูลนายจ้างที่อาจซ้ำกันในระบบ ({duplicates.length} รายการ)</p>
                <ul className="mt-1 list-disc list-inside space-y-0.5">
                  {duplicates.slice(0, 3).map((d) => (
                    <li key={d.id}>
                      {d.prefix}{d.first_name} {d.last_name} {d.phone ? `(${d.phone})` : ''} — {formatEmployerAddress(d)}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {serverError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
              {serverError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-3">
              <label className="block text-xs font-bold text-slate-600 mb-1">คำนำหน้า *</label>
              <select
                value={form.prefix}
                onChange={(e) => setForm({ ...form, prefix: e.target.value })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              >
                {PREFIX_OPTIONS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              {errors.prefix && <p className="text-[11px] text-rose-600 mt-1">{errors.prefix}</p>}
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-bold text-slate-600 mb-1">ชื่อ *</label>
              <input
                type="text"
                value={form.first_name}
                onChange={(e) => setForm({ ...form, first_name: e.target.value })}
                placeholder="เช่น สมชาย"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
              {errors.first_name && <p className="text-[11px] text-rose-600 mt-1">{errors.first_name}</p>}
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs font-bold text-slate-600 mb-1">นามสกุล *</label>
              <input
                type="text"
                value={form.last_name}
                onChange={(e) => setForm({ ...form, last_name: e.target.value })}
                placeholder="เช่น ใจดี"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
              {errors.last_name && <p className="text-[11px] text-rose-600 mt-1">{errors.last_name}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">เบอร์โทรศัพท์</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="08X-XXX-XXXX"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
              {errors.phone && <p className="text-[11px] text-rose-600 mt-1">{errors.phone}</p>}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">บ้านเลขที่ *</label>
              <input
                type="text"
                value={form.house_no}
                onChange={(e) => setForm({ ...form, house_no: e.target.value })}
                placeholder="เช่น 455 หรือ 99/12"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
              {errors.house_no && <p className="text-[11px] text-rose-600 mt-1">{errors.house_no}</p>}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">หมู่ที่</label>
              <input
                type="text"
                value={form.moo}
                onChange={(e) => setForm({ ...form, moo: e.target.value })}
                placeholder="เช่น 5"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">หมู่บ้าน</label>
              <input
                type="text"
                value={form.village}
                onChange={(e) => setForm({ ...form, village: e.target.value })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">ซอย</label>
              <input
                type="text"
                value={form.soi}
                onChange={(e) => setForm({ ...form, soi: e.target.value })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">ถนน</label>
              <input
                type="text"
                value={form.road}
                onChange={(e) => setForm({ ...form, road: e.target.value })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">ตำบล / แขวง *</label>
              <input
                type="text"
                value={form.subdistrict}
                onChange={(e) => setForm({ ...form, subdistrict: e.target.value })}
                placeholder="เช่น เมืองเล็น"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
              {errors.subdistrict && <p className="text-[11px] text-rose-600 mt-1">{errors.subdistrict}</p>}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">อำเภอ / เขต *</label>
              <input
                type="text"
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
                placeholder="เช่น สันทราย"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
              {errors.district && <p className="text-[11px] text-rose-600 mt-1">{errors.district}</p>}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">จังหวัด *</label>
              <input
                type="text"
                value={form.province}
                onChange={(e) => setForm({ ...form, province: e.target.value })}
                placeholder="เช่น เชียงใหม่"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
              {errors.province && <p className="text-[11px] text-rose-600 mt-1">{errors.province}</p>}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">รหัสไปรษณีย์</label>
              <input
                type="text"
                value={form.postal_code}
                onChange={(e) => setForm({ ...form, postal_code: e.target.value })}
                placeholder="50210"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">หมายเหตุ</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-emerald-500"
            />
          </div>

          {/* Employer Documents Upload / Edit / Delete right inside Add/Edit Modal */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div>
              <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                <FileText size={14} className="text-emerald-600" />
                เอกสารประกอบนายจ้าง (ไม่บังคับ — ใช้รวมพิมพ์พร้อมสัญญา และมาเพิ่ม/แก้ไข/ลบทีหลังได้)
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                เช่น สำเนาบัตรประชาชน หรือเอกสารยืนยันตัวตน (รองรับ PDF, JPG, PNG สูงสุด 15MB)
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-5">
                <select
                  value={newDocType}
                  onChange={(e) => setNewDocType(e.target.value as EmployerDocumentType)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                >
                  <option value="id_doc">{EMPLOYER_DOC_TYPE_LABELS.id_doc}</option>
                  <option value="employer_doc">{EMPLOYER_DOC_TYPE_LABELS.employer_doc}</option>
                  <option value="other">{EMPLOYER_DOC_TYPE_LABELS.other}</option>
                </select>
              </div>
              <div className="sm:col-span-7">
                <input
                  type="text"
                  value={newDocTitle}
                  onChange={(e) => setNewDocTitle(e.target.value)}
                  placeholder="ชื่อเอกสาร (เว้นว่างเพื่อใช้ชื่อไฟล์)"
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs flex items-center gap-1.5 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300">
                <Upload size={13} /> เลือกไฟล์แนบ (หลายไฟล์ได้)
                <input
                  type="file"
                  multiple
                  accept=".pdf,image/jpeg,image/png"
                  onChange={(e) => {
                    handleQueueFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
              <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs flex items-center gap-1.5 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300">
                <Camera size={13} /> ถ่ายภาพจากมือถือ
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    handleQueueFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>

            {/* Queued files waiting to upload on submit */}
            {pendingDocs.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[11px] font-bold text-emerald-700">
                  ไฟล์รออัปโหลดเมื่อกดบันทึก ({pendingDocs.length} ไฟล์):
                </p>
                {pendingDocs.map((pd) => (
                  <div
                    key={pd.localId}
                    className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-col sm:flex-row sm:items-center gap-2 text-xs"
                  >
                    <input
                      type="text"
                      value={pd.title}
                      onChange={(e) =>
                        setPendingDocs((prev) =>
                          prev.map((x) => (x.localId === pd.localId ? { ...x, title: e.target.value } : x))
                        )
                      }
                      className="flex-1 bg-white border border-emerald-200 rounded-lg px-2 py-1 text-xs font-bold"
                    />
                    <select
                      value={pd.doc_type}
                      onChange={(e) =>
                        setPendingDocs((prev) =>
                          prev.map((x) =>
                            x.localId === pd.localId
                              ? { ...x, doc_type: e.target.value as EmployerDocumentType }
                              : x
                          )
                        )
                      }
                      className="bg-white border border-emerald-200 rounded-lg px-2 py-1 text-[11px] font-bold"
                    >
                      <option value="id_doc">บัตรประชาชน/ยืนยันตัวตน</option>
                      <option value="employer_doc">เอกสารนายจ้าง</option>
                      <option value="other">อื่น ๆ</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setPendingDocs((prev) => prev.filter((x) => x.localId !== pd.localId))}
                      className="p-1.5 rounded-lg bg-white text-rose-600 border border-rose-200 hover:bg-rose-50 self-end sm:self-center"
                      title="นำไฟล์ออก"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Existing uploaded documents when editing an employer */}
            {editingEmployer && currentEmployerDocs.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-slate-200">
                <p className="text-[11px] font-bold text-slate-600">
                  เอกสารที่บันทึกไว้แล้ว ({currentEmployerDocs.length} ไฟล์):
                </p>
                {currentEmployerDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-2 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    {editingDocId === doc.id ? (
                      <div className="flex flex-wrap items-center gap-1.5 flex-1">
                        <input
                          type="text"
                          value={editingDocTitle}
                          onChange={(e) => setEditingDocTitle(e.target.value)}
                          className="flex-1 min-w-[140px] border border-emerald-400 rounded-lg px-2 py-1 text-xs font-bold"
                        />
                        <select
                          value={editingDocType}
                          onChange={(e) => setEditingDocType(e.target.value as EmployerDocumentType)}
                          className="border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-bold"
                        >
                          <option value="id_doc">บัตรประชาชน/ยืนยันตัวตน</option>
                          <option value="employer_doc">เอกสารนายจ้าง</option>
                          <option value="other">อื่น ๆ</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleSaveExistingDocEdit(doc.id)}
                          disabled={docBusyId === doc.id}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-xs flex items-center gap-1"
                        >
                          <Check size={12} /> บันทึก
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDocId(null)}
                          className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-xs"
                        >
                          ยกเลิก
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">
                              {EMPLOYER_DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type}
                            </span>
                            <span className="font-bold text-slate-800 truncate">{doc.title}</span>
                          </div>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {doc.file_name} · {(doc.file_size / 1024).toFixed(0)} KB
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenExistingDoc(doc)}
                            className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 font-bold text-[11px] hover:bg-blue-100"
                          >
                            เปิดดู
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDocId(doc.id);
                              setEditingDocTitle(doc.title);
                              setEditingDocType(doc.doc_type);
                            }}
                            className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
                            title="แก้ไขชื่อ/ประเภทเอกสาร"
                          >
                            <Edit2 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteExistingDoc(doc)}
                            disabled={docBusyId === doc.id}
                            className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                            title="ลบเอกสาร"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200 text-xs">
            <span className="font-bold text-slate-500 block mb-1">ตัวอย่างข้อความที่จะปรากฏในสัญญา:</span>
            <p className="text-slate-800 font-semibold">
              {form.prefix}{form.first_name || '...'} {form.last_name || '...'} อยู่บ้านเลขที่{' '}
              {formatEmployerAddress(form) || '...'}
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm hover:bg-slate-200"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 flex items-center gap-2 disabled:opacity-50"
            >
              {saving && <Loader2 size={16} className="animate-spin" />}
              {editingEmployer ? 'บันทึกการแก้ไข' : 'เพิ่มนายจ้าง'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface EmployerManagementProps {
  employers: ContractorEmployer[];
  employerDocuments: EmployerDocument[];
  contractors: ContractorRecord[];
  contracts: ContractorContract[];
  actorUsername: string;
  onRefresh: () => Promise<void>;
  onSelectContract?: (contract: ContractorContract) => void;
}

export default function EmployerManagement({
  employers,
  employerDocuments,
  contractors,
  contracts,
  actorUsername,
  onRefresh,
  onSelectContract,
}: EmployerManagementProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('active');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingEmployer, setEditingEmployer] = useState<ContractorEmployer | null>(null);
  const [selectedEmployer, setSelectedEmployer] = useState<ContractorEmployer | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docType, setDocType] = useState<EmployerDocumentType>('id_doc');
  const [docTitle, setDocTitle] = useState('');
  const [editingDetailDocId, setEditingDetailDocId] = useState<string | null>(null);
  const [editingDetailDocTitle, setEditingDetailDocTitle] = useState('');
  const [editingDetailDocType, setEditingDetailDocType] = useState<EmployerDocumentType>('id_doc');
  const [detailDocBusyId, setDetailDocBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string>('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employers.filter((e) => {
      if (statusFilter === 'active' && !e.is_active) return false;
      if (statusFilter === 'inactive' && e.is_active) return false;
      if (!q) return true;
      const full = `${e.prefix}${e.first_name} ${e.last_name}`.toLowerCase();
      const addr = formatEmployerAddress(e).toLowerCase();
      return full.includes(q) || (e.phone || '').toLowerCase().includes(q) || addr.includes(q);
    });
  }, [employers, search, statusFilter]);

  const handleToggleActive = async (emp: ContractorEmployer) => {
    try {
      await toggleEmployerActive(emp.id, !emp.is_active);
      await onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'เปลี่ยนสถานะไม่สำเร็จ');
    }
  };

  const handleUploadDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !selectedEmployer) return;
    setUploadingDoc(true);
    setFeedback('');
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const valid = validateUploadFile({ name: file.name, type: file.type, size: file.size });
        if (!valid.valid) {
          throw new Error(`${file.name}: ${valid.error || 'ไฟล์ไม่รองรับ'}`);
        }
        await uploadEmployerDocument({
          file,
          employer_id: selectedEmployer.id,
          doc_type: docType,
          title: files.length === 1 && docTitle.trim() ? docTitle.trim() : file.name.replace(/\.[^.]+$/, ''),
        });
      }
      setDocTitle('');
      await onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'อัปโหลดเอกสารไม่สำเร็จ');
    } finally {
      setUploadingDoc(false);
      e.target.value = '';
    }
  };

  const handleSaveDetailDocEdit = async (docId: string) => {
    if (!editingDetailDocTitle.trim()) return;
    setDetailDocBusyId(docId);
    setFeedback('');
    try {
      await updateEmployerDocumentMeta(docId, {
        title: editingDetailDocTitle.trim(),
        doc_type: editingDetailDocType,
      });
      setEditingDetailDocId(null);
      await onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'แก้ไขข้อมูลเอกสารไม่สำเร็จ');
    } finally {
      setDetailDocBusyId(null);
    }
  };

  const handleDeleteDetailDoc = async (doc: EmployerDocument) => {
    if (!(await appConfirm(`ยืนยันลบเอกสาร "${doc.title}" ของนายจ้างนี้?`))) return;
    setDetailDocBusyId(doc.id);
    setFeedback('');
    try {
      await deleteEmployerDocument(doc.id);
      await onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'ลบเอกสารไม่สำเร็จ');
    } finally {
      setDetailDocBusyId(null);
    }
  };

  const handleOpenPrivateDoc = async (doc: EmployerDocument) => {
    try {
      const url = await getPrivateDocumentSignedUrl(doc.storage_path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'ไม่สามารถเปิดเอกสารได้');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex flex-col sm:flex-row gap-2 flex-1">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาชื่อนายจ้าง เบอร์โทร หรือที่อยู่..."
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:border-emerald-500"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-slate-700 outline-none"
          >
            <option value="active">ใช้งานอยู่</option>
            <option value="inactive">ปิดการใช้งาน</option>
            <option value="all">ทั้งหมด</option>
          </select>
        </div>
        <button
          onClick={() => {
            setEditingEmployer(null);
            setIsFormOpen(true);
          }}
          className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 flex items-center justify-center gap-2 shadow-sm"
        >
          <Plus size={16} /> เพิ่มนายจ้าง
        </button>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-between">
          <span>{feedback}</span>
          <button onClick={() => setFeedback('')}><X size={14} /></button>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="text-center py-12 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
          <Users className="mx-auto text-slate-300 mb-2" size={36} />
          <p className="text-sm font-bold text-slate-500">ยังไม่พบข้อมูลนายจ้างตามเงื่อนไข</p>
          <p className="text-xs text-slate-400 mt-1">เพิ่มทะเบียนนายจ้างเพื่อนํากลับมาใช้ซ้ำในการทำสัญญาช่างในสังกัดได้ทันที</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filtered.map((emp) => {
            const { signatureName } = formatEmployerDisplayName(emp);
            const empWorkers = contractors.filter((c) => c.current_employer_id === emp.id);
            const empContracts = contracts.filter((c) => c.employer_id === emp.id);
            const empProjects = Array.from(new Set(empContracts.map((c) => c.project_name)));
            const empDocs = employerDocuments.filter((d) => d.employer_id === emp.id);

            return (
              <div
                key={emp.id}
                className={`p-4 rounded-2xl border transition-all ${
                  emp.is_active ? 'bg-white border-slate-200 hover:border-emerald-300' : 'bg-slate-50 border-slate-200 opacity-75'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-black text-slate-800 text-base truncate">{signatureName}</h4>
                      {!emp.is_active && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">
                          ปิดใช้งาน
                        </span>
                      )}
                    </div>
                    {emp.phone && (
                      <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <Phone size={12} /> {emp.phone}
                      </p>
                    )}
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                      บ้านเลขที่ {formatEmployerAddress(emp)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => setSelectedEmployer(emp)}
                      className="p-2 rounded-xl bg-slate-50 text-slate-600 hover:bg-blue-50 hover:text-blue-600"
                      title="ดูรายละเอียด ช่างในสังกัด และเอกสาร"
                    >
                      <Eye size={16} />
                    </button>
                    <button
                      onClick={() => {
                        setEditingEmployer(emp);
                        setIsFormOpen(true);
                      }}
                      className="p-2 rounded-xl bg-slate-50 text-slate-600 hover:bg-emerald-50 hover:text-emerald-600"
                      title="แก้ไขนายจ้าง"
                    >
                      <Edit2 size={16} />
                    </button>
                    <button
                      onClick={() => handleToggleActive(emp)}
                      className={`p-2 rounded-xl bg-slate-50 ${
                        emp.is_active ? 'text-slate-500 hover:bg-rose-50 hover:text-rose-600' : 'text-emerald-600 hover:bg-emerald-50'
                      }`}
                      title={emp.is_active ? 'ปิดการใช้งาน (คงประวัติสัญญาไว้)' : 'เปิดใช้งานอีกครั้ง'}
                    >
                      {emp.is_active ? <UserX size={16} /> : <UserCheck size={16} />}
                    </button>
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap gap-2 text-[11px] font-bold">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700">
                    👷 ช่างในสังกัด {empWorkers.length} คน
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700">
                    📄 สัญญา {empContracts.length} ฉบับ
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600">
                    🏗️ {empProjects.length} โครงการ
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600">
                    📎 เอกสาร {empDocs.length} ไฟล์
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail Modal for Employer */}
      {selectedEmployer && (
        <div className="fixed inset-0 z-[250] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto border border-slate-200">
            <div className="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between z-10">
              <div>
                <h3 className="text-lg font-black text-slate-800">
                  {formatEmployerDisplayName(selectedEmployer).signatureName}
                </h3>
                <p className="text-xs text-slate-500">
                  บ้านเลขที่ {formatEmployerAddress(selectedEmployer)}
                  {selectedEmployer.phone ? ` · โทร ${selectedEmployer.phone}` : ''}
                </p>
              </div>
              <button onClick={() => setSelectedEmployer(null)} className="p-2 rounded-xl text-slate-400 hover:bg-slate-100">
                <X size={20} />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* Affiliated Workers */}
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                  <Users size={14} /> ช่างผู้ปฏิบัติงานในสังกัดปัจจุบัน
                </h4>
                {contractors.filter((c) => c.current_employer_id === selectedEmployer.id).length === 0 ? (
                  <p className="text-xs text-slate-400 italic">ยังไม่มีช่างในสังกัดปัจจุบัน</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {contractors
                      .filter((c) => c.current_employer_id === selectedEmployer.id)
                      .map((w) => (
                        <div key={w.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                          <div>
                            <p className="text-sm font-bold text-slate-800">{w.name}</p>
                            <p className="text-xs text-slate-500">{w.phone || 'ไม่ระบุเบอร์'}</p>
                          </div>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${w.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                            {w.status === 'active' ? 'ใช้งาน' : 'ปิดใช้งาน'}
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Contract History */}
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                  <FileText size={14} /> ประวัติสัญญาทั้งหมดในฐานะผู้รับจ้าง
                </h4>
                {contracts.filter((c) => c.employer_id === selectedEmployer.id).length === 0 ? (
                  <p className="text-xs text-slate-400 italic">ยังไม่มีสัญญาที่ออกภายใต้ชื่อนายจ้างนี้</p>
                ) : (
                  <div className="space-y-2">
                    {contracts
                      .filter((c) => c.employer_id === selectedEmployer.id)
                      .map((ct) => (
                        <div key={ct.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-black text-slate-800">
                              {ct.contract_number} · ช่าง: {ct.snapshot_data?.worker?.name || '-'}
                            </p>
                            <p className="text-xs text-slate-500">
                              {ct.snapshot_data?.work_type?.contract_work_name} · โครงการ {ct.project_name} · {formatThaiDateSafe(ct.start_date)} – {formatThaiDateSafe(ct.end_date)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <ContractStatusBadge status={ct.status} endDate={ct.end_date} compact />
                            {onSelectContract && (
                              <button
                                onClick={() => {
                                  setSelectedEmployer(null);
                                  onSelectContract(ct);
                                }}
                                className="text-xs font-bold text-blue-600 hover:underline"
                              >
                                เปิดดู
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Employer Documents */}
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                  <Building2 size={14} /> เอกสารประกอบนายจ้าง (ใช้รวมพิมพ์พร้อมสัญญาได้ · เพิ่ม/แก้ไข/ลบได้ตลอดเวลา)
                </h4>
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 mb-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as EmployerDocumentType)}
                      className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                    >
                      <option value="id_doc">{EMPLOYER_DOC_TYPE_LABELS.id_doc}</option>
                      <option value="employer_doc">{EMPLOYER_DOC_TYPE_LABELS.employer_doc}</option>
                      <option value="other">{EMPLOYER_DOC_TYPE_LABELS.other}</option>
                    </select>
                    <input
                      type="text"
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="ชื่อเอกสาร (ถ้าไม่ระบุใช้ชื่อไฟล์)"
                      className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-slate-900">
                      {uploadingDoc ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                      อัปโหลดไฟล์ (PDF/รูปภาพ)
                      <input type="file" multiple accept=".pdf,image/jpeg,image/png" onChange={handleUploadDoc} className="hidden" disabled={uploadingDoc} />
                    </label>
                    <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-blue-50 hover:text-blue-700">
                      <Camera size={14} /> ถ่ายภาพจากมือถือ
                      <input type="file" accept="image/*" capture="environment" onChange={handleUploadDoc} className="hidden" disabled={uploadingDoc} />
                    </label>
                  </div>
                </div>

                {employerDocuments.filter((d) => d.employer_id === selectedEmployer.id).length === 0 ? (
                  <p className="text-xs text-slate-400 italic">ยังไม่มีเอกสารประกอบ (ไม่บังคับ สามารถเพิ่มภายหลังได้)</p>
                ) : (
                  <div className="space-y-1.5">
                    {employerDocuments
                      .filter((d) => d.employer_id === selectedEmployer.id)
                      .map((doc) => (
                        <div key={doc.id} className="p-2.5 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          {editingDetailDocId === doc.id ? (
                            <div className="flex flex-wrap items-center gap-1.5 flex-1">
                              <input
                                type="text"
                                value={editingDetailDocTitle}
                                onChange={(e) => setEditingDetailDocTitle(e.target.value)}
                                className="flex-1 min-w-[140px] border border-emerald-400 rounded-lg px-2.5 py-1 text-xs font-bold"
                              />
                              <select
                                value={editingDetailDocType}
                                onChange={(e) => setEditingDetailDocType(e.target.value as EmployerDocumentType)}
                                className="border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold"
                              >
                                <option value="id_doc">บัตรประชาชน/ยืนยันตัวตน</option>
                                <option value="employer_doc">เอกสารนายจ้าง</option>
                                <option value="other">อื่น ๆ</option>
                              </select>
                              <button
                                onClick={() => handleSaveDetailDocEdit(doc.id)}
                                disabled={detailDocBusyId === doc.id}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-xs"
                              >
                                บันทึก
                              </button>
                              <button
                                onClick={() => setEditingDetailDocId(null)}
                                className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-xs"
                              >
                                ยกเลิก
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                                    {EMPLOYER_DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type}
                                  </span>
                                  <p className="text-xs font-bold text-slate-800 truncate">{doc.title}</p>
                                </div>
                                <p className="text-[11px] text-slate-400 mt-0.5">
                                  {doc.file_name} · {(doc.file_size / 1024).toFixed(0)} KB · {formatThaiDateSafe(doc.created_at)}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  onClick={() => handleOpenPrivateDoc(doc)}
                                  className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 font-bold text-xs flex items-center gap-1 hover:bg-blue-100"
                                >
                                  <ExternalLink size={12} /> เปิดดู
                                </button>
                                <button
                                  onClick={() => {
                                    setEditingDetailDocId(doc.id);
                                    setEditingDetailDocTitle(doc.title);
                                    setEditingDetailDocType(doc.doc_type);
                                  }}
                                  className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
                                  title="แก้ไขชื่อ/ประเภทเอกสาร"
                                  aria-label={`แก้ไขเอกสารนายจ้าง ${doc.title}`}
                                >
                                  <Edit2 size={13} />
                                </button>
                                <button
                                  onClick={() => handleDeleteDetailDoc(doc)}
                                  disabled={detailDocBusyId === doc.id}
                                  className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                                  title="ลบเอกสาร"
                                  aria-label={`ลบเอกสารนายจ้าง ${doc.title}`}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <EmployerFormModal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        existingEmployers={employers}
        existingDocuments={employerDocuments}
        editingEmployer={editingEmployer}
        actorUsername={actorUsername}
        onSaved={() => {
          void onRefresh();
        }}
        onDocumentsChanged={onRefresh}
      />
    </div>
  );
}
