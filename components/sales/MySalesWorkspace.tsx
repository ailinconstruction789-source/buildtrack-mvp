'use client';
import { customerBusinessDay, customerExpectedTransferDay, customerOperationalYear } from '@/lib/sales/customerBusinessDate';
import { extractExpectedTransferDate } from '@/lib/sales/customerDealDetails';
import { salesDealStages } from '@/lib/sales/dealStatus';
import { crmSaleCustomer, SALES_WITH_CUSTOMER_SELECT } from '@/lib/sales/saleCustomer';
import { bangkokToday, isDueSalesLead, isUpcomingSalesLead } from '@/lib/sales/actionFilters';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  User, Phone, MapPin, Calendar, Clock, ChevronRight, X, Sparkles,
  Building, BookmarkCheck, FileText, ExternalLink, Filter, Search,
  CheckCircle2, RefreshCw, Tag, AlertCircle, History, ArrowRight, Key,
  Plus, LayoutGrid, Table, PhoneCall, CalendarDays, CheckSquare,
  TrendingUp, DollarSign, ShieldAlert, Award, ChevronDown, Check,
  Edit3, Trash2, ArrowUpRight, MessageSquare, AlertTriangle, Loader2, Save,
  Home, CheckCircle
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchSalesWithoutLimit } from '@/lib/sales/fetchWithoutLimit';
import { isSalesStaffRole } from '@/lib/sales/salesStaff';
import dynamic from 'next/dynamic';
import { appAlert, appConfirm } from '@/lib/ui/appDialog';
const CentralLeadBookingModal = dynamic(() => import('./CentralLeadBookingModal'));
const CentralLeadFollowUpModal = dynamic(() => import('./CentralLeadFollowUpModal'));
const CentralVisitAppointmentModal = dynamic(() => import('./CentralVisitAppointmentModal'));
const RentalContractModal = dynamic(() => import('./RentalContractModal'));
const AdminCustomerImportExportModal = dynamic(() => import('./AdminCustomerImportExportModal'));
import type { Lead, CRMStatus } from '@/types/sales';
import { normalizeSalesOwner } from '@/lib/salesNames';
import type { LoadSalesStartupData } from '@/types/salesStartup';
import SalesOverlay from './SalesOverlay';
import { salesDealActionLabel, salesDealStageOf } from '@/lib/sales/dealStatus';
import { getLeadStage, canStartSalesDeal, canEditSalesRole, preserveLeadDealStage } from '@/lib/sales/leadStage';
import {
  classifySalesDeal,
  RENTAL_PENDING_DISPLAY_LABEL,
  RENTAL_SIGN_CONTRACT_BUTTON_LABEL,
  resolveCanonicalPlotId,
} from '@/lib/sales/dealClassification';
import CancelRentalBookingModal from './CancelRentalBookingModal';
import { isCancelledBookingLead } from '@/lib/sales/leadLifecycle';
import { broadcastSalesSync, subscribeToSalesSync } from '@/lib/sales/salesSyncBroadcast';
import { formatExpectedTransferError, saveExpectedTransferDate } from '@/lib/sales/expectedTransferDate';
import ExpectedTransferDateControl from './ExpectedTransferDateControl';
import { stageToKanbanStatus, parseStageFromNoteText } from './SalesKanban';
import { getDeviceSwrMemory, readDeviceSwrCache, writeDeviceSwrCache } from '@/lib/cache/deviceSwrCache';
const RentalActionModal = dynamic(() => import('./RentalActionModal'));
const SalesDealStatusModal = dynamic(() => import('./SalesDealStatusModal'));

interface MySalesWorkspaceCachePayload {
  leads: any[];
  dbPlots: any[];
  salesOwners: { userId: string; displayName: string }[];
}

interface Props {
  currentUser?: {
    userId?: string;
    authUserId?: string;
    id?: string;
    username?: string;
    displayName?: string;
    name?: string;
    role?: string;
  } | null;
  projects?: any[];
  plots?: any[];
  onBack?: () => void;
  loadStartupData?: LoadSalesStartupData;
  initialStage?: string;
  cacheUserScope?: string;
}

function formatAppointmentDate(value: any): string {
  if (!value) return '';
  const str = String(value).trim();
  if (!str) return '';
  try {
    const d = new Date(str.includes('T') ? str : str.replace(' ', 'T'));
    if (isNaN(d.getTime())) return str;
    if (d.getFullYear() > 2400) d.setFullYear(d.getFullYear() - 543);
    const datePart = d.toLocaleDateString('th-TH', {
      day: 'numeric',
      month: 'short',
      year: '2-digit'
    });
    if (str.includes('T') || str.includes(':')) {
      const timePart = d.toLocaleTimeString('th-TH', {
        hour: '2-digit',
        minute: '2-digit'
      });
      return `${datePart} (${timePart} น.)`;
    }
    return datePart;
  } catch {
    return str;
  }
}

