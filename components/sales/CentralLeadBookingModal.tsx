'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  X, Tag, Building2, Home, User, Phone, 
  Calendar, CreditCard, DollarSign, FileText, 
  CheckCircle2, AlertCircle, Loader2, Sparkles, Receipt,
  Pickaxe, CheckCircle, Maximize2, ArrowRight, Plus,
  Gift, Trash2, CheckSquare, Square, Percent, Sliders,
  Flame, Layers
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { selectSalesStaffName } from '@/lib/sales/salesStaff';
import { loadAvailablePlots } from '@/lib/sales/plotAvailabilityClient';
import type { InterestedPlot } from '@/lib/sales/plotAvailability';
import LeadPicker from './LeadPicker';
import SalesOverlay from './SalesOverlay';
import { canStartSalesDeal, type LeadStageInput } from '@/lib/sales/leadStage';
import type {
  ProjectPromotion,
  PromotionBookingChoice,
  SelectedFreebieItem,
} from '@/types/promotions';
import {
  detectFloorCountFromPlot,
  isPartialPromoDiscountRow,
} from '@/lib/promotions/promotionCatalog';
import {
  DEFAULT_PROJECT_PROMOTIONS,
  PROMOTION_ROOM_OPTIONS,
  calculateProjectPromotionsBooking,
  getActivePromotionsForBooking,
  isPromotionAutoEligibleAtBooking,
} from '@/lib/promotions/projectPromotions';
import { formatConditionLabel } from '@/lib/promotions/conditionBuilder';
import { insertPlotPromotionsResilient } from '@/lib/promotions/promotionSetsService';
import { loadProjectPromotions } from '@/lib/promotions/projectPromotionsService';
import CurrencyInput from '@/components/ui/CurrencyInput';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  customer?: ({
    id?: string;
    name?: string;
    customer_name?: string;
    phone?: string | null;
    channel?: string | null;
    notes?: string | null;
    status?: string | null;
    actual_visit_date?: string | null;
    ownerUserId?: string;
    owner_user_id?: string;
    salesOwner?: string | null;
    sales_owner?: string | null;
    agent_name?: string | null;
    project_name?: string | null;
    interested_plot_name?: string | null;
    interested_plot_id?: string | null;
  } & LeadStageInput) | null;
  initialInterest?: {
    id?: string;
    projectName?: string;
    plotId?: string | null;
    ownerUserId?: string;
  } | null;
  projects: string[];
  salesOwners: { userId: string; displayName: string }[];
  currentUser?: { id?: string; userId?: string; displayName?: string; username?: string; name?: string } | null;
  onSaved?: (notice: string) => void;
  onSwitchToRental?: () => void;
}

