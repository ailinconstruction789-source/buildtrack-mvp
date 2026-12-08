import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { Gift, PlusCircle, CheckCircle2, Circle, Clock, Search, Trash2, Edit3, X, Loader2, Calendar, Package, Sparkles, Filter, Home, ChevronRight, Building2, CheckSquare, Square, Save, Layers, ListChecks, Check, Table, Grid, DollarSign, Flame, RefreshCw, Lock, Unlock, Eye, EyeOff } from 'lucide-react';
import AppCustomModal, { AppModalConfig } from './AppCustomModal';
import SalesOverlay from './sales/SalesOverlay';
import PromotionSetManager from './PromotionSetManager';
import type { ProjectPromotion, PromotionBookingChoice } from '@/types/promotions';
import {
  detectFloorCountFromPlot,
  isPartialPromoDiscountRow,
} from '@/lib/promotions/promotionCatalog';
import {
  DEFAULT_PROJECT_PROMOTIONS,
  getActivePromotionsForBooking,
} from '@/lib/promotions/projectPromotions';
import { loadProjectPromotions } from '@/lib/promotions/projectPromotionsService';
import { formatConditionLabel } from '@/lib/promotions/conditionBuilder';
import {
  isApprovedTransferPromoRow,
  isForfeitedPromoRow,
  isTransferConditionedPromoRow,
} from '@/lib/promotions/transferPromotions';
import {
  buildDynamicMatrixRoomGroups,
  filterNonEmptyMatrixColumns,
  hasSecondaryFurnitureDiscount,
  inferPlotPromoChoicesFromRows,
  inferPromoRowTierBadge,
  isFurnitureOrCurtainMatrixItem,
  isPlotBookedOrAssigned,
  summarizePlotPromosForMatrix,
} from '@/lib/promotions/matrixAndPlotPromos';

