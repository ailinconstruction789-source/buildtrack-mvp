'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import {
  FileSpreadsheet, Search, Filter, Calendar, Building2, Download,
  CheckCircle2, XCircle, Clock, AlertTriangle, ArrowLeft, Home,
  RefreshCw, Check, X, Eye, ExternalLink, Tag, ChevronDown, CheckSquare,
  Square, ShieldCheck, Printer
} from 'lucide-react';
import SalesOverlay from './SalesOverlay';
import { fetchSalesWithoutLimit } from '@/lib/sales/fetchWithoutLimit';
import { extractExpectedTransferDate } from '@/lib/sales/customerDealDetails';
import { customerExpectedTransferDay, customerBusinessDay } from '@/lib/sales/customerBusinessDate';
import {
  getTransferMatrixMemoryCache,
  patchTransferMatrixCachedPlot,
  readTransferMatrixDeviceCache,
  writeTransferMatrixCache,
  type TransferMatrixCachePayload,
} from '@/lib/sales/transferMatrixCache';

export interface TransferTrackingMatrixSavedState {
  selectedProject: string;
  searchTerm: string;
  statusFilter: 'all' | 'waiting' | 'transferred' | 'rental';
  fromMonth: number;
  fromYear: number;
  toMonth: number;
  toYear: number;
  filterAllMonths: boolean;
}

interface TransferTrackingMatrixViewProps {
  onBack?: () => void;
  onViewPlot?: (plot: any) => void;
  initialProjectName?: string;
  projects?: any[];
  savedState?: TransferTrackingMatrixSavedState | null;
  onSaveState?: (state: TransferTrackingMatrixSavedState) => void;
  cacheUserScope?: string;
}

