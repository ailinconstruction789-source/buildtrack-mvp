'use client';
import React, { useMemo, useState } from 'react';
import {
  Building2,
  Edit2,
  Eye,
  FileCheck2,
  FilePlus2,
  History,
  Loader2,
  Phone,
  Power,
  Search,
  User,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ContractDraft,
  ContractorContract,
  ContractorEmployer,
  ContractorEmployerHistory,
  ContractorRecord,
  WorkType,
} from '@/types/contracts';
import {
  computeContractTiming,
  formatThaiDateSafe,
} from '@/lib/contracts/contractDateUtils';
import { formatEmployerDisplayName } from '@/lib/contracts/contractValidation';
import {
  toggleContractorActiveStatus,
  updateContractorRecord,
} from '@/lib/contracts/contractService';
import { ContractStatusBadge } from '../contracts/ContractStatusBadge';
import { appConfirm } from '@/lib/ui/appDialog';

export type WorkerStatusFilter =
  | 'all'
  | 'no_contract'
  | 'draft'
  | 'pending_signature'
  | 'signed'
  | 'expiring_soon'
  | 'overdue'
  | 'completed'
  | 'cancelled'
  | 'inactive';

interface ContractorListProps {
  contractors: ContractorRecord[];
  employers: ContractorEmployer[];
  employerHistory: ContractorEmployerHistory[];
  workTypes: WorkType[];
  contracts: ContractorContract[];
  drafts: ContractDraft[];
  projects: Array<{ name: string }>;
  expiringThresholdDays: number;
  statusFilter: WorkerStatusFilter;
  onChangeStatusFilter: (f: WorkerStatusFilter) => void;
  actorUsername: string;
  actorRole: string;
  onStartNewContractor: () => void;
  onMakeContractForLegacy: (contractor: ContractorRecord) => void;
  onCreateAdditionalContract: (contractor: ContractorRecord) => void;
  onViewContract: (contract: ContractorContract) => void;
  onRefresh: () => Promise<void>;
}

