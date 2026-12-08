'use client';

import React, { useState, useMemo } from 'react';
import {
  Gift,
  Plus,
  Edit3,
  Trash2,
  Copy,
  Eye,
  Calendar,
  Building2,
  CheckCircle2,
  Clock,
  XCircle,
  Power,
  Search,
  Sparkles,
  X,
  Save,
  Loader2,
  AlertTriangle,
  Flame,
  Home,
  ArrowLeft,
  Archive,
  RefreshCw,
  DoorOpen,
  ChevronRight,
} from 'lucide-react';
import SalesOverlay from './sales/SalesOverlay';
import type {
  ConditionAction,
  ConditionDurationUnit,
  ConditionRuleType,
  ProjectPromotion,
  PromotionConditionConfig,
  PromotionDiscountTiming,
  PromotionFloorScope,
  PromotionFreebieItem,
  PromotionRewardMode,
  PromotionScheduleStatus,
  PromotionTier,
} from '@/types/promotions';
import {
  FREEBIE_NAME_SUGGESTIONS,
  PROMOTION_ROOM_OPTIONS,
  PROMOTION_TIER_META,
  buildProjectAvailabilityCards,
  getProjectPromotionStatus,
  getPromotionsForProject,
} from '@/lib/promotions/projectPromotions';
import {
  CONDITION_ACTION_OPTIONS,
  CONDITION_RULE_OPTIONS,
  CONDITION_UNIT_OPTIONS,
  formatConditionLabel,
  formatThaiDateLabel,
  getDateRangePreset,
  parseConditionLabelToConfig,
  type DateRangePresetKey,
} from '@/lib/promotions/conditionBuilder';
import {
  copyPromotionsToProject,
  deleteProjectPromotion,
  rolloverProjectPromotionVersion,
  saveProjectPromotion,
  toggleProjectPromotionActive,
} from '@/lib/promotions/projectPromotionsService';

interface Props {
  promotions: ProjectPromotion[];
  plots: any[];
  projects: any[];
  needsMigration?: boolean;
  canEdit?: boolean;
  currentUserLabel?: string;
  onPromotionsChanged: () => Promise<void> | void;
  onNotify?: (
    title: string,
    message: string,
    variant?: 'success' | 'warning' | 'danger' | 'info'
  ) => void;
}

const STATUS_BADGE_MAP: Record<
  PromotionScheduleStatus,
  { label: string; className: string; icon: React.ReactNode }
> = {
  active: {
    label: 'กำลังใช้งาน',
    className: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    icon: <CheckCircle2 size={11} />,
  },
  upcoming: {
    label: 'รอเริ่มใช้งาน',
    className: 'bg-blue-100 text-blue-800 border-blue-300',
    icon: <Clock size={11} />,
  },
  expired: {
    label: 'หมดอายุแล้ว',
    className: 'bg-slate-200 text-slate-600 border-slate-300',
    icon: <XCircle size={11} />,
  },
  inactive: {
    label: 'ปิดใช้งาน',
    className: 'bg-rose-100 text-rose-700 border-rose-200',
    icon: <Power size={11} />,
  },
};

function createDraftPromotion(
  projectName: string,
  tier: PromotionTier,
  createdBy: string
): ProjectPromotion {
  const today = new Date().toISOString().split('T')[0];
  const defaultCond: PromotionConditionConfig =
    tier === 'special'
      ? { action: 'transfer', rule: 'within_after_booking', duration_value: 30, duration_unit: 'days' }
      : { action: 'none', rule: 'within_after_booking' };

  const defaultRewardMode: PromotionRewardMode =
    tier === 'main' ? 'items_only' : 'items_or_discount';

  const defaultItems: PromotionFreebieItem[] =
    tier === 'main'
      ? [{ id: `it-${Date.now()}-1`, item_name: '', room_name: 'ทั้งหลัง', quantity: 1 }]
      : tier === 'secondary'
      ? [
          {
            id: `it-${Date.now()}-1`,
            item_name: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)',
            room_name: 'ทั้งหลัง',
            quantity: 1,
          },
        ]
      : [{ id: `it-${Date.now()}-1`, item_name: '', room_name: 'ห้องโถง / Living Room', quantity: 1 }];

  return {
    id: '',
    code: null,
    project_name: projectName,
    tier,
    name: '',
    start_date: today,
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: defaultCond,
    condition_label: formatConditionLabel(defaultCond) || null,
    reward_mode: defaultRewardMode,
    discount_amount: tier === 'secondary' ? 100000 : tier === 'special' ? 50000 : 0,
    discount_timing: tier === 'secondary' ? 'booking' : 'transfer',
    items: defaultItems,
    remarks: null,
    sort_order: 10,
    created_by: createdBy,
  };
}

