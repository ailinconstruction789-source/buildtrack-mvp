"use client";
import { customerBusinessDay, customerExpectedTransferDay } from '@/lib/sales/customerBusinessDate';
import { extractAgreedPrices, extractCancelledDate, extractExpectedTransferDate } from '@/lib/sales/customerDealDetails';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchSalesWithoutLimit } from '@/lib/sales/fetchWithoutLimit';
import { Loader2, Calendar, TrendingUp, Users, BarChart, ChevronDown, ChevronUp, Search, Building2, X, CheckCircle2, UserCheck, Phone, MapPin, Eye, RefreshCw, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, GripVertical, RotateCcw, SlidersHorizontal, Check } from 'lucide-react';
import WaitingForTransferDetails from './WaitingForTransferDetails';
import { ComposedChart, Bar, Line, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, ResponsiveContainer, LabelList } from 'recharts';
import SalesOverlay from './SalesOverlay';
import { excelReportApi } from '@/lib/sales/excelReportClient';
import { useSalesWorkspaceMode } from './SalesWorkspaceModeProvider';
import { isExternalProject } from '@/lib/projectUtils';
import { classifySalesDeal } from '@/lib/sales/dealClassification';
import {
  appendDeduplicatedOrphanRentalRecords,
  classifyDashboardPlotBucket,
  classifyDashboardRecord,
  findActiveOrPendingRentalContract,
} from '@/lib/sales/dashboardRentalClassification';
import { adminUpdateBookingDate, normalizeUuid } from '@/lib/sales/adminBookingDate';
import AdminBookingDateControl from './AdminBookingDateControl';
import {
  clearSalesExcelCache,
  getSalesExcelMemoryCache,
  readSalesExcelDeviceCache,
  writeSalesExcelCache,
} from '@/lib/sales/salesExcelDashboardCache';
import {
  DASHBOARD_SECTION_LABELS,
  DEFAULT_DESKTOP_KPI_COLUMNS,
  DEFAULT_DESKTOP_RIGHT_STACK,
  DEFAULT_DESKTOP_SECTIONS,
  DEFAULT_MOBILE_ORDER,
  loadDashboardLayout,
  reorderOrderItems,
  saveDashboardLayout,
  type DashboardLayoutState,
  type DesktopKpiColumnId,
  type DesktopRightCardId,
  type DesktopSectionId,
  type MobileSectionId,
} from '@/lib/sales/dashboardLayoutOrder';
import { appAlert } from '@/lib/ui/appDialog';
import CeoExecutiveSummary, { formatThaiSnapshotDate } from './CeoExecutiveSummary';