export default function ContractorList({
  contractors,
  employers,
  employerHistory,
  workTypes,
  contracts,
  drafts,
  projects,
  expiringThresholdDays,
  statusFilter,
  onChangeStatusFilter,
  actorUsername,
  actorRole,
  onStartNewContractor,
  onMakeContractForLegacy,
  onCreateAdditionalContract,
  onViewContract,
  onRefresh,
}: ContractorListProps) {
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('all');
  const [workTypeFilter, setWorkTypeFilter] = useState('all');
  const [employerFilter, setEmployerFilter] = useState('all');

  const [detailContractor, setDetailContractor] = useState<ContractorRecord | null>(null);
  const [editingContractor, setEditingContractor] = useState<ContractorRecord | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    phone: '',
    primary_work_type_id: '',
    current_employer_id: '',
    notes: '',
    syncAssignmentName: true,
    employerChangeReason: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const employerMap = useMemo(() => new Map(employers.map((e) => [e.id, e])), [employers]);
  const workTypeMap = useMemo(() => new Map(workTypes.map((w) => [w.id, w])), [workTypes]);

  const contractsByContractor = useMemo(() => {
    const map = new Map<number, ContractorContract[]>();
    contracts.forEach((c) => {
      const arr = map.get(c.contractor_id) || [];
      arr.push(c);
      map.set(c.contractor_id, arr);
    });
    return map;
  }, [contracts]);

  const draftsByContractor = useMemo(() => {
    const map = new Map<number, ContractDraft[]>();
    drafts.forEach((d) => {
      if (!d.contractor_id) return;
      const arr = map.get(d.contractor_id) || [];
      arr.push(d);
      map.set(d.contractor_id, arr);
    });
    return map;
  }, [drafts]);

  const visibleContractors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contractors
      .filter((c) => c.status !== 'pending_contract')
      .filter((c) => {
        const myContracts = contractsByContractor.get(c.id) || [];
        const myDrafts = draftsByContractor.get(c.id) || [];
        const emp = c.current_employer_id ? employerMap.get(c.current_employer_id) : null;
        const wt = c.primary_work_type_id ? workTypeMap.get(c.primary_work_type_id) : null;
        const relatedProjects = Array.from(new Set(myContracts.map((ct) => ct.project_name)));

        if (statusFilter === 'inactive') {
          if (c.status !== 'inactive') return false;
        } else if (statusFilter === 'no_contract') {
          if (myContracts.length > 0 || c.status === 'inactive') return false;
        } else if (statusFilter === 'draft') {
          if (myDrafts.length === 0) return false;
        } else if (statusFilter === 'pending_signature') {
          if (!myContracts.some((ct) => ct.status === 'pending_signature')) return false;
        } else if (statusFilter === 'signed') {
          if (!myContracts.some((ct) => ct.status === 'signed')) return false;
        } else if (statusFilter === 'completed') {
          if (!myContracts.some((ct) => ct.status === 'completed')) return false;
        } else if (statusFilter === 'cancelled') {
          if (!myContracts.some((ct) => ct.status === 'cancelled')) return false;
        } else if (statusFilter === 'expiring_soon') {
          if (!myContracts.some((ct) => computeContractTiming(ct.end_date, ct.status, expiringThresholdDays).isExpiringSoon)) {
            return false;
          }
        } else if (statusFilter === 'overdue') {
          if (!myContracts.some((ct) => computeContractTiming(ct.end_date, ct.status, expiringThresholdDays).isOverdue)) {
            return false;
          }
        }

        if (projectFilter !== 'all' && !relatedProjects.includes(projectFilter)) return false;
        if (
          workTypeFilter !== 'all' &&
          c.primary_work_type_id !== workTypeFilter &&
          !myContracts.some((ct) => ct.work_type_id === workTypeFilter)
        ) {
          return false;
        }
        if (
          employerFilter !== 'all' &&
          c.current_employer_id !== employerFilter &&
          !myContracts.some((ct) => ct.employer_id === employerFilter)
        ) {
          return false;
        }

        if (!q) return true;
        const empStr = emp ? formatEmployerDisplayName(emp).signatureName.toLowerCase() : '';
        const wtStr = wt ? `${wt.display_name} ${wt.contract_work_name}`.toLowerCase() : '';
        const contractMatch = myContracts.some(
          (ct) =>
            ct.contract_number.toLowerCase().includes(q) ||
            ct.project_name.toLowerCase().includes(q) ||
            (ct.snapshot_data?.work_type?.contract_work_name || '').toLowerCase().includes(q) ||
            `${ct.snapshot_data?.employer?.prefix || ''}${ct.snapshot_data?.employer?.full_name || ''}`
              .toLowerCase()
              .includes(q)
        );
        return (
          c.name.toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          empStr.includes(q) ||
          wtStr.includes(q) ||
          contractMatch
        );
      });
  }, [
    contractors,
    contractsByContractor,
    draftsByContractor,
    employerMap,
    workTypeMap,
    statusFilter,
    projectFilter,
    workTypeFilter,
    employerFilter,
    search,
    expiringThresholdDays,
  ]);

  const openEditModal = (c: ContractorRecord) => {
    setEditingContractor(c);
    setEditForm({
      name: c.name,
      phone: c.phone || '',
      primary_work_type_id: c.primary_work_type_id || '',
      current_employer_id: c.current_employer_id || '',
      notes: c.notes || '',
      syncAssignmentName: true,
      employerChangeReason: '',
    });
    setErrorMsg('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingContractor || !editForm.name.trim()) return;
    setSavingEdit(true);
    setErrorMsg('');
    try {
      await updateContractorRecord(editingContractor.id, {
        name: editForm.name,
        phone: editForm.phone,
        primary_work_type_id: editForm.primary_work_type_id || null,
        current_employer_id: editForm.current_employer_id || null,
        notes: editForm.notes,
        syncAssignmentName: editForm.syncAssignmentName,
        previousName: editingContractor.name,
        employerChangeReason: editForm.employerChangeReason,
        actorUsername,
        actorRole,
      });
      setEditingContractor(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'แก้ไขข้อมูลช่างไม่สำเร็จ');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleStatus = async (c: ContractorRecord) => {
    const nextActive = c.status !== 'active';
    if (
      !(await appConfirm(
        nextActive
          ? `ยืนยันเปิดใช้งานช่าง "${c.name}" อีกครั้ง?`
          : `ยืนยันปิดการใช้งานช่าง "${c.name}"? (ข้อมูลประวัติงานและสัญญาทั้งหมดจะยังคงอยู่ครบถ้วน)`
      ))
    ) {
      return;
    }
    try {
      await toggleContractorActiveStatus(c.id, nextActive, actorUsername, actorRole);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เปลี่ยนสถานะไม่สำเร็จ');
    }
  };

  return (
    <div className="space-y-4">
      {/* Search & Multi-Filter Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาชื่อช่าง เบอร์โทร ชื่อนายจ้าง โครงการ ประเภทงาน หรือเลขที่สัญญา..."
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:border-emerald-500"
            />
          </div>
          <button
            onClick={onStartNewContractor}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-black text-sm hover:bg-emerald-700 flex items-center justify-center gap-2 shadow-sm shrink-0"
          >
            <FilePlus2 size={17} /> เพิ่มช่างใหม่ (พร้อมสร้างสัญญา)
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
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
          <select
            value={statusFilter}
            onChange={(e) => onChangeStatusFilter(e.target.value as WorkerStatusFilter)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700"
          >
            <option value="all">ทุกสถานะสัญญา</option>
            <option value="no_contract">ยังไม่มีสัญญา</option>
            <option value="draft">มีฉบับร่าง</option>
            <option value="pending_signature">รอลงนาม</option>
            <option value="signed">ลงนามแล้ว</option>
            <option value="expiring_soon">ใกล้ครบกำหนด</option>
            <option value="overdue">เกินกำหนด</option>
            <option value="completed">สัญญาสิ้นสุด</option>
            <option value="cancelled">สัญญายกเลิก</option>
            <option value="inactive">ปิดการใช้งาน</option>
          </select>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg('')}><X size={14} /></button>
        </div>
      )}

      {/* Workers List */}
      {visibleContractors.length === 0 ? (
        <div className="text-center py-12 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
          <Wrench className="mx-auto text-slate-300 mb-2" size={36} />
          <p className="text-sm font-bold text-slate-500">ไม่พบรายชื่อช่างตามเงื่อนไขที่ค้นหา</p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleContractors.map((c) => {
            const myContracts = contractsByContractor.get(c.id) || [];
            const latestContract = myContracts[0] || null;
            const emp = c.current_employer_id ? employerMap.get(c.current_employer_id) : null;
            const wt = c.primary_work_type_id ? workTypeMap.get(c.primary_work_type_id) : null;
            const relatedProjects = Array.from(new Set(myContracts.map((ct) => ct.project_name)));

            return (
              <div
                key={c.id}
                className={`bg-white rounded-2xl border p-4 transition-all space-y-3 ${
                  c.status === 'inactive'
                    ? 'border-slate-200 bg-slate-50/70 opacity-75'
                    : 'border-slate-200 hover:border-emerald-300'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  {/* Left: Worker Identity & Key Info */}
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-slate-800 text-base">{c.name}</span>
                      {c.is_legacy && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                          ช่างเดิมในระบบ
                        </span>
                      )}
                      {c.status === 'inactive' && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                          ปิดการใช้งาน
                        </span>
                      )}
                      {wt && (
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                          {wt.display_name}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="flex items-center gap-1">
                        <Phone size={12} className="text-slate-400" /> {c.phone || 'ไม่ระบุเบอร์'}
                      </span>
                      <span className="flex items-center gap-1">
                        <User size={12} className="text-slate-400" /> นายจ้าง:{' '}
                        <strong className="text-slate-800">
                          {emp ? formatEmployerDisplayName(emp).signatureName : 'ยังไม่ระบุนายจ้าง'}
                        </strong>
                      </span>
                      <span className="flex items-center gap-1">
                        <Building2 size={12} className="text-slate-400" /> โครงการ:{' '}
                        <strong>{relatedProjects.length > 0 ? relatedProjects.join(', ') : '-'}</strong>
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                      <span>จำนวนสัญญา: <strong className="text-slate-700">{myContracts.length} ฉบับ</strong></span>
                      {latestContract && (
                        <>
                          <span>ทำสัญญาล่าสุด: {formatThaiDateSafe(latestContract.contract_date)}</span>
                          <span>สิ้นสุดสัญญา: {formatThaiDateSafe(latestContract.end_date)}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right: Action Buttons */}
                  <div className="flex flex-wrap gap-1.5 shrink-0">
                    {myContracts.length === 0 ? (
                      <button
                        onClick={() => onMakeContractForLegacy(c)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-black text-xs hover:bg-emerald-700 flex items-center gap-1.5 shadow-sm"
                      >
                        <FileCheck2 size={14} /> ทำสัญญา
                      </button>
                    ) : (
                      <button
                        onClick={() => onCreateAdditionalContract(c)}
                        className="px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-xs hover:bg-emerald-100 flex items-center gap-1"
                      >
                        <FilePlus2 size={14} /> สร้างสัญญาเพิ่มเติม
                      </button>
                    )}
                    <button
                      onClick={() => setDetailContractor(c)}
                      className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 flex items-center gap-1"
                    >
                      <Eye size={14} /> ดูรายละเอียด/ประวัติ
                    </button>
                    <button
                      onClick={() => openEditModal(c)}
                      className="p-2 rounded-xl bg-slate-50 text-blue-600 hover:bg-blue-100"
                      title="แก้ไขข้อมูลช่าง"
                    >
                      <Edit2 size={15} />
                    </button>
                    <button
                      onClick={() => void handleToggleStatus(c)}
                      className={`p-2 rounded-xl ${
                        c.status === 'active'
                          ? 'bg-slate-50 text-slate-500 hover:bg-rose-50 hover:text-rose-600'
                          : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                      }`}
                      title={c.status === 'active' ? 'ปิดการใช้งาน' : 'เปิดใช้งานอีกครั้ง'}
                    >
                      <Power size={15} />
                    </button>
                  </div>
                </div>

                {/* Per-Contract Status Breakdown (NEVER a single boolean!) */}
                <div className="pt-2.5 border-t border-slate-100">
                  {myContracts.length === 0 ? (
                    <ContractStatusBadge status="no_contract" compact />
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {myContracts.map((ct) => (
                        <button
                          key={ct.id}
                          onClick={() => onViewContract(ct)}
                          className="text-left px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 transition-all flex items-center gap-2 text-[11px]"
                        >
                          <span className="font-mono font-black text-slate-700">{ct.contract_number}</span>
                          <span className="font-bold text-slate-600">
                            {ct.project_name} · {ct.snapshot_data?.work_type?.contract_work_name}
                          </span>
                          <ContractStatusBadge
                            status={ct.status}
                            endDate={ct.end_date}
                            expiringThresholdDays={expiringThresholdDays}
                            compact
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Contractor Detail Modal */}
      {detailContractor && (
        <div className="fixed inset-0 z-[245] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto border border-slate-200">
            <div className="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between z-10">
              <div>
                <h3 className="text-lg font-black text-slate-800">{detailContractor.name}</h3>
                <p className="text-xs text-slate-500">
                  ID #{detailContractor.id} · โทร {detailContractor.phone || 'ไม่ระบุ'}
                </p>
              </div>
              <button onClick={() => setDetailContractor(null)} className="p-2 rounded-xl text-slate-400 hover:bg-slate-100">
                <X size={20} />
              </button>
            </div>
            <div className="p-6 space-y-5">
              {/* Contracts List */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">
                    ประวัติสัญญาทั้งหมด ({(contractsByContractor.get(detailContractor.id) || []).length} ฉบับ)
                  </h4>
                  <button
                    onClick={() => {
                      const target = detailContractor;
                      setDetailContractor(null);
                      if ((contractsByContractor.get(target.id) || []).length === 0) {
                        onMakeContractForLegacy(target);
                      } else {
                        onCreateAdditionalContract(target);
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold text-xs"
                  >
                    + สร้างสัญญาสำหรับช่างคนนี้
                  </button>
                </div>
                {(contractsByContractor.get(detailContractor.id) || []).length === 0 ? (
                  <p className="text-xs text-slate-400 italic">ยังไม่มีสัญญาจ้างในระบบ</p>
                ) : (
                  <div className="space-y-2">
                    {(contractsByContractor.get(detailContractor.id) || []).map((ct) => (
                      <div key={ct.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-black text-slate-800">
                            {ct.contract_number} · {ct.snapshot_data?.work_type?.contract_title}
                          </p>
                          <p className="text-xs text-slate-500">
                            โครงการ {ct.project_name} · นายจ้างในสัญญา: {ct.snapshot_data?.employer?.prefix}{ct.snapshot_data?.employer?.full_name}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {formatThaiDateSafe(ct.start_date)} – {formatThaiDateSafe(ct.end_date)} ({ct.duration_days} วัน)
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <ContractStatusBadge status={ct.status} endDate={ct.end_date} expiringThresholdDays={expiringThresholdDays} compact />
                          <button
                            onClick={() => {
                              setDetailContractor(null);
                              onViewContract(ct);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold text-xs"
                          >
                            เปิดเอกสาร
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Employer History */}
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                  <History size={14} /> ประวัติการสังกัดนายจ้าง (สัญญาเดิมคงข้อมูลนายจ้าง ณ วันที่ออกสัญญาเสมอ)
                </h4>
                {employerHistory.filter((h) => h.contractor_id === detailContractor.id).length === 0 ? (
                  <p className="text-xs text-slate-400 italic">ยังไม่มีประวัติการเปลี่ยนนายจ้าง</p>
                ) : (
                  <div className="space-y-1.5">
                    {employerHistory
                      .filter((h) => h.contractor_id === detailContractor.id)
                      .map((h) => {
                        const emp = employerMap.get(h.employer_id);
                        return (
                          <div key={h.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-2">
                            <div>
                              <span className="font-bold text-slate-800">
                                {emp ? formatEmployerDisplayName(emp).signatureName : h.employer_id}
                              </span>
                              {h.change_reason && <span className="text-slate-500"> · {h.change_reason}</span>}
                            </div>
                            <span className="text-[11px] text-slate-400 shrink-0">
                              {formatThaiDateSafe(h.effective_from)} – {h.effective_to ? formatThaiDateSafe(h.effective_to) : 'ปัจจุบัน'}
                            </span>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Worker Modal */}
      {editingContractor && (
        <div className="fixed inset-0 z-[260] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg p-6 border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-black text-slate-800">แก้ไขข้อมูลช่างผู้ปฏิบัติงาน</h3>
              <button onClick={() => setEditingContractor(null)} className="p-2 rounded-xl text-slate-400 hover:bg-slate-100">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">ชื่อช่างตัวจริง *</label>
                <input
                  type="text"
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">เบอร์โทรศัพท์</label>
                <input
                  type="tel"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">ประเภทช่างหลัก</label>
                <select
                  value={editForm.primary_work_type_id}
                  onChange={(e) => setEditForm({ ...editForm, primary_work_type_id: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
                >
                  <option value="">-- ไม่ระบุ --</option>
                  {workTypes.filter((w) => w.is_active || w.id === editForm.primary_work_type_id).map((w) => (
                    <option key={w.id} value={w.id}>{w.display_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">นายจ้างสังกัดปัจจุบัน</label>
                <select
                  value={editForm.current_employer_id}
                  onChange={(e) => setEditForm({ ...editForm, current_employer_id: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
                >
                  <option value="">-- ยังไม่ระบุนายจ้าง --</option>
                  {employers.filter((e) => e.is_active || e.id === editForm.current_employer_id).map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.prefix}{e.first_name} {e.last_name}
                    </option>
                  ))}
                </select>
              </div>
              {editForm.current_employer_id !== (editingContractor.current_employer_id || '') && (
                <div>
                  <label className="block text-xs font-bold text-amber-700 mb-1">เหตุผลการเปลี่ยนนายจ้าง (เก็บประวัติ สัญญาเก่าไม่เปลี่ยน)</label>
                  <input
                    type="text"
                    value={editForm.employerChangeReason}
                    onChange={(e) => setEditForm({ ...editForm, employerChangeReason: e.target.value })}
                    placeholder="เช่น ย้ายสังกัดทีมผู้รับเหมา"
                    className="w-full bg-amber-50 border border-amber-300 rounded-xl px-3 py-2 text-xs font-semibold"
                  />
                </div>
              )}
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.syncAssignmentName}
                  onChange={(e) => setEditForm({ ...editForm, syncAssignmentName: e.target.checked })}
                  className="rounded text-emerald-600"
                />
                อัปเดตชื่อช่างในตารางมอบหมายงาน (`plot_task_assignments`) ตามชื่อใหม่ด้วย (สัญญาเก่าคง Snapshot เดิม)
              </label>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">หมายเหตุ</label>
                <textarea
                  rows={2}
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingContractor(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm">
                  ยกเลิก
                </button>
                <button type="submit" disabled={savingEdit} className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold text-sm flex items-center gap-1.5">
                  {savingEdit && <Loader2 size={14} className="animate-spin" />} บันทึกการแก้ไข
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