export default function TransferTrackingMatrixView({
  onBack,
  onViewPlot,
  initialProjectName,
  projects: propProjects,
  savedState,
  onSaveState,
  cacheUserScope = 'default',
}: TransferTrackingMatrixViewProps) {
  const initialProj = savedState?.selectedProject || initialProjectName || 'all';
  const initialMemCache = useMemo(
    () => getTransferMatrixMemoryCache(cacheUserScope, initialProj),
    // Only evaluate once on initial mount for instant zero-flash hydration
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [loading, setLoading] = useState<boolean>(() => !initialMemCache);
  const [isRevalidating, setIsRevalidating] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() => initialMemCache?.updatedAt ?? null);
  const fetchEpochRef = useRef<number>(0);

  const [projects, setProjects] = useState<any[]>(propProjects || []);
  const [selectedProject, setSelectedProject] = useState<string>(initialProj);
  const [searchTerm, setSearchTerm] = useState(savedState?.searchTerm || '');
  const [statusFilter, setStatusFilter] = useState<'all' | 'waiting' | 'transferred' | 'rental'>(savedState?.statusFilter || 'all');

  // Date Range: Month to Month (defaults to current Thailand month/year)
  const { currentYear, currentMonth } = useMemo(() => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(new Date());
    const year = Number(parts.find(p => p.type === 'year')?.value) || new Date().getFullYear();
    const month = Number(parts.find(p => p.type === 'month')?.value) || (new Date().getMonth() + 1);
    return { currentYear: year, currentMonth: month };
  }, []);

  const [fromMonth, setFromMonth] = useState<number>(savedState?.fromMonth ?? currentMonth);
  const [fromYear, setFromYear] = useState<number>(savedState?.fromYear ?? currentYear);
  const [toMonth, setToMonth] = useState<number>(savedState?.toMonth ?? currentMonth);
  const [toYear, setToYear] = useState<number>(savedState?.toYear ?? currentYear);
  const [filterAllMonths, setFilterAllMonths] = useState<boolean>(savedState?.filterAllMonths ?? false);

  // Raw data collections (hydrated synchronously from memory cache if present!)
  const [plots, setPlots] = useState<any[]>(() => initialMemCache?.data.plots ?? []);
  const [sales, setSales] = useState<any[]>(() => initialMemCache?.data.sales ?? []);
  const [leads, setLeads] = useState<any[]>(() => initialMemCache?.data.leads ?? []);
  const [taskAssignments, setTaskAssignments] = useState<any[]>(() => initialMemCache?.data.taskAssignments ?? []);
  const [taskTemplates, setTaskTemplates] = useState<any[]>(() => initialMemCache?.data.taskTemplates ?? []);
  const [defects, setDefects] = useState<any[]>(() => initialMemCache?.data.defects ?? []);
  const [promotions, setPromotions] = useState<any[]>(() => initialMemCache?.data.promotions ?? []);
  const [plotOverallProgress, setPlotOverallProgress] = useState<any[]>(() => initialMemCache?.data.plotOverallProgress ?? []);
  const [rentalContracts, setRentalContracts] = useState<any[]>(() => initialMemCache?.data.rentalContracts ?? []);

  // Preview Image Lightbox
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [updatingPlotId, setUpdatingPlotId] = useState<string | null>(null);

  // Month Names in Thai
  const THAI_MONTHS = [
    { value: 1, name: 'มกราคม' },
    { value: 2, name: 'กุมภาพันธ์' },
    { value: 3, name: 'มีนาคม' },
    { value: 4, name: 'เมษายน' },
    { value: 5, name: 'พฤษภาคม' },
    { value: 6, name: 'มิถุนายน' },
    { value: 7, name: 'กรกฎาคม' },
    { value: 8, name: 'สิงหาคม' },
    { value: 9, name: 'กันยายน' },
    { value: 10, name: 'ตุลาคม' },
    { value: 11, name: 'พฤศจิกายน' },
    { value: 12, name: 'ธันวาคม' },
  ];

  // Available Years
  const YEARS = Array.from(new Set([2025, 2026, 2027, 2028, currentYear, currentYear + 1])).sort((a, b) => a - b);

  // Fetch initial project list
  useEffect(() => {
    const fetchProjects = async () => {
      try {
        const { data } = await supabase.from('projects').select('name, is_closed').order('name');
        let list: { name: string; is_closed?: boolean }[] = [];
        if (data && data.length > 0) {
          list = [...data];
        }

        // Also ensure all project names present in plots are included
        const { data: plotProjects } = await supabase.from('plots').select('project_name');
        if (plotProjects) {
          const existingNames = new Set(list.map(p => p.name));
          plotProjects.forEach((pl: any) => {
            if (pl.project_name && !existingNames.has(pl.project_name)) {
              existingNames.add(pl.project_name);
              list.push({ name: pl.project_name, is_closed: false });
            }
          });
        }

        list.sort((a, b) => a.name.localeCompare(b.name, 'th'));
        if (list.length > 0) {
          setProjects(list);
        }
      } catch (err) {
        console.error('Error fetching projects:', err);
      }
    };
    fetchProjects();
  }, []);

  // Helper: Extract expected transfer date from notes (e.g. "คาดโอน 17 ต.ค. 69" or "[วันคาดว่าจะโอน: 2026-10-17]")
  const extractExpectedDate = (text?: string | null): string | null => {
    if (!text) return null;
    const parsedCrm = extractExpectedTransferDate(text);
    if (parsedCrm) return parsedCrm;

    const isoMatch = text.match(/(?:\[วันคาดว่าจะโอน:\s*([0-9]{4}-[0-9]{2}-[0-9]{2})\]|(?:วัน)?คาด(?:ว่าจะ|การณ์)?โอน[:\s]*(\d{4})-(\d{2})-(\d{2}))/);
    if (isoMatch) {
      return isoMatch[1] || `${isoMatch[2]}-${isoMatch[3]}-${isoMatch[4]}`;
    }

    const months: Record<string, string> = {
      'ม.ค.': '01', 'ก.พ.': '02', 'มี.ค.': '03', 'เม.ย.': '04', 'พ.ค.': '05', 'มิ.ย.': '06',
      'ก.ค.': '07', 'ส.ค.': '08', 'ก.ย.': '09', 'ต.ค.': '10', 'พ.ย.': '11', 'ธ.ค.': '12'
    };
    const match = text.match(/(?:คาดโอน|โอน|นัดโอน)\s*([0-9]{1,2})\s*([^\s]+)\s*([0-9]{2,4})/);
    if (match) {
      const day = String(match[1]).padStart(2, '0');
      const mName = match[2];
      let mNum = months[mName];
      if (!mNum) {
        const foundKey = Object.keys(months).find(k => mName.includes(k.replace('.', '')));
        if (foundKey) mNum = months[foundKey];
      }
      let year = Number(match[3]);
      if (year < 100) year += 2500;
      if (year > 2500) year -= 543;
      if (mNum) return `${year}-${mNum}-${day}`;
    }
    return null;
  };

  // Helper: detect cancelled purchase sale rows (case-insensitive + crm_stage + cancelled_at)
  const isCancelledSale = (s: any): boolean => {
    if (!s) return false;
    const contractStatus = String(s.contract_status || '').trim().toLowerCase();
    const crmStage = String(s.crm_stage || s.stage || '').trim().toLowerCase();
    return (
      contractStatus === 'cancelled' ||
      contractStatus === 'canceled' ||
      crmStage === 'cancelled' ||
      crmStage === 'canceled' ||
      Boolean(s.cancelled_at)
    );
  };

  // Helper: detect cancelled / lost / moved-out leads
  const isCancelledOrEndedLead = (l: any): boolean => {
    if (!l) return false;
    const st = String(l.status || '').trim().toLowerCase();
    const rentalSt = String(l.rental_status || '').trim().toLowerCase();
    const crmSt = String(l.crm_status || '').trim().toLowerCase();
    return (
      ['cancelled', 'canceled', 'lost', 'rejected', 'movedout', 'terminated', 'ended'].includes(st) ||
      ['cancelled', 'canceled', 'movedout', 'terminated', 'ended'].includes(rentalSt) ||
      crmSt.includes('ยกเลิก') ||
      crmSt.includes('ย้ายออก') ||
      crmSt.includes('สิ้นสุดสัญญา')
    );
  };

  // Helper: detect active committed (booked/contracted/transferred/rented) leads
  const isCommittedActiveLead = (l: any): boolean => {
    if (!l || isCancelledOrEndedLead(l)) return false;
    const st = String(l.status || '').trim().toLowerCase();
    const rentalSt = String(l.rental_status || '').trim().toLowerCase();
    return (
      Boolean(l.booking_date || l.transferred_date || l.active_rental_contract_id) ||
      ['reserved', 'booked', 'contracted', 'downpayment', 'documentprep', 'loanprocessing', 'approved', 'transferpending', 'transfer_pending', 'transferred', 'handover', 'rented'].includes(st) ||
      ['pendingcontract', 'pending_contract', 'active', 'renewed'].includes(rentalSt)
    );
  };

  // Helper: Extract customer name from highlight_note
  const extractCustomerName = (note?: string | null): string | null => {
    if (!note) return null;
    const mCust = note.match(/ลูกค้า:\s*([^(]+)/);
    if (mCust) return mCust[1].trim();
    const mRent = note.match(/(?:เช่า|จองเช่า):[^(]*\(([^)]+)\)/);
    if (mRent) return mRent[1].trim();
    return null;
  };

  const applyMatrixPayload = (data: TransferMatrixCachePayload) => {
    setTaskTemplates(data.taskTemplates);
    setSales(data.sales);
    setLeads(data.leads);
    setPlots(data.plots);
    setTaskAssignments(data.taskAssignments);
    setDefects(data.defects);
    setPromotions(data.promotions);
    setPlotOverallProgress(data.plotOverallProgress);
    setRentalContracts(data.rentalContracts);
  };

  // Comprehensive Data Fetching (Stale-While-Revalidate with Memory + IndexedDB per-device cache)
  const fetchAllMatrixData = async (options?: { background?: boolean }) => {
    const reqEpoch = ++fetchEpochRef.current;
    const isBackground = Boolean(options?.background);
    if (isBackground) {
      setIsRevalidating(true);
    } else {
      setLoading(true);
    }
    try {
      // 1. Fetch Projects to filter closed ones
      const { data: projData } = await supabase.from('projects').select('name, is_closed');
      const closedProjects = new Set((projData || []).filter(p => p.is_closed).map(p => p.name));

      // 2. Fetch Task Templates
      const { data: tTemplates } = await supabase
        .from('task_templates')
        .select('id, task_name');
      const loadedTemplates = tTemplates || [];

      // 3. Fetch Plots
      let plotQuery = supabase
        .from('plots')
        .select('*, house_types(type_name, is_infrastructure)');
      
      if (selectedProject && selectedProject !== 'all') {
        plotQuery = plotQuery.eq('project_name', selectedProject);
      }

      const { data: pData } = await plotQuery;

      // 4. Fetch Sales without PostgREST 1000-row cutoff
      let allSales: any[] = [];
      try {
        allSales = await fetchSalesWithoutLimit('sales', { select: '*, plots(*)', orderBy: 'created_at', ascending: false });
      } catch (err) {
        console.warn('Fallback sales query:', err);
        const { data: sData } = await supabase.from('sales').select('*');
        allSales = sData || [];
      }

      // 5. Fetch Leads without PostgREST 1000-row cutoff
      let allLeads: any[] = [];
      try {
        if (selectedProject && selectedProject !== 'all') {
          allLeads = await fetchSalesWithoutLimit('leads', { filterCol: 'project_name', filterVal: selectedProject, select: '*', orderBy: 'created_at', ascending: false });
        } else {
          allLeads = await fetchSalesWithoutLimit('leads', { select: '*', orderBy: 'created_at', ascending: false });
        }
      } catch (err) {
        console.warn('Fallback leads query:', err);
        const { data: lData } = await supabase.from('leads').select('*');
        allLeads = lData || [];
      }

      // 🎯 QUALIFIED PLOTS: Transfer Tracking Matrix
      // Include plots that:
      // - Belong to active projects (not is_closed)
      // - Are not infrastructure
      // - Have an active customer booking/sale (waiting or transferred), OR are an active rental, OR have transfer target date
      const qualifiedPlots = (pData || []).filter(p => {
        // Exclude closed projects
        if (closedProjects.has(p.project_name)) return false;

        // Exclude infrastructure
        if (p.house_types?.is_infrastructure || p.house_types?.type_name === 'สาธารณูปโภค') return false;

        // 1. Rental check (บ้านเช่า)
        const isRental = Boolean(
          p.current_tenant_name ||
          p.rental_program ||
          p.sale_status === 'Rented' ||
          (p.highlight_note && /เช่า:|จองเช่า:/i.test(p.highlight_note))
        );

        // 2. Active Customer booking / sale / transferred (บ้านรอโอนขาย หรือ โอนแล้ว)
        const matchedPlotSales = allSales.filter(sl => {
          const saleProj = sl.project_name || sl.plots?.project_name;
          if (saleProj && saleProj !== p.project_name) return false;
          return sl.plot_id === p.id || (saleProj === p.project_name && String(sl.plot_id) === String(p.plot_name));
        });
        const plotSales = matchedPlotSales.filter(sl => !isCancelledSale(sl));
        const hasOnlyCancelledSales = matchedPlotSales.length > 0 && plotSales.length === 0;

        const custFromPlotNote = extractCustomerName(p.highlight_note);
        const matchedPlotLeads = allLeads.filter(l => {
          if (l.project_name && l.project_name !== p.project_name) return false;
          if (l.interested_plot_id === p.id) return true;
          if (l.interested_plot_name && String(l.interested_plot_name) === String(p.plot_name)) return true;
          if (String(l.interested_plot_id) === `${p.project_name}-${p.plot_name}`) return true;
          if (custFromPlotNote && l.customer_name && l.customer_name.trim() === custFromPlotNote.trim()) return true;
          return false;
        });
        const activePlotLeads = matchedPlotLeads.filter(l => isCommittedActiveLead(l));
        const hasOnlyCancelledLeads = matchedPlotLeads.some(l => isCancelledOrEndedLead(l)) && activePlotLeads.length === 0;

        // If every linked sale/lead on this plot is cancelled and there is no active sale/lead/rental,
        // do NOT admit the plot based on stale plot flags (has_customer / highlight_note / sale_status).
        const isTransferredPlotStatus = (p.sale_status || '').toLowerCase() === 'transferred';
        if (
          !isRental &&
          !isTransferredPlotStatus &&
          plotSales.length === 0 &&
          activePlotLeads.length === 0 &&
          (hasOnlyCancelledSales || hasOnlyCancelledLeads)
        ) {
          return false;
        }

        const hasCustomer = Boolean(p.has_customer);
        const isReservedOrTransferred = ['booked', 'contracted', 'reserved', 'transfer_pending', 'transferred'].includes((p.sale_status || '').toLowerCase());
        const hasSalesRecord = plotSales.length > 0;
        const hasHighlightActivity = Boolean(p.highlight_note && /(ลูกค้า:|จอง:|โอน|เช่า:)/i.test(p.highlight_note));
        const hasTargetDate = Boolean(extractExpectedDate(p.highlight_note) || plotSales.some(sl => sl.expected_transfer_date || sl.transferred_at));

        return isRental || hasCustomer || isReservedOrTransferred || hasSalesRecord || hasHighlightActivity || hasTargetDate;
      });

      const plotIds = qualifiedPlots.map(p => p.id);
      if (plotIds.length === 0) {
        if (reqEpoch !== fetchEpochRef.current) return;
        const emptyPayload: TransferMatrixCachePayload = {
          plots: [],
          sales: allSales,
          leads: allLeads,
          taskAssignments: [],
          taskTemplates: loadedTemplates,
          defects: [],
          promotions: [],
          plotOverallProgress: [],
          rentalContracts: [],
        };
        applyMatrixPayload(emptyPayload);
        const saved = await writeTransferMatrixCache(cacheUserScope, selectedProject, emptyPayload);
        if (reqEpoch === fetchEpochRef.current) {
          setLastSyncedAt(saved.updatedAt);
          setLoading(false);
          setIsRevalidating(false);
        }
        return;
      }

      // Chunk helper for batch queries
      const chunkArray = (arr: any[], size: number) => 
        Array.from({ length: Math.ceil(arr.length / size) }, (v, i) => arr.slice(i * size, i * size + size));
      const chunks = chunkArray(plotIds, 100);

      // 6. Fetch Task Assignments
      let allAssignments: any[] = [];
      for (const chunk of chunks) {
        const { data: aData } = await supabase
          .from('plot_task_assignments')
          .select('plot_id, task_template_id, current_progress, actual_start_date, actual_end_date')
          .in('plot_id', chunk);
        if (aData) allAssignments = [...allAssignments, ...aData];
      }

      // 7. Fetch Defects
      let allDefects: any[] = [];
      for (const chunk of chunks) {
        const { data: dData } = await supabase
          .from('defects')
          .select('id, plot_id, status, progress, defect_stage, inspection_round')
          .in('plot_id', chunk);
        if (dData) allDefects = [...allDefects, ...dData];
      }

      // 8. Fetch Promotions (for termite / ของแถม)
      let allPromos: any[] = [];
      for (const chunk of chunks) {
        const { data: prData } = await supabase
          .from('plot_promotions')
          .select('id, plot_id, category, item_name, status, delivery_date, remarks')
          .in('plot_id', chunk);
        if (prData) allPromos = [...allPromos, ...prData];
      }

      // 9. Fetch Overall Progress directly from vw_plot_progress (construction standard)
      let allOverall: any[] = [];
      for (const chunk of chunks) {
        // Try vw_plot_progress first (source of truth for construction progress)
        const { data: oData, error: oErr } = await supabase
          .from('vw_plot_progress')
          .select('plot_id, overall_progress')
          .in('plot_id', chunk);
        if (oData && !oErr) {
          allOverall = [...allOverall, ...oData];
        } else {
          // Fallback to vw_plot_overall_status if vw_plot_progress fails
          const { data: fallbackData } = await supabase
            .from('vw_plot_overall_status')
            .select('plot_id, actual_avg')
            .in('plot_id', chunk);
          if (fallbackData) allOverall = [...allOverall, ...fallbackData];
        }
      }

      // 10. Fetch Rental Contracts (for lease_start_date and contract status)
      let allRentalContracts: any[] = [];
      try {
        for (const chunk of chunks) {
          const { data: rcData } = await supabase
            .from('rental_contracts')
            .select('id, plot_id, plot_name, project_name, tenant_name, status, lease_start_date, lease_end_date, created_at')
            .in('plot_id', chunk);
          if (rcData) allRentalContracts = [...allRentalContracts, ...rcData];
        }
      } catch (rcErr) {
        console.warn('Could not fetch rental_contracts:', rcErr);
      }

      if (reqEpoch !== fetchEpochRef.current) return;

      const freshPayload: TransferMatrixCachePayload = {
        plots: qualifiedPlots,
        sales: allSales,
        leads: allLeads,
        taskAssignments: allAssignments,
        taskTemplates: loadedTemplates,
        defects: allDefects,
        promotions: allPromos,
        plotOverallProgress: allOverall,
        rentalContracts: allRentalContracts,
      };
      applyMatrixPayload(freshPayload);
      const saved = await writeTransferMatrixCache(cacheUserScope, selectedProject, freshPayload);
      if (reqEpoch === fetchEpochRef.current) {
        setLastSyncedAt(saved.updatedAt);
      }
    } catch (err) {
      console.error('Error fetching matrix data:', err);
    } finally {
      if (reqEpoch === fetchEpochRef.current) {
        setLoading(false);
        setIsRevalidating(false);
      }
    }
  };

  useEffect(() => {
    let cancelled = false;
    const hydrateAndRevalidate = async () => {
      // 1. Check Memory + IndexedDB device cache first for instant display
      const cached = await readTransferMatrixDeviceCache(cacheUserScope, selectedProject);
      if (cancelled) return;
      if (cached) {
        applyMatrixPayload(cached.data);
        setLastSyncedAt(cached.updatedAt);
        setLoading(false);
        // 2. Background refresh from Supabase to always pick up latest updates automatically
        void fetchAllMatrixData({ background: true });
      } else {
        void fetchAllMatrixData({ background: false });
      }
    };
    void hydrateAndRevalidate();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProject, cacheUserScope]);

  // Helper: check rental
  const isRentalPlot = (plot: any) => Boolean(
    plot.current_tenant_name ||
    plot.rental_program ||
    plot.sale_status === 'Rented' ||
    (plot.highlight_note && /เช่า:/i.test(plot.highlight_note))
  );

  // Helper: format Date DD/MM/YYYY
  const formatDateDMY = (dateStr?: string | null) => {
    if (!dateStr || dateStr === 'ยังไม่ระบุ') return '-';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      return `${day}/${month}/${year}`;
    } catch {
      return dateStr;
    }
  };

  // 🖱️ One-Click Toggle Handlers (Everyone can click to toggle)
  const handleToggleSandwashCoating = async (plotId: string, currentVal: boolean) => {
    try {
      setUpdatingPlotId(plotId);
      const targetPlot = plots.find(p => p.id === plotId);
      if (!targetPlot) return;
      const nextVal = !currentVal;
      const oldNotes = targetPlot.handover_notes || '';
      const cleanNotes = oldNotes.replace(/\[sandwash_coating:(done|pending)\]/g, '').trim();
      const newNotes = cleanNotes 
        ? `${cleanNotes} [sandwash_coating:${nextVal ? 'done' : 'pending'}]` 
        : `[sandwash_coating:${nextVal ? 'done' : 'pending'}]`;

      setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: newNotes } : p));
      const { error } = await supabase.from('plots').update({ handover_notes: newNotes }).eq('id', plotId);
      if (error) {
        console.error('Error updating sandwash coating:', error);
        setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: oldNotes } : p));
      }
    } catch (err) {
      console.error('Toggle error:', err);
    } finally {
      setUpdatingPlotId(null);
    }
  };

  const handleToggleConstructionFinished = async (plotId: string, currentVal: boolean) => {
    try {
      setUpdatingPlotId(plotId);
      const targetPlot = plots.find(p => p.id === plotId);
      if (!targetPlot) return;
      const nextVal = !currentVal;
      const oldNotes = targetPlot.handover_notes || '';
      const cleanNotes = oldNotes.replace(/\[construction_finished:(done|pending)\]/g, '').trim();
      const newNotes = cleanNotes 
        ? `${cleanNotes} [construction_finished:${nextVal ? 'done' : 'pending'}]` 
        : `[construction_finished:${nextVal ? 'done' : 'pending'}]`;

      setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: newNotes } : p));
      const { error } = await supabase.from('plots').update({ handover_notes: newNotes }).eq('id', plotId);
      if (error) {
        console.error('Error updating construction finished:', error);
        setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: oldNotes } : p));
      } else {
        patchTransferMatrixCachedPlot(cacheUserScope, selectedProject, plotId, { handover_notes: newNotes });
      }
    } catch (err) {
      console.error('Toggle error:', err);
    } finally {
      setUpdatingPlotId(null);
    }
  };

  const handleToggleCloseConstruction = async (plotId: string, currentVal: boolean) => {
    try {
      setUpdatingPlotId(plotId);
      const targetPlot = plots.find(p => p.id === plotId);
      if (!targetPlot) return;
      const nextVal = !currentVal;
      const oldNotes = targetPlot.handover_notes || '';
      const cleanNotes = oldNotes.replace(/\[close_construction:(done|pending)\]/g, '').trim();
      const newNotes = cleanNotes 
        ? `${cleanNotes} [close_construction:${nextVal ? 'done' : 'pending'}]` 
        : `[close_construction:${nextVal ? 'done' : 'pending'}]`;

      setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: newNotes } : p));
      const { error } = await supabase.from('plots').update({ handover_notes: newNotes }).eq('id', plotId);
      if (error) {
        console.error('Error updating close construction:', error);
        setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: oldNotes } : p));
      } else {
        patchTransferMatrixCachedPlot(cacheUserScope, selectedProject, plotId, { handover_notes: newNotes });
      }
    } catch (err) {
      console.error('Toggle error:', err);
    } finally {
      setUpdatingPlotId(null);
    }
  };

  const handleToggleCloseSales = async (plotId: string, currentVal: boolean) => {
    try {
      setUpdatingPlotId(plotId);
      const targetPlot = plots.find(p => p.id === plotId);
      if (!targetPlot) return;
      const nextVal = !currentVal;
      const oldNotes = targetPlot.handover_notes || '';
      const cleanNotes = oldNotes.replace(/\[close_sales:(done|pending)\]/g, '').trim();
      const newNotes = cleanNotes 
        ? `${cleanNotes} [close_sales:${nextVal ? 'done' : 'pending'}]` 
        : `[close_sales:${nextVal ? 'done' : 'pending'}]`;

      setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: newNotes } : p));
      const { error } = await supabase.from('plots').update({ handover_notes: newNotes }).eq('id', plotId);
      if (error) {
        console.error('Error updating close sales:', error);
        setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: oldNotes } : p));
      } else {
        patchTransferMatrixCachedPlot(cacheUserScope, selectedProject, plotId, { handover_notes: newNotes });
      }
    } catch (err) {
      console.error('Toggle error:', err);
    } finally {
      setUpdatingPlotId(null);
    }
  };

  const handleToggleQCPass = async (plotId: string, currentVal: boolean) => {
    try {
      setUpdatingPlotId(plotId);
      const targetPlot = plots.find(p => p.id === plotId);
      if (!targetPlot) return;
      const nextVal = !currentVal;
      const oldNotes = targetPlot.handover_notes || '';
      const cleanNotes = oldNotes.replace(/\[qc_pass:(done|pending)\]/g, '').trim();
      const newNotes = nextVal 
        ? (cleanNotes ? `${cleanNotes} [qc_pass:done]` : `[qc_pass:done]`)
        : cleanNotes;

      setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: newNotes } : p));
      const { error } = await supabase.from('plots').update({ handover_notes: newNotes }).eq('id', plotId);
      if (error) {
        console.error('Error updating QC pass:', error);
        setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: oldNotes } : p));
      } else {
        patchTransferMatrixCachedPlot(cacheUserScope, selectedProject, plotId, { handover_notes: newNotes });
      }
    } catch (err) {
      console.error('Toggle error:', err);
    } finally {
      setUpdatingPlotId(null);
    }
  };

  const handleToggleChecklistTag = async (plotId: string, tagKey: string, currentVal: boolean) => {
    try {
      setUpdatingPlotId(plotId);
      const targetPlot = plots.find(p => p.id === plotId);
      if (!targetPlot) return;
      const nextVal = !currentVal;
      const oldNotes = targetPlot.handover_notes || '';
      const regex = new RegExp(`\\[${tagKey}:(done|pending)\\]`, 'g');
      const cleanNotes = oldNotes.replace(regex, '').trim();
      const newNotes = cleanNotes 
        ? `${cleanNotes} [${tagKey}:${nextVal ? 'done' : 'pending'}]` 
        : `[${tagKey}:${nextVal ? 'done' : 'pending'}]`;

      setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: newNotes } : p));
      const { error } = await supabase.from('plots').update({ handover_notes: newNotes }).eq('id', plotId);
      if (error) {
        console.error(`Error updating ${tagKey}:`, error);
        setPlots(prev => prev.map(p => p.id === plotId ? { ...p, handover_notes: oldNotes } : p));
      } else {
        patchTransferMatrixCachedPlot(cacheUserScope, selectedProject, plotId, { handover_notes: newNotes });
      }
    } catch (err) {
      console.error('Toggle error:', err);
    } finally {
      setUpdatingPlotId(null);
    }
  };

  // Process & Assemble Rows
  const rows = useMemo(() => {
    // Map overall progress from vw_plot_progress
    const overallMap = new Map<string, number>();
    plotOverallProgress.forEach(s => {
      const val = Number(s.overall_progress ?? s.actual_avg ?? 0);
      overallMap.set(String(s.plot_id), Math.round(val));
    });

    // Map template IDs to task names
    const templateMap = new Map<string, string>();
    taskTemplates.forEach(t => templateMap.set(String(t.id), t.task_name));

    // Progress lookup by plotId and task keyword
    const plotTaskProg = new Map<string, Record<string, number>>();
    taskAssignments.forEach(a => {
      const tName = templateMap.get(String(a.task_template_id));
      if (tName) {
        if (!plotTaskProg.has(a.plot_id)) plotTaskProg.set(a.plot_id, {});
        plotTaskProg.get(a.plot_id)![tName] = a.current_progress || 0;
      }
    });

    // Helper to get progress by task name keyword
    const getTaskProgress = (plotId: string, keyword: string): number => {
      const tasks = plotTaskProg.get(plotId);
      if (!tasks) return 0;
      let maxProg = 0;
      for (const [name, prog] of Object.entries(tasks)) {
        if (name.includes(keyword) && prog > maxProg) {
          maxProg = prog;
        }
      }
      return maxProg;
    };

    const getTaskDone = (plotId: string, keyword: string): boolean => {
      return getTaskProgress(plotId, keyword) >= 100;
    };

    return plots.map(plot => {
      const plotIdVariants = new Set([
        String(plot.id),
        `${plot.project_name}-${plot.plot_name}`,
      ].filter(Boolean));

      // Match sale: MUST strictly match both plot AND project_name
      const matchedSales = sales.filter(s => {
        const saleProj = s.project_name || s.plots?.project_name;
        // Strict guard: if sale specifies a project, it MUST match plot's project
        if (saleProj && saleProj !== plot.project_name) return false;

        // Exact plot ID match
        if (s.plot_id === plot.id || s.plots?.id === plot.id) return true;

        // If projects match, check plot name/composite ID
        if (saleProj === plot.project_name) {
          if (String(s.plot_id) === String(plot.plot_name)) return true;
          if (String(s.plot_name) === String(plot.plot_name)) return true;
          if (String(s.plots?.plot_name) === String(plot.plot_name)) return true;
          if (String(s.plot_id) === `${plot.project_name}-${plot.plot_name}`) return true;
        }

        return false;
      });
      const activeSales = matchedSales.filter(s => !isCancelledSale(s));
      const sale = activeSales[0] || null;
      const hasOnlyCancelledSales = matchedSales.length > 0 && activeSales.length === 0;

      // Match lead: MUST strictly match project_name and exclude cancelled/ended leads
      const custFromPlot = extractCustomerName(plot.highlight_note);
      const activeLeads = leads.filter(l => !isCancelledOrEndedLead(l));
      const matchedAllLeads = leads.filter(l => {
        // Strict guard: lead's project must match plot's project
        if (l.project_name && l.project_name !== plot.project_name) return false;

        if (l.interested_plot_id === plot.id) return true;
        if (l.interested_plot_name && String(l.interested_plot_name) === String(plot.plot_name)) return true;
        if (String(l.interested_plot_id) === `${plot.project_name}-${plot.plot_name}`) return true;
        if (custFromPlot && l.customer_name && (l.customer_name.trim() === custFromPlot.trim())) return true;
        return false;
      });
      const matchedActiveLeads = matchedAllLeads.filter(l => isCommittedActiveLead(l));
      const linkedRawLead = sale?.lead_id
        ? leads.find(l => l.id === sale.lead_id && (!l.project_name || l.project_name === plot.project_name))
        : null;
      const isSaleTransferredOrHandover = (s: any): boolean => Boolean(
        s && (
          ['transferred', 'handover'].includes(String(s.contract_status || '').trim().toLowerCase()) ||
          ['transferred', 'handover'].includes(String(s.stage || '').trim().toLowerCase()) ||
          ['transferred', 'handover'].includes(String(s.crm_stage || '').trim().toLowerCase()) ||
          Boolean(s.transferred_at || s.transfer_date || s.crm_transfer_date || s.crm_handover_at || s.crm_handover_date)
        )
      );
      const isSaleLinkedLeadCancelled = Boolean(
        linkedRawLead &&
        isCancelledOrEndedLead(linkedRawLead) &&
        !isSaleTransferredOrHandover(sale)
      );
      const preferredMatchedLead =
        matchedActiveLeads.find(l =>
          ['transferred', 'handover'].includes(String(l.status || '').trim().toLowerCase()) ||
          Boolean(l.transferred_date || l.transferred_at)
        ) || matchedActiveLeads[0] || null;
      const lead = sale?.lead_id
        ? activeLeads.find(l => l.id === sale.lead_id && (!l.project_name || l.project_name === plot.project_name)) || preferredMatchedLead
        : preferredMatchedLead;
      const hasOnlyCancelledLeads = matchedAllLeads.some(l => isCancelledOrEndedLead(l)) && matchedActiveLeads.length === 0;

      // Rental contract resolution (บ้านเช่า)
      const matchedAllRentalContracts = rentalContracts.filter(rc => {
        if (rc.project_name && rc.project_name !== plot.project_name) return false;
        return String(rc.plot_id) === String(plot.id) || (rc.plot_name && String(rc.plot_name) === String(plot.plot_name));
      });
      const activeRentalContracts = matchedAllRentalContracts.filter(
        rc => !['cancelled', 'canceled', 'movedout', 'ended', 'terminated'].includes(String(rc.status || '').trim().toLowerCase())
      );
      const rentalContract = activeRentalContracts
        .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())[0];
      const hasOnlyEndedRentalContracts = matchedAllRentalContracts.length > 0 && activeRentalContracts.length === 0;

      const isRental = isRentalPlot(plot) || Boolean(rentalContract);

      // Customer name resolution
      const customerName = rentalContract?.tenant_name || lead?.customer_name || plot.current_tenant_name || extractCustomerName(plot.highlight_note) || '-';

      // Promotions (Termite treatment check)
      const plotPromos = promotions.filter(p => String(p.plot_id) === String(plot.id));
      const termitePromo = plotPromos.find(p => 
        (p.item_name && p.item_name.includes('ปลวก')) || 
        (p.category && p.category.includes('ปลวก'))
      );
      const hasTermiteDone = termitePromo ? (termitePromo.status === 'installed' || termitePromo.status === 'delivered') : false;
      const termiteDate = termitePromo?.delivery_date ? formatDateDMY(termitePromo.delivery_date) : '-';

      // Transfer & Completion Dates
      const expectedTransferDate = 
        customerExpectedTransferDay(sale || {}) ||
        sale?.expected_transfer_date || 
        sale?.expectedTransferDate ||
        customerBusinessDay(lead?.expected_transfer_date) ||
        customerBusinessDay(lead?.expectedTransferDate) ||
        extractExpectedTransferDate(lead?.notes) ||
        extractExpectedTransferDate(sale?.notes) ||
        extractExpectedTransferDate(plot.highlight_note) ||
        extractExpectedDate(lead?.notes) ||
        extractExpectedDate(sale?.notes) || 
        extractExpectedDate(plot.highlight_note) || 
        null;

      const isPlotTransferred = (plot.sale_status || '').toLowerCase() === 'transferred';
      const isSaleTransferred = isSaleTransferredOrHandover(sale);
      const isLeadTransferred = Boolean(
        lead && (
          ['transferred', 'handover'].includes(String(lead.status || '').trim().toLowerCase()) ||
          /โอนกรรมสิทธิ์แล้ว|โอนแล้ว|ส่งมอบบ้านแล้ว|รับมอบบ้าน/.test(String(lead.crm_status || '')) ||
          Boolean(lead.transferred_date || lead.transferred_at)
        )
      );
      const isNoteTransferred = Boolean(!hasOnlyCancelledSales && !hasOnlyCancelledLeads && plot.highlight_note && /โอนแล้ว/i.test(plot.highlight_note));

      const isTransferred = isRental ? false : (isPlotTransferred || isSaleTransferred || isLeadTransferred || isNoteTransferred);
      const isCancelled = Boolean(
        !isTransferred &&
        !rentalContract &&
        (
          isSaleLinkedLeadCancelled ||
          (!sale && !lead && (hasOnlyCancelledSales || hasOnlyCancelledLeads || hasOnlyEndedRentalContracts))
        )
      );

      const isRentalContracted = !isRental ? false : (
        Boolean(rentalContract && ['active', 'renewed', 'convertedtobuy'].includes((rentalContract.status || 'active').toLowerCase())) ||
        (plot.sale_status || '').toLowerCase() === 'rented' ||
        Boolean(lead?.active_rental_contract_id) ||
        ['active', 'rented', 'contracted'].includes((lead?.rental_status || '').toLowerCase()) ||
        Boolean(plot.lease_start_date && plot.current_tenant_name) ||
        Boolean(plot.highlight_note && /เช่า:/i.test(plot.highlight_note) && !/จองเช่า:/i.test(plot.highlight_note))
      );

      // วันเริ่มสัญญาเช่าสำหรับแปลงเช่า (lease_start_date)
      const rentalLeaseStartDate = isRental
        ? (
            customerBusinessDay(rentalContract?.lease_start_date) ||
            customerBusinessDay(plot.lease_start_date) ||
            customerBusinessDay(lead?.rental_start_date) ||
            expectedTransferDate ||
            null
          )
        : null;

      const actualTransferDate = 
        customerBusinessDay(sale?.transferred_at) || 
        customerBusinessDay(sale?.transfer_date) || 
        customerBusinessDay(sale?.crm_transfer_date) || 
        customerBusinessDay(lead?.transferred_date) || 
        customerBusinessDay(lead?.transferred_at) || 
        (isPlotTransferred && plot.paused_for_sale_at ? customerBusinessDay(plot.paused_for_sale_at) : null) || 
        (isPlotTransferred && plot.handover_completed_at ? customerBusinessDay(plot.handover_completed_at) : null) ||
        (isPlotTransferred && plot.registration_date ? customerBusinessDay(plot.registration_date) : null) ||
        (isPlotTransferred && expectedTransferDate ? expectedTransferDate : null);

      const parseYM = (dateStr?: string | null) => {
        if (!dateStr) return null;
        try {
          const d = new Date(dateStr);
          if (!isNaN(d.getTime())) {
            return { year: d.getFullYear(), month: d.getMonth() + 1 };
          }
        } catch {}
        return null;
      };

      const expectedYM = parseYM(expectedTransferDate);
      const actualYM = parseYM(actualTransferDate);
      const rentalYM = parseYM(rentalLeaseStartDate);
      const otherYM = parseYM(plot.handover_completed_at || plot.inspection_round1_date);

      // Date used for Month-to-Month filtering
      const targetDateStr = isRental
        ? rentalLeaseStartDate
        : (actualTransferDate || expectedTransferDate || plot.handover_completed_at || plot.inspection_round1_date);
      const targetYM = parseYM(targetDateStr);
      const targetYear = targetYM?.year || null;
      const targetMonth = targetYM?.month || null;

      // Construction progress (% ก่อสร้าง จริงจากระบบงานก่อสร้าง vw_plot_progress)
      const progress = overallMap.get(String(plot.id)) ?? (plot.progress ?? 0);

      // Defects for this plot
      const plotDefects = defects.filter(d => String(d.plot_id) === String(plot.id));
      const hasUnresolvedDefects = plotDefects.some(d => (d.progress || 0) < 100 && d.status !== 'resolved');

      // QC Pass: ขั้นตอนตรวจบ้านเมื่อเสร็จก่อนเตรียมส่งมอบให้ฝ่ายขาย/ลูกค้า
      // ปัจจุบันยังไม่มีกระบวนการเช็คนี้ในระบบ จึงตั้งต้นเป็น "-" ไว้ทั้งหมดก่อน และเปิดให้คลิกเปลี่ยนสถานะได้โดยตรง
      const manualQCPassTag = Boolean(plot.handover_notes && plot.handover_notes.includes('[qc_pass:done]'));
      const qcPass = manualQCPassTag;
      const qcStatus: 'passed' | 'pending' = qcPass ? 'passed' : 'pending';

      // การก่อสร้างสิ้นสุด (Auto เมื่อครบ 100% หรือทำเครื่องหมายเสร็จสิ้น + One-click override)
      const manualFinishedTag = Boolean(plot.handover_notes && plot.handover_notes.includes('[construction_finished:done]'));
      const manualPendingTag = Boolean(plot.handover_notes && plot.handover_notes.includes('[construction_finished:pending]'));
      const autoFinished = progress >= 100 || Boolean(plot.is_completed);
      const isConstructionFinished = manualFinishedTag ? true : (manualPendingTag ? false : autoFinished);

      // คาดว่าแล้วเสร็จ: ดึงจากวันที่ในแผนงาน (วันสิ้นสุดของงวดงานก่อสร้างล่าสุดจาก plot_task_assignments)
      const plotAssigns = taskAssignments.filter(a => String(a.plot_id) === String(plot.id));
      const endDates = plotAssigns.map(a => a.actual_end_date).filter(Boolean).sort();
      const latestPlanEndDate = endDates.length > 0 ? endDates[endDates.length - 1] : null;
      const expectedFinishDate = formatDateDMY(latestPlanEndDate);

      // 🛠️ Field Work Checklist Calculations (Real task progress + One-click toggle override):
      // 1. สุขภัณฑ์
      const sanManualDone = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_sanitary:done]'));
      const sanManualPending = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_sanitary:pending]'));
      const sanDone = sanManualDone ? true : (sanManualPending ? false : getTaskDone(plot.id, 'สุขภัณฑ์'));

      // 2. ปั๊มน้ำ / ถังเก็บน้ำ
      const pumpManualDone = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_pump:done]'));
      const pumpManualPending = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_pump:pending]'));
      const pumpAutoDone = getTaskDone(plot.id, 'ปั้มน้ำ') || getTaskDone(plot.id, 'ปั๊มน้ำ') || getTaskDone(plot.id, 'ถังเก็บน้ำ');
      const pumpDone = pumpManualDone ? true : (pumpManualPending ? false : pumpAutoDone);

      // 3. ดินดำ: ให้นับถ้ามีความคืบหน้าในงานปูหญ้า (>0%) หรือมีงานปรับพื้นที่/ดินดำ
      const soilManualDone = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_soil:done]'));
      const soilManualPending = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_soil:pending]'));
      const grassProg = getTaskProgress(plot.id, 'หญ้า');
      const soilAutoDone = grassProg > 0 || getTaskDone(plot.id, 'ปรับพื้นที่') || getTaskDone(plot.id, 'ดินดำ');
      const soilDone = soilManualDone ? true : (soilManualPending ? false : soilAutoDone);

      // 4. หญ้า: เมื่องานปูหญ้าเสร็จสมบูรณ์ 100%
      const grassManualDone = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_grass:done]'));
      const grassManualPending = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_grass:pending]'));
      const grassDone = grassManualDone ? true : (grassManualPending ? false : grassProg >= 100);

      // 5. รั้ว
      const fenceManualDone = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_fence:done]'));
      const fenceManualPending = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_fence:pending]'));
      const fenceDone = fenceManualDone ? true : (fenceManualPending ? false : getTaskDone(plot.id, 'รั้ว'));

      // 6. ทรายล้าง
      const sandwashManualDone = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_sandwash:done]'));
      const sandwashManualPending = Boolean(plot.handover_notes && plot.handover_notes.includes('[task_sandwash:pending]'));
      const sandwashAutoDone = getTaskDone(plot.id, 'ทรายล้าง');
      const sandwashDone = sandwashManualDone ? true : (sandwashManualPending ? false : sandwashAutoDone);

      // 7. เคลือบทรายล้าง: ตรวจจาก tag ใน handover_notes หรือคลิกสลับสถานะ
      const hasCoatingDoneTag = Boolean(plot.handover_notes && plot.handover_notes.includes('[sandwash_coating:done]'));
      const hasCoatingPendingTag = Boolean(plot.handover_notes && plot.handover_notes.includes('[sandwash_coating:pending]'));
      const sandwashCoatingDone = hasCoatingDoneTag ? true : (hasCoatingPendingTag ? false : (sandwashDone && progress >= 95));

      // Inspection Statuses
      const round1Status = plot.inspection_round1_status || 'pending';
      const round2Status = plot.inspection_round2_status || 'pending';

      // 8. ปิดจบ ก่อสร้าง:
      // เสร็จงานทุกอย่าง (ความคืบหน้า 100%) + เก็บงานตรวจรับมอบบ้านผ่านทุกรอบ (ไม่มี Defect ค้าง) + มีการกดมอบบ้าน
      const effectiveHandoverAt = plot.handover_completed_at || sale?.crm_handover_at || sale?.crm_handover_date || null;
      const isHandoverDelivered = Boolean(
        plot.handover_status === 'completed' ||
        effectiveHandoverAt ||
        String(sale?.crm_stage || '').trim().toLowerCase() === 'handover' ||
        String(lead?.status || '').trim().toLowerCase() === 'handover'
      );
      const manualCloseConstruction = Boolean(plot.handover_notes && plot.handover_notes.includes('[close_construction:done]'));
      const manualPendingConstruction = Boolean(plot.handover_notes && plot.handover_notes.includes('[close_construction:pending]'));
      const autoCloseConstruction = Boolean((plot.is_completed || progress >= 100) && !hasUnresolvedDefects && isHandoverDelivered);
      const closeConstruction = manualCloseConstruction ? true : (manualPendingConstruction ? false : autoCloseConstruction);

      // 9. ปิดจบ ฝ่ายขาย:
      // โอนกรรมสิทธิ์แล้ว + รับมอบบ้านแล้ว + มีการรับเฟอร์นิเจอร์ครบ (หรือไม่มีเฟอร์นิเจอร์ให้ผ่านเงื่อนไข)
      const tasks = plotTaskProg.get(plot.id) || {};
      const plotFurnitureTasks = Object.keys(tasks).filter(k => k.includes('เฟอร์นิเจอร์'));
      const hasFurnitureTask = plotFurnitureTasks.length > 0;
      const furnitureTaskDone = hasFurnitureTask ? plotFurnitureTasks.every(k => (tasks[k] || 0) >= 100) : false;

      const furniturePromos = plotPromos.filter(p => 
        (p.item_name && p.item_name.includes('เฟอร์')) || 
        (p.category && p.category.includes('เฟอร์'))
      );
      const hasFurniturePromo = furniturePromos.length > 0;
      const furniturePromoDone = hasFurniturePromo ? furniturePromos.every(p => ['installed', 'delivered', 'completed'].includes(p.status)) : false;

      const hasFurniture = hasFurnitureTask || hasFurniturePromo;
      const furnitureDone = hasFurniture ? (hasFurnitureTask ? furnitureTaskDone : true) && (hasFurniturePromo ? furniturePromoDone : true) : true;
      const furnitureNote = !hasFurniture ? 'ไม่มีเฟอร์นิเจอร์' : (furnitureDone ? 'รับเฟอร์นิเจอร์ครบแล้ว' : 'รอส่งมอบเฟอร์นิเจอร์');

      const manualCloseSales = Boolean(plot.handover_notes && plot.handover_notes.includes('[close_sales:done]'));
      const manualPendingSales = Boolean(plot.handover_notes && plot.handover_notes.includes('[close_sales:pending]'));
      const autoCloseSales = Boolean((isRental ? isRentalContracted : isTransferred) && isHandoverDelivered && furnitureDone);
      const closeSales = manualCloseSales ? true : (manualPendingSales ? false : autoCloseSales);

      return {
        id: plot.id,
        rawPlot: plot,
        plotName: plot.plot_name || plot.id,
        projectName: plot.project_name || '-',
        houseModel: plot.house_types?.type_name || plot.house_model || '-',
        imageUrl: plot.overview_image_url || null,
        isRental,
        isRentalContracted,
        isCancelled,
        hasCustomer: Boolean(plot.has_customer || sale || lead || rentalContract || customerName !== '-'),
        customerName,
        
        // Month Filter matching info
        expectedYear: expectedYM?.year || null,
        expectedMonth: expectedYM?.month || null,
        actualYear: actualYM?.year || null,
        actualMonth: actualYM?.month || null,
        rentalYear: rentalYM?.year || null,
        rentalMonth: rentalYM?.month || null,
        otherYear: otherYM?.year || null,
        otherMonth: otherYM?.month || null,
        targetYear,
        targetMonth,
        hasTransferDate: Boolean(targetDateStr),

        // Core Statuses
        qcPass,
        qcStatus,
        progress,
        isConstructionFinished,
        expectedFinishDate,
        inspectionDate: formatDateDMY(plot.inspection_round1_date),
        handoverDate: formatDateDMY(
          isRental
            ? (plot.handover_completed_at || (isRentalContracted ? rentalLeaseStartDate : null))
            : effectiveHandoverAt
        ),
        isTransferred,
        transferDate: isRental
          ? (isRentalContracted
              ? (rentalLeaseStartDate ? `ทำสัญญาแล้ว (${formatDateDMY(rentalLeaseStartDate)})` : 'ทำสัญญาแล้ว')
              : (rentalLeaseStartDate ? `คาดเริ่มเช่า: ${formatDateDMY(rentalLeaseStartDate)}` : '-'))
          : (isTransferred 
              ? (actualTransferDate 
                  ? `โอนแล้ว (${formatDateDMY(actualTransferDate)})` 
                  : (expectedTransferDate ? `โอนแล้ว (${formatDateDMY(expectedTransferDate)})` : 'โอนแล้ว'))
              : (expectedTransferDate ? `คาด: ${formatDateDMY(expectedTransferDate)}` : '-')),

        // Site Checklist (Green/Red)
        sanDone,
        pumpDone,
        soilDone,
        grassDone,
        fenceDone,
        sandwashDone,
        sandwashCoatingDone,
        round1Status,
        round2Status,
        closeConstruction,
        closeSales,
        furnitureNote,
        hasTermiteDone,
        termiteDate,

        // Admin & Utilities
        permitStatus: plot.permit_status || 'NotStarted',
        permitDate: formatDateDMY(plot.permit_date),
        regStatus: plot.registration_status || 'NotStarted',
        regDate: formatDateDMY(plot.registration_date),
        elecStatus: plot.electric_meter_status || 'NotStarted',
        elecDate: formatDateDMY(plot.electric_meter_installed_date || plot.electric_meter_date),
        waterStatus: plot.water_meter_status || 'NotStarted',
        waterDate: formatDateDMY(plot.water_meter_installed_date || plot.water_meter_date),
      };
    });
  }, [plots, sales, leads, rentalContracts, taskAssignments, taskTemplates, defects, promotions, plotOverallProgress]);

  // 1. Scoped Rows: Filter Rows based on Project, Search, and Month Range
  const scopedRows = useMemo(() => {
    return rows.filter(row => {
      // 0. Exclude cancelled deals / ended rentals without a new active customer
      if (row.isCancelled) return false;

      // 1. Project Filter
      if (selectedProject !== 'all' && row.projectName !== selectedProject) return false;

      // 2. Search Term
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const matchName = row.plotName.toLowerCase().includes(q);
        const matchProj = row.projectName.toLowerCase().includes(q);
        const matchCust = row.customerName.toLowerCase().includes(q);
        if (!matchName && !matchProj && !matchCust) return false;
      }

      const expVal = row.expectedYear && row.expectedMonth ? row.expectedYear * 12 + row.expectedMonth : null;
      const actVal = row.actualYear && row.actualMonth ? row.actualYear * 12 + row.actualMonth : null;
      const rentalVal = row.rentalYear && row.rentalMonth ? row.rentalYear * 12 + row.rentalMonth : null;

      // ตัดแปลงที่ไม่ได้ระบุวันเป้าหมายออกทั้งหมด
      // ยึดวันคาดโอน (Expected Transfer Date) เป็นเกณฑ์หลักสำหรับบ้านขาย (ทั้งแปลงรอโอน และแปลงที่โอนแล้วตามเป้าหมาย)
      // และยึดวันเริ่ม/คาดเริ่มสัญญาเช่า สำหรับบ้านเช่า
      if (row.isRental) {
        if (rentalVal === null) return false;
      } else {
        if (expVal === null) return false;
      }

      // 3. Date Range: Month to Month
      if (!filterAllMonths) {
        const fromVal = fromYear * 12 + fromMonth;
        const toVal = toYear * 12 + toMonth;

        if (row.isRental) {
          return rentalVal !== null && rentalVal >= fromVal && rentalVal <= toVal;
        }

        // ฝั่งขาย: ยึดวันคาดโอน (Expected Transfer Date) ในเดือนที่เลือกเป็นหลัก
        // เพื่อติดตามว่าบ้านที่มีแผนคาดโอนในเดือนนี้ มีความเคลื่อนไหวอย่างไร (โอนสำเร็จแล้ว หรือ กำลังรอโอน)
        return expVal !== null && expVal >= fromVal && expVal <= toVal;
      }

      return true;
    });
  }, [rows, selectedProject, searchTerm, filterAllMonths, fromMonth, fromYear, toMonth, toYear]);

  // Tab counts
  const tabCounts = useMemo(() => {
    return {
      all: scopedRows.length,
      waiting: scopedRows.filter(r => !r.isTransferred && !r.isRental).length,
      transferred: scopedRows.filter(r => r.isTransferred && !r.isRental).length,
      rental: scopedRows.filter(r => r.isRental).length
    };
  }, [scopedRows]);

  // 2. Filter Rows by Status Tab and Sort
  const filteredRows = useMemo(() => {
    return scopedRows.filter(row => {
      if (statusFilter === 'rental' && !row.isRental) return false;
      if (statusFilter === 'transferred' && (!row.isTransferred || row.isRental)) return false;
      if (statusFilter === 'waiting' && (row.isTransferred || row.isRental)) return false;
      return true;
    }).sort((a, b) => {
      // Natural Sort by Project then Plot Name
      const pDiff = a.projectName.localeCompare(b.projectName, 'th', { numeric: true, sensitivity: 'base' });
      if (pDiff !== 0) return pDiff;
      return a.plotName.localeCompare(b.plotName, 'th', { numeric: true, sensitivity: 'base' });
    });
  }, [scopedRows, statusFilter]);

  // Export to CSV matching Excel
  const exportToCSV = () => {
    const headers = [
      'ลำดับ',
      'แปลง', 'โครงการ', 'แบบบ้าน', 'QC pass', '% ก่อสร้าง', 'ก่อสร้างสิ้นสุด', 'มีลูกค้า', 'ลูกค้า',
      'วันนัดตรวจ', 'วันที่รับมอบ', 'โอน / สัญญา', 'วันที่โอน / สัญญา',
      'สุขภัณฑ์', 'ปั๊มน้ำ', 'ดินดำ', 'หญ้า', 'รั้ว', 'ทรายล้าง', 'เคลือบทรายล้าง',
      'ตรวจ 1', 'ตรวจ 2', 'ปิดจบก่อสร้าง', 'ปิดจบฝ่ายขาย', 'ปลวก', 'วันที่ฉีดน้ำยาปลวก',
      'ใบอนุญาตก่อสร้าง', 'วันที่ขออนุญาต', 'ทะเบียนบ้าน', 'วันที่ทะเบียนบ้าน',
      'มิเตอร์ไฟฟ้า', 'วันที่มิเตอร์ไฟ', 'มิเตอร์ประปา', 'วันที่มิเตอร์น้ำ'
    ];

    const csvRows = [headers.join(',')];

    filteredRows.forEach((r, idx) => {
      const rowData = [
        idx + 1,
        `"${r.plotName}"`,
        `"${r.projectName}"`,
        `"${r.houseModel}"`,
        r.qcPass ? 'Pass' : 'Pending',
        `"${r.progress}%"`,
        r.isConstructionFinished ? 'Yes' : 'No',
        r.hasCustomer ? 'Yes' : 'No',
        `"${r.customerName}"`,
        `"${r.inspectionDate}"`,
        `"${r.handoverDate}"`,
        r.isRental ? (r.isRentalContracted ? 'ทำสัญญาแล้ว' : 'รอทำสัญญา') : (r.isTransferred ? 'โอนแล้ว' : 'รอโอน'),
        `"${r.transferDate}"`,
        r.sanDone ? 'Done' : 'Pending',
        r.pumpDone ? 'Done' : 'Pending',
        r.soilDone ? 'Done' : 'Pending',
        r.grassDone ? 'Done' : 'Pending',
        r.fenceDone ? 'Done' : 'Pending',
        r.sandwashDone ? 'Done' : 'Pending',
        r.sandwashCoatingDone ? 'Done' : 'Pending',
        `"${r.round1Status}"`,
        `"${r.round2Status}"`,
        r.closeConstruction ? 'Done' : 'Pending',
        r.closeSales ? 'Done' : 'Pending',
        r.hasTermiteDone ? 'Done' : 'Pending',
        `"${r.termiteDate}"`,
        `"${r.permitStatus}"`,
        `"${r.permitDate}"`,
        `"${r.regStatus}"`,
        `"${r.regDate}"`,
        `"${r.elecStatus}"`,
        `"${r.elecDate}"`,
        `"${r.waterStatus}"`,
        `"${r.waterDate}"`
      ];
      csvRows.push(rowData.join(','));
    });

    const csvContent = '\uFEFF' + csvRows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `BuildTrack_Transfer_Matrix_${fromMonth}_${fromYear}_to_${toMonth}_${toYear}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="bg-slate-50 min-h-screen p-4 sm:p-6 lg:p-8 space-y-6 animate-fade-in font-sans">
      
      {/* 🧭 Top Bar & Navigation */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          {onBack && (
            <button
              onClick={onBack}
              className="p-2.5 hover:bg-slate-100 rounded-2xl text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
              title="ย้อนกลับ"
            >
              <ArrowLeft size={20} />
            </button>
          )}
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#166534] to-[#15803d] text-white flex items-center justify-center shadow-md shadow-emerald-900/20 shrink-0">
            <FileSpreadsheet size={26} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase text-emerald-800 tracking-wider bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200">
                Handover & Transfer Readiness
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 mt-0.5 tracking-tight">
              ตารางติดตามบ้านรอโอน (Transfer Tracking Matrix)
            </h1>
            <p className="text-xs text-slate-500 font-medium">
              ติดตามสถานะบ้านตามเป้าหมายวันคาดโอนและบ้านเช่าประจำเดือน • ติดตามความเคลื่อนไหว (โอนแล้ว/รอโอน) พร้อมตรวจสอบงานก่อสร้างและส่งมอบ
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 self-end md:self-auto flex-wrap justify-end">
          {isRevalidating ? (
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold flex items-center gap-1.5">
              <RefreshCw size={12} className="animate-spin" /> กำลังซิงค์ข้อมูลล่าสุด...
            </span>
          ) : lastSyncedAt ? (
            <span className="text-[11px] font-bold text-slate-400 hidden lg:inline">
              อัปเดตล่าสุด {new Date(lastSyncedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.
            </span>
          ) : null}
          <button
            onClick={() => window.print()}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
            title="พิมพ์หน้านี้"
          >
            <Printer size={15} />
            <span className="hidden sm:inline">พิมพ์ / Print</span>
          </button>
          <button
            onClick={exportToCSV}
            className="px-4 py-2 bg-[#166534] hover:bg-[#14532d] text-white text-xs font-black rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-sm active:scale-95"
            title="ดาวน์โหลดเป็นไฟล์ CSV/Excel"
          >
            <Download size={15} />
            <span>Export Excel</span>
          </button>
          <button
            onClick={() => void fetchAllMatrixData({ background: plots.length > 0 })}
            disabled={loading || isRevalidating}
            className="p-2 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
            title="รีเฟรชข้อมูลล่าสุดจากเซิร์ฟเวอร์"
          >
            <RefreshCw size={17} className={(loading || isRevalidating) ? 'animate-spin text-emerald-600' : ''} />
          </button>
        </div>
      </div>

      {/* 📅 Excel-Style Month Filter Bar */}
      <div className="bg-[#14532d] text-white p-4 sm:p-5 rounded-3xl shadow-lg border border-emerald-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          
          {/* Month Range Selectors (Matching User's Excel Screenshot) */}
          <div className="flex flex-wrap items-center gap-3">
            
            {/* From Month */}
            <div className="flex items-center gap-2 bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-2xl border border-white/20">
              <span className="text-xs font-black text-emerald-200">เดือน:</span>
              <select
                value={fromMonth}
                onChange={(e) => setFromMonth(Number(e.target.value))}
                disabled={filterAllMonths}
                className="bg-transparent text-white font-extrabold text-xs outline-none cursor-pointer disabled:opacity-50"
              >
                {THAI_MONTHS.map(m => (
                  <option key={m.value} value={m.value} className="text-slate-900 bg-white font-bold">
                    {m.name}
                  </option>
                ))}
              </select>
              <select
                value={fromYear}
                onChange={(e) => setFromYear(Number(e.target.value))}
                disabled={filterAllMonths}
                className="bg-transparent text-white font-extrabold text-xs outline-none cursor-pointer disabled:opacity-50"
              >
                {YEARS.map(y => (
                  <option key={y} value={y} className="text-slate-900 bg-white font-bold">
                    {y} ({y + 543})
                  </option>
                ))}
              </select>
            </div>

            <span className="text-xs font-black text-emerald-300">ถึงเดือน:</span>

            {/* To Month */}
            <div className="flex items-center gap-2 bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-2xl border border-white/20">
              <select
                value={toMonth}
                onChange={(e) => setToMonth(Number(e.target.value))}
                disabled={filterAllMonths}
                className="bg-transparent text-white font-extrabold text-xs outline-none cursor-pointer disabled:opacity-50"
              >
                {THAI_MONTHS.map(m => (
                  <option key={m.value} value={m.value} className="text-slate-900 bg-white font-bold">
                    {m.name}
                  </option>
                ))}
              </select>
              <select
                value={toYear}
                onChange={(e) => setToYear(Number(e.target.value))}
                disabled={filterAllMonths}
                className="bg-transparent text-white font-extrabold text-xs outline-none cursor-pointer disabled:opacity-50"
              >
                {YEARS.map(y => (
                  <option key={y} value={y} className="text-slate-900 bg-white font-bold">
                    {y} ({y + 543})
                  </option>
                ))}
              </select>
            </div>

            {/* Checkbox All Months */}
            <label className="flex items-center gap-2 text-xs font-bold text-emerald-100 cursor-pointer bg-white/5 hover:bg-white/10 px-3 py-1.5 rounded-xl border border-white/10 transition-colors">
              <input
                type="checkbox"
                checked={filterAllMonths}
                onChange={(e) => setFilterAllMonths(e.target.checked)}
                className="rounded accent-emerald-500 cursor-pointer"
              />
              <span>ดูทุกเดือน (All)</span>
            </label>
          </div>

          {/* Quick Counter */}
          <div className="flex items-center gap-2 bg-emerald-950/60 border border-emerald-700/60 px-3.5 py-1.5 rounded-2xl">
            <span className="text-[11px] text-emerald-300 font-bold">แปลงที่แสดง:</span>
            <span className="text-sm font-black text-white">{filteredRows.length} แปลง</span>
          </div>
        </div>

        {/* Secondary Filter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-emerald-700/60">
          
          {/* Quick Status Tabs */}
          <div className="flex items-center gap-1.5 p-1 bg-emerald-950/70 rounded-xl">
            <button
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                statusFilter === 'all' ? 'bg-white text-emerald-950 shadow-xs' : 'text-emerald-200 hover:text-white'
              }`}
            >
              📌 ทั้งหมด ({tabCounts.all})
            </button>
            <button
              onClick={() => setStatusFilter('waiting')}
              className={`px-3 py-1 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                statusFilter === 'waiting' ? 'bg-emerald-500 text-white shadow-xs' : 'text-emerald-200 hover:text-white'
              }`}
            >
              🔑 รอโอนกรรมสิทธิ์ ({tabCounts.waiting})
            </button>
            <button
              onClick={() => setStatusFilter('transferred')}
              className={`px-3 py-1 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                statusFilter === 'transferred' ? 'bg-emerald-500 text-white shadow-xs' : 'text-emerald-200 hover:text-white'
              }`}
            >
              🟢 โอนสำเร็จแล้ว ({tabCounts.transferred})
            </button>
            <button
              onClick={() => setStatusFilter('rental')}
              className={`px-3 py-1 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                statusFilter === 'rental' ? 'bg-teal-500 text-white shadow-xs' : 'text-emerald-200 hover:text-white'
              }`}
            >
              🏷️ บ้านเช่า ({tabCounts.rental})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Project Filter */}
            <div className="flex items-center gap-1.5 bg-white/10 px-3 py-1.5 rounded-xl border border-white/20">
              <Building2 size={14} className="text-emerald-200" />
              <select
                value={selectedProject}
                onChange={(e) => setSelectedProject(e.target.value)}
                className="bg-transparent text-white font-bold text-xs outline-none cursor-pointer"
              >
                <option value="all" className="text-slate-900 bg-white font-bold">ทุกโครงการ (All Projects)</option>
                {projects.filter(p => !p.is_closed).map(p => (
                  <option key={p.name} value={p.name} className="text-slate-900 bg-white font-bold">
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Search Box */}
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-2.5 text-emerald-300" />
              <input
                type="text"
                placeholder="ค้นหาแปลง (เช่น AL6-06)..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="bg-white/10 text-white placeholder-emerald-300/70 text-xs font-bold pl-8 pr-3 py-1.5 rounded-xl border border-white/20 outline-none focus:ring-2 focus:ring-emerald-400 w-44 sm:w-56"
              />
            </div>
          </div>

        </div>
      </div>

      {/* 🟢 Legend Bar */}
      <div className="flex flex-wrap items-center gap-4 text-xs font-bold text-slate-600 bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs">
        <span className="text-slate-400 font-extrabold flex items-center gap-1">
          <Filter size={13} /> สัญลักษณ์:
        </span>
        <div className="flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-md bg-[#16a34a] text-white flex items-center justify-center text-[10px] font-black">✓</span>
          <span>สีเขียว = ผ่านแล้ว / เรียบร้อย 100%</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-md bg-[#dc2626] text-white flex items-center justify-center text-[10px] font-black">!</span>
          <span>สีแดง = มีงานค้าง / งานแก้ / ยังไม่เสร็จ</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-md bg-slate-100 border border-slate-300 text-slate-400 flex items-center justify-center text-[10px]">-</span>
          <span>สีเทา = ยังไม่ดำเนินการ / ไม่มีรายการ</span>
        </div>
      </div>

      {/* 📊 Matrix Table (Excel Spreadsheet Layout) */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-md overflow-hidden">
        <div className="overflow-x-auto max-h-[75vh] custom-scrollbar relative">
          <table className="w-full border-collapse text-xs text-center">
            
            {/* Header (Excel Dark Forest Green) */}
            <thead className="sticky top-0 z-30 bg-[#16532d] text-white font-black uppercase tracking-wider text-[11px] shadow-sm">
              <tr>
                {/* 📌 Sticky Left Column 1: ลำดับ */}
                <th className="sticky left-0 z-40 bg-[#14532d] py-3.5 px-2 w-[54px] min-w-[54px] max-w-[54px] text-center border-r border-emerald-700 shadow-[2px_0_6px_rgba(0,0,0,0.08)]">
                  ลำดับ
                </th>
                {/* 📌 Sticky Left Column 2: Plot Info & Image */}
                <th className="sticky left-[54px] z-40 bg-[#14532d] py-3.5 px-3 min-w-[200px] text-left border-r border-emerald-700 shadow-[4px_0_12px_rgba(0,0,0,0.15)]">
                  แปลง (Plot & Picture)
                </th>
                <th className="py-3 px-2 min-w-[70px] border-r border-emerald-700/80">QC pass</th>
                <th className="py-3 px-2 min-w-[95px] border-r border-emerald-700/80">% ก่อสร้าง</th>
                <th className="py-3 px-2 min-w-[85px] border-r border-emerald-700/80">ก่อสร้างสิ้นสุด</th>
                <th className="py-3 px-2 min-w-[95px] border-r border-emerald-700/80">คาดว่าแล้วเสร็จ</th>
                <th className="py-3 px-2 min-w-[75px] border-r border-emerald-700/80">มีลูกค้า</th>
                <th className="py-3 px-2 min-w-[95px] border-r border-emerald-700/80">วันนัดตรวจ</th>
                <th className="py-3 px-2 min-w-[95px] border-r border-emerald-700/80">วันที่รับมอบ</th>
                <th className="py-3 px-2 min-w-[95px] border-r border-emerald-700/80">โอน / สัญญา</th>
                <th className="py-3 px-2 min-w-[115px] border-r border-emerald-700/80">วันที่โอน / สัญญา</th>

                {/* 🛠️ Field Work Checklist */}
                <th className="py-3 px-2 min-w-[75px] border-r border-emerald-700/80">สุขภัณฑ์</th>
                <th className="py-3 px-2 min-w-[75px] border-r border-emerald-700/80">ปั๊มน้ำ</th>
                <th className="py-3 px-2 min-w-[75px] border-r border-emerald-700/80">ดินดำ</th>
                <th className="py-3 px-2 min-w-[75px] border-r border-emerald-700/80">หญ้า</th>
                <th className="py-3 px-2 min-w-[75px] border-r border-emerald-700/80">รั้ว</th>
                <th className="py-3 px-2 min-w-[75px] border-r border-emerald-700/80">ทรายล้าง</th>
                <th className="py-3 px-2 min-w-[95px] border-r border-emerald-700/80">เคลือบทรายล้าง</th>
                <th className="py-3 px-2 min-w-[80px] border-r border-emerald-700/80">ตรวจ 1</th>
                <th className="py-3 px-2 min-w-[80px] border-r border-emerald-700/80">ตรวจ 2</th>
                <th className="py-3 px-2 min-w-[95px] border-r border-emerald-700/80">ปิดจบ ก่อสร้าง</th>
                <th className="py-3 px-2 min-w-[95px] border-r border-emerald-700/80">ปิดจบ ฝ่ายขาย</th>
                <th className="py-3 px-2 min-w-[70px] border-r border-emerald-700/80">ปลวก</th>
                <th className="py-3 px-2 min-w-[110px] border-r border-emerald-700/80">วันที่ฉีดปลวก</th>

                {/* 📑 Documents & Utilities */}
                <th className="py-3 px-2 min-w-[100px] border-r border-emerald-700/80">ใบอนุญาตก่อสร้าง</th>
                <th className="py-3 px-2 min-w-[100px] border-r border-emerald-700/80">วันที่ขออนุญาต</th>
                <th className="py-3 px-2 min-w-[90px] border-r border-emerald-700/80">ทะเบียนบ้าน</th>
                <th className="py-3 px-2 min-w-[100px] border-r border-emerald-700/80">วันที่ทะเบียนบ้าน</th>
                <th className="py-3 px-2 min-w-[90px] border-r border-emerald-700/80">มิเตอร์ไฟฟ้า</th>
                <th className="py-3 px-2 min-w-[100px] border-r border-emerald-700/80">วันที่มิเตอร์ไฟ</th>
                <th className="py-3 px-2 min-w-[90px] border-r border-emerald-700/80">มิเตอร์ประปา</th>
                <th className="py-3 px-2 min-w-[100px]">วันที่มิเตอร์น้ำ</th>
              </tr>
            </thead>

            {/* Table Body */}
            <tbody className="divide-y divide-slate-200 font-semibold text-slate-800">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={32} className="py-16 text-center text-slate-400">
                    <FileSpreadsheet size={40} className="mx-auto text-slate-300 mb-2" />
                    <p className="font-bold text-base text-slate-600">ไม่พบแปลงรอโอนในเดือนที่เลือก</p>
                    <p className="text-xs text-slate-400 mt-1">ลองเปลี่ยนช่วงเดือน หรือติ๊ก &quot;ดูทุกเดือน (All)&quot; เพื่อแสดงข้อมูลบ้านรอโอนทั้งหมด</p>
                  </td>
                </tr>
              ) : (
                filteredRows.map((r, idx) => {
                  const isEven = idx % 2 === 0;

                  return (
                    <tr key={r.id} className={`group transition-colors ${isEven ? 'bg-white' : 'bg-slate-50'} hover:bg-emerald-50/60`}>
                      
                      {/* 📌 Sticky Left Column 1: ลำดับ */}
                      <td className={`sticky left-0 z-20 py-2.5 px-2 border-r border-slate-200 text-center w-[54px] min-w-[54px] max-w-[54px] font-black text-xs text-slate-500 shadow-[2px_0_6px_rgba(0,0,0,0.05)] transition-colors ${isEven ? 'bg-white' : 'bg-slate-50'} group-hover:bg-[#ecfdf5]`}>
                        {idx + 1}
                      </td>

                      {/* 📌 Sticky Left Column 2: Thumbnail + Plot Name (100% Solid Opaque Background) */}
                      <td className={`sticky left-[54px] z-20 py-2.5 px-3 border-r border-slate-200 text-left shadow-[4px_0_12px_rgba(0,0,0,0.08)] transition-colors ${isEven ? 'bg-white' : 'bg-slate-50'} group-hover:bg-[#ecfdf5]`}>
                        <div className="flex items-center gap-2.5">
                          {/* Thumbnail */}
                          {r.imageUrl ? (
                            <img
                              src={r.imageUrl}
                              alt={r.plotName}
                              onClick={() => setPreviewImage(r.imageUrl)}
                              className="w-12 h-12 rounded-xl object-cover border border-slate-200 shadow-2xs shrink-0 cursor-zoom-in hover:scale-105 transition-transform"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                              <Home size={18} />
                            </div>
                          )}

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => {
                                  onSaveState?.({
                                    selectedProject,
                                    searchTerm,
                                    statusFilter,
                                    fromMonth,
                                    fromYear,
                                    toMonth,
                                    toYear,
                                    filterAllMonths,
                                  });
                                  onViewPlot?.(r.rawPlot || r);
                                }}
                                title="เปิดแผนงานก่อสร้างของแปลงนี้"
                                className="font-black text-sm text-slate-900 hover:text-emerald-700 hover:underline cursor-pointer truncate text-left"
                              >
                                {r.plotName}
                              </button>
                              {r.isRental && (
                                <span className="text-[9px] font-black text-teal-700 bg-teal-100 border border-teal-200 px-1 py-0.2 rounded">
                                  เช่า
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] text-slate-500 font-bold block truncate">
                              {r.projectName} • {r.houseModel}
                            </span>
                            {r.customerName !== '-' && (
                              <span className="text-[10px] text-emerald-800 font-bold block truncate">
                                👤 {r.customerName}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* QC Pass (ค่าเริ่มต้นเป็น "-" รอระบบกระบวนการตรวจ QC / สามารถคลิกเปลี่ยนสถานะได้) */}
                      <td 
                        onClick={() => handleToggleQCPass(r.id, r.qcPass)}
                        title="คลิกเพื่อสลับสถานะ: QC PASS [✓] / ยังไม่มีการตรวจ [-]"
                        className="py-2.5 px-2 border-r border-slate-200 cursor-pointer select-none transition-all hover:bg-slate-100/70"
                      >
                        {r.qcPass ? (
                          <span className="inline-block bg-[#16a34a] text-white p-1 rounded-md" title="QC Pass (ผ่านการตรวจเรียบร้อย)">
                            <Check size={14} strokeWidth={3} />
                          </span>
                        ) : (
                          <span className="text-slate-300 font-bold hover:text-slate-500" title="ยังไม่มีกระบวนการตรวจ QC">-</span>
                        )}
                      </td>

                      {/* % ก่อสร้าง */}
                      <td className="py-2.5 px-2 border-r border-slate-200 font-bold">
                        <span className={`px-2 py-0.5 rounded-md ${r.progress >= 100 ? 'bg-emerald-100 text-emerald-800 font-black' : 'text-slate-700'}`}>
                          {r.progress}%
                        </span>
                      </td>

                      {/* การก่อสร้างสิ้นสุด (Auto เมื่อ 100% หรือเสร็จสิ้น + One-click toggle override) */}
                      <td 
                        onClick={() => handleToggleConstructionFinished(r.id, r.isConstructionFinished)}
                        title="คลิกเพื่อสลับสถานะ: ก่อสร้างสิ้นสุด [✓] / ยังไม่สิ้นสุด [-]"
                        className="py-2.5 px-2 border-r border-slate-200 cursor-pointer select-none transition-all hover:bg-slate-100/70"
                      >
                        {r.isConstructionFinished ? (
                          <span className="inline-block bg-[#16a34a] text-white p-1 rounded-md" title="ก่อสร้างเสร็จสิ้นแล้ว">
                            <Check size={14} strokeWidth={3} />
                          </span>
                        ) : (
                          <span className="text-slate-300 font-bold hover:text-slate-500">-</span>
                        )}
                      </td>

                      {/* คาดว่าแล้วเสร็จ */}
                      <td className="py-2.5 px-2 border-r border-slate-200 text-slate-600 text-[11px]">
                        {r.expectedFinishDate}
                      </td>

                      {/* มีลูกค้า */}
                      <td className="py-2.5 px-2 border-r border-slate-200">
                        {r.hasCustomer ? (
                          <span className="inline-block bg-[#16a34a] text-white p-1 rounded-md" title={`ลูกค้า: ${r.customerName}`}>
                            <Check size={14} strokeWidth={3} />
                          </span>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>

                      {/* วันนัดตรวจ */}
                      <td className="py-2.5 px-2 border-r border-slate-200 text-slate-700 text-[11px] font-bold">
                        {r.inspectionDate}
                      </td>

                      {/* วันที่รับมอบ */}
                      <td className="py-2.5 px-2 border-r border-slate-200 text-slate-700 text-[11px] font-bold">
                        {r.handoverDate}
                      </td>

                      {/* โอน / สัญญาเช่า (Read-only อ้างอิงจากระบบขาย/เช่าจริง) */}
                      <td 
                        title={r.isRental
                          ? 'สถานะสัญญาเช่าอ้างอิงจากข้อมูลสัญญาเช่าจริงในระบบ'
                          : 'สถานะการโอนอ้างอิงจากข้อมูลการขายจริงในระบบ'
                        }
                        className="py-2.5 px-2 border-r border-slate-200 select-none"
                      >
                        {r.isRental ? (
                          r.isRentalContracted ? (
                            <span className="bg-teal-100 text-teal-800 font-black px-2 py-0.5 rounded border border-teal-300 text-[10px] shadow-2xs whitespace-nowrap">
                              ทำสัญญาแล้ว
                            </span>
                          ) : (
                            <span className="bg-sky-100 text-sky-800 font-black px-2 py-0.5 rounded border border-sky-300 text-[10px] shadow-2xs whitespace-nowrap">
                              รอทำสัญญา
                            </span>
                          )
                        ) : r.isTransferred ? (
                          <span className="bg-emerald-100 text-emerald-800 font-black px-2 py-0.5 rounded border border-emerald-300 text-[10px] shadow-2xs whitespace-nowrap">
                            โอนแล้ว
                          </span>
                        ) : (
                          <span className="bg-amber-100 text-amber-800 font-black px-2 py-0.5 rounded border border-amber-300 text-[10px] shadow-2xs whitespace-nowrap">
                            รอโอน
                          </span>
                        )}
                      </td>

                      {/* วันที่โอน */}
                      <td className="py-2.5 px-2 border-r border-slate-200 text-[11px] font-bold text-slate-700">
                        {r.transferDate}
                      </td>

                      {/* 🛠️ Field Work Checklist (Green/Red Cells + One-click Toggle) */}
                      {/* สุขภัณฑ์ */}
                      <td 
                        onClick={() => handleToggleChecklistTag(r.id, 'task_sanitary', r.sanDone)}
                        title="คลิกเพื่อสลับสถานะ: สุขภัณฑ์"
                        className={`py-2.5 px-2 border-r border-slate-200 cursor-pointer select-none transition-all hover:brightness-110 active:scale-95 ${
                          r.sanDone ? 'bg-[#22c55e] text-white hover:bg-emerald-600' : 'bg-[#ef4444] text-white hover:bg-rose-600'
                        }`}
                      >
                        {r.sanDone ? 'เรียบร้อย' : 'รอดำเนินการ'}
                      </td>

                      {/* ปั๊มน้ำ */}
                      <td 
                        onClick={() => handleToggleChecklistTag(r.id, 'task_pump', r.pumpDone)}
                        title="คลิกเพื่อสลับสถานะ: ปั๊มน้ำ"
                        className={`py-2.5 px-2 border-r border-slate-200 cursor-pointer select-none transition-all hover:brightness-110 active:scale-95 ${
                          r.pumpDone ? 'bg-[#22c55e] text-white hover:bg-emerald-600' : 'bg-[#ef4444] text-white hover:bg-rose-600'
                        }`}
                      >
                        {r.pumpDone ? 'เรียบร้อย' : 'รอดำเนินการ'}
                      </td>

                      {/* ดินดำ */}
                      <td 
                        onClick={() => handleToggleChecklistTag(r.id, 'task_soil', r.soilDone)}
                        title="คลิกเพื่อสลับสถานะ: ดินดำ (ปูหญ้า)"
                        className={`py-2.5 px-2 border-r border-slate-200 cursor-pointer select-none transition-all hover:brightness-110 active:scale-95 ${
                          r.soilDone ? 'bg-[#22c55e] text-white hover:bg-emerald-600' : 'bg-[#ef4444] text-white hover:bg-rose-600'
                        }`}
                      >
                        {r.soilDone ? 'เรียบร้อย' : 'รอดำเนินการ'}
                      </td>

                      {/* หญ้า */}
                      <td 
                        onClick={() => handleToggleChecklistTag(r.id, 'task_grass', r.grassDone)}
                        title="คลิกเพื่อสลับสถานะ: งานปูหญ้า"
                        className={`py-2.5 px-2 border-r border-slate-200 cursor-pointer select-none transition-all hover:brightness-110 active:scale-95 ${
                          r.grassDone ? 'bg-[#22c55e] text-white hover:bg-emerald-600' : 'bg-[#ef4444] text-white hover:bg-rose-600'
                        }`}
                      >
                        {r.grassDone ? 'เรียบร้อย' : 'รอดำเนินการ'}
                      </td>

                      {/* รั้ว */}
                      <td 
                        onClick={() => handleToggleChecklistTag(r.id, 'task_fence', r.fenceDone)}
                        title="คลิกเพื่อสลับสถานะ: งานรั้ว"
                        className={`py-2.5 px-2 border-r border-slate-200 cursor-pointer select-none transition-all hover:brightness-110 active:scale-95 ${
                          r.fenceDone ? 'bg-[#22c55e] text-white hover:bg-emerald-600' : 'bg-[#ef4444] text-white hover:bg-rose-600'
                        }`}
                      >
                        {r.fenceDone ? 'เรียบร้อย' : 'รอดำเนินการ'}
                      </td>

                      {/* ทรายล้าง */}
                      <td 
                        onClick={() => handleToggleChecklistTag(r.id, 'task_sandwash', r.sandwashDone)}
                        title="คลิกเพื่อสลับสถานะ: ทรายล้าง"
                        className={`py-2.5 px-2 border-r border-slate-200 cursor-pointer select-none transition-all hover:brightness-110 active:scale-95 ${
                          r.sandwashDone ? 'bg-[#22c55e] text-white hover:bg-emerald-600' : 'bg-[#ef4444] text-white hover:bg-rose-600'
                        }`}
                      >
                        {r.sandwashDone ? 'เรียบร้อย' : 'รอดำเนินการ'}
                      </td>

                      {/* เคลือบทรายล้าง (One-click toggle) */}
                      <td 
                        onClick={() => handleToggleSandwashCoating(r.id, r.sandwashCoatingDone)}
                        title="คลิกเพื่อสลับสถานะ: เคลือบแล้ว / ยังไม่เคลือบ"
                        className={`py-2.5 px-2 border-r border-slate-200 cursor-pointer select-none transition-all hover:brightness-110 active:scale-95 ${
                          r.sandwashCoatingDone ? 'bg-[#22c55e] text-white hover:bg-emerald-600' : 'bg-[#ef4444] text-white hover:bg-rose-600'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1 font-bold text-xs">
                          {updatingPlotId === r.id ? (
                            <span className="text-[10px] animate-pulse">กำลังบันทึก...</span>
                          ) : (
                            <>
                              <span>{r.sandwashCoatingDone ? 'เคลือบแล้ว' : 'ยังไม่เคลือบ'}</span>
                              <span className="text-[9px] opacity-70">✎</span>
                            </>
                          )}
                        </div>
                      </td>

                      {/* ตรวจ 1 */}
                      <td className={`py-2.5 px-2 border-r border-slate-200 ${
                        r.round1Status === 'passed' ? 'bg-[#22c55e] text-white' :
                        r.round1Status === 'failed' ? 'bg-[#ef4444] text-white' :
                        r.round1Status === 'scheduled' ? 'bg-amber-100 text-amber-900 font-bold' :
                        'text-slate-400'
                      }`}>
                        {r.round1Status === 'passed' ? 'ผ่านแล้ว' :
                         r.round1Status === 'failed' ? 'มีงานแก้' :
                         r.round1Status === 'scheduled' ? 'นัดแล้ว' : 'รอตรวจ'}
                      </td>

                      {/* ตรวจ 2 */}
                      <td className={`py-2.5 px-2 border-r border-slate-200 ${
                        r.round2Status === 'passed' ? 'bg-[#22c55e] text-white' :
                        r.round2Status === 'failed' ? 'bg-[#ef4444] text-white' :
                        r.round2Status === 'scheduled' ? 'bg-amber-100 text-amber-900 font-bold' :
                        'text-slate-400'
                      }`}>
                        {r.round2Status === 'passed' ? 'ผ่านแล้ว' :
                         r.round2Status === 'failed' ? 'มีงานแก้' :
                         r.round2Status === 'scheduled' ? 'นัดแล้ว' : '-'}
                      </td>

                      {/* ปิดจบ ก่อสร้าง (Auto + One-click toggle override) */}
                      <td 
                        onClick={() => handleToggleCloseConstruction(r.id, r.closeConstruction)}
                        title="คลิกเพื่อสลับสถานะ (ระบบนับ: งานเสร็จ 100% + ผ่านตรวจทุกรอบ + มอบบ้าน)"
                        className={`py-2.5 px-2 border-r border-slate-200 cursor-pointer select-none transition-all hover:brightness-110 active:scale-95 ${
                          r.closeConstruction ? 'bg-[#22c55e] text-white hover:bg-emerald-600' : 'bg-[#ef4444] text-white hover:bg-rose-600'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1 font-bold text-xs">
                          <span>{r.closeConstruction ? 'ปิดจบแล้ว' : 'ยังไม่ปิดจบ'}</span>
                          <span className="text-[9px] opacity-70">✎</span>
                        </div>
                      </td>

                      {/* ปิดจบ ฝ่ายขาย (Auto + One-click toggle override) */}
                      <td 
                        onClick={() => handleToggleCloseSales(r.id, r.closeSales)}
                        title={`คลิกเพื่อสลับสถานะ (ระบบนับ: โอนกรรมสิทธิ์ + มอบบ้าน + ${r.furnitureNote})`}
                        className={`py-2.5 px-2 border-r border-slate-200 cursor-pointer select-none transition-all hover:brightness-110 active:scale-95 ${
                          r.closeSales ? 'bg-[#22c55e] text-white hover:bg-emerald-600' : 'bg-[#ef4444] text-white hover:bg-rose-600'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1 font-bold text-xs">
                          <span>{r.closeSales ? 'ปิดจบแล้ว' : (r.isTransferred ? 'รอส่งมอบ' : 'ยังไม่ปิดจบ')}</span>
                          <span className="text-[9px] opacity-70">✎</span>
                        </div>
                      </td>

                      {/* ปลวก */}
                      <td className={`py-2.5 px-2 border-r border-slate-200 ${r.hasTermiteDone ? 'bg-[#22c55e] text-white' : 'bg-slate-100 text-slate-400'}`}>
                        {r.hasTermiteDone ? 'ฉีดแล้ว' : '-'}
                      </td>

                      {/* วันที่ฉีดปลวก */}
                      <td className="py-2.5 px-2 border-r border-slate-200 text-[11px] font-bold text-slate-600">
                        {r.termiteDate}
                      </td>

                      {/* 📑 Documents & Utilities */}
                      {/* ใบอนุญาตก่อสร้าง */}
                      <td className="py-2.5 px-2 border-r border-slate-200">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                          r.permitStatus === 'Received' ? 'bg-emerald-100 text-emerald-800' :
                          r.permitStatus === 'Submitting' || r.permitStatus === 'Waiting' ? 'bg-amber-100 text-amber-800' :
                          'bg-slate-100 text-slate-500'
                        }`}>
                          {r.permitStatus === 'Received' ? 'ได้รับแล้ว' : r.permitStatus === 'Waiting' ? 'รอผล' : 'ยังไม่ได้ยื่น'}
                        </span>
                      </td>

                      {/* วันที่ขออนุญาต */}
                      <td className="py-2.5 px-2 border-r border-slate-200 text-[11px] text-slate-600">
                        {r.permitDate}
                      </td>

                      {/* ทะเบียนบ้าน */}
                      <td className="py-2.5 px-2 border-r border-slate-200">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                          r.regStatus === 'Received' ? 'bg-emerald-100 text-emerald-800' :
                          r.regStatus === 'Submitting' || r.regStatus === 'Waiting' ? 'bg-amber-100 text-amber-800' :
                          'bg-slate-100 text-slate-500'
                        }`}>
                          {r.regStatus === 'Received' ? 'ได้รับแล้ว' : r.regStatus === 'Waiting' ? 'รอผล' : 'ยังไม่ได้ยื่น'}
                        </span>
                      </td>

                      {/* วันที่ทะเบียนบ้าน */}
                      <td className="py-2.5 px-2 border-r border-slate-200 text-[11px] text-slate-600">
                        {r.regDate}
                      </td>

                      {/* มิเตอร์ไฟฟ้า */}
                      <td className="py-2.5 px-2 border-r border-slate-200">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                          r.elecStatus === 'Installed' || r.elecStatus === 'Received' ? 'bg-emerald-100 text-emerald-800' :
                          r.elecStatus === 'Paid' ? 'bg-amber-100 text-amber-900 font-bold' :
                          'bg-slate-100 text-slate-500'
                        }`}>
                          {r.elecStatus === 'Installed' || r.elecStatus === 'Received' ? 'ติดตั้งแล้ว' : r.elecStatus === 'Paid' ? 'ชำระแล้ว' : 'ยังไม่ได้ยื่น'}
                        </span>
                      </td>

                      {/* วันที่มิเตอร์ไฟ */}
                      <td className="py-2.5 px-2 border-r border-slate-200 text-[11px] text-slate-600">
                        {r.elecDate}
                      </td>

                      {/* มิเตอร์ประปา */}
                      <td className="py-2.5 px-2 border-r border-slate-200">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                          r.waterStatus === 'Installed' || r.waterStatus === 'Received' ? 'bg-emerald-100 text-emerald-800' :
                          r.waterStatus === 'Paid' ? 'bg-amber-100 text-amber-900 font-bold' :
                          'bg-slate-100 text-slate-500'
                        }`}>
                          {r.waterStatus === 'Installed' || r.waterStatus === 'Received' ? 'ติดตั้งแล้ว' : r.waterStatus === 'Paid' ? 'ชำระแล้ว' : 'ยังไม่ได้ยื่น'}
                        </span>
                      </td>

                      {/* วันที่มิเตอร์น้ำ */}
                      <td className="py-2.5 px-2 text-[11px] text-slate-600">
                        {r.waterDate}
                      </td>

                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 🖼️ Image Lightbox Preview Modal */}
      {previewImage && (
        <SalesOverlay className="fixed inset-0 bg-black/85 z-[400] flex items-center justify-center p-4" onClick={() => setPreviewImage(null)}>
          <div className="relative max-w-4xl max-h-[90vh]">
            <img src={previewImage} alt="Preview" className="max-w-full max-h-[85vh] rounded-2xl shadow-2xl object-contain" />
            <button
              onClick={() => setPreviewImage(null)}
              className="absolute -top-3.5 -right-3.5 bg-white text-slate-900 rounded-full p-2 shadow-xl hover:bg-slate-200 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </SalesOverlay>
      )}

    </div>
  );
}
