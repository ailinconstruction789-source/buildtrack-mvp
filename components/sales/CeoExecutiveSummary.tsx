"use client";

import React, { useMemo, useState, useEffect } from 'react';
import { X, Settings2, Check, ChevronRight, ArrowUpRight, Info } from 'lucide-react';
import SalesOverlay from './SalesOverlay';

export interface CeoPlotItem {
  key?: string;
  plotId?: string;
  plotName: string;
  projectName: string;
  houseModel?: string;
  customerName?: string;
  phone?: string;
  agentName?: string;
  price: number;
  landOfficePrice?: number | null;
  appraisalPrice?: number;
  monthlyRent?: number;
  dateLabel?: string;
  dateValue?: string;
  expectedTransferDate?: string | null;
  statusLabel?: string;
  statusTone?: 'emerald' | 'amber' | 'teal' | 'cyan' | 'slate';
  programKey?: string;
  programLabel?: string;
}

export interface CeoProjectStat {
  total: number;
  transferred: number;
  waiting: number;
  available: number;
  rented?: number;
  transVal: number;
  waitVal: number;
  availVal: number;
  rentVal?: number;
  baseVal?: number;
  transAppraisal: number;
  waitAppraisal: number;
}

export interface CeoWeekDiff {
  pct: number;
  text: string;
  type: 'increase' | 'decrease' | 'neutral';
}

export interface CeoFunnelSummaryData {
  selectedMonth: string;
  leadsAcc: number;
  viewsAcc: number;
  surveysAcc: number;
  bookedAccCount: number;
  bookedAccBuy: number;
  bookedAccRent: number;
  cancelAccCount: number;
  cancelAccSameYearCount: number;
  cancelAccCrossYearCount: number;
  leadsAccList: any[];
  viewsAccList: any[];
  bookedAccItems: any[];
  bookedAccBuyItems: any[];
  bookedAccRentItems: any[];
  cancelAccItems: any[];
  leadsMonth: any[];
  viewsMonth: any[];
  surveysMonth: number;
  bookedMonthCount: number;
  bookedMonthBuy: number;
  bookedMonthRent: number;
  cancelMonthCount: number;
  cancelMonthSameYearCount: number;
  cancelMonthCrossYearCount: number;
  bookedMonthItems: any[];
  bookedMonthBuyItems: any[];
  bookedMonthRentItems: any[];
  cancelMonthItems: any[];
  currentWeek: { label: string; prevLabel: string };
  leadsWeek: any[];
  leadsPrevWeek: any[];
  leadsWeekDiff: CeoWeekDiff;
  viewsWeek: any[];
  viewsPrevWeek: any[];
  surveysWeek: number;
  surveysPrevWeek: number;
  viewsWeekDiff: CeoWeekDiff;
}

export interface CeoExecutiveSummaryProps {
  selectedYear: string;
  selectedDateStr: string;
  selectedProjectFilter: string | null;
  activeProjects: [string, CeoProjectStat][];
  sumYearTotalVal: number;
  sumYearTotalCnt: number;
  sumYearTransCnt: number;
  sumYearTransVal: number;
  sumYearTransAppraisal: number;
  sumYearWaitCnt: number;
  sumYearWaitVal: number;
  sumYearWaitAppraisal: number;
  sumRentedCnt: number;
  sumRentedVal: number;
  sumAvailCnt: number;
  sumAvailVal: number;
  sumYearSalesCnt: number;
  sumYearSalesVal: number;
  sumYearSalesAppraisal: number;
  ytdTransferredItems: CeoPlotItem[];
  ytdWaitingItems: CeoPlotItem[];
  ytdAvailableItems: CeoPlotItem[];
  ytdRentContractedItems: CeoPlotItem[];
  ytdRentPendingItems: CeoPlotItem[];
  ytdAllHouseItems: CeoPlotItem[];
  funnel?: CeoFunnelSummaryData;
  onOpenDrilldown?: (
    type: 'leads' | 'visits' | 'bookings' | 'cancellations' | 'plots',
    title: string,
    subtitle: string,
    items: any[]
  ) => void;
  onOpenPlotsDrilldown: (title: string, subtitle: string, items: CeoPlotItem[]) => void;
  onOpenTotalBreakdown: () => void;
  cacheUserScope?: string;
}

type CeoTab = 'overview' | 'monthly' | 'quarterly' | 'project';
type TransferScopeFilter = 'transferred' | 'with_scheduled';

interface TransferPlanTargets {
  units: number;
  millionBaht: number;
}

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

const QUARTER_META = [
  { key: 'Q1', label: 'Q1', sub: 'ม.ค.–มี.ค.', months: [0, 1, 2] },
  { key: 'Q2', label: 'Q2', sub: 'เม.ย.–มิ.ย.', months: [3, 4, 5] },
  { key: 'Q3', label: 'Q3', sub: 'ก.ค.–ก.ย.', months: [6, 7, 8] },
  { key: 'Q4', label: 'Q4', sub: 'ต.ค.–ธ.ค.', months: [9, 10, 11] },
];

const DEFAULT_TARGETS: TransferPlanTargets = {
  units: 100,
  millionBaht: 300,
};

function getTargetStorageKey(yearKey: string, scope?: string) {
  const safeScope = (scope || 'default').trim() || 'default';
  return `buildtrack:ceo-transfer-target:v1:${safeScope}:${yearKey}`;
}

function loadTargets(yearKey: string, scope?: string): TransferPlanTargets {
  if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_TARGETS;
  try {
    const raw = window.localStorage.getItem(getTargetStorageKey(yearKey, scope));
    if (!raw) return DEFAULT_TARGETS;
    const parsed = JSON.parse(raw);
    const units = Number(parsed?.units);
    const millionBaht = Number(parsed?.millionBaht);
    if (Number.isFinite(units) && units > 0 && Number.isFinite(millionBaht) && millionBaht > 0) {
      return { units: Math.round(units), millionBaht: Number(millionBaht.toFixed(2)) };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_TARGETS;
}

function saveTargets(yearKey: string, targets: TransferPlanTargets, scope?: string) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(getTargetStorageKey(yearKey, scope), JSON.stringify(targets));
  } catch {
    // ignore storage errors
  }
}

function toThaiBuddhistYear(adYear: string | number): number {
  const n = Number(adYear);
  if (!Number.isFinite(n)) return new Date().getFullYear() + 543;
  return n > 2400 ? n : n + 543;
}

export function formatThaiSnapshotDate(isoDateStr: string): string {
  if (!isoDateStr) return '-';
  const parts = isoDateStr.split('-');
  if (parts.length !== 3) return isoDateStr;
  const y = Number(parts[0]);
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d) || m < 0 || m > 11) {
    return isoDateStr;
  }
  return `${d} ${THAI_MONTHS_SHORT[m]} ${toThaiBuddhistYear(y)}`;
}

