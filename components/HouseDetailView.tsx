
import React from 'react';
import { supabase } from '@/lib/supabase';
import { 
  Activity, Calendar, Camera, HardHat, Loader2, Monitor, Pickaxe, PlusCircle, UserCog, Users, ImageIcon, Truck, XCircle, Send, Clock, CheckCircle, ShieldAlert, Search, Package,
  Droplets, Zap, Eye, X, CheckCircle2, AlertCircle, ShieldCheck, RefreshCw
} from 'lucide-react';
import HouseHandoverView from './HouseHandoverView';
import QCPlotTaskTab from './qc/QCPlotTaskTab';
import ReceiptUploadModal from './ReceiptUploadModal';
import MeterPhotoConfirmationModal from './MeterPhotoConfirmationModal';
import MeterStatusBadges from './MeterStatusBadges';
import TodayUpdatedBadge from './TodayUpdatedBadge';
import { buildHouseTaskIndex } from '@/lib/houseTaskIndex';
import { evaluatePlotCompletionAndSaleStatus } from '@/lib/plotStatusEvaluator';
import { 
  calculatePlanningScore,
  getScoreBadgeStyle,
  parsePlotBaseline,
  lockPlotBaseline,
  recordScheduleDelayRevision,
  PlotBaselineData
} from '@/lib/plannerScoring';
import ScheduleRevisionModal from './ScheduleRevisionModal';
import ScheduleHistoryModal from './ScheduleHistoryModal';
import LockBaselineModal from './LockBaselineModal';
import ConstructionForemanHandoffModal from './ConstructionForemanHandoffModal';
import { getPlotConstructionForemanInfo } from '@/lib/foremanHandoff';
import { appAlert } from '@/lib/ui/appDialog';

interface HouseDetailViewProps {
  view: string;
  setView: (v: string) => void;
  selectedPlot: any;
  selectedProject: any;
  isMobileLayout: boolean;
  plotPlanStart: number;
  plotPlanEnd: number;
  daysElapsed: number;
  totalPlannedDays: number;
  daysRemaining: number;
  isSummaryDelayed: boolean;
  isProjectPlanner: boolean;
  setCopyModalOpen: (b: boolean) => void;
  handleSaveAllSchedules: (options?: { skipClearInputs?: boolean }) => void | Promise<{ success: boolean; error?: string } | any>;
  isSubmitting: boolean;
  houseTypes: any[];
  taskTemplates: any[];
  getTaskStatus: (planEnd: any, actualEnd: any, progress: number) => any;
  latestUpdatesMap: any;
  schedules: any;
  scheduleInputs: any;
  setSelectedTask: (t: any) => void;
  setSelectedDefect: (d: any) => void;
  setDefectReturnView: (v: string) => void;
  setDefectModal: (o: any) => void;
  setTaskReturnView: (v: string) => void;
  setAssignModal: (o: any) => void;
  currentUserRole: string;
  currentUserId?: string | number;
  currentAuthUserId?: string;
  captureActorScope?: () => () => boolean;
  totalChartDays: number;
  timeMarkers: any[];
  todayTs: number;
  chartStart: number;
  chartEnd: number;
  getChartLeft: (ts: number) => number;
  getChartWidth: (s: number, e: number) => number;
  assignments: any[];
  taskDates: any;
  setUpdates: (u: any[]) => void;
  setProgressValue: (v: number) => void;
  isAdmin: boolean;
  isProcurement: boolean;
  setScheduleInputs: (v: any) => void;
  allUpdatesRecord: any[];

  handleTogglePlotCompleted: (plotId: any, currentStatus: boolean, actualProgress: number, hasCustomer: boolean) => void;
  getPlotOverallStatus: (plotId: any) => any;
  handleUploadOverviewImage: (file: File) => Promise<void>;
  togglePlotSaleStatus: (plotId: any, currentStatus: string, pausedAt: string | null) => Promise<boolean>;
  handleForceCompleteAllTasks?: (plotId: any, houseTypeId: any) => void;
  loading?: boolean;
  materialRequests?: any[];
  setMaterialRequests?: (v: any) => void;
  materialReceipts?: any[];
  setMaterialReceipts?: (v: any) => void;
  fetchAllData?: () => void;
  resetHandoverCycle?: (plotId: string, currentCycle: number) => Promise<boolean>;
  updateInspectionRound?: (plotId: string, newRound: number) => Promise<boolean>;
  defects?: any[];
  setDefects?: (d: any[]) => void;
  showAlert?: (title: string, message: string) => void;
  showToast?: (message: string, type: 'success' | 'error') => void;
  isUploadingLayer?: boolean;
  simulatedStatus?: any;
  editingHouseType?: any;
  contractors?: any[];
  activeHouseTab?: string;
  setActiveHouseTab?: (t: string) => void;
  isOwner?: boolean;
  foremenList?: any[];
  currentUserName?: string;
}