// 🏠 Standard Room Categories & Master Catalog (Updated Fridge Sizes: 1F 8.3 คิว / 2F 13.1 คิว)
const ROOM_GROUPS: { room: string; icon: string; items: { category: string; item_name: string; quantity: number }[] }[] = [
  {
    room: 'ทั้งหลัง',
    icon: '🪟',
    items: [
      { category: 'ทั้งหลัง', item_name: 'ผ้าม่านกัน UV ทั้งหลัง', quantity: 1 },
      { category: 'ทั้งหลัง', item_name: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)', quantity: 1 }
    ]
  },
  {
    room: 'ครัว & เฟอร์นิเจอร์',
    icon: '🍳',
    items: [
      { category: 'ครัว & เฟอร์นิเจอร์', item_name: 'เตาแก๊ส + เครื่องดูดควัน Hafele', quantity: 1 },
      { category: 'ครัว & เฟอร์นิเจอร์', item_name: 'เคาน์เตอร์ครัว', quantity: 1 }
    ]
  },
  {
    room: 'ห้องโถง / Living Room',
    icon: '🛋️',
    items: [
      { category: 'ห้องโถง / Living Room', item_name: 'ชุดโซฟาห้องโถง + โต๊ะกลาง', quantity: 1 },
      { category: 'ห้องโถง / Living Room', item_name: 'ไซด์บอร์ดวาง TV', quantity: 1 },
      { category: 'ห้องโถง / Living Room', item_name: 'ชุดโต๊ะอาหาร 4-6 ที่นั่ง', quantity: 1 }
    ]
  },
  {
    room: 'ห้องนอนมาสเตอร์',
    icon: '🛏️',
    items: [
      { category: 'ห้องนอนมาสเตอร์', item_name: 'เตียง 6 ฟุต + ฟูกที่นอน', quantity: 1 },
      { category: 'ห้องนอนมาสเตอร์', item_name: 'ตู้เสื้อผ้า', quantity: 1 },
      { category: 'ห้องนอนมาสเตอร์', item_name: 'โต๊ะเครื่องแป้ง', quantity: 1 }
    ]
  },
  {
    room: 'ห้องนอน 2',
    icon: '🛏️',
    items: [
      { category: 'ห้องนอน 2', item_name: 'เตียง 5 ฟุต + ฟูกที่นอน', quantity: 1 },
      { category: 'ห้องนอน 2', item_name: 'ตู้เสื้อผ้า', quantity: 1 },
      { category: 'ห้องนอน 2', item_name: 'โต๊ะเครื่องแป้ง', quantity: 1 }
    ]
  },
  {
    room: 'เครื่องใช้ไฟฟ้า',
    icon: '⚡',
    items: [
      { category: 'เครื่องใช้ไฟฟ้า', item_name: 'แอร์ 18,000 BTU', quantity: 1 },
      { category: 'เครื่องใช้ไฟฟ้า', item_name: 'แอร์ 12,000 BTU', quantity: 2 },
      { category: 'เครื่องใช้ไฟฟ้า', item_name: 'Smart TV ขนาด 55 นิ้ว', quantity: 1 },
      { category: 'เครื่องใช้ไฟฟ้า', item_name: 'ตู้เย็น ขนาด 8.3 คิว (บ้านชั้นเดียว)', quantity: 1 },
      { category: 'เครื่องใช้ไฟฟ้า', item_name: 'ตู้เย็น ขนาด 13.1 คิว (บ้านสองชั้น)', quantity: 1 }
    ]
  },
  {
    room: 'ภายนอกบ้าน & ของแถมพิเศษ',
    icon: '🌳',
    items: [
      { category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: 'จัดสวน + ปูหญ้าสนาม', quantity: 1 },
      { category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: 'ปั๊มน้ำ + ถังเก็บน้ำ', quantity: 1 },
      { category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: 'เคลือบทรายล้าง', quantity: 1 },
      { category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน', quantity: 1 }
    ]
  },
  {
    room: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง',
    icon: '🎁',
    items: [
      { category: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', item_name: 'ฟรีค่าส่วนกลาง', quantity: 1 }
    ]
  }
];

// Flat list of all master catalog item names with room boundary flag
const ALL_MASTER_ITEMS = ROOM_GROUPS.flatMap(g => 
  g.items.map((i, idx) => ({ 
    ...i, 
    room: g.room, 
    icon: g.icon,
    isLastInRoom: idx === g.items.length - 1 
  }))
);

// 🔄 Helper to normalize promotion category & item_name between Booking Modal and Promotions View
export const normalizePromoToCanonical = (
  rawCategory?: string | null,
  rawItemName?: string | null
): { category: string; item_name: string } => {
  const cat = (rawCategory || '').trim();
  const name = (rawItemName || '').trim();

  if (name === 'ผ้าม่านกัน UV ทั้งหลัง' || name.includes('ผ้าม่านกัน UV')) {
    return { category: 'ทั้งหลัง', item_name: 'ผ้าม่านกัน UV ทั้งหลัง' };
  }
  if (name.includes('เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง')) {
    return { category: 'ทั้งหลัง', item_name: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)' };
  }
  if (name === 'ชุดโซฟาห้องโถง + โต๊ะกลาง') {
    return { category: 'ห้องโถง / Living Room', item_name: 'ชุดโซฟาห้องโถง + โต๊ะกลาง' };
  }
  if (name === 'ไซด์บอร์ดวาง TV') {
    return { category: 'ห้องโถง / Living Room', item_name: 'ไซด์บอร์ดวาง TV' };
  }
  if (name === 'ชุดโต๊ะอาหาร 4-6 ที่นั่ง') {
    return { category: 'ห้องโถง / Living Room', item_name: 'ชุดโต๊ะอาหาร 4-6 ที่นั่ง' };
  }
  if (name === 'เตียง 6 ฟุต + ฟูกที่นอน (ห้องมาสเตอร์)' || name === 'เตียง 6 ฟุต + ฟูกที่นอน') {
    return { category: 'ห้องนอนมาสเตอร์', item_name: 'เตียง 6 ฟุต + ฟูกที่นอน' };
  }
  if (name === 'ตู้เสื้อผ้า (ห้องมาสเตอร์)' || (name === 'ตู้เสื้อผ้า' && (cat === 'ชุดห้องนอน' || cat === 'ห้องนอนมาสเตอร์'))) {
    return { category: 'ห้องนอนมาสเตอร์', item_name: 'ตู้เสื้อผ้า' };
  }
  if (name === 'โต๊ะเครื่องแป้ง (ห้องมาสเตอร์)' || (name === 'โต๊ะเครื่องแป้ง' && (cat === 'ชุดห้องนอน' || cat === 'ห้องนอนมาสเตอร์'))) {
    return { category: 'ห้องนอนมาสเตอร์', item_name: 'โต๊ะเครื่องแป้ง' };
  }
  if (name === 'เตียง 5 ฟุต + ฟูกที่นอน (ห้องนอน 2)' || name === 'เตียง 5 ฟุต + ฟูกที่นอน') {
    return { category: 'ห้องนอน 2', item_name: 'เตียง 5 ฟุต + ฟูกที่นอน' };
  }
  if (name === 'ตู้เสื้อผ้า (ห้องนอน 2)' || (name === 'ตู้เสื้อผ้า' && cat === 'ห้องนอน 2')) {
    return { category: 'ห้องนอน 2', item_name: 'ตู้เสื้อผ้า' };
  }
  if (name === 'โต๊ะเครื่องแป้ง (ห้องนอน 2)' || (name === 'โต๊ะเครื่องแป้ง' && cat === 'ห้องนอน 2')) {
    return { category: 'ห้องนอน 2', item_name: 'โต๊ะเครื่องแป้ง' };
  }
  if (
    name === 'แอร์ 18,000 BTU (ห้องโถง)' ||
    name === 'แอร์ 18,000 BTU' ||
    name === 'แอร์ ขนาด 18,000 BTU' ||
    name.startsWith('แอร์ ขนาด 18,000 BTU')
  ) {
    return { category: 'เครื่องใช้ไฟฟ้า', item_name: 'แอร์ 18,000 BTU' };
  }
  if (
    name === 'แอร์ 12,000 BTU (ห้องนอน)' ||
    name === 'แอร์ 12,000 BTU' ||
    name === 'แอร์ ขนาด 12,000 BTU' ||
    name.startsWith('แอร์ ขนาด 12,000 BTU')
  ) {
    return { category: 'เครื่องใช้ไฟฟ้า', item_name: 'แอร์ 12,000 BTU' };
  }
  if (name === 'Smart TV ขนาด 55 นิ้ว' || name === 'Smart TV 55 นิ้ว') {
    return { category: 'เครื่องใช้ไฟฟ้า', item_name: 'Smart TV ขนาด 55 นิ้ว' };
  }
  if (name.includes('8.3 คิว') || name.includes('6.6 q') || name.includes('6.9 คิว')) {
    return { category: 'เครื่องใช้ไฟฟ้า', item_name: 'ตู้เย็น ขนาด 8.3 คิว (บ้านชั้นเดียว)' };
  }
  if (
    name.includes('13.1 คิว') ||
    name === 'ตู้เย็น 2 ประตู (14.1 คิว)' ||
    name === 'ตู้เย็น ขนาด 14.1 คิว / 6.9 คิว'
  ) {
    return { category: 'เครื่องใช้ไฟฟ้า', item_name: 'ตู้เย็น ขนาด 13.1 คิว (บ้านสองชั้น)' };
  }
  if (
    name === 'จัดสวนปูหญ้าสนามรอบบ้าน' ||
    name === 'จัดสวน + ปูหญ้าสนาม' ||
    name.startsWith('สนามหญ้า')
  ) {
    return { category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: 'จัดสวน + ปูหญ้าสนาม' };
  }
  if (
    name === 'ปั๊มน้ำอัตโนมัติ + ถังเก็บน้ำ' ||
    name === 'ปั๊มน้ำ + ถังเก็บน้ำ' ||
    name.includes('ปั๊มน้ำ')
  ) {
    return { category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: 'ปั๊มน้ำ + ถังเก็บน้ำ' };
  }
  if (name.includes('เตาแก๊ส') || name.includes('เครื่องดูดควัน')) {
    return { category: 'ครัว & เฟอร์นิเจอร์', item_name: 'เตาแก๊ส + เครื่องดูดควัน Hafele' };
  }
  if (name.includes('เคาน์เตอร์ครัว')) {
    return { category: 'ครัว & เฟอร์นิเจอร์', item_name: 'เคาน์เตอร์ครัว' };
  }
  if (name.includes('เคลือบทรายล้าง')) {
    return { category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: 'เคลือบทรายล้าง' };
  }
  if (name.includes('ตู้ไปรษณีย์')) {
    return { category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน' };
  }
  if (name.includes('ฟรีค่าส่วนกลาง')) {
    return { category: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', item_name: 'ฟรีค่าส่วนกลาง' };
  }

  if (ROOM_GROUPS.some(g => g.room === cat)) {
    return { category: cat, item_name: name };
  }
  if (cat === 'ห้องครัว') {
    return { category: 'ครัว & เฟอร์นิเจอร์', item_name: name };
  }
  if (cat === 'เฟอร์นิเจอร์ & ห้องโถง' || cat === 'ทั่วไป') {
    return { category: 'ห้องโถง / Living Room', item_name: name };
  }
  if (cat === 'ชุดห้องนอน') {
    return { category: 'ห้องนอนมาสเตอร์', item_name: name };
  }
  if (cat === 'โปรโมชั่นค่าใช้จ่ายวันโอน' || cat === 'ค่าใช้จ่ายวันโอน & ส่วนกลาง') {
    return { category: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', item_name: name };
  }
  if (cat === 'งานระบบ & ภายนอกบ้าน') {
    return { category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: name };
  }

  return { category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: name };
};

// 💵 Helper functions for Cash Discount in lieu of Freebies
export const isCashDiscountPromo = (p: any): boolean => {
  if (!p) return false;
  return (
    p.category === 'เปลี่ยนเป็นเงินสด' ||
    p.category === 'cash_discount' ||
    p.item_name === 'ไม่รับของแถม เปลี่ยนเป็นส่วนลดเงินสด' ||
    Boolean(p.item_name && (p.item_name.includes('เปลี่ยนเป็นส่วนลดเงินสด') || p.item_name.includes('เปลี่ยนเป็นเงินสด')))
  );
};

export const getCashDiscountAmount = (p: any): number => {
  if (!p) return 0;
  if (p.remarks) {
    const parsed = Number(String(p.remarks).replace(/[^0-9.-]+/g, ''));
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return 0;
};

export default function HousePromotionsView({ 
  plots = [], 
  projects = [],
  selectedPlot: propSelectedPlot, 
  currentUserRole 
}: any) {

  // Extract unique project names
  const projectList: string[] = Array.from(new Set([
    ...(projects || []).map((p: any) => p.name || p.project_name).filter(Boolean),
    ...(plots || []).map((p: any) => p.project_name || p.project).filter(Boolean)
  ]));

  // Selected Project State
  const [selectedProjectName, setSelectedProjectName] = useState<string>(() => {
    if (propSelectedPlot?.project_name) return propSelectedPlot.project_name;
    return projectList[0] || '';
  });

  // Filter plots by selected project
  const availablePlots = plots.filter((p: any) => {
    if (!selectedProjectName) return true;
    return p.project_name === selectedProjectName || p.project === selectedProjectName;
  });

  // Main View Mode: 'matrix', 'single', or 'sets' (จัดการเซ็ตโปรโมชั่น 3 คอลัมน์)
  const [viewMode, setViewMode] = useState<'matrix' | 'single' | 'sets'>('matrix');

  // 3-Column Project Promotions catalog state
  const [projectPromotions, setProjectPromotions] = useState<ProjectPromotion[]>(DEFAULT_PROJECT_PROMOTIONS);
  const [promosNeedsMigration, setPromosNeedsMigration] = useState(false);
  const [applyFloorCount, setApplyFloorCount] = useState<1 | 2>(1);
  const [singlePromoChoices, setSinglePromoChoices] = useState<Record<string, PromotionBookingChoice>>({});
  const singlePromoChoicesTouchedRef = useRef<boolean>(false);

  const refreshProjectPromotions = useCallback(async () => {
    const res = await loadProjectPromotions();
    setProjectPromotions(res.promotions);
    setPromosNeedsMigration(res.needsMigration);
  }, []);

  useEffect(() => {
    refreshProjectPromotions();
  }, [refreshProjectPromotions]);

  // Selected Plot State for Single Plot view
  const [selectedPlotId, setSelectedPlotId] = useState<string>(() => {
    if (propSelectedPlot?.id) return propSelectedPlot.id;
    return availablePlots[0]?.id || plots[0]?.id || '';
  });

  const currentPlot = plots.find((p: any) => p.id === selectedPlotId) || propSelectedPlot || plots[0];

  // Active Mode inside Single Plot View: 'tracker' or 'checklist'
  const [singleActiveStep, setSingleActiveStep] = useState<'tracker' | 'checklist'>('tracker');

  // Matrix All Promotions map: plot_id -> list of promotion items
  const [allProjectPromotions, setAllProjectPromotions] = useState<Record<string, any[]>>({});

  // Dynamic Matrix & Checklist Room Groups (merges base catalog + project's 3-column promos + plot custom items)
  const { roomGroups: activeRoomGroups, flatItems: activeMasterItems } = useMemo(
    () =>
      buildDynamicMatrixRoomGroups({
        baseRoomGroups: ROOM_GROUPS,
        projectPromotions,
        selectedProjectName,
        allProjectPlotPromotions: allProjectPromotions,
        normalizeFn: normalizePromoToCanonical,
      }),
    [projectPromotions, selectedProjectName, allProjectPromotions]
  );

  // Active 3-Column Promotions for current project + selected floor (used in Single Plot Configurator)
  const activePlotProjectPromos = useMemo(
    () => getActivePromotionsForBooking(projectPromotions, selectedProjectName, applyFloorCount),
    [projectPromotions, selectedProjectName, applyFloorCount]
  );

  const [promotions, setPromotions] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [plotFilterQuery, setPlotFilterQuery] = useState('');
  const [matrixPlotFilter, setMatrixPlotFilter] = useState<'with_promos' | 'booked_missing' | 'all'>('with_promos');
  const [hideEmptyMatrixColumns, setHideEmptyMatrixColumns] = useState<boolean>(true);
  const [matrixEditMode, setMatrixEditMode] = useState<boolean>(false);
  const [selectedRoomFilter, setSelectedRoomFilter] = useState('ทั้งหมด');

  // 💵 Cash Discount state for Single Plot View
  const [cashDiscountInput, setCashDiscountInput] = useState<string>('0');
  const [isEditingCash, setIsEditingCash] = useState<boolean>(false);

  // Checklist Selection State (Keyed by `${category}___${item_name}`)
  const [checklistState, setChecklistState] = useState<Record<string, { included: boolean; quantity: number; category: string; remarks?: string }>>({});

  // Matrix Cell Edit Modal State (Requires explicit "ตกลง" / Confirm & "✖ เอาออก")
  const [matrixModal, setMatrixModal] = useState<{
    isOpen: boolean;
    plotId: string;
    masterItem: any;
    existingItem?: any;
    status: 'pending' | 'delivered' | 'installed';
    deliveryDate: string;
    remarks: string;
  } | null>(null);

  // Custom Item Modal State inside Checklist
  const [customItemModal, setCustomItemModal] = useState<{ isOpen: boolean; roomCategory: string; itemName: string; quantity: number }>({
    isOpen: false,
    roomCategory: 'ห้องโถง / Living Room',
    itemName: '',
    quantity: 1
  });

  // Modal State for Add / Edit in Tracker
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any>(null);

  // Form State
  const [formCategory, setFormCategory] = useState('เครื่องใช้ไฟฟ้า');
  const [formItemName, setFormItemName] = useState('');
  const [formQuantity, setFormQuantity] = useState(1);
  const [formStatus, setFormStatus] = useState<'pending' | 'delivered' | 'installed'>('pending');
  const [formDeliveryDate, setFormDeliveryDate] = useState('');
  const [formRemarks, setFormRemarks] = useState('');

  // Custom App Modal Config
  const [modalConfig, setModalConfig] = useState<AppModalConfig | null>(null);

  const showAlert = (title: string, message: string, variant: 'warning' | 'success' | 'danger' | 'info' = 'info') => {
    setModalConfig({
      isOpen: true,
      type: 'alert',
      variant,
      title,
      message
    });
  };

  const showConfirm = (
    title: string, 
    message: string, 
    onConfirm: () => void, 
    variant: 'warning' | 'success' | 'danger' | 'info' = 'info',
    confirmText?: string
  ) => {
    setModalConfig({
      isOpen: true,
      type: 'confirm',
      variant,
      title,
      message,
      confirmText,
      onConfirm
    });
  };

  // Sync propSelectedPlot when prop changes
  useEffect(() => {
    if (propSelectedPlot?.id) {
      setSelectedPlotId(propSelectedPlot.id);
      if (propSelectedPlot.project_name) {
        setSelectedProjectName(propSelectedPlot.project_name);
      }
    } else if (plots.length > 0 && !selectedPlotId) {
      const initialProject = projectList[0] || '';
      setSelectedProjectName(initialProject);
      const matchingPlots = plots.filter((p: any) => !initialProject || p.project_name === initialProject || p.project === initialProject);
      if (matchingPlots.length > 0) {
        setSelectedPlotId(matchingPlots[0].id);
      }
    }
  }, [propSelectedPlot?.id, plots]);

  // Handle Project Selector Change
  const handleProjectChange = (projName: string) => {
    setSelectedProjectName(projName);
    const matchingPlots = plots.filter((p: any) => p.project_name === projName || p.project === projName);
    if (matchingPlots.length > 0) {
      setSelectedPlotId(matchingPlots[0].id);
    } else {
      setSelectedPlotId('');
    }
  };

  // Fetch ALL Promotions for ALL plots in selected project (Matrix Mode)
  const fetchAllProjectPromotions = async () => {
    if (availablePlots.length === 0) return;
    setIsLoading(true);
    try {
      const plotIds = availablePlots.map((p: any) => p.id);
      const { data, error } = await supabase
        .from('plot_promotions')
        .select('*')
        .in('plot_id', plotIds);

      if (error) {
        console.warn('Notice: plot_promotions fetch all:', error.message);
        setAllProjectPromotions({});
      } else {
        const grouped: Record<string, any[]> = {};
        (data || []).forEach(item => {
          if (!grouped[item.plot_id]) grouped[item.plot_id] = [];
          grouped[item.plot_id].push(item);
        });
        setAllProjectPromotions(grouped);

        // Also set promotions for currently selected plot
        if (currentPlot?.id) {
          setPromotions(grouped[currentPlot.id] || []);
        }
      }
    } catch (e: any) {
      console.error('Error fetching all project promotions:', e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAllProjectPromotions();
  }, [selectedProjectName, availablePlots.length]);

  // Sync single plot promotions when selectedPlotId changes
  useEffect(() => {
    if (!currentPlot?.id) return;
    const currentItems = allProjectPromotions[currentPlot.id] || [];
    setPromotions(currentItems);

    const cashPromo = currentItems.find(isCashDiscountPromo);
    if (cashPromo) {
      setCashDiscountInput(String(getCashDiscountAmount(cashPromo) || 0));
      setIsEditingCash(false);
    } else {
      setCashDiscountInput('0');
      setIsEditingCash(false);
    }

    // Populate Checklist State keyed by `${category}___${item_name}`
    const initialChecklist: Record<string, { included: boolean; quantity: number; category: string; remarks?: string }> = {};
    activeRoomGroups.forEach(group => {
      group.items.forEach(item => {
        const key = `${group.room}___${item.item_name}`;
        initialChecklist[key] = {
          included: false,
          quantity: item.quantity,
          category: group.room
        };
      });
    });

    currentItems
      .filter(item => !isCashDiscountPromo(item) && !isPartialPromoDiscountRow(item) && !isForfeitedPromoRow(item))
      .forEach(item => {
        const norm = normalizePromoToCanonical(item.category, item.item_name);
        const key = `${norm.category}___${norm.item_name}`;
        initialChecklist[key] = {
          included: true,
          quantity: item.quantity || 1,
          category: norm.category,
          remarks: item.remarks || ''
        };
      });

    setChecklistState(initialChecklist);
    singlePromoChoicesTouchedRef.current = false;
  }, [currentPlot?.id, allProjectPromotions, activeRoomGroups]);

  // Open Matrix Cell Confirmation Modal
  const openMatrixCellModal = (plotId: string, masterItem: any) => {
    const existingItems = allProjectPromotions[plotId] || [];
    const itemRoomCategory = masterItem.category || masterItem.room;
    const existing = existingItems.find(p => {
      if (isCashDiscountPromo(p)) return false;
      const norm = normalizePromoToCanonical(p.category, p.item_name);
      return (
        (norm.item_name === masterItem.item_name && norm.category === itemRoomCategory) ||
        p.item_name?.trim() === masterItem.item_name?.trim()
      );
    });

    setMatrixModal({
      isOpen: true,
      plotId,
      masterItem,
      existingItem: existing,
      status: existing?.status || 'pending',
      deliveryDate: existing?.delivery_date ? existing.delivery_date.split('T')[0] : '',
      remarks: existing?.remarks || ''
    });
  };

  // Confirm Save Status from Matrix Cell Modal
  const handleConfirmMatrixCellModal = async () => {
    if (!matrixModal) return;
    setIsSubmitting(true);
    const { plotId, masterItem, existingItem, status, deliveryDate, remarks } = matrixModal;
    const itemRoomCategory = masterItem.category || masterItem.room;
    const formattedDate = deliveryDate ? new Date(deliveryDate).toISOString() : (status !== 'pending' ? new Date().toISOString() : null);

    try {
      if (!existingItem) {
        // Add new item to plot
        const payload = {
          plot_id: plotId,
          category: itemRoomCategory,
          item_name: masterItem.item_name,
          quantity: masterItem.quantity || 1,
          status,
          delivery_date: formattedDate,
          remarks: remarks.trim() || null,
          updated_at: new Date().toISOString()
        };

        setAllProjectPromotions(prev => ({
          ...prev,
          [plotId]: [...(prev[plotId] || []), { ...payload, id: 'temp-' + Date.now() }]
        }));

        const { data, error } = await supabase.from('plot_promotions').insert([payload]).select();
        if (error) console.warn('Matrix add notice:', error.message);
        else if (data && data.length > 0) {
          setAllProjectPromotions(prev => ({
            ...prev,
            [plotId]: [...(prev[plotId] || []).filter(i => !i.id.startsWith('temp-')), data[0]]
          }));
        }
      } else {
        // Update existing item status
        const payload = {
          status,
          delivery_date: formattedDate,
          remarks: remarks.trim() || null,
          updated_at: new Date().toISOString()
        };

        setAllProjectPromotions(prev => ({
          ...prev,
          [plotId]: (prev[plotId] || []).map(i => i.id === existingItem.id ? { ...i, ...payload } : i)
        }));

        const { error } = await supabase.from('plot_promotions').update(payload).eq('id', existingItem.id);
        if (error) console.warn('Matrix update notice:', error.message);
      }

      setMatrixModal(null);
      showAlert('อัปเดตเรียบร้อย', `บันทึกสถานะของแถม "${masterItem.item_name}" แปลง ${plotId} เรียบร้อยแล้ว`, 'success');
    } catch (e: any) {
      console.error('Confirm matrix cell error:', e);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Remove Freebie Item from Plot (Matrix Cell Direct Remove "✖ เอาของแถมออก")
  const handleRemoveMatrixCellItem = (plotId: string, masterItem: any, existingItem: any, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    showConfirm(
      'ยืนยันการนำของแถมออก',
      `คุณต้องการนำรายการ "${masterItem.item_name}" ออกจากแปลง ${plotId} ใช่หรือไม่?`,
      async () => {
        setIsSubmitting(true);
        try {
          setAllProjectPromotions(prev => ({
            ...prev,
            [plotId]: (prev[plotId] || []).filter(i => i.id !== existingItem.id)
          }));

          if (existingItem?.id && !existingItem.id.startsWith('temp-')) {
            await supabase.from('plot_promotions').delete().eq('id', existingItem.id);
          }

          setMatrixModal(null);
          showAlert('นำรายการออกแล้ว', `นำรายการของแถมออกจากแปลง ${plotId} เรียบร้อยแล้ว`, 'success');
        } catch (err: any) {
          console.error('Remove item error:', err);
        } finally {
          setIsSubmitting(false);
        }
      },
      'danger',
      'นำออก'
    );
  };

  // Toggle item inclusion in Checklist mode (Keyed by `${category}___${item_name}`)
  const handleToggleChecklistItem = (itemName: string, category: string, defaultQty: number = 1) => {
    const key = `${category}___${itemName}`;
    setChecklistState(prev => {
      const current = prev[key] || { included: false, quantity: defaultQty, category };
      return {
        ...prev,
        [key]: {
          ...current,
          included: !current.included,
          quantity: current.quantity || defaultQty,
          category
        }
      };
    });
  };

  // Update quantity in Checklist mode
  const handleUpdateChecklistQty = (itemName: string, category: string, delta: number) => {
    const key = `${category}___${itemName}`;
    setChecklistState(prev => {
      const current = prev[key];
      if (!current) return prev;
      const newQty = Math.max(1, (current.quantity || 1) + delta);
      return {
        ...prev,
        [key]: {
          ...current,
          quantity: newQty
        }
      };
    });
  };

  // Add Custom Item in Checklist mode
  const handleAddCustomChecklistItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customItemModal.itemName.trim()) return;
    const name = customItemModal.itemName.trim();
    const category = customItemModal.roomCategory;
    const key = `${category}___${name}`;
    setChecklistState(prev => ({
      ...prev,
      [key]: {
        included: true,
        quantity: customItemModal.quantity || 1,
        category: category
      }
    }));
    setCustomItemModal({ isOpen: false, roomCategory: 'ห้องโถง / Living Room', itemName: '', quantity: 1 });
  };

  // Save Single Plot Checklist Mode to DB
  const handleSaveChecklistToDb = async () => {
    if (!currentPlot?.id) return;
    setIsSubmitting(true);

    try {
      const nowIso = new Date().toISOString();
      const itemsToUpdate: any[] = [];
      const itemsToInsert: any[] = [];

      Object.entries(checklistState)
        .filter(([_, val]) => val.included)
        .forEach(([key, val]) => {
          const itemName = key.includes('___') ? key.split('___')[1] : key;
          const category = key.includes('___') ? key.split('___')[0] : val.category;
          const existing = promotions.find(p => {
            if (!p.id || String(p.id).startsWith('temp-') || isCashDiscountPromo(p)) return false;
            const norm = normalizePromoToCanonical(p.category, p.item_name);
            return (norm.item_name === itemName && norm.category === category) || (p.item_name === itemName && p.category === category);
          });
          const basePayload = {
            plot_id: currentPlot.id,
            category: category,
            item_name: itemName,
            quantity: val.quantity || 1,
            status: existing ? existing.status : 'pending',
            delivery_date: existing ? existing.delivery_date : null,
            remarks: existing ? existing.remarks : val.remarks || null,
            updated_at: nowIso
          };

          if (existing?.id) {
            itemsToUpdate.push({
              id: existing.id,
              ...basePayload
            });
          } else {
            itemsToInsert.push(basePayload);
          }
        });

      const unselectedItemIds = promotions
        .filter(p => {
          if (!p.id || String(p.id).startsWith('temp-')) return false;
          if (isPartialPromoDiscountRow(p)) return false;
          if (isCashDiscountPromo(p)) return true;
          const norm = normalizePromoToCanonical(p.category, p.item_name);
          const normKey = `${norm.category}___${norm.item_name}`;
          const rawKey = `${p.category}___${p.item_name}`;
          return !checklistState[normKey]?.included && !checklistState[rawKey]?.included;
        })
        .map(p => p.id);

      // Reconcile Secondary & Special discount rows ONLY when user interacted with 3-column promo choices
      if (singlePromoChoicesTouchedRef.current) {
        const secondaryAndSpecial = [
          ...activePlotProjectPromos.secondary,
          ...activePlotProjectPromos.special,
        ];
        secondaryAndSpecial.forEach((promo) => {
          const choice = singlePromoChoices[promo.id] || 'none';
          const expectedDiscountName =
            promo.reward_mode === 'discount_only'
              ? promo.name
              : `ส่วนลดไม่รับ ${promo.name}`;
          const existingDiscountRow = promotions.find((p) => {
            if (!isPartialPromoDiscountRow(p)) return false;
            const pName = String(p.item_name || '').trim();
            const pSet = String(p.promotion_set_name || '').trim();
            return (
              pSet === promo.name ||
              pName === promo.name ||
              pName === expectedDiscountName ||
              (promo.tier === 'secondary' && (pName.includes('ไม่เอาเฟอร์') || pName.includes('ชุดเฟอร์นิเจอร์')))
            );
          });

          if (choice === 'discount' && promo.discount_amount > 0) {
            if (!existingDiscountRow) {
              const condText = promo.condition_label || formatConditionLabel(promo.condition_config);
              const timingText = promo.discount_timing === 'booking' ? 'ลดทันทีวันจอง' : 'เงื่อนไขวันโอน';
              itemsToInsert.push({
                plot_id: currentPlot.id,
                category: 'ส่วนลดโปรโมชั่น',
                item_name: expectedDiscountName,
                quantity: 1,
                status: promo.discount_timing === 'booking' ? 'installed' : 'pending',
                delivery_date: promo.discount_timing === 'booking' ? nowIso : null,
                remarks: `${condText ? `${condText} | ` : ''}${timingText} ฿${promo.discount_amount.toLocaleString('th-TH')} บาท`,
                updated_at: nowIso,
              });
            }
          } else if (existingDiscountRow?.id && !String(existingDiscountRow.id).startsWith('temp-')) {
            if (!unselectedItemIds.includes(existingDiscountRow.id)) {
              unselectedItemIds.push(existingDiscountRow.id);
            }
          }
        });
      }

      if (unselectedItemIds.length > 0) {
        const { error: delErr } = await supabase.from('plot_promotions').delete().in('id', unselectedItemIds);
        if (delErr) throw delErr;
      }

      if (itemsToUpdate.length > 0) {
        const { error: updErr } = await supabase.from('plot_promotions').upsert(itemsToUpdate);
        if (updErr) throw updErr;
      }

      if (itemsToInsert.length > 0) {
        const { error: insErr } = await supabase.from('plot_promotions').insert(itemsToInsert);
        if (insErr) throw insErr;
      }

      singlePromoChoicesTouchedRef.current = false;
      await fetchAllProjectPromotions();
      setSingleActiveStep('tracker');
      showAlert('บันทึกสำเร็จ', `บันทึกรายการของแถมและโปรโมชั่นของแปลง ${currentPlot.id} เรียบร้อยแล้วครับ!`, 'success');
    } catch (e: any) {
      console.error('Save checklist error:', e);
      showAlert('เกิดข้อผิดพลาด', e?.message || `ไม่สามารถบันทึกรายการของแถมแปลง ${currentPlot.id} ได้`, 'danger');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 💵 Save / Update Cash Discount for Single Plot View (Always editable anytime)
  const handleSaveCashDiscount = async () => {
    if (!currentPlot?.id) return;
    setIsSubmitting(true);

    try {
      const cleanNum = Number(String(cashDiscountInput).replace(/[^0-9.-]+/g, '')) || 0;

      // 1. Delete all existing items for this plot
      const { error: delError } = await supabase
        .from('plot_promotions')
        .delete()
        .eq('plot_id', currentPlot.id);
      if (delError) console.warn('Cash discount delete old notice:', delError.message);

      // 2. Insert cash discount record
      const payload = {
        plot_id: currentPlot.id,
        category: 'เปลี่ยนเป็นเงินสด',
        item_name: 'ไม่รับของแถม เปลี่ยนเป็นส่วนลดเงินสด',
        quantity: 1,
        status: 'installed',
        remarks: String(cleanNum),
        updated_at: new Date().toISOString()
      };

      const { data, error: insError } = await supabase
        .from('plot_promotions')
        .insert([payload])
        .select();

      if (insError) console.warn('Cash discount insert notice:', insError.message);

      const savedItem = data && data.length > 0 ? data[0] : { ...payload, id: 'cash-' + Date.now() };
      setPromotions([savedItem]);
      setAllProjectPromotions(prev => ({
        ...prev,
        [currentPlot.id]: [savedItem]
      }));
      setIsEditingCash(false);
      await fetchAllProjectPromotions();
      showAlert('บันทึกสำเร็จ', `แปลง ${currentPlot.id} บันทึกการเปลี่ยนเป็นส่วนลดเงินสด ฿${cleanNum.toLocaleString('th-TH')} บาท เรียบร้อยแล้ว`, 'success');
    } catch (e: any) {
      console.error('Save cash discount error:', e);
      showAlert('เกิดข้อผิดพลาด', e.message || 'ไม่สามารถบันทึกข้อมูลได้', 'danger');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 🎁 Switch from Cash Discount back to Freebies Checklist
  const handleSwitchToFreebies = () => {
    showConfirm(
      'สลับเป็นรับของแถม',
      `คุณต้องการเปลี่ยนแปลง ${currentPlot?.id} จาก "ส่วนลดเงินสด" กลับมาเป็น "รับของแถมตามรายการ" ใช่หรือไม่?`,
      async () => {
        if (!currentPlot?.id) return;
        setIsSubmitting(true);
        try {
          await supabase.from('plot_promotions').delete().eq('plot_id', currentPlot.id);
          setPromotions([]);
          setAllProjectPromotions(prev => ({
            ...prev,
            [currentPlot.id]: []
          }));
          setIsEditingCash(false);
          setSingleActiveStep('checklist');
          await fetchAllProjectPromotions();
          showAlert('สลับโหมดสำเร็จ', `แปลง ${currentPlot.id} พร้อมให้เลือกรายการของแถมแล้วครับ`, 'success');
        } catch (err: any) {
          console.error('Switch mode error:', err);
        } finally {
          setIsSubmitting(false);
        }
      },
      'info',
      'ยืนยันสลับโหมด'
    );
  };

  const openAddModal = (preset?: any) => {
    setEditingItem(null);
    setFormCategory(preset?.category || 'เครื่องใช้ไฟฟ้า');
    setFormItemName(preset?.item_name || '');
    setFormQuantity(preset?.quantity || 1);
    setFormStatus('pending');
    setFormDeliveryDate('');
    setFormRemarks('');
    setIsModalOpen(true);
  };

  const openEditModal = (item: any) => {
    setEditingItem(item);
    setFormCategory(item.category || 'เครื่องใช้ไฟฟ้า');
    setFormItemName(item.item_name || '');
    setFormQuantity(item.quantity || 1);
    setFormStatus(item.status || 'pending');
    setFormDeliveryDate(item.delivery_date ? item.delivery_date.split('T')[0] : '');
    setFormRemarks(item.remarks || '');
    setIsModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPlot?.id) {
      showAlert('ยังไม่ได้เลือกแปลงบ้าน', 'กรุณาเลือกแปลงบ้านที่ต้องการบันทึกก่อนครับ', 'warning');
      return;
    }
    if (!formItemName.trim()) {
      showAlert('กรอกข้อมูลไม่ครบ', 'กรุณากรอกชื่อรายการของแถมด้วยครับ', 'warning');
      return;
    }

    setIsSubmitting(true);
    const payload = {
      plot_id: currentPlot.id,
      category: formCategory,
      item_name: formItemName.trim(),
      quantity: Number(formQuantity) || 1,
      status: formStatus,
      delivery_date: formDeliveryDate ? new Date(formDeliveryDate).toISOString() : null,
      remarks: formRemarks.trim() || null,
      updated_at: new Date().toISOString()
    };

    try {
      if (editingItem) {
        const { error } = await supabase
          .from('plot_promotions')
          .update(payload)
          .eq('id', editingItem.id);

        if (error) throw error;
        setPromotions(prev => prev.map(p => p.id === editingItem.id ? { ...p, ...payload } : p));
      } else {
        const { data, error } = await supabase
          .from('plot_promotions')
          .insert([payload])
          .select();

        if (error) throw error;
        if (data && data.length > 0) {
          setPromotions(prev => [...prev, data[0]]);
        } else {
          setPromotions(prev => [...prev, { ...payload, id: 'temp-' + Date.now() }]);
        }
      }

      setIsModalOpen(false);
      await fetchAllProjectPromotions();
      showAlert('บันทึกสำเร็จ', `บันทึกรายการของแถมของแปลง ${currentPlot.id} เรียบร้อยแล้วครับ`, 'success');
    } catch (e: any) {
      console.warn('Fallback local update notice:', e.message);
      setIsModalOpen(false);
      showAlert('บันทึกสำเร็จ', `บันทึกรายการของแถมของแปลง ${currentPlot.id} เรียบร้อยแล้วครับ`, 'success');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateStatus = async (item: any, newStatus: 'pending' | 'delivered' | 'installed') => {
    setIsSubmitting(true);
    const deliveryDate = newStatus !== 'pending' ? new Date().toISOString() : item.delivery_date;

    try {
      setPromotions(prev => prev.map(p => p.id === item.id ? { ...p, status: newStatus, delivery_date: deliveryDate } : p));
      
      const { error } = await supabase
        .from('plot_promotions')
        .update({
          status: newStatus,
          delivery_date: deliveryDate,
          updated_at: new Date().toISOString()
        })
        .eq('id', item.id);

      if (error) console.warn('Status update notice:', error.message);
      await fetchAllProjectPromotions();
    } catch (e: any) {
      console.error('Status update error:', e);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteItem = (item: any) => {
    showConfirm(
      'ยืนยันการลบรายการ',
      `คุณต้องการลบรายการของแถม "${item.item_name}" ใช่หรือไม่?`,
      async () => {
        setIsSubmitting(true);
        try {
          setPromotions(prev => prev.filter(p => p.id !== item.id));
          const { error } = await supabase.from('plot_promotions').delete().eq('id', item.id);
          if (error) console.warn('Delete notice:', error.message);
          await fetchAllProjectPromotions();
          showAlert('ลบเรียบร้อย', 'ลบรายการของแถมเรียบร้อยแล้วครับ', 'success');
        } catch (e: any) {
          console.error('Delete error:', e);
        } finally {
          setIsSubmitting(false);
        }
      },
      'danger',
      'ลบรายการ'
    );
  };

  // Smart Plot Counts & Filtered Matrix Plots
  const plotsWithPromosCount = useMemo(
    () => availablePlots.filter((p: any) => (allProjectPromotions[p.id] || []).length > 0).length,
    [availablePlots, allProjectPromotions]
  );

  const bookedMissingPromosCount = useMemo(
    () =>
      availablePlots.filter(
        (p: any) => isPlotBookedOrAssigned(p) && (allProjectPromotions[p.id] || []).length === 0
      ).length,
    [availablePlots, allProjectPromotions]
  );

  const filteredMatrixPlots = useMemo(() => {
    return availablePlots.filter((p: any) => {
      const hasPromos = (allProjectPromotions[p.id] || []).length > 0;
      if (matrixPlotFilter === 'with_promos' && !hasPromos) return false;
      if (matrixPlotFilter === 'booked_missing' && !(isPlotBookedOrAssigned(p) && !hasPromos)) {
        return false;
      }
      if (plotFilterQuery.trim()) {
        const q = plotFilterQuery.toLowerCase();
        return (
          String(p.id || '').toLowerCase().includes(q) ||
          String(p.plot_name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [availablePlots, allProjectPromotions, matrixPlotFilter, plotFilterQuery]);

  // Visible Matrix Columns (hide unused columns by default for a compact, readable table)
  const { roomGroups: visibleMatrixRoomGroups, flatItems: visibleMatrixItems } = useMemo(() => {
    if (!hideEmptyMatrixColumns) {
      return { roomGroups: activeRoomGroups, flatItems: activeMasterItems };
    }
    return filterNonEmptyMatrixColumns({
      roomGroups: activeRoomGroups,
      plotIds: availablePlots.map((p: any) => p.id),
      allProjectPlotPromotions: allProjectPromotions,
      normalizeFn: normalizePromoToCanonical,
    });
  }, [hideEmptyMatrixColumns, activeRoomGroups, activeMasterItems, availablePlots, allProjectPromotions]);

  useEffect(() => {
    const detected = detectFloorCountFromPlot(currentPlot);
    setApplyFloorCount(detected.floorCount);
  }, [currentPlot?.id]);

  // Sync 3-column Secondary & Special choices from the plot's saved rows
  useEffect(() => {
    if (!currentPlot?.id) return;
    if (singlePromoChoicesTouchedRef.current) return;
    const inferred = inferPlotPromoChoicesFromRows({
      secondaryPromos: activePlotProjectPromos.secondary,
      specialPromos: activePlotProjectPromos.special,
      existingRows: promotions,
      normalizeFn: normalizePromoToCanonical,
    });
    setSinglePromoChoices(inferred);
  }, [currentPlot?.id, promotions, activePlotProjectPromos]);

  // 1-Click: Fill all Main Promotion freebies into Checklist (without erasing Secondary/Special choices!)
  const handleApplyMainPromosToChecklist = () => {
    if (activePlotProjectPromos.main.length === 0) {
      showAlert(
        'ยังไม่มีโปรโมชั่นหลัก',
        `โครงการ ${selectedProjectName} ยังไม่ได้ตั้งค่าโปรโมชั่นหลัก กรุณาไปตั้งค่าในแท็บ "เซ็ตโปรโมชั่น" ก่อนครับ`,
        'warning'
      );
      return;
    }

    setChecklistState((prev) => {
      const next = { ...prev };
      activePlotProjectPromos.main.forEach((promo) => {
        (promo.items || []).forEach((it) => {
          const norm = normalizePromoToCanonical(it.room_name, it.item_name);
          const key = `${norm.category}___${norm.item_name}`;
          next[key] = {
            included: true,
            quantity: it.quantity || 1,
            category: norm.category,
            remarks: `โปร: ${promo.name}`,
          };
        });
      });
      return next;
    });

    showAlert(
      'เติมโปรโมชั่นหลักแล้ว',
      `เติมรายการของแถมมาตรฐานของ ${selectedProjectName} ลงเช็คลิสต์เรียบร้อย (สามารถปรับโปรรอง/โปรพิเศษเพิ่มแล้วกดบันทึกได้เลยครับ)`,
      'success'
    );
  };

  // Interactive per-promotion toggle for Secondary & Special columns in Single Plot View
  const handleChangeSinglePromoChoice = (
    promo: ProjectPromotion,
    nextChoice: PromotionBookingChoice
  ) => {
    singlePromoChoicesTouchedRef.current = true;
    setSinglePromoChoices((prev) => ({ ...prev, [promo.id]: nextChoice }));

    if (promo.items && promo.items.length > 0) {
      const condText = promo.condition_label || formatConditionLabel(promo.condition_config);
      setChecklistState((prev) => {
        const next = { ...prev };
        promo.items.forEach((it) => {
          const norm = normalizePromoToCanonical(it.room_name, it.item_name);
          const key = `${norm.category}___${norm.item_name}`;
          if (nextChoice === 'items') {
            next[key] = {
              included: true,
              quantity: it.quantity || 1,
              category: norm.category,
              remarks: condText
                ? `โปร: ${promo.name} | เงื่อนไข: ${condText}`
                : `โปร: ${promo.name}`,
            };
          } else {
            next[key] = {
              ...(next[key] || { quantity: it.quantity || 1, category: norm.category }),
              included: false,
            };
          }
        });
        return next;
      });
    }
  };

  // 1-Click Legacy Migration: Convert old "เปลี่ยนเป็นเงินสดทั้งหลัง" plot -> Main Freebies + Secondary No-Furniture Discount
  const handleConvertLegacyCashTo3Column = (targetPlotId?: string) => {
    if (targetPlotId && targetPlotId !== selectedPlotId) {
      setSelectedPlotId(targetPlotId);
    }
    const targetPlot = targetPlotId ? plots.find((p: any) => p.id === targetPlotId) || currentPlot : currentPlot;
    const detected = detectFloorCountFromPlot(targetPlot);
    setApplyFloorCount(detected.floorCount);
    const activeForPlot = getActivePromotionsForBooking(
      projectPromotions,
      selectedProjectName,
      detected.floorCount
    );

    const nextChecklist: Record<string, { included: boolean; quantity: number; category: string; remarks?: string }> = {};
    activeRoomGroups.forEach((group) => {
      group.items.forEach((item) => {
        nextChecklist[`${group.room}___${item.item_name}`] = {
          included: false,
          quantity: item.quantity,
          category: group.room,
        };
      });
    });

    activeForPlot.main.forEach((promo) => {
      (promo.items || []).forEach((it) => {
        const norm = normalizePromoToCanonical(it.room_name, it.item_name);
        const key = `${norm.category}___${norm.item_name}`;
        nextChecklist[key] = {
          included: true,
          quantity: it.quantity || 1,
          category: norm.category,
          remarks: `โปร: ${promo.name}`,
        };
      });
    });

    const nextChoices: Record<string, PromotionBookingChoice> = {};
    activeForPlot.secondary.forEach((promo) => {
      nextChoices[promo.id] = promo.reward_mode === 'items_only' ? 'none' : 'discount';
    });
    activeForPlot.special.forEach((promo) => {
      nextChoices[promo.id] = 'none';
    });

    singlePromoChoicesTouchedRef.current = true;
    setChecklistState(nextChecklist);
    setSinglePromoChoices(nextChoices);
    setIsEditingCash(false);
    setViewMode('single');
    setSingleActiveStep('checklist');
    showAlert(
      'เตรียมแปลงข้อมูลเป็นระบบ 3 คอลัมน์แล้ว',
      'เติมของแถมโปรโมชั่นหลัก และตั้งค่าโปรโมชั่นรองเป็น "ไม่รับ — แลกส่วนลด" ให้เรียบร้อยแล้ว สามารถเลือกโปรพิเศษเพิ่มแล้วกด "บันทึกรายการของแถมแปลงนี้" ได้เลยครับ',
      'info'
    );
  };

  // Single plot partitioned summary (regular freebies vs booking/secondary discounts vs transfer-conditioned promos)
  const currentPlotSummary = useMemo(
    () => summarizePlotPromosForMatrix(promotions, { bookingDate: currentPlot?.created_at || null }),
    [promotions, currentPlot?.created_at]
  );

  const freebiePromotions = promotions.filter(
    (p) => !isCashDiscountPromo(p) && !isPartialPromoDiscountRow(p) && !isForfeitedPromoRow(p)
  );
  const regularPhysicalPromotions = currentPlotSummary.regularFreebies;
  const bookingDiscountPromotions = currentPlotSummary.bookingDayDiscounts;
  const transferConditionedPromotions = currentPlotSummary.transferConditioned;
  const currentPlotCashPromo = promotions.find(isCashDiscountPromo);
  const isCurrentPlotCash = !!currentPlotCashPromo;
  const currentPlotCashAmount = currentPlotCashPromo ? getCashDiscountAmount(currentPlotCashPromo) : 0;

  // Single plot progress stats (based on physical deliverables, excluding discounts & forfeited rows)
  const totalCount = currentPlotSummary.totalPhysicalCount;
  const installedCount = currentPlotSummary.installedCount;
  const deliveredCount = currentPlotSummary.deliveredCount;
  const pendingCount = currentPlotSummary.pendingCount;
  const progressPercent = currentPlotSummary.progressPercent;

  // Single plot grouped regular physical items by Room Category for Tracker view
  const filteredRegularFreebies = regularPhysicalPromotions.filter((p) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (p.item_name || '').toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q);
  });

  const promotionsByRoom = activeRoomGroups
    .map((group) => ({
      ...group,
      items: filteredRegularFreebies.filter((p) => {
        const norm = normalizePromoToCanonical(p.category, p.item_name);
        return (
          norm.category === group.room &&
          (selectedRoomFilter === 'ทั้งหมด' ||
            norm.category === selectedRoomFilter ||
            p.category === selectedRoomFilter)
        );
      }),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="bg-[#f5f5f7] w-full border-t border-black/5 flex flex-col min-h-[600px] p-3 sm:p-6 space-y-4">
      
      {/* 🏡 Header & Dual Selector: 1. เลือกโครงการ -> 2. เลือกรหัสแปลง */}
      <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 shadow-xl relative overflow-hidden flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#d4af37]/20 border border-[#d4af37]/40 flex items-center justify-center text-[#d4af37] shrink-0">
            <Gift size={24} />
          </div>
          <div>
            <span className="text-[10px] font-black tracking-widest text-[#d4af37] uppercase block">Sales & CRM Module</span>
            <h2 className="text-xl sm:text-2xl font-black text-white leading-tight">
              จัดการของแถมโครงการ (Promotions)
            </h2>
            <p className="text-xs text-slate-400 font-bold mt-0.5">
              ระบบเช็กและติดตามการส่งมอบของแถมของทุกแปลงทั้งโครงการ
            </p>
          </div>
        </div>

        {/* 🎯 Controls: View Switcher + Project/Plot Selectors */}
        <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
          
          {/* Main View Mode Switcher: Matrix vs Single Plot */}
          <div className="bg-slate-800 p-1.5 rounded-2xl flex items-center gap-1 border border-slate-700/80">
            <button
              onClick={() => setViewMode('matrix')}
              className={`px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-2 transition-all cursor-pointer ${
                viewMode === 'matrix'
                  ? 'bg-[#d4af37] text-white shadow-md'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
            >
              <Table size={16} />
              <span>📊 ภาพรวมทุกแปลงทั้งโครงการ</span>
            </button>

            <button
              onClick={() => setViewMode('single')}
              className={`px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-2 transition-all cursor-pointer ${
                viewMode === 'single'
                  ? 'bg-[#d4af37] text-white shadow-md'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
            >
              <Home size={16} />
              <span>🏡 รายหลัง</span>
            </button>

            <button
              onClick={() => setViewMode('sets')}
              className={`px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-2 transition-all cursor-pointer ${
                viewMode === 'sets'
                  ? 'bg-[#d4af37] text-white shadow-md'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
            >
              <Layers size={16} />
              <span>🏷️ เซ็ตโปรโมชั่น</span>
            </button>
          </div>

          {/* Project Selector Dropdown */}
          {viewMode !== 'sets' && (
          <div className="flex items-center gap-2 bg-slate-800 border border-slate-700/80 p-2 rounded-2xl">
            <Building2 size={16} className="text-[#d4af37] shrink-0" />
            <select
              value={selectedProjectName}
              onChange={(e) => handleProjectChange(e.target.value)}
              className="bg-slate-900 border border-slate-600 text-white font-black text-xs rounded-xl px-3 py-1.5 outline-none focus:ring-2 focus:ring-[#d4af37] cursor-pointer"
            >
              {projectList.map((projName: string) => (
                <option key={projName} value={projName}>{projName}</option>
              ))}
            </select>
          </div>
          )}

          {/* Single Plot Selector Dropdown (Only when in Single Plot View) */}
          {viewMode === 'single' && (
            <div className="flex items-center gap-2 bg-slate-800 border border-slate-700/80 p-2 rounded-2xl">
              <Home size={16} className="text-[#d4af37] shrink-0" />
              <select
                value={selectedPlotId}
                onChange={(e) => setSelectedPlotId(e.target.value)}
                className="bg-slate-900 border border-slate-600 text-white font-black text-xs rounded-xl px-3 py-1.5 outline-none focus:ring-2 focus:ring-[#d4af37] cursor-pointer"
              >
                {availablePlots.map((p: any) => (
                  <option key={p.id} value={p.id}>แปลง {p.id}</option>
                ))}
              </select>
            </div>
          )}

        </div>
      </div>

      {/* ========================================================================= */}
      {/* 🏷️ MODE 3: PROMOTION SETS MANAGER (การ์ดโครงการบ้านว่าง -> บอร์ด 3 คอลัมน์) */}
      {/* ========================================================================= */}
      {viewMode === 'sets' && (
        <PromotionSetManager
          promotions={projectPromotions}
          plots={plots}
          projects={projects}
          needsMigration={promosNeedsMigration}
          canEdit={!currentUserRole || ['admin', 'sales', 'owner'].includes(String(currentUserRole).toLowerCase())}
          currentUserLabel={currentUserRole || 'Admin'}
          onPromotionsChanged={refreshProjectPromotions}
          onNotify={showAlert}
        />
      )}

      {/* ========================================================================= */}
      {/* 📊 MODE 1: MASTER MATRIX VIEW (ตารางสรุปภาพรวมทุกแปลงในโครงการ พร้อมปุ่มยืนยันตกลง & กากบาทเอาออก) */}
      {/* ========================================================================= */}
      {viewMode === 'matrix' && (
        <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-slate-200 space-y-4 animate-fade-in">
          
          {/* Top Bar: Title, Search & Quick Controls */}
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                <Table className="text-[#d4af37]" size={22} />
                ตารางภาพรวมของแถมทุกแปลง: {selectedProjectName || 'ทุกโครงการ'} ({filteredMatrixPlots.length}/{availablePlots.length} แปลง)
              </h3>
              <p className="text-xs text-slate-500 font-bold mt-0.5">
                {matrixEditMode ? (
                  <>
                    <span className="text-amber-700 font-black">🔓 โหมดแก้ไขตารางเปิดอยู่:</span>{' '}
                    กด <strong className="text-slate-700">[ + ] เพิ่ม</strong> หรือ{' '}
                    <strong className="text-rose-600">✖ เอาออก</strong> ได้โดยตรงจากตาราง
                  </>
                ) : (
                  <>
                    คลิกที่ช่องที่มีของแถมเพื่อ <strong className="text-slate-700">อัปเดตสถานะส่งมอบ</strong>{' '}
                    • คลิกที่รหัสแปลงเพื่อ <strong className="text-slate-700">จัดการของแถมประจำแปลง</strong>{' '}
                    (ช่องที่ไม่ได้เลือกถูกล็อกไว้กันกดพลาด)
                  </>
                )}
              </p>
            </div>

            {/* Filter Plot + Column Toggle + Edit Unlock */}
            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              <div className="relative flex-1 sm:w-52">
                <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="ค้นหารหัสแปลง (เช่น AL6-05)..."
                  value={plotFilterQuery}
                  onChange={(e) => setPlotFilterQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 border border-slate-200 rounded-xl bg-slate-50 text-xs font-bold outline-none focus:ring-2 focus:ring-[#d4af37]"
                />
              </div>

              <button
                type="button"
                onClick={() => setHideEmptyMatrixColumns((prev) => !prev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black border flex items-center gap-1.5 cursor-pointer transition-all ${
                  hideEmptyMatrixColumns
                    ? 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
                title="ซ่อนคอลัมน์ของแถมที่ยังไม่มีแปลงไหนเลือกในโครงการนี้"
              >
                {hideEmptyMatrixColumns ? <EyeOff size={14} /> : <Eye size={14} />}
                <span>
                  {hideEmptyMatrixColumns
                    ? `ซ่อนคอลัมน์ว่าง (${visibleMatrixItems.length}/${activeMasterItems.length})`
                    : `แสดงทุกคอลัมน์ (${activeMasterItems.length})`}
                </span>
              </button>

              {(!currentUserRole || ['admin', 'sales', 'owner'].includes(String(currentUserRole).toLowerCase())) && (
                <button
                  type="button"
                  onClick={() => setMatrixEditMode((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black border flex items-center gap-1.5 cursor-pointer transition-all ${
                    matrixEditMode
                      ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                  title="เปิด/ปิดการเพิ่มหรือลบของแถมโดยตรงในตารางรวม"
                >
                  {matrixEditMode ? <Unlock size={14} /> : <Lock size={14} />}
                  <span>{matrixEditMode ? 'กำลังแก้ไขตาราง' : 'ปลดล็อกแก้ไขตาราง'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Filter Pills: เฉพาะแปลงที่มีรายการ (ค่าเริ่มต้น) / จองแล้วแต่ยังไม่ใส่ของแถม / แสดงทั้งหมด */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-2xl border border-slate-200">
              <button
                type="button"
                onClick={() => setMatrixPlotFilter('with_promos')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  matrixPlotFilter === 'with_promos'
                    ? 'bg-slate-900 text-[#d4af37] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🎁 เฉพาะแปลงที่มีรายการ ({plotsWithPromosCount})
              </button>
              <button
                type="button"
                onClick={() => setMatrixPlotFilter('booked_missing')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  matrixPlotFilter === 'booked_missing'
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ⚠️ จองแล้วแต่ยังไม่ใส่ของแถม ({bookedMissingPromosCount})
              </button>
              <button
                type="button"
                onClick={() => setMatrixPlotFilter('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  matrixPlotFilter === 'all'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🏘️ แสดงทั้งหมด ({availablePlots.length} แปลง)
              </button>
            </div>
          </div>

          {/* Legend Badges */}
          <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-bold bg-slate-50 p-3 rounded-2xl border border-slate-200 text-slate-600">
            <span className="text-slate-400 font-black">คำอธิบาย:</span>
            <span className="flex items-center gap-1 text-slate-400 bg-white px-2 py-0.5 rounded border border-slate-200">— ไม่ได้รับชิ้นนี้</span>
            <span className="flex items-center gap-1 text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-300">แลกส่วนลด (ไม่รับโปรรอง)</span>
            <span className="flex items-center gap-1 text-rose-700 bg-rose-100 px-2 py-0.5 rounded border border-rose-300">🔴 ยังไม่มา (Pending)</span>
            <span className="flex items-center gap-1 text-amber-800 bg-amber-100 px-2 py-0.5 rounded border border-amber-300">🟡 ของมาส่งแล้ว (Delivered)</span>
            <span className="flex items-center gap-1 text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded border border-emerald-300">🟢 ติดตั้งเรียบร้อย (Installed)</span>
            <span className="flex items-center gap-1 text-indigo-800 bg-indigo-100 px-2 py-0.5 rounded border border-indigo-300">⏳ รอเงื่อนไขวันโอน</span>
            <span className="flex items-center gap-1 text-slate-500 bg-slate-200 px-2 py-0.5 rounded border border-slate-300 line-through">❌ ตัดสิทธิ์</span>
          </div>

          {/* Master Sticky Matrix Table with Dynamic Project Columns & Strong Room Dividers */}
          {isLoading ? (
            <div className="p-12 text-center text-slate-400">
              <Loader2 size={32} className="animate-spin mx-auto mb-2 text-[#d4af37]" />
              <p className="font-bold text-xs">กำลังโหลดตารางของแถมทั้งโครงการ...</p>
            </div>
          ) : (
            <div className="overflow-auto custom-scrollbar border-2 border-slate-300 rounded-2xl shadow-sm max-h-[70vh] relative bg-white">
              <table className="w-full text-left border-separate border-spacing-0 min-w-[900px]">
                
                {/* 🌟 Grouped Room Column Headers (Sticky as one unified block so Row 2 never slips under Row 1) */}
                <thead className="sticky top-0 z-30 shadow-xs">
                  {/* Row 1: Room Headers */}
                  <tr className="bg-slate-900 text-white text-xs font-black">
                    <th className="sticky left-0 z-50 bg-slate-900 p-3 min-w-[195px] border-r-4 border-b border-slate-700 whitespace-nowrap">
                      แปลงบ้าน / สรุปสถานะ
                    </th>
                    {visibleMatrixRoomGroups.map((group, gIdx) => (
                      <th 
                        key={`${group.room}-${gIdx}`} 
                        colSpan={group.items.length} 
                        className="p-3 text-center border-r-4 border-b border-slate-700 bg-slate-800 text-white uppercase tracking-wider whitespace-nowrap"
                      >
                        <span className="mr-1.5 text-base">{group.icon}</span> {group.room}
                      </th>
                    ))}
                    <th className="p-3 text-center min-w-[200px] bg-indigo-950 border-l-2 border-b border-slate-700 whitespace-nowrap">
                      ส่วนลด &amp; โปรวันโอน
                    </th>
                    <th className="p-3 text-center min-w-[140px] bg-slate-900 border-l-2 border-b border-slate-700 whitespace-nowrap">
                      ความคืบหน้ารวม
                    </th>
                  </tr>

                  {/* Row 2: Dynamic Item Names */}
                  <tr className="bg-slate-100 text-slate-800 text-[11px] font-black">
                    <th className="sticky left-0 z-50 bg-slate-100 p-2.5 border-r-4 border-b-2 border-slate-300 whitespace-nowrap">
                      รหัสแปลง / แบบบ้าน / สรุปย่อ
                    </th>
                    {visibleMatrixItems.map((item, iIdx) => (
                      <th 
                        key={`${item.room}-${item.item_name}-${iIdx}`} 
                        className={`p-2.5 text-center font-extrabold min-w-[130px] max-w-[165px] truncate border-b-2 border-b-slate-300 ${
                          item.isLastInRoom ? 'border-r-4 border-r-slate-300 bg-slate-200' : 'border-r border-r-slate-200 bg-slate-100'
                        }`} 
                        title={`${item.room}: ${item.item_name}`}
                      >
                        {item.item_name}
                      </th>
                    ))}
                    <th className="p-2.5 text-center border-l-2 border-l-slate-300 border-b-2 border-b-slate-300 bg-indigo-50 text-indigo-900 whitespace-nowrap">
                      โปรรอง / 72 ชม. / เงื่อนไขโอน
                    </th>
                    <th className="p-2.5 text-center border-l-2 border-l-slate-300 border-b-2 border-b-slate-300 bg-slate-100 whitespace-nowrap">
                      สรุป % ติดตั้ง
                    </th>
                  </tr>
                </thead>

                {/* 🌟 Table Body: All Plots Rows with Crisp Horizontal Dividers */}
                <tbody className="text-xs [&_td]:border-b-2 [&_td]:border-b-slate-200">
                  {filteredMatrixPlots.length === 0 ? (
                    <tr>
                      <td colSpan={visibleMatrixItems.length + 3} className="p-10 text-center space-y-2.5">
                        <p className="text-slate-500 font-black text-sm">
                          {matrixPlotFilter === 'with_promos'
                            ? `ยังไม่มีแปลงที่มีรายการของแถมในโครงการ ${selectedProjectName || ''}`
                            : matrixPlotFilter === 'booked_missing'
                            ? 'ยอดเยี่ยม! ไม่มีแปลงที่จองแล้วตกหล่นการใส่ของแถม'
                            : 'ไม่พบแปลงบ้านตามคำค้นหา'}
                        </p>
                        {matrixPlotFilter !== 'all' && availablePlots.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setMatrixPlotFilter('all')}
                            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-[#d4af37] font-black text-xs cursor-pointer transition-all"
                          >
                            🏘️ แสดงทั้งหมด ({availablePlots.length} แปลง)
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredMatrixPlots.map((plot: any) => {
                      const plotPromos = allProjectPromotions[plot.id] || [];
                      const plotSummary = summarizePlotPromosForMatrix(plotPromos, {
                        bookingDate: plot.created_at || null,
                      });
                      const isCashDiscount = plotSummary.isLegacyFullCash;
                      const cashAmount = plotSummary.legacyFullCashAmount;

                      if (isCashDiscount) {
                        return (
                          <tr 
                            key={plot.id} 
                            className="bg-slate-800 hover:bg-slate-750 transition-colors group border-b-2 border-slate-700 text-white"
                          >
                            {/* Sticky Plot ID Cell */}
                            <td 
                              onClick={() => { setSelectedPlotId(plot.id); setViewMode('single'); }}
                              className="sticky left-0 bg-slate-900 group-hover:bg-slate-850 p-3 font-black text-white border-r-4 border-slate-700 z-20 cursor-pointer shadow-md"
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-sm font-black text-amber-400">{plot.id}</span>
                                <span className="text-[10px] font-bold text-slate-300 bg-slate-800 px-1.5 py-0.5 rounded border border-slate-700 truncate max-w-[80px]">
                                  {plot.house_types?.type_name || plot.type || '-'}
                                </span>
                              </div>
                            </td>

                            {/* Merged Banner across all master item + discount columns */}
                            <td 
                              colSpan={visibleMatrixItems.length + 1}
                              onClick={() => { setSelectedPlotId(plot.id); setViewMode('single'); }}
                              className="p-3 text-center align-middle bg-slate-800 text-slate-100 cursor-pointer hover:bg-slate-750 transition-colors border-r-2 border-slate-700 select-none"
                            >
                              <div className="flex flex-wrap items-center justify-between px-3 sm:px-6 gap-3">
                                <div className="flex items-center gap-3">
                                  <span className="w-8 h-8 rounded-xl bg-amber-400/20 text-amber-300 border border-amber-400/30 flex items-center justify-center text-base shrink-0">
                                    💵
                                  </span>
                                  <div className="text-left">
                                    <span className="text-xs sm:text-sm font-black text-amber-300 tracking-wide block">
                                      เปลี่ยนเป็นเงินสด {cashAmount > 0 ? `฿${cashAmount.toLocaleString('th-TH')} บาท` : ''}
                                    </span>
                                    <span className="text-[11px] font-bold text-slate-400 block">
                                      (แปลงนี้ไม่รับของแถมทุกรายการ — เปลี่ยนเป็นส่วนลดเงินสด)
                                    </span>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleConvertLegacyCashTo3Column(plot.id);
                                    }}
                                    className="text-xs font-black text-slate-950 bg-amber-400 hover:bg-amber-300 px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                                  >
                                    <RefreshCw size={13} />
                                    <span>แปลงเป็น 3 คอลัมน์ (มีโปรหลัก)</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedPlotId(plot.id);
                                      setViewMode('single');
                                    }}
                                    className="text-xs font-black text-white bg-slate-700 hover:bg-slate-600 border border-slate-600 hover:border-amber-400/50 px-3.5 py-1.5 rounded-xl flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                                  >
                                    <Edit3 size={13} className="text-amber-400" />
                                    <span>แก้ไขยอดเงิน / สลับกลับมารับของแถม</span>
                                  </button>
                                </div>
                              </div>
                            </td>

                            {/* Row Total Progress Cell */}
                            <td className="p-3 text-center align-middle bg-slate-900 border-l-2 border-slate-700">
                              <div className="flex flex-col items-center gap-1">
                                <span className="text-xs font-black text-amber-400">
                                  {cashAmount > 0 ? `฿${cashAmount.toLocaleString('th-TH')}` : 'เงินสด'}
                                </span>
                                <span className="text-[10px] font-bold text-slate-300 bg-slate-800 px-2 py-0.5 rounded-full border border-slate-700">
                                  บ้านเปล่า
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      }

                      const plotInstalledCount = plotSummary.installedCount;
                      const plotTotalCount = plotSummary.totalPhysicalCount;
                      const plotPercent = plotSummary.progressPercent;
                      const plotHasSwappedFurniture = hasSecondaryFurnitureDiscount(plotSummary);
                      const waitingTransferCount = plotSummary.transferConditioned.filter(
                        (tp) => tp.eligibility !== 'approved' && tp.eligibility !== 'forfeited'
                      ).length;
                      const approvedTransferCount = plotSummary.transferConditioned.filter(
                        (tp) => tp.eligibility === 'approved'
                      ).length;

                      return (
                        <tr key={plot.id} className="hover:bg-amber-50/40 transition-colors group border-b-2 border-slate-200">
                          
                          {/* Sticky Plot ID Cell with Instant Compact Summary Badges */}
                          <td 
                            onClick={() => { setSelectedPlotId(plot.id); setViewMode('single'); }}
                            className="sticky left-0 bg-white group-hover:bg-amber-50/60 p-2.5 font-black text-slate-900 border-r-4 border-slate-300 z-20 cursor-pointer hover:text-[#d4af37] shadow-2xs"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-sm font-black text-slate-900">{plot.id}</span>
                              <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 truncate max-w-[85px]">
                                {plot.house_types?.type_name || plot.type || '-'}
                              </span>
                            </div>
                            {/* Quick at-a-glance badges so user sees progress & discounts without scrolling right */}
                            <div className="flex flex-wrap items-center gap-1 mt-1.5">
                              {plotTotalCount > 0 ? (
                                <span
                                  className={`text-[9px] font-black px-1.5 py-0.5 rounded border ${
                                    plotPercent === 100
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : plotPercent > 0
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : 'bg-rose-50 text-rose-700 border-rose-200'
                                  }`}
                                >
                                  {plotPercent}% ({plotInstalledCount}/{plotTotalCount})
                                </span>
                              ) : (
                                <span className="text-[9px] font-bold text-slate-400">ยังไม่มีรายการ</span>
                              )}
                              {plotSummary.totalDiscountAmount > 0 && (
                                <span
                                  className="text-[9px] font-black px-1.5 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200"
                                  title={`ส่วนลดรวม ฿${plotSummary.totalDiscountAmount.toLocaleString('th-TH')}`}
                                >
                                  💵 -฿{plotSummary.totalDiscountAmount.toLocaleString('th-TH')}
                                </span>
                              )}
                              {waitingTransferCount > 0 && (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200">
                                  ⏳ {waitingTransferCount} โปรโอน
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Matrix Item Cells (Read-safe by default; click only on included items unless Edit Mode unlocked) */}
                          {visibleMatrixItems.map((masterItem, iIdx) => {
                            const foundItem = plotPromos.find(p => {
                              if (isCashDiscountPromo(p) || isPartialPromoDiscountRow(p)) return false;
                              const norm = normalizePromoToCanonical(p.category, p.item_name);
                              return (
                                (norm.item_name === masterItem.item_name && norm.category === (masterItem.category || masterItem.room)) ||
                                p.item_name === masterItem.item_name ||
                                p.item_name?.trim() === masterItem.item_name?.trim()
                              );
                            });
                            const isIncluded = !!foundItem;
                            const status = foundItem?.status || 'pending';
                            const isForfeitedCell = foundItem ? isForfeitedPromoRow(foundItem) : false;
                            const isAwaitingTransferCell =
                              foundItem &&
                              !isForfeitedCell &&
                              status === 'pending' &&
                              isTransferConditionedPromoRow(foundItem) &&
                              !isApprovedTransferPromoRow(foundItem);
                            const isSwappedForDiscount =
                              !isIncluded &&
                              plotHasSwappedFurniture &&
                              isFurnitureOrCurtainMatrixItem(masterItem);
                            const isCellClickable = isIncluded ? !isForfeitedCell : matrixEditMode;

                            return (
                              <td 
                                key={`${plot.id}-${masterItem.room}-${masterItem.item_name}-${iIdx}`}
                                onClick={isCellClickable ? () => openMatrixCellModal(plot.id, masterItem) : undefined}
                                className={`p-2 text-center align-middle transition-all select-none relative group/cell ${
                                  isCellClickable ? 'cursor-pointer hover:bg-amber-100/70' : 'cursor-default'
                                } ${
                                  isSwappedForDiscount
                                    ? 'bg-slate-100/70'
                                    : masterItem.isLastInRoom
                                    ? 'bg-slate-50/30'
                                    : ''
                                } ${
                                  masterItem.isLastInRoom ? 'border-r-4 border-slate-300' : 'border-r border-slate-200'
                                }`}
                              >
                                {!isIncluded ? (
                                  isSwappedForDiscount ? (
                                    <span
                                      className="text-[10px] font-bold text-slate-500 bg-slate-200/70 border border-slate-300/80 px-2 py-0.5 rounded-md inline-block"
                                      title="แปลงนี้ไม่รับเฟอร์นิเจอร์/ผ้าม่าน (แลกเป็นส่วนลดแล้ว)"
                                    >
                                      แลกส่วนลด
                                    </span>
                                  ) : matrixEditMode ? (
                                    <span className="text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 font-bold text-[10px] py-1 px-2 rounded-lg inline-block transition-colors">
                                      [ + ] เพิ่ม
                                    </span>
                                  ) : (
                                    <span className="text-slate-300 font-bold text-xs" aria-label="ไม่ได้รับรายการนี้">
                                      —
                                    </span>
                                  )
                                ) : isForfeitedCell ? (
                                  <span className="text-[10px] font-black px-2 py-1 rounded-lg border bg-slate-200 text-slate-500 border-slate-300 line-through inline-flex items-center gap-1">
                                    ❌ ตัดสิทธิ์
                                  </span>
                                ) : isAwaitingTransferCell ? (
                                  <div className="inline-flex items-center gap-1 group/btn">
                                    <span
                                      className="text-[10px] font-black px-2 py-1 rounded-lg border bg-indigo-50 text-indigo-800 border-indigo-300 inline-flex items-center gap-1"
                                      title={foundItem.remarks || 'รอตรวจสอบเงื่อนไขวันโอน'}
                                    >
                                      ⏳ รอเงื่อนไขโอน
                                    </span>
                                    {matrixEditMode && (
                                      <button
                                        onClick={(e) => handleRemoveMatrixCellItem(plot.id, masterItem, foundItem, e)}
                                        className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-100 rounded-md transition-colors"
                                        title="เอาของแถมชิ้นนี้ออกจากแปลงนี้"
                                      >
                                        <X size={13} strokeWidth={2.5} />
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1 group/btn">
                                    <span className={`text-[10px] font-black px-2 py-1 rounded-lg border shadow-2xs inline-flex items-center gap-1 transition-all ${
                                      status === 'installed'
                                        ? 'bg-emerald-100 text-emerald-900 border-emerald-400 hover:bg-emerald-200'
                                        : status === 'delivered'
                                        ? 'bg-amber-100 text-amber-900 border-amber-400 hover:bg-amber-200'
                                        : 'bg-rose-100 text-rose-900 border-rose-400 hover:bg-rose-200'
                                    }`}>
                                      {status === 'installed' ? '🟢 ติดตั้งแล้ว' : status === 'delivered' ? '🟡 ของมาส่ง' : '🔴 ยังไม่มา'}
                                    </span>

                                    {/* ✖ Direct Remove Cross Button (Only shown when Edit Mode unlocked to prevent accidental deletes) */}
                                    {matrixEditMode && (
                                      <button
                                        onClick={(e) => handleRemoveMatrixCellItem(plot.id, masterItem, foundItem, e)}
                                        className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-100 rounded-md transition-colors"
                                        title="เอาของแถมชิ้นนี้ออกจากแปลงนี้"
                                      >
                                        <X size={13} strokeWidth={2.5} />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          })}

                          {/* 💵 Discounts & Transfer-Conditioned Summary Column */}
                          <td
                            onClick={() => { setSelectedPlotId(plot.id); setViewMode('single'); }}
                            className="p-2.5 align-middle bg-indigo-50/30 border-l-2 border-slate-300 cursor-pointer hover:bg-indigo-50/70"
                          >
                            {plotSummary.bookingDayDiscounts.length === 0 &&
                            plotSummary.transferConditioned.length === 0 ? (
                              <span className="text-[10px] font-bold text-slate-400 block text-center">-</span>
                            ) : (
                              <div className="flex flex-col gap-1 items-start">
                                {plotSummary.bookingDayDiscounts.map((disc, dIdx) => (
                                  <span
                                    key={disc.row.id || dIdx}
                                    className="text-[10px] font-black px-2 py-0.5 rounded-md bg-rose-50 text-rose-900 border border-rose-200 max-w-[190px] truncate"
                                    title={disc.row.remarks || disc.row.item_name || ''}
                                  >
                                    💵 {disc.shortLabel}
                                    {disc.amount > 0 ? ` -฿${disc.amount.toLocaleString('th-TH')}` : ''}
                                  </span>
                                ))}
                                {waitingTransferCount > 0 && (
                                  <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-900 border border-indigo-300">
                                    ⏳ โปรเงื่อนไขโอน {waitingTransferCount} รายการ
                                  </span>
                                )}
                                {approvedTransferCount > 0 && (
                                  <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300">
                                    ✅ อนุมัติโปรวันโอน {approvedTransferCount}
                                  </span>
                                )}
                                {plotSummary.forfeitedCount > 0 && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-200 text-slate-600 border border-slate-300">
                                    ❌ ตัดสิทธิ์ {plotSummary.forfeitedCount}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Row Total Progress Cell */}
                          <td className="p-3 text-center align-middle bg-slate-50/80 border-l-2 border-slate-300">
                            {plotTotalCount === 0 ? (
                              <span className="text-[10px] font-bold text-slate-400 italic">
                                {plotSummary.bookingDayDiscounts.length > 0 || plotSummary.transferConditioned.length > 0
                                  ? 'เฉพาะส่วนลด/โปรโอน'
                                  : 'ยังไม่มีรายการ'}
                              </span>
                            ) : (
                              <div className="flex flex-col items-center gap-1">
                                <span className="text-xs font-black text-slate-800">
                                  {plotPercent}% ({plotInstalledCount}/{plotTotalCount})
                                </span>
                                <div className="w-20 bg-slate-200 h-1.5 rounded-full overflow-hidden border border-slate-300">
                                  <div className="bg-emerald-500 h-full transition-all duration-300" style={{ width: `${plotPercent}%` }}></div>
                                </div>
                              </div>
                            )}
                          </td>

                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

        </div>
      )}

      {/* ========================================================================= */}
      {/* 🏡 MODE 2: SINGLE PLOT VIEW (ดูและจัดการรายละเอียดเชิงลึกแบบรายหลัง) */}
      {/* ========================================================================= */}
      {viewMode === 'single' && (
        <div className="space-y-4 animate-fade-in">
          
          {/* Single Plot Summary Card */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-slate-100 relative overflow-hidden flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div className={`absolute top-0 left-0 w-2 h-full ${isCurrentPlotCash ? 'bg-slate-800' : 'bg-[#d4af37]'}`}></div>
            <div className="pl-2">
              <div className="flex items-center gap-2 mb-1">
                {isCurrentPlotCash ? (
                  <>
                    <DollarSign size={20} className="text-emerald-600" />
                    <span className="text-xs font-black tracking-widest uppercase text-emerald-700">ไม่รับของแถม — เปลี่ยนเป็นส่วนลดเงินสด</span>
                  </>
                ) : (
                  <>
                    <Gift size={20} className="text-[#d4af37]" />
                    <span className="text-xs font-black tracking-widest uppercase text-[#d4af37]">รายการของแถมประจำแปลง</span>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  {selectedProjectName ? `${selectedProjectName} — ` : ''}แปลง {currentPlot?.id || 'ยังไม่เลือกแปลง'}
                </h3>
                {isCurrentPlotCash ? (
                  <span className="text-xs bg-slate-800 text-amber-300 font-black px-3 py-1 rounded-full border border-slate-700">
                    💵 เปลี่ยนเป็นเงินสด ฿{currentPlotCashAmount.toLocaleString('th-TH')} บาท
                  </span>
                ) : (
                  <>
                    <span className="text-xs bg-amber-100 text-amber-900 font-black px-2.5 py-0.5 rounded-full border border-amber-300">
                      🎁 รับของแถม ({totalCount} รายการ)
                    </span>
                    {currentPlotSummary.totalDiscountAmount > 0 && (
                      <span className="text-xs bg-rose-100 text-rose-900 font-black px-2.5 py-0.5 rounded-full border border-rose-300">
                        💵 ส่วนลดรวม -฿{currentPlotSummary.totalDiscountAmount.toLocaleString('th-TH')}
                      </span>
                    )}
                    {transferConditionedPromotions.length > 0 && (
                      <span className="text-xs bg-indigo-100 text-indigo-900 font-black px-2.5 py-0.5 rounded-full border border-indigo-300">
                        ⏳ โปรเงื่อนไขวันโอน ({transferConditionedPromotions.length} รายการ)
                      </span>
                    )}
                  </>
                )}
              </div>
              <p className="text-xs font-bold text-slate-500 mt-1">
                แบบบ้าน: {currentPlot?.house_types?.type_name || currentPlot?.house_type_id || '-'}
                {!isCurrentPlotCash && ` • ของแถมในแปลง: ${totalCount} รายการ (ติดตั้งแล้ว ${installedCount})`}
              </p>
            </div>

            {/* Quick Actions: Switch Mode / Edit */}
            <div className="flex flex-wrap items-center gap-2">
              {isCurrentPlotCash ? (
                <button
                  type="button"
                  onClick={handleSwitchToFreebies}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 rounded-xl font-black text-xs bg-amber-500 hover:bg-amber-600 text-white shadow-sm flex items-center gap-2 transition-all cursor-pointer"
                >
                  <Gift size={16} />
                  <span>สลับกลับมารับของแถม</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsEditingCash(prev => !prev)}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 rounded-xl font-black text-xs bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 shadow-sm flex items-center gap-2 transition-all cursor-pointer"
                >
                  <DollarSign size={16} />
                  <span>{isEditingCash ? 'ปิดแก้ไขเงินสด' : 'เปลี่ยนเป็นเงินสด'}</span>
                </button>
              )}
            </div>
          </div>

          {/* 💵 Cash Discount Management Box (Always editable anytime) */}
          {(isCurrentPlotCash || isEditingCash) && (
            <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 shadow-md border border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-amber-400/20 text-amber-300 border border-amber-400/30 flex items-center justify-center text-lg">
                    💵
                  </span>
                  <div>
                    <h4 className="font-black text-sm sm:text-base text-white">
                      ไม่รับของแถม — เปลี่ยนเป็นส่วนลดเงินสด (แปลง {currentPlot?.id})
                    </h4>
                    <p className="text-xs text-slate-400 font-bold">
                      ระบุจำนวนเงินส่วนลดที่ให้ลูกค้าแทนของแถม สามารถแก้ไขได้ตลอดเวลา
                    </p>
                  </div>
                </div>

                {!isCurrentPlotCash && isEditingCash && (
                  <button
                    type="button"
                    onClick={() => setIsEditingCash(false)}
                    className="text-xs font-bold text-slate-400 hover:text-white px-3 py-1.5 rounded-lg border border-slate-700"
                  >
                    ยกเลิก
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-start sm:items-end gap-3 pt-1">
                <div className="flex-1 w-full">
                  <label className="block text-xs font-black text-amber-300 mb-1.5">
                    จำนวนเงินส่วนลดเงินสด (บาท):
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={cashDiscountInput}
                    onChange={(e) => setCashDiscountInput(e.target.value)}
                    placeholder="เช่น 50000"
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800 font-black text-base text-white outline-none focus:ring-2 focus:ring-amber-400"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSaveCashDiscount}
                  disabled={isSubmitting}
                  className="w-full sm:w-auto px-6 py-2.5 bg-[#d4af37] hover:bg-[#b8952b] text-slate-950 font-black text-xs sm:text-sm rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  <span>{isCurrentPlotCash ? 'บันทึกการแก้ไขยอดเงิน' : 'ยืนยันเปลี่ยนเป็นเงินสด'}</span>
                </button>
              </div>

              <p className="text-[11px] font-bold text-slate-400">
                ✨ หมายเหตุ: เมื่อบันทึกแล้ว ตารางภาพรวมของแถมทุกแปลงจะแสดงแถวของแปลงนี้เป็นสีเทาเข้ม พร้อมระบุยอดเงินสด และคุณสามารถสลับกลับมารับของแถมได้ตลอดเวลา
              </p>

              {isCurrentPlotCash && (
                <div className="pt-3 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-slate-800/70 p-3.5 rounded-2xl border border-amber-400/30">
                  <div className="text-xs">
                    <span className="font-black text-amber-300 block">
                      💡 หากแปลงนี้จริงๆ แค่ &quot;ไม่เอาโปรรอง (เฟอร์+ผ้าม่าน)&quot; แต่ยังได้โปรหลัก &amp; โปรพิเศษอยู่:
                    </span>
                    <span className="text-slate-300 font-medium">
                      กดปุ่มนี้เพื่อแปลงข้อมูลเก่าให้เป็นระบบ 3 คอลัมน์ (เติมโปรหลักอัตโนมัติ + เก็บส่วนลดไม่เอาโปรรอง)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleConvertLegacyCashTo3Column(currentPlot?.id)}
                    className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-1.5 shrink-0 cursor-pointer transition-all"
                  >
                    <RefreshCw size={14} />
                    <span>แปลงเป็น 3 คอลัมน์ (เติมโปรหลัก + ไม่เอาโปรรอง)</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 📦 สรุปรายการของแถมที่หลังนี้เลือก (Selected Freebies) เมื่อไม่ได้เป็นเงินสด */}
          {!isCurrentPlotCash && (
            <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-slate-200 space-y-3">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="text-xl">🎁</span>
                  <div>
                    <h4 className="font-black text-sm sm:text-base text-slate-800">
                      รายการของแถมที่แปลง {currentPlot?.id} เลือก ({freebiePromotions.length} รายการ)
                    </h4>
                    <p className="text-xs text-slate-500 font-bold">
                      {freebiePromotions.length > 0 
                        ? 'รายการของแถมที่เลือกไว้พร้อมสถานะการส่งมอบและติดตั้ง' 
                        : 'ยังไม่มีการเลือกรายการของแถมสำหรับแปลงนี้'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSingleActiveStep('checklist')}
                    className="text-xs font-black text-[#d4af37] hover:text-[#b8952b] bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3.5 py-1.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Edit3 size={13} />
                    <span>{freebiePromotions.length > 0 ? 'แก้ไขรายการของแถม' : 'ติ๊กเลือกของแถม'}</span>
                  </button>
                </div>
              </div>

              {freebiePromotions.length === 0 ? (
                <div className="p-6 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-slate-400 font-bold text-xs">
                  แปลงนี้ยังไม่ได้เลือกของแถม (คลิกปุ่ม "ติ๊กเลือกของแถม" เพื่อเลือกรายการ)
                </div>
              ) : (
                <div className="flex flex-wrap gap-2 pt-1">
                  {freebiePromotions.map((item) => {
                    const isInstalled = item.status === 'installed';
                    const isDelivered = item.status === 'delivered';
                    return (
                      <div
                        key={item.id || item.item_name}
                        className={`px-3 py-2 rounded-xl border text-xs font-black flex items-center gap-2 transition-all shadow-2xs ${
                          isInstalled
                            ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                            : isDelivered
                            ? 'bg-amber-50 text-amber-900 border-amber-300'
                            : 'bg-white text-slate-800 border-slate-200'
                        }`}
                      >
                        <span className="text-sm">
                          {item.item_name.includes('ผ้าม่าน') ? '🪟' : item.item_name.includes('แอร์') ? '⚡' : item.item_name.includes('เตียง') ? '🛏️' : '🎁'}
                        </span>
                        <span>{item.item_name}</span>
                        {item.quantity > 1 && (
                          <span className="bg-slate-200 text-slate-700 px-1.5 py-0.2 rounded-md text-[10px]">
                            x{item.quantity}
                          </span>
                        )}
                        <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-md ${
                          isInstalled
                            ? 'bg-emerald-600 text-white'
                            : isDelivered
                            ? 'bg-amber-500 text-white'
                            : 'bg-rose-500 text-white'
                        }`}>
                          {isInstalled ? 'ติดตั้งแล้ว' : isDelivered ? 'ส่งแล้ว' : 'ยังไม่มา'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
              {bookingDiscountPromotions.length > 0 && (
                <div className="pt-3 mt-3 border-t border-slate-100 space-y-2">
                  <span className="text-xs font-black text-rose-800 flex items-center gap-1.5">
                    <Flame size={14} className="text-rose-600" /> ส่วนลดที่ได้รับ (วันจอง / แลกจากโปรรอง — {bookingDiscountPromotions.length} รายการ)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {bookingDiscountPromotions.map((disc, idx) => (
                      <div
                        key={disc.row.id || idx}
                        className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-black text-rose-900 flex items-center gap-1.5"
                      >
                        <span>💵 {disc.row.item_name}</span>
                        {disc.amount > 0 && (
                          <span className="bg-rose-600 text-white text-[10px] px-1.5 py-0.5 rounded-md">
                            -฿{disc.amount.toLocaleString('th-TH')}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {transferConditionedPromotions.length > 0 && (
                <div className="pt-3 mt-3 border-t border-slate-100 space-y-2">
                  <span className="text-xs font-black text-indigo-900 flex items-center gap-1.5">
                    <Clock size={14} className="text-indigo-600" /> โปรเงื่อนไขวันโอน ({transferConditionedPromotions.length} รายการ)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {transferConditionedPromotions.map((tp, idx) => (
                      <div
                        key={tp.row.id || idx}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-black flex items-center gap-1.5 ${
                          tp.eligibility === 'forfeited'
                            ? 'bg-slate-100 border-slate-300 text-slate-500 line-through'
                            : tp.eligibility === 'approved'
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                            : 'bg-indigo-50 border-indigo-200 text-indigo-950'
                        }`}
                      >
                        <span>{tp.isCashOrDiscount ? '💵' : '🎁'} {tp.row.item_name}</span>
                        <span className="text-[10px] font-bold opacity-80">({tp.statusBadgeText})</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 🎛️ Single Plot Step Switcher: 1. Checklist vs 2. Tracker */}
          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            <div className="bg-slate-100 p-1.5 rounded-2xl flex items-center gap-1 w-full sm:w-auto border border-slate-200">
              <button
                onClick={() => setSingleActiveStep('checklist')}
                className={`flex-1 sm:flex-initial px-4 py-2.5 rounded-xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  singleActiveStep === 'checklist'
                    ? 'bg-slate-900 text-white shadow-md'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                <ListChecks size={18} className={singleActiveStep === 'checklist' ? 'text-[#d4af37]' : ''} />
                <span>1. ติ๊กเลือกของแถม ({Object.values(checklistState).filter(v => v.included).length})</span>
              </button>

              <button
                onClick={() => setSingleActiveStep('tracker')}
                className={`flex-1 sm:flex-initial px-4 py-2.5 rounded-xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  singleActiveStep === 'tracker'
                    ? 'bg-[#d4af37] text-white shadow-md'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                <CheckCircle2 size={18} />
                <span>2. ติดตามสถานะส่งมอบ ({installedCount}/{totalCount})</span>
              </button>
            </div>
          </div>

          {/* 📋 Single Plot Step 1: Checklist */}
          {singleActiveStep === 'checklist' && (
            <div className="bg-white rounded-3xl p-5 sm:p-8 shadow-sm border border-slate-200 space-y-6">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                    <ListChecks className="text-[#d4af37]" size={22} />
                    ขั้นตอนที่ 1: เลือกของแถมที่แปลง {currentPlot?.id} ได้รับ (แยกตามห้อง)
                  </h3>
                  <p className="text-xs text-slate-500 font-bold mt-1">
                    กดติ๊กถูก <span className="text-emerald-600 font-extrabold">[✓]</span> รายการที่ลูกค้าแปลงนี้ได้รับ
                  </p>
                </div>

                <button
                  onClick={handleSaveChecklistToDb}
                  disabled={isSubmitting}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-black px-6 py-3 rounded-2xl shadow-lg transition-all active:scale-95 flex items-center gap-2 text-xs sm:text-sm cursor-pointer w-full sm:w-auto justify-center disabled:opacity-50"
                >
                  {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                  <span>บันทึกรายการของแถมแปลงนี้</span>
                </button>
              </div>

              {/* 🏷️ 3-Column Interactive Promotion Configurator for This Plot */}
              <div className="bg-gradient-to-br from-amber-50/90 via-white to-indigo-50/50 border-2 border-amber-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/70 pb-3">
                  <div className="flex items-center gap-2">
                    <Sparkles size={16} className="text-amber-600" />
                    <div>
                      <span className="text-xs sm:text-sm font-black text-slate-900 block">
                        จัดการโปรโมชั่น 3 คอลัมน์ของแปลง {currentPlot?.id} (หลัก / รอง / พิเศษ)
                      </span>
                      <span className="text-[11px] font-bold text-slate-500">
                        เลือกไม่รับโปรรอง (แลกส่วนลด) ได้อย่างอิสระโดยไม่ไปลบของแถมโปรหลักหรือโปรพิเศษ
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="inline-flex bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setApplyFloorCount(1)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer transition-all ${
                          applyFloorCount === 1
                            ? 'bg-slate-900 text-[#d4af37] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        🏠 1 ชั้น (8.3 คิว)
                      </button>
                      <button
                        type="button"
                        onClick={() => setApplyFloorCount(2)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer transition-all ${
                          applyFloorCount === 2
                            ? 'bg-slate-900 text-[#d4af37] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        🏡 2 ชั้น (13.1 คิว)
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setViewMode('sets')}
                      className="text-[11px] font-black text-amber-800 hover:text-amber-950 underline cursor-pointer"
                    >
                      ⚙️ ตั้งค่าโปรโครงการ
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  {/* Column 1: โปรโมชั่นหลัก */}
                  <div className="bg-white rounded-2xl border border-emerald-200 p-3.5 space-y-2.5 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-emerald-950">
                          🏠 1. โปรโมชั่นหลัก ({activePlotProjectPromos.main.length})
                        </span>
                      </div>
                      {activePlotProjectPromos.main.length === 0 ? (
                        <p className="text-[11px] font-bold text-slate-400">
                          ยังไม่ได้ตั้งโปรหลักสำหรับโครงการนี้
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {activePlotProjectPromos.main.map((promo) => (
                            <div
                              key={promo.id}
                              className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-[11px]"
                            >
                              <p className="font-black text-emerald-950">{promo.name}</p>
                              <p className="text-[10px] font-bold text-emerald-700">
                                ของแถมมาตรฐาน {promo.items.length} รายการ
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleApplyMainPromosToChecklist}
                      className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-2xs cursor-pointer transition-all"
                    >
                      + เติมของแถมโปรหลักทั้งหมด
                    </button>
                  </div>

                  {/* Column 2: โปรโมชั่นรอง (แลกส่วนลดได้ โดยไม่ลบโปรหลัก!) */}
                  <div className="bg-white rounded-2xl border border-amber-200 p-3.5 space-y-2.5">
                    <span className="text-xs font-black text-amber-950 block">
                      🛋️ 2. โปรโมชั่นรอง — แลกส่วนลดได้ ({activePlotProjectPromos.secondary.length})
                    </span>
                    {activePlotProjectPromos.secondary.length === 0 ? (
                      <p className="text-[11px] font-bold text-slate-400">
                        ยังไม่มีโปรโมชั่นรองสำหรับแบบบ้าน {applyFloorCount} ชั้น
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {activePlotProjectPromos.secondary.map((promo) => {
                          const choice = singlePromoChoices[promo.id] || 'none';
                          return (
                            <div
                              key={promo.id}
                              className="p-2.5 rounded-xl bg-amber-50/50 border border-amber-200 space-y-2"
                            >
                              <div>
                                <p className="text-xs font-black text-slate-900">{promo.name}</p>
                                {promo.discount_amount > 0 && (
                                  <p className="text-[10px] font-bold text-emerald-700">
                                    ไม่เอาแลกส่วนลดได้ ฿{promo.discount_amount.toLocaleString('th-TH')}
                                  </p>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {promo.reward_mode !== 'discount_only' && (
                                  <button
                                    type="button"
                                    onClick={() => handleChangeSinglePromoChoice(promo, 'items')}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-black border cursor-pointer transition-all ${
                                      choice === 'items'
                                        ? 'bg-amber-500 text-white border-amber-500'
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50'
                                    }`}
                                  >
                                    🛋️ รับของแถม
                                  </button>
                                )}
                                {promo.reward_mode !== 'items_only' && (
                                  <button
                                    type="button"
                                    onClick={() => handleChangeSinglePromoChoice(promo, 'discount')}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-black border cursor-pointer transition-all ${
                                      choice === 'discount'
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                                    }`}
                                  >
                                    💵 ไม่รับ — แลกส่วนลด ฿{promo.discount_amount.toLocaleString('th-TH')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleChangeSinglePromoChoice(promo, 'none')}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition-all ${
                                    choice === 'none'
                                      ? 'bg-slate-700 text-white border-slate-700'
                                      : 'bg-white text-slate-400 border-slate-200'
                                  }`}
                                >
                                  ไม่รับ
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Column 3: โปรพิเศษ / โปรประจำเดือน */}
                  <div className="bg-white rounded-2xl border border-rose-200 p-3.5 space-y-2.5">
                    <span className="text-xs font-black text-rose-950 block">
                      🔥 3. โปรพิเศษ / ประจำเดือน ({activePlotProjectPromos.special.length})
                    </span>
                    {activePlotProjectPromos.special.length === 0 ? (
                      <p className="text-[11px] font-bold text-slate-400">
                        ยังไม่มีโปรพิเศษสำหรับแบบบ้าน {applyFloorCount} ชั้น
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {activePlotProjectPromos.special.map((promo) => {
                          const choice = singlePromoChoices[promo.id] || 'none';
                          const condText = promo.condition_label || formatConditionLabel(promo.condition_config);
                          return (
                            <div
                              key={promo.id}
                              className="p-2.5 rounded-xl bg-rose-50/40 border border-rose-200/80 space-y-1.5"
                            >
                              <div>
                                <p className="text-xs font-black text-slate-900">{promo.name}</p>
                                {condText && (
                                  <p className="text-[10px] font-bold text-rose-700">{condText}</p>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {promo.reward_mode !== 'discount_only' && (
                                  <button
                                    type="button"
                                    onClick={() => handleChangeSinglePromoChoice(promo, 'items')}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-black border cursor-pointer transition-all ${
                                      choice === 'items'
                                        ? 'bg-orange-500 text-white border-orange-500'
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-orange-50'
                                    }`}
                                  >
                                    🎁 รับของแถม
                                  </button>
                                )}
                                {promo.reward_mode !== 'items_only' && (
                                  <button
                                    type="button"
                                    onClick={() => handleChangeSinglePromoChoice(promo, 'discount')}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-black border cursor-pointer transition-all ${
                                      choice === 'discount'
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                                    }`}
                                  >
                                    💵 {promo.reward_mode === 'discount_only' ? 'รับส่วนลด' : 'ตีเป็นเงิน'} ฿{promo.discount_amount.toLocaleString('th-TH')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleChangeSinglePromoChoice(promo, 'none')}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition-all ${
                                    choice === 'none'
                                      ? 'bg-slate-700 text-white border-slate-700'
                                      : 'bg-white text-slate-400 border-slate-200'
                                  }`}
                                >
                                  ไม่รับ
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Room Categories Checklist (Dynamic per project) */}
              <div className="space-y-6">
                {activeRoomGroups.map((group, gIdx) => {
                  const customGroupItems = Object.entries(checklistState)
                    .filter(([key, val]) => {
                      const cat = key.includes('___') ? key.split('___')[0] : val.category;
                      const name = key.includes('___') ? key.split('___')[1] : key;
                      return cat === group.room && !group.items.some(i => i.item_name === name);
                    })
                    .map(([key, val]) => ({
                      category: group.room,
                      item_name: key.includes('___') ? key.split('___')[1] : key,
                      quantity: val.quantity || 1
                    }));
                  const roomItems = [...group.items, ...customGroupItems];

                  return (
                  <div key={gIdx} className="bg-slate-50 rounded-2xl p-4 sm:p-5 border-2 border-slate-200 space-y-3">
                    <div className="flex justify-between items-center border-b-2 border-slate-200 pb-3">
                      <div className="flex items-center gap-2">
                        <span className="text-2xl">{group.icon}</span>
                        <h4 className="font-black text-base text-slate-800">{group.room}</h4>
                        <span className="text-xs font-bold text-slate-400">
                          (เลือกแล้ว {roomItems.filter(i => checklistState[`${group.room}___${i.item_name}`]?.included).length}/{roomItems.length} รายการ)
                        </span>
                      </div>

                      <button
                        onClick={() => setCustomItemModal({ isOpen: true, roomCategory: group.room, itemName: '', quantity: 1 })}
                        className="text-xs font-bold text-[#d4af37] hover:text-[#b8952b] bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-1.5 rounded-xl flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <PlusCircle size={14} /> เพิ่มของแถมในห้องนี้
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                      {roomItems.map((item, iIdx) => {
                        const key = `${group.room}___${item.item_name}`;
                        const state = checklistState[key] || { included: false, quantity: item.quantity, category: group.room };
                        const isIncluded = state.included;

                        return (
                          <div
                            key={iIdx}
                            onClick={() => handleToggleChecklistItem(item.item_name, group.room, item.quantity)}
                            className={`p-4 rounded-2xl border-2 transition-all cursor-pointer flex items-center justify-between gap-3 ${
                              isIncluded
                                ? 'bg-emerald-50/80 border-emerald-500 shadow-sm'
                                : 'bg-white border-slate-200 hover:border-slate-300 opacity-75'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                                isIncluded ? 'bg-emerald-600 text-white' : 'border-2 border-slate-300 text-transparent'
                              }`}>
                                <Check size={16} strokeWidth={3} />
                              </div>

                              <div className="min-w-0">
                                <h5 className={`font-extrabold text-xs sm:text-sm leading-snug truncate ${isIncluded ? 'text-emerald-950' : 'text-slate-700'}`}>
                                  {item.item_name}
                                </h5>
                                <span className="text-[10px] font-bold text-slate-400 block mt-0.5">
                                  {isIncluded ? '🟢 รวมในโปรโมชันแล้ว' : '⚪ ไม่ได้เลือก'}
                                </span>
                              </div>
                            </div>

                            {isIncluded && (
                              <div 
                                onClick={(e) => e.stopPropagation()} 
                                className="flex items-center gap-1 bg-white border border-emerald-300 rounded-xl p-1 shrink-0"
                              >
                                <button
                                  onClick={() => handleUpdateChecklistQty(item.item_name, group.room, -1)}
                                  className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs flex items-center justify-center cursor-pointer"
                                >
                                  -
                                </button>
                                <span className="text-xs font-black text-slate-800 px-1 min-w-[18px] text-center">
                                  {state.quantity || 1}
                                </span>
                                <button
                                  onClick={() => handleUpdateChecklistQty(item.item_name, group.room, 1)}
                                  className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs flex items-center justify-center cursor-pointer"
                                >
                                  +
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  );
                })}
              </div>

              <div className="flex justify-end pt-4 border-t border-slate-100">
                <button
                  onClick={handleSaveChecklistToDb}
                  disabled={isSubmitting}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-black px-8 py-3.5 rounded-2xl shadow-xl transition-all active:scale-95 flex items-center gap-2 text-sm cursor-pointer w-full sm:w-auto justify-center disabled:opacity-50"
                >
                  {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                  <span>บันทึกรายการของแถมแปลง {currentPlot?.id}</span>
                </button>
              </div>
            </div>
          )}

          {/* 🚚 Single Plot Step 2: Tracker */}
          {singleActiveStep === 'tracker' && (
            <div className="space-y-4">
              <div className="bg-white p-3 border border-slate-200 rounded-2xl shadow-xs flex flex-col sm:flex-row gap-3 items-center">
                <div className="relative flex-1 w-full">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Search size={16} className="text-slate-400" />
                  </div>
                  <input
                    type="text"
                    className="block w-full pl-10 pr-3 py-2 border border-slate-200 rounded-xl leading-5 bg-slate-50 placeholder-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#d4af37] focus:border-[#d4af37] text-xs sm:text-sm transition-colors"
                    placeholder="ค้นหารายการของแถม (เช่น แอร์, โซฟา, TV)..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                  <span className="text-xs font-bold text-slate-500 shrink-0">กรองตามห้อง:</span>
                  <select 
                    value={selectedRoomFilter}
                    onChange={(e) => setSelectedRoomFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-200 text-slate-700 font-bold text-xs rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-[#d4af37] cursor-pointer w-full sm:w-auto"
                  >
                    <option value="ทั้งหมด">แสดงทุกห้อง ({regularPhysicalPromotions.length})</option>
                    {activeRoomGroups.map(g => (
                      <option key={g.room} value={g.room}>{g.icon} {g.room}</option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => openAddModal()}
                    className="text-xs font-black text-white bg-slate-900 hover:bg-slate-800 px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    <PlusCircle size={14} className="text-[#d4af37]" />
                    <span>เพิ่มของแถม</span>
                  </button>
                </div>
              </div>

              {/* 💵 Tracker Section A: Booking-Day & Secondary-Swap Discounts */}
              {bookingDiscountPromotions.length > 0 && (
                <div className="bg-rose-50/60 rounded-3xl p-5 border-2 border-rose-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200/80 pb-2.5">
                    <h4 className="font-black text-sm sm:text-base text-rose-950 flex items-center gap-2">
                      <Flame size={17} className="text-rose-600" />
                      ส่วนลดที่ได้รับแล้ว (วันจอง / ไม่รับโปรรอง — {bookingDiscountPromotions.length} รายการ)
                    </h4>
                    <span className="text-xs font-black bg-rose-600 text-white px-3 py-1 rounded-full">
                      รวม -฿{bookingDiscountPromotions.reduce((s, d) => s + d.amount, 0).toLocaleString('th-TH')} บาท
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {bookingDiscountPromotions.map((disc, idx) => (
                      <div
                        key={disc.row.id || idx}
                        className="bg-white rounded-2xl p-3.5 border border-rose-200 flex items-start justify-between gap-3 shadow-2xs"
                      >
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-black text-slate-900">
                            💵 {disc.row.item_name}
                          </p>
                          {disc.row.remarks && (
                            <p className="text-[11px] font-medium text-slate-600 mt-0.5">{disc.row.remarks}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {disc.amount > 0 && (
                            <span className="text-xs font-black text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-lg">
                              -฿{disc.amount.toLocaleString('th-TH')}
                            </span>
                          )}
                          {(!currentUserRole || ['admin', 'sales', 'owner'].includes(String(currentUserRole).toLowerCase())) && disc.row.id && (
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(disc.row)}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="ลบรายการส่วนลดนี้"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ⏳ Tracker Section B: Transfer-Conditioned Promotions */}
              {transferConditionedPromotions.length > 0 && (
                <div className="bg-indigo-50/60 rounded-3xl p-5 border-2 border-indigo-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200/80 pb-2.5">
                    <h4 className="font-black text-sm sm:text-base text-indigo-950 flex items-center gap-2">
                      <Clock size={17} className="text-indigo-600" />
                      โปรโมชั่นเงื่อนไขวันโอน ({transferConditionedPromotions.length} รายการ)
                    </h4>
                    <span className="text-[11px] font-bold text-indigo-800">
                      ตรวจสิทธิ์ &amp; อนุมัติ/ตัดสิทธิ์ในหน้าบันทึกโอนกรรมสิทธิ์
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {transferConditionedPromotions.map((tp, idx) => {
                      const badgeTone =
                        tp.eligibility === 'approved'
                          ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                          : tp.eligibility === 'forfeited'
                          ? 'bg-slate-200 text-slate-600 border-slate-300 line-through'
                          : tp.eligibility === 'expired'
                          ? 'bg-rose-100 text-rose-900 border-rose-300'
                          : tp.eligibility === 'urgent'
                          ? 'bg-amber-100 text-amber-950 border-amber-300'
                          : 'bg-indigo-100 text-indigo-900 border-indigo-300';

                      return (
                        <div
                          key={tp.row.id || idx}
                          className={`bg-white rounded-2xl p-3.5 border space-y-2 shadow-2xs ${
                            tp.eligibility === 'forfeited' ? 'border-slate-200 opacity-75' : 'border-indigo-200'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-black text-slate-900">
                                {tp.isCashOrDiscount ? '💵' : '🎁'} {tp.row.item_name}
                              </p>
                              <p className="text-[11px] font-bold text-indigo-700 mt-0.5">
                                เงื่อนไข: {tp.conditionText}
                              </p>
                            </div>
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-lg border shrink-0 ${badgeTone}`}>
                              {tp.statusBadgeText}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                            {!tp.isCashOrDiscount && tp.eligibility !== 'forfeited' ? (
                              <select
                                value={tp.row.status || 'pending'}
                                onChange={(e) => handleUpdateStatus(tp.row, e.target.value as any)}
                                className="text-[11px] font-black px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer"
                              >
                                <option value="pending">🔴 ยังไม่มา / รอโอน</option>
                                <option value="delivered">🟡 ของมาส่งแล้ว</option>
                                <option value="installed">🟢 ติดตั้งเรียบร้อย</option>
                              </select>
                            ) : (
                              <span className="text-[11px] font-bold text-slate-500">
                                {tp.cashValue > 0 ? `มูลค่า ฿${tp.cashValue.toLocaleString('th-TH')} บาท` : 'เงื่อนไขวันโอน'}
                              </span>
                            )}
                            {(!currentUserRole || ['admin', 'sales', 'owner'].includes(String(currentUserRole).toLowerCase())) && tp.row.id && (
                              <button
                                type="button"
                                onClick={() => handleDeleteItem(tp.row)}
                                className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                title="ลบรายการนี้"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {promotions.length === 0 ? (
                <div className="bg-white rounded-3xl p-12 text-center text-slate-500 border border-slate-200 space-y-4">
                  <Package size={48} className="mx-auto text-slate-300" />
                  <div>
                    <h4 className="font-black text-base text-slate-800">ยังไม่ได้ระบุรายการของแถมของแปลง {currentPlot?.id}</h4>
                    <p className="text-xs text-slate-400 mt-1">กดปุ่มด้านล่างเพื่อเริ่มเลือกรายการของแถมที่แปลงนี้ได้รับ</p>
                  </div>
                  <button
                    onClick={() => setSingleActiveStep('checklist')}
                    className="bg-slate-900 hover:bg-slate-800 text-white font-black px-6 py-3 rounded-2xl shadow-lg transition-all active:scale-95 flex items-center gap-2 text-xs sm:text-sm mx-auto cursor-pointer"
                  >
                    <ListChecks size={18} className="text-[#d4af37]" />
                    <span>ไปขั้นตอนที่ 1: ติ๊กเลือกของแถมประจำแปลง</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-6">
                  {promotionsByRoom.map((group, gIdx) => (
                    <div key={gIdx} className="bg-white rounded-3xl p-5 sm:p-6 shadow-xs border border-slate-200 space-y-4">
                      <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                        <div className="flex items-center gap-2">
                          <span className="text-2xl">{group.icon}</span>
                          <h4 className="font-black text-base text-slate-900">{group.room}</h4>
                          <span className="text-xs font-bold text-slate-400">
                            ({group.items.filter(i => i.status === 'installed').length}/{group.items.length} รายการติดตั้งแล้ว)
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {group.items.map((item) => {
                          const isPending = item.status === 'pending';
                          const isDelivered = item.status === 'delivered';
                          const isInstalled = item.status === 'installed';

                          return (
                            <div 
                              key={item.id} 
                              className="bg-slate-50 rounded-2xl p-4 shadow-2xs border border-slate-200/80 hover:shadow-md transition-all flex flex-col justify-between relative overflow-hidden"
                            >
                              <div className={`absolute top-0 left-0 w-full h-1.5 ${
                                isInstalled ? 'bg-emerald-500' : isDelivered ? 'bg-amber-400' : 'bg-rose-400'
                              }`}></div>

                              <div>
                                <div className="flex justify-between items-start gap-2 mb-2 mt-1">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="text-[10px] font-black text-slate-600 bg-white px-2 py-0.5 rounded-md border border-slate-200">
                                      {group.icon} {item.category}
                                    </span>
                                    {(() => {
                                      const tierBadge = inferPromoRowTierBadge(item);
                                      if (!tierBadge) return null;
                                      return (
                                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${tierBadge.badgeClass}`}>
                                          {tierBadge.label}
                                        </span>
                                      );
                                    })()}
                                  </div>

                                  <select
                                    value={item.status || 'pending'}
                                    onChange={(e) => handleUpdateStatus(item, e.target.value as any)}
                                    className={`text-xs font-black px-2.5 py-1 rounded-xl border outline-none cursor-pointer transition-all ${
                                      isInstalled ? 'bg-emerald-100 text-emerald-800 border-emerald-300' :
                                      isDelivered ? 'bg-amber-100 text-amber-800 border-amber-300' :
                                      'bg-rose-100 text-rose-800 border-rose-300'
                                    }`}
                                  >
                                    <option value="pending">🔴 ยังไม่มา (Pending)</option>
                                    <option value="delivered">🟡 ของมาส่งแล้ว (Delivered)</option>
                                    <option value="installed">🟢 ติดตั้งเรียบร้อย (Installed)</option>
                                  </select>
                                </div>

                                <h5 className="font-extrabold text-sm sm:text-base text-slate-800 mb-1 leading-snug">
                                  {item.item_name}
                                </h5>

                                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-bold mt-2">
                                  <span className="bg-white px-2 py-0.5 rounded-md text-slate-700 border border-slate-200">
                                    จำนวน: <strong className="text-slate-900">{item.quantity || 1}</strong> ชิ้น
                                  </span>
                                  {item.delivery_date && (
                                    <span className="flex items-center gap-1 text-slate-500">
                                      <Calendar size={13} className="text-slate-400" />
                                      {new Date(item.delivery_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}
                                    </span>
                                  )}
                                </div>

                                {item.remarks && (
                                  <div className="mt-2 bg-white p-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600">
                                    <span className="text-[10px] font-bold text-slate-400 block">หมายเหตุ:</span>
                                    {item.remarks}
                                  </div>
                                )}
                              </div>

                              <div className="flex justify-between items-center pt-3 border-t border-slate-200/60 mt-3">
                                <span className="text-[10px] font-bold text-slate-400">
                                  อัปเดต: {item.updated_at ? new Date(item.updated_at).toLocaleDateString('th-TH') : '-'}
                                </span>

                                {(!currentUserRole || ['admin', 'sales', 'owner'].includes(String(currentUserRole).toLowerCase())) && (
                                  <div className="flex items-center gap-1">
                                    <button
                                      onClick={() => openEditModal(item)}
                                      className="p-1 text-slate-400 hover:text-purple-600 hover:bg-white rounded-lg transition-colors cursor-pointer"
                                      title="แก้ไข"
                                    >
                                      <Edit3 size={14} />
                                    </button>
                                    <button
                                      onClick={() => handleDeleteItem(item)}
                                      className="p-1 text-slate-400 hover:text-rose-600 hover:bg-white rounded-lg transition-colors cursor-pointer"
                                      title="ลบ"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>
      )}

      {/* 🛠️ Matrix Cell Status & Action Confirmation Modal */}
      {matrixModal && matrixModal.isOpen && (
        <SalesOverlay className="fixed inset-0 bg-black/70 z-[99999] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-slate-100 animate-fade-in space-y-5 relative">
            
            <div className="flex justify-between items-start border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-black uppercase text-[#d4af37] tracking-widest bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                  {matrixModal.masterItem.room}
                </span>
                <h4 className="font-black text-lg text-slate-800 mt-1">
                  {matrixModal.masterItem.item_name}
                </h4>
                <p className="text-xs font-bold text-slate-500">
                  รหัสแปลง: <strong className="text-slate-900 font-black">{matrixModal.plotId}</strong>
                </p>
              </div>
              <button 
                onClick={() => setMatrixModal(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-full cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {/* Select Status Buttons */}
            <div className="space-y-3">
              <label className="block text-xs font-black text-slate-700 uppercase tracking-widest">
                เลือกสถานะของแถม
              </label>

              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => setMatrixModal(prev => prev ? { ...prev, status: 'pending' } : null)}
                  className={`p-3 rounded-2xl border-2 font-black text-xs flex items-center justify-between transition-all cursor-pointer ${
                    matrixModal.status === 'pending'
                      ? 'bg-rose-50 border-rose-500 text-rose-800 shadow-xs'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <span className="flex items-center gap-2">🔴 ยังไม่มา (Pending / รอของส่งเข้าไซต์)</span>
                  {matrixModal.status === 'pending' && <CheckCircle2 size={16} className="text-rose-600" />}
                </button>

                <button
                  type="button"
                  onClick={() => setMatrixModal(prev => prev ? { ...prev, status: 'delivered' } : null)}
                  className={`p-3 rounded-2xl border-2 font-black text-xs flex items-center justify-between transition-all cursor-pointer ${
                    matrixModal.status === 'delivered'
                      ? 'bg-amber-50 border-amber-500 text-amber-900 shadow-xs'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <span className="flex items-center gap-2">🟡 ของมาส่งแล้ว (Delivered / มาถึงแล้ว)</span>
                  {matrixModal.status === 'delivered' && <CheckCircle2 size={16} className="text-amber-600" />}
                </button>

                <button
                  type="button"
                  onClick={() => setMatrixModal(prev => prev ? { ...prev, status: 'installed' } : null)}
                  className={`p-3 rounded-2xl border-2 font-black text-xs flex items-center justify-between transition-all cursor-pointer ${
                    matrixModal.status === 'installed'
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-900 shadow-xs'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <span className="flex items-center gap-2">🟢 ติดตั้งเรียบร้อย (Installed / พร้อมใช้งาน)</span>
                  {matrixModal.status === 'installed' && <CheckCircle2 size={16} className="text-emerald-600" />}
                </button>
              </div>
            </div>

            {/* Delivery Date & Remarks */}
            <div className="space-y-3 pt-1">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">วันที่ของมาส่ง / ติดตั้ง</label>
                <input
                  type="date"
                  value={matrixModal.deliveryDate}
                  onChange={(e) => setMatrixModal(prev => prev ? { ...prev, deliveryDate: e.target.value } : null)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#d4af37]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">หมายเหตุเพิ่มเติม</label>
                <input
                  type="text"
                  placeholder="เช่น ยี่ห้อ Samsung, ติดตั้งแล้ว..."
                  value={matrixModal.remarks}
                  onChange={(e) => setMatrixModal(prev => prev ? { ...prev, remarks: e.target.value } : null)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#d4af37]"
                />
              </div>
            </div>

            {/* Action Buttons: ✖ เอาของแถมออก / ตกลง / ยกเลิก */}
            <div className="flex flex-col gap-2 pt-3 border-t border-slate-100">
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMatrixModal(null)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2.5 rounded-xl text-xs cursor-pointer"
                >
                  ยกเลิก
                </button>

                <button
                  type="button"
                  onClick={handleConfirmMatrixCellModal}
                  disabled={isSubmitting}
                  className="bg-[#d4af37] hover:bg-[#b8952b] text-white font-black px-6 py-2.5 rounded-xl text-xs shadow-md transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} strokeWidth={3} />}
                  <span>ตกลง (ยืนยัน)</span>
                </button>
              </div>

              {/* ✖ Danger Button to Remove item from Plot */}
              {matrixModal.existingItem && (
                <button
                  type="button"
                  onClick={() => handleRemoveMatrixCellItem(matrixModal.plotId, matrixModal.masterItem, matrixModal.existingItem)}
                  className="w-full bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold py-2 rounded-xl text-xs border border-rose-200 transition-colors flex items-center justify-center gap-1 cursor-pointer mt-1"
                >
                  <X size={14} strokeWidth={2.5} />
                  <span>✖ เอาของแถมชิ้นนี้ออกจากแปลง {matrixModal.plotId}</span>
                </button>
              )}
            </div>

          </div>
        </SalesOverlay>
      )}

      {/* 🛠️ Modal: Add Custom Item in Checklist */}
      {customItemModal.isOpen && (
        <SalesOverlay className="fixed inset-0 bg-black/70 z-[99999] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-slate-100 animate-fade-in space-y-4">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <h4 className="font-black text-base text-slate-800 flex items-center gap-2">
                <PlusCircle size={18} className="text-[#d4af37]" />
                เพิ่มของแถมพิเศษ ({customItemModal.roomCategory})
              </h4>
              <button 
                onClick={() => setCustomItemModal(prev => ({ ...prev, isOpen: false }))}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-full"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAddCustomChecklistItem} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ชื่อรายการของแถมพิเศษ</label>
                <input
                  type="text"
                  required
                  placeholder="เช่น แอร์ไดกิ้น 24,000 BTU, เคาน์เตอร์ครัว..."
                  value={customItemModal.itemName}
                  onChange={(e) => setCustomItemModal(prev => ({ ...prev, itemName: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#d4af37]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">จำนวน (ชิ้น)</label>
                <input
                  type="number"
                  min="1"
                  value={customItemModal.quantity}
                  onChange={(e) => setCustomItemModal(prev => ({ ...prev, quantity: parseInt(e.target.value) || 1 }))}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#d4af37]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCustomItemModal(prev => ({ ...prev, isOpen: false }))}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2 rounded-xl text-xs"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-5 py-2 rounded-xl text-xs shadow-md"
                >
                  เพิ่มรายการ
                </button>
              </div>
            </form>
          </div>
        </SalesOverlay>
      )}

      {/* 🛠️ Modal: Add / Edit Item in Tracker */}
      {isModalOpen && (
        <SalesOverlay className="fixed inset-0 bg-black/70 z-[99999] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg p-6 shadow-2xl border border-slate-100 animate-fade-in relative overflow-hidden">
            
            <div className="flex justify-between items-center pb-4 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2 text-[#d4af37]">
                <Gift size={22} />
                <h3 className="font-black text-lg text-slate-800">
                  {editingItem ? 'แก้ไขรายการของแถม' : `เพิ่มรายการของแถม (แปลง ${currentPlot?.id})`}
                </h3>
              </div>
              <button 
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">หมวดหมู่ห้อง</label>
                <select
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#d4af37] bg-slate-50 cursor-pointer"
                >
                  {ROOM_GROUPS.map(g => (
                    <option key={g.room} value={g.room}>{g.icon} {g.room}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ชื่อรายการของแถม <span className="text-rose-500">*</span></label>
                <input
                  type="text"
                  required
                  placeholder="เช่น แอร์ Daikin 18,000 BTU, TV 55 นิ้ว, โซฟา"
                  value={formItemName}
                  onChange={(e) => setFormItemName(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#d4af37] bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">จำนวน (ชิ้น)</label>
                  <input
                    type="number"
                    min="1"
                    value={formQuantity}
                    onChange={(e) => setFormQuantity(parseInt(e.target.value) || 1)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#d4af37] bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">สถานะ</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as any)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#d4af37] bg-slate-50 cursor-pointer"
                  >
                    <option value="pending">🔴 ยังไม่มา (Pending)</option>
                    <option value="delivered">🟡 ของมาส่งแล้ว (Delivered)</option>
                    <option value="installed">🟢 ติดตั้งเรียบร้อย (Installed)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">วันที่ของมาส่ง / ติดตั้ง</label>
                <input
                  type="date"
                  value={formDeliveryDate}
                  onChange={(e) => setFormDeliveryDate(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#d4af37] bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">หมายเหตุ / รหัสสเปก</label>
                <textarea
                  rows={2}
                  placeholder="เช่น ยี่ห้อ Samsung สีเทา, ติดตั้งห้องนอนมาสเตอร์..."
                  value={formRemarks}
                  onChange={(e) => setFormRemarks(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#d4af37] bg-white"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2.5 rounded-xl text-xs sm:text-sm cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="bg-[#d4af37] hover:bg-[#b8952b] text-white font-bold px-5 py-2.5 rounded-xl text-xs sm:text-sm shadow-md transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? <Loader2 className="animate-spin" size={16} /> : 'บันทึกรายการ'}
                </button>
              </div>
            </form>

          </div>
        </SalesOverlay>
      )}

      {/* 🌟 Custom App Modal */}
      <AppCustomModal portalToBody config={modalConfig} onClose={() => setModalConfig(null)} />
    </div>
  );
}
