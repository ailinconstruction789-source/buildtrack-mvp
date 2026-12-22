
'use client';
import React, { useState, useEffect, useMemo, useCallback, useTransition, useRef } from 'react';
import SalesOverlay from '@/components/sales/SalesOverlay';
import dynamic from 'next/dynamic';
import { supabase } from '@/lib/supabase';
import { useBuildTrackData } from '@/hooks/useBuildTrackData';
import { useCommittedRequestScope } from '@/hooks/useCommittedRequestScope';
import { useConstructionBillingData } from '@/hooks/useConstructionBillingData';
import { useConstructionPreviewLifetime } from '@/hooks/useConstructionPreviewLifetime';
import { appendConstructionPreviewFiles } from '@/lib/constructionPreviewFiles';
import { buildConstructionLiveFeed } from '@/lib/constructionLiveFeed';
import { useTrustedAccountSession } from '@/hooks/useTrustedAccountSession';
import { TRUSTED_AUTH_ENABLED, TRUSTED_AUTH_ERROR } from '@/lib/auth/trustedActor';
import { GUARDED_ACCOUNT_COMMANDS_ENABLED, runGuardedAccountCommand } from '@/lib/auth/accountCommands';
import { isSalesStaffRole } from '@/lib/sales/salesStaff';
import { triggerBackgroundPhotoAudit } from '@/lib/photoAudit';
import { evaluatePlotCompletionAndSaleStatus } from '@/lib/plotStatusEvaluator';
import { syncQCOnAdminUndo, syncQCOnAdminResetToZero } from '@/lib/qc/qcConfigService';
import {
  formatRoadblockActionLabel,
  formatTaskUpdateDisplayText,
  parseRoadblockDisplay,
  stripInternalRefMarkers,
} from '@/lib/foremanDuty';
import {
  isUnassignedForemanName,
  backfillUnassignedSnapshotsForPlot,
} from '@/lib/handoverForeman';
import { createProjectWithSettings, updateProjectExternalStatus, isExternalProject } from '@/lib/projectUtils';
import RoadblockReasonCallout from '@/components/RoadblockReasonCallout';
import QCInspectionInlineCard from '@/components/qc/QCInspectionInlineCard';
import QCInspectionReportModal from '@/components/qc/QCInspectionReportModal';

// Enable only with the reviewed actor grants, presence RPC and role mappings.
// The existing account feature flag alone must not cut over the legacy shell.
const LEGACY_AUTHORIZATION_CUTOVER_ENABLED = TRUSTED_AUTH_ENABLED
  && process.env.NEXT_PUBLIC_LEGACY_AUTHORIZATION_CUTOVER_ENABLED === 'true';
const ROOT_IDLE_MS = 24 * 60 * 60 * 1000;

const LoginScreen = dynamic(() => import('@/components/LoginScreen'));
const DashboardOverview = dynamic(() => import('@/components/DashboardOverview'));
const MapVisualizer = dynamic(() => import('@/components/MapVisualizer'));
const HouseDetailView = dynamic(() => import('@/components/HouseDetailView'));
const TaskProgressView = dynamic(() => import('@/components/TaskProgressView'));
const DefectProgressView = dynamic(() => import('@/components/DefectProgressView'));
const OwnerAnalyticsDashboard = dynamic(() => import('@/components/OwnerAnalyticsDashboard'));
const DailyActivityHub = dynamic(() => import('@/components/DailyActivityHub'));
const DailySiteActivitiesView = dynamic(() => import('@/components/DailySiteActivitiesView'));
const HousePromotionsView = dynamic(() => import('@/components/HousePromotionsView'));
const QCPerformanceDashboard = dynamic(() => import('@/components/QCPerformanceDashboard'));
const QCDailyInspectionPlanView = dynamic(() => import('@/components/qc/QCDailyInspectionPlanView'));
const QCStandardConfigView = dynamic(() => import('@/components/qc/QCStandardConfigView'));
const ExecutiveAnalytics = dynamic(() => import('@/components/ExecutiveAnalytics'));
const MasterGanttChart = dynamic(() => import('@/components/MasterGanttChart'));
const PlannerScoringDashboard = dynamic(() => import('@/components/PlannerScoringDashboard'));
const ForemanWorkspaceView = dynamic(() => import('@/components/ForemanWorkspaceView'));
const ContractorManagement = dynamic(() => import('@/components/contractors/ContractorManagement'));
import type { ForemanCalendarPopupReturnState } from '@/components/ForemanInspectionCalendar';
import { clearAllDeviceCaches } from '@/lib/cache/deviceSwrCache';
import { appConfirm, appPrompt } from '@/lib/ui/appDialog';
import { ChristmasSantaHat } from '@/components/ui/ChristmasLoginDecorations';
import {
  ChristmasHeaderGreetingPill,
  ChristmasMobileGreetingBar,
  ChristmasWorkspaceSnowOverlay,
  ChristmasWorkspaceTopBar,
  useChristmasSnowPreference,
} from '@/components/ui/ChristmasWorkspaceDecorations';
import { NEW_YEAR_WORK_GREETINGS, pickRandomNewYearGreeting } from '@/lib/ui/seasonalTheme';
import type { StagedHouseRegPhoto } from '@/components/HouseRegistrationPhotoSlotsCard';
import {
  checkForemanHouseReg100Gate,
  fetchPlotHouseRegistrationReadiness,
  formatHouseRegChatCaption,
  getHouseRegistrationTaskKind,
  isHouseRegistrationNotification,
  upsertHouseRegistrationPhotos,
  type HouseRegistrationSlotKey,
  type PlotHouseRegistrationReadiness,
} from '@/lib/houseRegistration/houseRegistrationReadiness';
const SalesKanban = dynamic(() => import('@/components/sales/SalesKanban'));
const SalesDashboardExcelStyle = dynamic(() => import('@/components/sales/SalesDashboardExcelStyle'));
const DailyVisitsScheduleView = dynamic(() => import('@/components/sales/DailyVisitsScheduleView'));
const SalesReportsView = dynamic(() => import('@/components/sales/SalesReportsView'));
const SalesIntelligenceView = dynamic(() => import('@/components/sales/SalesIntelligenceView'));
const SalesSummaryTable = dynamic(() => import('@/components/sales/SalesSummaryTable'));
const TransferTrackingMatrixView = dynamic(() => import('@/components/sales/TransferTrackingMatrixView'));
const SalesWorkspaceEntry = dynamic(() => import('@/components/sales/SalesWorkspaceEntry'));
const SalesReportingEntry = dynamic(() => import('@/components/sales/SalesReportingEntry'));
const CentralLeadsView = dynamic(() => import('@/components/sales/CentralLeadsView'));
const MySalesWorkspace = dynamic(() => import('@/components/sales/MySalesWorkspace'));
const SalesKpiMasterDashboard = dynamic(() => import('@/components/sales/SalesKpiMasterDashboard'));
const SalesFunnelAnalytics = dynamic(() => import('@/components/sales/SalesFunnelAnalytics'));
const AdminDocsManager = dynamic(() => import('@/components/sales/AdminDocsManager'));
const SampleHouseLogsView = dynamic(() => import('@/components/sales/SampleHouseLogsView'));
const RentalManagementWorkspace = dynamic(() => import('@/components/sales/RentalManagementWorkspace'));
const RentalPortfolioAnalytics = dynamic(() => import('@/components/sales/RentalPortfolioAnalytics'));
const RentalAlertsWidget = dynamic(() => import('@/components/sales/RentalAlertsWidget'));
const MaterialStoreDashboard = dynamic(() => import('@/components/MaterialStoreDashboard'));
const AdminPlotPricing = dynamic(() => import('@/components/AdminPlotPricing'));
const AdminUsersView = dynamic(() => import('@/components/admin/AdminUsersView'));
const AdminVisualizerView = dynamic(() => import('@/components/admin/AdminVisualizerView'));
const AdminHouseTypesView = dynamic(() => import('@/components/admin/AdminHouseTypesView'));
const AdminTasksView = dynamic(() => import('@/components/admin/AdminTasksView'));
const AdminProjectView = dynamic(() => import('@/components/admin/AdminProjectView'));
const AdminDemoProjects = dynamic(() => import('@/components/admin/AdminDemoProjects'));
const AdminPlotView = dynamic(() => import('@/components/admin/AdminPlotView'));
const BillingQueueView = dynamic(() => import('@/components/BillingQueueView'));
const ProcurementDashboard = dynamic(() => import('@/components/ProcurementDashboard'));
import Sidebar from '@/components/Sidebar';
// ถอด browser-image-compression ออกเพื่อใช้ Native ป้องกัน Error
import {
  LayoutDashboard, Map as MapIcon, Truck, ChevronRight, ClipboardList, Loader2,
  Send, Camera, CheckCircle, XCircle, UserCog, X, Maximize2, HardHat, PlusCircle, Settings, Building, FolderOpen, Users, Trash2, Search, Filter, LogOut, AlertTriangle, Eraser, Grid, Paintbrush, Clock, SortAsc,
  UserPlus, Phone, CalendarDays, Wrench, FileSpreadsheet, Bell, CalendarClock, TrendingUp, AlertCircle, BarChartHorizontal, Save, Calendar, Smartphone, Monitor, ZoomIn, ZoomOut,
  PieChart, Home, Activity, Download, Copy, Pickaxe, ShieldAlert, Printer, CheckSquare, Square, ImageIcon, Tag, Hammer, UserCheck, DollarSign, ArrowLeft, Key, Ban, Edit2, Check, Plus, Upload, Calculator, ChevronDown, ChevronUp, Lightbulb, Building2, Gift, Award, MessageSquare, RefreshCw, User, Snowflake
} from 'lucide-react';

// 🌟 ฟังก์ชันบีบอัดรูปภาพ Native — อยู่นอก component เพื่อไม่ให้ถูกสร้างใหม่ทุก render 🌟
const compressImageNative = (file: File): Promise<File> => {
  return new Promise((resolve) => {
    // เช็คว่าเป็นไฟล์รูปภาพ หรือรูปจาก iPhone (.heic, .heif)
    const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name);
    if (!isImage) {
      return resolve(file);
    }
    
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.src = objectUrl;
    
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file); // ถ้ารูปโหลดไม่ขึ้น (เช่น เบราว์เซอร์ไม่รองรับ HEIC) ให้ใช้ไฟล์ต้นฉบับเลย
    };
    
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(file);
      
      const MAX_WIDTH = 1280;
      const MAX_HEIGHT = 1280;
      let width = img.width;
      let height = img.height;

      if (width > height) {
        if (width > MAX_WIDTH) { height *= MAX_WIDTH / width; width = MAX_WIDTH; }
      } else {
        if (height > MAX_HEIGHT) { width *= MAX_HEIGHT / height; height = MAX_HEIGHT; }
      }
      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(img, 0, 0, width, height);

      // แปลงชื่อไฟล์ให้เป็นนามสกุล .jpg เพื่อให้เปิดดูได้ทุกอุปกรณ์และระบบ
      const outputName = file.name.replace(/\.(heic|heif|png|webp)$/i, '.jpg');

      canvas.toBlob((blob) => {
        // เคลียร์หน่วยความจำ canvas ทันที
        canvas.width = 0;
        canvas.height = 0;
        if (blob) {
          try {
            resolve(new File([blob], outputName, { type: 'image/jpeg', lastModified: Date.now() }));
          } catch(e) {
            // สำรองสำหรับเบราว์เซอร์เก่าหรือมือถือบางรุ่น
            const b: any = blob;
            b.lastModifiedDate = new Date();
            b.name = outputName;
            resolve(b as File);
          }
        } else {
          resolve(file);
        }
      }, 'image/jpeg', 0.7);
    };
  });
};

// 🌟 คิวการอัปโหลดรูปภาพทีละรูป (Sequential Upload Queue) ป้องกัน RAM ล้นและเน็ตมือถือหลุด 🌟
const uploadImagesInQueue = async (
  files: any[],
  plotId: any,
  prefix: string,
  onProgress?: (current: number, total: number) => void
): Promise<string[]> => {
  const urls: string[] = [];
  const total = files.length;
  for (let i = 0; i < total; i++) {
    const f = files[i];
    if (onProgress) {
      onProgress(i + 1, total);
    }
    const rawFile = f.file || f;
    const comp = await compressImageNative(rawFile);
    const safeId = String(plotId || 'plot_images').replace(/[^a-zA-Z0-9-]/g, '') || 'plot_images';
    const ext = comp.name.toLowerCase().endsWith('.png') ? 'png' : 'jpg';
    const path = `${safeId}/${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}.${ext}`;
    
    let uploadSuccess = false;
    let lastErr: any = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { error } = await supabase.storage.from('task_images').upload(path, comp);
        if (!error) {
          uploadSuccess = true;
          break;
        }
        lastErr = error;
      } catch (err) {
        lastErr = err;
      }
      if (attempt === 0) await new Promise(r => setTimeout(r, 600));
    }
    if (!uploadSuccess) {
      throw new Error(`อัปโหลดรูปที่ ${i + 1}/${total} ไม่สำเร็จ: ${lastErr?.message || 'สัญญาณเน็ตไม่เสถียร'}`);
    }
    const publicUrl = supabase.storage.from('task_images').getPublicUrl(path).data.publicUrl;
    urls.push(publicUrl);
  }
  return urls;
};

export default function ConstructionApp() {
  // ==========================================
  // 1. STATES
  // ==========================================
  // Extracted: [allUsers,
  const [legacyLoggedInUser, setLoggedInUser] = useState<any>(null);
  const [logoutLocked, setLogoutLocked] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const logoutLockedRef = useRef(false);
  const logoutPendingRef = useRef(false);
  const legacyAuthEpoch = useRef(0);
  const trustedSession = useTrustedAccountSession(LEGACY_AUTHORIZATION_CUTOVER_ENABLED, supabase, { idleMs: ROOT_IDLE_MS });
  const trustedUiUser = useMemo(() => trustedSession.actor ? {
    username: trustedSession.actor.username,
    role: trustedSession.actor.role,
    id: trustedSession.actor.legacyUserId,
    userId: trustedSession.actor.authUserId,
    authUserId: trustedSession.actor.authUserId,
    canManageAccounts: trustedSession.actor.canManageAccounts,
  } : null, [trustedSession.actor]);
  const loggedInUser = logoutLocked ? null : LEGACY_AUTHORIZATION_CUTOVER_ENABLED ? trustedUiUser : legacyLoggedInUser;
  const canManageAccounts = !LEGACY_AUTHORIZATION_CUTOVER_ENABLED || trustedUiUser?.canManageAccounts === true;
  const hasInitialRedirectedRef = useRef(false);
  const [hasOpenedSalesDashboard, setHasOpenedSalesDashboard] = useState(false);
  const [loginData, setLoginData] = useState({ username: '', pin: '' });

  const [selectedProject, setSelectedProject] = useState<any>(null);
  const [view, setViewInternal] = useState('dashboard');
  const [loadingView, setLoadingView] = useState<string | null>(null);
  const activeView = loadingView || view;
  // Sales opens its own workspace. Construction detail rows are requested when
  // navigating to a view that consumes them, rather than on that landing screen.
  const salesWorkspaceOnly = activeView === 'my-sales-workspace';
  const constructionOverviewOnly = activeView === 'dashboard' || activeView === 'admin-demo-projects';
  const {
    loading, setLoading,
    projects, setProjects,
    houseTypes, setHouseTypes,
    taskTemplates, setTaskTemplates,
    plots, setPlots,
    contractors, setContractors,
    allUsers, setAllUsers,
    assignments, setAssignments,
    schedules, setSchedules,
    defects, setDefects,
    defectUpdates, setDefectUpdates,
    notifications, setNotifications,
    latestUpdatesMap, setLatestUpdatesMap,
    taskDates, setTaskDates,
    allUpdatesRecord, setAllUpdatesRecord,
    fetchAllData,
    loadSalesStartupData,
    salesDataRevision,
    fetchPlotDetails,
    fetchOwnerAnalyticsData,
    togglePlotSaleStatus,
    resetHandoverCycle,
    updateInspectionRound,
    materialRequests, setMaterialRequests,
    materialReceipts, setMaterialReceipts, inspectionQueueView, plotStatuses, plotOverallStatuses, qcSePerformance,
    isAnalyticsLoading,
    isArchiveSyncing,
    archiveSyncSuccess } = useBuildTrackData(loggedInUser, selectedProject?.name, salesWorkspaceOnly, constructionOverviewOnly);



  const demoDirtyRef = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;

  const setView = useCallback((newView: any) => {
    const proceed = () => {
      if (newView === 'sales-dashboard-excel') setHasOpenedSalesDashboard(true);
      if (newView === 'global-feed' || newView === 'daily-activities') {
        setSelectedProject(null);
      }
      if (newView === 'project-detail') {
        setViewInternal(newView); // No skeleton for map visualizer
        return;
      }
      setLoadingView(newView);
      setTimeout(() => {
        setViewInternal(newView);
        setLoadingView(null);
      }, 100);
    };

    if (viewRef.current === 'admin-demo-projects') {
      if (newView === 'admin-demo-projects') return;
      if (demoDirtyRef.current) {
        void appConfirm('ผังยังไม่ได้บันทึก ต้องการออกและทิ้งการแก้ไขหรือไม่?').then((ok) => {
          if (!ok) return;
          demoDirtyRef.current = false;
          proceed();
        });
        return;
      }
      demoDirtyRef.current = false;
    }
    proceed();
  }, []);
  const [taskReturnView, setTaskReturnView] = useState('house-detail');
  const [defectReturnView, setDefectReturnView] = useState('dashboard');
  const [calendarPopupReturnState, setCalendarPopupReturnState] = useState<ForemanCalendarPopupReturnState | null>(null);

  const handleSaveCalendarPopupReturnState = useCallback((state: ForemanCalendarPopupReturnState) => {
    setCalendarPopupReturnState({ ...state, readyToRestore: false });
  }, []);

  const handleConsumeCalendarPopupReturnState = useCallback(() => {
    setCalendarPopupReturnState(null);
  }, []);

  useEffect(() => {
    if (!calendarPopupReturnState) return;
    if (view === 'task-progress' || view === 'defect-progress') {
      if (!calendarPopupReturnState.readyToRestore) {
        setCalendarPopupReturnState(prev => (prev ? { ...prev, readyToRestore: true } : null));
      }
      return;
    }
    if (view !== calendarPopupReturnState.sourceView) {
      setCalendarPopupReturnState(null);
    }
  }, [view, calendarPopupReturnState]);
  const [activeHouseTab, setActiveHouseTab] = useState('construction');
  const [selectedDefect, setSelectedDefect] = useState<any>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(true);
  const [selectedPlot, setSelectedPlot] = useState<any>(null);
  const [selectedTask, setSelectedTask] = useState<any>(null);
  const [isWorkerPresent, setIsWorkerPresent] = useState(true);
  const [expandedProject, setExpandedProject] = useState<string | null>(null);
  const [reportProjectSearch, setReportProjectSearch] = useState('');
  const [reportFilterTab, setReportFilterTab] = useState<'all' | 'delayed' | 'on_track'>('all');

  // Extracted: [projects,
  // Extracted: [plots,
  // Extracted: [houseTypes,
  // Extracted: [taskTemplates,
  // Extracted: [loading,
  const [editPlotModal, setEditPlotModal] = useState<any>({ isOpen: false, plot: null, id: '', house_type_id: '', foreman_name: '' });
  const [editProjectModal, setEditProjectModal] = useState<{ isOpen: boolean; oldName: string; newName: string; isExternal: boolean }>({ isOpen: false, oldName: '', newName: '', isExternal: false });
  const [isNewProjectExternal, setIsNewProjectExternal] = useState<boolean>(false);
  const [markPlotModal, setMarkPlotModal] = useState<any>({ isOpen: false, plot: null, color: '', note: '' });
  const [confirmDialog, setConfirmDialog] = useState<any>({ isOpen: false, title: '', message: '', onConfirm: null, isDestructive: true });
  const [errorDialog, setErrorDialog] = useState<any>({ isOpen: false, title: '', message: '' });

  const [toastConfig, setToastConfig] = useState<{id: number, message: string, type: 'success'|'error'|'festive', visible: boolean, durationMs: number}>({ id: 0, message: '', type: 'success', visible: false, durationMs: 4000 });
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastConfig(prev => ({ ...prev, visible: false }));
  }, []);
  const showToast = useCallback((message: string, type: 'success'|'error'|'festive' = 'success', durationMs?: number) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    const timeout = durationMs ?? (type === 'festive' ? 6000 : 4000);
    setToastConfig(prev => ({ id: prev.id + 1, message, type, visible: true, durationMs: timeout }));
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      setToastConfig(prev => ({ ...prev, visible: false }));
    }, timeout);
  }, []);

  // 🌟 State สำหรับ Popup Upload
  const [globalUploadState, setGlobalUploadState] = useState<{isUploading: boolean, isSuccess: boolean, message: string}>({ isUploading: false, isSuccess: false, message: '' });

  // 🌟 State สำหรับระบบ 2.5D แบบเจาะจงรายงวดงาน (0-99% และ 100%)
  const [editingHouseType, setEditingHouseType] = useState<any>(null);
  const [visualConfig, setVisualConfig] = useState<Record<string, any>>({}); // เก็บค่าแบบ Map { [taskId]: { progress_image, progress_z, done_image, done_z } }
  const [isUploadingLayer, setIsUploadingLayer] = useState(false);
  const [simulatedStatus, setSimulatedStatus] = useState<Record<string, any>>({}); // 🎮 สำหรับกล่องลองเล่นพรีวิวในหน้าตั้งค่า { [taskId]: 'none' | 'progress' | 'done' }
  const [exclusionModal, setExclusionModal] = useState<any>({ isOpen: false, task: null, plots: [] });

  // ฟังก์ชันอัปโหลดรูปเฉพาะช่อง
  const handleUploadSlot = async (taskId: string, type: string, file: File | undefined | null) => {
    if (!file || !editingHouseType) return;
    setGlobalUploadState({ isUploading: true, isSuccess: false, message: 'กำลังอัปโหลดรูปภาพ 2.5D... ห้ามปิดหน้าต่าง' });
    try {
      const path = `visualizer/${editingHouseType.id}/${taskId}-${type}-${Date.now()}`;
      const { error } = await supabase.storage.from('task_images').upload(path, file);
      if (error) throw error;
      const url = supabase.storage.from('task_images').getPublicUrl(path).data.publicUrl;

      setVisualConfig(prev => ({
        ...prev,
        [taskId]: {
          ...prev[taskId],
          [`${type}_image`]: url,
          [`${type}_z`]: prev[taskId]?.[`${type}_z`] || 10 // ค่าเริ่มต้น Z-index เป็น 10
        }
      }));
      setGlobalUploadState({ isUploading: false, isSuccess: true, message: 'อัปโหลดรูปภาพเสร็จสิ้น!' });
      setTimeout(() => setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' }), 1500);
    } catch (err: any) {
      setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' });
      showAlert('อัปโหลดล้มเหลว', err.message);
    }
  };

  // ฟังก์ชันบันทึกการตั้งค่าลง Supabase
  const handleSave25DConfig = async () => {
    if (!editingHouseType) return;
    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('house_types')
        .update({ visual_config: visualConfig })
        .eq('id', editingHouseType.id);
      if (error) throw error;
      await fetchAllData();
      showToast('บันทึกการจัดเลเยอร์ 2.5D แบบรายงวดงานเรียบร้อยแล้วครับ', "success");
    } catch (e: any) {
      showAlert('ผิดพลาด', e.message);
    }
    setIsSubmitting(false);
  };

  const [updates, setUpdates] = useState<any[]>([]);
  const actorScopeKey = JSON.stringify([loggedInUser?.id, loggedInUser?.authUserId, loggedInUser?.username, loggedInUser?.role]);
  const captureActorScope = useCommittedRequestScope(actorScopeKey);
  const captureTimelineScope = useCommittedRequestScope(JSON.stringify([
    activeView, selectedPlot?.id, selectedTask?.id, selectedDefect?.id,
    loggedInUser?.id, loggedInUser?.authUserId, loggedInUser?.username, loggedInUser?.role,
  ]));
  // Extracted: [allUpdatesRecord, 
  // Extracted: [latestUpdatesMap,
  // Extracted: [taskDates, 
  // Extracted: [assignments, 
  // Extracted: [schedules, 

  // Extracted: [notifications,
  const [showNotifs, setShowNotifs] = useState(false);
  const [houseReturnView, setHouseReturnView] = useState<string>('');
  const [transferMatrixState, setTransferMatrixState] = useState<any>(null);
  // Extracted: [contractors,

  const [inputText, setInputText] = useState('');
  const [currentWeather, setCurrentWeather] = useState<any>(null);

  // 🌤️ Weather Widget 2.0 States
  const [weatherInfo, setWeatherInfo] = useState<any>(null);
  const [showWeatherWidget, setShowWeatherWidget] = useState(false);

  const { billingData, loadingBilling, fetchBillingData, setBillingData } = useConstructionBillingData(loggedInUser, view === 'billing-queue');

  // 🌟 ฟังก์ชันแปลรหัสสภาพอากาศ (WMO Code) เป็นภาษาไทย + ไอคอน
  const getWeatherDetails = (code: number) => {
    if (code === 0) return { icon: '☀️', text: 'ฟ้าใส แดดแรง' };
    if (code === 1 || code === 2) return { icon: '🌤️', text: 'มีเมฆบางส่วน' };
    if (code === 3) return { icon: '☁️', text: 'เมฆหนาตึบ' };
    if (code >= 45 && code <= 48) return { icon: '🌫️', text: 'มีหมอก' };
    if (code >= 51 && code <= 67) return { icon: '🌧️', text: 'ฝนตก' };
    if (code >= 80 && code <= 82) return { icon: '⛈️', text: 'ฝนตกหนัก' };
    if (code >= 95) return { icon: '🌩️', text: 'พายุฝนฟ้าคะนอง' };
    return { icon: '🌡️', text: 'สภาพอากาศปกติ' };
  };

  // 🌟 ฟังก์ชันจำลองสภาพอากาศล่วงหน้า 4 ชั่วโมง (ใช้กรณี API ภายนอกไม่ตอบสนองหรือถูกบล็อก)
  const generateFallbackHourlyForecast = (baseHour?: number) => {
    const currentHour = baseHour !== undefined ? baseHour : new Date().getHours();
    const hourly = [];
    const getHourProfile = (h: number) => {
      const hour = h % 24;
      if (hour >= 6 && hour < 9) return { temp: 28, icon: '🌤️', text: 'มีเมฆบางส่วน', rainProb: 10, uv: 3 };
      if (hour >= 9 && hour < 12) return { temp: 32, icon: '☀️', text: 'ฟ้าใส แดดแรง', rainProb: 15, uv: 7 };
      if (hour >= 12 && hour < 15) return { temp: 34, icon: '☀️', text: 'แดดแรงจัด', rainProb: 20, uv: 9 };
      if (hour >= 15 && hour < 18) return { temp: 32, icon: '🌤️', text: 'มีเมฆบางส่วน', rainProb: 30, uv: 5 };
      if (hour >= 18 && hour < 21) return { temp: 29, icon: '⛅', text: 'อากาศเย็นลง', rainProb: 25, uv: 0 };
      return { temp: 26, icon: '🌙', text: 'ท้องฟ้าแจ่มใส', rainProb: 10, uv: 0 };
    };

    for (let i = 1; i <= 4; i++) {
      const targetHour = (currentHour + i) % 24;
      const profile = getHourProfile(targetHour);
      hourly.push({
        time: `${String(targetHour).padStart(2, '0')}:00`,
        temp: profile.temp,
        details: { icon: profile.icon, text: profile.text },
        rainProb: profile.rainProb,
        uv: profile.uv
      });
    }

    const currentProfile = getHourProfile(currentHour);
    let alert = null;
    if (currentProfile.uv >= 8) {
      alert = { type: 'uv-high', msg: '🔴 UV รุนแรงมาก! หลีกเลี่ยงการตากแดดต่อเนื่อง' };
    } else if (currentProfile.uv >= 5) {
      alert = { type: 'uv-med', msg: '🟠 แดดแรง ทาครีมกันแดดและดื่มน้ำบ่อยๆ นะครับ' };
    }

    return { hourly, currentProfile, alert };
  };

  // 🌟 ฟังก์ชันดึงข้อมูลพยากรณ์และสถานที่
  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();
    const { signal } = controller;

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(async (position) => {
        if (!isMounted || signal.aborted) return;
        const { latitude, longitude } = position.coords;

        // 1. ดึงชื่อสถานที่จริงของผู้ใช้งาน (Reverse Geocoding)
        let placeName = "";
        try {
          const locRes = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=th`, { signal });
          if (locRes.ok) {
            const locData = await locRes.json();
            const district = locData.localityInfo?.administrative?.find((a: any) => a.adminLevel === 6)?.name || locData.locality || locData.city || '';
            const province = locData.localityInfo?.administrative?.find((a: any) => a.adminLevel === 4)?.name || locData.principalSubdivision || '';
            if (district && province && district !== province) {
              placeName = `${district}, ${province}`;
            } else {
              placeName = district || province || '';
            }
          }
        } catch {
          // หาก BigDataCloud ไม่ตอบสนอง
        }

        // หากยังไม่ได้ชื่อสถานที่ ให้ลองสำรองด้วย Nominatim (OpenStreetMap)
        if (!placeName && !signal.aborted) {
          try {
            const osmRes = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json&accept-language=th`, { signal });
            if (osmRes.ok) {
              const osmData = await osmRes.json();
              const addr = osmData.address;
              const d = addr?.district || addr?.city_district || addr?.suburb || addr?.county || addr?.city || '';
              const p = addr?.province || addr?.state || '';
              if (d && p && d !== p) {
                placeName = `${d}, ${p}`;
              } else {
                placeName = d || p || '';
              }
            }
          } catch {
            // สำรองไม่สำเร็จ
          }
        }

        // ชื่อหมุดสถานที่จริง (ถ้าดึงได้) หรือชื่อโครงการที่เลือกอยู่
        const finalLocation = placeName || (selectedProject?.name ? `โครงการ ${selectedProject.name}` : "ตำแหน่งปัจจุบัน");

        if (!isMounted || signal.aborted) return;

        // 2. ดึงสภาพอากาศ (ปัจจุบัน + ล่วงหน้ารายชั่วโมง + UV)
        try {
          const weatherController = new AbortController();
          const weatherTimeout = setTimeout(() => weatherController.abort(), 4000);
          const weatherRes = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code&hourly=temperature_2m,weather_code,precipitation_probability,uv_index&timezone=auto&forecast_days=2`, { signal: weatherController.signal });
          clearTimeout(weatherTimeout);

          if (!weatherRes.ok) throw new Error(`Open-Meteo HTTP ${weatherRes.status}`);
          const wData = await weatherRes.json();

          // คำนวณพยากรณ์ 4 ชั่วโมงข้างหน้า
          const currentHour = new Date().getHours();
          let nextHours = wData.hourly?.time?.slice(currentHour + 1, currentHour + 5).map((time: string, idx: number) => ({
            time: new Date(time).getHours() + ":00",
            temp: Math.round(wData.hourly.temperature_2m[currentHour + 1 + idx]),
            details: getWeatherDetails(wData.hourly.weather_code[currentHour + 1 + idx]),
            rainProb: wData.hourly.precipitation_probability[currentHour + 1 + idx]
          })) || [];

          if (!nextHours || nextHours.length < 4) {
            nextHours = generateFallbackHourlyForecast(currentHour).hourly;
          }

          // ระบบเตือนภัยหน้างาน (UV & Rain)
          const currentUV = wData.hourly?.uv_index?.[currentHour] || 0;
          const willRain = nextHours.some((h: any) => h.rainProb > 50);

          let alert = null;
          if (willRain) alert = { type: 'rain', msg: '🔵 มีโอกาสฝนตกในอีกไม่กี่ชั่วโมง เตรียมคลุมวัสดุ!' };
          else if (currentUV > 8) alert = { type: 'uv-high', msg: '🔴 UV รุนแรงมาก! หลีกเลี่ยงการตากแดดต่อเนื่อง' };
          else if (currentUV > 5) alert = { type: 'uv-med', msg: '🟠 แดดแรง ทาครีมกันแดดและดื่มน้ำบ่อยๆ นะครับ' };

          if (isMounted) {
            setWeatherInfo({
              location: finalLocation,
              currentTemp: Math.round(wData.current?.temperature_2m || 0),
              currentDetails: getWeatherDetails(wData.current?.weather_code || 0),
              hourly: nextHours,
              alert: alert
            });
          }
        } catch (e: any) {
          if (isMounted) {
            const fallbackData = generateFallbackHourlyForecast();
            setWeatherInfo({
              location: finalLocation,
              currentTemp: fallbackData.currentProfile.temp,
              currentDetails: { icon: fallbackData.currentProfile.icon, text: fallbackData.currentProfile.text },
              hourly: fallbackData.hourly,
              alert: fallbackData.alert
            });
          }
        }
      }, (error) => {
        if (!isMounted) return;
        const fallbackData = generateFallbackHourlyForecast();
        setWeatherInfo({
          location: selectedProject?.name ? `โครงการ ${selectedProject.name}` : "ตำแหน่งปัจจุบัน",
          currentTemp: fallbackData.currentProfile.temp,
          currentDetails: { icon: fallbackData.currentProfile.icon, text: fallbackData.currentProfile.text },
          hourly: fallbackData.hourly,
          alert: fallbackData.alert
        });
      }, { timeout: 10000, maximumAge: 60000 });
    } else {
      if (isMounted) {
        const fallbackData = generateFallbackHourlyForecast();
        setWeatherInfo({
          location: selectedProject?.name ? `โครงการ ${selectedProject.name}` : "ตำแหน่งปัจจุบัน",
          currentTemp: fallbackData.currentProfile.temp,
          currentDetails: { icon: fallbackData.currentProfile.icon, text: fallbackData.currentProfile.text },
          hourly: fallbackData.hourly,
          alert: fallbackData.alert
        });
      }
    }
    return () => { isMounted = false; controller.abort(); };
  }, []);
  const [progressValue, setProgressValue] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [houseRegReadiness, setHouseRegReadiness] = useState<PlotHouseRegistrationReadiness | null>(null);
  const [houseRegSlotFiles, setHouseRegSlotFiles] = useState<Partial<Record<HouseRegistrationSlotKey, StagedHouseRegPhoto>>>({});
  const [adminDocsFocusPlotId, setAdminDocsFocusPlotId] = useState<string | null>(null);

  const handleSelectHouseRegSlotFile = useCallback((slotKey: HouseRegistrationSlotKey, file: File) => {
    const previewUrl = URL.createObjectURL(file);
    setHouseRegSlotFiles((prev) => {
      const existing = prev[slotKey];
      if (existing?.previewUrl) URL.revokeObjectURL(existing.previewUrl);
      return { ...prev, [slotKey]: { file, previewUrl } };
    });
  }, []);

  const handleRemoveHouseRegSlotFile = useCallback((slotKey: HouseRegistrationSlotKey) => {
    setHouseRegSlotFiles((prev) => {
      const existing = prev[slotKey];
      if (existing?.previewUrl) URL.revokeObjectURL(existing.previewUrl);
      const next = { ...prev };
      delete next[slotKey];
      return next;
    });
  }, []);

  useEffect(() => {
    setHouseRegSlotFiles((prev) => {
      Object.values(prev).forEach((item) => {
        if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return {};
    });

    const taskKind = getHouseRegistrationTaskKind(selectedTask?.task_name);
    if (view !== 'task-progress' || !selectedPlot?.id || !taskKind) {
      setHouseRegReadiness(null);
      return;
    }

    let cancelled = false;
    void fetchPlotHouseRegistrationReadiness(String(selectedPlot.id))
      .then((res) => {
        if (!cancelled) setHouseRegReadiness(res.data);
      })
      .catch(() => {
        if (!cancelled) setHouseRegReadiness(null);
      });

    return () => {
      cancelled = true;
    };
  }, [view, selectedPlot?.id, selectedTask?.id, selectedTask?.task_name]);

  const [selectedFiles, setSelectedFiles] = useState<any[]>([]);
  useConstructionPreviewLifetime(selectedFiles, actorScopeKey, () => setSelectedFiles([]));
  const [fullImageUrl, setFullImageUrl] = useState<any>(null);
  const [galleryImages, setGalleryImages] = useState<{url: string, label?: string}[]>([]);
  const [galleryIndex, setGalleryIndex] = useState<number>(0);

  const [newProjectName, setNewProjectName] = useState('');
  const [batchPlots, setBatchPlots] = useState([{ id: '', house_type_id: '', foreman_name: '' }]);
  const [newUser, setNewUser] = useState({ name: '', role: 'Foreman' });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [searchPlot, setSearchPlot] = useState('');
  const [filterForeman, setFilterForeman] = useState('');
  const [searchTask, setSearchTask] = useState('');
  const [inspectionSort, setInspectionSort] = useState('time');
  const [inspectionViewMode, setInspectionViewMode] = useState('card');
  const [inspectionFilterTab, setInspectionFilterTab] = useState('all');

  const [assignModal, setAssignModal] = useState<any>({ isOpen: false, task: null, name: '', phone: '' });
  const [dialogConfig, setDialogConfig] = useState<any>({ isOpen: false, title: '', message: '', type: 'confirm', onConfirm: null });

  // 🌟 Scroll Position Memory for HouseDetailView & GlobalFeed 🌟
  const mainScrollRef = React.useRef<HTMLDivElement>(null);
  const houseDetailScrollPos = React.useRef<number>(0);
  const globalFeedScrollPos = React.useRef<number>(0);

  const handleMainScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (view === 'house-detail') {
      houseDetailScrollPos.current = e.currentTarget.scrollTop;
    } else if (view === 'global-feed') {
      globalFeedScrollPos.current = e.currentTarget.scrollTop;
    }
  };

  React.useEffect(() => {
    if (view === 'house-detail' && !loadingView && mainScrollRef.current) {
      mainScrollRef.current.scrollTop = houseDetailScrollPos.current;
    } else if (view === 'global-feed' && !loadingView && mainScrollRef.current) {
      const savedPos = globalFeedScrollPos.current;
      if (savedPos > 0) {
        const restore = () => {
          if (mainScrollRef.current) mainScrollRef.current.scrollTop = savedPos;
        };
        const frame = requestAnimationFrame(restore);
        const timer = setTimeout(restore, 60);
        return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
      }
    }
  }, [view, loadingView]);

  // 🌟 Infinite Scroll State สำหรับ Live Feed 🌟
  const [visibleFeedCount, setVisibleFeedCount] = useState(50);
  const [feedCategoryFilter, setFeedCategoryFilter] = useState<'all' | 'construction' | 'handover'>('all');
  const [liveFeedQCInspections, setLiveFeedQCInspections] = useState<any[]>([]);
  const [liveFeedReportInspection, setLiveFeedReportInspection] = useState<any>(null);

  useEffect(() => {
    if (view !== 'global-feed') return;
    let cancelled = false;
    (async () => {
      try {
        const qcTable: any = supabase.from('qc_inspections');
        if (typeof qcTable?.select !== 'function') return;
        const { data } = await qcTable
          .select('*, answers:qc_inspection_answers(*), annotations:qc_drawing_annotations(*)')
          .neq('document_status', 'draft')
          .order('updated_at', { ascending: false })
          .limit(300);
        if (!cancelled && Array.isArray(data)) {
          setLiveFeedQCInspections(data);
        }
      } catch {
        // Ignore if table or network unavailable in test environment
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [view, allUpdatesRecord?.length]);

  // 📜 รวมกิจกรรมไซต์งานทั้งหมด (งานก่อสร้างทั่วไป + งานตรวจรับมอบบ้าน Handover + ใบตรวจ QC ฟอร์มใหม่)
  const liveFeedItems = useMemo(() => {
    if (view !== 'global-feed') return [];
    return buildConstructionLiveFeed({
      allUpdatesRecord,
      defectUpdates,
      defects,
      plots,
      taskTemplates,
      contractors,
      qcInspections: liveFeedQCInspections
    });
  }, [view, allUpdatesRecord, defectUpdates, defects, plots, taskTemplates, contractors, liveFeedQCInspections]);

  const filteredLiveFeedItems = useMemo(() => {
    if (feedCategoryFilter === 'all') return liveFeedItems;
    return liveFeedItems.filter(item => item.feed_category === feedCategoryFilter);
  }, [liveFeedItems, feedCategoryFilter]);

  // 🌟 Defect Tracking State 🌟
  const [defectFilterStatus, setDefectFilterStatus] = useState('pending');
  const [defectSearchText, setDefectSearchText] = useState('');
  const [defectFilterMy, setDefectFilterMy] = useState(true);  const feedObserverRef = React.useRef<IntersectionObserver | null>(null);
  const observerTargetRef = useCallback((node: HTMLDivElement | null) => {
    if (feedObserverRef.current) feedObserverRef.current.disconnect();
    if (node) {
      feedObserverRef.current = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting) setVisibleFeedCount((prev) => prev + 50);
      }, { threshold: 0.1 });
      feedObserverRef.current.observe(node);
    }
  }, []);
  const [scheduleInputs, setScheduleInputs] = useState<Record<string, any>>({});
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copySourcePlot, setCopySourcePlot] = useState('');
  const [copyStartDate, setCopyStartDate] = useState('');
  // 🌟 Daily Activity Report States 🌟
  const [activityReportOpen, setActivityReportOpen] = useState(false);
  const [activityReportDate, setActivityReportDate] = useState(new Date().toLocaleDateString('en-CA'));

  const [isMobilePreview, setIsMobilePreview] = useState(false);
  const [isRealMobile, setIsRealMobile] = useState(false);
  const [showMobileSalesMenu, setShowMobileSalesMenu] = useState(false);

  const [gridCols, setGridCols] = useState(40);
  const [gridRows, setGridRows] = useState(24);
  const [mapZoom, setMapZoom] = useState(1);
  const [isEditMapMode, setIsEditMapMode] = useState(false);
  const [mapGrid, setMapGrid] = useState<any[]>([]);
  const [mapTool, setMapTool] = useState('plot');
  const [mapSelectedPlot, setMapSelectedPlot] = useState('');
  const [isDrawing, setIsDrawing] = useState(false);
  const [lastDrawCell, setLastDrawCell] = useState<any>(null);

  // 🌟 Print Export States 🌟
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [allTaskImages, setAllTaskImages] = useState<any[]>([]);
  const [selectedExportImages, setSelectedExportImages] = useState<any[]>([]);
  const [isPresentationOpen, setIsPresentationOpen] = useState(false);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  // Extracted: [defects,
  const [defectModal, setDefectModal] = useState<any>({ isOpen: false, task: null, plotId: '' });
  const [newDefectText, setNewDefectText] = useState('');
  const [defectFiles, setDefectFiles] = useState<any[]>([]);
  useConstructionPreviewLifetime(defectFiles, actorScopeKey, () => setDefectFiles([]));
  const [isSubmittingDefect, setIsSubmittingDefect] = useState(false);

  // ==========================================
  // 2. HELPER FUNCTIONS
  // ==========================================
  const showConfirm = (title: string, message: string, onConfirmAction: any) => setDialogConfig({ isOpen: true, title, message, type: 'confirm', onConfirm: onConfirmAction });
  const showAlert = (title: string, message: string) => setDialogConfig({ isOpen: true, title, message, type: 'alert', onConfirm: null });
  const closeDialog = () => setDialogConfig({ ...dialogConfig, isOpen: false });

  const handleZoomIn = useCallback(() => setMapZoom(prev => Math.min(prev + 0.2, 2.5)), []);
  const handleZoomOut = useCallback(() => setMapZoom(prev => Math.max(prev - 0.2, 0.5)), []);
  const handleZoomReset = useCallback(() => setMapZoom(1), []);

  const getTaskStatus = (plannedEnd: any, actualEnd: any, progress: number) => {
    if (!plannedEnd) return { label: 'ยังไม่มีแผน', color: 'text-slate-500 bg-slate-100 border-slate-300', barColor: 'bg-slate-300', code: 'none' };
    const pEnd = new Date(plannedEnd).getTime(); const aEnd = actualEnd ? new Date(actualEnd).getTime() : Date.now(); const diffDays = Math.floor((aEnd - pEnd) / (1000 * 60 * 60 * 24));
    if (progress === 100) {
      if (diffDays <= 2 && diffDays >= -2) return { label: 'เสร็จตามแผน', color: 'text-emerald-700 bg-emerald-100 border-emerald-300', barColor: 'bg-emerald-500', code: 'completed' };
      if (diffDays < -2) return { label: 'เร็วกว่าแผน', color: 'text-indigo-700 bg-indigo-100 border-indigo-300', barColor: 'bg-indigo-500', code: 'ahead' };
      return { label: `เสร็จช้ากว่าแผน ${diffDays} วัน`, color: 'text-rose-700 bg-rose-100 border-rose-300', barColor: 'bg-rose-500', code: 'delayed' };
    } else {
      if (diffDays > 2) return { label: `ล่าช้า ${diffDays} วัน`, color: 'text-rose-700 bg-rose-100 border-rose-300', barColor: 'bg-rose-500', code: 'delayed' };
      return { label: 'กำลังดำเนินการ', color: 'text-blue-700 bg-blue-100 border-blue-300', barColor: 'bg-blue-500', code: 'on-track' };
    }
  };

  const plotOverallStatusMap = useMemo(() => {
    const map = new Map<string, any>();
    if (Array.isArray(plotOverallStatuses)) {
      for (let i = 0; i < plotOverallStatuses.length; i++) {
        const item = plotOverallStatuses[i];
        if (item && item.plot_id) {
          map.set(String(item.plot_id), item);
        }
      }
    }
    return map;
  }, [plotOverallStatuses]);

  const getPlotOverallStatus = useCallback((plotId: any) => {
    // 🌟 Phase 2 Optimization: Fetch pre-calculated status directly from Map (O(1))!
    const statusRecord = plotOverallStatusMap.get(String(plotId));
    
    if (!statusRecord) {
      return { actual: 0, planned: 0, status: 'none', label: 'รอดำเนินการ', colors: 'bg-white border-slate-300 text-slate-500' };
    }

    const actualAvg = Number(statusRecord.actual_avg) || 0;
    const plannedAvg = Number(statusRecord.planned_avg) || 0;
    const statusCode = statusRecord.status_code || 'none';

    const plotObj = plots.find((p: any) => String(p.id) === String(plotId));

    // 1. ถ้าโอนแล้ว => แสดงสีทอง (Gold/Amber) 🔑
    if (plotObj?.is_completed || plotObj?.sale_status === 'transferred') {
      return {
        actual: actualAvg,
        planned: plannedAvg,
        status: 'transferred',
        label: 'โอนกรรมสิทธิ์แล้ว',
        colors: 'bg-amber-100/90 border-amber-500 text-amber-800 shadow-[0_0_10px_rgba(245,158,11,0.3)]',
      };
    }

    // 2. ถ้าเป็นบ้านพร้อมขาย => แสดงสีฟ้าอมเขียว (Cyan)
    if (plotObj?.sale_status === 'ready_for_sale' || statusCode === 'ready_for_sale') {
      return {
        actual: actualAvg,
        planned: plannedAvg,
        status: 'ready_for_sale',
        label: 'พร้อมขาย/รอโอน',
        colors: 'bg-cyan-50 border-cyan-500 text-cyan-800',
      };
    }

    // 3. ถ้าเสร็จ 100% จากมุมมองฐานข้อมูลหรือทำจริงเสร็จ 100%
    if (statusCode === 'completed' || actualAvg >= 100) {
      return { actual: actualAvg, planned: plannedAvg, status: 'completed', label: 'เสร็จสมบูรณ์', colors: 'bg-emerald-50 border-emerald-500 text-emerald-800' };
    }

    if (statusCode === 'delayed') return { actual: actualAvg, planned: plannedAvg, status: 'delayed', label: 'ล่าช้ากว่าแผน', colors: 'bg-rose-100/90 border-rose-500 text-rose-800' };
    if (statusCode === 'ahead') return { actual: actualAvg, planned: plannedAvg, status: 'ahead', label: 'เร็วกว่าแผน', colors: 'bg-indigo-100/90 border-indigo-500 text-indigo-800' };
    if (statusCode === 'on-track') return { actual: actualAvg, planned: plannedAvg, status: 'on-track', label: 'ตามแผน', colors: 'bg-blue-100/90 border-blue-500 text-blue-800' };
    
    return { actual: actualAvg, planned: plannedAvg, status: 'none', label: 'รอดำเนินการ', colors: 'bg-white/90 border-slate-300 text-slate-500' };
  }, [plotOverallStatusMap, plots]);

  const getAdjacency = useCallback((x: number, y: number, type: string, plotId: string | null) => ({ hasTop: mapGrid.some(c => c.x === x && c.y === y - 1 && c.type === type && (type !== 'plot' || c.plotId === plotId)), hasBottom: mapGrid.some(c => c.x === x && c.y === y + 1 && c.type === type && (type !== 'plot' || c.plotId === plotId)), hasLeft: mapGrid.some(c => c.x === x - 1 && c.y === y && c.type === type && (type !== 'plot' || c.plotId === plotId)), hasRight: mapGrid.some(c => c.x === x + 1 && c.y === y && c.type === type && (type !== 'plot' || c.plotId === plotId)) }), [mapGrid]);

  // ==========================================
  // 3. API FETCHING & EFFECTS
  // ==========================================
  // fetchAllData extracted to hook


  useEffect(() => {
    const checkMobile = () => setIsRealMobile(window.innerWidth < 768);
    checkMobile(); window.addEventListener('resize', checkMobile); return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // 🌟 ระบบจำการล็อกอิน และตรวจจับเวลาหมดอายุ พร้อม Token Auto-Refresh ป้องกันการหลุดการเชื่อมต่อ 🌟
  useEffect(() => {
    if (LEGACY_AUTHORIZATION_CUTOVER_ENABLED) return;
    // กำหนดเวลา Timeout สำหรับกรณีไม่ได้ใช้งานเลยเป็นเวลา 24 ชั่วโมง (เพื่อความสะดวกของช่างหน้างาน)
    const TIMEOUT_MS = 24 * 60 * 60 * 1000;
    
    // 🛡️ เช็ค Session จาก Supabase Auth โดยตรง
    const checkSession = async () => {
      const ticket = legacyAuthEpoch.current;
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (ticket !== legacyAuthEpoch.current || logoutLockedRef.current) return;
        if (error || !session) {
          setLoggedInUser(null);
          localStorage.removeItem('buildtrack_last_active');
          return;
        }

        const lastActive = localStorage.getItem('buildtrack_last_active');
        if (!lastActive || (Date.now() - parseInt(lastActive) < TIMEOUT_MS)) {
          if (session.user.user_metadata?.role?.toLowerCase() === 'sales') setView('my-sales-workspace');
          setLoggedInUser(session.user.user_metadata);
          localStorage.setItem('buildtrack_last_active', Date.now().toString());
        } else {
          await supabase.auth.signOut();
          setLoggedInUser(null);
          localStorage.removeItem('buildtrack_last_active');
          void clearAllDeviceCaches();
        }
      } catch (err) {
        console.warn('Session check warning:', err);
      }
    };
    checkSession();

    // 📡 ดักฟังการต่ออายุ Token อัตโนมัติ (TOKEN_REFRESHED) และการล็อกเอาต์ ป้องกัน 401 Unauthorized
    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_OUT') {
        setLoggedInUser(null);
        localStorage.removeItem('buildtrack_last_active');
      } else if ((event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') && !logoutLockedRef.current) {
        if (session?.user?.user_metadata) {
          if (event === 'SIGNED_IN' && !hasInitialRedirectedRef.current
            && session.user.user_metadata.role?.toLowerCase() === 'sales') setView('my-sales-workspace');
          setLoggedInUser(session.user.user_metadata);
          localStorage.setItem('buildtrack_last_active', Date.now().toString());
        }
      }
    });

    const updateActivity = () => {
      const last = parseInt(localStorage.getItem('buildtrack_last_active') || '0');
      if (Date.now() - last > 30000) {
        localStorage.setItem('buildtrack_last_active', Date.now().toString());
      }
    };

    window.addEventListener('mousemove', updateActivity, { passive: true });
    window.addEventListener('keydown', updateActivity, { passive: true });
    window.addEventListener('click', updateActivity, { passive: true });
    window.addEventListener('touchstart', updateActivity, { passive: true });

    const interval = setInterval(async () => {
      const lastAct = localStorage.getItem('buildtrack_last_active');
      if (lastAct && (Date.now() - parseInt(lastAct) > TIMEOUT_MS)) {
        await supabase.auth.signOut();
        setLoggedInUser(null);
        localStorage.removeItem('buildtrack_last_active');
        void clearAllDeviceCaches();
        showAlert('เซสชันหมดอายุ', 'เนื่องจากไม่ได้ใช้งานเกิน 24 ชั่วโมง กรุณาล็อกอินใหม่ครับ 🔒');
      }
    }, 60000);

    return () => {
      authListener?.subscription?.unsubscribe();
      window.removeEventListener('mousemove', updateActivity);
      window.removeEventListener('keydown', updateActivity);
      window.removeEventListener('click', updateActivity);
      window.removeEventListener('touchstart', updateActivity);
      clearInterval(interval);
    };
  }, []);
  useEffect(() => {
    if (!LEGACY_AUTHORIZATION_CUTOVER_ENABLED || !trustedSession.error) return;
    setDialogConfig({ isOpen: true, title: 'เข้าสู่ระบบไม่ได้', message: trustedSession.error, type: 'alert', onConfirm: null });
    trustedSession.dismissError();
  }, [trustedSession.error, trustedSession.dismissError]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // loggedInUser fetchAllData extracted
  useEffect(() => { 
    if (!loggedInUser) {
      hasInitialRedirectedRef.current = false;
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('buildtrack_initial_landed');
      }
      return;
    }

    // 🎯 Only redirect to role-specific landing page once upon initial login / session launch
    const hasLanded = (typeof window !== 'undefined' && sessionStorage.getItem('buildtrack_initial_landed')) || hasInitialRedirectedRef.current;
    if (!hasLanded) {
      hasInitialRedirectedRef.current = true;
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('buildtrack_initial_landed', 'true');
      }
      if (loggedInUser?.role === 'Owner') {
        setView('global-feed'); 
      } else if (loggedInUser?.role?.toLowerCase() === 'sales') {
        setView('my-sales-workspace');
      }
    }
  }, [loggedInUser]);
  useEffect(() => { setScheduleInputs({}); }, [selectedPlot?.id]);

  // Lazy load specific plot details when opening plot view
  useEffect(() => {
    if (selectedPlot?.id && (view === 'house-detail' || view === 'task-progress' || view === 'defect-progress')) {
      fetchPlotDetails(selectedPlot.id);
    }
  }, [selectedPlot?.id, view, fetchPlotDetails]);

  // 🌟 Lazy load Analytics when opening reports (สำหรับทุกบทบาทที่มีสิทธิ์เข้าถึงหน้ารายงาน)
  useEffect(() => {
    if (view === 'reports') {
      fetchOwnerAnalyticsData();
    }
  }, [view, fetchOwnerAnalyticsData]);

  // 🌟 ระบบจับการกดปุ่มคีย์บอร์ด (ซ้าย, ขวา, ESC) สำหรับโหมด Presentation
  useEffect(() => {
    const handleKeyDown = (e: any) => {
      if (!isPresentationOpen) return;
      if (galleryImages.length > 0 || fullImageUrl) return; // ป้องกันการเลื่อนสไลด์หลักซ้อนกับแกลเลอรี่ภาพ
      
      const pPlots = plots.filter(p => p.project_name === selectedProject?.name);
      
      if (e.key === 'ArrowRight') setCurrentSlideIndex(prev => Math.min(prev + 1, pPlots.length - 1));
      if (e.key === 'ArrowLeft') setCurrentSlideIndex(prev => Math.max(prev - 1, 0));
      if (e.key === 'Escape') setIsPresentationOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPresentationOpen, plots, selectedProject?.name, galleryImages.length, fullImageUrl]);

  // 🌟 ระบบจับการกดปุ่มคีย์บอร์ด (ซ้าย, ขวา, ESC) สำหรับ Gallery Lightbox และ FullImage
  useEffect(() => {
    const handleKeyDown = (e: any) => {
      if (galleryImages.length === 0 && !fullImageUrl) return;
      
      if (galleryImages.length > 0) {
        if (e.key === 'ArrowRight') setGalleryIndex(prev => Math.min(prev + 1, galleryImages.length - 1));
        if (e.key === 'ArrowLeft') setGalleryIndex(prev => Math.max(prev - 1, 0));
      }

      if (e.key === 'Escape') {
        setGalleryImages([]);
        setFullImageUrl(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullImageUrl, galleryImages.length]);
  // 🌟 ระบบติดตามสถานะผู้ใช้งาน (Online Tracker)
  useEffect(() => {
    if (LEGACY_AUTHORIZATION_CUTOVER_ENABLED) return;
    if (!loggedInUser?.username) return;
    
    const updateLastSeen = async () => {
      try {
        await supabase.rpc('update_user_last_seen', { p_username: loggedInUser.username });
      } catch (e) {
        console.error('Failed to update last seen', e);
      }
    };
    
    // อัปเดตทันทีที่ล็อกอิน หรือเข้าใช้งาน
    updateLastSeen();
    
    // อัปเดตสถานะทุกๆ 3 นาที (180000 ms)
    const intervalId = setInterval(updateLastSeen, 180000);
    return () => clearInterval(intervalId);
  }, [loggedInUser?.username]);

  // ==========================================
  // 4. HANDLERS
  // ==========================================
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const pendingChristmasGreetingRef = useRef(false);
  const {
    isChristmas: isChristmasTheme,
    snowEnabled: christmasSnowEnabled,
    toggleSnow: toggleChristmasSnow,
  } = useChristmasSnowPreference();
  const [headerNewYearGreeting, setHeaderNewYearGreeting] = useState<string>(NEW_YEAR_WORK_GREETINGS[0]);
  const [mobileGreetingDismissed, setMobileGreetingDismissed] = useState(false);

  useEffect(() => {
    if (!isChristmasTheme) return;
    setHeaderNewYearGreeting((prev) => pickRandomNewYearGreeting(prev));
  }, [isChristmasTheme]);

  useEffect(() => {
    if (!pendingChristmasGreetingRef.current || !loggedInUser?.username) return;
    pendingChristmasGreetingRef.current = false;
    if (isChristmasTheme) {
      const greeting = pickRandomNewYearGreeting();
      setHeaderNewYearGreeting(greeting);
      setMobileGreetingDismissed(false);
      showToast(`🎄 ยินดีต้อนรับคุณ ${loggedInUser.username}!\n${greeting}`, 'festive', 6500);
    }
  }, [loggedInUser?.username, isChristmasTheme, showToast]);

  const handleLogin = async () => {
    if (logoutPendingRef.current || isLoggingIn) return;
    if (LEGACY_AUTHORIZATION_CUTOVER_ENABLED) {
      if (!loginData.username || !/^\d{4}$/.test(loginData.pin)) return;
      pendingChristmasGreetingRef.current = true;
      const request = trustedSession.login(loginData.username, loginData.pin);
      logoutLockedRef.current = false;
      setLogoutLocked(false);
      await request;
      return;
    }
    if (!loginData.username || !loginData.pin) return;
    pendingChristmasGreetingRef.current = true;
    const ticket = ++legacyAuthEpoch.current;
    setIsLoggingIn(true);
    try {
      // 🛡️ เข้าสู่ระบบอย่างปลอดภัยผ่าน Supabase Auth
      const email = `${loginData.username.toLowerCase().replace(/\s/g, '')}@buildtrack.local`;
      const password = `${loginData.pin}BT!`;

      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (ticket !== legacyAuthEpoch.current || logoutPendingRef.current) return;
      
      if (error) {
        setIsLoggingIn(false);
        return showAlert('ล้มเหลว', `เข้าสู่ระบบไม่ได้: ${error.message} (Email: ${email})`);
      }

      // ดึงข้อมูล User (username, role) ที่เก็บไว้ใน metadata ตอน Migrate
      const userMeta = data.user.user_metadata;
      logoutLockedRef.current = false;
      setLogoutLocked(false);
      setLoggedInUser(userMeta);
      localStorage.setItem('buildtrack_last_active', Date.now().toString());
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('buildtrack_initial_landed', 'true');
      }
      hasInitialRedirectedRef.current = true;

      // 🎯 เข้าสู่หน้าเริ่มต้นเฉพาะตอน Login ครั้งแรกเท่านั้น
      if (userMeta?.role === 'Owner') {
        setView('global-feed');
      } else if (userMeta?.role?.toLowerCase() === 'sales') {
        setView('my-sales-workspace');
      } else {
        setView('dashboard');
      }
    } catch (e: any) {
      showAlert('Error', e.message);
    } finally {
      setIsLoggingIn(false);
    }
  };
  // 🌟 ฟังก์ชันเพิ่ม/แก้ไขแบบบ้าน พร้อมระบบอัปเดตชื่ออัตโนมัติป้องกันลิงก์พัง
  const [houseTypeForm, setHouseTypeForm] = useState<{
    id: string;
    type_name: string;
    memo: string;
    floor_count: number | null;
    is_infrastructure?: boolean;
  }>({ id: '', type_name: '', memo: '', floor_count: null, is_infrastructure: false });
  const [isEditingType, setIsEditingType] = useState(false);
  // 🌟 ฟังก์ชันบันทึกข้อมูลแบบบ้าน (เพิ่มใหม่ / แก้ไข)
  const handleSaveHouseType = async () => {
    if (!houseTypeForm.type_name.trim()) {
      return showAlert('แจ้งเตือน', houseTypeForm.is_infrastructure ? 'กรุณาระบุชื่องานสาธารณูปโภคครับ' : 'กรุณาระบุชื่อแบบบ้านครับ');
    }

    // สำหรับแบบบ้านใหม่ที่ไม่ใช่งานโครงสร้างพื้นฐาน ต้องบังคับให้เลือก 1 หรือ 2 ชั้น
    if (!isEditingType && !houseTypeForm.is_infrastructure) {
      if (houseTypeForm.floor_count !== 1 && houseTypeForm.floor_count !== 2) {
        return showAlert('แจ้งเตือน', 'กรุณาระบุจำนวนชั้นของแบบบ้าน (บ้านชั้นเดียว หรือ บ้านสองชั้น) ก่อนบันทึกครับ');
      }
    }

    // ตรวจสอบค่า floor_count ให้เป็น 1, 2 หรือ null เท่านั้น
    let floorCountValue: number | null = null;
    if (houseTypeForm.is_infrastructure) {
      floorCountValue = null;
    } else if (houseTypeForm.floor_count === 1 || houseTypeForm.floor_count === 2) {
      floorCountValue = houseTypeForm.floor_count;
    } else if (houseTypeForm.floor_count !== null && houseTypeForm.floor_count !== undefined) {
      return showAlert('แจ้งเตือน', 'ค่าจำนวนชั้นไม่ถูกต้อง ต้องเป็น 1 หรือ 2 ชั้น เท่านั้นครับ');
    }

    setIsSubmitting(true);
    try {
      if (isEditingType) {
        // อัปเดตแบบบ้านเดิม
        const { error } = await supabase.from('house_types')
          .update({
            type_name: houseTypeForm.type_name.trim(),
            memo: houseTypeForm.memo || '',
            floor_count: floorCountValue,
            is_infrastructure: !!houseTypeForm.is_infrastructure
          })
          .eq('id', houseTypeForm.id);
        if (error) throw error;
        showToast(houseTypeForm.is_infrastructure ? 'แก้ไขข้อมูลงวดงานสาธารณูปโภคเรียบร้อยแล้ว' : 'แก้ไขข้อมูลแบบบ้านเรียบร้อยแล้ว', "success");
      } else {
        // เพิ่มแบบบ้านใหม่
        const { error } = await supabase.from('house_types')
          .insert([{
            type_name: houseTypeForm.type_name.trim(),
            memo: houseTypeForm.memo || '',
            floor_count: floorCountValue,
            is_infrastructure: !!houseTypeForm.is_infrastructure
          }]);
        if (error) throw error;
        showToast(houseTypeForm.is_infrastructure ? 'เพิ่มงานสาธารณูปโภคเข้าสู่ระบบเรียบร้อยแล้ว' : 'เพิ่มแบบบ้านใหม่เข้าสู่ระบบเรียบร้อยแล้ว', "success");
      }

      // ล้างค่าฟอร์มและโหลดข้อมูลใหม่
      setHouseTypeForm({ id: '', type_name: '', memo: '', floor_count: null, is_infrastructure: false });
      setIsEditingType(false);
      await fetchAllData();
    } catch (e: any) {
      showAlert('ล้มเหลว', (e as Error).message);
    } finally {
      setIsSubmitting(false);
    }
  };


  // 🌟 ฟังก์ชันจัดการงวดงาน (Task Templates)
  const [editingTaskHouseId, setEditingTaskHouseId] = useState('');
  const [copySourceHouseId, setCopySourceHouseId] = useState('');
  const [taskForm, setTaskForm] = useState({ id: '', task_name: '', task_order: '', cost: '' });
  const [isEditingTask, setIsEditingTask] = useState(false);

  const handleCopyTasks = async () => {
    if (!editingTaskHouseId || !copySourceHouseId) return showAlert('ข้อผิดพลาด', 'กรุณาเลือกแบบบ้านต้นฉบับ');
    if (editingTaskHouseId === copySourceHouseId) return showAlert('ข้อผิดพลาด', 'ไม่สามารถคัดลอกเข้าตัวเองได้');
    
    // Check if current house type already has tasks
    const existingTasks = taskTemplates.filter((t:any) => t.house_type_id === editingTaskHouseId);
    if (existingTasks.length > 0) {
      if (!(await appConfirm('แบบบ้านนี้มีงวดงานอยู่แล้ว การคัดลอกจะเพิ่มต่อท้ายงวดงานที่มีอยู่ ยืนยันดำเนินการต่อหรือไม่?'))) return;
    }

    setIsSubmitting(true);
    try {
      const sourceTasks = taskTemplates.filter((t:any) => t.house_type_id === copySourceHouseId);
      if (sourceTasks.length === 0) {
        setIsSubmitting(false);
        return showAlert('ข้อผิดพลาด', 'แบบบ้านต้นฉบับยังไม่มีงวดงาน');
      }
      
      let nextOrder = existingTasks.length > 0 ? Math.max(...existingTasks.map((t:any) => t.task_order)) + 1 : 1;
      
      // We will sort source by task_order so they copy in sequence
      const sortedSource = [...sourceTasks].sort((a:any, b:any) => a.task_order - b.task_order);

      const newTasks = sortedSource.map(t => {
        const insertOrder = nextOrder++;
        return {
          house_type_id: editingTaskHouseId,
          task_name: t.task_name,
          task_order: insertOrder,
          cost: t.cost || 0
        };
      });
      
      const { error } = await supabase.from('task_templates').insert(newTasks);
      if (error) throw error;
      
      showToast('คัดลอกงวดงานสำเร็จ', 'success');
      await fetchAllData();
      setCopySourceHouseId('');
    } catch (e: any) {
      showAlert('ข้อผิดพลาด', e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveTask = async () => {
    if (!editingTaskHouseId) return showAlert('ข้อผิดพลาด', 'กรุณาเลือกแบบบ้านก่อน');
    if (!taskForm.task_name.trim() || !taskForm.task_order) return showAlert('ข้อผิดพลาด', 'กรุณากรอกชื่อและลำดับงาน');

    setIsSubmitting(true);
    try {
      const newOrder = parseInt(taskForm.task_order);
      
      // ดึงงานทั้งหมดของแบบบ้านนี้
      const { data: existingTasks, error: fetchError } = await supabase
        .from('task_templates')
        .select('id, task_order')
        .eq('house_type_id', editingTaskHouseId)
        .order('task_order', { ascending: true });
        
      if (fetchError) throw fetchError;

      const conflictTask = existingTasks?.find(t => t.task_order === newOrder && t.id !== taskForm.id);
      
      if (conflictTask) {
        const tasksToUpdate: { id: string, task_order: number }[] = [];
        
        if (isEditingTask) {
          const oldOrder = existingTasks?.find(t => t.id === taskForm.id)?.task_order;
          if (oldOrder) {
            existingTasks.forEach(t => {
              if (t.id === taskForm.id) return;
              if (newOrder < oldOrder && t.task_order >= newOrder && t.task_order < oldOrder) {
                tasksToUpdate.push({ id: t.id, task_order: t.task_order + 1 });
              } else if (newOrder > oldOrder && t.task_order > oldOrder && t.task_order <= newOrder) {
                tasksToUpdate.push({ id: t.id, task_order: t.task_order - 1 });
              }
            });
          }
        } else {
          existingTasks.forEach(t => {
            if (t.task_order >= newOrder) {
              tasksToUpdate.push({ id: t.id, task_order: t.task_order + 1 });
            }
          });
        }
        
        if (tasksToUpdate.length > 0) {
          // ต้องทำเรียงลำดับจากบนลงล่าง หรือล่างขึ้นบนให้ถูกต้องเพื่อเลี่ยงปัญหาลำดับซ้ำกันชั่วคราว
          // แม้ว่า Supabase update จะไม่ได้มี constraint แต่เซฟไว้ก่อน
          await Promise.all(tasksToUpdate.map(t => 
            supabase.from('task_templates').update({ task_order: t.task_order }).eq('id', t.id)
          ));
        }
      }

      if (isEditingTask) {
        // อัปเดตงานเดิม
        const { error } = await supabase.from('task_templates')
          .update({ task_name: taskForm.task_name.trim(), task_order: newOrder, cost: parseFloat(taskForm.cost) || 0 })
          .eq('id', taskForm.id);
        if (error) throw error;
        showToast('แก้ไขงวดงานเรียบร้อยแล้ว', "success");
      } else {
        // เพิ่มงานใหม่
        const { error } = await supabase.from('task_templates')
          .insert([{ house_type_id: editingTaskHouseId, task_name: taskForm.task_name.trim(), task_order: newOrder, cost: parseFloat(taskForm.cost) || 0 }]);
        if (error) throw error;
        showToast('เพิ่มงวดงานใหม่เรียบร้อยแล้ว', "success");
      }
      setTaskForm({ id: '', task_name: '', task_order: '', cost: '' });
      setIsEditingTask(false);
      await fetchAllData();
    } catch (e: any) {
      showAlert('ล้มเหลว', e.message);
    }
    setIsSubmitting(false);
  };

  const handleDeleteTask = async (task: any) => {
    setIsSubmitting(true);
    try {
      // 🎯 ตรวจสอบความสัมพันธ์ทุกตารางพร้อมกัน (parallel) แทนการรอทีละอัน
      const [
        { data: updatesCheck },
        { data: schedulesCheck },
        { data: assignmentsCheck },
        { data: defectsCheck },
      ] = await Promise.all([
        supabase.from('task_updates').select('id').eq('task_template_id', task.id).limit(1),
        supabase.from('plot_task_schedules').select('id').eq('task_template_id', task.id).limit(1),
        supabase.from('plot_task_assignments').select('id').eq('task_template_id', task.id).limit(1),
        supabase.from('defects').select('id').eq('task_id', task.id).limit(1),
      ]);

      // รวบรวมผลลัพธ์ว่ามีตารางไหนเจอข้อมูลบ้างไหม?
      const isUsed = (updatesCheck && updatesCheck.length > 0) ||
        (schedulesCheck && schedulesCheck.length > 0) ||
        (assignmentsCheck && assignmentsCheck.length > 0) ||
        (defectsCheck && defectsCheck.length > 0);

      if (isUsed) {
        // 🛑 ถ้าเจอว่าถูกใช้งานแล้ว ให้บล็อกการลบ และแจ้งเตือนทันที
        setIsSubmitting(false);
        return showAlert(
          'ไม่อนุญาตให้ลบ ❌',
          `ไม่สามารถลบงาน "${task.task_name}" ได้\n\nเนื่องจากงานนี้ถูกนำไปใช้งานแล้วในบางแปลง (มีการอัปเดตงาน, ผูกแผนงาน, หรือแจ้งซ่อม)\n\nกรุณาลบข้อมูลที่เกี่ยวข้องออกให้หมดก่อน จึงจะสามารถลบงวดงานนี้ได้ครับ`
        );
      }

      // 🟢 สเต็ป 2: ถ้างานนี้เป็นงานใหม่เอี่ยม ยังไม่เคยถูกใช้งานเลย ค่อยอนุญาตให้ลบได้
      setIsSubmitting(false);
      showConfirm('ยืนยันลบงวดงาน', `คุณแน่ใจหรือไม่ว่าต้องการลบงาน "${task.task_name}"?\n(ตรวจสอบแล้ว งานนี้ยังไม่เคยถูกใช้งาน สามารถลบได้อย่างปลอดภัย)`, async () => {
        setIsSubmitting(true);
        try {
          const { error } = await supabase.from('task_templates').delete().eq('id', task.id);
          if (error) throw error;

          await fetchAllData();
          closeDialog();
          showToast('ลบงวดงานออกจากระบบเรียบร้อยแล้ว', "success");
        } catch (e: any) {
          showAlert('ล้มเหลว', 'เกิดข้อผิดพลาดในการลบ: ' + e.message);
        }
        setIsSubmitting(false);
      });

    } catch (e: any) {
      setIsSubmitting(false);
      showAlert('ข้อผิดพลาด', 'ไม่สามารถตรวจสอบสถานะการใช้งานของงานนี้ได้');
    }
  };

  // 🌟 Toggle Progress Counted
  const handleToggleProgressCounted = async (task: any) => {
    try {
      setIsSubmitting(true);
      const newValue = task.is_progress_counted === false ? true : false;
      const { error } = await supabase.from('task_templates').update({ is_progress_counted: newValue }).eq('id', task.id);
      if (error) throw error;
      await fetchAllData();
      showToast(newValue ? 'เปิดใช้นำมาคำนวณเรียบร้อย' : 'ปิดการนำมาคำนวณเรียบร้อย', 'success');
    } catch (e: any) {
      showAlert('ข้อผิดพลาด', e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // 🌟 Exclusion Modal Logic (Bulk N/A) 🌟
  const handleOpenExclusionModal = async (task: any) => {
    try {
      setIsSubmitting(true);
      const { data: plotsData } = await supabase.from('plots').select('id, project_name').eq('house_type_id', task.house_type_id);
      
      const { data: ptaData } = await supabase.from('plot_task_assignments')
        .select('plot_id, is_excluded')
        .eq('task_template_id', task.id);
        
      const ptaMap: any = {};
      ptaData?.forEach(p => ptaMap[p.plot_id] = p.is_excluded);

      const formattedPlots = (plotsData || []).map(p => ({
        id: p.id,
        project_name: p.project_name,
        is_excluded: !!ptaMap[p.id]
      })).sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true, sensitivity: 'base' }));

      setExclusionModal({ isOpen: true, task, plots: formattedPlots });
    } catch (e: any) {
      showAlert('ข้อผิดพลาด', 'ไม่สามารถโหลดข้อมูลแปลงได้');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveExclusion = async () => {
    try {
      setIsSubmitting(true);
      const { task, plots } = exclusionModal;
      
      for (const p of plots) {
         const { data: existing } = await supabase.from('plot_task_assignments')
             .select('current_progress, actual_start_date, actual_end_date')
             .eq('plot_id', p.id).eq('task_template_id', task.id).maybeSingle();
             
         await supabase.from('plot_task_assignments').upsert({
             plot_id: p.id,
             task_template_id: task.id,
             is_excluded: p.is_excluded,
             current_progress: existing ? existing.current_progress : 0,
             actual_start_date: existing ? existing.actual_start_date : null,
             actual_end_date: existing ? existing.actual_end_date : null
         }, { onConflict: 'plot_id,task_template_id' });
      }
      
      await fetchAllData();
      showToast('บันทึกการตั้งค่าข้อยกเว้นเรียบร้อยแล้ว', 'success');
      setExclusionModal({ isOpen: false, task: null, plots: [] });
    } catch (e: any) {
      showAlert('ข้อผิดพลาด', e.message);
    } finally {
      setIsSubmitting(false);
    }
  };
  const handleLogout = () => {
    if (logoutPendingRef.current) return;
    showConfirm('ยืนยันการออกจากระบบ', 'คุณแน่ใจหรือไม่ว่าต้องการออกจากระบบ?', async () => {
      if (logoutPendingRef.current) return;
      logoutPendingRef.current = true;
      logoutLockedRef.current = true;
      legacyAuthEpoch.current++;
      setTransferMatrixState(null);
      void clearAllDeviceCaches();
      setLogoutLocked(true);
      setIsLoggingOut(true);
      
      // 🌟 ล้างความจำในเบราว์เซอร์ทิ้ง
      localStorage.removeItem('buildtrack_last_active');
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('buildtrack_initial_landed');
      }
      hasInitialRedirectedRef.current = false;

      setLoggedInUser(null);
      setLoginData({ username: '', pin: '' });
      setView('dashboard'); setSelectedProject(null);
      setProjects([]);
      setPlots([]);
      setIsEditMapMode(false);
      setIsMobilePreview(false);

      closeDialog(); // ปิดหน้าต่างยืนยัน
      // Hide account data immediately; do not wait for the remote sign-out response.
      // Keep the existing logout scope and prevent a new login racing this request.
      try {
        if (LEGACY_AUTHORIZATION_CUTOVER_ENABLED) await trustedSession.logout();
        else {
          const { error } = await supabase.auth.signOut();
          if (error) throw error;
        }
      } catch {
        showAlert('ออกจากระบบยังไม่สำเร็จ', 'ข้อมูลบัญชีถูกซ่อนแล้ว แต่เซิร์ฟเวอร์ยังยืนยันการออกจากระบบไม่ได้ กรุณาลองเข้าสู่ระบบใหม่');
      } finally {
        logoutPendingRef.current = false;
        setIsLoggingOut(false);
      }
    });
  };

  const handleNotifClick = async (notif: any) => {
    if (!notif.is_read) { await supabase.from('notifications').update({ is_read: true }).eq('id', notif.id); await fetchAllData(); }
    setShowNotifs(false);
    if (isHouseRegistrationNotification(notif?.message)) {
      if (notif?.plot_id) setAdminDocsFocusPlotId(String(notif.plot_id));
      setView('sales-admin-docs');
      return;
    }
    const pInfo = plots.find(p => p.id === notif.plot_id); const pProject = projects.find(pj => pj.name === pInfo?.project_name); const tInfo = taskTemplates.find(t => t.id === notif.task_template_id);
    if (pInfo && pProject && tInfo) { setSelectedProject(pProject); setSelectedPlot(pInfo); setSelectedTask(tInfo); setView('task-progress'); }
  };

  const handleSaveAllSchedules = async (options?: { skipClearInputs?: boolean }): Promise<{ success: boolean; error?: string }> => {
    setIsSubmitting(true);
    try {
      const payloads: any[] = []; Object.keys(scheduleInputs).forEach(taskId => { const plan = scheduleInputs[taskId]; if (plan.start && plan.end) { payloads.push({ plot_id: selectedPlot.id, task_template_id: taskId, planned_start: plan.start, planned_end: plan.end }); } });
      if (payloads.length === 0) {
        setIsSubmitting(false);
        if (options?.skipClearInputs) {
          return { success: true };
        }
        showAlert('แจ้งเตือน', 'ไม่มีการแก้ไขข้อมูล หรือกรอกวันที่ไม่ครบครับ');
        return { success: false, error: 'ไม่มีการแก้ไขข้อมูล หรือกรอกวันที่ไม่ครบครับ' };
      }
      // 🌟 ตรวจสอบวันที่ทุกรายการก่อน ก่อนที่จะแตะ Database 🌟
      for (const p of payloads) { if (new Date(p.planned_end) < new Date(p.planned_start)) throw new Error('วันสิ้นสุดต้องอยู่หลังวันเริ่มงานครับ'); }
      // 🌟 upsert แบบ batch ครั้งเดียว แทนการ delete+insert ทีละรายการ (atomic & fast) 🌟
      const { error } = await supabase.from('plot_task_schedules').upsert(payloads, { onConflict: 'plot_id,task_template_id' });
      if (error) throw error;
      if (!options?.skipClearInputs) {
        showToast('บันทึกแผนงานทั้งหมดเรียบร้อยแล้ว', "success");
        setScheduleInputs({});
      }
      await fetchAllData();
      setIsSubmitting(false);
      return { success: true };
    } catch (e: any) { showAlert('Error', (e as Error).message); setIsSubmitting(false); return { success: false, error: (e as Error).message }; }
  };

  // 🌟 ฟังก์ชันดึงแผนงานแบบมีระบบ Auto-Shift (เลื่อนวันให้อัตโนมัติ)
  const handleConfirmCopy = () => {
    const newInputs: any = { ...scheduleInputs };
    // ดึงงานทั้งหมดและจัดเรียงตามลำดับ (1, 2, 3...)
    const sourceTasks = taskTemplates.filter(t => t.house_type_id === selectedPlot.house_type_id).sort((a, b) => a.task_order - b.task_order);
    let hasData = false;

    // 1. หาวันเริ่มงานของงาน "ลำดับแรกสุด" ที่มีข้อมูลของแปลงต้นฉบับ
    let originalFirstStartDate = null;
    for (const task of sourceTasks) {
      const sourcePlan = schedules[`${copySourcePlot}-${task.id}`];
      if (sourcePlan && sourcePlan.planned_start) {
        originalFirstStartDate = new Date(sourcePlan.planned_start).getTime();
        break;
      }
    }

    // 2. คำนวณส่วนต่างเวลา (Offset) ระหว่างวันต้นฉบับ กับวันที่ผู้ใช้กำหนดใหม่
    let offsetMs = 0;
    if (originalFirstStartDate && copyStartDate) {
      const newStartMs = new Date(copyStartDate).getTime();
      offsetMs = newStartMs - originalFirstStartDate;
    }

    // 3. วนลูปบวกจำนวนวัน (Offset) เข้าไปในทุกๆ งาน
    sourceTasks.forEach(task => {
      const sourcePlan = schedules[`${copySourcePlot}-${task.id}`];
      if (sourcePlan && sourcePlan.planned_start && sourcePlan.planned_end) {
        // เอาวันที่เดิมมาบวก Offset ที่คำนวณไว้
        const shiftedStart = new Date(new Date(sourcePlan.planned_start).getTime() + offsetMs);
        const shiftedEnd = new Date(new Date(sourcePlan.planned_end).getTime() + offsetMs);

        // คำนวณระยะเวลาจำนวนวัน (Duration) ส่งไปด้วย
        const durationDiff = shiftedEnd.getTime() - shiftedStart.getTime();
        const durationDays = String(Math.max(0, Math.ceil(durationDiff / (1000 * 60 * 60 * 24))) + 1);

        newInputs[task.id] = {
          start: shiftedStart.toISOString().split('T')[0],
          end: shiftedEnd.toISOString().split('T')[0],
          duration: durationDays
        };
        hasData = true;
      }
    });

    if (!hasData) { showAlert('แจ้งเตือน', 'แปลงต้นทางที่คุณเลือกยังไม่มีข้อมูลแผนงานครับ'); return; }
    setScheduleInputs(newInputs);
    setCopyModalOpen(false);
    setCopySourcePlot('');
    setCopyStartDate('');
    showToast('ดึงข้อมูลและปรับเลื่อนแผนงานอัตโนมัติสำเร็จ! กรุณากด "บันทึก" ด้านขวาบน เพื่อยืนยันลงระบบครับ', "success");
  };
  const handleExportCSV = () => {
    let csvContent = "\uFEFFชื่อโครงการ,รหัสแปลง (Plot),แบบบ้าน,โฟร์แมน,ความคืบหน้าจริง (%),ความคืบหน้าตามแผน (%),สถานะ\n";
    displayPlots.forEach(plot => { const statusInfo = getPlotOverallStatus(plot.id); csvContent += `${plot.project_name?.replace(/,/g, ' ')},${(plot.plot_name || plot.id)?.replace(/,/g, ' ')},${plot.type?.replace(/,/g, ' ')},${plot.foreman?.replace(/,/g, ' ') || 'ไม่ระบุ'},${plot.progress}%,${statusInfo.planned}%,${statusInfo.label}\n`; });
    // 🌟 ใช้ Blob แทน encodeURI เพื่อรองรับภาษาไทยและอักขระพิเศษได้ถูกต้อง 🌟
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.setAttribute("href", url); link.setAttribute("download", `BuildTrack_Report_${new Date().toISOString().split('T')[0]}.csv`); document.body.appendChild(link); link.click(); document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const paintCell = useCallback((x: any, y: any) => setMapGrid((prev: any) => [...prev.filter((c: any) => !((c.type === 'plot' || c.type === 'road' || c.type === 'park') && c.x === x && c.y === y)), { id: `${x}-${y}`, type: mapTool, x, y, plotId: mapTool === 'plot' ? mapSelectedPlot : null }]), [mapTool, mapSelectedPlot]);
  const eraseCell = useCallback((x: any, y: any) => setMapGrid((prev: any) => prev.filter((c: any) => !((c.type === 'plot' || c.type === 'road' || c.type === 'park') && c.x === x && c.y === y))), []);
  const toggleFence = useCallback((dir: any, x: any, y: any, mode: any) => { setMapGrid((prev: any) => { const id = `fence-${dir}-${x}-${y}`; if (mode === 'add') { return prev.some((c: any) => c.id === id) ? prev : [...prev, { id, type: `fence-${dir}`, x, y }]; } else { return prev.filter((c: any) => c.id !== id); } }); }, []);
  const handleMouseDown = useCallback((x: any, y: any) => { if (!isEditMapMode) return; setIsDrawing(true); setLastDrawCell({ x, y }); if (mapTool === 'eraser') eraseCell(x, y); else if (mapTool === 'plot' || mapTool === 'road' || mapTool === 'park') { if (mapTool === 'plot' && !mapSelectedPlot) { setIsDrawing(false); return showAlert('แจ้งเตือน', 'เลือกรหัสแปลงก่อน'); } paintCell(x, y); } }, [isEditMapMode, mapTool, mapSelectedPlot, eraseCell, paintCell, showAlert]);
  const handleMouseEnter = useCallback((x: any, y: any) => { if (!isDrawing || !isEditMapMode) return; if (mapTool === 'fence' || mapTool === 'eraser') { if (lastDrawCell) { const dx = x - lastDrawCell.x, dy = y - lastDrawCell.y; if (Math.abs(dx) >= 1 && dy === 0) toggleFence('v', Math.max(x, lastDrawCell.x), y, mapTool === 'eraser' ? 'erase' : 'add'); else if (Math.abs(dy) >= 1 && dx === 0) toggleFence('h', x, Math.max(y, lastDrawCell.y), mapTool === 'eraser' ? 'erase' : 'add'); } if (mapTool === 'eraser') eraseCell(x, y); setLastDrawCell({ x, y }); } else { paintCell(x, y); setLastDrawCell({ x, y }); } }, [isDrawing, isEditMapMode, mapTool, lastDrawCell, toggleFence, eraseCell, paintCell]);
  const handleMouseUp = useCallback(() => { setIsDrawing(false); setLastDrawCell(null); }, []);
  const handleSaveMap = useCallback(async () => { setIsSubmitting(true); try { const finalGrid = [...mapGrid.filter(c => c.type !== 'config'), { id: 'GRID_CONFIG', type: 'config', cols: gridCols, rows: gridRows }]; await supabase.from('projects').update({ layout_data: finalGrid }).eq('name', selectedProject.name); showToast('บันทึกแผนผังเรียบร้อย!', "success"); await fetchAllData(); setSelectedProject((prev: any) => ({ ...prev, layout_data: finalGrid })); setIsEditMapMode(false); } catch (e: any) { showAlert('Error', (e as Error).message); } finally { setIsSubmitting(false); } }, [mapGrid, gridCols, gridRows, selectedProject, fetchAllData, showToast, showAlert]);

  // =========================================================================
  // 🌟 ADMIN / PROCUREMENT FORMS HANDLERS (ฟังก์ชันกรอกข้อมูลทำงานจริง 100%) 🌟
  // =========================================================================
  const handleAddUser = async () => {
    if (!canManageAccounts) return showAlert('ยืนยันสิทธิ์', TRUSTED_AUTH_ERROR);
    if (!newUser.name.trim() || allUsers.some(u => u.username === newUser.name.trim())) return showAlert('แจ้งเตือน', 'ระบุชื่อให้ถูกต้องและไม่ซ้ำ');
    setIsSubmitting(true);
    try {
      if (GUARDED_ACCOUNT_COMMANDS_ENABLED) {
        await runGuardedAccountCommand(supabase, { action: 'create', username: newUser.name.trim(), role: newUser.role });
      } else {
        // Retain existing behavior only until the coordinated account SQL cutover.
        if (newUser.role === 'Foreman') await supabase.from('foremen').insert([{ name: newUser.name.trim() }]);
        const { error } = await supabase.rpc('admin_create_user', {
          p_username: newUser.name.trim(), p_role: newUser.role
        });
        if (error) throw error;
      }

      setNewUser({ ...newUser, name: '' });
      const { data } = await supabase.from('users').select('*').order('role', { ascending: true }).order('username', { ascending: true });
      setAllUsers(data || []);
      showToast(`เพิ่มผู้ใช้งานเรียบร้อยแล้ว!`, "success");
    } catch (e: any) { showAlert('Error', (e as Error).message); } finally { setIsSubmitting(false); }
  };

  const handleDeleteUser = (id: any, name: any, role: any) => {
    if (!canManageAccounts) return showAlert('ยืนยันสิทธิ์', TRUSTED_AUTH_ERROR);
    showConfirm('ยืนยันลบ', `ลบผู้ใช้งาน ${name}?`, async () => {
      try {
        if (GUARDED_ACCOUNT_COMMANDS_ENABLED) {
          await runGuardedAccountCommand(supabase, { action: 'delete', username: name });
        } else {
          if (role === 'Foreman') await supabase.from('foremen').delete().eq('name', name);
          const { error } = await supabase.rpc('admin_delete_user', { p_username: name });
          if (error) throw error;
        }
        
        const { data } = await supabase.from('users').select('*').order('role', { ascending: true }).order('username', { ascending: true });
        setAllUsers(data || []); closeDialog();
      } catch (e: any) { showAlert('Error', (e as Error).message); }
    });
  };

  const handleEditUsername = async (id: string, oldUsername: string) => {
    if (!canManageAccounts) return showAlert('ยืนยันสิทธิ์', TRUSTED_AUTH_ERROR);
    const newUsername = await appPrompt(`เปลี่ยนชื่อ ID สำหรับ ${oldUsername}:`, {
      title: 'เปลี่ยนชื่อผู้ใช้งาน (ID)',
      defaultValue: oldUsername,
      placeholder: 'ระบุชื่อผู้ใช้งานใหม่',
    });
    if (!newUsername || newUsername.trim() === '' || newUsername.trim() === oldUsername) return;
    
    setIsSubmitting(true);
    try {
      const { error } = await supabase.rpc('admin_change_username', {
        p_old_username: oldUsername,
        p_new_username: newUsername.trim()
      });
      if (error) {
        if (error.message.includes('already exists')) throw new Error('ชื่อนี้มีคนใช้แล้วครับ');
        throw error;
      }
      
      const { data } = await supabase.from('users').select('*').order('role', { ascending: true }).order('username', { ascending: true });
      setAllUsers(data || []);
      showToast(`เปลี่ยนชื่อ ID จาก ${oldUsername} เป็น ${newUsername.trim()} สำเร็จ!`, "success");
    } catch (e: any) {
      showAlert('Error', (e as Error).message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditPassword = async (id: string, username: string) => {
    if (!canManageAccounts) return showAlert('ยืนยันสิทธิ์', TRUSTED_AUTH_ERROR);
    const newPin = await appPrompt(`ตั้งรหัสผ่านใหม่ (PIN 4 หลัก) สำหรับ ${username}:`, {
      title: 'ตั้งรหัสผ่านใหม่ (PIN 4 หลัก)',
      placeholder: 'ตัวเลข 4 หลัก',
    });
    if (!newPin) return;
    if (!/^\d{4}$/.test(newPin)) return showAlert('แจ้งเตือน', 'รหัสผ่านต้องเป็นตัวเลข 4 หลักเท่านั้น');
    
    setIsSubmitting(true);
    try {
      const { error } = await supabase.rpc('admin_change_user_password', { 
        p_username: username, 
        p_new_pin: newPin 
      });
      if (error) throw error;
      showToast(`แก้ไขรหัสผ่านสำหรับ ${username} สำเร็จ!`, "success");
    } catch (e: any) { 
      showAlert('Error', (e as Error).message); 
    } finally { 
      setIsSubmitting(false); 
    }
  };

  const handleAddProject = async () => {
    if (!newProjectName.trim()) return showAlert('แจ้งเตือน', 'กรุณาระบุชื่อโครงการก่อนบันทึก'); 
    setIsSubmitting(true);
    try {
      const res = await createProjectWithSettings(supabase, newProjectName.trim(), isNewProjectExternal);
      if (!res.success) throw new Error(res.error || 'Failed to create project');
      setNewProjectName('');
      setIsNewProjectExternal(false);
      await fetchAllData();
      setView('dashboard');
      setSelectedProject(null);
      showToast('สร้างโครงการใหม่เรียบร้อยแล้ว', "success");
    } catch (e: any) {
      showAlert('Error', (e as Error).message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDownloadTemplate = async () => {
    const XLSX = await import('xlsx');
    // 1. Sheet สำหรับเพิ่มข้อมูล (Main Sheet)
    const maxRows = 5;
    const mainData = [];
    for (let i = 0; i < maxRows; i++) {
      const row: any = {};
      if (i === 0) {
        row['เลขที่แปลง'] = 'A01';
        row['แบบบ้าน'] = houseTypes?.[0]?.type_name || 'TYPE-A';
        row['โฟร์แมน'] = foremenList?.[0]?.username || '';
      } else if (i === 1) {
        row['เลขที่แปลง'] = 'A02';
        row['แบบบ้าน'] = houseTypes?.[1]?.type_name || 'TYPE-B';
        row['โฟร์แมน'] = foremenList?.[1]?.username || '';
      } else {
        row['เลขที่แปลง'] = '';
        row['แบบบ้าน'] = '';
        row['โฟร์แมน'] = '';
      }
      mainData.push(row);
    }

    // 2. Sheet สำหรับ Guide (อ้างอิงชื่อ)
    const guideMaxRows = Math.max(houseTypes?.length || 0, foremenList?.length || 0);
    const guideData = [];
    for (let i = 0; i < guideMaxRows; i++) {
      const row: any = {};
      row['📋 รายชื่อแบบบ้าน (คัดลอกไปวาง)'] = houseTypes?.[i]?.type_name || '';
      row['👷 รายชื่อโฟร์แมน (คัดลอกไปวาง)'] = foremenList?.[i]?.username || '';
      guideData.push(row);
    }

    const wsMain = XLSX.utils.json_to_sheet(mainData);
    wsMain['!cols'] = [{ wch: 15 }, { wch: 25 }, { wch: 25 }];

    const wsGuide = XLSX.utils.json_to_sheet(guideData);
    wsGuide['!cols'] = [{ wch: 40 }, { wch: 40 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsMain, 'Add_Plots_Template');
    XLSX.utils.book_append_sheet(wb, wsGuide, 'Guide');
    
    XLSX.writeFile(wb, 'BuildTrack_AddPlot_Template.xlsx');
  };

  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const XLSX = await import('xlsx');
        const data = evt.target?.result;
        const wb = XLSX.read(data, { type: 'array' });
        const wsname = wb.SheetNames[0]; // อ่าน Sheet แรกเสมอ
        const ws = wb.Sheets[wsname];
        const rows = XLSX.utils.sheet_to_json<any>(ws);

        if (rows && rows.length > 0) {
          const newBatchPlots = rows.map((row: any) => {
            const getVal = (keywords: string[]) => {
              const key = Object.keys(row).find(k => keywords.some(kw => k.toLowerCase().includes(kw)));
              return key ? String(row[key]).trim() : '';
            };

            const plotId = getVal(['plot', 'แปลง', 'เลข']);
            const typeStr = getVal(['house', 'type', 'แบบบ้าน']);
            const fmStr = getVal(['foreman', 'โฟร์แมน', 'ผู้ควบคุม']);

            const matchedType = houseTypes?.find(h => h.name?.toLowerCase() === typeStr.toLowerCase() || h.type_name?.toLowerCase() === typeStr.toLowerCase());
            const matchedFm = foremenList?.find(f => f.name?.toLowerCase() === fmStr.toLowerCase() || f.username?.toLowerCase() === fmStr.toLowerCase() || f.first_name?.toLowerCase() === fmStr.toLowerCase());

            return {
              id: plotId || '',
              house_type_id: matchedType?.id || '',
              foreman_name: matchedFm?.username || matchedFm?.name || fmStr || '',
              _invalidType: typeStr && !matchedType,
              _invalidFm: fmStr && !matchedFm
            };
          }).filter(p => p.id || p.house_type_id || p.foreman_name);

          // Validation logic
          const invalidRows = newBatchPlots.filter(p => p._invalidType || p._invalidFm);
          
          if (invalidRows.length > 0) {
             showAlert('นำเข้าข้อมูลไม่สำเร็จ', 'พบข้อมูลแบบบ้านหรือโฟร์แมนที่ไม่ถูกต้อง กรุณาอ้างอิงจาก Sheet Guide');
             return; // ปฏิเสธการนำเข้าทั้งหมดถ้าข้อมูลผิด
          }

          if (newBatchPlots.length > 0) {
            setBatchPlots(prev => {
              const cleanPrev = prev.filter(p => p.id || p.house_type_id || p.foreman_name);
              return [...cleanPrev, ...newBatchPlots];
            });
            showToast(`นำเข้าข้อมูล Excel จำนวน ${newBatchPlots.length} แปลง กรุณาตรวจสอบความถูกต้อง`, 'success');
          } else {
            showAlert('ไม่พบข้อมูล', 'ไม่พบข้อมูลในไฟล์ Excel หรือคอลัมน์ไม่ถูกต้อง');
          }
        } else {
          showAlert('ไม่พบข้อมูล', 'ไฟล์ Excel ว่างเปล่า');
        }
      } catch (err: any) {
        console.error(err);
        showAlert('ข้อผิดพลาด', 'ไม่สามารถอ่านไฟล์ Excel ได้ ลองเซฟเป็นไฟล์ .xlsx ใหม่อีกครั้ง');
      }
      
      if (e.target) e.target.value = ''; // เคลียร์ค่า input
    };
    reader.readAsArrayBuffer(file);
  };

  const handleAddPlot = async () => {
    const invalidPlot = batchPlots.find(p => !p.id.trim() || !p.house_type_id);
    if (invalidPlot) return showAlert('แจ้งเตือน', 'กรอกรหัสแปลงและเลือกแบบบ้านให้ครบถ้วนทุกรายการ'); 
    
    const ids = batchPlots.map(p => p.id.trim().toUpperCase());
    if (new Set(ids).size !== ids.length) return showAlert('แจ้งเตือน', 'มีรหัสแปลงซ้ำกันในรายการที่กำลังเพิ่ม');

    setIsSubmitting(true);
    try {
      const plotsToInsert = batchPlots.map(p => ({
         id: `${selectedProject.name}-${p.id.trim().toUpperCase()}`,
         plot_name: p.id.trim().toUpperCase(),
         house_type_id: p.house_type_id,
         foreman_name: p.foreman_name,
         project_name: selectedProject.name
      }));
      
      const { error } = await supabase.from('plots').insert(plotsToInsert);
      if (error) throw error;
      
      setBatchPlots([{ id: '', house_type_id: '', foreman_name: '' }]); 
      await fetchAllData(); 
      setView('project-detail'); 
      showToast(`เพิ่มแปลงบ้าน ${batchPlots.length} แปลงเรียบร้อยแล้ว`, "success");
    } catch (e: any) { showAlert('Error', (e as Error).message); } finally { setIsSubmitting(false); }
  };

  // Contractor CRUD & Contract Issuance is handled cleanly by components/contractors/ContractorManagement.tsx + Server APIs.

  const handleAssignContractor = async () => {
    setIsSubmitting(true);
    try {
      // 1. ตรวจสอบว่ามีแถวใน plot_task_assignments อยู่แล้วหรือไม่
      const { data: existing } = await supabase
        .from('plot_task_assignments')
        .select('*')
        .eq('plot_id', selectedPlot.id)
        .eq('task_template_id', assignModal.task.id)
        .maybeSingle();

      let updatedRecord: any = null;

      if (existing) {
        // 2. ถ้ามีอยู่แล้ว ให้ UPDATE เฉพาะชื่อช่างและเบอร์โทร ห้ามลบแถวทิ้งเด็ดขาดเพื่อรักษาความคืบหน้า (current_progress) และวันที่เสร็จสิ้นไว้
        const { data: updData, error: updErr } = await supabase
          .from('plot_task_assignments')
          .update({
            contractor_name: assignModal.name,
            contractor_phone: assignModal.phone
          })
          .eq('plot_id', selectedPlot.id)
          .eq('task_template_id', assignModal.task.id)
          .select();

        if (updErr) throw updErr;
        updatedRecord = updData?.[0] || { ...existing, contractor_name: assignModal.name, contractor_phone: assignModal.phone };
      } else {
        // 3. ถ้ายังไม่มีแถว ให้ดึงประวัติล่าสุดจาก task_updates เผื่อว่ามีการอัปเดตงานไปก่อนแล้ว
        const { data: latestUpdates } = await supabase
          .from('task_updates')
          .select('*')
          .eq('plot_id', selectedPlot.id)
          .eq('task_template_id', assignModal.task.id)
          .order('created_at', { ascending: true });

        let currentProgress = 0;
        let minStart = null;
        let maxEnd = null;
        let latestAction = null;
        let latestRole = null;
        let latestCreatedAt = null;

        if (latestUpdates && latestUpdates.length > 0) {
          minStart = latestUpdates[0].created_at;
          const completed = latestUpdates.find((u: any) => u.progress === 100 || u.is_completed);
          maxEnd = completed ? completed.created_at : null;
          const last = latestUpdates[latestUpdates.length - 1];
          currentProgress = last.progress || 0;
          latestAction = last.action;
          latestRole = last.role;
          latestCreatedAt = last.created_at;
        }

        const { data: insData, error: insErr } = await supabase
          .from('plot_task_assignments')
          .insert([{
            plot_id: selectedPlot.id,
            task_template_id: assignModal.task.id,
            contractor_name: assignModal.name,
            contractor_phone: assignModal.phone,
            current_progress: currentProgress,
            actual_start_date: minStart,
            actual_end_date: maxEnd,
            latest_action: latestAction,
            latest_role: latestRole,
            latest_update_created_at: latestCreatedAt
          }])
          .select();

        if (insErr) throw insErr;
        updatedRecord = insData?.[0];
      }

      // 🌟 4. อัปเดต State ตรงๆ เพื่อให้ตารางเปลี่ยนชื่อช่างทันทีโดยไม่โหลดใหม่ 🌟
      if (updatedRecord) {
        setAssignments(prev => {
          const filtered = prev.filter(a => !(String(a.plot_id) === String(selectedPlot.id) && String(a.task_template_id) === String(assignModal.task.id)));
          return [...filtered, updatedRecord];
        });
      }

      setAssignModal({ isOpen: false, task: null, name: '', phone: '' });
      // เอา fetchAllData ออก เพื่อไม่ให้เกิดหน้าจอ Loading โหลดใหม่ทั้งหน้า ซึ่งทำให้ตำแหน่ง Scroll หายไป
      // ข้อมูล State ถูกอัปเดตไปแล้วในขั้นตอนข้างต้น (setAssignments) จึงไม่จำเป็นต้องโหลดใหม่ทั้งหมด
      // ปิด Alert ออกไป เพื่อไม่ให้เด้งขัดจังหวะ ให้ผู้ใช้อยู่ตำแหน่งเดิมและมอบหมายงานต่อไปได้ทันที
    } catch (e: any) {
      showAlert('Error', 'เกิดข้อผิดพลาดจากฐานข้อมูล: ' + (e as Error).message);
    }
    setIsSubmitting(false);
  };
  // 🌟 ฟังก์ชันลบแปลงบ้าน 🌟
  const handleLegacyProjectComplete = async () => {
    if (!selectedProject) return;
    const confirmName = await appPrompt(
      `ยืนยันการตั้งค่าให้ทุกแปลงในโครงการ "${selectedProject.name}" เป็น "พร้อมขาย" และปิดงานก่อสร้างทั้งหมด 100% ใช่หรือไม่?\n\nคำเตือน: การกระทำนี้ไม่สามารถย้อนกลับได้ทีละหลายแปลง จะไม่มีการแจ้งเตือนและไม่แสดงใน Live Feed\n\nพิมพ์ชื่อโครงการ "${selectedProject.name}" เพื่อยืนยัน:`,
      {
        title: 'ยืนยันการปิดงานทั้งโครงการ',
        placeholder: selectedProject.name,
      },
    );
    if (confirmName !== selectedProject.name) {
      if (confirmName !== null) showAlert('แจ้งเตือน', 'ชื่อโครงการไม่ตรงกัน ยกเลิกการทำรายการ');
      return;
    }

    setIsSubmitting(true);
    let plotsMarkedReady = false;
    try {
      const projPlots = plots.filter((p: any) => p.project_name === selectedProject.name);
      if (projPlots.length === 0) {
        setIsSubmitting(false);
        return showAlert('แจ้งเตือน', 'ไม่มีแปลงในโครงการนี้');
      }

      // 1. Mark plots ready for sale (original logic)
      const { error: plotError } = await supabase.from('plots').update({
        sale_status: 'ready_for_sale'
      }).eq('project_name', selectedProject.name);
      if (plotError) throw plotError;
      plotsMarkedReady = true;

      // The RPC inserts silent task_updates; their trigger updates plot_task_assignments.
      // Await every request in a batch before reporting failure or starting the next five.
      for (let i = 0; i < projPlots.length; i += 5) {
        const chunk = projPlots.slice(i, i + 5);
        const results = await Promise.allSettled(chunk.map(async (p: any) => {
          const { error } = await supabase.rpc('bulk_mark_plot_completed', {
            p_plot_id: p.id,
            p_username: loggedInUser.username,
            p_role: loggedInUser.role
          });
          if (error) throw error;
        }));
        const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
        if (failure) throw failure.reason;
      }

      showToast('อัปเดตข้อมูลโครงการเก่าสำเร็จ', 'success');
      await fetchAllData();
    } catch (e: any) {
      console.error(e);
      const message = e.message || 'เกิดข้อผิดพลาดในการทำรายการ';
      showAlert('ข้อผิดพลาด', plotsMarkedReady
        ? `${message}\nบางรายการอาจอัปเดตไปแล้ว กรุณาตรวจสอบข้อมูลก่อนลองใหม่`
        : message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLegacyProjectUndoTransfer = async () => {
    if (!selectedProject) return;
    if (!(await appConfirm(`ยืนยันการยกเลิกสถานะ "โอนแล้ว" ของทุกแปลงในโครงการ "${selectedProject.name}" ใช่หรือไม่?`))) return;

    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('plots').update({
        is_completed: false
      }).eq('project_name', selectedProject.name);

      if (error) throw error;
      
      showToast('เอาสถานะโอนออกสำเร็จ', 'success');
      await fetchAllData();
    } catch (e: any) {
      showAlert('ข้อผิดพลาด', e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeletePlot = (plotId: any) => {
    showConfirm('ยืนยันลบแปลง', `ลบแปลง ${plotId} ใช่หรือไม่? (ข้อมูลงานที่อัปเดตไปแล้วทั้งหมดจะหายไป)`, async () => {
      setIsSubmitting(true);
      try {
        // ลบข้อมูลที่เกี่ยวข้องก่อน (ป้องการ Error Foreign Key)
        await supabase.from('task_updates').delete().eq('plot_id', plotId);
        await supabase.from('plot_task_schedules').delete().eq('plot_id', plotId);
        await supabase.from('plot_task_assignments').delete().eq('plot_id', plotId);

        // ลบแปลงหลัก
        await supabase.from('plots').delete().eq('id', plotId);

        await fetchAllData();
        closeDialog();
        showToast(`ลบแปลง ${plotId} ออกจากระบบแล้ว`, "success");
      } catch (e: any) {
        showAlert('ข้อผิดพลาด', e.message);
      } finally {
        setIsSubmitting(false);
      }
    });
  };

  const handleTogglePlotCompleted = async (plotId: any, currentStatus: boolean, actualProgress: number, hasCustomer: boolean) => {
    if (!currentStatus && !hasCustomer) {
      return showAlert('ไม่อนุญาต ❌', 'ไม่สามารถโอนบ้านได้เนื่องจากแปลงนี้ยังไม่มีลูกค้าจองครับ (สถานะลูกค้าเชื่อมโยงจากฝ่ายขาย)');
    }
    
    let confirmTitle = 'ยืนยันสถานะ';
    let confirmMsg = currentStatus ? `ยกเลิกสถานะ "โอนแล้ว" ของแปลง ${plotId}?` : `ยืนยันว่าบ้านแปลง ${plotId} โอนกรรมสิทธิ์เรียบร้อยแล้ว ใช่หรือไม่?`;
    
    if (!currentStatus && actualProgress < 100) {
      confirmTitle = '⚠️ ยืนยันการโอนก่อนเก็บงาน';
      confirmMsg = `ความคืบหน้าการก่อสร้างเพิ่งถึง ${actualProgress}% คุณยืนยันที่จะตั้งสถานะว่า "โอนบ้านก่อนเก็บงาน" ใช่หรือไม่? (บ้านจะโชว์เป็น โอนแล้ว-รอเก็บงาน)`;
    }
    
    showConfirm(confirmTitle, confirmMsg, async () => {
      setIsSubmitting(true);
      try {
        const { error } = await supabase.from('plots').update({ is_completed: !currentStatus }).eq('id', plotId);
        if (error) throw error;
        await fetchAllData();
        closeDialog();
        showToast(!currentStatus ? `แปลง ${plotId} โอนกรรมสิทธิ์เรียบร้อยแล้ว! 🔑` : `ยกเลิกสถานะโอนแล้วของแปลง ${plotId} แล้ว`, "success");
      } catch (e: any) { showAlert('ข้อผิดพลาด', e.message); }
      setIsSubmitting(false);
    });
  };

  const handleForceCompleteAllTasks = async (plotId: any, houseTypeId: any) => {
    showConfirm('ยืนยันบังคับเสร็จสิ้น 100%', `คุณต้องการบังคับให้งานก่อสร้างทุกชิ้นในแปลง ${plotId} เสร็จสมบูรณ์ 100% ใช่หรือไม่? (สำหรับระบบบันทึกข้อมูลย้อนหลัง)`, async () => {
      setIsSubmitting(true);
      try {
        const tasksToComplete = taskTemplates.filter((t: any) => t.house_type_id === houseTypeId);
        if (tasksToComplete.length === 0) throw new Error('ไม่พบเทมเพลตงานสำหรับแบบบ้านนี้');

        const newUpdates = tasksToComplete.map((task: any) => ({
          plot_id: plotId,
          task_template_id: task.id,
          progress: 100,
          user_name: loggedInUser?.username,
          role: currentUserRole,
          action: 'บังคับเสร็จสิ้น 100% (Admin)'
        }));

        const { error: updateError } = await supabase.from('task_updates').insert(newUpdates);
        if (updateError) throw updateError;

        const { error: plotError } = await supabase.from('plots').update({ is_completed: true, progress: 100 }).eq('id', plotId);
        if (plotError) throw plotError;

        await fetchAllData();
        closeDialog();
        showToast(`แปลง ${plotId} ถูกบังคับให้เสร็จสิ้น 100% เรียบร้อยแล้ว`, "success");
      } catch (e: any) {
        showAlert('ข้อผิดพลาด', e.message);
      }
      setIsSubmitting(false);
    });
  };

  // 🌟 ฟังก์ชันเปิดหน้าต่างแก้ไข และดึงค่าเดิมมาใส่ในช่องกรอก
  const handleEditPlot = (plot: any) => {
    setEditPlotModal({
      isOpen: true,
      plot: plot,
      id: plot.id,
      house_type_id: plot.house_type_id,
      foreman_name: plot.foreman_name || '',
      selling_price: plot.selling_price || ''
    });
  };

  // 🌟 ฟังก์ชันบันทึกการแก้ไขลงฐานข้อมูล Supabase
  const handleUpdatePlot = async () => {
    if (!editPlotModal.id.trim() || !editPlotModal.house_type_id) return showAlert('แจ้งเตือน', 'กรุณากรอกข้อมูลให้ครบถ้วน');
    setIsSubmitting(true);

    const oldId = editPlotModal.plot?.id; // ชื่อเดิม (เช่น A-01)
    const newId = editPlotModal.id.trim(); // ชื่อใหม่ (เช่น A-02)

    try {
      const prevForeman = String(editPlotModal.plot?.foreman_name || '').trim();
      const nextForeman = String(editPlotModal.foreman_name || '').trim();
      const prevWasUnassigned = isUnassignedForemanName(prevForeman);
      const foremanChanged = nextForeman.toLowerCase() !== prevForeman.toLowerCase();

      // 1. อัปเดตตารางแปลงหลัก (plots)
      const { error: plotError } = await supabase
        .from('plots')
        .update({
          id: newId,
          house_type_id: editPlotModal.house_type_id,
          foreman_name: editPlotModal.foreman_name,
          ...(foremanChanged && !prevWasUnassigned
            ? { foreman_assigned_at: new Date().toISOString() }
            : prevWasUnassigned && nextForeman && editPlotModal.plot?.foreman_assigned_at
            ? { foreman_assigned_at: null }
            : {}),
          selling_price: parseFloat(editPlotModal.selling_price) || 0
        })
        .eq('id', oldId);
      if (plotError) throw plotError;

      if (nextForeman && !isUnassignedForemanName(nextForeman)) {
        await backfillUnassignedSnapshotsForPlot(supabase, newId, nextForeman);
      }

      // 2. 🌟 สำคัญ: อัปเดตชื่อใน "ข้อมูลผังโครงการ" (layout_data) เพื่อไม่ให้ชื่อในแผนที่หาย
      if (selectedProject && selectedProject.layout_data) {
        const updatedLayout = selectedProject.layout_data.map((cell: any) => {
          if (cell.type === 'plot' && cell.plotId === oldId) {
            return { ...cell, plotId: newId }; // เปลี่ยน ID ในช่องนั้นๆ เป็นชื่อใหม่
          }
          return cell;
        });

        const { error: layoutError } = await supabase
          .from('projects')
          .update({ layout_data: updatedLayout })
          .eq('name', selectedProject.name);

        if (layoutError) throw layoutError;
      }

      // 3. อัปเดตข้อมูลอื่นๆ ที่เกี่ยวข้อง (แชท, แผนงาน, ช่าง) เพื่อให้ประวัติไม่หาย
      await supabase.from('task_updates').update({ plot_id: newId }).eq('plot_id', oldId);
      await supabase.from('plot_task_schedules').update({ plot_id: newId }).eq('plot_id', oldId);
      await supabase.from('plot_task_assignments').update({ plot_id: newId }).eq('plot_id', oldId);

      setEditPlotModal({ ...editPlotModal, isOpen: false });
      await fetchAllData();

      // อัปเดตตัวแปรในหน้าปัจจุบันให้เห็นการเปลี่ยนแปลงทันที
      if (selectedProject) {
        const { data: updatedProj } = await supabase.from('projects').select('*').eq('name', selectedProject.name).maybeSingle();
        setSelectedProject(updatedProj);

        // 🌟 🌟 เพิ่ม 3 บรรทัดนี้ เพื่อสั่งให้หน้าจอวาดผังใหม่ตามชื่อที่แก้ทันที! 🌟 🌟
        if (updatedProj && updatedProj.layout_data) {
          setMapGrid(updatedProj.layout_data.filter((c: any) => c.type !== 'config'));
        }
      }

      showToast('แก้ไขข้อมูลและอัปเดตผังโครงการเรียบร้อยแล้ว', "success");
    } catch (e: any) {
      showAlert('ข้อผิดพลาด', e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleMarkPlot = (plot: any) => {
    setMarkPlotModal({ isOpen: true, plot, color: plot.highlight_color || '', note: plot.highlight_note || '' });
  };

  const handleSavePlotMarking = async () => {
    try {
      setIsSubmitting(true);
      const { error } = await supabase
        .from('plots')
        .update({ 
          highlight_color: markPlotModal.color || null,
          highlight_note: markPlotModal.note || null
        })
        .eq('id', markPlotModal.plot.id);
      
      if (error) throw error;
      
      setMarkPlotModal({ ...markPlotModal, isOpen: false });
      await fetchAllData();
      showToast('บันทึกการมาร์กแปลงเรียบร้อยแล้ว');
    } catch (e: any) {
      showAlert('ข้อผิดพลาด', e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // 🌟 1. ฟังก์ชันเปิดหน้าต่างแก้ไขโครงการ
  const handleEditProject = (proj: any) => {
    setEditProjectModal({
      isOpen: true,
      oldName: proj.name,
      newName: proj.name,
      isExternal: isExternalProject(proj),
    });
  };

  // 🌟 2. ฟังก์ชันบันทึกการแก้ไขชื่อและสถานะโครงการ (อัปเดต 2 ตารางพร้อมกัน)
  const handleUpdateProject = async () => {
    if (!editProjectModal.newName.trim()) return showAlert('แจ้งเตือน', 'กรุณาระบุชื่อโครงการ');
    setIsSubmitting(true);
    try {
      const currentProj = (projects || []).find((p: any) => p.name === editProjectModal.oldName);
      const targetName = editProjectModal.newName.trim();

      // ขั้นตอนที่ ก: อัปเดตสถานะ is_external หรือ layout_data config
      const res = await updateProjectExternalStatus(
        supabase,
        editProjectModal.oldName,
        editProjectModal.isExternal,
        currentProj?.layout_data
      );
      if (!res.success) throw new Error(res.error || 'Failed to update project external status');

      // ขั้นตอนที่ ข: หากมีการเปลี่ยนชื่อ ให้อัปเดตตาราง projects และ plots
      if (targetName !== editProjectModal.oldName) {
        const { error: projError } = await supabase
          .from('projects')
          .update({ name: targetName })
          .eq('name', editProjectModal.oldName);
        if (projError) throw projError;

        const { error: plotError } = await supabase
          .from('plots')
          .update({ project_name: targetName })
          .eq('project_name', editProjectModal.oldName);
        if (plotError) throw plotError;
      }

      setEditProjectModal({ ...editProjectModal, isOpen: false });
      await fetchAllData();
      showToast('บันทึกข้อมูลโครงการเรียบร้อยแล้ว', "success");
    } catch (e: any) {
      showAlert('ข้อผิดพลาด', e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleProjectStatus = async (projName: string, currentStatus: boolean) => {
    const newStatus = !currentStatus;
    const actionText = newStatus ? 'ปิดโครงการ' : 'เปิดโครงการ';
    showConfirm(
      `ยืนยัน${actionText}?`,
      `คุณต้องการ${actionText} "${projName}" ใช่หรือไม่?\n\nโครงการที่ถูกปิดจะไม่แสดงในหน้าก่อสร้าง แต่ข้อมูลยังอยู่ครบในฝ่ายขาย`,
      async () => {
        setIsSubmitting(true);
        try {
          const { error } = await supabase
            .from('projects')
            .update({ is_closed: newStatus })
            .eq('name', projName);
          if (error) throw error;
          await fetchAllData();
          closeDialog();
          showToast(`${actionText} ${projName} เรียบร้อยแล้ว`, "success");
        } catch (e: any) {
          showAlert('ข้อผิดพลาด', e.message);
        } finally {
          setIsSubmitting(false);
        }
      }
    );
  };

  const handleSendDefect = async () => {
    if ((!newDefectText.trim() && defectFiles.length === 0) || isSubmittingDefect) return;
    setIsSubmittingDefect(true);
    try {
      let imageUrls: any[] = [];
      if (defectFiles.length > 0) {
        setGlobalUploadState({ isUploading: true, isSuccess: false, message: `กำลังบีบอัดและอัปโหลดรูปภาพ Defect (1/${defectFiles.length})... ห้ามปิดหน้าต่าง` });
        imageUrls = await uploadImagesInQueue(
          defectFiles,
          defectModal.plotId || 'defect',
          'defect',
          (cur, total) => setGlobalUploadState({ isUploading: true, isSuccess: false, message: `กำลังบีบอัดและอัปโหลดรูปภาพ Defect (${cur}/${total})... ห้ามปิดหน้าต่าง` })
        );
      }
      const { error } = await supabase.from('defects').insert([{ plot_id: defectModal.plotId, task_id: defectModal.task?.id, description: newDefectText.trim(), reported_by: loggedInUser?.username || currentUserRole, status: 'pending', image_url: imageUrls.join(',') }]);
      if (error) throw error;

      // 🌟 1. ยิงการแจ้งเตือนไปหา Foreman ที่ดูแลแปลงนี้ 🌟
      const relatedPlot = plots.find(p => p.id === defectModal.plotId);
      if (relatedPlot && relatedPlot.foreman) {
        await supabase.from('notifications').insert([{
          plot_id: defectModal.plotId,
          task_template_id: defectModal.task?.id,
          message: `🛠️ แจ้งซ่อม (Defect) ใหม่: ${newDefectText.trim() || 'คลิกเพื่อดูรูปภาพและรายละเอียดในระบบ'}`,
          target_user: relatedPlot.foreman,
          target_role: 'Foreman'
        }]);
      }

      defectFiles.forEach(f => { if (f?.previewUrl) URL.revokeObjectURL(f.previewUrl); });
      setNewDefectText(''); setDefectFiles([]);
      if (imageUrls.length > 0) {
        triggerBackgroundPhotoAudit(imageUrls, defectModal.plotId, new Date().toISOString());
      }
      const { data } = await supabase.from('defects').select('*').order('created_at', { ascending: false }).limit(500); setDefects(data || []);
      if (imageUrls.length > 0) {
        setGlobalUploadState({ isUploading: false, isSuccess: true, message: 'แจ้งซ่อมพร้อมรูปภาพเรียบร้อย!' });
        setTimeout(() => setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' }), 1500);
      }
    } catch (e: any) { 
      if (defectFiles.length > 0) setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' });
      showAlert('Error', (e as Error).message); 
    } setIsSubmittingDefect(false);
  };
  const handleUploadOverviewImage = async (file: File) => {
    if (!selectedPlot) return;
    setGlobalUploadState({ isUploading: true, isSuccess: false, message: 'กำลังบีบอัดและอัปโหลดรูปรวมหน้างาน... ห้ามปิดหน้าต่าง' });
    try {
      const comp = await compressImageNative(file);
      const safeId = String(selectedPlot.id).replace(/[^a-zA-Z0-9-]/g, '') || 'plot_images';
      const path = `${safeId}/overview-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const { error } = await supabase.storage.from('task_images').upload(path, comp);
      if (error) throw new Error('อัปโหลดรูปหน้าบ้านไม่สำเร็จ');
      const overviewUrl = supabase.storage.from('task_images').getPublicUrl(path).data.publicUrl;
      await supabase.from('plots').update({ overview_image_url: overviewUrl }).eq('id', selectedPlot.id);
      await fetchAllData();
      setGlobalUploadState({ isUploading: false, isSuccess: true, message: 'อัปโหลดรูปรวมหน้างานเสร็จสิ้น!' });
      setTimeout(() => setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' }), 2000);
    } catch (e: any) {
      setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' });
      showAlert('Error', (e as Error).message);
    }
  };

  const handleSendPost = async () => {
    const isCurrentTimeline = captureTimelineScope();
    const isAbsent = !isWorkerPresent;
    const houseRegTaskKind = getHouseRegistrationTaskKind(selectedTask?.task_name);
    const stagedSlotEntries = (Object.entries(houseRegSlotFiles) as [HouseRegistrationSlotKey, StagedHouseRegPhoto | undefined][])
      .filter((entry): entry is [HouseRegistrationSlotKey, StagedHouseRegPhoto] => Boolean(entry[1]?.file));
    const stagedSlotKeys = new Set<HouseRegistrationSlotKey>(stagedSlotEntries.map(([k]) => k));
    const finalProgress = isAbsent ? (updates.length > 0 ? updates[updates.length - 1].progress : 0) : progressValue;

    if (houseRegTaskKind) {
      const gate = checkForemanHouseReg100Gate({
        isForeman,
        taskKind: houseRegTaskKind,
        targetProgress: finalProgress,
        isWorkerPresent,
        existingRecord: houseRegReadiness,
        stagedSlotKeys,
      });
      if (gate.blocked) {
        showAlert('รูปขอทะเบียนบ้านยังไม่ครบ', gate.message);
        return;
      }
    }

    const postContent = inputText.trim() || (isAbsent ? 'ไม่มีช่างเข้างาน' : '');
    if ((!postContent && selectedFiles.length === 0 && stagedSlotEntries.length === 0) || isSending) return;
    setIsSending(true);
    try {
      const uploadedSlotUrls: Partial<Record<HouseRegistrationSlotKey, string>> = {};
      const slotUploadedList: string[] = [];
      const totalToUpload = stagedSlotEntries.length + selectedFiles.length;

      if (stagedSlotEntries.length > 0) {
        setGlobalUploadState({ isUploading: true, isSuccess: false, message: `กำลังบีบอัดและอัปโหลดรูปขอทะเบียนบ้าน (1/${totalToUpload})... ห้ามปิดหน้าต่าง` });
        const slotUrls = await uploadImagesInQueue(
          stagedSlotEntries.map(([, item]) => item),
          selectedPlot.id,
          'house-reg',
          (cur) => setGlobalUploadState({ isUploading: true, isSuccess: false, message: `กำลังบีบอัดและอัปโหลดรูปขอทะเบียนบ้าน (${cur}/${totalToUpload})... ห้ามปิดหน้าต่าง` })
        );
        stagedSlotEntries.forEach(([slotKey], idx) => {
          if (slotUrls[idx]) {
            uploadedSlotUrls[slotKey] = slotUrls[idx];
            slotUploadedList.push(slotUrls[idx]);
          }
        });
      }

      let regularImageUrls: any[] = [];
      if (selectedFiles.length > 0) {
        setGlobalUploadState({ isUploading: true, isSuccess: false, message: `กำลังบีบอัดและอัปโหลดรูปภาพงาน (${stagedSlotEntries.length + 1}/${totalToUpload})... ห้ามปิดหน้าต่าง` });
        regularImageUrls = await uploadImagesInQueue(
          selectedFiles,
          selectedPlot.id,
          'task',
          (cur) => setGlobalUploadState({ isUploading: true, isSuccess: false, message: `กำลังบีบอัดและอัปโหลดรูปภาพงาน (${stagedSlotEntries.length + cur}/${totalToUpload})... ห้ามปิดหน้าต่าง` })
        );
      }

      // รวมรูปขอทะเบียนบ้านเข้ากับรูปผลงาน เพื่อให้แสดงในไทม์ไลน์แชทของงวดงานนี้ด้วย
      const imageUrls: string[] = [...slotUploadedList, ...regularImageUrls];
      const actionLabel = isAbsent ? 'ไม่มีช่างเข้างาน' : (finalProgress === 100 ? 'ส่งงาน 100%' : 'อัปเดตงาน');
      const slotCaption = formatHouseRegChatCaption(Object.keys(uploadedSlotUrls) as HouseRegistrationSlotKey[]);
      const baseText = inputText.trim();
      const textContent = slotCaption
        ? (baseText ? `${baseText}\n${slotCaption}` : slotCaption)
        : (baseText || actionLabel);

      const payload: any = {
        plot_id: selectedPlot.id,
        task_template_id: selectedTask.id,
        user_name: loggedInUser.username,
        role: currentUserRole,
        action: actionLabel,
        text_content: textContent,
        progress: finalProgress,
        is_completed: finalProgress === 100,
        image_url: imageUrls.join(','),
        weather_info: weatherInfo ? `${weatherInfo.currentDetails.icon} ${weatherInfo.currentDetails.text} (${weatherInfo.currentTemp}°C)` : null,
        is_worker_present: isWorkerPresent
      };

      let { error } = await supabase.from('task_updates').insert([payload]);
      // Fallback in case is_worker_present column has not been added to Supabase yet
      if (error && (error.message?.includes('is_worker_present') || (error as any).details?.includes('is_worker_present') || (error as any).code === 'PGRST204')) {
        delete payload.is_worker_present;
        const retry = await supabase.from('task_updates').insert([payload]);
        error = retry.error;
      }
      if (error) throw error;

      // 🌟 บันทึกสถานะรูปขอทะเบียนบ้าน 4 ทิศ / ประตูด้านหลัง และยิงแจ้งเตือนอัตโนมัติเมื่อครบทั้ง 5 จุด 🌟
      if (houseRegTaskKind && Object.keys(uploadedSlotUrls).length > 0) {
        try {
          const readinessRes = await upsertHouseRegistrationPhotos({
            plotId: String(selectedPlot.id),
            projectName: selectedPlot.project_name || selectedProject?.name || null,
            taskKind: houseRegTaskKind,
            taskTemplateId: selectedTask?.id ? String(selectedTask.id) : null,
            uploadedBy: loggedInUser?.username || currentUserRole || 'Foreman',
            slotUrls: uploadedSlotUrls,
            existingRecord: houseRegReadiness,
          });
          if (isCurrentTimeline() && readinessRes.record) {
            setHouseRegReadiness(readinessRes.record);
          }
          if (readinessRes.notified && readinessRes.notifiedRecipients.length > 0) {
            showToast(
              `🏠 รูปครบทั้ง 4 ทิศและประตูด้านหลังแล้ว! แจ้งเตือนฝ่ายขอทะเบียนบ้าน (${readinessRes.notifiedRecipients.join(', ')}) เรียบร้อย`,
              'success',
              5500,
            );
          }
        } catch (regErr) {
          console.error('House registration readiness sync error:', regErr);
        }
      }

      // 🌟 ดึงประวัติงานสดๆ ทันที เพื่ออัปเดต chat view ให้ผู้ใช้เห็นว่าส่งแล้ว (Instant UI Feedback)
      const { data, error: historyError } = await supabase.from('task_updates').select('*').eq('task_template_id', selectedTask.id).eq('plot_id', selectedPlot.id).order('created_at', { ascending: true });
      if (historyError) throw historyError;
      if (isCurrentTimeline()) {
        selectedFiles.forEach(f => { if (f?.previewUrl) URL.revokeObjectURL(f.previewUrl); });
        stagedSlotEntries.forEach(([, item]) => { if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl); });
        setUpdates(data || []);
        setInputText('');
        setSelectedFiles([]);
        setHouseRegSlotFiles({});
        setIsWorkerPresent(true);
      }
      
      // 🌟 โหลดข้อมูลภาพรวมเบื้องหลัง (Background refresh) โดยไม่ใช้ await เพื่อไม่ให้แชทกระตุก
      // ให้ Database Trigger เป็นคนจัดการ update plot_task_assignments อัตโนมัติ (Single Source of Truth)
      fetchAllData();
      if (imageUrls.length > 0) {
        setGlobalUploadState({ isUploading: false, isSuccess: true, message: 'อัปโหลดรูปภาพเสร็จสิ้น!' });
        setTimeout(() => setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' }), 1500);
        // 🕒 สแกนลายน้ำอัตโนมัติเบื้องหลัง (Non-blocking: โฟร์แมนไม่ต้องรอ และข้ามอัตโนมัติหากติดโควต้า)
        triggerBackgroundPhotoAudit(imageUrls, selectedPlot?.id, new Date().toISOString());
      }
    } catch (e: any) {
      if (selectedFiles.length > 0) setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' });
      showAlert('Error', (e as Error).message);
    }
    setIsSending(false);
  };

  // 🌟 ฟังก์ชันส่งการอัปเดตงานซ่อมแซม (Defect)
  const handleSendDefectPost = async () => {
    const isCurrentTimeline = captureTimelineScope();
    if (isSending || !selectedDefect) return;
    setIsSending(true);
    try {
      let imageUrls: any[] = [];
      if (selectedFiles.length > 0) {
        setGlobalUploadState({ isUploading: true, isSuccess: false, message: `กำลังบีบอัดและอัปโหลดรูปภาพการซ่อม (1/${selectedFiles.length})... ห้ามปิดหน้าต่าง` });
        imageUrls = await uploadImagesInQueue(
          selectedFiles,
          selectedPlot?.id || 'defect',
          'defect-upd',
          (cur, total) => setGlobalUploadState({ isUploading: true, isSuccess: false, message: `กำลังบีบอัดและอัปโหลดรูปภาพการซ่อม (${cur}/${total})... ห้ามปิดหน้าต่าง` })
        );
      }
      
      const username = loggedInUser?.username || loggedInUser?.name || currentUserRole || 'Admin';
      const { error } = await supabase.from('defect_updates').insert([{ 
         defect_id: selectedDefect.id, 
         created_by: username, 
         progress: progressValue, 
         note: inputText.trim() || `อัปเดตความคืบหน้า ${progressValue}%`,
         image_urls: imageUrls.length > 0 ? imageUrls.join(',') : null 
      }]);
      if (error) throw error;

      // Update defect overall progress in defects table
      const { error: defectErr } = await supabase.from('defects').update({ 
         progress: progressValue,
         status: progressValue === 100 ? 'resolved' : 'in_progress',
         actual_start: selectedDefect.actual_start || new Date().toISOString(),
         ...(progressValue === 100 ? { actual_end: new Date().toISOString() } : {})
      }).eq('id', selectedDefect.id);
      
      if (defectErr) throw defectErr;

      const { data, error: historyError } = await supabase.from('defect_updates').select('*').eq('defect_id', selectedDefect.id).order('created_at', { ascending: true });
      if (historyError) throw historyError;
      if (isCurrentTimeline()) {
        selectedFiles.forEach(f => { if (f?.previewUrl) URL.revokeObjectURL(f.previewUrl); });
        setUpdates(data || []);
        setInputText('');
        setSelectedFiles([]);
      }
      
      fetchAllData();
      if (imageUrls.length > 0) {
        setGlobalUploadState({ isUploading: false, isSuccess: true, message: 'อัปโหลดรูปภาพเสร็จสิ้น!' });
        setTimeout(() => setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' }), 1500);
        // 🕒 สแกนลายน้ำอัตโนมัติเบื้องหลัง (Non-blocking: โฟร์แมนไม่ต้องรอ และข้ามอัตโนมัติหากติดโควต้า)
        triggerBackgroundPhotoAudit(imageUrls, selectedPlot?.id, new Date().toISOString());
      }
    } catch (e: any) {
      if (selectedFiles.length > 0) setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' });
      showAlert('Error', (e as Error).message);
    }
    setIsSending(false);
  };

  // 🗑️ ฟังก์ชันลบประวัติการรายงานงานซ่อม (Recall Defect Post)
  const handleDeleteDefectUpdate = async (updateId: any, defectId: any, plotId: any) => {
    const isCurrentTimeline = captureTimelineScope();
    showConfirm(
      'ยืนยันการลบรายงาน ⚠️',
      'คุณแน่ใจหรือไม่ว่าต้องการลบประวัติรายงานชิ้นนี้? ระบบจะทำการคำนวณเปอร์เซ็นต์ความคืบหน้าย้อนกลับไปยังครั้งก่อนหน้าให้อัตโนมัติครับ',
      async () => {
        setIsSending(true);
        try {
          const { error } = await supabase.from('defect_updates').delete().eq('id', updateId);
          if (error) throw error;

          const { data, error: historyError } = await supabase.from('defect_updates')
            .select('*')
            .eq('defect_id', defectId)
            .order('created_at', { ascending: true });

          if (historyError) throw historyError;
          const newProgress = data?.length ? data[data.length - 1].progress : 0;
          if (isCurrentTimeline()) {
            setUpdates(data || []);
            setProgressValue(newProgress);
          }
          
          // Update overall defect status
          await supabase.from('defects').update({ 
            progress: newProgress,
            status: newProgress === 100 ? 'resolved' : (newProgress === 0 ? 'reported' : 'in_progress'),
            ...(newProgress !== 100 ? { actual_end: null } : {})
          }).eq('id', defectId);

          fetchAllData();
          closeDialog();
          showAlert('สำเร็จ ✨', 'ลบประวัติการอัปเดตงานและปรับปรุงความคืบหน้าเรียบร้อยแล้วครับ');
        } catch (e: any) {
          showAlert('Error', (e as Error).message);
        }
        setIsSending(false);
      }
    );
  };

  // 🗑️ ฟังก์ชันลบประวัติการรายงานงาน (Recall Post)
  const handleDeleteUpdate = async (updateId: any, taskTemplateId: any, plotId: any) => {
    const isCurrentTimeline = captureTimelineScope();
    showConfirm(
      'ยืนยันการลบรายงาน ⚠️',
      'คุณแน่ใจหรือไม่ว่าต้องการลบประวัติรายงานชิ้นนี้? ระบบจะทำการคำนวณเปอร์เซ็นต์ความคืบหน้าย้อนกลับไปยังครั้งก่อนหน้าให้อัตโนมัติครับ',
      async () => {
        setIsSending(true);
        try {
          // 1. ยิงคำสั่งลบแถวใน Supabase
          const { error } = await supabase.from('task_updates').delete().eq('id', updateId);
          if (error) throw error;

          // 2. ดึงประวัติแชทที่เหลือในงวดงานนี้กลับมาโชว์ทันที (Instant UI Feedback)
          const { data, error: historyError } = await supabase.from('task_updates')
            .select('*')
            .eq('task_template_id', taskTemplateId)
            .eq('plot_id', plotId)
            .order('created_at', { ascending: true });

          if (historyError) throw historyError;
          // คำนวณค่า progress ปัจจุบันใหม่จากแถวสุดท้ายที่เหลืออยู่ (ถ้าไม่เหลือเลยให้เป็น 0)
          const newProgress = data?.length ? data[data.length - 1].progress : 0;
          if (isCurrentTimeline()) {
            setUpdates(data || []);
            setProgressValue(newProgress);
          }
          
          // 2.5: Database Trigger จะจัดการ plot_task_assignments อัตโนมัติเมื่อมีการลบแชท

          // 3. สั่งโหลดข้อมูลภาพรวมใหม่ทั้งหมดอยู่เบื้องหลัง (Background refresh) เพื่อรีเซ็ต % แผนผังและแดชบอร์ด
          fetchAllData();

          closeDialog();
          showAlert('สำเร็จ ✨', 'ลบประวัติการอัปเดตงานและปรับปรุงความคืบหน้าเรียบร้อยแล้วครับ');
        } catch (e: any) {
          showAlert('Error', (e as Error).message);
        }
        setIsSending(false);
      }
    );
  };
  const handleReviewAction = async (isApproved: any) => {
    const isCurrentTimeline = captureTimelineScope();
    setIsSending(true); const finalP = isApproved ? 100 : 95; const roleLabel = (currentUserRole === 'Site Engineer' || currentUserRole === 'Project Engineer') ? currentUserRole : 'QC'; const actionLabel = isApproved ? `${roleLabel} อนุมัติ` : `${roleLabel} แจ้งแก้ไข`;
    try {
      let imageUrls: any[] = [];
      if (selectedFiles.length > 0) {
        setGlobalUploadState({ isUploading: true, isSuccess: false, message: `กำลังบีบอัดและอัปโหลดรูปภาพตรวจงาน (1/${selectedFiles.length})... ห้ามปิดหน้าต่าง` });
        imageUrls = await uploadImagesInQueue(
          selectedFiles,
          selectedPlot.id,
          'review',
          (cur, total) => setGlobalUploadState({ isUploading: true, isSuccess: false, message: `กำลังบีบอัดและอัปโหลดรูปภาพตรวจงาน (${cur}/${total})... ห้ามปิดหน้าต่าง` })
        );
      }
      const { error } = await supabase.from('task_updates').insert([{ plot_id: selectedPlot.id, task_template_id: selectedTask.id, user_name: loggedInUser.username, role: currentUserRole, action: actionLabel, text_content: inputText || (isApproved ? 'งานเรียบร้อยดี ตรวจผ่าน' : 'พบข้อบกพร่อง กรุณาแก้ไข'), progress: finalP, is_completed: finalP === 100, image_url: imageUrls.join(','), weather_info: weatherInfo ? `${weatherInfo.currentDetails.icon} ${weatherInfo.currentDetails.text} (${weatherInfo.currentTemp}°C)` : null }]);
      if (error) throw error;
      if (!isApproved) {
        const notifPayload = [];
        if (currentUserRole === 'Site Engineer' || currentUserRole === 'Project Engineer') { notifPayload.push({ plot_id: selectedPlot.id, task_template_id: selectedTask.id, message: `ตีกลับงานโดย ${currentUserRole}: ${selectedTask.task_name}`, target_user: selectedPlot.foreman, target_role: 'Foreman' }); }
        else if (currentUserRole === 'QC') { notifPayload.push({ plot_id: selectedPlot.id, task_template_id: selectedTask.id, message: `ตีกลับงานโดย QC: ${selectedTask.task_name}`, target_user: selectedPlot.foreman, target_role: 'Foreman' }); notifPayload.push({ plot_id: selectedPlot.id, task_template_id: selectedTask.id, message: `QC ตีกลับงานที่อนุมัติแล้ว: ${selectedTask.task_name}`, target_user: null, target_role: 'Site Engineer' }); }
        if (notifPayload.length > 0) await supabase.from('notifications').insert(notifPayload);
      }

      // 🌟 Database Trigger จะจัดการ plot_task_assignments อัตโนมัติ (Single Source of Truth) 🌟

      // 🌟 อัปเดตสถานะ Defect เป็น resolved และบันทึกเวลา 🌟
      if (isApproved) {
        await supabase.from('defects')
          .update({ status: 'resolved', resolved_at: new Date().toISOString() })
          .eq('plot_id', selectedPlot.id)
          .eq('task_id', selectedTask.id)
          .eq('status', 'pending');
      }

      // 🌟 โหลดข้อมูลภาพรวมเบื้องหลัง (Background refresh) โดยไม่ใช้ await เพื่อไม่ให้แชทกระตุก
      fetchAllData();

      // 🌟 ดึงประวัติงานสดๆ เพื่ออัปเดต chat view ทันที
      const { data, error: historyError } = await supabase.from('task_updates').select('*').eq('task_template_id', selectedTask.id).eq('plot_id', selectedPlot.id).order('created_at', { ascending: true });
      if (historyError) throw historyError;
      if (isCurrentTimeline()) {
        selectedFiles.forEach(f => { if (f?.previewUrl) URL.revokeObjectURL(f.previewUrl); });
        setUpdates(data || []); setProgressValue(finalP); setInputText(''); setSelectedFiles([]);
      }
      
      if (imageUrls.length > 0) {
        setGlobalUploadState({ isUploading: false, isSuccess: true, message: 'อัปโหลดรูปภาพเสร็จสิ้น!' });
        setTimeout(() => setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' }), 1500);
        // 🕒 สแกนลายน้ำอัตโนมัติเบื้องหลัง (Non-blocking: โฟร์แมนไม่ต้องรอ และข้ามอัตโนมัติหากติดโควต้า)
        triggerBackgroundPhotoAudit(imageUrls, selectedPlot?.id, new Date().toISOString());
      }
    } catch (e: any) { 
      if (selectedFiles.length > 0) setGlobalUploadState({ isUploading: false, isSuccess: false, message: '' });
      showAlert('Error', (e as Error).message); 
    } setIsSending(false);
  };

  const handleAdminUndoLatest = async (taskTemplateId: string, plotId: string) => {
    const isCurrentTimeline = captureTimelineScope();
    const actorPrefix = isAdmin ? 'แอดมิน' : (currentUserRole || loggedInUser?.username || 'ผู้ดูแล');
    showConfirm(
      `${actorPrefix}: ยืนยันการย้อนสถานะล่าสุด ⚠️`,
      'คุณแน่ใจหรือไม่ว่าต้องการ "ลบประวัติการอัปเดตล่าสุด" ของงานนี้? ระบบจะย้อนสถานะกลับไปยังประวัติก่อนหน้า (Undo)',
      async () => {
        setIsSending(true);
        try {
          // 1. Fetch current updates sorted by latest first
          const { data: currentUpdates, error: currentHistoryError } = await supabase.from('task_updates')
            .select('*')
            .eq('task_template_id', taskTemplateId)
            .eq('plot_id', plotId)
            .order('created_at', { ascending: false });

          if (currentHistoryError) throw currentHistoryError;
          if (!currentUpdates || currentUpdates.length === 0) {
            showAlert('ข้อผิดพลาด', 'ไม่พบประวัติการอัปเดตให้ย้อนกลับ');
            setIsSending(false);
            return;
          }

          const latestUpdate = currentUpdates[0];
          const previousUpdate = currentUpdates.length > 1 ? currentUpdates[1] : null;

          // 2. Delete the latest update record
          const { error: deleteError } = await supabase.from('task_updates')
            .delete()
            .eq('id', latestUpdate.id);

          if (deleteError) throw deleteError;

          // ซิงค์สถานะใบตรวจ QC (ปลดล็อกเป็น draft หรือเปิดใช้ form_v2 หากย้อนออกจากสถานะผ่านแล้ว)
          await syncQCOnAdminUndo({
            plotId,
            taskTemplateId,
            actorUsername: loggedInUser?.username || 'Admin'
          });

          // 3. Database Trigger จะจัดการ plot_task_assignments อัตโนมัติเมื่อมีการลบ row ใน task_updates

          // 4. Refresh updates for UI
          const { data: newUpdatesData, error: historyError } = await supabase.from('task_updates')
            .select('*')
            .eq('task_template_id', taskTemplateId)
            .eq('plot_id', plotId)
            .order('created_at', { ascending: true });
          
          if (historyError) throw historyError;
          if (isCurrentTimeline()) {
            setUpdates(newUpdatesData || []);
            setProgressValue(previousUpdate ? previousUpdate.progress : 0);
          }

          fetchAllData();
          
          showAlert('สำเร็จ ✨', 'ย้อนสถานะกลับไปยังประวัติก่อนหน้าเรียบร้อยแล้ว');
        } catch (e: any) {
          showAlert('Error', (e as Error).message);
        }
        setIsSending(false);
      }
    );
  };

  const handleAdminResetToZero = async (taskTemplateId: string, plotId: string) => {
    const isCurrentTimeline = captureTimelineScope();
    showConfirm(
      'แอดมิน: ยืนยันการย้อนสถานะกลับเป็น 0% ⚠️',
      'คุณแน่ใจหรือไม่ว่าต้องการย้อนสถานะงานนี้กลับไปเริ่มต้นใหม่ที่ 0% ? ระบบจะเคลียร์วันที่เสร็จสิ้นและลบความคืบหน้าทั้งหมด',
      async () => {
        setIsSending(true);
        try {
          // 1. Insert history first so DB trigger fires BEFORE our final state override
          await supabase.from('task_updates').insert([{ 
            plot_id: plotId, 
            task_template_id: taskTemplateId, 
            user_name: loggedInUser.username, 
            role: 'Admin', 
            action: 'แอดมินย้อนสถานะงาน (Reset)', 
            text_content: 'ย้อนความคืบหน้ากลับเป็น 0%', 
            progress: 0, 
            is_completed: false 
          }]);

          // ซิงค์สถานะใบตรวจ QC (ล้างใบตรวจเดิมเพื่อเริ่มนับรอบที่ 1 ใหม่ และเปิดใช้ form_v2)
          await syncQCOnAdminResetToZero({
            plotId,
            taskTemplateId,
            actorUsername: loggedInUser?.username || 'Admin'
          });

          // 2. Database Trigger จะจัดการเคลียร์ Date และ Progress เป็น 0 ให้เองอัตโนมัติ

          const { data, error: historyError } = await supabase.from('task_updates')
            .select('*')
            .eq('task_template_id', taskTemplateId)
            .eq('plot_id', plotId)
            .order('created_at', { ascending: true });
          
          if (historyError) throw historyError;
          if (isCurrentTimeline()) {
            setUpdates(data || []);
            setProgressValue(0);
          }

          fetchAllData();
          
          showAlert('สำเร็จ ✨', 'ย้อนสถานะงานกลับไปเริ่มต้นใหม่ที่ 0% เรียบร้อยแล้วครับ');
        } catch (e: any) {
          showAlert('Error', (e as Error).message);
        }
        setIsSending(false);
      }
    );
  };

  const handleDefectAdminUndoLatest = async (defectId: string) => {
    const isCurrentTimeline = captureTimelineScope();
    const actorPrefix = isAdmin ? 'แอดมิน' : (currentUserRole || loggedInUser?.username || 'ผู้ดูแล');
    showConfirm(
      `${actorPrefix}: ยืนยันการย้อนสถานะล่าสุด ⚠️`,
      'คุณแน่ใจหรือไม่ว่าต้องการ "ลบประวัติการอัปเดตล่าสุด" ของรายการแจ้งซ่อมนี้? ระบบจะย้อนสถานะกลับไปยังประวัติก่อนหน้า (Undo)',
      async () => {
        setIsSending(true);
        try {
          const { data: currentUpdates, error: currentHistoryError } = await supabase.from('defect_updates')
            .select('*')
            .eq('defect_id', defectId)
            .order('created_at', { ascending: false });

          if (currentHistoryError) throw currentHistoryError;
          if (!currentUpdates || currentUpdates.length === 0) {
            showAlert('ข้อผิดพลาด', 'ไม่พบประวัติการอัปเดตให้ย้อนกลับ');
            setIsSending(false);
            return;
          }

          const latestUpdate = currentUpdates[0];
          const previousUpdate = currentUpdates.length > 1 ? currentUpdates[1] : null;

          const { error: deleteError } = await supabase.from('defect_updates')
            .delete()
            .eq('id', latestUpdate.id);

          if (deleteError) throw deleteError;

          const newProgress = previousUpdate ? previousUpdate.progress : 0;
          await supabase.from('defects').update({ 
            progress: newProgress,
            status: newProgress === 100 ? 'resolved' : (newProgress === 0 ? 'reported' : 'in_progress'),
            ...(newProgress !== 100 ? { actual_end: null } : {})
          }).eq('id', defectId);

          const { data: newUpdatesData, error: historyError } = await supabase.from('defect_updates')
            .select('*')
            .eq('defect_id', defectId)
            .order('created_at', { ascending: true });
          
          if (historyError) throw historyError;
          if (isCurrentTimeline()) {
            setUpdates(newUpdatesData || []);
            setProgressValue(newProgress);
          }
          fetchAllData();
          showAlert('สำเร็จ ✨', 'ย้อนสถานะกลับไปยังประวัติก่อนหน้าเรียบร้อยแล้ว');
        } catch (e: any) {
          showAlert('Error', (e as Error).message);
        }
        setIsSending(false);
      }
    );
  };

  const handleDefectAdminResetToZero = async (defectId: string) => {
    const isCurrentTimeline = captureTimelineScope();
    const actorPrefix = isAdmin ? 'แอดมิน' : (currentUserRole || loggedInUser?.username || 'ผู้ดูแล');
    showConfirm(
      `${actorPrefix}: ยืนยันการย้อนสถานะกลับเป็น 0% ⚠️`,
      'คุณแน่ใจหรือไม่ว่าต้องการย้อนสถานะงานนี้กลับไปเริ่มต้นใหม่ที่ 0% ? ระบบจะเคลียร์วันที่เสร็จสิ้นและลบความคืบหน้าทั้งหมด',
      async () => {
        setIsSending(true);
        try {
          const username = loggedInUser?.username || loggedInUser?.name || currentUserRole || 'Admin';
          await supabase.from('defect_updates').insert([{ 
            defect_id: defectId, 
            created_by: username, 
            progress: 0, 
            note: `${actorPrefix}ย้อนความคืบหน้ากลับเป็น 0%`
          }]);

          await supabase.from('defects').update({ 
            progress: 0,
            status: 'in_progress',
            actual_end: null
          }).eq('id', defectId);

          const { data, error: historyError } = await supabase.from('defect_updates')
            .select('*')
            .eq('defect_id', defectId)
            .order('created_at', { ascending: true });
          
          if (historyError) throw historyError;
          if (isCurrentTimeline()) {
            setUpdates(data || []);
            setProgressValue(0);
          }
          fetchAllData();
          showAlert('สำเร็จ ✨', 'ย้อนสถานะเป็น 0% เรียบร้อยแล้ว');
        } catch (e: any) {
          showAlert('Error', (e as Error).message);
        }
        setIsSending(false);
      }
    );
  };

  // 🌟 Print Export Logic 🌟
  const handleOpenExportModal = () => {
    let imgs: any[] = [];
    updates.forEach(u => {
      if (u.image_url) { imgs = [...imgs, ...u.image_url.split(',').filter((url: string) => url.trim() !== '')]; }
    });
    setAllTaskImages(imgs); setSelectedExportImages(imgs); setExportModalOpen(true);
  };

  const handleOpenBillingExport = async (taskItem: any) => {
    setSelectedTask(taskItem);
    const plot = projects.find((p: any) => p.name === taskItem.project_name)?.plots?.find((p: any) => p.id === taskItem.plot_id);
    setSelectedPlot(plot);
    
    // Fetch all updates (with images) for this specific plot and task directly from the database
    const { data: taskUpdates } = await supabase.from('task_updates')
      .select('*')
      .eq('plot_id', taskItem.plot_id)
      .eq('task_template_id', taskItem.task_template_id)
      .order('created_at', { ascending: true });
    
    if (taskUpdates) {
      setUpdates(taskUpdates);
      let imgs: any[] = [];
      taskUpdates.forEach((u: any) => {
        if (u.image_url) { imgs = [...imgs, ...u.image_url.split(',').filter((url: string) => url.trim() !== '')]; }
      });
      setAllTaskImages(imgs); 
      setSelectedExportImages(imgs); 
    }
    setExportModalOpen(true);
  };
  const toggleExportImage = (url: any) => {
    if (selectedExportImages.includes(url)) { setSelectedExportImages(selectedExportImages.filter(img => img !== url)); }
    else { setSelectedExportImages([...selectedExportImages, url]); }
  };
  const imageChunks = [];
  for (let i = 0; i < selectedExportImages.length; i += 8) { imageChunks.push(selectedExportImages.slice(i, i + 8)); }

  // ==========================================
  // 5. DERIVED VARIABLES (ป้องกัน Error & สิทธิ์ทำงาน 100%)
  // ==========================================
  const currentUserRole = loggedInUser?.role || '';

  // 🌟 SAFE ROLE CHECKS (Case-Insensitive) 🌟
  const isAdmin = currentUserRole?.toLowerCase() === 'admin';
  const isProcurement = currentUserRole?.toLowerCase() === 'procurement';
  const isProjectEngineer = currentUserRole?.toLowerCase() === 'project engineer' || currentUserRole?.toLowerCase() === 'project planner';
  const isProjectPlanner = isProjectEngineer;
  const isQC = currentUserRole?.toLowerCase() === 'qc';
  const isSiteEngineer = currentUserRole?.toLowerCase() === 'site engineer';
  const isForeman = currentUserRole?.toLowerCase() === 'foreman';
  const isOwner = currentUserRole?.toLowerCase() === 'owner';
  const isStore = currentUserRole?.toLowerCase() === 'store';
  const isSales = currentUserRole?.toLowerCase() === 'sales';
  const isSalesExecutive = isAdmin || isOwner || loggedInUser?.username?.toUpperCase() === 'TEAW' || ['sales_manager', 'sales_executive', 'ผู้บริหาร sale'].includes((currentUserRole || '').toLowerCase());

  const isMobileLayout = isMobilePreview || isRealMobile;
  const unreadNotifs = notifications.filter(n => !n.is_read);
  const foremenList = allUsers.filter(u => u.role === 'Foreman');

  const todayDateString = new Date().toLocaleDateString('en-CA');
  const plotsActiveToday = useMemo(() => {
    if (!allUpdatesRecord || !Array.isArray(allUpdatesRecord)) return new Set<string>();
    return new Set<string>(
      allUpdatesRecord
        .filter(u => {
          if (new Date(u.created_at).toLocaleDateString('en-CA') !== todayDateString) return false;
          if (u.is_worker_present === false || u.action === 'ไม่มีช่างเข้างาน') return false;
          // แยกงานก่อสร้างออกจากงานตรวจรับมอบบ้าน (งานตรวจรับใช้ plotsHandoverActiveToday สีม่วง)
          const task = taskTemplates?.find((t: any) => String(t.id) === String(u.task_template_id));
          const isHandover = Boolean(
            (task?.task_name && task.task_name.includes('ตรวจรับ')) || 
            (typeof u.action === 'string' && u.action.includes('ตรวจรับ')) || 
            u.is_handover
          );
          return !isHandover;
        })
        .map(u => String(u.plot_id))
    );
  }, [allUpdatesRecord, taskTemplates, todayDateString]);

  const plotsHandoverActiveToday = useMemo(() => {
    const set = new Set<string>();
    
    // 1. จาก defect_updates ที่เกิดขึ้นวันนี้ (และช่างเข้างาน)
    (defectUpdates || []).forEach((du: any) => {
      if (new Date(du.created_at).toLocaleDateString('en-CA') === todayDateString && du.is_worker_present !== false && du.action !== 'ไม่มีช่างเข้างาน' && !parseRoadblockDisplay(du.note, du.action)) {
        const defect = (defects || []).find((d: any) => String(d.id) === String(du.defect_id));
        if (defect?.plot_id) set.add(String(defect.plot_id));
      }
    });

    // 2. จาก defects (ตรวจรับมอบบ้าน) ที่บันทึกใหม่วันนี้
    (defects || []).filter((d: any) => d.defect_stage === 'handover').forEach((d: any) => {
      if (new Date(d.created_at).toLocaleDateString('en-CA') === todayDateString) {
        if (d.plot_id) set.add(String(d.plot_id));
      }
    });

    // 3. จาก allUpdatesRecord ที่เป็นงานตรวจรับมอบบ้าน
    (allUpdatesRecord || []).forEach((u: any) => {
      if (new Date(u.created_at).toLocaleDateString('en-CA') === todayDateString && u.is_worker_present !== false && u.action !== 'ไม่มีช่างเข้างาน') {
        const task = taskTemplates?.find((t: any) => String(t.id) === String(u.task_template_id));
        const isHandover = Boolean(
          (task?.task_name && task.task_name.includes('ตรวจรับ')) || 
          (typeof u.action === 'string' && u.action.includes('ตรวจรับ')) || 
          u.is_handover
        );
        if (isHandover && u.plot_id) set.add(String(u.plot_id));
      }
    });

    return set;
  }, [defectUpdates, defects, allUpdatesRecord, taskTemplates, todayDateString]);

  const displayPlots = useMemo(() => plots.filter(p => {
    const isCurrentProject = p.project_name === selectedProject?.name;
    const matchSearch = p.id.toLowerCase().includes(searchPlot.toLowerCase());
    const matchForeman = filterForeman === '' || p.foreman === filterForeman;
    const roleAllowed = !isForeman || p.foreman === loggedInUser?.username;
    return isCurrentProject && matchSearch && matchForeman && roleAllowed;
  }), [plots, selectedProject?.name, searchPlot, filterForeman, isForeman, loggedInUser?.username]);

  // ดึงรายการที่รอวิศวกรโครงการ (PE) พิจารณาอนุมัติแบบมีเงื่อนไข (document_status = 'pending_pe')
  const [pendingPEInspections, setPendingPEInspections] = useState<any[]>([]);
  useEffect(() => {
    if (!loggedInUser) {
      setPendingPEInspections([]);
      return;
    }
    if (activeView === 'admin-demo-projects') return;
    let cancelled = false;
    (async () => {
      try {
        const tbl: any = supabase.from('qc_inspections');
        if (typeof tbl?.select !== 'function') return;
        const { data } = await tbl
          .select('id, project_name, plot_id, task_template_id, task_name, submitted_at, updated_at, inspector_name, conditional_items')
          .eq('document_status', 'pending_pe');
        if (!cancelled && Array.isArray(data)) {
          setPendingPEInspections(data);
        }
      } catch {
        // ignore if table not mocked in tests
      }
    })();
    return () => { cancelled = true; };
  }, [loggedInUser, allUpdatesRecord, notifications, activeView]);

  const inspectionQueue = useMemo(() => {
      if (!(isSiteEngineer || isProjectPlanner || isQC || isAdmin || isOwner || isForeman)) return [];

      // แผนที่งานที่อยู่ในสถานะ pending_pe (รอ PE พิจารณาเงื่อนไข)
      const pendingPEMap = new Map<string, any>();
      (pendingPEInspections || []).forEach((insp: any) => {
        if (insp?.plot_id && insp?.task_template_id) {
          pendingPEMap.set(`${String(insp.plot_id)}:::${String(insp.task_template_id)}`, insp);
        }
      });

      const seenKeys = new Set<string>();
      const mergedRaw: any[] = [];

      (inspectionQueueView || []).forEach((upd: any) => {
        const key = `${String(upd.plot_id)}:::${String(upd.task_template_id)}`;
        seenKeys.add(key);
        const peInsp = pendingPEMap.get(key);
        const isWaitingPE = Boolean(peInsp) || (typeof upd.action === 'string' && upd.action.includes('รอ PE'));
        mergedRaw.push({
          ...upd,
          statusFor: isWaitingPE ? 'PE' : upd.statusFor,
          created_at: peInsp?.submitted_at || peInsp?.updated_at || upd.created_at
        });
      });

      // เพิ่มรายการจาก qc_inspections (pending_pe) ที่อาจยังไม่อยู่ใน vw_inspection_queue
      pendingPEMap.forEach((insp, key) => {
        if (!seenKeys.has(key)) {
          const plot = plots.find(p => String(p.id) === String(insp.plot_id));
          const task = taskTemplates.find(t => String(t.id) === String(insp.task_template_id));
          if (plot && task) {
            mergedRaw.push({
              plot_id: plot.id,
              task_template_id: task.id,
              progress: 100,
              action: 'QC ส่งตรวจแบบมีเงื่อนไข (รอ PE อนุมัติ)',
              role: 'QC',
              created_at: insp.submitted_at || insp.updated_at || new Date().toISOString(),
              task_name: task.task_name,
              project_name: plot.project_name || insp.project_name,
              foreman: plot.foreman || plot.foreman_name || '-',
              isRejected: false,
              isUrgent: false,
              statusFor: 'PE'
            });
          }
        }
      });
      
      const queue = mergedRaw.filter((upd: any) => {
        // Ensure plot and task exist (filter out orphans)
        const plot = plots.find(p => String(p.id) === String(upd.plot_id));
        const task = taskTemplates.find(t => String(t.id) === String(upd.task_template_id));
        if (!plot || !task) return false;
        // Only show items for current project
        if (selectedProject?.name && selectedProject.name !== 'all' && upd.project_name !== selectedProject.name) return false;
        
        // สำหรับ PE (Project Engineer / Project Planner): เห็นเฉพาะงาน "รอ PE พิจารณาเงื่อนไข" (statusFor === 'PE') เท่านั้น
        const isPendingPEItem = isProjectPlanner && upd.statusFor === 'PE';
        const isPendingSEItem = isSiteEngineer && upd.statusFor === 'Site Engineer';
        const isPendingQCItem = isQC && upd.statusFor === 'QC';
        const isAdminView = (isAdmin || isOwner) && (upd.statusFor === 'Site Engineer' || upd.statusFor === 'QC' || upd.statusFor === 'PE');
        const isRejectedAdminView = (isAdmin || isOwner) && upd.isRejected;
        const isRejectedForemanItem = isForeman && upd.isRejected && upd.foreman === loggedInUser?.username;
        
        return isPendingPEItem || isPendingSEItem || isPendingQCItem || isAdminView || isRejectedAdminView || isRejectedForemanItem;
      }).map((upd: any) => ({
        ...upd,
        time: new Date(upd.created_at).getTime()
      }));
      
      queue.sort((a: any, b: any) => { 
        if (inspectionSort === 'plot') return (a.plot_id || '').localeCompare(b.plot_id || ''); 
        return b.time - a.time; 
      });
      return queue;
    }, [inspectionQueueView, pendingPEInspections, plots, taskTemplates, isSiteEngineer, isProjectPlanner, isQC, isAdmin, isOwner, isForeman, loggedInUser?.username, inspectionSort, selectedProject?.name]);

  const urgentQueueCount = useMemo(() => inspectionQueue.filter(q => q.isUrgent).length, [inspectionQueue]);
  const displayInspectionQueue = useMemo(() => inspectionQueue.filter(q => inspectionFilterTab === 'all' || (inspectionFilterTab === 'urgent' && q.isUrgent) || (inspectionFilterTab === 'rework' && q.isRejected)), [inspectionQueue, inspectionFilterTab]);

  const lastUpd = updates.length > 0 ? updates[updates.length - 1] : null;
  const isPendingSE = lastUpd?.progress === 100 && (lastUpd?.action === 'ส่งงาน 100%' || lastUpd?.role === 'Foreman');
  const isPendingQC = lastUpd?.progress === 100 && lastUpd?.action === 'Site Engineer อนุมัติ';
  const isTaskCompleted = lastUpd?.progress === 100 && (
    lastUpd?.action === 'QC อนุมัติ' || 
    lastUpd?.action === 'QC อนุมัติผ่าน' || 
    lastUpd?.action === 'Project Engineer อนุมัติ' ||
    (Boolean(lastUpd?.action && String(lastUpd.action).includes('PE อนุมัติ')) && !String(lastUpd.action).includes('รอ PE อนุมัติ'))
  );
  const currentAssignment = assignments.slice().reverse().find(a => String(a.plot_id) === String(selectedPlot?.id) && String(a.task_template_id) === String(selectedTask?.id));
  // 🌟 สำหรับงานนอกโครงการ (External Projects เช่น บ้านคุณโอ) โฟร์แมนสามารถอัปเดตงานได้โดยไม่ต้องระบุชื่อช่าง
  const isSelectedPlotExternal = isExternalProject(selectedPlot?.project_name || selectedPlot, projects) || isExternalProject(selectedProject, projects);
  const isLockedForForeman = isForeman && !isSelectedPlotExternal && !currentAssignment;

  const activeDefect = (defects || []).find((d: any) => String(d.id) === String(selectedDefect?.id)) || selectedDefect;
  const isLockedForDefectForeman = isForeman && !isSelectedPlotExternal && !(activeDefect?.contractor_id || activeDefect?.contractor_name || activeDefect?.contractor);

  const plotBounds: { [key: string]: any } = {};
  mapGrid.filter(c => c.type === 'plot').forEach(c => {
    if (!plotBounds[c.plotId]) plotBounds[c.plotId] = { minX: c.x, maxX: c.x, minY: c.y, maxY: c.y };
    else { plotBounds[c.plotId].minX = Math.min(plotBounds[c.plotId].minX, c.x); plotBounds[c.plotId].maxX = Math.max(plotBounds[c.plotId].maxX, c.x); plotBounds[c.plotId].minY = Math.min(plotBounds[c.plotId].minY, c.y); plotBounds[c.plotId].maxY = Math.max(plotBounds[c.plotId].maxY, c.y); }
  });

  const totalPlotsCount = plots.length;
  const completedPlotsCount = useMemo(() => plots.filter(p => p.progress === 100).length, [plots]);
  const readyForSalePlotsCount = useMemo(() => plots.filter(p => p.sale_status === 'ready_for_sale').length, [plots]);
  const pendingFinishesPlotsCount = useMemo(() => plots.filter(p => p.is_completed && p.progress < 100).length, [plots]);
  const customerWaitingPlotsCount = useMemo(() => plots.filter(p => p.has_customer && !p.is_completed).length, [plots]);
  const delayedPlotsCount = useMemo(() => plots.filter(p => getPlotOverallStatus(p.id).status === 'delayed').length, [plots, getPlotOverallStatus]);
  const activePlotsCount = totalPlotsCount - completedPlotsCount;
  const totalReworks = useMemo(() => (allUpdatesRecord || []).filter(u => u.action && typeof u.action === 'string' && (u.action.includes('แจ้งแก้ไข') || u.action.includes('ไม่อนุมัติ'))).length, [allUpdatesRecord]);

  // 🌟 Pre-computed project summaries for Reports & Analytics (Super high performance)
  const projectReportSummaries = useMemo(() => {
    if (!projects || !plots) return [];

    return projects.map((proj: any) => {
      const projPlots = plots.filter((p: any) => p.project_name === proj.name);
      const totalPlots = projPlots.length;
      
      let delayedCount = 0;
      let completedCount = 0;
      let totalPlannedSum = 0;
      let plannedValidCount = 0;

      const plotDetails = projPlots.map((plot: any) => {
        const overall = getPlotOverallStatus(plot.id);
        const pStatus = overall.status;
        if (pStatus === 'delayed') delayedCount++;
        if (pStatus === 'completed' || Number(plot.progress) >= 100) completedCount++;

        let plotPlanned = overall.planned || 0;
        const pStat = (plotStatuses || []).find((s: any) => String(s.plot_id) === String(plot.id));
        if (pStat && pStat.planned !== undefined) {
          plotPlanned = Number(pStat.planned);
          totalPlannedSum += plotPlanned;
          plannedValidCount++;
        }

        return {
          id: plot.id,
          name: plot.plot_name || plot.plot_number || `แปลง ${plot.id}`,
          type: plot.type || 'บ้านเดี่ยว',
          actualProgress: Math.round(plot.progress || 0),
          plannedProgress: Math.round(plotPlanned),
          status: pStatus,
          foreman: plot.foreman || 'ไม่ระบุ'
        };
      });

      const plannedAvg = plannedValidCount > 0 
        ? Math.round(totalPlannedSum / plannedValidCount) 
        : Math.round(proj.progress || 0);

      const calculatedActualAvg = projPlots.length > 0
        ? Math.round(projPlots.reduce((sum: number, p: any) => sum + (Number(p.progress) || 0), 0) / projPlots.length)
        : Math.round(proj.progress || 0);

      const actualProgress = (proj.progress !== undefined && proj.progress !== null && Number(proj.progress) > 0)
        ? Math.round(proj.progress)
        : calculatedActualAvg;
      const delta = actualProgress - plannedAvg;

      let healthStatus: 'healthy' | 'warning' | 'critical' = 'healthy';
      if (delayedCount > 3) {
        healthStatus = 'critical';
      } else if (delayedCount > 0) {
        healthStatus = 'warning';
      }

      return {
        name: proj.name,
        totalPlots: proj.plotCount || totalPlots,
        actualProgress,
        plannedAvg,
        delta,
        delayedCount,
        completedCount,
        healthStatus,
        plots: plotDetails
      };
    });
  }, [projects, plots, plotStatuses, getPlotOverallStatus]);

  const filteredProjectReportSummaries = useMemo(() => {
    return projectReportSummaries.filter((p: any) => {
      const matchesSearch = !reportProjectSearch || p.name.toLowerCase().includes(reportProjectSearch.toLowerCase());
      if (!matchesSearch) return false;
      if (reportFilterTab === 'delayed') return p.delayedCount > 0;
      if (reportFilterTab === 'on_track') return p.delayedCount === 0;
      return true;
    });
  }, [projectReportSummaries, reportProjectSearch, reportFilterTab]);

  let globalMinDate = Infinity; let globalMaxDate = -Infinity;
  let plotPlanStart = Infinity; let plotPlanEnd = -Infinity;
  let plotActualStart = Infinity; let plotActualEnd = -Infinity;
  let hasAnySchedule = false; const todayTs = new Date().setHours(0, 0, 0, 0);

  if (view === 'house-detail' && selectedPlot) {
    const plotTasks = taskTemplates.filter(t => t.house_type_id === selectedPlot.house_type_id);
    plotTasks.forEach(task => {
      if (task.is_progress_counted === false) return; // ข้ามการคำนวณวันสำหรับงานที่ไม่นำมาคิด
      const key = `${selectedPlot.id}-${task.id}`;
      const pStart = schedules[key]?.planned_start ? new Date(schedules[key].planned_start).getTime() : null;
      const pEnd = schedules[key]?.planned_end ? new Date(schedules[key].planned_end).getTime() : null;
      const aStart = taskDates[key]?.start ? new Date(taskDates[key].start).getTime() : null;
      const aEnd = taskDates[key]?.end ? new Date(taskDates[key].end).getTime() : null;

      if (pStart) { if (pStart < globalMinDate) globalMinDate = pStart; if (pStart < plotPlanStart) plotPlanStart = pStart; hasAnySchedule = true; }
      if (aStart) { if (aStart < globalMinDate) globalMinDate = aStart; if (aStart < plotActualStart) plotActualStart = aStart; hasAnySchedule = true; }
      if (pEnd) { if (pEnd > globalMaxDate) globalMaxDate = pEnd; if (pEnd > plotPlanEnd) plotPlanEnd = pEnd; }
      if (aEnd) { if (aEnd > globalMaxDate) globalMaxDate = aEnd; if (aEnd > plotActualEnd) plotActualEnd = aEnd; }
    });
    if (globalMinDate === Infinity) { globalMinDate = Date.now() - (7 * 86400000); globalMaxDate = Date.now() + (14 * 86400000); }

    // 🌟 ถ้าแปลงยังสร้างไม่เสร็จ และมีงานที่วางแผน/เริ่มทำแล้ว ให้ขยาย globalMaxDate ครอบคลุมถึงวันปัจจุบัน (todayTs)
    // เพื่อให้ปฏิทินกางมารองรับงานที่กำลังทำอยู่จนถึงปัจจุบันเสมอ และเส้น "ปัจจุบัน" อยู่ในกรอบตารางอย่างถูกต้อง
    if (hasAnySchedule && !selectedPlot.is_completed) {
      if (todayTs > globalMaxDate) {
        globalMaxDate = todayTs;
      }
    }
  }

  const minD = new Date(globalMinDate); minD.setHours(0, 0, 0, 0);
  const maxD = new Date(globalMaxDate); maxD.setHours(0, 0, 0, 0);

  const chartStart = minD.getTime() - (2 * 86400000);
  const chartEnd = maxD.getTime() + (3 * 86400000);

  // 🎯 แก้ปัญหาเส้นทะลุ: คำนวณจำนวนวันทั้งหมดแบบเป๊ะๆ (+1 เพื่อให้วันสุดท้ายเต็มช่อง)
  const totalChartDays = Math.round((chartEnd - chartStart) / 86400000) + 1;
  const totalChartMs = totalChartDays * 86400000;

  const getChartLeft = (timestamp: any) => {
    const d = new Date(timestamp); d.setHours(0, 0, 0, 0);
    const clampedTs = Math.max(chartStart, Math.min(chartEnd, d.getTime()));
    return Math.max(0, Math.min(100, ((clampedTs - chartStart) / totalChartMs) * 100));
  };

  const getChartWidth = (startTs: any, endTs: any) => {
    const dStart = new Date(startTs); dStart.setHours(0, 0, 0, 0);
    const dEnd = new Date(endTs); dEnd.setHours(0, 0, 0, 0);
    const clampedStart = Math.max(chartStart, dStart.getTime());
    const clampedEnd = Math.min(chartEnd, dEnd.getTime());
    if (clampedEnd < clampedStart) return 0;
    const widthPct = (((clampedEnd + 86400000) - clampedStart) / totalChartMs) * 100;
    const leftPct = getChartLeft(clampedStart);
    return Math.max(0, Math.min(100 - leftPct, widthPct));
  };

  const timeMarkers: any[] = [];
  if (hasAnySchedule) {
    let current = new Date(chartStart);
    let lastMonthStr = "";

    // 🎯 บังคับกางวันที่ต่อเนื่อง 1, 2, 3, 4, ... เสมอ ไม่ว่าจะกี่วันก็ตาม
    while (current.getTime() <= chartEnd) {
      const currentMonthStr = current.toLocaleDateString('th-TH', { month: 'short', year: '2-digit' });
      let monthLabel = null;

      if (currentMonthStr !== lastMonthStr) {
        monthLabel = currentMonthStr;
        lastMonthStr = currentMonthStr;
      }

      timeMarkers.push({
        dayLabel: current.getDate(),
        monthLabel: monthLabel,
        isMonth: current.getDate() === 1,
        left: getChartLeft(current.getTime())
      });
      // 🎯 บังคับบวกทีละ 1 วันเสมอ (เลิกใช้เงื่อนไข showDays ย่อสัปดาห์)
      current.setDate(current.getDate() + 1);
    }
  }

  const totalPlannedDays = (plotPlanEnd !== -Infinity && plotPlanStart !== Infinity) ? Math.ceil((plotPlanEnd - plotPlanStart) / 86400000) : 0;
  const daysElapsed = (plotPlanStart !== Infinity) ? Math.ceil((todayTs - plotPlanStart) / 86400000) : 0;
  const daysRemaining = (plotPlanEnd !== -Infinity) ? Math.ceil((plotPlanEnd - todayTs) / 86400000) : 0;
  const isSummaryDelayed = daysElapsed > 0 && totalPlannedDays > 0 && (selectedPlot?.progress ?? 0) < (daysElapsed / totalPlannedDays) * 100;

  // ==========================================
  // 6. RENDER UI
  // ==========================================
  if (!loggedInUser) {
    return (
      <LoginScreen
        loginData={loginData}
        setLoginData={setLoginData}
        isLoggingIn={LEGACY_AUTHORIZATION_CUTOVER_ENABLED ? trustedSession.isLoggingIn : isLoggingIn}
        isLoggingOut={isLoggingOut}
        handleLogin={handleLogin}
        dialogConfig={dialogConfig}
        closeDialog={closeDialog}
      />
    );
  }

  const ShellOverlay = (isSales || view.startsWith('sales-') || view === 'my-sales-workspace' || view === 'central-leads' || view.startsWith('rental-')) ? SalesOverlay : 'div';

  // 🌟 Derived state for Presentation Modal
  const presentationPlots = plots.filter((p: any) => p.project_name === selectedProject?.name);

  return (
    <div className={`min-h-screen font-sans text-[#1d1d1f] transition-all duration-500 ${isMobilePreview ? 'bg-slate-900 flex items-center justify-center py-4 sm:py-10' : 'bg-[#f5f5f7]'}`}>

      {/* 🖨️ CSS สำหรับการพิมพ์หน้ากระดาษ A4 🖨️ */}
      <style dangerouslySetInnerHTML={{
        __html: `
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          /* บังคับให้บราวเซอร์พริ้นต์สีพื้นหลังและกรอบออกมาให้ครบ */
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}} />

      <div className={`${isMobilePreview ? '@container w-[390px] h-[844px] bg-slate-50 border-[14px] border-slate-950 rounded-[3rem] shadow-2xl relative overflow-hidden flex flex-col' : '@container flex h-screen w-full overflow-hidden'} print:hidden`}>

        {/* Modals & Dialogs */}
        {markPlotModal.isOpen && (
          <div className="absolute inset-0 z-[600] bg-black/40 backdrop-blur-xl flex items-center justify-center p-4 fixed transition-all">
            <div className="bg-white rounded-[2rem] shadow-2xl max-w-sm w-full p-6 space-y-5 animate-in zoom-in-95 duration-200">
              <div><h3 className="text-xl font-black text-slate-800 italic uppercase">มาร์กแปลง (Highlight Plot)</h3><p className="text-sm text-slate-500 font-bold tracking-widest">{markPlotModal.plot?.plot_name || markPlotModal.plot?.id}</p></div>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-black text-slate-500 mb-2 uppercase tracking-widest">เลือกสี (Color)</label>
                  <div className="flex flex-wrap gap-2">
                    {['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'].map(color => (
                      <button 
                        key={color} 
                        onClick={() => setMarkPlotModal({ ...markPlotModal, color })}
                        className={`w-10 h-10 rounded-full border-2 shadow-sm transition-all flex items-center justify-center
                          ${color === 'red' ? 'bg-rose-500 border-rose-600' : ''}
                          ${color === 'orange' ? 'bg-orange-500 border-orange-600' : ''}
                          ${color === 'yellow' ? 'bg-yellow-400 border-yellow-500' : ''}
                          ${color === 'green' ? 'bg-emerald-500 border-emerald-600' : ''}
                          ${color === 'blue' ? 'bg-blue-500 border-blue-600' : ''}
                          ${color === 'purple' ? 'bg-purple-500 border-purple-600' : ''}
                          ${color === 'pink' ? 'bg-pink-500 border-pink-600' : ''}
                          ${markPlotModal.color === color ? 'ring-4 ring-slate-800 scale-110' : 'hover:scale-105'}
                        `}
                      >
                        {markPlotModal.color === color && <Check size={16} className="text-white" />}
                      </button>
                    ))}
                    <button 
                      onClick={() => setMarkPlotModal({ ...markPlotModal, color: '' })}
                      className={`px-3 py-1 text-[10px] font-bold rounded-full border-2 transition-all flex items-center justify-center
                        ${markPlotModal.color === '' ? 'bg-slate-800 text-white border-slate-900 ring-4 ring-slate-800/30' : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'}
                      `}
                    >
                      ไม่มีสี
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-black text-slate-500 mb-1 uppercase tracking-widest">หมายเหตุ (Note)</label>
                  <input type="text" value={markPlotModal.note} onChange={(e) => setMarkPlotModal({ ...markPlotModal, note: e.target.value })} placeholder="เหตุผลที่มาร์ก..." className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold text-slate-700 outline-none focus:border-indigo-500" />
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setMarkPlotModal({ ...markPlotModal, isOpen: false })} className="flex-1 px-4 py-3 bg-slate-100 text-slate-500 font-bold rounded-xl hover:bg-slate-200 transition-colors">ยกเลิก</button>
                <button onClick={handleSavePlotMarking} disabled={isSubmitting} className="flex-1 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 shadow-[0_0_15px_rgba(79,70,229,0.4)] transition-all disabled:opacity-50 flex items-center justify-center">
                  {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : 'บันทึกมาร์ก'}
                </button>
              </div>
            </div>
          </div>
        )}
        {assignModal.isOpen && (
          <div className="absolute inset-0 z-[600] bg-black/40 backdrop-blur-xl flex items-center justify-center p-4 fixed transition-all">
            <div className="bg-white rounded-[2rem] shadow-2xl max-w-sm w-full p-6 space-y-5 animate-in zoom-in-95 duration-200">
              <div><h3 className="text-xl font-black text-slate-800 italic uppercase">Assign Contractor</h3><p className="text-sm text-slate-500 font-bold tracking-widest">{selectedPlot?.id} - {assignModal.task?.task_name}</p></div>
              <div className="space-y-4">
                {/* 🌟 อัปเกรด: ระบบค้นหาและเลือกช่าง (Searchable Dropdown) */}
                <div className="relative z-50">
                  <label className="block text-sm font-black text-slate-500 mb-1 uppercase tracking-widest">ค้นหา / เลือกช่างผู้รับเหมา</label>
                  {contractors.length === 0 ? (
                    <p className="text-base text-rose-500 font-bold italic">ไม่พบรายชื่อช่างในระบบ</p>
                  ) : (
                    <div className="relative">
                      {/* กล่อง Input ค้นหา */}
                      <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20 overflow-hidden pr-3 transition-all">
                        <Search size={16} className="text-slate-400 ml-4 shrink-0" />
                        <input
                          type="text"
                          value={assignModal.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            const c = contractors.find(x => x.name.toLowerCase() === val.toLowerCase());
                            setAssignModal({ ...assignModal, name: val, phone: c?.phone || '', showDropdown: true });
                          }}
                          onFocus={() => setAssignModal({ ...assignModal, showDropdown: true })}
                          onBlur={() => setTimeout(() => setAssignModal((prev: any) => ({ ...prev, showDropdown: false })), 200)}
                          placeholder="พิมพ์ชื่อช่างเพื่อค้นหา..."
                          className="w-full px-3 py-3 font-bold outline-none text-slate-700 bg-transparent text-sm placeholder:text-slate-400"
                        />
                        <ChevronRight size={16} className={`text-slate-400 shrink-0 transition-transform ${assignModal.showDropdown ? '-rotate-90' : 'rotate-90'}`} />
                      </div>

                      {/* รายการ Dropdown ที่จะโผล่มาตอนคลิกหรือพิมพ์ */}
                      {assignModal.showDropdown && (
                        <div className="absolute z-[700] w-full mt-2 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-48 overflow-y-auto py-2 animate-in fade-in slide-in-from-top-2 custom-scrollbar">
                          {contractors.filter(c => c.status !== 'inactive' && c.status !== 'pending_contract' && c.name.toLowerCase().includes((assignModal.name || '').toLowerCase())).length === 0 ? (
                            <div className="px-4 py-3 text-sm font-bold text-slate-400 text-center">ไม่พบชื่อช่างที่ค้นหา</div>
                          ) : (
                            contractors.filter(c => c.status !== 'inactive' && c.status !== 'pending_contract' && c.name.toLowerCase().includes((assignModal.name || '').toLowerCase())).map(c => (
                              <div
                                key={c.id}
                                onClick={() => setAssignModal({ ...assignModal, name: c.name, phone: c.phone, showDropdown: false })}
                                className="px-4 py-2.5 hover:bg-emerald-50 cursor-pointer font-bold text-slate-700 text-sm transition-colors flex items-center justify-between border-b border-slate-50 last:border-0"
                              >
                                <span>{c.name}</span>
                                {c.phone && <span className="text-[10px] text-slate-400 font-medium tracking-wider">📞 {c.phone}</span>}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div><label className="block text-sm font-black text-slate-500 mb-1 uppercase tracking-widest">เบอร์โทรศัพท์ (อัตโนมัติ)</label><input type="text" value={assignModal.phone} readOnly className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 font-medium text-[#86868b] cursor-not-allowed" /></div>
              </div>
              <div className="flex gap-3 w-full mt-2">
                <button onClick={() => setAssignModal({ isOpen: false, task: null, name: '', phone: '' })} className="flex-1 bg-slate-100 text-slate-600 font-bold py-3.5 rounded-xl hover:bg-slate-200">ยกเลิก</button>
                <button onClick={handleAssignContractor} disabled={isSubmitting || !assignModal.name} className="flex-1 bg-emerald-600 text-white font-bold py-3.5 rounded-xl hover:bg-emerald-700 flex justify-center items-center gap-2 disabled:opacity-50">{isSubmitting ? <Loader2 className="animate-spin" size={16} /> : 'บันทึกข้อมูล'}</button>
              </div>
            </div>
          </div>
        )}

        {/* 🌟 Modal สำหรับ Export รูปตั้งเบิก 🌟 */}
        {exportModalOpen && (
          <div className="absolute inset-0 z-[600] bg-black/40 backdrop-blur-xl flex items-center justify-center p-4 fixed transition-all">
            <div className="bg-white rounded-[2rem] shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                <div>
                  <h3 className="text-xl font-black text-slate-800 italic uppercase flex items-center gap-2"><Printer className="text-blue-600" /> ส่งออกรูปถ่ายตั้งเบิก</h3>
                  <p className="text-sm text-slate-500 font-bold tracking-widest mt-1">แปลง: {selectedPlot?.id} - {selectedTask?.task_name}</p>
                </div>
                <button onClick={() => setExportModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors text-slate-400"><X size={24} /></button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 bg-slate-100">
                {allTaskImages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-40 text-slate-400 font-bold"><ImageIcon size={48} className="mb-4 opacity-50" /> ไม่พบรูปภาพในงานนี้</div>
                ) : (
                  <>
                    <div className="flex justify-between items-center mb-4">
                      <span className="font-bold text-sm text-slate-500">คลิกเพื่อยกเลิกรูปที่ไม่ต้องการ ({selectedExportImages.length}/{allTaskImages.length})</span>
                      <span className="text-xs font-bold text-blue-500 bg-blue-50 px-3 py-1 rounded-lg">จัดเรียงหน้าละ 8 รูปอัตโนมัติ</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                      {allTaskImages.map((img, idx) => {
                        const isSelected = selectedExportImages.includes(img);
                        return (
                          <div key={idx} onClick={() => toggleExportImage(img)} className={`relative cursor-pointer rounded-xl overflow-hidden border-4 transition-all aspect-square ${isSelected ? 'border-emerald-500 shadow-md scale-100' : 'border-transparent opacity-50 scale-95'}`}>
                            <img src={img} className="w-full h-full object-cover" />
                            <div className="absolute top-2 right-2 bg-white rounded-md shadow-sm">
                              {isSelected ? <CheckSquare className="text-emerald-500" size={20} /> : <Square className="text-slate-300" size={20} />}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {view === 'task-progress' && (
                     <button onClick={() => setView(taskReturnView)} className="text-sm font-bold text-slate-500 hover:text-blue-600 flex items-center gap-1.5 hover:-translate-x-1 transition-transform">
                        <ArrowLeft size={16}/> BACK TO {taskReturnView === 'dashboard' ? 'DASHBOARD' : 'PLOT'}
                     </button>
                    )}
                    {view === 'defect-progress' && (
                     <button onClick={() => setView(defectReturnView || 'house-detail')} className="text-sm font-bold text-slate-500 hover:text-blue-600 flex items-center gap-1.5 hover:-translate-x-1 transition-transform">
                        <ArrowLeft size={16}/> BACK TO {defectReturnView === 'dashboard' ? 'DASHBOARD' : 'PLOT'}
                     </button>
                    )}
                  </>
                )}
              </div>

              <div className="p-6 border-t border-slate-100 bg-white flex justify-end gap-3">
                <button onClick={() => setExportModalOpen(false)} className="px-6 py-3 bg-slate-100 text-slate-600 font-bold rounded-xl hover:bg-slate-200">ยกเลิก</button>
                <button onClick={() => window.print()} disabled={selectedExportImages.length === 0} className="px-8 py-3 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 flex items-center gap-2 shadow-lg disabled:opacity-50">
                  <Printer size={18} /> พิมพ์รายงาน (A4)
                </button>
              </div>
            </div>
          </div>
        )}
        {/* 🌟 Modal สำหรับ Daily Activity Report 🌟 */}
        {activityReportOpen && (() => {
          const targetDate = activityReportDate;
          const activities: any[] = [];

          // 1. ดึงข้อมูลอัปเดตงาน (ดึงทุกคนยกเว้น Admin)
          allUpdatesRecord.filter(u => new Date(u.created_at).toLocaleDateString('en-CA') === targetDate && u.role !== 'Admin').forEach(u => {
            const task = taskTemplates.find(t => t.id === u.task_template_id);
            activities.push({ time: new Date(u.created_at).getTime(), timeStr: new Date(u.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }), user: u.user_name, role: u.role, plot: u.plot_id, taskName: task ? task.task_name : 'อัปเดตงาน', action: formatRoadblockActionLabel(u.action, u.text_content) || u.action, detail: formatTaskUpdateDisplayText(u.text_content, u.action) || '-', type: 'update' });
          });

          // 2. ดึงข้อมูลแจ้งซ่อม
          defects.filter(d => new Date(d.created_at).toLocaleDateString('en-CA') === targetDate).forEach(d => {
            const user = allUsers.find(u => u.username === d.reported_by);
            if (user?.role === 'Admin') return;
            const task = taskTemplates.find(t => t.id === d.task_id);
            activities.push({ time: new Date(d.created_at).getTime(), timeStr: new Date(d.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }), user: d.reported_by, role: user ? user.role : 'Unknown', plot: d.plot_id, taskName: task ? task.task_name : 'ไม่ระบุงาน', action: 'แจ้ง Defect / ซ่อม', detail: d.description || 'แนบรูปภาพ', type: 'defect' });
          });

          // เรียงตามเวลาล่าสุดขึ้นก่อน
          activities.sort((a, b) => b.time - a.time);

          return (
            <div className="absolute inset-0 z-[800] bg-black/40 backdrop-blur-xl flex items-center justify-center p-4 fixed transition-all">
              <div className="bg-white rounded-[2rem] shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
                <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                  <div>
                    <h3 className="text-xl font-black text-slate-800 italic uppercase flex items-center gap-2"><ClipboardList className="text-indigo-600" /> Daily Activity Report</h3>
                    <p className="text-sm text-slate-500 font-bold mt-1">รายงานสรุปการทำงานรายวัน (Print as PDF)</p>
                  </div>
                  <button onClick={() => setActivityReportOpen(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors text-slate-400"><X size={24} /></button>
                </div>

                <div className="p-4 bg-white border-b border-slate-100 flex items-center gap-4 shrink-0">
                  <label className="font-black text-sm text-slate-600 uppercase tracking-widest">เลือกวันที่:</label>
                  <input type="date" value={activityReportDate} onChange={(e) => setActivityReportDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 font-bold text-slate-700 outline-none focus:border-indigo-500" />
                </div>

                <div className="flex-1 overflow-y-auto p-6 bg-slate-50 custom-scrollbar">
                  {activities.length === 0 ? (
                    <div className="text-center py-20 text-slate-400 font-bold text-lg">ไม่มีประวัติการทำงานในระบบสำหรับวันนี้</div>
                  ) : (
                    <div className="space-y-6">
                      {/* 🌟 นำข้อมูลมาจัดกลุ่มตามชื่อผู้ใช้ (Group by User) 🌟 */}
                      {Object.entries(activities.reduce((acc: any, curr: any) => {
                        if (!acc[curr.user]) acc[curr.user] = { role: curr.role, items: [] };
                        acc[curr.user].items.push(curr);
                        return acc;
                      }, {})).map(([user, data]: [string, any], idx) => (
                        <div key={idx} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                          {/* หัวข้อชื่อคน */}
                          <div className="bg-slate-800 px-5 py-3 flex justify-between items-center">
                            <h4 className="font-black text-white text-lg flex items-center gap-2">👤 {user}</h4>
                            <span className="text-[10px] font-black bg-white/20 text-white px-2.5 py-1 rounded-lg uppercase tracking-wider mint-wider">{data.role}</span>
                          </div>
                          {/* รายการที่คนๆ นั้นทำ */}
                          <div className="divide-y divide-slate-100">
                            {data.items.map((act: any, i: number) => (
                              <div key={i} className="p-4 flex items-start gap-4 hover:bg-slate-50 transition-colors">
                                <div className="w-16 shrink-0 text-center">
                                  <span className="text-slate-500 font-black text-xs">{act.timeStr}</span>
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 mb-1">
                                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md ${act.type === 'defect' ? 'bg-rose-100 text-rose-600' : 'bg-blue-100 text-blue-600'}`}>{act.action}</span>
                                    <span className="font-black text-slate-800">แปลง: {act.plot}</span>
                                  </div>
                                  <h4 className="font-bold text-slate-700 text-sm truncate">{act.taskName}</h4>
                                  <p className="text-xs text-slate-500 mt-1 italic">"{act.detail}"</p>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-6 border-t border-slate-100 bg-white flex justify-end gap-3 shrink-0">
                  <button onClick={() => setActivityReportOpen(false)} className="px-6 py-3 bg-slate-100 text-slate-600 font-bold rounded-xl hover:bg-slate-200">ปิด</button>
                  <button onClick={() => window.print()} disabled={activities.length === 0} className="px-8 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 flex items-center gap-2 shadow-lg disabled:opacity-50">
                    <Printer size={18} /> พิมพ์รายงาน (A4)
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
        {copyModalOpen && (
          <div className="absolute inset-0 z-[600] bg-black/40 backdrop-blur-xl flex items-center justify-center p-4 fixed transition-all">
            <div className="bg-white rounded-[2rem] shadow-2xl max-w-sm w-full p-6 space-y-5 animate-in zoom-in-95 duration-200">
              <div><h3 className="text-xl font-black text-slate-800 italic uppercase flex items-center gap-2"><Copy className="text-blue-600" /> Copy Schedule</h3><p className="text-sm text-slate-500 font-bold tracking-widest mt-1">คัดลอกแผนงานจากแปลงต้นแบบ</p></div>
              <div className="space-y-4">

                {/* ช่อง 1: เลือกแปลง */}
                <div>
                  <label className="block text-sm font-black text-slate-500 mb-2 uppercase tracking-widest">เลือกแปลงต้นทาง (แบบบ้านเดียวกัน)</label>
                  <select
                    value={copySourcePlot}
                    onChange={(e) => {
                      const selectedPlotId = e.target.value;
                      setCopySourcePlot(selectedPlotId);
                      // 🎯 หา "วันที่ของงานแรกสุด" ของแปลงที่เลือกมาใส่เป็นค่าเริ่มต้นให้อัตโนมัติ
                      const sourceTasks = taskTemplates.filter(t => t.house_type_id === selectedPlot?.house_type_id).sort((a, b) => a.task_order - b.task_order);
                      let foundStartDate = '';
                      for (const task of sourceTasks) {
                        const sourcePlan = schedules[`${selectedPlotId}-${task.id}`];
                        if (sourcePlan && sourcePlan.planned_start) {
                          foundStartDate = sourcePlan.planned_start;
                          break;
                        }
                      }
                      setCopyStartDate(foundStartDate);
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold outline-none focus:border-blue-500 text-slate-700 cursor-pointer"
                  >
                    <option value="" disabled>-- เลือกแปลงต้นทาง --</option>
                    {plots.filter(p => p.house_type_id === selectedPlot?.house_type_id && p.id !== selectedPlot?.id).map(p => (<option key={p.id} value={p.id}>{p.id} ({p.foreman || 'ไม่ระบุโฟร์แมน'})</option>))}
                  </select>
                </div>

                {/* ช่อง 2: กำหนดวันเริ่มงาน (จะโผล่มาเมื่อเลือกแปลงแล้ว) */}
                {copySourcePlot && (
                  <div className="animate-in fade-in slide-in-from-top-2">
                    <label className="block text-sm font-black text-blue-600 mb-2 uppercase tracking-widest">กำหนดวันเริ่มงานใหม่ (งานที่ 1)</label>
                    <input
                      type="date"
                      value={copyStartDate}
                      onChange={(e) => setCopyStartDate(e.target.value)}
                      className="w-full bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 font-bold outline-none focus:border-blue-500 text-blue-700"
                    />
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 flex items-start gap-2 mt-3"><AlertCircle size={16} className="text-blue-500 shrink-0 mt-0.5" /><p className="text-[10px] font-bold text-slate-500 leading-relaxed">💡 ระบบจะคำนวณและ <span className="text-blue-600">เลื่อนวันทำงานของทุกๆ งวดงาน ให้สอดคล้องกันอัตโนมัติ</span> โดยคงระยะห่างไว้เท่าต้นฉบับครับ</p></div>
                  </div>
                )}
              </div>

              <div className="flex gap-3 w-full mt-2 border-t border-slate-100 pt-4">
                <button onClick={() => { setCopyModalOpen(false); setCopySourcePlot(''); setCopyStartDate(''); }} className="flex-1 bg-slate-100 text-slate-600 font-bold py-3.5 rounded-xl hover:bg-slate-200">ยกเลิก</button>
                <button onClick={handleConfirmCopy} disabled={!copySourcePlot || !copyStartDate} className="flex-1 bg-blue-600 text-white font-bold py-3.5 rounded-xl hover:bg-blue-700 flex justify-center items-center gap-2 disabled:opacity-50"><Download size={16} /> ดึงข้อมูล</button>
              </div>
            </div>
          </div>
        )}

        {/* 🌟 หน้าต่างซูมรูปภาพ (ตั้ง z-index ให้สูงสุดระดับ 999999 เพื่อไม่ให้โดน Pop-up อื่นบัง) */}
        {(fullImageUrl || galleryImages.length > 0) && (
          <ShellOverlay className="fixed inset-0 z-[999999] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 cursor-zoom-out" onClick={() => { setFullImageUrl(null); setGalleryImages([]); }}>
            <button className="absolute top-6 right-6 text-white hover:text-rose-500 transition-colors bg-white/10 p-3 rounded-full backdrop-blur-md" onClick={() => { setFullImageUrl(null); setGalleryImages([]); }}><X size={28} /></button>
            
            {galleryImages.length > 0 && (
              <>
                <button 
                  onClick={(e) => { e.stopPropagation(); setGalleryIndex(p => Math.max(p - 1, 0)); }} 
                  disabled={galleryIndex === 0} 
                  className="absolute left-4 sm:left-10 p-3 sm:p-5 bg-white/10 hover:bg-white/20 text-white rounded-full disabled:opacity-0 transition z-50 backdrop-blur-md"
                >
                  <ChevronRight size={32} className="rotate-180" />
                </button>
                <button 
                  onClick={(e) => { e.stopPropagation(); setGalleryIndex(p => Math.min(p + 1, galleryImages.length - 1)); }} 
                  disabled={galleryIndex === galleryImages.length - 1} 
                  className="absolute right-4 sm:right-10 p-3 sm:p-5 bg-white/10 hover:bg-white/20 text-white rounded-full disabled:opacity-0 transition z-50 backdrop-blur-md"
                >
                  <ChevronRight size={32} />
                </button>
              </>
            )}

            <div className="relative flex flex-col items-center justify-center" onClick={(e) => e.stopPropagation()}>
               <img src={galleryImages.length > 0 ? galleryImages[galleryIndex].url : fullImageUrl} className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl" alt="Full size" />
               {galleryImages.length > 0 && galleryImages[galleryIndex].label && (
                 <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-black/70 text-white px-4 py-2 rounded-lg backdrop-blur-sm text-sm sm:text-base font-bold whitespace-nowrap shadow-lg border border-white/20">
                   {galleryImages[galleryIndex].label}
                 </div>
               )}
            </div>
          </ShellOverlay>
        )}

        {dialogConfig.isOpen && (
          <ShellOverlay className="fixed inset-0 z-[600] bg-black/40 backdrop-blur-xl flex items-center justify-center p-4 transition-all"><div className="bg-white rounded-[2rem] shadow-2xl min-w-[320px] max-w-sm w-full p-6 text-center space-y-4"><div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-2 ${dialogConfig.type === 'confirm' ? 'bg-rose-100 text-rose-600' : 'bg-blue-100 text-blue-600'}`}><AlertTriangle size={32} /></div><h3 className="text-xl font-black">{dialogConfig.title}</h3><p className="text-slate-500 font-medium">{dialogConfig.message}</p><div className="flex gap-3 w-full mt-4">{dialogConfig.type === 'confirm' ? (<><button onClick={closeDialog} className="flex-1 bg-slate-100 text-slate-600 font-bold py-3.5 rounded-xl hover:bg-slate-200">ยกเลิก</button><button onClick={dialogConfig.onConfirm || undefined} disabled={isSubmitting} className="flex-1 bg-rose-600 text-white font-bold py-3.5 rounded-xl hover:bg-rose-700 disabled:opacity-70 flex items-center justify-center gap-2">{isSubmitting ? <Loader2 size={18} className="animate-spin" /> : 'ยืนยัน'}</button></>) : (<button onClick={closeDialog} className="w-full bg-slate-800 text-white font-bold py-3.5 rounded-xl">รับทราบ</button>)}</div></div></ShellOverlay>
        )}



        {/* 🎄 Festive Seasonal Accents (Auto Dec 1 – Jan 5, ultra-lightweight) */}
        {isChristmasTheme && <ChristmasWorkspaceTopBar />}
        {isChristmasTheme && christmasSnowEnabled && <ChristmasWorkspaceSnowOverlay />}

        {/* 🔔 Global Toast Banner (Success / Error / Festive Login Greeting) */}
        {toastConfig.visible && (
          <div
            role="status"
            aria-live="polite"
            data-testid="global-toast-banner"
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[9990] w-[calc(100%-1.5rem)] max-w-lg animate-in fade-in slide-in-from-top-3 duration-200 pointer-events-auto"
          >
            <div
              className={`relative overflow-hidden rounded-2xl px-4 py-3.5 shadow-2xl border flex items-start gap-3 backdrop-blur-md ${
                toastConfig.type === 'festive'
                  ? 'bg-gradient-to-r from-emerald-900 via-emerald-800 to-rose-800 text-white border-amber-300/60 shadow-emerald-950/30'
                  : toastConfig.type === 'error'
                    ? 'bg-rose-600 text-white border-rose-400/50'
                    : 'bg-slate-900 text-white border-slate-700/80'
              }`}
            >
              <div className="shrink-0 mt-0.5">
                {toastConfig.type === 'festive' ? (
                  <span className="text-lg leading-none" aria-hidden="true">🎄</span>
                ) : toastConfig.type === 'error' ? (
                  <AlertCircle size={18} className="text-rose-100" />
                ) : (
                  <CheckCircle size={18} className="text-emerald-400" />
                )}
              </div>
              <p className="flex-1 min-w-0 text-sm font-bold leading-relaxed whitespace-pre-line break-words">
                {toastConfig.message.replace(/^🎄\s*/, '')}
              </p>
              <button
                type="button"
                onClick={dismissToast}
                aria-label="ปิดการแจ้งเตือน"
                className="p-1 -mr-1 -mt-0.5 rounded-lg text-white/75 hover:text-white hover:bg-white/15 transition-colors shrink-0"
              >
                <X size={16} />
              </button>
              <div
                aria-hidden="true"
                className="absolute bottom-0 inset-x-0 h-[2px] bg-white/15 pointer-events-none"
              >
                <div
                  key={toastConfig.id}
                  className={`bt-toast-progress h-full w-full ${
                    toastConfig.type === 'festive'
                      ? 'bg-amber-300'
                      : toastConfig.type === 'error'
                        ? 'bg-white/85'
                        : 'bg-emerald-400'
                  }`}
                  style={{ animationDuration: `${toastConfig.durationMs}ms` }}
                />
              </div>
            </div>
          </div>
        )}

        {/* 🧭 Left Sidebar (Desktop Only) - ฉบับพับเก็บได้ */}
        {!isMobileLayout && (
          <Sidebar 
            activeView={activeView}
            setView={setView}
            setSelectedProject={setSelectedProject}
            isAdmin={isAdmin}
            isOwner={isOwner}
            isSiteEngineer={isSiteEngineer}
            isProjectPlanner={isProjectPlanner}
            isQC={isQC}
            isForeman={isForeman}
            isSales={isSales}
            isSalesExecutive={isSalesExecutive}
            isProcurement={isProcurement}
            isStore={isStore}
            isMobilePreview={isMobilePreview}
            setIsMobilePreview={setIsMobilePreview}
            isChristmas={isChristmasTheme}
            christmasSnowEnabled={christmasSnowEnabled}
            onToggleChristmasSnow={toggleChristmasSnow}
          />
        )}

        <div className="flex-1 flex flex-col h-full bg-slate-50 relative overflow-hidden">

          {/* 📱 Top Header (Mobile & Preview Only) */}
          {isMobileLayout && (
            <header className="bg-slate-900 text-white p-3 sm:p-4 shrink-0 shadow-md z-[100] relative">
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-2">
                  {view === 'project-detail' || view === 'house-detail' || view === 'task-progress' || view === 'defect-progress' ? (
                     <button onClick={() => {
                        if (view === 'project-detail') { setView('dashboard'); setSelectedProject(null); }
                        else if (view === 'house-detail') {
                          if (houseReturnView) {
                            if (houseReturnView === 'transfer-tracking-matrix') setSelectedProject(null);
                            setView(houseReturnView);
                            setHouseReturnView('');
                          }
                          else setView('project-detail');
                        }
                        else if (view === 'task-progress') setView(taskReturnView);
                        else if (view === 'defect-progress') setView(defectReturnView || 'house-detail');
                     }} className="text-white flex items-center gap-1.5 font-bold text-xs sm:text-sm bg-slate-800 hover:bg-slate-700 px-3 py-1.5 rounded-full transition-colors cursor-pointer">
                        <ArrowLeft size={16} /> BACK
                     </button>
                  ) : (
                    <div className="flex items-center gap-2 cursor-pointer" onClick={() => { setView('dashboard'); setSelectedProject(null); }}>
                      <div className="relative bg-blue-600 p-1.5 rounded-lg">
                        {isChristmasTheme && <ChristmasSantaHat className="w-6 h-5 -top-2.5 -right-2 rotate-[14deg]" />}
                        <LayoutDashboard size={18} />
                      </div>
                      <h1 className="font-black text-base sm:text-lg tracking-tighter uppercase italic">BuildTrack</h1>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 sm:gap-3">
                  {isChristmasTheme && (
                    <button
                      type="button"
                      onClick={toggleChristmasSnow}
                      aria-pressed={christmasSnowEnabled}
                      aria-label={christmasSnowEnabled ? 'ปิดหิมะคริสต์มาส' : 'เปิดหิมะคริสต์มาส'}
                      title={christmasSnowEnabled ? 'ปิดหิมะคริสต์มาส' : 'เปิดหิมะคริสต์มาส'}
                      className={`p-2 rounded-full transition-colors ${
                        christmasSnowEnabled
                          ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/50'
                          : 'bg-slate-800 text-slate-300 hover:text-sky-200'
                      }`}
                    >
                      <Snowflake size={18} />
                    </button>
                  )}
                  <div className="relative">
                    <button onClick={() => setShowNotifs(!showNotifs)} className="relative p-2 bg-slate-800 text-slate-300 rounded-full hover:text-white"><Bell size={18} />{unreadNotifs.length > 0 && <span className="absolute top-0 right-0 w-2.5 h-2.5 sm:w-3 sm:h-3 bg-rose-500 rounded-full border border-slate-900"></span>}</button>
                    {showNotifs && (
                      <div className="absolute top-12 right-0 w-[280px] sm:w-[300px] bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 overflow-hidden text-slate-800 animate-in slide-in-from-top-2">
                        <div className="p-3 bg-slate-50 border-b border-slate-200 flex justify-between items-center"><h3 className="font-black italic text-sm sm:text-base">Notifications</h3><span className="text-[9px] sm:text-[10px] font-bold text-slate-500">{unreadNotifs.length} Unread</span></div>
                        <div className="max-h-[50vh] overflow-y-auto custom-scrollbar">
                          {notifications.length === 0 ? (<div className="p-6 text-center text-slate-400 text-xs sm:text-sm font-bold">ไม่มีการแจ้งเตือน</div>) : (
                            notifications.map(n => (
                              <div key={n.id} onClick={() => handleNotifClick(n)} className={`p-3 border-b border-slate-100 cursor-pointer ${n.is_read ? 'opacity-60 bg-white' : 'bg-rose-50'}`}>
                                <div className="flex justify-between items-start mb-1 gap-2"><span className="text-[8px] sm:text-[9px] font-black uppercase text-rose-500 bg-rose-100 px-1.5 py-0.5 rounded">{n.plot_id}</span><span className="text-[8px] sm:text-[9px] text-slate-400 font-bold whitespace-nowrap">{new Date(n.created_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}</span></div>
                                <p className="text-[10px] sm:text-xs font-bold text-slate-700 leading-snug mt-1">{n.message}</p>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  {isAdmin && <button onClick={() => setIsMobilePreview(false)} className="p-2 bg-slate-800 text-slate-300 rounded-full hover:text-white"><Monitor size={18} /></button>}
                </div>
              </div>
            </header>
          )}

          {/* 🎄 Mobile New Year Greeting Bar (Full text wrap, tap to re-roll, dismissible) */}
          {isMobileLayout && isChristmasTheme && !mobileGreetingDismissed && (
            <ChristmasMobileGreetingBar
              greeting={headerNewYearGreeting}
              onNextGreeting={() => setHeaderNewYearGreeting((prev) => pickRandomNewYearGreeting(prev))}
              onDismiss={() => setMobileGreetingDismissed(true)}
            />
          )}

          {/* 💻 Top Header (Desktop) */}
          {!isMobileLayout && (
            <header className="bg-white border-b border-slate-200 p-3 sm:p-4 shrink-0 shadow-sm z-[100] flex justify-between items-center gap-4 relative">

              {/* 👈 BACK BUTTON AREA (Left Side) */}
              <div className="flex items-center shrink-0">
                 {view === 'project-detail' && (
                    <button onClick={() => { setView('dashboard'); setSelectedProject(null); }} className="text-sm font-bold text-slate-500 hover:text-blue-600 flex items-center gap-1.5 hover:-translate-x-1 transition-transform">
                       <ArrowLeft size={16}/> BACK TO PROJECTS
                    </button>
                 )}
                 {view === 'house-detail' && (
                    <button onClick={() => {
                      if (houseReturnView) {
                        if (houseReturnView === 'transfer-tracking-matrix') setSelectedProject(null);
                        setView(houseReturnView);
                        setHouseReturnView('');
                      }
                      else setView('project-detail');
                    }} className="text-sm font-bold text-slate-500 hover:text-blue-600 flex items-center gap-1.5 hover:-translate-x-1 transition-transform cursor-pointer">
                       <ArrowLeft size={16}/> BACK TO {houseReturnView === 'daily-activities' ? 'DAILY ACTIVITIES' : houseReturnView === 'sales-dashboard-excel' ? 'SALES DASHBOARD' : houseReturnView === 'transfer-tracking-matrix' ? 'ตารางติดตามบ้านรอโอน' : houseReturnView === 'global-feed' ? 'LIVE FEED' : selectedProject?.name || 'PROJECT'}
                    </button>
                 )}
                 {view === 'task-progress' && (
                    <button onClick={() => setView(taskReturnView)} className="text-sm font-bold text-slate-500 hover:text-blue-600 flex items-center gap-1.5 hover:-translate-x-1 transition-transform">
                       <ArrowLeft size={16}/> BACK TO {taskReturnView === 'foreman-workspace' ? 'FOREMAN WORKSPACE' : taskReturnView === 'reports' ? 'REPORTS' : taskReturnView === 'daily-activities' ? 'DAILY ACTIVITIES' : taskReturnView === 'global-feed' ? 'LIVE FEED' : taskReturnView === 'dashboard' ? 'DASHBOARD' : 'PLOT'}
                    </button>
                 )}
                 {view === 'defect-progress' && (
                    <button onClick={() => setView(defectReturnView || 'house-detail')} className="text-sm font-bold text-slate-500 hover:text-blue-600 flex items-center gap-1.5 hover:-translate-x-1 transition-transform">
                       <ArrowLeft size={16}/> BACK TO {defectReturnView === 'foreman-workspace' ? 'FOREMAN WORKSPACE' : defectReturnView === 'reports' ? 'REPORTS' : defectReturnView === 'daily-activities' ? 'DAILY ACTIVITIES' : defectReturnView === 'global-feed' ? 'LIVE FEED' : defectReturnView === 'dashboard' ? 'DASHBOARD' : 'PLOT'}
                    </button>
                 )}
              </div>

              {/* 🎄 Center New Year Greeting Pill (Full text, no truncation) */}
              {isChristmasTheme && (
                <div className="flex-1 min-w-0 flex justify-center px-2">
                  <ChristmasHeaderGreetingPill
                    greeting={headerNewYearGreeting}
                    onNextGreeting={() => setHeaderNewYearGreeting((prev) => pickRandomNewYearGreeting(prev))}
                  />
                </div>
              )}

              {/* 🔔 Notifications & Right Menu */}
              <div className="flex items-center gap-4 relative shrink-0">
                <div className="relative">
                  <button onClick={() => setShowNotifs(!showNotifs)} className="relative p-2.5 bg-slate-100 text-slate-500 rounded-full hover:text-blue-600 hover:bg-blue-50 transition-colors"><Bell size={20} />{unreadNotifs.length > 0 && <span className="absolute top-0 right-0 w-3.5 h-3.5 bg-rose-500 rounded-full border-2 border-white"></span>}</button>
                  {showNotifs && (
                    <div className="absolute top-14 right-0 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 overflow-hidden text-slate-800 animate-in slide-in-from-top-2">
                      <div className="p-4 bg-slate-50 border-b border-slate-200 flex justify-between items-center"><h3 className="font-black italic text-lg">Notifications</h3><span className="text-xs font-bold text-slate-500">{unreadNotifs.length} Unread</span></div>
                      <div className="max-h-[60vh] overflow-y-auto custom-scrollbar">
                        {notifications.length === 0 ? (<div className="p-8 text-center text-slate-400 text-sm font-bold flex flex-col items-center gap-2"><Bell size={32} className="opacity-20" /> ไม่มีการแจ้งเตือน</div>) : (
                          notifications.map(n => (
                            <div key={n.id} onClick={() => handleNotifClick(n)} className={`p-4 border-b border-slate-100 cursor-pointer hover:bg-slate-50 transition-colors ${n.is_read ? 'opacity-60 bg-white' : 'bg-rose-50/40'}`}>
                              <div className="flex justify-between items-start mb-1 gap-2"><span className="text-[10px] font-black uppercase text-rose-500 tracking-widest bg-rose-100 px-2 py-0.5 rounded shrink-0">{n.plot_id}</span><span className="text-[10px] text-slate-400 font-bold whitespace-nowrap">{new Date(n.created_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })} • {new Date(n.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}</span></div>
                              <p className="text-sm font-bold text-slate-700 leading-snug mt-2">{n.message}</p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
                {/* 🌤️ Weather Widget 2.0 (เวอร์ชันเพิ่มคำบอกสภาพอากาศปัจจุบัน) */}
                <div className="relative z-50">
                  <button
                  onClick={() => setShowWeatherWidget(!showWeatherWidget)}
                  className="hidden sm:flex items-center gap-2 bg-sky-50 hover:bg-sky-100 text-sky-700 px-3 py-1.5 rounded-xl border border-sky-200 shadow-sm ml-2 transition-all cursor-pointer"
                >
                  {weatherInfo ? (
                    <>
                      {/* ไอคอนสภาพอากาศตัวใหญ่ */}
                      <span className="text-2xl drop-shadow-sm">{weatherInfo.currentDetails.icon}</span>

                      {/* 🌟 ปรับตรงนี้: จัดข้อความให้โชว์ทั้ง สถานที่ และ สภาพอากาศปัจจุบันคู่กับอุณหภูมิ */}
                      <div className="flex flex-col justify-center text-left">
                        {/* บรรทัดบน: โชว์หมุดพิกัดสถานที่ */}
                        <span className="text-[9px] font-black leading-none text-sky-600 truncate max-w-[140px] sm:max-w-[180px]" title={weatherInfo.location}>📍 {weatherInfo.location}</span>
                        {/* บรรทัดล่าง: โชว์คำบอกสภาพอากาศปัจจุบัน + อุณหภูมิ */}
                        <span className="text-xs font-black leading-tight mt-0.5 whitespace-nowrap">
                          {weatherInfo.currentDetails.text} {weatherInfo.currentTemp}°C
                        </span>
                      </div>
                    </>
                  ) : (
                    <span className="text-[10px] font-bold text-sky-500 flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> กำลังโหลด...</span>
                  )}
                </button>

                {/* 🔽 Dropdown แสดงรายละเอียดพยากรณ์ (ปล่อยไว้เหมือนเดิมได้เลยครับ) */}
                {showWeatherWidget && weatherInfo && (
                  <div className="absolute right-0 top-full mt-3 w-[280px] bg-white rounded-2xl shadow-[0_10px_40px_-10px_rgba(0,0,0,0.2)] border border-slate-100 p-4 animate-in fade-in slide-in-from-top-2">
                    <div className="flex justify-between items-start mb-3">
                      <div>
                        <h4 className="text-sm font-black text-slate-800 flex items-center gap-1"><MapIcon size={14} className="text-rose-500" /> {weatherInfo.location}</h4>
                        <p className="text-[10px] text-slate-500 font-bold">{new Date().toLocaleDateString('th-TH', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                      </div>
                      <button onClick={() => setShowWeatherWidget(false)} className="text-slate-400 hover:text-slate-700"><X size={16} /></button>
                    </div>

                    <div className="flex items-center gap-3 bg-blue-50/50 p-3 rounded-xl mb-3 border border-blue-50">
                      <span className="text-4xl">{weatherInfo.currentDetails.icon}</span>
                      <div>
                        <div className="text-2xl font-black text-blue-700 leading-none">{weatherInfo.currentTemp}°C</div>
                        <div className="text-xs font-bold text-blue-600/80 mt-1">{weatherInfo.currentDetails.text}</div>
                      </div>
                    </div>

                    {weatherInfo.alert && (
                      <div className={`p-2.5 rounded-lg mb-4 text-[10px] font-bold border ${weatherInfo.alert.type === 'rain' ? 'bg-blue-100 text-blue-800 border-blue-200' : weatherInfo.alert.type === 'uv-high' ? 'bg-rose-100 text-rose-800 border-rose-200' : 'bg-orange-100 text-orange-800 border-orange-200'}`}>
                        {weatherInfo.alert.msg}
                      </div>
                    )}

                    <div className="border-t border-slate-100 pt-3">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">พยากรณ์ 4 ชม. ข้างหน้า</p>
                      <div className="flex justify-between gap-1">
                        {(weatherInfo.hourly && weatherInfo.hourly.length > 0 ? weatherInfo.hourly : generateFallbackHourlyForecast().hourly).map((h: any, i: number) => (
                          <div key={i} className="flex flex-col items-center justify-center bg-slate-50 rounded-lg p-2 flex-1 border border-slate-100">
                            <span className="text-[10px] font-bold text-slate-500">{h.time}</span>
                            <span className="text-lg my-1">{h.details?.icon || '🌤️'}</span>
                            <span className="text-[11px] font-black text-slate-700">{h.temp}°</span>
                            {h.rainProb > 20 && <span className="text-[8px] font-bold text-blue-500 mt-0.5">{h.rainProb}%</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
              {/* 👤 User Profile */}
              <div className="flex items-center gap-3 border-l border-slate-200 pl-4">
                <div className="text-right hidden sm:block">
                  <p className="text-sm font-bold text-slate-700 leading-none mb-1">{loggedInUser.username}</p>
                  <p className={`text-[10px] font-black uppercase tracking-widest leading-none ${isAdmin ? 'text-rose-500' : isQC ? 'text-purple-500' : isSiteEngineer ? 'text-blue-500' : isProjectPlanner ? 'text-pink-500' : isProcurement ? 'text-emerald-500' : 'text-orange-500'}`}>{currentUserRole}</p>
                </div>

                <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-blue-600 to-purple-600 flex items-center justify-center text-white font-black shadow-md">{loggedInUser.username.charAt(0)}</div>
                <button onClick={handleLogout} className="ml-1 p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors" title="ออกจากระบบ"><LogOut size={18} /></button>
              </div>
              </div>
            </header>
          )}

          {/* 🌟 Scrollable Content Area 🌟 */}
          <main 
            ref={mainScrollRef}
            onScroll={handleMainScroll}
            className={`flex-1 overflow-y-auto custom-scrollbar ${isMobileLayout ? 'p-3 pb-24' : 'p-6 sm:p-8 pb-12'} scroll-smooth relative`}
          >
            <div className="w-full">
              {/* 🌟🌟 MAIN VIEW SWITCHER 🌟🌟 */}
              {loadingView ? (
                <div className="flex-1 p-6 sm:p-8 space-y-6 w-full bg-slate-50 min-h-[80vh] relative overflow-hidden flex flex-col">
                   {loadingView === 'master-gantt' ? (
                      <div className="space-y-6 animate-pulse opacity-60 flex-1 flex flex-col">
                         {/* Header: Title and Dropdowns */}
                         <div className="flex justify-between items-start mb-2">
                            <div className="space-y-3">
                               <div className="h-10 w-72 bg-slate-200 rounded-xl"></div>
                               <div className="h-4 w-96 bg-slate-100 rounded-lg"></div>
                            </div>
                            <div className="flex gap-3">
                               <div className="h-10 w-32 bg-slate-200 rounded-xl border border-slate-200"></div>
                               <div className="h-10 w-28 bg-slate-200 rounded-xl border border-slate-200"></div>
                            </div>
                         </div>
                         {/* Gantt Body: Sidebar + Grid */}
                         <div className="flex flex-1 border border-slate-200 rounded-2xl overflow-hidden bg-white">
                            {/* Left Column (Plots) */}
                            <div className="w-[200px] sm:w-[250px] border-r border-slate-200 flex flex-col">
                               <div className="h-14 bg-slate-50 border-b border-slate-200 flex items-center px-4">
                                  <div className="h-5 w-24 bg-slate-200 rounded-lg"></div>
                               </div>
                               {[1,2,3,4,5,6].map(i => (
                                 <div key={i} className="h-24 border-b border-slate-50 p-4 flex flex-col justify-center">
                                    <div className="h-6 w-10 bg-slate-200 rounded-lg mb-2"></div>
                                    <div className="h-3 w-16 bg-slate-100 rounded-md"></div>
                                 </div>
                               ))}
                            </div>
                            {/* Right Column (Timeline Grid) */}
                            <div className="flex-1 flex flex-col relative overflow-hidden">
                               <div className="h-14 bg-slate-50 border-b border-slate-200 flex items-end">
                                 {/* Vertical grid line simulators */}
                                 {Array.from({length: 15}).map((_, i) => (
                                    <div key={i} className="flex-1 border-r border-slate-200/50 h-full flex flex-col items-center justify-center pt-2">
                                       <div className="h-2 w-5 bg-slate-200 rounded-sm mb-1.5"></div>
                                       <div className="h-3 w-4 bg-slate-300 rounded-sm"></div>
                                    </div>
                                 ))}
                               </div>
                               {[1,2,3,4,5,6].map((row, i) => (
                                 <div key={row} className="h-24 border-b border-slate-50 relative flex items-center">
                                    {/* Grid background lines */}
                                    <div className="absolute inset-0 flex">
                                       {Array.from({length: 15}).map((_, j) => (
                                          <div key={j} className="flex-1 border-r border-slate-100 h-full"></div>
                                       ))}
                                    </div>
                                    {/* Simulated Gantt Bars */}
                                    <div className={`absolute h-8 bg-blue-100 rounded-full z-10 flex items-center px-3 shadow-sm`} style={{ left: `${5 + (i%4)*15}%`, width: `${15 + (i%3)*15}%` }}>
                                       <div className="h-2 w-1/2 bg-blue-200 rounded-full"></div>
                                    </div>
                                    {i % 2 === 0 && (
                                       <div className={`absolute h-8 bg-purple-100 rounded-full z-10 flex items-center px-3 shadow-sm`} style={{ left: `${40 + (i%3)*10}%`, width: `${20 + (i%2)*15}%` }}>
                                          <div className="h-2 w-1/3 bg-purple-200 rounded-full"></div>
                                       </div>
                                    )}
                                 </div>
                               ))}
                            </div>
                         </div>
                      </div>
                   ) : loadingView === 'defects' ? (
                      <div className="space-y-6 animate-pulse opacity-60 flex-1 flex flex-col">
                         <div className="flex justify-between items-center mb-2">
                            <div className="h-10 w-64 bg-slate-200 rounded-xl"></div>
                            <div className="flex gap-3"><div className="h-10 w-24 bg-slate-200 rounded-xl"></div><div className="h-10 w-24 bg-slate-200 rounded-xl"></div></div>
                         </div>
                         <div className="w-full flex-1 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                            <div className="h-14 bg-slate-50 border-b border-slate-200 flex items-center px-6 gap-6">
                               <div className="h-4 w-1/6 bg-slate-200 rounded-md"></div>
                               <div className="h-4 w-1/6 bg-slate-200 rounded-md"></div>
                               <div className="h-4 w-2/6 bg-slate-200 rounded-md"></div>
                               <div className="h-4 w-1/6 bg-slate-200 rounded-md"></div>
                            </div>
                            {[1, 2, 3, 4, 5, 6].map(i => (
                               <div key={i} className="h-20 w-full border-b border-slate-50 p-6 flex items-center gap-6">
                                  <div className="h-6 w-1/6 bg-slate-100 rounded-lg"></div>
                                  <div className="h-6 w-1/6 bg-slate-100 rounded-lg"></div>
                                  <div className="h-8 w-2/6 bg-slate-50 rounded-xl border border-slate-100"></div>
                                  <div className="h-8 w-1/6 bg-slate-100 rounded-lg"></div>
                                  <div className="h-10 w-24 bg-slate-200 rounded-xl ml-auto"></div>
                               </div>
                            ))}
                         </div>
                      </div>
                   ) : (
                      <div className="space-y-6 animate-pulse opacity-60 flex-1 flex flex-col">
                         <div className="flex justify-between items-center mb-2">
                            <div className="h-10 w-64 bg-slate-200 rounded-xl"></div>
                            <div className="h-10 w-48 bg-slate-200 rounded-xl hidden sm:block"></div>
                         </div>
                         <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                            {[1,2,3,4].map(i => (
                               <div key={i} className="h-32 bg-white rounded-3xl border border-slate-200 shadow-sm p-6 flex flex-col justify-between">
                                  <div className="flex justify-between items-start">
                                     <div className="h-12 w-12 bg-slate-100 rounded-xl"></div>
                                     <div className="h-6 w-16 bg-slate-100 rounded-full"></div>
                                  </div>
                                  <div className="space-y-2 mt-4">
                                     <div className="h-6 w-24 bg-slate-200 rounded-lg"></div>
                                  </div>
                               </div>
                            ))}
                         </div>
                         <div className="flex-1 w-full bg-white rounded-3xl mt-2 border border-slate-200 shadow-sm p-8 flex flex-col">
                            <div className="h-8 w-64 bg-slate-200 rounded-xl mb-8"></div>
                            <div className="flex-1 flex items-end gap-6 px-4">
                               {[1,2,3,4,5,6,7,8,9,10].map(i => (
                                  <div key={i} className="flex-1 bg-slate-100 rounded-t-xl" style={{ height: `${20 + (i%5)*15}%` }}></div>
                               ))}
                            </div>
                         </div>
                      </div>
                   )}
                </div>
              ) : (
                <>
              {/* 📜 🌟 View: Global Timeline Feed (ฟีดรวมทุกรายงานเพื่อผู้บริหาร) 🌟 */}
              {view === 'global-feed' && (
                <div className="animate-in fade-in zoom-in-95 duration-500 max-w-4xl mx-auto">
                  <div className="mb-6 sm:mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                      <h2 className="font-black text-2xl sm:text-4xl text-slate-800 italic uppercase tracking-tighter flex items-center gap-2">
                        <Activity className="text-blue-600 animate-pulse" size={28} /> Site Activity Live Feed
                      </h2>
                      <p className="text-slate-500 text-[10px] sm:text-sm font-bold uppercase tracking-widest mt-1">ไทม์ไลน์รวมการรายงานแบบ Real-time ทั้งงานก่อสร้างและงานตรวจรับมอบบ้าน</p>
                    </div>

                    {/* 🎛️ ปุ่มฟิลเตอร์แยกหมวดงาน */}
                    <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl w-fit shrink-0">
                      <button
                        onClick={() => setFeedCategoryFilter('all')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all ${feedCategoryFilter === 'all' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                      >
                        ทั้งหมด ({liveFeedItems.length})
                      </button>
                      <button
                        onClick={() => setFeedCategoryFilter('construction')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all ${feedCategoryFilter === 'construction' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                      >
                        🏗️ งานก่อสร้าง ({liveFeedItems.filter(i => !i.is_handover).length})
                      </button>
                      <button
                        onClick={() => setFeedCategoryFilter('handover')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all ${feedCategoryFilter === 'handover' ? 'bg-purple-600 text-white shadow-sm' : 'text-purple-600 hover:text-purple-800'}`}
                      >
                        🛡️ ตรวจรับมอบบ้าน ({liveFeedItems.filter(i => i.is_handover).length})
                      </button>
                    </div>
                  </div>

                  <div className="space-y-4 sm:space-y-6 pb-12">
                    {(!filteredLiveFeedItems || filteredLiveFeedItems.length === 0) ? (
                      <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-12 text-center text-slate-400 font-bold italic">
                        {feedCategoryFilter === 'handover' ? 'ยังไม่มีประวัติกิจกรรมงานตรวจรับมอบบ้าน' : 'ยังไม่มีประวัติการรายงานงานในระบบย่อยนี้'}
                      </div>
                    ) : (
                      <>
                        {filteredLiveFeedItems.slice(0, visibleFeedCount).map((update: any) => {
                          const isHandover = Boolean(update.is_handover);
                          const taskName = update.task_name || (update.task_template_id ? taskTemplates.find(t => t.id === update.task_template_id)?.task_name : update.action);

                          // 🌟 ดึงข้อมูลชื่อโครงการของแปลงนี้ขึ้นมา
                          const currentPlotInfo = plots.find(p => 
                            String(p.id).trim().toLowerCase() === String(update.plot_id).trim().toLowerCase() ||
                            (p.plot_name && String(p.plot_name).trim().toLowerCase() === String(update.plot_id).trim().toLowerCase())
                          );
                          const projectNameText = currentPlotInfo?.project_name || (
                            String(update.plot_id).includes('-') 
                              ? String(update.plot_id).split('-')[0] 
                              : (projects.find((pr: any) => (pr.layout_data || []).some((l: any) => String(l.id) === String(update.plot_id)))?.name || 'ไม่ระบุโครงการ')
                          );

                          // 🔍 ตรวจสอบว่าเป็นรายงาน/การตรวจของ QC หรือไม่
                          const isQC = update.role === 'QC' || (typeof update.action === 'string' && update.action.includes('QC'));
                          const isQCPassed = !isHandover && isQC && (
                            (typeof update.action === 'string' && (update.action.includes('อนุมัติ') || update.action.includes('ผ่าน'))) ||
                            update.progress === 100
                          );
                          const isQCRejected = !isHandover && isQC && (
                            (typeof update.action === 'string' && (update.action.includes('ไม่อนุมัติ') || update.action.includes('ไม่ผ่าน') || update.action.includes('แจ้งแก้ไข'))) ||
                            update.progress === 95
                          );
                          const roadblockDisplay = !isQCPassed && !isQCRejected
                            ? parseRoadblockDisplay(update.text_content, update.action)
                            : null;
                          const displayText = stripInternalRefMarkers(update.text_content);

                          return (
                            <div 
                              key={update.id} 
                              className={`bg-white rounded-2xl sm:rounded-[2rem] border overflow-hidden animate-in slide-in-from-bottom-4 transition-all duration-300 ${
                                isHandover
                                  ? 'border-purple-300 sm:border-purple-400 shadow-lg shadow-purple-500/10 ring-2 ring-purple-500/25 hover:shadow-xl hover:shadow-purple-500/15'
                                  : isQCPassed 
                                    ? 'border-emerald-300 sm:border-emerald-400 shadow-lg shadow-emerald-500/10 ring-2 ring-emerald-500/20' 
                                    : isQCRejected 
                                      ? 'border-rose-300 sm:border-rose-400 shadow-lg shadow-rose-500/10 ring-2 ring-rose-500/20' 
                                      : roadblockDisplay
                                        ? 'border-amber-200/90 shadow-sm hover:shadow-md'
                                        : 'border-slate-200 shadow-sm hover:shadow-md'
                              }`}
                            >

                              {/* ส่วนหัวโพสต์: ป้ายชื่อโครงการ + ล็อกพิกัดแปลง + ชื่องวดงาน */}
                              <div className={`px-4 sm:px-6 py-3 flex flex-wrap justify-between items-center gap-2 transition-colors ${
                                isHandover
                                  ? 'bg-gradient-to-r from-purple-950 via-slate-900 to-slate-900 border-b border-purple-700/50'
                                  : isQCPassed 
                                    ? 'bg-gradient-to-r from-emerald-900 via-slate-900 to-slate-900 border-b border-emerald-700/50' 
                                    : isQCRejected 
                                      ? 'bg-gradient-to-r from-rose-950 via-slate-900 to-slate-900 border-b border-rose-700/50' 
                                      : 'bg-slate-800'
                              }`}>
                                <div className="flex items-center gap-2 flex-wrap min-w-0">

                                  {/* 🏢 ป้ายชื่อโครงการ */}
                                  <span className="bg-blue-600 text-white font-black text-[10px] sm:text-xs px-2.5 py-1 rounded-xl shadow-sm shrink-0 flex items-center gap-1">
                                    🏢 {projectNameText}
                                  </span>

                                  <span className="bg-amber-400 text-slate-900 font-black text-[10px] sm:text-xs px-2.5 py-1 rounded-xl shadow-sm shrink-0">
                                    📍 แปลง {update.plot_id}
                                  </span>

                                  {/* 🛡️ ป้ายระบุงานตรวจรับมอบบ้าน (Handover) */}
                                  {isHandover ? (
                                    <span className="bg-purple-600 text-white font-black text-[10px] sm:text-xs px-2.5 py-1 rounded-xl shadow-sm shrink-0 flex items-center gap-1 animate-in zoom-in-95">
                                      <ShieldAlert size={12} className="text-purple-200" /> ตรวจรับมอบบ้าน {update.handover_round ? `(รอบ ${update.handover_round})` : ''}
                                    </span>
                                  ) : null}

                                  <h4 className="font-black text-white text-xs sm:text-sm truncate max-w-[200px] sm:max-w-none" title={taskName}>
                                    {isHandover ? `🔧 ${taskName}` : `🛠️ ${taskName}`}
                                  </h4>
                                </div>

                                {/* ป้ายแสดงสถานะด้านขวาบนหัวการ์ด */}
                                <div className="flex items-center gap-1.5 ml-auto">
                                  {isHandover ? (
                                    !update.is_handover_completed && roadblockDisplay ? (
                                      <span className="bg-amber-500/95 text-white font-black text-[10px] sm:text-xs px-2.5 py-1 rounded-xl shadow-sm flex items-center gap-1">
                                        <span>{roadblockDisplay.icon}</span> แจ้งติดปัญหา
                                      </span>
                                    ) : update.is_handover_completed || update.progress === 100 ? (
                                      <span className="bg-gradient-to-r from-purple-500 to-emerald-500 text-white font-black text-[10px] sm:text-xs px-3 py-1 rounded-xl shadow-sm flex items-center gap-1.5 uppercase tracking-wider animate-in zoom-in-95">
                                        <Award size={13} className="stroke-[2.5]" /> ตรวจรับผ่าน 100%
                                      </span>
                                    ) : (
                                      <span className="bg-purple-600/90 text-white font-black text-[10px] sm:text-xs px-2.5 py-1 rounded-xl shadow-sm flex items-center gap-1">
                                        <Wrench size={12} /> ความคืบหน้า {update.progress}%
                                      </span>
                                    )
                                  ) : isQCPassed ? (
                                    <span className="bg-emerald-500 text-white font-black text-[10px] sm:text-xs px-3 py-1 rounded-xl shadow-sm flex items-center gap-1.5 uppercase tracking-wider animate-in zoom-in-95">
                                      <CheckCircle size={13} className="stroke-[2.5]" /> QC ผ่าน {update.progress}%
                                    </span>
                                  ) : isQCRejected ? (
                                    <span className="bg-rose-500 text-white font-black text-[10px] sm:text-xs px-3 py-1 rounded-xl shadow-sm flex items-center gap-1.5 uppercase tracking-wider animate-in zoom-in-95">
                                      <XCircle size={13} className="stroke-[2.5]" /> QC ไม่ผ่าน ({update.progress}%)
                                    </span>
                                  ) : (
                                    <span className="bg-white/20 text-white font-black text-[10px] px-2.5 py-1 rounded-lg uppercase tracking-wider">
                                      {update.progress}%
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* ส่วนเนื้อหาภายในกล่องแชท */}
                              <div className="p-4 sm:p-6 space-y-4">
                                {/* ข้อมูลผู้รายงาน และ สภาพอากาศ */}
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                                  <div className="flex items-center gap-2.5">
                                    {/* Avatar ผู้รายงาน */}
                                    <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-white font-black text-sm shadow-md shrink-0 transition-transform ${
                                      isHandover
                                        ? 'bg-gradient-to-tr from-purple-600 to-indigo-600 ring-2 ring-purple-400/40'
                                        : isQCPassed
                                          ? 'bg-gradient-to-tr from-emerald-600 to-teal-500 ring-2 ring-emerald-400/40'
                                          : isQCRejected
                                            ? 'bg-gradient-to-tr from-rose-600 to-red-500 ring-2 ring-rose-400/40'
                                            : update.role === 'QC'
                                              ? 'bg-gradient-to-tr from-purple-600 to-indigo-600'
                                              : update.role === 'Site Engineer'
                                                ? 'bg-gradient-to-tr from-blue-600 to-cyan-600'
                                                : 'bg-gradient-to-tr from-blue-600 to-purple-600'
                                    }`}>
                                      {update.user_name ? update.user_name.charAt(0).toUpperCase() : (isHandover ? 'H' : 'U')}
                                    </div>

                                    <div>
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-black text-slate-800 text-sm">
                                          {update.user_name}
                                        </span>

                                        {/* ป้าย Role */}
                                        <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-md ${
                                          isHandover
                                            ? 'bg-purple-100 text-purple-800 border border-purple-200'
                                            : isQCPassed
                                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                              : isQCRejected
                                                ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                                : update.role === 'QC'
                                                  ? 'bg-purple-100 text-purple-600'
                                                  : update.role === 'Site Engineer'
                                                    ? 'bg-blue-100 text-blue-600'
                                                    : 'bg-orange-100 text-orange-600'
                                        }`}>
                                          {update.role}
                                        </span>

                                        {/* 👷 ป้ายช่างผู้รับผิดชอบ Defect */}
                                        {isHandover && update.contractor_name && (
                                          <span className="bg-purple-50 text-purple-700 border border-purple-200 text-[9px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1">
                                            <HardHat size={11} className="text-purple-500" /> ช่าง: {update.contractor_name}
                                          </span>
                                        )}

                                        {/* 🌟 ป้ายสรุปผลการตรวจของ QC ชัดเจน (เขียว = ผ่าน / แดง = ไม่ผ่าน) */}
                                        {!isHandover && isQCPassed && (
                                          <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black px-2 py-0.5 rounded-lg flex items-center gap-1 shadow-xs">
                                            <CheckCircle size={11} className="stroke-[2.5]" /> ตรวจผ่าน
                                          </span>
                                        )}
                                        {!isHandover && isQCRejected && (
                                          <span className="bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-black px-2 py-0.5 rounded-lg flex items-center gap-1 shadow-xs">
                                            <XCircle size={11} className="stroke-[2.5]" /> ไม่ผ่าน (แจ้งแก้ไข)
                                          </span>
                                        )}
                                      </div>

                                      <p className="text-[10px] text-slate-400 font-bold mt-0.5">
                                        {new Date(update.created_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })} • {new Date(update.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.
                                      </p>
                                    </div>
                                  </div>

                                  {/* ป้ายสภาพอากาศ ณ เวลารายงาน */}
                                  {update.weather_info && (
                                    <div className="text-[10px] sm:text-xs text-sky-700 font-black bg-sky-50 border border-sky-100 px-2.5 py-1 rounded-xl flex items-center gap-1.5 w-fit" title="สภาพอากาศขณะรายงาน">
                                      <span>{update.weather_info}</span>
                                    </div>
                                  )}
                                </div>

                                {/* ข้อความบรรยายเนื้อหางาน */}
                                {roadblockDisplay ? (
                                  <RoadblockReasonCallout roadblock={roadblockDisplay} />
                                ) : (
                                  <p className={`text-xs sm:text-sm font-medium leading-relaxed p-3.5 rounded-xl border ${
                                    isHandover
                                      ? 'bg-purple-50/40 border-purple-100 text-slate-800'
                                      : isQCPassed
                                        ? 'bg-emerald-50/50 border-emerald-100 text-slate-800'
                                        : isQCRejected
                                          ? 'bg-rose-50/50 border-rose-100 text-slate-800'
                                          : 'bg-slate-50 border-slate-100/50 text-slate-700'
                                  }`}>
                                    {displayText}
                                  </p>
                                )}

                                {/* 📋 การ์ดแบบฟอร์มตรวจ QC (แสดงรายละเอียดตามที่ QC บันทึกจริงใน Live Feed) */}
                                {update.qc_inspection && (
                                  <QCInspectionInlineCard
                                    inspection={update.qc_inspection}
                                    onOpenFullReport={(insp) => setLiveFeedReportInspection(insp)}
                                    onPreviewPhoto={(url) => setFullImageUrl(url)}
                                  />
                                )}

                                {/* รูปภาพผลงาน (ถ้ามีรูปภาพ จะรองรับการกดคลิกซูมดูรูปใหญ่ได้ทันที) */}
                                {update.image_url && (
                                  <div className={`grid gap-2 sm:gap-3 ${update.image_url.split(',').filter((u: string) => u.trim() !== '').length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                                    {update.image_url.split(',').filter((u: string) => u.trim() !== '').map((url: any, i: any) => (
                                      <img
                                        key={i}
                                        src={url.trim()}
                                        onClick={() => setFullImageUrl(url.trim())}
                                        className={`w-full aspect-[4/3] sm:aspect-video object-cover rounded-xl border shadow-sm cursor-zoom-in hover:opacity-95 transition-opacity ${
                                          isHandover
                                            ? 'border-purple-200'
                                            : isQCPassed
                                              ? 'border-emerald-200'
                                              : isQCRejected
                                                ? 'border-rose-200'
                                                : 'border-slate-200'
                                        }`}
                                        alt="Live Feed Report Image"
                                      />
                                    ))}
                                  </div>
                                )}

                                 {/* ปุ่มกดดูรายละเอียดแปลง และ เข้าห้องแชท */}
                                 {update.plot_id && (() => {
                                   const plotObj = currentPlotInfo || {
                                     id: update.plot_id,
                                     plot_name: String(update.plot_id).includes('-') ? String(update.plot_id).split('-')[1] : String(update.plot_id),
                                     project_name: projectNameText !== 'ไม่ระบุโครงการ' ? projectNameText : ''
                                   };

                                   return (
                                     <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
                                       {/* 💬 ปุ่มเข้าห้องแชทงานนี้โดยตรง */}
                                       {!update.is_handover_completed && (
                                         <button
                                           onClick={() => {
                                             if (mainScrollRef.current) {
                                               globalFeedScrollPos.current = mainScrollRef.current.scrollTop;
                                             }
                                             setUpdates([]);
                                             const proj = projects.find(p => p.name === plotObj.project_name);
                                             if (proj) setSelectedProject(proj);
                                             setSelectedPlot(plotObj);

                                             if (isHandover) {
                                               const defectObj = update.defect || (defects || []).find((d: any) =>
                                                 (update.id && String(update.id).includes(String(d.id))) ||
                                                 (String(d.plot_id) === String(update.plot_id) && (d.task_template_id === update.task_template_id || d.task_id === update.task_template_id))
                                               );
                                               if (defectObj) {
                                                 setSelectedDefect(defectObj);
                                                 setDefectReturnView('global-feed');
                                                 setView('defect-progress');
                                                 return;
                                               }
                                             }

                                             // สำหรับงานก่อสร้างทั่วไป
                                             const targetTask = taskTemplates.find((t: any) => t.id === update.task_template_id) ||
                                               taskTemplates.find((t: any) => t.house_type_id === plotObj.house_type_id && t.task_name === update.task_name) || {
                                                 id: update.task_template_id || 0,
                                                 task_name: update.task_name || 'งานก่อสร้าง',
                                                 task_order: 1,
                                                 house_type_id: plotObj.house_type_id
                                               };

                                             setSelectedTask(targetTask);
                                             setTaskReturnView('global-feed');
                                             setView('task-progress');
                                           }}
                                           className={`text-[11px] font-bold flex items-center gap-1.5 px-3 py-1.5 rounded-xl transition-all shadow-xs active:scale-95 cursor-pointer ${
                                             isHandover
                                               ? 'text-white bg-purple-600 hover:bg-purple-700 shadow-purple-200'
                                               : 'text-white bg-blue-600 hover:bg-blue-700 shadow-blue-200'
                                           }`}
                                           title="เข้าห้องแชทและอัปเดตงานนี้โดยตรง"
                                         >
                                           <MessageSquare size={13} className="stroke-[2.5]" />
                                           <span>เข้าห้องแชทงานนี้</span>
                                         </button>
                                       )}

                                       {/* 📋 ปุ่มดูรายละเอียดแปลง */}
                                       <button
                                         onClick={() => {
                                           if (mainScrollRef.current) {
                                             globalFeedScrollPos.current = mainScrollRef.current.scrollTop;
                                           }
                                           const proj = projects.find(p => p.name === plotObj.project_name);
                                           if (proj) setSelectedProject(proj);
                                           setSelectedPlot(plotObj);
                                           setHouseReturnView('global-feed');
                                           if (isHandover) {
                                             setActiveHouseTab('handover');
                                           }
                                           setView('house-detail');
                                         }}
                                         className={`text-[11px] font-bold flex items-center gap-1 px-3 py-1.5 rounded-xl transition-all cursor-pointer active:scale-95 ${
                                           isHandover 
                                             ? 'text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200/80' 
                                             : 'text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/80'
                                         }`}
                                       >
                                         <span>ดูรายละเอียดแปลง {update.plot_id}</span>
                                         <ChevronRight size={14} />
                                       </button>
                                     </div>
                                   );
                                 })()}
                              </div>

                            </div>
                          );
                        })}
                        {filteredLiveFeedItems.length > visibleFeedCount && (
                          <div ref={observerTargetRef} className="py-6 flex justify-center items-center">
                            <span className="bg-slate-100 text-slate-500 text-xs font-bold px-4 py-2 rounded-full flex items-center gap-2">
                              <Loader2 size={14} className="animate-spin" /> กำลังโหลดเพิ่มเติม...
                            </span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                  {liveFeedReportInspection && (
                    <QCInspectionReportModal
                      isOpen={Boolean(liveFeedReportInspection)}
                      onClose={() => setLiveFeedReportInspection(null)}
                      inspection={liveFeedReportInspection}
                    />
                  )}
                </div>
              )}
              {/* 🕒 View: Daily Site Activities & Foreman Time Audit */}
              {view === 'daily-activities' && (
                <DailySiteActivitiesView
                  allUpdatesRecord={allUpdatesRecord}
                  defects={defects}
                  defectUpdates={defectUpdates}
                  plots={plots}
                  projects={projects}
                  taskTemplates={taskTemplates}
                  plotTaskAssignments={assignments}
                  allUsers={allUsers}
                  currentUser={loggedInUser}
                  selectedProject={selectedProject}
                  mapGrid={mapGrid}
                  plotBounds={plotBounds}
                  gridCols={gridCols}
                  gridRows={gridRows}
                  getPlotOverallStatus={getPlotOverallStatus}
                  houseTypes={houseTypes}
                  plotsActiveToday={plotsActiveToday}
                  weatherInfo={weatherInfo}
                  setSelectedPlot={setSelectedPlot}
                  setSelectedTask={setSelectedTask}
                  setView={setView}
                  onSelectPlot={(plot) => {
                    const foundPlot = plots.find(p => String(p.id) === String(plot.id));
                    if (foundPlot) {
                      setSelectedPlot(foundPlot);
                      setHouseReturnView('daily-activities');
                      setView('house-detail');
                    }
                  }}
                  onSelectTask={(taskId, plotId) => {
                    const plot = plots.find(p => String(p.id) === String(plotId));
                    if (plot) setSelectedPlot(plot);
                    const task = taskTemplates.find(t => String(t.id) === String(taskId));
                    if (task) setSelectedTask(task);
                    setTaskReturnView('daily-activities');
                    setView('task-progress');
                  }}
                />
              )}
              {/* 📅 Master Gantt Chart View */}
              {view === 'master-gantt' && (
                <MasterGanttChart
                  view={view}
                  plots={plots}
                  taskTemplates={taskTemplates}
                  schedules={schedules}
                  latestUpdatesMap={latestUpdatesMap}
                  projects={projects}
                  contractors={contractors}
                  assignments={assignments}
                />
              )}
              {/* 🏆 View: Construction Planning Scores (คะแนนแผนงานก่อสร้าง) */}
              {view === 'planner-scoring' && (
                <PlannerScoringDashboard
                  projects={projects}
                  plots={plots}
                  allUsers={allUsers}
                  foremenList={foremenList}
                  isAdmin={isAdmin}
                  isOwner={isOwner}
                  isProjectPlanner={isProjectPlanner}
                  currentUserName={loggedInUser?.username || loggedInUser?.name || currentUserRole}
                  cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '')}
                  fetchAllData={fetchAllData}
                  onSelectPlot={(plot: any) => {
                    setSelectedPlot(plot);
                    setView('house-detail');
                  }}
                />
              )}
              {/* 👷 View: Foreman Workspace (ห้องทำงานโฟร์แมน) */}
              {view === 'foreman-workspace' && (
                <ForemanWorkspaceView
                  plots={plots}
                  projects={projects}
                  taskTemplates={taskTemplates}
                  schedules={schedules}
                  assignments={assignments}
                  allUpdatesRecord={allUpdatesRecord}
                  allUsers={allUsers}
                  foremenList={foremenList}
                  loggedInUser={loggedInUser}
                  currentUserRole={currentUserRole}
                  isAdmin={isAdmin}
                  isOwner={isOwner}
                  isSiteEngineer={isSiteEngineer}
                  isProjectPlanner={isProjectPlanner}
                  isForeman={isForeman}
                  fetchAllData={fetchAllData}
                  onSelectPlot={(plot: any) => {
                    setSelectedPlot(plot);
                    setView('house-detail');
                  }}
                  defects={defects}
                  onNavigateToDefectChat={(plot: any, defect: any) => {
                    setUpdates([]);
                    setProgressValue(Number(defect?.progress || 0));
                    setSelectedPlot(plot);
                    setSelectedDefect(defect);
                    setDefectReturnView('foreman-workspace');
                    setView('defect-progress');
                  }}
                  inspectionQueue={inspectionQueue}
                  defectUpdates={defectUpdates}
                  contractors={contractors}
                  setSelectedGlobalProject={setSelectedProject}
                  onNavigateToTaskChat={(plot: any, task: any) => {
                    setSelectedPlot(plot);
                    setSelectedTask(task);
                    setTaskReturnView('foreman-workspace');
                    setView('task-progress');
                  }}
                  initialCalendarPopupReturnState={
                    calendarPopupReturnState?.readyToRestore && calendarPopupReturnState.sourceView === 'foreman-workspace'
                      ? calendarPopupReturnState
                      : null
                  }
                  onSaveCalendarPopupReturnState={handleSaveCalendarPopupReturnState}
                  onConsumeCalendarPopupReturnState={handleConsumeCalendarPopupReturnState}
                />
              )}
              {/* 🏢 View: Dashboard */}
              {view === 'dashboard' && (
                <DashboardOverview
                  view={view}
                  setView={setView}
                  isSiteEngineer={isSiteEngineer}
                  isQC={isQC}
                  isAdmin={isAdmin}
                  isOwner={isOwner}
                  isStore={isStore || isAdmin}
                  isForeman={isForeman}
                  isProcurement={isProcurement}
                  isProjectPlanner={isProjectPlanner}
                  isMobileLayout={isMobileLayout}
                  projects={projects}
                  plots={plots}
                  taskTemplates={taskTemplates}
                  assignments={assignments}
                  schedules={schedules}
                    plotStatuses={plotStatuses}
                  latestUpdatesMap={latestUpdatesMap}
                  loggedInUser={loggedInUser}
                  inspectionQueue={inspectionQueue}
                  inspectionFilterTab={inspectionFilterTab}
                  setInspectionFilterTab={setInspectionFilterTab}
                  inspectionViewMode={inspectionViewMode}
                  setInspectionViewMode={setInspectionViewMode}
                  inspectionSort={inspectionSort}
                  setInspectionSort={setInspectionSort}
                  activePlotsCount={activePlotsCount}
                  completedPlotsCount={completedPlotsCount}
                  delayedPlotsCount={delayedPlotsCount}
                  setSelectedProject={setSelectedProject}
                  setSelectedPlot={setSelectedPlot}
                  setSelectedTask={setSelectedTask}
                  setTaskReturnView={setTaskReturnView}
                  setUpdates={setUpdates}
                  setProgressValue={setProgressValue}
                  setMapGrid={setMapGrid}
                  setIsEditMapMode={setIsEditMapMode}
                  setGridCols={setGridCols}
                  setGridRows={setGridRows}
                  setMapZoom={setMapZoom}
                  handleEditProject={handleEditProject}
                  handleToggleProjectStatus={handleToggleProjectStatus}
                />
              )}

              {/* 📊 🌟 View: Reports & Analytics 🌟 */}
              {view === 'reports' && (
                <div className="animate-in slide-in-from-bottom-4 duration-500 w-full mx-auto">
                  {/* 🌟 1. Header & Quick Actions Toolbar 🌟 */}
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end mb-6 sm:mb-8 gap-3 sm:gap-4">
                    <div>
                      <h2 className="text-2xl sm:text-4xl font-black text-slate-800 tracking-tight flex items-center gap-3">
                        <span>Project Reports & Analytics</span>
                        {isAnalyticsLoading && (
                          <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full flex items-center gap-1.5 animate-pulse">
                            <RefreshCw size={12} className="animate-spin" /> กำลังประมวลผล...
                          </span>
                        )}
                      </h2>
                      <p className="text-slate-500 text-xs sm:text-sm font-bold uppercase tracking-wider mt-1">
                        สรุปสถานะความคืบหน้าภาพรวมโครงการและการวิเคราะห์ระดับผู้บริหาร
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                      <button
                        onClick={() => fetchOwnerAnalyticsData(true)}
                        disabled={isAnalyticsLoading}
                        className="bg-white border border-slate-200 text-slate-700 font-extrabold px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl hover:bg-slate-50 transition-all shadow-sm flex items-center gap-2 text-xs sm:text-sm disabled:opacity-60 cursor-pointer"
                        title="ดึงข้อมูลล่าสุดจากเซิร์ฟเวอร์"
                      >
                        <RefreshCw size={15} className={`text-slate-500 ${isAnalyticsLoading ? 'animate-spin text-indigo-600' : ''}`} />
                        <span>รีเฟรชข้อมูล</span>
                      </button>
                      <button
                        onClick={() => setActivityReportOpen(true)}
                        className="bg-indigo-600 text-white font-extrabold px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl hover:bg-indigo-700 transition-all shadow-sm flex items-center gap-2 text-xs sm:text-sm cursor-pointer"
                      >
                        <Printer size={15} /> Daily Activity (PDF)
                      </button>
                      <button
                        onClick={handleExportCSV}
                        className="bg-emerald-600 text-white font-extrabold px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl hover:bg-emerald-700 transition-all shadow-sm flex items-center gap-2 text-xs sm:text-sm cursor-pointer"
                      >
                        <Download size={15} /> สรุปโครงการ (CSV)
                      </button>
                    </div>
                  </div>

                  {/* 🌟 Top Sync Notification Banner 🌟 */}
                  {isArchiveSyncing && (
                    <div className="mb-6 p-3.5 sm:p-4 bg-indigo-50/90 border border-indigo-200/80 rounded-2xl flex items-center justify-between gap-3 shadow-xs animate-in fade-in slide-in-from-top-2 duration-300">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-7 h-7 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                          <RefreshCw size={14} className="animate-spin" />
                        </div>
                        <div>
                          <p className="text-xs sm:text-sm font-extrabold text-indigo-900 leading-tight">
                            🔄 กำลังซิงค์ประวัติย้อนหลังในพื้นหลัง...
                          </p>
                          <p className="text-[11px] font-bold text-indigo-600/80 mt-0.5">
                            คุณสามารถดูข้อมูลสรุปและสถานะปัจจุบันของทุกแปลงได้ทันที
                          </p>
                        </div>
                      </div>
                      <span className="text-[10px] font-black uppercase px-2.5 py-1 bg-white text-indigo-700 rounded-lg shrink-0 border border-indigo-100 shadow-2xs">
                        พร้อมใช้งานทันที
                      </span>
                    </div>
                  )}

                  {archiveSyncSuccess && (
                    <div className="mb-6 p-3.5 sm:p-4 bg-emerald-50/90 border border-emerald-200/80 rounded-2xl flex items-center gap-3 shadow-xs animate-in fade-in slide-in-from-top-2 duration-300">
                      <div className="w-7 h-7 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <Check size={14} />
                      </div>
                      <div>
                        <p className="text-xs sm:text-sm font-extrabold text-emerald-900 leading-tight">
                          ✅ อัปเดตข้อมูลครบถ้วนสมบูรณ์แล้ว
                        </p>
                        <p className="text-[11px] font-bold text-emerald-700/80 mt-0.5">
                          ข้อมูลประวัติย้อนหลังและการวิเคราะห์ทั้งหมดถูกซิงค์เรียบร้อย
                        </p>
                      </div>
                    </div>
                  )}

                  {/* 🌟 2. Skeleton Loading UI (During initial fetch) 🌟 */}
                  {isAnalyticsLoading && (
                    <div className="space-y-6 animate-pulse mb-6">
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
                        {[1, 2, 3, 4, 5, 6].map((i) => (
                          <div key={i} className="h-28 bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between shadow-sm">
                            <div className="h-3 w-1/2 bg-slate-100 rounded"></div>
                            <div className="h-7 w-3/4 bg-slate-200 rounded"></div>
                            <div className="h-2.5 w-1/3 bg-slate-100 rounded"></div>
                          </div>
                        ))}
                      </div>
                      <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-sm">
                        <div className="h-5 w-1/4 bg-slate-200 rounded"></div>
                        <div className="h-12 w-full bg-slate-100 rounded-xl"></div>
                        <div className="h-12 w-full bg-slate-100 rounded-xl"></div>
                        <div className="h-12 w-full bg-slate-100 rounded-xl"></div>
                      </div>
                    </div>
                  )}

                  {/* 🌟 3. Modern Executive KPI Ribbon 🌟 */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4 mb-6">
                    {/* Card 1: Total Plots */}
                    <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">แปลงทั้งหมด</span>
                        <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
                          <Building2 size={16} />
                        </div>
                      </div>
                      <div>
                        <div className="text-2xl sm:text-3xl font-black text-slate-800 tracking-tight">
                          {totalPlotsCount}
                        </div>
                        <p className="text-[11px] font-bold text-slate-500 mt-1 truncate">
                          {projects.length} โครงการทั้งหมด
                        </p>
                      </div>
                    </div>

                    {/* Card 2: On Track */}
                    <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">ตามแผนงาน</span>
                        <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                          <TrendingUp size={16} />
                        </div>
                      </div>
                      <div>
                        <div className="text-2xl sm:text-3xl font-black text-blue-600 tracking-tight">
                          {Math.max(0, totalPlotsCount - completedPlotsCount - delayedPlotsCount)}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="text-[10px] font-extrabold bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded-md">
                            {totalPlotsCount ? Math.round(((totalPlotsCount - completedPlotsCount - delayedPlotsCount) / totalPlotsCount) * 100) : 0}%
                          </span>
                          <span className="text-[11px] font-bold text-slate-400 truncate">ของแปลงทั้งหมด</span>
                        </div>
                      </div>
                    </div>

                    {/* Card 3: Delayed */}
                    <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">ล่าช้ากว่าแผน</span>
                        <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                          <AlertTriangle size={16} />
                        </div>
                      </div>
                      <div>
                        <div className="text-2xl sm:text-3xl font-black text-rose-600 tracking-tight">
                          {delayedPlotsCount}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-md ${delayedPlotsCount > 0 ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500'}`}>
                            {totalPlotsCount ? Math.round((delayedPlotsCount / totalPlotsCount) * 100) : 0}%
                          </span>
                          <span className="text-[11px] font-bold text-slate-400 truncate">ต้องเร่งรัดพิเศษ</span>
                        </div>
                      </div>
                    </div>

                    {/* Card 4: Ready for Sale */}
                    <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">บ้านพร้อมขาย</span>
                        <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                          <Tag size={16} />
                        </div>
                      </div>
                      <div>
                        <div className="text-2xl sm:text-3xl font-black text-amber-600 tracking-tight">
                          {readyForSalePlotsCount}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="text-[10px] font-extrabold bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded-md">
                            {totalPlotsCount ? Math.round((readyForSalePlotsCount / totalPlotsCount) * 100) : 0}%
                          </span>
                          <span className="text-[11px] font-bold text-slate-400 truncate">หยุดนับเวลา</span>
                        </div>
                      </div>
                    </div>

                    {/* Card 5: Customer Waiting */}
                    <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">มีลูกค้ารอโอน</span>
                        <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
                          <UserCheck size={16} />
                        </div>
                      </div>
                      <div>
                        <div className="text-2xl sm:text-3xl font-black text-purple-600 tracking-tight">
                          {customerWaitingPlotsCount}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="text-[10px] font-extrabold bg-purple-50 text-purple-700 px-1.5 py-0.5 rounded-md">
                            {totalPlotsCount ? Math.round((customerWaitingPlotsCount / totalPlotsCount) * 100) : 0}%
                          </span>
                          <span className="text-[11px] font-bold text-slate-400 truncate">เร่งส่งมอบ</span>
                        </div>
                      </div>
                    </div>

                    {/* Card 6: Total Reworks */}
                    <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">สั่งแก้/ตีกลับ</span>
                        <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                          <ShieldAlert size={16} />
                        </div>
                      </div>
                      <div>
                        <div className="text-2xl sm:text-3xl font-black text-slate-800 tracking-tight flex items-baseline gap-1">
                          <span>{totalReworks}</span>
                          <span className="text-xs font-bold text-slate-400">ครั้ง</span>
                        </div>
                        <p className="text-[11px] font-bold text-slate-400 mt-1 truncate">
                          ควบคุมคุณภาพ QC
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* 🌟 4. Project Progress & Health Table 🌟 */}
                  <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden mb-8">
                    {/* Header & Filter Toolbar */}
                    <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-slate-50/50">
                      <div>
                        <h3 className="font-black text-lg sm:text-xl text-slate-800 flex items-center gap-2">
                          <Building className="text-indigo-600" size={22} /> ความคืบหน้าภาพรวมรายโครงการ
                        </h3>
                        <p className="text-xs font-medium text-slate-500 mt-0.5">
                          เปรียบเทียบผลงานจริง vs แผนงาน และประเมินสุขภาพโครงการแบบ Real-time
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
                        {/* Search */}
                        <div className="relative flex-1 md:w-48">
                          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={reportProjectSearch}
                            onChange={(e) => setReportProjectSearch(e.target.value)}
                            placeholder="ค้นหาโครงการ..."
                            className="w-full pl-8 pr-3 py-1.5 text-xs font-medium bg-white rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-700"
                          />
                        </div>

                        {/* Filter Pills */}
                        <div className="flex items-center bg-slate-100 p-1 rounded-xl text-xs font-bold">
                          <button
                            onClick={() => setReportFilterTab('all')}
                            className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${reportFilterTab === 'all' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                          >
                            ทั้งหมด ({projects.length})
                          </button>
                          <button
                            onClick={() => setReportFilterTab('delayed')}
                            className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${reportFilterTab === 'delayed' ? 'bg-white text-rose-600 shadow-sm' : 'text-slate-500 hover:text-rose-600'}`}
                          >
                            มีล่าช้า ({projectReportSummaries.filter(p => p.delayedCount > 0).length})
                          </button>
                          <button
                            onClick={() => setReportFilterTab('on_track')}
                            className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${reportFilterTab === 'on_track' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-500 hover:text-emerald-600'}`}
                          >
                            ตามแผน ({projectReportSummaries.filter(p => p.delayedCount === 0).length})
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Table */}
                    <div className="overflow-x-auto custom-scrollbar">
                      <table className="w-full text-left border-collapse min-w-[720px]">
                        <thead>
                          <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-black uppercase text-slate-500 tracking-wider">
                            <th className="py-3.5 pl-6 pr-3 w-4/12">โครงการ</th>
                            <th className="py-3.5 px-3 text-center w-2/12">สถานะสุขภาพ</th>
                            <th className="py-3.5 px-3 text-center w-2/12">แปลงล่าช้า</th>
                            <th className="py-3.5 pr-6 pl-3 w-4/12">ความคืบหน้า (จริง vs แผน)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-sm font-medium">
                          {filteredProjectReportSummaries.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-12 text-center text-slate-400 font-bold text-sm">
                                ไม่พบข้อมูลโครงการที่ตรงกับเงื่อนไข
                              </td>
                            </tr>
                          ) : (
                            filteredProjectReportSummaries.map((proj: any, idx: number) => {
                              const isExpanded = expandedProject === proj.name;
                              return (
                                <React.Fragment key={idx}>
                                  <tr
                                    onClick={() => setExpandedProject(isExpanded ? null : proj.name)}
                                    className={`hover:bg-slate-50/80 cursor-pointer transition-colors ${isExpanded ? 'bg-slate-50/60' : ''}`}
                                  >
                                    {/* Project Name */}
                                    <td className="py-4 pl-6 pr-3">
                                      <div className="flex items-center gap-3">
                                        <div className="w-6 h-6 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500 group-hover:bg-indigo-100 transition-colors">
                                          {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                        </div>
                                        <div>
                                          <p className="font-black text-slate-800 text-sm hover:text-indigo-600 transition-colors">
                                            {proj.name}
                                          </p>
                                          <span className="text-[11px] font-bold text-slate-400">
                                            {proj.totalPlots} แปลงบ้าน
                                          </span>
                                        </div>
                                      </div>
                                    </td>

                                    {/* Health Status Badge */}
                                    <td className="py-4 px-3 text-center">
                                      {proj.healthStatus === 'healthy' ? (
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> ปกติ
                                        </span>
                                      ) : proj.healthStatus === 'warning' ? (
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-amber-50 text-amber-700 border border-amber-200">
                                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span> เฝ้าระวัง
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-rose-50 text-rose-700 border border-rose-200">
                                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse"></span> วิกฤต
                                        </span>
                                      )}
                                    </td>

                                    {/* Delayed Count */}
                                    <td className="py-4 px-3 text-center">
                                      {proj.delayedCount > 0 ? (
                                        <span className="inline-block px-2.5 py-1 rounded-lg text-xs font-black bg-rose-100 text-rose-700 border border-rose-200">
                                          {proj.delayedCount} แปลง
                                        </span>
                                      ) : (
                                        <span className="text-slate-300 font-bold text-sm">-</span>
                                      )}
                                    </td>

                                    {/* Dual Progress Bar */}
                                    <td className="py-4 pr-6 pl-3">
                                      <div className="space-y-1.5 min-w-[180px]">
                                        <div className="flex justify-between items-center text-xs">
                                          <span className="font-extrabold text-indigo-600">
                                            ทำได้จริง {proj.actualProgress}%
                                          </span>
                                          <span className="font-bold text-slate-400">
                                            ตามแผน {proj.plannedAvg}%
                                          </span>
                                        </div>
                                        {/* Dual Bar */}
                                        <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden relative border border-slate-200/60">
                                          {/* Planned Bar */}
                                          <div
                                            className="absolute top-0 left-0 h-full bg-slate-300 rounded-full transition-all duration-500"
                                            style={{ width: `${Math.min(proj.plannedAvg, 100)}%` }}
                                          />
                                          {/* Actual Bar */}
                                          <div
                                            className={`absolute top-0 left-0 h-full rounded-full transition-all duration-700 ${proj.actualProgress >= proj.plannedAvg ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-gradient-to-r from-indigo-500 to-blue-500'}`}
                                            style={{ width: `${Math.min(proj.actualProgress, 100)}%`, zIndex: 10 }}
                                          />
                                        </div>
                                        <div className="flex justify-end">
                                          <span className={`text-[10px] font-extrabold ${proj.delta >= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                                            {proj.delta >= 0 ? `+${proj.delta}% เร็วกว่าแผน` : `${proj.delta}% ช้ากว่าแผน`}
                                          </span>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>

                                  {/* Expanded Plots Sub-Table */}
                                  {isExpanded && proj.plots.length > 0 && (
                                    <tr className="bg-slate-50/70 border-b border-slate-200">
                                      <td colSpan={4} className="p-4 sm:p-6">
                                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-inner">
                                          <div className="px-4 py-2.5 bg-slate-100/70 border-b border-slate-200 flex justify-between items-center text-xs font-bold text-slate-500">
                                            <span>รายการแปลงบ้านใน {proj.name} ({proj.plots.length} หลัง)</span>
                                            <span>สถานะความคืบหน้า</span>
                                          </div>
                                          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 custom-scrollbar">
                                            {proj.plots.map((plot: any, pIdx: number) => (
                                              <div key={pIdx} className="px-4 py-3 flex items-center justify-between hover:bg-slate-50 transition-colors text-xs">
                                                <div className="flex items-center gap-3 w-1/3">
                                                  <div className="w-2 h-2 rounded-full bg-slate-300"></div>
                                                  <div>
                                                    <p className="font-bold text-slate-800">{plot.name}</p>
                                                    <p className="text-[10px] font-medium text-slate-400">ช่าง/โฟร์แมน: {plot.foreman}</p>
                                                  </div>
                                                </div>
                                                <div className="text-center w-1/4">
                                                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                                                    plot.status === 'delayed'
                                                      ? 'bg-rose-100 text-rose-700'
                                                      : plot.status === 'completed'
                                                      ? 'bg-emerald-100 text-emerald-700'
                                                      : plot.status === 'ready_for_sale'
                                                      ? 'bg-amber-100 text-amber-700'
                                                      : 'bg-blue-100 text-blue-700'
                                                  }`}>
                                                    {plot.status === 'delayed' ? '⚠️ ล่าช้า' : plot.status === 'completed' ? '✓ เสร็จสิ้น' : plot.status === 'ready_for_sale' ? '🏷️ พร้อมขาย' : 'กำลังดำเนินการ'}
                                                  </span>
                                                </div>
                                                <div className="w-1/3 space-y-1">
                                                  <div className="flex justify-between text-[10px] font-bold">
                                                    <span className="text-indigo-600">จริง {plot.actualProgress}%</span>
                                                    <span className="text-slate-400">แผน {plot.plannedProgress}%</span>
                                                  </div>
                                                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden relative">
                                                    <div
                                                      className={`h-full rounded-full ${plot.actualProgress >= plot.plannedProgress ? 'bg-emerald-500' : 'bg-blue-500'}`}
                                                      style={{ width: `${Math.min(plot.actualProgress, 100)}%` }}
                                                    />
                                                  </div>
                                                </div>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      </td>
                                    </tr>
                                  )}
                                </React.Fragment>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* 🌟 5. Special Status Plots List (Polished Clean Enterprise Cards) 🌟 */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6 mb-8">
                    {/* Ready for Sale */}
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                      <div className="p-4 sm:p-5 border-b border-slate-100 bg-amber-50/50 flex items-center justify-between">
                        <h3 className="font-black text-base text-amber-900 flex items-center gap-2">
                          <Tag size={18} className="text-amber-600"/> บ้านพร้อมขาย
                        </h3>
                        <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2.5 py-0.5 rounded-full">
                          {plots.filter(p => p.sale_status === 'ready_for_sale').length} หลัง
                        </span>
                      </div>
                      <div className="p-4 max-h-64 overflow-y-auto custom-scrollbar flex-1">
                        {plots.filter(p => p.sale_status === 'ready_for_sale').length === 0 ? (
                          <p className="text-slate-400 font-bold text-xs text-center py-6">ไม่มีบ้านสถานะพร้อมขาย</p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {plots.filter(p => p.sale_status === 'ready_for_sale').map((p, i) => (
                              <div key={i} className="flex justify-between items-center p-2.5 bg-slate-50 hover:bg-amber-50/30 rounded-xl border border-slate-100 transition-colors">
                                <span className="font-bold text-slate-700 text-xs truncate max-w-[140px]">{p.project_name}</span>
                                <span className="font-black text-amber-700 bg-amber-100/80 px-2.5 py-0.5 rounded-lg text-xs">แปลง {p.plot_name || p.id}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Pending Finishes */}
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                      <div className="p-4 sm:p-5 border-b border-slate-100 bg-purple-50/50 flex items-center justify-between">
                        <h3 className="font-black text-base text-purple-900 flex items-center gap-2">
                          <Hammer size={18} className="text-purple-600"/> โอนแล้ว-รอเก็บงาน
                        </h3>
                        <span className="text-xs font-bold text-purple-700 bg-purple-100 px-2.5 py-0.5 rounded-full">
                          {plots.filter(p => p.is_completed && p.progress < 100).length} หลัง
                        </span>
                      </div>
                      <div className="p-4 max-h-64 overflow-y-auto custom-scrollbar flex-1">
                        {plots.filter(p => p.is_completed && p.progress < 100).length === 0 ? (
                          <p className="text-slate-400 font-bold text-xs text-center py-6">ไม่มีงานค้างเก็บหลังโอน</p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {plots.filter(p => p.is_completed && p.progress < 100).map((p, i) => (
                              <div key={i} className="flex justify-between items-center p-2.5 bg-slate-50 hover:bg-purple-50/30 rounded-xl border border-slate-100 transition-colors">
                                <div>
                                  <span className="font-bold text-slate-700 text-xs block truncate max-w-[140px]">{p.project_name}</span>
                                  <span className="text-[10px] text-slate-400 font-bold">คืบหน้า {p.progress}%</span>
                                </div>
                                <span className="font-black text-purple-700 bg-purple-100/80 px-2.5 py-0.5 rounded-lg text-xs">แปลง {p.plot_name || p.id}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Customer Waiting */}
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                      <div className="p-4 sm:p-5 border-b border-slate-100 bg-pink-50/50 flex items-center justify-between">
                        <h3 className="font-black text-base text-pink-900 flex items-center gap-2">
                          <UserCheck size={18} className="text-pink-600"/> เร่งปิดจ๊อบ (มีลูกค้า)
                        </h3>
                        <span className="text-xs font-bold text-pink-700 bg-pink-100 px-2.5 py-0.5 rounded-full">
                          {plots.filter(p => p.has_customer && !p.is_completed).length} หลัง
                        </span>
                      </div>
                      <div className="p-4 max-h-64 overflow-y-auto custom-scrollbar flex-1">
                        {plots.filter(p => p.has_customer && !p.is_completed).length === 0 ? (
                          <p className="text-slate-400 font-bold text-xs text-center py-6">ไม่มีบ้านที่ลูกค้ารอโอน</p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {plots.filter(p => p.has_customer && !p.is_completed).map((p, i) => (
                              <div key={i} className="flex justify-between items-center p-2.5 bg-slate-50 hover:bg-pink-50/30 rounded-xl border border-slate-100 transition-colors">
                                <div>
                                  <span className="font-bold text-slate-700 text-xs block truncate max-w-[140px]">{p.project_name}</span>
                                  <span className="text-[10px] text-slate-400 font-bold">คืบหน้า {p.progress}%</span>
                                </div>
                                <span className="font-black text-pink-700 bg-pink-100/80 px-2.5 py-0.5 rounded-lg text-xs">แปลง {p.plot_name || p.id}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 🌟 6. Daily Activity Hub (Foreman, Site Engineer, QC) 🌟 */}
                  <DailyActivityHub
                    allUpdatesRecord={allUpdatesRecord}
                    defects={defects}
                    defectUpdates={defectUpdates}
                    allUsers={allUsers}
                    plots={plots}
                    projects={projects}
                    taskTemplates={taskTemplates}
                    inspectionQueue={inspectionQueue}
                    selectedProject={selectedProject}
                    setSelectedProject={setSelectedProject}
                    setSelectedPlot={setSelectedPlot}
                    setSelectedTask={setSelectedTask}
                    setView={setView}
                    isMobileLayout={isMobileLayout}
                  />

                  {/* 📊 🌟 Executive Analytics สำหรับผู้บริหารและทีมวางแผน 🌟 */}
                  {(isAdmin || isOwner || isProjectPlanner || isSiteEngineer || isQC || isForeman) && (
                    <div className="space-y-8">
                      <OwnerAnalyticsDashboard
                        projects={projects}
                        plots={plots}
                        taskTemplates={taskTemplates}
                        schedules={schedules}
                        defects={defects}
                        allUpdatesRecord={allUpdatesRecord}
                        foremenList={foremenList}
                        latestUpdatesMap={latestUpdatesMap}
                        contractors={contractors}
                        assignments={assignments}
                        weatherInfo={weatherInfo}
                        defectUpdates={defectUpdates}
                        qcSePerformance={qcSePerformance}
                        onSelectPlot={(plot: any) => {
                          setSelectedPlot(plot);
                          setView('house-detail');
                        }}
                        onNavigateToTaskChat={(plot: any, task: any) => {
                          setSelectedPlot(plot);
                          setSelectedTask(task);
                          setTaskReturnView('reports');
                          setView('task-progress');
                        }}
                        onNavigateToDefectChat={(plot: any, defect: any) => {
                          setUpdates([]);
                          setProgressValue(Number(defect?.progress || 0));
                          setSelectedPlot(plot);
                          setSelectedDefect(defect);
                          setDefectReturnView('reports');
                          setView('defect-progress');
                        }}
                        initialCalendarPopupReturnState={
                          calendarPopupReturnState?.readyToRestore && calendarPopupReturnState.sourceView === 'reports'
                            ? calendarPopupReturnState
                            : null
                        }
                        onSaveCalendarPopupReturnState={handleSaveCalendarPopupReturnState}
                        onConsumeCalendarPopupReturnState={handleConsumeCalendarPopupReturnState}
                      />
                      {(isAdmin || isOwner || isProjectPlanner || isSiteEngineer) && (
                        <ExecutiveAnalytics
                          loading={loading}
                          projects={projects}
                          plots={plots}
                          taskTemplates={taskTemplates}
                          schedules={schedules}
                          latestUpdatesMap={latestUpdatesMap}
                          foremenList={foremenList}
                          allUpdatesRecord={allUpdatesRecord}
                        />
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 🛡️ View: QC Performance */}
              {view === 'qc-performance' && (
                <div className="animate-in slide-in-from-bottom-4 duration-500 w-full mx-auto p-4 sm:p-8">
                  <QCPerformanceDashboard
                    defects={defects}
                    allUpdatesRecord={allUpdatesRecord}
                    taskTemplates={taskTemplates}
                    plots={plots}
                    assignments={assignments}
                    isAdmin={isAdmin}
                    isOwner={isOwner}
                    inspectionQueue={inspectionQueue}
                    cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '')}
                  />
                </div>
              )}

              {/* 📋 View: แผนตรวจงานประจำวัน QC (QC Daily Inspection Plan) */}
              {view === 'qc-daily-plan' && (
                <div className="animate-in slide-in-from-bottom-4 duration-500 w-full mx-auto p-4 sm:p-8">
                  <QCDailyInspectionPlanView
                    inspectionQueue={inspectionQueue}
                    taskTemplates={taskTemplates}
                    plots={plots}
                    projects={projects}
                    allUpdatesRecord={allUpdatesRecord}
                    currentUserRole={currentUserRole}
                    loggedInUsername={loggedInUser?.username || loggedInUser?.name || 'Admin'}
                    setSelectedProject={setSelectedProject}
                    setSelectedPlot={setSelectedPlot}
                    setSelectedTask={setSelectedTask}
                    setTaskReturnView={setTaskReturnView}
                    setView={setView}
                  />
                </div>
              )}

              {/* 📋 View: QC Standard Config (QC แบบฟอร์มใหม่) */}
              {view === 'qc-standard-config' && (isAdmin || isOwner || isQC) && (
                <div className="animate-in slide-in-from-bottom-4 duration-500 w-full mx-auto p-4 sm:p-8">
                  <QCStandardConfigView
                    selectedProject={selectedProject?.name || ''}
                    currentUserRole={currentUserRole}
                    loggedInUsername={loggedInUser?.username || loggedInUser?.name || 'Admin'}
                    houseTypes={houseTypes}
                    taskTemplates={taskTemplates}
                    plots={plots}
                    projects={projects}
                    onSelectProject={setSelectedProject}
                  />
                </div>
              )}

              {/* ⚠️ View: Defect Tracking (Full Page) ⚠️ */}
              {view === 'defects' && (
                <div className="animate-in slide-in-from-bottom-4 duration-500 w-full mx-auto h-full p-4 sm:p-8">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end mb-6 sm:mb-8 gap-3 sm:gap-4">
                    <div>
                      <h2 className="text-2xl sm:text-4xl font-black text-slate-800 italic uppercase tracking-tighter flex items-center gap-3"><ShieldAlert className="text-rose-500" size={32} /> Defect Tracking</h2>
                      <p className="text-slate-500 text-[10px] sm:text-sm font-bold uppercase tracking-widest mt-0.5 sm:mt-1">ระบบจัดการงานซ่อมแซมและข้อบกพร่อง (Internal)</p>
                    </div>
                  </div>

                  <div className="bg-white p-5 sm:p-6 rounded-2xl sm:rounded-[2rem] border border-slate-200 shadow-sm mb-6 flex flex-col sm:flex-row gap-4 items-center justify-between">
                    <div className="flex w-full sm:w-auto items-center gap-2 flex-wrap">
                      <div className="relative flex-1 sm:w-64 min-w-[200px]">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <input type="text" placeholder="ค้นหาแปลง, อาการ..." value={defectSearchText} onChange={(e) => setDefectSearchText(e.target.value)} className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-sm focus:border-blue-500 outline-none" />
                      </div>
                      <select value={defectFilterStatus} onChange={(e) => setDefectFilterStatus(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 font-bold text-sm text-slate-700 outline-none focus:border-blue-500 cursor-pointer min-w-[150px]">
                        <option value="all">สถานะทั้งหมด</option>
                        <option value="pending">รอแก้ไข (Pending)</option>
                        <option value="resolved">แก้ไขแล้ว (Resolved)</option>
                      </select>
                    </div>
                    {isForeman && (
                      <button onClick={() => setDefectFilterMy(!defectFilterMy)} className={`px-4 py-2.5 rounded-xl font-bold text-sm transition-colors border whitespace-nowrap ${defectFilterMy ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'}`}>
                        {defectFilterMy ? '✓ เฉพาะงานของฉัน' : 'ดูงานทั้งหมด'}
                      </button>
                    )}
                  </div>

                  <div className="bg-white rounded-2xl sm:rounded-[2rem] border border-slate-200 shadow-md overflow-hidden mb-6">
                    <div className="overflow-x-auto custom-scrollbar">
                      <table className="w-full text-left border-collapse min-w-[1100px]">
                        <thead className="bg-slate-100 border-b border-slate-200">
                          <tr>
                            <th className="p-4 pl-6 sm:pl-8 text-xs font-black uppercase text-slate-600 tracking-wider w-32">วันแจ้ง (ค้าง)</th>
                            <th className="p-4 text-xs font-black uppercase text-slate-600 tracking-wider w-24">แปลง</th>
                            <th className="p-4 text-xs font-black uppercase text-slate-600 tracking-wider min-w-[200px]">งวดงาน (Task)</th>
                            <th className="p-4 text-xs font-black uppercase text-slate-600 tracking-wider w-40">ผู้แจ้ง (Reporter)</th>
                            <th className="p-4 text-xs font-black uppercase text-slate-600 tracking-wider">รายละเอียด / รูปภาพ</th>
                            <th className="p-4 pr-6 sm:pr-8 text-xs font-black uppercase text-slate-600 tracking-wider text-center w-40">จัดการ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(() => {
                            let filtered = defects.filter(defect => {
                              if (defectFilterStatus !== 'all' && defect.status !== defectFilterStatus) return false;
                              if (defectSearchText) {
                                const text = defectSearchText.toLowerCase();
                                if (!defect.plot_id.toLowerCase().includes(text) && !(defect.description || '').toLowerCase().includes(text)) return false;
                              }
                              if (isForeman && defectFilterMy) {
                                const p = plots.find(plot => plot.id === defect.plot_id);
                                if (p?.foreman !== (loggedInUser?.username || currentUserRole)) return false;
                              }
                              return true;
                            });

                            if (filtered.length === 0) {
                              return <tr><td colSpan={6} className="text-center p-12 text-slate-400 font-bold text-sm sm:text-base"><CheckSquare size={32} className="opacity-30 mx-auto mb-2" /> ไม่มีรายการแจ้งซ่อม</td></tr>;
                            }

                            // จัดกลุ่มตามแปลง (Group by Plot)
                            const grouped: Record<string, any[]> = {};
                            filtered.forEach(d => {
                              if (!grouped[d.plot_id]) grouped[d.plot_id] = [];
                              grouped[d.plot_id].push(d);
                            });

                            return Object.keys(grouped).sort().map(plotId => {
                              // เรียงจากเก่าสุดไปใหม่สุด (เพื่อให้ค้างนานสุดขึ้นก่อน)
                              const plotDefects = grouped[plotId].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
                              const plotInfo = plots.find(p => p.id === plotId);

                              return (
                                <React.Fragment key={`group-${plotId}`}>
                                  {/* 🌟 ส่วนหัวแถวแบ่งกลุ่มแปลง (Plot Header) 🌟 */}
                                  <tr className="bg-slate-800 text-white">
                                    <td colSpan={6} className="p-3 pl-6 sm:pl-8 font-black text-sm tracking-wider">
                                      <div className="flex items-center gap-3">
                                        <Home size={18} className="text-blue-400" /> 
                                        แปลง: {plotId} 
                                        <span className="bg-white/20 px-2 py-0.5 rounded text-xs ml-2">ค้าง {plotDefects.filter(d => d.status === 'pending').length} รายการ</span>
                                        <span className="text-slate-400 text-xs font-medium ml-auto pr-4">โฟร์แมน: {plotInfo?.foreman || 'ไม่ระบุ'}</span>
                                      </div>
                                    </td>
                                  </tr>
                                  {/* รายการ Defect ของแปลงนี้ */}
                                  {plotDefects.map((defect, idx) => {
                                    const taskInfo = taskTemplates.find(t => t.id === defect.task_template_id || t.id === defect.task_id);
                                    const taskName = taskInfo ? taskInfo.task_name : 'ไม่ระบุ';
                                    const daysAging = Math.floor((new Date().getTime() - new Date(defect.created_at).getTime()) / (1000 * 3600 * 24));
                                    const imageUrls = defect.image_urls ? defect.image_urls.split(',').filter((u:string)=>u) : [];

                                    return (
                                      <tr key={idx} className={`hover:bg-slate-50/80 transition-colors ${daysAging > 7 && defect.status === 'pending' ? 'bg-rose-50/50' : ''}`}>
                                        <td className="p-4 pl-6 sm:pl-8">
                                          <div className="font-bold text-slate-700 text-xs sm:text-sm">{new Date(defect.created_at).toLocaleDateString('th-TH')}</div>
                                          {defect.status === 'pending' && <div className={`text-[10px] font-black mt-1 px-2 py-0.5 rounded inline-block ${daysAging > 7 ? 'bg-rose-100 text-rose-700 border border-rose-300 shadow-sm animate-pulse' : 'bg-amber-100 text-amber-700'}`}>{daysAging > 7 ? `🚨 เกิน SLA (${daysAging} วัน)` : `ค้าง ${daysAging} วัน`}</div>}
                                          {defect.status === 'resolved' && defect.resolved_at && <div className="text-[10px] font-bold mt-1 px-2 py-0.5 rounded inline-block bg-emerald-100 text-emerald-700">แก้เมื่อ: {new Date(defect.resolved_at).toLocaleDateString('th-TH')}</div>}
                                        </td>
                                        <td className="p-4 font-black text-slate-800 text-sm sm:text-base">{defect.plot_id}</td>
                                        <td className="p-4 font-bold text-slate-700 text-xs sm:text-sm">
                                          <span className="bg-slate-100 text-slate-700 px-3 py-1.5 rounded-md border border-slate-200 inline-block w-full break-words leading-relaxed" title={taskName}>{taskName}</span>
                                        </td>
                                        <td className="p-4 font-bold text-slate-600 text-xs sm:text-sm">
                                          <span className="bg-blue-50 text-blue-700 border border-blue-100 px-2 py-1 rounded-md">{defect.reporter_name || defect.reported_by || 'System'}</span>
                                          <div className="mt-2 flex flex-col gap-0.5">
                                             <span className="text-[9px] font-black uppercase text-slate-400 tracking-wider">ผู้รับผิดชอบ (Assignee):</span>
                                             <span className="text-[11px] font-bold text-indigo-700 flex items-center gap-1"><HardHat size={12}/> {plotInfo?.foreman || 'ยังไม่ระบุ Foreman'}</span>
                                          </div>
                                        </td>
                                        <td className="p-4 text-xs sm:text-sm text-slate-600 font-medium">
                                          <p className="truncate max-w-[250px] mb-2">{defect.description || 'ไม่มีรายละเอียด'}</p>
                                          {imageUrls.length > 0 && (
                                            <div className="flex gap-2">
                                              {imageUrls.slice(0,2).map((url:string, i:number) => (
                                                <img key={i} src={url} onClick={() => setFullImageUrl(url)} className="w-10 h-10 object-cover rounded shadow-sm border border-slate-200 cursor-zoom-in hover:opacity-80" alt="defect" />
                                              ))}
                                              {imageUrls.length > 2 && <span className="w-10 h-10 flex items-center justify-center bg-slate-100 rounded text-[10px] font-bold text-slate-500 border border-slate-200">+{imageUrls.length - 2}</span>}
                                            </div>
                                          )}
                                        </td>
                                        <td className="p-4 pr-6 sm:pr-8 text-center">
                                          <button 
                                            onClick={() => {
                                              const p = plots.find(pl => pl.id === defect.plot_id);
                                              const t = taskTemplates.find(ta => ta.id === defect.task_template_id || ta.id === defect.task_id);
                                              if (p) {
                                                const proj = projects.find(pr => pr.name === p.project_name);
                                                if (proj) setSelectedProject(proj);
                                                setSelectedPlot(p);
                                                if (t) setSelectedTask(t);
                                                setTaskReturnView('defects'); // 🌟 แก้บัค! เซ็ตให้เวลาย้อนกลับ กลับมาหน้า Defects 🌟
                                                setView('task-progress'); // 🌟 ไปที่หน้าส่งงาน (Chat) โดยตรง 🌟
                                              }
                                            }}
                                            className="bg-blue-600 hover:bg-blue-700 text-white font-black px-4 py-2.5 rounded-xl text-xs sm:text-sm shadow-md transition-all hover:scale-105 flex items-center justify-center gap-2 mx-auto w-full"
                                          >
                                            ลุยงานนี้ <ChevronRight size={16} strokeWidth={3} />
                                          </button>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </React.Fragment>
                              );
                            });
                          })()}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}


              {/* 📊 View: Sales Kanban / Workspace */}
              {view === 'sales-dashboard' && (
                <SalesWorkspaceEntry
                  project={selectedProject}
                  projects={projects}
                  plots={plots}
                  user={loggedInUser}
                  cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '')}
                  onBack={() => { setView('dashboard'); setSelectedProject(null); }}
                  onSelectPlot={(plot: any) => {
                    const foundProj = projects.find((p: any) => p.name === plot.project_name || p.project_name === plot.project_name);
                    if (foundProj) setSelectedProject(foundProj);
                    setSelectedPlot(plot);
                    setHouseReturnView('sales-dashboard');
                    setView('house-detail');
                  }}
                />
              )}

              {/* 🗓️ View: Daily Visits Schedule */}
              {view === 'sales-daily-visits' && (
                <DailyVisitsScheduleView
                  selectedProjectName={selectedProject?.name || 'all'}
                  projects={projects}
                  plots={plots}
                  user={loggedInUser}
                  cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '')}
                  onBack={() => { setView('dashboard'); setSelectedProject(null); }}
                />
              )}

              {/* 📊 View: Sales Reports */}
              {view === 'sales-reports' && (
                <SalesReportsView project={null} viewType="reports" />
              )}
              {view === 'agent-performance' && (
                <SalesReportsView project={null} viewType="agent" />
              )}
              {/* 💡 View: Sales Strategic Report */}
              {view === 'sales-intelligence' && (
                <SalesIntelligenceView 
                  project={selectedProject} 
                  projects={projects}
                  onBack={() => { setView('dashboard'); setSelectedProject(null); }}
                />
              )}

              {/* 🏢 View: Sales Summary Table */}
              {view === 'sales-summary-table' && (
                <SalesSummaryTable
                  cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '')}
                />
              )}

              {/* 📊 View: ตารางติดตามบ้านรอโอน (Transfer Tracking Matrix) */}
              {view === 'transfer-tracking-matrix' && (
                <TransferTrackingMatrixView
                  onBack={() => { setView('dashboard'); setSelectedProject(null); }}
                  savedState={transferMatrixState}
                  onSaveState={setTransferMatrixState}
                  cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || 'default')}
                  onViewPlot={(p) => {
                    const rawPlot = p?.rawPlot || p;
                    const plotId = rawPlot?.id ?? p?.id;
                    const matchedPlot =
                      plots.find((item: any) => String(item.id) === String(plotId)) || rawPlot;
                    const projectName = matchedPlot?.project_name || p?.projectName;
                    const matchedProject = projects.find(
                      (proj: any) => proj.name === projectName || proj.project_name === projectName
                    );
                    if (matchedProject) {
                      setSelectedProject(matchedProject);
                    } else if (projectName && projectName !== '-') {
                      setSelectedProject({ name: projectName });
                    }
                    houseDetailScrollPos.current = 0;
                    setSelectedPlot(matchedPlot);
                    setActiveHouseTab('construction');
                    setHouseReturnView('transfer-tracking-matrix');
                    setView('house-detail');
                  }}
                  initialProjectName="all"
                  projects={projects}
                />
              )}

              {/* 👤 View: ลูกค้าของฉัน (My Sales Hub) */}
              {view === 'my-sales-workspace' && (
                <div className="w-full h-full">
                  <MySalesWorkspace
                    key={JSON.stringify([loggedInUser?.username, loggedInUser?.role])}
                    loadStartupData={loadSalesStartupData}
                    currentUser={loggedInUser}
                    cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '')}
                    projects={projects}
                    plots={plots}
                    initialStage={isSalesStaffRole(loggedInUser?.role) || isSales ? 'active' : 'all'}
                    onBack={() => { setView('dashboard'); setSelectedProject(null); }}
                  />
                </div>
              )}

              {/* 🎯 View: แดชบอร์ด KPI ฝ่ายขาย (Sales KPI Master Dashboard - Executive Only) */}
              {view === 'sales-kpi-master' && isSalesExecutive && (
                <div className="w-full h-full">
                  <SalesKpiMasterDashboard
                    currentUser={loggedInUser}
                    projects={projects}
                    plots={plots}
                    onBack={() => { setView('dashboard'); setSelectedProject(null); }}
                  />
                </div>
              )}

              {/* 👥 View: Lead ส่วนกลาง (CRM) */}
              {view === 'central-leads' && (
                <div className="w-full h-full">
                  <CentralLeadsView
                    embedded={true}
                    onBack={() => { setView('dashboard'); setSelectedProject(null); }}
                    visitsEnabled={true}
                    leadWorkEnabled={true}
                    workScheduleEnabled={true}
                    notificationsEnabled={true}
                    slaPreviewEnabled={true}
                    queueMonitorEnabled={true}
                    bookingEnabled={true}
                    projectSalesEnabled={true}
                    reportsEnabled={true}
                  />
                </div>
              )}

              {/* 🎁 View: Sales Promotions Management (Admin & Sales) */}
              {view === 'sales-promotions' && (isAdmin || isSales) && (
                <HousePromotionsView
                  plots={plots}
                  projects={projects}
                  selectedPlot={selectedPlot}
                  currentUserRole={currentUserRole}
                />
              )}

              {/* 📊 View: Sales Funnel & KPI Analytics */}
              {view === 'sales-funnel-analytics' && (isAdmin || isOwner || isSales) && (
                <div className="w-full h-full bg-slate-50 p-4 md:p-6 overflow-y-auto">
                  <SalesFunnelAnalytics
                    projects={projects}
                    selectedProjectName={selectedProject?.name || 'all'}
                    cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '')}
                  />
                </div>
              )}

              {/* 📑 View: Admin Docs & Utilities (ธุรการ & สาธารณูปโภค) */}
              {view === 'sales-admin-docs' && (isAdmin || isOwner || isSales) && (
                <div className="w-full h-full bg-slate-50 p-4 md:p-6 overflow-y-auto">
                  <AdminDocsManager
                    plots={plots}
                    onUpdate={fetchAllData}
                    selectedProjectName={selectedProject?.name}
                    currentUserRole={currentUserRole}
                    currentUserName={loggedInUser?.username || 'ธุรการ'}
                    focusPlotId={adminDocsFocusPlotId}
                    onClearFocusPlotId={() => setAdminDocsFocusPlotId(null)}
                    allUsers={allUsers}
                  />
                </div>
              )}

              {/* 🏡 View: Sample House Daily Inspection Logs */}
              {view === 'sales-sample-house-logs' && (isAdmin || isOwner || isSales) && (
                <div className="w-full h-full bg-slate-50 p-4 md:p-6 overflow-y-auto">
                  <SampleHouseLogsView
                    projects={projects}
                    plots={plots}
                    user={loggedInUser}
                    selectedProjectName={selectedProject?.name || 'all'}
                  />
                </div>
              )}

              {/* 🔑 View: Ailin Rental Contracts & Management Workspace */}
              {view === 'rental-contracts' && (isAdmin || isOwner || isSales) && (
                <RentalManagementWorkspace
                  projects={projects}
                  plots={plots}
                  user={loggedInUser}
                  cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '')}
                  selectedProjectName={selectedProject?.name}
                  onNavigateToAnalytics={() => setView('rental-analytics')}
                  onNavigateToAlerts={() => setView('rental-alerts')}
                />
              )}

              {/* 📊 View: Ailin Rental Portfolio Analytics & Yield */}
              {view === 'rental-analytics' && (isAdmin || isOwner || isSales) && (
                <div className="w-full h-full bg-slate-50 p-4 md:p-6 overflow-y-auto space-y-6">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2.5 bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl shadow-md">
                        <TrendingUp size={22} className="stroke-[2.5]" />
                      </div>
                      <div>
                        <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                          Rental Portfolio Analytics & Yield
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-bold">
                            ภาพรวมผลตอบแทน
                          </span>
                        </h1>
                        <p className="text-xs text-slate-500">
                          วิเคราะห์อัตราการเช่า (Occupancy Rate) • กระแสเงินสดรายเดือน • กองทุนสะสมเงินดาวน์ Rent to Own
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setView('rental-contracts')}
                        className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Key size={15} /> สัญญาเช่าทั้งหมด
                      </button>
                      <button
                        onClick={() => setView('rental-alerts')}
                        className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ShieldAlert size={15} /> แจ้งเตือนด่วน
                      </button>
                    </div>
                  </div>

                  <RentalPortfolioAnalytics
                    projectName={selectedProject?.name || 'all'}
                    cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '')}
                  />
                </div>
              )}

              {/* 🚨 View: Ailin Rental Alerts & Expiry */}
              {view === 'rental-alerts' && (isAdmin || isOwner || isSales) && (
                <div className="w-full h-full bg-slate-50 p-4 md:p-6 overflow-y-auto space-y-6">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2.5 bg-gradient-to-br from-rose-500 to-rose-700 text-white rounded-2xl shadow-md">
                        <ShieldAlert size={22} className="stroke-[2.5]" />
                      </div>
                      <div>
                        <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                          Rental Alerts & Expiry Monitoring
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-bold">
                            ศูนย์แจ้งเตือน
                          </span>
                        </h1>
                        <p className="text-xs text-slate-500">
                          ระบบตรวจจับสัญญาจะหมดอายุ 30/60 วัน และค้างชำระค่าเช่ารายงวด
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setView('rental-contracts')}
                        className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Key size={15} /> สัญญาเช่าทั้งหมด
                      </button>
                      <button
                        onClick={() => setView('rental-analytics')}
                        className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <TrendingUp size={15} className="text-blue-600" /> วิเคราะห์พอร์ต
                      </button>
                    </div>
                  </div>

                  <RentalAlertsWidget 
                    projectName={selectedProject?.name || 'all'} 
                    cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '')}
                    onOpenContractAction={(contractId, plotId, leadId) => {
                      setView('rental-contracts');
                    }}
                    onOpenPaymentLedger={(contractId, plotId, leadId) => {
                      setView('rental-contracts');
                    }}
                  />
                </div>
              )}

              {/* 🗺️ View: Project Detail & Map Builder */}
              {view === 'project-detail' && selectedProject && (
                <MapVisualizer
                  loading={loading}
                  view={view} setView={setView} selectedProject={selectedProject}
                  isAdmin={isAdmin} currentUserRole={currentUserRole} isMobileLayout={isMobileLayout}
                  isEditMapMode={isEditMapMode} setIsEditMapMode={setIsEditMapMode}
                  gridCols={gridCols} setGridCols={setGridCols} gridRows={gridRows} setGridRows={setGridRows}
                  mapZoom={mapZoom} handleZoomIn={handleZoomIn} handleZoomOut={handleZoomOut} handleZoomReset={handleZoomReset}
                  mapTool={mapTool} setMapTool={setMapTool} mapSelectedPlot={mapSelectedPlot} setMapSelectedPlot={setMapSelectedPlot}
                  plots={plots} isSubmitting={isSubmitting} handleSaveMap={handleSaveMap}
                  mapGrid={mapGrid} getAdjacency={getAdjacency} handleMouseDown={handleMouseDown}
                  handleMouseEnter={handleMouseEnter} handleMouseUp={handleMouseUp}
                  setSelectedPlot={setSelectedPlot} setSelectedTask={setSelectedTask} setTaskReturnView={setTaskReturnView}
                  plotBounds={plotBounds} getPlotOverallStatus={getPlotOverallStatus}
                  allUpdatesRecord={allUpdatesRecord} defects={defects} taskTemplates={taskTemplates} assignments={assignments}
                  searchTask={searchTask} setSearchTask={setSearchTask}
                  schedules={schedules} taskDates={taskDates}
                  plotsActiveToday={plotsActiveToday} plotsHandoverActiveToday={plotsHandoverActiveToday} searchPlot={searchPlot} setSearchPlot={setSearchPlot}
                  filterForeman={filterForeman} setFilterForeman={setFilterForeman} foremenList={foremenList}
                  displayPlots={displayPlots} handleDeletePlot={handleDeletePlot} handleEditPlot={handleEditPlot} handleMarkPlot={handleMarkPlot}
                  handleLegacyProjectComplete={handleLegacyProjectComplete}
                  handleLegacyProjectUndoTransfer={handleLegacyProjectUndoTransfer}
                  handleTogglePlotCompleted={handleTogglePlotCompleted}
                  houseTypes={houseTypes}
                  setIsPresentationOpen={setIsPresentationOpen} setCurrentSlideIndex={setCurrentSlideIndex}
                />
              )}


              {/* 📋 LEVEL 3: House Detail */}
              {view === 'house-detail' && selectedPlot && (
                <HouseDetailView
                  key={actorScopeKey}
                  setSelectedDefect={setSelectedDefect} setDefectReturnView={setDefectReturnView}
                  loading={loading}
                  view={view} setView={setView} selectedPlot={selectedPlot} selectedProject={selectedProject}
                  isMobileLayout={isMobileLayout} plotPlanStart={plotPlanStart} plotPlanEnd={plotPlanEnd}
                  daysElapsed={daysElapsed} totalPlannedDays={totalPlannedDays} daysRemaining={daysRemaining}
                  isSummaryDelayed={isSummaryDelayed} isProjectPlanner={isProjectPlanner}
                  setCopyModalOpen={setCopyModalOpen} handleSaveAllSchedules={handleSaveAllSchedules}
                  isSubmitting={isSubmitting} houseTypes={houseTypes} taskTemplates={taskTemplates}
                  getTaskStatus={getTaskStatus} latestUpdatesMap={latestUpdatesMap} schedules={schedules}
                  scheduleInputs={scheduleInputs}

                  isUploadingLayer={isUploadingLayer} setSelectedTask={setSelectedTask} setDefectModal={setDefectModal}
                  setTaskReturnView={setTaskReturnView}
                  setAssignModal={setAssignModal} simulatedStatus={simulatedStatus} editingHouseType={editingHouseType}
                  currentUserRole={currentUserRole}
                  currentUserId={loggedInUser?.id} currentAuthUserId={loggedInUser?.authUserId}
                  captureActorScope={captureActorScope}
                  totalChartDays={totalChartDays} timeMarkers={timeMarkers} todayTs={todayTs}
                  chartStart={chartStart} chartEnd={chartEnd} getChartLeft={getChartLeft} getChartWidth={getChartWidth}
                  assignments={assignments} taskDates={taskDates} setUpdates={setUpdates} setProgressValue={setProgressValue}
                  isAdmin={isAdmin} isProcurement={isProcurement} setScheduleInputs={setScheduleInputs} allUpdatesRecord={allUpdatesRecord}
                  handleTogglePlotCompleted={handleTogglePlotCompleted}
                  handleForceCompleteAllTasks={handleForceCompleteAllTasks}
                  getPlotOverallStatus={getPlotOverallStatus} handleUploadOverviewImage={handleUploadOverviewImage}
                  togglePlotSaleStatus={togglePlotSaleStatus} materialRequests={materialRequests} materialReceipts={materialReceipts}
                  setMaterialRequests={setMaterialRequests} setMaterialReceipts={setMaterialReceipts}
                  defects={defects} setDefects={setDefects} contractors={contractors}
                  activeHouseTab={activeHouseTab} setActiveHouseTab={setActiveHouseTab}
                  fetchAllData={fetchAllData} resetHandoverCycle={resetHandoverCycle} updateInspectionRound={updateInspectionRound}
                  showAlert={showAlert} showToast={showToast}
                  isOwner={isOwner}
                  foremenList={foremenList}
                  currentUserName={loggedInUser?.username || loggedInUser?.name || currentUserRole}
                />
              )}


              {/* 🚀 LEVEL 4: Task Progress */}
              {view === 'task-progress' && selectedTask && (
                <TaskProgressView
                  view={view} setView={setView} taskReturnView={taskReturnView}
                  isMobileLayout={isMobileLayout} selectedTask={selectedTask} selectedPlot={selectedPlot}
                  setProgressValue={setProgressValue} progressValue={progressValue} isSending={isSending}
                  setFullImageUrl={setFullImageUrl} handleDeleteUpdate={handleDeleteUpdate}
                  setExportModalOpen={setExportModalOpen}
                  isProjectPlanner={isProjectPlanner}
                  isAdmin={isAdmin} currentUserRole={currentUserRole} updates={updates} setUpdates={setUpdates}
                  inputText={inputText} setInputText={setInputText}
                  selectedFiles={selectedFiles} setSelectedFiles={setSelectedFiles}

                  isTaskCompleted={isTaskCompleted} handleOpenExportModal={handleOpenExportModal}
                  setDefectModal={setDefectModal} defects={defects} loggedInUser={loggedInUser}
                  isLockedForForeman={isLockedForForeman} isSiteEngineer={isSiteEngineer}
                  isPendingSE={isPendingSE} handleReviewAction={handleReviewAction} isQC={isQC}
                  isPendingQC={isPendingQC} isProcurement={isProcurement} isOwner={isOwner}
                  handleSendPost={handleSendPost} 
                  handleAdminUndoLatest={handleAdminUndoLatest}
                  handleAdminResetToZero={handleAdminResetToZero}
                  isWorkerPresent={isWorkerPresent}
                  setIsWorkerPresent={setIsWorkerPresent}
                  isForeman={isForeman}
                  houseRegReadiness={houseRegReadiness}
                  houseRegSlotFiles={houseRegSlotFiles}
                  onSelectHouseRegSlotFile={handleSelectHouseRegSlotFile}
                  onRemoveHouseRegSlotFile={handleRemoveHouseRegSlotFile}
                />
              )}
              {/* 🛠️ LEVEL 4: Defect Progress */}
              {view === 'defect-progress' && selectedDefect && (
                <DefectProgressView
                  view={view} setView={setView} defectReturnView={defectReturnView}
                  isMobileLayout={isMobileLayout} selectedDefect={selectedDefect} selectedPlot={selectedPlot}
                  setProgressValue={setProgressValue} progressValue={progressValue} isSending={isSending}
                  setFullImageUrl={setFullImageUrl} handleDeleteDefectUpdate={handleDeleteDefectUpdate}
                  setExportModalOpen={setExportModalOpen}
                  isProjectPlanner={isProjectPlanner}
                  isAdmin={isAdmin} currentUserRole={currentUserRole} updates={updates} setUpdates={setUpdates}
                  inputText={inputText} setInputText={setInputText}
                  selectedFiles={selectedFiles} setSelectedFiles={setSelectedFiles}

                  isTaskCompleted={activeDefect?.progress === 100} handleOpenExportModal={handleOpenExportModal}
                  defects={defects} loggedInUser={loggedInUser}
                  isLockedForForeman={isLockedForDefectForeman} isSiteEngineer={isSiteEngineer}
                  isPendingSE={isPendingSE} handleReviewAction={handleReviewAction} isQC={isQC}
                  isPendingQC={isPendingQC} isProcurement={isProcurement} isOwner={isOwner}
                  handleSendPost={handleSendDefectPost} 
                  handleAdminUndoLatest={handleDefectAdminUndoLatest}
                  handleAdminResetToZero={handleDefectAdminResetToZero}
                />
              )}

              {view === 'billing-queue' && (isAdmin || isProcurement || isOwner) && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <BillingQueueView
                    key={actorScopeKey}
                    billingData={billingData}
                    setBillingData={setBillingData}
                    loading={loadingBilling}
                    onRefresh={fetchBillingData}
                    allUpdatesRecord={allUpdatesRecord}
                    showAlert={showAlert}
                    showToast={showToast}
                    currentUserRole={loggedInUser?.role || ''}
                    onExportClick={handleOpenBillingExport}
                  />
                </div>
              )}

              {/* 🏢 View: Procurement Dashboard */}
              {view === 'procurement-dashboard' && (isAdmin || isProcurement || isOwner) && (
                <ProcurementDashboard
                  loggedInUser={loggedInUser}
                  projects={projects}
                  plots={plots}
                  taskTemplates={taskTemplates}
                  assignments={assignments}
                  contractors={contractors}
                  fetchAllData={fetchAllData}
                />
              )}
              {view === 'procurement-contractors' && (isAdmin || isProcurement || isOwner) && (
                <ContractorManagement
                  projects={projects}
                  plots={plots}
                  taskTemplates={taskTemplates}
                  loggedInUser={loggedInUser}
                  isMobileLayout={isMobileLayout}
                  onBackToDashboard={() => { setView('dashboard'); setSelectedProject(null); }}
                  onGlobalRefresh={async () => { await fetchAllData(); }}
                />
              )}

              {view === 'store-dashboard' && (isStore || isAdmin) && (
                <div className="animate-in slide-in-from-bottom duration-300 mx-auto mt-4 sm:mt-8 px-4 sm:px-0">
                  <button onClick={() => { setView('dashboard'); setSelectedProject(null); }} className="mb-4 sm:mb-6 text-xs sm:text-base font-bold text-blue-600 flex items-center gap-1.5">← {isMobileLayout ? 'BACK' : 'BACK TO DASHBOARD'}</button>
                  <MaterialStoreDashboard 
                    captureActorScope={captureActorScope}
                    view={view}
                    materialRequests={materialRequests}
                    plots={plots}
                    taskTemplates={taskTemplates}
                    projects={projects}
                    loggedInUser={loggedInUser}
                    setMaterialRequests={setMaterialRequests}
                    materialReceipts={materialReceipts}
                    setMaterialReceipts={setMaterialReceipts}
                  />
                </div>
              )}

              {/* 🌟 2. ADMIN FORMS: USERS 🌟 */}
              {view === 'admin-users' && isAdmin && canManageAccounts && (
                <AdminUsersView
                  setView={setView}
                  setSelectedProject={setSelectedProject}
                  isMobileLayout={isMobileLayout}
                  newUser={newUser}
                  setNewUser={setNewUser}
                  isSubmitting={isSubmitting}
                  handleAddUser={handleAddUser}
                  allUsers={allUsers}
                  handleEditUsername={handleEditUsername}
                  handleEditPassword={handleEditPassword}
                  handleDeleteUser={handleDeleteUser}
                />
              )}
              {/* 🌟 ADMIN: ตั้งค่า 2.5D แบบรายงวดงาน (Task-Driven 2.5D Config) 🌟 */}
              {view === 'admin-visualizer' && isAdmin && (
                <AdminVisualizerView
                  setView={setView}
                  setSelectedProject={setSelectedProject}
                  houseTypes={houseTypes}
                  taskTemplates={taskTemplates}
                  editingHouseType={editingHouseType}
                  setEditingHouseType={setEditingHouseType}
                  visualConfig={visualConfig}
                  setVisualConfig={setVisualConfig}
                  simulatedStatus={simulatedStatus}
                  setSimulatedStatus={setSimulatedStatus}
                  isSubmitting={isSubmitting}
                  isUploadingLayer={isUploadingLayer}
                  handleSave25DConfig={handleSave25DConfig}
                  handleUploadSlot={handleUploadSlot}
                  activeView={activeView}
                />
              )}
              {/* 🌟 หน้าจอ QC Performance Dashboard 🌟 */}
              {view === 'qc-performance' && (
                <QCPerformanceDashboard />
              )}
              {/* 🌟 หน้าจอ ADMIN: กำหนดราคาขาย (PLOT PRICING) 🌟 */}
              {view === 'admin-pricing' && isAdmin && (
                <AdminPlotPricing 
                  projects={projects} 
                  plots={plots} 
                  fetchAllData={fetchAllData} 
                />
              )}

              {/* 🌟 หน้าจอ ADMIN: จัดการแบบบ้าน (HOUSE TYPES) 🌟 */}
              {view === 'admin-house-types' && isAdmin && (
                <AdminHouseTypesView
                  setView={setView}
                  setSelectedProject={setSelectedProject}
                  isEditingType={isEditingType}
                  setIsEditingType={setIsEditingType}
                  houseTypeForm={houseTypeForm}
                  setHouseTypeForm={setHouseTypeForm}
                  houseTypes={houseTypes}
                  isSubmitting={isSubmitting}
                  handleSaveHouseType={handleSaveHouseType}
                />
              )}
              {view === 'admin-tasks' && isAdmin && (
                <AdminTasksView
                  setView={setView}
                  setSelectedProject={setSelectedProject}
                  editingTaskHouseId={editingTaskHouseId}
                  setEditingTaskHouseId={setEditingTaskHouseId}
                  houseTypes={houseTypes}
                  taskTemplates={taskTemplates}
                  taskForm={taskForm}
                  setTaskForm={setTaskForm}
                  isEditingTask={isEditingTask}
                  setIsEditingTask={setIsEditingTask}
                  isSubmitting={isSubmitting}
                  handleSaveTask={handleSaveTask}
                  handleDeleteTask={handleDeleteTask}
                  handleToggleProgressCounted={handleToggleProgressCounted}
                  handleOpenExclusionModal={handleOpenExclusionModal}
                  copySourceHouseId={copySourceHouseId}
                  setCopySourceHouseId={setCopySourceHouseId}
                  handleCopyTasks={handleCopyTasks}
                />
              )}
              {/* 🌟 3. ADMIN FORMS: PROJECTS 🌟 */}
              {view === 'admin-demo-projects' && isAdmin && (
                <AdminDemoProjects
                  key={loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username}
                  isAdmin={isAdmin}
                  isMobileLayout={isMobileLayout}
                  currentUserRole={currentUserRole}
                  referenceProjects={projects}
                  referencePlots={plots}
                  houseTypes={houseTypes}
                  foremenList={foremenList}
                  onDirtyChange={(isDirty) => { demoDirtyRef.current = isDirty; }}
                  onBack={() => { demoDirtyRef.current = false; setView('dashboard'); setSelectedProject(null); }}
                />
              )}
              {view === 'admin-project' && isAdmin && (
                <AdminProjectView
                  setView={setView}
                  setSelectedProject={setSelectedProject}
                  isMobileLayout={isMobileLayout}
                  newProjectName={newProjectName}
                  setNewProjectName={setNewProjectName}
                  isNewProjectExternal={isNewProjectExternal}
                  setIsNewProjectExternal={setIsNewProjectExternal}
                  isSubmitting={isSubmitting}
                  handleAddProject={handleAddProject}
                />
              )}

              {/* 🌟 4. ADMIN FORMS: PLOTS 🌟 */}
              {view === 'admin-plot' && isAdmin && (
                <AdminPlotView
                  setView={setView}
                  setSelectedProject={setSelectedProject}
                  selectedProject={selectedProject}
                  projects={projects}
                  plots={plots}
                  batchPlots={batchPlots}
                  setBatchPlots={setBatchPlots}
                  houseTypes={houseTypes}
                  foremenList={foremenList}
                  isSubmitting={isSubmitting}
                  handleDownloadTemplate={handleDownloadTemplate}
                  handleImportExcel={handleImportExcel}
                  handleAddPlot={handleAddPlot}
                  fetchAllData={fetchAllData}
                />
              )}
              </>
              )}

              {/* Load on first visit, then retain filters through navigation. */}
              <div className={!loadingView && view === 'sales-dashboard-excel' ? 'block h-full' : 'hidden'}>
                {(hasOpenedSalesDashboard || view === 'sales-dashboard-excel') && (
                <SalesDashboardExcelStyle
                  key={JSON.stringify([loggedInUser?.username, loggedInUser?.role])}
                  dataRevision={salesDataRevision}
                  isActive={!loadingView && view === 'sales-dashboard-excel'}
                  isAdmin={isAdmin}
                  cacheUserScope={String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '')}
                  project={null}
                  onViewDefects={(plot: any) => {
                    const foundProj = projects.find((p: any) => p.name === plot.project_name || p.project_name === plot.project_name);
                    if (foundProj) setSelectedProject(foundProj);
                    setSelectedPlot(plot);
                    setActiveHouseTab('handover');
                    setHouseReturnView('sales-dashboard-excel');
                    setView('house-detail');
                  }}
                />
                )}
              </div>

            </div>
          </main>

          {/* 📱 Mobile Bottom Navigation */}
          {isMobileLayout && (
            <nav className="bg-white border-t border-slate-200 p-2 fixed bottom-0 left-[14px] right-[14px] rounded-b-[2rem] z-[100] shadow-[0_-10px_40px_rgba(0,0,0,0.1)] flex justify-around">
              {/* 📜 ปุ่มแรกบนมือถือ: ฟีดรวม */}
              {(isAdmin || isOwner || isProjectPlanner) && (
                <button onClick={() => { setSelectedProject(null); setView('global-feed'); }} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'global-feed' ? 'text-blue-600' : 'text-slate-400'}`}>
                  <ClipboardList size={20} className={activeView === 'global-feed' ? 'fill-blue-100' : ''} />
                  <span className="text-[9px] font-black mt-1">ฟีดรวม</span>
                </button>
              )}
              {(isStore || isAdmin) && (
                <button onClick={() => setView('store-dashboard')} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'store-dashboard' ? 'text-blue-600' : 'text-slate-400'}`}>
                  <FolderOpen size={20} className={activeView === 'store-dashboard' ? 'fill-blue-100' : ''} />
                  <span className="text-[9px] font-black mt-1">สโตร์</span>
                </button>
              )}
              <button onClick={() => { setView('dashboard'); setSelectedProject(null); }} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'dashboard' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}>
                <Home size={20} className={activeView === 'dashboard' ? 'fill-blue-100' : ''} />
                <span className="text-[9px] font-black mt-1">หน้าหลัก</span>
              </button>
              {(isAdmin || isProjectPlanner) && (
                <button onClick={() => setView('master-gantt')} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'master-gantt' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}>
                  <Grid size={20} className={activeView === 'master-gantt' ? 'fill-blue-100' : ''} />
                  <span className="text-[9px] font-black mt-1">Gantt</span>
                </button>
              )}
              {(isAdmin || isProjectPlanner || isOwner) && (
                <button onClick={() => setView('planner-scoring')} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'planner-scoring' ? 'text-amber-600' : 'text-slate-400 hover:text-slate-600'}`}>
                  <Award size={20} className={activeView === 'planner-scoring' ? 'fill-amber-100' : ''} />
                  <span className="text-[9px] font-black mt-1">คะแนนแผน</span>
                </button>
              )}
              {(isProjectPlanner || isSiteEngineer) && !isAdmin && !isOwner && !isSales && (
                <button onClick={() => { setSelectedProject(null); setView('transfer-tracking-matrix'); }} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'transfer-tracking-matrix' ? 'text-[#d4af37]' : 'text-slate-400 hover:text-slate-600'}`}>
                  <FileSpreadsheet size={20} className={activeView === 'transfer-tracking-matrix' ? 'fill-[#d4af37]/20' : ''} />
                  <span className="text-[9px] font-black mt-1">บ้านรอโอน</span>
                </button>
              )}
              {(isAdmin || isOwner || isSiteEngineer || isForeman || isProjectPlanner) && (
                <button onClick={() => { setView('foreman-workspace'); setSelectedProject(null); }} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'foreman-workspace' ? 'text-amber-600' : 'text-slate-400 hover:text-slate-600'}`}>
                  <HardHat size={20} className={activeView === 'foreman-workspace' ? 'fill-amber-100' : ''} />
                  <span className="text-[9px] font-black mt-1">โฟร์แมน</span>
                </button>
              )}
              {(isAdmin || isProjectPlanner || isQC || isSiteEngineer || isOwner || isForeman) && (
                <button onClick={() => { setView('reports'); setSelectedProject(null); }} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'reports' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}>
                  <PieChart size={20} className={activeView === 'reports' ? 'fill-blue-100' : ''} />
                  <span className="text-[9px] font-black mt-1">รายงาน</span>
                </button>
              )}
              {(isAdmin || isOwner || isProjectPlanner || isQC || isSiteEngineer || isProcurement) && (
                <button onClick={() => setView('qc-performance')} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'qc-performance' ? 'text-rose-600' : 'text-slate-400 hover:text-slate-600'}`}>
                  <ShieldAlert size={20} className={activeView === 'qc-performance' ? 'fill-rose-100' : ''} />
                  <span className="text-[9px] font-black mt-1">QC</span>
                </button>
              )}
              {(isAdmin || isProcurement || isOwner) && (
                <button onClick={() => setView('procurement-contractors')} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'procurement-contractors' ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-600'}`}>
                  <Wrench size={20} className={activeView === 'procurement-contractors' ? 'fill-emerald-100' : ''} />
                  <span className="text-[9px] font-black mt-1">ช่าง/สัญญา</span>
                </button>
              )}
              {(isAdmin || isProcurement) && (
                <>
                  <button onClick={() => setView('billing-queue')} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'billing-queue' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-600'}`}>
                    <FileSpreadsheet size={20} className={activeView === 'billing-queue' ? 'fill-indigo-100' : ''} />
                    <span className="text-[9px] font-black mt-1">คิวเบิก</span>
                  </button>
                  <button onClick={() => setView('procurement-dashboard')} className={`flex flex-col items-center p-2 rounded-xl w-16 ${activeView === 'procurement-dashboard' ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-600'}`}>
                    <Users size={20} className={activeView === 'procurement-dashboard' ? 'fill-emerald-100' : ''} />
                    <span className="text-[9px] font-black mt-1">ระบุช่าง</span>
                  </button>
                </>
              )}
              {(isAdmin || isOwner || isSales) && (
                <button onClick={() => setShowMobileSalesMenu(true)} className={`flex flex-col items-center p-2 rounded-xl w-16 ${['sales-dashboard-excel', 'sales-dashboard', 'sales-daily-visits', 'sales-reports', 'sales-summary-table', 'transfer-tracking-matrix', 'sales-promotions', 'agent-performance', 'sales-intelligence'].includes(activeView) ? 'text-[#d4af37]' : 'text-slate-400 hover:text-slate-600'}`}>
                  <Building2 size={20} className={['sales-dashboard-excel', 'sales-dashboard', 'sales-daily-visits', 'sales-reports', 'sales-summary-table', 'transfer-tracking-matrix', 'sales-promotions', 'agent-performance', 'sales-intelligence'].includes(activeView) ? 'fill-[#d4af37]/20' : ''} />
                  <span className="text-[9px] font-black mt-1">ฝ่ายขาย</span>
                </button>
              )}
              <button onClick={() => handleLogout()} className="flex flex-col items-center p-2 rounded-xl w-16 text-rose-600 hover:bg-rose-50">
                <LogOut size={20} className="fill-rose-100" />
                <span className="text-[9px] font-black mt-1">ออกระบบ</span>
              </button>
            </nav>
          )}
        </div>
      </div>
      
      {/* 📱 Mobile Sales Menu Action Sheet */}
      {showMobileSalesMenu && (
        <div className="fixed inset-0 z-[600] bg-black/60 backdrop-blur-sm flex items-end animate-in fade-in duration-200" onClick={() => setShowMobileSalesMenu(false)}>
          <div className="bg-white w-full rounded-t-[2.5rem] p-8 pb-12 animate-in slide-in-from-bottom-full duration-300 shadow-[0_-20px_50px_rgba(0,0,0,0.2)]" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-2xl font-black text-slate-800 uppercase italic">Sales & CRM</h3>
              <button onClick={() => setShowMobileSalesMenu(false)} className="p-3 bg-slate-100 text-slate-500 rounded-full hover:bg-slate-200 transition-colors">
                <X size={20} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <button onClick={() => { setView('my-sales-workspace'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'my-sales-workspace' ? 'border-[#d4af37] bg-[#d4af37]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                <User size={28} className="text-[#d4af37] mb-3" />
                <span className="text-xs font-bold text-slate-700 text-center">ลูกค้าของฉัน<br/>(My Leads)</span>
              </button>
              <button onClick={() => { setView('central-leads'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'central-leads' ? 'border-[#d4af37] bg-[#d4af37]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                <Users size={28} className="text-[#d4af37] mb-3" />
                <span className="text-xs font-bold text-slate-700 text-center">Lead ส่วนกลาง<br/>(CRM)</span>
              </button>
              <button onClick={() => { setView('sales-daily-visits'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'sales-daily-visits' ? 'border-[#d4af37] bg-[#d4af37]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                <CalendarDays size={28} className="text-[#d4af37] mb-3" />
                <span className="text-xs font-bold text-slate-700 text-center">ตารางนัด<br/>เข้าชม (Visits)</span>
              </button>
              <button onClick={() => { setView('sales-dashboard-excel'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'sales-dashboard-excel' ? 'border-[#d4af37] bg-[#d4af37]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                <BarChartHorizontal size={28} className="text-[#d4af37] mb-3" />
                <span className="text-xs font-bold text-slate-700 text-center">Dashboard<br/>(Excel)</span>
              </button>
              <button onClick={() => { setView('sales-dashboard'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'sales-dashboard' ? 'border-[#d4af37] bg-[#d4af37]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                <LayoutDashboard size={28} className="text-[#d4af37] mb-3" />
                <span className="text-xs font-bold text-slate-700 text-center">ระบบฝ่ายขาย<br/>(Kanban)</span>
              </button>
              <button onClick={() => { setView('sales-reports'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'sales-reports' ? 'border-[#d4af37] bg-[#d4af37]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                <TrendingUp size={28} className="text-[#d4af37] mb-3" />
                <span className="text-xs font-bold text-slate-700 text-center">รายงาน<br/>สรุปยอด</span>
              </button>
              <button onClick={() => { setView('sales-summary-table'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'sales-summary-table' ? 'border-[#d4af37] bg-[#d4af37]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                <Building2 size={28} className="text-[#d4af37] mb-3" />
                <span className="text-xs font-bold text-slate-700 text-center">ตารางสรุป<br/>ฝั่งขาย</span>
              </button>
              <button onClick={() => { setView('transfer-tracking-matrix'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'transfer-tracking-matrix' ? 'border-[#166534] bg-[#166534]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                <FileSpreadsheet size={28} className="text-[#166534] mb-3" />
                <span className="text-xs font-bold text-slate-700 text-center">ตารางติดตาม<br/>บ้านรอโอน</span>
              </button>
              {(isAdmin || isSales) && (
                <button onClick={() => { setView('sales-promotions'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'sales-promotions' ? 'border-[#d4af37] bg-[#d4af37]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                  <Gift size={28} className="text-[#d4af37] mb-3" />
                  <span className="text-xs font-bold text-slate-700 text-center">ของแถม<br/>โครงการ</span>
                </button>
              )}
              <button onClick={() => { setView('agent-performance'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'agent-performance' ? 'border-[#d4af37] bg-[#d4af37]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                <Users size={28} className="text-[#d4af37] mb-3" />
                <span className="text-xs font-bold text-slate-700 text-center">สรุปผลงาน<br/>เซลล์</span>
              </button>
              <button onClick={() => { setView('sales-intelligence'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'sales-intelligence' ? 'border-[#d4af37] bg-[#d4af37]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                <Lightbulb size={28} className="text-[#d4af37] mb-3" />
                <span className="text-xs font-bold text-slate-700 text-center">Strategic<br/>Report</span>
              </button>
              {isSalesExecutive && (
                <button onClick={() => { setView('sales-kpi-master'); setShowMobileSalesMenu(false); }} className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all ${activeView === 'sales-kpi-master' ? 'border-[#d4af37] bg-[#d4af37]/10' : 'border-slate-100 bg-slate-50 hover:border-slate-200'}`}>
                  <Award size={28} className="text-[#d4af37] mb-3" />
                  <span className="text-xs font-bold text-slate-700 text-center">แดชบอร์ด<br/>KPI</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {editPlotModal.isOpen && (
        <div className="absolute inset-0 z-[600] bg-black/40 backdrop-blur-xl flex items-center justify-center p-4 fixed transition-all">
          <div className="bg-white rounded-[2rem] shadow-2xl max-w-sm w-full p-6 space-y-5 animate-in zoom-in-95 duration-200">
            <div>
              <h3 className="text-xl font-black text-slate-800 italic uppercase flex items-center gap-2"><Settings className="text-blue-600" /> Edit Plot Info</h3>
              <p className="text-sm text-slate-500 font-bold">แก้ไขข้อมูลแปลง: {editPlotModal.plot?.id}</p>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-black text-slate-500 mb-1 uppercase tracking-widest">รหัสแปลง</label>
                <input type="text" value={editPlotModal.id} onChange={(e) => setEditPlotModal({ ...editPlotModal, id: e.target.value.toUpperCase() })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-black text-blue-600 outline-none focus:border-blue-500 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-black text-slate-500 mb-1 uppercase tracking-widest">แบบบ้าน</label>
                <select value={editPlotModal.house_type_id} onChange={(e) => setEditPlotModal({ ...editPlotModal, house_type_id: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold outline-none focus:border-blue-500 text-slate-700">
                  {houseTypes.map(type => <option key={type.id} value={type.id}>{type.type_name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-black text-slate-500 mb-1 uppercase tracking-widest">โฟร์แมน</label>
                <select value={editPlotModal.foreman_name} onChange={(e) => setEditPlotModal({ ...editPlotModal, foreman_name: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold outline-none focus:border-blue-500 text-slate-700">
                  <option value="">-- เลือกโฟร์แมน --</option>
                  {foremenList.map(f => <option key={f.id} value={f.username}>{f.username}</option>)}
                </select>
              </div>
            </div>
            <div className="flex gap-3 w-full mt-2">
              <button onClick={() => setEditPlotModal({ ...editPlotModal, isOpen: false })} className="flex-1 bg-slate-100 text-slate-600 font-bold py-3.5 rounded-xl hover:bg-slate-200">ยกเลิก</button>
              <button onClick={handleUpdatePlot} disabled={isSubmitting} className="flex-1 bg-blue-600 text-white font-bold py-3.5 rounded-xl hover:bg-blue-700 flex justify-center items-center gap-2">
                {isSubmitting ? <Loader2 className="animate-spin" size={16} /> : 'บันทึกแก้ไข'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 🔴 DEFECT MODAL (Punch List) - แบบแนบรูปได้ */}
      {defectModal.isOpen && (
        <div className="fixed inset-0 z-[9999] bg-slate-900/70 backdrop-blur-sm flex justify-center items-center p-4 sm:p-0">
          <div className="bg-white rounded-2xl sm:rounded-[2rem] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col h-[85vh] sm:max-h-[85vh] animate-in zoom-in-95 duration-200 border border-slate-100">

            {/* ส่วนหัว */}
            <div className="bg-gradient-to-r from-rose-600 to-rose-700 p-4 sm:p-6 flex justify-between items-center text-white shrink-0 shadow-sm">
              <div>
                <h3 className="font-black text-lg sm:text-xl flex items-center gap-2 tracking-tight"><ShieldAlert size={22} /> รายการ Defect / แจ้งซ่อม</h3>
                <p className="text-rose-100 text-xs sm:text-sm font-bold mt-1 tracking-widest">แปลง: {defectModal.plotId} | งาน: {defectModal.task?.task_name}</p>
              </div>
              <button onClick={() => { defectFiles.forEach(f => { if (f?.previewUrl) URL.revokeObjectURL(f.previewUrl); }); setDefectModal({ isOpen: false, task: null, plotId: '' }); setDefectFiles([]); setNewDefectText(''); }} className="p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors text-white"><X size={20} /></button>
            </div>

            {/* รายการ Defect */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50 space-y-3 custom-scrollbar">
              {defects.filter(d => d.plot_id === defectModal.plotId && d.task_id === defectModal.task?.id).length === 0 ? (
                <div className="text-center text-slate-400 py-12 font-bold flex flex-col items-center">
                  <CheckCircle size={44} className="text-slate-300 mb-3 opacity-60" />
                  🎉 สภาพเนื้องานเรียบร้อยดี<br /><span className="text-xs text-slate-400 font-medium mt-1">ยังไม่มีรายการแจ้งซ่อมในหน้านี้</span>
                </div>
              ) : (
                defects.filter(d => d.plot_id === defectModal.plotId && d.task_id === defectModal.task?.id).map(defect => (
                  <div key={defect.id} className={`p-3.5 sm:p-4 rounded-2xl border ${defect.status === 'pending' ? 'bg-white border-rose-200 shadow-sm' : 'bg-emerald-50/60 border-emerald-200'}`}>
                    <div className="flex justify-between items-start gap-2 mb-2">
                      <span className={`font-bold text-sm sm:text-base leading-snug pr-2 ${defect.status === 'pending' ? 'text-slate-800' : 'text-slate-500 line-through'}`}>{defect.description || 'ไม่มีคำอธิบาย'}</span>
                      <span className={`text-[10px] sm:text-xs font-black px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0 ${defect.status === 'pending' ? 'bg-rose-100 text-rose-600' : 'bg-emerald-100 text-emerald-700'}`}>
                        {defect.status === 'pending' ? 'รอแก้ไข' : '✅ แก้แล้ว'}
                      </span>
                    </div>

                    {/* รูปภาพ Defect ถ้ามี */}
                    {defect.image_url && (() => {
                      const dImages = defect.image_url.split(',').filter((u: string) => u.trim() !== '');
                      if (dImages.length === 0) return null;
                      return (
                        <div className="mb-3">
                          {dImages.length > 1 && (
                            <div className="text-[10px] sm:text-xs font-bold text-slate-500 mb-1.5 flex items-center gap-1">
                              <Camera size={13} className="text-slate-400" />
                              <span>รูปภาพประกอบ ({dImages.length} รูป)</span>
                            </div>
                          )}
                          <div className={`grid gap-2 ${dImages.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                            {dImages.map((url: any, i: any) => (
                              <img key={i} src={url.trim()} loading="lazy" onClick={() => setFullImageUrl(url.trim())} className="w-full aspect-video object-cover rounded-xl cursor-zoom-in border border-slate-100 shadow-sm hover:opacity-90" alt="Defect" />
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    <div className="flex justify-between items-center text-[10px] sm:text-xs text-slate-500 mt-2 border-t border-slate-100 pt-2.5">
                      <span className="flex items-center gap-1 font-bold text-slate-400"><HardHat size={12} /> ผู้แจ้ง: {defect.reported_by}</span>
                      {defect.status === 'pending' && ['QC', 'Foreman', 'Site Engineer', 'Project Engineer', 'Admin'].includes(currentUserRole) && (
                        <button onClick={async () => {
                          await supabase.from('defects').update({ status: 'resolved' }).eq('id', defect.id);
                          const { data } = await supabase.from('defects').select('*'); setDefects(data || []);
                        }} className="bg-emerald-500 hover:bg-emerald-600 text-white px-3 py-1.5 rounded-lg font-bold transition-colors shadow-sm flex items-center gap-1">
                          <CheckCircle size={14} /> ซ่อมเสร็จแล้ว
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* ช่องพิมพ์และแนบรูป */}
            {['QC', 'Foreman', 'Site Engineer', 'Project Engineer', 'Admin'].includes(currentUserRole) && (
              <div className="p-3 sm:p-4 border-t border-slate-200 bg-white shrink-0">
                {/* โซนแสดงรูปที่เลือก */}
                {defectFiles.length > 0 && (
                  <div className="flex flex-col mb-2">
                    <div className="flex items-center justify-between text-[10px] sm:text-xs text-slate-500 font-bold mb-1 px-1">
                      <span>รูปที่แนบ ({defectFiles.length}/20 รูป)</span>
                      {defectFiles.length >= 20 && (
                        <span className="text-amber-600 font-semibold">แนบครบสูงสุด 20 รูปแล้ว</span>
                      )}
                    </div>
                    <div className="flex gap-2 sm:gap-3 overflow-x-auto pb-1">
                    {defectFiles.map((file, idx) => (
                      <div key={idx} className="relative shrink-0 animate-in fade-in zoom-in duration-300">
                        <img src={file.previewUrl} className="w-12 h-12 sm:w-14 sm:h-14 object-cover rounded-xl border-2 border-rose-500 shadow-sm" />
                        <button onClick={() => { const removed = defectFiles[idx]; if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl); const n = [...defectFiles]; n.splice(idx, 1); setDefectFiles(n); }} className="absolute -top-1.5 -right-1.5 bg-red-500 text-white rounded-full p-0.5 sm:p-1 border-2 border-white hover:bg-red-600"><X size={10} /></button>
                      </div>
                    ))}
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <label className="text-slate-400 hover:text-rose-600 p-2.5 sm:p-3 rounded-xl bg-slate-100 cursor-pointer shadow-sm active:scale-90 transition-transform">
                    <Camera size={isMobileLayout ? 20 : 22} />
                    <input type="file" multiple accept="image/*" className="hidden" onChange={(e) => { setDefectFiles(appendConstructionPreviewFiles(defectFiles, Array.from(e.target.files || []), 20)); }} />
                  </label>
                  <input
                    type="text" value={newDefectText} onChange={(e) => setNewDefectText(e.target.value)}
                    placeholder="ระบุจุดบกพร่อง..."
                    className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3 sm:px-4 py-2.5 sm:py-3 text-xs sm:text-sm font-bold focus:border-rose-500 focus:bg-white outline-none transition-all"
                    onKeyDown={(e) => { if (e.key === 'Enter') handleSendDefect(); }}
                  />
                  <button
                    onClick={handleSendDefect} disabled={isSubmittingDefect || (!newDefectText.trim() && defectFiles.length === 0)}
                    className="bg-rose-600 text-white px-3 sm:px-5 py-2.5 sm:py-3 rounded-xl hover:bg-rose-700 transition-colors shadow-md flex items-center justify-center gap-1.5 font-bold text-xs sm:text-sm disabled:opacity-50"
                  >
                    {isSubmittingDefect ? <Loader2 className="animate-spin" size={16} /> : <><span className="hidden sm:inline">ส่งเรื่อง</span><Send size={14} /></>}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 🌟 Bulk N/A (Exclusion) Modal 🌟 */}
      {exclusionModal.isOpen && (
        <div className="absolute inset-0 z-[600] bg-black/40 backdrop-blur-xl flex items-center justify-center p-4 fixed transition-all">
          <div className="bg-white rounded-[2rem] shadow-2xl max-w-md w-full p-6 space-y-5 animate-in zoom-in-95 duration-200 max-h-[90vh] flex flex-col">
            <div>
              <h3 className="text-xl font-black text-slate-800 italic uppercase">ข้อยกเว้นงาน (N/A)</h3>
              <p className="text-sm text-slate-500 mt-1">
                ติ๊กเลือกแปลงที่ <span className="font-bold text-rose-500">ไม่มี</span> งาน <strong>{exclusionModal.task?.task_name}</strong>
              </p>
            </div>
            <div className="flex-1 overflow-y-auto min-h-0 space-y-2 pr-2">
              {exclusionModal.plots.map((plot: any, idx: number) => (
                <label key={plot.id} className={`flex items-center justify-between p-3 border rounded-xl cursor-pointer transition-colors ${plot.is_excluded ? 'bg-orange-50 border-orange-200' : 'border-slate-200 hover:bg-slate-50'}`}>
                  <div className="flex flex-col">
                    <span className={`font-bold ${plot.is_excluded ? 'text-orange-700' : 'text-slate-700'}`}>แปลง: {plot.plot_name || plot.id}</span>
                    <span className={`text-xs ${plot.is_excluded ? 'text-orange-500' : 'text-slate-400'}`}>{plot.project_name}</span>
                  </div>
                  <input 
                    type="checkbox" 
                    className="w-5 h-5 rounded border-slate-300 text-orange-500 focus:ring-orange-500 cursor-pointer"
                    checked={plot.is_excluded}
                    onChange={(e) => {
                      const newPlots = [...exclusionModal.plots];
                      newPlots[idx].is_excluded = e.target.checked;
                      setExclusionModal({ ...exclusionModal, plots: newPlots });
                    }}
                  />
                </label>
              ))}
            </div>
            <div className="flex gap-3 pt-2 shrink-0">
              <button onClick={() => setExclusionModal({ isOpen: false, task: null, plots: [] })} disabled={isSubmitting} className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-3 rounded-xl transition-colors">
                ยกเลิก
              </button>
              <button onClick={handleSaveExclusion} disabled={isSubmitting} className="flex-1 bg-orange-500 hover:bg-orange-600 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2">
                {isSubmitting ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />} บันทึก
              </button>
            </div>
          </div>
        </div>
      )}
      {editProjectModal.isOpen && (
        <div className="absolute inset-0 z-[600] bg-black/40 backdrop-blur-xl flex items-center justify-center p-4 fixed transition-all">
          <div className="bg-white rounded-[2rem] shadow-2xl max-w-sm w-full p-6 space-y-5 animate-in zoom-in-95 duration-200">
            <div>
              <h3 className="text-xl font-black text-slate-800 italic uppercase flex items-center gap-2"><Settings className="text-blue-600" /> Edit Project</h3>
              <p className="text-sm text-slate-500 font-bold">ชื่อเดิม: {editProjectModal.oldName}</p>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-black text-slate-500 mb-1 uppercase tracking-widest">ชื่อโครงการ</label>
                <input type="text" value={editProjectModal.newName} onChange={(e) => setEditProjectModal({ ...editProjectModal, newName: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold text-slate-700 outline-none focus:border-blue-500" placeholder="ระบุชื่อโครงการ..." />
              </div>

              {/* Checkbox กำหนดงานนอกโครงการ */}
              <label className="flex items-start gap-3 p-3 bg-amber-50/70 border border-amber-200 rounded-xl cursor-pointer hover:bg-amber-100/60 transition-colors">
                <input
                  type="checkbox"
                  checked={editProjectModal.isExternal}
                  onChange={(e) => setEditProjectModal({ ...editProjectModal, isExternal: e.target.checked })}
                  className="mt-0.5 w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500 cursor-pointer"
                />
                <div className="text-xs">
                  <div className="font-bold text-amber-900 flex items-center gap-1.5">
                    🏷️ งานนอกโครงการ / สั่งสร้างพิเศษ
                  </div>
                  <div className="text-amber-700 text-[11px] leading-relaxed mt-0.5">
                    ไม่นำมารวมในแดชบอร์ดสรุปภาพรวม แต่ยังตรวจงานและลงงานประจำวันได้ตามปกติ
                  </div>
                </div>
              </label>
            </div>
            <div className="flex gap-3 w-full mt-2">
              <button onClick={() => setEditProjectModal({ ...editProjectModal, isOpen: false })} className="flex-1 bg-slate-100 text-slate-600 font-bold py-3.5 rounded-xl hover:bg-slate-200">ยกเลิก</button>
              <button onClick={handleUpdateProject} disabled={isSubmitting} className="flex-1 bg-blue-600 text-white font-bold py-3.5 rounded-xl hover:bg-blue-700 flex justify-center items-center gap-2">
                {isSubmitting ? <Loader2 className="animate-spin" size={16} /> : 'บันทึกแก้ไข'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 📺 PRESENTATION MODAL (ห้องประชุม) */}
      {isPresentationOpen && presentationPlots.length > 0 && (() => {
        const currentPlot = presentationPlots[currentSlideIndex];

        // 🌟 คำนวณความคืบหน้าและสถานะ (แก้บั๊ก getPlotStatus)
        const allPlotUpdates = allUpdatesRecord.filter((u: any) => u.plot_id === currentPlot?.id).sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
        sevenDaysAgo.setHours(0, 0, 0, 0);
        const plotUpdates = allPlotUpdates
          .filter((u: any) => new Date(u.created_at).getTime() >= sevenDaysAgo.getTime())
          .map((u: any) => {
            let assign = assignments.find((a: any) => a.plot_id === u.plot_id && a.task_template_id === u.task_template_id);
            if (!assign && u.action) {
              assign = assignments.find((a: any) => a.plot_id === u.plot_id && a.task_name && (u.action === a.task_name || u.action.includes(a.task_name) || a.task_name.includes(u.action)));
            }
            
            let task = taskTemplates.find((t: any) => t.id === u.task_template_id);
            if (!task && u.action) {
              task = taskTemplates.find((t: any) => t.task_name && (u.action === t.task_name || u.action.includes(t.task_name) || t.task_name.includes(u.action)));
            }
            
            const finalTaskName = assign?.task_name || task?.task_name || u.action;
            const finalTaskId = assign?.task_template_id || task?.id || u.task_template_id || `temp-${u.id || Math.random()}`;

            const exactChatActions = ['Site Engineer อนุมัติ', 'QC อนุมัติ', 'QC อนุมัติผ่าน', 'ส่งงาน', 'อัปเดตงาน', 'อัปเดตสถานะงาน', 'อัพเดตงาน', 'อัพเดตสถานะงาน', 'อัปเดทงาน', 'เข้าตรวจสอบ'];
            if (finalTaskName && exactChatActions.includes(finalTaskName.trim())) {
               return null; 
            }

            return { ...u, action: finalTaskName, task_template_id: finalTaskId };
          })
          .filter(Boolean);

        // เปอร์เซ็นต์เสร็จของบ้านแต่ละหลัง
        const statusInfo = currentPlot ? getPlotOverallStatus(currentPlot.id) : { overall: 0, actual: 0, planned: 0, status: 'none', label: 'รอดำเนินการ', color: 'text-slate-500' };
        const latestUpdate = plotUpdates.length > 0 ? plotUpdates[0] : null;

        let plotImages: any[] = [];
        plotUpdates.forEach(u => {
          if (u.image_url) {
            const urls = u.image_url.split(',').filter((url: string) => url.trim() !== '');

            // 🌟 ระบบค้นหาช่างฉบับปรับปรุงใหม่ ดึงชื่อช่างตรงตามงวดงานจริง 100%
            let contractorName = 'ช่างประจำแปลง';

            if (u.action) {
              // สเต็ป 1: หาจากชื่อที่ตรงกันหรือใกล้เคียงที่สุดในแปลงนี้ก่อน
              const matchedAssign = assignments.slice().reverse().find(a =>
                a.plot_id === currentPlot.id && a.task_name &&
                (a.task_name === u.action || u.action.includes(a.task_name) || a.task_name.includes(u.action))
              );

              if (matchedAssign) {
                contractorName = matchedAssign.contractor_name || 'ช่างประจำแปลง';
              } else {
                // สเต็ป 2: ถ้ายังไม่เจอ (เพราะชื่อยาว/สั้นไป) ให้ดักจับด้วยคำสำคัญหลักๆ ในชื่องาน (เช่น โครงสร้าง, ฐานราก, ผัง)
                const plotContracts = assignments.filter(a => a.plot_id === currentPlot.id);
                const keywordFind = plotContracts.find(a => {
                  const cleanAction = u.action.replace(/\s+/g, '');
                  const cleanTask = a.task_name ? a.task_name.replace(/\s+/g, '') : '';
                  return cleanAction.includes(cleanTask) || cleanTask.includes(cleanAction) ||
                    (cleanAction.includes('ฐานราก') && cleanTask.includes('ฐานราก')) ||
                    (cleanAction.includes('โครงสร้าง') && cleanTask.includes('โครงสร้าง'));
                });
                if (keywordFind) contractorName = keywordFind.contractor_name || 'ช่างประจำแปลง';
              }
            }

            urls.forEach((url: string) => {
              plotImages.push({
                url: url.trim(),
                date: u.created_at,
                action: u.action || 'อัปเดตสถานะงาน',
                contractor: contractorName,
                progress: u.progress
              });
            });
          }
        });

        // 🌟 จัดกลุ่มรูปภาพตามชื่องาน (Action) เพื่อให้แสดงกรอบแยกงานอย่างถูกต้อง (ลิมิตกลุ่มละ 4 รูป)
        const groupedImages = plotImages.reduce((acc: any, img: any) => {
          if (!acc[img.action]) acc[img.action] = { contractor: img.contractor, progress: img.progress, images: [] };
          if (acc[img.action].images.length < 4) {
            acc[img.action].images.push(img);
          }
          return acc;
        }, {});

        const foremanAssignment = assignments.slice().reverse().find(a => a.plot_id === currentPlot.id);
        const foremanName = foremanAssignment ? foremanAssignment.contractor_name : (currentPlot.foreman || 'ไม่ระบุ');

        return (
          <div className="fixed inset-0 z-[99999] bg-slate-900 flex flex-col animate-in fade-in duration-300">
            {/* Top Bar */}
            <div className="flex justify-between items-center p-4 sm:p-5 bg-slate-950 border-b border-slate-800 text-white shadow-md shrink-0">
              <div className="flex items-center gap-4">
                <div className="bg-indigo-600 text-white font-black px-4 py-2 rounded-xl text-lg sm:text-xl shadow-[0_0_15px_rgba(79,70,229,0.5)]">
                  แปลง: {currentPlot.id}
                </div>
                <div className="hidden sm:block text-slate-300 text-sm font-bold tracking-wider">
                  โครงการ: {selectedProject?.name} <span className="mx-2">|</span> รายงานประจำสัปดาห์
                </div>
              </div>
              <div className="flex items-center gap-3 sm:gap-6">
                {/* 🌟 ฟังก์ชันค้นหาและข้ามแปลง (Jump to Plot) */}
                <div className="flex items-center gap-1.5 sm:gap-2 bg-slate-800 px-2 sm:px-3 py-1.5 rounded-lg border border-slate-700">
                  <Search size={16} className="text-slate-400 shrink-0" />
                  <input
                    id="presentation-plot-search"
                    type="text"
                    list="plot-search-list-top"
                    placeholder="ค้นหาแปลง..."
                    className="bg-transparent border-none text-white text-xs sm:text-sm font-bold outline-none placeholder:text-slate-500 w-20 sm:w-32 focus:ring-0 p-0"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const val = (e.target as HTMLInputElement).value.trim();
                        if (!val) return;
                        const idx = presentationPlots.findIndex((p: any) => p.id.toLowerCase() === val.toLowerCase());
                        if (idx !== -1) {
                          setCurrentSlideIndex(idx);
                          (e.target as HTMLInputElement).value = ''; // clear after jumping
                          (e.target as HTMLInputElement).blur(); // remove focus
                        } else {
                          showAlert('ข้อผิดพลาด', 'ไม่พบข้อมูลแปลง: ' + val);
                        }
                      }
                    }}
                  />
                  <button
                    className="bg-indigo-500 hover:bg-indigo-400 text-white text-[10px] sm:text-xs font-bold px-2 sm:px-3 py-1 rounded transition-colors"
                    onClick={() => {
                      const input = document.getElementById('presentation-plot-search') as HTMLInputElement;
                      if (input) {
                        const val = input.value.trim();
                        if (!val) return;
                        const idx = presentationPlots.findIndex((p: any) => p.id.toLowerCase() === val.toLowerCase());
                        if (idx !== -1) {
                          setCurrentSlideIndex(idx);
                          input.value = '';
                          input.blur();
                        } else {
                          showAlert('ข้อผิดพลาด', 'ไม่พบข้อมูลแปลง: ' + val);
                        }
                      }
                    }}
                  >
                    ไป
                  </button>
                  <datalist id="plot-search-list-top">
                    {presentationPlots.map((p: any) => <option key={p.id} value={p.id} />)}
                  </datalist>
                </div>
                <span className="hidden sm:inline-block text-slate-400 font-bold text-sm bg-slate-800 px-3 py-1.5 rounded-lg shrink-0">สไลด์ {currentSlideIndex + 1} / {presentationPlots.length}</span>
                <span className="sm:hidden text-slate-400 font-bold text-xs shrink-0">{currentSlideIndex + 1}/{presentationPlots.length}</span>
                <button onClick={() => setIsPresentationOpen(false)} className="bg-rose-500 hover:bg-rose-600 p-2 sm:px-4 sm:py-2 rounded-xl text-white font-bold transition flex items-center gap-2 shadow-sm shrink-0">
                  <X size={20} /> <span className="hidden sm:inline">ปิด (Esc)</span>
                </button>
              </div>
            </div>

            {/* Main Content Area */}
            <div className="flex-1 overflow-hidden flex items-center justify-center p-4 sm:p-8 relative w-full h-full">
              {/* Navigation Buttons */}
              <button onClick={() => setCurrentSlideIndex(p => Math.max(p - 1, 0))} disabled={currentSlideIndex === 0} className="absolute left-2 sm:left-6 p-3 sm:p-5 bg-white/10 hover:bg-white/20 text-white rounded-full disabled:opacity-0 transition z-50 backdrop-blur-md">
                <ChevronRight size={32} className="rotate-180" />
              </button>
              <button onClick={() => setCurrentSlideIndex(p => Math.min(p + 1, presentationPlots.length - 1))} disabled={currentSlideIndex === presentationPlots.length - 1} className="absolute right-2 sm:right-6 p-3 sm:p-5 bg-white/10 hover:bg-white/20 text-white rounded-full disabled:opacity-0 transition z-50 backdrop-blur-md">
                <ChevronRight size={32} />
              </button>

              {/* Presentation Slide Card (Fill Screen) */}
              <div 
                className={`bg-[#f5f5f7] rounded-2xl sm:rounded-[2.5rem] shadow-[0_20px_50px_rgba(0,0,0,0.5)] flex flex-col sm:flex-row overflow-hidden border border-slate-800/50 ${isMobileLayout ? 'w-full aspect-[4/3] max-h-full' : 'w-[94vw] h-[88vh] max-w-none max-h-none'}`}
              >

                {/* Left Panel: Table Summary (60%) */}
                <div className="w-full sm:w-7/12 bg-white p-6 sm:p-10 flex flex-col justify-between shrink-0 overflow-y-auto custom-scrollbar shadow-[10px_0_20px_rgba(0,0,0,0.03)] z-10">
                  <div>
                    {/* Header */}
                    <div className="flex justify-between items-start mb-4 border-b border-slate-100 pb-3">
                      <div>
                        <h2 className="text-3xl sm:text-4xl font-black text-slate-800 mb-1">{currentPlot.id}</h2>
                        <div className={`inline-block px-3 py-1 rounded-full font-black text-xs sm:text-sm shadow-sm ${statusInfo.status === 'delayed' ? 'bg-rose-100 text-rose-700' : statusInfo.status === 'completed' ? 'bg-emerald-100 text-emerald-700' : statusInfo.status === 'ahead' ? 'bg-indigo-100 text-indigo-700' : statusInfo.status === 'on-track' ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-700'}`}>
                          {statusInfo.label}
                        </div>
                      </div>
                      <div className="flex gap-3 sm:gap-6 text-right">
                        <div>
                          <p className="text-[9px] sm:text-[10px] font-semibold text-slate-400 uppercase tracking-[0.2em] mb-0.5">P L A N</p>
                          <div className="text-2xl sm:text-3xl font-black text-slate-300 tracking-tighter">{statusInfo.planned}%</div>
                        </div>
                        <div>
                          <p className="text-[10px] sm:text-[11px] font-semibold text-slate-400 uppercase tracking-[0.2em] mb-0.5">A C T U A L</p>
                          <div className="text-4xl sm:text-5xl font-black text-blue-600 tracking-tighter">{statusInfo.actual}%</div>
                        </div>
                      </div>
                    </div>

                    {/* Table Area */}
                    <div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-3 gap-2">
                        <h4 className="text-[11px] sm:text-xs font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                          <Activity size={14} className="text-indigo-500" /> สถานะงานรายงวดที่มีการอัปเดต (7 วันย้อนหลัง)
                        </h4>
                        <div className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-1 rounded-md flex items-center gap-1 w-fit">
                          <Users size={12} className="text-amber-500" />
                          Foreman: {currentPlot.foreman || 'ไม่ระบุ'}
                        </div>
                      </div>

                      {plotUpdates.length > 0 ? (
                        <div className="overflow-x-auto custom-scrollbar pb-2">
                          <table className="w-full text-left border-collapse min-w-[500px]">
                            <thead>
                              <tr className="border-b border-slate-100">
                                <th className="p-3 text-[10px] font-semibold text-slate-400 uppercase tracking-wider w-[45%]">Task Name</th>
                                <th className="p-3 text-[10px] font-semibold text-slate-400 uppercase tracking-wider text-center">Start</th>
                                <th className="p-3 text-[10px] font-semibold text-rose-500 uppercase tracking-wider text-center">Duration</th>
                                <th className="p-3 text-[10px] font-semibold text-slate-400 uppercase tracking-wider text-center">Finish</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50 bg-white">
                              {Array.from(new Set(plotUpdates.map((u: any) => u.task_template_id))).map((taskId: any, tIdx) => {
                                const specificTaskUpdates = plotUpdates.filter((u: any) => u.task_template_id === taskId);
                                const latestTaskUpdate = specificTaskUpdates[0];
                                const taskProgress = Number(latestTaskUpdate.progress) || 0;
                                const taskAction = latestTaskUpdate.action;

                                const matchedAssign = assignments.slice().reverse().find(a => String(a.plot_id) === String(currentPlot.id) && String(a.task_template_id) === String(taskId));
                                const contractorName = matchedAssign ? matchedAssign.contractor_name : 'ไม่ระบุช่าง';
                                const contractorPhone = matchedAssign?.contractor_phone ? `📞 ${matchedAssign.contractor_phone}` : '';

                                let delayStatusStr = 'ไม่มีแผน';
                                let delayColor = 'text-slate-400 bg-slate-50 border-slate-200';

                                const schedPlan = schedules[`${currentPlot.id}-${taskId}`];
                                const planStart = schedPlan?.planned_start ? new Date(schedPlan.planned_start).toLocaleDateString('th-TH') : '-';
                                const planEnd = schedPlan?.planned_end ? new Date(schedPlan.planned_end).toLocaleDateString('th-TH') : '-';
                                const actualStart = matchedAssign?.actual_start_date ? new Date(matchedAssign.actual_start_date).toLocaleDateString('th-TH') : '-';
                                
                                let first100DateInStreak = null;
                                for (let i = 0; i < specificTaskUpdates.length; i++) {
                                    if (specificTaskUpdates[i].progress < 100) break;
                                    first100DateInStreak = specificTaskUpdates[i].created_at || specificTaskUpdates[i].updated_at;
                                }

                                let rawActualEndToUse = first100DateInStreak || matchedAssign?.actual_end_date;
                                const actualEndRaw = rawActualEndToUse ? new Date(rawActualEndToUse).toLocaleDateString('th-TH') : '-';
                                
                                // Dynamic Actual Finish Date Logic
                                let actualEndUI = <div className="text-[10px] sm:text-[11px] font-bold text-slate-400 whitespace-nowrap bg-slate-50 px-2 py-0.5 rounded w-[90px] text-center">-</div>;
                                if (taskProgress === 100 && actualEndRaw !== '-') {
                                    const tTemplate = taskTemplates.find(t => t.id === taskId);
                                    if (taskAction === 'QC อนุมัติ' || taskAction === 'QC อนุมัติผ่าน' || String(taskAction || '').includes('PE อนุมัติ') || (!tTemplate?.require_qc && taskAction === 'Site Engineer อนุมัติ')) {
                                      actualEndUI = <div className="flex items-center justify-center gap-1 text-[10px] sm:text-[11px] font-bold text-emerald-700 whitespace-nowrap bg-emerald-50 px-2 py-0.5 rounded w-[110px] text-center"><span>{actualEndRaw}</span><span className="text-[8px] bg-emerald-200 text-emerald-800 px-1 rounded-sm">✅ สำเร็จ</span></div>;
                                    } else if (taskAction === 'Site Engineer อนุมัติ' && tTemplate?.require_qc) {
                                      actualEndUI = <div className="flex items-center justify-center gap-1 text-[10px] sm:text-[11px] font-bold text-orange-700 whitespace-nowrap bg-orange-50 px-2 py-0.5 rounded w-[110px] text-center"><span>{actualEndRaw}</span><span className="text-[8px] bg-orange-200 text-orange-800 px-1 rounded-sm">🔍 รอ QC</span></div>;
                                    } else if (taskAction === 'ส่งงาน 100%' || latestTaskUpdate?.role === 'Foreman') {
                                      actualEndUI = <div className="flex items-center justify-center gap-1 text-[10px] sm:text-[11px] font-bold text-yellow-700 whitespace-nowrap bg-yellow-50 px-2 py-0.5 rounded w-[110px] text-center"><span>{actualEndRaw}</span><span className="text-[8px] bg-yellow-200 text-yellow-800 px-1 rounded-sm">⏳ รอ Site Engineer</span></div>;
                                    } else {
                                      actualEndUI = <div className="text-[10px] sm:text-[11px] font-bold text-blue-700 whitespace-nowrap bg-blue-50 px-2 py-0.5 rounded w-[90px] text-center">{actualEndRaw}</div>;
                                    }
                                }


                                const calcDays = (start: string | null, end: string | null) => {
                                   if (!start || !end) return null;
                                   const s = new Date(start); s.setHours(0,0,0,0);
                                   const e = new Date(end); e.setHours(0,0,0,0);
                                   const days = Math.ceil((e.getTime() - s.getTime()) / (1000 * 3600 * 24)) + 1;
                                   return days > 0 ? days : 0;
                                };
                                const planDays = calcDays(schedPlan?.planned_start || null, schedPlan?.planned_end || null);
                                const actualDays = calcDays(matchedAssign?.actual_start_date || null, matchedAssign?.actual_end_date || null) || (matchedAssign?.actual_start_date && taskProgress < 100 ? calcDays(matchedAssign?.actual_start_date, new Date().toISOString()) : null);
                                const planDurationStr = planDays !== null ? `${planDays} วัน` : '-';
                                const actualDurationStr = actualDays !== null ? `${actualDays} วัน` : '-';

                                if (schedPlan?.planned_end) {
                                  const pEnd = new Date(schedPlan.planned_end);
                                  pEnd.setHours(0, 0, 0, 0);

                                  let dateToCompare = new Date();
                                  dateToCompare.setHours(0, 0, 0, 0);

                                  if (taskProgress >= 100 && matchedAssign?.actual_end_date) {
                                    dateToCompare = new Date(matchedAssign.actual_end_date);
                                    dateToCompare.setHours(0, 0, 0, 0);
                                  }

                                  const daysDiff = Math.ceil((dateToCompare.getTime() - pEnd.getTime()) / (1000 * 3600 * 24));

                                  if (daysDiff > 0) {
                                    delayStatusStr = `ล่าช้า ${daysDiff} วัน`;
                                    delayColor = 'text-rose-600 bg-rose-50 border-rose-200';
                                  } else if (daysDiff < 0) {
                                    delayStatusStr = `เร็ว ${Math.abs(daysDiff)} วัน`;
                                    delayColor = 'text-emerald-600 bg-emerald-50 border-emerald-200';
                                  } else {
                                    delayStatusStr = 'ตามแผน';
                                    delayColor = 'text-blue-600 bg-blue-50 border-blue-200';
                                  }
                                }

                                return (
                                  <tr key={tIdx} className="hover:bg-slate-50/50 transition-colors group">
                                    <td className="p-3 align-middle">
                                      <div className="flex items-start gap-2 mb-1.5 pr-2">
                                        <span className="font-bold text-slate-800 text-[11px] sm:text-xs leading-tight line-clamp-2">{taskAction}</span>
                                      </div>
                                      <div className="flex items-center gap-2 mb-2">
                                        <div className="text-[10px] font-medium text-slate-500 flex items-center gap-1 bg-slate-50 px-1.5 py-0.5 rounded truncate max-w-[150px]">
                                          <HardHat size={12} /> {contractorName}
                                        </div>
                                        {contractorPhone && <div className="text-[9px] text-slate-400 font-medium whitespace-nowrap">{contractorPhone}</div>}
                                      </div>
                                      <div className="flex items-center gap-2 pr-6">
                                        <div className="flex-1 bg-slate-100 rounded-full h-1.5 overflow-hidden">
                                          <div className="bg-blue-500 h-1.5 rounded-full" style={{ width: `${taskProgress}%` }}></div>
                                        </div>
                                        <span className="text-blue-600 text-[10px] font-bold shrink-0 w-8">{taskProgress}%</span>
                                      </div>
                                      <div className="mt-2">
                                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md ${delayColor} shadow-sm border`}>
                                          {delayStatusStr}
                                        </span>
                                      </div>
                                    </td>
                                    
                                    <td className="p-2 align-middle">
                                      <div className="flex flex-col justify-center items-center gap-2">
                                        <div className="flex items-center justify-between w-[90px] gap-1.5">
                                          <span className="text-[8px] font-bold text-slate-400 tracking-wider">PLAN</span>
                                          <span className="text-[10px] sm:text-[11px] font-medium text-slate-600 whitespace-nowrap bg-slate-50 px-2 py-0.5 rounded">{planStart}</span>
                                        </div>
                                        <div className="flex items-center justify-between w-[90px] gap-1.5">
                                          <span className="text-[8px] font-bold text-blue-400 tracking-wider">ACTUAL</span>
                                          <span className="text-[10px] sm:text-[11px] font-bold text-blue-700 whitespace-nowrap bg-blue-50 px-2 py-0.5 rounded">{actualStart}</span>
                                        </div>
                                      </div>
                                    </td>

                                    <td className="p-2 align-middle">
                                      <div className="flex flex-col justify-center items-center gap-2">
                                        <div className="text-[10px] sm:text-[11px] font-medium text-slate-600 whitespace-nowrap bg-slate-50 px-2 py-0.5 rounded w-[60px] text-center">{planDurationStr}</div>
                                        <div className="text-[10px] sm:text-[11px] font-bold text-blue-700 whitespace-nowrap bg-blue-50 px-2 py-0.5 rounded w-[60px] text-center">{actualDurationStr}</div>
                                      </div>
                                    </td>

                                    <td className="p-2 align-middle">
                                      <div className="flex flex-col justify-center items-center gap-2">
                                        <div className="text-[10px] sm:text-[11px] font-medium text-slate-600 whitespace-nowrap bg-slate-50 px-2 py-0.5 rounded w-[90px] text-center">{planEnd}</div>
                                        {actualEndUI}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="bg-slate-50 border border-slate-200 p-6 rounded-xl text-slate-400 italic text-sm font-medium flex flex-col items-center justify-center gap-2 min-h-[200px]">
                          <Clock size={32} className="opacity-50" />
                          สัปดาห์นี้ยังไม่มีบันทึกรายงานสถานะงาน
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 sm:mt-6 pt-3 sm:pt-4 border-t border-slate-100 shrink-0">
                    <p className="text-[10px] sm:text-xs text-slate-400 font-bold flex items-center justify-between">
                      <span>อัปเดตล่าสุด: {new Date().toLocaleDateString('th-TH')}</span>
                      <span className="flex items-center gap-1 text-slate-300"><Monitor size={12} /> BuildTrack Schedule</span>
                    </p>
                  </div>
                </div>

                {/* Right Panel: Image Gallery (40%) */}
                <div className="w-full sm:w-5/12 bg-[#f5f5f7] p-6 sm:p-8 flex flex-col relative overflow-y-auto custom-scrollbar">
                  
                  {/* ภาพรวมหน้าบ้าน (Overview Image) */}
                  {currentPlot.overview_image_url && (
                    <div 
                      className="mb-6 shrink-0 relative w-full h-40 sm:h-56 rounded-2xl overflow-hidden shadow-md border border-slate-200 group cursor-pointer" 
                      onClick={() => {
                        const plotsWithOverview = plots.filter((p: any) => p.overview_image_url);
                        const images = plotsWithOverview.map((p: any) => ({ url: p.overview_image_url, label: `รูปหน้าบ้านแปลง: ${p.id}` }));
                        const idx = plotsWithOverview.findIndex((p: any) => p.id === currentPlot.id);
                        if (images.length > 0) {
                          setGalleryImages(images);
                          setGalleryIndex(idx !== -1 ? idx : 0);
                        }
                      }}
                    >
                      <img src={currentPlot.overview_image_url} alt="Overview" className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" />
                      <div className="absolute bottom-3 left-3 bg-white/90 text-slate-800 px-3 py-1.5 rounded-lg backdrop-blur-sm shadow-sm text-[10px] font-bold flex items-center gap-1.5">
                        <ImageIcon size={14}/> ภาพหน้าบ้าน
                      </div>
                    </div>
                  )}

                  <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2 text-base sm:text-lg shrink-0 tracking-tight"><Camera className="text-slate-400" /> รูปอัปเดตรายงวดงาน</h3>
                  {plotImages.length > 0 ? (
                    <div className="flex-1 flex flex-col">
                      <div className="grid grid-cols-2 gap-2 sm:gap-3 auto-rows-max">
                        {plotImages.slice(0, 6).map((img: any, idx: number) => (
                          <div key={idx} className="relative bg-slate-200 rounded-2xl overflow-hidden aspect-square group shadow-[0_4px_15px_rgba(0,0,0,0.05)] border border-slate-200/50">
                            <img
                              src={img.url}
                              onClick={() => setFullImageUrl(img.url)}
                              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110 cursor-zoom-in"
                              alt={img.action}
                            />
                            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-3 pt-12 pointer-events-none">
                              <p className="text-white font-semibold text-[10px] drop-shadow-md truncate mb-0.5">📂 {img.action}</p>
                              <p className="text-white/80 font-medium text-[9px] text-right">{new Date(img.date).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center bg-slate-100 rounded-2xl border border-dashed border-slate-300 min-h-[250px]">
                      <ImageIcon size={48} className="text-slate-300 mb-3" />
                      <p className="text-slate-400 font-medium text-xs sm:text-sm">ยังไม่มีรูปถ่ายความคืบหน้า</p>
                    </div>
                  )}
                </div>

              </div>
            </div>
          </div>
        );
      })()}
      {/* 🖨️ 🌟 ระบบจัดหน้า A4 สำหรับพิมพ์ 🌟 🖨️ */}
      <div id="printable-a4" className="hidden print:block absolute top-0 left-0 w-full bg-white z-[9999] text-black">

        {/* 🖨️ พิมพ์รูปถ่ายตั้งเบิก (ถ้าเปิด Modal รูป) */}
        {exportModalOpen && imageChunks.map((chunk, pageIdx) => (
          <div key={pageIdx} style={{ boxSizing: 'border-box', pageBreakAfter: pageIdx === imageChunks.length - 1 ? 'auto' : 'always', breakAfter: pageIdx === imageChunks.length - 1 ? 'auto' : 'page', display: 'flex', flexDirection: 'column', paddingBottom: '10mm' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '3mm' }}>
              <div>
                <h1 style={{ fontSize: '18pt', fontWeight: 'bold', margin: '0 0 5px 0', textTransform: 'uppercase' }}>รายงานภาพถ่ายประกอบการตั้งเบิกผลงาน</h1>
                <div style={{ display: 'flex', gap: '15px', fontSize: '10pt', color: '#475569' }}>
                  <span><strong>แปลง:</strong> {selectedPlot?.id}</span>
                  <span><strong>งาน:</strong> {selectedTask?.task_name}</span>
                  <span><strong>รุ่น:</strong> {selectedPlot?.type}</span>
                </div>
              </div>
              <span style={{ fontSize: '9pt', fontWeight: 'bold', color: '#64748b' }}>หน้าที่ {pageIdx + 1} / {imageChunks.length}</span>
            </div>
            <hr style={{ border: 'none', borderTop: '1.5px solid #0f172a', margin: '0 0 5mm 0' }} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '5mm', flex: 1 }}>
              {chunk.map((url, imgIdx) => (
                <div key={imgIdx} style={{ border: '1px solid #e2e8f0', borderRadius: '6px', overflow: 'hidden', background: '#fff', padding: '6px', boxSizing: 'border-box' }}>
                  <img src={url} alt={`รูปที่ ${pageIdx * 8 + imgIdx + 1}`} style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', display: 'block', borderRadius: '3px' }} />
                </div>
              ))}
            </div>
            <div style={{ marginTop: '5mm' }}>
              <hr style={{ border: 'none', borderTop: '1px solid #cbd5e1', margin: '0 0 3mm 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9pt', color: '#334155' }}>
                <span><strong>ผู้ตรวจรับ:</strong> {loggedInUser?.username} ({loggedInUser?.role})</span>
                <span><strong>วันที่ออกเอกสาร:</strong> {new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
              </div>
            </div>
          </div>
        ))}

        {/* 🖨️ พิมพ์รายงาน Daily Activity (ถ้าเปิด Modal Activity) */}
        {activityReportOpen && (() => {
          const targetDate = activityReportDate;
          const activities: any[] = [];

          allUpdatesRecord.filter(u => new Date(u.created_at).toLocaleDateString('en-CA') === targetDate && u.role !== 'Admin').forEach(u => {
            const task = taskTemplates.find(t => t.id === u.task_template_id);
            activities.push({ time: new Date(u.created_at).getTime(), timeStr: new Date(u.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }), user: u.user_name, role: u.role, plot: u.plot_id, taskName: task ? task.task_name : 'อัปเดตงาน', action: formatRoadblockActionLabel(u.action, u.text_content) || u.action, detail: formatTaskUpdateDisplayText(u.text_content, u.action) || '-', type: 'update' });
          });

          defects.filter(d => new Date(d.created_at).toLocaleDateString('en-CA') === targetDate).forEach(d => {
            const user = allUsers.find(u => u.username === d.reported_by);
            if (user?.role === 'Admin') return;
            const task = taskTemplates.find(t => t.id === d.task_id);
            activities.push({ time: new Date(d.created_at).getTime(), timeStr: new Date(d.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }), user: d.reported_by, role: user ? user.role : 'Unknown', plot: d.plot_id, taskName: task ? task.task_name : 'ไม่ระบุงาน', action: 'แจ้ง Defect / ซ่อม', detail: d.description || 'แนบรูปภาพ', type: 'defect' });
          });

          activities.sort((a, b) => a.time - b.time); // พิมพ์เรียงตามเวลาเช้าไปเย็น

          return (
            <div style={{ padding: '10mm', boxSizing: 'border-box', fontFamily: 'sans-serif' }}>
              <div style={{ textAlign: 'center', marginBottom: '20px', borderBottom: '2px solid black', paddingBottom: '10px' }}>
                <h1 style={{ fontSize: '20pt', fontWeight: 'bold', margin: '0', textTransform: 'uppercase' }}>Daily Activity Report</h1>
                <p style={{ fontSize: '12pt', margin: '5px 0 0 0', color: '#475569' }}>
                  รายงานการปฏิบัติงานประจำวัน: {new Date(targetDate).toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}
                </p>
              </div>
              {/* 🌟 แสดงตารางแยกตามบุคคล 🌟 */}
              {activities.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', color: '#94a3b8', border: '1px solid #cbd5e1' }}>ไม่มีรายการบันทึกในวันนี้</div>
              ) : (
                Object.entries(activities.reduce((acc: any, curr: any) => {
                  if (!acc[curr.user]) acc[curr.user] = { role: curr.role, items: [] };
                  acc[curr.user].items.push(curr);
                  return acc;
                }, {})).map(([user, data]: [string, any], idx) => (
                  <div key={idx} style={{ marginBottom: '20px', pageBreakInside: 'avoid' }}>
                    {/* แถบหัวข้อชื่อพนักงาน */}
                    <div style={{ backgroundColor: '#1e293b', color: 'white', padding: '10px 15px', borderTopLeftRadius: '8px', borderTopRightRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h3 style={{ margin: 0, fontSize: '12pt' }}>👤 {user}</h3>
                      <span style={{ fontSize: '9pt', fontWeight: 'bold', backgroundColor: 'rgba(255,255,255,0.2)', padding: '3px 8px', borderRadius: '4px' }}>{data.role}</span>
                    </div>

                    {/* ตารางงานของพนักงานคนนั้น */}
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10pt', border: '1px solid #cbd5e1', borderTop: 'none' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#f8fafc' }}>
                          <th style={{ padding: '8px', border: '1px solid #cbd5e1', width: '60px', textAlign: 'center' }}>เวลา</th>
                          <th style={{ padding: '8px', border: '1px solid #cbd5e1', width: '80px', textAlign: 'center' }}>แปลง</th>
                          <th style={{ padding: '8px', border: '1px solid #cbd5e1', width: '120px', textAlign: 'left' }}>การกระทำ</th>
                          <th style={{ padding: '8px', border: '1px solid #cbd5e1', textAlign: 'left' }}>รายละเอียดงาน</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.items.map((act: any, i: number) => (
                          <tr key={i}>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', textAlign: 'center' }}>{act.timeStr}</td>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', textAlign: 'center', fontWeight: 'bold' }}>{act.plot}</td>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1' }}>
                              <strong style={{ color: act.type === 'defect' ? '#e11d48' : '#2563eb' }}>{act.action}</strong>
                            </td>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1' }}>
                              <span style={{ display: 'block', fontWeight: 'bold', marginBottom: '2px' }}>{act.taskName}</span>
                              <span style={{ color: '#475569' }}>{act.detail}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))
              )}
              <div style={{ marginTop: '20mm', display: 'flex', justifyContent: 'space-between', fontSize: '10pt', color: '#64748b' }}>
                <p>ผู้พิมพ์เอกสาร: {loggedInUser?.username} ({currentUserRole})</p>
                <p>พิมพ์เมื่อ: {new Date().toLocaleString('th-TH')}</p>
              </div>
            </div>
          );
        })()}

      </div>

      {/* 🌟 Global Upload State Popup */}
      {(globalUploadState.isUploading || globalUploadState.isSuccess) && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 animate-in fade-in duration-300">
          <div className="bg-white rounded-2xl shadow-2xl p-8 max-w-sm w-full flex flex-col items-center justify-center text-center animate-in zoom-in-95 duration-300">
            {globalUploadState.isUploading ? (
              <>
                <Loader2 size={48} className="text-blue-500 animate-spin mb-4" />
                <h3 className="text-lg font-bold text-slate-800 mb-2">กำลังทำงาน...</h3>
                <p className="text-sm text-slate-500">{globalUploadState.message}</p>
              </>
            ) : (
              <>
                <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mb-4 animate-in zoom-in-50 duration-500">
                  <CheckCircle size={32} className="text-green-500" />
                </div>
                <h3 className="text-lg font-bold text-slate-800 mb-2">สำเร็จ!</h3>
                <p className="text-sm text-slate-500">{globalUploadState.message}</p>
              </>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