export default function PromotionSetManager({
  promotions,
  plots = [],
  projects = [],
  needsMigration = false,
  canEdit = true,
  currentUserLabel = 'Admin',
  onPromotionsChanged,
  onNotify,
}: Props) {
  // Screen state: null = Project Cards Lobby, string = Selected Project 3-Column Board
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [projectSearch, setProjectSearch] = useState('');
  const [showSoldOutProjects, setShowSoldOutProjects] = useState(false);

  // Inside 3-Column Board controls
  const [floorFilter, setFloorFilter] = useState<'all' | '1' | '2'>('all');
  const [showArchiveDrawer, setShowArchiveDrawer] = useState(false);
  const [showFlyerPreview, setShowFlyerPreview] = useState(false);
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [copySourceProject, setCopySourceProject] = useState('');
  const [isCopying, setIsCopying] = useState(false);

  // Editor Modal state (also supports rollover / new version!)
  const [editingPromo, setEditingPromo] = useState<ProjectPromotion | null>(null);
  const [rolloverSourcePromo, setRolloverSourcePromo] = useState<ProjectPromotion | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Build project availability cards (only projects with vacant houses by default!)
  const allProjectCards = useMemo(
    () => buildProjectAvailabilityCards(plots, projects),
    [plots, projects]
  );

  const visibleProjectCards = useMemo(() => {
    return allProjectCards.filter((card) => {
      if (!showSoldOutProjects && !card.hasAvailable) return false;
      if (projectSearch.trim()) {
        return card.projectName.toLowerCase().includes(projectSearch.toLowerCase());
      }
      return true;
    });
  }, [allProjectCards, showSoldOutProjects, projectSearch]);

  const availableProjectsCount = useMemo(
    () => allProjectCards.filter((c) => c.hasAvailable).length,
    [allProjectCards]
  );

  // Selected project's promotions
  const selectedProjectPromos = useMemo(() => {
    if (!selectedProject) return [];
    return getPromotionsForProject(promotions, selectedProject);
  }, [promotions, selectedProject]);

  const selectedProjectCardInfo = useMemo(() => {
    if (!selectedProject) return null;
    return allProjectCards.find((c) => c.projectName === selectedProject) || null;
  }, [allProjectCards, selectedProject]);

  // Split selected project's promotions into Live (active + upcoming) vs Archived (expired + inactive)
  const { livePromos, archivedPromos } = useMemo(() => {
    const live: ProjectPromotion[] = [];
    const archived: ProjectPromotion[] = [];
    selectedProjectPromos.forEach((p) => {
      if (floorFilter !== 'all' && p.floor_scope !== 'all' && p.floor_scope !== floorFilter) {
        return;
      }
      const st = getProjectPromotionStatus(p);
      if (st === 'active' || st === 'upcoming') live.push(p);
      else archived.push(p);
    });
    return { livePromos: live, archivedPromos: archived };
  }, [selectedProjectPromos, floorFilter]);

  // Projects that have promotions available to copy from
  const copyableSourceProjects = useMemo(() => {
    const names = Array.from(
      new Set(
        promotions
          .map((p) => p.project_name)
          .filter((n) => n && n !== 'ALL' && n !== selectedProject)
      )
    );
    return names.sort((a, b) => a.localeCompare(b, 'th'));
  }, [promotions, selectedProject]);

  // ================= Editor Helpers =================
  const openCreateModal = (tier: PromotionTier) => {
    if (!selectedProject) return;
    setRolloverSourcePromo(null);
    setEditingPromo(createDraftPromotion(selectedProject, tier, currentUserLabel));
  };

  const openEditModal = (promo: ProjectPromotion) => {
    setRolloverSourcePromo(null);
    setEditingPromo({
      ...promo,
      condition_config: promo.condition_config || parseConditionLabelToConfig(promo.condition_label),
      items: (promo.items || []).map((it) => ({ ...it })),
    });
  };

  const openDuplicateModal = (promo: ProjectPromotion) => {
    setRolloverSourcePromo(null);
    setEditingPromo({
      ...promo,
      id: '',
      code: null,
      name: `${promo.name} (รอบใหม่)`,
      is_active: true,
      start_date: new Date().toISOString().split('T')[0],
      end_date: null,
      condition_config: promo.condition_config || parseConditionLabelToConfig(promo.condition_label),
      items: (promo.items || []).map((it, idx) => ({ ...it, id: `dup-${Date.now()}-${idx}` })),
    });
  };

  const openRolloverModal = (oldPromo: ProjectPromotion) => {
    setRolloverSourcePromo(oldPromo);
    setEditingPromo({
      ...oldPromo,
      id: '',
      code: null,
      name: `${oldPromo.name} (รอบใหม่)`,
      is_active: true,
      start_date: new Date().toISOString().split('T')[0],
      end_date: null,
      condition_config:
        oldPromo.condition_config || parseConditionLabelToConfig(oldPromo.condition_label),
      items: (oldPromo.items || []).map((it, idx) => ({ ...it, id: `ver-${Date.now()}-${idx}` })),
    });
  };

  const handleUpdateCondition = (patch: Partial<PromotionConditionConfig>) => {
    if (!editingPromo) return;
    const current =
      editingPromo.condition_config || parseConditionLabelToConfig(editingPromo.condition_label);
    const next: PromotionConditionConfig = { ...current, ...patch };
    if (patch.rule) {
      const meta = CONDITION_RULE_OPTIONS.find((r) => r.value === patch.rule);
      if (meta?.inputMode === 'duration') {
        if (!next.duration_value) next.duration_value = meta.defaultValue || 30;
        if (!next.duration_unit) next.duration_unit = meta.defaultUnit || 'days';
      } else if (meta?.inputMode === 'date' && !next.deadline_date) {
        next.deadline_date = `${new Date().getFullYear()}-12-31`;
      } else if (meta?.inputMode === 'payment' && !next.payment_method) {
        next.payment_method = 'cash';
      }
    }
    setEditingPromo({
      ...editingPromo,
      condition_config: next,
      condition_label: formatConditionLabel(next) || null,
    });
  };

  const handleApplyDatePreset = (preset: DateRangePresetKey) => {
    if (!editingPromo) return;
    const range = getDateRangePreset(preset);
    setEditingPromo({
      ...editingPromo,
      start_date: range.start_date,
      end_date: range.end_date,
    });
  };

  const handleAddFreebieRow = (presetName = '', defaultRoom = 'ทั้งหลัง') => {
    if (!editingPromo) return;
    setEditingPromo({
      ...editingPromo,
      items: [
        ...editingPromo.items,
        {
          id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          item_name: presetName,
          room_name: defaultRoom,
          quantity: 1,
        },
      ],
    });
  };

  const handleUpdateFreebieRow = (
    itemId: string,
    patch: Partial<PromotionFreebieItem>
  ) => {
    if (!editingPromo) return;
    setEditingPromo({
      ...editingPromo,
      items: editingPromo.items.map((it) => {
        if (it.id !== itemId) return it;
        const updated = { ...it, ...patch };
        // Auto-suggest room when user picks a known freebie name and room is still default
        if (patch.item_name !== undefined) {
          const match = FREEBIE_NAME_SUGGESTIONS.find((s) => s.name === patch.item_name);
          if (match) {
            updated.room_name = match.defaultRoom;
          }
        }
        return updated;
      }),
    });
  };

  const handleRemoveFreebieRow = (itemId: string) => {
    if (!editingPromo) return;
    setEditingPromo({
      ...editingPromo,
      items: editingPromo.items.filter((it) => it.id !== itemId),
    });
  };

  const handleSavePromotion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPromo) return;
    if (!editingPromo.name.trim()) {
      onNotify?.('กรอกข้อมูลไม่ครบ', 'กรุณาระบุชื่อโปรโมชั่นก่อนบันทึกครับ', 'warning');
      return;
    }

    setIsSaving(true);
    try {
      const cleanedItems =
        editingPromo.reward_mode === 'discount_only'
          ? []
          : editingPromo.items.filter((it) => it.item_name.trim().length > 0);

      const finalPromo: ProjectPromotion = {
        ...editingPromo,
        items: cleanedItems,
        condition_label: editingPromo.condition_config
          ? formatConditionLabel(editingPromo.condition_config) || null
          : editingPromo.condition_label || null,
      };

      const res = rolloverSourcePromo
        ? await rolloverProjectPromotionVersion(rolloverSourcePromo, finalPromo)
        : await saveProjectPromotion(finalPromo);

      if (res.error) {
        onNotify?.('บันทึกไม่สำเร็จ', res.error, 'danger');
        return;
      }

      setEditingPromo(null);
      setRolloverSourcePromo(null);
      await onPromotionsChanged();
      onNotify?.(
        rolloverSourcePromo ? 'ออกรอบโปรโมชั่นใหม่สำเร็จ' : 'บันทึกโปรโมชั่นสำเร็จ',
        rolloverSourcePromo
          ? `ปิดรอบโปรเดิมและเปิดใช้ "${res.promotion.name}" เรียบร้อยแล้ว`
          : `บันทึก "${res.promotion.name}" ในโครงการ ${res.promotion.project_name} เรียบร้อยแล้ว`,
        'success'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (promo: ProjectPromotion) => {
    const res = await toggleProjectPromotionActive(promo, !promo.is_active);
    if (res.error) {
      onNotify?.('เปลี่ยนสถานะไม่สำเร็จ', res.error, 'danger');
      return;
    }
    await onPromotionsChanged();
    onNotify?.(
      res.promotion.is_active ? 'เปิดใช้งานโปรโมชั่นแล้ว' : 'ปิดใช้งานโปรโมชั่นแล้ว',
      `อัปเดตสถานะ "${promo.name}" เรียบร้อยแล้ว`,
      'success'
    );
  };

  const handleDelete = async (promo: ProjectPromotion) => {
    const res = await deleteProjectPromotion(promo.id);
    if (!res.success) {
      onNotify?.('ลบไม่สำเร็จ', res.error || 'เกิดข้อผิดพลาด', 'danger');
      return;
    }
    await onPromotionsChanged();
    onNotify?.('ลบโปรโมชั่นแล้ว', `ลบ "${promo.name}" เรียบร้อยแล้ว`, 'success');
  };

  const handleCopyFromProject = async () => {
    if (!selectedProject || !copySourceProject) return;
    const sourceList = getPromotionsForProject(promotions, copySourceProject).filter(
      (p) => getProjectPromotionStatus(p) === 'active'
    );
    if (sourceList.length === 0) {
      onNotify?.('ไม่พบโปรโมชั่นต้นทาง', `โครงการ ${copySourceProject} ยังไม่มีโปรโมชั่นที่กำลังใช้งาน`, 'warning');
      return;
    }
    setIsCopying(true);
    try {
      const res = await copyPromotionsToProject(sourceList, selectedProject, currentUserLabel);
      if (res.error) {
        onNotify?.('คัดลอกไม่สำเร็จ', res.error, 'danger');
        return;
      }
      setShowCopyModal(false);
      await onPromotionsChanged();
      onNotify?.(
        'คัดลอกโปรโมชั่นสำเร็จ',
        `คัดลอกโปรโมชั่น ${res.copiedCount} รายการจาก ${copySourceProject} มายัง ${selectedProject} เรียบร้อยแล้ว`,
        'success'
      );
    } finally {
      setIsCopying(false);
    }
  };

  // =========================================================================
  // 🃏 Render Single Promotion Card (used inside each of the 3 Columns)
  // =========================================================================
  const renderPromoCard = (promo: ProjectPromotion, isArchivedView = false) => {
    const status = getProjectPromotionStatus(promo);
    const badge = STATUS_BADGE_MAP[status];
    const condText = promo.condition_label || formatConditionLabel(promo.condition_config);

    return (
      <div
        key={promo.id}
        className={`bg-white rounded-2xl border-2 p-4 shadow-2xs transition-all space-y-3 ${
          isArchivedView
            ? 'border-slate-200 opacity-80'
            : status === 'upcoming'
            ? 'border-blue-200 hover:border-blue-400'
            : 'border-slate-200 hover:border-[#d4af37]/70'
        }`}
      >
        {/* Top badges: status + floor */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span
            className={`text-[10px] font-black px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${badge.className}`}
          >
            {badge.icon}
            <span>{badge.label}</span>
          </span>

          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
            {promo.floor_scope === '1'
              ? '🏠 บ้านชั้นเดียว'
              : promo.floor_scope === '2'
              ? '🏡 บ้านสองชั้น'
              : '🏘️ ทุกแบบบ้าน'}
          </span>
        </div>

        {/* Name & Validity Dates */}
        <div>
          <h5 className="text-sm font-black text-slate-900 leading-snug">{promo.name}</h5>
          <p className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mt-1">
            <Calendar size={12} className="text-[#d4af37] shrink-0" />
            <span>
              {promo.start_date ? `เริ่ม ${formatThaiDateLabel(promo.start_date)}` : 'เริ่มทันที'}
              {' — '}
              {promo.end_date ? `ถึง ${formatThaiDateLabel(promo.end_date)}` : 'ไม่มีวันหมดอายุ'}
            </span>
          </p>
        </div>

        {/* Condition Pill */}
        {condText && (
          <div className="text-[11px] font-bold text-indigo-900 bg-indigo-50 px-2.5 py-1.5 rounded-xl border border-indigo-200/80">
            🎯 เงื่อนไข: <span className="font-black">{condText}</span>
          </div>
        )}

        {/* Discount / Cash-in-lieu Highlight */}
        {promo.reward_mode !== 'items_only' && promo.discount_amount > 0 && (
          <div
            className={`text-xs font-black px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${
              promo.discount_timing === 'booking'
                ? 'bg-rose-50 text-rose-900 border-rose-200'
                : 'bg-emerald-50 text-emerald-900 border-emerald-200'
            }`}
          >
            <span>
              {promo.reward_mode === 'discount_only'
                ? '💵 ส่วนลดเงินสด'
                : '🔄 ไม่รับแลกเป็นส่วนลด'}
            </span>
            <div className="text-right">
              <span className="block text-sm font-black">
                ฿{promo.discount_amount.toLocaleString('th-TH')}
              </span>
              <span className="text-[10px] font-bold opacity-80">
                {promo.discount_timing === 'booking' ? '🔥 ลดทันทีวันจอง' : '📅 เงื่อนไขวันโอน'}
              </span>
            </div>
          </div>
        )}

        {/* Freebies List (ชื่อของแถม + ชื่อห้อง + จำนวน) */}
        {promo.reward_mode !== 'discount_only' && promo.items && promo.items.length > 0 && (
          <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200/80 space-y-1.5">
            <span className="text-[10px] font-black text-slate-400 uppercase block">
              ของแถมในโปรนี้ ({promo.items.length} รายการ)
            </span>
            <ul className="space-y-1">
              {promo.items.map((it) => (
                <li
                  key={it.id}
                  className="text-xs font-bold text-slate-800 flex items-start justify-between gap-2 bg-white px-2 py-1.5 rounded-lg border border-slate-200/70"
                >
                  <div className="min-w-0">
                    <span className="block leading-snug">
                      {it.item_name}
                      {it.quantity > 1 && (
                        <span className="ml-1 text-[10px] font-black text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                          x{it.quantity}
                        </span>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 mt-0.5">
                      <DoorOpen size={10} className="text-slate-400" /> {it.room_name}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Card Action Footer */}
        {canEdit && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-1">
              {!isArchivedView ? (
                <>
                  <button
                    type="button"
                    onClick={() => openEditModal(promo)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 size={12} /> แก้ไข
                  </button>
                  <button
                    type="button"
                    onClick={() => openRolloverModal(promo)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 flex items-center gap-1 cursor-pointer"
                    title="ปิดโปรเดิมและออกรอบโปรโมชั่นใหม่โดยเก็บประวัติเดิมไว้"
                  >
                    <RefreshCw size={11} /> ออกรอบใหม่
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => openDuplicateModal(promo)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-black bg-amber-100 hover:bg-amber-200 text-amber-950 flex items-center gap-1 cursor-pointer"
                >
                  <Copy size={11} /> นำกลับมาใช้รอบใหม่
                </button>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleToggleActive(promo)}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  promo.is_active
                    ? 'text-emerald-700 hover:bg-emerald-50'
                    : 'text-slate-400 hover:bg-slate-100'
                }`}
                title={promo.is_active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}
              >
                <Power size={13} />
              </button>
              <button
                type="button"
                onClick={() => handleDelete(promo)}
                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                title="ลบโปรโมชั่น"
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Migration Notice */}
      {needsMigration && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 flex items-start gap-3 text-amber-950">
          <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <p className="font-black">
              กำลังใช้งานชุดโปรโมชั่นมาตรฐาน (Local Mode) — ยังไม่พบตาราง <code>project_promotions</code> ใน Supabase
            </p>
            <p className="font-medium text-amber-800">
              สามารถใช้งานและตั้งค่าได้ทันที หากต้องการให้ซิงก์ทุกเครื่องทั้งทีม กรุณารันไฟล์ SQL{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">20261205_promotion_sets_system.sql</code>
            </p>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 🏘️ SCREEN A: PROJECT CARDS LOBBY (แสดงเฉพาะโครงการที่มีบ้านว่าง) */}
      {/* ===================================================================== */}
      {!selectedProject && (
        <div className="space-y-4">
          <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
            <div>
              <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
                <Building2 size={20} className="text-[#d4af37]" />
                เลือกโครงการเพื่อจัดการโปรโมชั่น ({availableProjectsCount} โครงการที่มีบ้านว่าง)
              </h3>
              <p className="text-xs text-slate-500 font-bold mt-0.5">
                คลิกการ์ดโครงการเพื่อเข้าไปตั้งค่า โปรโมชั่นหลัก / โปรโมชั่นรอง (แลกส่วนลด) / โปรพิเศษและโปรประจำเดือน
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
              <div className="relative flex-1 sm:w-56">
                <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="ค้นหาชื่อโครงการ..."
                  className="w-full pl-9 pr-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-[#d4af37]"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showSoldOutProjects}
                  onChange={(e) => setShowSoldOutProjects(e.target.checked)}
                  className="rounded text-[#d4af37]"
                />
                <span>แสดงโครงการที่ขายหมดแล้ว</span>
              </label>
            </div>
          </div>

          {visibleProjectCards.length === 0 ? (
            <div className="bg-white rounded-3xl p-12 text-center border border-slate-200 space-y-2">
              <Building2 size={42} className="mx-auto text-slate-300" />
              <p className="text-sm font-black text-slate-700">ไม่พบโครงการที่มีบ้านว่างตามเงื่อนไขที่ค้นหา</p>
              {!showSoldOutProjects && allProjectCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSoldOutProjects(true)}
                  className="text-xs font-black text-amber-700 underline cursor-pointer"
                >
                  ดูทุกโครงการรวมที่ขายหมดแล้ว ({allProjectCards.length} โครงการ)
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {visibleProjectCards.map((card) => {
                const projPromos = getPromotionsForProject(promotions, card.projectName);
                const activeMain = projPromos.filter(
                  (p) => p.tier === 'main' && getProjectPromotionStatus(p) === 'active'
                ).length;
                const activeSec = projPromos.filter(
                  (p) => p.tier === 'secondary' && getProjectPromotionStatus(p) === 'active'
                ).length;
                const activeSpec = projPromos.filter(
                  (p) => p.tier === 'special' && getProjectPromotionStatus(p) === 'active'
                ).length;
                const upcomingCount = projPromos.filter(
                  (p) => getProjectPromotionStatus(p) === 'upcoming'
                ).length;

                return (
                  <button
                    key={card.projectName}
                    type="button"
                    onClick={() => {
                      setSelectedProject(card.projectName);
                      setFloorFilter('all');
                      setShowArchiveDrawer(false);
                    }}
                    className="group text-left bg-white rounded-3xl p-5 border-2 border-slate-200 hover:border-[#d4af37] hover:shadow-lg transition-all cursor-pointer flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3 w-full">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-2xl bg-slate-900 text-[#d4af37] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                            <Building2 size={20} />
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-base font-black text-slate-900 truncate group-hover:text-[#b8952b] transition-colors">
                              {card.projectName}
                            </h4>
                            <span className="text-[11px] font-bold text-slate-400">
                              ทั้งหมด {card.totalPlots} แปลง
                            </span>
                          </div>
                        </div>

                        <span
                          className={`text-xs font-black px-2.5 py-1 rounded-full border shrink-0 ${
                            card.hasAvailable
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}
                        >
                          {card.hasAvailable ? `ว่าง ${card.availablePlots} แปลง` : 'ขายหมดแล้ว'}
                        </span>
                      </div>

                      {/* 3-Column Active Promotion Counts */}
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <div className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-center">
                          <span className="text-[10px] font-bold text-emerald-700 block">🏠 โปรหลัก</span>
                          <span className="text-base font-black text-emerald-950">{activeMain}</span>
                        </div>
                        <div className="p-2 rounded-xl bg-amber-50/70 border border-amber-200/80 text-center">
                          <span className="text-[10px] font-bold text-amber-800 block">🛋️ โปรรอง</span>
                          <span className="text-base font-black text-amber-950">{activeSec}</span>
                        </div>
                        <div className="p-2 rounded-xl bg-rose-50/70 border border-rose-200/80 text-center">
                          <span className="text-[10px] font-bold text-rose-700 block">🔥 พิเศษ/เดือน</span>
                          <span className="text-base font-black text-rose-950">{activeSpec}</span>
                        </div>
                      </div>
                    </div>

                    <div className="w-full flex items-center justify-between pt-3 border-t border-slate-100 text-xs font-black">
                      <span className="text-slate-500">
                        {upcomingCount > 0
                          ? `🕒 รอเริ่มใช้งาน ${upcomingCount} โปร`
                          : activeMain + activeSec + activeSpec > 0
                          ? '✅ ตั้งค่าโปรโมชั่นแล้ว'
                          : '⚪ ยังไม่ได้ตั้งโปรโมชั่น'}
                      </span>
                      <span className="text-[#b8952b] flex items-center gap-0.5 group-hover:translate-x-0.5 transition-transform">
                        จัดการโปร <ChevronRight size={15} />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* 📊 SCREEN B: 3-COLUMN PROJECT PROMOTION BOARD */}
      {/* ===================================================================== */}
      {selectedProject && (
        <div className="space-y-4">
          {/* Board Header */}
          <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-xs flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedProject(null)}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-black text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <ArrowLeft size={15} />
                <span>เลือกโครงการ</span>
              </button>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg sm:text-xl font-black text-slate-900">
                    {selectedProject}
                  </h3>
                  {selectedProjectCardInfo && (
                    <span className="text-xs font-black bg-emerald-100 text-emerald-800 border border-emerald-300 px-2.5 py-0.5 rounded-full">
                      ว่าง {selectedProjectCardInfo.availablePlots} แปลง
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 font-bold">
                  จัดการโปรโมชั่นแยก 3 คอลัมน์ — ตั้งระยะเวลา/แบบบ้าน/ข้อกำหนดระดับโปร แล้วใส่ชื่อของแถม+ห้องข้างใน
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              {/* Floor Filter */}
              <div className="bg-slate-100 p-1 rounded-xl flex items-center gap-1 border border-slate-200">
                {(['all', '1', '2'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFloorFilter(f)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-black cursor-pointer transition-all ${
                      floorFilter === f
                        ? 'bg-slate-900 text-[#d4af37] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f === 'all' ? 'ทุกแบบบ้าน' : f === '1' ? '🏠 1 ชั้น' : '🏡 2 ชั้น'}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setShowFlyerPreview(true)}
                className="px-3 py-2 rounded-xl text-xs font-black bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1.5 cursor-pointer"
              >
                <Eye size={14} /> ดูใบโปรโมชั่นรวม
              </button>

              {canEdit && copyableSourceProjects.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCopySourceProject(copyableSourceProjects[0]);
                    setShowCopyModal(true);
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy size={14} /> คัดลอกจากโครงการอื่น
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowArchiveDrawer((prev) => !prev)}
                className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer ${
                  showArchiveDrawer
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <Archive size={14} /> ประวัติที่หมดอายุ ({archivedPromos.length})
              </button>
            </div>
          </div>

          {/* 📦 Expired / Inactive Archive Drawer */}
          {showArchiveDrawer && (
            <div className="bg-slate-100/90 rounded-3xl p-4 sm:p-5 border-2 border-slate-300 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-black text-slate-800 flex items-center gap-2">
                  <Archive size={16} className="text-slate-600" />
                  ประวัติโปรโมชั่นที่หมดอายุ / ปิดใช้งาน ({archivedPromos.length} รายการ)
                </h4>
                <span className="text-[11px] font-bold text-slate-500">
                  ลูกค้าเก่าที่จองไปแล้วจะยังคงได้รับสิทธิ์เดิมไม่เปลี่ยนแปลง (Snapshot)
                </span>
              </div>
              {archivedPromos.length === 0 ? (
                <p className="text-xs font-bold text-slate-500 py-4 text-center bg-white rounded-2xl border border-dashed border-slate-300">
                  ยังไม่มีโปรโมชั่นที่หมดอายุหรือปิดใช้งานในโครงการนี้
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {archivedPromos.map((p) => renderPromoCard(p, true))}
                </div>
              )}
            </div>
          )}

          {/* 🏛️ THE 3 COLUMNS */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
            {(['main', 'secondary', 'special'] as PromotionTier[]).map((tier) => {
              const meta = PROMOTION_TIER_META[tier];
              const colPromos = livePromos.filter((p) => p.tier === tier);

              return (
                <div
                  key={tier}
                  className={`bg-slate-50/90 rounded-3xl border-2 ${meta.borderClass} overflow-hidden flex flex-col`}
                >
                  {/* Column Header */}
                  <div className={`px-4 py-3.5 ${meta.headerBg} flex items-center justify-between gap-2`}>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-lg">{meta.icon}</span>
                        <h4 className="text-sm font-black truncate">
                          {meta.columnNumber}. {meta.title}
                        </h4>
                      </div>
                      <p className="text-[11px] text-white/75 font-medium mt-0.5 line-clamp-1">
                        {meta.subtitle}
                      </p>
                    </div>
                    <span className="text-xs font-black bg-white/15 px-2.5 py-1 rounded-full shrink-0">
                      {colPromos.length}
                    </span>
                  </div>

                  {/* Column Add Button */}
                  {canEdit && (
                    <div className="p-3 pb-0">
                      <button
                        type="button"
                        onClick={() => openCreateModal(tier)}
                        className="w-full py-2.5 px-3 rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#d4af37] bg-white hover:bg-amber-50/40 text-xs font-black text-slate-700 hover:text-slate-950 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Plus size={15} className="text-[#d4af37]" />
                        <span>เพิ่ม{meta.shortTitle}</span>
                      </button>
                    </div>
                  )}

                  {/* Column Cards */}
                  <div className="p-3 space-y-3">
                    {colPromos.length === 0 ? (
                      <div className="p-6 text-center bg-white/70 rounded-2xl border border-dashed border-slate-200 text-xs font-bold text-slate-400">
                        ยังไม่มี{meta.title}ที่กำลังใช้งาน
                      </div>
                    ) : (
                      colPromos.map((promo) => renderPromoCard(promo, false))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 🛠️ MODAL: CREATE / EDIT / ROLLOVER PROMOTION (2-Level Clean Form) */}
      {/* ===================================================================== */}
      {editingPromo && (
        <SalesOverlay className="fixed inset-0 bg-black/75 z-[99999] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[92vh] overflow-hidden flex flex-col shadow-2xl border border-slate-200 animate-fade-in">
            {/* Header */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#d4af37]/20 border border-[#d4af37]/40 text-[#d4af37] flex items-center justify-center">
                  {rolloverSourcePromo ? <RefreshCw size={18} /> : <Sparkles size={18} />}
                </div>
                <div>
                  <h3 className="text-base font-black">
                    {rolloverSourcePromo
                      ? `ออกรอบโปรโมชั่นใหม่ (${editingPromo.project_name})`
                      : editingPromo.id && !editingPromo.id.startsWith('builtin-')
                      ? `แก้ไขโปรโมชั่น (${editingPromo.project_name})`
                      : `เพิ่ม${PROMOTION_TIER_META[editingPromo.tier].title} (${editingPromo.project_name})`}
                  </h3>
                  <p className="text-xs text-slate-400 font-bold">
                    ตั้งระยะเวลา แบบบ้าน และข้อกำหนดครั้งเดียวระดับโปร แล้วใส่ชื่อของแถม+ห้องข้างใน
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingPromo(null);
                  setRolloverSourcePromo(null);
                }}
                className="p-2 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {/* Form Body + Sticky Footer */}
            <form
              id="project-promo-editor-form"
              onSubmit={handleSavePromotion}
              className="flex flex-col flex-1 min-h-0 overflow-hidden"
            >
              <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5">
              {rolloverSourcePromo && (
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-900">
                  🔄 โหมดออกรอบใหม่: เมื่อบันทึก ระบบจะปิดรอบโปรเดิม (&quot;{rolloverSourcePromo.name}&quot;) เก็บเข้าประวัติให้อัตโนมัติ และเปิดใช้งานโปรรอบใหม่นี้แทน โดยไม่กระทบลูกค้าที่จองไปแล้ว
                </div>
              )}

              {/* PART 1: Promotion-Level Settings (Name, Column, Floor, Validity Period) */}
              <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-3.5">
                <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                  1. ข้อมูลโปรโมชั่น & ระยะเวลาที่ใช้
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-6">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      ชื่อโปรโมชั่น <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={editingPromo.name}
                      onChange={(e) => setEditingPromo({ ...editingPromo, name: e.target.value })}
                      placeholder="เช่น ของแถมมาตรฐาน, ชุดเฟอร์บ้านชั้นเดียว, โปรประจำเดือน ธ.ค. 69"
                      className="w-full px-3 py-2 text-xs sm:text-sm font-bold bg-white border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-[#d4af37]"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-xs font-bold text-slate-700 mb-1">คอลัมน์</label>
                    <select
                      aria-label="คอลัมน์โปรโมชั่น"
                      value={editingPromo.tier}
                      onChange={(e) => {
                        const nextTier = e.target.value as PromotionTier;
                        setEditingPromo({
                          ...editingPromo,
                          tier: nextTier,
                          reward_mode:
                            nextTier === 'main'
                              ? 'items_only'
                              : nextTier === 'secondary'
                              ? 'items_or_discount'
                              : editingPromo.reward_mode,
                        });
                      }}
                      className="w-full px-2.5 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl"
                    >
                      <option value="main">1. โปรโมชั่นหลัก</option>
                      <option value="secondary">2. โปรรอง (แลกส่วนลด)</option>
                      <option value="special">3. โปรพิเศษ/ประจำเดือน</option>
                    </select>
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-xs font-bold text-slate-700 mb-1">แบบบ้านที่ใช้ได้</label>
                    <select
                      aria-label="แบบบ้านที่ใช้ได้"
                      value={editingPromo.floor_scope}
                      onChange={(e) =>
                        setEditingPromo({
                          ...editingPromo,
                          floor_scope: e.target.value as PromotionFloorScope,
                        })
                      }
                      className="w-full px-2.5 py-2 text-xs font-black bg-white border border-slate-300 rounded-xl"
                    >
                      <option value="all">🏘️ ทุกแบบบ้าน</option>
                      <option value="1">🏠 เฉพาะบ้านชั้นเดียว</option>
                      <option value="2">🏡 เฉพาะบ้านสองชั้น</option>
                    </select>
                  </div>
                </div>

                {/* Quick Date Presets + Start/End Date */}
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-500 mr-1">ปุ่มลัดระยะเวลา:</span>
                    <button
                      type="button"
                      onClick={() => handleApplyDatePreset('this_month')}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-bold cursor-pointer"
                    >
                      📅 ตลอดเดือนนี้
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyDatePreset('next_month')}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-bold cursor-pointer"
                    >
                      📅 ตลอดเดือนหน้า
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyDatePreset('until_year_end')}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 text-amber-900 border border-amber-200 text-[11px] font-bold cursor-pointer"
                    >
                      📅 ถึงสิ้นปีนี้
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyDatePreset('no_expiry')}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold cursor-pointer"
                    >
                      ♾️ ไม่มีวันหมดอายุ
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        วันเริ่มใช้งาน
                      </label>
                      <input
                        type="date"
                        value={editingPromo.start_date || ''}
                        onChange={(e) =>
                          setEditingPromo({ ...editingPromo, start_date: e.target.value || null })
                        }
                        className="w-full px-3 py-1.5 text-xs font-bold bg-white border border-slate-300 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        วันสิ้นสุด (เว้นว่าง = ไม่มีวันหมดอายุ)
                      </label>
                      <input
                        type="date"
                        value={editingPromo.end_date || ''}
                        onChange={(e) =>
                          setEditingPromo({ ...editingPromo, end_date: e.target.value || null })
                        }
                        className="w-full px-3 py-1.5 text-xs font-bold bg-white border border-slate-300 rounded-xl"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* PART 2: Structured Condition Builder (Set ONCE per Promotion!) */}
              {(() => {
                const condCfg =
                  editingPromo.condition_config ||
                  parseConditionLabelToConfig(editingPromo.condition_label);
                const ruleMeta =
                  CONDITION_RULE_OPTIONS.find((r) => r.value === condCfg.rule) ||
                  CONDITION_RULE_OPTIONS[0];

                return (
                  <div className="bg-indigo-50/40 rounded-2xl p-4 border border-indigo-200 space-y-3">
                    <h4 className="text-xs font-black text-indigo-950 uppercase tracking-wider">
                      2. ข้อกำหนด / เงื่อนไขของโปรโมชั่นนี้ (เลือกเอง ไม่ต้องพิมพ์)
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          การกระทำ
                        </label>
                        <select
                          aria-label="การกระทำเงื่อนไข"
                          value={condCfg.action}
                          onChange={(e) =>
                            handleUpdateCondition({ action: e.target.value as ConditionAction })
                          }
                          className="w-full px-2.5 py-2 text-xs font-black bg-white border border-slate-300 rounded-xl"
                        >
                          {CONDITION_ACTION_OPTIONS.map((a) => (
                            <option key={a.value} value={a.value}>
                              {a.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {condCfg.action !== 'none' && condCfg.action !== 'custom' && (
                        <div className="sm:col-span-5">
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            ข้อกำหนด
                          </label>
                          <select
                            aria-label="ข้อกำหนดเงื่อนไข"
                            value={condCfg.rule}
                            onChange={(e) =>
                              handleUpdateCondition({ rule: e.target.value as ConditionRuleType })
                            }
                            className="w-full px-2.5 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl"
                          >
                            {CONDITION_RULE_OPTIONS.map((r) => (
                              <option key={r.value} value={r.value}>
                                {r.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {condCfg.action !== 'none' && (
                        <div className={condCfg.action === 'custom' ? 'sm:col-span-9' : 'sm:col-span-4'}>
                          {condCfg.action === 'custom' || ruleMeta.inputMode === 'custom' ? (
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                ระบุเงื่อนไขเอง
                              </label>
                              <input
                                type="text"
                                value={condCfg.custom_text || ''}
                                onChange={(e) =>
                                  handleUpdateCondition({ custom_text: e.target.value })
                                }
                                placeholder="พิมพ์เงื่อนไขพิเศษ..."
                                className="w-full px-2.5 py-2 text-xs font-bold bg-white border border-amber-300 rounded-xl"
                              />
                            </div>
                          ) : ruleMeta.inputMode === 'date' ? (
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                เลือกวันที่เส้นตาย
                              </label>
                              <input
                                type="date"
                                aria-label="วันที่เส้นตายเงื่อนไข"
                                value={condCfg.deadline_date || ''}
                                onChange={(e) =>
                                  handleUpdateCondition({ deadline_date: e.target.value || null })
                                }
                                className="w-full px-2.5 py-2 text-xs font-black bg-white border border-indigo-300 rounded-xl"
                              />
                            </div>
                          ) : ruleMeta.inputMode === 'payment' ? (
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                วิธีชำระเงิน
                              </label>
                              <select
                                value={condCfg.payment_method || 'cash'}
                                onChange={(e) =>
                                  handleUpdateCondition({
                                    payment_method: e.target.value === 'mortgage' ? 'mortgage' : 'cash',
                                  })
                                }
                                className="w-full px-2.5 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl"
                              >
                                <option value="cash">💵 ซื้อเงินสด</option>
                                <option value="mortgage">🏦 กู้ธนาคาร</option>
                              </select>
                            </div>
                          ) : (
                            <div className="flex items-end gap-1.5">
                              <div className="flex-1">
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  จำนวน
                                </label>
                                <input
                                  type="number"
                                  min="1"
                                  aria-label="จำนวนเวลาเงื่อนไข"
                                  value={condCfg.duration_value ?? 30}
                                  onChange={(e) =>
                                    handleUpdateCondition({
                                      duration_value: Math.max(1, Number(e.target.value) || 1),
                                    })
                                  }
                                  className="w-full px-2 py-2 text-xs font-black text-center bg-white border border-slate-300 rounded-xl"
                                />
                              </div>
                              <div className="flex-1">
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  หน่วย
                                </label>
                                <select
                                  aria-label="หน่วยเวลาเงื่อนไข"
                                  value={condCfg.duration_unit || 'days'}
                                  onChange={(e) =>
                                    handleUpdateCondition({
                                      duration_unit: e.target.value as ConditionDurationUnit,
                                    })
                                  }
                                  className="w-full px-2 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl"
                                >
                                  {CONDITION_UNIT_OPTIONS.map((u) => (
                                    <option key={u.value} value={u.value}>
                                      {u.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="text-[11px] font-bold text-indigo-900 bg-white px-3 py-1.5 rounded-xl border border-indigo-200">
                      📌 ข้อกำหนดที่จะแสดง:{' '}
                      <span className="font-black">
                        {editingPromo.condition_label || 'ไม่มีเงื่อนไขพิเศษ (ได้รับทันที)'}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* PART 3: Reward Behavior & Discount */}
              <div className="bg-amber-50/50 rounded-2xl p-4 border border-amber-200 space-y-3">
                <h4 className="text-xs font-black text-amber-950 uppercase tracking-wider">
                  3. รูปแบบการรับสิทธิ์ & มูลค่าส่วนลด
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className={editingPromo.reward_mode === 'items_only' ? 'sm:col-span-12' : 'sm:col-span-5'}>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      รูปแบบสิทธิประโยชน์
                    </label>
                    <select
                      aria-label="รูปแบบสิทธิประโยชน์"
                      value={editingPromo.reward_mode}
                      onChange={(e) => {
                        const mode = e.target.value as PromotionRewardMode;
                        setEditingPromo({
                          ...editingPromo,
                          reward_mode: mode,
                          discount_amount: mode === 'items_only' ? 0 : editingPromo.discount_amount || 50000,
                        });
                      }}
                      className="w-full px-3 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl"
                    >
                      <option value="items_only">🎁 รับเป็นของแถมอย่างเดียว</option>
                      <option value="items_or_discount">🔄 รับของแถม หรือ แลกเป็นส่วนลดได้</option>
                      <option value="discount_only">💵 ส่วนลดเงินสดอย่างเดียว (ไม่มีของแถม)</option>
                    </select>
                  </div>

                  {editingPromo.reward_mode !== 'items_only' && (
                    <>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-bold text-emerald-700 mb-1">
                          ยอดส่วนลด (บาท)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1000"
                          aria-label="ยอดส่วนลด"
                          value={editingPromo.discount_amount}
                          onChange={(e) =>
                            setEditingPromo({
                              ...editingPromo,
                              discount_amount: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full px-3 py-2 text-xs font-black text-emerald-900 bg-white border border-emerald-300 rounded-xl"
                        />
                      </div>

                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          จังหวะการหักส่วนลด
                        </label>
                        <select
                          aria-label="จังหวะการหักส่วนลด"
                          value={editingPromo.discount_timing}
                          onChange={(e) =>
                            setEditingPromo({
                              ...editingPromo,
                              discount_timing: e.target.value as PromotionDiscountTiming,
                            })
                          }
                          className="w-full px-2.5 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl"
                        >
                          <option value="booking">🔥 ลดทันทีตั้งแต่วันที่จอง</option>
                          <option value="transfer">📅 เงื่อนไขวันโอน (ไม่หักวันจอง)</option>
                        </select>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* PART 4: Simple Freebies List (ชื่อของแถม + ชื่อห้อง + จำนวน เท่านั้น!) */}
              {editingPromo.reward_mode !== 'discount_only' && (
                <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                        4. รายการของแถมในโปรโมชั่นนี้ (ชื่อของแถม + ชื่อห้อง + จำนวน)
                      </h4>
                      <p className="text-[11px] font-bold text-slate-500">
                        พิมพ์ชื่อของแถมได้อิสระหรือเลือกจากคำแนะนำ แล้วระบุห้องที่จะติดตั้ง
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddFreebieRow()}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={13} /> เพิ่มของแถม
                    </button>
                  </div>

                  {/* Quick-Add Popular Chips */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-400">เพิ่มด่วน:</span>
                    {[
                      { name: 'แอร์ ขนาด 12,000 BTU', room: 'ห้องนอนมาสเตอร์' },
                      { name: 'Smart TV 55 นิ้ว', room: 'ห้องโถง / Living Room' },
                      { name: 'ตู้เย็น ขนาด 8.3 คิว', room: 'ห้องครัว' },
                      { name: 'ตู้เย็น ขนาด 13.1 คิว', room: 'ห้องครัว' },
                      { name: 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง', room: 'ภายนอกบ้าน & ของแถมพิเศษ' },
                    ].map((chip) => (
                      <button
                        key={chip.name}
                        type="button"
                        onClick={() => handleAddFreebieRow(chip.name, chip.room)}
                        className="px-2 py-0.5 rounded-lg bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-[10px] font-bold text-slate-700 cursor-pointer"
                      >
                        + {chip.name}
                      </button>
                    ))}
                  </div>

                  <datalist id="freebie-name-suggestions">
                    {FREEBIE_NAME_SUGGESTIONS.map((s) => (
                      <option key={s.name} value={s.name} />
                    ))}
                  </datalist>

                  <div className="space-y-2">
                    {editingPromo.items.length === 0 ? (
                      <div className="p-4 text-center text-xs font-bold text-slate-400 bg-white rounded-xl border border-dashed border-slate-300">
                        ยังไม่มีรายการของแถม กด &quot;+ เพิ่มของแถม&quot; ด้านบนได้เลยครับ
                      </div>
                    ) : (
                      editingPromo.items.map((item, idx) => (
                        <div
                          key={item.id}
                          className="bg-white p-2.5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                        >
                          <div className="sm:col-span-6">
                            <input
                              type="text"
                              list="freebie-name-suggestions"
                              aria-label={`ชื่อของแถมรายการที่ ${idx + 1}`}
                              value={item.item_name}
                              onChange={(e) =>
                                handleUpdateFreebieRow(item.id, { item_name: e.target.value })
                              }
                              placeholder="ชื่อของแถม เช่น แอร์ 12,000 BTU, ตู้เย็น 8.3 คิว..."
                              className="w-full px-2.5 py-1.5 text-xs font-bold border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-[#d4af37]"
                            />
                          </div>

                          <div className="sm:col-span-4">
                            <select
                              aria-label={`ห้องของรายการที่ ${idx + 1}`}
                              value={item.room_name}
                              onChange={(e) =>
                                handleUpdateFreebieRow(item.id, { room_name: e.target.value })
                              }
                              className="w-full px-2.5 py-1.5 text-xs font-bold border border-slate-300 rounded-lg bg-slate-50"
                            >
                              {PROMOTION_ROOM_OPTIONS.map((r) => (
                                <option key={r} value={r}>
                                  🚪 {r}
                                </option>
                              ))}
                              {!PROMOTION_ROOM_OPTIONS.includes(item.room_name as any) && (
                                <option value={item.room_name}>🚪 {item.room_name}</option>
                              )}
                            </select>
                          </div>

                          <div className="sm:col-span-2 flex items-center justify-between gap-1">
                            <input
                              type="number"
                              min="1"
                              aria-label={`จำนวนรายการที่ ${idx + 1}`}
                              value={item.quantity}
                              onChange={(e) =>
                                handleUpdateFreebieRow(item.id, {
                                  quantity: Math.max(1, parseInt(e.target.value) || 1),
                                })
                              }
                              className="w-14 px-2 py-1.5 text-xs font-black text-center border border-slate-300 rounded-lg"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveFreebieRow(item.id)}
                              className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="ลบรายการ"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
              </div>

              {/* Footer */}
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPromo(null);
                    setRolloverSourcePromo(null);
                  }}
                  disabled={isSaving}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-2 rounded-xl text-xs sm:text-sm font-black text-white bg-emerald-600 hover:bg-emerald-700 shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                  <span>{rolloverSourcePromo ? 'ยืนยันออกรอบใหม่' : 'บันทึกโปรโมชั่น'}</span>
                </button>
              </div>
            </form>
          </div>
        </SalesOverlay>
      )}

      {/* ===================================================================== */}
      {/* 📄 FLYER PREVIEW MODAL (ใบโปรโมชั่นรวมของโครงการนี้) */}
      {/* ===================================================================== */}
      {showFlyerPreview && selectedProject && (
        <SalesOverlay className="fixed inset-0 bg-black/75 z-[99999] flex items-center justify-center p-3 sm:p-6">
          <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl border border-slate-200 animate-fade-in">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <span className="text-[10px] font-black text-[#d4af37] uppercase tracking-widest">
                  สรุปใบโปรโมชั่นที่กำลังใช้งาน
                </span>
                <h3 className="text-lg font-black">โปรโมชั่นโครงการ {selectedProject}</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowFlyerPreview(false)}
                className="p-2 rounded-full text-slate-300 hover:text-white hover:bg-slate-700 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {/* 1. Main */}
              <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-2">
                <h4 className="text-sm font-black text-slate-900">🏠 1. โปรโมชั่นหลัก (ของแถมมาตรฐาน)</h4>
                {livePromos
                  .filter((p) => p.tier === 'main' && getProjectPromotionStatus(p) === 'active')
                  .map((p) => (
                    <div key={p.id} className="space-y-1">
                      <ul className="space-y-1 text-xs font-bold text-slate-700">
                        {p.items.map((it) => (
                          <li key={it.id}>
                            • {it.item_name} {it.quantity > 1 ? `(${it.quantity})` : ''}{' '}
                            <span className="text-slate-400 font-medium">[{it.room_name}]</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
              </div>

              {/* 2. Secondary (1F vs 2F) */}
              <div className="bg-amber-50/60 rounded-2xl p-4 border border-amber-200 space-y-2">
                <h4 className="text-sm font-black text-amber-950">🛋️ 2. โปรโมชั่นรอง (แลกเป็นส่วนลดได้)</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {([1, 2] as const).map((fl) => (
                    <div key={fl} className="bg-white p-3 rounded-xl border border-amber-200 space-y-1.5">
                      <p className="text-xs font-black text-slate-900">
                        {fl === 1 ? '🏠 บ้านชั้นเดียว' : '🏡 บ้านสองชั้น'}
                      </p>
                      {livePromos
                        .filter(
                          (p) =>
                            p.tier === 'secondary' &&
                            getProjectPromotionStatus(p) === 'active' &&
                            (p.floor_scope === 'all' || p.floor_scope === String(fl))
                        )
                        .map((p) => (
                          <div key={p.id} className="text-xs space-y-0.5">
                            <p className="font-bold text-slate-800">{p.name}</p>
                            {p.discount_amount > 0 && (
                              <p className="font-black text-emerald-700">
                                ไม่รับแลกเป็นส่วนลด ฿{p.discount_amount.toLocaleString('th-TH')} บาท
                              </p>
                            )}
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
              </div>

              {/* 3. Special / Monthly (1F vs 2F) */}
              <div className="bg-rose-50/50 rounded-2xl p-4 border border-rose-200 space-y-2">
                <h4 className="text-sm font-black text-rose-950">🔥 3. โปรโมชั่นพิเศษ / โปรประจำเดือน</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {([1, 2] as const).map((fl) => (
                    <div key={fl} className="bg-white p-3 rounded-xl border border-rose-200 space-y-2">
                      <p className="text-xs font-black text-slate-900 border-b border-slate-100 pb-1">
                        {fl === 1 ? '🏠 บ้านชั้นเดียว (ตู้เย็น 8.3 คิว)' : '🏡 บ้านสองชั้น (ตู้เย็น 13.1 คิว)'}
                      </p>
                      {livePromos
                        .filter(
                          (p) =>
                            p.tier === 'special' &&
                            getProjectPromotionStatus(p) === 'active' &&
                            (p.floor_scope === 'all' || p.floor_scope === String(fl))
                        )
                        .map((p) => (
                          <div key={p.id} className="text-xs bg-slate-50 p-2 rounded-lg border border-slate-200 space-y-0.5">
                            <p className="font-black text-rose-800">{p.name}</p>
                            {p.condition_label && (
                              <p className="text-[11px] font-bold text-slate-600">• {p.condition_label}</p>
                            )}
                            {p.items.length > 0 && (
                              <p className="font-bold text-slate-800">
                                รับ: {p.items.map((it) => `${it.item_name}${it.quantity > 1 ? ` x${it.quantity}` : ''}`).join(' + ')}
                              </p>
                            )}
                            {p.discount_amount > 0 && (
                              <p className="font-black text-emerald-700">
                                {p.reward_mode === 'discount_only' ? 'รับส่วนลด' : 'ตีเป็นเงินได้'} ฿
                                {p.discount_amount.toLocaleString('th-TH')} บาท (
                                {p.discount_timing === 'booking' ? 'ลดทันทีวันจอง' : 'เงื่อนไขวันโอน'})
                              </p>
                            )}
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </SalesOverlay>
      )}

      {/* ===================================================================== */}
      {/* 📋 COPY FROM ANOTHER PROJECT MODAL */}
      {/* ===================================================================== */}
      {showCopyModal && selectedProject && (
        <SalesOverlay className="fixed inset-0 bg-black/70 z-[99999] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-black text-slate-900">คัดลอกโปรโมชั่นจากโครงการอื่น</h4>
              <button
                type="button"
                onClick={() => setShowCopyModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                เลือกโครงการต้นทางที่ต้องการคัดลอกมายัง &quot;{selectedProject}&quot;:
              </label>
              <select
                value={copySourceProject}
                onChange={(e) => setCopySourceProject(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-300 rounded-xl"
              >
                {copyableSourceProjects.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCopyModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleCopyFromProject}
                disabled={isCopying}
                className="px-5 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isCopying ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
                <span>คัดลอกทั้งหมด</span>
              </button>
            </div>
          </div>
        </SalesOverlay>
      )}
    </div>
  );
}