const STAGES = [
  { id: 'active', label: '🔥 กำลังติดตาม / สนใจ', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  { id: 'appointment', label: '📅 นัดชมโครงการ', color: 'bg-purple-50 text-purple-700 border-purple-200' },
  { id: 'visited', label: '✅ เข้าชมแล้ว', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { id: 'loan', label: '🏦 เช็คเครดิต / ยื่นกู้', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  { id: 'booked', label: '🏷️ วางจองแล้ว', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  { id: 'transferred', label: '🏡 โอนกรรมสิทธิ์แล้ว', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { id: 'rented', label: '🔑 สัญญาเช่า / เช่าออม', color: 'bg-teal-50 text-teal-700 border-teal-200' },
  { id: 'cancelled', label: '🚫 ยกเลิกจอง', color: 'bg-orange-50 text-orange-800 border-orange-200' },
  { id: 'lost', label: '❌ ยุติการซื้อ', color: 'bg-rose-50 text-rose-700 border-rose-200' },
  { id: 'all', label: 'ทั้งหมด', color: 'bg-slate-100 text-slate-700' }
];

export default function MySalesWorkspace({
  currentUser,
  projects = [],
  plots = [],
  onBack,
  loadStartupData,
  initialStage,
  cacheUserScope = '',
}: Props) {
  // 👤 User identity determination
  const myUsername = currentUser?.username || '';
  const myDisplayName = currentUser?.displayName || currentUser?.name || currentUser?.username || 'พนักงานขาย';
  const myUserId = currentUser?.userId || currentUser?.id || '';
  const initialWsCache = useMemo(
    () => (cacheUserScope ? getDeviceSwrMemory<MySalesWorkspaceCachePayload>('my_sales_workspace', cacheUserScope, 'all') : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const plotsRef = useRef(plots);
  const fetchVersionRef = useRef(0);
  useEffect(() => {
    plotsRef.current = plots;
  }, [plots]);

  // 🎛️ Navigation & Filter States
  const [scopeMode, setScopeMode] = useState<'my_leads' | 'all_leads'>('my_leads');
  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('table');
  const [selectedYear, setSelectedYear] = useState<string>(() => new Date().getFullYear().toString());
  const [selectedProject, setSelectedProject] = useState<string>('all');
  const [selectedStage, setSelectedStage] = useState<string>(() => initialStage || 'all');
  const [actionFilter, setActionFilter] = useState<'due' | 'upcoming' | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // 📦 Data State (hydrated immediately from per-device SWR cache when cacheUserScope is active)
  const [leads, setLeads] = useState<any[]>(() => initialWsCache?.data.leads ?? []);
  const [dbPlots, setDbPlots] = useState<any[]>(() => initialWsCache?.data.dbPlots ?? (plots || []));
  const [salesOwners, setSalesOwners] = useState<{ userId: string; displayName: string }[]>(() => initialWsCache?.data.salesOwners ?? []);
  const [isLoading, setIsLoading] = useState<boolean>(() => !initialWsCache);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 🪟 Modals State
  const [showAddLeadModal, setShowAddLeadModal] = useState(false);
  const [showAdminDataModal, setShowAdminDataModal] = useState(false);
  const [bookingTarget, setBookingTarget] = useState<any | null>(null);
  const [statusTarget, setStatusTarget] = useState<any | null>(null);
  const [followUpTarget, setFollowUpTarget] = useState<any | null>(null);
  const [appointmentTarget, setAppointmentTarget] = useState<any | null>(null);
  const [rentalTarget, setRentalTarget] = useState<{
    lead: any;
    plotId: string | null;
    defaultMode?: 'booking' | 'contract';
  } | null>(null);
  const [rentalActionTarget, setRentalActionTarget] = useState<any | null>(null);
  const [cancelRentalTarget, setCancelRentalTarget] = useState<any | null>(null);
  const cancellingRentalLeadId = cancelRentalTarget ? String(cancelRentalTarget.leadId || cancelRentalTarget.id || '') : null;

  // 🛡️ Admin Role Check
  const isAdmin = ['admin', 'owner', 'superadmin', 'manager'].includes((currentUser?.role || '').toLowerCase());
  const canWrite = canEditSalesRole(currentUser?.role);

  // 📝 New Lead Form State
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newProject, setNewProject] = useState('');
  const [newPlotName, setNewPlotName] = useState('');
  const [newChannel, setNewChannel] = useState('Facebook');
  const [newNotes, setNewNotes] = useState('');
  const [newLeadDate, setNewLeadDate] = useState(() => bangkokToday());
  const [isSavingLead, setIsSavingLead] = useState(false);

  // ✏️ Edit Customer Modal State (name, phone, project, plot, channel, leadDate, agent, notes)
  const emptyEditCustomerModal = {
    isOpen: false,
    lead: null as any | null,
    customerName: '',
    phone: '',
    projectName: '',
    plotName: '',
    channel: '',
    leadDate: '',
    initialLeadDate: '',
    agentName: '',
    notes: '',
  };
  const [editCustomerModal, setEditCustomerModal] = useState(emptyEditCustomerModal);
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
  const [customerEditError, setCustomerEditError] = useState<string | null>(null);
  const [checkingInLeadId, setCheckingInLeadId] = useState<string | null>(null);
  const [savingExpectedTransferIds, setSavingExpectedTransferIds] = useState<string[]>([]);

  useEffect(() => {
    setBookingTarget(null); setStatusTarget(null); setFollowUpTarget(null); setAppointmentTarget(null);
    setRentalTarget(null); setRentalActionTarget(null); setShowAddLeadModal(false); setShowAdminDataModal(false);
    setEditCustomerModal({
      isOpen: false,
      lead: null,
      customerName: '',
      phone: '',
      projectName: '',
      plotName: '',
      channel: '',
      leadDate: '',
      initialLeadDate: '',
      agentName: '',
      notes: '',
    });
  }, [myUserId, myUsername, currentUser?.role]);

  // Project names list
  const projectNames = useMemo(() => {
    const list = projects.map(p => typeof p === 'string' ? p : p.name || p.project_name).filter(Boolean);
    return Array.from(new Set(list));
  }, [projects]);

  // Set default project for new lead
  useEffect(() => {
    if (projectNames.length > 0 && !newProject) {
      setNewProject(projectNames[0]);
    }
  }, [projectNames, newProject]);

  const getItemYear = useCallback((row: Record<string, unknown>) => customerOperationalYear(row), []);

  // Fetch leads, sales, plots, and sales owners in parallel without 35 RPC loop
  const fetchData = useCallback(async (isSilent = false) => {
    const version = ++fetchVersionRef.current;
    setLoadError(null);
    if (!isSilent) setIsLoading(true);
    else setIsRefreshing(true);

    try {
      // Projects already arrive through props; their old read was unused.
      const [baseData, directSalesData, usersData] = await Promise.all([
        loadStartupData ? loadStartupData({ fresh: isSilent }) : Promise.all([
          fetchSalesWithoutLimit('leads', { orderBy: 'created_at', ascending: false }),
          fetchSalesWithoutLimit('plots', { orderBy: 'id', ascending: true, select: '*, house_types(type_name)' }),
        ]).then(([leads, plots]) => ({ leads, plots })),
        fetchSalesWithoutLimit('sales', { orderBy: 'created_at', ascending: false, select: SALES_WITH_CUSTOMER_SELECT }),
        supabase.from('users').select('id, username, role').then(({ data, error }) => {
          if (error) throw error;
          return data || [];
        })
      ]);
      if (version !== fetchVersionRef.current) return;
      const { leads: leadsData, plots: plotsData } = baseData;

      const combinedPlots = plotsData && plotsData.length > 0 ? plotsData : (plotsRef.current || []);
      setDbPlots(combinedPlots);

      // Process direct sales rows
      const nativeProfiles = new Map((leadsData || []).map((l: any) => [l.id, l]));
      const allSalesRows = (directSalesData || []).map((s: any) => {
        const native = s.lead_id ? nativeProfiles.get(s.lead_id) as Record<string, unknown> | undefined : undefined;
        const crm = crmSaleCustomer(s);
        return ({
        saleId: s.id,
        crmStage: s.crm_stage,
        leadId: s.lead_id,
        customerName: native?.customer_name || crm?.name || (!s.project_interest_id ? s.customer_name || s.customerName : '') || 'ลูกค้าไม่ระบุชื่อ',
        phone: native?.phone || crm?.phone || (!s.project_interest_id ? s.phone : '') || '',
        crmCustomerId: crm?.id || null,
        plotId: s.plot_id || s.plots?.id,
        plotName: s.plots?.plot_name || s.plot_id,
        projectName: s.plots?.project_name,
        stage: s.contract_status?.toLowerCase() === 'transferred' ? 'transferred'
          : s.contract_status?.toLowerCase() === 'contracted' ? 'contracted'
          : s.contract_status?.toLowerCase() === 'cancelled' ? 'cancelled'
          : 'booked',
        bookedAt: s.booked_at || null,
        recordedAt: s.created_at || null,
        updatedAt: s.updated_at || null,
        transferredAt: s.transferred_at,
        handoverAt: s.crm_handover_at || s.crm_handover_date || s.plots?.handover_completed_at || null,
        cancelledAt: s.cancelled_at,
        ownerName: s.agent_name || s.owner_name,
        salePrice: s.sale_price ?? s.plots?.selling_price,
        expectedTransferDate: customerExpectedTransferDay(s),
        importedHistory: s.imported_history || s.importedHistory
      }); });

      // 🚀 PERFORMANCE OPTIMIZATION: Build O(1) Lookup Maps to eliminate 3,000,000+ nested loop operations
      const cleanName = (name: string | null | undefined) =>
        (name || '').toLowerCase().replace(/^(นาย|นาง|นางสาว|คุณ)\s*/, '').trim();

      const salesByLeadId = new Map<string, any>();
      const ambiguousLeadSales = new Set<string>();
      allSalesRows.forEach(s => {
        if (!s.leadId || s.stage === 'cancelled') return;
        if (salesByLeadId.has(s.leadId)) ambiguousLeadSales.add(s.leadId);
        else salesByLeadId.set(s.leadId, s);
      });

      const plotsByCleanName = new Map<string, any>();
      const plotsByPlotKey = new Map<string, any>();
      if (combinedPlots && combinedPlots.length > 0) {
        combinedPlots.forEach((p: any) => {
          const cCust = cleanName(p.customer_name);
          const cTenant = cleanName(p.current_tenant_name);
          const cHigh = cleanName(p.highlight_note);
          if (cCust && !plotsByCleanName.has(cCust)) plotsByCleanName.set(cCust, p);
          if (cTenant && !plotsByCleanName.has(cTenant)) plotsByCleanName.set(cTenant, p);
          if (cHigh && !plotsByCleanName.has(cHigh)) plotsByCleanName.set(cHigh, p);

          // Plot key indices for exact plot matching (e.g. "ไอลิน 4-26")
          if (p.project_name && p.plot_name) plotsByPlotKey.set(`${p.project_name}-${p.plot_name}`.toLowerCase(), p);
          if (p.project_name && p.id) plotsByPlotKey.set(`${p.project_name}-${p.id}`.toLowerCase(), p);
          if (p.id) plotsByPlotKey.set(String(p.id).toLowerCase(), p);
        });
      }

      // Merge leads with sales and plots using O(1) lookups
      const mergedLeads: any[] = (leadsData || []).map((l: any) => ({
        ...l, leadId: l.id, sourceKind: 'lead',
        sales_owner: l.agent_name || l.sales_owner || l.created_by_agent || '',
      }));
      const matchedSaleIds = new Set<string>();
      const matchedPlotIds = new Set<string>();
      const existingLeadCleanNames = new Set<string>();

      mergedLeads.forEach(lead => {
        // Backfill plot from legacy 'interest' field if empty
        if (!lead.interested_plot_name && lead.interest && lead.interest !== 'Any' && lead.interest !== 'None') {
          const rawInterest = String(lead.interest).trim();
          const hyphenMatch = rawInterest.match(/\-([A-Za-z0-9\/_]+)$/);
          lead.interested_plot_name = hyphenMatch ? hyphenMatch[1].trim() : rawInterest;
        }

        const baseDeal = classifySalesDeal(lead);

        // Adjust display crm_status if status is Reserved / Booked / Transferred / Cancelled
        if (baseDeal.isRentalPending && (!lead.crm_status || lead.crm_status.includes('Follow-up'))) {
          lead.crm_status = RENTAL_PENDING_DISPLAY_LABEL;
        } else if (!baseDeal.isRentalPending && !baseDeal.isRentalActive && (lead.status === 'Reserved' || lead.status === 'Booked') && (!lead.crm_status || lead.crm_status.includes('Follow-up'))) {
          lead.crm_status = 'วางเงินจองแปลงแล้ว';
        } else if (!baseDeal.isRentalPending && !baseDeal.isRentalActive && lead.status === 'Transferred' && (!lead.crm_status || lead.crm_status.includes('Follow-up'))) {
          lead.crm_status = 'โอนกรรมสิทธิ์แล้ว';
        } else if (lead.status === 'Cancelled' && (!lead.crm_status || lead.crm_status === 'Lost — ยุติการซื้อ / ไม่จอง')) {
          lead.crm_status = 'Cancelled — ยกเลิกจอง';
        }

        const cleanLeadName = cleanName(lead.customer_name);
        if (cleanLeadName) existingLeadCleanNames.add(cleanLeadName);

        // Fast O(1) Match for Sales
        // Names and interested plots are not customer identity or a reviewed CRM link.
        const matchedSale = lead.id && !ambiguousLeadSales.has(lead.id) ? salesByLeadId.get(lead.id) : null;

        if (matchedSale) {
          matchedSaleIds.add(matchedSale.saleId);
          lead.saleId = matchedSale.leadId === lead.id ? matchedSale.saleId : null;
          lead.crmStage = matchedSale.crmStage;
          if (!lead.interested_plot_name && matchedSale.plotName) {
            lead.interested_plot_name = matchedSale.plotName;
          }
          if (!lead.project_name && matchedSale.projectName) {
            lead.project_name = matchedSale.projectName;
          }
          if (!lead.sales_owner && matchedSale.ownerName) {
            lead.sales_owner = matchedSale.ownerName;
          }
          if (matchedSale.bookedAt && !lead.booking_date) {
            lead.booking_date = matchedSale.bookedAt;
          }
          if (matchedSale.transferredAt && !lead.transferred_date) {
            lead.transferred_date = matchedSale.transferredAt;
          }
          if (matchedSale.handoverAt && !lead.handover_date) {
            lead.handover_date = matchedSale.handoverAt;
          }
          if (matchedSale.importedHistory?.transferredDate && !lead.transferred_date) {
            lead.transferred_date = matchedSale.importedHistory.transferredDate;
          }
          if (matchedSale.importedHistory?.bookedDate && !lead.booking_date) {
            lead.booking_date = matchedSale.importedHistory.bookedDate;
          }
          if (matchedSale.expectedTransferDate) {
            lead.expectedTransferDate = matchedSale.expectedTransferDate;
          }

          if (!baseDeal.isRentalPending && !baseDeal.isRentalActive) {
            if (matchedSale.stage === 'transferred') {
              lead.status = 'Transferred';
              lead.crm_status = 'โอนกรรมสิทธิ์แล้ว';
            } else if (matchedSale.stage === 'contracted') {
              lead.status = 'Contracted';
              lead.crm_status = 'ทำสัญญาแล้ว';
            } else if (matchedSale.stage === 'booked' && lead.status !== 'Transferred') {
              lead.status = 'Booked';
              lead.crm_status = 'วางเงินจองแปลงแล้ว';
            } else if (matchedSale.stage === 'cancelled') {
              lead.status = 'Cancelled';
              lead.crm_status = 'Cancelled — ยกเลิกจอง';
            }
            if (lead.saleId && getLeadStage(lead) === 'booked') {
              const progressLabel = salesDealStages.find(stage => stage.id === matchedSale.crmStage)?.label;
              if (progressLabel) lead.crm_status = progressLabel;
            }
          }
        }

        // Ensure expectedTransferDate is populated even if stored in lead notes / direct column
        if (!lead.expectedTransferDate) {
          lead.expectedTransferDate =
            extractExpectedTransferDate(lead.notes) ||
            (lead.expected_transfer_date ? customerBusinessDay(lead.expected_transfer_date) : null);
        }

        // Fast O(1) Match for Plots by name, tenant, or plot key
        const plotKey1 = lead.project_name && lead.interested_plot_name ? `${lead.project_name}-${lead.interested_plot_name}`.toLowerCase() : null;
        const plotKey2 = lead.interested_plot_name ? String(lead.interested_plot_name).toLowerCase() : null;
        const matchedPlot = (cleanLeadName ? plotsByCleanName.get(cleanLeadName) : null) ||
                            (plotKey1 ? plotsByPlotKey.get(plotKey1) : null) ||
                            (plotKey2 ? plotsByPlotKey.get(plotKey2) : null);

        if (matchedPlot) {
          matchedPlotIds.add(matchedPlot.id);
          if (matchedPlot.plot_name) matchedPlotIds.add(String(matchedPlot.plot_name));
          if (matchedPlot.project_name && matchedPlot.plot_name) {
            matchedPlotIds.add(`${matchedPlot.project_name}-${matchedPlot.plot_name}`.toLowerCase());
          }
          if (matchedPlot.project_name && matchedPlot.id) {
            matchedPlotIds.add(`${matchedPlot.project_name}-${matchedPlot.id}`.toLowerCase());
          }

          if (!lead.interested_plot_name) lead.interested_plot_name = matchedPlot.plot_name || matchedPlot.id;
          if (!lead.handover_date && getLeadStage(lead) === 'transferred' && matchedPlot.handover_completed_at) {
            lead.handover_date = matchedPlot.handover_completed_at;
          }
          // Occupancy belongs to the plot, not automatically to this interested Lead.
        }
      });

      // 7. Fast O(1) Synthesize leads for sales rows without prior lead record
      allSalesRows.forEach(s => {
        if (s.customerName && !matchedSaleIds.has(s.saleId)) {
          const cleanSaleCust = cleanName(s.customerName);
          if (s.saleId) {
            existingLeadCleanNames.add(cleanSaleCust);
            mergedLeads.push({
              id: s.saleId || `sale-${Math.random().toString(36).slice(2, 7)}`,
              sourceKind: 'sale', saleId: s.saleId, leadId: s.leadId || null, crmStage: s.crmStage,
              customer_name: s.customerName,
              phone: s.phone || '',
              project_name: s.projectName || '',
              interested_plot_name: s.plotName || s.plotId || '',
              status: s.stage === 'transferred' ? 'Transferred' : s.stage === 'contracted' ? 'Contracted' : s.stage === 'booked' ? 'Booked' : s.stage === 'cancelled' ? 'Cancelled' : 'Active',
              crm_status: s.stage === 'transferred' ? 'โอนกรรมสิทธิ์แล้ว' : s.stage === 'contracted' ? 'ทำสัญญาแล้ว' : s.stage === 'booked' ? 'วางเงินจองแปลงแล้ว' : s.stage === 'cancelled' ? 'Cancelled — ยกเลิกจอง' : 'กำลังติดตาม',
              sales_owner: s.ownerName || 'ทีมขาย',
              created_by_agent: s.ownerName || 'ทีมขาย',
              channel: 'Walk in',
              source: 'CRM Sales Record',
              sale_price: s.salePrice,
              booking_date: s.bookedAt || s.importedHistory?.bookedDate || null,
              transferred_date: s.transferredAt || s.importedHistory?.transferredDate || null,
              handover_date: s.handoverAt || null,
              expectedTransferDate: s.expectedTransferDate || null,
              created_at: s.recordedAt,
              updated_at: s.updatedAt,
              notes: s.importedHistory ? `[ประวัติการขายเดิม: แถวที่ ${s.importedHistory.sourceRow || '-'}]` : '',
              _isMergedSalesRecord: true
            });
          }
        }
      });

      // 8. Fast O(1) Synthesize rentals from plots with current_tenant_name (strictly excluding already matched plots/names)
      if (combinedPlots && combinedPlots.length > 0) {
        combinedPlots.forEach((p: any) => {
          const plotKey1 = p.project_name && p.plot_name ? `${p.project_name}-${p.plot_name}`.toLowerCase() : null;
          const plotKey2 = p.project_name && p.id ? `${p.project_name}-${p.id}`.toLowerCase() : null;
          const isPlotAlreadyMatched =
            matchedPlotIds.has(p.id) ||
            (p.plot_name && matchedPlotIds.has(String(p.plot_name))) ||
            (plotKey1 && matchedPlotIds.has(plotKey1)) ||
            (plotKey2 && matchedPlotIds.has(plotKey2));

          if (p.current_tenant_name && !isPlotAlreadyMatched) {
            const cleanTenant = cleanName(p.current_tenant_name);
            if (cleanTenant && !existingLeadCleanNames.has(cleanTenant)) {
              existingLeadCleanNames.add(cleanTenant);
              matchedPlotIds.add(p.id);
              mergedLeads.push({
                id: `rental-plot-${p.id}`,
                sourceKind: 'rental_plot', leadId: null, plotId: p.id,
                customer_name: p.current_tenant_name,
                phone: p.current_tenant_phone || '',
                project_name: p.project_name || '',
                interested_plot_name: p.plot_name || p.id,
                status: 'Rented',
                crm_status: 'สัญญาเช่า / เช่าออม',
                sales_owner: p.sales_owner || p.agent_name || 'ทีมขาย',
                created_by_agent: p.sales_owner || p.agent_name || 'ระบบเช่า',
                channel: 'Direct Rental',
                monthly_rent: p.monthly_rent,
                rental_program: p.rental_program,
                rental_start_date: p.lease_start_date || null,
                created_at: p.created_at || null,
                updated_at: p.updated_at || null
              });
            }
          }
        });
      }

      setLeads(mergedLeads);

      // The deployed users table identifies staff by username.
      const mappedOwners = usersData.filter((u: { role?: unknown }) => isSalesStaffRole(u.role)).map((u: { id: number; username: string }) => ({
        userId: String(u.id),
        displayName: u.username
      }));
      setSalesOwners(mappedOwners);

      if (cacheUserScope) {
        void writeDeviceSwrCache<MySalesWorkspaceCachePayload>('my_sales_workspace', cacheUserScope, 'all', {
          leads: mergedLeads,
          dbPlots: combinedPlots,
          salesOwners: mappedOwners,
        });
      }
    } catch (err: any) {
      if (version === fetchVersionRef.current) {
        console.error('Error fetching sales workspace data:', err);
        setLoadError('โหลดข้อมูลไม่สำเร็จ ข้อมูลเดิมที่แสดงอาจไม่ใช่ข้อมูลล่าสุด กรุณาลองใหม่');
      }
    } finally {
      if (version === fetchVersionRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [loadStartupData, cacheUserScope]);

  useEffect(() => {
    const requests = fetchVersionRef;
    let cancelled = false;
    void (async () => {
      if (cacheUserScope) {
        const cached = await readDeviceSwrCache<MySalesWorkspaceCachePayload>('my_sales_workspace', cacheUserScope, 'all');
        if (!cancelled && cached) {
          setLeads(cached.data.leads);
          if (cached.data.dbPlots.length > 0) setDbPlots(cached.data.dbPlots);
          setSalesOwners(cached.data.salesOwners);
          setIsLoading(false);
          void fetchData(true);
          return;
        }
      }
      if (!cancelled) void fetchData(false);
    })();
    return () => {
      cancelled = true;
      requests.current++;
    };
  }, [fetchData, myUsername, myUserId, currentUser?.role, cacheUserScope]);

  // Keep My Sales Hub in sync when SalesKanban or Dashboard updates sales/expected transfer dates
  useEffect(() => {
    const unsubscribe = subscribeToSalesSync(() => {
      fetchData(true);
    });
    return () => unsubscribe();
  }, [fetchData]);

  // Shared expected transfer date saver (same RPC & leads sync as SalesKanban)
  const handleUpdateExpectedTransferDate = useCallback(async (lead: any, newDate: string) => {
    if (!canWrite || !lead) return;
    const rowKey = String(lead.id || lead.saleId || lead.leadId || '');
    if (!rowKey || savingExpectedTransferIds.includes(rowKey)) return;

    setSavingExpectedTransferIds(prev => [...prev, rowKey]);
    try {
      const targetSaleId = lead.saleId || (lead.sourceKind === 'sale' ? lead.id : null);
      const targetLeadId = lead.leadId || (lead.sourceKind !== 'sale' ? lead.id : null);
      const result = await saveExpectedTransferDate({
        saleId: targetSaleId,
        leadId: targetLeadId,
        newDate,
        currentNotes: lead.notes,
      });

      setLeads(prev => prev.map(item =>
        String(item.id || '') === rowKey
          ? {
              ...item,
              expectedTransferDate: result.expectedTransferDate,
              notes: result.updatedNotes,
              saleId: result.saleId || item.saleId,
            }
          : item
      ));
      setNotice(
        result.expectedTransferDate
          ? `บันทึกวันคาดโอน (${result.expectedTransferDate}) สำหรับ ${lead.customer_name || 'ลูกค้า'} เรียบร้อย`
          : `ล้างวันคาดโอนสำหรับ ${lead.customer_name || 'ลูกค้า'} เรียบร้อย`
      );
    } catch (err) {
      console.error('Failed to update expected transfer date from MySalesWorkspace', err);
      appAlert(`บันทึกวันคาดโอนไม่สำเร็จ: ${formatExpectedTransferError(err)}`);
    } finally {
      setSavingExpectedTransferIds(prev => prev.filter(id => id !== rowKey));
    }
  }, [canWrite, savingExpectedTransferIds]);

  // Notice auto-dismiss
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [notice]);

  // Helper: check if a lead belongs to the current user
  const isMyLead = useCallback((lead: any) => {
    if (!lead) return false;
    const ownerName = lead.sales_owner || lead.salesOwner || lead.agent_name || lead.created_by_agent || '';
    const ownerId = lead.owner_user_id || lead.ownerUserId || '';

    if (myUserId && ownerId && String(ownerId) === String(myUserId)) return true;
    if (myUsername && ownerName.toLowerCase() === myUsername.toLowerCase()) return true;
    if (myDisplayName && ownerName.toLowerCase() === myDisplayName.toLowerCase()) return true;

    // Check normalized sales owner mapping (e.g. นางสาว ปวีณา มีวงศ์ <-> PIEW)
    const normOwner = normalizeSalesOwner(ownerName);
    const normMyUsername = normalizeSalesOwner(myUsername);
    const normMyDisplayName = normalizeSalesOwner(myDisplayName);

    if (normOwner && (normOwner === normMyUsername || normOwner === normMyDisplayName)) return true;

    // Partial Thai/English match
    const lowerOwner = ownerName.toLowerCase();
    const lowerMy = myUsername.toLowerCase();
    if (lowerOwner && lowerMy && (lowerOwner.includes(lowerMy) || lowerMy.includes(lowerOwner))) return true;

    // First name & stripped title match (e.g. ปวีณา in "นางสาว ปวีณา มีวงศ์")
    const cleanOwner = ownerName.replace(/^(นาย|นาง|นางสาว|คุณ)\s*/i, '').trim().toLowerCase();
    const cleanMy = myDisplayName.replace(/^(นาย|นาง|นางสาว|คุณ)\s*/i, '').trim().toLowerCase();
    if (cleanOwner && cleanMy && (cleanOwner.includes(cleanMy) || cleanMy.includes(cleanOwner))) return true;

    return false;
  }, [myUserId, myUsername, myDisplayName]);

  // Helper: extract plot name from lead fields, auto_status, notes, or plots table
  const getLeadPlotName = useCallback((lead: any): string | null => {
    if (!lead) return null;
    // 1. Direct fields
    if (lead.interested_plot_name && String(lead.interested_plot_name).trim()) {
      return String(lead.interested_plot_name).trim();
    }
    if (lead.interested_plot_id && String(lead.interested_plot_id).trim()) {
      return String(lead.interested_plot_id).trim();
    }

    // 2. Extract from legacy 'interest' field (e.g. "20", "ไอลิน 6-20", "ไอลิน 4-72", "4")
    if (lead.interest && String(lead.interest).trim() && lead.interest !== 'Any' && lead.interest !== 'None') {
      const rawInterest = String(lead.interest).trim();
      const hyphenMatch = rawInterest.match(/\-([A-Za-z0-9\/_]+)$/);
      return hyphenMatch ? hyphenMatch[1].trim() : rawInterest;
    }

    // 3. Extract from auto_status (e.g. "จองแปลง A01 (ไอลิน 6)")
    if (lead.auto_status) {
      const match = String(lead.auto_status).match(/แปลง\s*([A-Za-z0-9\-/_]+)/i);
      if (match && match[1]) return match[1].trim();
    }

    // 3. Extract from notes (e.g. "• โครงการ: ไอลิน 6 (แปลง A01)" or "แปลง A01")
    if (lead.notes) {
      const match = String(lead.notes).match(/แปลง\s*([A-Za-z0-9\-/_]+)/i);
      if (match && match[1]) return match[1].trim();
    }

    // 4. Match from dbPlots prop
    if (dbPlots && dbPlots.length > 0 && lead.customer_name) {
      const cleanCustomerName = String(lead.customer_name).toLowerCase().replace(/^(นาย|นาง|นางสาว|คุณ)\s*/, '').trim();
      if (cleanCustomerName) {
        const matchedPlot = dbPlots.find((p: any) => {
          const matchProj = !lead.project_name || p.project_name === lead.project_name || p.project === lead.project_name;
          if (!matchProj) return false;
          const highlight = (p.highlight_note || '').toLowerCase();
          const pCust = (p.customer_name || '').toLowerCase();
          const pTenant = (p.current_tenant_name || '').toLowerCase();
          return highlight.includes(cleanCustomerName) || pCust.includes(cleanCustomerName) || pTenant.includes(cleanCustomerName);
        });
        if (matchedPlot) {
          return matchedPlot.plot_name || matchedPlot.plot_number || matchedPlot.id;
        }
      }
    }

    return null;
  }, [dbPlots]);

  const isVisitedLead = useCallback((lead: any): boolean => {
    if (!lead) return false;
    if (lead.actual_visit_date) return true;
    const statusLower = String(lead.status || '').trim().toLowerCase();
    const autoStatusLower = String(lead.auto_status || '').trim().toLowerCase();
    return statusLower === 'visit' || autoStatusLower === 'เข้าชมแล้ว';
  }, []);

  const getStageCategory = useCallback((lead: any) => {
    const stage = getLeadStage(lead);
    if (stage === 'lost' && isCancelledBookingLead(lead)) return 'cancelled';
    if ((stage === 'active' || stage === 'appointment') && isVisitedLead(lead)) return 'visited';
    return stage;
  }, [isVisitedLead]);

  // Available Years list
  const availableYears = useMemo(() => {
    const yearsSet = new Set<number>();
    yearsSet.add(2026);
    yearsSet.add(2025);
    yearsSet.add(2024);
    leads.forEach(l => {
      const y = getItemYear(l);
      if (y && y >= 2020 && y <= 2030) {
        yearsSet.add(y);
      }
    });
    return Array.from(yearsSet).sort((a, b) => b - a);
  }, [leads, getItemYear]);

  // Filter Leads
  const baseFilteredLeads = useMemo(() => {
    return leads.filter(lead => {
      // Scope Filter (My Leads vs All)
      if (scopeMode === 'my_leads' && !isMyLead(lead)) {
        return false;
      }

      // Year Filter
      if (selectedYear !== 'all') {
        const itemYear = getItemYear(lead);
        const stage = getStageCategory(lead);
        const targetYearNum = selectedYear === 'unknown' ? null : parseInt(selectedYear, 10);

        // When viewing current year (2026), keep active pipeline leads and ongoing rental contracts visible so ongoing follow-ups are never lost.
        // For past years (e.g. 2025, 2024), strictly filter items matching that year.
        if ((selectedYear === '2026' || selectedYear === new Date().getFullYear().toString())
) {
          if (stage === 'active' || stage === 'appointment' || stage === 'visited' || stage === 'loan' || stage === 'rented' || classifySalesDeal(lead).isRentalPending) {
            // keep ongoing active pipeline and rental leads
          } else if (itemYear !== targetYearNum) {
            return false;
          }
        } else {
          if (itemYear !== targetYearNum) {
            return false;
          }
        }
      }

      // Project Filter
      if (selectedProject !== 'all' && lead.project_name !== selectedProject) {
        return false;
      }

      // Search Filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = lead.customer_name?.toLowerCase().includes(q);
        const matchPhone = lead.phone?.includes(q);
        const matchPlot = lead.interested_plot_name?.toLowerCase().includes(q) || lead.interested_plot_id?.toLowerCase().includes(q);
        const matchNotes = lead.notes?.toLowerCase().includes(q);
        if (!matchName && !matchPhone && !matchPlot && !matchNotes) return false;
      }

      return true;
    });
  }, [leads, scopeMode, isMyLead, selectedYear, selectedProject, searchQuery, getItemYear, getStageCategory]);

  const todayKey = bangkokToday();
  const isDue = useCallback((lead: any) => isDueSalesLead(lead, todayKey), [todayKey]);
  const isUpcoming = useCallback((lead: any) => isUpcomingSalesLead(lead, todayKey), [todayKey]);
  const filteredLeads = useMemo(() => {
    const list = baseFilteredLeads.filter(lead =>
      (viewMode === 'kanban' || selectedStage === 'all' || getStageCategory(lead) === selectedStage) &&
      (!actionFilter || (actionFilter === 'due' ? isDue(lead) : isUpcoming(lead)))
    );

    const parseTime = (dateStr: string | null | undefined): number => {
      if (!dateStr) return 0;
      try {
        const d = new Date(dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T'));
        if (isNaN(d.getTime())) return 0;
        if (d.getFullYear() > 2400) d.setFullYear(d.getFullYear() - 543);
        return d.getTime();
      } catch {
        return 0;
      }
    };

    return [...list].sort((a, b) => {
      const getNormalizedScore = (lead: any) => {
        // When viewing appointment stage: leads with appointment_date come first!
        if (selectedStage === 'appointment') {
          const appt = parseTime(lead.appointment_date);
          if (appt > 0) return 10000000000000 + appt;
        }

        // When viewing visited stage: prioritize actual_visit_date
        if (selectedStage === 'visited') {
          const visited = parseTime(lead.actual_visit_date || lead.contacted_date || lead.lead_date);
          if (visited > 0) return 10000000000000 + visited;
        }

        // When viewing booked stage: prioritize booking_date / booked_at
        if (selectedStage === 'booked') {
          const booked = parseTime(lead.booking_date || lead.booked_at || lead.bookedAt);
          if (booked > 0) return 10000000000000 + booked;
        }

        // When viewing transferred stage: prioritize transferred_date
        if (selectedStage === 'transferred') {
          const trans = parseTime(lead.transferred_date || lead.transferred_at || lead.transferredAt);
          if (trans > 0) return 10000000000000 + trans;
        }

        // General fallback: latest activity or lead_date / created_at
        const candidates = [
          parseTime(lead.appointment_date),
          parseTime(lead.actual_visit_date),
          parseTime(lead.booking_date || lead.booked_at || lead.bookedAt),
          parseTime(lead.transferred_date || lead.transferred_at || lead.transferredAt),
          parseTime(lead.contacted_date),
          parseTime(lead.lead_date),
          parseTime(lead.created_at || lead.createdAt)
        ];
        return Math.max(...candidates, 0);
      };

      return getNormalizedScore(b) - getNormalizedScore(a);
    });
  }, [baseFilteredLeads, viewMode, selectedStage, actionFilter, getStageCategory, isDue, isUpcoming]);

  // Today's Action Items & Metrics
  const myLeadsOnly = useMemo(() => leads.filter(isMyLead), [leads, isMyLead]);

  const metrics = useMemo(() => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const targetYearNum = ['all', 'unknown'].includes(selectedYear) ? null : parseInt(selectedYear, 10);

    const targetList = baseFilteredLeads;

    let dueFollowUpCount = 0;
    let upcomingVisitsCount = 0;
    let yearBookedCount = 0;
    let yearTransferredCount = 0;
    let activeRentedCount = 0;

    targetList.forEach(l => {
      const stage = getStageCategory(l);
      const itemYear = getItemYear(l);
      const matchYear = selectedYear === 'all' || itemYear === targetYearNum;

      if (isDue(l)) dueFollowUpCount++;
      if (isUpcoming(l)) upcomingVisitsCount++;

      // Year Booked
      if (stage === 'booked' && matchYear) {
        yearBookedCount++;
      }

      // Year Transferred
      if (stage === 'transferred' && matchYear) {
        yearTransferredCount++;
      }

      // Rented
      if (stage === 'rented') {
        activeRentedCount++;
      }
    });

    return {
      total: targetList.length,
      dueFollowUpCount,
      upcomingVisitsCount,
      yearBookedCount,
      yearTransferredCount,
      activeRentedCount
    };
  }, [baseFilteredLeads, selectedYear, getStageCategory, getItemYear, isDue, isUpcoming]);

  // Helper: list available (vacant) plots for a given project
  const getVacantPlotsForProject = useCallback((targetProj: string) => {
    if (!targetProj) return [];

    const occupiedPlotKeys = new Set<string>();
    leads.forEach(l => {
      if ((l.project_name || '') !== targetProj) return;
      const stage = getStageCategory(l);
      if (['booked', 'transferred', 'rented'].includes(stage)) {
        if (l.interested_plot_id) occupiedPlotKeys.add(String(l.interested_plot_id).trim());
        if (l.interested_plot_name) occupiedPlotKeys.add(String(l.interested_plot_name).trim());
      }
    });

    return (dbPlots || [])
      .filter((p: any) => {
        const pProj = p.project_name || p.project || '';
        if (pProj !== targetProj) return false;
        if (p.has_customer) return false;
        if (p.current_tenant_name || p.rental_program) return false;
        const saleSt = String(p.sale_status || '').toLowerCase();
        if (['transferred', 'sold', 'reserved', 'booked', 'rented', 'contracted'].includes(saleSt)) return false;
        const pId = String(p.id || '').trim();
        const pName = String(p.plot_name || '').trim();
        if ((pId && occupiedPlotKeys.has(pId)) || (pName && occupiedPlotKeys.has(pName))) return false;
        return true;
      })
      .sort((a: any, b: any) => {
        const labelA = String(a.plot_name || a.id || '');
        const labelB = String(b.plot_name || b.id || '');
        return labelA.localeCompare(labelB, 'th', { numeric: true });
      });
  }, [dbPlots, leads, getStageCategory]);

  // Available (vacant) plots for the selected project in the "Add New Lead" modal
  const availablePlotsForNewLead = useMemo(() => {
    const targetProj = newProject || projectNames[0] || '';
    return getVacantPlotsForProject(targetProj);
  }, [getVacantPlotsForProject, newProject, projectNames]);

  // Available (vacant) plots for the selected project in the "Edit Customer" modal
  const availablePlotsForEditLead = useMemo(() => {
    return getVacantPlotsForProject(editCustomerModal.projectName);
  }, [getVacantPlotsForProject, editCustomerModal.projectName]);

  const isEditDealPlotLocked = useCallback((lead: any): boolean => {
    if (!lead) return false;
    const stage = getStageCategory(lead);
    return (
      ['booked', 'transferred', 'rented'].includes(stage) ||
      Boolean(
        lead.saleId ||
        lead.active_rental_contract_id ||
        lead.booking_date ||
        lead.transferred_date ||
        lead.sourceKind === 'sale' ||
        lead.sourceKind === 'rental_plot'
      )
    );
  }, [getStageCategory]);

  // Create New Lead Handler
  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustomerName.trim()) return;

    setIsSavingLead(true);
    try {
      const now = new Date();
      const todayKeyNow = bangkokToday();
      const leadDay = /^\d{4}-\d{2}-\d{2}$/.test(newLeadDate) && newLeadDate <= todayKeyNow ? newLeadDate : todayKeyNow;
      const isBackdated = leadDay !== todayKeyNow;
      const leadTimestamp = isBackdated ? new Date(`${leadDay}T12:00:00+07:00`).toISOString() : now.toISOString();
      const timeStr = now.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      const backdateLabel = isBackdated
        ? `• วันที่ได้ Lead (ย้อนหลัง): ${new Date(`${leadDay}T12:00:00+07:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}\n`
        : '';
      const initialNote = `[${timeStr} 👤 บันทึก Lead ใหม่ โดย ${myDisplayName}]\n` + backdateLabel +
        (newNotes.trim() ? `• รายละเอียด: ${newNotes.trim()}` : '• สร้าง Lead ใหม่เข้าระบบ');

      const targetProjectName = newProject || (projectNames[0] || 'ไอลิน สันทราย 2');
      const matchedVacantPlot = newPlotName.trim()
        ? availablePlotsForNewLead.find((p: any) => (p.plot_name || p.id) === newPlotName.trim() || p.id === newPlotName.trim())
        : null;
      const isWalkInChannel = /^walk[\s-]*in$/i.test(String(newChannel || '').trim());

      const { data, error } = await supabase
        .from('leads')
        .insert([{
          customer_name: newCustomerName.trim(),
          phone: newPhone.trim() || null,
          project_name: targetProjectName,
          interested_plot_name: newPlotName.trim() || null,
          ...(matchedVacantPlot?.id ? { interested_plot_id: matchedVacantPlot.id } : {}),
          channel: newChannel,
          source: newChannel,
          status: isWalkInChannel ? 'Visit' : 'New',
          auto_status: isWalkInChannel ? 'เข้าชมแล้ว' : 'Lead เข้า',
          crm_status: isWalkInChannel ? 'Considering — กำลังพิจารณา / เปรียบเทียบ' : 'Follow-up — อยู่ระหว่างติดตาม',
          ...(isWalkInChannel ? { actual_visit_date: leadTimestamp } : {}),
          agent_name: myDisplayName,
          created_by_agent: myDisplayName,
          notes: initialNote,
          lead_date: leadTimestamp,
          created_at: leadTimestamp,
          updated_at: now.toISOString()
        }])
        .select()
        .single();

      if (error) throw error;
      if (!data?.id) throw new Error('ไม่ได้รับรหัสลูกค้าหลังบันทึก');

      if (typeof window !== 'undefined') {
        broadcastSalesSync({ type: 'customer_updated', leadId: data.id, timestamp: Date.now() });
      }
      setNotice(
        isWalkInChannel
          ? `บันทึก Lead Walk in "${newCustomerName.trim()}" และนับเข้าชมโครงการเรียบร้อยแล้ว!`
          : `บันทึก Lead ใหม่ "${newCustomerName.trim()}" สำเร็จเรียบร้อยแล้ว!`
      );
      setShowAddLeadModal(false);
      setNewCustomerName('');
      setNewPhone('');
      setNewPlotName('');
      setNewNotes('');
      setNewLeadDate(bangkokToday());
      fetchData(true);
    } catch (err: any) {
      console.error('Error creating lead:', err);
      appAlert('เกิดข้อผิดพลาดในการบันทึก Lead: ' + (err.message || ''));
    } finally {
      setIsSavingLead(false);
    }
  };

  const openFollowUp = (lead: any) => setFollowUpTarget({ customer: lead });
  const openAppointment = (lead: any) => setAppointmentTarget({
    customer: {
      ...lead,
      leadId: lead.leadId || lead.id,
      id: lead.id,
      name: lead.customer_name || lead.name,
      customer_name: lead.customer_name || lead.name,
    },
    initialInterest: {
      id: lead.interested_plot_id || lead.plot_id,
      projectName: lead.project_name,
      plotId: lead.interested_plot_id || lead.plot_id,
      ownerUserId: lead.owner_user_id || lead.ownerUserId,
    }
  });
  const openBooking = (lead: any) => {
    const deal = classifySalesDeal(lead);
    if (deal.isConflict) {
      setNotice('⚠️ ข้อมูลสถานะดีลขัดแย้ง กรุณาตรวจสอบข้อมูลก่อนทำรายการ');
      return;
    }
    if (deal.isRentalPending) {
      openRental(lead, 'contract');
      return;
    }
    if (deal.isRentalActive) {
      openRental(lead);
      return;
    }
    if (deal.isRentalEnded) return;
    if (lead.saleId || ['booked', 'transferred'].includes(getStageCategory(lead))) {
      setStatusTarget(lead);
      return;
    }
    if (!canWrite) return;
    setBookingTarget(lead);
  };
  const openRental = (lead: any, explicitMode?: 'booking' | 'contract') => {
    if (!canWrite) return;
    const deal = classifySalesDeal(lead);
    if (deal.isConflict) {
      setNotice('⚠️ ข้อมูลสถานะดีลขัดแย้ง กรุณาตรวจสอบข้อมูลก่อนทำรายการ');
      return;
    }
    if (deal.isRentalActive) {
      setRentalActionTarget(lead);
      return;
    }
    if (deal.isRentalPending) {
      setRentalTarget({
        lead,
        plotId: resolveCanonicalPlotId(lead, dbPlots),
        defaultMode: 'contract',
      });
      return;
    }
    if (deal.isRentalEnded) return;
    setRentalTarget({
      lead,
      plotId: resolveCanonicalPlotId(lead, dbPlots),
      defaultMode: explicitMode,
    });
  };
  const handleCancelRentalBooking = (lead: any) => {
    if (!canWrite) return;
    const deal = classifySalesDeal(lead);
    if (!deal.isRentalPending) return;
    const targetId = String(lead?.leadId || lead?.id || '');
    if (!targetId) return;
    setCancelRentalTarget(lead);
  };

  // Instant Check-in Visit Handler (records actual_visit_date directly from My Sales Hub)
  const handleCheckInLead = async (lead: any) => {
    const targetLeadId = lead?.leadId || (lead?.sourceKind === 'lead' ? lead?.id : null);
    if (!canWrite || !targetLeadId || lead?.actual_visit_date || checkingInLeadId) return;
    if (!(await appConfirm(`ยืนยันการเช็คอินเข้าชมโครงการสำหรับคุณ ${lead.customer_name}?`))) return;

    setCheckingInLeadId(targetLeadId);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const timeStr = now.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      const checkInNote = `[${timeStr} ✓ เช็คอินเข้าชมโครงการ โดย ${myDisplayName}]`;
      const updatedNotes = lead.notes ? `${checkInNote}\n${lead.notes}` : checkInNote;

      const patch = preserveLeadDealStage(lead, {
        actual_visit_date: nowIso,
        status: 'Visit',
        auto_status: 'เข้าชมแล้ว',
        crm_status: 'Considering — กำลังพิจารณา / เปรียบเทียบ',
        notes: updatedNotes,
        updated_at: nowIso,
      });

      const { error } = await supabase
        .from('leads')
        .update(patch)
        .eq('id', targetLeadId);

      if (error) throw error;

      setLeads(prev =>
        prev.map(item =>
          item.id === lead.id || item.leadId === targetLeadId
            ? { ...item, ...patch }
            : item
        )
      );
      if (typeof window !== 'undefined') {
        broadcastSalesSync({ type: 'customer_updated', leadId: targetLeadId, timestamp: Date.now() });
      }
      setNotice(`เช็คอินเข้าชมโครงการให้ "${lead.customer_name}" เรียบร้อยแล้ว!`);
      fetchData(true);
    } catch (err: any) {
      console.error('Error checking in lead:', err);
      appAlert('เช็คอินเข้าชมไม่สำเร็จ: ' + (err?.message || ''));
    } finally {
      setCheckingInLeadId(null);
    }
  };
  const openAddLead = () => setShowAddLeadModal(true);

  // ✏️ Edit Customer Info Handlers
  const extractLeadDateKey = (value: unknown): string => {
    if (!value) return '';
    const str = String(value).trim();
    if (!str) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    try {
      const d = new Date(str.includes('T') ? str : str.replace(' ', 'T'));
      if (isNaN(d.getTime())) return '';
      if (d.getFullYear() > 2400) d.setFullYear(d.getFullYear() - 543);
      return bangkokToday(d);
    } catch {
      return '';
    }
  };

  const handleOpenEditCustomer = (lead: any) => {
    setCustomerEditError(null);
    const currentDateKey = extractLeadDateKey(lead.lead_date || lead.created_at);
    const currentPlotName = getLeadPlotName(lead) || '';
    const currentChannel = lead.channel || lead.source || 'Facebook';
    const currentAgent = lead.agent_name || lead.sales_owner || lead.salesOwner || lead.created_by_agent || '';
    setEditCustomerModal({
      isOpen: true,
      lead,
      customerName: lead.customer_name || lead.customerName || '',
      phone: lead.phone || '',
      projectName: lead.project_name || '',
      plotName: currentPlotName,
      channel: currentChannel,
      leadDate: currentDateKey,
      initialLeadDate: currentDateKey,
      agentName: currentAgent,
      notes: lead.notes || '',
    });
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = editCustomerModal.lead;
    if (!target) return;

    const trimmedName = editCustomerModal.customerName.trim();
    const trimmedPhone = editCustomerModal.phone.trim();
    const trimmedProject = editCustomerModal.projectName.trim();
    const trimmedPlotName = editCustomerModal.plotName.trim();
    const trimmedChannel = editCustomerModal.channel.trim();
    const trimmedAgentName = editCustomerModal.agentName.trim();
    const trimmedLeadDate = editCustomerModal.leadDate.trim();
    const nextNotes = editCustomerModal.notes;

    if (!trimmedName) {
      setCustomerEditError('กรุณากรอกชื่อ-นามสกุลลูกค้า');
      return;
    }

    setIsSavingCustomer(true);
    setCustomerEditError(null);

    try {
      const nowIso = new Date().toISOString();
      const targetLeadId = target.leadId || (target.sourceKind === 'lead' ? target.id : null);
      const targetSaleId = target.saleId || (target.sourceKind === 'sale' ? target.id : null);
      const oldName = target.customer_name || target.customerName || '';
      const plotLocked = isEditDealPlotLocked(target);

      const matchedEditPlot = !plotLocked && trimmedPlotName
        ? (dbPlots || []).find((p: any) => {
            const pProj = p.project_name || p.project || '';
            if (trimmedProject && pProj && pProj !== trimmedProject) return false;
            return (p.plot_name || p.id) === trimmedPlotName || p.id === trimmedPlotName;
          })
        : null;

      const dateChanged = Boolean(
        trimmedLeadDate &&
        /^\d{4}-\d{2}-\d{2}$/.test(trimmedLeadDate) &&
        trimmedLeadDate !== editCustomerModal.initialLeadDate
      );
      const nextLeadTimestamp = dateChanged ? new Date(`${trimmedLeadDate}T12:00:00+07:00`).toISOString() : undefined;

      // 1. Update leads table if leadId exists
      const leadPatch: Record<string, any> = {
        customer_name: trimmedName,
        phone: trimmedPhone || null,
        notes: nextNotes,
        updated_at: nowIso,
      };
      if (trimmedChannel) {
        leadPatch.channel = trimmedChannel;
        leadPatch.source = trimmedChannel;
      }
      if (trimmedAgentName) {
        leadPatch.agent_name = trimmedAgentName;
      }
      if (nextLeadTimestamp) {
        leadPatch.lead_date = nextLeadTimestamp;
      }
      if (!plotLocked) {
        leadPatch.project_name = trimmedProject || null;
        leadPatch.interested_plot_name = trimmedPlotName || null;
        leadPatch.interested_plot_id = trimmedPlotName ? (matchedEditPlot?.id || null) : null;
      }

      if (targetLeadId) {
        const { error: leadErr } = await supabase
          .from('leads')
          .update(leadPatch)
          .eq('id', targetLeadId);
        if (leadErr) throw leadErr;

        // Also sync customer_voices if present for this lead
        try {
          const fromVoices = supabase.from('customer_voices');
          if (typeof fromVoices?.update === 'function') {
            await fromVoices
              .update({ customer_name: trimmedName, phone: trimmedPhone || null })
              .eq('lead_id', targetLeadId);
          }
        } catch {
          // optional survey table
        }
      }

      // 2. Update sales table if saleId exists
      if (targetSaleId) {
        try {
          const fromSales = supabase.from('sales');
          if (typeof fromSales?.update === 'function') {
            await fromSales
              .update({
                customer_name: trimmedName,
                phone: trimmedPhone || null,
                updated_at: nowIso,
              })
              .eq('id', targetSaleId);
          }
        } catch (saleErr) {
          console.warn('Sales customer_name update notice:', saleErr);
        }
      }

      // 3. Update rental contracts if any active contract matches this lead
      if (targetLeadId) {
        try {
          const fromRc = supabase.from('rental_contracts');
          if (typeof fromRc?.update === 'function') {
            await fromRc
              .update({
                tenant_name: trimmedName,
                tenant_phone: trimmedPhone || null,
                updated_at: nowIso,
              })
              .eq('lead_id', targetLeadId)
              .in('status', ['Active', 'PendingContract']);
          }
        } catch (rcErr) {
          console.warn('Rental contracts update notice:', rcErr);
        }
      }

      // 4. Update plots table ONLY if this customer actually holds a booked/transferred/rented plot
      const resolvedPlotId = target.plotId || target.interested_plot_id;
      const resolvedPlotName = getLeadPlotName(target);

      const matchedPlot = plotLocked
        ? (dbPlots || []).find((p: any) =>
            (resolvedPlotId && (p.id === resolvedPlotId || String(p.id) === String(resolvedPlotId))) ||
            (resolvedPlotName && (
              (!target.project_name || p.project_name === target.project_name || p.project === target.project_name) &&
              (p.plot_name === resolvedPlotName || p.plot_number === resolvedPlotName || p.id === resolvedPlotName)
            ))
          )
        : null;

      const plotToUpdateId = plotLocked
        ? (matchedPlot?.id || (resolvedPlotId && !String(resolvedPlotId).includes('/') ? resolvedPlotId : null))
        : null;

      if (plotToUpdateId) {
        try {
          const plotPatch: any = {};
          if (target.sourceKind === 'rental_plot' || target.status === 'Rented') {
            plotPatch.current_tenant_name = trimmedName;
            plotPatch.current_tenant_phone = trimmedPhone || null;
          } else {
            plotPatch.customer_name = trimmedName;
            plotPatch.customer_phone = trimmedPhone || null;
            if (matchedPlot?.highlight_note && matchedPlot.highlight_note.startsWith('จอง:')) {
              plotPatch.highlight_note = `จอง: ${trimmedName}`;
            }
          }
          const fromPlots = supabase.from('plots');
          if (typeof fromPlots?.update === 'function') {
            await fromPlots.update(plotPatch).eq('id', plotToUpdateId);
          }
        } catch (plotErr) {
          console.warn('Plots customer update notice:', plotErr);
        }
      }

      // 5. Optimistically update local leads state
      setLeads(prevLeads =>
        prevLeads.map(item => {
          const isMatch =
            item.id === target.id ||
            (targetLeadId && item.leadId === targetLeadId) ||
            (targetSaleId && item.saleId === targetSaleId);
          if (isMatch) {
            return {
              ...item,
              customer_name: trimmedName,
              customerName: trimmedName,
              phone: trimmedPhone,
              ...(trimmedChannel ? { channel: trimmedChannel, source: trimmedChannel } : {}),
              ...(trimmedAgentName ? { agent_name: trimmedAgentName, sales_owner: trimmedAgentName } : {}),
              ...(nextLeadTimestamp ? { lead_date: nextLeadTimestamp } : {}),
              ...(!plotLocked ? {
                project_name: trimmedProject || null,
                interested_plot_name: trimmedPlotName || null,
                interested_plot_id: trimmedPlotName ? (matchedEditPlot?.id || null) : null,
              } : {}),
              notes: nextNotes,
              updated_at: nowIso,
            };
          }
          return item;
        })
      );

      // 6. Update local dbPlots if plot was updated
      if (plotToUpdateId) {
        setDbPlots(prevPlots =>
          prevPlots.map(p => {
            if (p.id === plotToUpdateId) {
              return {
                ...p,
                ...(target.sourceKind === 'rental_plot' || target.status === 'Rented'
                  ? { current_tenant_name: trimmedName, current_tenant_phone: trimmedPhone || null }
                  : { customer_name: trimmedName, customer_phone: trimmedPhone || null }),
              };
            }
            return p;
          })
        );
      }

      // 7. Dispatch cross-view sync event
      try {
        window.dispatchEvent(
          new CustomEvent('buildtrack:sales_sync', {
            detail: {
              type: 'customer_updated',
              leadId: targetLeadId,
              saleId: targetSaleId,
              oldName,
              customerName: trimmedName,
              phone: trimmedPhone,
            },
          })
        );
      } catch (e) {
        // ignore
      }

      setNotice(`อัปเดตข้อมูลลูกค้าเป็น "${trimmedName}" สำเร็จเรียบร้อยแล้ว`);
      setEditCustomerModal(emptyEditCustomerModal);

      // 8. Re-fetch in background
      fetchData(true);
    } catch (err: any) {
      console.error('Error updating customer name/phone:', err);
      setCustomerEditError(err?.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูลลูกค้า');
    } finally {
      setIsSavingCustomer(false);
    }
  };

  // Quick Change Lead Stage Handler
  const handleQuickStatusChange = async (leadId: string, newCrmStatus: string, stageLabel: string) => {
    try {
      const now = new Date();
      const timeStr = now.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

      const lead = leads.find(l => l.id === leadId);
      const updatedNotes = `[${timeStr} 🔄 ปรับสถานะเป็น "${stageLabel}" โดย ${myDisplayName}]\n` + (lead?.notes || '');

      const { error } = await supabase
        .from('leads')
        .update({
          crm_status: newCrmStatus,
          status: stageLabel,
          notes: updatedNotes,
          updated_at: now.toISOString()
        })
        .eq('id', leadId);

      if (error) throw error;
      // Log to status_history so Project Map timeline and reporting reflect this transition
      try {
        const canonicalStatus = parseStageFromNoteText(stageLabel) || parseStageFromNoteText(newCrmStatus) || stageToKanbanStatus(stageLabel) || stageLabel;
        const histRows: any[] = [{
          entity_type: 'lead',
          entity_id: leadId,
          old_status: lead?.status || null,
          new_status: canonicalStatus,
          changed_by: `${myDisplayName} (${stageLabel})`,
          created_at: now.toISOString()
        }];
        if (lead?.saleId) {
          histRows.push({
            entity_type: 'sale',
            entity_id: lead.saleId,
            old_status: lead?.status || null,
            new_status: canonicalStatus,
            changed_by: `${myDisplayName} (${stageLabel})`,
            created_at: now.toISOString()
          });
        }
        await supabase.from('status_history').insert(histRows);
      } catch (histErr) {
        console.warn('Could not record status_history in MySalesWorkspace:', histErr);
      }

      setNotice(`ปรับสถานะลูกค้าเป็น "${stageLabel}" แล้ว`);
      fetchData(true);
    } catch (err: any) {
      console.error('Error updating status:', err);
    }
  };

  return (
    <div className="w-full min-h-screen bg-slate-50 flex flex-col space-y-5 pb-16">

      {/* 🌟 1. Top Personal Header Banner */}
      <div className="bg-white border-b border-slate-200/90 shadow-2xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">

            {/* Left User & Title */}
            <div className="flex items-center gap-3">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors cursor-pointer shrink-0"
                  title="กลับหน้าหลัก"
                >
                  <ArrowRight size={18} className="rotate-180" />
                </button>
              )}

              <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-amber-500 via-orange-500 to-amber-600 flex items-center justify-center text-white font-black shadow-md shadow-amber-500/20 shrink-0">
                <Award size={22} />
              </div>

              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base sm:text-lg font-black text-slate-900 tracking-tight flex items-center gap-1.5">
                    พื้นที่ทำงานของฉัน (My Sales Hub)
                  </h1>
                  <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[10px] font-black text-amber-800">
                    ✨ {myDisplayName}
                  </span>
                </div>
                <p className="text-xs text-slate-500 font-medium">
                  โฟกัสลูกค้าในความดูแล จัดการการจอง โอนกรรมสิทธิ์ เช่า และติดตามผลการขาย
                </p>
              </div>
            </div>

            {/* Right Controls & Scope Toggle */}
            <div className="flex items-center gap-2.5 flex-wrap">
              {/* Scope Switcher: My Leads vs All Team Leads */}
              <div className="bg-slate-100 p-1 rounded-xl flex items-center border border-slate-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setScopeMode('my_leads')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    scopeMode === 'my_leads'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <User size={13} className={scopeMode === 'my_leads' ? 'text-amber-600' : 'text-slate-400'} />
                  ลูกค้าของฉัน ({myLeadsOnly.length})
                </button>
                <button
                  type="button"
                  onClick={() => setScopeMode('all_leads')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    scopeMode === 'all_leads'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Building size={13} className={scopeMode === 'all_leads' ? 'text-blue-600' : 'text-slate-400'} />
                  ลูกค้าทั้งหมดในทีม ({leads.length})
                </button>
              </div>

              {/* View Switcher: Table vs Kanban */}
              <div className="bg-slate-100 p-1 rounded-xl flex items-center border border-slate-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="มุมมองตาราง (Table View)"
                >
                  <Table size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('kanban')}
                  className={`p-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    viewMode === 'kanban' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="มุมมองการ์ดบอร์ด (Kanban View)"
                >
                  <LayoutGrid size={16} />
                </button>
              </div>

              {/* Refresh Button */}
              <button
                type="button"
                onClick={() => fetchData(true)}
                disabled={isRefreshing}
                className="p-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
                title="รีเฟรชข้อมูล"
              >
                <RefreshCw size={16} className={isRefreshing ? 'animate-spin text-amber-600' : ''} />
              </button>

              {/* Admin Data Hub Button (Excel Import & Export) - Admin Only */}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowAdminDataModal(true)}
                  className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer transition-all active:scale-95"
                  title="ศูนย์นำเข้าและส่งออกข้อมูลลูกค้า (เฉพาะ Admin)"
                >
                  <FileText size={14} className="text-amber-400" />
                  <span>จัดการ Excel (Admin)</span>
                </button>
              )}

              {/* Add Lead Button */}
              <button
                type="button"
                onClick={openAddLead}
                className="px-3.5 py-2 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm shadow-orange-500/20 cursor-pointer transition-all active:scale-95"
              >
                <Plus size={15} />
                + เพิ่ม Lead ใหม่
              </button>
            </div>

          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 w-full space-y-5">

        {loadError && (
          <div role="alert" className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-bold text-rose-900 flex items-center justify-between gap-2">
            <span>{loadError}</span>
            <button type="button" disabled={isLoading || isRefreshing} onClick={() => fetchData(true)} className="shrink-0 underline disabled:opacity-50">ลองใหม่</button>
          </div>
        )}

        {/* Notice Alert */}
        {notice && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs font-bold text-emerald-900 flex items-center justify-between gap-2 shadow-2xs animate-in fade-in">
            <span className="flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              {notice}
            </span>
            <button type="button" onClick={() => setNotice(null)} className="text-emerald-700 hover:text-emerald-900">
              <X size={14} />
            </button>
          </div>
        )}

        {/* 📊 2. Today's Action & Metric Highlight Cards (5 Cards) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">

          {/* Card 1: ต้องโทรตามวันนี้ */}
          <button type="button" aria-pressed={actionFilter === 'due'}
            onClick={() => { setSelectedStage('all'); setActionFilter(actionFilter === 'due' ? null : 'due'); }}
            className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs hover:border-amber-400 transition-all cursor-pointer text-left flex items-center justify-between"
          >
            <div>
              <span className="text-[11px] font-bold text-slate-500 block">🔴 ต้องโทรตามวันนี้</span>
              <span className="text-xl sm:text-2xl font-black text-slate-800">{metrics.dueFollowUpCount}</span>
              <span className="text-[10px] text-slate-400 block mt-0.5">ถึงกำหนดติดตาม</span>
            </div>
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold shrink-0">
              <PhoneCall size={18} />
            </div>
          </button>

          {/* Card 2: นัดหมายเข้าชมโครงการ */}
          <button type="button" aria-pressed={actionFilter === 'upcoming'}
            onClick={() => { setSelectedStage('all'); setActionFilter(actionFilter === 'upcoming' ? null : 'upcoming'); }}
            className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs hover:border-purple-400 transition-all cursor-pointer text-left flex items-center justify-between"
          >
            <div>
              <span className="text-[11px] font-bold text-slate-500 block">📅 นัดชมโครงการ</span>
              <span className="text-xl sm:text-2xl font-black text-purple-700">{metrics.upcomingVisitsCount}</span>
              <span className="text-[10px] text-slate-400 block mt-0.5">นัดหมายที่จะถึง</span>
            </div>
            <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold shrink-0">
              <CalendarDays size={18} />
            </div>
          </button>

          {/* Card 3: ยอดจอง */}
          <div

            className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs transition-all flex items-center justify-between"
          >
            <div>
              <span className="text-[11px] font-bold text-slate-500 block">
                🏷️ ยอดจอง ({selectedYear === 'all' ? 'รวม' : selectedYear})
              </span>
              <span className="text-xl sm:text-2xl font-black text-amber-600">{metrics.yearBookedCount}</span>
              <span className="text-[10px] text-slate-400 block mt-0.5">ปิดการจองสำเร็จ</span>
            </div>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold shrink-0">
              <Tag size={18} />
            </div>
          </div>

          {/* Card 4: ยอดโอนกรรมสิทธิ์ */}
          <div

            className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs transition-all flex items-center justify-between"
          >
            <div>
              <span className="text-[11px] font-bold text-slate-500 block">
                🏡 โอนสำเร็จ ({selectedYear === 'all' ? 'รวม' : selectedYear})
              </span>
              <span className="text-xl sm:text-2xl font-black text-emerald-700">{metrics.yearTransferredCount}</span>
              <span className="text-[10px] text-slate-400 block mt-0.5">โอนกรรมสิทธิ์แล้ว</span>
            </div>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold shrink-0">
              <Home size={18} />
            </div>
          </div>

          {/* Card 5: สัญญาเช่า / เช่าออม */}
          <div

            className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs transition-all flex items-center justify-between col-span-2 sm:col-span-1"
          >
            <div>
              <span className="text-[11px] font-bold text-slate-500 block">🔑 สัญญาเช่า / เช่าออม</span>
              <span className="text-xl sm:text-2xl font-black text-teal-700">{metrics.activeRentedCount}</span>
              <span className="text-[10px] text-slate-400 block mt-0.5">สัญญาเช่าที่ดำเนินอยู่</span>
            </div>
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center font-bold shrink-0">
              <Key size={18} />
            </div>
          </div>

        </div>

        {/* 🔍 3. Filters Bar: Year + Project + Search + Stage Pills */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs space-y-3">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">

            {/* Year Selector */}
            <div className="w-full sm:w-44">
              <div className="relative">
                <Calendar size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <select
                  value={selectedYear}
                  onChange={e => setSelectedYear(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:outline-none appearance-none cursor-pointer"
                >
                  <option value="2026">📅 ปี 2026 (ปีปัจจุบัน)</option>
                  <option value="2025">📅 ปี 2025 (ปีก่อนหน้า)</option>
                  <option value="2024">📅 ปี 2024 (ปีก่อนหน้า)</option>
                  {availableYears.filter(y => y !== 2026 && y !== 2025 && y !== 2024).map(y => (
                    <option key={y} value={String(y)}>📅 ปี {y}</option>
                  ))}
                  <option value="unknown">📅 ไม่มีวันที่เดิมระบุปี</option>
                  <option value="all">🌐 ทุกปี (ประวัติรวมทั้งหมด)</option>
                </select>
                <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              </div>
            </div>

            {/* Project Selector */}
            <div className="w-full sm:w-56">
              <div className="relative">
                <Building size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <select
                  value={selectedProject}
                  onChange={e => setSelectedProject(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:outline-none appearance-none cursor-pointer"
                >
                  <option value="all">🏢 ทุกโครงการ ({projectNames.length})</option>
                  {projectNames.map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
                <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              </div>
            </div>

            {/* Search Input */}
            <div className="w-full sm:flex-1 relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="🔍 ค้นหาชื่อลูกค้า, เบอร์โทร, แปลงที่สนใจ หรือโน้ต..."
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X size={13} />
                </button>
              )}
            </div>

          </div>

          {/* Stage Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-1 scrollbar-none">
            {STAGES.map(st => {
              const count = leads.filter(l => {
                if (scopeMode === 'my_leads' && !isMyLead(l)) return false;
                if (selectedProject !== 'all' && l.project_name !== selectedProject) return false;

                // Year filtering for pill count
                if (selectedYear !== 'all') {
                  const itemYear = getItemYear(l);
                  const stage = getStageCategory(l);
                  const targetYearNum = selectedYear === 'unknown' ? null : parseInt(selectedYear, 10);
                  if (selectedYear === '2026' || selectedYear === new Date().getFullYear().toString()) {
                    if (stage === 'active' || stage === 'appointment' || stage === 'visited' || stage === 'loan' || stage === 'rented' || classifySalesDeal(l).isRentalPending) {
                      // include ongoing active and rental leads
                    } else if (itemYear !== targetYearNum) {
                      return false;
                    }
                  } else if (itemYear !== targetYearNum) {
                    return false;
                  }
                }

                if (st.id === 'all') return true;
                return getStageCategory(l) === st.id;
              }).length;

              const isSelected = selectedStage === st.id;

              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => { setSelectedStage(st.id); setActionFilter(null); }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border cursor-pointer ${
                    isSelected
                      ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {st.label} <span className={`ml-1 text-[10px] px-1.5 py-0.2 rounded-full font-black ${isSelected ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-500'}`}>{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 📋 4. Content Area: Table vs Kanban */}
        {isLoading ? (
          <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center space-y-3">
            <Loader2 size={32} className="animate-spin text-amber-500 mx-auto" />
            <p className="text-xs font-bold text-slate-500">กำลังโหลดข้อมูลลูกค้า...</p>
          </div>
        ) : loadError && filteredLeads.length === 0 ? null : filteredLeads.length === 0 ? (
          <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center space-y-3">
            <User size={40} className="text-slate-300 mx-auto" />
            <h3 className="text-sm font-bold text-slate-700">ไม่พบข้อมูลลูกค้าตามเงื่อนไขที่เลือก</h3>
            <p className="text-xs text-slate-400">
              {scopeMode === 'my_leads'
                ? 'คุณยังไม่มี Lead ที่ตรงกับตัวกรองนี้ ลองกดปุ่ม "+ เพิ่ม Lead ใหม่" เพื่อเพิ่มลูกค้าเข้าระบบ'
                : 'ไม่พบรายการ Lead ที่ตรงกับการค้นหา'}
            </p>
            <button
              type="button"
              onClick={openAddLead}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus size={14} /> + เพิ่ม Lead ของฉัน
            </button>
          </div>
        ) : viewMode === 'table' ? (
          /* =========================================================
             TABLE VIEW
          ========================================================= */
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4">ลูกค้า / เบอร์โทร</th>
                    <th className="py-3 px-4">โครงการ & แปลง</th>
                    <th className="py-3 px-4">ช่องทาง</th>
                    <th className="py-3 px-4">ผู้ดูแล</th>
                    <th className="py-3 px-4">สถานะการขาย</th>
                    {(selectedStage === 'booked' || selectedStage === 'transferred') && (
                      <th className="py-3 px-4 whitespace-nowrap">วันคาดโอน</th>
                    )}
                    <th className="py-3 px-4 text-center">การจัดการ / บันทึก</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
                  {filteredLeads.map((lead, idx) => {
                    const stage = getStageCategory(lead);
                    const deal = classifySalesDeal(lead);
                    const isMine = isMyLead(lead);
                    const plotName = getLeadPlotName(lead);
                    const canStartDeal = !deal.isConflict && !deal.isRentalPending && !deal.isRentalActive && !deal.isRentalEnded && canStartSalesDeal(lead);
                    const isCancellingThisRental = cancellingRentalLeadId === String(lead.leadId || lead.id || '');

                    return (
                      <tr key={lead.id || idx} className="hover:bg-amber-50/30 transition-colors">

                        {/* Customer Info */}
                        <td className="py-3 px-4">
                          <div className="flex items-start gap-2.5">
                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black shrink-0 ${
                              isMine ? 'bg-amber-100 text-amber-900 border border-amber-200' : 'bg-slate-100 text-slate-600'
                            }`}>
                              {lead.customer_name?.charAt(0) || 'L'}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-900 block text-xs">
                                  {lead.customer_name}
                                </span>
                                {canWrite && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditCustomer(lead)}
                                    className="text-slate-400 hover:text-amber-600 p-0.5 hover:bg-amber-50 rounded transition-colors inline-flex items-center"
                                    title="แก้ไขชื่อและเบอร์โทรลูกค้า"
                                  >
                                    <Edit3 size={12} />
                                  </button>
                                )}
                              </div>
                              {lead.phone ? (
                                <a
                                  href={`tel:${lead.phone}`}
                                  className="text-[11px] font-semibold text-blue-600 hover:underline inline-flex items-center gap-1 mt-0.5"
                                >
                                  <Phone size={11} /> {lead.phone}
                                </a>
                              ) : (
                                <span className="text-[10px] text-slate-400">ไม่มีเบอร์โทร</span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Project & Plot */}
                        <td className="py-3 px-4">
                          <span className="font-bold text-slate-800 block text-xs">
                            {lead.project_name || '-'}
                          </span>
                          {plotName ? (
                            <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border mt-0.5 ${
                              stage === 'transferred' ? 'text-emerald-800 bg-emerald-50 border-emerald-200' :
                              stage === 'booked' ? 'text-amber-800 bg-amber-50 border-amber-200' :
                              stage === 'cancelled' ? 'text-orange-800 bg-orange-50 border-orange-200' :
                              'text-blue-800 bg-blue-50 border-blue-200'
                            }`}>
                              <Tag size={10} /> แปลง {plotName}
                            </span>
                          ) : stage === 'booked' ? (
                            <span className="text-[10px] text-amber-800">⚠️ ยังไม่ระบุแปลง</span>
                          ) : (
                            <span className="text-[10px] text-slate-400">ยังไม่ระบุแปลง</span>
                          )}
                        </td>

                        {/* Channel */}
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold border border-slate-200">
                            {lead.channel || lead.source || 'Walk in'}
                          </span>
                        </td>

                        {/* Sales Owner */}
                        <td className="py-3 px-4">
                          <span className={`text-xs font-bold flex items-center gap-1 ${
                            isMine ? 'text-amber-800' : 'text-slate-600'
                          }`}>
                            <User size={12} className={isMine ? 'text-amber-600' : 'text-slate-400'} />
                            {lead.sales_owner || lead.salesOwner || lead.agent_name || 'ทีมขาย'}
                            {isMine && <span className="text-[9px] bg-amber-100 text-amber-800 px-1 py-0.2 rounded font-black">คุณ</span>}
                          </span>
                        </td>

                        {/* CRM Status */}
                        <td className="py-3 px-4">
                          <div className="space-y-1">
                            <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black inline-block border ${
                              deal.isConflict ? 'bg-rose-100 text-rose-900 border-rose-300' :
                              deal.isRentalPending ? 'bg-cyan-100 text-cyan-900 border-cyan-300' :
                              deal.isRentalActive ? 'bg-teal-100 text-teal-900 border-teal-300' :
                              stage === 'transferred' ? 'bg-emerald-100 text-emerald-900 border-emerald-300' :
                              stage === 'booked' ? 'bg-amber-100 text-amber-900 border-amber-300' :
                              stage === 'rented' ? 'bg-teal-100 text-teal-900 border-teal-300' :
                              stage === 'appointment' ? 'bg-purple-100 text-purple-900 border-purple-300' :
                              stage === 'visited' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                              stage === 'loan' ? 'bg-indigo-100 text-indigo-900 border-indigo-300' :
                              stage === 'cancelled' ? 'bg-orange-100 text-orange-900 border-orange-300' :
                              stage === 'lost' ? 'bg-rose-100 text-rose-900 border-rose-300' :
                              'bg-blue-100 text-blue-900 border-blue-300'
                            }`}>
                              {deal.isConflict
                                ? '⚠️ ข้อมูลสถานะดีลขัดแย้ง'
                                : deal.isRentalPending
                                  ? RENTAL_PENDING_DISPLAY_LABEL
                                  : stage === 'transferred'
                                    ? (salesDealStageOf(lead) === 'handover' ? '🏡 ส่งมอบบ้านแล้ว' : '🏡 โอนกรรมสิทธิ์แล้ว')
                                    : (lead.crm_status || lead.status || 'กำลังติดตาม')}
                            </span>
                            {lead.transferred_date && (
                              <span className="text-[10px] text-emerald-700 font-bold block flex items-center gap-1">
                                <CheckCircle size={10} /> โอน: {String(lead.transferred_date).split('T')[0]}
                              </span>
                            )}
                            {lead.handover_date && (
                              <span className="text-[10px] text-sky-700 font-bold block flex items-center gap-1">
                                <Key size={10} /> รับมอบ: {String(lead.handover_date).split('T')[0]}
                              </span>
                            )}
                            {lead.actual_visit_date && stage !== 'transferred' && (
                              <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md font-bold inline-flex items-center gap-1 shadow-2xs">
                                <Check size={11} className="text-emerald-600 shrink-0" />
                                <span>เข้าชมแล้ว: {formatAppointmentDate(lead.actual_visit_date)}</span>
                              </span>
                            )}
                            {lead.appointment_date && !lead.actual_visit_date && stage !== 'transferred' && (
                              <span className="text-[10px] text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-md font-bold inline-flex items-center gap-1 shadow-2xs">
                                <Calendar size={11} className="text-purple-600 shrink-0" />
                                <span>นัดดู: {formatAppointmentDate(lead.appointment_date)}</span>
                              </span>
                            )}
                            {selectedStage !== 'booked' && selectedStage !== 'transferred' && deal.isPurchaseFlow && (stage === 'booked' || stage === 'transferred') && (
                              <div className="pt-1 flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-bold text-blue-700 whitespace-nowrap">คาดโอน:</span>
                                {canWrite ? (
                                  <ExpectedTransferDateControl
                                    value={lead.expectedTransferDate || ''}
                                    ariaLabel={`วันคาดโอนของ ${lead.customer_name || plotName || lead.id}`}
                                    saving={savingExpectedTransferIds.includes(String(lead.id || lead.saleId || lead.leadId || ''))}
                                    compact
                                    onSave={(newDate) => handleUpdateExpectedTransferDate(lead, newDate)}
                                  />
                                ) : (
                                  <span className="text-[11px] font-semibold text-slate-600">{lead.expectedTransferDate || '-'}</span>
                                )}
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Expected Transfer Date Column (shown on วางจองแล้ว & โอนกรรมสิทธิ์แล้ว tabs) */}
                        {(selectedStage === 'booked' || selectedStage === 'transferred') && (
                          <td className="py-3 px-4 whitespace-nowrap">
                            {deal.isPurchaseFlow && !deal.isRentalPending && !deal.isRentalActive ? (
                              canWrite ? (
                                <ExpectedTransferDateControl
                                  value={lead.expectedTransferDate || ''}
                                  ariaLabel={`วันคาดโอนของ ${lead.customer_name || plotName || lead.id}`}
                                  saving={savingExpectedTransferIds.includes(String(lead.id || lead.saleId || lead.leadId || ''))}
                                  onSave={(newDate) => handleUpdateExpectedTransferDate(lead, newDate)}
                                />
                              ) : (
                                <span className="text-xs font-semibold text-slate-600">{lead.expectedTransferDate || '-'}</span>
                              )
                            ) : (
                              <span className="text-xs text-slate-400">-</span>
                            )}
                          </td>
                        )}

                        {/* Actions */}
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">

                            {/* Follow up modal button */}
                            <button
                              type="button"
                              onClick={() => openFollowUp(lead)}
                              className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                              disabled={!canWrite || !lead.leadId} title="บันทึกผลการโทร / ติดตาม"
                            >
                              <PhoneCall size={12} className="text-blue-600" />
                              ติดตาม
                            </button>

                            {/* Quick Check-in button for unvisited leads */}
                            {canWrite && Boolean(lead.leadId) && canStartDeal && !lead.actual_visit_date && (
                              <button
                                type="button"
                                onClick={() => handleCheckInLead(lead)}
                                disabled={checkingInLeadId === lead.leadId}
                                className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors shadow-2xs disabled:opacity-60"
                                title="ยืนยันว่าลูกค้าเข้าชมโครงการแล้ว (นับเป็นยอดเข้าชมทันที)"
                              >
                                {checkingInLeadId === lead.leadId ? (
                                  <Loader2 size={12} className="animate-spin text-emerald-600" />
                                ) : (
                                  <Check size={12} className="text-emerald-600" />
                                )}
                                เช็คอิน
                              </button>
                            )}

                            {/* Appointment button */}
                            {canWrite && canStartDeal && (
                              <button
                                type="button"
                                onClick={() => openAppointment(lead)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors shadow-2xs border ${
                                  lead.appointment_date
                                    ? 'bg-purple-50 hover:bg-purple-100 text-purple-800 border-purple-200'
                                    : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                                }`}
                                title={lead.appointment_date ? `มีนัดดู: ${formatAppointmentDate(lead.appointment_date)} (คลิกเพื่อแก้ไข/ดูนัด)` : 'บันทึกนัดหมายเข้าชมโครงการ'}
                              >
                                <Calendar size={12} className={lead.appointment_date ? 'text-purple-600' : 'text-indigo-600'} />
                                {lead.appointment_date ? 'นัดดูแล้ว' : 'นัดชม'}
                              </button>
                            )}

                            {canWrite && canStartDeal && <>
                              <button type="button" onClick={() => openBooking(lead)} className="px-2.5 py-1 bg-amber-50 border border-amber-200 rounded-lg text-[11px] font-bold">จองแปลง</button>
                              <button type="button" onClick={() => openRental(lead)} className="px-2.5 py-1 bg-teal-50 border border-teal-200 rounded-lg text-[11px] font-bold">เช่า</button>
                            </>}
                            {deal.isPurchaseFlow && (['booked', 'transferred'].includes(stage) || Boolean(lead.saleId)) && (
                              <button type="button" onClick={() => setStatusTarget(lead)} className="px-2.5 py-1 bg-amber-50 border border-amber-200 rounded-lg text-[11px] font-bold">{salesDealActionLabel(lead, canWrite)}</button>
                            )}
                            {canWrite && deal.isRentalPending && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openRental(lead, 'contract')}
                                  className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white border border-blue-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                                >
                                  <FileText size={12} /> {RENTAL_SIGN_CONTRACT_BUTTON_LABEL}
                                </button>
                                {Boolean(lead.leadId) && (
                                  <button
                                    type="button"
                                    disabled={isCancellingThisRental}
                                    onClick={() => handleCancelRentalBooking(lead)}
                                    className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                                  >
                                    {isCancellingThisRental ? 'กำลังยกเลิก...' : 'ยกเลิกจองเช่า'}
                                  </button>
                                )}
                              </>
                            )}
                            {canWrite && deal.isRentalActive && (
                              <button type="button" onClick={() => setRentalActionTarget(lead)} className="px-2.5 py-1 bg-teal-50 border border-teal-200 rounded-lg text-[11px] font-bold">จัดการสัญญาเช่า</button>
                            )}
                          </div>
                        </td>

                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* =========================================================
             KANBAN BOARD VIEW (Horizontal Scrollable)
          ========================================================= */
          <div className="flex gap-4 overflow-x-auto pb-4 items-start scrollbar-thin">

            {/* Column 1: สนใจ & กำลังติดตาม */}
            <div className="bg-slate-100/90 rounded-2xl p-3 border border-slate-200 space-y-3 min-w-[280px] w-72 shrink-0">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200">
                <span className="text-xs font-black text-blue-900 flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-500"></span>
                  🔥 กำลังติดตาม (Follow-up)
                </span>
                <span className="text-[11px] font-black text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full">
                  {filteredLeads.filter(l => getStageCategory(l) === 'active').length}
                </span>
              </div>

              <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-0.5">
                {filteredLeads.filter(l => getStageCategory(l) === 'active').map(lead => (
                  <LeadKanbanCard
                    key={lead.id}
                    lead={lead}
                    isMine={isMyLead(lead)}
                    plotName={getLeadPlotName(lead)}
                    stage="active"
                    canWrite={canWrite} onBook={() => openBooking(lead)}
                    onFollowUp={() => openFollowUp(lead)}
                    onAppointment={() => openAppointment(lead)}
                    onCheckIn={() => handleCheckInLead(lead)}
                    isCheckingIn={checkingInLeadId === lead.leadId}
                    onRent={() => openRental(lead)}
                    onQuickStatus={(status, label) => handleQuickStatusChange(lead.id, status, label)}
                    onEditCustomer={() => handleOpenEditCustomer(lead)}
                  />
                ))}
              </div>
            </div>

            {/* Column 2: นัดหมายเข้าชมโครงการ */}
            <div className="bg-slate-100/90 rounded-2xl p-3 border border-slate-200 space-y-3 min-w-[280px] w-72 shrink-0">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200">
                <span className="text-xs font-black text-purple-900 flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-purple-500"></span>
                  📅 นัดชมโครงการ (Appointment)
                </span>
                <span className="text-[11px] font-black text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full">
                  {filteredLeads.filter(l => getStageCategory(l) === 'appointment').length}
                </span>
              </div>

              <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-0.5">
                {filteredLeads.filter(l => getStageCategory(l) === 'appointment').map(lead => (
                  <LeadKanbanCard
                    key={lead.id}
                    lead={lead}
                    isMine={isMyLead(lead)}
                    plotName={getLeadPlotName(lead)}
                    stage="appointment"
                    canWrite={canWrite} onBook={() => openBooking(lead)}
                    onFollowUp={() => openFollowUp(lead)}
                    onAppointment={() => openAppointment(lead)}
                    onCheckIn={() => handleCheckInLead(lead)}
                    isCheckingIn={checkingInLeadId === lead.leadId}
                    onRent={() => openRental(lead)}
                    onQuickStatus={(status, label) => handleQuickStatusChange(lead.id, status, label)}
                    onEditCustomer={() => handleOpenEditCustomer(lead)}
                  />
                ))}
              </div>
            </div>

            {/* Column 2.5: เข้าชมโครงการแล้ว (Visited) */}
            <div className="bg-emerald-50/70 rounded-2xl p-3 border border-emerald-200/80 space-y-3 min-w-[280px] w-72 shrink-0">
              <div className="flex items-center justify-between pb-1 border-b border-emerald-200/80">
                <span className="text-xs font-black text-emerald-900 flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                  ✅ เข้าชมแล้ว (Visited)
                </span>
                <span className="text-[11px] font-black text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                  {filteredLeads.filter(l => getStageCategory(l) === 'visited').length}
                </span>
              </div>

              <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-0.5">
                {filteredLeads.filter(l => getStageCategory(l) === 'visited').map(lead => (
                  <LeadKanbanCard
                    key={lead.id}
                    lead={lead}
                    isMine={isMyLead(lead)}
                    plotName={getLeadPlotName(lead)}
                    stage="visited"
                    canWrite={canWrite} onBook={() => openBooking(lead)}
                    onFollowUp={() => openFollowUp(lead)}
                    onAppointment={() => openAppointment(lead)}
                    onCheckIn={() => handleCheckInLead(lead)}
                    isCheckingIn={checkingInLeadId === lead.leadId}
                    onRent={() => openRental(lead)}
                    onQuickStatus={(status, label) => handleQuickStatusChange(lead.id, status, label)}
                    onEditCustomer={() => handleOpenEditCustomer(lead)}
                  />
                ))}
              </div>
            </div>

            {/* Column 3: ยื่นกู้ & พิจารณา */}
            <div className="bg-slate-100/90 rounded-2xl p-3 border border-slate-200 space-y-3 min-w-[280px] w-72 shrink-0">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200">
                <span className="text-xs font-black text-indigo-900 flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-500"></span>
                  🏦 ยื่นกู้ / พิจารณา (Loan)
                </span>
                <span className="text-[11px] font-black text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded-full">
                  {filteredLeads.filter(l => getStageCategory(l) === 'loan').length}
                </span>
              </div>

              <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-0.5">
                {filteredLeads.filter(l => getStageCategory(l) === 'loan').map(lead => (
                  <LeadKanbanCard
                    key={lead.id}
                    lead={lead}
                    isMine={isMyLead(lead)}
                    plotName={getLeadPlotName(lead)}
                    stage="loan"
                    canWrite={canWrite} onBook={() => openBooking(lead)}
                    onFollowUp={() => openFollowUp(lead)}
                    onAppointment={() => openAppointment(lead)}
                    onCheckIn={() => handleCheckInLead(lead)}
                    isCheckingIn={checkingInLeadId === lead.leadId}
                    onRent={() => openRental(lead)}
                    onQuickStatus={(status, label) => handleQuickStatusChange(lead.id, status, label)}
                    onEditCustomer={() => handleOpenEditCustomer(lead)}
                  />
                ))}
              </div>
            </div>

            {/* Column 4: วางจองแล้ว (Booked) */}
            <div className="bg-slate-100/90 rounded-2xl p-3 border border-slate-200 space-y-3 min-w-[280px] w-72 shrink-0">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200">
                <span className="text-xs font-black text-amber-900 flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                  🏷️ วางจองแล้ว (Booked)
                </span>
                <span className="text-[11px] font-black text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                  {filteredLeads.filter(l => getStageCategory(l) === 'booked').length}
                </span>
              </div>

              <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-0.5">
                {filteredLeads.filter(l => getStageCategory(l) === 'booked').map(lead => (
                  <LeadKanbanCard
                    key={lead.id}
                    lead={lead}
                    isMine={isMyLead(lead)}
                    plotName={getLeadPlotName(lead)}
                    stage="booked"
                    canWrite={canWrite} onBook={() => openBooking(lead)}
                    onFollowUp={() => openFollowUp(lead)}
                    onRent={() => openRental(lead, classifySalesDeal(lead).isRentalPending ? 'contract' : undefined)}
                    onCancelRentalBooking={() => handleCancelRentalBooking(lead)}
                    isCancellingRental={cancellingRentalLeadId === String(lead.leadId || lead.id || '')}
                    onQuickStatus={(status, label) => handleQuickStatusChange(lead.id, status, label)}
                    onEditCustomer={() => handleOpenEditCustomer(lead)}
                    onUpdateExpectedTransfer={(newDate) => handleUpdateExpectedTransferDate(lead, newDate)}
                    isSavingExpectedTransfer={savingExpectedTransferIds.includes(String(lead.id || lead.saleId || lead.leadId || ''))}
                  />
                ))}
              </div>
            </div>

            {/* Column 5: โอนกรรมสิทธิ์สำเร็จ (Transferred & Won) */}
            <div className="bg-emerald-50/80 rounded-2xl p-3 border border-emerald-200 space-y-3 min-w-[280px] w-72 shrink-0">
              <div className="flex items-center justify-between pb-1 border-b border-emerald-200">
                <span className="text-xs font-black text-emerald-900 flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                  🏡 โอนกรรมสิทธิ์สำเร็จ (Won)
                </span>
                <span className="text-[11px] font-black text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                  {filteredLeads.filter(l => getStageCategory(l) === 'transferred').length}
                </span>
              </div>

              <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-0.5">
                {filteredLeads.filter(l => getStageCategory(l) === 'transferred').map(lead => (
                  <LeadKanbanCard
                    key={lead.id}
                    lead={lead}
                    isMine={isMyLead(lead)}
                    plotName={getLeadPlotName(lead)}
                    stage="transferred"
                    canWrite={canWrite} onBook={() => openBooking(lead)}
                    onFollowUp={() => openFollowUp(lead)}
                    onRent={() => openRental(lead)}
                    onQuickStatus={(status, label) => handleQuickStatusChange(lead.id, status, label)}
                    onEditCustomer={() => handleOpenEditCustomer(lead)}
                    onUpdateExpectedTransfer={(newDate) => handleUpdateExpectedTransferDate(lead, newDate)}
                    isSavingExpectedTransfer={savingExpectedTransferIds.includes(String(lead.id || lead.saleId || lead.leadId || ''))}
                  />
                ))}
              </div>
            </div>

            {/* Column 6: สัญญาเช่า / เช่าออม (Rented) */}
            <div className="bg-teal-50/80 rounded-2xl p-3 border border-teal-200 space-y-3 min-w-[280px] w-72 shrink-0">
              <div className="flex items-center justify-between pb-1 border-b border-teal-200">
                <span className="text-xs font-black text-teal-900 flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-teal-500"></span>
                  🔑 สัญญาเช่า / เช่าออม
                </span>
                <span className="text-[11px] font-black text-teal-800 bg-teal-100 px-2 py-0.5 rounded-full">
                  {filteredLeads.filter(l => getStageCategory(l) === 'rented').length}
                </span>
              </div>

              <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-0.5">
                {filteredLeads.filter(l => getStageCategory(l) === 'rented').map(lead => (
                  <LeadKanbanCard
                    key={lead.id}
                    lead={lead}
                    isMine={isMyLead(lead)}
                    plotName={getLeadPlotName(lead)}
                    stage="rented"
                    canWrite={canWrite} onBook={() => openBooking(lead)}
                    onFollowUp={() => openFollowUp(lead)}
                    onRent={() => openRental(lead)}
                    onQuickStatus={(status, label) => handleQuickStatusChange(lead.id, status, label)}
                    onEditCustomer={() => handleOpenEditCustomer(lead)}
                  />
                ))}
              </div>
            </div>

            {filteredLeads.some(l => getStageCategory(l) === 'cancelled') && (
              <div
                role="region"
                aria-label="ลูกค้ายกเลิกจอง"
                className={`bg-orange-50/80 rounded-2xl p-3 border border-orange-200 space-y-3 min-w-[280px] w-72 shrink-0 ${selectedStage === 'cancelled' ? 'order-first' : ''}`}
              >
                <div className="flex items-center justify-between pb-1 border-b border-orange-200">
                  <span className="text-xs font-black text-orange-900 flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-orange-500"></span>
                    🚫 ยกเลิกจอง
                  </span>
                  <span className="text-[11px] font-black text-orange-800 bg-orange-100 px-2 py-0.5 rounded-full">
                    {filteredLeads.filter(l => getStageCategory(l) === 'cancelled').length}
                  </span>
                </div>
                <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-0.5">
                  {filteredLeads.filter(l => getStageCategory(l) === 'cancelled').map(lead => (
                    <LeadKanbanCard
                      key={lead.id}
                      lead={lead}
                      isMine={isMyLead(lead)}
                      plotName={getLeadPlotName(lead)}
                      stage="cancelled"
                      canWrite={canWrite} onBook={() => openBooking(lead)}
                      onFollowUp={() => openFollowUp(lead)}
                      onRent={() => openRental(lead)}
                      onQuickStatus={(status, label) => handleQuickStatusChange(lead.id, status, label)}
                    onEditCustomer={() => handleOpenEditCustomer(lead)}
                    />
                  ))}
                </div>
              </div>
            )}

            {filteredLeads.some(l => getStageCategory(l) === 'lost') && (
              <div
                role="region"
                aria-label="ลูกค้ายุติการซื้อ"
                className={`bg-rose-50/80 rounded-2xl p-3 border border-rose-200 space-y-3 min-w-[280px] w-72 shrink-0 ${selectedStage === 'lost' ? 'order-first' : ''}`}
              >
                <div className="flex items-center justify-between pb-1 border-b border-rose-200">
                  <span className="text-xs font-black text-rose-900 flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
                    ❌ ยุติการซื้อ
                  </span>
                  <span className="text-[11px] font-black text-rose-800 bg-rose-100 px-2 py-0.5 rounded-full">
                    {filteredLeads.filter(l => getStageCategory(l) === 'lost').length}
                  </span>
                </div>
                <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-0.5">
                  {filteredLeads.filter(l => getStageCategory(l) === 'lost').map(lead => (
                    <LeadKanbanCard
                      key={lead.id}
                      lead={lead}
                      isMine={isMyLead(lead)}
                      plotName={getLeadPlotName(lead)}
                      stage="lost"
                      canWrite={canWrite} onBook={() => openBooking(lead)}
                      onFollowUp={() => openFollowUp(lead)}
                      onRent={() => openRental(lead)}
                      onQuickStatus={(status, label) => handleQuickStatusChange(lead.id, status, label)}
                    onEditCustomer={() => handleOpenEditCustomer(lead)}
                    />
                  ))}
                </div>
              </div>
            )}

          </div>
        )}

      </div>

      {/* =========================================================
          MODALS
      ========================================================= */}

      {/* 1. Modal: เพิ่ม Lead ใหม่ */}
      {showAddLeadModal && (
        <SalesOverlay className="fixed inset-0 z-[400] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-lg overflow-hidden animate-in zoom-in-95">

            <div className="flex items-center justify-between p-5 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center font-black">
                  <Plus size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-800">เพิ่ม Lead ลูกค้าใหม่</h3>
                  <p className="text-xs text-slate-500 font-medium">บันทึกชื่อลูกค้าและกำหนดตนเองเป็นผู้ดูแลอัตโนมัติ</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddLeadModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateLead} className="p-5 space-y-4">

              {/* Sales Owner Badge */}
              <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200 text-xs font-bold text-amber-900 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <User size={14} className="text-amber-600" />
                  พนักงานขายผู้ดูแล: <strong>{myDisplayName}</strong> (คุณ)
                </span>
                <span className="text-[10px] bg-amber-200/80 px-2 py-0.5 rounded-full font-black text-amber-900">
                  Auto-Assigned
                </span>
              </div>

              <div>
                <label htmlFor="new-lead-date" className="block text-xs font-bold text-slate-700 mb-1">
                  วันที่ได้ Lead <span className="text-rose-500">*</span>
                  {newLeadDate && newLeadDate < bangkokToday() && (
                    <span className="ml-2 text-[10px] bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-black">บันทึกย้อนหลัง</span>
                  )}
                </label>
                <input
                  id="new-lead-date"
                  type="date"
                  required
                  value={newLeadDate}
                  max={bangkokToday()}
                  onChange={e => setNewLeadDate(e.target.value)}
                  className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ชื่อ-นามสกุล ลูกค้า <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newCustomerName}
                  onChange={e => setNewCustomerName(e.target.value)}
                  placeholder="เช่น คุณสมชาย รักดี"
                  className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">เบอร์โทรศัพท์</label>
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={e => setNewPhone(e.target.value)}
                    placeholder="08x-xxx-xxxx"
                    className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ช่องทางที่ติดต่อ</label>
                  <select
                    value={newChannel}
                    onChange={e => setNewChannel(e.target.value)}
                    className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="Facebook">Facebook</option>
                    <option value="Line OA">Line OA</option>
                    <option value="Walk in">Walk in</option>
                    <option value="โทร">โทรศัพท์</option>
                    <option value="TikTok">TikTok</option>
                    <option value="Lemon8">Lemon8</option>
                    <option value="Referral">คนแนะนำ (Referral)</option>
                  </select>
                  {/^walk[\s-]*in$/i.test(String(newChannel || '').trim()) && (
                    <p className="mt-1 text-[10px] font-bold text-emerald-700 flex items-center gap-1">
                      <Check size={11} className="shrink-0" /> นับเป็นการเข้าชมโครงการ (Visit) ให้อัตโนมัติทันที
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">โครงการที่สนใจ</label>
                  <select
                    value={newProject}
                    onChange={e => {
                      setNewProject(e.target.value);
                      setNewPlotName('');
                    }}
                    className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500"
                  >
                    {projectNames.map(p => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    แปลงที่เล็งไว้ (ถ้ามี)
                    <span className="ml-1 text-[10px] font-semibold text-emerald-700">
                      (ว่าง {availablePlotsForNewLead.length} แปลง)
                    </span>
                  </label>
                  <select
                    value={newPlotName}
                    onChange={e => setNewPlotName(e.target.value)}
                    className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="">-- ยังไม่ระบุแปลง --</option>
                    {availablePlotsForNewLead.map((p: any) => {
                      const plotLabel = p.plot_name || p.id;
                      const houseType = p.house_types?.type_name ? ` • ${p.house_types.type_name}` : '';
                      return (
                        <option key={p.id} value={plotLabel}>
                          แปลง {plotLabel} (ว่าง{houseType})
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">บันทึกเบื้องต้น / ความต้องการลูกค้า</label>
                <textarea
                  rows={3}
                  value={newNotes}
                  onChange={e => setNewNotes(e.target.value)}
                  placeholder="เช่น ลูกค้าสนใจบ้าน 3 นอน งบ 2.8 ล้าน กำลังเช็คบูโร..."
                  className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddLeadModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={isSavingLead || !newCustomerName.trim()}
                  className="px-5 py-2 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {isSavingLead ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  บันทึก Lead ใหม่
                </button>
              </div>

            </form>

          </div>
        </SalesOverlay>
      )}

      {/* 2. Modal: จองแปลง (CentralLeadBookingModal) */}
      {bookingTarget && (
        <CentralLeadBookingModal
          isOpen={true}
          onClose={() => setBookingTarget(null)}
          customer={bookingTarget}
          initialInterest={{
            projectName: bookingTarget.project_name,
            plotId: bookingTarget.interested_plot_name || bookingTarget.interested_plot_id
          }}
          projects={projectNames}
          salesOwners={salesOwners}
          currentUser={currentUser}
          onSaved={(msg) => {
            setNotice(msg);
            setBookingTarget(null);
            fetchData(true);
          }}
        />
      )}

      {/* 3. Modal: บันทึกติดตาม (CentralLeadFollowUpModal) */}
      {followUpTarget && (
        <CentralLeadFollowUpModal
          isOpen={true}
          onClose={() => setFollowUpTarget(null)}
          customer={followUpTarget.customer}
          projects={projectNames}
          salesOwners={salesOwners}
          currentUser={currentUser}
          currentUserRole={currentUser?.role}
          currentUserId={String(currentUser?.id || currentUser?.username || '')}
          onSaved={(msg) => {
            setNotice(msg);
            setFollowUpTarget(null);
            fetchData(true);
          }}
        />
      )}

      {/* 4. Modal: นัดหมายเข้าชมโครงการ (CentralVisitAppointmentModal) */}
      {appointmentTarget && (
        <CentralVisitAppointmentModal
          isOpen={true}
          onClose={() => setAppointmentTarget(null)}
          customer={appointmentTarget.customer}
          initialInterest={appointmentTarget.initialInterest}
          projects={projectNames}
          salesOwners={salesOwners}
          currentUser={currentUser}
          currentUserRole={currentUser?.role}
          currentUserId={String(currentUser?.id || currentUser?.username || '')}
          onSaved={(msg) => {
            setNotice(msg);
            setAppointmentTarget(null);
            fetchData(true);
          }}
        />
      )}

      {/* 5. Modal: สัญญาเช่า (RentalContractModal) */}
      {rentalTarget && (
        <RentalContractModal
          isOpen={true}
          onClose={() => setRentalTarget(null)}
          lead={rentalTarget.lead}
          plotId={rentalTarget.plotId}
          projectName={rentalTarget.lead.project_name}
          defaultMode={rentalTarget.defaultMode}
          salesOwners={salesOwners}
          user={currentUser}
          onSaved={() => {
            setNotice(`บันทึกสัญญาเช่าเรียบร้อยแล้ว`);
            setRentalTarget(null);
            fetchData(true);
          }}
        />
      )}

      {statusTarget && <SalesDealStatusModal key={myUserId + ':' + currentUser?.role + ':' + statusTarget.id} lead={statusTarget} currentUser={currentUser} onClose={() => setStatusTarget(null)} onSaved={msg => { setNotice(msg); setStatusTarget(null); fetchData(true); }} />}
      {rentalActionTarget && <RentalActionModal key={myUserId + ':' + rentalActionTarget.id} isOpen onClose={() => setRentalActionTarget(null)} lead={rentalActionTarget.sourceKind === 'rental_plot' ? null : rentalActionTarget} plot={rentalActionTarget.sourceKind === 'rental_plot' ? { id: rentalActionTarget.plotId, project_name: rentalActionTarget.project_name } : null} contractId={rentalActionTarget.active_rental_contract_id} user={currentUser} onSaved={() => { setRentalActionTarget(null); setNotice('อัปเดตสัญญาเช่าแล้ว'); fetchData(true); }} />}
      <CancelRentalBookingModal
        isOpen={Boolean(cancelRentalTarget)}
        lead={cancelRentalTarget}
        actorId={myDisplayName || myUsername || myUserId || 'Sales'}
        actorRole={currentUser?.role}
        canManage={canWrite}
        onClose={() => setCancelRentalTarget(null)}
        onCompleted={result => {
          if (result.message) setNotice(result.message);
          if (result.shouldRefresh) fetchData(true);
        }}
        onReloadRequired={result => {
          if (result.message) setNotice(result.message);
          fetchData(true);
        }}
      />
      {/* 6. Modal: Admin Customer Import & Export */}
      {showAdminDataModal && (
        <AdminCustomerImportExportModal
          isOpen={true}
          onClose={() => setShowAdminDataModal(false)}
          currentUser={currentUser}
          projects={projectNames}
          plots={dbPlots}
          allLeads={leads}
          onImportComplete={(msg) => {
            setNotice(msg);
            setShowAdminDataModal(false);
            fetchData(true);
          }}
        />
      )}

      {/* 7. Modal: แก้ไขข้อมูลลูกค้า */}
      {editCustomerModal.isOpen && editCustomerModal.lead && (() => {
        const plotLocked = isEditDealPlotLocked(editCustomerModal.lead);
        const editProjectOptions = Array.from(
          new Set([
            ...projectNames,
            ...(editCustomerModal.projectName ? [editCustomerModal.projectName] : []),
          ])
        );
        const baseChannelOptions = ['Facebook', 'Line OA', 'Line ส่วนตัว', 'Walk in', 'โทร', 'TikTok', 'Youtube', 'Lemon8', 'Billboard', 'Referral', 'Other'];
        const editChannelOptions = Array.from(
          new Set([
            ...baseChannelOptions,
            ...(editCustomerModal.channel ? [editCustomerModal.channel] : []),
          ])
        );
        const editOwnerOptions = Array.from(
          new Set([
            ...salesOwners.map(o => o.displayName).filter(Boolean),
            ...(myDisplayName ? [myDisplayName] : []),
            ...(editCustomerModal.agentName ? [editCustomerModal.agentName] : []),
          ])
        );
        const currentPlotInVacant = availablePlotsForEditLead.some(
          (p: any) => (p.plot_name || p.id) === editCustomerModal.plotName || p.id === editCustomerModal.plotName
        );
        const hasLeadRecord = Boolean(
          editCustomerModal.lead.leadId || editCustomerModal.lead.sourceKind === 'lead'
        );

        return (
          <SalesOverlay className="fixed inset-0 z-[400] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
            <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95">

              <div className="flex items-center justify-between p-5 border-b border-slate-100 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center font-black">
                    <Edit3 size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-800">แก้ไขข้อมูลลูกค้า</h3>
                    <p className="text-xs text-slate-500 font-medium">แก้ไขชื่อ เบอร์โทร โครงการ แปลงที่สนใจ ช่องทาง และรายละเอียดอื่นๆ</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSavingCustomer}
                  onClick={() => setEditCustomerModal(prev => ({ ...prev, isOpen: false }))}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 disabled:opacity-50"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveCustomer} className="p-5 space-y-4 overflow-y-auto flex-1">
                {customerEditError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center gap-2">
                    <AlertCircle size={16} className="shrink-0 text-rose-500" />
                    <span>{customerEditError}</span>
                  </div>
                )}

                {/* 1. Name & Phone */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="edit-customer-name" className="block text-xs font-bold text-slate-700 mb-1">
                      ชื่อ-นามสกุล ลูกค้า <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="edit-customer-name"
                      type="text"
                      required
                      autoFocus
                      disabled={isSavingCustomer}
                      value={editCustomerModal.customerName}
                      onChange={e => setEditCustomerModal(prev => ({ ...prev, customerName: e.target.value }))}
                      placeholder="เช่น นาย สมชาย ใจดี หรือ คุณสมชาย"
                      className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label htmlFor="edit-customer-phone" className="block text-xs font-bold text-slate-700 mb-1">
                      เบอร์โทรศัพท์
                    </label>
                    <input
                      id="edit-customer-phone"
                      type="tel"
                      disabled={isSavingCustomer}
                      value={editCustomerModal.phone}
                      onChange={e => setEditCustomerModal(prev => ({ ...prev, phone: e.target.value }))}
                      placeholder="เช่น 0812345678"
                      className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
                    />
                  </div>
                </div>

                {/* 2. Interested Project & Plot */}
                {plotLocked ? (
                  <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 text-xs text-slate-600 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-700">โครงการ:</span>
                      <span className="font-semibold text-slate-900">{editCustomerModal.projectName || '-'}</span>
                    </div>
                    {editCustomerModal.plotName && (
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-700">แปลงที่จอง / เช่า / โอน:</span>
                        <span className="font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                          แปลง {editCustomerModal.plotName}
                        </span>
                      </div>
                    )}
                    <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-200/70">
                      🔒 ล็อกการแก้โครงการและแปลง เนื่องจากลูกค้ามีสถานะจอง/สัญญาเช่า/โอนแล้ว (กรุณาเปลี่ยนผ่านเมนูจัดการจองหรือสัญญาเช่า)
                    </p>
                  </div>
                ) : hasLeadRecord && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="edit-customer-project" className="block text-xs font-bold text-slate-700 mb-1">
                        โครงการที่สนใจ
                      </label>
                      <select
                        id="edit-customer-project"
                        disabled={isSavingCustomer}
                        value={editCustomerModal.projectName}
                        onChange={e => setEditCustomerModal(prev => ({ ...prev, projectName: e.target.value, plotName: '' }))}
                        className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
                      >
                        <option value="">-- ไม่ระบุโครงการ --</option>
                        {editProjectOptions.map(p => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="edit-customer-plot" className="block text-xs font-bold text-slate-700 mb-1">
                        แปลงที่สนใจ
                        {editCustomerModal.projectName && (
                          <span className="ml-1 text-[10px] font-semibold text-emerald-700">
                            (ว่าง {availablePlotsForEditLead.length} แปลง)
                          </span>
                        )}
                      </label>
                      <select
                        id="edit-customer-plot"
                        disabled={isSavingCustomer || !editCustomerModal.projectName}
                        value={editCustomerModal.plotName}
                        onChange={e => setEditCustomerModal(prev => ({ ...prev, plotName: e.target.value }))}
                        className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
                      >
                        <option value="">-- ยังไม่ระบุแปลง --</option>
                        {editCustomerModal.plotName && !currentPlotInVacant && (
                          <option value={editCustomerModal.plotName}>
                            แปลง {editCustomerModal.plotName} (ค่าเดิม)
                          </option>
                        )}
                        {availablePlotsForEditLead.map((p: any) => {
                          const plotLabel = p.plot_name || p.id;
                          const houseType = p.house_types?.type_name ? ` • ${p.house_types.type_name}` : '';
                          return (
                            <option key={p.id} value={plotLabel}>
                              แปลง {plotLabel} (ว่าง{houseType})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>
                )}

                {/* 3. Channel, Lead Date, Sales Owner (for Lead records) */}
                {hasLeadRecord && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="edit-customer-channel" className="block text-xs font-bold text-slate-700 mb-1">
                          ช่องทางที่ติดต่อ
                        </label>
                        <select
                          id="edit-customer-channel"
                          disabled={isSavingCustomer}
                          value={editCustomerModal.channel}
                          onChange={e => setEditCustomerModal(prev => ({ ...prev, channel: e.target.value }))}
                          className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
                        >
                          {editChannelOptions.map(ch => (
                            <option key={ch} value={ch}>{ch}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor="edit-customer-lead-date" className="block text-xs font-bold text-slate-700 mb-1">
                          วันที่ได้ Lead
                        </label>
                        <input
                          id="edit-customer-lead-date"
                          type="date"
                          disabled={isSavingCustomer}
                          value={editCustomerModal.leadDate}
                          max={bangkokToday()}
                          onChange={e => setEditCustomerModal(prev => ({ ...prev, leadDate: e.target.value }))}
                          className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="edit-customer-agent" className="block text-xs font-bold text-slate-700 mb-1">
                        เซลล์ผู้ดูแล
                      </label>
                      <select
                        id="edit-customer-agent"
                        disabled={isSavingCustomer}
                        value={editCustomerModal.agentName}
                        onChange={e => setEditCustomerModal(prev => ({ ...prev, agentName: e.target.value }))}
                        className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
                      >
                        <option value="">-- ไม่ระบุผู้ดูแล --</option>
                        {editOwnerOptions.map(ownerName => (
                          <option key={ownerName} value={ownerName}>{ownerName}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="edit-customer-notes" className="block text-xs font-bold text-slate-700 mb-1">
                        หมายเหตุ / รายละเอียด
                      </label>
                      <textarea
                        id="edit-customer-notes"
                        rows={3}
                        disabled={isSavingCustomer}
                        value={editCustomerModal.notes}
                        onChange={e => setEditCustomerModal(prev => ({ ...prev, notes: e.target.value }))}
                        placeholder="รายละเอียดเพิ่มเติมหรือประวัติการติดต่อ..."
                        className="w-full text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-800 focus:bg-white focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
                      />
                    </div>
                  </>
                )}

                <div className="p-3 bg-amber-50/70 rounded-2xl border border-amber-200/70 text-xs text-amber-900 flex items-start gap-2">
                  <Sparkles size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 leading-relaxed text-[11px]">
                    <p className="font-bold">ซิงก์ข้อมูลอัตโนมัติ</p>
                    <p className="text-amber-800/80">
                      ระบบจะอัปเดตข้อมูลใน Lead และซิงก์ชื่อ-เบอร์โทรไปยังผังโครงการและสัญญาที่เกี่ยวข้องให้ตรงกันทันที
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={isSavingCustomer}
                    onClick={() => setEditCustomerModal(prev => ({ ...prev, isOpen: false }))}
                    className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-all disabled:opacity-50"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingCustomer || !editCustomerModal.customerName.trim()}
                    className="px-5 py-2.5 text-xs font-black text-white bg-amber-500 hover:bg-amber-600 active:bg-amber-700 rounded-xl shadow-sm transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSavingCustomer ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>กำลังบันทึก...</span>
                      </>
                    ) : (
                      <>
                        <Save size={14} />
                        <span>บันทึกการแก้ไข</span>
                      </>
                    )}
                  </button>
                </div>

              </form>
            </div>
          </SalesOverlay>
        );
      })()}


    </div>
  );
}

// 🗂️ Helper: Kanban Card Component
function LeadKanbanCard({
  lead,
  isMine,
  plotName,
  stage,
  onBook,
  onFollowUp,
  onAppointment,
  onCheckIn,
  isCheckingIn,
  onRent,
  onCancelRentalBooking,
  isCancellingRental,
  onQuickStatus,
  canWrite,
  onEditCustomer,
  onUpdateExpectedTransfer,
  isSavingExpectedTransfer
}: {
  lead: any;
  canWrite: boolean;
  isMine: boolean;
  plotName: string | null;
  stage: string;
  onBook: () => void;
  onFollowUp: () => void;
  onAppointment?: () => void;
  onCheckIn?: () => void;
  isCheckingIn?: boolean;
  onRent: () => void;
  onCancelRentalBooking?: () => void;
  isCancellingRental?: boolean;
  onQuickStatus: (status: string, label: string) => void;
  onEditCustomer?: () => void;
  onUpdateExpectedTransfer?: (newDate: string) => Promise<void> | void;
  isSavingExpectedTransfer?: boolean;
}) {
  const deal = classifySalesDeal(lead);
  const canStartDeal = !deal.isConflict && !deal.isRentalPending && !deal.isRentalActive && !deal.isRentalEnded && canStartSalesDeal(lead);
  return (
    <div className={`p-3.5 bg-white rounded-xl border transition-all shadow-2xs space-y-2.5 ${
      stage === 'transferred' ? 'border-emerald-200 ring-1 ring-emerald-100' :
      isMine ? 'border-amber-200 ring-1 ring-amber-100' : 'border-slate-200/80 hover:border-slate-300'
    }`}>

      {/* Header: Name & Owner */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-black text-xs text-slate-900 block leading-snug">
              {lead.customer_name}
            </span>
            {canWrite && onEditCustomer && (
              <button
                type="button"
                onClick={onEditCustomer}
                className="text-slate-400 hover:text-amber-600 p-0.5 hover:bg-amber-50 rounded transition-colors inline-flex items-center"
                title="แก้ไขชื่อและเบอร์โทรลูกค้า"
              >
                <Edit3 size={11} />
              </button>
            )}
          </div>
          {lead.phone && (
            <a href={`tel:${lead.phone}`} className="text-[11px] font-semibold text-blue-600 hover:underline flex items-center gap-1 mt-0.5">
              <Phone size={10} /> {lead.phone}
            </a>
          )}
        </div>

        {isMine ? (
          <span className="text-[9px] font-black bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded border border-amber-200 shrink-0">
            คุณดูแล
          </span>
        ) : (
          <span className="text-[9px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
            {lead.agent_name || lead.sales_owner || lead.created_by_agent || 'ทีมขาย'}
          </span>
        )}
      </div>

      {/* Project & Plot badge */}
      <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
        <span className="font-bold text-slate-700">{lead.project_name || '-'}</span>
        {plotName ? (
          <span className={`font-bold px-1.5 py-0.2 rounded border ${
            stage === 'transferred' ? 'text-emerald-900 bg-emerald-50 border-emerald-200' : 'text-amber-900 bg-amber-50 border-amber-200'
          }`}>
            แปลง {plotName}
          </span>
        ) : stage === 'booked' ? (
          <span className="text-[9px] font-bold text-amber-800">⚠️ ยังไม่ระบุแปลง</span>
        ) : null}
        {deal.isRentalPending && (
          <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-cyan-100 text-cyan-900 border border-cyan-300">
            {RENTAL_PENDING_DISPLAY_LABEL}
          </span>
        )}
        {deal.isConflict && (
          <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-rose-100 text-rose-900 border border-rose-300">
            ⚠️ สถานะดีลขัดแย้ง
          </span>
        )}
      </div>

      {/* Channel / Transfer date */}
      <div className="flex items-center justify-between text-[10px] text-slate-500">
        <span className="bg-slate-100 px-1.5 py-0.5 rounded font-medium">
          {lead.channel || 'Walk in'}
        </span>
        {stage === 'transferred' && (lead.transferred_date || lead.handover_date) ? (
          <div className="flex flex-col items-end gap-0.5">
            {lead.transferred_date && (
              <span className="font-bold text-emerald-700 flex items-center gap-1">
                <CheckCircle size={10} /> โอน: {String(lead.transferred_date).split('T')[0]}
              </span>
            )}
            {lead.handover_date && (
              <span className="font-bold text-sky-700 flex items-center gap-1">
                <Key size={10} /> รับมอบ: {String(lead.handover_date).split('T')[0]}
              </span>
            )}
          </div>
        ) : lead.actual_visit_date ? (
          <span className="font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 flex items-center gap-1">
            <Check size={10} className="text-emerald-600 shrink-0" /> เข้าชมแล้ว: {formatAppointmentDate(lead.actual_visit_date)}
          </span>
        ) : lead.appointment_date ? (
          <span className="font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200 flex items-center gap-1">
            <Calendar size={10} className="text-purple-600 shrink-0" /> นัดดู: {formatAppointmentDate(lead.appointment_date)}
          </span>
        ) : null}
      </div>

      {/* Expected Transfer Date (for booked / transferred house sales) */}
      {deal.isPurchaseFlow && !deal.isRentalPending && !deal.isRentalActive && (stage === 'booked' || stage === 'transferred') && (
        <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-1.5 flex-wrap">
          <span className="text-[10px] font-bold text-blue-700 whitespace-nowrap">คาดโอน:</span>
          {canWrite && onUpdateExpectedTransfer ? (
            <ExpectedTransferDateControl
              value={lead.expectedTransferDate || ''}
              ariaLabel={`วันคาดโอนของ ${lead.customer_name || plotName || lead.id}`}
              saving={Boolean(isSavingExpectedTransfer)}
              compact
              onSave={onUpdateExpectedTransfer}
            />
          ) : (
            <span className="text-[11px] font-semibold text-slate-600">{lead.expectedTransferDate || '-'}</span>
          )}
        </div>
      )}

      {/* Actions */}
      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1 flex-wrap">
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            disabled={!canWrite || !lead.leadId} onClick={onFollowUp}
            className="px-2 py-1 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <PhoneCall size={10} className="text-blue-600" /> ตาม
          </button>

          {canWrite && Boolean(lead.leadId) && canStartDeal && !lead.actual_visit_date && onCheckIn && (
            <button
              type="button"
              disabled={isCheckingIn}
              onClick={onCheckIn}
              className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              title="ยืนยันว่าลูกค้าเข้าชมโครงการแล้ว (นับเป็นยอดเข้าชมทันที)"
            >
              {isCheckingIn ? <Loader2 size={10} className="animate-spin text-emerald-600" /> : <Check size={10} className="text-emerald-600" />}
              เช็คอิน
            </button>
          )}

          {canWrite && canStartDeal && onAppointment && (
            <button
              type="button"
              onClick={onAppointment}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer border ${
                lead.appointment_date
                  ? 'bg-purple-50 hover:bg-purple-100 text-purple-800 border-purple-200'
                  : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
              }`}
              title={lead.appointment_date ? `มีนัดดู: ${formatAppointmentDate(lead.appointment_date)} (คลิกเพื่อแก้ไข/ดูนัด)` : 'บันทึกนัดหมายเข้าชมโครงการ'}
            >
              <Calendar size={10} className={lead.appointment_date ? 'text-purple-600' : 'text-indigo-600'} />
              {lead.appointment_date ? 'นัดแล้ว' : 'นัดชม'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          {deal.isPurchaseFlow && ((canWrite && ['active', 'appointment', 'visited', 'loan', 'booked'].includes(stage)) || stage === 'transferred') && (
            <button
              type="button"
              onClick={onBook}
              className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-lg text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
            >
              <Tag size={10} className="text-amber-600" /> {['booked', 'transferred'].includes(stage) ? salesDealActionLabel(lead, canWrite) : 'จอง'}
            </button>
          )}
          {canWrite && deal.isRentalPending && (
            <>
              <button
                type="button"
                onClick={onRent}
                className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white border border-blue-700 rounded-lg text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
              >
                <FileText size={10} /> {RENTAL_SIGN_CONTRACT_BUTTON_LABEL}
              </button>
              {Boolean(lead.leadId) && onCancelRentalBooking && (
                <button
                  type="button"
                  disabled={isCancellingRental}
                  onClick={onCancelRentalBooking}
                  className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[10px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {isCancellingRental ? 'กำลังยกเลิก...' : 'ยกเลิกจองเช่า'}
                </button>
              )}
            </>
          )}
          {canWrite && deal.isRentalActive && (
            <button
              type="button"
              onClick={onRent}
              className="px-2 py-1 bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 rounded-lg text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
            >
              <Key size={10} className="text-teal-600" /> จัดการสัญญาเช่า
            </button>
          )}
          {canWrite && canStartDeal && ['active', 'appointment', 'visited', 'loan'].includes(stage) && (
            <button
              type="button"
              onClick={onRent}
              className="px-2 py-1 bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 rounded-lg text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
            >
              <Key size={10} className="text-teal-600" /> เช่า
            </button>
          )}
        </div>
      </div>

    </div>
  );
}