export default function CentralLeadBookingModal({
  isOpen,
  onClose,
  customer: initialCustomer,
  initialInterest,
  projects = [],
  salesOwners = [],
  currentUser,
  onSaved,
  onSwitchToRental
}: Props) {
  const [selectedCustomer, setSelectedCustomer] = useState<any | null>(initialCustomer || null);
  const [isNewCustomerMode, setIsNewCustomerMode] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');

  const [projectName, setProjectName] = useState('');
  const [plotId, setPlotId] = useState('');
  const [availablePlots, setAvailablePlots] = useState<InterestedPlot[]>([]);
  const [loadingPlots, setLoadingPlots] = useState(false);

  // Construction preview state
  const [plotInfo, setPlotInfo] = useState<any>(null);
  const [loadingPlotInfo, setLoadingPlotInfo] = useState(false);
  const [fullImageUrl, setFullImageUrl] = useState<string | null>(null);

  // 🎁 3-Column Project Promotions & Frozen Snapshot State
  //    1. โปรโมชั่นหลัก (ของแถมมาตรฐาน — แสดงชื่อของแถม + ห้อง)
  //    2. โปรโมชั่นรอง (แลกเป็นส่วนลดได้ เช่น เฟอร์นิเจอร์ 1 ชั้น 100,000 / 2 ชั้น 150,000)
  //    3. โปรโมชั่นพิเศษ / ประจำเดือน (เช่น จอง 72 ชม. ลด 50,000 ทันทีวันจอง, โอน 30 วัน, โอน 7 วัน TV+ตู้เย็น 8.3/13.1 คิว)
  const [allProjectPromotions, setAllProjectPromotions] = useState<ProjectPromotion[]>(DEFAULT_PROJECT_PROMOTIONS);
  const [floorCount, setFloorCount] = useState<1 | 2>(1);
  const [floorCountSource, setFloorCountSource] = useState<'database' | 'inferred' | 'default'>('default');
  const [legacyFullCashMode, setLegacyFullCashMode] = useState<boolean>(false);
  const [freebieDiscount, setFreebieDiscount] = useState('0');
  const [selectedFreebies, setSelectedFreebies] = useState<SelectedFreebieItem[]>([]);
  const [promoChoices, setPromoChoices] = useState<Record<string, PromotionBookingChoice>>({});
  const [showAddCustomFreebie, setShowAddCustomFreebie] = useState(false);
  const [customFreebieName, setCustomFreebieName] = useState('');
  const [customFreebieCategory, setCustomFreebieCategory] = useState<string>('ห้องโถง / Living Room');
  const [customFreebieQty, setCustomFreebieQty] = useState(1);

  const [listPrice, setListPrice] = useState('');
  const [discount, setDiscount] = useState('0');
  const [deposit, setDeposit] = useState('10000');
  const [paymentMethod, setPaymentMethod] = useState<'mortgage' | 'cash'>('mortgage');
  const [contractDueDate, setContractDueDate] = useState('');
  const [agentName, setAgentName] = useState('');
  const [ownerSource, setOwnerSource] = useState<'current_user' | 'manual'>('current_user');
  const [notes, setNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const saveCheckpoint = useRef<{
    fingerprint: string; leadId: string | null; promotionsDeleted: boolean;
    promotionsSaved: boolean; activitySaved: boolean; plotSaved: boolean;
    statusHistorySaved?: boolean;
    saleId: string | null; saleSaved: boolean; saleAttempted: boolean;
    summary: string | null; occurredAt: string | null;
  } | null>(null);

  const bookingContextKey = JSON.stringify([
    initialCustomer?.id || null,
    currentUser?.userId || currentUser?.id || currentUser?.username || null,
  ]);
  const initializedContext = useRef<string | null>(null);
  const hasSavedPlotPromosRef = useRef<boolean>(false);

  // Load 3-Column Project Promotions from Supabase (graceful fallback to DEFAULT_PROJECT_PROMOTIONS)
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    loadProjectPromotions()
      .then((res) => {
        if (!cancelled && res.promotions.length > 0) {
          setAllProjectPromotions(res.promotions);
        }
      })
      .catch(() => {
        // Keep defaults
      });
    return () => { cancelled = true; };
  }, [isOpen]);

  // Active 3-Column Promotions for current project + floor (auto-hides expired & upcoming)
  const activePromosByTier = useMemo(() => {
    return getActivePromotionsForBooking(allProjectPromotions, projectName, floorCount);
  }, [allProjectPromotions, projectName, floorCount]);

  const activeAllPromotions = useMemo(
    () => [
      ...activePromosByTier.main,
      ...activePromosByTier.secondary,
      ...activePromosByTier.special,
    ],
    [activePromosByTier]
  );

  // Populate initial main freebies & promotion choices from active 3-column promotions
  const initializeFromActivePromotions = (
    proj: string,
    nextFloor: 1 | 2,
    visitDateIso?: string | null,
    sourceList: ProjectPromotion[] = allProjectPromotions
  ) => {
    const grouped = getActivePromotionsForBooking(sourceList, proj, nextFloor);
    const mainFreebies: SelectedFreebieItem[] = [];
    const seen = new Set<string>();

    grouped.main.forEach((promo) => {
      (promo.items || []).forEach((it) => {
        if (!seen.has(it.item_name)) {
          seen.add(it.item_name);
          mainFreebies.push({
            category: it.room_name || 'ทั้งหลัง',
            item_name: it.item_name,
            quantity: it.quantity || 1,
            section: 'standard',
            promotion_set_id: promo.id,
            promotion_set_name: promo.name,
            condition_label: promo.condition_label || null,
          });
        }
      });
    });

    const nextChoices: Record<string, PromotionBookingChoice> = {};
    // Secondary:
    // - items_or_discount (เช่น เฟอร์นิเจอร์+ผ้าม่านแลกส่วนลดได้): default to 'items' (รับของแถมแบบที่ 1)
    // - items_only (เช่น ชุดบ้านตัวอย่าง / Pool Villa ที่ยังไม่เปิดแลกส่วนลด): default to 'none' (opt-in เฉพาะแปลงบ้านตัวอย่าง)
    grouped.secondary.forEach((promo) => {
      nextChoices[promo.id] = promo.reward_mode === 'items_or_discount' ? 'items' : 'none';
    });
    // Special / Monthly:
    // - Booking-day immediate discount (e.g. 72h): auto-check ONLY when visitDateIso qualifies!
    // - Transfer-condition physical/cash items: default to 'items' (or 'discount' for transfer-day discount_only)
    grouped.special.forEach((promo) => {
      if (promo.discount_timing === 'booking' && promo.reward_mode === 'discount_only') {
        nextChoices[promo.id] = isPromotionAutoEligibleAtBooking(promo, visitDateIso)
          ? 'discount'
          : 'none';
      } else if (promo.reward_mode === 'discount_only') {
        nextChoices[promo.id] = 'discount';
      } else {
        nextChoices[promo.id] = 'items';
      }
    });

    setSelectedFreebies(mainFreebies);
    setPromoChoices(nextChoices);
  };

  // Re-initialize when projectName changes (unless loading an already-configured plot)
  useEffect(() => {
    if (!isOpen || !projectName) return;
    if (!hasSavedPlotPromosRef.current) {
      const cust = selectedCustomer || initialCustomer;
      initializeFromActivePromotions(projectName, floorCount, (cust as any)?.actual_visit_date);
    }
  }, [isOpen, projectName, allProjectPromotions]);

  // Handle lead selection
  const handleLeadSelect = (chosenLead: any | null) => {
    setSelectedCustomer(chosenLead);
    if (chosenLead) {
      const nextProj = chosenLead.project_name || projectName;
      if (chosenLead.project_name) setProjectName(chosenLead.project_name);
      if (chosenLead.interested_plot_id || chosenLead.interested_plot_name) {
        setPlotId(chosenLead.interested_plot_name || chosenLead.interested_plot_id);
      }
      if (!hasSavedPlotPromosRef.current) {
        initializeFromActivePromotions(nextProj, floorCount, chosenLead.actual_visit_date);
      }
      const defaultUser = selectSalesStaffName(salesOwners, [currentUser?.displayName, currentUser?.username, currentUser?.name]);
      setAgentName(defaultUser);
      setOwnerSource(defaultUser && [currentUser?.displayName, currentUser?.username, currentUser?.name].includes(defaultUser) ? 'current_user' : 'manual');
      setIsNewCustomerMode(false);
    }
  };

  // Default contract date in 7 days & sync customer
  useEffect(() => {
    if (!isOpen) {
      initializedContext.current = null;
      return;
    }
    if (initializedContext.current === bookingContextKey) return;
    initializedContext.current = bookingContextKey;
    saveCheckpoint.current = null;
    hasSavedPlotPromosRef.current = false;
    if (isOpen) {
      setErrorMsg('');
      const cust = initialCustomer || null;
      setSelectedCustomer(cust);
      const proj = initialInterest?.projectName || cust?.project_name || (projects.length > 0 ? projects[0] : '');
      setProjectName(proj);
      setPlotId(initialInterest?.plotId || cust?.interested_plot_name || cust?.interested_plot_id || '');
      setListPrice('');
      setDiscount('0');
      setDeposit('10000');
      setPaymentMethod('mortgage');
      setNotes('');
      setPlotInfo(null);
      setLegacyFullCashMode(false);
      setFreebieDiscount('0');

      initializeFromActivePromotions(proj, 1, (cust as any)?.actual_visit_date);

      const d = new Date();
      d.setDate(d.getDate() + 7);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      setContractDueDate(`${yyyy}-${mm}-${dd}`);

      const defaultUser = selectSalesStaffName(salesOwners, [currentUser?.displayName, currentUser?.username, currentUser?.name]);
      setAgentName(defaultUser);
      setOwnerSource(defaultUser && [currentUser?.displayName, currentUser?.username, currentUser?.name].includes(defaultUser) ? 'current_user' : 'manual');
    }
  }, [isOpen, bookingContextKey, initialCustomer, initialInterest, projects, salesOwners, currentUser]);

  // Load available plots when project changes
  useEffect(() => {
    if (!isOpen) return;
    if (!projectName) {
      setAvailablePlots([]);
      setPlotInfo(null);
      return;
    }
    let cancelled = false;
    setLoadingPlots(true);
    loadAvailablePlots(projectName)
      .then(plots => {
        if (!cancelled) {
          setAvailablePlots(plots);
          setLoadingPlots(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAvailablePlots([]);
          setLoadingPlots(false);
        }
      });
    return () => { cancelled = true; };
  }, [isOpen, projectName, bookingContextKey]);

  // Load Construction Info & Plot Pricing when plotId or projectName changes
  useEffect(() => {
    if (!isOpen) return;
    if (!plotId || !projectName) {
      setPlotInfo(null);
      return;
    }

    let cancelled = false;
    setPlotInfo(null);
    setListPrice('');
    setLoadingPlotInfo(true);

    const fetchPlotDetails = async () => {
      try {
        // Query plot details (including floor_count from house_types for 1F 8.3Q vs 2F 13.1Q fridge & furniture discount)
        const { data: plotData } = await supabase
          .from('plots')
          .select('*, house_types(type_name, floor_count)')
          .eq('project_name', projectName)
          .or(`id.eq.${plotId},plot_name.eq.${plotId},id.eq.${projectName}-${plotId}`)
          .maybeSingle();

        if (cancelled) return;

        if (plotData) {
          const detectedFloor = detectFloorCountFromPlot(plotData);
          setFloorCount(detectedFloor.floorCount);
          setFloorCountSource(detectedFloor.source);
          // Fetch progress from vw_plot_progress
          const { data: progressData } = await supabase
            .from('vw_plot_progress')
            .select('overall_progress')
            .eq('plot_id', plotData.id)
            .maybeSingle();

          if (cancelled) return;

          // Fetch tasks & schedules
          const [tasksRes, schedRes, assignsRes] = await Promise.all([
            supabase.from('task_templates').select('id, task_name').eq('house_type_id', plotData.house_type_id),
            supabase.from('plot_task_schedules').select('task_template_id, planned_start, planned_end').eq('plot_id', plotData.id),
            supabase.from('plot_task_assignments').select('task_template_id, current_progress').eq('plot_id', plotData.id)
          ]);

          if (cancelled) return;
          const constructionStatusUnavailable = Boolean(tasksRes.error || schedRes.error || assignsRes.error);

          let progress = progressData?.overall_progress ? Number(progressData.overall_progress) : 0;
          let statusInfo = null;
          let activeTask: any = null;

          if (!constructionStatusUnavailable && tasksRes.data && tasksRes.data.length > 0) {
            let totalActual = 0;
            let totalPlanned = 0;
            const today = plotData.sale_status === 'ready_for_sale' && plotData.paused_for_sale_at ? new Date(plotData.paused_for_sale_at).getTime() : Date.now();
            
            const schedMap = new Map(schedRes.data?.map((s: any) => [s.task_template_id, s]) || []);
            const assignMap = new Map(assignsRes.data?.map((a: any) => [a.task_template_id, a.current_progress]) || []);

            tasksRes.data.forEach((task: any) => {
              const actual = assignMap.get(task.id) || 0;
              totalActual += actual;
              
              const plan = schedMap.get(task.id) as any;
              let plannedProg = 0;
              if (plan && plan.planned_start && plan.planned_end) {
                const pStart = new Date(plan.planned_start).getTime(); 
                const pEnd = new Date(plan.planned_end).getTime();
                if (today >= pEnd) plannedProg = 100; 
                else if (today <= pStart) plannedProg = 0; 
                else plannedProg = Math.round(((today - pStart) / (pEnd - pStart)) * 100);
              }
              totalPlanned += plannedProg;
              
              if (actual > 0 && actual < 100 && !activeTask) {
                activeTask = `${task.task_name} (${actual}%)`;
              }
            });

            const actualAvg = Math.round(totalActual / tasksRes.data.length); 
            const plannedAvg = Math.round(totalPlanned / tasksRes.data.length);

            if (plotData.sale_status === 'ready_for_sale') statusInfo = { status: 'ready_for_sale', label: 'พร้อมขาย/รอโอน', color: 'text-amber-600', bg: 'bg-amber-100' };
            else if (actualAvg === 0 && plannedAvg === 0) statusInfo = { status: 'none', label: 'รอดำเนินการ', color: 'text-slate-500', bg: 'bg-slate-100' };
            else if (actualAvg >= 100 && plannedAvg >= 100) statusInfo = { status: 'completed', label: 'ก่อสร้างเสร็จสิ้น', color: 'text-emerald-700', bg: 'bg-emerald-100' };
            else if (actualAvg < plannedAvg) statusInfo = { status: 'delayed', label: 'ล่าช้ากว่าแผน', color: 'text-rose-700', bg: 'bg-rose-100' };
            else if (actualAvg > plannedAvg + 10) statusInfo = { status: 'ahead', label: 'เร็วกว่าแผน', color: 'text-indigo-700', bg: 'bg-indigo-100' };
            else statusInfo = { status: 'on-track', label: 'ตามแผน', color: 'text-blue-700', bg: 'bg-blue-100' };
          }

          const combinedPlotInfo = {
            ...plotData,
            progress,
            statusInfo,
            activeTask,
            constructionStatusUnavailable
          };

          setPlotInfo(combinedPlotInfo);

          // Auto-fill list price from plot's selling_price if available
          if (plotData.selling_price && Number(plotData.selling_price) > 0) {
            setListPrice(Number(plotData.selling_price).toLocaleString('en-US'));
          }

          // Fetch existing promotions from plot_promotions table
          try {
            const promoTable = supabase.from('plot_promotions') as any;
            const promosRes = promoTable && typeof promoTable.select === 'function'
              ? await promoTable
                  .select('id, category, item_name, quantity, status, remarks')
                  .eq('plot_id', plotData.id)
              : { data: null };
            const promosData = promosRes?.data;

            if (cancelled) return;

            if (promosData && promosData.length > 0) {
              hasSavedPlotPromosRef.current = true;
              const cashPromo = promosData.find((p: any) =>
                p.category === 'เปลี่ยนเป็นเงินสด' ||
                p.category === 'cash_discount' ||
                (p.item_name && (p.item_name.includes('เปลี่ยนเป็นส่วนลดเงินสด') || p.item_name.includes('เปลี่ยนเป็นเงินสด')))
              );
              if (cashPromo) {
                setLegacyFullCashMode(true);
                const cashVal = cashPromo.remarks ? Number(String(cashPromo.remarks).replace(/[^0-9.-]+/g, '')) || 0 : 0;
                setFreebieDiscount(String(cashVal));
                setSelectedFreebies([]);
              } else {
                setLegacyFullCashMode(false);
                setSelectedFreebies(
                  promosData
                    .filter((p: any) => !isPartialPromoDiscountRow(p))
                    .map((p: any) => ({
                      category: (p.category || 'ทั้งหลัง').trim(),
                      item_name: (p.item_name || '').trim(),
                      quantity: p.quantity || 1,
                      remarks: p.remarks || null,
                    }))
                );
              }
            } else {
              hasSavedPlotPromosRef.current = false;
              const detectedFloor = detectFloorCountFromPlot(plotData);
              const cust = selectedCustomer || initialCustomer;
              initializeFromActivePromotions(
                projectName,
                detectedFloor.floorCount,
                (cust as any)?.actual_visit_date
              );
              setLegacyFullCashMode(false);
            }
          } catch (promoErr) {
            console.warn('Error loading plot promotions:', promoErr);
          }
        } else {
          setPlotInfo(null);
        }
      } catch (err) {
        console.error('Error fetching plot construction details:', err);
      } finally {
        if (!cancelled) setLoadingPlotInfo(false);
      }
    };

    fetchPlotDetails();

    return () => { cancelled = true; };
  }, [isOpen, plotId, projectName, bookingContextKey]);

  // All catalog items from active Main promotions (Column 1)
  const activeMainCatalogItems = useMemo(() => {
    const list: Array<{
      id: string;
      room_name: string;
      item_name: string;
      quantity: number;
      promoId: string;
      promoName: string;
    }> = [];
    const seen = new Set<string>();
    activePromosByTier.main.forEach((promo) => {
      (promo.items || []).forEach((it) => {
        if (!seen.has(it.item_name)) {
          seen.add(it.item_name);
          list.push({
            id: it.id,
            room_name: it.room_name || 'ทั้งหลัง',
            item_name: it.item_name,
            quantity: it.quantity || 1,
            promoId: promo.id,
            promoName: promo.name,
          });
        }
      });
    });
    return list;
  }, [activePromosByTier.main]);

  const handleChangeFloorCount = (nextFloor: 1 | 2) => {
    setFloorCount(nextFloor);
    setFloorCountSource('inferred');
    hasSavedPlotPromosRef.current = false;
    const cust = selectedCustomer || initialCustomer;
    initializeFromActivePromotions(projectName, nextFloor, (cust as any)?.actual_visit_date);
  };

  // Freebies Helper Functions
  const toggleFreebie = (category: string, name: string, defaultQty: number = 1, remarks?: string | null) => {
    setSelectedFreebies(prev => {
      const exists = prev.some(f => f.item_name === name);
      if (exists) {
        return prev.filter(f => f.item_name !== name);
      } else {
        return [...prev, { category, item_name: name, quantity: defaultQty, remarks: remarks || null }];
      }
    });
  };

  const updateFreebieQty = (name: string, delta: number) => {
    setSelectedFreebies(prev => prev.map(f => {
      if (f.item_name === name) {
        return { ...f, quantity: Math.max(1, f.quantity + delta) };
      }
      return f;
    }));
  };

  const removeFreebie = (name: string) => {
    setSelectedFreebies(prev => prev.filter(f => f.item_name !== name));
  };

  const selectAllMasterFreebies = () => {
    setSelectedFreebies(
      activeMainCatalogItems.map((i) => ({
        category: i.room_name,
        item_name: i.item_name,
        quantity: i.quantity,
        promotion_set_id: i.promoId,
        promotion_set_name: i.promoName,
      }))
    );
  };

  const clearAllFreebies = () => {
    setSelectedFreebies([]);
  };

  const handleAddCustomFreebie = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customFreebieName.trim()) return;
    setSelectedFreebies(prev => [
      ...prev.filter(f => f.item_name !== customFreebieName.trim()),
      {
        category: customFreebieCategory,
        item_name: customFreebieName.trim(),
        quantity: Math.max(1, customFreebieQty),
        section: 'standard',
      }
    ]);
    setCustomFreebieName('');
    setCustomFreebieQty(1);
    setShowAddCustomFreebie(false);
  };

  if (!isOpen) return null;

  // Numeric helpers
  const parseNum = (val: string) => {
    const cleaned = val.replace(/,/g, '').trim();
    const n = parseFloat(cleaned);
    return isNaN(n) ? 0 : n;
  };

  const rawListPrice = parseNum(listPrice);
  const rawDiscount = parseNum(discount);
  const rawFreebieDiscount = legacyFullCashMode ? parseNum(freebieDiscount) : 0;

  const promoCalc = calculateProjectPromotionsBooking({
    promotions: activeAllPromotions,
    promoChoices,
    selectedMainFreebies: selectedFreebies,
    legacyFullCashMode,
    legacyFullCashAmount: rawFreebieDiscount,
    extraManualDiscount: rawDiscount,
    floorCount,
  });

  const totalDiscount = promoCalc.totalBookingDayDiscount;
  const netSellingPrice = Math.max(0, rawListPrice - totalDiscount);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const effectiveCustomer = selectedCustomer || initialCustomer;
    if (!isNewCustomerMode && effectiveCustomer && !canStartSalesDeal(effectiveCustomer) && !saveCheckpoint.current?.leadId) {
      setErrorMsg('ลูกค้ารายนี้มีสถานะหลังการจองหรือปิดรายการแล้ว กรุณาใช้อัปเดตสถานะลูกค้าแทนการจองใหม่');
      return;
    }
    if (!salesOwners.some(owner => owner.displayName === agentName)) {
      setErrorMsg('กรุณาเลือกพนักงานฝ่ายขาย');
      return;
    }
    if (!projectName) {
      setErrorMsg('กรุณาเลือกโครงการที่ต้องการจอง');
      return;
    }
    if (!plotId) {
      setErrorMsg('กรุณาเลือกแปลงที่ต้องการจอง');
      return;
    }

    const effectiveName = isNewCustomerMode ? walkInName.trim() : (effectiveCustomer?.name || effectiveCustomer?.customer_name || '');
    const effectivePhone = isNewCustomerMode ? walkInPhone.trim() : (effectiveCustomer?.phone || '');

    if (!effectiveName) {
      setErrorMsg('กรุณาเลือกรายชื่อลูกค้าจาก Lead หรือระบุชื่อลูกค้า');
      return;
    }

    const depositNum = parseNum(deposit);
    if (depositNum < 0) {
      setErrorMsg('กรุณาระบุจำนวนเงินจองให้ถูกต้อง');
      return;
    }
    // The select label may differ from the actual plot primary key. Never book
    // or update another project through a broad label-based mutation.
    const resolvedPlotId = plotInfo?.id;
    if (!resolvedPlotId || loadingPlotInfo || plotInfo.project_name !== projectName) {
      setErrorMsg('กรุณารอข้อมูลแปลงที่เลือกโหลดสำเร็จก่อนบันทึกการจอง');
      return;
    }

    const fingerprint = JSON.stringify({ customerId: isNewCustomerMode ? null : effectiveCustomer?.id,
      effectiveName, effectivePhone, projectName, plotId, resolvedPlotId, agentName, listPrice, discount, deposit,
      floorCount, legacyFullCashMode, freebieDiscount, selectedFreebies, promoChoices, paymentMethod, contractDueDate, notes });
    if (saveCheckpoint.current && saveCheckpoint.current.fingerprint !== fingerprint) {
      setErrorMsg('บันทึกการจองบางส่วนแล้ว กรุณาคงข้อมูลเดิมแล้วกดบันทึกอีกครั้งเพื่อดำเนินการส่วนที่เหลือ');
      return;
    }
    const checkpoint = saveCheckpoint.current || {
      fingerprint, leadId: null, promotionsDeleted: false, promotionsSaved: false,
      activitySaved: false, plotSaved: false, statusHistorySaved: false, saleId: null, saleSaved: false, saleAttempted: false,
      summary: null, occurredAt: null
    };
    let phase = 'ข้อมูลลูกค้า';

    setIsSubmitting(true);
    setErrorMsg('');

    try {
      const now = new Date(checkpoint.occurredAt || Date.now());
      checkpoint.occurredAt = now.toISOString();
      const timeBangkokStr = now.toLocaleDateString('th-TH', { 
        day: '2-digit', month: 'short', year: 'numeric', 
        hour: '2-digit', minute: '2-digit' 
      });

      // 1. Prepare timestamped summary notes (Snapshot at booking time)
      const freebieSummaryText = promoCalc.summaryLines.length > 0
        ? promoCalc.summaryLines.join('\n')
        : '• โปรโมชั่นของแถม: ไม่ได้รับของแถม';

      const discountLines = promoCalc.bookingDayDiscountsBreakdown
        .filter((d) => d.amount > 0)
        .map((d) => `• ส่วนลด ${d.label}: ฿${d.amount.toLocaleString('th-TH')} บาท\n`)
        .join('');

      const bookingSummary = checkpoint.summary || (`[${timeBangkokStr} 🏷️ บันทึกการจอง โดย ${agentName || 'ทีมขาย'}]\n` +
        `• โครงการ: ${projectName} (แปลง ${plotId})\n` +
        (rawListPrice > 0 ? `• ราคาก่อนส่วนลด: ฿${rawListPrice.toLocaleString('th-TH')} บาท\n` : '') +
        discountLines +
        (totalDiscount > 0 ? `• ส่วนลดรวมตั้งแต่วันจอง: ฿${totalDiscount.toLocaleString('th-TH')} บาท\n` : '') +
        (netSellingPrice > 0 ? `• ราคาขายสุทธิ: ฿${netSellingPrice.toLocaleString('th-TH')} บาท\n` : '') +
        (promoCalc.totalTransferConditionDiscount > 0 ? `• สิทธิพิเศษ/ส่วนลดเพิ่มเติมวันโอน (ตามเงื่อนไข): ฿${promoCalc.totalTransferConditionDiscount.toLocaleString('th-TH')} บาท\n` : '') +
        `• เงินจองที่รับ: ฿${depositNum.toLocaleString('th-TH')} บาท (${paymentMethod === 'mortgage' ? 'กู้ธนาคาร' : 'เงินสด'})\n` +
        (contractDueDate ? `• กำหนดทำสัญญา: ${contractDueDate}\n` : '') +
        `${freebieSummaryText}\n` +
        (notes.trim() ? `• หมายเหตุ/เงื่อนไขพิเศษ: ${notes.trim()}` : ''));
      checkpoint.summary = bookingSummary;

      let leadId = checkpoint.leadId || (isNewCustomerMode ? null : effectiveCustomer?.id) || null;

      // 2. Update existing lead or create new lead in leads table
      if (!checkpoint.leadId && leadId) {
        const combinedNotes = effectiveCustomer.notes 
          ? `${bookingSummary}\n\n---\n${effectiveCustomer.notes}` 
          : bookingSummary;

        const { error: updateLeadError } = await supabase
          .from('leads')
          .update({
            status: 'Booked',
            crm_status: 'Booked — วางเงินจองแปลงแล้ว',
            auto_status: `จองแปลง ${plotId} (${projectName})`,
            project_name: projectName,
            interested_plot_name: plotId,
            interested_plot_id: resolvedPlotId,
            actual_visit_date: (effectiveCustomer as any)?.actual_visit_date || now.toISOString(),
            booking_date: now.toISOString(),
            booking_amount: depositNum,
            notes: combinedNotes,
            agent_name: agentName || 'ทีมขาย',
            updated_at: now.toISOString()
          })
          .eq('id', leadId);

        if (updateLeadError) throw updateLeadError;
        checkpoint.leadId = leadId;
        saveCheckpoint.current = checkpoint;
      } else if (!checkpoint.leadId) {
        // Create new lead in leads table
        const { data: newLeadData, error: createLeadErr } = await supabase
          .from('leads')
          .insert([{
            customer_name: effectiveName,
            phone: effectivePhone || null,
            project_name: projectName,
            channel: 'Walk in',
            source: 'Walk in',
            status: 'Booked',
            crm_status: 'Booked — วางเงินจองแปลงแล้ว',
            auto_status: `จองแปลง ${plotId} (${projectName})`,
            interested_plot_name: plotId,
            interested_plot_id: resolvedPlotId,
            actual_visit_date: (effectiveCustomer as any)?.actual_visit_date || now.toISOString(),
            booking_date: now.toISOString(),
            booking_amount: depositNum,
            agent_name: agentName || 'ทีมขาย',
            created_by_agent: agentName || 'ทีมขาย',
            notes: bookingSummary,
            created_at: now.toISOString(),
            updated_at: now.toISOString()
          }])
          .select('id')
          .single();

        if (createLeadErr) throw createLeadErr;
        leadId = newLeadData?.id || null;
        if (!leadId) throw new Error('ไม่ได้รับรหัสลูกค้าหลังบันทึก');
        checkpoint.leadId = leadId;
        saveCheckpoint.current = checkpoint;
      }

      // Both Lead and Project Map edit this exact native sale after booking.
      // A fixed attempt ID lets an uncertain reply be recovered without a new sale.
      if (!checkpoint.saleSaved) {
        phase = 'รายการขาย';
        checkpoint.saleId ??= crypto.randomUUID();
        saveCheckpoint.current = checkpoint;
        if (checkpoint.saleAttempted) {
          const { data: existingSale, error: readSaleError } = await supabase.from('sales')
            .select('id, lead_id, plot_id').eq('id', checkpoint.saleId).maybeSingle();
          if (readSaleError) throw readSaleError;
          if (existingSale) {
            if (existingSale.id !== checkpoint.saleId || existingSale.lead_id !== leadId || existingSale.plot_id !== resolvedPlotId) {
              throw new Error('รหัสรายการขายไม่ตรงกับลูกค้าหรือแปลงที่เลือก กรุณาตรวจสอบก่อนทำต่อ');
            }
            checkpoint.saleSaved = true;
          }
        }
        if (!checkpoint.saleSaved) {
          checkpoint.saleAttempted = true;
          const { data: newSale, error: saleError } = await supabase.from('sales').insert([{
            id: checkpoint.saleId,
            lead_id: leadId,
            plot_id: resolvedPlotId,
            contract_status: 'Reserved',
            crm_stage: 'booked',
            payment_method: paymentMethod,
            list_price: rawListPrice,
            discount_amount: totalDiscount,
            sale_price: netSellingPrice,
            booking_amount: depositNum,
            bank_name: paymentMethod === 'cash' ? 'ซื้อเงินสด' : null,
            booked_at: now.toISOString(),
            created_at: now.toISOString(),
            updated_at: now.toISOString(),
          }]).select('id').single();
          if (saleError) throw saleError;
          if (newSale?.id !== checkpoint.saleId) throw new Error('ไม่ได้รับรหัสรายการขายที่ตรงกันหลังบันทึก');
          checkpoint.saleSaved = true;
        }
      }

      // 3. Sync plot_promotions table
      if (resolvedPlotId && !checkpoint.promotionsSaved) {
        phase = 'รายการของแถม';
        // Remove existing promotions for this plot
        if (!checkpoint.promotionsDeleted) {
          const { error } = await supabase
            .from('plot_promotions')
            .delete()
            .or(`plot_id.eq.${resolvedPlotId},plot_id.eq.${plotId}`);
          if (error) throw error;
          checkpoint.promotionsDeleted = true;
        }

        if (promoCalc.promoRows.length > 0) {
          const rowsToInsert = promoCalc.promoRows.map((row) => ({
            ...row,
            plot_id: resolvedPlotId,
            created_at: now.toISOString(),
            updated_at: now.toISOString(),
          }));
          const { error } = await insertPlotPromotionsResilient(rowsToInsert);
          if (error) throw error;
        }
        checkpoint.promotionsSaved = true;
      }

      // 4. Record into lead_activities once this form acknowledges the write
      if (leadId && !checkpoint.activitySaved) {
        phase = 'ประวัติการจอง';
        const { error } = await supabase
          .from('lead_activities')
          .insert([{
            native_lead_id: leadId,
            activity_type: 'note',
            result: 'contact_success',
            occurred_at: now.toISOString(),
            note: bookingSummary,
            next_follow_up_at: contractDueDate ? `${contractDueDate}T10:00:00+07:00` : null
          }]);
        if (error) throw error;
        checkpoint.activitySaved = true;
      }

      // The sale insert already derives occupancy through the database trigger.
      // Save only the existing display note; do not overwrite guarded stock fields.
      if (!checkpoint.plotSaved) {
        phase = 'สถานะแปลง';
        const { error } = await supabase
          .from('plots')
          .update({ 
            highlight_note: `จอง: ${effectiveName}`
          })
          .eq('id', resolvedPlotId);
        if (error) throw error;
        checkpoint.plotSaved = true;
      }

      // 5. Audit trail: Record status_history for the booking
      if (leadId && !checkpoint.statusHistorySaved) {
        phase = 'ประวัติสถานะ';
        const changedByDisplay = (agentName || '').trim() || currentUser?.username || 'Sales';
        const historyRows: any[] = [
          {
            entity_type: 'lead',
            entity_id: leadId,
            old_status: initialCustomer?.status || 'Visit',
            new_status: 'Reserved',
            changed_by: changedByDisplay,
            created_at: now.toISOString()
          }
        ];
        if (checkpoint.saleId) {
          historyRows.push({
            entity_type: 'sale',
            entity_id: checkpoint.saleId,
            old_status: null,
            new_status: 'Reserved',
            changed_by: changedByDisplay,
            created_at: now.toISOString()
          });
        }
        try {
          const historyTable = supabase.from('status_history') as any;
          if (historyTable && typeof historyTable.insert === 'function') {
            const { error: histErr } = await historyTable.insert(historyRows);
            if (histErr) {
              console.warn('Could not record status_history for booking:', histErr);
            }
          }
        } catch (histCatchErr) {
          console.warn('Could not record status_history for booking:', histCatchErr);
        }
        checkpoint.statusHistorySaved = true;
      }

      const successNotice = `บันทึกการจองแปลง "${plotId}" (${projectName}) ให้ "${effectiveName}" สำเร็จแล้ว! (ราคาขายสุทธิ: ฿${netSellingPrice.toLocaleString('th-TH')} บาท, เงินจอง: ฿${depositNum.toLocaleString('th-TH')} บาท)`;
      if (onSaved) onSaved(successNotice);
      onClose();
    } catch (err: any) {
      console.error('Error saving booking:', err);
      const detail = err.message || 'เกิดข้อผิดพลาดในการบันทึกการจอง';
      setErrorMsg(checkpoint.leadId
        ? `บันทึกการจองบางส่วนแล้ว แต่${phase}ไม่สำเร็จ: ${detail} กรุณากดบันทึกอีกครั้งโดยคงข้อมูลเดิม (ไม่สร้างลูกค้าหรือประวัติที่บันทึกแล้วซ้ำ)`
        : `บันทึก${phase}ไม่สำเร็จ: ${detail}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const effectiveCustomer = selectedCustomer || initialCustomer;
  const leadOwnerObj = salesOwners.find(o => o.userId === effectiveCustomer?.ownerUserId || o.userId === effectiveCustomer?.owner_user_id);
  const leadOwnerName = leadOwnerObj?.displayName || effectiveCustomer?.salesOwner || effectiveCustomer?.sales_owner || effectiveCustomer?.agent_name || null;

  return (
    <>
      <SalesOverlay className="fixed inset-0 z-[300] flex items-center justify-center p-3 sm:p-6 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
        <div 
          className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[88vh] my-auto animate-in zoom-in-95 duration-200"
          role="dialog"
          aria-modal="true"
          aria-labelledby="booking-modal-title"
        >
          {/* Unified Sticky Header */}
          <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-orange-100 shrink-0">
            <div className="flex items-center justify-between px-5 sm:px-6 py-3.5 sm:py-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-orange-600 flex items-center justify-center text-white shadow-sm shadow-orange-200 shrink-0">
                  <Tag size={20} />
                </div>
                <div>
                  <h3 id="booking-modal-title" className="text-base font-bold text-slate-800 flex items-center gap-2">
                    🏷️ บันทึกการจองแปลง (Booking)
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    เลือกลูกค้าจาก Lead CRM, ล็อคแปลง และคำนวณราคาขายสุทธิ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="ปิดหน้าต่าง"
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* 🔑 Quick Switch to Rental Program Banner */}
            {onSwitchToRental && (
              <div className="px-5 sm:px-6 py-2 bg-gradient-to-r from-blue-50 via-indigo-50 to-blue-50 border-t border-b border-indigo-100 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-indigo-600" />
                  ลูกค้าต้องการ <b className="text-amber-700">"จองเช่า"</b> หรือ <b className="text-blue-700">"ทำสัญญาเช่า/เช่าออม"</b> แทนใช่ไหม?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSwitchToRental();
                  }}
                  className="px-3 py-1 bg-gradient-to-r from-amber-600 via-amber-700 to-indigo-700 hover:from-amber-700 hover:to-indigo-800 text-white rounded-lg font-bold text-xs shadow-2xs flex items-center gap-1 cursor-pointer transition-all shrink-0"
                >
                  🔑 สลับไปจองเช่า / สัญญาเช่า (แบบ A, B, C) →
                </button>
              </div>
            )}
          </div>

          {/* Modal Form Body */}
          <form id="booking-form" onSubmit={handleSubmit} className="p-6 overflow-y-auto flex-1 space-y-4">
            {errorMsg && (
              <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-medium flex items-start gap-2 animate-in fade-in">
                <AlertCircle size={16} className="text-rose-500 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* 👤 1. Customer Selection from Lead CRM / Walk-in */}
            <div className="bg-slate-50/90 p-4 rounded-2xl border border-slate-200 space-y-3">
              <LeadPicker
                selectedLead={effectiveCustomer}
                onSelectLead={handleLeadSelect}
                projectName={projectName}
                currentPlotName={plotId}
                isCreateNewMode={isNewCustomerMode}
                onToggleCreateNew={(isNew) => {
                  setIsNewCustomerMode(isNew);
                  if (isNew) {
                    setSelectedCustomer(null);
                    setWalkInName('');
                    setWalkInPhone('');
                    const defaultUser = selectSalesStaffName(salesOwners, [currentUser?.displayName, currentUser?.username, currentUser?.name]);
                    setAgentName(defaultUser);
                    setOwnerSource(defaultUser && [currentUser?.displayName, currentUser?.username, currentUser?.name].includes(defaultUser) ? 'current_user' : 'manual');
                  }
                }}
                label="เลือกลูกค้าผู้จองจาก Lead CRM"
                placeholder="🔍 พิมพ์ค้นหาชื่อ หรือ เบอร์โทรลูกค้า..."
              />

              {/* 🎯 แสดงข้อมูลเจ้าของ Lead เดิม */}
              {!isNewCustomerMode && effectiveCustomer && leadOwnerName && (
                <div className="flex items-center justify-between p-2.5 bg-blue-50/90 border border-blue-200/80 rounded-xl text-xs text-blue-950 font-medium animate-in fade-in">
                  <span className="flex items-center gap-1.5 text-blue-800">
                    <User size={14} className="text-blue-600 shrink-0" /> เจ้าของ Lead: <b className="text-blue-900 font-bold underline decoration-blue-300">{leadOwnerName}</b>
                  </span>
                  <span className="text-[10px] text-blue-600 bg-blue-100/90 px-2 py-0.5 rounded-full font-semibold border border-blue-200">
                    ผู้ดูแลในระบบ CRM
                  </span>
                </div>
              )}

              {isNewCustomerMode && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-orange-50/60 rounded-xl border border-orange-200/80 animate-in fade-in duration-200">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      ชื่อลูกค้า (Customer Name) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={walkInName}
                      onChange={e => setWalkInName(e.target.value)}
                      placeholder="เช่น คุณสมชาย รักดี (ลูกค้า Walk-in)"
                      className="w-full text-xs font-bold bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-800 focus:ring-2 focus:ring-orange-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">เบอร์โทรศัพท์ (Phone)</label>
                    <input
                      type="tel"
                      value={walkInPhone}
                      onChange={e => setWalkInPhone(e.target.value)}
                      placeholder="08x-xxx-xxxx"
                      className="w-full text-xs font-bold bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-800 focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Project & Available Plot Selection */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                  <Building2 size={13} className="text-orange-500" /> โครงการที่จอง <span className="text-rose-500">*</span>
                </label>
                <select
                  value={projectName}
                  onChange={(e) => {
                    setProjectName(e.target.value);
                    setPlotId('');
                  }}
                  className="w-full text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white"
                >
                  <option value="">-- เลือกโครงการ --</option>
                  {projects.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="plot-booking-select" className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                  <Home size={13} className="text-orange-500" /> แปลงที่จอง (เฉพาะแปลงว่าง) <span className="text-rose-500">*</span>
                </label>
                <select
                  id="plot-booking-select"
                  aria-label="แปลงที่จอง"
                  value={plotId}
                  disabled={!projectName || loadingPlots}
                  onChange={(e) => setPlotId(e.target.value)}
                  className="w-full text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white disabled:opacity-50"
                >
                  <option value="">
                    {loadingPlots ? 'กำลังโหลดแปลงว่าง...' : availablePlots.length > 0 ? '-- เลือกแปลงที่ว่าง --' : '-- ไม่พบแปลงว่างในโครงการนี้ --'}
                  </option>
                  {availablePlots.map((plot) => (
                    <option key={plot.id} value={plot.id}>
                      {plot.plot_name || `แปลง ${plot.id}`} (แปลงว่าง)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 🌟 1. Construction Information Card Preview (รูปที่ 2 จาก Project Map) */}
            {loadingPlotInfo ? (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 flex flex-col items-center justify-center gap-2 text-slate-400">
                <Loader2 size={24} className="animate-spin text-orange-500" />
                <span className="text-xs font-medium">กำลังโหลดข้อมูลรูปบ้านและความคืบหน้าจากฝ่ายก่อสร้าง...</span>
              </div>
            ) : plotInfo && (
              <div className="bg-gradient-to-br from-indigo-50/90 via-blue-50/60 to-white border border-indigo-100 rounded-2xl p-4 shadow-2xs relative overflow-hidden animate-in fade-in duration-300">
                <div className="flex items-center justify-between mb-3 border-b border-indigo-100/70 pb-2">
                  <h4 className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                    <Pickaxe size={15} className="text-indigo-600" /> 
                    ข้อมูลจากฝ่ายก่อสร้าง (แปลง {plotInfo.plot_name || plotId})
                  </h4>
                  {plotInfo.statusInfo && (
                    <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold ${plotInfo.statusInfo.bg} ${plotInfo.statusInfo.color}`}>
                      {plotInfo.statusInfo.label}
                    </span>
                  )}
                </div>

                {plotInfo.constructionStatusUnavailable && (
                  <p role="alert" className="mb-3 text-xs font-medium text-amber-800">
                    ยังตรวจสอบสถานะเทียบแผนไม่ได้ กรุณาเปิดหน้าต่างใหม่เพื่อลองอีกครั้ง
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  {/* House Picture with Lightbox zoom button */}
                  {(plotInfo.overview_image_url || plotInfo.current_image_url || plotInfo.cover_image) ? (
                    <div 
                      className="sm:col-span-5 aspect-video sm:aspect-4/3 rounded-xl overflow-hidden border border-indigo-200/80 shadow-xs relative group cursor-pointer bg-slate-100"
                      onClick={() => setFullImageUrl(plotInfo.overview_image_url || plotInfo.current_image_url || plotInfo.cover_image)}
                      title="คลิกเพื่อดูรูปขนาดใหญ่"
                    >
                      <img 
                        src={plotInfo.overview_image_url || plotInfo.current_image_url || plotInfo.cover_image} 
                        alt={`รูปหน้าบ้านแปลง ${plotId}`} 
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" 
                      />
                      <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <span className="text-white text-[11px] font-bold bg-black/60 px-2.5 py-1 rounded-full backdrop-blur-xs flex items-center gap-1">
                          <Maximize2 size={12} /> ดูรูปใหญ่
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="sm:col-span-5 aspect-video sm:aspect-4/3 rounded-xl border border-dashed border-indigo-200 bg-indigo-50/50 flex flex-col items-center justify-center text-indigo-300 text-xs">
                      <Home size={28} className="mb-1 text-indigo-400" />
                      <span>ยังไม่มีรูปภาพหน้าบ้าน</span>
                    </div>
                  )}

                  {/* House Details & Construction Progress */}
                  <div className="sm:col-span-7 space-y-3">
                    {/* Progress Bar */}
                    <div>
                      <div className="flex justify-between items-center text-xs mb-1">
                        <span className="font-bold text-indigo-900">ความคืบหน้าก่อสร้าง</span>
                        <span className="font-black text-indigo-700">{plotInfo.progress || 0}%</span>
                      </div>
                      <div className="w-full bg-slate-200/80 rounded-full h-2 overflow-hidden shadow-inner">
                        <div 
                          className="bg-indigo-600 h-full rounded-full transition-all duration-700 ease-out" 
                          style={{ width: `${Math.min(100, Math.max(0, plotInfo.progress || 0))}%` }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="bg-white/90 p-2 rounded-xl border border-indigo-100/80 shadow-2xs">
                        <span className="text-[10px] text-slate-500 font-bold block">แบบบ้าน</span>
                        <span className="font-bold text-indigo-950 truncate block">
                          {plotInfo.house_types?.type_name || plotInfo.house_model || 'แบบบ้านมาตรฐาน'}
                        </span>
                      </div>

                      <div className="bg-white/90 p-2 rounded-xl border border-indigo-100/80 shadow-2xs">
                        <span className="text-[10px] text-slate-500 font-bold block">ขนาดที่ดิน</span>
                        <span className="font-bold text-indigo-950 block">
                          {plotInfo.land_size ? `${plotInfo.land_size} ตร.ว.` : '-'}
                        </span>
                      </div>

                      <div className="col-span-2 bg-white/90 p-2.5 rounded-xl border border-indigo-100/80 shadow-2xs flex items-center justify-between">
                        <div>
                          <span className="text-[10px] text-slate-500 font-bold block">ราคาขายที่ตั้งไว้ในระบบ</span>
                          <span className="font-black text-sm text-emerald-600 font-mono">
                            {plotInfo.selling_price ? `฿${Number(plotInfo.selling_price).toLocaleString('th-TH')}` : 'ยังไม่ระบุราคา'}
                          </span>
                        </div>
                        {plotInfo.sale_status === 'ready_for_sale' ? (
                          <span className="text-[11px] text-emerald-700 font-bold flex items-center gap-1 bg-emerald-50 px-2 py-1 rounded-lg border border-emerald-200">
                            <CheckCircle size={12} /> พร้อมขาย/รอโอน
                          </span>
                        ) : (plotInfo.is_completed || Math.round(plotInfo.progress || 0) === 100) ? (
                          <span className="text-[11px] text-emerald-700 font-bold flex items-center gap-1 bg-emerald-50 px-2 py-1 rounded-lg border border-emerald-200">
                            <CheckCircle size={12} /> ก่อสร้างเสร็จสิ้น
                          </span>
                        ) : (
                          <span className="text-[11px] text-indigo-700 font-bold flex items-center gap-1 bg-indigo-50 px-2 py-1 rounded-lg border border-indigo-200">
                            <Pickaxe size={12} /> อยู่ระหว่างก่อสร้าง
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 🌟 2. 3-Column Project Promotions (Active for current project & floor — frozen on save) */}
            <div className="bg-slate-50/90 p-4 rounded-2xl border border-slate-200 space-y-3.5">
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-200/80 pb-2.5">
                <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Gift size={16} className="text-orange-600" />
                  โปรโมชั่น & ของแถมประจำโครงการ (ดึงเฉพาะโปรที่ยังไม่หมดอายุ)
                </h4>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-bold text-slate-700 bg-white border border-slate-200 px-2.5 py-0.5 rounded-full">
                    {floorCount === 1 ? '🏠 บ้านชั้นเดียว (ตู้เย็น 8.3 คิว)' : '🏡 บ้านสองชั้น (ตู้เย็น 13.1 คิว)'}
                  </span>
                  {!legacyFullCashMode ? (
                    <span className="text-[11px] font-bold text-orange-800 bg-orange-100 border border-orange-200 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                      <Gift size={12} /> โปรหลัก {selectedFreebies.length} รายการ
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                      <Percent size={12} /> เปลี่ยนเป็นส่วนลดเงินสด (ไม่รับของแถม)
                    </span>
                  )}
                </div>
              </div>

              {/* 2A. Floor Toggle + Legacy Full Cash Switch */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 bg-white p-3 rounded-xl border border-slate-200 shadow-2xs items-center">
                <div className="sm:col-span-7">
                  <span className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <Layers size={12} className="text-orange-500" /> แบบบ้านที่ลูกค้าจอง (กรองตู้เย็น & ส่วนลดอัตโนมัติ)
                    </span>
                    {floorCountSource === 'database' && (
                      <span className="text-[10px] text-emerald-600 font-semibold">(ดึงจากแบบบ้าน)</span>
                    )}
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleChangeFloorCount(1)}
                      className={`py-2 px-2 rounded-xl text-[11px] font-black border transition-all cursor-pointer ${
                        floorCount === 1
                          ? 'bg-slate-900 text-amber-300 border-slate-900 shadow-xs'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      🏠 1 ชั้น (8.3 คิว)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChangeFloorCount(2)}
                      className={`py-2 px-2 rounded-xl text-[11px] font-black border transition-all cursor-pointer ${
                        floorCount === 2
                          ? 'bg-slate-900 text-amber-300 border-slate-900 shadow-xs'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      🏡 2 ชั้น (13.1 คิว)
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-5">
                  <span className="block text-[11px] font-bold text-slate-700 mb-1">
                    รูปแบบการรับของแถม
                  </span>
                  <button
                    type="button"
                    onClick={() => setLegacyFullCashMode((prev) => !prev)}
                    className={`w-full py-2 px-2.5 rounded-xl text-[11px] font-black border transition-all cursor-pointer ${
                      legacyFullCashMode
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/50'
                    }`}
                  >
                    {legacyFullCashMode
                      ? '✓ บ้านเปล่า (เปลี่ยนเป็นส่วนลดทั้งหมด)'
                      : '💵 เปลี่ยนเป็นบ้านเปล่า (ไม่รับของแถมเลย)'}
                  </button>
                </div>
              </div>

              {/* 2B. 🔥 Immediate Booking-Day Special Discounts (e.g. จองภายใน 72 ชม. ลดทันที ฿50,000 ตั้งแต่วันจอง) */}
              {activePromosByTier.special
                .filter((p) => p.reward_mode === 'discount_only' && p.discount_timing === 'booking')
                .map((promo) => {
                  const isApplied = (promoChoices[promo.id] ?? 'none') === 'discount';
                  const condText = promo.condition_label || formatConditionLabel(promo.condition_config);
                  return (
                    <div
                      key={promo.id}
                      className={`p-3 rounded-xl border-2 transition-all ${
                        isApplied
                          ? 'bg-gradient-to-r from-rose-50 via-orange-50 to-amber-50 border-rose-400 shadow-xs'
                          : 'bg-white border-slate-200 hover:border-rose-300'
                      }`}
                    >
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isApplied}
                          onChange={(e) =>
                            setPromoChoices((prev) => ({
                              ...prev,
                              [promo.id]: e.target.checked ? 'discount' : 'none',
                            }))
                          }
                          className="mt-0.5 w-4 h-4 rounded text-rose-600 focus:ring-rose-500 cursor-pointer"
                        />
                        <div className="flex-1 min-w-0">
                          <span className="text-xs font-black text-rose-900 flex items-center gap-1.5 flex-wrap">
                            <Flame size={14} className="text-rose-600 shrink-0" />
                            <span>{promo.name}</span>
                            <span className="text-[10px] font-black bg-rose-600 text-white px-2 py-0.5 rounded-full">
                              ลดทันทีวันจอง -฿{Number(promo.discount_amount || 0).toLocaleString('th-TH')}
                            </span>
                          </span>
                          {condText && (
                            <span className="block text-[11px] text-slate-600 font-medium mt-0.5">
                              เงื่อนไข: {condText} — หักออกจากราคาขายสุทธิตั้งแต่วันที่จองทันที
                            </span>
                          )}
                        </div>
                      </label>
                    </div>
                  );
                })}

              {/* 🎁 3-Column Active Promotions (Main + Secondary + Special) */}
              {!legacyFullCashMode && (
                <div className="space-y-3 pt-0.5 animate-in fade-in duration-200">
                  {/* Column 1: โปรโมชั่นหลัก (ของแถมมาตรฐาน — ชื่อของแถม + ห้อง + จำนวน) */}
                  <div className="bg-white p-3 rounded-xl border border-orange-200/90 shadow-2xs space-y-2">
                    <div className="flex items-center justify-between text-xs flex-wrap gap-1.5">
                      <span className="text-slate-900 font-black text-xs flex items-center gap-1.5">
                        🏠 1. โปรโมชั่นหลัก / ของแถมมาตรฐาน ({selectedFreebies.length} รายการ)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={selectAllMasterFreebies}
                          className="text-[10px] font-bold text-blue-700 hover:text-blue-900 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
                        >
                          เลือกทั้งหมด
                        </button>
                        <button
                          type="button"
                          onClick={clearAllFreebies}
                          className="text-[10px] font-bold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 px-2 py-0.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          ล้างทั้งหมด
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                      {activeMainCatalogItems.map((item) => {
                        const isChecked = selectedFreebies.some(f => f.item_name === item.item_name);
                        const currentSelected = selectedFreebies.find(f => f.item_name === item.item_name);
                        const qty = currentSelected?.quantity || item.quantity;

                        return (
                          <div
                            key={item.id}
                            className={`p-2 rounded-lg border text-xs flex items-center justify-between gap-2 transition-all ${
                              isChecked
                                ? 'bg-orange-50/50 border-orange-300 font-bold text-slate-800 shadow-2xs'
                                : 'bg-slate-50/50 border-slate-200 text-slate-500 font-normal hover:border-slate-300'
                            }`}
                          >
                            <label className="flex items-start gap-2 cursor-pointer flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleFreebie(item.room_name, item.item_name, item.quantity)}
                                className="mt-0.5 rounded text-orange-600 focus:ring-orange-500 cursor-pointer"
                              />
                              <div className="min-w-0">
                                <span className="block truncate text-[11px]" title={item.item_name}>
                                  {item.item_name}
                                </span>
                                <span className="block truncate text-[9px] text-slate-500 font-semibold">
                                  ห้อง: {item.room_name}
                                </span>
                              </div>
                            </label>

                            {isChecked && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => updateFreebieQty(item.item_name, -1)}
                                  className="w-5 h-5 rounded bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center justify-center font-bold text-[10px] cursor-pointer"
                                >
                                  -
                                </button>
                                <span className="text-[11px] font-black text-orange-900 w-4 text-center">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateFreebieQty(item.item_name, 1)}
                                  className="w-5 h-5 rounded bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center justify-center font-bold text-[10px] cursor-pointer"
                                >
                                  +
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Custom / Saved Freebies outside Active Main Promotions */}
                    {selectedFreebies.some(f => !activeMainCatalogItems.some(it => it.item_name === f.item_name)) && (
                      <div className="bg-amber-50/50 p-2.5 rounded-xl border border-amber-200 space-y-1.5 mt-2">
                        <span className="text-[11px] font-bold text-amber-900 flex items-center gap-1">
                          <Sparkles size={12} className="text-amber-600" /> รายการของแถมเพิ่มเติม / รายการเดิมของแปลง
                        </span>
                        <div className="space-y-1">
                          {selectedFreebies
                            .filter(f => !activeMainCatalogItems.some(it => it.item_name === f.item_name))
                            .map(customItem => (
                              <div key={customItem.item_name} className="flex items-center justify-between p-1.5 bg-white rounded-lg border border-amber-200 text-xs">
                                <span className="font-bold text-slate-800 text-[11px]">
                                  [{customItem.category}] {customItem.item_name} ({customItem.quantity} ชิ้น)
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removeFreebie(customItem.item_name)}
                                  className="text-rose-500 hover:text-rose-700 p-1 cursor-pointer"
                                  title="ลบรายการนี้"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Column 2: โปรโมชั่นรอง (แลกเป็นส่วนลดได้ หรือ แพ็กเกจเสริมเฉพาะแปลงเช่นบ้านตัวอย่าง) */}
                  {activePromosByTier.secondary.length > 0 && (
                    <div className="bg-amber-50/60 p-3 rounded-xl border border-amber-200 space-y-2">
                      <div className="flex items-center justify-between flex-wrap gap-1">
                        <span className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                          🛋️ 2. โปรโมชั่นรอง{' '}
                          {activePromosByTier.secondary.some((p) => p.reward_mode !== 'items_only')
                            ? '(แลกเป็นส่วนลดได้)'
                            : '(ชุดของแถมเสริม / บ้านตัวอย่าง)'}
                        </span>
                        <span className="text-[10px] font-bold text-amber-800">
                          {activePromosByTier.secondary.some((p) => p.reward_mode !== 'items_only')
                            ? 'เลือกได้ว่าจะรับของแถม หรือไม่เอาแลกเป็นส่วนลด'
                            : 'เลือกกดรับของแถมเฉพาะแปลงที่ร่วมรายการ (ยังไม่เปิดแลกส่วนลด)'}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {activePromosByTier.secondary.map((promo) => {
                          const choice =
                            promoChoices[promo.id] ??
                            (promo.reward_mode === 'items_or_discount' ? 'items' : 'none');
                          const condText = promo.condition_label || formatConditionLabel(promo.condition_config);
                          return (
                            <div
                              key={promo.id}
                              className="bg-white p-2.5 rounded-xl border border-amber-200/90 space-y-2"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs font-black text-slate-900">{promo.name}</p>
                                  {condText && (
                                    <span className="inline-block text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded mt-0.5">
                                      เงื่อนไข: {condText}
                                    </span>
                                  )}
                                  {promo.items.length > 0 && (
                                    <div className="flex flex-wrap gap-1 mt-1">
                                      {promo.items.map((it) => (
                                        <span
                                          key={it.id}
                                          className="text-[10px] font-semibold text-slate-600 bg-slate-50 border border-slate-200 px-1.5 py-0.5 rounded"
                                        >
                                          {it.item_name} ({it.room_name}) ×{it.quantity}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                                  {promo.reward_mode !== 'discount_only' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPromoChoices((prev) => ({ ...prev, [promo.id]: 'items' }))
                                      }
                                      className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black border cursor-pointer transition-all ${
                                        choice === 'items'
                                          ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                      }`}
                                    >
                                      🛋️ รับของแถม
                                    </button>
                                  )}
                                  {(promo.reward_mode === 'items_or_discount' ||
                                    promo.reward_mode === 'discount_only') && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPromoChoices((prev) => ({ ...prev, [promo.id]: 'discount' }))
                                      }
                                      className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black border cursor-pointer transition-all ${
                                        choice === 'discount'
                                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                      }`}
                                    >
                                      💵 ไม่เอาแลกส่วนลด ฿{Number(promo.discount_amount || 0).toLocaleString('th-TH')}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPromoChoices((prev) => ({ ...prev, [promo.id]: 'none' }))
                                    }
                                    className={`px-2 py-1.5 rounded-lg text-[10px] font-bold border cursor-pointer transition-all ${
                                      choice === 'none'
                                        ? 'bg-slate-700 text-white border-slate-700'
                                        : 'bg-white text-slate-400 border-slate-200 hover:text-slate-700'
                                    }`}
                                  >
                                    ไม่รับ
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Column 3: โปรพิเศษ & โปรประจำเดือน (เงื่อนไขโอน / ตู้เย็น 8.3 คิว vs 13.1 คิว / ส่วนลดประจำเดือน) */}
                  {activePromosByTier.special.filter(
                    (p) => !(p.reward_mode === 'discount_only' && p.discount_timing === 'booking')
                  ).length > 0 && (
                    <div className="bg-rose-50/50 p-3 rounded-xl border border-rose-200 space-y-2">
                      <div className="flex items-center justify-between flex-wrap gap-1">
                        <span className="text-xs font-black text-rose-950 flex items-center gap-1.5">
                          🔥 3. โปรพิเศษ & โปรประจำเดือน ({floorCount === 1 ? 'บ้านชั้นเดียว — ตู้เย็น 8.3 คิว' : 'บ้านสองชั้น — ตู้เย็น 13.1 คิว'})
                        </span>
                        <span className="text-[10px] font-bold text-rose-700">
                          เลือกได้ว่าจะรับของแถม หรือ ตีเป็นเงินสด
                        </span>
                      </div>

                      <div className="space-y-2">
                        {activePromosByTier.special
                          .filter(
                            (p) => !(p.reward_mode === 'discount_only' && p.discount_timing === 'booking')
                          )
                          .map((promo) => {
                            const choice = promoChoices[promo.id] ?? 'none';
                            const condText =
                              promo.condition_label || formatConditionLabel(promo.condition_config);
                            return (
                              <div
                                key={promo.id}
                                className="bg-white p-2.5 rounded-xl border border-rose-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  {condText && (
                                    <span className="inline-block text-[10px] font-black text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded mb-0.5">
                                      {condText}
                                    </span>
                                  )}
                                  <p className="text-xs font-extrabold text-slate-900">{promo.name}</p>
                                  {promo.items.length > 0 && (
                                    <div className="flex flex-wrap gap-1 mt-1">
                                      {promo.items.map((it) => (
                                        <span
                                          key={it.id}
                                          className="text-[10px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 px-1.5 py-0.5 rounded"
                                        >
                                          {it.item_name} [{it.room_name}] ×{it.quantity}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {promo.discount_amount > 0 && (
                                    <p className="text-[10px] font-bold text-emerald-700 mt-1">
                                      {promo.reward_mode === 'discount_only'
                                        ? `ส่วนลด ฿${promo.discount_amount.toLocaleString('th-TH')} บาท`
                                        : `ตีเป็นเงินสดได้ ฿${promo.discount_amount.toLocaleString('th-TH')} บาท`}
                                      {' • '}
                                      {promo.discount_timing === 'booking' ? 'ลดทันทีวันจอง' : 'เงื่อนไขวันโอน'}
                                    </p>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0 flex-wrap">
                                  {promo.reward_mode !== 'discount_only' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPromoChoices((prev) => ({ ...prev, [promo.id]: 'items' }))
                                      }
                                      className={`px-2 py-1 rounded-lg text-[10px] font-black border cursor-pointer transition-all ${
                                        choice === 'items'
                                          ? 'bg-orange-500 text-white border-orange-500 shadow-2xs'
                                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                      }`}
                                    >
                                      🎁 รับของแถม
                                    </button>
                                  )}
                                  {(promo.reward_mode === 'items_or_discount' ||
                                    promo.reward_mode === 'discount_only') && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPromoChoices((prev) => ({ ...prev, [promo.id]: 'discount' }))
                                      }
                                      className={`px-2 py-1 rounded-lg text-[10px] font-black border cursor-pointer transition-all ${
                                        choice === 'discount'
                                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                      }`}
                                    >
                                      💵 {promo.reward_mode === 'discount_only' ? 'รับส่วนลด' : 'ตีเป็นเงิน'}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPromoChoices((prev) => ({ ...prev, [promo.id]: 'none' }))
                                    }
                                    className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition-all ${
                                      choice === 'none'
                                        ? 'bg-slate-700 text-white border-slate-700'
                                        : 'bg-white text-slate-400 border-slate-200 hover:text-slate-700'
                                    }`}
                                  >
                                    ไม่รับ
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {/* Add Custom Freebie Form */}
                  {!showAddCustomFreebie ? (
                    <button
                      type="button"
                      onClick={() => setShowAddCustomFreebie(true)}
                      className="w-full py-2 border border-dashed border-slate-300 hover:border-orange-400 text-xs font-bold text-slate-600 hover:text-orange-700 rounded-xl bg-white hover:bg-orange-50/40 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Plus size={14} className="text-orange-500" /> + เพิ่มของแถมพิเศษเพิ่มเติมสำหรับลูกค้ารายนี้
                    </button>
                  ) : (
                    <div className="p-3 bg-orange-50/70 border border-orange-200 rounded-xl space-y-2.5 animate-in fade-in">
                      <div className="flex items-center justify-between text-xs font-bold text-orange-900">
                        <span>ระบุของแถมพิเศษเพิ่มเติม (ชื่อของแถม + ห้อง + จำนวน)</span>
                        <button type="button" onClick={() => setShowAddCustomFreebie(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                          <X size={14} />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-4">
                          <select
                            value={customFreebieCategory}
                            onChange={e => setCustomFreebieCategory(e.target.value)}
                            className="w-full text-xs font-medium bg-white border border-slate-300 rounded-lg px-2.5 py-1.5"
                          >
                            {PROMOTION_ROOM_OPTIONS.map((room) => (
                              <option key={room} value={room}>
                                {room}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-6">
                          <input
                            type="text"
                            value={customFreebieName}
                            onChange={e => setCustomFreebieName(e.target.value)}
                            placeholder="ระบุชื่อของแถม เช่น เครื่องทำน้ำอุ่น, กล้องวงจรปิด"
                            className="w-full text-xs font-bold bg-white border border-slate-300 rounded-lg px-2.5 py-1.5"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="number"
                            min="1"
                            value={customFreebieQty}
                            onChange={e => setCustomFreebieQty(parseInt(e.target.value) || 1)}
                            className="w-full text-xs font-bold bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-center"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAddCustomFreebie(false)}
                          className="px-2.5 py-1 text-xs text-slate-600 bg-white border border-slate-200 rounded-lg cursor-pointer"
                        >
                          ยกเลิก
                        </button>
                        <button
                          type="button"
                          onClick={handleAddCustomFreebie}
                          className="px-3 py-1 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer"
                        >
                          บันทึกรายการนี้
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 💵 Legacy Full Cash Discount (ไม่รับของแถมทุกรายการ เปลี่ยนเป็นส่วนลดเงินสด) */}
              {legacyFullCashMode && (
                <div className="p-4 bg-emerald-50/80 border border-emerald-200 rounded-xl space-y-3 animate-in fade-in duration-200">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                      <DollarSign size={15} className="text-emerald-600" /> ระบุมูลค่าส่วนลดจากการไม่รับของแถมทั้งหมด
                    </span>
                    <span className="text-[10px] font-black text-emerald-800 bg-emerald-200/80 px-2 py-0.5 rounded-md border border-emerald-300">
                      บ้านเปล่า (No Freebies)
                    </span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                      มูลค่าส่วนลดที่จะนำไปหักลดราคาบ้าน (บาท) <span className="text-rose-500">*</span>
                    </label>
                    <CurrencyInput
                      value={freebieDiscount}
                      onValueChange={setFreebieDiscount}
                      placeholder="เช่น 100,000"
                      className="w-full text-sm font-black text-emerald-950 bg-white border-2 border-emerald-300 rounded-xl px-3 py-2 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] text-emerald-800 font-semibold">ยอดด่วน:</span>
                    {['50000', '100000', '150000', '200000'].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setFreebieDiscount(Number(amt).toLocaleString('en-US'))}
                        className="px-2.5 py-1 text-[10px] font-bold bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg transition-colors cursor-pointer"
                      >
                        ฿{Number(amt).toLocaleString()}
                      </button>
                    ))}
                  </div>

                  <p className="text-[10px] text-emerald-800 font-medium">
                    💡 ระบบจะไม่สร้างรายการส่งมอบของแถมในระบบ และนำยอด ฿{rawFreebieDiscount.toLocaleString('th-TH')} บาทนี้ไปคำนวณหักลดราคาบ้านสุทธิให้อัตโนมัติ
                  </p>
                </div>
              )}
            </div>

            {/* 🌟 3. Pricing & Net Selling Price Calculation Section */}
            <div className="bg-slate-50/80 p-4 rounded-2xl border border-slate-200 space-y-3.5">
              <h4 className="text-xs font-bold text-slate-700 flex items-center gap-1.5 border-b border-slate-200/80 pb-2">
                <Receipt size={14} className="text-orange-600" /> ข้อมูลราคาขายและคำนวณราคาหลังหักส่วนลด
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1"><DollarSign size={13} className="text-slate-500" /> ราคาก่อนส่วนลด (บาท) <span className="text-rose-500">*</span></span>
                    {plotInfo?.selling_price && <span className="text-[10px] text-emerald-600 font-semibold">(ดึงจากระบบ)</span>}
                  </label>
                  <CurrencyInput
                    value={listPrice}
                    onValueChange={setListPrice}
                    placeholder="เช่น 2,793,000"
                    className="w-full text-xs font-bold bg-white border border-slate-200 rounded-xl px-3 py-2 text-slate-800 focus:ring-2 focus:ring-orange-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <Tag size={13} className="text-rose-500" /> ส่วนลดโปรโมชั่นเพิ่มเติม (บาท)
                  </label>
                  <CurrencyInput
                    value={discount}
                    onValueChange={setDiscount}
                    placeholder="0"
                    className="w-full text-xs font-bold bg-white border border-slate-200 rounded-xl px-3 py-2 text-rose-700 focus:ring-2 focus:ring-orange-500"
                  />
                </div>
              </div>

              {/* Transparent Breakdown of Immediate Booking-Day Discounts */}
              {promoCalc.bookingDayDiscountsBreakdown.filter((d) => d.tier !== 'manual').length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {promoCalc.bookingDayDiscountsBreakdown
                    .filter((d) => d.tier !== 'manual')
                    .map((item, idx) => (
                      <div
                        key={`${item.tier}-${item.label}-${idx}`}
                        className={`p-2.5 rounded-xl border ${
                          item.tier === 'special'
                            ? 'bg-rose-50 border-rose-200'
                            : item.tier === 'secondary'
                            ? 'bg-amber-50 border-amber-200'
                            : 'bg-emerald-50 border-emerald-200'
                        }`}
                      >
                        <span
                          className={`text-[10px] font-bold block ${
                            item.tier === 'special'
                              ? 'text-rose-700'
                              : item.tier === 'secondary'
                              ? 'text-amber-800'
                              : 'text-emerald-700'
                          }`}
                        >
                          {item.tier === 'special' ? '🔥 ' : item.tier === 'secondary' ? '🛋️ ' : '💵 '}
                          {item.label} (ลดวันจอง)
                        </span>
                        <span
                          className={`font-black ${
                            item.tier === 'special'
                              ? 'text-rose-900'
                              : item.tier === 'secondary'
                              ? 'text-amber-950'
                              : 'text-emerald-900'
                          }`}
                        >
                          -฿{item.amount.toLocaleString('th-TH')} บาท
                        </span>
                      </div>
                    ))}
                </div>
              )}

              {/* 🌟 Dedicated Real-Time Highlight: ราคาหลังหักส่วนลด (ราคาขายจริงสุทธิ) */}
              <div className="p-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm flex flex-wrap items-center justify-between gap-2 animate-in fade-in duration-200">
                <div>
                  <span className="text-[11px] font-bold text-emerald-100 uppercase tracking-wider block">
                    ราคาขายสุทธิหลังหักส่วนลด (Net Price)
                  </span>
                  <span className="text-xs text-emerald-100">
                    {totalDiscount > 0 ? `หักส่วนลดรวมตั้งแต่วันจอง ฿${totalDiscount.toLocaleString('th-TH')} บาท แล้ว` : 'ยังไม่มีการหักส่วนลด'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-xl sm:text-2xl font-black font-mono tracking-tight text-white drop-shadow-xs">
                    ฿{netSellingPrice.toLocaleString('th-TH')}
                  </span>
                  <span className="text-xs font-bold text-emerald-100 ml-1">บาท</span>
                </div>
              </div>

              {/* Conditional Transfer-Day Bonus Summary (kept distinct from Booking-Day Net Price) */}
              {promoCalc.totalTransferConditionDiscount > 0 && (
                <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs flex items-center justify-between gap-2">
                  <span className="font-bold text-blue-900">
                    📅 สิทธิพิเศษ/ส่วนลดเพิ่มเติม ณ วันโอน (ตามเงื่อนไขโอน):
                  </span>
                  <span className="font-black text-blue-800 shrink-0">
                    ฿{promoCalc.totalTransferConditionDiscount.toLocaleString('th-TH')} บาท
                  </span>
                </div>
              )}

              {/* Deposit Field */}
              <div>
                <label className="block text-xs font-bold text-orange-800 mb-1 flex items-center gap-1">
                  <Receipt size={13} className="text-orange-600" /> เงินจองที่รับ (บาท) <span className="text-rose-500">*</span>
                </label>
                <CurrencyInput
                  value={deposit}
                  onValueChange={setDeposit}
                  placeholder="10000"
                  className="w-full text-xs font-extrabold bg-white border-2 border-orange-300 rounded-xl px-3 py-2 text-orange-950 focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>

            {/* Payment Method & Contract Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                  <CreditCard size={13} className="text-indigo-500" /> วิธีการชำระเงิน <span className="text-rose-500">*</span>
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  className="w-full text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white"
                >
                  <option value="mortgage">🏦 ยื่นกู้ธนาคาร (Mortgage)</option>
                  <option value="cash">💵 ชำระเงินสด / โอนเงิน (Cash)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                  <Calendar size={13} className="text-emerald-500" /> กำหนดวันทำสัญญาจะซื้อจะขาย
                </label>
                <input
                  type="date"
                  value={contractDueDate}
                  onChange={(e) => setContractDueDate(e.target.value)}
                  className="w-full text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white"
                />
              </div>
            </div>

            {/* Sales Closer */}
            <div className="bg-slate-50/90 p-3.5 rounded-2xl border border-slate-200/80 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <User size={13} className="text-slate-600" /> Sales ผู้ปิดการขาย / ผู้บันทึกสัญญา <span className="text-rose-500">*</span>
                </label>
                {ownerSource === 'current_user' && (
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100/80 border border-emerald-200 px-2 py-0.5 rounded-full flex items-center gap-1 animate-in fade-in">
                    <Sparkles size={11} className="text-emerald-600" /> ผู้ใช้ที่ล็อกอินอยู่ (คุณ)
                  </span>
                )}
                {ownerSource === 'manual' && (
                  <span className="text-[10px] font-bold text-amber-700 bg-amber-100/80 border border-amber-200 px-2 py-0.5 rounded-full animate-in fade-in">
                    ระบุผู้ปิดการขายกำหนดเอง
                  </span>
                )}
              </div>
              <select
                value={agentName}
                onChange={(e) => {
                  setAgentName(e.target.value);
                  setOwnerSource('manual');
                }}
                className="w-full text-xs font-bold bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500 shadow-2xs"
              >
                {salesOwners.length > 0 ? (
                  <>
                    {salesOwners.map(o => (
                      <option key={o.userId} value={o.displayName}>{o.displayName}</option>
                    ))}
                  </>
                ) : (
                  <option value="" disabled>ไม่พบพนักงานฝ่ายขาย</option>
                )}
              </select>
              <div className="text-[10px] text-slate-500 font-medium flex items-center justify-between flex-wrap gap-1">
                <span>บันทึกชื่อผู้ใช้งานที่ปิดยอดจองนี้ (สามารถเลือกเปลี่ยนชื่อได้หากปิดการขายแทน)</span>
                {leadOwnerName && leadOwnerName !== agentName && (
                  <span className="text-blue-700 font-semibold bg-blue-50 border border-blue-200/60 px-1.5 py-0.5 rounded">
                    Lead เดิม: {leadOwnerName}
                  </span>
                )}
              </div>
            </div>

            {/* Special Notes / Promotion */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                <FileText size={13} className="text-slate-500" /> หมายเหตุ / ของแถม / เงื่อนไขพิเศษ
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ระบุโปรโมชั่น เช่น ฟรีค่าโอน, แอร์ 2 เครื่อง, ของแถมตามใบจอง..."
                className="w-full text-xs font-normal bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white"
              />
            </div>
          </form>

          {/* Sticky Footer Actions */}
          <div className="sticky bottom-0 z-20 px-5 sm:px-6 py-3.5 border-t border-slate-100 bg-slate-50/95 backdrop-blur-sm flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 transition-colors disabled:opacity-50 cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              form="booking-form"
              disabled={isSubmitting}
              className="px-5 py-2 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-xl shadow-sm transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  กำลังบันทึกการจอง...
                </>
              ) : (
                <>
                  <CheckCircle2 size={14} />
                  ยืนยันการจองแปลง
                </>
              )}
            </button>
          </div>
        </div>
      </SalesOverlay>

      {/* 🌟 Lightbox Image Zoom Modal */}
      {fullImageUrl && (
        <SalesOverlay
          className="fixed inset-0 z-[400] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setFullImageUrl(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh] bg-transparent rounded-2xl overflow-hidden shadow-2xl flex flex-col items-center">
            <button
              type="button"
              onClick={() => setFullImageUrl(null)}
              className="absolute top-3 right-3 p-2 text-white bg-black/60 hover:bg-black/80 rounded-full transition-colors cursor-pointer z-10"
              aria-label="ปิดรูปภาพ"
            >
              <X size={20} />
            </button>
            <img 
              src={fullImageUrl} 
              alt="รูปหน้าบ้านขนาดใหญ่" 
              className="max-h-[85vh] w-auto object-contain rounded-xl shadow-2xl" 
            />
          </div>
        </SalesOverlay>
      )}
    </>
  );
}
