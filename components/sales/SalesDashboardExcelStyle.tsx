"use client";
import { customerExpectedTransferDay } from '@/lib/sales/customerBusinessDate';
import { extractAgreedPrices, extractCancelledDate, extractExpectedTransferDate } from '@/lib/sales/customerDealDetails';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchSalesWithoutLimit } from '@/lib/sales/fetchWithoutLimit';
import { Loader2, Calendar, TrendingUp, Users, BarChart, ChevronDown, ChevronUp, Search, Building2, X, CheckCircle2, UserCheck, Phone, MapPin, Eye } from 'lucide-react';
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

const getTodayDateStr = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export default function SalesDashboardExcelStyle({ project, onViewDefects, isActive = true, dataRevision = 0 }: { project?: { name?: string | null } | null; onViewDefects?: (plot: any) => void; isActive?: boolean; dataRevision?: number }) {
  const projectName = project?.name ?? null;
  const workspaceMode = useSalesWorkspaceMode();
  const canonicalData = workspaceMode === 'central';
  const [identityRevision, setIdentityRevision] = useState(0);
  const mountedRef = useRef(false);
  const activeRef = useRef(false);
  const requestRef = useRef<{ projectName: string | null; revision: number; mode: string; loadedAt: number | null; failed: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retryRevision, setRetryRevision] = useState(0);
  const [data, setData] = useState<any>({ plots: [], sales: [], fallbackSales: [], leads: [], rentalContracts: [], projects: [], houseTypes: [], evidence: [] });
  
  const [selectedDateStr, setSelectedDateStr] = useState<string>(getTodayDateStr);
  const [userSelectedDate, setUserSelectedDate] = useState(false);
  const selectedYear = selectedDateStr.split('-')[0];
  const selectedMonth = selectedDateStr.split('-')[1];

  const [cumulativeYear, setCumulativeYear] = useState<string>(selectedYear);
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string | null>(project?.name || null);
  const [customerSearch, setCustomerSearch] = useState<string>('');
  
  // Drill-down Modal State
  const [drilldownModal, setDrilldownModal] = useState<{
    isOpen: boolean;
    title: string;
    subtitle: string;
    type: 'leads' | 'visits';
    items: any[];
  }>({
    isOpen: false,
    title: '',
    subtitle: '',
    type: 'leads',
    items: []
  });
  const [modalSearch, setModalSearch] = useState('');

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
      && (wasActive || previousRequest.loadedAt === null)
      && (previousRequest.loadedAt === null || Date.now() - previousRequest.loadedAt < 30_000)) return;
    const request = { projectName, revision: dataRevision, mode: workspaceMode, loadedAt: null as number | null, failed: false };
    requestRef.current = request;
    const isCurrentRequest = () => mountedRef.current && requestRef.current === request;
    const fetchAllData = async () => {
      setLoading(true);
      setLoadError(false);
      try {
        if (workspaceMode === 'blocked') throw new Error('ระบบลูกค้ายังไม่พร้อมใช้งาน');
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
          request.loadedAt = Date.now();
          setData({ plots, sales, fallbackSales: [], leads: [], projects, houseTypes,
            evidence: report.projects.map(project => project.evidence), canonical: true });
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

          const resolvedBookedAt = s.booked_at || matchedLead?.booking_date || s.bookedAt || (!isCancelled ? s.created_at : null);
          const resolvedTransferredAt = s.transferredAt || s.transferred_at || matchedLead?.transferred_date || null;
          const resolvedLeadDate = s.leadDate || matchedLead?.actual_visit_date || matchedLead?.lead_date || matchedLead?.created_at || null;
          const resolvedCancelledAt = s.cancelledAt || s.cancelled_at || (isCancelled ? (extractCancelledDate(matchedLead?.notes, matchedLead?.lost_reason_detail) || matchedLead?.booking_date || null) : null);

          return {
            ...s,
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
          request.loadedAt = Date.now();
          setData({
            plots: pData || [],
            sales: allSalesRows,
            fallbackSales: fallbackSales,
            leads: lData || [],
            rentalContracts: rContracts || [],
            projects: projList || [],
            houseTypes: hTypeData || [],
            evidence: allEvidence
          });
        }

      } catch (err) {
        if (isCurrentRequest()) {
          request.failed = true;
          setLoadError(true);
        }
        console.error("Dashboard error:", err);
      } finally {
        if (isCurrentRequest()) setLoading(false);
      }
    };

    fetchAllData();
  }, [isActive, projectName, dataRevision, retryRevision, canonicalData, workspaceMode, identityRevision]);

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
        const bookDate = s.importedHistory?.bookedDate || s.bookedAt?.split('T')[0] || matchingLead?.booking_date?.split('T')[0] || null;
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
          sale: { ...s, stage: effectiveStage, tdPrice: resolvedTdPrice, expectedTransferDate: expectedTransfer, dealType, rentalProgram, rentalStatus, rentalStartDate, contractDate, isRental, isRentalContracted, isRentalPending: rentalClassification.isRentalPending }
        };
      });
    } else if (data.fallbackSales && data.fallbackSales.length > 0) {
      records = data.fallbackSales.map((s: any) => {
        const matchingPlot = data.plots.find((p: any) => p.id === s.plot_id);
        const matchingLead =
          (s.lead_id ? data.leads?.find((l: any) => l.id === s.lead_id) : undefined) ||
          data.leads?.find((l: any) => l.customer_name && s.customer_name && l.customer_name.trim() === s.customer_name.trim());
        const salePrice = s.sale_price ? Number(s.sale_price) : Number(matchingPlot?.selling_price || 0);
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
          sale: { ...s, dealType, rentalProgram, rentalStatus, rentalStartDate, contractDate, isRental, isRentalContracted, isRentalPending: rentalClassification.isRentalPending }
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
      allWaitingPlots,
      expectingThisMonthPlots,
      carriedOverPlots,
      unscheduledPlots,
      transferMonthPlots,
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
    <div className="bg-[#f8fafc] h-full overflow-y-auto">
      <div className="max-w-7xl mx-auto p-4 md:p-6 lg:p-8 space-y-6">
        {metrics.unknownHistory && Object.values(metrics.unknownHistory).some(count => count > 0) && (
          <div role="note" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            ข้อมูลเดิมที่ไม่ทราบ: วันจอง {metrics.unknownHistory.booking}, วันโอน {metrics.unknownHistory.transfer},
            วันยกเลิก {metrics.unknownHistory.cancellation}, ราคา {metrics.unknownHistory.price} รายการ
            — รายงานตามวันและยอดเงินรวมใช้เฉพาะค่าที่ทราบ
          </div>
        )}
        
        {/* HEADER */}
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
                  <div className="w-1.5 h-1.5 rounded-full bg-indigo-500"></div> ยอดขายรวม (โอน + จอง) ปี {selectedYear}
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
          </div>
        </div>

        {/* ROW 1: KPI SUMMARY CARDS */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-5">
          <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col gap-3.5 lg:col-span-3">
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
              <div className="flex justify-between items-center">
                <span className="font-bold text-gray-600 text-sm">ยอดลูกค้าจองสะสม</span>
                <span className="text-2xl font-black text-blue-900">{metrics.bookedAcc.length}</span>
              </div>
              <div className="mt-2 pl-3 border-l-2 border-indigo-200 ml-1.5 space-y-1.5">
                <div className="flex justify-between items-center bg-slate-50/80 px-2.5 py-1 rounded-xl">
                  <span className="font-bold text-slate-700 text-sm flex items-center gap-1.5">
                    🏡 จองซื้อบ้าน
                  </span>
                  <span className="text-lg font-black text-slate-800">{metrics.bookedAccBuy}</span>
                </div>
                <div className="flex justify-between items-center bg-teal-50/80 px-2.5 py-1 rounded-xl border border-teal-100/70">
                  <span className="font-bold text-teal-800 text-sm flex items-center gap-1.5">
                    🔑 จองเช่า (Rental)
                  </span>
                  <span className="text-lg font-black text-teal-700">{metrics.bookedAccRent}</span>
                </div>
              </div>
            </div>
            <div className="flex justify-between items-center bg-red-50 p-3 -mx-3 rounded-lg border border-red-100">
              <span className="font-bold text-red-600 text-sm">ยอดลูกค้ายกเลิกสะสม</span>
              <span className="text-2xl font-black text-red-600">{metrics.cancelAcc.length}</span>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 lg:col-span-4">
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
                  className="mt-1 flex items-center justify-between bg-indigo-50/70 hover:bg-indigo-100/70 border border-indigo-100/80 rounded-lg px-2.5 py-1 text-xs whitespace-nowrap cursor-pointer transition-colors"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้า Lead สัปดาห์นี้ (${metrics.currentWeek.label})`,
                    subtitle: `ยอด Lead สัปดาห์นี้ ${metrics.leadsWeek.length} ราย (มีเครื่องหมายระบุคนเข้าชมแล้ว)`,
                    type: 'leads',
                    items: metrics.leadsWeek || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้า Lead สัปดาห์นี้"
                >
                  <span className="text-indigo-800 font-medium flex items-center gap-1.5 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500"></span>
                    สัปดาห์นี้ <span className="text-indigo-500 text-[11px]">({metrics.currentWeek.label})</span>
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
                  className="mt-1 flex items-center justify-between bg-slate-50 hover:bg-slate-100/80 border border-slate-200/60 rounded-lg px-2.5 py-1 text-xs whitespace-nowrap cursor-pointer transition-colors"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้า Lead สัปดาห์ที่แล้ว (${metrics.currentWeek.prevLabel})`,
                    subtitle: `ยอด Lead สัปดาห์ที่แล้ว ${metrics.leadsPrevWeek.length} ราย (มีเครื่องหมายระบุคนเข้าชมแล้ว)`,
                    type: 'leads',
                    items: metrics.leadsPrevWeek || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้า Lead สัปดาห์ที่แล้ว"
                >
                  <span className="text-slate-600 font-medium flex items-center gap-1.5 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                    สัปดาห์ที่แล้ว <span className="text-slate-400 text-[11px]">({metrics.currentWeek.prevLabel})</span>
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
                  className="mt-1 flex items-center justify-between bg-purple-50/70 hover:bg-purple-100/70 border border-purple-100/80 rounded-lg px-2.5 py-1 text-xs whitespace-nowrap cursor-pointer transition-colors"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้าเข้าชม สัปดาห์นี้ (${metrics.currentWeek.label})`,
                    subtitle: `ยอดเข้าชม ${metrics.viewsWeek.length} ครั้ง (ทำแบบสอบถาม ${metrics.surveysWeek} คน)`,
                    type: 'visits',
                    items: metrics.viewsWeek || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้าเข้าชมสัปดาห์นี้"
                >
                  <span className="text-purple-900 font-medium flex items-center gap-1.5 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-purple-500"></span>
                    สัปดาห์นี้ <span className="text-purple-600 text-[11px]">({metrics.currentWeek.label})</span>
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
                  className="mt-1 flex items-center justify-between bg-slate-50 hover:bg-slate-100/80 border border-slate-200/60 rounded-lg px-2.5 py-1 text-xs whitespace-nowrap cursor-pointer transition-colors"
                  onClick={() => setDrilldownModal({
                    isOpen: true,
                    title: `รายชื่อลูกค้าเข้าชม สัปดาห์ที่แล้ว (${metrics.currentWeek.prevLabel})`,
                    subtitle: `ยอดเข้าชม ${metrics.viewsPrevWeek.length} ครั้ง (ทำแบบสอบถาม ${metrics.surveysPrevWeek} คน)`,
                    type: 'visits',
                    items: metrics.viewsPrevWeek || []
                  })}
                  title="คลิกเพื่อดูรายชื่อลูกค้าเข้าชมสัปดาห์ที่แล้ว"
                >
                  <span className="text-slate-600 font-medium flex items-center gap-1.5 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                    สัปดาห์ที่แล้ว <span className="text-slate-400 text-[11px]">({metrics.currentWeek.prevLabel})</span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-bold text-slate-700 text-sm">{metrics.viewsPrevWeek.length}</span>
                    <span className="text-[10px] text-slate-500 font-medium bg-slate-200/60 px-1 py-0.5 rounded">(แบบสอบถาม {metrics.surveysPrevWeek})</span>
                  </div>
                </div>
              </div>

              <div className="flex justify-between items-center pt-1 border-t border-gray-100">
                <span className="text-gray-600 text-sm font-medium">ยอดจอง</span>
                <span className="text-lg font-bold text-blue-600">{metrics.bookedMonth.length}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-600 text-sm font-medium">ยอดโอน</span>
                <span className="text-lg font-bold text-emerald-600">{metrics.transferMonth.length}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-600 text-sm font-medium">ยอดยกเลิก</span>
                <span className="text-lg font-bold text-red-600">{metrics.cancelMonth.length}</span>
              </div>
            </div>
          </div>

          {/* Card 3: ภาพรวมการโอน & สัญญาเดือนนี้ */}
          <div className="bg-gradient-to-br from-blue-900 to-indigo-950 p-5 rounded-2xl shadow-md text-white flex flex-col justify-between col-span-1 md:col-span-2 lg:col-span-5">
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
                <div className="space-y-2">
                  <div className="text-blue-100 text-xs font-black flex items-center justify-between pb-1.5 border-b border-white/15">
                    <span className="flex items-center gap-1.5">
                      🏡 ฝั่งขายบ้าน (กรรมสิทธิ์)
                    </span>
                    <span className="text-[11px] font-bold text-blue-200 bg-blue-800/60 px-2 py-0.5 rounded-md">
                      รวม {metrics.salePipelineCount} หลัง
                    </span>
                  </div>

                  {/* Sub-division: ซ้าย [โอนแล้ว] vs ขวา [รอโอน] */}
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    {/* ซ้ายในซ้าย: โอนแล้ว */}
                    <div>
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
                    <div>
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
                <div className="space-y-2 border-t md:border-t-0 md:border-l border-white/15 md:pl-4 pt-3 md:pt-0">
                  <div className="text-teal-200 text-xs font-black flex items-center justify-between pb-1.5 border-b border-white/15">
                    <span className="flex items-center gap-1.5">
                      🔑 ฝั่งบ้านเช่า (Ailin Rental)
                    </span>
                    <span className="text-[11px] font-bold text-teal-200 bg-teal-800/60 px-2 py-0.5 rounded-md">
                      รวม {metrics.rentPipelineCount} หลัง
                    </span>
                  </div>

                  {/* Sub-division: ซ้าย [ทำสัญญาเช่าแล้ว] vs ขวา [จองเช่า] */}
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    {/* ซ้ายในขวา: ทำสัญญาเช่าแล้ว */}
                    <div>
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
                    <div>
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

          {/* Card 4: บ้านทั้งหมด */}
          <div 
            className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between cursor-pointer hover:bg-slate-50 transition-colors relative group col-span-1 md:col-span-2 lg:col-span-12"
            onClick={() => setShowTotalBreakdown(true)}
          >
            <div className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity">
              <div className="bg-white text-gray-400 p-1.5 rounded-lg shadow-sm border border-gray-100"><BarChart size={16} /></div>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-gray-100 gap-4 lg:gap-0">
              <div className="px-3">
                <div className="text-gray-500 text-xs font-bold uppercase tracking-wider mb-1 group-hover:text-gray-700 transition-colors truncate">บ้านทั้งหมด (ปี {selectedYear})</div>
                <div className="text-xl font-black text-gray-800 truncate">{fmtM(metrics.sumYearTotalVal)}</div>
                <div className="flex flex-wrap justify-between gap-1 mt-1 text-xs text-gray-500 font-medium">
                  <span className="whitespace-nowrap">{metrics.sumYearTotalCnt} หลัง</span>
                  <span className="whitespace-nowrap">เฉลี่ย {fmtM(metrics.sumYearTotalVal / (metrics.sumYearTotalCnt || 1))}/หลัง</span>
                </div>
              </div>

              <div className="px-3 pt-3 lg:pt-0">
                <div className="text-gray-500 text-xs font-bold uppercase tracking-wider mb-1 truncate">ยอดโอนสะสม (ปี {selectedYear})</div>
                <div className="text-xl font-black text-emerald-600 truncate">{fmtM(metrics.sumYearTransVal)}</div>
                <div className="flex flex-wrap justify-between gap-1 mt-1 text-xs text-gray-500 font-medium">
                  <span className="whitespace-nowrap">{metrics.sumYearTransCnt} หลัง</span>
                  <span className="text-rose-500 whitespace-nowrap">ท.ด. {fmtM(metrics.sumYearTransAppraisal)}</span>
                </div>
              </div>

              <div className="px-3 pt-3 lg:pt-0">
                <div className="text-gray-500 text-xs font-bold uppercase tracking-wider mb-1 truncate">ยอดรอโอน (ปี {selectedYear})</div>
                <div className="text-xl font-black text-blue-600 truncate">{fmtM(metrics.sumYearWaitVal)}</div>
                <div className="flex flex-wrap justify-between gap-1 mt-1 text-xs text-gray-500 font-medium">
                  <span className="whitespace-nowrap">{metrics.sumYearWaitCnt} หลัง</span>
                  <span className="text-rose-500 whitespace-nowrap">ท.ด. {fmtM(metrics.sumYearWaitAppraisal)}</span>
                </div>
              </div>

              <div className="px-3 pt-3 lg:pt-0">
                <div className="text-gray-500 text-xs font-bold uppercase tracking-wider mb-1 truncate">ยอดเช่า (ปี {selectedYear})</div>
                <div className="text-xl font-black text-teal-600 truncate">{fmtM(metrics.sumRentedVal || 0)}</div>
                <div className="flex flex-wrap justify-between gap-1 mt-1 text-xs text-gray-500 font-medium">
                  <span className="whitespace-nowrap">{metrics.sumRentedCnt || 0} หลัง</span>
                  <span className="whitespace-nowrap">เฉลี่ย {fmtM((metrics.sumRentedVal || 0) / (metrics.sumRentedCnt || 1))}/หลัง</span>
                </div>
              </div>

              <div className="px-3 pt-3 lg:pt-0">
                <div className="text-gray-500 text-xs font-bold uppercase tracking-wider mb-1 truncate">ยอดคงเหลือ (ว่าง)</div>
                <div className="text-xl font-black text-gray-800 truncate">{fmtM(metrics.sumAvailVal)}</div>
                <div className="flex flex-wrap justify-between gap-1 mt-1 text-xs text-gray-500 font-medium">
                  <span className="whitespace-nowrap">{metrics.sumAvailCnt} หลัง</span>
                  <span className="whitespace-nowrap">เฉลี่ย {fmtM(metrics.sumAvailVal / (metrics.sumAvailCnt || 1))}/หลัง</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ROW 2: CHARTS */}
        <div className="grid grid-cols-1 gap-6 mt-6">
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

        {/* ROW 3: DETAILED TABLES */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 mt-6">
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

        {/* SALES AGENT PERFORMANCE TABLE (Monthly & Annual Lead -> Visit -> Survey -> Booking -> Transfer) */}
        {!canonicalData && metrics.agentPerformanceList && metrics.agentPerformanceList.length > 0 && (
          <div className="mt-8 pt-6 border-t border-gray-200">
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
        )}

        {/* CUMULATIVE CHARTS */}
        <div className="mt-8 pt-6 border-t border-gray-200">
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

        {/* WAITING FOR TRANSFER DETAILS */}
        <div className="mt-8 pt-6 border-t-2 border-gray-200">
          <WaitingForTransferDetails 
            plots={[
              ...metrics.transferMonthPlots,
              ...metrics.expectingThisMonthPlots
            ].filter((plot: any, index: number, self: any[]) => self.findIndex((p: any) => p.id === plot.id) === index)}
            carriedOverPlots={metrics.carriedOverPlots.filter((plot: any, index: number, self: any[]) => self.findIndex((p: any) => p.id === plot.id) === index)}
            unscheduledPlots={metrics.unscheduledPlots.filter((plot: any, index: number, self: any[]) => self.findIndex((p: any) => p.id === plot.id) === index)}
            validRecords={metrics.rawValidRecords}
            onViewDefects={onViewDefects}
          />
        </div>

        {/* DETAILED TABLE LIST */}
        <div className="mt-8 pt-6 border-t-2 border-gray-200">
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

      </div>

      {showTotalBreakdown && (
        <SalesOverlay className="fixed inset-0 z-[500] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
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

      {/* DRILL-DOWN MODAL FOR LEADS & VISITS */}
      {drilldownModal.isOpen && (
        <SalesOverlay className="fixed inset-0 z-[500] bg-black/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150 border border-slate-200">
            {/* Modal Header */}
            <div className="p-5 sm:p-6 border-b border-gray-100 flex items-start justify-between gap-4 bg-slate-50/70 shrink-0">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    drilldownModal.type === 'leads' ? 'bg-indigo-100 text-indigo-700' : 'bg-purple-100 text-purple-700'
                  }`}>
                    {drilldownModal.type === 'leads' ? 'ยอด Lead ลูกค้า' : 'ยอดลูกค้าเข้าชม'}
                  </span>
                  <h3 className="text-lg sm:text-xl font-black text-gray-900">{drilldownModal.title}</h3>
                </div>
                <p className="text-xs sm:text-sm text-gray-500 font-medium">{drilldownModal.subtitle}</p>
              </div>
              <button 
                onClick={() => {
                  setDrilldownModal(prev => ({ ...prev, isOpen: false }));
                  setModalSearch('');
                }} 
                className="w-9 h-9 rounded-full hover:bg-gray-200 flex items-center justify-center text-gray-500 transition-colors shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Search Bar */}
            <div className="p-4 bg-white border-b border-gray-100 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={modalSearch}
                  onChange={e => setModalSearch(e.target.value)}
                  placeholder="ค้นหาชื่อลูกค้า, เบอร์โทร, โครงการ, เซลส์..."
                  className="w-full pl-9 pr-4 py-2 bg-gray-50 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
                {modalSearch && (
                  <button onClick={() => setModalSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600">✕</button>
                )}
              </div>
            </div>

            {/* Modal Table Content */}
            <div className="p-0 overflow-y-auto flex-1 bg-white">
              {(() => {
                const term = modalSearch.trim().toLowerCase();
                const filtered = (drilldownModal.items || []).filter((item: any) => {
                  if (!term) return true;
                  const cName = (item.customerName || item.customer_name || '').toLowerCase();
                  const phone = (item.phone || '').toLowerCase();
                  const proj = (item.projectName || item.project_name || '').toLowerCase();
                  const plot = (item.plotName || item.plot_name || '').toLowerCase();
                  const agent = (item.agentName || item.agent_name || '').toLowerCase();
                  return cName.includes(term) || phone.includes(term) || proj.includes(term) || plot.includes(term) || agent.includes(term);
                });

                if (filtered.length === 0) {
                  return (
                    <div className="p-12 text-center text-gray-400">
                      <Users className="w-10 h-10 mx-auto mb-2 text-gray-300" />
                      <p className="font-semibold text-sm">
                        {modalSearch ? `ไม่พบรายชื่อลูกค้าที่ตรงกับ "${modalSearch}"` : 'ไม่มีรายชื่อลูกค้าในรายการนี้'}
                      </p>
                    </div>
                  );
                }

                return (
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-slate-600 text-xs uppercase sticky top-0 z-10 border-b border-gray-200">
                      <tr>
                        <th className="p-3 font-bold">ลำดับ</th>
                        <th className="p-3 font-bold">วันที่</th>
                        <th className="p-3 font-bold">ชื่อลูกค้า</th>
                        <th className="p-3 font-bold">เบอร์โทร</th>
                        <th className="p-3 font-bold">โครงการ / แปลง</th>
                        <th className="p-3 font-bold">เซลส์ผู้ดูแล</th>
                        <th className="p-3 font-bold text-center">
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
                            <td className="p-3 text-gray-400 text-xs font-mono">{idx + 1}</td>
                            <td className="p-3 text-gray-600 whitespace-nowrap text-xs font-medium">{dateStr}</td>
                            <td className="p-3 font-bold text-gray-900 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span>{cName}</span>
                                {drilldownModal.type === 'leads' && (
                                  hasVisited ? (
                                    <span className="text-[11px] font-bold text-purple-700 bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded-full inline-flex items-center gap-1">
                                      <CheckCircle2 className="w-3 h-3 text-purple-600" />
                                      เข้าชมแล้ว
                                    </span>
                                  ) : (
                                    <span className="text-[11px] font-medium text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded-full">
                                      ยังไม่เข้าชม
                                    </span>
                                  )
                                )}
                              </div>
                            </td>
                            <td className="p-3 text-gray-600 text-xs font-mono whitespace-nowrap">{phone}</td>
                            <td className="p-3 text-gray-700 whitespace-nowrap text-xs font-medium">
                              {proj}{plot}
                            </td>
                            <td className="p-3 text-gray-600 text-xs whitespace-nowrap font-medium">{agent}</td>
                            <td className="p-3 text-center whitespace-nowrap">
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
              <span>แสดงทั้งหมด {drilldownModal.items?.length || 0} ราย</span>
              <button 
                onClick={() => {
                  setDrilldownModal(prev => ({ ...prev, isOpen: false }));
                  setModalSearch('');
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
