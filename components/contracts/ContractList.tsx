'use client';
import React, { useMemo, useState } from 'react';
import {
  CopyPlus,
  Download,
  Eye,
  FileEdit,
  FileText,
  Printer,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ContractAttachment,
  ContractDocument,
  ContractDraft,
  ContractorContract,
  ContractorEmployer,
  WorkType,
} from '@/types/contracts';
import {
  computeContractTiming,
  formatThaiDateSafe,
} from '@/lib/contracts/contractDateUtils';
import {
  deleteContractDraft,
  getPrivateDocumentSignedUrl,
} from '@/lib/contracts/contractService';
import { ContractStatusBadge } from './ContractStatusBadge';
import { appConfirm } from '@/lib/ui/appDialog';

export type ContractQuickFilter =
  | 'all'
  | 'draft'
  | 'pending_signature'
  | 'signed'
  | 'expiring_soon'
  | 'overdue'
  | 'completed'
  | 'cancelled';

interface ContractListProps {
  contracts: ContractorContract[];
  drafts: ContractDraft[];
  contractDocuments: ContractDocument[];
  contractAttachments: ContractAttachment[];
  employers: ContractorEmployer[];
  workTypes: WorkType[];
  projects: Array<{ name: string }>;
  expiringThresholdDays: number;
  onChangeExpiringThreshold: (days: number) => void;
  quickFilter: ContractQuickFilter;
  onChangeQuickFilter: (f: ContractQuickFilter) => void;
  onViewContract: (contract: ContractorContract) => void;
  onResumeDraft: (draft: ContractDraft) => void;
  onCloneNewVersion: (contract: ContractorContract) => void;
  onRefresh: () => Promise<void>;
}