function formatMillions(val: number): string {
  const m = val / 1_000_000;
  return m.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatBahtInt(val: number): string {
  return Math.round(val || 0).toLocaleString('th-TH');
}

function formatRentBaht(val: number): string {
  const rounded = Math.round((val || 0) * 100) / 100;
  const hasDecimals = Math.abs(rounded - Math.round(rounded)) > 0.001;
  return rounded.toLocaleString('th-TH', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

function getItemAppraisal(item: CeoPlotItem): number {
  if (Number(item.appraisalPrice) > 0) return Number(item.appraisalPrice);
  if (Number(item.landOfficePrice) > 0) return Number(item.landOfficePrice);
  return Number(item.price || 0);
}

function getDateMonthIndex(dateStr?: string | null, yearFilter?: string): number | null {
  if (!dateStr || dateStr === '-') return null;
  const clean = String(dateStr).split('T')[0];
  const parts = clean.split('-');
  if (parts.length < 2) return null;
  if (yearFilter && parts[0] !== yearFilter) return null;
  const m = Number(parts[1]) - 1;
  if (!Number.isFinite(m) || m < 0 || m > 11) return null;
  return m;
}

function formatShortThaiDay(dateStr?: string | null): string {
  if (!dateStr || dateStr === '-') return '-';
  const clean = String(dateStr).split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (!Number.isFinite(m) || !Number.isFinite(d) || m < 0 || m > 11) return clean;
  return `${d} ${THAI_MONTHS_SHORT[m]}`;
}

export default function CeoExecutiveSummary({
  selectedYear,
  selectedDateStr,
  selectedProjectFilter,
  activeProjects,
  sumYearTotalVal,
  sumYearTotalCnt,
  sumYearTransCnt,
  sumYearTransVal,
  sumYearTransAppraisal,
  sumYearWaitCnt,
  sumYearWaitVal,
  sumYearWaitAppraisal,
  sumRentedCnt,
  sumRentedVal,
  sumAvailCnt,
  sumAvailVal,
  sumYearSalesCnt,
  sumYearSalesVal,
  sumYearSalesAppraisal,
  ytdTransferredItems,
  ytdWaitingItems,
  ytdAvailableItems,
  ytdRentContractedItems,
  ytdRentPendingItems,
  ytdAllHouseItems,
  funnel,
  onOpenDrilldown,
  onOpenPlotsDrilldown,
  onOpenTotalBreakdown,
  cacheUserScope,
}: CeoExecutiveSummaryProps) {
  const [activeTab, setActiveTab] = useState<CeoTab>('overview');
  const [funnelPeriod, setFunnelPeriod] = useState<'month' | 'year'>('month');
  const [analysisScope, setAnalysisScope] = useState<TransferScopeFilter>('transferred');
  const [analysisProject, setAnalysisProject] = useState<string>('all');
  const [analysisTimeFilter, setAnalysisTimeFilter] = useState<string>('all');

  const thaiYear = toThaiBuddhistYear(selectedYear);
  const nextThaiYear = thaiYear + 1;
  const nextYearKey = String(nextThaiYear);

  // Customizable annual transfer target (persisted in localStorage)
  const [targets, setTargets] = useState<TransferPlanTargets>(() => loadTargets(nextYearKey, cacheUserScope));
  const [isEditingTargets, setIsEditingTargets] = useState(false);
  const [draftUnits, setDraftUnits] = useState(String(targets.units));
  const [draftMillions, setDraftMillions] = useState(String(targets.millionBaht));

  useEffect(() => {
    const loaded = loadTargets(nextYearKey, cacheUserScope);
    setTargets(loaded);
    setDraftUnits(String(loaded.units));
    setDraftMillions(String(loaded.millionBaht));
  }, [nextYearKey, cacheUserScope]);

  // Sync local analysis project filter when global project filter changes
  useEffect(() => {
    setAnalysisProject(selectedProjectFilter || 'all');
  }, [selectedProjectFilter]);

  // Lightweight executive dialogs (matching reference site's <dialog> drill-downs)
  const [ceoModal, setCeoModal] = useState<
    | null
    | { kind: 'portfolio' }
    | { kind: 'transfers' }
    | { kind: 'plan' }
    | { kind: 'rentals' }
    | { kind: 'analysis_row'; title: string; subtitle: string; items: CeoPlotItem[] }
  >(null);

  // Waiting plots that are scheduled to transfer within selectedYear (e.g., นัดโอนปลายปีนี้)
  const scheduledInSelectedYearItems = useMemo(() => {
    return (ytdWaitingItems || []).filter((item) => {
      const exp = item.expectedTransferDate || (item.dateLabel === 'คาดโอน' ? item.dateValue : null);
      return Boolean(exp && String(exp).startsWith(selectedYear));
    });
  }, [ytdWaitingItems, selectedYear]);

  const scheduledInYearCnt = scheduledInSelectedYearItems.length;
  const scheduledInYearVal = useMemo(
    () => scheduledInSelectedYearItems.reduce((sum, i) => sum + Number(i.price || 0), 0),
    [scheduledInSelectedYearItems]
  );
  const scheduledInYearAppraisal = useMemo(
    () => scheduledInSelectedYearItems.reduce((sum, i) => sum + getItemAppraisal(i), 0),
    [scheduledInSelectedYearItems]
  );

  // Hero Headline Metrics (mirrors reference site: if scheduled transfers exist in year -> คาดการณ์โอนปี, else โอนแล้วปี)
  const hasScheduledInYear = scheduledInYearCnt > 0;
  const heroTransferCnt = hasScheduledInYear ? sumYearTransCnt + scheduledInYearCnt : sumYearTransCnt;
  const heroTransferVal = hasScheduledInYear ? sumYearTransVal + scheduledInYearVal : sumYearTransVal;
  const heroTransferAppraisal = hasScheduledInYear
    ? sumYearTransAppraisal + scheduledInYearAppraisal
    : sumYearTransAppraisal;

  // Portfolio Donut segments (4 statuses: โอนแล้ว, รอโอน, บ้านเช่า, บ้านว่าง)
  const donutGradient = useMemo(() => {
    const total = sumYearTransCnt + sumYearWaitCnt + sumRentedCnt + sumAvailCnt;
    if (total <= 0) return 'conic-gradient(#dfe7f1 0% 100%)';
    const p1 = (sumYearTransCnt / total) * 100;
    const p2 = p1 + (sumYearWaitCnt / total) * 100;
    const p3 = p2 + (sumRentedCnt / total) * 100;
    return `conic-gradient(#255fd0 0% ${p1.toFixed(2)}%, #f4ae39 ${p1.toFixed(2)}% ${p2.toFixed(2)}%, #10af99 ${p2.toFixed(2)}% ${p3.toFixed(2)}%, #96b9ef ${p3.toFixed(2)}% 100%)`;
  }, [sumYearTransCnt, sumYearWaitCnt, sumRentedCnt, sumAvailCnt]);

  // Next-year Transfer Plan calculations
  const sellableStockCnt = sumYearWaitCnt + sumAvailCnt;
  const sellableStockVal = sumYearWaitVal + sumAvailVal;
  const targetValBaht = targets.millionBaht * 1_000_000;
  const waitUnitPct = targets.units > 0 ? Math.min(100, (sumYearWaitCnt / targets.units) * 100) : 0;
  const waitValPct = targetValBaht > 0 ? Math.min(100, (sumYearWaitVal / targetValBaht) * 100) : 0;
  const remainingUnitsFromWait = Math.max(0, targets.units - sumYearWaitCnt);
  const remainingValFromWait = Math.max(0, targetValBaht - sumYearWaitVal);
  const unitsGapAfterSellable = Math.max(0, targets.units - sellableStockCnt);

  // Rental Income Summary (Monthly)
  const rentalSummary = useMemo(() => {
    const activeItems = ytdRentContractedItems || [];
    const pendingItems = ytdRentPendingItems || [];
    const totalMonthlyRent = activeItems.reduce((sum, item) => sum + Number(item.monthlyRent || 0), 0);
    const pricedRentalCount = activeItems.filter((item) => Number(item.monthlyRent || 0) > 0).length;
    const avgMonthlyRent = pricedRentalCount > 0 ? totalMonthlyRent / pricedRentalCount : 0;
    return {
      activeItems,
      pendingItems,
      allItems: [...activeItems, ...pendingItems],
      totalMonthlyRent,
      annualizedRent: totalMonthlyRent * 12,
      avgMonthlyRent,
      pricedRentalCount,
    };
  }, [ytdRentContractedItems, ytdRentPendingItems]);

  // Analysis tabs dataset (Monthly / Quarterly / By Project)
  const analysisProjectOptions = useMemo(() => {
    const names = new Set<string>();
    (activeProjects || []).forEach(([name]) => names.add(name));
    (ytdTransferredItems || []).forEach((i) => i.projectName && i.projectName !== '-' && names.add(i.projectName));
    (ytdWaitingItems || []).forEach((i) => i.projectName && i.projectName !== '-' && names.add(i.projectName));
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));
  }, [activeProjects, ytdTransferredItems, ytdWaitingItems]);

  const analysisDataset = useMemo(() => {
    const baseItems: (CeoPlotItem & { _isScheduled?: boolean; _monthIdx: number | null })[] = [];

    (ytdTransferredItems || []).forEach((item) => {
      if (analysisProject !== 'all' && item.projectName !== analysisProject) return;
      const mIdx = getDateMonthIndex(item.dateValue, selectedYear);
      baseItems.push({ ...item, _isScheduled: false, _monthIdx: mIdx });
    });

    if (analysisScope === 'with_scheduled') {
      (ytdWaitingItems || []).forEach((item) => {
        if (analysisProject !== 'all' && item.projectName !== analysisProject) return;
        const expDate = item.expectedTransferDate || (item.dateLabel === 'คาดโอน' ? item.dateValue : null);
        const mIdx = getDateMonthIndex(expDate, selectedYear);
        // For Monthly/Quarterly tabs, include waiting plots scheduled in selectedYear; for Project tab include all waiting plots
        if (activeTab === 'project' || mIdx !== null) {
          baseItems.push({ ...item, _isScheduled: true, _monthIdx: mIdx });
        }
      });
    }

    // Apply time filter on Project tab
    const timeFilteredItems =
      activeTab === 'project' && analysisTimeFilter !== 'all'
        ? baseItems.filter((item) => {
            if (analysisTimeFilter.startsWith('Q')) {
              const q = QUARTER_META.find((qm) => qm.key === analysisTimeFilter);
              return q ? item._monthIdx !== null && q.months.includes(item._monthIdx) : true;
            }
            if (analysisTimeFilter.startsWith('M')) {
              const targetM = Number(analysisTimeFilter.slice(1));
              return item._monthIdx === targetM;
            }
            return true;
          })
        : baseItems;

    const totalCount = timeFilteredItems.length;
    const totalSale = timeFilteredItems.reduce((sum, i) => sum + Number(i.price || 0), 0);
    const totalTd = timeFilteredItems.reduce((sum, i) => sum + getItemAppraisal(i), 0);

    // Monthly rows (12 months)
    const monthlyRows = THAI_MONTHS_SHORT.map((label, mIdx) => {
      const items = baseItems.filter((i) => i._monthIdx === mIdx);
      const count = items.length;
      const sale = items.reduce((s, i) => s + Number(i.price || 0), 0);
      const td = items.reduce((s, i) => s + getItemAppraisal(i), 0);
      return { key: `M${mIdx}`, label, sub: '', count, sale, td, items };
    });

    // Quarterly rows (Q1-Q4)
    const quarterlyRows = QUARTER_META.map((q) => {
      const items = baseItems.filter((i) => i._monthIdx !== null && q.months.includes(i._monthIdx));
      const count = items.length;
      const sale = items.reduce((s, i) => s + Number(i.price || 0), 0);
      const td = items.reduce((s, i) => s + getItemAppraisal(i), 0);
      return { key: q.key, label: q.label, sub: q.sub, count, sale, td, items };
    });

    // Project rows
    const projectMap = new Map<string, typeof timeFilteredItems>();
    analysisProjectOptions.forEach((p) => {
      if (analysisProject === 'all' || analysisProject === p) {
        projectMap.set(p, []);
      }
    });
    timeFilteredItems.forEach((item) => {
      const pName = item.projectName || 'ไม่ระบุโครงการ';
      if (!projectMap.has(pName)) projectMap.set(pName, []);
      projectMap.get(pName)!.push(item);
    });
    const projectRows = Array.from(projectMap.entries())
      .map(([projName, items]) => {
        const count = items.length;
        const sale = items.reduce((s, i) => s + Number(i.price || 0), 0);
        const td = items.reduce((s, i) => s + getItemAppraisal(i), 0);
        return { key: projName, label: projName, sub: '', count, sale, td, items };
      })
      .filter((r) => r.count > 0 || analysisProject !== 'all')
      .sort((a, b) => b.sale - a.sale || b.count - a.count);

    const activeRows =
      activeTab === 'monthly'
        ? monthlyRows
        : activeTab === 'quarterly'
        ? quarterlyRows
        : projectRows;

    const maxSale = Math.max(1, ...activeRows.map((r) => r.sale));

    // Count items without dated month in selectedYear (for transparent footnote)
    const undatedCount = baseItems.filter((i) => i._monthIdx === null).length;

    return {
      totalCount,
      totalSale,
      totalTd,
      rows: activeRows,
      maxSale,
      undatedCount,
    };
  }, [
    ytdTransferredItems,
    ytdWaitingItems,
    analysisScope,
    analysisProject,
    analysisTimeFilter,
    activeTab,
    selectedYear,
    analysisProjectOptions,
  ]);

  const handleSaveTargets = (e: React.FormEvent) => {
    e.preventDefault();
    const u = Math.max(1, Math.round(Number(draftUnits) || DEFAULT_TARGETS.units));
    const m = Math.max(1, Number(draftMillions) || DEFAULT_TARGETS.millionBaht);
    const next = { units: u, millionBaht: Number(m.toFixed(2)) };
    setTargets(next);
    saveTargets(nextYearKey, next, cacheUserScope);
    setIsEditingTargets(false);
  };

  const statusRows = [
    {
      key: 'transferred',
      label: 'โอนแล้ว',
      color: '#255fd0',
      count: sumYearTransCnt,
      value: sumYearTransVal,
      onClick: () =>
        onOpenPlotsDrilldown(
          `โอนแล้ว ปี ${thaiYear} (${selectedYear})`,
          `รวม ${sumYearTransCnt} หลัง • ราคาขาย ฿${formatBahtInt(sumYearTransVal)} • ยอด ทด. ฿${formatBahtInt(sumYearTransAppraisal)}`,
          ytdTransferredItems
        ),
    },
    {
      key: 'waiting',
      label: 'รอโอน',
      color: '#f4ae39',
      count: sumYearWaitCnt,
      value: sumYearWaitVal,
      onClick: () =>
        onOpenPlotsDrilldown(
          `บ้านรอโอนกรรมสิทธิ์ ปี ${thaiYear} (${selectedYear})`,
          `รวม ${sumYearWaitCnt} หลัง • ราคาขาย ฿${formatBahtInt(sumYearWaitVal)} • ยอด ทด. ฿${formatBahtInt(sumYearWaitAppraisal)}`,
          ytdWaitingItems
        ),
    },
    {
      key: 'rented',
      label: 'บ้านเช่า',
      color: '#10af99',
      count: sumRentedCnt,
      value: sumRentedVal,
      onClick: () =>
        onOpenPlotsDrilldown(
          `พอร์ตบ้านเช่า ปี ${thaiYear} (${selectedYear})`,
          `รวม ${sumRentedCnt} หลัง • มูลค่าบ้าน ฿${formatBahtInt(sumRentedVal)} • ค่าเช่ารวม ฿${formatRentBaht(rentalSummary.totalMonthlyRent)}/เดือน`,
          rentalSummary.allItems
        ),
    },
    {
      key: 'available',
      label: 'บ้านว่าง',
      color: '#96b9ef',
      count: sumAvailCnt,
      value: sumAvailVal,
      onClick: () =>
        onOpenPlotsDrilldown(
          'รายการบ้านว่างพร้อมขาย/เช่า',
          `บ้านว่างทั้งหมด ${sumAvailCnt} หลัง • มูลค่ารวม ฿${formatBahtInt(sumAvailVal)}`,
          ytdAvailableItems
        ),
    },
  ];

  const tabs: { id: CeoTab; label: string }[] = [
    { id: 'overview', label: 'ภาพรวม' },
    { id: 'monthly', label: 'รายเดือน' },
    { id: 'quarterly', label: 'รายไตรมาส' },
    { id: 'project', label: 'รายโครงการ' },
  ];

  return (
    <section
      aria-label="สรุปภาพรวมผู้บริหาร"
      data-testid="ceo-executive-summary"
      className="space-y-4 sm:space-y-5 tabular-nums text-[#132c50]"
    >
      {/* Page Title & Context Row */}
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 px-0.5">
        <h2 className="text-[22px] sm:text-[28px] font-bold tracking-tight text-[#132c50] leading-tight">
          ภาพรวมธุรกิจไอลิน
        </h2>
        <div className="text-xs sm:text-sm font-medium text-[#60728b]">
          {selectedProjectFilter ? selectedProjectFilter : 'ทุกโครงการ'} / บริษัท สมสมัยพร็อพเพอร์ตี้ จำกัด
        </div>
      </div>

      {/* Segmented 4-Tab Bar */}
      <div
        role="tablist"
        aria-label="มุมมองสรุปผู้บริหาร"
        className="grid grid-cols-4 bg-[#e3eaf5] p-1 rounded-[13px] gap-1"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`py-2 sm:py-2.5 px-2 rounded-[10px] text-xs sm:text-[15px] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37] ${
                isActive
                  ? 'bg-white text-[#154eb3] font-bold shadow-[0_2px_6px_rgba(18,52,87,0.08)]'
                  : 'text-[#4c607a] font-semibold hover:text-[#132c50]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: OVERVIEW (ภาพรวม)                                          */}
      {/* ================================================================= */}
      {activeTab === 'overview' && (
        <div className="space-y-4 sm:space-y-[18px]">
          {/* 1. Navy Hero KPI Banner (3 clickable executive metrics) */}
          <div
            className="relative overflow-hidden rounded-[19px] text-white px-5 py-5 sm:px-7 sm:py-6 shadow-[0_6px_22px_rgba(16,40,79,0.16)]"
            style={{ background: 'linear-gradient(110deg, #10284f, #164793 75%, #2061aa)' }}
          >
            {/* Architectural line-art SVG watermark */}
            <svg
              aria-hidden="true"
              viewBox="0 0 260 150"
              className="pointer-events-none absolute right-2 bottom-0 w-56 sm:w-64 h-auto opacity-[0.18]"
              fill="none"
              stroke="white"
              strokeWidth="1.5"
            >
              <path d="M18 148V56L116 14L242 62V148" />
              <path d="M44 148V68H184V148" />
              <path d="M78 68V148M112 68V148M148 68V148" />
              <path d="M44 96H184M44 122H184" />
              <path d="M196 148V82H232V148" />
              <path d="M116 14V68" />
            </svg>

            <div className="relative z-10 grid grid-cols-2 sm:grid-cols-[1.2fr_1fr_1fr] gap-4 sm:gap-0">
              {/* KPI 1: มูลค่าบ้านทั้งหมด */}
              <button
                type="button"
                onClick={() => setCeoModal({ kind: 'portfolio' })}
                className="col-span-2 sm:col-span-1 text-left sm:pr-6 pb-4 sm:pb-0 border-b sm:border-b-0 sm:border-r border-white/25 hover:opacity-95 transition-opacity cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37] rounded-lg"
              >
                <div className="text-xs sm:text-[13px] font-medium text-[#d5e6ff] flex items-center gap-1">
                  <span>มูลค่าบ้านทั้งหมด</span>
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-80 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                </div>
                <div className="mt-1.5 flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-[32px] sm:text-[36px] font-bold tracking-tight leading-none">
                    {formatMillions(sumYearTotalVal)}
                  </span>
                  <span className="text-sm sm:text-base font-semibold text-[#e6f0ff]">ล้านบาท</span>
                </div>
                <div className="mt-2 text-xs text-[#d5e6ff]">
                  {sumYearTotalCnt.toLocaleString('th-TH')} หลัง รวมทั้ง 4 สถานะ
                </div>
              </button>

              {/* KPI 2: โอนแล้ว / คาดการณ์โอนปีนี้ */}
              <button
                type="button"
                onClick={() => setCeoModal({ kind: 'transfers' })}
                className="text-left sm:px-6 pr-3 border-r border-white/25 hover:opacity-95 transition-opacity cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37] rounded-lg"
              >
                <div className="text-xs sm:text-[13px] font-medium text-[#d5e6ff] flex items-center gap-1">
                  <span>{hasScheduledInYear ? `คาดการณ์โอนปี ${thaiYear}` : `โอนแล้วปี ${thaiYear}`}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-80 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                </div>
                <div className="mt-1.5 flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-[26px] sm:text-[36px] font-bold tracking-tight leading-none">
                    {heroTransferCnt.toLocaleString('th-TH')}
                  </span>
                  <span className="text-sm sm:text-base font-semibold text-[#e6f0ff]">หลัง</span>
                </div>
                <div className="mt-2 text-xs text-[#d5e6ff]">
                  ราคาขาย {formatMillions(heroTransferVal)} ล้านบาท
                </div>
              </button>

              {/* KPI 3: ยอด ทด. */}
              <button
                type="button"
                onClick={() => setCeoModal({ kind: 'transfers' })}
                className="text-left sm:pl-6 pl-2 hover:opacity-95 transition-opacity cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37] rounded-lg"
              >
                <div className="text-xs sm:text-[13px] font-medium text-[#d5e6ff] flex items-center gap-1">
                  <span>{hasScheduledInYear ? 'ยอด ทด. รวมนัดโอน' : `ยอด ทด. ปี ${thaiYear}`}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-80 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                </div>
                <div className="mt-1.5 flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-[26px] sm:text-[36px] font-bold tracking-tight leading-none">
                    {formatMillions(heroTransferAppraisal)}
                  </span>
                  <span className="text-sm sm:text-base font-semibold text-[#e6f0ff]">ล้านบาท</span>
                </div>
                <div className="mt-2 text-xs text-[#d5e6ff]">
                  {hasScheduledInYear
                    ? `โอนแล้ว ${sumYearTransCnt} + นัดโอน ${scheduledInYearCnt} หลัง`
                    : `โอนแล้ว ${sumYearTransCnt} หลัง • รอโอน ${sumYearWaitCnt} หลัง`}
                </div>
              </button>
            </div>
          </div>

          {/* 2. Primary 2-Column Analytical Grid: สถานะบ้าน & แผนโอนปีถัดไป */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.18fr_1fr] gap-4 sm:gap-[18px]">
            {/* LEFT CARD: สถานะบ้าน (Donut + 4 status rows + รอโอน+บ้านว่าง callout) */}
            <div className="bg-white rounded-[18px] border border-[#dfe7f1] p-5 sm:p-[23px] shadow-[0_3px_9px_rgba(20,53,98,0.03)] flex flex-col justify-between gap-4">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-[17px] sm:text-[18px] font-bold text-[#132c50]">สถานะบ้าน</h3>
                <span className="text-xs font-medium text-[#8394aa]">จำนวนหลัง / มูลค่า (บาท)</span>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-5 sm:gap-6 my-auto">
                {/* CSS Conic-Gradient Donut */}
                <button
                  type="button"
                  onClick={() =>
                    onOpenPlotsDrilldown(
                      `รายการบ้านทั้งหมด ปี ${thaiYear} (${selectedYear})`,
                      `รวมทั้งหมด ${sumYearTotalCnt} หลัง • มูลค่ารวม ฿${formatBahtInt(sumYearTotalVal)}`,
                      ytdAllHouseItems
                    )
                  }
                  className="relative shrink-0 w-[138px] h-[138px] sm:w-[168px] sm:h-[168px] rounded-full flex items-center justify-center transition-transform hover:scale-[1.02] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37]"
                  style={{ background: donutGradient }}
                  title="แตะเพื่อดูรายการบ้านทั้งหมด"
                >
                  <div className="w-[96px] h-[96px] sm:w-[118px] sm:h-[118px] rounded-full bg-white flex flex-col items-center justify-center shadow-inner">
                    <span className="text-[28px] sm:text-[34px] font-bold text-[#132c50] leading-none">
                      {sumYearTotalCnt.toLocaleString('th-TH')}
                    </span>
                    <span className="text-[11px] sm:text-xs font-medium text-[#60728b] mt-1">
                      หลังทั้งหมด
                    </span>
                  </div>
                </button>

                {/* 4 Clickable Status Rows */}
                <div className="flex-1 w-full divide-y divide-[#eef3f9]">
                  {statusRows.map((row) => (
                    <button
                      key={row.key}
                      type="button"
                      onClick={row.onClick}
                      className="w-full py-2.5 px-2 -mx-2 rounded-lg hover:bg-[#f4f8ff] transition-colors flex items-center justify-between gap-3 cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37]"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-3 h-3 rounded-[4px] shrink-0"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="text-sm font-semibold text-[#132c50] truncate">
                          {row.label}
                        </span>
                      </span>
                      <span className="flex items-center gap-3 sm:gap-5 shrink-0">
                        <span className="text-sm font-medium text-[#60728b] w-8 text-right">
                          {row.count.toLocaleString('th-TH')}
                        </span>
                        <span className="text-sm font-bold text-[#132c50] min-w-[92px] text-right">
                          {formatBahtInt(row.value)}
                        </span>
                        <ChevronRight className="w-4 h-4 text-[#9aa9bc] group-hover:text-[#154eb3] group-hover:translate-x-0.5 transition-all" />
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Bottom Callout: รอโอน + บ้านว่าง */}
              <button
                type="button"
                onClick={() =>
                  onOpenPlotsDrilldown(
                    `บ้านรอโอน + บ้านว่าง ปี ${thaiYear} (${selectedYear})`,
                    `รวม ${sellableStockCnt} หลัง (ไม่รวมบ้านเช่า) • มูลค่ารวม ฿${formatBahtInt(sellableStockVal)}`,
                    [...ytdWaitingItems, ...ytdAvailableItems]
                  )
                }
                className="w-full bg-[#eff5ff] hover:bg-[#e5efff] rounded-[12px] px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37]"
              >
                <div>
                  <div className="text-sm font-bold text-[#154eb3]">รอโอน + บ้านว่าง</div>
                  <div className="text-xs text-[#60728b] mt-0.5">ไม่รวมบ้านเช่า</div>
                </div>
                <div className="text-right">
                  <div className="text-base sm:text-lg font-bold text-[#154eb3] flex items-center justify-end gap-1">
                    <span>{sellableStockCnt.toLocaleString('th-TH')} หลัง</span>
                    <ArrowUpRight className="w-4 h-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                  </div>
                  <div className="text-sm sm:text-base font-bold text-[#154eb3]">
                    {formatMillions(sellableStockVal)} ล้านบาท
                  </div>
                </div>
              </button>
            </div>

            {/* RIGHT CARD: แผนโอนปีถัดไป (Transfer Target & Gap Analysis) */}
            <div className="bg-white rounded-[18px] border border-[#dfe7f1] p-5 sm:p-[23px] shadow-[0_3px_9px_rgba(20,53,98,0.03)] flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-[17px] sm:text-[18px] font-bold text-[#132c50]">
                  แผนโอนปี {nextThaiYear}
                </h3>
                <div className="flex items-center gap-1.5">
                  <span className="bg-[#fff4da] text-[#915a06] text-xs font-bold px-2.5 py-1 rounded-full">
                    หากโอนครบ {sumYearWaitCnt} หลัง
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsEditingTargets((v) => !v)}
                    className="p-1.5 rounded-lg text-[#60728b] hover:text-[#154eb3] hover:bg-[#eff5ff] transition-colors cursor-pointer"
                    title="ปรับเป้าโอนประจำปี"
                    aria-label="ปรับเป้าโอนประจำปี"
                  >
                    <Settings2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Optional inline target editor */}
              {isEditingTargets && (
                <form
                  onSubmit={handleSaveTargets}
                  className="bg-[#f7faff] border border-[#d6e4fb] rounded-xl p-3 flex flex-wrap items-end gap-2.5 text-xs"
                >
                  <label className="flex flex-col gap-1 flex-1 min-w-[95px]">
                    <span className="font-bold text-[#5c718a]">เป้าจำนวน (หลัง)</span>
                    <input
                      type="number"
                      min={1}
                      value={draftUnits}
                      onChange={(e) => setDraftUnits(e.target.value)}
                      className="bg-white border border-[#cddaf0] rounded-lg px-2.5 py-1.5 font-bold text-[#132c50] outline-none focus:border-[#2468db]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 flex-1 min-w-[115px]">
                    <span className="font-bold text-[#5c718a]">เป้ายอดขาย (ล้านบาท)</span>
                    <input
                      type="number"
                      min={1}
                      step="0.5"
                      value={draftMillions}
                      onChange={(e) => setDraftMillions(e.target.value)}
                      className="bg-white border border-[#cddaf0] rounded-lg px-2.5 py-1.5 font-bold text-[#132c50] outline-none focus:border-[#2468db]"
                    />
                  </label>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 bg-[#154eb3] hover:bg-[#103d8f] text-white font-bold px-3 py-1.5 rounded-lg cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" /> บันทึกเป้า
                  </button>
                </form>
              )}

              {/* Progress Bars */}
              <div className="space-y-4 my-auto">
                {/* Bar 1: จำนวนรอโอน */}
                <button
                  type="button"
                  onClick={() => setCeoModal({ kind: 'plan' })}
                  className="w-full text-left group p-1.5 -mx-1.5 rounded-xl hover:bg-[#f7faff] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37]"
                >
                  <div className="flex items-baseline justify-between gap-2 mb-2">
                    <span className="text-sm font-bold text-[#132c50]">จำนวนรอโอน</span>
                    <span className="text-base sm:text-lg font-bold text-[#132c50]">
                      {sumYearWaitCnt.toLocaleString('th-TH')} / {targets.units.toLocaleString('th-TH')} หลัง
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-[#e9eff7] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#2468db] rounded-full transition-all duration-500"
                      style={{ width: `${Math.max(sumYearWaitCnt > 0 ? 3 : 0, waitUnitPct)}%` }}
                    />
                  </div>
                  <div className="text-xs text-[#60728b] mt-2">
                    คิดเป็น {waitUnitPct.toFixed(0)}% ของเป้า •{' '}
                    {remainingUnitsFromWait > 0
                      ? `ต้องโอนเพิ่มอีก ${remainingUnitsFromWait.toLocaleString('th-TH')} หลัง`
                      : 'ครบตามเป้าจำนวนหลังแล้ว'}
                  </div>
                </button>

                {/* Bar 2: ราคาขายรอโอน */}
                <button
                  type="button"
                  onClick={() => setCeoModal({ kind: 'plan' })}
                  className="w-full text-left group p-1.5 -mx-1.5 rounded-xl hover:bg-[#f7faff] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37]"
                >
                  <div className="flex items-baseline justify-between gap-2 mb-2">
                    <span className="text-sm font-bold text-[#132c50]">ราคาขายรอโอน</span>
                    <span className="text-base sm:text-lg font-bold text-[#132c50]">
                      {formatMillions(sumYearWaitVal)} / {targets.millionBaht.toLocaleString('th-TH')} ล้าน
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-[#e9eff7] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#10af99] rounded-full transition-all duration-500"
                      style={{ width: `${Math.max(sumYearWaitVal > 0 ? 3 : 0, waitValPct)}%` }}
                    />
                  </div>
                  <div className="text-xs text-[#60728b] mt-2">
                    คิดเป็น {waitValPct.toFixed(2)}% ของเป้า •{' '}
                    {remainingValFromWait > 0
                      ? `ยังขาด ${formatMillions(remainingValFromWait)} ล้านบาท`
                      : `เกินเป้า ${formatMillions(sumYearWaitVal - targetValBaht)} ล้านบาท`}
                  </div>
                </button>
              </div>

              {/* Bottom Gap Summary Box */}
              <button
                type="button"
                onClick={() => setCeoModal({ kind: 'plan' })}
                className="w-full bg-[#eff5ff] hover:bg-[#e5efff] rounded-[12px] px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37]"
              >
                <div>
                  <div className="text-base sm:text-lg font-bold text-[#154eb3]">
                    {unitsGapAfterSellable > 0
                      ? `ต้องเพิ่มอีก ${unitsGapAfterSellable.toLocaleString('th-TH')} หลัง`
                      : `สต๊อกพร้อมโอน ${sellableStockCnt.toLocaleString('th-TH')} หลัง`}
                  </div>
                  <div className="text-xs text-[#60728b] mt-0.5">
                    {unitsGapAfterSellable > 0
                      ? `หากโอนครบ ${sellableStockCnt} หลังเดิม และเก็บบ้านเช่าไว้`
                      : `เพียงพอต่อเป้า ${targets.units} หลัง (ไม่รวมบ้านเช่า ${sumRentedCnt} หลัง)`}
                  </div>
                </div>
                <span className="text-xs sm:text-sm font-bold text-[#154eb3] shrink-0 flex items-center gap-0.5">
                  ดูสรุปแผน
                  <ArrowUpRight className="w-4 h-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                </span>
              </button>
            </div>
          </div>

          {/* 3. Full-width Bottom Strip: ค่าเช่ารวมต่อเดือน */}
          <div className="bg-white rounded-[18px] border border-[#dfe7f1] p-5 sm:px-6 sm:py-5 shadow-[0_3px_9px_rgba(20,53,98,0.03)]">
            <div className="grid grid-cols-2 lg:grid-cols-[1.25fr_1fr_1fr_auto] gap-4 lg:gap-0 items-center">
              {/* Total Monthly Rent */}
              <div className="col-span-2 lg:col-span-1 lg:pr-6 lg:border-r border-[#e1e9ed]">
                <div className="text-xs sm:text-sm font-bold text-[#132c50]">ค่าเช่ารวมต่อเดือน</div>
                <div className="mt-1 text-[26px] sm:text-[30px] font-bold text-[#008472] leading-tight">
                  {formatRentBaht(rentalSummary.totalMonthlyRent)} ฿
                </div>
                <div className="text-xs text-[#60728b] mt-0.5">
                  ประมาณการต่อปี {formatMillions(rentalSummary.annualizedRent)} ล้านบาท
                </div>
              </div>

              {/* Active Rented Houses */}
              <div className="lg:px-6 lg:border-r border-[#e1e9ed]">
                <div className="text-xs font-medium text-[#60728b]">บ้านเช่าทำสัญญาแล้ว</div>
                <div className="mt-1 text-lg sm:text-xl font-bold text-[#132c50]">
                  {rentalSummary.activeItems.length.toLocaleString('th-TH')} หลัง
                </div>
                <div className="text-[11px] text-[#8394aa] mt-0.5">
                  มูลค่าพอร์ต {formatMillions(sumRentedVal)} ลบ.
                </div>
              </div>

              {/* Average Monthly Rent / Pending */}
              <div className="lg:px-6 lg:border-r border-[#e1e9ed]">
                <div className="text-xs font-medium text-[#60728b]">
                  {rentalSummary.pendingItems.length > 0 ? 'เฉลี่ย/เดือน • จองเช่า' : 'ค่าเช่าเฉลี่ยต่อหลัง'}
                </div>
                <div className="mt-1 text-lg sm:text-xl font-bold text-[#132c50]">
                  {rentalSummary.avgMonthlyRent > 0
                    ? `${formatRentBaht(rentalSummary.avgMonthlyRent)} ฿`
                    : `${rentalSummary.pendingItems.length} หลัง`}
                </div>
                <div className="text-[11px] text-[#8394aa] mt-0.5">
                  {rentalSummary.pendingItems.length > 0
                    ? `รอทำสัญญา ${rentalSummary.pendingItems.length} หลัง`
                    : `บันทึกค่าเช่า ${rentalSummary.pricedRentalCount}/${rentalSummary.activeItems.length} หลัง`}
                </div>
              </div>

              {/* Action Link */}
              <div className="col-span-2 lg:col-span-1 lg:pl-6 flex lg:justify-end">
                <button
                  type="button"
                  onClick={() => setCeoModal({ kind: 'rentals' })}
                  className="inline-flex items-center gap-1 text-sm font-bold text-[#154eb3] hover:text-[#0f3a8c] cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37] rounded-lg px-2 py-1 -mx-2 lg:mx-0"
                >
                  <span>ดูทั้ง {rentalSummary.allItems.length} รายการ</span>
                  <ArrowUpRight className="w-4 h-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                </button>
              </div>
            </div>
          </div>

          {/* 4. Marketing & Sales Funnel Strip (Lead • เข้าชม • จอง • ยกเลิก) */}
          {funnel && (() => {
            const isMonth = funnelPeriod === 'month';
            const monthIdx = Math.max(0, Math.min(11, Number(funnel.selectedMonth || 1) - 1));
            const monthShortLabel = THAI_MONTHS_SHORT[monthIdx] || funnel.selectedMonth;
            const periodTag = isMonth
              ? `ประจำเดือน ${monthShortLabel} ${thaiYear}`
              : `สะสมประจำปี ${thaiYear}`;

            const leadCount = isMonth ? funnel.leadsMonth.length : funnel.leadsAcc;
            const visitCount = isMonth ? funnel.viewsMonth.length : funnel.viewsAcc;
            const surveyCount = isMonth ? funnel.surveysMonth : funnel.surveysAcc;
            const bookedCount = isMonth ? funnel.bookedMonthCount : funnel.bookedAccCount;
            const bookedBuy = isMonth ? funnel.bookedMonthBuy : funnel.bookedAccBuy;
            const bookedRent = isMonth ? funnel.bookedMonthRent : funnel.bookedAccRent;
            const cancelCount = isMonth ? funnel.cancelMonthCount : funnel.cancelAccCount;
            const cancelSameYear = isMonth ? funnel.cancelMonthSameYearCount : funnel.cancelAccSameYearCount;
            const cancelCrossYear = isMonth ? funnel.cancelMonthCrossYearCount : funnel.cancelAccCrossYearCount;

            const visitRate = leadCount > 0 ? Math.round((visitCount / leadCount) * 100) : 0;
            const bookRate = visitCount > 0 ? Math.round((bookedCount / visitCount) * 100) : 0;

            const openDrill = (
              type: 'leads' | 'visits' | 'bookings' | 'cancellations',
              title: string,
              subtitle: string,
              items: any[]
            ) => {
              onOpenDrilldown?.(type, title, subtitle, items);
            };

            const renderDiffBadge = (diff: CeoWeekDiff) => (
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                  diff.type === 'increase'
                    ? 'bg-[#e5f7f4] text-[#007766]'
                    : diff.type === 'decrease'
                    ? 'bg-[#fdecee] text-[#c42b3c]'
                    : 'bg-[#eef3f9] text-[#5c718a]'
                }`}
              >
                {diff.type === 'increase' ? '▲ ' : diff.type === 'decrease' ? '▼ ' : ''}
                {diff.text}
              </span>
            );

            return (
              <div
                data-testid="ceo-funnel-strip"
                className="bg-white rounded-[18px] border border-[#dfe7f1] p-5 sm:px-6 sm:py-5 shadow-[0_3px_9px_rgba(20,53,98,0.03)] space-y-4"
              >
                {/* Strip Header + Period Switcher */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-[#eef3f9]">
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <h3 className="text-[16px] sm:text-[17px] font-bold text-[#132c50]">
                      สรุปการตลาดและยอดขาย
                    </h3>
                    <span className="text-xs font-medium text-[#60728b]">{periodTag}</span>
                  </div>

                  <div
                    role="group"
                    aria-label="เลือกช่วงเวลาสรุปการตลาดและยอดขาย"
                    className="inline-flex items-center bg-[#e3eaf5] p-1 rounded-[11px] gap-0.5 self-start sm:self-auto"
                  >
                    <button
                      type="button"
                      onClick={() => setFunnelPeriod('month')}
                      aria-pressed={isMonth}
                      className={`px-3 py-1 rounded-[8px] text-xs transition-all cursor-pointer ${
                        isMonth
                          ? 'bg-white text-[#154eb3] font-bold shadow-[0_1px_4px_rgba(18,52,87,0.08)]'
                          : 'text-[#4c607a] font-semibold hover:text-[#132c50]'
                      }`}
                    >
                      ประจำเดือน ({monthShortLabel})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFunnelPeriod('year')}
                      aria-pressed={!isMonth}
                      className={`px-3 py-1 rounded-[8px] text-xs transition-all cursor-pointer ${
                        !isMonth
                          ? 'bg-white text-[#154eb3] font-bold shadow-[0_1px_4px_rgba(18,52,87,0.08)]'
                          : 'text-[#4c607a] font-semibold hover:text-[#132c50]'
                      }`}
                    >
                      สะสมปี {thaiYear}
                    </button>
                  </div>
                </div>

                {/* 4-Column Horizontal Executive Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-0 items-start">
                  {/* 1. ยอด Lead */}
                  <div className="lg:pr-5 lg:border-r border-[#e1e9ed] space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        openDrill(
                          'leads',
                          isMonth
                            ? `รายชื่อลูกค้า Lead ประจำเดือน ${funnel.selectedMonth}/${selectedYear}`
                            : `รายชื่อลูกค้า Lead สะสม ปี ${selectedYear}`,
                          `ยอด Lead ทั้งหมด ${leadCount} ราย (มีเครื่องหมายระบุคนเข้าชมแล้ว)`,
                          isMonth ? funnel.leadsMonth : funnel.leadsAccList
                        )
                      }
                      className="w-full text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37] rounded-lg"
                    >
                      <div className="text-xs sm:text-[13px] font-bold text-[#5c718a] flex items-center gap-1 group-hover:text-[#154eb3]">
                        <span>{isMonth ? 'ยอด Lead ใหม่' : 'ยอด Lead สะสม'}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#8fa0b5] group-hover:text-[#154eb3] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="text-[26px] sm:text-[30px] font-bold text-[#154eb3] leading-none">
                          {leadCount.toLocaleString('th-TH')}
                        </span>
                        <span className="text-xs font-semibold text-[#60728b]">ราย</span>
                      </div>
                    </button>

                    {isMonth ? (
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={() =>
                            openDrill(
                              'leads',
                              `รายชื่อลูกค้า Lead สัปดาห์นี้ (${funnel.currentWeek.label})`,
                              `ยอด Lead สัปดาห์นี้ ${funnel.leadsWeek.length} ราย`,
                              funnel.leadsWeek
                            )
                          }
                          className="w-full flex items-center justify-between gap-1.5 bg-[#eff5ff] hover:bg-[#e4eeff] rounded-lg px-2.5 py-1 text-[11px] transition-colors cursor-pointer"
                        >
                          <span className="text-[#154eb3] font-semibold truncate">
                            สัปดาห์นี้ ({funnel.currentWeek.label})
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            <strong className="text-[#154eb3]">{funnel.leadsWeek.length}</strong>
                            {renderDiffBadge(funnel.leadsWeekDiff)}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openDrill(
                              'leads',
                              `รายชื่อลูกค้า Lead สัปดาห์ที่แล้ว (${funnel.currentWeek.prevLabel})`,
                              `ยอด Lead สัปดาห์ที่แล้ว ${funnel.leadsPrevWeek.length} ราย`,
                              funnel.leadsPrevWeek
                            )
                          }
                          className="w-full flex items-center justify-between gap-1.5 text-[11px] text-[#60728b] hover:text-[#132c50] px-1 cursor-pointer"
                        >
                          <span className="truncate">สัปดาห์ก่อน ({funnel.currentWeek.prevLabel})</span>
                          <span className="font-bold shrink-0">{funnel.leadsPrevWeek.length}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="text-xs text-[#60728b]">
                        เข้าชมแล้ว <strong className="text-[#132c50]">{visitCount.toLocaleString('th-TH')}</strong> ครั้ง ({visitRate}%)
                      </div>
                    )}
                  </div>

                  {/* 2. ยอดเข้าชม */}
                  <div className="lg:px-5 lg:border-r border-[#e1e9ed] space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        openDrill(
                          'visits',
                          isMonth
                            ? `รายชื่อลูกค้าเข้าชม ประจำเดือน ${funnel.selectedMonth}/${selectedYear}`
                            : `รายชื่อลูกค้าเข้าชมสะสม ปี ${selectedYear}`,
                          `ยอดเข้าชมทั้งหมด ${visitCount} ครั้ง (ทำแบบสอบถาม ${surveyCount} คน)`,
                          isMonth ? funnel.viewsMonth : funnel.viewsAccList
                        )
                      }
                      className="w-full text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37] rounded-lg"
                    >
                      <div className="text-xs sm:text-[13px] font-bold text-[#5c718a] flex items-center gap-1 group-hover:text-[#154eb3]">
                        <span>{isMonth ? 'ยอดเข้าชม' : 'ยอดเข้าชมสะสม'}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#8fa0b5] group-hover:text-[#154eb3] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="text-[26px] sm:text-[30px] font-bold text-[#132c50] leading-none">
                          {visitCount.toLocaleString('th-TH')}
                        </span>
                        <span className="text-xs font-semibold text-[#60728b]">ครั้ง</span>
                      </div>
                    </button>

                    {isMonth ? (
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={() =>
                            openDrill(
                              'visits',
                              `รายชื่อลูกค้าเข้าชม สัปดาห์นี้ (${funnel.currentWeek.label})`,
                              `ยอดเข้าชม ${funnel.viewsWeek.length} ครั้ง (ทำแบบสอบถาม ${funnel.surveysWeek} คน)`,
                              funnel.viewsWeek
                            )
                          }
                          className="w-full flex items-center justify-between gap-1.5 bg-[#f4f7fc] hover:bg-[#e9f0fb] rounded-lg px-2.5 py-1 text-[11px] transition-colors cursor-pointer"
                        >
                          <span className="text-[#132c50] font-semibold truncate">
                            สัปดาห์นี้ ({funnel.currentWeek.label})
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            <strong className="text-[#132c50]">{funnel.viewsWeek.length}</strong>
                            {renderDiffBadge(funnel.viewsWeekDiff)}
                          </span>
                        </button>
                        <div className="flex items-center justify-between gap-1.5 text-[11px] text-[#60728b] px-1">
                          <span>แบบสอบถาม {surveyCount} คน</span>
                          <button
                            type="button"
                            onClick={() =>
                              openDrill(
                                'visits',
                                `รายชื่อลูกค้าเข้าชม สัปดาห์ที่แล้ว (${funnel.currentWeek.prevLabel})`,
                                `ยอดเข้าชม ${funnel.viewsPrevWeek.length} ครั้ง (ทำแบบสอบถาม ${funnel.surveysPrevWeek} คน)`,
                                funnel.viewsPrevWeek
                              )
                            }
                            className="hover:text-[#132c50] cursor-pointer"
                          >
                            สัปดาห์ก่อน <strong>{funnel.viewsPrevWeek.length}</strong>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-[#60728b] space-y-0.5">
                        <div>ทำแบบสอบถาม <strong className="text-[#132c50]">{surveyCount}</strong> คน</div>
                        <div>ปิดจอง <strong className="text-[#008472]">{bookedCount}</strong> ราย ({bookRate}% ของเข้าชม)</div>
                      </div>
                    )}
                  </div>

                  {/* 3. ยอดจอง */}
                  <div className="lg:px-5 lg:border-r border-[#e1e9ed] space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        openDrill(
                          'bookings',
                          isMonth
                            ? `รายชื่อลูกค้าจอง ประจำเดือน ${funnel.selectedMonth}/${selectedYear}`
                            : `รายชื่อลูกค้าจองสะสม ปี ${selectedYear}`,
                          `ยอดจองทั้งหมด ${bookedCount} ราย (จองซื้อ ${bookedBuy} • จองเช่า ${bookedRent})`,
                          isMonth ? funnel.bookedMonthItems : funnel.bookedAccItems
                        )
                      }
                      className="w-full text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37] rounded-lg"
                    >
                      <div className="text-xs sm:text-[13px] font-bold text-[#5c718a] flex items-center gap-1 group-hover:text-[#008472]">
                        <span>{isMonth ? 'ยอดจอง' : 'ยอดจองสะสม'}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#8fa0b5] group-hover:text-[#008472] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="text-[26px] sm:text-[30px] font-bold text-[#008472] leading-none">
                          {bookedCount.toLocaleString('th-TH')}
                        </span>
                        <span className="text-xs font-semibold text-[#60728b]">ราย</span>
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          openDrill(
                            'bookings',
                            isMonth
                              ? `รายชื่อลูกค้าจองซื้อบ้าน ประจำเดือน ${funnel.selectedMonth}/${selectedYear}`
                              : `รายชื่อลูกค้าจองซื้อบ้าน ปี ${selectedYear}`,
                            `ยอดจองซื้อบ้านทั้งหมด ${bookedBuy} ราย`,
                            isMonth ? funnel.bookedMonthBuyItems : funnel.bookedAccBuyItems
                          )
                        }
                        className="inline-flex items-center gap-1 bg-[#eff5ff] hover:bg-[#e3edff] text-[#154eb3] text-[11px] font-bold px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                      >
                        <span>ซื้อบ้าน</span>
                        <span>{bookedBuy}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openDrill(
                            'bookings',
                            isMonth
                              ? `รายชื่อลูกค้าจองเช่า (Rental) ประจำเดือน ${funnel.selectedMonth}/${selectedYear}`
                              : `รายชื่อลูกค้าจองเช่า (Rental) ปี ${selectedYear}`,
                            `ยอดจองเช่าทั้งหมด ${bookedRent} ราย`,
                            isMonth ? funnel.bookedMonthRentItems : funnel.bookedAccRentItems
                          )
                        }
                        className="inline-flex items-center gap-1 bg-[#e5f7f4] hover:bg-[#d5f1ec] text-[#007766] text-[11px] font-bold px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                      >
                        <span>เช่า</span>
                        <span>{bookedRent}</span>
                      </button>
                    </div>
                  </div>

                  {/* 4. ยอดยกเลิก */}
                  <div className="lg:pl-5 space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        openDrill(
                          'cancellations',
                          isMonth
                            ? `รายชื่อลูกค้ายกเลิก ประจำเดือน ${funnel.selectedMonth}/${selectedYear}`
                            : `รายชื่อลูกค้ายกเลิกสะสม ปี ${selectedYear}`,
                          cancelCrossYear > 0
                            ? `ยอดยกเลิกทั้งหมด ${cancelCount} ราย (จองปี ${selectedYear}: ${cancelSameYear} ราย • ข้ามปี/จองปีก่อน: ${cancelCrossYear} ราย)`
                            : `ยอดยกเลิกทั้งหมด ${cancelCount} ราย`,
                          isMonth ? funnel.cancelMonthItems : funnel.cancelAccItems
                        )
                      }
                      className="w-full text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37] rounded-lg"
                    >
                      <div className="text-xs sm:text-[13px] font-bold text-[#5c718a] flex items-center gap-1 group-hover:text-[#c42b3c]">
                        <span>{isMonth ? 'ยอดยกเลิก' : 'ยอดยกเลิกสะสม'}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#8fa0b5] group-hover:text-[#c42b3c] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span
                          className={`text-[26px] sm:text-[30px] font-bold leading-none ${
                            cancelCount > 0 ? 'text-[#d63649]' : 'text-[#132c50]'
                          }`}
                        >
                          {cancelCount.toLocaleString('th-TH')}
                        </span>
                        <span className="text-xs font-semibold text-[#60728b]">ราย</span>
                      </div>
                    </button>

                    {cancelCount === 0 ? (
                      <div className="text-xs font-medium text-[#008472]">ไม่มีรายการยกเลิก</div>
                    ) : cancelCrossYear > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-[#60728b] font-medium">จองปีนี้ {cancelSameYear}</span>
                        <span className="bg-[#fff4da] text-[#915a06] font-bold px-2 py-0.5 rounded-full">
                          ข้ามปี {cancelCrossYear}
                        </span>
                      </div>
                    ) : (
                      <div className="text-xs text-[#60728b]">
                        กดเพื่อดูรายชื่อและเหตุผลยกเลิก
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Subtle Data Snapshot Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#70839b] px-1">
            <span className="inline-flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-[#8fa0b5]" />
              ข้อมูล ณ วันที่ {formatThaiSnapshotDate(selectedDateStr)} • แตะตัวเลขหรือรายการเพื่อเจาะดูรายแปลงได้ทันที
            </span>
            <button
              type="button"
              onClick={onOpenTotalBreakdown}
              className="font-semibold text-[#154eb3] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              ดูสรุปรายโครงการทั้งหมด <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TABS 2-4: รายเดือน / รายไตรมาส / รายโครงการ                       */}
      {/* ================================================================= */}
      {activeTab !== 'overview' && (
        <div className="bg-white rounded-[18px] border border-[#dfe7f1] p-5 sm:p-6 shadow-[0_3px_9px_rgba(20,53,98,0.03)] space-y-5">
          {/* Panel Title & Filters */}
          <div className="space-y-3">
            <h3 className="text-lg sm:text-xl font-bold text-[#132c50]">
              {activeTab === 'monthly' && `ยอดโอนรายเดือน ปี ${thaiYear}`}
              {activeTab === 'quarterly' && `ยอดโอนรายไตรมาส ปี ${thaiYear}`}
              {activeTab === 'project' && `ยอดโอนรายโครงการ ปี ${thaiYear}`}
            </h3>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Filter 1: โอนแล้ว vs รวมรอโอน */}
              <select
                aria-label="กรองสถานะการโอน"
                value={analysisScope}
                onChange={(e) => setAnalysisScope(e.target.value as TransferScopeFilter)}
                className="bg-white border border-[#cdd9ea] text-[#132c50] text-sm font-semibold rounded-xl px-3.5 py-2 outline-none focus:border-[#2468db] cursor-pointer"
              >
                <option value="transferred">โอนแล้ว</option>
                <option value="with_scheduled">รวมนัดโอน / รอโอน</option>
              </select>

              {/* Filter 2: Project (Monthly/Quarterly) or Timeframe (Project tab) */}
              {activeTab !== 'project' ? (
                <select
                  aria-label="กรองโครงการในตารางวิเคราะห์"
                  value={analysisProject}
                  onChange={(e) => setAnalysisProject(e.target.value)}
                  className="bg-white border border-[#cdd9ea] text-[#132c50] text-sm font-semibold rounded-xl px-3.5 py-2 outline-none focus:border-[#2468db] cursor-pointer"
                >
                  <option value="all">ทุกโครงการ</option>
                  {analysisProjectOptions.map((projName) => (
                    <option key={projName} value={projName}>
                      {projName}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  aria-label="กรองช่วงเวลา"
                  value={analysisTimeFilter}
                  onChange={(e) => setAnalysisTimeFilter(e.target.value)}
                  className="bg-white border border-[#cdd9ea] text-[#132c50] text-sm font-semibold rounded-xl px-3.5 py-2 outline-none focus:border-[#2468db] cursor-pointer"
                >
                  <option value="all">ทั้งปี {thaiYear}</option>
                  {QUARTER_META.map((q) => (
                    <option key={q.key} value={q.key}>
                      {q.label} ({q.sub})
                    </option>
                  ))}
                  {THAI_MONTHS_SHORT.map((mLabel, mIdx) => (
                    <option key={`M${mIdx}`} value={`M${mIdx}`}>
                      เดือน {mLabel}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Guidance banner when there are scheduled/waiting plots */}
            {analysisScope === 'transferred' && sumYearWaitCnt > 0 && (
              <div className="bg-[#fff6e2] text-[#82520c] text-xs sm:text-[13px] font-medium px-3.5 py-2.5 rounded-xl border border-[#f8e3b3]">
                ตาราง ณ {formatThaiSnapshotDate(selectedDateStr)} แสดงเฉพาะบ้านที่โอนกรรมสิทธิ์แล้ว • ปัจจุบันมีบ้านรอโอนอีก{' '}
                <strong>{sumYearWaitCnt} หลัง</strong> เลือก &ldquo;รวมนัดโอน / รอโอน&rdquo; เพื่อดูยอดคาดการณ์
              </div>
            )}
          </div>

          {/* 3 Summary Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-[#eff5ff] rounded-[12px] px-4 py-3.5">
              <div className="text-xs font-medium text-[#5c718a]">จำนวน (หลัง)</div>
              <div className="text-2xl font-bold text-[#154eb3] mt-1">
                {analysisDataset.totalCount.toLocaleString('th-TH')}
              </div>
            </div>
            <div className="bg-[#eff5ff] rounded-[12px] px-4 py-3.5">
              <div className="text-xs font-medium text-[#5c718a]">ราคาขาย (บาท)</div>
              <div className="text-2xl font-bold text-[#154eb3] mt-1">
                {formatBahtInt(analysisDataset.totalSale)}
              </div>
            </div>
            <div className="bg-[#e5f7f4] rounded-[12px] px-4 py-3.5">
              <div className="text-xs font-medium text-[#007766]">ยอด ทด. (บาท)</div>
              <div className="text-2xl font-bold text-[#007766] mt-1">
                {formatBahtInt(analysisDataset.totalTd)}
              </div>
            </div>
          </div>

          {/* Interactive Table with Inline Horizontal Bars */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs text-[#70839b] px-1">
              <span>แตะแถวเพื่อดูรายแปลง</span>
              <span>หน่วยเงินเป็นบาท</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[480px]">
                <thead>
                  <tr className="border-b border-[#dfe7f1] text-xs font-bold text-[#5c718a]">
                    <th className="py-2.5 px-2 text-left w-[42%]">
                      {activeTab === 'monthly' ? 'เดือน' : activeTab === 'quarterly' ? 'ไตรมาส' : 'โครงการ'}
                    </th>
                    <th className="py-2.5 px-2 text-right w-[12%]">หลัง</th>
                    <th className="py-2.5 px-2 text-right w-[23%]">ราคาขาย</th>
                    <th className="py-2.5 px-2 text-right w-[23%] text-[#007766]">ยอด ทด.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef3f9]">
                  {analysisDataset.rows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-sm text-[#8394aa]">
                        ยังไม่มีข้อมูลการโอนในช่วงที่เลือก
                      </td>
                    </tr>
                  ) : (
                    analysisDataset.rows.map((row) => {
                      const barPct = row.sale > 0 ? Math.max(4, (row.sale / analysisDataset.maxSale) * 100) : 0;
                      const isClickable = row.count > 0;
                      return (
                        <tr
                          key={row.key}
                          onClick={() => {
                            if (!isClickable) return;
                            setCeoModal({
                              kind: 'analysis_row',
                              title: `${row.label}${row.sub ? ` (${row.sub})` : ''} ปี ${thaiYear} • ${row.count} หลัง`,
                              subtitle: `ราคาขายรวม ฿${formatBahtInt(row.sale)} • ยอด ทด. รวม ฿${formatBahtInt(row.td)}`,
                              items: row.items,
                            });
                          }}
                          className={`transition-colors ${
                            isClickable ? 'hover:bg-[#f4f8ff] cursor-pointer group' : 'opacity-60'
                          }`}
                        >
                          <td className="py-3 px-2 align-middle">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-[#132c50]">{row.label}</span>
                              {row.sub && (
                                <span className="text-xs text-[#70839b] font-medium">({row.sub})</span>
                              )}
                              {isClickable && (
                                <ChevronRight className="w-3.5 h-3.5 text-[#8fa0b5] group-hover:text-[#154eb3] group-hover:translate-x-0.5 transition-all" />
                              )}
                            </div>
                            {row.count > 0 ? (
                              <div className="mt-1.5 h-1.5 w-full max-w-[240px] bg-[#edf2fa] rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[#2e70db] rounded-full transition-all duration-300"
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                            ) : (
                              <div className="mt-1 text-[11px] text-[#95a4b8]">ไม่มีรายการโอน</div>
                            )}
                          </td>
                          <td className="py-3 px-2 text-right font-bold text-[#132c50]">
                            {row.count > 0 ? row.count.toLocaleString('th-TH') : '-'}
                          </td>
                          <td className="py-3 px-2 text-right font-semibold text-[#132c50]">
                            {row.count > 0 ? formatBahtInt(row.sale) : '-'}
                          </td>
                          <td className="py-3 px-2 text-right font-semibold text-[#007766]">
                            {row.count > 0 ? formatBahtInt(row.td) : '-'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-[#eff5ff] font-bold text-[#132c50]">
                    <td className="py-3 px-3 rounded-l-[10px]">รวม</td>
                    <td className="py-3 px-2 text-right">{analysisDataset.totalCount.toLocaleString('th-TH')}</td>
                    <td className="py-3 px-2 text-right text-[#154eb3]">{formatBahtInt(analysisDataset.totalSale)}</td>
                    <td className="py-3 px-3 text-right text-[#007766] rounded-r-[10px]">
                      {formatBahtInt(analysisDataset.totalTd)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {analysisDataset.undatedCount > 0 && activeTab !== 'project' && (
              <div className="text-[11px] text-[#70839b] pt-1 px-1">
                * แถบสีน้ำเงินแสดงสัดส่วนราคาขายเทียบกับรายการสูงสุดในหน้านี้ (มี {analysisDataset.undatedCount} รายการที่ยังไม่ระบุวันที่โอนในปี้)
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* EXECUTIVE LIGHTWEIGHT MODALS (<dialog>-style progressive disclosure) */}
      {/* ================================================================= */}
      {ceoModal && (
        <SalesOverlay className="fixed inset-0 z-[520] bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="bg-white rounded-[20px] border border-[#dfe7f1] shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden tabular-nums text-[#132c50]"
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-[#e8eef6] flex items-start justify-between gap-3 bg-[#f9fbff] shrink-0">
              <div>
                <h4 className="text-base sm:text-lg font-bold text-[#132c50]">
                  {ceoModal.kind === 'portfolio' && `มูลค่าบ้านทั้งหมด ปี ${thaiYear}`}
                  {ceoModal.kind === 'transfers' &&
                    (hasScheduledInYear ? `คาดการณ์โอนปี ${thaiYear}` : `สรุปยอดโอนปี ${thaiYear}`)}
                  {ceoModal.kind === 'plan' && `เทียบเป้าแผนโอนปี ${nextThaiYear}`}
                  {ceoModal.kind === 'rentals' && `รายการค่าเช่ารายแปลง (${rentalSummary.allItems.length} รายการ)`}
                  {ceoModal.kind === 'analysis_row' && ceoModal.title}
                </h4>
                {ceoModal.kind === 'analysis_row' && (
                  <p className="text-xs text-[#60728b] mt-0.5">{ceoModal.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="ปิดหน้าต่างสรุป"
                onClick={() => setCeoModal(null)}
                className="w-8 h-8 rounded-full hover:bg-[#e8eef6] flex items-center justify-center text-[#60728b] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {ceoModal.kind === 'portfolio' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenPlotsDrilldown(
                        `รายการบ้านทั้งหมด ปี ${thaiYear} (${selectedYear})`,
                        `รวมทั้งหมด ${sumYearTotalCnt} หลัง • มูลค่ารวม ฿${formatBahtInt(sumYearTotalVal)}`,
                        ytdAllHouseItems
                      );
                    }}
                    className="w-full text-left bg-[#eff5ff] hover:bg-[#e5efff] rounded-xl p-4 flex items-center justify-between gap-3 transition-colors cursor-pointer group"
                    title="คลิกดูรายแปลงบ้านทั้งหมด"
                  >
                    <div>
                      <div className="text-xs text-[#5c718a] flex items-center gap-1">
                        <span>มูลค่ารวมทั้ง 4 สถานะ</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#154eb3] opacity-75 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                      </div>
                      <div className="text-2xl font-bold text-[#154eb3] mt-0.5">
                        {formatBahtInt(sumYearTotalVal)} บาท
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xl font-bold text-[#132c50]">{sumYearTotalCnt} หลัง</div>
                      <div className="text-xs text-[#60728b]">
                        เฉลี่ย {formatBahtInt(sumYearTotalVal / (sumYearTotalCnt || 1))} บ./หลัง
                      </div>
                    </div>
                  </button>
                  <div className="text-[11px] text-[#70839b] px-1">แตะรายการเพื่อดูรายละเอียดรายแปลง</div>
                  <div className="divide-y divide-[#eef3f9]">
                    {statusRows.map((row) => (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() => {
                          row.onClick();
                        }}
                        className="w-full py-2.5 px-2 -mx-2 rounded-lg hover:bg-[#f4f8ff] transition-colors flex items-center justify-between text-sm cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4ac37]"
                      >
                        <span className="flex items-center gap-2 font-semibold text-[#132c50]">
                          <span className="w-3 h-3 rounded-[4px] shrink-0" style={{ backgroundColor: row.color }} />
                          {row.label}
                        </span>
                        <span className="flex items-center gap-3 sm:gap-4">
                          <span className="text-[#60728b]">{row.count} หลัง</span>
                          <span className="font-bold min-w-[96px] text-right text-[#132c50]">{formatBahtInt(row.value)}</span>
                          <ChevronRight className="w-4 h-4 text-[#9aa9bc] group-hover:text-[#154eb3] group-hover:translate-x-0.5 transition-all" />
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenTotalBreakdown();
                      }}
                      className="inline-flex items-center gap-1 text-sm font-bold text-[#154eb3] hover:underline cursor-pointer"
                    >
                      ดูรายละเอียดแยกรายโครงการ <ArrowUpRight className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}

              {ceoModal.kind === 'transfers' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        const items = hasScheduledInYear
                          ? [...ytdTransferredItems, ...scheduledInSelectedYearItems]
                          : ytdTransferredItems;
                        onOpenPlotsDrilldown(
                          hasScheduledInYear
                            ? `คาดการณ์โอนปี ${thaiYear} (${selectedYear})`
                            : `รายการบ้านโอนแล้ว ปี ${thaiYear} (${selectedYear})`,
                          `รวม ${heroTransferCnt} หลัง • ราคาขาย ฿${formatBahtInt(heroTransferVal)} • ยอด ทด. ฿${formatBahtInt(heroTransferAppraisal)}`,
                          items
                        );
                      }}
                      className="text-left bg-[#eff5ff] hover:bg-[#e5efff] rounded-xl p-3.5 transition-colors cursor-pointer group"
                    >
                      <div className="text-xs text-[#5c718a] flex items-center justify-between gap-1">
                        <span>ราคาขายรวม ({heroTransferCnt} หลัง)</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#154eb3] opacity-75 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                      </div>
                      <div className="text-xl font-bold text-[#154eb3] mt-1">
                        {formatBahtInt(heroTransferVal)} บาท
                      </div>
                      <div className="text-[11px] text-[#60728b] mt-0.5">
                        เฉลี่ย {formatBahtInt(heroTransferVal / (heroTransferCnt || 1))} บาท/หลัง
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPlotsDrilldown(
                          `ยอดโอน + รอโอนทั้งหมด ปี ${thaiYear} (${selectedYear})`,
                          `รวม ${sumYearSalesCnt} หลัง • ราคาขาย ฿${formatBahtInt(sumYearSalesVal)} • ยอด ทด. ฿${formatBahtInt(sumYearSalesAppraisal)}`,
                          [...ytdTransferredItems, ...ytdWaitingItems]
                        );
                      }}
                      className="text-left bg-[#e5f7f4] hover:bg-[#d8f3ee] rounded-xl p-3.5 transition-colors cursor-pointer group"
                    >
                      <div className="text-xs text-[#007766] flex items-center justify-between gap-1">
                        <span>ยอด ทด. รวม</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#007766] opacity-75 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                      </div>
                      <div className="text-xl font-bold text-[#007766] mt-1">
                        {formatBahtInt(heroTransferAppraisal)} บาท
                      </div>
                      <div className="text-[11px] text-[#007766]/80 mt-0.5">
                        รวมรอโอนทั้งหมด {sumYearSalesCnt} หลัง ({formatMillions(sumYearSalesAppraisal)} ลบ.)
                      </div>
                    </button>
                  </div>
                  <div className="text-[11px] text-[#70839b] px-1">แตะรายการเพื่อดูรายแปลง</div>
                  <div className="bg-[#f8fafd] rounded-xl border border-[#e6edf7] divide-y divide-[#e6edf7] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPlotsDrilldown(
                          `รายการบ้านโอนแล้ว ปี ${thaiYear} (${selectedYear})`,
                          `รวม ${sumYearTransCnt} หลัง • มูลค่า ฿${formatBahtInt(sumYearTransVal)} • ทด. ฿${formatBahtInt(sumYearTransAppraisal)}`,
                          ytdTransferredItems
                        );
                      }}
                      className="w-full px-3.5 py-2.5 text-xs sm:text-sm hover:bg-[#eef4fd] transition-colors flex items-center justify-between gap-2 cursor-pointer group"
                    >
                      <span className="text-[#5c718a] font-medium">โอนกรรมสิทธิ์แล้ว</span>
                      <span className="flex items-center gap-2 font-bold text-[#132c50]">
                        <span>{sumYearTransCnt} หลัง • {formatBahtInt(sumYearTransVal)} บ.</span>
                        <ChevronRight className="w-4 h-4 text-[#9aa9bc] group-hover:text-[#154eb3]" />
                      </span>
                    </button>
                    {hasScheduledInYear && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenPlotsDrilldown(
                            `บ้านนัดโอนภายในปี ${thaiYear} (${selectedYear})`,
                            `รวม ${scheduledInYearCnt} หลัง • ราคาขาย ฿${formatBahtInt(scheduledInYearVal)} • ทด. ฿${formatBahtInt(scheduledInYearAppraisal)}`,
                            scheduledInSelectedYearItems
                          );
                        }}
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm hover:bg-[#eef4fd] transition-colors flex items-center justify-between gap-2 cursor-pointer group"
                      >
                        <span className="text-[#5c718a] font-medium">นัดโอนภายในปี {thaiYear}</span>
                        <span className="flex items-center gap-2 font-bold text-[#154eb3]">
                          <span>{scheduledInYearCnt} หลัง • {formatBahtInt(scheduledInYearVal)} บ.</span>
                          <ChevronRight className="w-4 h-4 text-[#9aa9bc] group-hover:text-[#154eb3]" />
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPlotsDrilldown(
                          `บ้านรอโอนทั้งหมด ปี ${thaiYear} (${selectedYear})`,
                          `รวม ${sumYearWaitCnt} หลัง • มูลค่า ฿${formatBahtInt(sumYearWaitVal)} • ทด. ฿${formatBahtInt(sumYearWaitAppraisal)}`,
                          ytdWaitingItems
                        );
                      }}
                      className="w-full px-3.5 py-2.5 text-xs sm:text-sm hover:bg-[#eef4fd] transition-colors flex items-center justify-between gap-2 cursor-pointer group"
                    >
                      <span className="text-[#5c718a] font-medium">รอโอนทั้งหมดในระบบ</span>
                      <span className="flex items-center gap-2 font-bold text-[#132c50]">
                        <span>{sumYearWaitCnt} หลัง • {formatBahtInt(sumYearWaitVal)} บ.</span>
                        <ChevronRight className="w-4 h-4 text-[#9aa9bc] group-hover:text-[#154eb3]" />
                      </span>
                    </button>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPlotsDrilldown(
                          `รายการบ้านโอนแล้ว ปี ${thaiYear} (${selectedYear})`,
                          `รวม ${sumYearTransCnt} หลัง • มูลค่า ฿${formatBahtInt(sumYearTransVal)} • ทด. ฿${formatBahtInt(sumYearTransAppraisal)}`,
                          ytdTransferredItems
                        );
                      }}
                      className="inline-flex items-center gap-1 text-sm font-bold text-[#154eb3] hover:underline cursor-pointer"
                    >
                      เปิดตารางรายแปลงทั้งหมด <ArrowUpRight className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}

              {ceoModal.kind === 'plan' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-[#eff5ff] rounded-xl p-3.5">
                      <div className="text-xs text-[#5c718a]">เป้าโอนปี {nextThaiYear}</div>
                      <div className="text-xl font-bold text-[#154eb3] mt-1">
                        {targets.units.toLocaleString('th-TH')} หลัง
                      </div>
                      <div className="text-xs text-[#60728b] mt-0.5">
                        เป้ายอดขาย {targets.millionBaht.toLocaleString('th-TH')} ล้านบาท
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPlotsDrilldown(
                          `สต๊อกพร้อมโอน (รอโอน + บ้านว่าง)`,
                          `รวม ${sellableStockCnt} หลัง • มูลค่ารวม ฿${formatBahtInt(sellableStockVal)}`,
                          [...ytdWaitingItems, ...ytdAvailableItems]
                        );
                      }}
                      className="text-left bg-[#e5f7f4] hover:bg-[#d8f3ee] rounded-xl p-3.5 transition-colors cursor-pointer group"
                    >
                      <div className="text-xs text-[#007766] flex items-center justify-between gap-1">
                        <span>สต๊อกพร้อมโอน (รอโอน+ว่าง)</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#007766] opacity-75 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                      </div>
                      <div className="text-xl font-bold text-[#007766] mt-1">
                        {sellableStockCnt.toLocaleString('th-TH')} หลัง
                      </div>
                      <div className="text-xs text-[#007766]/80 mt-0.5">
                        มูลค่า {formatMillions(sellableStockVal)} ล้านบาท
                      </div>
                    </button>
                  </div>

                  <div className="divide-y divide-[#eef3f9] text-sm">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPlotsDrilldown(
                          `บ้านรอโอนกรรมสิทธิ์ ปี ${thaiYear} (${selectedYear})`,
                          `รวม ${sumYearWaitCnt} หลัง • ราคาขาย ฿${formatBahtInt(sumYearWaitVal)} • ทด. ฿${formatBahtInt(sumYearWaitAppraisal)}`,
                          ytdWaitingItems
                        );
                      }}
                      className="w-full py-2.5 px-2 -mx-2 rounded-lg hover:bg-[#f4f8ff] transition-colors flex items-center justify-between cursor-pointer group"
                    >
                      <span className="text-[#5c718a]">บ้านรอโอนปัจจุบัน (ราคาขาย)</span>
                      <span className="flex items-center gap-2 font-bold text-[#132c50]">
                        <span>{sumYearWaitCnt} หลัง • {formatBahtInt(sumYearWaitVal)} บ.</span>
                        <ChevronRight className="w-4 h-4 text-[#9aa9bc] group-hover:text-[#154eb3]" />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPlotsDrilldown(
                          `บ้านรอโอนกรรมสิทธิ์ (ยอด ทด.)`,
                          `รวม ${sumYearWaitCnt} หลัง • ราคาขาย ฿${formatBahtInt(sumYearWaitVal)} • ทด. ฿${formatBahtInt(sumYearWaitAppraisal)}`,
                          ytdWaitingItems
                        );
                      }}
                      className="w-full py-2.5 px-2 -mx-2 rounded-lg hover:bg-[#f4f8ff] transition-colors flex items-center justify-between cursor-pointer group"
                    >
                      <span className="text-[#5c718a]">ยอด ทด. ของบ้านรอโอน</span>
                      <span className="flex items-center gap-2 font-bold text-[#007766]">
                        <span>{formatBahtInt(sumYearWaitAppraisal)} บ.</span>
                        <ChevronRight className="w-4 h-4 text-[#9aa9bc] group-hover:text-[#154eb3]" />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPlotsDrilldown(
                          'รายการบ้านว่างพร้อมขาย/เช่า',
                          `บ้านว่างทั้งหมด ${sumAvailCnt} หลัง • มูลค่ารวม ฿${formatBahtInt(sumAvailVal)}`,
                          ytdAvailableItems
                        );
                      }}
                      className="w-full py-2.5 px-2 -mx-2 rounded-lg hover:bg-[#f4f8ff] transition-colors flex items-center justify-between cursor-pointer group"
                    >
                      <span className="text-[#5c718a]">บ้านว่างพร้อมขาย</span>
                      <span className="flex items-center gap-2 font-bold text-[#132c50]">
                        <span>{sumAvailCnt} หลัง • {formatBahtInt(sumAvailVal)} บ.</span>
                        <ChevronRight className="w-4 h-4 text-[#9aa9bc] group-hover:text-[#154eb3]" />
                      </span>
                    </button>
                    <div className="py-2.5 flex justify-between">
                      <span className="text-[#5c718a]">ส่วนต่างเทียบเป้าจำนวนหลัง (ไม่รวมบ้านเช่า)</span>
                      <span className="font-bold text-[#154eb3]">
                        {unitsGapAfterSellable > 0
                          ? `ต้องเพิ่มอีก ${unitsGapAfterSellable} หลัง`
                          : `เกินเป้า +${sellableStockCnt - targets.units} หลัง`}
                      </span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="text-[#5c718a]">ส่วนต่างเทียบเป้ามูลค่า (หากโอนครบ {sellableStockCnt} หลัง)</span>
                      <span className="font-bold text-[#007766]">
                        {sellableStockVal >= targetValBaht
                          ? `เกินเป้า +${formatBahtInt(sellableStockVal - targetValBaht)} บ.`
                          : `ยังขาด ${formatBahtInt(targetValBaht - sellableStockVal)} บ.`}
                      </span>
                    </div>
                  </div>
                </>
              )}

              {ceoModal.kind === 'rentals' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-[#e5f7f4] rounded-xl p-3.5">
                      <div className="text-xs text-[#007766]">ค่าเช่ารวมต่อเดือน</div>
                      <div className="text-xl font-bold text-[#007766] mt-1">
                        {formatRentBaht(rentalSummary.totalMonthlyRent)} ฿
                      </div>
                    </div>
                    <div className="bg-[#eff5ff] rounded-xl p-3.5">
                      <div className="text-xs text-[#5c718a]">หากเช่าครบ 12 เดือน</div>
                      <div className="text-xl font-bold text-[#154eb3] mt-1">
                        {formatRentBaht(rentalSummary.annualizedRent)} ฿
                      </div>
                    </div>
                  </div>

                  {rentalSummary.allItems.length === 0 ? (
                    <div className="py-8 text-center text-sm text-[#8394aa]">ยังไม่มีรายการบ้านเช่าในโครงการที่เลือก</div>
                  ) : (
                    <table className="w-full text-xs sm:text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-[#dfe7f1] text-xs text-[#5c718a]">
                          <th className="py-2 text-left">โครงการ / แปลง</th>
                          <th className="py-2 text-left">ผู้เช่า / โปรแกรม</th>
                          <th className="py-2 text-right text-[#007766]">ค่าเช่า/เดือน</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#eef3f9]">
                        {rentalSummary.allItems.map((item, idx) => (
                          <tr key={item.key || `${item.plotId}-${idx}`}>
                            <td className="py-2.5 pr-2 font-bold text-[#132c50]">
                              {item.projectName} แปลง {item.plotName}
                            </td>
                            <td className="py-2.5 pr-2 text-[#5c718a]">
                              <div>{item.customerName || '-'}</div>
                              {item.programLabel && (
                                <div className="text-[11px] text-[#8394aa]">{item.programLabel}</div>
                              )}
                            </td>
                            <td className="py-2.5 text-right font-bold text-[#007766] whitespace-nowrap">
                              {Number(item.monthlyRent || 0) > 0
                                ? `${formatRentBaht(Number(item.monthlyRent))} ฿`
                                : '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </>
              )}

              {ceoModal.kind === 'analysis_row' && (
                <>
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-[#dfe7f1] text-xs text-[#5c718a]">
                        <th className="py-2 text-left">แปลง / วันที่</th>
                        <th className="py-2 text-right">ราคาขาย</th>
                        <th className="py-2 text-right text-[#007766]">ยอด ทด.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eef3f9]">
                      {ceoModal.items.map((item, idx) => (
                        <tr key={item.key || `${item.plotId}-${idx}`}>
                          <td className="py-2.5 pr-2">
                            <div className="font-bold text-[#132c50]">
                              {item.projectName} แปลง {item.plotName}
                            </div>
                            <div className="text-[11px] text-[#60728b]">
                              {item.dateLabel ? `${item.dateLabel} ` : ''}
                              {formatShortThaiDay(item.expectedTransferDate || item.dateValue)}
                              {item.customerName ? ` • ${item.customerName}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right font-semibold text-[#132c50] whitespace-nowrap">
                            {formatBahtInt(item.price)}
                          </td>
                          <td className="py-2.5 text-right font-semibold text-[#007766] whitespace-nowrap">
                            {formatBahtInt(getItemAppraisal(item))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#eff5ff] font-bold">
                        <td className="py-2.5 px-2 rounded-l-lg">รวม ({ceoModal.items.length} หลัง)</td>
                        <td className="py-2.5 px-2 text-right text-[#154eb3] whitespace-nowrap">
                          {formatBahtInt(ceoModal.items.reduce((s, i) => s + Number(i.price || 0), 0))}
                        </td>
                        <td className="py-2.5 px-2 text-right text-[#007766] rounded-r-lg whitespace-nowrap">
                          {formatBahtInt(ceoModal.items.reduce((s, i) => s + getItemAppraisal(i), 0))}
                        </td>
                      </tr>
                    </tfoot>
                  </table>

                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const { title, subtitle, items } = ceoModal;
                        onOpenPlotsDrilldown(title, subtitle, items);
                      }}
                      className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[#154eb3] hover:underline cursor-pointer"
                    >
                      ดูข้อมูลลูกค้าและค้นหาเพิ่มเติม <ArrowUpRight className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </SalesOverlay>
      )}
    </section>
  );
}