const getTodayDateStr = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export default function SalesDashboardExcelStyle({ project, onViewDefects, isActive = true, dataRevision = 0, isAdmin = false, cacheUserScope }: { project?: { name?: string | null } | null; onViewDefects?: (plot: any) => void; isActive?: boolean; dataRevision?: number; isAdmin?: boolean; cacheUserScope?: string }) {
  const projectName = project?.name ?? null;
  const workspaceMode = useSalesWorkspaceMode();
  const canonicalData = workspaceMode === 'central';
  const initialCache = useMemo(
    () => getSalesExcelMemoryCache(cacheUserScope, workspaceMode, projectName),
    // Evaluate once on mount for zero-flash hydration
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [identityRevision, setIdentityRevision] = useState(0);
  const mountedRef = useRef(false);
  const activeRef = useRef(false);
  const hasVisibleDataRef = useRef<boolean>(Boolean(initialCache && initialCache.data.plots.length > 0));
  const requestRef = useRef<{ projectName: string | null; revision: number; retry: number; mode: string; loadedAt: number | null; failed: boolean } | null>(null);
  const [loading, setLoading] = useState<boolean>(() => !hasVisibleDataRef.current);
  const [isRevalidating, setIsRevalidating] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() => initialCache?.updatedAt ?? null);
  const [loadError, setLoadError] = useState(false);
  const [retryRevision, setRetryRevision] = useState(0);
  const [data, setData] = useState<any>(() =>
    initialCache?.data ?? { plots: [], sales: [], fallbackSales: [], leads: [], rentalContracts: [], projects: [], houseTypes: [], evidence: [] }
  );
  
  const [selectedDateStr, setSelectedDateStr] = useState<string>(getTodayDateStr);
  const [userSelectedDate, setUserSelectedDate] = useState(false);
  const selectedYear = selectedDateStr.split('-')[0];
  const selectedMonth = selectedDateStr.split('-')[1];

  const [cumulativeYear, setCumulativeYear] = useState<string>(selectedYear);
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string | null>(project?.name || null);
  const [customerSearch, setCustomerSearch] = useState<string>('');

  // Responsive viewport detection & customizable per-device card/section order (Mobile vs Desktop saved separately)
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 767px)').matches;
  });
  const [layoutOrder, setLayoutOrder] = useState<DashboardLayoutState>(() =>
    loadDashboardLayout(cacheUserScope)
  );
  const [summaryViewMode, setSummaryViewMode] = useState<'ceo' | 'detailed'>('ceo');
  const [isEditingLayout, setIsEditingLayout] = useState(false);
  const [dragState, setDragState] = useState<{
    group: 'mobile' | 'desktop_sections' | 'desktop_kpi' | 'desktop_right';
    id: string;
  } | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  useEffect(() => {
    setLayoutOrder(loadDashboardLayout(cacheUserScope));
  }, [cacheUserScope]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mql.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, []);

  const updateLayoutOrder = (updater: (prev: DashboardLayoutState) => DashboardLayoutState) => {
    setLayoutOrder(prev => {
      const next = updater(prev);
      saveDashboardLayout(next, cacheUserScope);
      return next;
    });
  };

  const handleResetCurrentLayout = () => {
    updateLayoutOrder(prev =>
      isMobileViewport
        ? { ...prev, mobileOrder: [...DEFAULT_MOBILE_ORDER] }
        : {
            ...prev,
            desktopSections: [...DEFAULT_DESKTOP_SECTIONS],
            desktopKpiColumns: [...DEFAULT_DESKTOP_KPI_COLUMNS],
            desktopRightStack: [...DEFAULT_DESKTOP_RIGHT_STACK],
          }
    );
  };
  
  // Drill-down Modal State
  const [drilldownModal, setDrilldownModal] = useState<{
    isOpen: boolean;
    title: string;
    subtitle: string;
    type: 'leads' | 'visits' | 'plots' | 'bookings' | 'cancellations';
    items: any[];
  }>({
    isOpen: false,
    title: '',
    subtitle: '',
    type: 'leads',
    items: []
  });
  const [modalSearch, setModalSearch] = useState('');
  const [modalOutcomeFilter, setModalOutcomeFilter] = useState<string>('all');
  const [savingBookingKeys, setSavingBookingKeys] = useState<string[]>([]);

  const handleAdminUpdateBookingDate = async (item: any, newDate: string) => {
    if (!isAdmin || !newDate) return;
    const itemKey = String(item.key || '');
    if (savingBookingKeys.includes(itemKey)) return;

    setSavingBookingKeys(prev => [...prev, itemKey]);
    try {
      const result = await adminUpdateBookingDate({
        bookingDate: newDate,
        saleId: item.saleId || null,
        leadId: item.leadId || null,
      });

      setDrilldownModal(prev => ({
        ...prev,
        items: (prev.items || []).map((row: any) =>
          row.key === itemKey
            ? {
                ...row,
                bookDate: result.booking_date,
                dateValue: prev.type === 'bookings' ? result.booking_date : row.dateValue,
              }
            : row
        ),
      }));
      setRetryRevision(n => n + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'กรุณาลองใหม่';
      appAlert(`บันทึกวันที่จองไม่สำเร็จ: ${msg}`);
    } finally {
      setSavingBookingKeys(prev => prev.filter(k => k !== itemKey));
    }
  };

  useEffect(() => {
    setCumulativeYear(selectedYear);
  }, [selectedYear]);

  useEffect(() => {
    if (projectName) setSelectedProjectFilter(projectName);
  }, [projectName]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!canonicalData) return;
    return excelReportApi.watchIdentity(() => {
      requestRef.current = null;
      hasVisibleDataRef.current = false;
      setLastSyncedAt(null);
      void clearSalesExcelCache();
      setData({ plots: [], sales: [], fallbackSales: [], leads: [], projects: [], houseTypes: [], evidence: [] });
      setIdentityRevision(value => value + 1);
    });
  }, [canonicalData]);

  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(new Set());
  const [showTotalBreakdown, setShowTotalBreakdown] = useState(false);

  const toggleProjectExpand = (proj: string) => {
    setExpandedProjects(prev => {
      const next = new Set(prev);
      if (next.has(proj)) next.delete(proj);
      else next.add(proj);
      return next;
    });
  };

  // Format currency
  const fmtM = (val: number) => new Intl.NumberFormat('th-TH', { style: 'currency', currency: 'THB', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(val);

  useEffect(() => {
    const wasActive = activeRef.current;
    activeRef.current = isActive;
    if (!isActive) return;
    // Retain filter state and share pending loads across hide/show transitions.
    // Reopening a completed report refreshes its metrics without resetting
    // filters. A still-pending load is shared through navigation/Strict Mode.
    const previousRequest = requestRef.current;
    if (previousRequest && previousRequest.projectName === projectName && previousRequest.mode === workspaceMode && !previousRequest.failed
      && previousRequest.revision === dataRevision
      && previousRequest.retry === retryRevision
      && (wasActive || previousRequest.loadedAt === null)
      && (previousRequest.loadedAt === null || Date.now() - previousRequest.loadedAt < 30_000)) return;
    const request = { projectName, revision: dataRevision, retry: retryRevision, mode: workspaceMode, loadedAt: null as number | null, failed: false };
    requestRef.current = request;
    const isCurrentRequest = () => mountedRef.current && requestRef.current === request;
    const fetchAllData = async () => {
      let hasCachedData = hasVisibleDataRef.current && workspaceMode !== 'blocked';

      // Hydrate from per-device IndexedDB cache immediately on cold load / F5 (only when cacheUserScope is active)
      if (!hasCachedData && cacheUserScope && workspaceMode !== 'blocked') {
        const deviceCached = await readSalesExcelDeviceCache(cacheUserScope, workspaceMode, projectName);
        if (!isCurrentRequest()) return;
        if (deviceCached && deviceCached.data.plots.length > 0) {
          hasCachedData = true;
          hasVisibleDataRef.current = true;
          setData(deviceCached.data);
          setLastSyncedAt(deviceCached.updatedAt);
          setLoading(false);
        }
      }

      if (hasCachedData && cacheUserScope) {
        setIsRevalidating(true);
      } else {
        setLoading(true);
      }
      setLoadError(false);
      try {
        if (workspaceMode === 'blocked') {
          hasVisibleDataRef.current = false;
          throw new Error('ระบบลูกค้ายังไม่พร้อมใช้งาน');
        }
        if (canonicalData) {
          const catalog = async <T,>(query: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
            const result = await query;
            if (result.error || result.data === null) throw new Error('โหลดรายการโครงการไม่ครบ');
            return result.data;
          };
          const [report, plots, houseTypes, projects] = await Promise.all([
            excelReportApi.read(projectName),
            fetchSalesWithoutLimit('plots', { select: '*, house_types(type_name, is_infrastructure)', orderBy: 'id', ascending: true }),
            catalog(supabase.from('house_types').select('*')),
            catalog(supabase.from('projects').select('name, is_closed, layout_data').order('name'))
          ]);
          if (!isCurrentRequest()) return;
          const sales = report.projects.flatMap(project => {
            const forecasts = new Map(project.evidence.forecasts.map(row => [row.saleId, row.expectedTransferDate]));
            return project.map.salePages.flatMap(page => page.rows).map(sale => ({ ...sale,
              sourceKind: 'crm_sale', expectedTransferDate: forecasts.has(sale.saleId)
                ? forecasts.get(sale.saleId) : sale.expectedTransferDate ?? null }));
          });
          if (new Set(sales.map(sale => sale.saleId)).size !== sales.length) throw new Error('รายการจองซ้ำ');
          const nextCanonicalPayload = { plots, sales, fallbackSales: [], leads: [], projects, houseTypes,
            evidence: report.projects.map(project => project.evidence), canonical: true };
          request.loadedAt = Date.now();
          hasVisibleDataRef.current = plots.length > 0;
          setData(nextCanonicalPayload);
          const saved = await writeSalesExcelCache(cacheUserScope, workspaceMode, projectName, nextCanonicalPayload);
          if (isCurrentRequest()) {
            setLastSyncedAt(saved?.updatedAt ?? request.loadedAt);
          }
          return;
        }
        const [pData, hTypeData, projList, lData, rContracts] = await Promise.all([
          fetchSalesWithoutLimit('plots', { select: '*, house_types(type_name, is_infrastructure)', orderBy: 'id', ascending: true }),
          supabase.from('house_types').select('*').then(r => r.data || []),
          supabase.from('projects').select('name, is_closed, layout_data').order('name').then(r => r.data || []),
          fetchSalesWithoutLimit('leads', { orderBy: 'created_at', ascending: false }),
          Promise.resolve(supabase.from('rental_contracts').select('*')).then(r => r.data || []).catch(() => [])
        ]);
        if (!isCurrentRequest()) return;
        
        let allSalesRows: any[] = [];
        const projectNames = (projList || []).map((p: any) => p.name).filter((n: string) => n && n !== 'ลูกค้าทั่วไป');

        // Parallel fetch of sales across all projects via crm_v2_project_sales RPC
        const salesPromises = projectNames.map(async (name: string) => {
          const rows: any[] = [];
          let page = 0;
          let hasMore = true;
          while (hasMore && page < 5 && isCurrentRequest()) {
            const { data: res, error } = await supabase.rpc('crm_v2_project_sales', {
              p_project_name: name,
              p_tab: 'all',
              p_query: '',
              p_page: page
            });
            if (error) break;
            if (res?.rows) rows.push(...res.rows);
            hasMore = Boolean(res?.hasMore);
            page++;
          }
          return rows;
        });

        // Parallel fetch of visit and booking evidence via crm_v2_excel_evidence & booking amounts
        const evidencePromises = projectNames.map(async (name: string) => {
          try {
            const [{ data: ev }, { data: amounts }] = await Promise.all([
              supabase.rpc('crm_v2_excel_evidence', { p_project_name: name }),
              supabase.rpc('crm_v2_excel_booking_amounts', { p_project_name: name })
            ]);
            if (!ev) return null;
            return { projectName: name, ...ev, bookingAmounts: amounts?.rows || [] };
          } catch {
            return null;
          }
        });

        const [rpcResults, evidenceResults] = await Promise.all([
          Promise.all(salesPromises),
          Promise.all(evidencePromises)
        ]);
        if (!isCurrentRequest()) return;
        allSalesRows = rpcResults.flat();
        const allEvidence = evidenceResults.filter(Boolean);

        // Fetch authoritative sales.land_office_price (entered by Sales) so drilldown modals
        // can show the exact ราคา ทด. without mixing in catalog plot appraisal or sale price.
        const saleLandOfficeMap = new Map<string, number>();
        if (allSalesRows.length > 0) {
          try {
            const directLandRows = await fetchSalesWithoutLimit('sales', { select: 'id,land_office_price' });
            (directLandRows || []).forEach((row: any) => {
              const num = Number(row?.land_office_price);
              if (row?.id && Number.isFinite(num) && num > 0) {
                saleLandOfficeMap.set(String(row.id), num);
              }
            });
          } catch {
            // Best-effort: fallback to bookingAmounts / lead notes if direct read is mocked out
          }
        }

        // Fallback: If RPC returned 0 rows (e.g. unauthenticated or role missing), query sales table directly
        let fallbackSales: any[] = [];
        if (allSalesRows.length === 0) {
          const directSales = await fetchSalesWithoutLimit('sales', { select: '*', orderBy: 'created_at', ascending: false });
          const hasAuthoritativeLeads = (lData || []).some((l: any) =>
            l.booking_date || l.transferred_date ||
            ['transferred', 'reserved', 'booked', 'contracted', 'cancelled'].includes((l.status || '').toLowerCase())
          );
          const usableDirectSales = hasAuthoritativeLeads
            ? (directSales || []).filter((s: any) =>
                !(s.booking_route === 'legacy_import' && !s.lead_id && !s.customer_name && !s.customerName && !s.booked_at && !s.transferred_at && !s.cancelled_at)
              )
            : (directSales || []);
          fallbackSales = usableDirectSales;
          if (usableDirectSales && usableDirectSales.length > 0) {
            allSalesRows = usableDirectSales.map((s: any) => {
              const matchedPlot = (pData || []).find((p: any) => p.id === s.plot_id || (p.plot_name === s.plot_id && (!s.project_name || p.project_name === s.project_name)));
              const proj = s.project_name || matchedPlot?.project_name;
              const matchedLead =
                (s.lead_id ? (lData || []).find((l: any) => l.id === s.lead_id) : undefined) ||
                (s.customer_name ? (lData || []).find((l: any) => l.customer_name && l.customer_name.trim() === s.customer_name.trim()) : undefined) ||
                (lData || []).find((l: any) =>
                  (matchedPlot?.highlight_note && l.customer_name && matchedPlot.highlight_note.includes(l.customer_name.trim())) ||
                  (proj && l.project_name === proj && (
                    (s.plot_id && (l.interested_plot_id === s.plot_id || (l.interested_plot_name && (s.plot_id === `${proj}-${l.interested_plot_name}` || matchedPlot?.plot_name === l.interested_plot_name))))
                  ))
                );
              const stageRaw = (s.contract_status || s.crm_stage || s.status || '').toLowerCase();
              const { salePrice: notesSalePrice, landAppraisalPrice: notesTdPrice } = extractAgreedPrices(matchedLead?.notes);
              const salePrice = Number(s.sale_price) || notesSalePrice || Number(matchedPlot?.selling_price || 0);
              const rawSaleLandOffice = Number(s.land_office_price);
              const salesEnteredTdPrice =
                Number.isFinite(rawSaleLandOffice) && rawSaleLandOffice > 0
                  ? rawSaleLandOffice
                  : notesTdPrice && notesTdPrice > 0
                  ? notesTdPrice
                  : null;
              const tdPrice = Number(s.land_office_price) || notesTdPrice || Number(matchedPlot?.land_appraisal_price || 0) || salePrice;
              const expectedTransferDate = s.expected_transfer_date || extractExpectedTransferDate(matchedLead?.notes) || customerExpectedTransferDay(s) || null;

              const isCancelled = stageRaw === 'cancelled' || Boolean(s.cancelled_at);
              const isTransferred = !isCancelled && (
                stageRaw === 'transferred' || stageRaw === 'handover' ||
                Boolean(s.transferred_at) || Boolean(matchedLead?.transferred_date) ||
                (matchedPlot?.sale_status || '').toLowerCase() === 'transferred'
              );

              return {
                saleId: s.id,
                customerId: s.lead_id || s.customer_id || s.customerId || matchedLead?.id,
                customerName: s.customer_name || s.customerName || matchedLead?.customer_name || matchedPlot?.customer_name,
                phone: s.phone || matchedLead?.phone || '',
                plotId: s.plot_id || matchedPlot?.id,
                plotName: matchedPlot?.plot_name || s.plot_id,
                projectName: proj || 'ไม่ระบุโครงการ',
                stage: isCancelled ? 'cancelled'
                  : isTransferred ? 'transferred'
                  : stageRaw === 'contracted' ? 'contracted'
                  : 'booked',
                bookedAt: s.booked_at || matchedLead?.booking_date || (!isCancelled ? s.created_at : null),
                transferredAt: s.transferred_at || matchedLead?.transferred_date || null,
                leadDate: matchedLead?.actual_visit_date || matchedLead?.lead_date || matchedLead?.created_at || null,
                cancelledAt: s.cancelled_at || (isCancelled ? extractCancelledDate(matchedLead?.notes, matchedLead?.lost_reason_detail) : null),
                ownerName: s.agent_name || s.owner_name || matchedLead?.agent_name,
                salePrice,
                tdPrice,
                landOfficePrice: salesEnteredTdPrice,
                expectedTransferDate,
                dealType: s.deal_type || matchedLead?.deal_type || null,
                rentalProgram: s.rental_program || matchedLead?.rental_program || null,
                rentalStatus: s.rental_status || matchedLead?.rental_status || null,
                rentalStartDate: s.rental_start_date || matchedLead?.rental_start_date || null,
                contractDate: s.contract_date || matchedLead?.contract_date || null
              };
            });
          }
        }

        // Enhance existing rows with matched lead info if missing salePrice/tdPrice/expectedTransferDate
        allSalesRows = allSalesRows.map((s: any) => {
          const matchedPlot = (pData || []).find((p: any) => p.id === s.plotId || (p.plot_name === s.plotName && (!s.projectName || p.project_name === s.projectName)));
          const proj = s.projectName || matchedPlot?.project_name;
          const matchedLead =
            (s.customerId ? (lData || []).find((l: any) => l.id === s.customerId) : undefined) ||
            (s.customerName ? (lData || []).find((l: any) => l.customer_name && l.customer_name.trim() === s.customerName.trim() && (!proj || !l.project_name || l.project_name === proj)) : undefined) ||
            (s.customerName ? (lData || []).find((l: any) => l.customer_name && l.customer_name.trim() === s.customerName.trim()) : undefined) ||
            (lData || []).find((l: any) =>
              (matchedPlot?.highlight_note && l.customer_name && matchedPlot.highlight_note.includes(l.customer_name.trim())) ||
              (proj && l.project_name === proj && (
                (s.plotId && (l.interested_plot_id === s.plotId || (l.interested_plot_name && (s.plotId === `${proj}-${l.interested_plot_name}` || matchedPlot?.plot_name === l.interested_plot_name))))
              ))
            );
          const { salePrice: notesSalePrice, landAppraisalPrice: notesTdPrice } = extractAgreedPrices(matchedLead?.notes);
          const resolvedSalePrice = Number(s.salePrice) || notesSalePrice || Number(matchedPlot?.selling_price || 0);
          const directLandOffice = s.saleId ? saleLandOfficeMap.get(String(s.saleId)) : undefined;
          const rawSalesEnteredTd = Number(s.landOfficePrice ?? s.land_office_price ?? directLandOffice ?? 0);
          const salesEnteredTdPrice =
            Number.isFinite(rawSalesEnteredTd) && rawSalesEnteredTd > 0
              ? rawSalesEnteredTd
              : notesTdPrice && notesTdPrice > 0
              ? notesTdPrice
              : null;
          const resolvedTdPrice = Number(s.tdPrice) || notesTdPrice || Number(matchedPlot?.land_appraisal_price || 0) || resolvedSalePrice;
          const resolvedExpTransfer = s.expectedTransferDate || extractExpectedTransferDate(matchedLead?.notes) || customerExpectedTransferDay(s) || null;

          const stageRaw = (s.stage || '').toLowerCase();
          const isCancelled = stageRaw === 'cancelled' ||
            (matchedLead?.status || '').toLowerCase() === 'cancelled' ||
            /cancelled|ยกเลิกจอง|หลุดจอง/i.test(matchedLead?.crm_status || matchedLead?.auto_status || '');
          const isTransferred = !isCancelled && (
            stageRaw === 'transferred' || stageRaw === 'handover' ||
            Boolean(s.transferredAt) || Boolean(s.transferred_at) || Boolean(matchedLead?.transferred_date) ||
            (matchedPlot?.sale_status || '').toLowerCase() === 'transferred'
          );

          const resolvedBookedAt = s.booked_at || s.bookedAt || matchedLead?.booking_date || (!isCancelled ? s.created_at : null);
          const resolvedTransferredAt = s.transferredAt || s.transferred_at || matchedLead?.transferred_date || null;
          const resolvedLeadDate = s.leadDate || matchedLead?.actual_visit_date || matchedLead?.lead_date || matchedLead?.created_at || null;
          const resolvedCancelledAt = s.cancelledAt || s.cancelled_at || (isCancelled ? (extractCancelledDate(matchedLead?.notes, matchedLead?.lost_reason_detail) || matchedLead?.booking_date || null) : null);

          return {
            ...s,
            leadId: s.leadId || s.lead_id || matchedLead?.id || null,
            customerName: s.customerName || matchedLead?.customer_name || matchedPlot?.customer_name,
            phone: s.phone || matchedLead?.phone || '',
            ownerName: s.ownerName || matchedLead?.agent_name,
            stage: isCancelled ? 'cancelled' : isTransferred ? 'transferred' : s.stage,
            bookedAt: resolvedBookedAt,
            transferredAt: resolvedTransferredAt,
            cancelledAt: resolvedCancelledAt,
            leadDate: resolvedLeadDate,
            salePrice: resolvedSalePrice,
            tdPrice: resolvedTdPrice,
            landOfficePrice: salesEnteredTdPrice,
            expectedTransferDate: resolvedExpTransfer,
            dealType: s.dealType || s.deal_type || matchedLead?.deal_type || null,
            rentalProgram: s.rentalProgram || s.rental_program || matchedLead?.rental_program || null,
            rentalStatus: s.rentalStatus || s.rental_status || matchedLead?.rental_status || null,
            rentalStartDate: s.rentalStartDate || s.rental_start_date || matchedLead?.rental_start_date || null,
            contractDate: s.contractDate || s.contract_date || matchedLead?.contract_date || null
          };
        });

        // Append sale-stage & rental-stage leads from lData not yet in allSalesRows (marked isSyntheticLead: true
        // so occupancy classifier NEVER mistakes synthetic rental leads for purchase sales!)
        (lData || []).forEach((l: any) => {
          const deal = classifySalesDeal(l);
          const statusLower = (l.status || '').toLowerCase();
          const crmText = `${l.crm_status || ''} ${l.auto_status || ''} ${l.lost_reason || ''}`;
          const isCancelled = statusLower === 'cancelled' || /cancelled|ยกเลิกจอง|หลุดจอง/i.test(crmText);
          const isPreBookingLost = !isCancelled && (statusLower === 'lost' || /lost|ยุติการซื้อ|ไม่สนใจ|ไม่ซื้อ|ไม่จอง/i.test(crmText));
          if (isPreBookingLost && !l.booking_date && !l.transferred_date) return;
          if (deal.isRentalEnded && !isCancelled && !l.booking_date) return;

          const isTransferred = !isCancelled && !deal.isRentalActive && !deal.isRentalPending && (
            statusLower === 'transferred' ||
            Boolean(l.transferred_date) ||
            /transferred|won|โอนแล้ว|โอนกรรมสิทธิ์/i.test(crmText)
          );
          const isRented = !isCancelled && !isTransferred && (
            deal.isRentalActive ||
            statusLower === 'rented' ||
            l.rental_status === 'Active' ||
            l.rental_status === 'Renewed'
          );
          const isRentalPendingLead = !isCancelled && !isTransferred && !isRented && deal.isRentalPending;
          const isContracted = !isCancelled && !isTransferred && !isRented && !isRentalPendingLead && (
            statusLower === 'contracted' ||
            /contracted|ทำสัญญา|ชำระเงินดาวน์|เตรียมเอกสาร|pre-approval|ยื่นกู้|สินเชื่อผ่าน|รอโอน/i.test(crmText)
          );
          const isBooked = !isCancelled && !isTransferred && !isRented && !isContracted && (
            isRentalPendingLead ||
            Boolean(l.booking_date) ||
            ['reserved', 'booked'].includes(statusLower) ||
            l.rental_status === 'PendingContract' ||
            /booked|reserved|จองแล้ว|วางเงินจอง|จองเช่า/i.test(crmText)
          );

          if (!isCancelled && !isTransferred && !isRented && !isContracted && !isBooked) return;

          const matchedPlot = (pData || []).find((p: any) =>
            l.project_name && p.project_name === l.project_name && p.id === l.interested_plot_id
          ) || (pData || []).find((p: any) =>
            l.project_name && p.project_name === l.project_name && p.plot_name === (l.interested_plot_name || l.interested_plot_id)
          ) || (pData || []).find((p: any) =>
            l.interested_plot_id && p.id === l.interested_plot_id
          ) || (!isCancelled ? (pData || []).find((p: any) =>
            l.customer_name && (!l.project_name || p.project_name === l.project_name) && p.highlight_note && p.highlight_note.includes(l.customer_name.trim())
          ) : undefined);

          const stage = isCancelled ? 'cancelled'
            : isTransferred ? 'transferred'
            : isRented ? 'rented'
            : isContracted ? 'contracted'
            : 'booked';

          const resolvedPlotId = matchedPlot?.id || l.interested_plot_id;
          const resolvedPlotName = matchedPlot?.plot_name || l.interested_plot_name || l.interested_plot_id;
          const resolvedProj = l.project_name || matchedPlot?.project_name || 'ไม่ระบุโครงการ';

          const alreadyExists = allSalesRows.some((s: any) =>
            (s.customerId && s.customerId === l.id) ||
            (l.customer_name && s.customerName && s.customerName.trim() === l.customer_name.trim() && s.stage === stage && (s.projectName === resolvedProj || s.plotId === resolvedPlotId)) ||
            (!s.customerId && !s.customerName && s.plotId && s.plotId === resolvedPlotId && s.stage === stage)
          );
          if (alreadyExists) return;

          const { salePrice: notesSalePrice, landAppraisalPrice: notesTdPrice } = extractAgreedPrices(l.notes);
          const salePrice = notesSalePrice || Number(matchedPlot?.selling_price || 0);
          const tdPrice = notesTdPrice || Number(matchedPlot?.land_appraisal_price || 0) || salePrice;
          const expectedTransferDate = l.expected_transfer_date || l.expectedTransferDate || extractExpectedTransferDate(l.notes);
          const cancelledAt = isCancelled
            ? (l.cancelled_at || l.cancelled_date || extractCancelledDate(l.notes, l.lost_reason_detail) || l.booking_date || null)
            : null;

          allSalesRows.push({
            saleId: `lead-${l.id}`,
            isSyntheticLead: true,
            customerId: l.id,
            customerName: l.customer_name,
            phone: l.phone || '',
            plotId: resolvedPlotId,
            plotName: resolvedPlotName,
            projectName: resolvedProj,
            stage,
            bookedAt: l.booking_date || (!isCancelled ? l.created_at : null),
            transferredAt: l.transferred_date || null,
            leadDate: l.actual_visit_date || l.lead_date || l.created_at || null,
            cancelledAt,
            ownerName: l.agent_name || l.created_by_agent,
            salePrice,
            tdPrice,
            expectedTransferDate,
            dealType: deal.isConvertedToBuy ? 'buy' : (l.deal_type || (isRented || isRentalPendingLead || l.rental_status ? 'rent' : null)),
            rentalProgram: l.rental_program || null,
            rentalStatus: deal.isConvertedToBuy
              ? 'ConvertedToBuy'
              : (l.rental_status || (isRented ? 'Active' : isRentalPendingLead ? 'PendingContract' : null)),
            rentalStartDate: l.rental_start_date || null,
            contractDate: l.contract_date || null
          });
        });

        if (isCurrentRequest()) {
          const nextPayload = {
            plots: pData || [],
            sales: allSalesRows,
            fallbackSales: fallbackSales,
            leads: lData || [],
            rentalContracts: rContracts || [],
            projects: projList || [],
            houseTypes: hTypeData || [],
            evidence: allEvidence
          };
          request.loadedAt = Date.now();
          hasVisibleDataRef.current = (pData || []).length > 0;
          setData(nextPayload);
          const saved = await writeSalesExcelCache(cacheUserScope, workspaceMode, projectName, nextPayload);
          if (isCurrentRequest()) {
            setLastSyncedAt(saved?.updatedAt ?? request.loadedAt);
          }
        }

      } catch (err) {
        if (isCurrentRequest()) {
          request.failed = true;
          if (!hasVisibleDataRef.current || workspaceMode === 'blocked') {
            setLoadError(true);
          }
        }
        console.error("Dashboard error:", err);
      } finally {
        if (isCurrentRequest()) {
          setLoading(false);
          setIsRevalidating(false);
        }
      }
    };

    fetchAllData();
  }, [isActive, projectName, dataRevision, retryRevision, canonicalData, workspaceMode, identityRevision, cacheUserScope]);

  const metrics = useMemo(() => {
    if (!data.plots.length) return null;

    const targetDate = new Date(selectedDateStr);
    const targetMonthPrefix = `${selectedYear}-${selectedMonth.padStart(2, '0')}`;
    const activeProjectName = (selectedProjectFilter && selectedProjectFilter !== 'all') ? selectedProjectFilter : null;

    // Filter plots by project if specified. When viewing all, exclude external projects (งานนอกโครงการ / บ้านสั่งสร้างพิเศษ)
    const activePlots = activeProjectName 
      ? data.plots.filter((p: any) => p.project_name === activeProjectName)
      : data.plots.filter((p: any) => {
          const proj = (data.projects || []).find((pr: any) => pr.name === p.project_name);
          return !isExternalProject(proj || p.project_name);
        });

    // Build unified visits, lead dates, and appraisal amounts from CRM V2 evidence
    const visitMap = new Map<string, {
      key: string;
      customerId?: string;
      customerName?: string;
      phone?: string;
      visitDate: string;
      projectName: string | null;
      plotName?: string | null;
      agentName?: string | null;
      hasSurvey?: boolean;
      status?: string;
    }>();
    const leadMap = new Map<string, {
      key: string;
      customerId?: string;
      customerName?: string;
      phone?: string;
      leadDate: string;
      projectName: string | null;
      plotName?: string | null;
      agentName: string;
      status?: string;
      hasVisited?: boolean;
      visitDate?: string | null;
      hasSurvey?: boolean;
    }>();
    const leadDates = new Map<string, string>();
    const tdPriceMap = new Map<string, number>();

    (data.evidence || []).forEach((ev: any) => {
      const projName = ev.projectName;
      (ev.legacyVisits || []).forEach((v: any) => {
        const k = `legacy:${v.key}`;
        if (!visitMap.has(k)) visitMap.set(k, { key: k, customerId: v.customerId, visitDate: v.visitDate, projectName: projName, hasSurvey: false });
        if (v.leadDate || v.visitDate) {
          const lk = v.customerId ? `cust:${v.customerId}` : k;
          if (!leadMap.has(lk)) leadMap.set(lk, { key: lk, customerId: v.customerId, leadDate: v.leadDate || v.visitDate, projectName: projName, agentName: 'ไม่ระบุ' });
        }
        if (v.customerId && v.leadDate) {
          const prior = leadDates.get(v.customerId);
          if (!prior || v.leadDate < prior) leadDates.set(v.customerId, v.leadDate);
        }
      });
      (ev.completedVisits || []).forEach((v: any) => {
        const k = `live:${v.key}`;
        if (!visitMap.has(k)) visitMap.set(k, { key: k, customerId: v.customerId, visitDate: v.visitDate, projectName: projName, hasSurvey: true });
        if (v.visitDate) {
          const lk = v.customerId ? `cust:${v.customerId}` : k;
          if (!leadMap.has(lk)) leadMap.set(lk, { key: lk, customerId: v.customerId, leadDate: v.visitDate, projectName: projName, agentName: 'ไม่ระบุ' });
        }
        if (v.customerId && v.visitDate) {
          const prior = leadDates.get(v.customerId);
          if (!prior || v.visitDate < prior) leadDates.set(v.customerId, v.visitDate);
        }
      });
      (ev.unassignedLegacyVisits || []).forEach((v: any) => {
        const k = `unassigned:${v.key}`;
        if (!visitMap.has(k)) visitMap.set(k, { key: k, customerId: v.customerId, visitDate: v.visitDate, projectName: null, hasSurvey: false });
        if (v.leadDate || v.visitDate) {
          const lk = v.customerId ? `cust:${v.customerId}` : k;
          if (!leadMap.has(lk)) leadMap.set(lk, { key: lk, customerId: v.customerId, leadDate: v.leadDate || v.visitDate, projectName: null, agentName: 'ไม่ระบุ' });
        }
        if (v.customerId && v.leadDate) {
          const prior = leadDates.get(v.customerId);
          if (!prior || v.leadDate < prior) leadDates.set(v.customerId, v.leadDate);
        }
      });
      (ev.bookingAmounts || []).forEach((b: any) => {
        if (b.saleId && b.tdPrice != null) tdPriceMap.set(b.saleId, Number(b.tdPrice));
      });
    });

    if (!data.canonical && (data.leads || []).length > 0) {
      (data.leads || []).forEach((l: any) => {
        const agentName = (l.agent_name || l.sales_owner || l.created_by_agent || 'ไม่ระบุ').trim() || 'ไม่ระบุ';
        const hasSurvey = Boolean(
          (Array.isArray(l.customer_voices) && l.customer_voices.length > 0) ||
          l.has_survey ||
          /ทำแบบสอบถาม|customer_voices/i.test(l.notes || '')
        );
        const statusLower = String(l.status || '').toLowerCase();
        const isBookedOrTransferredLead = Boolean(
          l.booking_date || l.transferred_date ||
          ['booked', 'reserved', 'contracted', 'transferred', 'rented', 'handover'].includes(statusLower)
        );
        const rawCreatedDay = (l.created_at || l.lead_date || '').split('T')[0];
        const isLegacyBeforeRule = Boolean(rawCreatedDay && rawCreatedDay < '2026-11-18' && statusLower !== 'new');

        // Only count as a real Visit if actual_visit_date is recorded, status is Visit, booked/transferred, survey completed, or legacy pre-rule row
        const visitD =
          l.actual_visit_date ||
          (statusLower === 'visit' || hasSurvey ? (l.contacted_date || l.lead_date) : null) ||
          (isBookedOrTransferredLead ? (l.booking_date || l.lead_date) : null) ||
          (isLegacyBeforeRule ? (l.contacted_date || l.lead_date) : null);

        if (visitD) {
          const cleanDate = visitD.split('T')[0];
          const existingVisit = Array.from(visitMap.values()).find(v => v.customerId && v.customerId === l.id);
          if (existingVisit) {
            existingVisit.agentName = existingVisit.agentName || agentName;
            existingVisit.hasSurvey = Boolean(existingVisit.hasSurvey || hasSurvey);
            existingVisit.customerName = existingVisit.customerName || l.customer_name;
            existingVisit.phone = existingVisit.phone || l.phone;
            existingVisit.plotName = existingVisit.plotName || l.interested_plot_name;
            existingVisit.status = existingVisit.status || l.status || l.crm_status;
          } else {
            const k = `lead-visit:${l.id}`;
            visitMap.set(k, {
              key: k,
              customerId: l.id,
              customerName: l.customer_name,
              phone: l.phone,
              visitDate: cleanDate,
              projectName: l.project_name || null,
              plotName: l.interested_plot_name || null,
              agentName,
              hasSurvey,
              status: l.status || l.crm_status
            });
          }
        }

        const leadD = l.lead_date || l.actual_visit_date || l.contacted_date || l.created_at;
        if (leadD) {
          const cleanDate = leadD.split('T')[0];
          const lk = `cust:${l.id}`;
          leadMap.set(lk, {
            key: lk,
            customerId: l.id,
            customerName: l.customer_name,
            phone: l.phone,
            leadDate: cleanDate,
            projectName: l.project_name || null,
            plotName: l.interested_plot_name || null,
            agentName,
            status: l.status || l.crm_status,
            hasVisited: Boolean(visitD),
            visitDate: visitD ? visitD.split('T')[0] : null,
            hasSurvey: Boolean(hasSurvey)
          });
          if (!leadDates.has(l.id)) leadDates.set(l.id, cleanDate);
          if (l.customer_name) {
            const nameKey = `name:${l.customer_name.trim()}`;
            if (!leadDates.has(nameKey)) leadDates.set(nameKey, cleanDate);
          }
        }
      });
    }

    const allVisits = Array.from(visitMap.values());
    const filteredVisits = activeProjectName 
      ? allVisits.filter(v => v.projectName === activeProjectName)
      : allVisits.filter(v => {
          const proj = (data.projects || []).find((pr: any) => pr.name === v.projectName);
          return !isExternalProject(proj || v.projectName);
        });
    const allLeadItems = Array.from(leadMap.values());
    const filteredLeadItems = activeProjectName
      ? allLeadItems.filter(l => l.projectName === activeProjectName)
      : allLeadItems.filter(l => {
          const proj = (data.projects || []).find((pr: any) => pr.name === l.projectName);
          return !isExternalProject(proj || l.projectName);
        });
    const hasRealVisits = data.canonical || allVisits.length > 0;
    const hasRealLeads = data.canonical || allLeadItems.length > 0;

    // Build unified records from sales (RPC or fallback)
    let records: any[] = [];

    if (data.sales && data.sales.length > 0) {
      records = data.sales.map((s: any) => {
        const matchingPlot = data.plots.find((p: any) => p.id === s.plotId || (p.plot_name === s.plotName && p.project_name === s.projectName));
        const matchingLead =
          (s.customerId ? data.leads?.find((l: any) => l.id === s.customerId) : undefined) ||
          (s.customerName ? data.leads?.find((l: any) => l.customer_name && l.customer_name.trim() === s.customerName.trim() && (!s.projectName || !l.project_name || l.project_name === s.projectName)) : undefined) ||
          (s.customerName ? data.leads?.find((l: any) => l.customer_name && l.customer_name.trim() === s.customerName.trim()) : undefined) ||
          data.leads?.find((l: any) =>
            matchingPlot?.highlight_note && l.customer_name && matchingPlot.highlight_note.includes(l.customer_name.trim())
          );
        const salePrice = data.canonical ? s.salePrice : s.salePrice ? Number(s.salePrice) : Number(matchingPlot?.selling_price || 0);
        const bookDate = s.bookedAt?.split('T')[0] || s.importedHistory?.bookedDate || matchingLead?.booking_date?.split('T')[0] || null;
        const isCancelled = s.stage === 'cancelled' || (matchingLead?.status || '').toLowerCase() === 'cancelled' || /cancelled|ยกเลิกจอง|หลุดจอง/i.test(matchingLead?.crm_status || matchingLead?.auto_status || '');
        const isTransferred = !isCancelled && (['transferred', 'handover'].includes(s.stage) || Boolean(s.transferredAt) || Boolean(matchingLead?.transferred_date));
        const transferDate = isTransferred 
          ? (s.importedHistory?.transferredDate || s.transferredAt?.split('T')[0] || matchingLead?.transferred_date?.split('T')[0] || null) 
          : null;
        const cancelDate = isCancelled 
          ? (s.importedHistory?.cancelledDate || s.cancelledAt?.split('T')[0] || s.cancelled_at?.split('T')[0] || extractCancelledDate(matchingLead?.notes, matchingLead?.lost_reason_detail) || null) 
          : null;
        const customerLeadDate = s.customerId ? (leadDates.get(s.customerId) || (s.customerName ? leadDates.get(`name:${s.customerName.trim()}`) : null)) : null;
        const leadVisitDate = matchingLead?.actual_visit_date?.split('T')[0] || matchingLead?.lead_date?.split('T')[0] || null;
        const createdDate = data.canonical ? customerLeadDate ?? null : customerLeadDate || leadVisitDate || s.leadDate?.split('T')[0] || bookDate || s.created_at?.split('T')[0] || '2025-01-01';
        const tdPrice = s.saleId ? tdPriceMap.get(s.saleId) : null;
        const rawSalesEnteredTd = Number(s.landOfficePrice ?? s.land_office_price ?? tdPrice ?? 0);
        const salesEnteredTdPrice =
          Number.isFinite(rawSalesEnteredTd) && rawSalesEnteredTd > 0
            ? rawSalesEnteredTd
            : (() => {
                const fromNotes = extractAgreedPrices(matchingLead?.notes).landAppraisalPrice;
                return fromNotes && fromNotes > 0 ? fromNotes : null;
              })();
        const resolvedTdPrice = tdPrice ?? s.tdPrice ?? matchingPlot?.land_appraisal_price ?? salePrice;
        const expectedTransfer = customerExpectedTransferDay(s) || s.expectedTransferDate || extractExpectedTransferDate(s.notes) || extractExpectedTransferDate(matchingLead?.notes) || extractExpectedTransferDate(matchingPlot?.highlight_note) || null;

        const matchingContract = findActiveOrPendingRentalContract(data.rentalContracts || [], {
          customerId: s.customerId,
          plotId: s.plotId || matchingPlot?.id,
          plotName: s.plotName,
          projectName: s.projectName,
        });

        const rentalClassification = classifyDashboardRecord({
          record: s,
          matchingLead,
          matchingPlot,
          matchingLiveContract: matchingContract,
          isCancelled,
          isTransferred,
        });

        const dealType = rentalClassification.dealType;
        const rentalProgram = s.rentalProgram || s.rental_program || matchingLead?.rental_program || matchingContract?.program_type || matchingContract?.rental_program || null;
        const rentalStatus = rentalClassification.rentalStatus;
        const rentalStartDate = matchingContract?.lease_start_date?.split('T')[0] || s.rentalStartDate?.split('T')[0] || matchingLead?.rental_start_date?.split('T')[0] || null;
        const contractDate = s.contractDate?.split('T')[0] || matchingLead?.contract_date?.split('T')[0] || matchingContract?.created_at?.split('T')[0] || null;
        const isRental = rentalClassification.isRental;
        const isRentalContracted = rentalClassification.isRentalActive;

        const effectiveStage = isCancelled ? 'cancelled' 
          : isTransferred ? 'transferred' 
          : isRentalContracted ? 'rented'
          : s.stage;

        const status = effectiveStage === 'cancelled' ? 'Cancelled' 
          : ['transferred', 'handover'].includes(effectiveStage) ? 'Transferred' 
          : effectiveStage === 'rented' ? 'Rented'
          : 'Reserved';

        const statusLabel = effectiveStage === 'transferred' ? 'โอนแล้ว' 
          : effectiveStage === 'cancelled' ? 'ยกเลิก' 
          : effectiveStage === 'rented' ? 'ทำสัญญาแล้ว'
          : rentalClassification.isRentalPending ? 'จองเช่า'
          : ['booked', 'contracted'].includes(effectiveStage) ? 'จองแล้ว' 
          : 'รอโอน';

        return {
          id: s.saleId,
          saleId: s.saleId,
          leadId: s.leadId || s.lead_id || matchingLead?.id || (String(s.saleId || '').startsWith('lead-') ? s.customerId : null),
          customerId: s.customerId || matchingLead?.id || null,
          isSyntheticLead: Boolean(s.isSyntheticLead || String(s.saleId || '').startsWith('lead-')),
          plot_id: s.plotId,
          plot_name: s.plotName || s.plotId,
          project_name: s.projectName,
          customer_name: s.customerName || 'ลูกค้าไม่ระบุชื่อ',
          phone: s.phone || '-',
          agent_name: s.ownerName || '-',
          salePrice,
          tdPrice: resolvedTdPrice,
          landOfficePrice: salesEnteredTdPrice,
          status,
          statusLabel,
          stage: effectiveStage,
          bookDate,
          transferDate,
          cancelDate,
          createdDate,
          expectedTransfer,
          expectedTransferDate: expectedTransfer,
          dealType,
          rentalProgram,
          rentalStatus,
          rentalStartDate,
          contractDate,
          isRental,
          isRentalActive: rentalClassification.isRentalActive,
          isRentalPending: rentalClassification.isRentalPending,
          isRentalEnded: rentalClassification.isRentalEnded,
          isRentalContracted,
          isPurchase: rentalClassification.isPurchase,
          isConflict: rentalClassification.isConflict,
          plot: matchingPlot || { id: s.plotId, plot_name: s.plotName, project_name: s.projectName, selling_price: salePrice, land_appraisal_price: resolvedTdPrice },
          sale: { ...s, stage: effectiveStage, tdPrice: resolvedTdPrice, landOfficePrice: salesEnteredTdPrice, expectedTransferDate: expectedTransfer, dealType, rentalProgram, rentalStatus, rentalStartDate, contractDate, isRental, isRentalContracted, isRentalPending: rentalClassification.isRentalPending }
        };
      });
    } else if (data.fallbackSales && data.fallbackSales.length > 0) {
      records = data.fallbackSales.map((s: any) => {
        const matchingPlot = data.plots.find((p: any) => p.id === s.plot_id);
        const matchingLead =
          (s.lead_id ? data.leads?.find((l: any) => l.id === s.lead_id) : undefined) ||
          data.leads?.find((l: any) => l.customer_name && s.customer_name && l.customer_name.trim() === s.customer_name.trim());
        const salePrice = s.sale_price ? Number(s.sale_price) : Number(matchingPlot?.selling_price || 0);
        const rawFallbackTd = Number(s.land_office_price);
        const fallbackNotesTd = extractAgreedPrices(matchingLead?.notes).landAppraisalPrice;
        const fallbackLandOfficePrice =
          Number.isFinite(rawFallbackTd) && rawFallbackTd > 0
            ? rawFallbackTd
            : fallbackNotesTd && fallbackNotesTd > 0
            ? fallbackNotesTd
            : null;
        const isCancelled = s.contract_status === 'Cancelled' || s.crm_stage === 'cancelled';
        const isTransferred = !isCancelled && (s.contract_status === 'Transferred' || s.crm_stage === 'transferred' || Boolean(s.transferred_at) || Boolean(matchingLead?.transferred_date));
        
        const matchingContract = findActiveOrPendingRentalContract(data.rentalContracts || [], {
          customerId: s.lead_id || matchingLead?.id,
          plotId: s.plot_id || matchingPlot?.id,
          plotName: matchingPlot?.plot_name,
          projectName: matchingPlot?.project_name,
        });

        const rentalClassification = classifyDashboardRecord({
          record: s,
          matchingLead,
          matchingPlot,
          matchingLiveContract: matchingContract,
          isCancelled,
          isTransferred,
        });

        const dealType = rentalClassification.dealType;
        const rentalProgram = s.rental_program || matchingLead?.rental_program || matchingContract?.program_type || matchingContract?.rental_program || null;
        const rentalStatus = rentalClassification.rentalStatus;
        const rentalStartDate = matchingContract?.lease_start_date?.split('T')[0] || matchingLead?.rental_start_date?.split('T')[0] || null;
        const contractDate = matchingLead?.contract_date?.split('T')[0] || matchingContract?.created_at?.split('T')[0] || null;
        const isRental = rentalClassification.isRental;
        const isRentalContracted = rentalClassification.isRentalActive;

        const effectiveStage = isCancelled ? 'cancelled' 
          : isTransferred ? 'transferred' 
          : isRentalContracted ? 'rented'
          : (s.crm_stage || s.contract_status);

        const status = effectiveStage === 'cancelled' ? 'Cancelled' 
          : isTransferred ? 'Transferred' 
          : effectiveStage === 'rented' ? 'Rented'
          : 'Reserved';

        return {
          id: s.id,
          saleId: s.id,
          customerId: s.lead_id || matchingLead?.id || null,
          isSyntheticLead: false,
          plot_id: s.plot_id,
          plot_name: matchingPlot?.plot_name || s.plot_id,
          project_name: matchingPlot?.project_name || 'ไม่ระบุ',
          customer_name: matchingLead?.customer_name || s.customer_name || 'ลูกค้าไม่ระบุชื่อ',
          phone: matchingLead?.phone || s.phone || '-',
          agent_name: matchingLead?.agent_name || s.agent_name || '-',
          salePrice,
          landOfficePrice: fallbackLandOfficePrice,
          status,
          stage: effectiveStage,
          bookDate: s.booked_at?.split('T')[0] || matchingLead?.booking_date?.split('T')[0] || (!isCancelled ? s.created_at?.split('T')[0] : null) || null,
          transferDate: isTransferred ? (s.transferred_at?.split('T')[0] || matchingLead?.transferred_date?.split('T')[0] || null) : null,
          cancelDate: s.cancelled_at?.split('T')[0] || (isCancelled ? extractCancelledDate(matchingLead?.notes, matchingLead?.lost_reason_detail) : null) || null,
          createdDate: matchingLead?.actual_visit_date?.split('T')[0] || matchingLead?.lead_date?.split('T')[0] || s.created_at?.split('T')[0] || '2025-01-01',
          expectedTransfer: customerExpectedTransferDay(s),
          dealType,
          rentalProgram,
          rentalStatus,
          rentalStartDate,
          contractDate,
          isRental,
          isRentalActive: rentalClassification.isRentalActive,
          isRentalPending: rentalClassification.isRentalPending,
          isRentalEnded: rentalClassification.isRentalEnded,
          isRentalContracted,
          isPurchase: rentalClassification.isPurchase,
          isConflict: rentalClassification.isConflict,
          plot: matchingPlot,
          sale: { ...s, landOfficePrice: fallbackLandOfficePrice, dealType, rentalProgram, rentalStatus, rentalStartDate, contractDate, isRental, isRentalContracted, isRentalPending: rentalClassification.isRentalPending }
        };
      });
    }

    if (!data.canonical && (data.rentalContracts || []).length > 0) {
      records = appendDeduplicatedOrphanRentalRecords(records, data.rentalContracts || [], data.plots || []);
    }

    // Filter records by project if specified. When viewing all, exclude external projects (งานนอกโครงการ / บ้านสั่งสร้างพิเศษ)
    const filteredRecords = activeProjectName 
      ? records.filter((r: any) => r.plot?.project_name === activeProjectName || r.project_name === activeProjectName)
      : records.filter((r: any) => {
          const pName = r.plot?.project_name || r.project_name;
          const proj = (data.projects || []).find((pr: any) => pr.name === pName);
          return !isExternalProject(proj || pName);
        });
    const unknownHistory = data.canonical ? {
      booking: filteredRecords.filter((r: any) => !r.bookDate).length,
      transfer: filteredRecords.filter((r: any) => ['transferred', 'handover'].includes(r.stage) && !r.transferDate).length,
      cancellation: filteredRecords.filter((r: any) => r.stage === 'cancelled' && !r.cancelDate).length,
      price: filteredRecords.filter((r: any) => r.salePrice == null).length,
    } : null;

    const validRecords = filteredRecords.filter((r: any) => (r.createdDate || r.bookDate || r.cancelDate || '') <= targetDate.toISOString().split('T')[0]);

    // Annual and monthly KPIs
    const targetDayCutoff = targetDate.toISOString().split('T')[0];

    // Current Weekly Cycle: from most recent Wednesday up to targetDayCutoff (Wednesday = 3)
    // Previous Weekly Cycle: from Wednesday prior to that up to the Tuesday before current cycle (full 7-day span)
    const computeWeeklyRange = (dStr: string) => {
      const parts = dStr.split('-').map(Number);
      const curr = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
      const dayOfWeek = curr.getDay(); // 0: Sun, 1: Mon, 2: Tue, 3: Wed, 4: Thu, 5: Fri, 6: Sat
      const diffToWed = (dayOfWeek - 3 + 7) % 7; // days since most recent Wednesday
      
      const startWed = new Date(curr);
      startWed.setDate(curr.getDate() - diffToWed);
      
      const prevWed = new Date(startWed);
      prevWed.setDate(startWed.getDate() - 7);

      const prevTue = new Date(startWed);
      prevTue.setDate(startWed.getDate() - 1);

      const formatYMD = (d: Date) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      };

      const startStr = formatYMD(startWed);
      const endStr = dStr;

      const prevStartStr = formatYMD(prevWed);
      const prevEndStr = formatYMD(prevTue);

      const formatThaiShort = (d: Date) => {
        const thaiMonthsShort = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
        return `${d.getDate()} ${thaiMonthsShort[d.getMonth()]}`;
      };

      const formatThaiRange = (d1: Date, d2: Date) => {
        const thaiMonthsShort = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
        if (d1.getTime() === d2.getTime()) {
          return `${d1.getDate()} ${thaiMonthsShort[d1.getMonth()]}`;
        }
        if (d1.getMonth() === d2.getMonth() && d1.getFullYear() === d2.getFullYear()) {
          return `${d1.getDate()}-${d2.getDate()} ${thaiMonthsShort[d1.getMonth()]}`;
        }
        return `${d1.getDate()} ${thaiMonthsShort[d1.getMonth()]} - ${d2.getDate()} ${thaiMonthsShort[d2.getMonth()]}`;
      };

      const label = startStr === endStr
        ? `${formatThaiShort(startWed)}`
        : formatThaiRange(startWed, curr);

      const prevLabel = formatThaiRange(prevWed, prevTue);

      return { startStr, endStr, label, prevStartStr, prevEndStr, prevLabel };
    };

    const currentWeek = computeWeeklyRange(targetDayCutoff);

    const leadsAccList = hasRealLeads
      ? filteredLeadItems.filter((l: any) => l.leadDate && l.leadDate.startsWith(selectedYear) && l.leadDate <= targetDayCutoff)
      : validRecords.filter((r: any) => r.createdDate && r.createdDate.startsWith(selectedYear) && r.createdDate <= targetDayCutoff);
    const leadsAcc = leadsAccList.length;

    const viewsAccList = hasRealVisits
      ? filteredVisits.filter((v: any) => v.visitDate && v.visitDate.startsWith(selectedYear) && v.visitDate <= targetDayCutoff)
      : validRecords.filter((r: any) => r.createdDate && r.createdDate.startsWith(selectedYear) && r.createdDate <= targetDayCutoff);
    const viewsAcc = viewsAccList.length;
    const surveysAcc = hasRealVisits
      ? viewsAccList.filter((v: any) => v.hasSurvey).length
      : 0;

    // Gross bookings in selectedYear up to targetDate (includes active, transferred, and later cancelled bookings)
    const bookedAcc = filteredRecords.filter((r: any) => r.bookDate && r.bookDate.startsWith(selectedYear) && r.bookDate <= targetDayCutoff);
    const bookedAccRent = bookedAcc.filter((r: any) => r.isRental).length;
    const bookedAccBuy = bookedAcc.length - bookedAccRent;
    const cancelAcc = filteredRecords.filter((r: any) => r.cancelDate && r.cancelDate.startsWith(selectedYear) && r.cancelDate <= targetDayCutoff);
    const transferAcc = filteredRecords.filter((r: any) => r.transferDate && r.transferDate.startsWith(selectedYear) && r.transferDate <= targetDayCutoff);

    const leadsMonth = hasRealLeads
      ? filteredLeadItems.filter((l: any) => l.leadDate && l.leadDate.startsWith(targetMonthPrefix) && l.leadDate <= targetDayCutoff)
      : validRecords.filter((r: any) => r.createdDate?.startsWith(targetMonthPrefix));

    const viewsMonth = hasRealVisits
      ? filteredVisits.filter((v: any) => v.visitDate && v.visitDate.startsWith(targetMonthPrefix) && v.visitDate <= targetDayCutoff)
      : validRecords.filter((r: any) => r.createdDate?.startsWith(targetMonthPrefix));
    const surveysMonth = hasRealVisits
      ? viewsMonth.filter((v: any) => v.hasSurvey).length
      : 0;

    // Weekly Lead and Visit numbers (Cycle: Wednesday to target day)
    const leadsWeek = hasRealLeads
      ? filteredLeadItems.filter((l: any) => l.leadDate && l.leadDate >= currentWeek.startStr && l.leadDate <= currentWeek.endStr)
      : validRecords.filter((r: any) => r.createdDate && r.createdDate >= currentWeek.startStr && r.createdDate <= currentWeek.endStr);

    const leadsPrevWeek = hasRealLeads
      ? filteredLeadItems.filter((l: any) => l.leadDate && l.leadDate >= currentWeek.prevStartStr && l.leadDate <= currentWeek.prevEndStr)
      : validRecords.filter((r: any) => r.createdDate && r.createdDate >= currentWeek.prevStartStr && r.createdDate <= currentWeek.prevEndStr);

    const viewsWeek = hasRealVisits
      ? filteredVisits.filter((v: any) => v.visitDate && v.visitDate >= currentWeek.startStr && v.visitDate <= currentWeek.endStr)
      : validRecords.filter((r: any) => r.createdDate && r.createdDate >= currentWeek.startStr && r.createdDate <= currentWeek.endStr);
    const surveysWeek = hasRealVisits
      ? viewsWeek.filter((v: any) => v.hasSurvey).length
      : 0;

    const viewsPrevWeek = hasRealVisits
      ? filteredVisits.filter((v: any) => v.visitDate && v.visitDate >= currentWeek.prevStartStr && v.visitDate <= currentWeek.prevEndStr)
      : validRecords.filter((r: any) => r.createdDate && r.createdDate >= currentWeek.prevStartStr && r.createdDate <= currentWeek.prevEndStr);
    const surveysPrevWeek = hasRealVisits
      ? viewsPrevWeek.filter((v: any) => v.hasSurvey).length
      : 0;

    // Helper to calculate percentage change
    const calcPctDiff = (curr: number, prev: number) => {
      if (prev === 0) {
        if (curr === 0) return { pct: 0, text: '0%', type: 'neutral' as const };
        return { pct: 100, text: `+${curr}`, type: 'increase' as const };
      }
      const diff = Math.round(((curr - prev) / prev) * 100);
      if (diff > 0) return { pct: diff, text: `+${diff}%`, type: 'increase' as const };
      if (diff < 0) return { pct: diff, text: `${diff}%`, type: 'decrease' as const };
      return { pct: 0, text: '0%', type: 'neutral' as const };
    };

    const leadsWeekDiff = calcPctDiff(leadsWeek.length, leadsPrevWeek.length);
    const viewsWeekDiff = calcPctDiff(viewsWeek.length, viewsPrevWeek.length);
    // Gross bookings in targetMonth up to targetDate (includes active, transferred, and later cancelled bookings)
    const bookedMonth = filteredRecords.filter((r: any) => r.bookDate?.startsWith(targetMonthPrefix) && r.bookDate <= targetDate.toISOString().split('T')[0]);
    const bookedMonthRent = bookedMonth.filter((r: any) => r.isRental).length;
    const bookedMonthBuy = bookedMonth.length - bookedMonthRent;
    const transferMonth = filteredRecords.filter((r: any) => r.transferDate?.startsWith(targetMonthPrefix) && r.transferDate <= targetDate.toISOString().split('T')[0]);
    const cancelMonth = filteredRecords.filter((r: any) => r.cancelDate?.startsWith(targetMonthPrefix) && r.cancelDate <= targetDate.toISOString().split('T')[0]);

    const targetDateStr = targetDate.toISOString().split('T')[0];
    const isCancelledByTargetDate = (r: any) =>
      (Boolean(r.cancelDate) && r.cancelDate <= targetDateStr) ||
      (r.stage === 'cancelled' && !r.cancelDate);

    const expectingTransfer = filteredRecords.filter((r: any) =>
      r.expectedTransfer &&
      r.expectedTransfer.startsWith(targetMonthPrefix) &&
      !r.transferDate &&
      !isCancelledByTargetDate(r)
    );
    const carriedOverTransfers = filteredRecords.filter((r: any) =>
      r.expectedTransfer &&
      r.expectedTransfer < targetMonthPrefix &&
      !r.transferDate &&
      !isCancelledByTargetDate(r)
    );

    // Group sales by plotId
    const salesByPlot = new Map<string, any[]>();
    filteredRecords.forEach((s: any) => {
      const pid = s.plot_id || s.plot?.id;
      if (pid) {
        if (!salesByPlot.has(pid)) salesByPlot.set(pid, []);
        salesByPlot.get(pid)!.push(s);
      }
    });

    const projectGroups: Record<string, {
      total: number, transferred: number, waiting: number, available: number, priorTransferred: number, rented: number,
      transVal: number, waitVal: number, availVal: number, priorTransVal: number, rentVal: number, baseVal: number,
      transAppraisal: number, waitAppraisal: number, priorTransAppraisal: number,
      transferredPlots: any[], waitingPlots: any[], availablePlots: any[], priorTransferredPlots: any[], rentedPlots: any[]
    }> = {};

    activePlots.forEach((p: any) => {
      const isInfra = p.house_types?.is_infrastructure || data.houseTypes?.find((h: any) => h.id === p.house_type_id)?.is_infrastructure;
      if (isInfra) return;

      const proj = p.project_name || 'ไม่ระบุ';
      if (!projectGroups[proj]) {
        projectGroups[proj] = {
          total: 0, transferred: 0, waiting: 0, available: 0, priorTransferred: 0, rented: 0,
          transVal: 0, waitVal: 0, availVal: 0, priorTransVal: 0, rentVal: 0, baseVal: 0,
          transAppraisal: 0, waitAppraisal: 0, priorTransAppraisal: 0,
          transferredPlots: [], waitingPlots: [], availablePlots: [], priorTransferredPlots: [], rentedPlots: []
        };
      }

      const plotSales = salesByPlot.get(p.id) || [];
      const plotContracts = (data.rentalContracts || []).filter((c: any) =>
        c.plot_id === p.id || (c.project_name === p.project_name && c.plot_name === p.plot_name)
      );
      const plotLeads = (data.leads || []).filter((l: any) =>
        l.interested_plot_id === p.id ||
        (l.project_name === p.project_name && l.interested_plot_name && l.interested_plot_name === p.plot_name)
      );

      const plotClass = classifyDashboardPlotBucket({
        plot: p,
        plotRecords: plotSales,
        plotContracts,
        plotLeads,
        selectedYear,
        targetDateStr,
        isCanonical: Boolean(data.canonical),
      });

      let price = Number(p.selling_price || 0);
      let appraisal = Number(p.land_appraisal_price || 0);

      projectGroups[proj].total++;
      // A completed imported sale with an unknown day is sold stock, but has no
      // justified calendar year. Keep it out of both dated totals and vacancies.
      if (plotClass.bucket === 'skip_unknown_canonical_transfer') return;

      if (plotClass.bucket === 'transferred') {
        const transferInYear = plotClass.transferInYear;
        price = data.canonical ? Number(transferInYear?.salePrice ?? 0) : transferInYear?.salePrice ? Number(transferInYear.salePrice) : price;
        appraisal = transferInYear?.tdPrice || transferInYear?.sale?.tdPrice || appraisal || price;
        if (appraisal <= 0) appraisal = price;

        projectGroups[proj].transferred++;
        projectGroups[proj].transVal += price;
        projectGroups[proj].baseVal += Number(p.selling_price || 0);
        projectGroups[proj].transAppraisal += appraisal;
        projectGroups[proj].transferredPlots.push({ ...p, activeSale: transferInYear, price, appraisal });
      } else if (plotClass.bucket === 'rented') {
        const rentedSale = plotClass.rentedRecord;
        // Prioritize selling_price from plots table (Pricing tab), fallback to activeSale or p.selling_price
        price = Number(p.selling_price || 0) || (rentedSale?.salePrice ? Number(rentedSale.salePrice) : price);
        appraisal = Number(p.land_appraisal_price || 0) || rentedSale?.tdPrice || rentedSale?.sale?.tdPrice || price;
        if (appraisal <= 0) appraisal = price;

        projectGroups[proj].rented++;
        projectGroups[proj].rentVal += price;
        projectGroups[proj].baseVal += Number(p.selling_price || 0);
        projectGroups[proj].rentedPlots.push({ ...p, activeSale: rentedSale, price, appraisal, isPendingRental: plotClass.isPendingRental });
      } else if (plotClass.bucket === 'waiting') {
        const sale = plotClass.waitingSale;
        price = data.canonical ? Number(sale?.salePrice ?? 0) : sale?.salePrice ? Number(sale.salePrice) : price;
        appraisal = sale?.tdPrice || sale?.sale?.tdPrice || appraisal || price;
        if (appraisal <= 0) appraisal = price;

        projectGroups[proj].waiting++;
        projectGroups[proj].waitVal += price;
        projectGroups[proj].baseVal += Number(p.selling_price || 0);
        projectGroups[proj].waitAppraisal += appraisal;
        projectGroups[proj].waitingPlots.push({ ...p, activeSale: sale, price, appraisal });
      } else if (plotClass.bucket === 'priorTransferred') {
        const sale = plotClass.transferPrior;
        price = data.canonical ? Number(sale?.salePrice ?? 0) : sale?.salePrice ? Number(sale.salePrice) : price;
        appraisal = sale?.tdPrice || sale?.sale?.tdPrice || appraisal || price;
        if (appraisal <= 0) appraisal = price;

        projectGroups[proj].priorTransferred++;
        projectGroups[proj].priorTransVal += price;
        projectGroups[proj].priorTransAppraisal += appraisal;
        projectGroups[proj].priorTransferredPlots.push({ ...p, activeSale: sale, price, appraisal });
      } else if (plotClass.bucket === 'available') {
        if (appraisal <= 0) appraisal = price;
        projectGroups[proj].available++;
        projectGroups[proj].availVal += price;
        projectGroups[proj].baseVal += Number(p.selling_price || 0);
        projectGroups[proj].availablePlots.push({ ...p, price, appraisal });
      } else {
        // Non-vacant / RLS-restricted / conflicting / unknown plots are NEVER counted as available
        // and NEVER inflated into purchase sales revenue.
        projectGroups[proj].baseVal += Number(p.selling_price || 0);
      }
    });

    const closedProjects = new Set(
      (data.projects || []).filter((p: any) => p.is_closed).map((p: any) => p.name)
    );

    const allProjectsList = Object.entries(projectGroups).filter(([proj, stats]) => {
      if (selectedProjectFilter && selectedProjectFilter !== 'all') {
        return proj === selectedProjectFilter;
      }
      const isClosed = closedProjects.has(proj);
      const targetProj = (data.projects || []).find((pr: any) => pr.name === proj);
      if (isExternalProject(targetProj || proj)) return false;
      const yearTotal = stats.transferred + stats.waiting + stats.available + (stats.rented || 0);
      return !isClosed && yearTotal > 0;
    });

    let sumYearTransVal = 0, sumYearWaitVal = 0, sumAvailVal = 0, sumPriorTransVal = 0, sumRentedVal = 0;
    let sumYearTransAppraisal = 0, sumYearWaitAppraisal = 0, sumPriorTransAppraisal = 0;
    let sumYearTransCnt = 0, sumYearWaitCnt = 0, sumAvailCnt = 0, sumPriorTransCnt = 0, sumTotalCnt = 0, sumRentedCnt = 0;
    let sumYearBaseVal = 0;

    allProjectsList.forEach(([_, stats]) => {
      sumYearTransVal += stats.transVal; 
      sumYearWaitVal += stats.waitVal; 
      sumRentedVal += (stats.rentVal || 0);
      sumAvailVal += stats.availVal;
      sumPriorTransVal += stats.priorTransVal;
      sumYearBaseVal += (stats.baseVal || 0);

      sumYearTransAppraisal += stats.transAppraisal; 
      sumYearWaitAppraisal += stats.waitAppraisal;
      sumPriorTransAppraisal += stats.priorTransAppraisal;

      sumYearTransCnt += stats.transferred; 
      sumYearWaitCnt += stats.waiting; 
      sumRentedCnt += (stats.rented || 0);
      sumAvailCnt += stats.available; 
      sumPriorTransCnt += stats.priorTransferred;
      sumTotalCnt += stats.total;
    });

    const sumYearSalesVal = sumYearTransVal + sumYearWaitVal;
    const sumYearSalesCnt = sumYearTransCnt + sumYearWaitCnt;
    const sumYearSalesAppraisal = sumYearTransAppraisal + sumYearWaitAppraisal;
    // Total gross value from baseline prices configured in the "ราคาบ้านและที่ดิน" tab
    const sumYearTotalVal = sumYearBaseVal > 0 ? sumYearBaseVal : (sumYearTransVal + sumYearWaitVal + sumRentedVal + sumAvailVal);
    const sumYearTotalCnt = sumYearTransCnt + sumYearWaitCnt + sumRentedCnt + sumAvailCnt;

    // Extract all active waiting plots from allProjectsList (connecting 100% to CRM V2 sales/plots)
    const allWaitingPlots = allProjectsList.flatMap(([_, stats]) => stats.waitingPlots);
    const allYearTransferredPlots = allProjectsList.flatMap(([_, stats]) => stats.transferredPlots || []);
    const allAvailablePlots = allProjectsList.flatMap(([_, stats]) => stats.availablePlots || []);
    const allRentedPortPlots = allProjectsList.flatMap(([_, stats]) => stats.rentedPlots || []);

    const RENTAL_PROG_LABELS: Record<'program_a' | 'program_b' | 'program_c' | 'unspecified', string> = {
      program_a: 'แบบ A (เช่า)',
      program_b: 'แบบ B (เช่าซื้อ)',
      program_c: 'แบบ C (เช่าออม)',
      unspecified: 'ไม่ระบุแบบ',
    };

    const normalizeRentalProgramKey = (raw?: string | null): 'program_a' | 'program_b' | 'program_c' | null => {
      const val = String(raw || '').trim().toLowerCase();
      if (!val) return null;
      if (val === 'program_a' || val === 'a' || val.includes('program_a')) return 'program_a';
      if (val === 'program_b' || val === 'b' || val.includes('program_b')) return 'program_b';
      if (val === 'program_c' || val === 'c' || val.includes('program_c')) return 'program_c';
      if (/แบบ\s*b|rent\s*to\s*own|เช่าซื้อ/i.test(val)) return 'program_b';
      if (/แบบ\s*c|rent\s*and\s*save|เช่าออม|การันตี/i.test(val)) return 'program_c';
      if (/แบบ\s*a|rent\s*\(เช่า\)|เช่าปกติ/i.test(val)) return 'program_a';
      return null;
    };

    const findPlotRentalContract = (plot: any) => {
      const contracts = (data.rentalContracts || []).filter((c: any) =>
        !['cancelled', 'canceled', 'movedout', 'ended', 'terminated'].includes(String(c.status || '').trim().toLowerCase()) &&
        (c.plot_id === plot.id || (c.project_name === plot.project_name && c.plot_name && String(c.plot_name) === String(plot.plot_name)))
      );
      return contracts.sort((a: any, b: any) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())[0] || null;
    };

    const findPlotActiveLead = (plot: any) => {
      const sale = plot.activeSale || plot.sale;
      return (data.leads || []).find((l: any) => {
        const st = String(l.status || '').trim().toLowerCase();
        const rst = String(l.rental_status || '').trim().toLowerCase();
        if (['cancelled', 'canceled', 'lost', 'movedout', 'ended', 'terminated'].includes(st)) return false;
        if (['cancelled', 'canceled', 'movedout', 'ended', 'terminated'].includes(rst)) return false;
        if (sale?.customerId && l.id === sale.customerId) return true;
        if (plot.id && l.interested_plot_id === plot.id) return true;
        if (plot.plot_name && plot.project_name && l.project_name === plot.project_name && String(l.interested_plot_name) === String(plot.plot_name)) return true;
        return false;
      }) || null;
    };

    const resolvePlotRentalProgram = (plot: any): 'program_a' | 'program_b' | 'program_c' | 'unspecified' => {
      const contract = findPlotRentalContract(plot);
      const lead = findPlotActiveLead(plot);
      const sale = plot.activeSale || plot.sale;
      const candidates = [
        contract?.program_type,
        sale?.rentalProgram,
        sale?.rental_program,
        sale?.sale?.rentalProgram,
        sale?.sale?.rental_program,
        lead?.rental_program,
        plot.rental_program,
        plot.highlight_note,
        sale?.crm_status,
        lead?.crm_status,
      ];
      for (const candidate of candidates) {
        const key = normalizeRentalProgramKey(candidate);
        if (key) return key;
      }
      return 'unspecified';
    };

    const getPlotExpectedTransferDate = (plot: any): string | null => {
      const sale = plot.activeSale || plot.sale || plot;
      const direct = customerExpectedTransferDay(sale ?? {}) || sale?.expectedTransferDate || sale?.expectedTransfer || sale?.expected_transfer_date || sale?.rentalStartDate;
      if (direct) return direct;
      const leadNotesExp = extractExpectedTransferDate(sale?.notes) ||
        extractExpectedTransferDate(sale?.crm_status) ||
        extractExpectedTransferDate(plot.highlight_note);
      if (leadNotesExp) return leadNotesExp;

      // Fallback: look up matched lead directly from data.leads
      const matchedLead = (data.leads || []).find((l: any) =>
        !['Cancelled', 'cancelled'].includes(l.status) && (
          (plot.id && (l.interested_plot_id === plot.id || l.interested_plot_name === plot.plot_name)) ||
          (plot.plot_name && plot.project_name && l.project_name === plot.project_name && l.interested_plot_name === plot.plot_name) ||
          (sale?.customerId && l.id === sale.customerId) ||
          (sale?.customerName && l.customer_name && l.customer_name.trim() === sale.customerName.trim()) ||
          (plot.highlight_note && l.customer_name && plot.highlight_note.includes(l.customer_name.trim()))
        )
      );
      if (matchedLead) {
        const leadExp = matchedLead.expected_transfer_date || matchedLead.expectedTransferDate || extractExpectedTransferDate(matchedLead.notes);
        if (leadExp) return leadExp;
      }
      return null;
    };

    const toPlotDrilldownItem = (
      plot: any,
      kind: 'transferred' | 'waiting' | 'rent_contracted' | 'rent_pending' | 'available',
      programKey?: 'program_a' | 'program_b' | 'program_c' | 'unspecified'
    ) => {
      const sale = plot.activeSale || plot.sale;
      const contract = kind === 'rent_contracted' || kind === 'rent_pending' ? findPlotRentalContract(plot) : null;
      const matchedLead = kind === 'available' ? null : findPlotActiveLead(plot);
      const resolvedProg = programKey || (kind === 'rent_contracted' || kind === 'rent_pending' ? resolvePlotRentalProgram(plot) : undefined);
      const progLabel = resolvedProg ? RENTAL_PROG_LABELS[resolvedProg] : '';

      const customerName =
        kind === 'available'
          ? 'บ้านว่างพร้อมขาย/เช่า'
          : (
              contract?.tenant_name ||
              sale?.customer_name ||
              sale?.customerName ||
              matchedLead?.customer_name ||
              plot.current_tenant_name ||
              plot.customer_name ||
              'ลูกค้าไม่ระบุชื่อ'
            );
      const phone =
        kind === 'available'
          ? '-'
          : (sale?.phone || matchedLead?.phone || contract?.tenant_phone || plot.current_tenant_phone || '-');
      const agentName =
        kind === 'available'
          ? '-'
          : (sale?.agent_name || sale?.ownerName || matchedLead?.agent_name || contract?.agent_name || '-');
      const price = Number(plot.price || sale?.salePrice || plot.selling_price || 0);
      const rawSalesTd =
        sale?.landOfficePrice ??
        sale?.sale?.landOfficePrice ??
        sale?.land_office_price ??
        sale?.sale?.land_office_price ??
        extractAgreedPrices(matchedLead?.notes).landAppraisalPrice ??
        null;
      const landOfficePrice =
        kind === 'available' || kind === 'rent_contracted' || kind === 'rent_pending'
          ? null
          : Number.isFinite(Number(rawSalesTd)) && Number(rawSalesTd) > 0
          ? Number(rawSalesTd)
          : null;
      const monthlyRent = Number(contract?.monthly_rent || plot.monthly_rent || matchedLead?.rental_monthly_rent || 0);

      let dateLabel = '';
      let dateValue = '-';
      let statusLabel = '';
      let statusTone: 'emerald' | 'amber' | 'teal' | 'cyan' | 'slate' = 'slate';

      if (kind === 'transferred') {
        dateLabel = 'โอน';
        dateValue = sale?.transferDate || sale?.transferredAt?.split('T')[0] || matchedLead?.transferred_date?.split('T')[0] || '-';
        statusLabel = 'โอนสำเร็จ';
        statusTone = 'emerald';
      } else if (kind === 'waiting') {
        const futureTransfer =
          sale?.transferDate && sale.transferDate > targetDateStr ? sale.transferDate : null;
        const exp = getPlotExpectedTransferDate(plot) || futureTransfer;
        dateLabel = exp ? 'คาดโอน' : 'จอง';
        dateValue = exp || sale?.bookDate || sale?.bookedAt?.split('T')[0] || matchedLead?.booking_date?.split('T')[0] || '-';
        statusLabel = 'รอโอน';
        statusTone = 'amber';
      } else if (kind === 'rent_contracted') {
        dateLabel = 'เริ่มเช่า';
        dateValue = contract?.lease_start_date?.split('T')[0] || plot.lease_start_date?.split('T')[0] || matchedLead?.rental_start_date?.split('T')[0] || sale?.rentalStartDate || '-';
        statusLabel = `เช่าทำสัญญา • ${progLabel}`;
        statusTone = 'teal';
      } else if (kind === 'rent_pending') {
        dateLabel = 'จองเช่า';
        dateValue = sale?.bookDate || matchedLead?.booking_date?.split('T')[0] || matchedLead?.rental_start_date?.split('T')[0] || '-';
        statusLabel = `จองเช่า • ${progLabel}`;
        statusTone = 'cyan';
      } else {
        dateLabel = '';
        dateValue = '-';
        statusLabel = 'บ้านว่าง';
        statusTone = 'slate';
      }

      return {
        key: `${kind}:${plot.id}`,
        plotId: plot.id,
        plotName: plot.plot_name || plot.id || '-',
        projectName: plot.project_name || '-',
        houseModel: plot.house_types?.type_name || plot.house_model || '',
        customerName,
        phone,
        agentName,
        price,
        landOfficePrice,
        appraisalPrice: Number(plot.appraisal || sale?.tdPrice || plot.land_appraisal_price || price || 0),
        monthlyRent,
        dateLabel,
        dateValue,
        expectedTransferDate:
          kind === 'waiting'
            ? (getPlotExpectedTransferDate(plot) || (sale?.transferDate && sale.transferDate > targetDateStr ? sale.transferDate : null))
            : null,
        statusLabel,
        statusTone,
        programKey: resolvedProg,
        programLabel: progLabel,
      };
    };

    const ytdTransferredItems = allYearTransferredPlots.map((p: any) => toPlotDrilldownItem(p, 'transferred'));
    const ytdWaitingItems = allWaitingPlots.map((p: any) => toPlotDrilldownItem(p, 'waiting'));
    const ytdSalesCommittedItems = [...ytdTransferredItems, ...ytdWaitingItems];
    const ytdAvailableItems = allAvailablePlots.map((p: any) => toPlotDrilldownItem(p, 'available'));

    const buildRentalBreakdown = (plotsSubset: any[], kind: 'rent_contracted' | 'rent_pending') => {
      const grouped = {
        all: [] as any[],
        program_a: [] as any[],
        program_b: [] as any[],
        program_c: [] as any[],
        unspecified: [] as any[],
      };
      plotsSubset.forEach((p: any) => {
        const progKey = resolvePlotRentalProgram(p);
        const item = toPlotDrilldownItem(p, kind, progKey);
        grouped.all.push(item);
        grouped[progKey].push(item);
      });
      return grouped;
    };

    const ytdRentContracted = buildRentalBreakdown(
      allRentedPortPlots.filter((p: any) => !p.isPendingRental),
      'rent_contracted'
    );
    const ytdRentPending = buildRentalBreakdown(
      allRentedPortPlots.filter((p: any) => Boolean(p.isPendingRental)),
      'rent_pending'
    );
    const ytdCustomerOccupiedItems = [
      ...ytdSalesCommittedItems,
      ...ytdRentContracted.all,
      ...ytdRentPending.all,
    ];
    const ytdAllHouseItems = [
      ...ytdCustomerOccupiedItems,
      ...ytdAvailableItems,
    ];
    const sumYearCustomerCnt = sumYearSalesCnt + ytdRentContracted.all.length + ytdRentPending.all.length;

    const toBookingDrilldownItem = (r: any, isCancel = false) => {
      const progKey = r.isRental ? normalizeRentalProgramKey(r.rentalProgram || r.rental_program) : null;
      const programLabel = r.isRental ? RENTAL_PROG_LABELS[progKey || 'unspecified'] : '';
      const isCancelledRow = Boolean(
        isCancel ||
        r.stage === 'cancelled' ||
        String(r.status || '').toLowerCase() === 'cancelled' ||
        r.cancelDate
      );
      const isTransferredRow = Boolean(
        !isCancelledRow &&
        !r.isRental &&
        (r.stage === 'transferred' || r.stage === 'handover' || Boolean(r.transferDate))
      );
      const isRentalEndedRow = Boolean(!isCancelledRow && r.isRental && r.isRentalEnded);
      const isRentContractedRow = Boolean(
        !isCancelledRow &&
        !isRentalEndedRow &&
        r.isRental &&
        (
          r.isRentalContracted ||
          r.isRentalActive ||
          r.stage === 'rented' ||
          String(r.status || '').toLowerCase() === 'rented' ||
          ['active', 'renewed'].includes(String(r.rentalStatus || '').toLowerCase())
        )
      );

      let outcomeKey: 'cancelled' | 'transferred' | 'waiting' | 'rent_contracted' | 'rent_pending' | 'rent_ended' = 'waiting';
      let outcomeLabel = 'รอโอน';
      let outcomeTone: 'rose' | 'emerald' | 'amber' | 'teal' | 'cyan' | 'slate' = 'amber';
      let outcomeDateLabel = '';
      let outcomeDate = '';

      if (isCancelledRow) {
        outcomeKey = 'cancelled';
        outcomeLabel = 'ยกเลิกแล้ว';
        outcomeTone = 'rose';
        if (r.cancelDate) {
          outcomeDateLabel = 'ยกเลิก';
          outcomeDate = r.cancelDate;
        }
      } else if (isTransferredRow) {
        outcomeKey = 'transferred';
        outcomeLabel = 'โอนแล้ว';
        outcomeTone = 'emerald';
        if (r.transferDate) {
          outcomeDateLabel = 'โอน';
          outcomeDate = r.transferDate;
        }
      } else if (isRentalEndedRow) {
        outcomeKey = 'rent_ended';
        outcomeLabel = 'ย้ายออกแล้ว';
        outcomeTone = 'slate';
      } else if (isRentContractedRow) {
        outcomeKey = 'rent_contracted';
        outcomeLabel = 'ทำสัญญาเช่าแล้ว';
        outcomeTone = 'teal';
        const startD = r.rentalStartDate || r.contractDate;
        if (startD) {
          outcomeDateLabel = 'เริ่มเช่า';
          outcomeDate = startD;
        }
      } else if (r.isRental) {
        outcomeKey = 'rent_pending';
        outcomeLabel = 'รอทำสัญญาเช่า';
        outcomeTone = 'cyan';
        if (r.rentalStartDate) {
          outcomeDateLabel = 'นัดเริ่มเช่า';
          outcomeDate = r.rentalStartDate;
        }
      } else {
        outcomeKey = 'waiting';
        outcomeLabel = 'รอโอน';
        outcomeTone = 'amber';
        if (r.expectedTransfer) {
          outcomeDateLabel = 'คาดโอน';
          outcomeDate = r.expectedTransfer;
        }
      }

      const bookYear = r.bookDate ? String(r.bookDate).slice(0, 4) : '';
      const cancelYear = r.cancelDate ? String(r.cancelDate).slice(0, 4) : '';
      const isCrossYearCancel = Boolean(
        isCancelledRow && cancelYear && (!bookYear || bookYear < cancelYear)
      );
      const cancelOriginKey: 'same_year' | 'cross_year' = isCrossYearCancel ? 'cross_year' : 'same_year';
      const cancelOriginLabel = isCrossYearCancel
        ? (bookYear ? `ยกเลิกข้ามปี (จองปี ${bookYear})` : 'ยกเลิกข้ามปี (ไม่ระบุวันจอง)')
        : (bookYear ? `จองปี ${bookYear}` : '');

      return {
        key: `${isCancel ? 'cancel' : 'book'}:${r.saleId || r.id || r.customerId}:${r.plot_id || ''}`,
        saleId: r.isSyntheticLead ? null : normalizeUuid(r.saleId || r.id),
        leadId: normalizeUuid(r.leadId || r.lead_id || r.customerId),
        bookDate: r.bookDate || '',
        bookYear,
        cancelYear,
        isCrossYearCancel,
        cancelOriginKey,
        cancelOriginLabel,
        dateValue: isCancel ? (r.cancelDate || '-') : (r.bookDate || '-'),
        customerName: r.customer_name || r.customerName || 'ลูกค้าไม่ระบุชื่อ',
        phone: r.phone || '-',
        projectName: r.project_name || r.projectName || r.plot?.project_name || '-',
        plotName: r.plot?.plot_name || r.plot_name || r.plotName || '-',
        agentName: r.agent_name || r.ownerName || '-',
        isRental: Boolean(r.isRental),
        dealTypeLabel: r.isRental ? (programLabel ? `เช่า • ${programLabel}` : 'เช่า') : 'ซื้อบ้าน',
        programLabel,
        outcomeKey,
        outcomeLabel,
        outcomeTone,
        outcomeDateLabel,
        outcomeDate,
        statusLabel: `${r.isRental ? 'เช่า' : 'ซื้อบ้าน'} ${outcomeLabel}`,
        statusTone: outcomeTone,
        price: Number(r.salePrice || r.plot?.selling_price || 0),
      };
    };

    const bookedAccItems = bookedAcc.map((r: any) => toBookingDrilldownItem(r, false));
    const bookedAccBuyItems = bookedAcc.filter((r: any) => !r.isRental).map((r: any) => toBookingDrilldownItem(r, false));
    const bookedAccRentItems = bookedAcc.filter((r: any) => r.isRental).map((r: any) => toBookingDrilldownItem(r, false));
    const cancelAccItems = cancelAcc.map((r: any) => toBookingDrilldownItem(r, true));
    const cancelAccCrossYearCount = cancelAccItems.filter((i: any) => i.isCrossYearCancel).length;
    const cancelAccSameYearCount = cancelAccItems.length - cancelAccCrossYearCount;

    const bookedMonthItems = bookedMonth.map((r: any) => toBookingDrilldownItem(r, false));
    const bookedMonthBuyItems = bookedMonth.filter((r: any) => !r.isRental).map((r: any) => toBookingDrilldownItem(r, false));
    const bookedMonthRentItems = bookedMonth.filter((r: any) => r.isRental).map((r: any) => toBookingDrilldownItem(r, false));
    const cancelMonthItems = cancelMonth.map((r: any) => toBookingDrilldownItem(r, true));
    const cancelMonthCrossYearCount = cancelMonthItems.filter((i: any) => i.isCrossYearCancel).length;
    const cancelMonthSameYearCount = cancelMonthItems.length - cancelMonthCrossYearCount;
    const transferMonthItems = transferMonth.map((r: any) => {
      const plotObj = r.plot || {
        id: r.plot_id,
        plot_name: r.plot_name || r.plotName || '-',
        project_name: r.project_name || r.projectName || '-',
        selling_price: r.salePrice || 0,
      };
      return toPlotDrilldownItem(
        { ...plotObj, activeSale: r, price: Number(r.salePrice || plotObj.selling_price || 0) },
        'transferred'
      );
    });

    const isPlotExpectingThisMonth = (plot: any) => {
      const expDate = getPlotExpectedTransferDate(plot);
      return Boolean(expDate && expDate.startsWith(targetMonthPrefix));
    };

    const isRentalWaitingThisMonth = (plot: any) => {
      const sale = plot.activeSale || plot.sale || plot;
      const expDate = getPlotExpectedTransferDate(plot);
      if (expDate) return expDate.startsWith(targetMonthPrefix);
      const bDate = sale?.bookDate || sale?.bookedAt;
      return Boolean(bDate && bDate.startsWith(targetMonthPrefix));
    };

    const carriedOverPlots: any[] = [];
    const expectingThisMonthPlots: any[] = [];
    const unscheduledPlots: any[] = [];

    allWaitingPlots.forEach(plot => {
      const expDate = getPlotExpectedTransferDate(plot);
      if (expDate && expDate.startsWith(targetMonthPrefix)) {
        expectingThisMonthPlots.push(plot);
      } else if (expDate && expDate < targetMonthPrefix) {
        carriedOverPlots.push(plot);
      } else {
        unscheduledPlots.push(plot);
      }
    });

    const transferMonthPlots = transferMonth.map((r: any) => r.plot || {
      id: r.plot_id,
      plot_name: r.plot_name,
      project_name: r.project_name,
      selling_price: r.salePrice
    }).filter(Boolean);

    const isPlotRental = (plot: any) => {
      const sale = plot.activeSale || plot.sale || plot;
      if (sale?.isRental || sale?.sale?.isRental) return true;
      const dt = sale?.dealType || sale?.deal_type || sale?.sale?.dealType || sale?.sale?.deal_type;
      if (dt === 'rent' || dt === 'rent_to_own') return true;
      if (sale?.rentalProgram || sale?.rental_program || sale?.rentalStatus || sale?.rental_status) return true;
      const crm = `${sale?.statusLabel || ''} ${sale?.status || ''} ${sale?.stage || ''} ${sale?.crm_status || ''} ${sale?.notes || ''} ${plot.highlight_note || ''}`;
      return /จองเช่า|เช่าออม|สัญญาเช่า|Rent \(เช่า\)|^เช่า:/i.test(crm);
    };

    const saleTransferredPlots = transferMonth.filter((r: any) => !r.isRental);
    const rentFromTransfers = transferMonth.filter((r: any) => r.isRental);

    // Rental contracts active/started lease in targetMonth
    const rentContractedPlotsMap = new Map<string, any>();
    filteredRecords.forEach((r: any) => {
      if (!r.isRental) return;
      const isContracted = r.isRentalContracted || r.stage === 'rented' || r.status === 'Rented' || r.rentalStatus === 'Active';
      if (!isContracted) return;
      const d = r.rentalStartDate || r.contractDate || r.transferDate || r.bookDate;
      if (!d || !d.startsWith(targetMonthPrefix)) return;
      const key = r.plot_id || r.plot?.id || r.plotName || r.id;
      if (key && !rentContractedPlotsMap.has(key)) {
        rentContractedPlotsMap.set(key, r);
      }
    });

    (data.rentalContracts || []).forEach((c: any) => {
      const leaseStart = c.lease_start_date?.split('T')[0];
      if (c.status === 'Active' && leaseStart && leaseStart.startsWith(targetMonthPrefix)) {
        const key = c.plot_id || `${c.project_name}-${c.plot_name}`;
        if (key && !rentContractedPlotsMap.has(key)) {
          const matchingPlot = (data.plots || []).find((p: any) => p.id === c.plot_id || (p.project_name === c.project_name && p.plot_name === c.plot_name));
          if (!activeProjectName || c.project_name === activeProjectName) {
            rentContractedPlotsMap.set(key, {
              id: `contract-${c.id}`,
              saleId: `contract-${c.id}`,
              plot_id: c.plot_id,
              plot_name: c.plot_name,
              project_name: c.project_name,
              customer_name: c.tenant_name || 'ลูกค้าเช่า',
              salePrice: Number(matchingPlot?.selling_price || 0),
              rentalStartDate: leaseStart,
              rentalProgram: c.rental_program,
              isRental: true,
              isRentalContracted: true,
              plot: matchingPlot || { id: c.plot_id, plot_name: c.plot_name, project_name: c.project_name }
            });
          }
        }
      }
    });
    rentFromTransfers.forEach((r: any) => {
      const key = r.plot_id || r.plot?.id || r.id;
      if (key && !rentContractedPlotsMap.has(key)) rentContractedPlotsMap.set(key, r);
    });
    const rentContractedPlots = Array.from(rentContractedPlotsMap.values());

    const allRentedPendingPlots = allProjectsList.flatMap(([_, stats]) =>
      (stats.rentedPlots || []).filter((p: any) => p.isPendingRental)
    );
    const saleWaitingPlots = allWaitingPlots.filter(p => !isPlotRental(p) && isPlotExpectingThisMonth(p));
    const rentWaitingMap = new Map<string, any>();
    [...allRentedPendingPlots, ...allWaitingPlots.filter(p => isPlotRental(p))].forEach(p => {
      if (!isRentalWaitingThisMonth(p)) return;
      const key = p.id || `${p.project_name}-${p.plot_name}`;
      if (key && !rentWaitingMap.has(key)) {
        rentWaitingMap.set(key, p);
      }
    });
    const rentWaitingPlots = Array.from(rentWaitingMap.values());

    const monthTransferredItems = saleTransferredPlots.map((r: any) => {
      const plotObj = r.plot || {
        id: r.plot_id || r.id,
        plot_name: r.plot_name || r.plotName || '-',
        project_name: r.project_name || r.projectName || '-',
        selling_price: r.salePrice || 0,
      };
      return toPlotDrilldownItem(
        { ...plotObj, activeSale: r, price: Number(r.salePrice || plotObj.selling_price || 0) },
        'transferred'
      );
    });
    const monthWaitingItems = saleWaitingPlots.map((p: any) => toPlotDrilldownItem(p, 'waiting'));
    const monthSalesCommittedItems = [...monthTransferredItems, ...monthWaitingItems];
    const monthRentContractedPlotWrappers = rentContractedPlots.map((r: any) => ({
      ...(r.plot || {}),
      id: r.plot?.id || r.plot_id || r.id,
      plot_name: r.plot?.plot_name || r.plot_name || r.plotName || '-',
      project_name: r.plot?.project_name || r.project_name || r.projectName || '-',
      selling_price: r.plot?.selling_price || r.salePrice || 0,
      activeSale: r,
      price: Number(r.salePrice || r.plot?.selling_price || 0),
      rental_program: r.rentalProgram || r.rental_program || r.plot?.rental_program,
      lease_start_date: r.rentalStartDate || r.contractDate || r.plot?.lease_start_date,
    }));
    const monthRentContracted = buildRentalBreakdown(monthRentContractedPlotWrappers, 'rent_contracted');
    const monthRentPending = buildRentalBreakdown(rentWaitingPlots, 'rent_pending');

    // Rental plots matching TransferTrackingMatrixView (ตารางติดตามบ้านรอโอน) for the selected month:
    // includes both contracted rentals and pending rental bookings whose lease_start_date / rental_start_date / expected_transfer_date
    // falls in targetMonthPrefix (excluding closed projects, infrastructure, and ended-only contracts).
    const waitingDetailsRentalMap = new Map<string, any>();
    const activeProjectSet = new Set(allProjectsList.map(([proj]) => proj));
    const rentalCandidatePlotsMap = new Map<string, any>();
    [...allRentedPortPlots, ...monthRentContractedPlotWrappers, ...allWaitingPlots.filter(p => isPlotRental(p)), ...activePlots].forEach((p: any) => {
      if (!p || !p.id) return;
      const key = String(p.id);
      if (!rentalCandidatePlotsMap.has(key)) {
        rentalCandidatePlotsMap.set(key, p);
      }
    });

    rentalCandidatePlotsMap.forEach((p: any) => {
      const proj = p.project_name || 'ไม่ระบุ';
      if (selectedProjectFilter && selectedProjectFilter !== 'all') {
        if (proj !== selectedProjectFilter) return;
      } else {
        if (closedProjects.has(proj)) return;
        const targetProj = (data.projects || []).find((pr: any) => pr.name === proj);
        if (isExternalProject(targetProj || proj)) return;
        if (activeProjectSet.size > 0 && !activeProjectSet.has(proj)) return;
      }

      const isInfra =
        p.house_types?.is_infrastructure ||
        p.house_types?.type_name === 'สาธารณูปโภค' ||
        data.houseTypes?.find((h: any) => h.id === p.house_type_id)?.is_infrastructure;
      if (isInfra) return;

      const matchedAllRentalContracts = (data.rentalContracts || []).filter((c: any) => {
        if (c.project_name && c.project_name !== p.project_name) return false;
        return String(c.plot_id) === String(p.id) || (c.plot_name && String(c.plot_name) === String(p.plot_name));
      });
      const activeRentalContracts = matchedAllRentalContracts.filter(
        (c: any) => !['cancelled', 'canceled', 'movedout', 'ended', 'terminated'].includes(String(c.status || '').trim().toLowerCase())
      );
      const rentalContract = activeRentalContracts
        .sort((a: any, b: any) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())[0] || null;
      const hasOnlyEndedRentalContracts = matchedAllRentalContracts.length > 0 && activeRentalContracts.length === 0;

      const matchedLead = findPlotActiveLead(p);
      const plotSalesForRental = salesByPlot.get(p.id) || [];
      const activeRentalRecord =
        p.activeSale && isPlotRental({ ...p, activeSale: p.activeSale })
          ? p.activeSale
          : plotSalesForRental.find((r: any) => r.isRental && !isCancelledByTargetDate(r)) || null;

      if (hasOnlyEndedRentalContracts && !rentalContract && !matchedLead && !activeRentalRecord) {
        return;
      }

      const isRental = Boolean(
        rentalContract ||
        p.current_tenant_name ||
        p.rental_program ||
        (p.sale_status || '').toLowerCase() === 'rented' ||
        (p.highlight_note && /เช่า:|จองเช่า:/i.test(p.highlight_note)) ||
        activeRentalRecord ||
        isPlotRental(p)
      );
      if (!isRental) return;

      const isRentalContracted = Boolean(
        (rentalContract && ['active', 'renewed', 'convertedtobuy'].includes(String(rentalContract.status || 'active').trim().toLowerCase())) ||
        (p.sale_status || '').toLowerCase() === 'rented' ||
        matchedLead?.active_rental_contract_id ||
        ['active', 'rented', 'contracted'].includes(String(matchedLead?.rental_status || '').trim().toLowerCase()) ||
        (p.lease_start_date && p.current_tenant_name) ||
        (p.highlight_note && /เช่า:/i.test(p.highlight_note) && !/จองเช่า:/i.test(p.highlight_note)) ||
        activeRentalRecord?.isRentalContracted ||
        activeRentalRecord?.stage === 'rented' ||
        activeRentalRecord?.status === 'Rented' ||
        activeRentalRecord?.rentalStatus === 'Active'
      );

      const plotWithSale = activeRentalRecord && !p.activeSale ? { ...p, activeSale: activeRentalRecord } : p;
      const rentalLeaseStartDate =
        customerBusinessDay(rentalContract?.lease_start_date) ||
        customerBusinessDay(p.lease_start_date) ||
        customerBusinessDay(matchedLead?.rental_start_date) ||
        customerBusinessDay(activeRentalRecord?.rentalStartDate) ||
        customerBusinessDay(activeRentalRecord?.contractDate) ||
        getPlotExpectedTransferDate(plotWithSale) ||
        null;

      if (!rentalLeaseStartDate || !rentalLeaseStartDate.startsWith(targetMonthPrefix)) return;

      const resolvedTenantName =
        rentalContract?.tenant_name ||
        p.current_tenant_name ||
        matchedLead?.customer_name ||
        activeRentalRecord?.customer_name ||
        activeRentalRecord?.customerName ||
        p.customer_name ||
        null;

      const resolvedMonthlyRent = Number(
        rentalContract?.monthly_rent ||
        p.rental_monthly_rent ||
        p.monthly_rent ||
        matchedLead?.rental_monthly_rent ||
        activeRentalRecord?.rental_monthly_rent ||
        activeRentalRecord?.monthly_rent ||
        0
      );

      const resolvedRentalProgram =
        rentalContract?.program_type ||
        rentalContract?.rental_program ||
        p.rental_program ||
        matchedLead?.rental_program ||
        activeRentalRecord?.rentalProgram ||
        activeRentalRecord?.rental_program ||
        null;

      waitingDetailsRentalMap.set(String(p.id), {
        ...p,
        isRentalPlotFlag: true,
        isRentalContracted,
        rental_lease_start_date: rentalLeaseStartDate,
        lease_start_date: p.lease_start_date || rentalLeaseStartDate,
        current_tenant_name: resolvedTenantName || p.current_tenant_name,
        rental_program: resolvedRentalProgram || p.rental_program,
        monthly_rent: resolvedMonthlyRent || p.monthly_rent,
        rental_monthly_rent: resolvedMonthlyRent || p.rental_monthly_rent,
        activeSale: {
          ...(activeRentalRecord || p.activeSale || {}),
          isRental: true,
          isRentalContracted,
          customerName: resolvedTenantName || activeRentalRecord?.customerName || p.activeSale?.customerName,
          customer_name: resolvedTenantName || activeRentalRecord?.customer_name || p.activeSale?.customer_name,
          rentalStartDate: rentalLeaseStartDate,
          rentalProgram: resolvedRentalProgram || activeRentalRecord?.rentalProgram || p.activeSale?.rentalProgram,
          monthly_rent: resolvedMonthlyRent || activeRentalRecord?.monthly_rent || p.activeSale?.monthly_rent,
        },
      });
    });

    const waitingDetailsRentalPlots = Array.from(waitingDetailsRentalMap.values());
    const waitingDetailsPlotsMap = new Map<string, any>();
    [...transferMonthPlots, ...expectingThisMonthPlots].forEach((plot: any) => {
      if (!plot || !plot.id) return;
      const key = String(plot.id);
      if (!waitingDetailsPlotsMap.has(key)) {
        waitingDetailsPlotsMap.set(key, plot);
      }
    });
    waitingDetailsRentalPlots.forEach((plot: any) => {
      waitingDetailsPlotsMap.set(String(plot.id), plot);
    });
    const waitingDetailsPlots = Array.from(waitingDetailsPlotsMap.values());

    const saleTransferredVal = saleTransferredPlots.reduce((sum: number, r: any) => sum + (r.salePrice || 0), 0);
    const saleWaitingVal = saleWaitingPlots.reduce((sum: number, p: any) => sum + (p.price || 0), 0);
    const salePipelineVal = saleTransferredVal + saleWaitingVal;
    const salePipelineCount = saleTransferredPlots.length + saleWaitingPlots.length;
    const rentPipelineCount = rentContractedPlots.length + rentWaitingPlots.length;

    const transferMonthVal = transferMonth.reduce((sum: number, r: any) => sum + (r.salePrice || 0), 0);
    const waitingTotalVal = allWaitingPlots.reduce((sum: number, p: any) => sum + (p.price || 0), 0);
    const totalTransferPipelineCount = transferMonth.length + allWaitingPlots.length;
    const totalTransferPipelineVal = transferMonthVal + waitingTotalVal;

    // Annual Gross (all sales booked in selectedYear including cancellations)
    const annualGrossSales = filteredRecords.filter((r: any) => r.bookDate && r.bookDate.startsWith(selectedYear));
    const annualGrossSalePrice = annualGrossSales.reduce((acc: number, r: any) => acc + (r.salePrice || 0), 0);
    const annualGrossTdPrice = annualGrossSales.reduce((acc: number, r: any) => acc + (Number(r.plot?.land_appraisal_price || r.salePrice || 0)), 0);

    const projChartData = allProjectsList.map(([proj, _]) => {
      const bMonth = bookedMonth.filter((r: any) => (r.plot?.project_name === proj || r.project_name === proj)).length;
      const tMonth = transferMonth.filter((r: any) => (r.plot?.project_name === proj || r.project_name === proj)).length;
      return { project: proj, booking: bMonth, transfer: tMonth };
    });

    const months = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
    const years = ['2023', '2024', '2025', '2026'];

    const buildLineData = (dateField: string, excludeCancelled = false) => months.map((m, idx) => {
      const obj: any = { month: m };
      years.forEach(y => {
        const prefix = `${y}-${String(idx + 1).padStart(2, '0')}`;
        obj[`y${y}`] = filteredRecords.filter((r: any) => (!excludeCancelled || r.stage !== 'cancelled') && r[dateField]?.startsWith(prefix)).length;
      });
      return obj;
    });

    const lineChartTransfers = buildLineData('transferDate');
    const lineChartBookings = buildLineData('bookDate');
    const lineChartLeads = months.map((m, idx) => {
      const obj: any = { month: m };
      years.forEach(y => {
        const prefix = `${y}-${String(idx + 1).padStart(2, '0')}`;
        obj[`y${y}`] = hasRealLeads
          ? filteredLeadItems.filter((l: any) => l.leadDate?.startsWith(prefix)).length
          : filteredRecords.filter((r: any) => r.createdDate?.startsWith(prefix)).length;
      });
      return obj;
    });
    const lineChartViews = months.map((m, idx) => {
      const obj: any = { month: m };
      years.forEach(y => {
        const prefix = `${y}-${String(idx + 1).padStart(2, '0')}`;
        obj[`y${y}`] = hasRealVisits
          ? filteredVisits.filter((v: any) => v.visitDate?.startsWith(prefix)).length
          : filteredRecords.filter((r: any) => r.createdDate?.startsWith(prefix)).length;
      });
      return obj;
    });

    let accTransfers = 0;
    let accBookings = 0;
    let accLeads = 0;
    let accViews = 0;

    const currentActualYear = new Date().getFullYear().toString();
    const currentActualMonth = new Date().getMonth();

    const cumulativeChartTransfers = lineChartTransfers.map((item, idx) => {
      accTransfers += (item[`y${cumulativeYear}`] || 0);
      const isFuture = cumulativeYear === currentActualYear && idx > currentActualMonth;
      return { month: item.month, cumulative: isFuture ? null : accTransfers };
    });

    const cumulativeChartBookings = lineChartBookings.map((item, idx) => {
      accBookings += (item[`y${cumulativeYear}`] || 0);
      const isFuture = cumulativeYear === currentActualYear && idx > currentActualMonth;
      return { month: item.month, cumulative: isFuture ? null : accBookings };
    });

    const cumulativeChartLeads = lineChartLeads.map((item, idx) => {
      accLeads += (item[`y${cumulativeYear}`] || 0);
      const isFuture = cumulativeYear === currentActualYear && idx > currentActualMonth;
      return { month: item.month, cumulative: isFuture ? null : accLeads };
    });

    const cumulativeChartViews = lineChartViews.map((item, idx) => {
      accViews += (item[`y${cumulativeYear}`] || 0);
      const isFuture = cumulativeYear === currentActualYear && idx > currentActualMonth;
      return { month: item.month, cumulative: isFuture ? null : accViews };
    });

    // Build Sales Agent Performance summary (Monthly & Annual)
    const agentPerfMap = new Map<string, {
      agentName: string;
      monthLeads: number;
      monthVisits: number;
      monthSurveys: number;
      monthBooked: number;
      monthTransferred: number;
      yearLeads: number;
      yearVisits: number;
      yearSurveys: number;
      yearBooked: number;
      yearTransferred: number;
    }>();

    const ensureAgent = (rawName?: string | null) => {
      const clean = (rawName || '').trim();
      const name = (!clean || clean === '-' || clean.toLowerCase() === 'unknown') ? 'ไม่ระบุเซลล์' : clean;
      if (!agentPerfMap.has(name)) {
        agentPerfMap.set(name, {
          agentName: name,
          monthLeads: 0,
          monthVisits: 0,
          monthSurveys: 0,
          monthBooked: 0,
          monthTransferred: 0,
          yearLeads: 0,
          yearVisits: 0,
          yearSurveys: 0,
          yearBooked: 0,
          yearTransferred: 0
        });
      }
      return agentPerfMap.get(name)!;
    };

    filteredLeadItems.forEach((l: any) => {
      if (!l.leadDate || l.leadDate > targetDayCutoff) return;
      const entry = ensureAgent(l.agentName);
      if (l.leadDate.startsWith(selectedYear)) entry.yearLeads++;
      if (l.leadDate.startsWith(targetMonthPrefix)) entry.monthLeads++;
    });

    filteredVisits.forEach((v: any) => {
      if (!v.visitDate || v.visitDate > targetDayCutoff) return;
      const entry = ensureAgent(v.agentName);
      if (v.visitDate.startsWith(selectedYear)) {
        entry.yearVisits++;
        if (v.hasSurvey) entry.yearSurveys++;
      }
      if (v.visitDate.startsWith(targetMonthPrefix)) {
        entry.monthVisits++;
        if (v.hasSurvey) entry.monthSurveys++;
      }
    });

    bookedAcc.forEach((r: any) => {
      const entry = ensureAgent(r.agent_name);
      entry.yearBooked++;
    });
    bookedMonth.forEach((r: any) => {
      const entry = ensureAgent(r.agent_name);
      entry.monthBooked++;
    });
    transferAcc.forEach((r: any) => {
      const entry = ensureAgent(r.agent_name);
      entry.yearTransferred++;
    });
    transferMonth.forEach((r: any) => {
      const entry = ensureAgent(r.agent_name);
      entry.monthTransferred++;
    });

    const agentPerformanceList = Array.from(agentPerfMap.values())
      .filter(a => a.yearLeads > 0 || a.yearVisits > 0 || a.yearBooked > 0 || a.yearTransferred > 0)
      .sort((a, b) => (b.monthBooked - a.monthBooked) || (b.monthVisits - a.monthVisits) || (b.monthLeads - a.monthLeads) || (b.yearBooked - a.yearBooked) || (b.yearLeads - a.yearLeads));

    return {
      unknownHistory,
      leadsAcc, viewsAcc, surveysAcc, bookedAcc, cancelAcc, transferAcc,
      leadsAccList, viewsAccList,
      bookedAccBuy, bookedAccRent,
      leadsMonth, viewsMonth, surveysMonth, bookedMonth, transferMonth, cancelMonth,
      bookedMonthBuy, bookedMonthRent,
      currentWeek, leadsWeek, viewsWeek, surveysWeek,
      leadsPrevWeek, viewsPrevWeek, surveysPrevWeek,
      leadsWeekDiff, viewsWeekDiff,
      agentPerformanceList,
      expectingTransfer: expectingThisMonthPlots,
      carriedOverTransfers: carriedOverPlots,
      bookedAccItems,
      bookedAccBuyItems,
      bookedAccRentItems,
      cancelAccItems,
      cancelAccCrossYearCount,
      cancelAccSameYearCount,
      bookedMonthItems,
      bookedMonthBuyItems,
      bookedMonthRentItems,
      cancelMonthItems,
      cancelMonthCrossYearCount,
      cancelMonthSameYearCount,
      transferMonthItems,
      ytdTransferredItems,
      ytdWaitingItems,
      ytdSalesCommittedItems,
      ytdAvailableItems,
      ytdRentContracted,
      ytdRentPending,
      ytdCustomerOccupiedItems,
      ytdAllHouseItems,
      sumYearCustomerCnt,
      monthTransferredItems,
      monthWaitingItems,
      monthSalesCommittedItems,
      monthRentContracted,
      monthRentPending,
      allWaitingPlots,
      expectingThisMonthPlots,
      carriedOverPlots,
      unscheduledPlots,
      transferMonthPlots,
      waitingDetailsRentalPlots,
      waitingDetailsPlots,
      totalTransferPipelineCount,
      totalTransferPipelineVal,
      saleTransferredPlots,
      saleWaitingPlots,
      rentContractedPlots,
      rentWaitingPlots,
      salePipelineVal,
      salePipelineCount,
      rentPipelineCount,
      activeProjects: allProjectsList,
      sumYearTransVal, sumYearWaitVal, sumAvailVal, sumPriorTransVal, sumYearTotalVal, sumYearBaseVal,
      sumYearTransAppraisal, sumYearWaitAppraisal, sumPriorTransAppraisal,
      sumYearTransCnt, sumYearWaitCnt, sumAvailCnt, sumPriorTransCnt, sumYearTotalCnt, sumTotalCnt,
      sumRentedCnt, sumRentedVal,
      sumYearSalesVal, sumYearSalesCnt, sumYearSalesAppraisal,
      sumTransVal: sumYearTransVal, sumWaitVal: sumYearWaitVal,
      sumTransAppraisal: sumYearTransAppraisal, sumWaitAppraisal: sumYearWaitAppraisal,
      sumTransCnt: sumYearTransCnt, sumWaitCnt: sumYearWaitCnt,
      annualGrossSalePrice, annualGrossTdPrice, annualGrossCount: annualGrossSales.length,
      projectGroups,
      projChartData,
      lineChartTransfers,
      lineChartBookings,
      lineChartLeads,
      lineChartViews,
      cumulativeChartTransfers,
      cumulativeChartBookings,
      cumulativeChartLeads,
      cumulativeChartViews,
      rawValidRecords: validRecords
    };
  }, [data, selectedDateStr, cumulativeYear, selectedProjectFilter, projectName]);

  if (loading) return (
    <div className="flex flex-col items-center justify-center h-full min-h-[400px] gap-3 text-slate-500">
      <Loader2 className="animate-spin text-blue-600" size={40} />
      <span className="text-sm font-semibold">กำลังโหลดข้อมูลการขายและแปลงบ้านทั้งหมด…</span>
    </div>
  );

  if (loadError) return <div role="alert" className="m-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs font-bold text-rose-900">
    <p>โหลดรายงานไม่สำเร็จ กรุณาลองใหม่</p>
    <button type="button" onClick={() => setRetryRevision(n => n + 1)} className="mt-2 underline">ลองใหม่</button>
  </div>;

  if (!metrics) return <div className="p-8 text-center text-gray-500">ไม่พบข้อมูลในระบบ</div>;

  // Filter customer list by search keyword
  const displayCustomers = customerSearch.trim()
    ? metrics.rawValidRecords.filter((r: any) => {
        const query = customerSearch.toLowerCase();
        return (
          (r.customer_name || '').toLowerCase().includes(query) ||
          (r.phone || '').toLowerCase().includes(query) ||
          (r.plot?.plot_name || r.plot_name || '').toLowerCase().includes(query) ||
          (r.plot?.project_name || r.project_name || '').toLowerCase().includes(query) ||
          (r.agent_name || '').toLowerCase().includes(query)
        );
      })
    : metrics.rawValidRecords;

  return (
    <div className={`${summaryViewMode === 'ceo' ? 'bg-[#f2f5fa]' : 'bg-[#f8fafc]'} h-full overflow-y-auto`}>
      <div className="max-w-[1600px] mx-auto p-4 md:p-6 lg:p-8 space-y-6">
        {metrics.unknownHistory && Object.values(metrics.unknownHistory).some(count => count > 0) && (
          <div role="note" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            ข้อมูลเดิมที่ไม่ทราบ: วันจอง {metrics.unknownHistory.booking}, วันโอน {metrics.unknownHistory.transfer},
            วันยกเลิก {metrics.unknownHistory.cancellation}, ราคา {metrics.unknownHistory.price} รายการ
            — รายงานตามวันและยอดเงินรวมใช้เฉพาะค่าที่ทราบ
          </div>
        )}
        
        {/* HEADER */}
        {summaryViewMode === 'ceo' ? (
          <div className="bg-white px-3.5 py-3 sm:px-6 sm:py-4 rounded-[18px] shadow-[0_3px_9px_rgba(20,53,98,0.03)] border border-[#dfe7f1] overflow-hidden flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-2 gap-y-2.5 lg:gap-3.5">
            {/* Brand (Row 1 Left on Mobile, Left on Desktop) */}
            <div className="order-1 flex items-center gap-2 sm:gap-3 min-w-0 flex-1 lg:flex-none">
              <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 36 34"
                  className="w-7 h-7 sm:w-8 sm:h-8 text-[#154eb3] shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 16L18 4L32 16" />
                  <path d="M7 14V30H29V14" />
                  <path d="M13 30V20H23V30" />
                  <path d="M18 20V30" />
                </svg>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-base sm:text-[22px] font-bold tracking-[0.16em] sm:tracking-[0.22em] text-[#132c50] leading-none">
                      AILIN
                    </span>
                    <span className="hidden sm:inline-block h-5 w-px bg-[#d6e0ee] shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline text-sm font-semibold text-[#5c718a] leading-tight">
                      CEO Dashboard
                    </span>
                  </div>
                  <h1 className="text-[10px] sm:text-[11px] font-medium text-[#8394aa] truncate mt-0.5">
                    <span className="sm:hidden">CEO • </span>Monthly Sale Report {selectedYear}
                    <span className="hidden sm:inline"> • SOMSAMAI PROPERTY</span>
                  </h1>
                </div>
              </div>
            </div>

            {/* Filters (Row 2 full-width 50/50 grid on Mobile, Center-Right on Desktop) */}
            <div className="order-3 lg:order-2 grid grid-cols-2 lg:flex lg:items-center gap-2 w-full lg:w-auto lg:ml-auto">
              {/* Project Filter */}
              <div className="flex items-center gap-1.5 bg-[#f4f7fc] py-1.5 px-2.5 sm:px-3 rounded-xl border border-[#dce5f2] min-w-0">
                <Building2 className="w-3.5 h-3.5 text-[#154eb3] shrink-0" />
                <select
                  aria-label="เลือกโครงการ"
                  value={selectedProjectFilter ?? ''}
                  onChange={e => setSelectedProjectFilter(e.target.value || null)}
                  className="bg-transparent border-none text-xs sm:text-sm font-bold text-[#132c50] focus:ring-0 cursor-pointer outline-none w-full min-w-0 truncate"
                >
                  <option value="">ทุกโครงการ</option>
                  {(data.projects || []).filter((p: any) => !p.is_closed).map((p: any) => (
                    <option key={p.name} value={p.name}>
                      {p.name}{isExternalProject(p) ? ' 🏷️ (งานนอกโครงการ)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Date Picker */}
              <div className="flex items-center gap-1.5 bg-[#f4f7fc] py-1.5 px-2.5 sm:px-3 rounded-xl border border-[#dce5f2] min-w-0">
                <Calendar className="w-3.5 h-3.5 text-[#154eb3] shrink-0" />
                <input
                  type="date"
                  value={selectedDateStr}
                  onChange={e => {
                    setUserSelectedDate(true);
                    setSelectedDateStr(e.target.value);
                  }}
                  className="bg-transparent border-none text-xs sm:text-sm font-bold text-[#132c50] focus:ring-0 cursor-pointer outline-none w-full min-w-0"
                />
                <span className="hidden xl:inline text-xs font-semibold text-[#60728b] border-l border-[#d6e0ee] pl-2 whitespace-nowrap">
                  {formatThaiSnapshotDate(selectedDateStr)}
                </span>
              </div>
            </div>

            {/* Actions: Mode Switcher + Refresh (Row 1 Right on Mobile, Far Right on Desktop) */}
            <div className="order-2 lg:order-3 flex items-center gap-1.5 shrink-0">
              {cacheUserScope && (
                <>
                  {isRevalidating ? (
                    <span className="hidden sm:inline-flex px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-bold items-center gap-1">
                      <RefreshCw size={11} className="animate-spin" /> กำลังซิงค์...
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setRetryRevision(n => n + 1)}
                    disabled={isRevalidating}
                    className="p-1.5 sm:p-2 rounded-xl bg-[#f4f7fc] hover:bg-[#e7f0ff] border border-[#dce5f2] text-[#5c718a] hover:text-[#154eb3] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                    title="รีเฟรชข้อมูลล่าสุดจากเซิร์ฟเวอร์"
                    aria-label="รีเฟรชข้อมูลล่าสุดจากเซิร์ฟเวอร์"
                  >
                    <RefreshCw size={14} className={isRevalidating ? 'animate-spin text-blue-600' : ''} />
                  </button>
                </>
              )}

              {/* Summary Mode Switcher: CEO vs Detailed */}
              <div
                role="group"
                aria-label="สลับโหมดการแสดงผลสรุป"
                className="inline-flex items-center bg-[#e3eaf5] p-0.5 sm:p-1 rounded-[10px] sm:rounded-xl gap-0.5 shrink-0"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSummaryViewMode('ceo');
                    setIsEditingLayout(false);
                  }}
                  aria-label="มุมมองผู้บริหาร"
                  aria-pressed={true}
                  className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-bold bg-white text-[#154eb3] shadow-xs transition-all cursor-pointer whitespace-nowrap"
                >
                  <span className="sm:hidden">ผู้บริหาร</span>
                  <span className="hidden sm:inline">มุมมองผู้บริหาร</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSummaryViewMode('detailed')}
                  aria-label="มุมมองละเอียด"
                  aria-pressed={false}
                  className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold text-[#4c607a] hover:text-[#132c50] transition-all cursor-pointer whitespace-nowrap"
                >
                  <span className="sm:hidden">ละเอียด</span>
                  <span className="hidden sm:inline">มุมมองละเอียด</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-4">
            <div className="bg-blue-900 text-white w-12 h-12 flex items-center justify-center rounded-lg text-2xl font-bold font-serif shadow-inner">A</div>
            <div>
              <h1 className="text-2xl font-black text-blue-900 tracking-tight">Monthly Sale Report {selectedYear}</h1>
              <p className="text-sm font-semibold text-gray-500 tracking-wide uppercase mt-0.5">SOMSAMAI PROPERTY COMPANY LIMITED</p>
            </div>
          </div>
          
          <div className="flex flex-wrap items-center gap-3 lg:gap-4">
            {/* Project Filter */}
            <div className="flex items-center gap-2 bg-gray-50 p-1.5 px-3 rounded-xl border border-gray-200 shadow-sm">
              <Building2 className="w-4 h-4 text-blue-600" />
              <span className="text-xs font-bold text-gray-500">โครงการ:</span>
              <select
                aria-label="เลือกโครงการ"
                value={selectedProjectFilter ?? ''}
                onChange={e => setSelectedProjectFilter(e.target.value || null)}
                className="bg-transparent border-none text-sm font-bold text-blue-900 focus:ring-0 cursor-pointer outline-none"
              >
                <option value="">ทุกโครงการ</option>
                {(data.projects || []).filter((p: any) => !p.is_closed).map((p: any) => (
                  <option key={p.name} value={p.name}>
                    {p.name}{isExternalProject(p) ? ' 🏷️ (งานนอกโครงการ)' : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* KPI Badges */}
            <div className="bg-indigo-50 p-2.5 px-4 rounded-xl border border-indigo-100 shadow-sm flex items-center gap-4">
              <div>
                <div className="text-indigo-800 text-[10px] font-bold uppercase tracking-wider mb-0.5 flex items-center gap-1">
                  <div className="w-1.5 h-1.5 rounded-full bg-indigo-500"></div> ยอดขายรวม (โอน + รอโอน) ปี {selectedYear}
                </div>
                <div className="flex items-baseline gap-2">
                  <div className="text-xl font-black text-indigo-700">{fmtM(metrics.sumYearSalesVal)}</div>
                  <div className="text-[11px] font-bold text-indigo-500 hidden sm:block">
                    {metrics.sumYearSalesCnt} หลัง
                  </div>
                </div>
              </div>
              <div className="border-l border-indigo-200/60 pl-3">
                <div className="text-rose-600 text-[10px] font-bold uppercase tracking-wider mb-0.5 flex items-center gap-1">
                  <div className="w-1.5 h-1.5 rounded-full bg-rose-500"></div> ยอด ท.ด. ปี {selectedYear}
                </div>
                <div className="text-xl font-black text-rose-600">{fmtM(metrics.sumYearSalesAppraisal)}</div>
              </div>
            </div>
            
            {/* Date Picker */}
            <div className="flex items-center gap-2 bg-gray-50 p-1.5 px-3 rounded-xl border border-gray-200 shadow-sm">
              <Calendar className="w-4 h-4 text-blue-600" />
              <input 
                type="date" 
                value={selectedDateStr} 
                onChange={e => {
                  setUserSelectedDate(true);
                  setSelectedDateStr(e.target.value);
                }}
                className="bg-transparent border-none text-sm font-bold text-gray-800 focus:ring-0 cursor-pointer outline-none"
              />
            </div>

            {/* Background Sync Indicator & Manual Refresh */}
            {cacheUserScope && (
              <div className="flex items-center gap-1.5">
                {isRevalidating ? (
                  <span className="px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-bold flex items-center gap-1">
                    <RefreshCw size={11} className="animate-spin" /> กำลังซิงค์...
                  </span>
                ) : lastSyncedAt ? (
                  <span className="text-[11px] font-bold text-slate-400 hidden xl:inline">
                    อัปเดต {new Date(lastSyncedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => setRetryRevision(n => n + 1)}
                  disabled={isRevalidating}
                  className="p-2 rounded-xl bg-gray-50 hover:bg-blue-50 border border-gray-200 text-gray-500 hover:text-blue-700 transition-colors cursor-pointer disabled:opacity-50"
                  title="รีเฟรชข้อมูลล่าสุดจากเซิร์ฟเวอร์"
                  aria-label="รีเฟรชข้อมูลล่าสุดจากเซิร์ฟเวอร์"
                >
                  <RefreshCw size={15} className={isRevalidating ? 'animate-spin text-blue-600' : ''} />
                </button>
              </div>
            )}
            {/* Summary Mode Switcher: CEO vs Detailed */}
            <div
              role="group"
              aria-label="สลับโหมดการแสดงผลสรุป"
              className="inline-flex items-center bg-[#e3eaf5] p-1 rounded-xl gap-0.5"
            >
              <button
                type="button"
                onClick={() => {
                  setSummaryViewMode('ceo');
                  setIsEditingLayout(false);
                }}
                aria-pressed={false}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#4c607a] hover:text-[#132c50] transition-all cursor-pointer"
              >
                มุมมองผู้บริหาร
              </button>
              <button
                type="button"
                onClick={() => setSummaryViewMode('detailed')}
                aria-pressed={true}
                className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-white text-[#154eb3] shadow-xs transition-all cursor-pointer"
              >
                มุมมองละเอียด
              </button>
            </div>
            {/* Customize Layout Toggle Button */}
            <button
              type="button"
              onClick={() => {
                setIsEditingLayout(v => !v);
                setDragState(null);
                setDragOverId(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer shadow-xs ${
                isEditingLayout
                  ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'
                  : 'bg-gray-50 hover:bg-indigo-50 border-gray-200 text-gray-700 hover:text-indigo-700'
              }`}
              title="จัดเรียงลำดับการ์ดและมุมมองหน้าจอนี้ด้วยตัวเอง"
            >
              {isEditingLayout ? <Check size={14} /> : <SlidersHorizontal size={14} />}
              <span>{isEditingLayout ? 'เสร็จสิ้น' : 'จัดเรียงการ์ด'}</span>
            </button>
          </div>
        </div>
        )}

        {isEditingLayout && (
          <div className="bg-indigo-50/90 border border-indigo-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-indigo-950">
              <span className="inline-flex items-center gap-1 bg-indigo-600 text-white text-[11px] font-black px-2.5 py-1 rounded-full shrink-0">
                {isMobileViewport ? '📱 มุมมองมือถือ' : '🖥️ มุมมองคอมพิวเตอร์'}
              </span>
              <span className="font-semibold">
                {isMobileViewport
                  ? 'กดปุ่ม ▲ / ▼ เพื่อเลื่อนลำดับการ์ดแต่ละใบ (บันทึกแยกจากมุมมองคอมอัตโนมัติ)'
                  : 'ลากวางหรือกดปุ่มลูกศรเพื่อสลับตำแหน่งการ์ดและโซนต่างๆ (บันทึกแยกจากมุมมองมือถืออัตโนมัติ)'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetCurrentLayout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-indigo-200 hover:border-rose-200 text-xs font-bold text-slate-700 hover:text-rose-700 transition-colors cursor-pointer"
              >
                <RotateCcw size={13} />
                <span>รีเซ็ตค่าเริ่มต้น</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEditingLayout(false);
                  setDragState(null);
                  setDragOverId(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white transition-colors cursor-pointer"
              >
                <Check size={13} />
                <span>บันทึก &amp; เสร็จสิ้น</span>
              </button>
            </div>
          </div>
        )}

        {(() => {
          const ytdCard = (
          <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col gap-3.5 min-w-0 h-full">
            <div className="flex justify-between items-center mb-0.5 pb-3 border-b border-gray-100">
               <span className="font-bold text-gray-800 text-base">ยอดสะสมประจำปี {selectedYear}</span>
            </div>
            <div className="flex justify-between items-center cursor-pointer hover:bg-indigo-50/50 p-1.5 -mx-1.5 rounded-xl transition-colors group"
              onClick={() => setDrilldownModal({
                isOpen: true,
                title: `รายชื่อลูกค้า Lead สะสม ปี ${selectedYear}`,
                subtitle: `ยอด Lead สะสมทั้งหมด ${metrics.leadsAcc} ราย (มีเครื่องหมายระบุคนเข้าชมแล้ว)`,
                type: 'leads',
                items: metrics.leadsAccList || []
              })}
              title="คลิกเพื่อดูรายชื่อลูกค้า Lead ทั้งหมด"
            >
              <span className="font-bold text-gray-600 text-sm group-hover:text-indigo-900 flex items-center gap-1.5">
                ยอด Lead สะสม <Eye className="w-3.5 h-3.5 text-gray-400 group-hover:text-indigo-600" />
              </span>
              <span className="text-2xl font-black text-indigo-700 underline decoration-indigo-300 decoration-2 underline-offset-4">{metrics.leadsAcc}</span>
            </div>
            <div className="cursor-pointer hover:bg-blue-50/50 p-1.5 -mx-1.5 rounded-xl transition-colors group"
              onClick={() => setDrilldownModal({
                isOpen: true,
                title: `รายชื่อลูกค้าเข้าชมสะสม ปี ${selectedYear}`,
                subtitle: `ยอดลูกค้าเข้าชมสะสมทั้งหมด ${metrics.viewsAcc} ครั้ง (ทำแบบสอบถาม ${metrics.surveysAcc} คน)`,
                type: 'visits',
                items: metrics.viewsAccList || []
              })}
              title="คลิกเพื่อดูรายชื่อลูกค้าที่เข้าชมทั้งหมด"
            >
              <div className="flex justify-between items-center">
                <span className="font-bold text-gray-600 text-sm group-hover:text-blue-900 flex items-center gap-1.5">
                  ยอดลูกค้าเข้าชมสะสม <Eye className="w-3.5 h-3.5 text-gray-400 group-hover:text-blue-600" />
                </span>
                <span className="text-2xl font-black text-blue-900 underline decoration-blue-300 decoration-2 underline-offset-4">{metrics.viewsAcc}</span>
              </div>
              <div className="text-[11px] font-bold text-purple-700 text-right mt-0.5">
                (ทำแบบสอบถาม {metrics.surveysAcc} คน)
              </div>
            </div>
            <div>
              <div
                className="flex justify-between items-center cursor-pointer hover:bg-blue-50/50 p-1.5 -mx-1.5 rounded-xl transition-colors group"
                onClick={() => setDrilldownModal({
                  isOpen: true,
                  title: `รายชื่อลูกค้าจองสะสม ปี ${selectedYear}`,
                  subtitle: `ยอดจองสะสมทั้งหมด ${metrics.bookedAcc.length} ราย (จองซื้อ ${metrics.bookedAccBuy} • จองเช่า ${metrics.bookedAccRent})`,
                  type: 'bookings',
                  items: metrics.bookedAccItems || []
                })}
                title="คลิกเพื่อดูรายชื่อลูกค้าจองสะสมทั้งหมด"
              >
                <span className="font-bold text-gray-600 text-sm group-hover:text-blue-900">ยอดลูกค้าจองสะสม</span>
                <span className="inline-flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-gray-400 group-hover:text-blue-600" />
                  <span className="text-2xl font-black text-blue-900 underline decoration-blue-200 decoration-2 underline-offset-4">{metrics.bookedAcc.length}</span>
                </span>
              </div>
              <div className="mt-1.5 pl-3 border-l-2 border-indigo-200 ml-1.5 space-y-1.5">
                <div
                  className="flex justify-between items-center bg-slate-50/80 hover:bg-slate-100/90 px-2.5 py-1 rounded-xl cursor-pointer transition-colors group"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้าจองซื้อบ้าน ปี ${selectedYear}`,
                    subtitle: `ยอดจองซื้อบ้านสะสมทั้งหมด ${metrics.bookedAccBuy} ราย`,
                    type: 'bookings',
                    items: metrics.bookedAccBuyItems || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้าจองซื้อบ้าน"
                >
                  <span className="font-bold text-slate-700 text-sm flex items-center gap-1.5">
                    🏡 จองซื้อบ้าน <Eye className="w-3 h-3 text-slate-400 group-hover:text-slate-700" />
                  </span>
                  <span className="text-lg font-black text-slate-800">{metrics.bookedAccBuy}</span>
                </div>
                <div
                  className="flex justify-between items-center bg-teal-50/80 hover:bg-teal-100/80 px-2.5 py-1 rounded-xl border border-teal-100/70 cursor-pointer transition-colors group"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้าจองเช่า (Rental) ปี ${selectedYear}`,
                    subtitle: `ยอดจองเช่าสะสมทั้งหมด ${metrics.bookedAccRent} ราย`,
                    type: 'bookings',
                    items: metrics.bookedAccRentItems || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้าจองเช่า"
                >
                  <span className="font-bold text-teal-800 text-sm flex items-center gap-1.5">
                    🔑 จองเช่า (Rental) <Eye className="w-3 h-3 text-teal-500 group-hover:text-teal-800" />
                  </span>
                  <span className="text-lg font-black text-teal-700">{metrics.bookedAccRent}</span>
                </div>
              </div>
            </div>
            <div
              className="bg-red-50 hover:bg-red-100/80 p-3 -mx-3 rounded-lg border border-red-100 cursor-pointer transition-colors group"
              onClick={() => setDrilldownModal({
                isOpen: true,
                title: `รายชื่อลูกค้ายกเลิกสะสม ปี ${selectedYear}`,
                subtitle: metrics.cancelAccCrossYearCount > 0
                  ? `ยอดลูกค้ายกเลิกสะสมทั้งหมด ${metrics.cancelAcc.length} ราย (จองปี ${selectedYear}: ${metrics.cancelAccSameYearCount} ราย • ยกเลิกข้ามปี/จองปีก่อน: ${metrics.cancelAccCrossYearCount} ราย)`
                  : `ยอดลูกค้ายกเลิกสะสมทั้งหมด ${metrics.cancelAcc.length} ราย`,
                type: 'cancellations',
                items: metrics.cancelAccItems || []
              })}
              title="คลิกเพื่อดูรายชื่อลูกค้ายกเลิกสะสม"
            >
              <div className="flex justify-between items-center">
                <span className="font-bold text-red-600 text-sm">ยอดลูกค้ายกเลิกสะสม</span>
                <span className="inline-flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-red-400 group-hover:text-red-600" />
                  <span className="text-2xl font-black text-red-600 underline decoration-red-200 decoration-2 underline-offset-4">{metrics.cancelAcc.length}</span>
                </span>
              </div>
              {metrics.cancelAccCrossYearCount > 0 && (
                <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-red-700/80">
                  <span>จองปี {selectedYear}: {metrics.cancelAccSameYearCount} ราย</span>
                  <span className="bg-amber-100/90 text-amber-900 border border-amber-200 px-1.5 py-0.5 rounded-md font-bold">
                    🔁 ข้ามปี: {metrics.cancelAccCrossYearCount} ราย
                  </span>
                </div>
              )}
            </div>

            {/* โซนสรุปสถานะบ้าน & พอร์ตเช่า (กดดูรายการได้ทุกตัวเลข) */}
            <div className="pt-3 mt-0.5 border-t border-gray-100 space-y-2.5">
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                สรุปสถานะบ้าน (คลิกดูรายแปลง)
              </div>

              {/* 0. บ้านทั้งหมดของปีนี้ */}
              <button
                type="button"
                onClick={() => setDrilldownModal({
                  isOpen: true,
                  title: `บ้านทั้งหมด ปี ${selectedYear}`,
                  subtitle: `รวมทั้งหมด ${metrics.sumYearTotalCnt} หลัง (มีลูกค้า ${metrics.sumYearCustomerCnt} หลัง • ไม่มีลูกค้า ${metrics.sumAvailCnt} หลัง)`,
                  type: 'plots',
                  items: metrics.ytdAllHouseItems || []
                })}
                className="w-full flex items-center justify-between text-left bg-indigo-50/80 hover:bg-indigo-100/70 border border-indigo-200/80 rounded-xl px-3 py-2.5 transition-colors cursor-pointer group"
              >
                <div>
                  <div className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                    🏘️ บ้านทั้งหมด ปี {selectedYear}
                    <Eye className="w-3 h-3 text-indigo-500 group-hover:text-indigo-700" />
                  </div>
                  <div className="text-[10px] font-semibold text-indigo-700/80 mt-0.5">
                    มีลูกค้า {metrics.sumYearCustomerCnt} หลัง • ไม่มีลูกค้า {metrics.sumAvailCnt} หลัง
                  </div>
                </div>
                <span className="text-2xl font-black text-indigo-900 underline decoration-indigo-300 decoration-2 underline-offset-2">
                  {metrics.sumYearTotalCnt}
                </span>
              </button>

              {/* กลุ่มที่ 1: บ้านที่มีลูกค้า (โอนสำเร็จ + รอโอน + เช่าทำสัญญาแล้ว + จองเช่า) */}
              <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-2 space-y-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `บ้านที่มีลูกค้า ปี ${selectedYear}`,
                    subtitle: `รวม ${metrics.sumYearCustomerCnt} หลัง (โอนสำเร็จ ${metrics.sumYearTransCnt} • รอโอน ${metrics.sumYearWaitCnt} • เช่าทำสัญญา ${metrics.ytdRentContracted.all.length} • จองเช่า ${metrics.ytdRentPending.all.length})`,
                    type: 'plots',
                    items: metrics.ytdCustomerOccupiedItems || []
                  })}
                  className="w-full flex items-center justify-between gap-2 text-left hover:bg-white/80 px-1.5 py-1 rounded-lg transition-colors cursor-pointer group"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                      👥 บ้านที่มีลูกค้า
                      <Eye className="w-3 h-3 text-slate-400 group-hover:text-slate-700 shrink-0" />
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500">
                      โอนสำเร็จ • รอโอน • เช่าทำสัญญา • จองเช่า
                    </div>
                  </div>
                  <span className="text-xl font-black text-slate-900 underline decoration-slate-300 decoration-2 underline-offset-2 shrink-0">
                    {metrics.sumYearCustomerCnt}
                  </span>
                </button>

                <div className="space-y-2 pl-2 border-l-2 border-indigo-200/70 min-w-0">
                  {/* 1.1 โอนสำเร็จ + รอโอน (ลูกค้าจองซื้อแล้ว) */}
                  <div className="bg-emerald-50/60 border border-emerald-100 rounded-xl p-2.5 space-y-2">
                    <button
                      type="button"
                      onClick={() => setDrilldownModal({
                        isOpen: true,
                        title: `บ้านโอนสำเร็จ + รอโอน ปี ${selectedYear}`,
                        subtitle: `รวมทั้งหมด ${metrics.sumYearSalesCnt} หลัง (โอนสะสม ${metrics.sumYearTransCnt} หลัง • รอโอน ${metrics.sumYearWaitCnt} หลัง)`,
                        type: 'plots',
                        items: metrics.ytdSalesCommittedItems || []
                      })}
                      className="w-full flex items-center justify-between text-left hover:bg-emerald-100/60 px-1.5 py-1 -mx-1.5 rounded-lg transition-colors cursor-pointer group"
                    >
                      <div>
                        <div className="text-xs font-black text-emerald-950 flex items-center gap-1">
                          🏡 โอนสำเร็จ + รอโอน
                          <Eye className="w-3 h-3 text-emerald-500 group-hover:text-emerald-700" />
                        </div>
                        <div className="text-[10px] font-semibold text-emerald-700/80">ลูกค้าจองซื้อแล้ว</div>
                      </div>
                      <span className="text-xl font-black text-emerald-800 underline decoration-emerald-300 decoration-2 underline-offset-2">
                        {metrics.sumYearSalesCnt}
                      </span>
                    </button>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDrilldownModal({
                          isOpen: true,
                          title: `บ้านโอนสะสม ปี ${selectedYear}`,
                          subtitle: `โอนกรรมสิทธิ์สำเร็จแล้ว ${metrics.sumYearTransCnt} หลัง`,
                          type: 'plots',
                          items: metrics.ytdTransferredItems || []
                        })}
                        className="bg-white hover:bg-emerald-50 border border-emerald-200/70 rounded-lg px-2.5 py-1.5 flex items-center justify-between transition-colors cursor-pointer group"
                      >
                        <span className="text-[11px] font-bold text-emerald-800 flex items-center gap-1">
                          โอนสะสม <Eye className="w-2.5 h-2.5 text-emerald-400 group-hover:text-emerald-700" />
                        </span>
                        <span className="text-base font-black text-emerald-700">{metrics.sumYearTransCnt}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDrilldownModal({
                          isOpen: true,
                          title: `บ้านรอโอนกรรมสิทธิ์`,
                          subtitle: `ลูกค้าจองซื้อแล้ว รอโอนทั้งหมด ${metrics.sumYearWaitCnt} หลัง`,
                          type: 'plots',
                          items: metrics.ytdWaitingItems || []
                        })}
                        className="bg-white hover:bg-amber-50 border border-amber-200/80 rounded-lg px-2.5 py-1.5 flex items-center justify-between transition-colors cursor-pointer group"
                      >
                        <span className="text-[11px] font-bold text-amber-800 flex items-center gap-1">
                          รอโอน <Eye className="w-2.5 h-2.5 text-amber-400 group-hover:text-amber-700" />
                        </span>
                        <span className="text-base font-black text-amber-700">{metrics.sumYearWaitCnt}</span>
                      </button>
                    </div>
                  </div>

                  {/* 1.2 เช่าทำสัญญาแล้ว (แยก 3 แบบ A / B / C) */}
                  <div className="bg-teal-50/60 border border-teal-100 rounded-xl p-2.5 space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setDrilldownModal({
                        isOpen: true,
                        title: `บ้านเช่าทำสัญญาแล้ว (Active)`,
                        subtitle: `รวม ${metrics.ytdRentContracted.all.length} หลัง (แบบ A: ${metrics.ytdRentContracted.program_a.length} • แบบ B: ${metrics.ytdRentContracted.program_b.length} • แบบ C: ${metrics.ytdRentContracted.program_c.length}${metrics.ytdRentContracted.unspecified.length > 0 ? ` • ไม่ระบุ: ${metrics.ytdRentContracted.unspecified.length}` : ''})`,
                        type: 'plots',
                        items: metrics.ytdRentContracted.all
                      })}
                      className="w-full flex items-center justify-between text-left hover:bg-teal-100/60 px-1.5 py-0.5 -mx-1.5 rounded-lg transition-colors cursor-pointer group"
                    >
                      <span className="text-xs font-black text-teal-950 flex items-center gap-1">
                        🔑 เช่าทำสัญญาแล้ว
                        <Eye className="w-3 h-3 text-teal-500 group-hover:text-teal-700" />
                      </span>
                      <span className="text-lg font-black text-teal-800 underline decoration-teal-300 decoration-2 underline-offset-2">
                        {metrics.ytdRentContracted.all.length}
                      </span>
                    </button>
                    <div className="grid grid-cols-3 gap-1">
                      {([
                        { key: 'program_a' as const, code: 'แบบ A', sub: 'เช่า', cls: 'text-blue-700 border-blue-200/80 hover:bg-blue-50' },
                        { key: 'program_b' as const, code: 'แบบ B', sub: 'เช่าซื้อ', cls: 'text-amber-700 border-amber-200/80 hover:bg-amber-50' },
                        { key: 'program_c' as const, code: 'แบบ C', sub: 'เช่าออม', cls: 'text-emerald-700 border-emerald-200/80 hover:bg-emerald-50' },
                      ]).map(prog => (
                        <button
                          key={`rc-${prog.key}`}
                          type="button"
                          onClick={() => setDrilldownModal({
                            isOpen: true,
                            title: `เช่าทำสัญญาแล้ว — ${prog.code} (${prog.sub})`,
                            subtitle: `ทั้งหมด ${metrics.ytdRentContracted[prog.key].length} หลัง`,
                            type: 'plots',
                            items: metrics.ytdRentContracted[prog.key]
                          })}
                          className={`bg-white border rounded-lg px-1.5 py-1 text-center transition-colors cursor-pointer ${prog.cls}`}
                          title={`คลิกดูรายการเช่าทำสัญญาแล้ว ${prog.code} (${prog.sub})`}
                        >
                          <div className="text-[10px] font-bold leading-tight">{prog.code}</div>
                          <div className="text-[9px] text-slate-400 leading-tight">{prog.sub}</div>
                          <div className="text-sm font-black mt-0.5">{metrics.ytdRentContracted[prog.key].length}</div>
                        </button>
                      ))}
                    </div>
                    {metrics.ytdRentContracted.unspecified.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDrilldownModal({
                          isOpen: true,
                          title: 'เช่าทำสัญญาแล้ว — ไม่ระบุโปรแกรม',
                          subtitle: `ทั้งหมด ${metrics.ytdRentContracted.unspecified.length} หลัง`,
                          type: 'plots',
                          items: metrics.ytdRentContracted.unspecified
                        })}
                        className="w-full bg-white hover:bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 flex items-center justify-between text-[11px] font-bold text-slate-600 cursor-pointer"
                      >
                        <span>ไม่ระบุโปรแกรม</span>
                        <span>{metrics.ytdRentContracted.unspecified.length}</span>
                      </button>
                    )}
                  </div>

                  {/* 1.3 จองเช่า รอทำสัญญา (แยก 3 แบบ A / B / C) */}
                  <div className="bg-cyan-50/60 border border-cyan-100 rounded-xl p-2.5 space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setDrilldownModal({
                        isOpen: true,
                        title: `จองเช่า (รอทำสัญญา)`,
                        subtitle: `รวม ${metrics.ytdRentPending.all.length} หลัง (แบบ A: ${metrics.ytdRentPending.program_a.length} • แบบ B: ${metrics.ytdRentPending.program_b.length} • แบบ C: ${metrics.ytdRentPending.program_c.length}${metrics.ytdRentPending.unspecified.length > 0 ? ` • ไม่ระบุ: ${metrics.ytdRentPending.unspecified.length}` : ''})`,
                        type: 'plots',
                        items: metrics.ytdRentPending.all
                      })}
                      className="w-full flex items-center justify-between text-left hover:bg-cyan-100/60 px-1.5 py-0.5 -mx-1.5 rounded-lg transition-colors cursor-pointer group"
                    >
                      <span className="text-xs font-black text-cyan-950 flex items-center gap-1">
                        📝 จองเช่า (รอทำสัญญา)
                        <Eye className="w-3 h-3 text-cyan-500 group-hover:text-cyan-700" />
                      </span>
                      <span className="text-lg font-black text-cyan-800 underline decoration-cyan-300 decoration-2 underline-offset-2">
                        {metrics.ytdRentPending.all.length}
                      </span>
                    </button>
                    <div className="grid grid-cols-3 gap-1">
                      {([
                        { key: 'program_a' as const, code: 'แบบ A', sub: 'เช่า', cls: 'text-blue-700 border-blue-200/80 hover:bg-blue-50' },
                        { key: 'program_b' as const, code: 'แบบ B', sub: 'เช่าซื้อ', cls: 'text-amber-700 border-amber-200/80 hover:bg-amber-50' },
                        { key: 'program_c' as const, code: 'แบบ C', sub: 'เช่าออม', cls: 'text-emerald-700 border-emerald-200/80 hover:bg-emerald-50' },
                      ]).map(prog => (
                        <button
                          key={`rp-${prog.key}`}
                          type="button"
                          onClick={() => setDrilldownModal({
                            isOpen: true,
                            title: `จองเช่า (รอทำสัญญา) — ${prog.code} (${prog.sub})`,
                            subtitle: `ทั้งหมด ${metrics.ytdRentPending[prog.key].length} หลัง`,
                            type: 'plots',
                            items: metrics.ytdRentPending[prog.key]
                          })}
                          className={`bg-white border rounded-lg px-1.5 py-1 text-center transition-colors cursor-pointer ${prog.cls}`}
                          title={`คลิกดูรายการจองเช่า ${prog.code} (${prog.sub})`}
                        >
                          <div className="text-[10px] font-bold leading-tight">{prog.code}</div>
                          <div className="text-[9px] text-slate-400 leading-tight">{prog.sub}</div>
                          <div className="text-sm font-black mt-0.5">{metrics.ytdRentPending[prog.key].length}</div>
                        </button>
                      ))}
                    </div>
                    {metrics.ytdRentPending.unspecified.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDrilldownModal({
                          isOpen: true,
                          title: 'จองเช่า (รอทำสัญญา) — ไม่ระบุโปรแกรม',
                          subtitle: `ทั้งหมด ${metrics.ytdRentPending.unspecified.length} หลัง`,
                          type: 'plots',
                          items: metrics.ytdRentPending.unspecified
                        })}
                        className="w-full bg-white hover:bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 flex items-center justify-between text-[11px] font-bold text-slate-600 cursor-pointer"
                      >
                        <span>ไม่ระบุโปรแกรม</span>
                        <span>{metrics.ytdRentPending.unspecified.length}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* กลุ่มที่ 2: บ้านที่ไม่มีลูกค้า (บ้านว่างพร้อมขาย/เช่า) */}
              <button
                type="button"
                onClick={() => setDrilldownModal({
                  isOpen: true,
                  title: 'รายการบ้านว่างพร้อมขาย/เช่า',
                  subtitle: `บ้านว่างทั้งหมด ${metrics.sumAvailCnt} หลัง (โครงการที่เปิดขายอยู่)`,
                  type: 'plots',
                  items: metrics.ytdAvailableItems || []
                })}
                className="w-full flex items-center justify-between text-left bg-slate-50 hover:bg-slate-100 border border-slate-200/80 rounded-xl px-3 py-2.5 transition-colors cursor-pointer group"
              >
                <div>
                  <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    🏠 บ้านที่ไม่มีลูกค้า
                    <Eye className="w-3 h-3 text-slate-400 group-hover:text-slate-700" />
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500">บ้านว่างพร้อมขาย/เช่า</div>
                </div>
                <span className="text-xl font-black text-slate-800 underline decoration-slate-300 decoration-2 underline-offset-2">
                  {metrics.sumAvailCnt}
                </span>
              </button>
            </div>
          </div>
          );

          const monthlyCard = (
          <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 min-w-0 h-full">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <Calendar className="w-5 h-5 text-blue-600" />
                <span className="font-bold text-gray-800">ประจำเดือน {selectedMonth}/{selectedYear}</span>
              </div>
            </div>
            <div className="space-y-3">
              <div>
                <div className="flex justify-between items-center cursor-pointer hover:bg-indigo-50/50 p-1 -mx-1 rounded-lg transition-colors group"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้า Lead ประจำเดือน ${selectedMonth}/${selectedYear}`,
                    subtitle: `ยอด Lead ใหม่ทั้งหมด ${metrics.leadsMonth.length} ราย (มีเครื่องหมายระบุคนเข้าชมแล้ว)`,
                    type: 'leads',
                    items: metrics.leadsMonth || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้า Lead ประจำเดือนนี้"
                >
                  <span className="text-gray-600 text-sm font-medium group-hover:text-indigo-900 flex items-center gap-1">
                    ยอด Lead ใหม่ <Eye className="w-3 h-3 text-gray-400 group-hover:text-indigo-600" />
                  </span>
                  <span className="text-lg font-bold text-indigo-700 underline decoration-indigo-300 underline-offset-2">{metrics.leadsMonth.length}</span>
                </div>
                
                {/* สัปดาห์นี้ */}
                <div 
                  className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 bg-indigo-50/70 hover:bg-indigo-100/70 border border-indigo-100/80 rounded-lg px-2.5 py-1 text-xs cursor-pointer transition-colors"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้า Lead สัปดาห์นี้ (${metrics.currentWeek.label})`,
                    subtitle: `ยอด Lead สัปดาห์นี้ ${metrics.leadsWeek.length} ราย (มีเครื่องหมายระบุคนเข้าชมแล้ว)`,
                    type: 'leads',
                    items: metrics.leadsWeek || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้า Lead สัปดาห์นี้"
                >
                  <span className="text-indigo-800 font-medium flex items-center gap-1.5 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0"></span>
                    <span>สัปดาห์นี้</span> <span className="text-indigo-500 text-[11px]">({metrics.currentWeek.label})</span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-extrabold text-indigo-700 text-sm">{metrics.leadsWeek.length}</span>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${
                      metrics.leadsWeekDiff.type === 'increase'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : metrics.leadsWeekDiff.type === 'decrease'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-gray-100 text-gray-600 border-gray-200'
                    }`}>
                      {metrics.leadsWeekDiff.type === 'increase' ? '▲ ' : metrics.leadsWeekDiff.type === 'decrease' ? '▼ ' : ''}{metrics.leadsWeekDiff.text}
                    </span>
                  </div>
                </div>

                {/* สัปดาห์ที่แล้ว */}
                <div 
                  className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 bg-slate-50 hover:bg-slate-100/80 border border-slate-200/60 rounded-lg px-2.5 py-1 text-xs cursor-pointer transition-colors"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้า Lead สัปดาห์ที่แล้ว (${metrics.currentWeek.prevLabel})`,
                    subtitle: `ยอด Lead สัปดาห์ที่แล้ว ${metrics.leadsPrevWeek.length} ราย (มีเครื่องหมายระบุคนเข้าชมแล้ว)`,
                    type: 'leads',
                    items: metrics.leadsPrevWeek || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้า Lead สัปดาห์ที่แล้ว"
                >
                  <span className="text-slate-600 font-medium flex items-center gap-1.5 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0"></span>
                    <span>สัปดาห์ที่แล้ว</span> <span className="text-slate-400 text-[11px]">({metrics.currentWeek.prevLabel})</span>
                  </span>
                  <span className="font-bold text-slate-700 text-sm shrink-0">{metrics.leadsPrevWeek.length}</span>
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center cursor-pointer hover:bg-blue-50/50 p-1 -mx-1 rounded-lg transition-colors group"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้าเข้าชม ประจำเดือน ${selectedMonth}/${selectedYear}`,
                    subtitle: `ยอดเข้าชมทั้งหมด ${metrics.viewsMonth.length} ครั้ง (ทำแบบสอบถาม ${metrics.surveysMonth} คน)`,
                    type: 'visits',
                    items: metrics.viewsMonth || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้าเข้าชมประจำเดือนนี้"
                >
                  <span className="text-gray-600 text-sm font-medium group-hover:text-blue-900 flex items-center gap-1">
                    ยอดเข้าชม <Eye className="w-3 h-3 text-gray-400 group-hover:text-blue-600" />
                  </span>
                  <span className="text-lg font-bold text-gray-900 underline decoration-blue-300 underline-offset-2">{metrics.viewsMonth.length}</span>
                </div>
                <div className="text-[11px] font-bold text-purple-700 text-right mt-0.5">
                  (ทำแบบสอบถาม {metrics.surveysMonth} คน)
                </div>

                {/* สัปดาห์นี้ */}
                <div 
                  className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 bg-purple-50/70 hover:bg-purple-100/70 border border-purple-100/80 rounded-lg px-2.5 py-1 text-xs cursor-pointer transition-colors"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้าเข้าชม สัปดาห์นี้ (${metrics.currentWeek.label})`,
                    subtitle: `ยอดเข้าชม ${metrics.viewsWeek.length} ครั้ง (ทำแบบสอบถาม ${metrics.surveysWeek} คน)`,
                    type: 'visits',
                    items: metrics.viewsWeek || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้าเข้าชมสัปดาห์นี้"
                >
                  <span className="text-purple-900 font-medium flex items-center gap-1.5 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shrink-0"></span>
                    <span>สัปดาห์นี้</span> <span className="text-purple-600 text-[11px]">({metrics.currentWeek.label})</span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-extrabold text-purple-800 text-sm">{metrics.viewsWeek.length}</span>
                    <span className="text-[10px] text-purple-600 font-medium bg-purple-100/60 px-1 py-0.5 rounded">(แบบสอบถาม {metrics.surveysWeek})</span>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${
                      metrics.viewsWeekDiff.type === 'increase'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : metrics.viewsWeekDiff.type === 'decrease'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-gray-100 text-gray-600 border-gray-200'
                    }`}>
                      {metrics.viewsWeekDiff.type === 'increase' ? '▲ ' : metrics.viewsWeekDiff.type === 'decrease' ? '▼ ' : ''}{metrics.viewsWeekDiff.text}
                    </span>
                  </div>
                </div>

                {/* สัปดาห์ที่แล้ว */}
                <div 
                  className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 bg-slate-50 hover:bg-slate-100/80 border border-slate-200/60 rounded-lg px-2.5 py-1 text-xs cursor-pointer transition-colors"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้าเข้าชม สัปดาห์ที่แล้ว (${metrics.currentWeek.prevLabel})`,
                    subtitle: `ยอดเข้าชม ${metrics.viewsPrevWeek.length} ครั้ง (ทำแบบสอบถาม ${metrics.surveysPrevWeek} คน)`,
                    type: 'visits',
                    items: metrics.viewsPrevWeek || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้าเข้าชมสัปดาห์ที่แล้ว"
                >
                  <span className="text-slate-600 font-medium flex items-center gap-1.5 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0"></span>
                    <span>สัปดาห์ที่แล้ว</span> <span className="text-slate-400 text-[11px]">({metrics.currentWeek.prevLabel})</span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-bold text-slate-700 text-sm">{metrics.viewsPrevWeek.length}</span>
                    <span className="text-[10px] text-slate-500 font-medium bg-slate-200/60 px-1 py-0.5 rounded">(แบบสอบถาม {metrics.surveysPrevWeek})</span>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-gray-100">
                <div
                  className="flex justify-between items-center cursor-pointer hover:bg-blue-50/50 p-1 -mx-1 rounded-lg transition-colors group"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้าจอง ประจำเดือน ${selectedMonth}/${selectedYear}`,
                    subtitle: `ยอดจองทั้งหมด ${metrics.bookedMonth.length} ราย (ซื้อบ้าน ${metrics.bookedMonthBuy} • เช่า ${metrics.bookedMonthRent})`,
                    type: 'bookings',
                    items: metrics.bookedMonthItems || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้าจองประจำเดือนนี้"
                >
                  <span className="text-gray-600 text-sm font-medium group-hover:text-blue-900 flex items-center gap-1">
                    ยอดจอง <Eye className="w-3 h-3 text-gray-400 group-hover:text-blue-600" />
                  </span>
                  <span className="text-lg font-bold text-blue-600 underline decoration-blue-200 decoration-2 underline-offset-2">{metrics.bookedMonth.length}</span>
                </div>
                <div className="mt-1.5 pl-3 border-l-2 border-indigo-200 ml-1.5 space-y-1.5">
                  <div
                    className="flex justify-between items-center bg-slate-50/80 hover:bg-slate-100/90 px-2.5 py-1 rounded-xl cursor-pointer transition-colors group"
                    onClick={() => setDrilldownModal({
                      isOpen: true,
                      title: `รายชื่อลูกค้าจองซื้อบ้าน ประจำเดือน ${selectedMonth}/${selectedYear}`,
                      subtitle: `ยอดจองซื้อบ้านทั้งหมด ${metrics.bookedMonthBuy} ราย`,
                      type: 'bookings',
                      items: metrics.bookedMonthBuyItems || []
                    })}
                    title="คลิกเพื่อดูรายชื่อลูกค้าจองซื้อบ้านประจำเดือนนี้"
                  >
                    <span className="font-bold text-slate-700 text-xs flex items-center gap-1.5">
                      🏡 จองซื้อบ้าน <Eye className="w-3 h-3 text-slate-400 group-hover:text-slate-700" />
                    </span>
                    <span className="text-base font-black text-slate-800">{metrics.bookedMonthBuy}</span>
                  </div>
                  <div
                    className="flex justify-between items-center bg-teal-50/80 hover:bg-teal-100/80 px-2.5 py-1 rounded-xl border border-teal-100/70 cursor-pointer transition-colors group"
                    onClick={() => setDrilldownModal({
                      isOpen: true,
                      title: `รายชื่อลูกค้าจองเช่า (Rental) ประจำเดือน ${selectedMonth}/${selectedYear}`,
                      subtitle: `ยอดจองเช่าทั้งหมด ${metrics.bookedMonthRent} ราย`,
                      type: 'bookings',
                      items: metrics.bookedMonthRentItems || []
                    })}
                    title="คลิกเพื่อดูรายชื่อลูกค้าจองเช่าประจำเดือนนี้"
                  >
                    <span className="font-bold text-teal-800 text-xs flex items-center gap-1.5">
                      🔑 จองเช่า (Rental) <Eye className="w-3 h-3 text-teal-500 group-hover:text-teal-800" />
                    </span>
                    <span className="text-base font-black text-teal-700">{metrics.bookedMonthRent}</span>
                  </div>
                </div>
              </div>

              <div
                className="flex justify-between items-center cursor-pointer hover:bg-emerald-50/60 p-1.5 -mx-1.5 rounded-lg transition-colors group"
                onClick={() => setDrilldownModal({
                  isOpen: true,
                  title: `รายชื่อบ้านโอน ประจำเดือน ${selectedMonth}/${selectedYear}`,
                  subtitle: `โอนกรรมสิทธิ์สำเร็จทั้งหมด ${metrics.transferMonth.length} หลัง`,
                  type: 'plots',
                  items: metrics.transferMonthItems || []
                })}
                title="คลิกเพื่อดูรายชื่อบ้านโอนประจำเดือนนี้"
              >
                <span className="text-gray-600 text-sm font-medium group-hover:text-emerald-900 flex items-center gap-1">
                  ยอดโอน <Eye className="w-3 h-3 text-gray-400 group-hover:text-emerald-600" />
                </span>
                <span className="text-lg font-bold text-emerald-600 underline decoration-emerald-200 decoration-2 underline-offset-2">{metrics.transferMonth.length}</span>
              </div>

              <div
                className="flex justify-between items-center bg-red-50 hover:bg-red-100/80 p-2.5 -mx-2 rounded-lg border border-red-100 cursor-pointer transition-colors group"
                onClick={() => setDrilldownModal({
                  isOpen: true,
                  title: `รายชื่อลูกค้ายกเลิก ประจำเดือน ${selectedMonth}/${selectedYear}`,
                  subtitle: metrics.cancelMonthCrossYearCount > 0
                    ? `ยอดยกเลิกทั้งหมด ${metrics.cancelMonth.length} ราย (จองปี ${selectedYear}: ${metrics.cancelMonthSameYearCount} ราย • ยกเลิกข้ามปี/จองปีก่อน: ${metrics.cancelMonthCrossYearCount} ราย)`
                    : `ยอดยกเลิกทั้งหมด ${metrics.cancelMonth.length} ราย`,
                  type: 'cancellations',
                  items: metrics.cancelMonthItems || []
                })}
                title="คลิกเพื่อดูรายชื่อลูกค้ายกเลิกประจำเดือนนี้"
              >
                <span className="text-red-600 text-sm font-bold">ยอดยกเลิก</span>
                <span className="inline-flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-red-400 group-hover:text-red-600" />
                  <span className="text-lg font-black text-red-600 underline decoration-red-200 decoration-2 underline-offset-2">{metrics.cancelMonth.length}</span>
                </span>
              </div>

              {/* โซนสรุปสถานะบ้านประจำเดือน & พอร์ตเช่าเดือนนี้ (กดดูรายการได้ทุกตัวเลข) */}
              <div className="pt-3 mt-0.5 border-t border-gray-100 space-y-2.5">
                <div className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                  สรุปสถานะบ้านประจำเดือน (คลิกดูรายแปลง)
                </div>

                {/* 1. โอนสำเร็จ + รอโอน ประจำเดือน */}
                <div className="bg-emerald-50/60 border border-emerald-100 rounded-xl p-2.5 space-y-2">
                  <button
                    type="button"
                    onClick={() => setDrilldownModal({
                      isOpen: true,
                      title: `บ้านโอนสำเร็จ + รอโอน ประจำเดือน ${selectedMonth}/${selectedYear}`,
                      subtitle: `รวมทั้งหมด ${metrics.monthSalesCommittedItems.length} หลัง (โอนเดือนนี้ ${metrics.monthTransferredItems.length} หลัง • รอโอนเดือนนี้ ${metrics.monthWaitingItems.length} หลัง)`,
                      type: 'plots',
                      items: metrics.monthSalesCommittedItems || []
                    })}
                    className="w-full flex items-center justify-between text-left hover:bg-emerald-100/60 px-1.5 py-1 -mx-1.5 rounded-lg transition-colors cursor-pointer group"
                    title="คลิกดูรายแปลงโอนสำเร็จและรอโอนประจำเดือนนี้"
                  >
                    <div>
                      <div className="text-xs font-black text-emerald-950 flex items-center gap-1">
                        🏡 โอนสำเร็จ + รอโอน
                        <Eye className="w-3 h-3 text-emerald-500 group-hover:text-emerald-700" />
                      </div>
                      <div className="text-[10px] font-semibold text-emerald-700/80">โอนจริง + คาดโอนเดือนนี้</div>
                    </div>
                    <span className="text-xl font-black text-emerald-800 underline decoration-emerald-300 decoration-2 underline-offset-2">
                      {metrics.monthSalesCommittedItems.length}
                    </span>
                  </button>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDrilldownModal({
                        isOpen: true,
                        title: `บ้านโอนสำเร็จ ประจำเดือน ${selectedMonth}/${selectedYear}`,
                        subtitle: `โอนกรรมสิทธิ์สำเร็จแล้ว ${metrics.monthTransferredItems.length} หลัง`,
                        type: 'plots',
                        items: metrics.monthTransferredItems || []
                      })}
                      className="bg-white hover:bg-emerald-50 border border-emerald-200/70 rounded-lg px-2.5 py-1.5 flex items-center justify-between transition-colors cursor-pointer group"
                      title="คลิกดูรายแปลงที่โอนสำเร็จเดือนนี้"
                    >
                      <span className="text-[11px] font-bold text-emerald-800 flex items-center gap-1">
                        โอนเดือนนี้ <Eye className="w-2.5 h-2.5 text-emerald-400 group-hover:text-emerald-700" />
                      </span>
                      <span className="text-base font-black text-emerald-700">{metrics.monthTransferredItems.length}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrilldownModal({
                        isOpen: true,
                        title: `บ้านรอโอน ประจำเดือน ${selectedMonth}/${selectedYear}`,
                        subtitle: `คาดว่าจะโอนในเดือนนี้ทั้งหมด ${metrics.monthWaitingItems.length} หลัง`,
                        type: 'plots',
                        items: metrics.monthWaitingItems || []
                      })}
                      className="bg-white hover:bg-amber-50 border border-amber-200/80 rounded-lg px-2.5 py-1.5 flex items-center justify-between transition-colors cursor-pointer group"
                      title="คลิกดูรายแปลงที่คาดว่าจะโอนเดือนนี้"
                    >
                      <span className="text-[11px] font-bold text-amber-800 flex items-center gap-1">
                        รอโอนเดือนนี้ <Eye className="w-2.5 h-2.5 text-amber-400 group-hover:text-amber-700" />
                      </span>
                      <span className="text-base font-black text-amber-700">{metrics.monthWaitingItems.length}</span>
                    </button>
                  </div>
                </div>

                {/* 2. เช่าทำสัญญาแล้ว ประจำเดือน (แยก 3 แบบ A / B / C) */}
                <div className="bg-teal-50/60 border border-teal-100 rounded-xl p-2.5 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setDrilldownModal({
                      isOpen: true,
                      title: `เช่าทำสัญญาแล้ว ประจำเดือน ${selectedMonth}/${selectedYear}`,
                      subtitle: `รวม ${metrics.monthRentContracted.all.length} หลัง (แบบ A: ${metrics.monthRentContracted.program_a.length} • แบบ B: ${metrics.monthRentContracted.program_b.length} • แบบ C: ${metrics.monthRentContracted.program_c.length}${metrics.monthRentContracted.unspecified.length > 0 ? ` • ไม่ระบุ: ${metrics.monthRentContracted.unspecified.length}` : ''})`,
                      type: 'plots',
                      items: metrics.monthRentContracted.all
                    })}
                    className="w-full flex items-center justify-between text-left hover:bg-teal-100/60 px-1.5 py-0.5 -mx-1.5 rounded-lg transition-colors cursor-pointer group"
                    title="คลิกดูรายแปลงเช่าทำสัญญาแล้วประจำเดือนนี้"
                  >
                    <span className="text-xs font-black text-teal-950 flex items-center gap-1">
                      🔑 เช่าทำสัญญาแล้ว
                      <Eye className="w-3 h-3 text-teal-500 group-hover:text-teal-700" />
                    </span>
                    <span className="text-lg font-black text-teal-800 underline decoration-teal-300 decoration-2 underline-offset-2">
                      {metrics.monthRentContracted.all.length}
                    </span>
                  </button>
                  <div className="grid grid-cols-3 gap-1">
                    {([
                      { key: 'program_a' as const, code: 'แบบ A', sub: 'เช่า', cls: 'text-blue-700 border-blue-200/80 hover:bg-blue-50' },
                      { key: 'program_b' as const, code: 'แบบ B', sub: 'เช่าซื้อ', cls: 'text-amber-700 border-amber-200/80 hover:bg-amber-50' },
                      { key: 'program_c' as const, code: 'แบบ C', sub: 'เช่าออม', cls: 'text-emerald-700 border-emerald-200/80 hover:bg-emerald-50' },
                    ]).map(prog => (
                      <button
                        key={`mrc-${prog.key}`}
                        type="button"
                        onClick={() => setDrilldownModal({
                          isOpen: true,
                          title: `เช่าทำสัญญาแล้ว ประจำเดือน ${selectedMonth}/${selectedYear} — ${prog.code} (${prog.sub})`,
                          subtitle: `ทั้งหมด ${metrics.monthRentContracted[prog.key].length} หลัง`,
                          type: 'plots',
                          items: metrics.monthRentContracted[prog.key]
                        })}
                        className={`bg-white border rounded-lg px-1.5 py-1 text-center transition-colors cursor-pointer ${prog.cls}`}
                        title={`คลิกดูรายการเช่าทำสัญญาแล้วประจำเดือนนี้ ${prog.code} (${prog.sub})`}
                      >
                        <div className="text-[10px] font-bold leading-tight">{prog.code}</div>
                        <div className="text-[9px] text-slate-400 leading-tight">{prog.sub}</div>
                        <div className="text-sm font-black mt-0.5">{metrics.monthRentContracted[prog.key].length}</div>
                      </button>
                    ))}
                  </div>
                  {metrics.monthRentContracted.unspecified.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setDrilldownModal({
                        isOpen: true,
                        title: `เช่าทำสัญญาแล้ว ประจำเดือน ${selectedMonth}/${selectedYear} — ไม่ระบุโปรแกรม`,
                        subtitle: `ทั้งหมด ${metrics.monthRentContracted.unspecified.length} หลัง`,
                        type: 'plots',
                        items: metrics.monthRentContracted.unspecified
                      })}
                      className="w-full bg-white hover:bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 flex items-center justify-between text-[11px] font-bold text-slate-600 cursor-pointer"
                    >
                      <span>ไม่ระบุโปรแกรม</span>
                      <span>{metrics.monthRentContracted.unspecified.length}</span>
                    </button>
                  )}
                </div>

                {/* 3. จองเช่า รอทำสัญญา ประจำเดือน (แยก 3 แบบ A / B / C) */}
                <div className="bg-cyan-50/60 border border-cyan-100 rounded-xl p-2.5 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setDrilldownModal({
                      isOpen: true,
                      title: `จองเช่า (รอทำสัญญา) ประจำเดือน ${selectedMonth}/${selectedYear}`,
                      subtitle: `รวม ${metrics.monthRentPending.all.length} หลัง (แบบ A: ${metrics.monthRentPending.program_a.length} • แบบ B: ${metrics.monthRentPending.program_b.length} • แบบ C: ${metrics.monthRentPending.program_c.length}${metrics.monthRentPending.unspecified.length > 0 ? ` • ไม่ระบุ: ${metrics.monthRentPending.unspecified.length}` : ''})`,
                      type: 'plots',
                      items: metrics.monthRentPending.all
                    })}
                    className="w-full flex items-center justify-between text-left hover:bg-cyan-100/60 px-1.5 py-0.5 -mx-1.5 rounded-lg transition-colors cursor-pointer group"
                    title="คลิกดูรายแปลงจองเช่า (รอทำสัญญา) ประจำเดือนนี้"
                  >
                    <span className="text-xs font-black text-cyan-950 flex items-center gap-1">
                      📝 จองเช่า (รอทำสัญญา)
                      <Eye className="w-3 h-3 text-cyan-500 group-hover:text-cyan-700" />
                    </span>
                    <span className="text-lg font-black text-cyan-800 underline decoration-cyan-300 decoration-2 underline-offset-2">
                      {metrics.monthRentPending.all.length}
                    </span>
                  </button>
                  <div className="grid grid-cols-3 gap-1">
                    {([
                      { key: 'program_a' as const, code: 'แบบ A', sub: 'เช่า', cls: 'text-blue-700 border-blue-200/80 hover:bg-blue-50' },
                      { key: 'program_b' as const, code: 'แบบ B', sub: 'เช่าซื้อ', cls: 'text-amber-700 border-amber-200/80 hover:bg-amber-50' },
                      { key: 'program_c' as const, code: 'แบบ C', sub: 'เช่าออม', cls: 'text-emerald-700 border-emerald-200/80 hover:bg-emerald-50' },
                    ]).map(prog => (
                      <button
                        key={`mrp-${prog.key}`}
                        type="button"
                        onClick={() => setDrilldownModal({
                          isOpen: true,
                          title: `จองเช่า (รอทำสัญญา) ประจำเดือน ${selectedMonth}/${selectedYear} — ${prog.code} (${prog.sub})`,
                          subtitle: `ทั้งหมด ${metrics.monthRentPending[prog.key].length} หลัง`,
                          type: 'plots',
                          items: metrics.monthRentPending[prog.key]
                        })}
                        className={`bg-white border rounded-lg px-1.5 py-1 text-center transition-colors cursor-pointer ${prog.cls}`}
                        title={`คลิกดูรายการจองเช่าประจำเดือนนี้ ${prog.code} (${prog.sub})`}
                      >
                        <div className="text-[10px] font-bold leading-tight">{prog.code}</div>
                        <div className="text-[9px] text-slate-400 leading-tight">{prog.sub}</div>
                        <div className="text-sm font-black mt-0.5">{metrics.monthRentPending[prog.key].length}</div>
                      </button>
                    ))}
                  </div>
                  {metrics.monthRentPending.unspecified.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setDrilldownModal({
                        isOpen: true,
                        title: `จองเช่า (รอทำสัญญา) ประจำเดือน ${selectedMonth}/${selectedYear} — ไม่ระบุโปรแกรม`,
                        subtitle: `ทั้งหมด ${metrics.monthRentPending.unspecified.length} หลัง`,
                        type: 'plots',
                        items: metrics.monthRentPending.unspecified
                      })}
                      className="w-full bg-white hover:bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 flex items-center justify-between text-[11px] font-bold text-slate-600 cursor-pointer"
                    >
                      <span>ไม่ระบุโปรแกรม</span>
                      <span>{metrics.monthRentPending.unspecified.length}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
          );

          const pipelineCard = (
            <div className="bg-gradient-to-br from-blue-900 to-indigo-950 p-5 rounded-2xl shadow-md text-white flex flex-col min-w-0">
            {/* Header: Title + Big Totals */}
            <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
              <div>
                <div className="text-blue-200 text-xs font-bold uppercase tracking-wider mb-1 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-400"></span>
                  ภาพรวมการโอน & สัญญาเดือนนี้ (สำเร็จ + คาดการณ์)
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl sm:text-4xl font-black text-white">{metrics.salePipelineCount}</span>
                  <span className="text-blue-200 text-xs font-semibold">หลัง (โอนขาย)</span>
                  <span className="text-xs font-bold text-white bg-white/15 px-2.5 py-1 rounded-lg ml-1 border border-white/10">
                    {fmtM(metrics.salePipelineVal)}
                  </span>
                </div>
              </div>

              {/* Rental summary badge */}
              <div className="bg-teal-900/60 border border-teal-500/30 rounded-xl px-3 py-1.5 text-right">
                <div className="text-teal-200 text-[11px] font-bold flex items-center gap-1 justify-end">
                  <span className="w-1.5 h-1.5 rounded-full bg-teal-400"></span>
                  พอร์ตบ้านเช่าเดือนนี้
                </div>
                <div className="text-xl font-black text-teal-300">
                  {metrics.rentPipelineCount} <span className="text-xs font-semibold text-teal-200">หลัง</span>
                </div>
              </div>
            </div>

            {/* Split Section: Left (Sales) vs Right (Rentals) with sub Left/Right in each */}
            <div className="mt-3 pt-3 border-t border-white/15">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                
                {/* 🏡 Main Left: ฝั่งขายบ้าน (โอนกรรมสิทธิ์) */}
                <div className="space-y-2 min-w-0">
                  <div className="text-blue-100 text-xs font-black flex items-center justify-between gap-2 pb-1.5 border-b border-white/15">
                    <span className="flex items-center gap-1.5">
                      🏡 ฝั่งขายบ้าน (กรรมสิทธิ์)
                    </span>
                    <span className="text-[11px] font-bold text-blue-200 bg-blue-800/60 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
                      รวม {metrics.salePipelineCount} หลัง
                    </span>
                  </div>

                  {/* Sub-division: ซ้าย [โอนแล้ว] vs ขวา [รอโอน] */}
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    {/* ซ้ายในซ้าย: โอนแล้ว */}
                    <div className="min-w-0">
                      <div className="text-emerald-400 text-xs font-bold mb-1.5 flex items-center gap-1">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-400"></div>
                        โอนแล้ว ({metrics.saleTransferredPlots.length})
                      </div>
                      <div className="text-blue-100 text-xs font-medium space-y-1 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                        {metrics.saleTransferredPlots.length > 0 ? [...metrics.saleTransferredPlots].sort((a: any, b: any) => {
                          const nameA = a.plot?.project_name && a.plot?.plot_name ? `${a.plot.project_name}-${a.plot.plot_name}` : (a.project_name && a.plot_name ? `${a.project_name}-${a.plot_name}` : '-');
                          const nameB = b.plot?.project_name && b.plot?.plot_name ? `${b.plot.project_name}-${b.plot.plot_name}` : (b.project_name && b.plot_name ? `${b.project_name}-${b.plot_name}` : '-');
                          return nameA.localeCompare(nameB, 'th', { numeric: true });
                        }).map((r: any) => {
                          const label = r.plot?.project_name && r.plot?.plot_name ? `${r.plot.project_name}-${r.plot.plot_name}` : `${r.project_name}-${r.plot_name}`;
                          return (
                            <div key={r.id || r.saleId} className="truncate text-emerald-100/90 hover:text-white transition-colors" title={label}>
                              • {label}
                            </div>
                          );
                        }) : <div className="text-blue-300/50 italic text-[11px]">- ไม่มี -</div>}
                      </div>
                    </div>

                    {/* ขวาในซ้าย: รอโอน */}
                    <div className="min-w-0">
                      <div className="text-amber-400 text-xs font-bold mb-1.5 flex items-center gap-1">
                        <div className="w-1.5 h-1.5 rounded-full bg-amber-400"></div>
                        รอโอน ({metrics.saleWaitingPlots.length})
                      </div>
                      <div className="text-blue-100 text-xs font-medium space-y-1 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                        {metrics.saleWaitingPlots.length > 0 ? [...metrics.saleWaitingPlots].sort((a: any, b: any) => {
                          const nameA = a.project_name && a.plot_name ? `${a.project_name}-${a.plot_name}` : (a.plot?.project_name ? `${a.plot.project_name}-${a.plot.plot_name}` : '-');
                          const nameB = b.project_name && b.plot_name ? `${b.project_name}-${b.plot_name}` : (b.plot?.project_name ? `${b.plot.project_name}-${b.plot.plot_name}` : '-');
                          return nameA.localeCompare(nameB, 'th', { numeric: true });
                        }).map((p: any) => {
                          const label = p.project_name && p.plot_name ? `${p.project_name}-${p.plot_name}` : (p.plot?.project_name ? `${p.plot.project_name}-${p.plot.plot_name}` : '-');
                          return (
                            <div key={p.id} className="truncate text-amber-100/90 hover:text-white transition-colors" title={label}>
                              • {label}
                            </div>
                          );
                        }) : <div className="text-blue-300/50 italic text-[11px]">- ไม่มี -</div>}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 🔑 Main Right: ฝั่งบ้านเช่า (Ailin Rental) */}
                <div className="space-y-2 min-w-0 border-t md:border-t-0 md:border-l border-white/15 md:pl-4 pt-3 md:pt-0">
                  <div className="text-teal-200 text-xs font-black flex items-center justify-between gap-2 pb-1.5 border-b border-white/15">
                    <span className="flex items-center gap-1.5">
                      🔑 ฝั่งบ้านเช่า (Ailin Rental)
                    </span>
                    <span className="text-[11px] font-bold text-teal-200 bg-teal-800/60 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
                      รวม {metrics.rentPipelineCount} หลัง
                    </span>
                  </div>

                  {/* Sub-division: ซ้าย [ทำสัญญาเช่าแล้ว] vs ขวา [จองเช่า] */}
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    {/* ซ้ายในขวา: ทำสัญญาเช่าแล้ว */}
                    <div className="min-w-0">
                      <div className="text-emerald-400 text-xs font-bold mb-1.5 flex items-center gap-1">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-400"></div>
                        ทำสัญญา ({metrics.rentContractedPlots.length})
                      </div>
                      <div className="text-teal-100 text-xs font-medium space-y-1 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                        {metrics.rentContractedPlots.length > 0 ? [...metrics.rentContractedPlots].sort((a: any, b: any) => {
                          const nameA = a.plot?.project_name && a.plot?.plot_name ? `${a.plot.project_name}-${a.plot.plot_name}` : (a.project_name && a.plot_name ? `${a.project_name}-${a.plot_name}` : '-');
                          const nameB = b.plot?.project_name && b.plot?.plot_name ? `${b.plot.project_name}-${b.plot.plot_name}` : (b.project_name && b.plot_name ? `${b.project_name}-${b.plot_name}` : '-');
                          return nameA.localeCompare(nameB, 'th', { numeric: true });
                        }).map((r: any) => {
                          const label = r.plot?.project_name && r.plot?.plot_name ? `${r.plot.project_name}-${r.plot.plot_name}` : `${r.project_name}-${r.plot_name}`;
                          return (
                            <div key={r.id || r.saleId} className="truncate text-teal-100/90 hover:text-white transition-colors" title={label}>
                              • {label}
                            </div>
                          );
                        }) : <div className="text-teal-300/50 italic text-[11px]">- ไม่มี -</div>}
                      </div>
                    </div>

                    {/* ขวาในขวา: จองเช่า */}
                    <div className="min-w-0">
                      <div className="text-amber-400 text-xs font-bold mb-1.5 flex items-center gap-1">
                        <div className="w-1.5 h-1.5 rounded-full bg-amber-400"></div>
                        จองเช่า ({metrics.rentWaitingPlots.length})
                      </div>
                      <div className="text-teal-100 text-xs font-medium space-y-1 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                        {metrics.rentWaitingPlots.length > 0 ? [...metrics.rentWaitingPlots].sort((a: any, b: any) => {
                          const nameA = a.project_name && a.plot_name ? `${a.project_name}-${a.plot_name}` : (a.plot?.project_name ? `${a.plot.project_name}-${a.plot.plot_name}` : '-');
                          const nameB = b.project_name && b.plot_name ? `${b.project_name}-${b.plot_name}` : (b.plot?.project_name ? `${b.plot.project_name}-${b.plot.plot_name}` : '-');
                          return nameA.localeCompare(nameB, 'th', { numeric: true });
                        }).map((p: any) => {
                          const label = p.project_name && p.plot_name ? `${p.project_name}-${p.plot_name}` : (p.plot?.project_name ? `${p.plot.project_name}-${p.plot.plot_name}` : '-');
                          return (
                            <div key={p.id} className="truncate text-amber-100/90 hover:text-white transition-colors" title={label}>
                              • {label}
                            </div>
                          );
                        }) : <div className="text-teal-300/50 italic text-[11px]">- ไม่มี -</div>}
                      </div>
                    </div>
                  </div>
                </div>

              </div>
            </div>
            </div>
          );

          const portfolioCard = (
            <div
              className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex-1 flex flex-col justify-between cursor-pointer transition-colors relative min-w-0"
              onClick={() => setShowTotalBreakdown(true)}
            >
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  <span className="font-bold text-gray-800 text-sm">สรุปมูลค่าพอร์ตบ้าน (ปี {selectedYear})</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowTotalBreakdown(true);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-100 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                  title="ดูสรุปแยกรายโครงการ"
                >
                  <BarChart size={13} />
                  <span>แยกรายโครงการ</span>
                </button>
              </div>

              <div className="space-y-2.5 flex-1 flex flex-col justify-between">
                {/* 1. บ้านทั้งหมด */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const allItems = [
                      ...(metrics.ytdTransferredItems || []),
                      ...(metrics.ytdWaitingItems || []),
                      ...(metrics.ytdRentContracted?.all || []),
                      ...(metrics.ytdRentPending?.all || []),
                      ...(metrics.ytdAvailableItems || []),
                    ];
                    setDrilldownModal({
                      isOpen: true,
                      title: `รายการบ้านทั้งหมด (ปี ${selectedYear})`,
                      subtitle: `รวมทั้งหมด ${metrics.sumYearTotalCnt} หลัง • มูลค่ารวม ${fmtM(metrics.sumYearTotalVal)}`,
                      type: 'plots',
                      items: allItems,
                    });
                  }}
                  className="w-full text-left flex items-center justify-between gap-3 bg-slate-50/80 hover:bg-slate-100/90 border border-slate-200/80 rounded-xl px-3.5 py-2.5 transition-colors cursor-pointer group"
                  title="คลิกดูรายแปลงบ้านทั้งหมด"
                >
                  <div className="min-w-0">
                    <div className="text-slate-700 text-xs font-black flex items-center gap-1.5 group-hover:text-slate-900">
                      <span>บ้านทั้งหมด (ปี {selectedYear})</span>
                      <Eye className="w-3 h-3 text-slate-400 group-hover:text-slate-700 shrink-0" />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[11px] text-slate-500 font-medium">
                      <span className="whitespace-nowrap font-bold text-slate-600">{metrics.sumYearTotalCnt} หลัง</span>
                      <span className="whitespace-nowrap">เฉลี่ย {fmtM(metrics.sumYearTotalVal / (metrics.sumYearTotalCnt || 1))}/หลัง</span>
                    </div>
                  </div>
                  <div className="text-lg sm:text-xl font-black text-slate-900 whitespace-nowrap underline decoration-slate-300 decoration-2 underline-offset-4">
                    {fmtM(metrics.sumYearTotalVal)}
                  </div>
                </button>

                {/* 2. ยอดโอนสะสม */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDrilldownModal({
                      isOpen: true,
                      title: `ยอดโอนสะสม (ปี ${selectedYear})`,
                      subtitle: `โอนกรรมสิทธิ์สำเร็จ ${metrics.sumYearTransCnt} หลัง • มูลค่า ${fmtM(metrics.sumYearTransVal)} • ท.ด. ${fmtM(metrics.sumYearTransAppraisal)}`,
                      type: 'plots',
                      items: metrics.ytdTransferredItems || [],
                    });
                  }}
                  className="w-full text-left flex items-center justify-between gap-3 bg-emerald-50/50 hover:bg-emerald-100/60 border border-emerald-100 rounded-xl px-3.5 py-2.5 transition-colors cursor-pointer group"
                  title="คลิกดูรายแปลงยอดโอนสะสม"
                >
                  <div className="min-w-0">
                    <div className="text-emerald-900 text-xs font-black flex items-center gap-1.5">
                      <span>ยอดโอนสะสม (ปี {selectedYear})</span>
                      <Eye className="w-3 h-3 text-emerald-500 group-hover:text-emerald-700 shrink-0" />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[11px] text-slate-500 font-medium">
                      <span className="whitespace-nowrap font-bold text-emerald-700">{metrics.sumYearTransCnt} หลัง</span>
                      <span className="text-rose-500 whitespace-nowrap font-semibold">ท.ด. {fmtM(metrics.sumYearTransAppraisal)}</span>
                    </div>
                  </div>
                  <div className="text-lg sm:text-xl font-black text-emerald-600 whitespace-nowrap underline decoration-emerald-200 decoration-2 underline-offset-4">
                    {fmtM(metrics.sumYearTransVal)}
                  </div>
                </button>

                {/* 3. ยอดรอโอน */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDrilldownModal({
                      isOpen: true,
                      title: `ยอดรอโอน (ปี ${selectedYear})`,
                      subtitle: `บ้านรอโอนกรรมสิทธิ์ ${metrics.sumYearWaitCnt} หลัง • มูลค่า ${fmtM(metrics.sumYearWaitVal)} • ท.ด. ${fmtM(metrics.sumYearWaitAppraisal)}`,
                      type: 'plots',
                      items: metrics.ytdWaitingItems || [],
                    });
                  }}
                  className="w-full text-left flex items-center justify-between gap-3 bg-blue-50/50 hover:bg-blue-100/60 border border-blue-100 rounded-xl px-3.5 py-2.5 transition-colors cursor-pointer group"
                  title="คลิกดูรายแปลงยอดรอโอน"
                >
                  <div className="min-w-0">
                    <div className="text-blue-900 text-xs font-black flex items-center gap-1.5">
                      <span>ยอดรอโอน (ปี {selectedYear})</span>
                      <Eye className="w-3 h-3 text-blue-500 group-hover:text-blue-700 shrink-0" />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[11px] text-slate-500 font-medium">
                      <span className="whitespace-nowrap font-bold text-blue-700">{metrics.sumYearWaitCnt} หลัง</span>
                      <span className="text-rose-500 whitespace-nowrap font-semibold">ท.ด. {fmtM(metrics.sumYearWaitAppraisal)}</span>
                    </div>
                  </div>
                  <div className="text-lg sm:text-xl font-black text-blue-600 whitespace-nowrap underline decoration-blue-200 decoration-2 underline-offset-4">
                    {fmtM(metrics.sumYearWaitVal)}
                  </div>
                </button>

                {/* 4. ยอดเช่า */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const allRentalItems = [
                      ...(metrics.ytdRentContracted?.all || []),
                      ...(metrics.ytdRentPending?.all || []),
                    ];
                    setDrilldownModal({
                      isOpen: true,
                      title: `ยอดเช่า (ปี ${selectedYear})`,
                      subtitle: `พอร์ตบ้านเช่าทั้งหมด ${metrics.sumRentedCnt || 0} หลัง • มูลค่าบ้าน ${fmtM(metrics.sumRentedVal || 0)}`,
                      type: 'plots',
                      items: allRentalItems,
                    });
                  }}
                  className="w-full text-left flex items-center justify-between gap-3 bg-teal-50/50 hover:bg-teal-100/60 border border-teal-100 rounded-xl px-3.5 py-2.5 transition-colors cursor-pointer group"
                  title="คลิกดูรายแปลงยอดเช่า"
                >
                  <div className="min-w-0">
                    <div className="text-teal-900 text-xs font-black flex items-center gap-1.5">
                      <span>ยอดเช่า (ปี {selectedYear})</span>
                      <Eye className="w-3 h-3 text-teal-500 group-hover:text-teal-700 shrink-0" />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[11px] text-slate-500 font-medium">
                      <span className="whitespace-nowrap font-bold text-teal-700">{metrics.sumRentedCnt || 0} หลัง</span>
                      <span className="whitespace-nowrap">เฉลี่ย {fmtM((metrics.sumRentedVal || 0) / (metrics.sumRentedCnt || 1))}/หลัง</span>
                    </div>
                  </div>
                  <div className="text-lg sm:text-xl font-black text-teal-600 whitespace-nowrap underline decoration-teal-200 decoration-2 underline-offset-4">
                    {fmtM(metrics.sumRentedVal || 0)}
                  </div>
                </button>

                {/* 5. ยอดคงเหลือ (ว่าง) */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDrilldownModal({
                      isOpen: true,
                      title: `ยอดคงเหลือ (บ้านว่าง)`,
                      subtitle: `บ้านว่างพร้อมขาย/เช่า ${metrics.sumAvailCnt} หลัง • มูลค่ารวม ${fmtM(metrics.sumAvailVal)}`,
                      type: 'plots',
                      items: metrics.ytdAvailableItems || [],
                    });
                  }}
                  className="w-full text-left flex items-center justify-between gap-3 bg-slate-50/70 hover:bg-slate-100/90 border border-slate-200/70 rounded-xl px-3.5 py-2.5 transition-colors cursor-pointer group"
                  title="คลิกดูรายแปลงบ้านว่างคงเหลือ"
                >
                  <div className="min-w-0">
                    <div className="text-slate-700 text-xs font-black flex items-center gap-1.5 group-hover:text-slate-900">
                      <span>ยอดคงเหลือ (ว่าง)</span>
                      <Eye className="w-3 h-3 text-slate-400 group-hover:text-slate-700 shrink-0" />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[11px] text-slate-500 font-medium">
                      <span className="whitespace-nowrap font-bold text-slate-600">{metrics.sumAvailCnt} หลัง</span>
                      <span className="whitespace-nowrap">เฉลี่ย {fmtM(metrics.sumAvailVal / (metrics.sumAvailCnt || 1))}/หลัง</span>
                    </div>
                  </div>
                  <div className="text-lg sm:text-xl font-black text-slate-800 whitespace-nowrap underline decoration-slate-300 decoration-2 underline-offset-4">
                    {fmtM(metrics.sumAvailVal)}
                  </div>
                </button>
              </div>
            </div>
          );

          const projectChartSection = (
        <div className="grid grid-cols-1 gap-6">
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
            <h3 className="text-base font-bold text-gray-800 mb-6 flex items-center gap-2"><BarChart className="w-5 h-5 text-blue-600"/> ยอดจองและโอนประจำเดือน แต่ละโครงการ</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={metrics.projChartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="project" tick={{fontSize: 12, fill: '#64748b'}} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{fontSize: 12, fill: '#64748b'}} axisLine={false} tickLine={false} />
                  <RechartsTooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                  <Legend iconType="circle" wrapperStyle={{fontSize: 12, paddingTop: '20px'}} />
                  <Bar dataKey="booking" name="ยอดจองประจำเดือน" fill="#93c5fd" radius={[4,4,0,0]} barSize={24} />
                  <Bar dataKey="transfer" name="ยอดโอนประจำเดือน" fill="#3b82f6" radius={[4,4,0,0]} barSize={24} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
          );

          const projectTableSection = (
        <div className="space-y-6">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-8">
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden h-full flex flex-col">
              <div className="flex-1 p-0 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200">
                      <th className="p-3 text-left font-bold text-gray-700">โครงการ</th>
                      <th className="p-3 text-right font-bold text-emerald-600">โอน</th>
                      <th className="p-3 text-right font-bold text-blue-600">รอโอน</th>
                      <th className="p-3 text-right font-bold text-teal-600">เช่า</th>
                      <th className="p-3 text-right font-bold text-gray-500">ว่าง</th>
                      <th className="p-3 text-right font-bold text-gray-900 bg-gray-100">ทั้งหมด</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.activeProjects.map(([proj, stats]: [string, any]) => {
                      const isExpanded = expandedProjects.has(proj);
                      const yearTotal = stats.transferred + stats.waiting + (stats.rented || 0) + stats.available;
                      return (
                        <React.Fragment key={proj}>
                          <tr 
                            onClick={() => toggleProjectExpand(proj)}
                            className="border-b border-gray-100 hover:bg-gray-50 transition-colors cursor-pointer"
                          >
                            <td className="p-3 font-semibold text-gray-800 flex items-center gap-2">
                              {isExpanded ? <ChevronUp size={16} className="text-gray-400" /> : <ChevronDown size={16} className="text-gray-400" />}
                              {proj}
                            </td>
                            <td className="p-3 text-right font-medium text-emerald-600">{stats.transferred}</td>
                            <td className="p-3 text-right font-medium text-blue-600">{stats.waiting}</td>
                            <td className="p-3 text-right font-medium text-teal-600">{stats.rented || 0}</td>
                            <td className="p-3 text-right text-gray-500">{stats.available}</td>
                            <td className="p-3 text-right font-bold bg-gray-50 text-gray-900">{yearTotal}</td>
                          </tr>
                          {isExpanded && (
                            <tr className="bg-slate-50/50 border-b border-gray-100">
                              <td className="p-3 text-xs font-bold text-gray-400 text-right align-top pt-4">รายชื่อแปลง:</td>
                              <td className="p-3 text-xs text-emerald-600 align-top text-right pt-4 space-y-1">
                                {[...stats.transferredPlots].sort((a: any, b: any) => (a.plot_name || '').localeCompare(b.plot_name || '', 'th', { numeric: true })).map((p: any) => (
                                  <div key={p.id}>{p.plot_name}</div>
                                ))}
                              </td>
                              <td className="p-3 text-xs text-blue-600 align-top text-right pt-4 space-y-1">
                                {[...stats.waitingPlots].sort((a: any, b: any) => (a.plot_name || '').localeCompare(b.plot_name || '', 'th', { numeric: true })).map((p: any) => (
                                  <div key={p.id}>{p.plot_name}</div>
                                ))}
                              </td>
                              <td className="p-3 text-xs text-teal-600 align-top text-right pt-4 space-y-1">
                                {[...(stats.rentedPlots || [])].sort((a: any, b: any) => (a.plot_name || '').localeCompare(b.plot_name || '', 'th', { numeric: true })).map((p: any) => (
                                  <div key={p.id}>{p.plot_name}</div>
                                ))}
                              </td>
                              <td className="p-3 text-xs text-gray-500 align-top text-right pt-4 space-y-1">
                                {[...stats.availablePlots].sort((a: any, b: any) => (a.plot_name || '').localeCompare(b.plot_name || '', 'th', { numeric: true })).map((p: any) => (
                                  <div key={p.id}>{p.plot_name}</div>
                                ))}
                              </td>
                              <td className="p-3 bg-gray-50/50 border-l border-white"></td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                    <tr className="bg-blue-50 border-t-2 border-blue-200">
                      <td className="p-3 font-black text-blue-900">Grand Total</td>
                      <td className="p-3 text-right font-black text-emerald-700">{metrics.sumTransCnt}</td>
                      <td className="p-3 text-right font-black text-blue-700">{metrics.sumWaitCnt}</td>
                      <td className="p-3 text-right font-black text-teal-700">{metrics.sumRentedCnt || 0}</td>
                      <td className="p-3 text-right font-bold text-gray-700">{metrics.sumAvailCnt}</td>
                      <td className="p-3 text-right font-black text-blue-900">{metrics.sumYearTotalCnt}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="xl:col-span-4">
            {/* MONTHLY DETAILS CARD (3 COLUMNS) */}
            <div className="bg-white p-4 lg:p-5 rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="grid grid-cols-3 gap-2">
                {/* Column 1: Booked */}
                <div>
                  <div className="text-[11px] lg:text-xs font-bold text-slate-700 mb-3 leading-tight text-center">
                    รายการที่<br/>จองในเดือน
                  </div>
                  <div className="flex justify-center">
                    <div className="text-[11px] lg:text-xs font-medium text-sky-700 space-y-1 text-left whitespace-nowrap">
                      {metrics.bookedMonth.length > 0 
                        ? [...metrics.bookedMonth].sort((a: any, b: any) => {
                            const nameA = a.plot?.project_name && a.plot?.plot_name ? `${a.plot.project_name}-${a.plot.plot_name}` : '-';
                            const nameB = b.plot?.project_name && b.plot?.plot_name ? `${b.plot.project_name}-${b.plot.plot_name}` : '-';
                            return nameA.localeCompare(nameB, 'th', { numeric: true });
                          }).map((r: any) => (
                            <div key={r.id}>
                              {r.plot?.project_name && r.plot?.plot_name ? `${r.plot.project_name}-${r.plot.plot_name}` : '-'}
                            </div>
                          ))
                        : <div className="text-center text-slate-400">-</div>
                      }
                    </div>
                  </div>
                </div>

                {/* Column 2: Transferred */}
                <div>
                  <div className="text-[11px] lg:text-xs font-bold text-slate-700 mb-3 leading-tight text-center">
                    รายการโอน<br/>ภายในเดือน
                  </div>
                  <div className="flex justify-center">
                    <div className="text-[11px] lg:text-xs font-medium text-sky-700 space-y-1 text-left whitespace-nowrap">
                      {metrics.transferMonth.length > 0 
                        ? [...metrics.transferMonth].sort((a: any, b: any) => {
                            const nameA = a.plot?.project_name && a.plot?.plot_name ? `${a.plot.project_name}-${a.plot.plot_name}` : '-';
                            const nameB = b.plot?.project_name && b.plot?.plot_name ? `${b.plot.project_name}-${b.plot.plot_name}` : '-';
                            return nameA.localeCompare(nameB, 'th', { numeric: true });
                          }).map((r: any) => (
                            <div key={r.id}>
                              {r.plot?.project_name && r.plot?.plot_name ? `${r.plot.project_name}-${r.plot.plot_name}` : '-'}
                            </div>
                          ))
                        : <div className="text-center text-slate-400">-</div>
                      }
                    </div>
                  </div>
                </div>

                {/* Column 3: Cancelled */}
                <div>
                  <div className="text-[11px] lg:text-xs font-bold text-red-600 mb-3 leading-tight text-center">
                    รายการยกเลิก<br/>ในเดือน
                  </div>
                  <div className="flex justify-center">
                    <div className="text-[11px] lg:text-xs font-medium text-red-600 space-y-1 text-left whitespace-nowrap">
                      {metrics.cancelMonth.length > 0 
                        ? [...metrics.cancelMonth].sort((a: any, b: any) => {
                            const nameA = a.plot?.project_name && a.plot?.plot_name ? `${a.plot.project_name}-${a.plot.plot_name}` : '-';
                            const nameB = b.plot?.project_name && b.plot?.plot_name ? `${b.plot.project_name}-${b.plot.plot_name}` : '-';
                            return nameA.localeCompare(nameB, 'th', { numeric: true });
                          }).map((r: any) => (
                            <div key={r.id}>
                              {r.plot?.project_name && r.plot?.plot_name ? `${r.plot.project_name}-${r.plot.plot_name}` : '-'}
                            </div>
                          ))
                        : <div className="text-center text-slate-400">-</div>
                      }
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* LINE CHARTS */}
        <div className="mt-4">
          <div className="flex items-center gap-3 mb-6">
            <TrendingUp className="text-blue-600 w-7 h-7 p-1.5 bg-blue-100 rounded-lg" />
            <h2 className="text-xl font-bold text-gray-800">สรุปยอดจองและยอดโอน บจก. สมสมัย</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 h-80">
              <h3 className="text-center font-bold text-gray-700 mb-4">ยอดโอน ปี 2023 - 2026 (หลัง)</h3>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={metrics.lineChartTransfers} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{fontSize: 12, fill: '#64748b', fontWeight: 600}} axisLine={false} tickLine={false} dy={10} />
                  <YAxis allowDecimals={false} tick={{fontSize: 12, fill: '#64748b'}} axisLine={false} tickLine={false} dx={-10} />
                  <RechartsTooltip 
                    contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} 
                    labelStyle={{ fontWeight: 'bold', color: '#1e293b', marginBottom: '8px' }}
                  />
                  <Legend wrapperStyle={{ paddingTop: '20px' }} />
                  <Line type="monotone" dataKey="y2023" name="ปี 2023" stroke="#e2e8f0" strokeWidth={2} strokeDasharray="5 5" dot={{r: 3, fill: '#f8fafc', stroke: '#e2e8f0', strokeWidth: 1}} activeDot={{r: 5, strokeWidth: 0}} />
                  <Line type="monotone" dataKey="y2024" name="ปี 2024" stroke="#e2e8f0" strokeWidth={2} strokeDasharray="5 5" dot={{r: 3, fill: '#f8fafc', stroke: '#e2e8f0', strokeWidth: 1}} activeDot={{r: 5, strokeWidth: 0}} />
                  <Area type="monotone" dataKey="y2025" name="ปี 2025 (ปีที่แล้ว)" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth={2} dot={{r: 3, fill: '#cbd5e1', strokeWidth: 0}} activeDot={{r: 5, fill: '#94a3b8', strokeWidth: 0}} />
                  <Line type="monotone" dataKey="y2026" name="ปี 2026 (ปัจจุบัน)" stroke="#6366f1" strokeWidth={4} dot={{r: 5, fill: '#ffffff', stroke: '#6366f1', strokeWidth: 2}} activeDot={{r: 8, strokeWidth: 0}} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 h-80">
              <h3 className="text-center font-bold text-gray-700 mb-4">ยอดจอง ปี 2023 - 2026 (หลัง)</h3>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={metrics.lineChartBookings} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{fontSize: 12, fill: '#64748b', fontWeight: 600}} axisLine={false} tickLine={false} dy={10} />
                  <YAxis allowDecimals={false} tick={{fontSize: 12, fill: '#64748b'}} axisLine={false} tickLine={false} dx={-10} />
                  <RechartsTooltip 
                    contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} 
                    labelStyle={{ fontWeight: 'bold', color: '#1e293b', marginBottom: '8px' }}
                  />
                  <Legend wrapperStyle={{ paddingTop: '20px' }} />
                  <Line type="monotone" dataKey="y2023" name="ปี 2023" stroke="#e2e8f0" strokeWidth={2} strokeDasharray="5 5" dot={{r: 3, fill: '#f8fafc', stroke: '#e2e8f0', strokeWidth: 1}} activeDot={{r: 5, strokeWidth: 0}} />
                  <Line type="monotone" dataKey="y2024" name="ปี 2024" stroke="#e2e8f0" strokeWidth={2} strokeDasharray="5 5" dot={{r: 3, fill: '#f8fafc', stroke: '#e2e8f0', strokeWidth: 1}} activeDot={{r: 5, strokeWidth: 0}} />
                  <Area type="monotone" dataKey="y2025" name="ปี 2025 (ปีที่แล้ว)" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth={2} dot={{r: 3, fill: '#cbd5e1', strokeWidth: 0}} activeDot={{r: 5, fill: '#94a3b8', strokeWidth: 0}} />
                  <Line type="monotone" dataKey="y2026" name="ปี 2026 (ปัจจุบัน)" stroke="#6366f1" strokeWidth={4} dot={{r: 5, fill: '#ffffff', stroke: '#6366f1', strokeWidth: 2}} activeDot={{r: 8, strokeWidth: 0}} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
          
          <div className={`grid grid-cols-1 ${!canonicalData ? 'md:grid-cols-2' : ''} gap-6`}>
            {!canonicalData && (
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 h-80">
                <h3 className="text-center font-bold text-gray-700 mb-4">ยอด Lead รายเดือน ปี 2023 - 2026 (ราย)</h3>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={metrics.lineChartLeads} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="month" tick={{fontSize: 12, fill: '#64748b', fontWeight: 600}} axisLine={false} tickLine={false} dy={10} />
                    <YAxis allowDecimals={false} tick={{fontSize: 12, fill: '#64748b'}} axisLine={false} tickLine={false} dx={-10} />
                    <RechartsTooltip 
                      contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} 
                      labelStyle={{ fontWeight: 'bold', color: '#1e293b', marginBottom: '8px' }}
                    />
                    <Legend wrapperStyle={{ paddingTop: '20px' }} />
                    <Line type="monotone" dataKey="y2023" name="ปี 2023" stroke="#e2e8f0" strokeWidth={2} strokeDasharray="5 5" dot={{r: 3, fill: '#f8fafc', stroke: '#e2e8f0', strokeWidth: 1}} activeDot={{r: 5, strokeWidth: 0}} />
                    <Line type="monotone" dataKey="y2024" name="ปี 2024" stroke="#e2e8f0" strokeWidth={2} strokeDasharray="5 5" dot={{r: 3, fill: '#f8fafc', stroke: '#e2e8f0', strokeWidth: 1}} activeDot={{r: 5, strokeWidth: 0}} />
                    <Area type="monotone" dataKey="y2025" name="ปี 2025 (ปีที่แล้ว)" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth={2} dot={{r: 3, fill: '#cbd5e1', strokeWidth: 0}} activeDot={{r: 5, fill: '#94a3b8', strokeWidth: 0}} />
                    <Line type="monotone" dataKey="y2026" name="ปี 2026 (ปัจจุบัน)" stroke="#f59e0b" strokeWidth={4} dot={{r: 5, fill: '#ffffff', stroke: '#f59e0b', strokeWidth: 2}} activeDot={{r: 8, strokeWidth: 0}} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 h-80">
              <h3 className="text-center font-bold text-gray-700 mb-4">ยอดเข้าชม ปี 2023 - 2026 (ครั้ง)</h3>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={metrics.lineChartViews} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{fontSize: 12, fill: '#64748b', fontWeight: 600}} axisLine={false} tickLine={false} dy={10} />
                  <YAxis allowDecimals={false} tick={{fontSize: 12, fill: '#64748b'}} axisLine={false} tickLine={false} dx={-10} />
                  <RechartsTooltip 
                    contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} 
                    labelStyle={{ fontWeight: 'bold', color: '#1e293b', marginBottom: '8px' }}
                  />
                  <Legend wrapperStyle={{ paddingTop: '20px' }} />
                  <Line type="monotone" dataKey="y2023" name="ปี 2023" stroke="#e2e8f0" strokeWidth={2} strokeDasharray="5 5" dot={{r: 3, fill: '#f8fafc', stroke: '#e2e8f0', strokeWidth: 1}} activeDot={{r: 5, strokeWidth: 0}} />
                  <Line type="monotone" dataKey="y2024" name="ปี 2024" stroke="#e2e8f0" strokeWidth={2} strokeDasharray="5 5" dot={{r: 3, fill: '#f8fafc', stroke: '#e2e8f0', strokeWidth: 1}} activeDot={{r: 5, strokeWidth: 0}} />
                  <Area type="monotone" dataKey="y2025" name="ปี 2025 (ปีที่แล้ว)" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth={2} dot={{r: 3, fill: '#cbd5e1', strokeWidth: 0}} activeDot={{r: 5, fill: '#94a3b8', strokeWidth: 0}} />
                  <Line type="monotone" dataKey="y2026" name="ปี 2026 (ปัจจุบัน)" stroke="#6366f1" strokeWidth={4} dot={{r: 5, fill: '#ffffff', stroke: '#6366f1', strokeWidth: 2}} activeDot={{r: 8, strokeWidth: 0}} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
        </div>
          );

          const agentPerformanceSection = (!canonicalData && metrics.agentPerformanceList && metrics.agentPerformanceList.length > 0) ? (
          <div className="pt-6 border-t border-gray-200">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <Users className="text-indigo-600 w-7 h-7 p-1.5 bg-indigo-100 rounded-lg" />
                <div>
                  <h2 className="text-xl font-bold text-gray-800">สรุปผลงานพนักงานขาย (รับ Lead • เข้าชม • แบบสอบถาม • จอง • โอน)</h2>
                  <p className="text-xs text-gray-500">เปรียบเทียบยอดรับ Lead และการพาเข้าชมประจำเดือน {selectedMonth}/{selectedYear} และสะสมประจำปี {selectedYear}</p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="bg-slate-900 text-white text-xs">
                      <th rowSpan={2} className="p-3 font-bold border-r border-slate-700">พนักงานขาย (Sales Agent)</th>
                      <th colSpan={4} className="p-2.5 text-center font-bold bg-indigo-900 border-r border-slate-700">
                        ประจำเดือน {selectedMonth}/{selectedYear}
                      </th>
                      <th colSpan={4} className="p-2.5 text-center font-bold bg-slate-800">
                        สะสมประจำปี {selectedYear}
                      </th>
                    </tr>
                    <tr className="bg-slate-100 text-slate-700 text-xs border-b border-gray-200">
                      <th className="p-2.5 text-right font-bold text-amber-700">รับ Lead</th>
                      <th className="p-2.5 text-right font-bold text-purple-700">เข้าชม (แบบสอบถาม)</th>
                      <th className="p-2.5 text-right font-bold text-blue-700">ยอดจอง</th>
                      <th className="p-2.5 text-right font-bold text-emerald-700 border-r border-gray-200">ยอดโอน</th>
                      <th className="p-2.5 text-right font-bold text-amber-700">รับ Lead สะสม</th>
                      <th className="p-2.5 text-right font-bold text-purple-700">เข้าชมสะสม (แบบสอบถาม)</th>
                      <th className="p-2.5 text-right font-bold text-blue-700">จองสะสม</th>
                      <th className="p-2.5 text-right font-bold text-emerald-700">โอนสะสม</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {metrics.agentPerformanceList.map((ag: any) => (
                      <tr key={ag.agentName} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 font-bold text-slate-800 border-r border-gray-100">{ag.agentName}</td>
                        <td className="p-2.5 text-right font-bold text-amber-700 bg-amber-50/30">{ag.monthLeads}</td>
                        <td className="p-2.5 text-right font-bold text-purple-800 bg-purple-50/30">
                          {ag.monthVisits} <span className="text-[11px] font-semibold text-purple-600">({ag.monthSurveys})</span>
                        </td>
                        <td className="p-2.5 text-right font-bold text-blue-700 bg-blue-50/30">{ag.monthBooked}</td>
                        <td className="p-2.5 text-right font-bold text-emerald-700 bg-emerald-50/30 border-r border-gray-200">{ag.monthTransferred}</td>
                        <td className="p-2.5 text-right font-semibold text-slate-700">{ag.yearLeads}</td>
                        <td className="p-2.5 text-right font-semibold text-slate-700">
                          {ag.yearVisits} <span className="text-[11px] text-purple-600">({ag.yearSurveys})</span>
                        </td>
                        <td className="p-2.5 text-right font-semibold text-blue-700">{ag.yearBooked}</td>
                        <td className="p-2.5 text-right font-semibold text-emerald-700">{ag.yearTransferred}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          ) : null;

          const cumulativeChartsSection = (
        <div className="pt-6 border-t border-gray-200">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
            <div className="flex items-center gap-3">
              <TrendingUp className="text-emerald-600 w-7 h-7 p-1.5 bg-emerald-100 rounded-lg" />
              <h2 className="text-xl font-bold text-gray-800">สรุปยอดสะสม (Cumulative) ประจำปี</h2>
            </div>
            <div className="flex items-center gap-2 bg-white p-1.5 px-3 rounded-lg border border-gray-200 shadow-sm">
              <span className="text-sm font-bold text-gray-600">เลือกปี:</span>
              <select 
                value={cumulativeYear}
                onChange={e => setCumulativeYear(e.target.value)}
                className="bg-transparent border-none text-sm font-bold text-emerald-700 focus:ring-0 cursor-pointer outline-none"
              >
                <option value="2023">2023</option>
                <option value="2024">2024</option>
                <option value="2025">2025</option>
                <option value="2026">2026</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            {/* Cumulative Transfers */}
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 h-80">
              <h3 className="text-center font-bold text-gray-700 mb-4">ยอดโอนสะสม ปี {cumulativeYear} (หลัง)</h3>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={metrics.cumulativeChartTransfers} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{fontSize: 12, fill: '#64748b', fontWeight: 600}} axisLine={false} tickLine={false} dy={10} />
                  <YAxis allowDecimals={false} tick={{fontSize: 12, fill: '#64748b'}} axisLine={false} tickLine={false} dx={-10} />
                  <RechartsTooltip 
                    contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} 
                    labelStyle={{ fontWeight: 'bold', color: '#1e293b', marginBottom: '8px' }}
                  />
                  <Area type="monotone" dataKey="cumulative" name="ยอดโอนสะสม" fill="#d1fae5" stroke="#10b981" strokeWidth={3} dot={{r: 4, fill: '#ffffff', stroke: '#10b981', strokeWidth: 2}} activeDot={{r: 7, strokeWidth: 0}}>
                    <LabelList dataKey="cumulative" position="top" offset={10} style={{ fill: '#059669', fontSize: 11, fontWeight: 'bold' }} />
                  </Area>
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            {/* Cumulative Bookings */}
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 h-80">
              <h3 className="text-center font-bold text-gray-700 mb-4">ยอดจองสะสม ปี {cumulativeYear} (หลัง)</h3>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={metrics.cumulativeChartBookings} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{fontSize: 12, fill: '#64748b', fontWeight: 600}} axisLine={false} tickLine={false} dy={10} />
                  <YAxis allowDecimals={false} tick={{fontSize: 12, fill: '#64748b'}} axisLine={false} tickLine={false} dx={-10} />
                  <RechartsTooltip 
                    contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} 
                    labelStyle={{ fontWeight: 'bold', color: '#1e293b', marginBottom: '8px' }}
                  />
                  <Area type="monotone" dataKey="cumulative" name="ยอดจองสะสม" fill="#dbeafe" stroke="#3b82f6" strokeWidth={3} dot={{r: 4, fill: '#ffffff', stroke: '#3b82f6', strokeWidth: 2}} activeDot={{r: 7, strokeWidth: 0}}>
                    <LabelList dataKey="cumulative" position="top" offset={10} style={{ fill: '#2563eb', fontSize: 11, fontWeight: 'bold' }} />
                  </Area>
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
          
          <div className={`grid grid-cols-1 ${!canonicalData ? 'md:grid-cols-2' : ''} gap-6`}>
            {!canonicalData && (
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 h-80">
                <h3 className="text-center font-bold text-gray-700 mb-4">ยอด Lead สะสม ปี {cumulativeYear} (ราย)</h3>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={metrics.cumulativeChartLeads} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="month" tick={{fontSize: 12, fill: '#64748b', fontWeight: 600}} axisLine={false} tickLine={false} dy={10} />
                    <YAxis allowDecimals={false} tick={{fontSize: 12, fill: '#64748b'}} axisLine={false} tickLine={false} dx={-10} />
                    <RechartsTooltip 
                      contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} 
                      labelStyle={{ fontWeight: 'bold', color: '#1e293b', marginBottom: '8px' }}
                    />
                    <Area type="monotone" dataKey="cumulative" name="ยอด Lead สะสม" fill="#fef3c7" stroke="#f59e0b" strokeWidth={3} dot={{r: 4, fill: '#ffffff', stroke: '#f59e0b', strokeWidth: 2}} activeDot={{r: 7, strokeWidth: 0}}>
                      <LabelList dataKey="cumulative" position="top" offset={10} style={{ fill: '#d97706', fontSize: 11, fontWeight: 'bold' }} />
                    </Area>
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 h-80">
              <h3 className="text-center font-bold text-gray-700 mb-4">ยอดเข้าชมสะสม ปี {cumulativeYear} (ครั้ง)</h3>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={metrics.cumulativeChartViews} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{fontSize: 12, fill: '#64748b', fontWeight: 600}} axisLine={false} tickLine={false} dy={10} />
                  <YAxis allowDecimals={false} tick={{fontSize: 12, fill: '#64748b'}} axisLine={false} tickLine={false} dx={-10} />
                  <RechartsTooltip 
                    contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} 
                    labelStyle={{ fontWeight: 'bold', color: '#1e293b', marginBottom: '8px' }}
                  />
                  <Area type="monotone" dataKey="cumulative" name="ยอดเข้าชมสะสม" fill="#f3e8ff" stroke="#a855f7" strokeWidth={3} dot={{r: 4, fill: '#ffffff', stroke: '#a855f7', strokeWidth: 2}} activeDot={{r: 7, strokeWidth: 0}}>
                    <LabelList dataKey="cumulative" position="top" offset={10} style={{ fill: '#9333ea', fontSize: 11, fontWeight: 'bold' }} />
                  </Area>
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
          );

          const waitingDetailsSection = (metrics.waitingDetailsPlots && metrics.waitingDetailsPlots.length > 0) ? (
        <div className="pt-6 border-t-2 border-gray-200">
          <WaitingForTransferDetails 
            plots={metrics.waitingDetailsPlots}
            carriedOverPlots={[]}
            unscheduledPlots={[]}
            validRecords={metrics.rawValidRecords}
            onViewDefects={onViewDefects}
          />
        </div>
          ) : null;

          const customerListSection = (
        <div className="pt-6 border-t-2 border-gray-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-3">
              <div className="bg-blue-100 p-2 rounded-lg">
                <Users className="text-blue-600 w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-gray-800">รายชื่อลูกค้า (Customer List)</h2>
                <p className="text-xs text-gray-500">ข้อมูลจากสัญญาการจองและโอนกรรมสิทธิ์จริง</p>
              </div>
            </div>

            {/* Customer Search Bar */}
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={customerSearch}
                onChange={e => setCustomerSearch(e.target.value)}
                placeholder="ค้นหาชื่อลูกค้า, แปลง, โครงการ..."
                className="w-full pl-9 pr-4 py-2 bg-white rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 shadow-sm"
              />
              {customerSearch && (
                <button onClick={() => setCustomerSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600">✕</button>
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50 border-b border-gray-200 sticky top-0 z-10">
                  <tr>
                    <th className="p-3 font-bold text-gray-700">ลำดับ</th>
                    <th className="p-3 font-bold text-gray-700">วันที่</th>
                    <th className="p-3 font-bold text-gray-700">รายชื่อลูกค้า</th>
                    <th className="p-3 font-bold text-gray-700">เบอร์โทร</th>
                    <th className="p-3 font-bold text-gray-700">โครงการ/บ้านเลขที่</th>
                    <th className="p-3 font-bold text-gray-700">ราคาขาย</th>
                    <th className="p-3 font-bold text-gray-700">Sale</th>
                    <th className="p-3 font-bold text-gray-700">สถานะ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {displayCustomers.map((r: any, idx: number) => (
                    <tr key={r.id || idx} className="hover:bg-gray-50 transition-colors">
                      <td className="p-3 text-gray-600">{idx + 1}</td>
                      <td className="p-3 text-gray-600">{r.bookDate || r.createdDate}</td>
                      <td className="p-3 font-medium text-gray-900">{r.customer_name}</td>
                      <td className="p-3 text-gray-600">{r.phone || '-'}</td>
                      <td className="p-3 text-gray-600 font-medium">{r.plot?.project_name || r.project_name || '-'} / {r.plot?.plot_name || r.plot_name || '-'}</td>
                      <td className="p-3 text-blue-600 font-medium">{r.salePrice ? fmtM(r.salePrice) : '-'}</td>
                      <td className="p-3 text-gray-600">{r.agent_name || '-'}</td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded text-xs font-bold ${
                          ['Transferred', 'Handover'].includes(r.status) ? 'bg-emerald-100 text-emerald-700' :
                          ['Reserved', 'Contracted', 'DownPayment', 'DocumentPrep', 'LoanProcessing', 'Approved'].includes(r.status) ? 'bg-blue-100 text-blue-700' :
                          r.status === 'Cancelled' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-700'
                        }`}>
                          {r.statusLabel || r.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {displayCustomers.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-gray-500">
                        {customerSearch ? `ไม่พบข้อมูลที่ตรงกับ "${customerSearch}"` : 'ไม่มีข้อมูลลูกค้าในปีและเดือนที่เลือก'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
          );

          const renderReorderableItem = ({
            group,
            id,
            label,
            index,
            total,
            axis = 'vertical',
            wrapperClassName = '',
            onMove,
            onDropReorder,
            children,
          }: {
            group: 'mobile' | 'desktop_sections' | 'desktop_kpi' | 'desktop_right';
            id: string;
            label: string;
            index: number;
            total: number;
            axis?: 'vertical' | 'horizontal';
            wrapperClassName?: string;
            onMove: (delta: -1 | 1) => void;
            onDropReorder: (fromId: string, toId: string) => void;
            children: React.ReactNode;
          }) => {
            if (!isEditingLayout) {
              return (
                <div key={id} data-dashboard-section={id} className={wrapperClassName}>
                  {children}
                </div>
              );
            }
            const isDragging = dragState?.group === group && dragState.id === id;
            const isDropTarget = dragState?.group === group && dragState.id !== id && dragOverId === id;
            const isFirst = index === 0;
            const isLast = index === total - 1;
            const prevLabel = axis === 'horizontal' ? `เลื่อน${label}ไปซ้าย` : `เลื่อน${label}ขึ้น`;
            const nextLabel = axis === 'horizontal' ? `เลื่อน${label}ไปขวา` : `เลื่อน${label}ลง`;

            return (
              <div
                key={id}
                data-dashboard-section={id}
                draggable
                onDragStart={(e) => {
                  e.stopPropagation();
                  e.dataTransfer.effectAllowed = 'move';
                  try {
                    e.dataTransfer.setData('text/plain', `${group}:${id}`);
                  } catch {
                    // Ignore in restricted environments
                  }
                  setDragState({ group, id });
                }}
                onDragOver={(e) => {
                  if (!dragState || dragState.group !== group) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (dragOverId !== id) setDragOverId(id);
                }}
                onDrop={(e) => {
                  if (!dragState || dragState.group !== group) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (dragState.id !== id) {
                    onDropReorder(dragState.id, id);
                  }
                  setDragState(null);
                  setDragOverId(null);
                }}
                onDragEnd={() => {
                  setDragState(null);
                  setDragOverId(null);
                }}
                className={`${wrapperClassName} rounded-2xl ring-2 transition-all ${
                  isDropTarget
                    ? 'ring-indigo-600 ring-offset-2 bg-indigo-50/30'
                    : 'ring-indigo-300/90 ring-offset-1'
                } ${isDragging ? 'opacity-60' : ''}`}
              >
                <div
                  className="bg-indigo-50/95 border-b border-indigo-200 rounded-t-2xl px-3 py-1.5 flex items-center justify-between gap-2 select-none cursor-grab active:cursor-grabbing"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-1.5 min-w-0 text-xs font-extrabold text-indigo-950">
                    <GripVertical size={14} className="text-indigo-500 shrink-0" />
                    <span className="bg-indigo-600 text-white text-[10px] font-black px-1.5 py-0.5 rounded-md shrink-0">
                      #{index + 1}
                    </span>
                    <span className="truncate">{label}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={isFirst}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMove(-1);
                      }}
                      aria-label={prevLabel}
                      title={prevLabel}
                      className="p-1.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                    >
                      {axis === 'horizontal' ? <ArrowLeft size={13} /> : <ArrowUp size={13} />}
                    </button>
                    <button
                      type="button"
                      disabled={isLast}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMove(1);
                      }}
                      aria-label={nextLabel}
                      title={nextLabel}
                      className="p-1.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                    >
                      {axis === 'horizontal' ? <ArrowRight size={13} /> : <ArrowDown size={13} />}
                    </button>
                  </div>
                </div>
                <div className="flex-1 flex flex-col min-w-0">
                  {children}
                </div>
              </div>
            );
          };

          if (summaryViewMode === 'ceo') {
            return (
              <div className="space-y-6" data-dashboard-mode={isMobileViewport ? 'mobile' : 'desktop'} data-summary-mode="ceo">
                <CeoExecutiveSummary
                  selectedYear={selectedYear}
                  selectedDateStr={selectedDateStr}
                  selectedProjectFilter={selectedProjectFilter}
                  activeProjects={metrics.activeProjects}
                  sumYearTotalVal={metrics.sumYearTotalVal}
                  sumYearTotalCnt={metrics.sumYearTotalCnt}
                  sumYearTransCnt={metrics.sumYearTransCnt}
                  sumYearTransVal={metrics.sumYearTransVal}
                  sumYearTransAppraisal={metrics.sumYearTransAppraisal}
                  sumYearWaitCnt={metrics.sumYearWaitCnt}
                  sumYearWaitVal={metrics.sumYearWaitVal}
                  sumYearWaitAppraisal={metrics.sumYearWaitAppraisal}
                  sumRentedCnt={metrics.sumRentedCnt || 0}
                  sumRentedVal={metrics.sumRentedVal || 0}
                  sumAvailCnt={metrics.sumAvailCnt}
                  sumAvailVal={metrics.sumAvailVal}
                  sumYearSalesCnt={metrics.sumYearSalesCnt}
                  sumYearSalesVal={metrics.sumYearSalesVal}
                  sumYearSalesAppraisal={metrics.sumYearSalesAppraisal}
                  ytdTransferredItems={metrics.ytdTransferredItems || []}
                  ytdWaitingItems={metrics.ytdWaitingItems || []}
                  ytdAvailableItems={metrics.ytdAvailableItems || []}
                  ytdRentContractedItems={metrics.ytdRentContracted?.all || []}
                  ytdRentPendingItems={metrics.ytdRentPending?.all || []}
                  ytdAllHouseItems={metrics.ytdAllHouseItems || []}
                  funnel={{
                    selectedMonth,
                    leadsAcc: metrics.leadsAcc,
                    viewsAcc: metrics.viewsAcc,
                    surveysAcc: metrics.surveysAcc,
                    bookedAccCount: metrics.bookedAcc.length,
                    bookedAccBuy: metrics.bookedAccBuy,
                    bookedAccRent: metrics.bookedAccRent,
                    cancelAccCount: metrics.cancelAcc.length,
                    cancelAccSameYearCount: metrics.cancelAccSameYearCount,
                    cancelAccCrossYearCount: metrics.cancelAccCrossYearCount,
                    leadsAccList: metrics.leadsAccList || [],
                    viewsAccList: metrics.viewsAccList || [],
                    bookedAccItems: metrics.bookedAccItems || [],
                    bookedAccBuyItems: metrics.bookedAccBuyItems || [],
                    bookedAccRentItems: metrics.bookedAccRentItems || [],
                    cancelAccItems: metrics.cancelAccItems || [],
                    leadsMonth: metrics.leadsMonth || [],
                    viewsMonth: metrics.viewsMonth || [],
                    surveysMonth: metrics.surveysMonth,
                    bookedMonthCount: metrics.bookedMonth.length,
                    bookedMonthBuy: metrics.bookedMonthBuy,
                    bookedMonthRent: metrics.bookedMonthRent,
                    cancelMonthCount: metrics.cancelMonth.length,
                    cancelMonthSameYearCount: metrics.cancelMonthSameYearCount,
                    cancelMonthCrossYearCount: metrics.cancelMonthCrossYearCount,
                    bookedMonthItems: metrics.bookedMonthItems || [],
                    bookedMonthBuyItems: metrics.bookedMonthBuyItems || [],
                    bookedMonthRentItems: metrics.bookedMonthRentItems || [],
                    cancelMonthItems: metrics.cancelMonthItems || [],
                    currentWeek: metrics.currentWeek,
                    leadsWeek: metrics.leadsWeek || [],
                    leadsPrevWeek: metrics.leadsPrevWeek || [],
                    leadsWeekDiff: metrics.leadsWeekDiff,
                    viewsWeek: metrics.viewsWeek || [],
                    viewsPrevWeek: metrics.viewsPrevWeek || [],
                    surveysWeek: metrics.surveysWeek,
                    surveysPrevWeek: metrics.surveysPrevWeek,
                    viewsWeekDiff: metrics.viewsWeekDiff,
                  }}
                  onOpenDrilldown={(type, title, subtitle, items) =>
                    setDrilldownModal({
                      isOpen: true,
                      title,
                      subtitle,
                      type,
                      items,
                    })
                  }
                  onOpenPlotsDrilldown={(title, subtitle, items) =>
                    setDrilldownModal({
                      isOpen: true,
                      title,
                      subtitle,
                      type: 'plots',
                      items,
                    })
                  }
                  onOpenTotalBreakdown={() => setShowTotalBreakdown(true)}
                  cacheUserScope={cacheUserScope}
                />
                {projectChartSection}
                {projectTableSection}
                {agentPerformanceSection}
                {cumulativeChartsSection}
                {waitingDetailsSection}
                {customerListSection}
              </div>
            );
          }

          if (isMobileViewport) {
            const mobileNodeMap: Record<MobileSectionId, React.ReactNode> = {
              portfolio: portfolioCard,
              pipeline: pipelineCard,
              monthly: monthlyCard,
              ytd: ytdCard,
              project_chart: projectChartSection,
              project_table: projectTableSection,
              agent_performance: agentPerformanceSection,
              cumulative_charts: cumulativeChartsSection,
              waiting_details: waitingDetailsSection,
              customer_list: customerListSection,
            };
            const visibleMobileIds = layoutOrder.mobileOrder.filter(id => mobileNodeMap[id] !== null);
            return (
              <div className="flex flex-col gap-5" data-dashboard-mode="mobile">
                {visibleMobileIds.map((id, idx) =>
                  renderReorderableItem({
                    group: 'mobile',
                    id,
                    label: DASHBOARD_SECTION_LABELS[id],
                    index: idx,
                    total: visibleMobileIds.length,
                    axis: 'vertical',
                    wrapperClassName: 'flex flex-col min-w-0',
                    onMove: (delta) => {
                      const targetId = visibleMobileIds[idx + delta];
                      if (!targetId) return;
                      updateLayoutOrder(prev => ({
                        ...prev,
                        mobileOrder: reorderOrderItems(prev.mobileOrder, id, targetId),
                      }));
                    },
                    onDropReorder: (fromId, toId) => {
                      updateLayoutOrder(prev => ({
                        ...prev,
                        mobileOrder: reorderOrderItems(
                          prev.mobileOrder,
                          fromId as MobileSectionId,
                          toId as MobileSectionId
                        ),
                      }));
                    },
                    children: mobileNodeMap[id],
                  })
                )}
              </div>
            );
          }

          const rightStackCardMap: Record<DesktopRightCardId, React.ReactNode> = {
            pipeline: pipelineCard,
            portfolio: portfolioCard,
          };

          const rightStackNode = (
            <div className="flex flex-col gap-5 flex-1 min-w-0">
              {layoutOrder.desktopRightStack.map((rightId, rIdx) =>
                renderReorderableItem({
                  group: 'desktop_right',
                  id: rightId,
                  label: DASHBOARD_SECTION_LABELS[rightId],
                  index: rIdx,
                  total: layoutOrder.desktopRightStack.length,
                  axis: 'vertical',
                  wrapperClassName: `flex flex-col min-w-0 ${rightId === 'portfolio' ? 'flex-1' : ''}`,
                  onMove: (delta) => {
                    const targetId = layoutOrder.desktopRightStack[rIdx + delta];
                    if (!targetId) return;
                    updateLayoutOrder(prev => ({
                      ...prev,
                      desktopRightStack: reorderOrderItems(prev.desktopRightStack, rightId, targetId),
                    }));
                  },
                  onDropReorder: (fromId, toId) => {
                    updateLayoutOrder(prev => ({
                      ...prev,
                      desktopRightStack: reorderOrderItems(
                        prev.desktopRightStack,
                        fromId as DesktopRightCardId,
                        toId as DesktopRightCardId
                      ),
                    }));
                  },
                  children: rightStackCardMap[rightId],
                })
              )}
            </div>
          );

          const desktopKpiColumnMap: Record<DesktopKpiColumnId, { node: React.ReactNode; colSpanClass: string }> = {
            ytd: { node: ytdCard, colSpanClass: 'xl:col-span-4 min-w-0 flex flex-col' },
            monthly: { node: monthlyCard, colSpanClass: 'xl:col-span-4 min-w-0 flex flex-col' },
            right_stack: { node: rightStackNode, colSpanClass: 'col-span-1 md:col-span-2 xl:col-span-4 min-w-0 flex flex-col' },
          };

          const kpiRowSection = (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-5">
              {layoutOrder.desktopKpiColumns.map((colId, colIdx) =>
                renderReorderableItem({
                  group: 'desktop_kpi',
                  id: colId,
                  label: DASHBOARD_SECTION_LABELS[colId],
                  index: colIdx,
                  total: layoutOrder.desktopKpiColumns.length,
                  axis: 'horizontal',
                  wrapperClassName: desktopKpiColumnMap[colId].colSpanClass,
                  onMove: (delta) => {
                    const targetId = layoutOrder.desktopKpiColumns[colIdx + delta];
                    if (!targetId) return;
                    updateLayoutOrder(prev => ({
                      ...prev,
                      desktopKpiColumns: reorderOrderItems(prev.desktopKpiColumns, colId, targetId),
                    }));
                  },
                  onDropReorder: (fromId, toId) => {
                    updateLayoutOrder(prev => ({
                      ...prev,
                      desktopKpiColumns: reorderOrderItems(
                        prev.desktopKpiColumns,
                        fromId as DesktopKpiColumnId,
                        toId as DesktopKpiColumnId
                      ),
                    }));
                  },
                  children: desktopKpiColumnMap[colId].node,
                })
              )}
            </div>
          );

          const desktopSectionNodeMap: Record<DesktopSectionId, React.ReactNode> = {
            kpi_row: kpiRowSection,
            project_chart: projectChartSection,
            project_table: projectTableSection,
            agent_performance: agentPerformanceSection,
            cumulative_charts: cumulativeChartsSection,
            waiting_details: waitingDetailsSection,
            customer_list: customerListSection,
          };

          const visibleDesktopIds = layoutOrder.desktopSections.filter(
            id => desktopSectionNodeMap[id] !== null
          );

          return (
            <div className="space-y-6" data-dashboard-mode="desktop">
              {visibleDesktopIds.map((secId, secIdx) =>
                renderReorderableItem({
                  group: 'desktop_sections',
                  id: secId,
                  label: DASHBOARD_SECTION_LABELS[secId],
                  index: secIdx,
                  total: visibleDesktopIds.length,
                  axis: 'vertical',
                  wrapperClassName: 'flex flex-col min-w-0',
                  onMove: (delta) => {
                    const targetId = visibleDesktopIds[secIdx + delta];
                    if (!targetId) return;
                    updateLayoutOrder(prev => ({
                      ...prev,
                      desktopSections: reorderOrderItems(prev.desktopSections, secId, targetId),
                    }));
                  },
                  onDropReorder: (fromId, toId) => {
                    updateLayoutOrder(prev => ({
                      ...prev,
                      desktopSections: reorderOrderItems(
                        prev.desktopSections,
                        fromId as DesktopSectionId,
                        toId as DesktopSectionId
                      ),
                    }));
                  },
                  children: desktopSectionNodeMap[secId],
                })
              )}
            </div>
          );
        })()}

      </div>

      {showTotalBreakdown && (
        <SalesOverlay className="fixed inset-0 z-[550] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in duration-200">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50 shrink-0">
              <div>
                <h3 className="text-xl font-black text-gray-800">รายละเอียดรวมบ้านทั้งหมด (ปี {selectedYear})</h3>
                <p className="text-sm text-gray-500 font-medium">ยอดรวมจากราคาตั้งต้นของบ้านทั้งหมดตาม Tab ราคาบ้านและที่ดินในแต่ละโครงการ</p>
              </div>
              <button onClick={() => setShowTotalBreakdown(false)} className="w-10 h-10 rounded-full hover:bg-gray-200 flex items-center justify-center text-gray-500 transition-colors">
                ✕
              </button>
            </div>
            <div className="p-6 overflow-y-auto dark-scrollbar flex-1 bg-white">
              {metrics.activeProjects.map(([proj, group]: [string, any]) => {
                const allPlots = [
                  ...group.transferredPlots.map((p: any) => ({...p, __status: `โอนแล้ว (ปี ${selectedYear})`})), 
                  ...(group.rentedPlots || []).map((p: any) => ({...p, __status: 'ทำสัญญาเช่าแล้ว'})),
                  ...group.waitingPlots.map((p: any) => ({...p, __status: 'รอโอน'})), 
                  ...group.availablePlots.map((p: any) => ({...p, __status: 'ว่าง'}))
                ];
                if (allPlots.length === 0) return null;
                return (
                  <div key={proj} className="mb-8 last:mb-0">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="bg-slate-800 text-white p-2 rounded-lg">
                        <Building2 size={18} />
                      </div>
                      <h4 className="text-lg font-bold text-gray-800">{proj}</h4>
                      <div className="ml-auto text-right">
                        <div className="text-lg font-black text-slate-800">{fmtM(group.baseVal || (group.transVal + (group.rentVal || 0) + group.waitVal + group.availVal))}</div>
                        <div className="text-xs text-slate-500 font-medium">{group.transferred + (group.rented || 0) + group.waiting + group.available} แปลง</div>
                      </div>
                    </div>
                    <div className="bg-white border border-gray-100 rounded-xl overflow-hidden shadow-sm">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-50 border-b border-gray-100 text-slate-500 text-xs uppercase">
                          <tr>
                            <th className="px-4 py-3 font-bold">แปลง</th>
                            <th className="px-4 py-3 font-bold">สถานะ</th>
                            <th className="px-4 py-3 font-bold text-right">ราคาตั้งต้น (ราคาและที่ดิน)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                          {allPlots.sort((a: any, b: any) => a.plot_name?.localeCompare(b.plot_name, 'th', { numeric: true })).map((p: any) => (
                            <tr key={p.id} className="hover:bg-slate-50/50 transition-colors">
                              <td className="px-4 py-3 font-bold text-slate-700">{p.plot_name}</td>
                              <td className="px-4 py-3">
                                <span className={`px-2 py-1 rounded text-[10px] font-bold ${
                                  p.__status.startsWith('โอนแล้ว (ปี') ? 'bg-emerald-100 text-emerald-700' : 
                                  p.__status === 'ทำสัญญาเช่าแล้ว' ? 'bg-teal-100 text-teal-800' :
                                  p.__status === 'รอโอน' ? 'bg-blue-100 text-blue-700' : 
                                  p.__status === 'ว่าง' ? 'bg-gray-100 text-gray-700' : 
                                  'bg-purple-100 text-purple-700'
                                }`}>{p.__status}</span>
                              </td>
                              <td className="px-4 py-3 font-bold text-right text-slate-700">{fmtM(p.selling_price || p.price || 0)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </SalesOverlay>
      )}

      {/* DRILL-DOWN MODAL FOR LEADS, VISITS, BOOKINGS & PLOTS */}
      {drilldownModal.isOpen && (
        <SalesOverlay className="fixed inset-0 z-[550] bg-black/50 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 lg:p-6 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-7xl max-h-[88vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150 border border-slate-200">
            {/* Modal Header */}
            <div className="p-5 sm:p-6 border-b border-gray-100 flex items-start justify-between gap-4 bg-slate-50/70 shrink-0">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    drilldownModal.type === 'leads' ? 'bg-indigo-100 text-indigo-700' :
                    drilldownModal.type === 'visits' ? 'bg-purple-100 text-purple-700' :
                    drilldownModal.type === 'bookings' ? 'bg-blue-100 text-blue-700' :
                    drilldownModal.type === 'cancellations' ? 'bg-rose-100 text-rose-700' :
                    'bg-emerald-100 text-emerald-700'
                  }`}>
                    {drilldownModal.type === 'leads' ? 'ยอด Lead ลูกค้า' :
                     drilldownModal.type === 'visits' ? 'ยอดลูกค้าเข้าชม' :
                     drilldownModal.type === 'bookings' ? 'รายการจองสะสม' :
                     drilldownModal.type === 'cancellations' ? 'รายการยกเลิกสะสม' :
                     'รายการแปลงบ้าน'}
                  </span>
                  <h3 className="text-lg sm:text-xl font-black text-gray-900">{drilldownModal.title}</h3>
                </div>
                <p className="text-xs sm:text-sm text-gray-500 font-medium">{drilldownModal.subtitle}</p>
              </div>
              <button 
                onClick={() => {
                  setDrilldownModal(prev => ({ ...prev, isOpen: false }));
                  setModalSearch('');
                  setModalOutcomeFilter('all');
                }} 
                className="w-9 h-9 rounded-full hover:bg-gray-200 flex items-center justify-center text-gray-500 transition-colors shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Search Bar + Booking Outcome Quick Filter */}
            <div className="p-4 bg-white border-b border-gray-100 shrink-0 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={modalSearch}
                  onChange={e => setModalSearch(e.target.value)}
                  placeholder="ค้นหาชื่อลูกค้า, เบอร์โทร, โครงการ, เลขแปลง, เซลส์, สถานะ (เช่น โอนแล้ว / ยกเลิก)..."
                  className="w-full pl-9 pr-4 py-2 bg-gray-50 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
                {modalSearch && (
                  <button onClick={() => setModalSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600">✕</button>
                )}
              </div>

              {drilldownModal.type === 'bookings' && (() => {
                const items = drilldownModal.items || [];
                const counts = {
                  all: items.length,
                  transferred: items.filter((i: any) => i.outcomeKey === 'transferred').length,
                  waiting: items.filter((i: any) => i.outcomeKey === 'waiting').length,
                  rent_contracted: items.filter((i: any) => i.outcomeKey === 'rent_contracted').length,
                  rent_pending: items.filter((i: any) => i.outcomeKey === 'rent_pending').length,
                  rent_ended: items.filter((i: any) => i.outcomeKey === 'rent_ended').length,
                  cancelled: items.filter((i: any) => i.outcomeKey === 'cancelled').length,
                };
                const pills = [
                  { key: 'all', label: `ทั้งหมด (${counts.all})`, activeCls: 'bg-slate-800 text-white border-slate-800', idleCls: 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100', show: true },
                  { key: 'transferred', label: `🟢 โอนแล้ว (${counts.transferred})`, activeCls: 'bg-emerald-600 text-white border-emerald-600', idleCls: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100', show: counts.transferred > 0 || items.some((i: any) => !i.isRental) },
                  { key: 'waiting', label: `⏳ รอโอน (${counts.waiting})`, activeCls: 'bg-amber-600 text-white border-amber-600', idleCls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100', show: counts.waiting > 0 || items.some((i: any) => !i.isRental) },
                  { key: 'rent_contracted', label: `🔑 ทำสัญญาเช่าแล้ว (${counts.rent_contracted})`, activeCls: 'bg-teal-600 text-white border-teal-600', idleCls: 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100', show: counts.rent_contracted > 0 || items.some((i: any) => i.isRental) },
                  { key: 'rent_pending', label: `📝 รอทำสัญญาเช่า (${counts.rent_pending})`, activeCls: 'bg-cyan-600 text-white border-cyan-600', idleCls: 'bg-cyan-50 text-cyan-800 border-cyan-200 hover:bg-cyan-100', show: counts.rent_pending > 0 || items.some((i: any) => i.isRental) },
                  { key: 'rent_ended', label: `📦 ย้ายออกแล้ว (${counts.rent_ended})`, activeCls: 'bg-slate-600 text-white border-slate-600', idleCls: 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100', show: counts.rent_ended > 0 },
                  { key: 'cancelled', label: `🔴 ยกเลิกแล้ว (${counts.cancelled})`, activeCls: 'bg-rose-600 text-white border-rose-600', idleCls: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100', show: true },
                ].filter(p => p.show);

                return (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {pills.map(p => (
                        <button
                          key={p.key}
                          type="button"
                          onClick={() => setModalOutcomeFilter(p.key)}
                          className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                            modalOutcomeFilter === p.key ? p.activeCls : p.idleCls
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    {metrics.cancelAccCrossYearCount > 0 && drilldownModal.title.includes('รายชื่อลูกค้าจองสะสม') && (
                      <div className="text-[11px] font-semibold text-amber-800 bg-amber-50/80 border border-amber-200/80 rounded-xl px-3 py-1.5">
                        หมายเหตุ: ตารางนี้แสดงเฉพาะลูกค้าที่ <span className="font-black">จองในปี {selectedYear}</span> เท่านั้น — ยังมีลูกค้าที่จองปีก่อนและมายกเลิกในปี {selectedYear} อีก <span className="font-black">{metrics.cancelAccCrossYearCount} ราย</span> ในช่อง &ldquo;ยอดลูกค้ายกเลิกสะสม&rdquo;
                      </div>
                    )}
                  </div>
                );
              })()}

              {drilldownModal.type === 'cancellations' && (() => {
                const items = drilldownModal.items || [];
                const sameYearCount = items.filter((i: any) => !i.isCrossYearCancel).length;
                const crossYearCount = items.filter((i: any) => i.isCrossYearCancel).length;
                const cancelPills = [
                  { key: 'all', label: `ทั้งหมด (${items.length})`, activeCls: 'bg-slate-800 text-white border-slate-800', idleCls: 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100' },
                  { key: 'same_year', label: `📅 จองและยกเลิกปีเดียวกัน (${sameYearCount})`, activeCls: 'bg-rose-600 text-white border-rose-600', idleCls: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' },
                  { key: 'cross_year', label: `🔁 ยกเลิกข้ามปี / จองปีก่อน (${crossYearCount})`, activeCls: 'bg-amber-600 text-white border-amber-600', idleCls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' },
                ];
                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {cancelPills.map(p => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => setModalOutcomeFilter(p.key)}
                        className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                          modalOutcomeFilter === p.key ? p.activeCls : p.idleCls
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                );
              })()}
            </div>

            {/* Modal Table Content */}
            <div className="p-0 overflow-auto flex-1 bg-white">
              {(() => {
                const term = modalSearch.trim().toLowerCase();
                const filtered = (drilldownModal.items || []).filter((item: any) => {
                  if (drilldownModal.type === 'bookings' && modalOutcomeFilter !== 'all' && item.outcomeKey !== modalOutcomeFilter) {
                    return false;
                  }
                  if (drilldownModal.type === 'cancellations' && modalOutcomeFilter !== 'all' && item.cancelOriginKey !== modalOutcomeFilter) {
                    return false;
                  }
                  if (!term) return true;
                  const cName = (item.customerName || item.customer_name || '').toLowerCase();
                  const phone = (item.phone || '').toLowerCase();
                  const proj = (item.projectName || item.project_name || '').toLowerCase();
                  const plot = String(item.plotName || item.plot_name || '').toLowerCase();
                  const agent = (item.agentName || item.agent_name || '').toLowerCase();
                  const statusTxt = (item.outcomeLabel || item.statusLabel || item.status || '').toLowerCase();
                  const dealTxt = (item.dealTypeLabel || '').toLowerCase();
                  const progTxt = (item.programLabel || '').toLowerCase();
                  const cancelOriginTxt = (item.cancelOriginLabel || '').toLowerCase();
                  const bookDateTxt = (item.bookDate || '').toLowerCase();
                  const dateTxt = (item.dateValue || '').toLowerCase();
                  return cName.includes(term) || phone.includes(term) || proj.includes(term) || plot.includes(term) || agent.includes(term) || statusTxt.includes(term) || dealTxt.includes(term) || progTxt.includes(term) || cancelOriginTxt.includes(term) || bookDateTxt.includes(term) || dateTxt.includes(term);
                });

                if (filtered.length === 0) {
                  return (
                    <div className="p-12 text-center text-gray-400">
                      <Users className="w-10 h-10 mx-auto mb-2 text-gray-300" />
                      <p className="font-semibold text-sm">
                        {modalSearch ? `ไม่พบข้อมูลที่ตรงกับ "${modalSearch}"` : 'ไม่มีรายการในหมวดหมู่นี้'}
                      </p>
                    </div>
                  );
                }

                if (drilldownModal.type === 'plots') {
                  const showTdColumn =
                    filtered.some((i: any) => i.landOfficePrice != null) ||
                    filtered.some((i: any) => !(i.monthlyRent > 0) && i.statusLabel !== 'บ้านว่าง');
                  const totalSalePrice = filtered.reduce((sum: number, i: any) => sum + (Number(i.price) > 0 ? Number(i.price) : 0), 0);
                  const totalLandOfficePrice = filtered.reduce((sum: number, i: any) => sum + (Number(i.landOfficePrice) > 0 ? Number(i.landOfficePrice) : 0), 0);
                  const tdEnteredCount = filtered.filter((i: any) => Number(i.landOfficePrice) > 0).length;

                  return (
                    <div>
                      {showTdColumn && (
                        <div
                          data-testid="plots-drilldown-totals-header"
                          className="px-4 py-3 bg-gradient-to-r from-slate-50 via-emerald-50/40 to-blue-50/50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div className="font-bold text-slate-600">
                            แสดง <span className="text-slate-900 font-black">{filtered.length}</span> รายการ
                            <span className="text-slate-400 font-medium ml-2">
                              (ระบุราคา ทด. แล้ว {tdEnteredCount}/{filtered.length} หลัง)
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 sm:gap-5">
                            <div className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-xl border border-emerald-200/80 shadow-2xs">
                              <span className="text-slate-500 font-semibold">ยอดรวมราคาขาย:</span>
                              <span className="font-black text-emerald-700 text-sm">
                                ฿{totalSalePrice.toLocaleString('th-TH')}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-xl border border-blue-200/80 shadow-2xs">
                              <span className="text-slate-500 font-semibold">ยอดรวมราคา ทด.:</span>
                              <span className="font-black text-blue-700 text-sm">
                                {totalLandOfficePrice > 0 ? `฿${totalLandOfficePrice.toLocaleString('th-TH')}` : '-'}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 text-slate-600 text-xs uppercase sticky top-0 z-10 border-b border-gray-200">
                          <tr>
                            <th className="px-3 py-2.5 font-bold whitespace-nowrap w-12 text-center">ลำดับ</th>
                            <th className="px-3 py-2.5 font-bold whitespace-nowrap">โครงการ / แปลง</th>
                            <th className="px-3 py-2.5 font-bold whitespace-nowrap">ลูกค้า / ผู้เช่า</th>
                            <th className="px-3 py-2.5 font-bold whitespace-nowrap">เบอร์โทร</th>
                            <th className="px-3 py-2.5 font-bold whitespace-nowrap">เซลส์ผู้ดูแล</th>
                            <th className="px-3 py-2.5 font-bold whitespace-nowrap text-right">ราคา / ค่าเช่า</th>
                            {showTdColumn && (
                              <th className="px-3 py-2.5 font-bold whitespace-nowrap text-right text-blue-700">ราคา ทด.</th>
                            )}
                            <th className="px-3 py-2.5 font-bold whitespace-nowrap">วันที่</th>
                            <th className="px-3 py-2.5 font-bold whitespace-nowrap text-center">สถานะ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {filtered.map((item: any, idx: number) => {
                            const toneCls =
                              item.statusTone === 'emerald' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' :
                              item.statusTone === 'amber' ? 'bg-amber-100 text-amber-800 border-amber-200' :
                              item.statusTone === 'teal' ? 'bg-teal-100 text-teal-800 border-teal-200' :
                              item.statusTone === 'cyan' ? 'bg-cyan-100 text-cyan-800 border-cyan-200' :
                              'bg-slate-100 text-slate-700 border-slate-200';
                            return (
                              <tr key={item.key || item.plotId || idx} className="hover:bg-slate-50/80 transition-colors">
                                <td className="px-3 py-2.5 text-gray-400 text-xs font-mono text-center">{idx + 1}</td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <div className="font-bold text-gray-900 text-xs">
                                    {item.projectName} <span className="inline-block ml-1 px-1.5 py-0.5 bg-slate-100 rounded text-slate-800">แปลง {item.plotName}</span>
                                  </div>
                                  {item.houseModel && <div className="text-[11px] text-slate-400">{item.houseModel}</div>}
                                </td>
                                <td className="px-3 py-2.5 font-bold text-gray-800 text-xs max-w-[240px] leading-snug">{item.customerName}</td>
                                <td className="px-3 py-2.5 text-gray-600 text-xs font-mono whitespace-nowrap">{item.phone}</td>
                                <td className="px-3 py-2.5 text-gray-600 text-xs whitespace-nowrap">{item.agentName}</td>
                                <td className="px-3 py-2.5 text-right whitespace-nowrap text-xs font-bold">
                                  {item.monthlyRent > 0 ? (
                                    <div>
                                      <div className="text-teal-700">฿{item.monthlyRent.toLocaleString()}/ด.</div>
                                      {item.price > 0 && <div className="text-[10px] text-slate-400">บ้าน ฿{item.price.toLocaleString()}</div>}
                                    </div>
                                  ) : item.price > 0 ? (
                                    <span className="text-slate-800">฿{item.price.toLocaleString()}</span>
                                  ) : (
                                    <span className="text-slate-400">-</span>
                                  )}
                                </td>
                                {showTdColumn && (
                                  <td className="px-3 py-2.5 text-right whitespace-nowrap text-xs font-bold">
                                    {item.landOfficePrice > 0 ? (
                                      <span className="text-blue-700">฿{item.landOfficePrice.toLocaleString('th-TH')}</span>
                                    ) : (
                                      <span className="text-slate-300 font-medium">-</span>
                                    )}
                                  </td>
                                )}
                                <td className="px-3 py-2.5 text-gray-600 text-xs whitespace-nowrap font-medium">
                                  {item.dateValue && item.dateValue !== '-' ? (
                                    <span>{item.dateLabel ? `${item.dateLabel}: ` : ''}{item.dateValue}</span>
                                  ) : '-'}
                                </td>
                                <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${toneCls}`}>
                                    {item.statusLabel}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        {showTdColumn && (
                          <tfoot
                            data-testid="plots-drilldown-totals-footer"
                            className="bg-slate-50 border-t-2 border-slate-200 sticky bottom-0 z-10 text-xs"
                          >
                            <tr>
                              <td colSpan={5} className="px-3 py-3 font-black text-slate-700 text-right">
                                รวมทั้งหมด ({filtered.length} หลัง • ระบุราคา ทด. แล้ว {tdEnteredCount} หลัง)
                              </td>
                              <td className="px-3 py-3 text-right font-black text-emerald-700 whitespace-nowrap">
                                ฿{totalSalePrice.toLocaleString('th-TH')}
                              </td>
                              <td className="px-3 py-3 text-right font-black text-blue-700 whitespace-nowrap">
                                {totalLandOfficePrice > 0 ? `฿${totalLandOfficePrice.toLocaleString('th-TH')}` : '-'}
                              </td>
                              <td colSpan={2} className="px-3 py-3" />
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  );
                }

                if (drilldownModal.type === 'bookings' || drilldownModal.type === 'cancellations') {
                  const isCancelModal = drilldownModal.type === 'cancellations';
                  return (
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-slate-600 text-xs uppercase sticky top-0 z-10 border-b border-gray-200">
                        <tr>
                          <th className="px-3 py-2.5 font-bold whitespace-nowrap w-12 text-center">ลำดับ</th>
                          <th className="px-3 py-2.5 font-bold whitespace-nowrap">วันที่จอง</th>
                          {isCancelModal && (
                            <th className="px-3 py-2.5 font-bold whitespace-nowrap text-rose-700">วันที่ยกเลิก</th>
                          )}
                          <th className="px-3 py-2.5 font-bold whitespace-nowrap">ชื่อลูกค้า</th>
                          <th className="px-3 py-2.5 font-bold whitespace-nowrap">เบอร์โทร</th>
                          <th className="px-3 py-2.5 font-bold whitespace-nowrap">โครงการ / แปลง</th>
                          <th className="px-3 py-2.5 font-bold whitespace-nowrap">เซลส์ผู้ดูแล</th>
                          <th className="px-3 py-2.5 font-bold whitespace-nowrap text-center">ประเภท</th>
                          <th className="px-3 py-2.5 font-bold whitespace-nowrap text-center">สถานะล่าสุด</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {filtered.map((item: any, idx: number) => {
                          const outcomeCls =
                            item.outcomeTone === 'emerald' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' :
                            item.outcomeTone === 'amber' ? 'bg-amber-100 text-amber-800 border-amber-200' :
                            item.outcomeTone === 'teal' ? 'bg-teal-100 text-teal-800 border-teal-200' :
                            item.outcomeTone === 'cyan' ? 'bg-cyan-100 text-cyan-800 border-cyan-200' :
                            item.outcomeTone === 'rose' ? 'bg-rose-100 text-rose-700 border-rose-200' :
                            'bg-slate-100 text-slate-700 border-slate-200';
                          return (
                            <tr
                              key={item.key || idx}
                              className={`transition-colors ${
                                isCancelModal && item.isCrossYearCancel
                                  ? 'bg-amber-50/40 hover:bg-amber-50/80'
                                  : 'hover:bg-slate-50/80'
                              }`}
                            >
                              <td className="px-3 py-2.5 text-gray-400 text-xs font-mono text-center">{idx + 1}</td>
                              <td className="px-3 py-2.5 text-gray-600 whitespace-nowrap text-xs font-medium">
                                <div className="flex flex-col gap-1">
                                  {isAdmin && (item.saleId || item.leadId) ? (
                                    <AdminBookingDateControl
                                      value={item.bookDate || ''}
                                      ariaLabel={`วันที่จองของ ${item.customerName}`}
                                      saving={savingBookingKeys.includes(item.key)}
                                      compact={isCancelModal}
                                      onSave={(newDate) => handleAdminUpdateBookingDate(item, newDate)}
                                    />
                                  ) : (
                                    <span className={!item.bookDate ? 'text-slate-400 italic' : ''}>
                                      {item.bookDate || (isCancelModal ? 'ไม่ระบุวันจอง' : item.dateValue || '-')}
                                    </span>
                                  )}
                                  {isCancelModal && item.isCrossYearCancel && (
                                    <span className="inline-flex items-center gap-1 w-fit text-[10px] font-black px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                                      🔁 {item.cancelOriginLabel}
                                    </span>
                                  )}
                                </div>
                              </td>
                              {isCancelModal && (
                                <td className="px-3 py-2.5 text-rose-700 whitespace-nowrap text-xs font-bold">
                                  {item.dateValue || '-'}
                                </td>
                              )}
                              <td className="px-3 py-2.5 font-bold text-gray-900 text-xs max-w-[240px] leading-snug">{item.customerName}</td>
                              <td className="px-3 py-2.5 text-gray-600 text-xs font-mono whitespace-nowrap">{item.phone}</td>
                              <td className="px-3 py-2.5 text-gray-700 whitespace-nowrap text-xs font-medium">
                                {item.projectName}{item.plotName && item.plotName !== '-' ? ` (แปลง ${item.plotName})` : ''}
                              </td>
                              <td className="px-3 py-2.5 text-gray-600 text-xs whitespace-nowrap font-medium">{item.agentName}</td>
                              <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                                  item.isRental ? 'bg-teal-50 text-teal-800 border-teal-200' : 'bg-slate-50 text-slate-700 border-slate-200'
                                }`}>
                                  {item.isRental ? '🔑 ' : '🏡 '}{item.dealTypeLabel || (item.isRental ? 'เช่า' : 'ซื้อบ้าน')}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${outcomeCls}`}>
                                    {item.outcomeLabel || item.statusLabel}
                                  </span>
                                  {isCancelModal && item.isCrossYearCancel ? (
                                    <span className="text-[10px] text-amber-800 font-bold">
                                      {item.cancelOriginLabel}
                                    </span>
                                  ) : item.outcomeDate ? (
                                    <span className="text-[10px] text-slate-500 font-medium">
                                      {item.outcomeDateLabel ? `${item.outcomeDateLabel}: ` : ''}{item.outcomeDate}
                                    </span>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  );
                }

                return (
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-slate-600 text-xs uppercase sticky top-0 z-10 border-b border-gray-200">
                      <tr>
                        <th className="px-3 py-2.5 font-bold whitespace-nowrap w-12 text-center">ลำดับ</th>
                        <th className="px-3 py-2.5 font-bold whitespace-nowrap">วันที่</th>
                        <th className="px-3 py-2.5 font-bold whitespace-nowrap">ชื่อลูกค้า</th>
                        <th className="px-3 py-2.5 font-bold whitespace-nowrap">เบอร์โทร</th>
                        <th className="px-3 py-2.5 font-bold whitespace-nowrap">โครงการ / แปลง</th>
                        <th className="px-3 py-2.5 font-bold whitespace-nowrap">เซลส์ผู้ดูแล</th>
                        <th className="px-3 py-2.5 font-bold whitespace-nowrap text-center">
                          {drilldownModal.type === 'leads' ? 'การเข้าชม / สถานะ' : 'แบบสอบถาม / สถานะ'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {filtered.map((item: any, idx: number) => {
                        const dateStr = item.leadDate || item.visitDate || '-';
                        const cName = item.customerName || item.customer_name || 'ลูกค้าไม่ระบุชื่อ';
                        const phone = item.phone || '-';
                        const proj = item.projectName || item.project_name || '-';
                        const plot = item.plotName || item.plot_name ? ` (แปลง ${item.plotName || item.plot_name})` : '';
                        const agent = item.agentName || item.agent_name || '-';
                        const hasVisited = Boolean(item.hasVisited || item.visitDate || item.status === 'Visit');
                        const hasSurvey = Boolean(item.hasSurvey);

                        return (
                          <tr key={item.key || item.customerId || idx} className="hover:bg-slate-50/80 transition-colors">
                            <td className="px-3 py-2.5 text-gray-400 text-xs font-mono text-center">{idx + 1}</td>
                            <td className="px-3 py-2.5 text-gray-600 whitespace-nowrap text-xs font-medium">{dateStr}</td>
                            <td className="px-3 py-2.5 font-bold text-gray-900 max-w-[280px] leading-snug">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>{cName}</span>
                                {drilldownModal.type === 'leads' && (
                                  hasVisited ? (
                                    <span className="text-[11px] font-bold text-purple-700 bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded-full inline-flex items-center gap-1 whitespace-nowrap">
                                      <CheckCircle2 className="w-3 h-3 text-purple-600" />
                                      เข้าชมแล้ว
                                    </span>
                                  ) : (
                                    <span className="text-[11px] font-medium text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded-full whitespace-nowrap">
                                      ยังไม่เข้าชม
                                    </span>
                                  )
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-gray-600 text-xs font-mono whitespace-nowrap">{phone}</td>
                            <td className="px-3 py-2.5 text-gray-700 whitespace-nowrap text-xs font-medium">
                              {proj}{plot}
                            </td>
                            <td className="px-3 py-2.5 text-gray-600 text-xs whitespace-nowrap font-medium">{agent}</td>
                            <td className="px-3 py-2.5 text-center whitespace-nowrap">
                              {drilldownModal.type === 'leads' ? (
                                <div className="inline-flex items-center gap-1">
                                  {hasSurvey && (
                                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-md">
                                      ทำแบบสอบถามแล้ว
                                    </span>
                                  )}
                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                    item.status === 'Booked' ? 'bg-blue-100 text-blue-700' :
                                    item.status === 'Transferred' ? 'bg-emerald-100 text-emerald-700' :
                                    item.status === 'Cancelled' ? 'bg-rose-100 text-rose-700' :
                                    'bg-slate-100 text-slate-700'
                                  }`}>
                                    {item.status || 'Lead'}
                                  </span>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1">
                                  {hasSurvey ? (
                                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                      ทำแบบสอบถามแล้ว
                                    </span>
                                  ) : (
                                    <span className="text-[11px] font-medium text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
                                      ยังไม่ได้ทำ
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}
            </div>
            
            {/* Modal Footer */}
            <div className="p-3.5 px-6 bg-slate-50 border-t border-gray-100 flex justify-between items-center text-xs text-gray-500 font-medium shrink-0">
              <span>แสดงทั้งหมด {drilldownModal.items?.length || 0} {drilldownModal.type === 'plots' ? 'หลัง' : 'ราย'}</span>
              <button 
                onClick={() => {
                  setDrilldownModal(prev => ({ ...prev, isOpen: false }));
                  setModalSearch('');
                  setModalOutcomeFilter('all');
                }}
                className="px-4 py-1.5 bg-white border border-gray-200 rounded-xl font-bold text-gray-700 hover:bg-gray-100 transition-colors shadow-sm"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </SalesOverlay>
      )}

    </div>
  );
}