const renderSEBadge = (
  status: 'passed' | 'pending' | 'rejected' | 'none',
  inspector?: string,
  date?: string,
  onClick?: () => void
) => {
  if (status === 'passed') {
    return (
      <span
        onClick={onClick}
        title={`วิศวกรสนาม (SE): ผ่านการตรวจแล้ว${inspector ? ` โดย ${inspector}` : ''}${date ? ` (${date})` : ''}`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 transition-colors cursor-pointer shrink-0"
      >
        <CheckCircle2 size={10} className="text-blue-600" />
        <span>SE: ผ่าน</span>
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span
        onClick={onClick}
        title="วิศวกรสนาม (SE): รอตรวจสอบงาน 100%"
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-300 animate-pulse hover:bg-amber-100 transition-colors cursor-pointer shrink-0"
      >
        <Clock size={10} className="text-amber-700" />
        <span>SE: รอตรวจ</span>
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span
        onClick={onClick}
        title={`วิศวกรสนาม (SE): สั่งแก้ไข (95%)${inspector ? ` โดย ${inspector}` : ''}${date ? ` (${date})` : ''}`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-300 hover:bg-rose-100 transition-colors cursor-pointer shrink-0"
      >
        <AlertCircle size={10} className="text-rose-600" />
        <span>SE: สั่งแก้</span>
      </span>
    );
  }
  return (
    <span
      title="วิศวกรสนาม (SE): ยังไม่ถึงขั้นตอนตรวจ"
      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-medium bg-slate-50 text-slate-400 border border-slate-200/60 shrink-0"
    >
      <span>SE: -</span>
    </span>
  );
};

const renderQCBadge = (
  status: 'passed' | 'pending' | 'rejected' | 'none' | 'na',
  inspector?: string,
  date?: string,
  requireQC: boolean = true,
  onClick?: () => void
) => {
  if (status === 'na' || requireQC === false) {
    return (
      <span
        title="งานนี้ไม่จำเป็นต้องตรวจ QC (N/A)"
        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-medium bg-slate-50 text-slate-400 border border-slate-200/40 shrink-0"
      >
        <span>QC: N/A</span>
      </span>
    );
  }
  if (status === 'passed') {
    return (
      <span
        onClick={onClick}
        title={`ผู้ตรวจสอบ (QC): ตรวจสอบผ่านแล้ว${inspector ? ` โดย ${inspector}` : ''}${date ? ` (${date})` : ''}`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 transition-colors cursor-pointer shrink-0"
      >
        <CheckCircle2 size={10} className="text-emerald-700" />
        <span>QC: ผ่าน</span>
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span
        onClick={onClick}
        title="ผู้ตรวจสอบ (QC): รอตรวจสอบคุณภาพงาน"
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-purple-50 text-purple-800 border border-purple-300 animate-pulse hover:bg-purple-100 transition-colors cursor-pointer shrink-0"
      >
        <Search size={10} className="text-purple-700" />
        <span>QC: รอตรวจ</span>
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span
        onClick={onClick}
        title={`ผู้ตรวจสอบ (QC): สั่งแก้ไข (95%)${inspector ? ` โดย ${inspector}` : ''}${date ? ` (${date})` : ''}`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-300 hover:bg-rose-100 transition-colors cursor-pointer shrink-0"
      >
        <AlertCircle size={10} className="text-rose-600" />
        <span>QC: สั่งแก้</span>
      </span>
    );
  }
  return (
    <span
      title="ผู้ตรวจสอบ (QC): ยังไม่ถึงขั้นตอนตรวจ (รองานผ่าน SE ก่อน)"
      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-medium bg-slate-50 text-slate-400 border border-slate-200/60 shrink-0"
    >
      <span>QC: -</span>
    </span>
  );
};

const HouseDetailView = function HouseDetailView(props: HouseDetailViewProps) {
  const {
    view, setView, selectedPlot, selectedProject, isMobileLayout,
    plotPlanStart, plotPlanEnd, daysElapsed, totalPlannedDays, daysRemaining,
    isSummaryDelayed, isProjectPlanner, setCopyModalOpen, handleSaveAllSchedules,
    isSubmitting, houseTypes, taskTemplates, getTaskStatus, latestUpdatesMap,
    schedules, scheduleInputs, 
    setSelectedTask, setSelectedDefect, setDefectReturnView, setDefectModal,
    setTaskReturnView, setAssignModal,
    currentUserRole,
    totalChartDays, timeMarkers, todayTs, chartStart, chartEnd,
    getChartLeft, getChartWidth, assignments, taskDates,
    setUpdates, setProgressValue, isAdmin, isProcurement,
    setScheduleInputs, allUpdatesRecord,
    handleTogglePlotCompleted, getPlotOverallStatus,
    handleUploadOverviewImage, togglePlotSaleStatus,
    materialRequests, fetchAllData,
    resetHandoverCycle, updateInspectionRound,
    defects, setDefects,
    showAlert, showToast,
    materialReceipts, setMaterialReceipts, handleForceCompleteAllTasks,
    isUploadingLayer, contractors, simulatedStatus, editingHouseType,
    isOwner: propsIsOwner, foremenList = [], currentUserName: propsCurrentUserName
  } = props;

  const isOwner = propsIsOwner || currentUserRole?.toLowerCase() === 'owner';
  const currentUserName = propsCurrentUserName || (currentUserRole === 'Project Planner' ? 'Project Planner' : currentUserRole);

  // States for Project Planner Baseline & Scoring
  const [scheduleHistoryOpen, setScheduleHistoryOpen] = React.useState(false);
  const [revisionModalData, setRevisionModalData] = React.useState<{
    isOpen: boolean;
    previousEnd: string;
    newEnd: string;
    diffDays: number;
    currentScore: number;
    nextScore: number;
    revisionCount: number;
  }>({
    isOpen: false,
    previousEnd: '',
    newEnd: '',
    diffDays: 0,
    currentScore: 100,
    nextScore: 100,
    revisionCount: 0
  });
  const [isRevisionSubmitting, setIsRevisionSubmitting] = React.useState(false);
  const [isLockingBaseline, setIsLockingBaseline] = React.useState(false);
  const [lockBaselineModalData, setLockBaselineModalData] = React.useState<{
    isOpen: boolean;
    startDate: string;
    endDate: string;
  }>({
    isOpen: false,
    startDate: '',
    endDate: ''
  });

  const baseline: PlotBaselineData = React.useMemo(() => parsePlotBaseline(selectedPlot), [selectedPlot]);
  const scoreStyle = React.useMemo(() => getScoreBadgeStyle(baseline.score), [baseline.score]);

  // Construction Foreman Handoff State
  const [isHandoffModalOpen, setIsHandoffModalOpen] = React.useState(false);
  const constructionForemanInfo = React.useMemo(() => {
    if (!selectedPlot) return null;
    const plotTasks = Array.isArray(taskTemplates)
      ? taskTemplates.filter((t: any) => !selectedPlot.house_type_id || !t.house_type_id || String(t.house_type_id) === String(selectedPlot.house_type_id))
      : [];
    const plotAssignments = (assignments || []).filter((a: any) => String(a.plot_id) === String(selectedPlot.id));
    const plotUpdates = (allUpdatesRecord || []).filter((u: any) => String(u.plot_id) === String(selectedPlot.id));
    return getPlotConstructionForemanInfo({
      plot: selectedPlot,
      tasks: plotTasks,
      assignments: plotAssignments,
      updates: plotUpdates,
      foremenList: foremenList || [],
    });
  }, [selectedPlot, taskTemplates, assignments, allUpdatesRecord, foremenList]);

  const handleScheduleSaveCheck = () => {
    const inputTaskIds = Object.keys(scheduleInputs || {});
    const activeEdits = inputTaskIds.filter(taskId => {
      const plan = scheduleInputs[taskId];
      return plan && plan.start && plan.end;
    });

    if (activeEdits.length === 0) {
      if (showAlert) showAlert('แจ้งเตือน', 'ไม่มีการแก้ไขข้อมูล หรือกรอกวันที่ไม่ครบครับ');
      return;
    }

    for (const taskId of activeEdits) {
      const p = scheduleInputs[taskId];
      if (new Date(p.end) < new Date(p.start)) {
        if (showAlert) showAlert('Error', 'วันสิ้นสุดต้องอยู่หลังวันเริ่มงานครับ');
        return;
      }
    }

    const plotTasks = (taskTemplates || []).filter((t: any) => t.house_type_id === selectedPlot?.house_type_id);
    let latestEndTs = -Infinity;
    let latestEndDateStr = '';

    plotTasks.forEach((task: any) => {
      const edited = scheduleInputs[task.id];
      const existing = schedules?.[`${selectedPlot.id}-${task.id}`];
      const taskEnd = edited?.end || existing?.planned_end;
      if (taskEnd) {
        const ts = new Date(taskEnd).getTime();
        if (ts > latestEndTs) {
          latestEndTs = ts;
          latestEndDateStr = String(taskEnd).split('T')[0];
        }
      }
    });

    const effectiveApprovedEnd = baseline.latestApprovedEnd || baseline.end;
    if (baseline.isLocked && effectiveApprovedEnd && latestEndTs > -Infinity) {
      const baselineEndTs = new Date(effectiveApprovedEnd).getTime();
      if (latestEndTs > baselineEndTs) {
        const diffDays = Math.max(1, Math.ceil((latestEndTs - baselineEndTs) / 86400000));
        const nextRevCount = (baseline.revisions || 0) + 1;
        const nextScore = calculatePlanningScore(nextRevCount);

        setRevisionModalData({
          isOpen: true,
          previousEnd: effectiveApprovedEnd,
          newEnd: latestEndDateStr,
          diffDays,
          currentScore: baseline.score,
          nextScore,
          revisionCount: nextRevCount
        });
        return;
      }
    }

    handleSaveAllSchedules();
  };

  const handleConfirmScheduleRevision = async (reason: string, options?: any) => {
    setIsRevisionSubmitting(true);
    const saveRes: any = await handleSaveAllSchedules({ skipClearInputs: true });
    if (saveRes && saveRes.success === false) {
      setIsRevisionSubmitting(false);
      return;
    }
    try {
      const res = await recordScheduleDelayRevision(
        supabase,
        selectedPlot,
        baseline,
        baseline.start || '',
        revisionModalData.newEnd,
        currentUserName,
        reason,
        {
          ...options,
          foremanName: selectedPlot.foreman_name || selectedPlot.foreman,
          siteEngineerName: selectedPlot.site_engineer
        }
      );

      if (!res.success) {
        if (showAlert) showAlert('Error', res.error || 'เกิดข้อผิดพลาดในการบันทึกการปรับแผน');
        return;
      }

      if (setScheduleInputs) {
        setScheduleInputs({});
      }
      setRevisionModalData(prev => ({ ...prev, isOpen: false }));


      if (showToast) {
        showToast(
          options?.isExempt 
            ? `บันทึกการขยายแผนงาน (เหตุสุดวิสัย) เรียบร้อยแล้ว (คะแนนคงที่ ${res.newScore} คะแนน)`
            : `บันทึกการปรับขยายแผนงานเรียบร้อยแล้ว (คะแนนคงเหลือ ${res.newScore} คะแนน)`,
          'success'
        );
      }
    } catch (err: any) {
      if (showAlert) showAlert('Error', err.message);
    } finally {
      setIsRevisionSubmitting(false);
    }
  };

  const handleInitiateLockBaseline = () => {
    const plotTasks = (taskTemplates || []).filter((t: any) => t.house_type_id === selectedPlot?.house_type_id);
    let minStartTs = Infinity;
    let minStartStr = '';
    let maxEndTs = -Infinity;
    let maxEndStr = '';

    plotTasks.forEach((task: any) => {
      const edited = scheduleInputs[task.id];
      const existing = schedules?.[`${selectedPlot.id}-${task.id}`];
      const start = edited?.start || existing?.planned_start;
      const end = edited?.end || existing?.planned_end;

      if (start) {
        const sTs = new Date(start).getTime();
        if (sTs < minStartTs) {
          minStartTs = sTs;
          minStartStr = String(start).split('T')[0];
        }
      }
      if (end) {
        const eTs = new Date(end).getTime();
        if (eTs > maxEndTs) {
          maxEndTs = eTs;
          maxEndStr = String(end).split('T')[0];
        }
      }
    });

    if (minStartTs === Infinity || maxEndTs === -Infinity) {
      if (showAlert) showAlert('แจ้งเตือน', 'กรุณากำหนดวันเริ่มและวันสิ้นสุดของแผนงานในแปลงนี้ให้เรียบร้อยก่อนทำการล็อก Baseline ครับ');
      return;
    }

    setLockBaselineModalData({
      isOpen: true,
      startDate: minStartStr,
      endDate: maxEndStr
    });
  };

  const handleConfirmLockBaseline = async () => {
    setIsLockingBaseline(true);
    try {
      const res = await lockPlotBaseline(
        supabase,
        selectedPlot,
        lockBaselineModalData.startDate,
        lockBaselineModalData.endDate,
        currentUserName
      );
      if (res.success) {
        setLockBaselineModalData(prev => ({ ...prev, isOpen: false }));
        if (showToast) showToast('ล็อกแผนงานหลัก (Baseline) เรียบร้อยแล้ว (100 คะแนน)', 'success');
        if (fetchAllData) await fetchAllData();
      } else {
        if (showAlert) showAlert('Error', res.error || 'เกิดข้อผิดพลาดในการล็อก Baseline');
      }
    } catch (err: any) {
      if (showAlert) showAlert('Error', err.message);
    } finally {
      setIsLockingBaseline(false);
    }
  };

  const currentPlotStatus = selectedPlot ? getPlotOverallStatus(selectedPlot.id) : null;
  const houseTaskIndex = React.useMemo(() => buildHouseTaskIndex(selectedPlot?.id, assignments, allUpdatesRecord),
    [selectedPlot?.id, assignments, allUpdatesRecord]);

  const plotSaleEvaluation = React.useMemo(() => {
    return evaluatePlotCompletionAndSaleStatus({
      plot: selectedPlot,
      taskTemplates: props.taskTemplates || [],
      assignments: assignments || [],
      latestUpdatesMap: props.latestUpdatesMap || {},
      allUpdatesRecord: allUpdatesRecord || [],
    });
  }, [selectedPlot, props.taskTemplates, assignments, props.latestUpdatesMap, allUpdatesRecord]);

  const [requestMaterialNote, setRequestMaterialNote] = React.useState('');
  const [requestMaterialTask, setRequestMaterialTask] = React.useState<any>(null);
  const [requestMaterialDeliveryMode, setRequestMaterialDeliveryMode] = React.useState('single');
  const [requestMaterialType, setRequestMaterialType] = React.useState('boq');
  const [requestMaterialExtraReason, setRequestMaterialExtraReason] = React.useState('');
  const [requestMaterialExpectedDate, setRequestMaterialExpectedDate] = React.useState('');
  const [isSubmittingMaterial, setIsSubmittingMaterial] = React.useState(false);
  const [viewImageModalUrl, setViewImageModalUrl] = React.useState<string | null>(null);
  
  // New States for Receipt Upload and History Modal
  const [receiptUploadTask, setReceiptUploadTask] = React.useState<any>(null);
  const [viewHistoryTask, setViewHistoryTask] = React.useState<any>(null);

  // States for Water/Electric Meter Photo Confirmation
  const [selectedMeterModal, setSelectedMeterModal] = React.useState<{
    isOpen: boolean;
    plot: any;
    meterType: 'water_meter' | 'electric_meter';
  }>({
    isOpen: false,
    plot: null,
    meterType: 'water_meter'
  });

  const [meterLightbox, setMeterLightbox] = React.useState<{
    isOpen: boolean;
    url: string;
    title: string;
    meterNo?: string;
    date?: string;
  } | null>(null);

  const [internalActiveHouseTab, setInternalActiveHouseTab] = React.useState('construction');
  const activeHouseTab = props.activeHouseTab !== undefined ? props.activeHouseTab : internalActiveHouseTab;
  const setActiveHouseTab = props.setActiveHouseTab || setInternalActiveHouseTab;
  const [taskSearchQuery, setTaskSearchQuery] = React.useState('');
  const [hideCompletedTasks, setHideCompletedTasks] = React.useState(false);
  const [hideExcludedTasks, setHideExcludedTasks] = React.useState(true);

  // 🌟 Scroll Position Memory for Task Table 🌟
  const tableScrollRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (selectedPlot?.id && tableScrollRef.current) {
      // 1. Restore Vertical Scroll Memory
      const savedScroll = sessionStorage.getItem(`houseTableScroll-${selectedPlot.id}`);
      if (savedScroll) {
        tableScrollRef.current.scrollTop = parseInt(savedScroll, 10);
      }
           // 2. Auto-Scroll Horizontally to "Today"
      if (activeHouseTab === 'construction') {
        setTimeout(() => {
          const container = tableScrollRef.current;
          if (container && typeof todayTs !== 'undefined' && typeof chartStart !== 'undefined') {
            const isMobile = window.innerWidth < 640;
            const fixedWidth = isMobile ? 520 : 660; // Approximate width of sticky columns
            if (todayTs < chartStart) {
              container.scrollTo({ left: 0, behavior: 'smooth' });
            } else {
              const effectiveTs = Math.min(todayTs, chartEnd);
              const dayDiff = Math.floor((effectiveTs - chartStart) / (1000 * 60 * 60 * 24));
              const targetLeft = fixedWidth + (dayDiff * 36) - (container.clientWidth / 2);
              container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
            }
          }
        }, 500);
      }
    }
  }, [selectedPlot?.id, activeHouseTab]);

  const handleTableScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (selectedPlot?.id) {
      sessionStorage.setItem(`houseTableScroll-${selectedPlot.id}`, e.currentTarget.scrollTop.toString());
    }
  };

  const handleRequestMaterial = async () => {
    if (!requestMaterialTask || !selectedPlot) return;

    if (requestMaterialType === 'extra' && !requestMaterialExtraReason.trim()) {
      showAlert ? showAlert('กรุณาระบุเหตุผล', 'โปรดระบุเหตุผลในการสั่งวัสดุนอกเหนือ BOQ') : appAlert('โปรดระบุเหตุผลในการสั่งวัสดุนอกเหนือ BOQ');
      return;
    }

    setIsSubmittingMaterial(true);
    try {
      const { error } = await supabase.from('task_material_requests').insert([{
        plot_id: selectedPlot.id,
        task_template_id: requestMaterialTask.id,
        notes: requestMaterialNote,
        requested_by: currentUserRole,
        status: 'requested',
        delivery_mode: requestMaterialDeliveryMode,
        material_type: requestMaterialType,
        extra_reason: requestMaterialExtraReason,
        expected_date: requestMaterialExpectedDate || null
      }]);
      if (error) throw error;
      if (fetchAllData) await fetchAllData();
      setRequestMaterialTask(null);
      setRequestMaterialNote('');
      setRequestMaterialDeliveryMode('single');
      setRequestMaterialType('boq');
      setRequestMaterialExtraReason('');
      setRequestMaterialExpectedDate('');
      showToast ? showToast('บันทึกคำขอสั่งวัสดุเรียบร้อยแล้ว', 'success') : appAlert('บันทึกคำขอสั่งวัสดุเรียบร้อยแล้ว');
    } catch (e: any) {
      showAlert ? showAlert('ข้อผิดพลาด', 'เกิดข้อผิดพลาด: ' + e.message) : appAlert('เกิดข้อผิดพลาด: ' + e.message);
    } finally {
      setIsSubmittingMaterial(false);
    }
  };

  return (
    <>
      {/* 🛑 Material Request Modal */}
      {requestMaterialTask && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[100] p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col">
            <div className="bg-slate-800 p-4 text-white flex justify-between items-center">
              <div>
                <h3 className="font-bold text-lg">สั่งวัสดุสำหรับงาน</h3>
                <p className="text-xs text-slate-300">{requestMaterialTask.task_name}</p>
              </div>
              <button onClick={() => setRequestMaterialTask(null)} className="p-2 hover:bg-slate-700 rounded-full transition-colors">
                <XCircle size={20} />
              </button>
            </div>
            <div className="p-5 flex-1 overflow-y-auto space-y-4">
              
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">รูปแบบการจัดส่ง</label>
                <div className="flex gap-2">
                  <button onClick={() => setRequestMaterialDeliveryMode('single')} className={`flex-1 py-2 text-sm font-bold rounded-xl border ${requestMaterialDeliveryMode === 'single' ? 'bg-blue-50 border-blue-500 text-blue-700' : 'bg-white border-slate-200 text-slate-500'}`}>ส่งรวดเดียว</button>
                  <button onClick={() => setRequestMaterialDeliveryMode('partial')} className={`flex-1 py-2 text-sm font-bold rounded-xl border ${requestMaterialDeliveryMode === 'partial' ? 'bg-blue-50 border-blue-500 text-blue-700' : 'bg-white border-slate-200 text-slate-500'}`}>ทยอยส่ง</button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">วันที่ต้องการใช้ของ (หน้างาน)</label>
                <input 
                  type="date" 
                  value={requestMaterialExpectedDate}
                  onChange={(e) => setRequestMaterialExpectedDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">ประเภทวัสดุ</label>
                <div className="flex gap-2">
                  <button onClick={() => setRequestMaterialType('boq')} className={`flex-1 py-2 text-sm font-bold rounded-xl border ${requestMaterialType === 'boq' ? 'bg-emerald-50 border-emerald-500 text-emerald-700' : 'bg-white border-slate-200 text-slate-500'}`}>ตาม BOQ</button>
                  <button onClick={() => setRequestMaterialType('extra')} className={`flex-1 py-2 text-sm font-bold rounded-xl border ${requestMaterialType === 'extra' ? 'bg-rose-50 border-rose-500 text-rose-700' : 'bg-white border-slate-200 text-slate-500'}`}>นอก BOQ (สั่งเพิ่ม)</button>
                </div>
              </div>

              {requestMaterialType === 'extra' && (
                <div className="animate-in slide-in-from-top-2">
                  <label className="block text-sm font-bold text-rose-700 mb-2">เหตุผลที่สั่งเพิ่ม (บังคับ) *</label>
                  <textarea 
                    value={requestMaterialExtraReason}
                    onChange={(e) => setRequestMaterialExtraReason(e.target.value)}
                    placeholder="เช่น ของเดิมเสียหายตอนขนส่ง, ประเมินผิดพลาด, ลค.ขอเพิ่ม..."
                    className="w-full bg-rose-50 border border-rose-200 rounded-xl p-3 text-sm focus:border-rose-500 outline-none h-20 resize-none"
                  ></textarea>
                </div>
              )}

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">รายละเอียดเพิ่มเติม (Optional)</label>
                <textarea 
                  value={requestMaterialNote}
                  onChange={(e) => setRequestMaterialNote(e.target.value)}
                  placeholder="ระบุชื่อวัสดุ จำนวน หรือหมายเหตุอื่นๆ ที่สโตร์ควรรู้..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm focus:border-blue-500 outline-none h-20 resize-none"
                ></textarea>
              </div>
            </div>
            <div className="p-4 border-t border-slate-100 flex gap-2">
              <button onClick={() => setRequestMaterialTask(null)} className="flex-1 py-3 bg-slate-100 text-slate-600 font-bold rounded-xl hover:bg-slate-200 transition-colors">ยกเลิก</button>
              <button 
                onClick={handleRequestMaterial} 
                disabled={isSubmittingMaterial}
                className="flex-1 py-3 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-colors flex justify-center items-center gap-2"
              >
                {isSubmittingMaterial ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} ยืนยันสั่งวัสดุ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 📸 Receipt Upload Modal */}
      {receiptUploadTask && selectedPlot && (() => {
        const currentRequest = materialRequests?.find((r: any) => String(r.plot_id) === String(selectedPlot.id) && String(r.task_template_id) === String(receiptUploadTask.id));
        return (
          <ReceiptUploadModal
            isOpen={!!receiptUploadTask}
            onClose={() => setReceiptUploadTask(null)}
            onSuccess={(newReceipt) => {
              if (setMaterialReceipts) {
                setMaterialReceipts((previous: any[]) => [newReceipt, ...previous.filter(receipt => receipt.id !== newReceipt.id)]);
              }
              showToast ? showToast('อัปโหลดรูปรับของเรียบร้อย', 'success') : appAlert('อัปโหลดรูปรับของเรียบร้อย');
            }}
            plotId={selectedPlot.id}
            taskId={receiptUploadTask.id}
            taskName={receiptUploadTask.task_name}
            requestId={currentRequest?.id || ''}
            requestStatus={currentRequest?.status || ''}
            currentUserRole={currentUserRole}
            currentUserName={currentUserRole}
            currentUserId={props.currentUserId}
            currentAuthUserId={props.currentAuthUserId}
            captureActorScope={props.captureActorScope}
          />
        );
      })()}

      {/* 📜 Receipt History Modal */}
      {viewHistoryTask && (() => {
         const currentRequest = materialRequests?.find((r: any) => String(r.plot_id) === String(selectedPlot.id) && String(r.task_template_id) === String(viewHistoryTask.id));
         const history = materialReceipts?.filter((r: any) => currentRequest && r.request_id === currentRequest.id) || [];
         
         return (
           <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[100] p-4 animate-in fade-in duration-200" onClick={(e) => { if(e.target === e.currentTarget) setViewHistoryTask(null); }}>
             <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
               <div className="bg-slate-800 p-4 text-white flex justify-between items-center shrink-0">
                 <div>
                   <h3 className="font-bold text-lg">ประวัติการรับวัสดุ</h3>
                   <p className="text-xs text-slate-300">{viewHistoryTask.task_name}</p>
                 </div>
                 <button onClick={() => setViewHistoryTask(null)} className="p-2 hover:bg-slate-700 rounded-full transition-colors">
                   <XCircle size={20} />
                 </button>
               </div>
               <div className="p-5 flex-1 overflow-y-auto bg-slate-50/50">
                 {history.length === 0 ? (
                    <div className="text-center py-10 text-slate-400">
                       <Clock size={40} className="mx-auto mb-3 opacity-50" />
                       <p className="font-bold">ยังไม่มีประวัติการรับของ</p>
                    </div>
                 ) : (
                    <div className="space-y-4 relative before:absolute before:inset-0 before:ml-5 before:-translate-x-px md:before:ml-[1.25rem] md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-blue-500 before:via-blue-300 before:to-transparent">
                       {history.map((h: any, idx: number) => (
                          <div key={h.id} className="relative flex items-start justify-between gap-4">
                             <div className="flex items-center justify-center w-10 h-10 rounded-full bg-blue-100 border-4 border-white shadow-sm shrink-0 z-10 text-blue-500">
                                <CheckCircle size={16} />
                             </div>
                             <div className="flex-1 bg-white p-4 rounded-2xl shadow-sm border border-slate-100 mb-2">
                                <div className="flex justify-between items-start mb-2">
                                   <span className="text-xs font-bold text-slate-500">{new Date(h.created_at).toLocaleString('th-TH')}</span>
                                   <span className="text-[10px] bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full font-bold">โดย {h.received_by_role}</span>
                                </div>
                                {h.notes && <p className="text-sm text-slate-700 mb-3">{h.notes}</p>}
                                {h.image_url && (
                                   <div className="w-full h-32 rounded-lg overflow-hidden border border-slate-100 relative group cursor-pointer" onClick={() => setViewImageModalUrl(h.image_url)}>
                                      <img src={h.image_url} className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
                                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                                         <Search className="text-white opacity-0 group-hover:opacity-100" />
                                      </div>
                                   </div>
                                )}
                             </div>
                          </div>
                       ))}
                    </div>
                 )}
               </div>
               <div className="p-4 bg-white border-t border-slate-100">
                 <button onClick={() => setViewHistoryTask(null)} className="w-full py-3 bg-slate-100 text-slate-700 font-bold rounded-xl hover:bg-slate-200 transition-colors">ปิด</button>
               </div>
             </div>
           </div>
         );
      })()}

{/* 📋 LEVEL 3: House Detail */}
               {view === 'house-detail' && selectedPlot && (
                 <div className="animate-in slide-in-from-right duration-300">
                   {/* 📸 Overview Image Section */}
                   
                   {/* 📸 Overview Image Section */}
                   {selectedPlot.overview_image_url ? (
                     <div 
                       onClick={() => setViewImageModalUrl(selectedPlot.overview_image_url)}
                       className="mb-6 relative w-full h-48 sm:h-72 rounded-xl overflow-hidden shadow-lg group border border-slate-200 cursor-pointer"
                       title="คลิกเพื่อดูภาพเต็ม"
                     >
                       <img src={selectedPlot.overview_image_url} alt="Overview" className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" />
                       <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center">
                         <span className="text-white text-xs sm:text-sm font-semibold bg-black/40 px-3.5 py-1.5 rounded-full backdrop-blur-xs flex items-center gap-1.5 pointer-events-none">
                           <Search size={15} /> คลิกเพื่อดูภาพเต็ม
                         </span>
                       </div>
                       <label 
                         onClick={(e) => e.stopPropagation()} 
                         className="absolute bottom-3 right-3 bg-white/90 hover:bg-white text-slate-800 p-2 sm:px-4 sm:py-2 rounded-full sm:rounded-lg cursor-pointer backdrop-blur-sm transition-all shadow-[0_4px_15px_rgba(0,0,0,0.2)] flex items-center gap-2 text-xs font-bold hover:scale-105 z-10"
                       >
                          <Camera size={16}/> <span className="hidden sm:inline">เปลี่ยนภาพหน้างาน</span>
                          <input type="file" accept="image/*" className="hidden" onChange={(e) => { if(e.target.files?.[0]) handleUploadOverviewImage(e.target.files[0]) }} />
                       </label>
                     </div>
                   ) : (
                     <div className="mb-6 w-full h-32 sm:h-48 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 flex flex-col items-center justify-center text-slate-500 hover:bg-blue-50 hover:border-blue-400 transition-all shadow-inner group">
                       <ImageIcon size={32} className="mb-2 opacity-40 group-hover:opacity-60 transition-opacity group-hover:text-blue-500" />
                       <p className="text-xs sm:text-sm font-bold mb-3">ยังไม่มีภาพรวมหน้างาน</p>
                       <label className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg cursor-pointer transition-all shadow-md text-xs font-bold flex items-center gap-2 hover:shadow-lg hover:-translate-y-0.5">
                          <Camera size={16}/> อัปโหลดภาพ
                          <input type="file" accept="image/*" className="hidden" onChange={(e) => { if(e.target.files?.[0]) handleUploadOverviewImage(e.target.files[0]) }} />
                       </label>
                     </div>
                   )}

               {/* 💬 LEVEL 4: Task Progress (ฉบับปรับปรุงฟอนต์ขนาดเท่าชื่องาน) */}
                <div className="bg-slate-800 rounded-xl border-b-4 border-b-rose-600 shadow-lg p-3 text-white">
                  
                  {/* ส่วน Header รวม: ชื่อแปลง + ข้อมูล (บรรทัดเดียว) */}
                  <div className="flex flex-wrap justify-between items-center gap-3">
                    
                    {/* ส่วนซ้าย: ชื่อแปลง (ปรับให้ฟอนต์ชื่อแปลงเด่นกว่าข้อมูลเล็กน้อยตามหลัก Hierarchy) */}
                    <div className="flex-shrink-0 flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                           <h2 className="text-xl font-bold italic tracking-tighter">{selectedPlot.plot_name || selectedPlot.id}</h2>
                           {/* 🌟 ป้ายสถานะบ้านพร้อมขาย / พร้อมให้ลูกค้าตรวจ / เสร็จสมบูรณ์ (คำนวณอัตโนมัติจากความคืบหน้าและการผ่าน QC) 🌟 */}
                           {plotSaleEvaluation.badgeType === 'ready_for_sale' && (
                             <span 
                               className="bg-amber-500/90 hover:bg-amber-500 text-white text-[10px] sm:text-xs px-2.5 py-1 rounded-full font-bold shadow-md flex items-center gap-1 border border-amber-300"
                               title={`งานหลักผ่าน QC ครบ 100% แล้ว (${plotSaleEvaluation.countedTasksPassedQC}/${plotSaleEvaluation.countedTasksTotal} งาน)`}
                             >
                               🏷️ บ้านพร้อมขาย
                             </span>
                           )}
                           {plotSaleEvaluation.badgeType === 'ready_for_customer' && (
                             <span 
                               className="bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] sm:text-xs px-2.5 py-1 rounded-full font-bold shadow-md flex items-center gap-1 border border-emerald-400"
                               title="งานทุกประเภทผ่าน QC ครบถ้วน 100% พร้อมส่งมอบให้ลูกค้าเข้าตรวจรับบ้าน"
                             >
                               📋 พร้อมให้ลูกค้าตรวจ
                             </span>
                           )}
                           {plotSaleEvaluation.badgeType === 'completed_stock' && (
                             <span 
                               className="bg-teal-600 hover:bg-teal-500 text-white text-[10px] sm:text-xs px-2.5 py-1 rounded-full font-bold shadow-md flex items-center gap-1 border border-teal-400"
                               title="งานทุกประเภทผ่าน QC ครบถ้วน 100% แล้ว อยู่ในสต๊อกพร้อมส่งมอบทันที"
                             >
                               🏆 บ้านสร้างเสร็จสมบูรณ์
                             </span>
                           )}

                           {/* 🌟 ป้ายสถานะสำหรับบ้านเสร็จ และมีลูกค้า 🌟 */}
                           {selectedPlot.is_completed && currentPlotStatus?.actual === 100 && <span className="bg-emerald-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold shadow-sm" title="สร้างเสร็จพร้อมโอน">🔑</span>}
                           {selectedPlot.is_completed && currentPlotStatus?.actual < 100 && <span className="bg-purple-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold shadow-sm" title="โอนแล้วแต่ยังเก็บงานไม่เสร็จ">🔑 โอนแล้ว-รอเก็บงาน</span>}
                           {selectedPlot.has_customer && <span className="bg-blue-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold shadow-sm" title="มีลูกค้าจองแล้ว">👤</span>}
                           {(selectedPlot.current_tenant_name || selectedPlot.rental_program || selectedPlot.sale_status === 'Rented') && (
                             <span 
                               className="bg-teal-600 text-white text-[10px] sm:text-xs px-2.5 py-0.5 rounded-full font-bold shadow-sm flex items-center gap-1 border border-teal-400" 
                               title={`บ้านเช่า (มีผู้พักอาศัย)${selectedPlot.current_tenant_name ? `: ${selectedPlot.current_tenant_name}` : ''}`}
                             >
                               🏷️ บ้านเช่า {selectedPlot.current_tenant_name ? `(${selectedPlot.current_tenant_name})` : ''}
                             </span>
                           )}
                           <MeterStatusBadges plot={selectedPlot} size="sm" onRefresh={fetchAllData} />
                        </div>
                        {/* 👷 โฟร์แมนผู้รับผิดชอบ & โฟร์แมนคนเดิม (ถ้ามีการส่งมอบงาน) พร้อมปุ่มเปลี่ยน */}
                        <div className="flex items-center gap-1.5 flex-wrap mt-1">
                          <span className="text-slate-300 font-bold text-[10px] sm:text-xs flex items-center gap-1" title="โฟร์แมนผู้รับผิดชอบปัจจุบัน">
                            <span className="text-slate-400 text-[9px] uppercase font-bold">โฟร์แมน:</span>
                            <span className="text-white font-bold">{selectedPlot.foreman_name || selectedPlot.foreman || 'ไม่ระบุ'}</span>
                          </span>
                          {selectedPlot.previous_foreman_name && (
                            <span
                              className="inline-flex items-center gap-0.5 bg-slate-700/80 hover:bg-slate-700 text-amber-300 border border-amber-400/30 text-[9px] sm:text-[10px] px-2 py-0.5 rounded-full font-semibold shadow-2xs transition-colors cursor-help"
                              title={`รับช่วงต่อจาก: ${selectedPlot.previous_foreman_name}${selectedPlot.foreman_handoff_at ? ` เมื่อ ${new Date(selectedPlot.foreman_handoff_at).toLocaleDateString('th-TH')}` : ''}${selectedPlot.foreman_handoff_reason ? ` (${selectedPlot.foreman_handoff_reason})` : ''}`}
                            >
                              <span>🔄 เดิม: {selectedPlot.previous_foreman_name}</span>
                            </span>
                          )}
                          {(isAdmin || isOwner || isProjectPlanner || currentUserRole === 'Foreman') && (
                            <button
                              type="button"
                              onClick={() => setIsHandoffModalOpen(true)}
                              className="inline-flex items-center gap-1 text-[9px] sm:text-[10px] font-bold text-indigo-300 hover:text-white bg-indigo-500/20 hover:bg-indigo-600/40 border border-indigo-400/30 px-2 py-0.5 rounded-lg transition-all active:scale-95 shrink-0 shadow-xs ml-1"
                              title="เปลี่ยนโฟร์แมนผู้รับผิดชอบ (ส่งมอบงานค้าง / โอนย้ายงาน)"
                            >
                              <RefreshCw size={10} />
                              <span>เปลี่ยนโฟร์แมน</span>
                            </button>
                          )}
                        </div>
                    </div>

                    {/* ส่วนกลาง: ข้อมูล 4 ตัว (ปรับฟอนต์ให้เท่าขนาดชื่องานคือ text-xs) */}
                    <div className="flex items-center gap-5 border-l border-slate-600 pl-5">
                        <div className="text-xs">
                          <span className="text-slate-400 font-bold uppercase block text-[9px]">เวลา</span>
                          <span className="font-bold">{plotPlanStart !== Infinity ? `${new Date(plotPlanStart).toLocaleDateString('th-TH', {day:'numeric',month:'short'})}-${new Date(plotPlanEnd).toLocaleDateString('th-TH', {day:'numeric',month:'short'})}` : '-'}</span>
                          <span className="text-rose-400 block font-bold text-[9px]">รวม {plotPlanStart !== Infinity ? Math.max(0, Math.ceil((plotPlanEnd - plotPlanStart) / (1000 * 60 * 60 * 24)) + 1) : 0} วัน</span>
                        </div>
                        <div className="text-xs">
                          <span className="text-slate-400 font-bold uppercase block text-[9px]">ผ่าน</span>
                          <span className="text-blue-300 font-bold">{plotPlanStart !== Infinity ? Math.min(daysElapsed, totalPlannedDays) : '-'} <span className="font-bold text-[10px]">วัน</span></span>
                        </div>
                        <div className="text-xs">
                          <span className="text-slate-400 font-bold uppercase block text-[9px]">เหลือ</span>
                          <span className="text-emerald-300 font-bold">{plotPlanEnd !== -Infinity ? Math.max(0, daysRemaining) : '-'} <span className="font-bold text-[10px]">วัน</span></span>
                        </div>
                        <div className="text-xs">
                          <span className="text-slate-400 font-bold uppercase block text-[9px]">สถานะ</span>
                          {plotPlanStart === Infinity ? <span className="text-slate-400">รอแผน</span> :
                            (isSummaryDelayed || currentPlotStatus?.status === 'delayed') ? <span className="text-rose-500 font-bold">ล่าช้า</span> : 
                            selectedPlot?.progress === 100 ? <span className="text-emerald-500 font-bold">เสร็จ</span> :
                            <span className="text-blue-500 font-bold">กำลังทำ</span>}
                        </div>

                        {/* 🎯 คะแนนแผนงาน (Planner Schedule Scoring) */}
                        <div className="text-xs border-l border-slate-600 pl-4">
                          <span className="text-slate-400 font-bold uppercase block text-[9px]">คะแนนแผนงาน</span>
                          {baseline.isLocked ? (
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <button
                                type="button"
                                onClick={() => setScheduleHistoryOpen(true)}
                                title={`คลิกเพื่อดูประวัติการปรับแผนงาน (${baseline.revisions > 0 ? `ขยายเวลา ${baseline.revisions} ครั้ง` : 'ตรงตามแผน 100%'})`}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-black border transition-transform hover:scale-105 cursor-pointer ${scoreStyle.bg} ${scoreStyle.text} ${scoreStyle.border}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${scoreStyle.dot}`} />
                                <span>{baseline.score} คะแนน</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setScheduleHistoryOpen(true)}
                                className="text-[9px] text-slate-400 hover:text-slate-200 underline font-medium cursor-pointer"
                                title="ดูประวัติการปรับแผน"
                              >
                                ประวัติ
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="text-slate-400 text-[10px] font-bold">รอ Baseline</span>
                              {(isProjectPlanner || isAdmin || isOwner) && (
                                <button
                                  type="button"
                                  onClick={handleInitiateLockBaseline}
                                  disabled={isLockingBaseline}
                                  className="px-2 py-0.5 rounded text-[9px] font-black bg-indigo-600 hover:bg-indigo-500 text-white transition-all shadow-xs flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  title="ล็อก Baseline วันที่ปัจจุบันเป็นเกณฑ์ 100 คะแนน"
                                >
                                  {isLockingBaseline ? <Loader2 className="animate-spin" size={10} /> : null}
                                  🔒 ล็อก Baseline
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                    </div>

                    {/* ส่วนขวา: ปุ่มจัดการ */}
                    <div className="flex flex-col sm:flex-row gap-2 ml-auto items-end sm:items-center">
                      {(isAdmin || isProjectPlanner) && (
                        <div className="flex gap-1.5">

                          <button 
                            onClick={() => {
                              handleTogglePlotCompleted(selectedPlot.id, selectedPlot.is_completed, currentPlotStatus.actual, selectedPlot.has_customer);
                            }} 
                            disabled={!selectedPlot.has_customer && !selectedPlot.is_completed}
                            title={!selectedPlot.has_customer && !selectedPlot.is_completed ? "ต้องระบุลูกค้าก่อนถึงจะโอนได้" : ""}
                            className={`px-2.5 py-1.5 rounded text-[10px] sm:text-xs font-bold border transition-all flex items-center gap-1 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed ${selectedPlot.is_completed ? 'bg-emerald-600 border-emerald-500 text-white shadow-[0_0_10px_rgba(5,150,105,0.4)]' : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-emerald-900/50 hover:text-emerald-400 hover:border-emerald-700'}`}
                          >
                            🔑 {selectedPlot.is_completed ? (currentPlotStatus?.actual < 100 ? 'โอนแล้ว-รอเก็บงาน' : 'เสร็จสมบูรณ์') : 'พร้อมโอน'}
                          </button>

                          {isAdmin && handleForceCompleteAllTasks && (
                            <button 
                              onClick={() => handleForceCompleteAllTasks(selectedPlot.id, selectedPlot.house_type_id)}
                              className="px-2.5 py-1.5 rounded text-[10px] sm:text-xs font-bold border border-rose-700 bg-rose-900/50 text-rose-400 hover:bg-rose-600 hover:text-white hover:border-rose-500 transition-all flex items-center gap-1 shadow-sm"
                              title="บังคับให้งานทุกชิ้นเสร็จ 100% (สำหรับใส่ข้อมูลย้อนหลัง)"
                            >
                              ⚡ บังคับเสร็จสิ้น 100%
                            </button>
                          )}
                        </div>
                      )}
                      
                      {(isProjectPlanner || currentUserRole === 'Site Engineer') && (
                        <div className="flex gap-1">
                          {isProjectPlanner && <button onClick={() => setCopyModalOpen(true)} className="bg-slate-700 text-slate-200 px-2 py-1 rounded text-[10px] hover:bg-slate-600 border border-slate-600 font-bold">คัดลอก</button>}
                          <button onClick={handleScheduleSaveCheck} disabled={isSubmitting} className="bg-rose-600 text-white px-2 py-1 rounded text-[10px] hover:bg-rose-700 font-bold flex items-center justify-center gap-1 min-w-[50px] disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer">
                             {isSubmitting ? <Loader2 className="animate-spin" size={12}/> : null}
                             {isSubmitting ? 'กำลังบันทึก...' : 'บันทึกแผน'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 💧⚡️ โซนสถานะมิเตอร์น้ำ & ไฟฟ้า (สาธารณูปโภค) สำหรับโฟร์แมนตรวจรับงาน 💧⚡️ */}
                <div className="bg-white border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">สาธารณูปโภค:</span>
                    <span className="text-xs font-bold text-slate-800">สถานะการติดตั้งมิเตอร์หน้างาน</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {/* 💧 มิเตอร์น้ำ */}
                    {(() => {
                      const status = selectedPlot.water_meter_status || 'NotStarted';
                      const img = selectedPlot.water_meter_image_url;
                      const meterNo = selectedPlot.water_meter_meter_no;
                      const isPaid = status === 'Paid';
                      const isInstalled = status === 'Installed' || !!img;
                      const isReceived = status === 'Received';

                      return (
                        <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all ${
                          isPaid 
                            ? 'bg-amber-50 border-amber-300 text-amber-900 ring-2 ring-amber-400/30 animate-pulse' 
                            : isInstalled 
                            ? 'bg-blue-50 border-blue-200 text-blue-900' 
                            : isReceived 
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900' 
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}>
                          <Droplets size={15} className="text-cyan-600 shrink-0" />
                          <span>มิเตอร์น้ำ:</span>
                          {isPaid && (
                            <span className="text-amber-800 font-black">💳 จ่ายเงินแล้ว (รอติด)</span>
                          )}
                          {isInstalled && !isReceived && (
                            <span className="text-blue-700 font-black">📸 ติดตั้งแล้ว {meterNo ? `(${meterNo})` : ''}</span>
                          )}
                          {isReceived && (
                            <span className="text-emerald-700 font-black">✅ สมบูรณ์</span>
                          )}
                          {!isPaid && !isInstalled && !isReceived && (
                            <span className="text-slate-500">{status === 'Submitting' ? 'กำลังยื่น' : status === 'Waiting' ? 'รอผล' : 'ยังไม่ดำเนินการ'}</span>
                          )}

                          {img && (
                            <button
                              type="button"
                              onClick={() => setMeterLightbox({
                                isOpen: true,
                                url: img,
                                title: `มิเตอร์น้ำ · แปลง ${selectedPlot.plot_name || selectedPlot.id}`,
                                meterNo: meterNo,
                                date: selectedPlot.water_meter_installed_date || selectedPlot.water_meter_date
                              })}
                              className="p-1 hover:bg-black/10 rounded-lg text-blue-600 transition-colors cursor-pointer"
                              title="ดูรูปถ่ายมิเตอร์น้ำ"
                            >
                              <Eye size={14} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setSelectedMeterModal({
                              isOpen: true,
                              plot: selectedPlot,
                              meterType: 'water_meter'
                            })}
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-black transition-all flex items-center gap-1 cursor-pointer ${
                              isPaid 
                                ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-xs' 
                                : 'bg-slate-200/80 hover:bg-slate-300 text-slate-800'
                            }`}
                          >
                            <Camera size={11} /> {isInstalled ? 'แก้รูป' : 'ถ่ายรูป'}
                          </button>
                        </div>
                      );
                    })()}

                    {/* ⚡️ มิเตอร์ไฟฟ้า */}
                    {(() => {
                      const status = selectedPlot.electric_meter_status || 'NotStarted';
                      const img = selectedPlot.electric_meter_image_url;
                      const meterNo = selectedPlot.electric_meter_meter_no;
                      const isPaid = status === 'Paid';
                      const isInstalled = status === 'Installed' || !!img;
                      const isReceived = status === 'Received';

                      return (
                        <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all ${
                          isPaid 
                            ? 'bg-amber-50 border-amber-300 text-amber-900 ring-2 ring-amber-400/30 animate-pulse' 
                            : isInstalled 
                            ? 'bg-blue-50 border-blue-200 text-blue-900' 
                            : isReceived 
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900' 
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}>
                          <Zap size={15} className="text-amber-600 shrink-0" />
                          <span>มิเตอร์ไฟฟ้า:</span>
                          {isPaid && (
                            <span className="text-amber-800 font-black">💳 จ่ายเงินแล้ว (รอติด)</span>
                          )}
                          {isInstalled && !isReceived && (
                            <span className="text-blue-700 font-black">📸 ติดตั้งแล้ว {meterNo ? `(${meterNo})` : ''}</span>
                          )}
                          {isReceived && (
                            <span className="text-emerald-700 font-black">✅ สมบูรณ์</span>
                          )}
                          {!isPaid && !isInstalled && !isReceived && (
                            <span className="text-slate-500">{status === 'Submitting' ? 'กำลังยื่น' : status === 'Waiting' ? 'รอผล' : 'ยังไม่ดำเนินการ'}</span>
                          )}

                          {img && (
                            <button
                              type="button"
                              onClick={() => setMeterLightbox({
                                isOpen: true,
                                url: img,
                                title: `มิเตอร์ไฟฟ้า · แปลง ${selectedPlot.plot_name || selectedPlot.id}`,
                                meterNo: meterNo,
                                date: selectedPlot.electric_meter_installed_date || selectedPlot.electric_meter_date
                              })}
                              className="p-1 hover:bg-black/10 rounded-lg text-amber-600 transition-colors cursor-pointer"
                              title="ดูรูปถ่ายมิเตอร์ไฟฟ้า"
                            >
                              <Eye size={14} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setSelectedMeterModal({
                              isOpen: true,
                              plot: selectedPlot,
                              meterType: 'electric_meter'
                            })}
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-black transition-all flex items-center gap-1 cursor-pointer ${
                              isPaid 
                                ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-xs' 
                                : 'bg-slate-200/80 hover:bg-slate-300 text-slate-800'
                            }`}
                          >
                            <Camera size={11} /> {isInstalled ? 'แก้รูป' : 'ถ่ายรูป'}
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                     {/* 🌟 โซน 2.5D Task-Linked Visual Progress (แสดงผลตามสถานะงานจริง) 🌟 */}
                     {houseTypes.find(t => t.id === selectedPlot?.house_type_id)?.visual_config && (
                         <div className="bg-slate-900 border-b-8 border-slate-950 p-6 sm:p-10 flex flex-col lg:flex-row items-center gap-8 relative overflow-hidden">
                            <div className="absolute top-1/2 left-1/4 -translate-y-1/2 w-64 h-64 bg-blue-500/20 blur-[100px] rounded-full pointer-events-none"></div>

                            {/* 🏗️ ฝั่งซ้าย: รูปภาพซ้อนเลเยอร์ตามค่าความคืบหน้าจริงของงานย่อย */}
                            <div className="relative w-full lg:w-1/2 aspect-[4/3] sm:aspect-[16/9] lg:aspect-square max-w-[500px] flex items-center justify-center bg-slate-950/40 p-2 rounded-2xl border border-slate-800">
                               {(() => {
                                  // 🧠 แกะลอจิกตรวจสอบสถานะเรียงตาม Z-Index
                                  const config = houseTypes.find(t => t.id === selectedPlot?.house_type_id).visual_config || {};
                                  const activeLayers: any[] = [];

                                  taskTemplates
                                     .filter(t => t.house_type_id === selectedPlot?.house_type_id)
                                     .forEach(task => {
                                        const taskConfig = config[task.id];
                                        if (!taskConfig) return; // งานนี้ไม่มีรูปข้ามไปเลย

                                        // ดึงเปอร์เซ็นต์ความคืบหน้าจริงของงานนี้จากแอป
                                        const actualProgress = latestUpdatesMap[`${selectedPlot.id}-${task.id}`]?.progress || 0;

                                        if (actualProgress === 100 && taskConfig.done_image) {
                                           activeLayers.push({ url: taskConfig.done_image, z: Number(taskConfig.done_z || 10), name: task.task_name });
                                        } else if (actualProgress > 0 && actualProgress < 100 && taskConfig.progress_image) {
                                           activeLayers.push({ url: taskConfig.progress_image, z: Number(taskConfig.progress_z || 10), name: task.task_name });
                                        }
                                     });

                                  // จัดลำดับเลเยอร์ภาพเพื่อป้องกันรูปเพี้ยน
                                  return activeLayers
                                     .sort((a, b) => a.z - b.z)
                                     .map((layer, idx) => (
                                        <img 
                                           key={idx}
                                           src={layer.url} 
                                           className="absolute inset-0 w-full h-full object-contain drop-shadow-2xl animate-fade-in" 
                                           style={{ zIndex: layer.z }}
                                           alt={layer.name} 
                                        />
                                     ));
                               })()}
                            </div>

                            {/* 📊 ฝั่งขวา: สรุปรายงานการประกอบร่างดิจิทัล */}
                            <div className="w-full lg:w-1/2 text-white space-y-4 relative z-10">
                               <div>
                                  <h3 className="text-2xl sm:text-3xl font-bold italic tracking-tighter mb-1 flex items-center gap-2">
                                     <Monitor className="text-blue-500" size={24}/> 2.5D DIGITAL TWIN
                                  </h3>
                                  <p className="text-slate-400 font-bold text-xs tracking-widest uppercase">แบบบ้าน: {selectedPlot?.type} (ประมวลผลรายงวดงานจริง)</p>
                               </div>

                               <div className="text-xs bg-slate-950/60 p-4 rounded-xl border border-slate-800 text-slate-400 font-medium leading-relaxed">
                                  <p>💡 ระบบจะคำนวณการแสดงผลภาพแบบแยกตามงวดงานจริงหน้าไซต์:</p>
                                  <ul className="list-disc list-inside mt-2 space-y-1 text-slate-300">
                                     <li>งวดงานสถานะ <span className="text-amber-400 font-bold">กำลังดำเนินการ (1-99%)</span> จะดึงภาพเลเยอร์โครงสร้างชั่วคราว</li>
                                     <li>งวดงานสถานะ <span className="text-emerald-400 font-bold">เสร็จสมบูรณ์ (100%)</span> จะดึงภาพสำเร็จมาประกอบร่างทับซ้อนตามลำดับเลเยอร์</li>
                                  </ul>
                               </div>
                            </div>
                         </div>
                     )}            
                     {/* Tabs for Construction vs Handover */}
                     <div className="flex bg-white border-b border-slate-200 mt-4 rounded-t-xl overflow-hidden">
                       <button 
                         onClick={() => setActiveHouseTab('construction')} 
                         className={`flex-1 py-4 text-sm font-bold flex items-center justify-center gap-2 transition-all ${activeHouseTab === 'construction' ? 'text-blue-600 border-b-4 border-blue-600 bg-blue-50' : 'text-slate-500 hover:bg-slate-50 border-b-4 border-transparent'}`}
                       >
                         <HardHat size={18} /> งานก่อสร้าง (Construction)
                       </button>
                       <button 
                         onClick={() => setActiveHouseTab('handover')} 
                         className={`flex-1 py-4 text-sm font-bold flex items-center justify-center gap-2 transition-all ${activeHouseTab === 'handover' ? 'text-purple-600 border-b-4 border-purple-600 bg-purple-50' : 'text-slate-500 hover:bg-slate-50 border-b-4 border-transparent'}`}
                       >
                         <ShieldAlert size={18} /> ตรวจรับบ้าน (Handover)
                       </button>
                        <button 
                          onClick={() => setActiveHouseTab('qc-config')} 
                          className={`flex-1 py-4 text-sm font-bold flex items-center justify-center gap-2 transition-all ${activeHouseTab === 'qc-config' ? 'text-indigo-600 border-b-4 border-indigo-600 bg-indigo-50' : 'text-slate-500 hover:bg-slate-50 border-b-4 border-transparent'}`}
                        >
                          <ShieldCheck size={18} /> ฟอร์มและแบบ QC
                        </button>
                     </div>

                     {activeHouseTab === 'construction' && (() => {
                        const tasksUpdatedToday = taskTemplates.filter(t => {
                          if (t.house_type_id !== selectedPlot?.house_type_id) return false;
                          return allUpdatesRecord.some((u: any) => 
                            u.plot_id === selectedPlot?.id && 
                            u.task_template_id === t.id && 
                            new Date(u.created_at).toLocaleDateString('en-CA') === new Date().toLocaleDateString('en-CA')
                          );
                        });

                         const totalPlotCost = taskTemplates.reduce((sum, task) => {
                          const isExcluded = selectedPlot?.house_types?.type_name 
                                          ? task.excluded_house_types?.includes(selectedPlot.house_types.type_name) 
                                          : false;
                          return sum + (isExcluded ? 0 : (Number(task.cost) || 0));
                        }, 0);
                        
                        return (
                     <div className="bg-[#f5f5f7] w-full border-t border-black/5 flex flex-col">
                       {/* 🔍 Search Bar & Filters */}
                       <div className="p-3 border-b border-black/5 bg-white shrink-0 flex flex-col sm:flex-row gap-3 items-center">
                         <div className="relative flex-1 w-full">
                           <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                             <Search size={16} className="text-slate-400" />
                           </div>
                           <input
                             type="text"
                             className="block w-full pl-10 pr-3 py-2 sm:py-2.5 border border-slate-200 rounded-xl leading-5 bg-slate-50 placeholder-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 sm:text-sm transition-colors"
                             placeholder="ค้นหางานก่อสร้าง (เช่น โครงสร้าง, หลังคา, กระเบื้อง)..."
                             value={taskSearchQuery}
                             onChange={(e) => setTaskSearchQuery(e.target.value)}
                           />
                         </div>
                         <label className="flex items-center gap-2 text-sm font-semibold text-slate-600 cursor-pointer w-full sm:w-auto bg-slate-50 px-3 py-2 sm:py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 transition-colors select-none">
                           <input 
                             type="checkbox" 
                             className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                             checked={hideCompletedTasks}
                             onChange={(e) => setHideCompletedTasks(e.target.checked)}
                           />
                           ซ่อนงานที่เสร็จแล้ว (100%)
                          </label>
                          <label className="flex items-center gap-2 text-sm font-semibold text-slate-600 cursor-pointer w-full sm:w-auto bg-slate-50 px-3 py-2 sm:py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 transition-colors select-none">
                            <input 
                              type="checkbox" 
                              className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                              checked={hideExcludedTasks}
                              onChange={(e) => setHideExcludedTasks(e.target.checked)}
                            />
                            ซ่อนงานข้อยกเว้น (N/A)
                          </label>
                       </div>

                        {/* 🏷️ คำอธิบายสัญลักษณ์ (Symbols Legend) */}
                        <div className="px-3 py-2 bg-slate-50 border-b border-black/5 text-[10px] sm:text-xs text-slate-600 flex flex-wrap items-center gap-x-4 gap-y-1.5 shrink-0">
                          <span className="font-bold text-slate-500 flex items-center gap-1">
                            <span>💡 สัญลักษณ์:</span>
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-blue-800">วิศวกรสนาม (SE):</span>
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[9px]">
                              <CheckCircle2 size={10} /> ผ่าน
                            </span>
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300 font-bold text-[9px]">
                              <Clock size={10} /> รอตรวจ
                            </span>
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-300 font-bold text-[9px]">
                              <AlertCircle size={10} /> สั่งแก้
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-purple-800">ผู้ตรวจสอบ (QC):</span>
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold text-[9px]">
                              <CheckCircle2 size={10} /> ผ่าน
                            </span>
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-300 font-bold text-[9px]">
                              <Search size={10} /> รอตรวจ
                            </span>
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-300 font-bold text-[9px]">
                              <AlertCircle size={10} /> สั่งแก้
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <TodayUpdatedBadge tasks={tasksUpdatedToday} label="อัปเดตวันนี้" />
                            <span className="inline-flex items-center gap-1 text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded text-[9px] font-bold">
                              <Truck size={10} className="text-blue-600" /> สั่งวัสดุ
                            </span>
                          </div>
                        </div>
                       
                       <div 
                         ref={tableScrollRef}
                         onScroll={handleTableScroll}
                         className="overflow-x-auto custom-scrollbar flex-1" 
                         style={{ maxHeight: '800px', overflowY: 'auto' }}
                       >
                       {isMobileLayout && <div className="text-center text-[10px] text-slate-400 font-bold py-2 bg-[#f5f5f7] border-b border-black/5">↔️ ปัดซ้าย-ขวา เพื่อดูตาราง ↔️</div>}
                         <table className={`text-left border-separate border-spacing-0 w-full relative ${isMobileLayout ? 'block' : 'min-w-[1200px]'}`}>
                         {!isMobileLayout && (
                         <thead className="sticky top-0 z-[60] bg-[#f5f5f7] shadow-sm text-[10px] sm:text-xs font-bold uppercase text-[#86868b] tracking-widest">
                           <tr>
                             <th className={`sticky left-0 bg-[#f5f5f7] z-[65] border-b border-r border-black/5 p-2.5 sm:p-3 ${isMobileLayout ? 'w-[220px] min-w-[220px] max-w-[220px]' : 'w-[280px] min-w-[280px] max-w-[280px]'} shadow-[4px_0_15px_-5px_rgba(0,0,0,0.1)]`}>
                                <div className="flex items-center justify-between gap-1">
                                  <span>Task Name</span>
                                  {tasksUpdatedToday.length > 0 ? (
                                    <TodayUpdatedBadge tasks={tasksUpdatedToday} label="วันนี้" maxNameLength={8} className="shadow-xs" />
                                  ) : (
                                    <span className="text-[9px] text-slate-400 font-normal normal-case tracking-normal">({taskTemplates.filter(t => t.house_type_id === selectedPlot?.house_type_id).length} งาน)</span>
                                  )}
                                </div>
                              </th>
                             {!isMobileLayout && <th className="sticky left-[280px] bg-[#f5f5f7] z-[65] border-b border-r border-black/5 p-3 sm:p-5 text-center w-[80px] min-w-[80px] max-w-[80px] shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]">Weight</th>}
                              <th className={`sticky ${isMobileLayout ? 'left-[220px]' : 'left-[360px]'} bg-[#f5f5f7] z-[65] border-b border-r border-black/5 p-3 sm:p-5 text-center w-[115px] sm:w-[140px] min-w-[115px] sm:min-w-[140px] max-w-[115px] sm:max-w-[140px] shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]`}>Start</th>
                             <th className={`sticky ${isMobileLayout ? 'left-[335px]' : 'left-[500px]'} bg-[#f5f5f7] z-[65] border-b border-r border-black/5 p-3 sm:p-5 text-center w-[70px] sm:w-[100px] min-w-[70px] sm:min-w-[100px] max-w-[70px] sm:max-w-[100px] text-pink-600`}>Duration</th>
                             <th className={`sticky ${isMobileLayout ? 'left-[405px]' : 'left-[600px]'} bg-[#f5f5f7] z-[65] border-b border-r border-black/5 p-3 sm:p-5 text-center w-[115px] sm:w-[140px] min-w-[115px] sm:min-w-[140px] max-w-[115px] sm:max-w-[140px] shadow-[6px_0_10px_-6px_rgba(0,0,0,0.1)]`}>Finish</th>
                                 {/* 🌟 2. ปรับหัวตารางวันที่ให้เรียงต่อเนื่อง และล็อกขนาดช่องละ 36px 🌟 */}
                                 <th className="bg-[#f5f5f7] border-b border-black/5 p-0 relative w-full z-[60]" style={{ minWidth: `${totalChartDays * 36}px`, height: isMobileLayout ? '40px' : '56px' }}>
                                    {todayTs >= chartStart && todayTs <= chartEnd && (
                                       <div className="absolute top-0 bottom-0 border-l-2 sm:border-l-[3px] border-dashed border-rose-500 z-[10] flex flex-col items-center pointer-events-none" style={{ left: `${getChartLeft(todayTs)}%` }}>
                                          <span className="bg-rose-500 text-white text-[7px] sm:text-[11px] font-bold px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-b-md sm:rounded-b-lg shadow-md mt-0 sm:mt-1">ปัจจุบัน</span>
                                       </div>
                                    )}
                                              
                                    <div className="absolute inset-0 flex pointer-events-none">
                                       {timeMarkers.map((m: any, i: any) => (
                                          <div key={i} className={`border-l h-full relative ${m.isMonth ? 'border-black/10 bg-slate-200/20' : 'border-black/5'}`} style={{position: 'absolute', left: `${m.left}%`, width: `${(1 / totalChartDays) * 100}%`}}>
                                                        
                                             {m.monthLabel && (
                                                <div className="absolute top-1.5 sm:top-2 left-1 bg-slate-800 text-white font-bold px-2 py-0.5 rounded shadow-sm text-[8px] sm:text-[10px] whitespace-nowrap z-30 border border-slate-700">
                                                   {m.monthLabel}
                                                </div>
                                             )}
                                                        
                                             {/* 🎯 บังคับจัดเลขวันที่ให้อยู่ตรงกลางช่องพอดีเป๊ะ (เติม 0 ข้างหน้าถ้าเป็นเลขหลักเดียว) */}
                                             <div className="absolute bottom-1 sm:bottom-2 w-full flex justify-center">
                                                <span className="text-[8px] sm:text-xs font-bold text-slate-400">{String(m.dayLabel).padStart(2, '0')}</span>
                                             </div>
                                          </div>
                                       ))}
                                    </div>
                                 </th>
                           </tr>
                         </thead>
                         )}
                         <tbody className={isMobileLayout ? 'block p-3 sm:p-0 bg-[#f5f5f7]' : ''}>
                          {props.loading ? (
                            Array.from({length: 6}).map((_, i) => (
                               <React.Fragment key={`skel-${i}`}>
                                  {/* Mobile Skeleton */}
                                  {isMobileLayout && (
                                  <tr className="bg-white border-b border-black/5 animate-pulse mb-3 rounded-xl overflow-hidden block shadow-sm table-row block">
                                     <td className="p-4 block w-full">
                                        <div className="flex justify-between mb-4"><div className="h-4 bg-slate-200 rounded w-1/2"></div><div className="h-4 bg-slate-200 rounded w-1/4"></div></div>
                                        <div className="h-3 bg-slate-200 rounded w-full mb-2"></div>
                                        <div className="h-8 bg-slate-200 rounded w-full mt-4"></div>
                                     </td>
                                  </tr>
                                  )}
                                  {/* PC Skeleton */}
                                  {!isMobileLayout && (
                                  <tr className="bg-white border-b border-black/5 animate-pulse table-row">
                                    <td className="p-3 h-[148px] w-[280px] bg-white sticky left-0 shadow-[4px_0_10px_-4px_rgba(0,0,0,0.1)] z-20"><div className="h-4 bg-slate-200 rounded w-3/4 mb-2 mt-2"></div><div className="h-3 bg-slate-200 rounded w-1/2"></div></td>
                                    <td className="p-3 w-[140px] sticky left-[280px] bg-white z-20"><div className="h-6 bg-slate-200 rounded w-full mt-2"></div></td>
                                    <td className="p-3 w-[100px] sticky left-[420px] bg-white z-20"><div className="h-6 bg-slate-200 rounded w-full mt-2"></div></td>
                                    <td className="p-3 w-[140px] sticky left-[520px] bg-white z-20 shadow-[6px_0_10px_-6px_rgba(0,0,0,0.1)]"><div className="h-6 bg-slate-200 rounded w-full mt-2"></div></td>
                                    <td className="p-3"><div className="h-8 bg-slate-200 rounded-full w-[40%] mt-2"></div></td>
                                  </tr>
                                  )}
                               </React.Fragment>
                            ))
                          ) : taskTemplates.filter(t => {
                            if (t.house_type_id !== selectedPlot.house_type_id) return false;
                            if (taskSearchQuery && !t.task_name.toLowerCase().includes(taskSearchQuery.toLowerCase())) return false;
                            if (hideCompletedTasks) {
                                const key = `${selectedPlot.id}-${t.id}`;
                                const tProgress = latestUpdatesMap[key]?.progress || 0;
                                if (tProgress === 100) return false;
                            }
                            if (hideExcludedTasks) {
                                const assignment = houseTaskIndex.assignmentByTask.get(t.id);
                                const isGlobalExcluded = selectedPlot?.house_types?.type_name ? t.excluded_house_types?.includes(selectedPlot.house_types.type_name) : false;
                                if (assignment?.is_excluded === true || isGlobalExcluded) return false;
                            }
                            return true;
                          }).map((task) => {
                            const key             = `${selectedPlot.id}-${task.id}`;
                                    const isUpdatedToday = latestUpdatesMap[key]?.updated_at && new Date(latestUpdatesMap[key].updated_at).toDateString() === new Date().toDateString();
                                    const assignment      = houseTaskIndex.assignmentByTask.get(task.id);

                            // ✅ Fixed: was schedulePlan[task.id] / actualDates[task.id]
                            const plan  = schedules[key]  || {};
                            const dates = taskDates[key]  || {};
                            const tProgress = latestUpdatesMap[key]?.progress || 0;
                            const tAction = latestUpdatesMap[key]?.action;
                            const tRole = latestUpdatesMap[key]?.role;
                            const isExcluded = assignment?.is_excluded === true;
                            
                            // Find the first time it reached 100% in the current streak
                            let first100DateInStreak = null;
                            const tUpdates = houseTaskIndex.updatesByTask.get(task.id) || [];
                            
                            for (let i = tUpdates.length - 1; i >= 0; i--) {
                                if (tUpdates[i].progress < 100) break;
                                first100DateInStreak = tUpdates[i].created_at || tUpdates[i].updated_at;
                            }

                            // 🌟 ตรวจสอบประวัติการตรวจของ SE (วิศวกรสนาม) และ QC (ผู้ตรวจสอบคุณภาพ)
                            let latestSEUpdate: any = null;
                            let latestQCUpdate: any = null;

                            for (let i = tUpdates.length - 1; i >= 0; i--) {
                              const u = tUpdates[i];
                              const act = u.action || '';
                              const role = u.role || '';
                              if (!latestSEUpdate && (
                                act.includes('Site Engineer') ||
                                role === 'Site Engineer' ||
                                act === 'วิศวกรอนุมัติ' ||
                                act === 'วิศวกรสั่งแก้'
                              )) {
                                latestSEUpdate = u;
                              }
                              if (!latestQCUpdate && (
                                act.includes('QC') ||
                                role === 'QC' || act.includes('PE อนุมัติ') || act.includes('PE สั่งแก้')
                              )) {
                                latestQCUpdate = u;
                              }
                              if (latestSEUpdate && latestQCUpdate) break;
                            }

                            const mapRole = latestUpdatesMap[key]?.role;
                            const mapAction = latestUpdatesMap[key]?.action || '';
                            if (!latestSEUpdate && (mapRole === 'Site Engineer' || mapAction.includes('Site Engineer'))) {
                              latestSEUpdate = latestUpdatesMap[key];
                            }
                            if (!latestQCUpdate && (mapRole === 'QC' || mapAction.includes('QC') || mapAction.includes('PE อนุมัติ') || mapAction.includes('PE สั่งแก้'))) {
                              latestQCUpdate = latestUpdatesMap[key];
                            }

                            const isQCAction = (u: any) => u && (u.role === 'QC' || String(u.action || '').includes('QC') || String(u.action || '').includes('PE อนุมัติ') || String(u.action || '').includes('PE สั่งแก้'));
                            const isSEAction = (u: any) => u && (u.role === 'Site Engineer' || String(u.action || '').includes('Site Engineer') || String(u.action || '').includes('วิศวกร'));

                            const isQCApproved = (u: any) => isQCAction(u) && (String(u.action || '').includes('อนุมัติ') || String(u.action || '').includes('ผ่าน'));
                            const isQCRejected = (u: any) => isQCAction(u) && (String(u.action || '').includes('สั่งแก้') || String(u.action || '').includes('ไม่อนุมัติ') || String(u.action || '').includes('ไม่ผ่าน') || String(u.action || '').includes('แจ้งแก้ไข'));

                            const isSEApproved = (u: any) => isSEAction(u) && (String(u.action || '').includes('อนุมัติ') || String(u.action || '').includes('ผ่าน'));
                            const isSERejected = (u: any) => isSEAction(u) && (String(u.action || '').includes('สั่งแก้') || String(u.action || '').includes('ไม่อนุมัติ') || String(u.action || '').includes('ไม่ผ่าน') || String(u.action || '').includes('แจ้งแก้ไข'));

                            let seStatus: 'passed' | 'pending' | 'rejected' | 'none' = 'none';
                            let qcStatus: 'passed' | 'pending' | 'rejected' | 'none' | 'na' = (task.require_qc === false) ? 'na' : 'none';

                            if (tProgress === 100) {
                              if (isQCApproved(latestQCUpdate)) {
                                seStatus = 'passed';
                                qcStatus = task.require_qc === false ? 'na' : 'passed';
                              } else if (isQCRejected(latestQCUpdate)) {
                                seStatus = 'passed';
                                qcStatus = 'rejected';
                              } else if (isSEApproved(latestSEUpdate)) {
                                seStatus = 'passed';
                                qcStatus = task.require_qc === false ? 'na' : 'pending';
                              } else if (isSERejected(latestSEUpdate)) {
                                seStatus = 'rejected';
                                qcStatus = task.require_qc === false ? 'na' : 'none';
                              } else {
                                seStatus = 'pending';
                                qcStatus = task.require_qc === false ? 'na' : 'none';
                              }
                            } else if (tProgress === 95) {
                              if (isQCRejected(latestQCUpdate)) {
                                seStatus = 'passed';
                                qcStatus = 'rejected';
                              } else {
                                seStatus = 'rejected';
                                qcStatus = task.require_qc === false ? 'na' : 'none';
                              }
                            } else {
                              seStatus = 'none';
                              qcStatus = task.require_qc === false ? 'na' : 'none';
                            }

                            const seInspector = latestSEUpdate?.user_name || '';
                            const seDate = latestSEUpdate?.created_at ? new Date(latestSEUpdate.created_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : '';
                            const qcInspector = latestQCUpdate?.user_name || '';
                            const qcDate = latestQCUpdate?.created_at ? new Date(latestQCUpdate.created_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : '';

                            const isTaskCompleted = tProgress === 100;
                            let rawDateToUse = first100DateInStreak || dates?.end;
                            
                            const actualEndRaw = rawDateToUse ? new Date(rawDateToUse).toLocaleDateString('en-GB',{day:'2-digit',month:'2-digit',year:'2-digit'}) : '-';
                            let actualEndUI = <div className="w-full text-[9px] sm:text-[11px] font-bold text-green-600 text-center">{actualEndRaw}</div>;
                            
                            if (tProgress === 100 && actualEndRaw !== '-') {
                                if (qcStatus === 'passed' || (seStatus === 'passed' && task.require_qc === false)) {
                                  actualEndUI = <div className="flex items-center justify-center gap-1 w-full text-[9px] sm:text-[11px] font-bold text-emerald-600 text-center"><span>{actualEndRaw}</span><span className="text-[7px] bg-emerald-100 text-emerald-800 px-1 py-0.5 rounded font-bold whitespace-nowrap">✅ สำเร็จ</span></div>;
                                } else if (seStatus === 'passed' && qcStatus === 'pending') {
                                  actualEndUI = <div className="flex items-center justify-center gap-1 w-full text-[9px] sm:text-[11px] font-bold text-purple-600 text-center"><span>{actualEndRaw}</span><span className="text-[7px] bg-purple-100 text-purple-800 px-1 py-0.5 rounded font-bold whitespace-nowrap">🔍 รอ QC</span></div>;
                                } else if (seStatus === 'pending') {
                                  actualEndUI = <div className="flex items-center justify-center gap-1 w-full text-[9px] sm:text-[11px] font-bold text-amber-600 text-center"><span>{actualEndRaw}</span><span className="text-[7px] bg-amber-100 text-amber-800 px-1 py-0.5 rounded font-bold whitespace-nowrap">⏳ รอ SE</span></div>;
                                } else {
                                  actualEndUI = <div className="flex items-center justify-center gap-1 w-full text-[9px] sm:text-[11px] font-bold text-emerald-600 text-center"><span>{actualEndRaw}</span><span className="text-[7px] bg-emerald-100 text-emerald-800 px-1 py-0.5 rounded font-bold whitespace-nowrap">✅ สำเร็จ</span></div>;
                                }
                            } else if (actualEndRaw !== '-') {
                                actualEndUI = <div className="w-full text-[9px] sm:text-[11px] font-bold text-blue-600 text-center">-</div>;
                            }

                            // Timestamps for Gantt bars
                            const aStartTs = dates?.start ? new Date(dates.start).getTime() : null;
                            const aEndTs   = dates?.end   ? new Date(dates.end).getTime()   : (aStartTs ? Date.now() : null);

                            // ✅ Added: pStartTs / pEndTs / statusObj were missing — used by Gantt chart at line 2950–2955
                            const pStartTs  = plan.planned_start ? new Date(plan.planned_start).getTime() : null;
                            const pEndTs    = plan.planned_end   ? new Date(plan.planned_end).getTime()   : null;
                            const statusObj = getTaskStatus(plan.planned_end, dates?.end, tProgress);

                            // Realtime Pickaxe Logic
                            const hasUpdateToday = allUpdatesRecord.some((u: any) => u.plot_id === selectedPlot.id && u.task_template_id === task.id && new Date(u.created_at).toLocaleDateString('en-CA') === new Date().toLocaleDateString('en-CA'));

                            // Material Request Logic
                            const matReq = materialRequests?.find(m => m.plot_id === selectedPlot.id && m.task_template_id === task.id);

                            // Card view helpers
                            const contractorName  = assignment ? assignment.contractor_name  : '';
                            const contractorPhone = assignment ? assignment.contractor_phone : '';
                            let durationText = '-';
                            if (plan.planned_start && plan.planned_end) {
                              const diff = new Date(plan.planned_end).getTime() - new Date(plan.planned_start).getTime();
                              durationText = `${Math.max(0, Math.ceil(diff / 86400000)) + 1} วัน`;
                            }
                            let actualDurationText = '-';
                            if (dates?.start) {
                              const aEnd = dates.end ? new Date(dates.end).getTime() : Date.now();
                              actualDurationText = `${Math.max(0, Math.ceil((aEnd - new Date(dates.start).getTime()) / 86400000)) + 1} วัน`;
                            }

                            const openTaskProgress = () => {
                              if (isExcluded) {
                                showAlert ? showAlert('ข้อยกเว้นงาน', `งาน "${task.task_name}" ไม่มีในแบบบ้านของแปลงนี้ (N/A)`) : appAlert(`งาน "${task.task_name}" ไม่มีในแบบบ้านของแปลงนี้ (N/A)`);
                                return;
                              }
                              setSelectedTask(task);
                              setTaskReturnView('house-detail');
                              setView('task-progress');
                            };

                            return (
                                <React.Fragment key={task.id}>
                                  {/* 📱 1. โซนมือถือ: แบบการ์ด (Mobile Card View) */}
                                  {isMobileLayout && (
                                      <tr className="block mb-4">
                                        <td className="block bg-white rounded-[1.5rem] shadow-[0_8px_30px_-10px_rgba(0,0,0,0.1)] p-5 border border-black/5 relative overflow-hidden">
                                            {/* แถบสีด้านบนการ์ด บอกสถานะ 100% */}
                                            {tProgress === 100 && <div className="absolute top-0 left-0 w-full h-1.5 bg-emerald-400"></div>}

                                            {/* หัวการ์ด: ชื่องาน & ป้าย % */}
                                            <div className="flex items-start justify-between mb-4 border-b border-slate-100 pb-3 mt-1">
                                              <div className="flex items-start gap-2.5 pr-2">
                                                  <span className="text-[10px] font-bold text-slate-400 bg-[#f5f5f7] px-2 py-0.5 rounded border mt-0.5 shrink-0">#{task.task_order}</span>
                                                  <div>
                                                    <h4 className="font-bold text-[#1d1d1f] text-sm leading-tight mb-1">{task.task_name}</h4>
                                                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                                      {contractorName ? (
                                                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-100"><HardHat size={12} /> {contractorName ? `${String(contractorName).split(' ')[0]} ${contractorPhone ? `(${contractorPhone})` : ''}` : 'ยังไม่ระบุ'}</span>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400 bg-[#f5f5f7] px-2 py-0.5 rounded-md"><Users size={12} /> ยังไม่ระบุช่าง</span>
                                                    )}
                                                      {renderSEBadge(seStatus, seInspector, seDate, openTaskProgress)}
                                                      {renderQCBadge(qcStatus, qcInspector, qcDate, task.require_qc, openTaskProgress)}
                                                      {assignment?.foreman_name && (
                                                        <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100" title={`โฟร์แมนผู้รับผิดชอบงานนี้: ${assignment.foreman_name}`}>
                                                          👤 {assignment.foreman_name}
                                                        </span>
                                                      )}
                                                    </div>
                                                  </div>
                                              </div>
                                              <div className="flex flex-col items-end gap-1 shrink-0">
                                                {isExcluded ? (
                                                  <div className="px-2.5 py-1 rounded-xl text-xs font-bold bg-slate-200 text-slate-500">N/A</div>
                                                ) : (
                                                  <>
                                                    <div className={`px-2.5 py-1 rounded-xl text-xs font-bold ${tProgress === 100 ? 'bg-emerald-100 text-emerald-700' : tProgress > 0 ? 'bg-blue-100 text-blue-700' : 'bg-[#f5f5f7] text-[#86868b]'}`}>
                                                        {tProgress}%
                                                    </div>
                                                    <div className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${statusObj.color}`}>
                                                        {statusObj.label}
                                                    </div>
                                                  </>
                                                )}
                                              </div>
                                            </div>

                                            {/* ข้อมูลวันที่: แผนงาน vs ทำจริง */}
                                            <div className="grid grid-cols-2 gap-3 mb-5">
                                              <div className="bg-[#f5f5f7] rounded-xl p-3 border border-slate-100 relative overflow-hidden">
                                                  <div className="absolute top-0 left-0 w-1 h-full bg-slate-300"></div>
                                                  <span className="text-[9px] font-bold uppercase text-[#86868b] block mb-1.5 flex items-center gap-1"><Calendar size={10}/> แผนงาน</span>
                                                  <div className="text-[10px] font-bold text-[#1d1d1f] space-y-0.5">
                                                    <p>เริ่ม: <span className="text-slate-900">{plan.planned_start ? new Date(plan.planned_start).toLocaleDateString('th-TH',{day:'numeric',month:'short'}) : '-'}</span></p>
                                                    <p>จบ: <span className="text-slate-900">{plan.planned_end ? new Date(plan.planned_end).toLocaleDateString('th-TH',{day:'numeric',month:'short'}) : '-'}</span></p>
                                                  </div>
                                                  <div className="text-[10px] font-bold text-pink-500 mt-2 bg-pink-50 inline-block px-1.5 py-0.5 rounded">{durationText}</div>
                                              </div>
                                              <div className="bg-blue-50/50 rounded-xl p-3 border border-blue-100/50 relative overflow-hidden">
                                                  <div className="absolute top-0 left-0 w-1 h-full bg-blue-400"></div>
                                                  <span className="text-[9px] font-bold uppercase text-blue-500 block mb-1.5 flex items-center gap-1"><Activity size={10}/> ทำจริง</span>
                                                  <div className="text-[10px] font-bold text-blue-800 space-y-0.5">
                                                    <p>เริ่ม: <span className="text-blue-900">{dates?.start ? new Date(dates.start).toLocaleDateString('th-TH',{day:'numeric',month:'short'}) : '-'}</span></p>
                                                    <p>จบ: <span className="text-blue-900">{dates?.end ? new Date(dates.end).toLocaleDateString('th-TH',{day:'numeric',month:'short'}) : '-'}</span></p>
                                                  </div>
                                                  <div className="text-[10px] font-bold text-blue-600 mt-2 bg-blue-100/50 inline-block px-1.5 py-0.5 rounded">{actualDurationText}</div>
                                              </div>
                                            </div>

                                            {/* Progress Bar */}
                                            <div className="mb-5">
                                              <div className="flex justify-between items-end mb-1.5">
                                              <span className="text-[10px] font-bold text-[#86868b]">ความคืบหน้างวดงาน</span>
                                              {hasUpdateToday && (
                                             <div className="absolute top-1.5 right-1.5 bg-orange-100 text-orange-600 p-1 rounded-full shadow-sm" title="มีการอัปเดตใหม่วันนี้!">
                                                <Pickaxe size={12} className="animate-bounce" />
                                             </div>
                                              )}
                                              </div>
                                              {isExcluded ? (
                                                <div className="w-full bg-slate-200 rounded-full h-3"></div>
                                              ) : (
                                                <div className="w-full bg-[#f5f5f7] rounded-full h-3 overflow-hidden border border-black/5">
                                                    <div className={`h-full rounded-full transition-all duration-1000 ${tProgress === 100 ? 'bg-gradient-to-r from-emerald-400 to-emerald-500' : 'bg-gradient-to-r from-blue-500 to-indigo-500'}`} style={{ width: `${tProgress}%` }}></div>
                                                </div>
                                              )}
                                            </div>

                                            {/* 📦 ปุ่มสั่งวัสดุ / สถานะ (Mobile) */}
                                            {(isProjectPlanner || currentUserRole === 'Foreman' || currentUserRole === 'Site Engineer' || currentUserRole === 'Project Planner' || currentUserRole === 'Project Engineer' || currentUserRole === 'Admin' || currentUserRole === 'Owner') && (() => {
                                              const taskRequests = materialRequests?.filter((r: any) => String(r.plot_id) === String(selectedPlot.id) && String(r.task_template_id) === String(task.id)) || [];
                                              const currentRequest = taskRequests.sort((a: any, b: any) => new Date(b.requested_at).getTime() - new Date(a.requested_at).getTime())[0];
                                              if (!currentRequest) {
                                                return (
                                                  <button onClick={(e) => { e.stopPropagation(); setRequestMaterialTask(task); }} className="w-full mb-3 py-3 bg-blue-50 border border-blue-200 text-blue-600 hover:bg-blue-100 text-[11px] sm:text-xs font-bold rounded-xl active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm">
                                                    <Truck size={16}/> สั่งวัสดุ
                                                  </button>
                                                );
                                              }
                                              
                                              if (currentRequest.status === 'requested') {
                                                return (
                                                  <div className="flex gap-2 mb-3 w-full">
                                                    <div className="flex-[2] py-3 bg-amber-50 border border-amber-200 text-amber-600 text-[11px] sm:text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 shadow-sm"><Clock size={16}/> รอสโตร์</div>
                                                    <button onClick={(e) => { e.stopPropagation(); setReceiptUploadTask(task); }} className="flex-[1] py-3 bg-blue-50 border border-blue-200 text-blue-600 hover:bg-blue-100 text-[11px] sm:text-xs font-bold rounded-xl active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm">
                                                      <Camera size={16}/> รับเอง
                                                    </button>
                                                  </div>
                                                );
                                              } else if (currentRequest.status === 'ordered') {
                                                return (
                                                  <div className="flex flex-col gap-1 w-full mb-3">
                                                    {currentRequest.pr_number && (
                                                      <div className="text-[10px] text-indigo-600 font-bold bg-indigo-50 border border-indigo-200 rounded-lg px-2 py-1 flex items-center gap-1"><Package size={12}/> PR: {currentRequest.pr_number}</div>
                                                    )}
                                                    <div className="flex gap-2 w-full">
                                                      <div className="flex-[2] py-3 bg-orange-50 border border-orange-200 text-orange-600 text-[11px] sm:text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 shadow-sm"><Truck size={16}/> รอของเข้า</div>
                                                      <button onClick={(e) => { e.stopPropagation(); setReceiptUploadTask(task); }} className="flex-[1] py-3 bg-blue-50 border border-blue-200 text-blue-600 hover:bg-blue-100 text-[11px] sm:text-xs font-bold rounded-xl active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm">
                                                        <Camera size={16}/> รับของ
                                                      </button>
                                                    </div>
                                                  </div>
                                                );
                                              } else if (currentRequest.status === 'partial') {
                                                return (
                                                  <div className="flex gap-2 mb-3 w-full flex-wrap">
                                                    <button onClick={(e) => { e.stopPropagation(); setViewHistoryTask(task); }} className="flex-[2] py-3 bg-blue-50 border border-blue-200 text-blue-600 hover:bg-blue-100 text-[11px] sm:text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 shadow-sm">
                                                      <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></div> ทยอยเข้า (ดูประวัติ)
                                                    </button>
                                                    <button onClick={(e) => { e.stopPropagation(); setReceiptUploadTask(task); }} className="flex-[1] py-3 bg-blue-50 border border-blue-200 text-blue-600 hover:bg-blue-100 text-[11px] sm:text-xs font-bold rounded-xl active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm">
                                                      <PlusCircle size={16}/> เพิ่มรูป
                                                    </button>
                                                    <button onClick={(e) => { e.stopPropagation(); setRequestMaterialTask(task); }} className="flex-[1] py-3 bg-indigo-50 border border-indigo-200 text-indigo-600 hover:bg-indigo-100 text-[11px] sm:text-xs font-bold rounded-xl active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm">
                                                      <Truck size={16}/> สั่งเพิ่ม
                                                    </button>
                                                  </div>
                                                );
                                              } else if (currentRequest.status === 'received') {
                                                return (
                                                  <div className="flex gap-2 mb-3 w-full flex-wrap">
                                                    <button onClick={(e) => { e.stopPropagation(); setViewHistoryTask(task); }} className="flex-[2] py-3 bg-emerald-50 border border-emerald-200 text-emerald-600 hover:bg-emerald-100 text-[11px] sm:text-xs font-bold rounded-xl active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm">
                                                      <CheckCircle size={16}/> ของครบ (ประวัติ)
                                                    </button>
                                                    <button onClick={(e) => { e.stopPropagation(); setReceiptUploadTask(task); }} className="flex-[1] py-3 bg-blue-50 border border-blue-200 text-blue-600 hover:bg-blue-100 text-[11px] sm:text-xs font-bold rounded-xl active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm">
                                                      <PlusCircle size={16}/> เพิ่มรูป
                                                    </button>
                                                    <button onClick={(e) => { e.stopPropagation(); setRequestMaterialTask(task); }} className="flex-[1] py-3 bg-indigo-50 border border-indigo-200 text-indigo-600 hover:bg-indigo-100 text-[11px] sm:text-xs font-bold rounded-xl active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm">
                                                      <Truck size={16}/> สั่งเพิ่ม
                                                    </button>
                                                  </div>
                                                );
                                              }
                                              return null;
                                            })()}

                                            {/* ปุ่มกด Action */}
                                            <div className="flex gap-2">
                                              {(isProjectPlanner || currentUserRole === 'Project Planner' || currentUserRole === 'Project Engineer' || currentUserRole === 'Admin' || currentUserRole === 'Owner' || currentUserRole === 'Procurement') && (
                                                  <button onClick={(e) => { e.stopPropagation(); setAssignModal({ isOpen: true, task: task, name: contractorName, phone: contractorPhone }); }} className="flex-[1] py-3 bg-white border-2 border-black/5 text-[#86868b] text-[11px] font-bold rounded-xl hover:bg-[#f5f5f7] hover:border-black/10 active:scale-95 transition-all flex flex-col items-center justify-center gap-1 shadow-sm">
                                                    <UserCog size={16} className={contractorName ? 'text-amber-500' : 'text-slate-400'} /> {contractorName ? 'เปลี่ยนช่าง' : 'เลือกช่าง'}
                                                  </button>
                                              )}
                                              <button onClick={(e) => { e.stopPropagation(); openTaskProgress(); }} className={`flex-[2] py-3 ${isExcluded ? 'bg-slate-200 border-slate-300 text-slate-400 cursor-not-allowed' : tProgress === 100 ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-700 active:scale-95 text-white active:translate-y-[4px] active:border-b-0' : 'bg-slate-800 hover:bg-slate-700 border-slate-900 active:scale-95 text-white active:translate-y-[4px] active:border-b-0'} text-[11px] sm:text-xs font-bold rounded-xl transition-all flex flex-col items-center justify-center gap-1 shadow-md border-b-4`}>
                                                  <Camera size={16} className={isExcluded ? 'text-slate-300' : tProgress === 100 ? 'text-emerald-100' : 'text-blue-300'} /> {isExcluded ? 'ไม่มีงานนี้ (N/A)' : tProgress === 100 ? 'ดูประวัติ / แจ้งซ่อม' : 'อัปเดตความคืบหน้า'}
                                              </button>

                                            </div>
                                        </td>
                                      </tr>
                                  )}

                                  {/* 💻 2. โซน PC: ตาราง Gantt Chart (ซ่อนในมือถือ โชว์เฉพาะใน PC) */}
                                  {!isMobileLayout && (
                                  <tr className={`group transition-colors cursor-pointer table-row ${isExcluded ? 'bg-slate-50 opacity-80' : 'bg-white hover:bg-slate-50/80'}`} onClick={(e: any) => { 
                                      const target = e.target as HTMLElement; 
                                      if (target) { 
                                        if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'BUTTON') return; 
                                        if (typeof target.closest === 'function' && (target.closest('button') || target.closest('select') || target.closest('input'))) return; 
                                      } 
                                      openTaskProgress(); 
                                  }}>
                                {/* 🌟 2. [ฉบับแก้ไข] บีบความสูงแถวฝั่งซ้าย ล็อก Task Name 2 บรรทัด และล็อกคอลัมน์ให้อยู่กับที่ 🌟 */}
                                {/* 🌟 ปรับขยายความสูงแถว เพื่อไม่ให้เบอร์โทรโดนทับ (มือถือ 90px / คอม 100px) */}
                                 <td className={`p-2 sm:p-2.5 border-b border-r border-black/5 ${isMobileLayout ? 'min-h-[135px] w-[220px] min-w-[220px] max-w-[220px] z-[45]' : 'h-[148px] min-h-[148px] w-[280px] min-w-[280px] max-w-[280px] z-[45]'} flex flex-col justify-between bg-white sticky left-0 shadow-[4px_0_10px_-4px_rgba(0,0,0,0.1)]`}>
                                    <div className="min-w-0">
                                        <div className="flex items-start justify-between gap-1.5">
                                          <div className="flex items-start gap-1.5 min-w-0 flex-1">
                                            <span className="text-[10px] sm:text-xs font-bold text-slate-400 shrink-0 bg-[#f5f5f7] px-1.5 py-0.5 rounded border mt-0.5">#{task.task_order}</span>
                                            {/* 🎯 บังคับชื่องานให้แสดงสูงสุด 2 บรรทัดเท่ากันหมด */}
                                            <h4 className="font-bold text-[#1d1d1f] text-xs sm:text-sm leading-tight text-ellipsis overflow-hidden [display:-webkit-box] [-webkit-line-clamp:2] [-webkit-box-orient:vertical]" title={task.task_name}>
                                               {task.task_name}
                                            </h4>
                                          </div>
                                          {/* ⛏️ ไอคอนคนทำงาน จะโชว์เฉพาะงานที่มีการอัปเดต "วันนี้" วางมุมบนขวา สะอาดตา ชัดเจน */}
                                          {hasUpdateToday && (
                                             <span title="มีการอัปเดตงานในวันนี้" className="inline-flex items-center gap-0.5 bg-orange-100 text-orange-700 border border-orange-200 px-1.5 py-0.5 rounded text-[9px] font-bold shadow-xs shrink-0 animate-pulse">
                                                <Pickaxe size={11} className="text-orange-600" />
                                                <span className="hidden sm:inline">วันนี้</span>
                                             </span>
                                          )}
                                       </div>
                                    </div>

                                    {/* 🔄 ปุ่มสัญลักษณ์จัดช่าง (เปิดสิทธิ์ให้ Project Planner และ Procurement กดได้) */}
                                    <div className="flex flex-col gap-1 mt-1 border-t border-slate-100 pt-1">
                                       <div className="flex items-center justify-between gap-1">
                                         {assignment ? (
                                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                               <div className="w-5 h-5 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
                                                  <HardHat size={11} className="text-blue-600"/>
                                               </div>
                                               <div className="flex flex-col min-w-0 flex-1">
                                                  <span className="text-[10px] sm:text-xs font-bold text-blue-700 truncate">{assignment.contractor_name ? assignment.contractor_name.split(' ')[0] : 'ไม่ระบุ'}</span>
                                                  {assignment.contractor_phone && <span className="text-[9px] sm:text-[10px] font-medium text-slate-400 truncate">📞 {assignment.contractor_phone}</span>}
                                                  {assignment?.foreman_name && (
                                                    <span className="text-[9px] font-bold text-indigo-600 truncate block" title={`โฟร์แมนผู้รับผิดชอบงานนี้: ${assignment.foreman_name}`}>
                                                      👤 {assignment.foreman_name}
                                                    </span>
                                                  )}
                                               </div>
                                               {/* ✅ แก้ไขปุ่มเปลี่ยนช่าง (รูปเฟือง UserCog) ให้เรียก Modal ถูกต้อง */}
                                               {(isAdmin || isProjectPlanner || isProcurement) && (
                                                  <button onClick={(e) => { e.stopPropagation(); setAssignModal({ isOpen: true, task: task, name: assignment.contractor_name || '', phone: assignment.contractor_phone || '' }); }} className="w-5 h-5 rounded-full hover:bg-[#f5f5f7] flex items-center justify-center text-slate-400 hover:text-blue-600 shrink-0 transition-colors" title="เปลี่ยนช่าง">
                                                     <UserCog size={12} />
                                                  </button>
                                               )}
                                            </div>
                                         ) : (
                                            <div className="w-full">
                                               {/* ✅ แก้ไขปุ่มระบุช่าง ให้เรียก Modal ถูกต้อง */}
                                               {(isAdmin || isProjectPlanner || isProcurement) ? (
                                                  <button 
                                                     onClick={(e) => { e.stopPropagation(); setAssignModal({ isOpen: true, task: task, name: '', phone: '' }); }}
                                                     className="flex items-center gap-1 text-[10px] sm:text-xs font-bold text-rose-500 hover:text-rose-600 bg-rose-50/50 hover:bg-rose-50 border border-rose-200/60 border-dashed px-2 py-0.5 rounded-md transition-colors w-full justify-center"
                                                  >
                                                     <PlusCircle size={12}/> ระบุช่าง
                                                  </button>
                                               ) : (
                                                  <span className="text-[10px] sm:text-xs font-bold text-slate-400 italic">ยังไม่ระบุช่าง</span>
                                               )}
                                            </div>
                                         )}
                                       </div>
                                       
                                       {/* 🔍 สัญลักษณ์สถานะตรวจงาน: วิศวกรสนาม (SE) และ ผู้ตรวจสอบ (QC) */}
                                       <div className="flex items-center gap-1.5 py-0.5">
                                          {renderSEBadge(seStatus, seInspector, seDate, openTaskProgress)}
                                          {renderQCBadge(qcStatus, qcInspector, qcDate, task.require_qc, openTaskProgress)}
                                       </div>
                                       {/* 🌟 แสดงเปอร์เซ็นต์งาน + สถานะล่าช้า/เร็วกว่าแผน */}
                                       <div className="flex items-center justify-between">
                                          <div className="flex items-center gap-1.5 flex-1 pr-2">
                                             {isExcluded ? (
                                                <span className="text-[9px] sm:text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full line-through">N/A</span>
                                             ) : (
                                                <>
                                                   <div className="w-full bg-[#f5f5f7] rounded-full h-1.5 max-w-[80px]">
                                                      <div className={`h-full rounded-full transition-all duration-1000 ${tProgress === 100 ? 'bg-gradient-to-r from-emerald-400 to-emerald-500' : 'bg-gradient-to-r from-blue-500 to-indigo-500'}`} style={{ width: `${tProgress}%` }}></div>
                                                   </div>
                                                   <span className="text-[9px] sm:text-[10px] font-bold text-[#86868b]">{tProgress}%</span>
                                                </>
                                             )}
                                          </div>
                                          <div className="flex items-center gap-1 shrink-0">
                                            {/* 📦 ปุ่มสั่งวัสดุ / สถานะการเบิก (แสดงเฉพาะคนที่สั่งได้) */}
                                            {(isProjectPlanner || currentUserRole === 'Foreman' || currentUserRole === 'Site Engineer' || currentUserRole === 'Project Planner' || currentUserRole === 'Project Engineer' || currentUserRole === 'Admin' || currentUserRole === 'Owner') && (() => {
                                              const taskRequests = materialRequests?.filter((r: any) => String(r.plot_id) === String(selectedPlot.id) && String(r.task_template_id) === String(task.id)) || [];
                                              const currentRequest = taskRequests.sort((a: any, b: any) => new Date(b.requested_at).getTime() - new Date(a.requested_at).getTime())[0];
                                              if (!currentRequest) {
                                                return (
                                                  <button onClick={(e) => { e.stopPropagation(); setRequestMaterialTask(task); }} className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center gap-1 transition-colors whitespace-nowrap"><Truck size={10}/> สั่งวัสดุ</button>
                                                );
                                              }
                                              
                                              if (currentRequest.status === 'requested') {
                                                return (
                                                  <div className="flex items-center gap-1">
                                                    <span className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-600 flex items-center gap-1 whitespace-nowrap"><Clock size={10}/> รอสโตร์</span>
                                                    <button onClick={(e) => { e.stopPropagation(); setReceiptUploadTask(task); }} className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center gap-1 transition-colors whitespace-nowrap"><Camera size={10}/> รับเอง</button>
                                                  </div>
                                                );
                                              } else if (currentRequest.status === 'ordered') {
                                                return (
                                                  <div className="flex flex-col gap-1 justify-center">
                                                    {currentRequest.pr_number && (
                                                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-indigo-200 bg-indigo-50 text-indigo-600 flex items-center gap-1 whitespace-nowrap w-fit"><Package size={10}/> PR: {currentRequest.pr_number}</span>
                                                    )}
                                                    <div className="flex items-center gap-1">
                                                      <span className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border border-orange-200 bg-orange-50 text-orange-600 flex items-center gap-1 whitespace-nowrap"><Truck size={10}/> รอของเข้า</span>
                                                      <button onClick={(e) => { e.stopPropagation(); setReceiptUploadTask(task); }} className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center gap-1 transition-colors whitespace-nowrap"><Camera size={10}/> รับของ</button>
                                                    </div>
                                                  </div>
                                                );
                                              } else if (currentRequest.status === 'partial') {
                                                return (
                                                  <div className="flex items-center gap-1">
                                                    <button onClick={(e) => { e.stopPropagation(); setViewHistoryTask(task); }} className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center gap-1 transition-colors whitespace-nowrap"><div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse"></div> ทยอยเข้า</button>
                                                    <button onClick={(e) => { e.stopPropagation(); setReceiptUploadTask(task); }} className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center gap-1 transition-colors whitespace-nowrap"><PlusCircle size={10}/> เพิ่มรูป</button>
                                                    <button onClick={(e) => { e.stopPropagation(); setRequestMaterialTask(task); }} className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border border-indigo-200 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 flex items-center gap-1 transition-colors whitespace-nowrap"><Truck size={10}/> สั่งเพิ่ม</button>
                                                  </div>
                                                );
                                              } else if (currentRequest.status === 'received') {
                                                return (
                                                  <div className="flex items-center gap-1">
                                                    <button onClick={(e) => { e.stopPropagation(); setViewHistoryTask(task); }} className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 flex items-center gap-1 transition-colors whitespace-nowrap"><CheckCircle size={10}/> ของครบ (ประวัติ)</button>
                                                    <button onClick={(e) => { e.stopPropagation(); setReceiptUploadTask(task); }} className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center gap-1 transition-colors whitespace-nowrap"><PlusCircle size={10}/> เพิ่มรูป</button>
                                                    <button onClick={(e) => { e.stopPropagation(); setRequestMaterialTask(task); }} className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border border-indigo-200 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 flex items-center gap-1 transition-colors whitespace-nowrap"><Truck size={10}/> สั่งเพิ่ม</button>
                                                  </div>
                                                );
                                              }
                                              return null;
                                            })()}
                                            <span className={`text-[8px] sm:text-[9px] font-bold px-1.5 py-0.5 rounded border whitespace-nowrap ${statusObj.color}`}>
                                               {statusObj.label}
                                            </span>
                                          </div>
                                       </div>
                                    </div>
                                 </td>

                                   {(isProjectPlanner || currentUserRole === 'Project Planner' || currentUserRole === 'Project Engineer' || currentUserRole === 'Site Engineer') && (() => {
                                    const currentStart = scheduleInputs[task.id]?.start !== undefined ? scheduleInputs[task.id].start : (plan.planned_start || '');
                                    const currentEnd = scheduleInputs[task.id]?.end !== undefined ? scheduleInputs[task.id].end : (plan.planned_end || '');
                                    
                                    let initialDuration = '';
                                    if (currentStart && currentEnd) {
                                       const diffTime = new Date(currentEnd).getTime() - new Date(currentStart).getTime();
                                       initialDuration = String(Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24))) + 1);
                                    }
                                    const currentDuration = scheduleInputs[task.id]?.duration !== undefined ? scheduleInputs[task.id].duration : initialDuration;

                                    let actualDurationText = '-';
                                    if (dates?.start) {
                                       const aEnd = dates.end ? new Date(dates.end).getTime() : Date.now();
                                       const aDiff = aEnd - new Date(dates.start).getTime();
                                       actualDurationText = `${Math.max(0, Math.ceil(aDiff / 86400000)) + 1} วัน`;
                                    }

                                    return (
                                       <>
                                          {/* Start Column (Planner) - ล็อกแน่นบนมือถือ */}
                                          {!isMobileLayout && (
  <td className="sticky left-[280px] bg-white z-[40] border-b border-r border-black/5 p-1.5 sm:p-2 align-middle w-[80px] min-w-[80px] max-w-[80px] shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]">
    <div className="flex items-center gap-1 pb-1.5 mb-1.5 border-b border-dashed border-black/5 h-[20px]">
       <span className="text-[8px] font-bold uppercase text-slate-400 w-full text-center">Weight:</span>
    </div>
    <div className="text-[10px] sm:text-xs font-bold text-center text-blue-600 pt-1">
       {(() => {
          const w = Number(task.cost) || 0;
          return totalPlotCost > 0 ? ((w / totalPlotCost) * 100).toFixed(2) + '%' : '-';
       })()}
    </div>
  </td>
)}
<td className={`sticky ${isMobileLayout ? 'left-[220px]' : 'left-[360px]'} bg-pink-50/20 sm:bg-white z-[40] border-b border-r border-black/5 p-1.5 sm:p-2 align-middle w-[115px] sm:w-[140px] min-w-[115px] sm:min-w-[140px] max-w-[115px] sm:max-w-[140px] shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]`}>
                                             <div className="flex items-center gap-1 pb-1.5 mb-1.5 border-b border-dashed border-pink-300">
                                                <span className="text-[8px] font-bold uppercase text-pink-500 w-8 shrink-0 text-left">Plan:</span>
                                                <input type="date" value={currentStart} 
                                                   onChange={(e) => {
                                                      const newStart = e.target.value;
                                                      let newEnd = currentEnd;
                                                      if (newStart && currentDuration && Number(currentDuration) > 0) {
                                                         const d = new Date(newStart);
                                                         d.setDate(d.getDate() + (Number(currentDuration) - 1));
                                                         newEnd = d.toISOString().split('T')[0];
                                                      }
                                                      setScheduleInputs((prev: any) => ({...prev, [task.id]: { ...prev[task.id], start: newStart, end: newEnd, duration: currentDuration }}));
                                                   }} 
                                                   className="flex-1 w-full border border-pink-200 rounded px-1 py-1 text-[9px] font-bold text-[#1d1d1f] outline-none focus:border-pink-500 bg-white shadow-sm" 
                                                />
                                             </div>
                                             <div className="flex items-center gap-1">
                                                <span className="text-[8px] font-bold uppercase text-blue-500 w-8 shrink-0 text-left">Actual:</span>
                                                <div className="flex-1 text-[9px] sm:text-[11px] font-bold text-blue-600 text-center">
                                                  {dates?.start ? new Date(dates.start).toLocaleDateString('en-GB',{day:'2-digit',month:'2-digit',year:'2-digit'}) : '-'}
                                                </div>
                                             </div>
                                          </td>
                                            
                                          {/* Duration Column (Planner) - ล็อกแน่นบนมือถือ */}
                                          <td className={`sticky ${isMobileLayout ? 'left-[335px]' : 'left-[500px]'} bg-pink-50/20 sm:bg-white z-[40] border-b border-r border-black/5 p-1.5 sm:p-2 align-middle w-[70px] sm:w-[100px] min-w-[70px] sm:min-w-[100px] max-w-[70px] sm:max-w-[100px]`}>
                                             <div className="flex items-center gap-1 pb-1.5 mb-1.5 border-b border-dashed border-pink-300">
                                                <input type="number" min="1" placeholder="วัน" value={currentDuration} 
                                                   onChange={(e) => {
                                                      const newDuration = e.target.value;
                                                      let newEnd = currentEnd;
                                                      if (currentStart && newDuration && Number(newDuration) > 0) {
                                                         const d = new Date(currentStart);
                                                         d.setDate(d.getDate() + (Number(newDuration) - 1));
                                                         newEnd = d.toISOString().split('T')[0];
                                                      }
                                                      setScheduleInputs((prev: any) => ({...prev, [task.id]: { ...prev[task.id], duration: newDuration, end: newEnd, start: currentStart }}));
                                                   }}
                                                   className="w-full border border-pink-200 rounded px-1 py-1 text-[9px] font-bold text-center text-pink-600 outline-none focus:border-pink-500 bg-white shadow-sm" 
                                                />
                                             </div>
                                             <div className="flex items-center justify-center">
                                                <div className="w-full text-[9px] sm:text-xs font-bold text-blue-500 text-center">
                                                  {actualDurationText}
                                                </div>
                                             </div>
                                          </td>

                                          {/* Finish Column (Planner) - ล็อกแน่นบนมือถือ */}
                                          <td className={`sticky ${isMobileLayout ? 'left-[405px]' : 'left-[600px]'} bg-pink-50/20 sm:bg-white z-[40] border-b border-r border-black/5 p-1.5 sm:p-2 align-middle w-[115px] sm:w-[140px] min-w-[115px] sm:min-w-[140px] max-w-[115px] sm:max-w-[140px] shadow-[6px_0_10px_-6px_rgba(0,0,0,0.1)]`}>
                                             <div className="flex items-center gap-1 pb-1.5 mb-1.5 border-b border-dashed border-pink-300">
                                                <input type="date" value={currentEnd} 
                                                   onChange={(e) => {
                                                      const newEnd = e.target.value;
                                                      let newDuration = currentDuration;
                                                      if (currentStart && newEnd) {
                                                         const diffTime = new Date(newEnd).getTime() - new Date(currentStart).getTime();
                                                         newDuration = String(Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24))) + 1);
                                                      }
                                                      setScheduleInputs((prev: any) => ({...prev, [task.id]: { ...prev[task.id], end: newEnd, duration: newDuration, start: currentStart }}));
                                                   }} 
                                                   className="w-full border border-pink-200 rounded px-1 py-1 text-[9px] font-bold text-[#1d1d1f] outline-none focus:border-pink-500 bg-white shadow-sm text-center" 
                                                />
                                             </div>
                                             <div className="flex items-center justify-center">
                                                {actualEndUI}
                                             </div>
                                          </td>
                                       </>
                                    );
                                 })()}

                                  {(!isProjectPlanner && currentUserRole !== 'Project Planner' && currentUserRole !== 'Project Engineer' && currentUserRole !== 'Site Engineer') && (() => {
                                    let durationText = '-';
                                    if (plan.planned_start && plan.planned_end) {
                                       const diff = new Date(plan.planned_end).getTime() - new Date(plan.planned_start).getTime();
                                       durationText = `${Math.max(0, Math.ceil(diff / (86400000))) + 1} วัน`;
                                    }

                                    let actualDurationText = '-';
                                    if (dates?.start) {
                                       const aEnd = dates.end ? new Date(dates.end).getTime() : Date.now();
                                       const aDiff = aEnd - new Date(dates.start).getTime();
                                       actualDurationText = `${Math.max(0, Math.ceil(aDiff / 86400000)) + 1} วัน`;
                                    }

                                    return (
                                       <>
                                          {/* Start Column (ดูทั่วไป) - ล็อกแน่นบนมือถือ */}
                                          {!isMobileLayout && (
  <td className="sticky left-[280px] bg-white z-[40] border-b border-r border-black/5 p-1.5 sm:p-2 align-middle w-[80px] min-w-[80px] max-w-[80px] shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]">
    <div className="flex items-center gap-1 pb-1.5 mb-1.5 border-b border-dashed border-black/5 h-[20px]">
       <span className="text-[8px] font-bold uppercase text-slate-400 w-full text-center">Weight:</span>
    </div>
    <div className="text-[10px] sm:text-xs font-bold text-center text-blue-600 pt-1">
       {(() => {
          const w = Number(task.cost) || 0;
          return totalPlotCost > 0 ? ((w / totalPlotCost) * 100).toFixed(2) + '%' : '-';
       })()}
    </div>
  </td>
)}
<td className={`sticky ${isMobileLayout ? 'left-[220px]' : 'left-[360px]'} bg-white z-[40] border-b border-r border-black/5 p-1.5 sm:p-2 align-middle w-[115px] sm:w-[140px] min-w-[115px] sm:min-w-[140px] max-w-[115px] sm:max-w-[140px] shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]`}>
                                          <div className="flex items-center gap-1 pb-1.5 mb-1.5 border-b border-dashed border-black/5">
                                              <span className="text-[8px] font-bold uppercase text-slate-400 w-8 shrink-0 text-left">Plan:</span>
                                              <div className="flex-1 text-[9px] sm:text-[11px] font-bold text-[#1d1d1f] text-center">
                                                 {plan.planned_start ? new Date(plan.planned_start).toLocaleDateString('en-GB',{day:'2-digit',month:'2-digit',year:'2-digit'}) : '-'}
                                              </div>
                                            </div>
                                            <div className="flex items-center gap-1">
                                              <span className="text-[8px] font-bold uppercase text-blue-400 w-8 shrink-0 text-left">Actual:</span>
                                              <div className="flex-1 text-[9px] sm:text-[11px] font-bold text-blue-600 text-center">
                                                {dates?.start ? new Date(dates.start).toLocaleDateString('en-GB',{day:'2-digit',month:'2-digit',year:'2-digit'}) : '-'}
                                              </div>
                                            </div>
                                          </td>

                                          {/* Duration Column (ดูทั่วไป) - ล็อกแน่นบนมือถือ */}
                                          <td className={`sticky ${isMobileLayout ? 'left-[335px]' : 'left-[500px]'} bg-white z-[40] border-b border-r border-black/5 p-1.5 sm:p-2 align-middle w-[70px] sm:w-[100px] min-w-[70px] sm:min-w-[100px] max-w-[70px] sm:max-w-[100px]`}>
                                            <div className="flex items-center gap-1 pb-1.5 mb-1.5 border-b border-dashed border-black/5">
                                              <div className="w-full text-[9px] sm:text-xs font-bold text-[#86868b] text-center">
                                                 {durationText}
                                              </div>
                                            </div>
                                            <div className="flex items-center justify-center">
                                              <div className="w-full text-[9px] sm:text-xs font-bold text-blue-500 text-center">
                                                 {actualDurationText}
                                              </div>
                                            </div>
                                         </td>

                                         {/* Finish Column (ดูทั่วไป) - ล็อกแน่นบนมือถือ */}
                                         <td className={`sticky ${isMobileLayout ? 'left-[405px]' : 'left-[600px]'} bg-white z-[40] border-b border-r border-black/5 p-1.5 sm:p-2 align-middle w-[115px] sm:w-[140px] min-w-[115px] sm:min-w-[140px] max-w-[115px] sm:max-w-[140px] shadow-[6px_0_10px_-6px_rgba(0,0,0,0.1)]`}>
                                            <div className="flex items-center gap-1 pb-1.5 mb-1.5 border-b border-dashed border-black/5">
                                              <div className="w-full text-[9px] sm:text-[11px] font-bold text-[#1d1d1f] text-center">
                                                 {plan.planned_end ? new Date(plan.planned_end).toLocaleDateString('en-GB',{day:'2-digit',month:'2-digit',year:'2-digit'}) : '-'}
                                              </div>
                                            </div>
                                            <div className="flex items-center justify-center">
                                              {actualEndUI}
                                            </div>
                                         </td>
                                       </>
                                    );
                                 })()}

                                     {/* 🌟 3. บีบความสูงช่องกราฟฝั่งขวาลงให้เท่าฝั่งซ้าย และจัดตำแหน่งแท่งกราฟใหม่ 🌟 */}
                                     {/* 🌟 ปรับขยายความสูงช่องกราฟ ให้เท่ากับฝั่งซ้ายเป๊ะๆ พร้อม overflow-hidden ป้องกันแท่งกราฟทะลุ */}
                                      <td className="border-b border-black/5 p-0 relative z-10 w-full overflow-hidden" style={{ minWidth: `${totalChartDays * 36}px`, height: isMobileLayout ? '90px' : '100px' }}>
                                        <div className="absolute inset-0 pointer-events-none z-0" style={{ 
                                             backgroundImage: `repeating-linear-gradient(to right, transparent, transparent calc(100% / ${totalChartDays} - 1px), #f1f5f9 calc(100% / ${totalChartDays} - 1px), #f1f5f9 calc(100% / ${totalChartDays}))`,
                                             backgroundSize: `calc(100% / ${totalChartDays}) 100%`
                                          }}>
                                           {todayTs >= chartStart && todayTs <= chartEnd && ( <div className="absolute top-0 bottom-0 border-l-2 sm:border-l-[3px] border-dashed border-rose-500/80 z-[15] pointer-events-none" style={{ left: `${getChartLeft(todayTs)}%` }}></div> )}
                                        </div>
                                        
                                        {/* 🌟 ปรับขนาดและตำแหน่งแท่งกราฟให้อยู่ตรงกลางช่องพอดี (ใช้ % แทน px) */}
                                        <div className="relative w-full h-full flex flex-col px-0">
                                           {pStartTs && pEndTs && ( 
                                              <div className="absolute h-2 bg-slate-800 rounded-sm z-[20] shadow-sm opacity-90" style={{ left: `${getChartLeft(pStartTs)}%`, width: `${getChartWidth(pStartTs, pEndTs)}%`, maxWidth: `${Math.max(0, 100 - getChartLeft(pStartTs))}%`, top: '25%' }} /> 
                                           )}
                                           
                                           {aStartTs && ( 
                                              <div className={`absolute h-4 rounded-sm z-[25] shadow-sm ${statusObj.barColor}`} style={{ left: `${getChartLeft(aStartTs)}%`, width: `${getChartWidth(aStartTs, aEndTs as number)}%`, maxWidth: `${Math.max(0, 100 - getChartLeft(aStartTs))}%`, top: '45%' }}>
                                                 <span className="absolute -top-3.5 text-[8px] sm:text-[9px] font-bold text-[#86868b] bg-white/95 border border-black/5 px-1 py-0 rounded shadow-sm" style={{ left: '2px' }}>{tProgress}%</span>
                                              </div> 
                                           )}
                                        </div>
                                       

                                     </td>
                               </tr>
                               )}
                               </React.Fragment>
                             )
                           })}
                         </tbody>
                       </table>
                       </div>
                       </div>
                       );
                       })()}

                     {activeHouseTab === 'handover' && (
                       <HouseHandoverView 
                         setView={setView}
                         setSelectedDefect={setSelectedDefect}
                         setDefectReturnView={setDefectReturnView}
                         isMobileLayout={isMobileLayout}
                         selectedPlot={selectedPlot} 
                         defects={defects || []} 
                         setDefects={setDefects || (() => {})} 
                         currentUserRole={currentUserRole}
                         currentUserName={currentUserName}
                         foremenList={foremenList}
                         resetHandoverCycle={resetHandoverCycle}
                         updateInspectionRound={updateInspectionRound}
                         fetchAllData={fetchAllData}
                         taskTemplates={taskTemplates}
                         contractors={contractors}
                         assignments={assignments}
                         schedules={schedules}
                       />
                     )}

                      {activeHouseTab === 'qc-config' && (
                        <QCPlotTaskTab
                          plot={selectedPlot}
                          taskTemplates={taskTemplates.filter((t: any) => t.house_type_id === selectedPlot?.house_type_id)}
                          currentUserRole={currentUserRole}
                          loggedInUsername={currentUserName}
                          onPreviewTaskQC={(task: any) => {
                            setSelectedTask(task);
                            setTaskReturnView('house-detail');
                            setView('task-progress');
                          }}
                        />
                      )}
                   </div>
                 
               )}

               {/* 💬 LEVEL 4: Task Progress */}

      {viewImageModalUrl && (
        <div onClick={() => setViewImageModalUrl(null)} className="fixed inset-0 bg-black/80 z-[999999] flex flex-col items-center justify-center p-4 cursor-pointer">
          <button onClick={(e) => { e.stopPropagation(); setViewImageModalUrl(null); }} className="absolute top-4 right-4 bg-white/10 hover:bg-white/20 p-2 rounded-full text-white backdrop-blur-sm transition-all cursor-pointer"><XCircle size={28}/></button>
          <img src={viewImageModalUrl} onClick={(e) => e.stopPropagation()} alt="Material View" className="max-w-full max-h-[80vh] object-contain rounded-xl shadow-2xl border border-white/20 cursor-default"/>
        </div>
      )}

      {/* 📸 Meter Photo Confirmation Modal */}
      {selectedMeterModal.isOpen && selectedMeterModal.plot && (
        <MeterPhotoConfirmationModal
          isOpen={selectedMeterModal.isOpen}
          onClose={() => setSelectedMeterModal({ isOpen: false, plot: null, meterType: 'water_meter' })}
          plot={selectedMeterModal.plot}
          meterType={selectedMeterModal.meterType}
          onSuccess={() => {
            if (fetchAllData) fetchAllData();
            if (showToast) showToast('บันทึกรูปและยืนยันการติดตั้งมิเตอร์สำเร็จ', 'success');
          }}
          currentUserRole={currentUserRole}
        />
      )}

      {/* 🖼️ Meter Lightbox Image Modal */}
      {meterLightbox?.isOpen && (
        <div 
          onClick={() => setMeterLightbox(null)}
          className="fixed inset-0 z-[999999] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-xl w-full overflow-hidden shadow-2xl flex flex-col"
          >
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h4 className="font-black text-sm">{meterLightbox.title}</h4>
                {meterLightbox.meterNo && (
                  <p className="text-xs text-slate-300">หมายเลขมิเตอร์: {meterLightbox.meterNo}</p>
                )}
              </div>
              <button 
                onClick={() => setMeterLightbox(null)}
                className="p-1.5 hover:bg-slate-800 rounded-xl text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>
            <div className="bg-slate-950 p-2 flex items-center justify-center max-h-[70vh] overflow-hidden">
              <img 
                src={meterLightbox.url} 
                alt={meterLightbox.title} 
                className="max-h-[68vh] w-auto object-contain rounded-xl"
              />
            </div>
            {meterLightbox.date && (
              <div className="p-3 bg-slate-50 border-t border-slate-100 text-center text-xs text-slate-500 font-bold">
                วันที่ติดตั้งเสร็จจริง: {new Date(meterLightbox.date).toLocaleDateString('th-TH')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ⚠️ Project Planner Schedule Extension Revision Modal */}
      {revisionModalData.isOpen && (
        <ScheduleRevisionModal
          isOpen={revisionModalData.isOpen}
          onClose={() => setRevisionModalData(prev => ({ ...prev, isOpen: false }))}
          onConfirm={handleConfirmScheduleRevision}
          plotName={selectedPlot.plot_name || selectedPlot.id}
          previousEnd={revisionModalData.previousEnd}
          newEnd={revisionModalData.newEnd}
          diffDays={revisionModalData.diffDays}
          currentScore={revisionModalData.currentScore}
          nextScore={revisionModalData.nextScore}
          revisionCount={revisionModalData.revisionCount}
          isSubmitting={isRevisionSubmitting}
          foremanName={selectedPlot.foreman_name || selectedPlot.foreman}
          siteEngineerName={selectedPlot.site_engineer}
        />
      )}

      {/* 📜 Schedule History & Exemption Modal */}
      {scheduleHistoryOpen && (
        <ScheduleHistoryModal
          isOpen={scheduleHistoryOpen}
          onClose={() => setScheduleHistoryOpen(false)}
          plot={selectedPlot}
          isAdminOrOwner={isAdmin || isOwner}
          currentUserName={currentUserName}
          onRefresh={fetchAllData}
        />
      )}

      {/* 🔒 Lock Baseline Confirmation Modal */}
      {lockBaselineModalData.isOpen && (
        <LockBaselineModal
          isOpen={lockBaselineModalData.isOpen}
          onClose={() => setLockBaselineModalData(prev => ({ ...prev, isOpen: false }))}
          onConfirm={handleConfirmLockBaseline}
          plotName={selectedPlot.plot_name || selectedPlot.id}
          projectName={selectedPlot.project_name}
          startDate={lockBaselineModalData.startDate}
          endDate={lockBaselineModalData.endDate}
          isSubmitting={isLockingBaseline}
        />
      )}

      {/* 🔄 Construction Foreman Handoff Modal */}
      {isHandoffModalOpen && constructionForemanInfo && (
        <ConstructionForemanHandoffModal
          isOpen={isHandoffModalOpen}
          onClose={() => setIsHandoffModalOpen(false)}
          plot={selectedPlot}
          foremanInfo={constructionForemanInfo}
          foremenList={foremenList || []}
          currentUserName={currentUserName || 'User'}
          onSuccess={(newFm, prevFm) => {
            if (selectedPlot) {
              selectedPlot.foreman_name = newFm;
              selectedPlot.foreman = newFm;
              selectedPlot.previous_foreman_name = prevFm;
              selectedPlot.foreman_handoff_at = new Date().toISOString();
            }
            if (fetchAllData) fetchAllData();
          }}
          showAlert={showAlert}
          showToast={showToast ? (msg) => showToast(msg, 'success') : undefined}
        />
      )}

    </>
  );
}

export default React.memo(HouseDetailView);
