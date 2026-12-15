'use client';
import React, { useMemo, useState } from 'react';
import {
  Check,
  Edit2,
  FolderPlus,
  Link2,
  Loader2,
  Plus,
  Power,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ContractorContract,
  WorkType,
  WorkTypeGroup,
  WorkTypeMapping,
} from '@/types/contracts';
import {
  buildContractTitle,
  normalizeContractWorkName,
} from '@/lib/contracts/contractValidation';
import {
  deleteUnusedWorkType,
  saveWorkType,
  saveWorkTypeGroup,
  saveWorkTypeMappings,
} from '@/lib/contracts/contractService';
import { appConfirm } from '@/lib/ui/appDialog';

interface WorkTypeManagementProps {
  groups: WorkTypeGroup[];
  workTypes: WorkType[];
  mappings: WorkTypeMapping[];
  contracts: ContractorContract[];
  taskTemplates: Array<{ id: string; task_name: string }>;
  onRefresh: () => Promise<void>;
}

export default function WorkTypeManagement({
  groups,
  workTypes,
  mappings,
  contracts,
  taskTemplates,
  onRefresh,
}: WorkTypeManagementProps) {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [showInactive, setShowInactive] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Group modal
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<WorkTypeGroup | null>(null);
  const [groupForm, setGroupForm] = useState({ name: '', sort_order: 1 });

  // WorkType modal
  const [wtModalOpen, setWtModalOpen] = useState(false);
  const [editingWt, setEditingWt] = useState<WorkType | null>(null);
  const [wtForm, setWtForm] = useState({
    group_id: '',
    code: '',
    display_name: '',
    contract_work_name: '',
    contract_title: '',
    sort_order: 1,
    mapped_patterns: [] as string[],
  });
  const [saving, setSaving] = useState(false);
  const [taskSearch, setTaskSearch] = useState('');

  const uniqueTaskNames = useMemo(
    () => Array.from(new Set(taskTemplates.map((t) => t.task_name).filter(Boolean))).sort(),
    [taskTemplates]
  );

  const usageByWorkTypeId = useMemo(() => {
    const map = new Map<string, number>();
    contracts.forEach((c) => {
      map.set(c.work_type_id, (map.get(c.work_type_id) || 0) + 1);
    });
    return map;
  }, [contracts]);

  const mappingsByWorkTypeId = useMemo(() => {
    const map = new Map<string, string[]>();
    mappings.forEach((m) => {
      if (!m.task_name_pattern) return;
      const arr = map.get(m.work_type_id) || [];
      arr.push(m.task_name_pattern);
      map.set(m.work_type_id, arr);
    });
    return map;
  }, [mappings]);

  const filteredWorkTypes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workTypes
      .filter((w) => {
        if (!showInactive && !w.is_active) return false;
        if (groupFilter !== 'all' && w.group_id !== groupFilter) return false;
        if (!q) return true;
        return (
          w.display_name.toLowerCase().includes(q) ||
          w.contract_work_name.toLowerCase().includes(q) ||
          w.contract_title.toLowerCase().includes(q) ||
          (w.code || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.sort_order - b.sort_order);
  }, [workTypes, search, groupFilter, showInactive]);

  const openAddWorkType = (defaultGroupId?: string) => {
    setEditingWt(null);
    setWtForm({
      group_id: defaultGroupId || groups[0]?.id || '',
      code: String(workTypes.length + 1).padStart(2, '0'),
      display_name: '',
      contract_work_name: '',
      contract_title: '',
      sort_order: workTypes.length + 1,
      mapped_patterns: [],
    });
    setTaskSearch('');
    setWtModalOpen(true);
  };

  const openEditWorkType = (wt: WorkType) => {
    setEditingWt(wt);
    setWtForm({
      group_id: wt.group_id,
      code: wt.code || '',
      display_name: wt.display_name,
      contract_work_name: wt.contract_work_name,
      contract_title: wt.contract_title,
      sort_order: wt.sort_order,
      mapped_patterns: mappingsByWorkTypeId.get(wt.id) || [],
    });
    setTaskSearch('');
    setWtModalOpen(true);
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupForm.name.trim()) return;
    setSaving(true);
    setErrorMsg('');
    try {
      await saveWorkTypeGroup(groupForm, editingGroup?.id || null);
      setGroupModalOpen(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'บันทึกกลุ่มงานไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveWorkType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wtForm.group_id || !wtForm.display_name.trim() || !wtForm.contract_work_name.trim()) {
      setErrorMsg('กรุณากรอกกลุ่มงาน ชื่อแสดงในระบบ และชื่อที่ใช้ในสัญญา');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const saved = await saveWorkType(
        {
          group_id: wtForm.group_id,
          code: wtForm.code,
          display_name: wtForm.display_name,
          contract_work_name: wtForm.contract_work_name,
          contract_title: wtForm.contract_title,
          sort_order: wtForm.sort_order,
          is_active: editingWt ? editingWt.is_active : true,
        },
        editingWt?.id || null
      );
      await saveWorkTypeMappings(saved.id, wtForm.mapped_patterns);
      setWtModalOpen(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'บันทึกประเภทงานไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (wt: WorkType) => {
    try {
      await saveWorkType(
        {
          group_id: wt.group_id,
          code: wt.code,
          display_name: wt.display_name,
          contract_work_name: wt.contract_work_name,
          contract_title: wt.contract_title,
          sort_order: wt.sort_order,
          is_active: !wt.is_active,
        },
        wt.id
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เปลี่ยนสถานะไม่สำเร็จ');
    }
  };

  const handleDelete = async (wt: WorkType) => {
    if (!(await appConfirm(`ยืนยันลบประเภทงาน "${wt.display_name}"? (ลบได้เฉพาะรายการที่ยังไม่เคยออกสัญญา)`))) {
      return;
    }
    setErrorMsg('');
    try {
      await deleteUnusedWorkType(wt.id);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ลบประเภทงานไม่สำเร็จ');
    }
  };

  const previewWorkName = wtForm.contract_work_name
    ? normalizeContractWorkName(wtForm.contract_work_name)
    : 'งาน...';
  const previewTitle = wtForm.contract_title.trim() || buildContractTitle(previewWorkName);

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="flex flex-col sm:flex-row gap-2 flex-1">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาประเภทงาน ชื่อในสัญญา หรือหัวข้อสัญญา..."
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:border-emerald-500"
            />
          </div>
          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-slate-700"
          >
            <option value="all">ทุกกลุ่มงาน ({groups.length})</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => {
              setEditingGroup(null);
              setGroupForm({ name: '', sort_order: groups.length + 1 });
              setGroupModalOpen(true);
            }}
            className="px-3.5 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs sm:text-sm hover:bg-slate-200 flex items-center gap-1.5"
          >
            <FolderPlus size={16} /> เพิ่มกลุ่มงาน
          </button>
          <button
            onClick={() => openAddWorkType()}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs sm:text-sm hover:bg-emerald-700 flex items-center gap-1.5 shadow-sm"
          >
            <Plus size={16} /> เพิ่มประเภทงาน
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>ทั้งหมด {filteredWorkTypes.length} รายการ (สัญญาที่ออกไปแล้วจะคงชื่อเดิมตาม Snapshot เสมอ)</span>
        <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="rounded"
          />
          แสดงรายการที่ปิดใช้งาน
        </label>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg('')}><X size={14} /></button>
        </div>
      )}

      {/* Group Sections */}
      <div className="space-y-4">
        {groups
          .filter((g) => groupFilter === 'all' || g.id === groupFilter)
          .map((group) => {
            const items = filteredWorkTypes.filter((w) => w.group_id === group.id);
            if (items.length === 0 && search.trim()) return null;
            return (
              <div key={group.id} className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 font-black text-xs flex items-center justify-center">
                      {group.sort_order}
                    </span>
                    <h4 className="font-black text-slate-800 text-sm">{group.name}</h4>
                    <span className="text-xs font-bold text-slate-400">({items.length})</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        setEditingGroup(group);
                        setGroupForm({ name: group.name, sort_order: group.sort_order });
                        setGroupModalOpen(true);
                      }}
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-white hover:text-blue-600"
                      title="แก้ไขชื่อกลุ่มงาน"
                    >
                      <Edit2 size={14} />
                    </button>
                    <button
                      onClick={() => openAddWorkType(group.id)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-emerald-700 font-bold text-xs hover:bg-emerald-50 flex items-center gap-1"
                    >
                      <Plus size={12} /> เพิ่มงานในกลุ่ม
                    </button>
                  </div>
                </div>

                {items.length === 0 ? (
                  <p className="p-4 text-xs text-slate-400 italic">ยังไม่มีประเภทงานในกลุ่มนี้</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {items.map((wt) => {
                      const usage = usageByWorkTypeId.get(wt.id) || 0;
                      const mapped = mappingsByWorkTypeId.get(wt.id) || [];
                      return (
                        <div
                          key={wt.id}
                          className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                            wt.is_active ? '' : 'bg-slate-50/70 opacity-65'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              {wt.code && (
                                <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                  {wt.code}
                                </span>
                              )}
                              <span className="font-bold text-sm text-slate-800">{wt.display_name}</span>
                              {!wt.is_active && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">
                                  ปิดใช้งาน
                                </span>
                              )}
                              {usage > 0 && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                                  ใช้ในสัญญา {usage} ฉบับ
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                              ในสัญญา: <span className="font-semibold text-slate-700">{wt.contract_work_name}</span> · หัวข้อ:{' '}
                              <span className="font-semibold text-emerald-700">{wt.contract_title}</span>
                            </p>
                            {mapped.length > 0 && (
                              <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1 flex-wrap">
                                <Link2 size={11} /> เชื่อมงวดงานระบบเดิม {mapped.length} รายการ
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => openEditWorkType(wt)}
                              className="p-2 rounded-lg bg-slate-50 text-blue-600 hover:bg-blue-100"
                              title="แก้ไขประเภทงาน / เชื่อม task_templates"
                            >
                              <Edit2 size={14} />
                            </button>
                            <button
                              onClick={() => handleToggleActive(wt)}
                              className={`p-2 rounded-lg ${
                                wt.is_active
                                  ? 'bg-slate-50 text-amber-600 hover:bg-amber-100'
                                  : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                              }`}
                              title={wt.is_active ? 'ปิดการใช้งาน' : 'เปิดใช้งาน'}
                            >
                              <Power size={14} />
                            </button>
                            {usage === 0 && (
                              <button
                                onClick={() => handleDelete(wt)}
                                className="p-2 rounded-lg bg-slate-50 text-rose-500 hover:bg-rose-100"
                                title="ลบรายการที่ยังไม่เคยใช้งาน"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
      </div>

      {/* Group Modal */}
      {groupModalOpen && (
        <div className="fixed inset-0 z-[260] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 border border-slate-200">
            <h3 className="text-lg font-black text-slate-800 mb-4">
              {editingGroup ? 'แก้ไขกลุ่มประเภทงาน' : 'เพิ่มกลุ่มประเภทงานใหม่'}
            </h3>
            <form onSubmit={handleSaveGroup} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">ชื่อกลุ่มงาน *</label>
                <input
                  type="text"
                  value={groupForm.name}
                  onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">ลำดับการแสดงผล</label>
                <input
                  type="number"
                  value={groupForm.sort_order}
                  onChange={(e) => setGroupForm({ ...groupForm, sort_order: Number(e.target.value) })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setGroupModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm">
                  ยกเลิก
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold text-sm flex items-center gap-1.5">
                  {saving && <Loader2 size={14} className="animate-spin" />} บันทึก
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WorkType Modal */}
      {wtModalOpen && (
        <div className="fixed inset-0 z-[260] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto border border-slate-200">
            <div className="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between">
              <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                <Wrench size={18} className="text-emerald-600" />
                {editingWt ? 'แก้ไขประเภทงานช่าง' : 'เพิ่มประเภทงานช่างใหม่'}
              </h3>
              <button onClick={() => setWtModalOpen(false)} className="p-2 rounded-xl text-slate-400 hover:bg-slate-100">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveWorkType} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-600 mb-1">กลุ่มงาน *</label>
                  <select
                    value={wtForm.group_id}
                    onChange={(e) => setWtForm({ ...wtForm, group_id: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
                    required
                  >
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">ลำดับ / รหัส</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={wtForm.code}
                      onChange={(e) => setWtForm({ ...wtForm, code: e.target.value })}
                      placeholder="รหัส"
                      className="w-1/2 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2.5 text-sm font-semibold"
                    />
                    <input
                      type="number"
                      value={wtForm.sort_order}
                      onChange={(e) => setWtForm({ ...wtForm, sort_order: Number(e.target.value) })}
                      className="w-1/2 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2.5 text-sm font-semibold"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">ชื่อที่แสดงในระบบ (เช่น ช่างกระเบื้อง) *</label>
                  <input
                    type="text"
                    value={wtForm.display_name}
                    onChange={(e) => {
                      const val = e.target.value;
                      const autoWork = !editingWt && !wtForm.contract_work_name
                        ? normalizeContractWorkName(val)
                        : wtForm.contract_work_name;
                      setWtForm({
                        ...wtForm,
                        display_name: val,
                        contract_work_name: autoWork,
                      });
                    }}
                    placeholder="เช่น ช่างไฟฟ้า"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">ชื่อที่ใช้ในข้อ 1 สัญญา (เช่น งานไฟฟ้า) *</label>
                  <input
                    type="text"
                    value={wtForm.contract_work_name}
                    onChange={(e) => {
                      const work = e.target.value;
                      setWtForm({
                        ...wtForm,
                        contract_work_name: work,
                        contract_title: buildContractTitle(work),
                      });
                    }}
                    placeholder="เช่น งานไฟฟ้า"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">ชื่อหัวข้อสัญญา (เช่น สัญญาจ้างงานไฟฟ้า)</label>
                <input
                  type="text"
                  value={wtForm.contract_title}
                  onChange={(e) => setWtForm({ ...wtForm, contract_title: e.target.value })}
                  placeholder={buildContractTitle(wtForm.contract_work_name || 'ไฟฟ้า')}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold"
                />
              </div>

              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs space-y-1">
                <p className="font-bold text-emerald-800">ตัวอย่างข้อความที่จะปรากฏในเอกสารสัญญา:</p>
                <p className="font-black text-slate-900 underline text-center">{previewTitle}</p>
                <p className="text-slate-700">
                  ข้อ 1: ผู้ว่าจ้างตกลงจ้างและผู้รับจ้างตกลงรับจ้างก่อสร้าง <strong className="text-emerald-800">{previewWorkName}</strong> โครงการ...
                </p>
              </div>

              {/* Link to BuildTrack task_templates */}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  เชื่อมโยงกับงวดงานจริงใน BuildTrack (`task_templates`) — เลือกแล้ว {wtForm.mapped_patterns.length} รายการ
                </label>
                <input
                  type="text"
                  value={taskSearch}
                  onChange={(e) => setTaskSearch(e.target.value)}
                  placeholder="กรองชื่องวดงานจาก task_templates..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs mb-2"
                />
                <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl p-2 space-y-1 bg-slate-50">
                  {uniqueTaskNames
                    .filter((n) => !taskSearch.trim() || n.toLowerCase().includes(taskSearch.trim().toLowerCase()))
                    .map((taskName) => {
                      const checked = wtForm.mapped_patterns.includes(taskName);
                      return (
                        <label
                          key={taskName}
                          className={`flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer text-xs ${
                            checked ? 'bg-emerald-50 text-emerald-800 font-bold' : 'hover:bg-white text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setWtForm((prev) => ({
                                ...prev,
                                mapped_patterns: checked
                                  ? prev.mapped_patterns.filter((p) => p !== taskName)
                                  : [...prev.mapped_patterns, taskName],
                              }));
                            }}
                            className="rounded text-emerald-600"
                          />
                          <span className="truncate">{taskName}</span>
                        </label>
                      );
                    })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setWtModalOpen(false)} className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm">
                  ยกเลิก
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm flex items-center gap-2">
                  {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                  บันทึกประเภทงาน
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
