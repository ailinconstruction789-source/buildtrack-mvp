'use client';
import React, { useState } from 'react';
import {
  CheckCircle2,
  CopyPlus,
  Download,
  ExternalLink,
  FileText,
  History,
  Loader2,
  Printer,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ContractActivityLog,
  ContractAttachment,
  ContractDocument,
  ContractorContract,
  EmployerDocument,
  HiringCompanyDocument,
} from '@/types/contracts';
import {
  formatThaiDateSafe,
  getTodayBangkokIso,
} from '@/lib/contracts/contractDateUtils';
import { validateUploadFile } from '@/lib/contracts/contractValidation';
import {
  fetchLatestContractPrintBundlePdf,
  getPrivateDocumentSignedUrl,
  updateContractStatus,
  uploadSignedContractDocument,
} from '@/lib/contracts/contractService';
import { ContractStatusBadge } from './ContractStatusBadge';
import { appConfirm } from '@/lib/ui/appDialog';

interface ContractDetailViewProps {
  contract: ContractorContract;
  documents: ContractDocument[];
  attachments: ContractAttachment[];
  activityLogs: ContractActivityLog[];
  hiringCompanyDocuments?: HiringCompanyDocument[];
  employerDocuments?: EmployerDocument[];
  expiringThresholdDays: number;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onCloneNewVersion: (contract: ContractorContract) => void;
}