export default function ContractList({
  contracts,
  drafts,
  contractDocuments,
  contractAttachments,
  employers,
  workTypes,
  projects,
  expiringThresholdDays,
  onChangeExpiringThreshold,
  quickFilter,
  onChangeQuickFilter,
  onViewContract,
  onResumeDraft,
  onCloneNewVersion,
  onRefresh,
}: ContractListProps) {
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('all');
  const [workTypeFilter, setWorkTypeFilter] = useState('all');
  const [employerFilter, setEmployerFilter] = useState('all');

  const docsByContract = useMemo(() => {
    const map = new Map<string, ContractDocument[]>();
    contractDocuments.forEach((d) => {
      const arr = map.get(d.contract_id) || [];
      arr.push(d);
      map.set(d.contract_id, arr);
    });
    return map;
  }, [contractDocuments]);

  const attsByContract = useMemo(() => {
    const map = new Map<string, ContractAttachment[]>();
    contractAttachments.forEach((a) => {
      const arr = map.get(a.contract_id) || [];
      arr.push(a);
      map.set(a.contract_id, arr);
    });
    return map;
  }, [contractAttachments]);

  const filteredContracts = useMemo(() => {
    if (quickFilter === 'draft') return [];
    const q = search.trim().toLowerCase();
    return contracts.filter((c) => {
      if (projectFilter !== 'all' && c.project_name !== projectFilter) return false;
      if (workTypeFilter !== 'all' && c.work_type_id !== workTypeFilter) return false;
      if (employerFilter !== 'all' && c.employer_id !== employerFilter) return false;

      const timing = computeContractTiming(c.end_date, c.status, expiringThresholdDays);
      if (quickFilter === 'pending_signature' && c.status !== 'pending_signature') return false;
      if (quickFilter === 'signed' && c.status !== 'signed') return false;
      if (quickFilter === 'completed' && c.status !== 'completed') return false;
      if (quickFilter === 'cancelled' && c.status !== 'cancelled') return false;
      if (quickFilter === 'expiring_soon' && !timing.isExpiringSoon) return false;
      if (quickFilter === 'overdue' && !timing.isOverdue) return false;

      if (!q) return true;
      const workerName = (c.snapshot_data?.worker?.name || '').toLowerCase();
      const empName = `${c.snapshot_data?.employer?.prefix || ''}${c.snapshot_data?.employer?.full_name || ''}`.toLowerCase();
      const workName = (c.snapshot_data?.work_type?.contract_work_name || '').toLowerCase();
      return (
        c.contract_number.toLowerCase().includes(q) ||
        workerName.includes(q) ||
        empName.includes(q) ||
        c.project_name.toLowerCase().includes(q) ||
        workName.includes(q)
      );
    });
  }, [contracts, quickFilter, search, projectFilter, workTypeFilter, employerFilter, expiringThresholdDays]);

  const handleOpenFile = async (storagePath: string, downloadName?: string) => {
    const url = await getPrivateDocumentSignedUrl(storagePath, downloadName);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleDiscardDraft = async (draft: ContractDraft) => {
    if (!(await appConfirm('ยืนยันยกเลิกฉบับร่างนี้?'))) return;
    await deleteContractDraft(draft.id);
    await onRefresh();
  };

  return (
    <div className="space-y-4">
      {/* Drafts Section */}
      {(quickFilter === 'draft' || (quickFilter === 'all' && drafts.length > 0)) && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
              <FileEdit size={14} /> สัญญาฉบับร่างที่บันทึกค้างไว้ ({drafts.length} รายการ)
            </h4>
          </div>
          {drafts.length === 0 ? (
            <p className="text-xs text-amber-700 italic">ไม่มีสัญญาฉบับร่าง</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {drafts.map((d) => (
                <div key={d.id} className="bg-white p-3 rounded-xl border border-amber-200 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-black text-slate-800 truncate">
                      ช่าง: {d.payload?.worker_name || '(ยังไม่ระบุชื่อ)'} · ขั้นที่ {d.current_step}/6
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      โครงการ: {d.payload?.project_name || 'ยังไม่เลือก'} · บันทึกโดย {d.created_by} ({formatThaiDateSafe(d.updated_at)})
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => onResumeDraft(d)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700"
                    >
                      ทำต่อ
                    </button>
                    <button
                      onClick={() => void handleDiscardDraft(d)}
                      className="p-1.5 rounded-lg bg-slate-100 text-slate-500 hover:text-rose-600"
                      title="ลบฉบับร่าง"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาเลขที่สัญญา (BT-...), ชื่อช่าง, นายจ้าง, โครงการ, ประเภทงาน..."
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:border-emerald-500"
            />
          </div>
          <div className="flex items-center gap-2 text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
            <SlidersHorizontal size={14} className="text-slate-400" />
            <span>เตือนใกล้ครบกำหนด:</span>
            <input
              type="number"
              min={1}
              max={180}
              value={expiringThresholdDays}
              onChange={(e) => onChangeExpiringThreshold(Math.max(1, Number(e.target.value) || 30))}
              className="w-14 bg-white border border-slate-200 rounded-lg px-2 py-1 text-center font-black text-slate-800"
            />
            <span>วัน</span>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <select
            value={quickFilter}
            onChange={(e) => onChangeQuickFilter(e.target.value as ContractQuickFilter)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700"
          >
            <option value="all">ทุกสถานะสัญญา</option>
            <option value="draft">ฉบับร่าง ({drafts.length})</option>
            <option value="pending_signature">รอลงนาม</option>
            <option value="signed">ลงนามแล้ว</option>
            <option value="expiring_soon">ใกล้ครบกำหนด (≤ {expiringThresholdDays} วัน)</option>
            <option value="overdue">เกินกำหนด</option>
            <option value="completed">สิ้นสุดสัญญา</option>
            <option value="cancelled">ยกเลิก</option>
          </select>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700"
          >
            <option value="all">ทุกโครงการ</option>
            {projects.map((p) => (
              <option key={p.name} value={p.name}>{p.name}</option>
            ))}
          </select>
          <select
            value={workTypeFilter}
            onChange={(e) => setWorkTypeFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700"
          >
            <option value="all">ทุกประเภทงาน</option>
            {workTypes.map((w) => (
              <option key={w.id} value={w.id}>{w.display_name}</option>
            ))}
          </select>
          <select
            value={employerFilter}
            onChange={(e) => setEmployerFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700"
          >
            <option value="all">ทุกนายจ้าง</option>
            {employers.map((e) => (
              <option key={e.id} value={e.id}>
                {e.prefix}{e.first_name} {e.last_name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Contract Table / Cards */}
      {quickFilter !== 'draft' && (
        filteredContracts.length === 0 ? (
          <div className="text-center py-12 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
            <FileText className="mx-auto text-slate-300 mb-2" size={36} />
            <p className="text-sm font-bold text-slate-500">ไม่พบรายการสัญญาตามเงื่อนไขที่เลือก</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredContracts.map((ct) => {
              const docs = docsByContract.get(ct.id) || [];
              const atts = attsByContract.get(ct.id) || [];
              const docx = docs.find((d) => d.doc_kind === 'generated_docx');
              const pdf = docs.find((d) => d.doc_kind === 'generated_pdf');
              const bundled = docs.find((d) => d.doc_kind === 'bundled_pdf');
              const timing = computeContractTiming(ct.end_date, ct.status, expiringThresholdDays);

              return (
                <div
                  key={ct.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 hover:border-emerald-300 transition-all space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-black px-2.5 py-0.5 rounded-lg bg-slate-900 text-white">
                          {ct.contract_number}
                        </span>
                        <span className="text-[11px] font-bold text-slate-400">v{ct.version_number}</span>
                        <ContractStatusBadge
                          status={ct.status}
                          endDate={ct.end_date}
                          expiringThresholdDays={expiringThresholdDays}
                          compact
                        />
                      </div>

                      <h4 className="font-black text-slate-800 text-sm sm:text-base">
                        ช่าง: {ct.snapshot_data?.worker?.name || '-'} ·{' '}
                        <span className="text-emerald-700">{ct.snapshot_data?.work_type?.contract_work_name}</span>
                      </h4>
                      <p className="text-xs text-slate-600">
                        ผู้รับจ้าง (นายจ้าง): <strong>{ct.snapshot_data?.employer?.prefix}{ct.snapshot_data?.employer?.full_name}</strong> · โครงการ:{' '}
                        <strong>{ct.snapshot_data?.project?.contract_project_name || ct.project_name}</strong>
                        {ct.plot_ids?.length > 0 ? ` (แปลง ${ct.plot_ids.join(', ')})` : ' (ระดับโครงการ)'}
                      </p>
                      <p className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>ทำสัญญา: {formatThaiDateSafe(ct.contract_date)}</span>
                        <span>เริ่ม–สิ้นสุด: {formatThaiDateSafe(ct.start_date)} – {formatThaiDateSafe(ct.end_date)} ({ct.duration_days} วัน)</span>
                        {timing.daysRemaining !== null && (
                          <span className={timing.daysRemaining < 0 ? 'text-rose-600 font-bold' : 'text-slate-600 font-semibold'}>
                            {timing.daysRemaining < 0
                              ? `เกินกำหนด ${Math.abs(timing.daysRemaining)} วัน`
                              : `คงเหลือ ${timing.daysRemaining} วัน`}
                          </span>
                        )}
                        <span>ผู้จัดทำ: {ct.created_by}</span>
                        <span>แนบท้าย: {atts.length} ไฟล์</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-1.5 shrink-0">
                      <button
                        onClick={() => onViewContract(ct)}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 text-white font-bold text-xs flex items-center gap-1 hover:bg-slate-800"
                      >
                        <Eye size={13} /> เปิดดู
                      </button>
                      {pdf && (
                        <button
                          onClick={() => void handleOpenFile(pdf.storage_path)}
                          className="px-2.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 font-bold text-xs flex items-center gap-1 hover:bg-emerald-100"
                          title="พิมพ์ / เปิด PDF"
                        >
                          <Printer size={13} /> PDF
                        </button>
                      )}
                      {docx && (
                        <button
                          onClick={() => void handleOpenFile(docx.storage_path, docx.file_name)}
                          className="px-2.5 py-1.5 rounded-xl bg-blue-50 text-blue-700 font-bold text-xs flex items-center gap-1 hover:bg-blue-100"
                          title="ดาวน์โหลด Word (.docx)"
                        >
                          <Download size={13} /> Word
                        </button>
                      )}
                      {bundled && (
                        <button
                          onClick={() => void handleOpenFile(bundled.storage_path, bundled.file_name)}
                          className="px-2.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 font-bold text-xs flex items-center gap-1 hover:bg-indigo-100"
                          title="ดาวน์โหลด PDF พร้อมเอกสารแนบ"
                        >
                          <Download size={13} /> +แนบท้าย
                        </button>
                      )}
                      {ct.status === 'pending_signature' && (
                        <button
                          onClick={() => onViewContract(ct)}
                          className="px-2.5 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 font-bold text-xs flex items-center gap-1 hover:bg-amber-100"
                        >
                          <Upload size={13} /> อัปโหลดลงนาม
                        </button>
                      )}
                      <button
                        onClick={() => onCloneNewVersion(ct)}
                        className="p-1.5 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200"
                        title="สร้างสัญญาฉบับใหม่จากข้อมูลเดิม"
                      >
                        <CopyPlus size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}