export default function ContractDetailView({
  contract,
  documents,
  attachments,
  activityLogs,
  hiringCompanyDocuments = [],
  employerDocuments = [],
  expiringThresholdDays,
  onClose,
  onRefresh,
  onCloneNewVersion,
}: ContractDetailViewProps) {
  const [signedDate, setSignedDate] = useState(contract.actual_signed_date || getTodayBangkokIso());
  const [signedNotes, setSignedNotes] = useState('');
  const [uploadingSigned, setUploadingSigned] = useState(false);
  const [printingBundle, setPrintingBundle] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const snap = contract.snapshot_data;
  const docxDoc = documents.find((d) => d.doc_kind === 'generated_docx');
  const pdfDoc = documents.find((d) => d.doc_kind === 'generated_pdf');
  const bundledDoc = documents.find((d) => d.doc_kind === 'bundled_pdf');
  const signedDocs = documents
    .filter((d) => d.doc_kind === 'signed_pdf')
    .sort((a, b) => b.version_number - a.version_number);

  const openFile = async (storagePath: string, downloadName?: string) => {
    setErrorMsg('');
    try {
      const url = await getPrivateDocumentSignedUrl(storagePath, downloadName);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถเปิดเอกสารได้');
    }
  };

  const handlePrintLatestBundle = async () => {
    setPrintingBundle(true);
    setErrorMsg('');
    try {
      const { blobUrl } = await fetchLatestContractPrintBundlePdf(contract.id, {
        includeHiringCompany: true,
        includeEmployer: true,
        includeProjectAttachments: true,
      });
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถสร้างชุดเอกสารสำหรับพิมพ์ได้');
    } finally {
      setPrintingBundle(false);
    }
  };

  const activeHiringDocsCount = hiringCompanyDocuments.filter((d) => d.is_active).length;
  const projectAttachCount = attachments.filter((a) => {
    const kind = a.document_snapshot?.source_kind;
    return kind !== 'hiring_company' && kind !== 'employer';
  }).length;

  const handleUploadSigned = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const valid = validateUploadFile({ name: file.name, type: file.type, size: file.size });
    if (!valid.valid) {
      setErrorMsg(valid.error || 'ไฟล์ไม่รองรับ');
      return;
    }
    setUploadingSigned(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await uploadSignedContractDocument({
        file,
        contract_id: contract.id,
        actual_signed_date: signedDate,
        notes: signedNotes,
      });
      setSignedNotes('');
      setSuccessMsg('อัปโหลดเอกสารสัญญาที่ลงนามแล้วเรียบร้อย (เก็บเป็นเวอร์ชันถาวร)');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'อัปโหลดเอกสารลงนามไม่สำเร็จ');
    } finally {
      setUploadingSigned(false);
      e.target.value = '';
    }
  };

  const handleMarkCompleted = async () => {
    if (!(await appConfirm(`ยืนยันเปลี่ยนสถานะสัญญา ${contract.contract_number} เป็น "สิ้นสุดสัญญา"?`))) return;
    setUpdatingStatus(true);
    setErrorMsg('');
    try {
      await updateContractStatus({ contract_id: contract.id, status: 'completed' });
      setSuccessMsg('เปลี่ยนสถานะเป็น "สิ้นสุดสัญญา" เรียบร้อยแล้ว');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เปลี่ยนสถานะไม่สำเร็จ');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleCancelContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelReason.trim()) {
      setErrorMsg('กรุณาระบุเหตุผลในการยกเลิกสัญญา');
      return;
    }
    setUpdatingStatus(true);
    setErrorMsg('');
    try {
      await updateContractStatus({
        contract_id: contract.id,
        status: 'cancelled',
        cancel_reason: cancelReason,
      });
      setCancelOpen(false);
      setSuccessMsg('ยกเลิกสัญญาและบันทึกเหตุผลเรียบร้อยแล้ว');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ยกเลิกสัญญาไม่สำเร็จ');
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[250] bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[94vh] flex flex-col border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-start justify-between gap-3 shrink-0">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-black px-2.5 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                {contract.contract_number}
              </span>
              <span className="text-xs text-slate-400 font-bold">v{contract.version_number}</span>
              <ContractStatusBadge
                status={contract.status}
                endDate={contract.end_date}
                expiringThresholdDays={expiringThresholdDays}
                compact
              />
            </div>
            <h3 className="text-lg font-black mt-1">
              {snap?.work_type?.contract_title || 'สัญญาจ้างช่าง'} — ช่าง: {snap?.worker?.name || '-'}
            </h3>
            <p className="text-xs text-slate-300">
              ผู้รับจ้างในสัญญา (นายจ้าง): {snap?.employer?.prefix}{snap?.employer?.full_name} · โครงการ {snap?.project?.contract_project_name || contract.project_name}
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
              ✓ {successMsg}
            </div>
          )}

          {/* Download & Print Action Bar (Calls exact immutable files + latest party docs print bundle!) */}
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {pdfDoc && (
                <button
                  onClick={handlePrintLatestBundle}
                  disabled={printingBundle}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center gap-1.5 hover:bg-emerald-700 shadow-sm disabled:opacity-60"
                >
                  {printingBundle ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />}
                  พิมพ์ชุดสัญญา + เอกสารประกอบล่าสุด
                </button>
              )}
              {pdfDoc && (
                <button
                  onClick={() => openFile(pdfDoc.storage_path)}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 hover:bg-slate-900"
                >
                  <FileText size={14} /> เปิดเฉพาะ PDF สัญญา
                </button>
              )}
              {docxDoc && (
                <button
                  onClick={() => openFile(docxDoc.storage_path, docxDoc.file_name)}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs flex items-center gap-1.5 hover:bg-blue-700"
                >
                  <Download size={14} /> ดาวน์โหลด Word (.docx)
                </button>
              )}
              {bundledDoc && (
                <button
                  onClick={() => openFile(bundledDoc.storage_path, bundledDoc.file_name)}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs flex items-center gap-1.5 hover:bg-indigo-700"
                >
                  <Download size={14} /> ดาวน์โหลดชุดแนบท้าย (ณ วันออกสัญญา)
                </button>
              )}
              <button
                onClick={() => onCloneNewVersion(contract)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs flex items-center gap-1.5 hover:bg-slate-200"
              >
                <CopyPlus size={14} /> สร้างสัญญาฉบับใหม่จากข้อมูลเดิม
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              ชุดพร้อมพิมพ์ล่าสุดจะรวมตัวสัญญาฉบับเดิม + เอกสารผู้ว่าจ้าง ({activeHiringDocsCount} ไฟล์) + เอกสารนายจ้าง ({employerDocuments.length} ไฟล์) + เอกสารโครงการ ({projectAttachCount} ไฟล์)
              {activeHiringDocsCount === 0 && employerDocuments.length === 0 && projectAttachCount === 0
                ? ' — หากยังไม่มีเอกสารแนบ สามารถพิมพ์ตัวสัญญา 3 หน้าได้ทันที หรือเพิ่มเอกสารทีหลังแล้วกลับมากดพิมพ์ใหม่ได้'
                : ''}
            </p>
          </div>

          {/* Immutable Snapshot Details */}
          <div className="bg-slate-50 rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-emerald-600" /> ข้อมูล Snapshot ณ วันที่ออกสัญญา (คงสภาพถาวร)
              </h4>
              <span className="text-[11px] text-slate-400 font-mono">
                Template v{contract.template_version} · ออกโดย {contract.created_by}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <p className="font-bold text-slate-400">ผู้ว่าจ้าง (ล็อกตามต้นฉบับ)</p>
                <p className="font-black text-slate-800 mt-0.5">{snap?.hiring_company?.legal_name}</p>
                <p className="text-slate-600">โดย {snap?.hiring_company?.authorized_signatory}</p>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <p className="font-bold text-slate-400">ผู้รับจ้างตามสัญญา (นายจ้าง)</p>
                <p className="font-black text-emerald-700 mt-0.5">
                  {snap?.employer?.prefix}{snap?.employer?.full_name}
                </p>
                <p className="text-slate-600">บ้านเลขที่ {snap?.employer?.formatted_address}</p>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <p className="font-bold text-slate-400">ช่างผู้ปฏิบัติงานจริง & งาน</p>
                <p className="font-black text-slate-800 mt-0.5">{snap?.worker?.name} ({snap?.worker?.phone})</p>
                <p className="text-slate-600">{snap?.work_type?.contract_work_name} · แปลง: {contract.plot_ids?.length ? contract.plot_ids.join(', ') : 'ทั้งโครงการ'}</p>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <p className="font-bold text-slate-400">โครงการ โฉนด และวันที่สำคัญ</p>
                <p className="font-bold text-slate-800 mt-0.5">
                  {snap?.project?.contract_project_name} · {snap?.project?.formatted_deed_numbers || '-'}
                </p>
                <p className="text-slate-600">
                  ทำสัญญา: {formatThaiDateSafe(contract.contract_date)} · เริ่ม–สิ้นสุด: {formatThaiDateSafe(contract.start_date)} – {formatThaiDateSafe(contract.end_date)} ({contract.duration_days} วัน)
                </p>
                <p className="text-slate-500 mt-0.5">
                  ลงนามจริง: <strong>{contract.actual_signed_date ? formatThaiDateSafe(contract.actual_signed_date) : 'ยังไม่ลงนาม'}</strong> · บันทึกเข้าระบบ: {formatThaiDateSafe(contract.issued_at)}
                </p>
              </div>
            </div>

            {contract.status === 'cancelled' && contract.cancel_reason && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                <strong>เหตุผลการยกเลิกสัญญา:</strong> {contract.cancel_reason} (โดย {contract.cancelled_by || '-'})
              </div>
            )}
          </div>

          {/* Signed Document Upload (Never overwrites existing signed docs!) */}
          {contract.status !== 'cancelled' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <Upload size={14} className="text-emerald-600" /> อัปโหลดเอกสารสัญญาที่ลงนามแล้ว (ห้ามแก้ไขทับฉบับเดิม เก็บเป็นเวอร์ชันถาวร)
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">วันที่ลงนามจริง *</label>
                  <input
                    type="date"
                    value={signedDate}
                    onChange={(e) => setSignedDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">หมายเหตุ (ถ้ามี)</label>
                  <input
                    type="text"
                    value={signedNotes}
                    onChange={(e) => setSignedNotes(e.target.value)}
                    placeholder="เช่น ลงนามครบทั้ง 2 ฝ่ายพร้อมพยาน"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="cursor-pointer w-full px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-emerald-700">
                    {uploadingSigned ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                    เลือกไฟล์ลงนาม
                    <input
                      type="file"
                      accept=".pdf,image/jpeg,image/png"
                      onChange={handleUploadSigned}
                      className="hidden"
                      disabled={uploadingSigned}
                    />
                  </label>
                </div>
              </div>

              {signedDocs.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  {signedDocs.map((sd) => (
                    <div key={sd.id} className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-emerald-900 truncate">
                          ✓ ฉบับลงนาม v{sd.version_number}: {sd.file_name}
                        </p>
                        <p className="text-[11px] text-emerald-700">
                          อัปโหลดโดย {sd.uploaded_by} · {formatThaiDateSafe(sd.created_at)}
                          {sd.sha256_hash ? ` · SHA256: ${sd.sha256_hash.slice(0, 12)}...` : ''}
                        </p>
                      </div>
                      <button
                        onClick={() => openFile(sd.storage_path)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 font-bold text-xs flex items-center gap-1 shrink-0"
                      >
                        <ExternalLink size={12} /> เปิดดู
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Attachments Snapshot List */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <FileText size={14} className="text-blue-600" /> เอกสารแนบท้ายสัญญาชุดเดิม ({attachments.length} รายการ)
            </h4>
            {attachments.length === 0 ? (
              <p className="text-xs text-slate-400 italic">ไม่มีเอกสารแนบท้ายเพิ่มเติม</p>
            ) : (
              <div className="space-y-1.5">
                {attachments.map((att, idx) => (
                  <div key={att.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-700 truncate">
                      {idx + 1}. {att.document_snapshot.title} (v{att.document_snapshot.version_number})
                      {att.document_snapshot.deed_number ? ` · โฉนด ${att.document_snapshot.deed_number}` : ''}
                    </span>
                    <button
                      onClick={() => openFile(att.document_snapshot.storage_path, att.document_snapshot.file_name)}
                      className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-bold text-xs flex items-center gap-1 shrink-0"
                    >
                      <Download size={12} /> ดาวน์โหลด
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Audit / Activity History */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <History size={14} className="text-slate-500" /> ประวัติการดำเนินการ ({activityLogs.length})
            </h4>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {activityLogs.map((log) => (
                <div key={log.id} className="text-xs text-slate-600 flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-0">
                  <span>
                    <strong className="text-slate-800">{log.action}</strong> โดย {log.actor_username} ({log.actor_role})
                  </span>
                  <span className="text-[11px] text-slate-400 shrink-0">{formatThaiDateSafe(log.created_at)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Status Actions */}
          {contract.status !== 'cancelled' && contract.status !== 'completed' && (
            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={updatingStatus}
                onClick={handleMarkCompleted}
                className="px-4 py-2 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 font-bold text-xs hover:bg-blue-100 flex items-center gap-1.5"
              >
                <CheckCircle2 size={14} /> ปิดสัญญา (สิ้นสุดสัญญา)
              </button>
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => setCancelOpen(!cancelOpen)}
                className="px-4 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs hover:bg-rose-100 flex items-center gap-1.5"
              >
                <XCircle size={14} /> ยกเลิกสัญญา
              </button>
            </div>
          )}

          {cancelOpen && (
            <form onSubmit={handleCancelContract} className="p-4 rounded-2xl bg-rose-50 border border-rose-200 space-y-3">
              <label className="block text-xs font-black text-rose-800">ระบุเหตุผลในการยกเลิกสัญญา *</label>
              <textarea
                rows={2}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="เช่น เปลี่ยนแปลงขอบเขตงาน / ออกสัญญาฉบับใหม่แทน..."
                className="w-full bg-white border border-rose-300 rounded-xl px-3 py-2 text-xs"
                required
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCancelOpen(false)} className="px-3 py-1.5 rounded-lg bg-white text-slate-600 text-xs font-bold">
                  ปิด
                </button>
                <button type="submit" disabled={updatingStatus} className="px-4 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold flex items-center gap-1.5">
                  {updatingStatus && <Loader2 size={13} className="animate-spin" />} ยืนยันยกเลิกสัญญา
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
