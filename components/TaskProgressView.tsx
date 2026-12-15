
import React, { useEffect, useRef, useState } from 'react';
import { 
  AlertCircle, AlertTriangle, ArrowLeft, Camera, CheckCircle, Clock, Loader2, Printer, Send, ShieldAlert, Trash2, X,
  UserCheck, UserX
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { appendConstructionPreviewFiles } from '@/lib/constructionPreviewFiles';
import { resolveTaskInspectionConfig } from '@/lib/qc/qcConfigService';
import QCInspectionRunner from '@/components/qc/QCInspectionRunner';
import QCInspectionReportModal from '@/components/qc/QCInspectionReportModal';
import QCInspectionInlineCard from '@/components/qc/QCInspectionInlineCard';
import { mergeTaskUpdatesWithQCInspections } from '@/lib/constructionLiveFeed';
import { FileText, RefreshCw } from 'lucide-react';
import {
  formatRoadblockActionLabel,
  parseRoadblockDisplay,
  stripInternalRefMarkers,
} from '@/lib/foremanDuty';
import RoadblockReasonCallout from '@/components/RoadblockReasonCallout';
import HouseRegistrationPhotoSlotsCard, { type StagedHouseRegPhoto } from '@/components/HouseRegistrationPhotoSlotsCard';
import {
  checkForemanHouseReg100Gate,
  getHouseRegistrationTaskKind,
  type HouseRegistrationSlotKey,
  type PlotHouseRegistrationReadiness,
} from '@/lib/houseRegistration/houseRegistrationReadiness';

interface TaskProgressViewProps {
  view: string;
  setView: (v: string) => void;
  taskReturnView: string;
  isMobileLayout: boolean;
  selectedTask: any;
  selectedPlot: any;
  setProgressValue: (v: number) => void;
  progressValue: number;
  isSending: boolean;
  setFullImageUrl: (url: string) => void;
  handleDeleteUpdate: (updateId: string, taskId: string, plotId: string) => void;
  setExportModalOpen: (b: boolean) => void;
  isProjectPlanner: boolean;
  isAdmin: boolean;
  currentUserRole: string;
  updates: any[];
  setUpdates: (u: any[]) => void;
  inputText: string;
  setInputText: (t: string) => void;
  selectedFiles: any[];
  setSelectedFiles: (files: any[]) => void;
  isTaskCompleted: boolean;
  handleOpenExportModal: () => void;
  setDefectModal: (o: any) => void;
  defects: any[];
  loggedInUser: any;
  isLockedForForeman: boolean;
  isSiteEngineer: boolean;
  isPendingSE: boolean;
  handleReviewAction: (approved: boolean) => void;
  isQC: boolean;
  isPendingQC: boolean;
  isProcurement: boolean;
  isOwner: boolean;
  handleSendPost: () => void;
  handleAdminUndoLatest?: (taskTemplateId: string, plotId: string) => void;
  handleAdminResetToZero?: (taskTemplateId: string, plotId: string) => void;
  isWorkerPresent?: boolean;
  setIsWorkerPresent?: (b: boolean) => void;
  isForeman?: boolean;
  houseRegReadiness?: PlotHouseRegistrationReadiness | null;
  houseRegSlotFiles?: Partial<Record<HouseRegistrationSlotKey, StagedHouseRegPhoto>>;
  onSelectHouseRegSlotFile?: (slotKey: HouseRegistrationSlotKey, file: File) => void;
  onRemoveHouseRegSlotFile?: (slotKey: HouseRegistrationSlotKey) => void;
}

const TaskProgressView = function TaskProgressView(props: TaskProgressViewProps) {
  const {
    view, setView, taskReturnView, isMobileLayout, selectedTask, selectedPlot,
    setProgressValue, progressValue, isSending, setFullImageUrl,
    handleDeleteUpdate, setExportModalOpen, 
    isProjectPlanner, isAdmin, currentUserRole,
    updates, setUpdates, inputText, setInputText, 
    selectedFiles, setSelectedFiles,
    isTaskCompleted, handleOpenExportModal, setDefectModal, defects, loggedInUser,
    isLockedForForeman, isSiteEngineer, isPendingSE, handleReviewAction, isQC,
    isPendingQC, isProcurement, isOwner, handleSendPost, handleAdminUndoLatest, handleAdminResetToZero,
    isWorkerPresent = true, setIsWorkerPresent,
    isForeman = false,
    houseRegReadiness = null,
    houseRegSlotFiles = {},
    onSelectHouseRegSlotFile,
    onRemoveHouseRegSlotFile,
  } = props;

  const houseRegTaskKind = getHouseRegistrationTaskKind(selectedTask?.task_name);
  const stagedHouseRegKeys = React.useMemo(
    () => new Set<HouseRegistrationSlotKey>(Object.keys(houseRegSlotFiles) as HouseRegistrationSlotKey[]),
    [houseRegSlotFiles],
  );
  const houseRegGate = React.useMemo(
    () =>
      checkForemanHouseReg100Gate({
        isForeman,
        taskKind: houseRegTaskKind,
        targetProgress: progressValue,
        isWorkerPresent,
        existingRecord: houseRegReadiness,
        stagedSlotKeys: stagedHouseRegKeys,
      }),
    [isForeman, houseRegTaskKind, progressValue, isWorkerPresent, houseRegReadiness, stagedHouseRegKeys],
  );

  // 📸 ขยายขีดจำกัดให้อัปโหลดได้สูงสุด 20 รูปสำหรับทุกตำแหน่งเท่ากัน
  const maxImages = 20;

  const selectionKey = JSON.stringify([selectedTask?.id, selectedPlot?.id, loggedInUser?.id, loggedInUser?.authUserId, loggedInUser?.username, currentUserRole]);
  const successfulSelection = useRef<string | null>(null);
  const [historyState, setHistoryState] = useState<{ key: string; status: 'loading' | 'ready' | 'error'; hasData: boolean }>({ key: selectionKey, status: 'loading', hasData: false });
  const [historyRetry, setHistoryRetry] = useState(0);
  const historyReady = historyState.key === selectionKey && historyState.status === 'ready';
  const hasCurrentHistory = historyState.key === selectionKey && historyState.hasData;

  // 📋 สถานะ QC ฟอร์มใหม่
  const [qcResolution, setQcResolution] = useState<any>(null);
  const [qcResolvedKey, setQcResolvedKey] = useState<string | null>(null);
  const [qcLoading, setQcLoading] = useState(false);
  const [showQCRunner, setShowQCRunner] = useState(false);
  const [showQCReport, setShowQCReport] = useState(false);
  const [selectedReportInspection, setSelectedReportInspection] = useState<any>(null);
  const isQCResolutionReady = qcResolvedKey === selectionKey && !qcLoading;

  const loadQCResolution = React.useCallback(async () => {
    if (!selectedTask?.id || !selectedPlot?.id || !selectedPlot?.project_name) {
      setQcResolution(null);
      setQcResolvedKey(null);
      return;
    }
    const targetKey = selectionKey;
    setQcLoading(true);
    try {
      const res = await resolveTaskInspectionConfig({
        projectName: selectedPlot.project_name,
        plotId: selectedPlot.id,
        houseTypeId: selectedPlot.house_type_id || selectedTask.house_type_id,
        taskTemplateId: selectedTask.id,
        taskName: selectedTask.task_name
      });
      setQcResolution(res);
      setQcResolvedKey(targetKey);
    } catch (err: any) {
      setQcResolution({
        state: 'load_error',
        inspectionMethod: 'form_v2',
        isLocked: false,
        errorMessage: err?.message || 'เกิดข้อผิดพลาดในการโหลดการตั้งค่า QC'
      });
      setQcResolvedKey(targetKey);
    } finally {
      setQcLoading(false);
    }
  }, [selectionKey, selectedPlot?.project_name, selectedPlot?.id, selectedPlot?.house_type_id, selectedTask?.id, selectedTask?.house_type_id, selectedTask?.task_name]);

  // โหลด QC Resolution ทันทีเมื่อเข้าหน้างานใหม่
  useEffect(() => {
    if (view === 'task-progress' && selectedTask?.id && selectedPlot?.id && selectedPlot?.project_name) {
      void loadQCResolution();
    }
  }, [view, selectionKey, loadQCResolution]);

  // รีเฟรช QC Resolution เฉพาะเมื่อมีการเปลี่ยนแปลงจำนวนประวัติหลังจากโหลดครั้งแรกเสร็จแล้ว (เช่น Admin กด Undo / Reset)
  const prevUpdatesLenRef = useRef<number | null>(null);
  useEffect(() => {
    if (!hasCurrentHistory) {
      prevUpdatesLenRef.current = null;
      return;
    }
    if (prevUpdatesLenRef.current !== null && prevUpdatesLenRef.current !== updates.length) {
      void loadQCResolution();
    }
    prevUpdatesLenRef.current = updates.length;
  }, [hasCurrentHistory, updates.length, loadQCResolution]);

  useEffect(() => {
    if (view !== 'task-progress' || !selectedTask || !selectedPlot || !loggedInUser) {
      successfulSelection.current = null;
      setHistoryState({ key: selectionKey, status: 'loading', hasData: false });
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setHistoryState({ key: selectionKey, status: 'loading', hasData: successfulSelection.current === selectionKey });
    if (successfulSelection.current !== selectionKey) {
      successfulSelection.current = null;
      setUpdates([]);
      setProgressValue(0);
    }
    if (setIsWorkerPresent) setIsWorkerPresent(true);
    async function loadHistory() {
      try {
        const { data, error } = await supabase.from('task_updates').select('*')
          .eq('task_template_id', selectedTask.id)
          .eq('plot_id', selectedPlot.id)
          .order('created_at', { ascending: true })
          .abortSignal(controller.signal);
        if (cancelled) return;
        if (error) throw error;
        successfulSelection.current = selectionKey;
        setUpdates(data || []);
        setProgressValue(data?.length ? data[data.length - 1].progress : 0);
        setHistoryState({ key: selectionKey, status: 'ready', hasData: true });
      } catch {
        if (!cancelled) setHistoryState({ key: selectionKey, status: 'error', hasData: successfulSelection.current === selectionKey });
      }
    }
    void loadHistory();
    return () => { cancelled = true; controller.abort(); };
  }, [view, selectionKey, historyRetry, setUpdates, setProgressValue, setIsWorkerPresent]);

  return (
    <>
{view === 'task-progress' && selectedTask && selectedPlot && (
                   <div className="animate-in slide-in-from-right duration-300">
                       {/* 🌟 Header Section 🌟 */}
                       <div className={`bg-white rounded-2xl sm:rounded-[2.5rem] shadow-2xl border border-black/5 overflow-hidden flex flex-col ${isMobileLayout ? 'h-[75vh]' : 'h-[1400px]'} relative border-b-8 border-b-blue-600`}>
                            <header className={`${isMobileLayout ? 'p-3.5 space-y-2.5' : 'p-5 sm:p-7 flex justify-between items-center gap-4'} bg-slate-800 text-white shrink-0`}>
                                <div className="flex items-center justify-between gap-3 min-w-0">
                                  <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
                                    <button 
                                      onClick={() => setView(taskReturnView || 'house-detail')}
                                      className="p-2 sm:px-4 sm:py-2.5 bg-white/10 hover:bg-white/20 active:scale-95 text-white rounded-xl sm:rounded-2xl flex items-center gap-1.5 transition-all text-xs sm:text-sm font-bold border border-white/10 shrink-0 shadow-sm"
                                      title="ย้อนกลับ"
                                    >
                                       <ArrowLeft size={isMobileLayout ? 16 : 18} />
                                       <span className="hidden sm:inline">ย้อนกลับ</span>
                                    </button>
                                    <div className="min-w-0">
                                        <h1 className={`${isMobileLayout ? 'text-sm leading-snug line-clamp-2' : 'text-2xl sm:text-3xl leading-tight truncate'} font-bold text-white mb-0.5 sm:mb-1 italic uppercase tracking-tight`}>{selectedTask.task_name}</h1>
                                        <p className="text-[10px] sm:text-xs text-slate-400 font-bold uppercase tracking-widest">Plot {selectedPlot.id} / Task {selectedTask.task_order}</p>
                                        {!isMobileLayout && qcResolution?.inspectionMethod === 'form_v2' && (
                                          <div className="flex items-center gap-2 mt-1">
                                            {qcResolution.state === 'form_v2_ready' ? (
                                              <span className="bg-purple-500/20 text-purple-300 border border-purple-400/30 text-[10px] px-2.5 py-0.5 rounded-full font-bold inline-flex items-center gap-1">
                                                <span>📋 QC ฟอร์มใหม่ {qcResolution.formTemplate ? `(${qcResolution.formTemplate.title})` : ''}</span>
                                                {qcResolution.isLocked && <span title="ล็อกเวอร์ชันตรวจแล้ว">🔒</span>}
                                              </span>
                                            ) : qcResolution.state === 'incomplete_config' ? (
                                              <span className="bg-amber-500/20 text-amber-300 border border-amber-400/30 text-[10px] px-2.5 py-0.5 rounded-full font-bold inline-flex items-center gap-1">
                                                ⚠️ ยังตั้งค่าไม่ครบ
                                              </span>
                                            ) : null}
                                          </div>
                                        )}
                                    </div>
                                  </div>

                                  {isMobileLayout && (
                                    <div className="text-2xl font-bold text-blue-400 italic tracking-tighter shrink-0">
                                      {!hasCurrentHistory ? '—' : isTaskCompleted ? <CheckCircle size={26} className="text-green-400 inline-block"/> : `${progressValue}%`}
                                    </div>
                                  )}
                                </div>
                               
                               <div className={`flex items-center flex-wrap ${isMobileLayout ? 'gap-1.5' : 'gap-2.5 shrink-0'}`}>
                                 {isMobileLayout && qcResolution?.inspectionMethod === 'form_v2' && (
                                   qcResolution.state === 'form_v2_ready' ? (
                                     <span className="bg-purple-500/20 text-purple-200 border border-purple-400/30 text-[10px] px-2 py-1 rounded-lg font-bold inline-flex items-center gap-1 max-w-full">
                                       <span className="truncate">📋 QC ฟอร์มใหม่ {qcResolution.formTemplate ? `(${qcResolution.formTemplate.title})` : ''}</span>
                                       {qcResolution.isLocked && <span title="ล็อกเวอร์ชันตรวจแล้ว">🔒</span>}
                                     </span>
                                   ) : qcResolution.state === 'incomplete_config' ? (
                                     <span className="bg-amber-500/20 text-amber-300 border border-amber-400/30 text-[10px] px-2 py-1 rounded-lg font-bold inline-flex items-center gap-1">
                                       ⚠️ ยังตั้งค่าไม่ครบ
                                     </span>
                                   ) : null
                                 )}
                                 {qcResolution?.latestInspection && qcResolution.latestInspection.document_status !== 'draft' && (
                                     <button
                                       onClick={() => {
                                         setSelectedReportInspection(qcResolution.latestInspection);
                                         setShowQCReport(true);
                                       }}
                                       className={`bg-purple-600/30 hover:bg-purple-600/50 text-white font-bold flex items-center gap-1.5 transition-colors border border-purple-400/30 ${isMobileLayout ? 'py-1.5 px-2.5 rounded-lg text-[10px]' : 'py-2 px-3 rounded-xl text-xs'}`}
                                     >
                                       <FileText size={isMobileLayout ? 13 : 15}/>
                                       <span>รายงาน QC (รอบ {qcResolution.latestInspection.round_number})</span>
                                     </button>
                                  )}
                                  {historyReady && isTaskCompleted && !isMobileLayout && (
                                    <button onClick={handleOpenExportModal} className="bg-white/20 hover:bg-white/30 text-white font-bold py-2 px-4 rounded-xl flex items-center gap-2 transition-colors text-sm border border-white/20">
                                      <Printer size={16}/> ส่งออกรูปตั้งเบิก
                                    </button>
                                 )}
                                 {!isMobileLayout && (
                                   <div className="text-4xl sm:text-5xl font-bold text-blue-400 italic tracking-tighter mr-2">{!hasCurrentHistory ? '—' : isTaskCompleted ? <CheckCircle size={44} className="text-green-400 inline-block"/> : `${progressValue}%`}</div>
                                 )}
                                 {/* 🌟 ปุ่ม Punch List / Defect แยกหน้าต่างแบบมีรูปภาพ */}
                                 {['QC', 'Foreman', 'Site Engineer', 'Admin', 'Owner'].includes(currentUserRole) && (
                                    <button 
                                       onClick={() => setDefectModal({ isOpen: true, task: selectedTask, plotId: selectedPlot.id })}
                                       className={`bg-rose-600 hover:bg-rose-700 text-white font-bold flex items-center gap-1.5 shadow-md border border-rose-500 transition-all ${isMobileLayout ? 'px-2.5 py-1.5 text-[10px] rounded-lg' : 'px-3.5 py-2.5 text-xs sm:text-sm rounded-xl'}`}
                                    >
                                       <ShieldAlert size={isMobileLayout ? 13 : 16} />
                                       <span className="hidden sm:inline">แจ้งซ่อม (Defect)</span>
                                       <span className="inline sm:hidden">แจ้งซ่อม</span>
                                       {defects.filter(d => d.plot_id === selectedPlot.id && d.task_id === selectedTask.id && d.status === 'pending').length > 0 && (
                                          <span className="bg-white text-rose-600 text-[10px] font-bold px-1.5 py-0.5 rounded-full animate-pulse ml-1 shadow">
                                             {defects.filter(d => d.plot_id === selectedPlot.id && d.task_id === selectedTask.id && d.status === 'pending').length}
                                          </span>
                                       )}
                                    </button>
                                 )}
                                 {/* ⏪ ปุ่ม Admin: ย้อนสถานะงาน (Rollback) */}
                                 {historyReady && isAdmin && updates.length > 0 && handleAdminUndoLatest && (
                                    <button 
                                       onClick={() => handleAdminUndoLatest(selectedTask.id, selectedPlot.id)}
                                       className={`bg-orange-500 hover:bg-orange-600 text-white font-bold flex items-center gap-1.5 shadow-md border border-orange-400 transition-all ${isMobileLayout ? 'px-2.5 py-1.5 text-[10px] rounded-lg' : 'px-3.5 py-2.5 text-xs sm:text-sm rounded-xl'}`}
                                    >
                                       <span className="hidden sm:inline">แอดมิน: ย้อนสถานะล่าสุด (Undo)</span>
                                       <span className="inline sm:hidden">Undo ล่าสุด</span>
                                    </button>
                                 )}
                                 {historyReady && isAdmin && progressValue > 0 && handleAdminResetToZero && (
                                    <button 
                                       onClick={() => handleAdminResetToZero(selectedTask.id, selectedPlot.id)}
                                       className={`bg-rose-500 hover:bg-rose-600 text-white font-bold flex items-center gap-1.5 shadow-md border border-rose-400 transition-all ${isMobileLayout ? 'px-2.5 py-1.5 text-[10px] rounded-lg' : 'px-3.5 py-2.5 text-xs sm:text-sm rounded-xl'}`}
                                    >
                                       <span className="hidden sm:inline">แอดมิน: รีเซ็ตงาน (0%)</span>
                                       <span className="inline sm:hidden">Reset 0%</span>
                                    </button>
                                 )}
                               </div>
                           </header>

                           {historyReady && isTaskCompleted && isMobileLayout && (
                              <div className="bg-slate-700 p-2 flex justify-center">
                                 <button onClick={handleOpenExportModal} className="bg-white/10 hover:bg-white/20 text-white font-bold py-1.5 px-4 rounded-lg flex items-center gap-2 transition-colors text-xs border border-white/20 w-full justify-center">
                                   <Printer size={14}/> ส่งออกรูปถ่ายตั้งเบิก
                                 </button>
                              </div>
                           )}

                           <main className={`flex-1 overflow-y-auto ${isMobileLayout ? 'p-3 pb-32 space-y-3' : 'p-4 sm:px-8 sm:py-8 space-y-4 sm:space-y-6'} bg-slate-50/50`}>
                                 {mergeTaskUpdatesWithQCInspections(
                                   hasCurrentHistory ? updates : [],
                                   qcResolution?.allInspections || (qcResolution?.latestInspection ? [qcResolution.latestInspection] : []),
                                   selectedTask?.task_name
                                 ).map((update: any) => {
                                   const authorName = (update.user_name || update.created_by || 'ช่าง').trim();
                                   const isQC = update.role === 'QC' || authorName === 'QC' || (typeof update.action === 'string' && update.action.includes('QC')) || Boolean(update.qc_inspection);
                                   const isQCPass = isQC && ((typeof update.action === 'string' && (update.action.includes('อนุมัติ') || update.action.includes('ผ่าน'))) || update.progress === 100);
                                   const isQCFail = isQC && ((typeof update.action === 'string' && (update.action.includes('ไม่อนุมัติ') || update.action.includes('ไม่ผ่าน') || update.action.includes('แจ้งแก้ไข'))) || update.progress === 95);
                                   const isWorkerAbsent = update.is_worker_present === false || update.action === 'ไม่มีช่างเข้างาน';
                                   const roadblockDisplay = !isQCPass && !isQCFail
                                     ? parseRoadblockDisplay(update.text_content, update.action)
                                     : null;
                                   const actionLabel = formatRoadblockActionLabel(update.action, update.text_content);
                                   const cleanText = stripInternalRefMarkers(update.text_content);

                                   return (
                                <div key={update.id} className={`flex ${isMobileLayout ? 'gap-2' : 'gap-3 sm:gap-5'} animate-in slide-in-from-bottom-4`}>
                                    <div className={`${isMobileLayout ? 'w-8 h-8 rounded-lg text-xs' : 'w-10 h-10 sm:w-14 sm:h-14 rounded-2xl text-sm sm:text-base'} flex items-center justify-center text-white font-bold shrink-0 shadow-lg ${isQCPass ? 'bg-emerald-600' : isQCFail ? 'bg-rose-600' : isWorkerAbsent ? 'bg-rose-600' : update.role === 'QC' ? 'bg-purple-600' : update.role === 'Site Engineer' ? 'bg-blue-600' : 'bg-slate-600'}`}>
                                      {authorName ? authorName.charAt(0).toUpperCase() : 'U'}
                                    </div>
                                    {/* สังเกตตรงนี้: ผมแอบเติม pr-8 เข้าไปท้ายสุดของบรรทัดเพื่อไม่ให้ข้อความไปบังปุ่มลบครับ */}
                                   <div className={`flex-1 bg-white ${isMobileLayout ? 'p-3 rounded-2xl' : 'p-5 sm:p-6 rounded-[1.5rem] sm:rounded-[2rem]'} border ${isQCPass ? 'border-emerald-200 bg-emerald-50/20' : isQCFail ? 'border-rose-200 bg-rose-50/20' : isWorkerAbsent ? 'border-rose-300 bg-rose-50/20' : 'border-black/5'} shadow-sm relative pr-8`}>
                                       
                                       {/* 🗑️ ปุ่มลบรายงาน (สิทธิ์: เฉพาะ Admin เท่านั้น) และงานนั้นต้องยังไม่จบ 100% */}
                                       {historyReady && isAdmin && !isTaskCompleted && !update.is_synthetic_qc && (
                                          <button
                                             onClick={() => handleDeleteUpdate(update.id, selectedTask.id, selectedPlot.id)}
                                             className="absolute top-3 right-3 text-slate-400 hover:text-rose-500 p-1.5 hover:bg-rose-50 rounded-xl transition-all hover:scale-105"
                                             title="ลบรายงานความผิดพลาดชิ้นนี้"
                                          >
                                             <Trash2 size={15} />
                                          </button>
                                       )}

                                       <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start mb-2 sm:mb-4 gap-1 sm:gap-2">
                                         <div className="flex items-center gap-1.5 flex-wrap">
                                           <p className={`text-[9px] sm:text-xs font-bold uppercase italic tracking-widest leading-tight ${isQCPass ? 'text-emerald-600' : isQCFail ? 'text-rose-600' : isWorkerAbsent ? 'text-rose-600' : roadblockDisplay ? 'text-amber-700' : update.role === 'QC' ? 'text-purple-400' : update.role === 'Site Engineer' ? 'text-blue-400' : 'text-slate-400'}`}>{actionLabel} • {update.user_name} • {update.progress}%</p>
                                           {/* 🌟 ป้ายแสดงสถานะช่างเข้างาน / ไม่เข้างาน */}
                                           {isWorkerAbsent ? (
                                             <span className="text-[8px] sm:text-[9px] font-bold bg-rose-100 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded-md flex items-center gap-1 shadow-xs">
                                               <UserX size={10} className="text-rose-600" /> ไม่มีช่างเข้างาน
                                             </span>
                                           ) : (
                                             <span className="text-[8px] sm:text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded-md flex items-center gap-1 shadow-xs">
                                               <UserCheck size={10} className="text-emerald-600" /> ช่างเข้างาน
                                             </span>
                                           )}
                                         </div>
                                         <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
                                           <span className={`text-[8px] sm:text-xs text-[#86868b] font-bold bg-[#f5f5f7] border border-slate-100 ${isMobileLayout ? 'px-2 py-0.5' : 'px-3 py-1.5'} rounded-lg shrink-0 w-fit`}>{new Date(update.created_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })} • {new Date(update.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.</span>
                                           {/* 🌟 ป้ายสภาพอากาศ ณ เวลาที่รายงาน */}
                                           {update.weather_info && (
                                             <span className={`text-[8px] sm:text-xs text-sky-700 font-bold bg-sky-50 border border-sky-100 ${isMobileLayout ? 'px-2 py-0.5' : 'px-3 py-1.5'} rounded-lg shrink-0 w-fit flex items-center gap-1`} title="สภาพอากาศขณะรายงาน">
                                                 {update.weather_info}
                                             </span>
                                           )}
                                         </div>
                                       </div>
                                       {roadblockDisplay ? (
                                         <RoadblockReasonCallout
                                           roadblock={roadblockDisplay}
                                           compact={isMobileLayout}
                                           className={isMobileLayout ? 'mb-2' : 'mb-4'}
                                         />
                                       ) : (
                                         <p className={`text-[#1d1d1f] ${isMobileLayout ? 'text-xs mb-2' : 'text-sm sm:text-base mb-4'} font-medium leading-relaxed`}>{cleanText}</p>
                                       )}
                                       {update.qc_inspection && (
                                         <QCInspectionInlineCard
                                           inspection={update.qc_inspection}
                                           compact={isMobileLayout}
                                           onOpenFullReport={(insp) => {
                                             setSelectedReportInspection(insp);
                                             setShowQCReport(true);
                                           }}
                                           onOpenReview={
                                             (isProjectPlanner || currentUserRole === 'Project Engineer' || currentUserRole === 'Project Planner' || isAdmin || isOwner)
                                               ? () => setShowQCRunner(true)
                                               : undefined
                                           }
                                           onPreviewPhoto={(url) => setFullImageUrl(url)}
                                         />
                                       )}
                                       {update.image_url && (() => {
                                          const imgList = update.image_url.split(',').filter((u: string) => u.trim() !== '');
                                          if (imgList.length === 0) return null;
                                          return (
                                            <div className="mt-2">
                                              {imgList.length > 1 && (
                                                <div className="text-[10px] sm:text-xs font-bold text-slate-500 mb-1.5 flex items-center gap-1">
                                                  <Camera size={13} className="text-slate-400" />
                                                  <span>รูปภาพผลงาน ({imgList.length} รูป)</span>
                                                </div>
                                              )}
                                              <div className={`grid gap-2 ${imgList.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                                                {imgList.map((url: any, i: any) => (
                                                  <img key={i} src={url.trim()} loading='lazy' onClick={() => setFullImageUrl(url.trim())} className={`w-full aspect-video ${isMobileLayout ? 'h-24' : 'h-32 sm:h-48'} object-cover rounded-xl sm:rounded-2xl cursor-zoom-in border border-slate-100 shadow-sm hover:opacity-90 transition-opacity`} alt="Task Update" /> 
                                                ))}
                                              </div>
                                            </div>
                                          );
                                        })()}
                                    </div>
                                </div>
                                );
                              })}
                            </main>
                           
                           {/* 🏡 🌟 Chat Input 🌟 */}
                           <footer className={`${isMobileLayout ? 'absolute bottom-0 left-0 right-0 p-3' : 'shrink-0 p-4 sm:p-6'} bg-white/95 backdrop-blur-xl border-t border-black/5 shadow-[0_-10px_20px_rgba(0,0,0,0.05)] z-20`}>
                               {!historyReady && (
                                 <div role={historyState.key === selectionKey && historyState.status === 'error' ? 'alert' : 'status'} className="mb-2 flex items-center justify-center gap-2 text-xs font-bold text-slate-600">
                                   {historyState.key === selectionKey && historyState.status === 'error' ? <>โหลดประวัติไม่สำเร็จ กรุณาลองอีกครั้ง <button onClick={() => setHistoryRetry(value => value + 1)} className="rounded-lg bg-blue-50 px-3 py-2 text-blue-700">ลองใหม่</button></> : <><Loader2 size={16} className="animate-spin" /> กำลังโหลดประวัติงาน</>}
                                 </div>
                               )}
                               <fieldset disabled={!historyReady} className="m-0 min-w-0 border-0 p-0">
                                {selectedFiles.length > 0 && (
                                    <div className="flex flex-col mb-2 sm:mb-3">
                                        <div className="flex items-center justify-between text-[10px] sm:text-xs text-slate-500 font-bold mb-1 px-1">
                                            <span>รูปที่แนบ ({selectedFiles.length}/{maxImages} รูป)</span>
                                            {selectedFiles.length >= maxImages && (
                                                <span className="text-amber-600 font-semibold">แนบครบสูงสุด {maxImages} รูปแล้ว</span>
                                            )}
                                        </div>
                                        <div className={`flex gap-2 sm:gap-3 overflow-x-auto pb-1 sm:pb-2`}>
                                       {selectedFiles.map((file: any, idx: any) => (
                                       <div key={idx} className="relative shrink-0 animate-in fade-in zoom-in duration-300">
                                           <img src={file.previewUrl} className={`${isMobileLayout ? 'w-12 h-12 border-2' : 'w-16 h-16 sm:w-20 sm:h-20 border-4'} object-cover rounded-xl border-blue-500 shadow-sm`} />
                                           <button onClick={() => { const removed = selectedFiles[idx]; if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl); const n = [...selectedFiles]; n.splice(idx, 1); setSelectedFiles(n); }} className={`absolute -top-1.5 -right-1.5 bg-red-500 text-white rounded-full ${isMobileLayout ? 'p-0.5 border' : 'p-1 border-2'} border-white hover:bg-red-600`}><X size={10} /></button>
                                       </div>
                                       ))}
                                        </div>
                                    </div>
                               )}

                               {isTaskCompleted && qcResolution?.latestInspection?.document_status !== 'pending_pe' ? (
                                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                    <div className={`flex-1 bg-green-100 text-green-700 py-3 sm:py-4 px-4 sm:px-6 rounded-xl sm:rounded-[1.5rem] font-bold text-center uppercase tracking-widest border border-green-200 flex items-center justify-center gap-2 ${isMobileLayout ? 'text-[10px]' : 'text-xs sm:text-sm'}`}>
                                      <CheckCircle size={isMobileLayout ? 16 : 20}/> ตรวจสอบและอนุมัติเสร็จสิ้น
                                    </div>
                                    {qcResolution?.latestInspection && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedReportInspection(qcResolution.latestInspection);
                                          setShowQCReport(true);
                                        }}
                                        className={`bg-purple-600 hover:bg-purple-700 text-white py-3 sm:py-4 px-4 sm:px-6 rounded-xl sm:rounded-[1.5rem] font-bold flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer shrink-0 ${isMobileLayout ? 'text-[10px]' : 'text-xs sm:text-sm'}`}
                                      >
                                        <FileText size={isMobileLayout ? 15 : 18} />
                                        <span>ดูแบบฟอร์มผลตรวจ QC (รอบที่ {qcResolution.latestInspection.round_number})</span>
                                      </button>
                                    )}
                                  </div>
                               ) : isLockedForForeman ? (
                                  <div className={`bg-rose-50 text-rose-600 py-3 sm:py-4 px-4 sm:px-6 rounded-xl sm:rounded-[1.5rem] font-bold text-center border border-rose-200 flex flex-col items-center justify-center gap-1`}><span className={`flex items-center gap-1.5 uppercase tracking-widest ${isMobileLayout ? 'text-[10px]' : 'text-xs sm:text-sm'}`}><AlertTriangle size={isMobileLayout ? 16 : 20}/> ยังไม่สามารถส่งงานได้</span><span className={`font-bold opacity-80 ${isMobileLayout ? 'text-[8px]' : 'text-[10px] sm:text-xs'}`}>กรุณารอผู้จัดจ้างระบุชื่อช่างก่อนครับ</span></div>
                               ) : isSiteEngineer ? (
                                 isPendingSE ? (
                                   <div className={`flex flex-col ${isMobileLayout ? 'gap-2' : 'gap-3 sm:gap-4'}`}>
                                     <div className={`flex ${isMobileLayout ? 'gap-1.5' : 'gap-2 sm:gap-3'} items-center`}>
                                         <label className={`text-slate-400 hover:text-blue-600 ${isMobileLayout ? 'p-2 rounded-lg' : 'p-2 sm:p-4 rounded-xl sm:rounded-[1.5rem]'} bg-[#f5f5f7] cursor-pointer shadow-sm active:scale-90 transition-transform flex flex-col items-center justify-center`} title="รูปผลงาน"><Camera size={isMobileLayout ? 18 : 24} /><span className="text-[8px] font-bold mt-0.5">ผลงาน</span><input type="file" multiple accept="image/*" className="hidden" onChange={(e) => { setSelectedFiles(appendConstructionPreviewFiles(selectedFiles, Array.from(e.target.files || []), maxImages)); }} /></label>
                                         <input type="text" value={inputText} onChange={(e) => setInputText(e.target.value)} placeholder="ระบุความคิดเห็น..." className={`flex-1 bg-[#f5f5f7] ${isMobileLayout ? 'rounded-lg px-3 py-2.5 text-[10px]' : 'rounded-xl sm:rounded-[1.5rem] px-4 sm:px-6 py-3 sm:py-4 text-xs sm:text-sm'} font-bold outline-none focus:border-blue-500`} />
                                     </div>
                                     <div className={`flex ${isMobileLayout ? 'gap-1.5' : 'gap-2 sm:gap-4'}`}>
                                       <button onClick={() => historyReady && handleReviewAction(false)} disabled={isSending || !historyReady} className={`flex-1 bg-red-50 text-red-600 ${isMobileLayout ? 'py-2 rounded-lg text-[9px]' : 'py-3 sm:py-4 rounded-xl sm:rounded-[1.5rem] text-[10px] sm:text-sm'} font-bold border border-red-200 uppercase tracking-widest hover:bg-red-100 flex justify-center items-center gap-1.5 disabled:opacity-50`}>{isSending ? <Loader2 className="animate-spin" size={14}/> : 'ไม่อนุมัติ (แก้ 95%)'}</button>
                                       <button onClick={() => historyReady && handleReviewAction(true)} disabled={isSending || !historyReady} className={`flex-1 bg-blue-600 text-white ${isMobileLayout ? 'py-2 rounded-lg text-[9px]' : 'py-3 sm:py-4 rounded-xl sm:rounded-[1.5rem] text-[10px] sm:text-sm'} font-bold uppercase tracking-widest hover:bg-blue-700 flex justify-center items-center gap-1.5 disabled:opacity-50`}>{isSending ? <Loader2 className="animate-spin" size={14}/> : 'ตรวจสอบผ่าน'}</button>
                                     </div>
                                   </div>
                                 ) : ( <div className={`bg-[#f5f5f7] text-slate-400 py-3 sm:py-4 rounded-xl sm:rounded-[1.5rem] font-bold text-center uppercase tracking-widest border border-black/5 ${isMobileLayout ? 'text-[9px]' : 'text-xs sm:text-sm'}`}>{qcResolution?.latestInspection?.document_status === 'pending_pe' ? 'งานรอวิศวกรโครงการ (PE) พิจารณาอนุมัติเงื่อนไข' : 'รอโฟร์แมน 100% หรือ รอ QC ตรวจ'}</div> )
                               ) : isQC ? (
                                  !isQCResolutionReady ? (
                                    <div className="bg-purple-50/80 border border-purple-200 p-3 sm:p-4 rounded-xl sm:rounded-2xl space-y-2.5">
                                      <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                          <span className="bg-purple-600 text-white text-[10px] px-2 py-0.5 rounded-md font-bold">
                                            QC แบบฟอร์มใหม่
                                          </span>
                                          <span className="text-xs font-bold text-purple-900 truncate">
                                            กำลังตรวจสอบชุดแบบฟอร์มมาตรฐาน...
                                          </span>
                                        </div>
                                      </div>
                                      <div className="flex gap-2">
                                        <button
                                          disabled
                                          className="flex-1 bg-purple-600/80 text-white font-bold py-2.5 sm:py-3 px-4 rounded-xl text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 opacity-80 cursor-wait"
                                        >
                                          <Loader2 size={16} className="animate-spin" />
                                          <span>กำลังเตรียมแบบฟอร์มตรวจ QC...</span>
                                        </button>
                                      </div>
                                    </div>
                                  ) : qcResolution?.inspectionMethod === 'form_v2' ? (
                                    qcResolution.state === 'incomplete_config' ? (
                                      <div className={`bg-amber-50 text-amber-800 py-3 sm:py-4 px-4 sm:px-6 rounded-xl sm:rounded-[1.5rem] font-bold text-center border-2 border-amber-300 flex flex-col items-center justify-center gap-1`}>
                                        <span className={`flex items-center gap-1.5 uppercase tracking-widest text-amber-700 ${isMobileLayout ? 'text-[10px]' : 'text-xs sm:text-sm'}`}>
                                          <AlertTriangle size={isMobileLayout ? 16 : 20} className="text-amber-600"/> ยังตั้งค่าไม่ครบ
                                        </span>
                                        <span className={`font-medium text-amber-700/90 ${isMobileLayout ? 'text-[9px]' : 'text-xs'}`}>
                                          {qcResolution.errorMessage || 'งานนี้ถูกกำหนดให้ใช้ QC ฟอร์มใหม่ แต่ยังไม่ได้ระบุแม่แบบฟอร์มหรือแบบแปลน'}
                                        </span>
                                        <span className="text-[9px] text-amber-600/80 font-bold mt-0.5">
                                          (ระบบล็อกไม่ให้เริ่มตรวจ กรุณาแจ้ง Admin และไม่อนุญาตให้ใช้ระบบเดิมข้ามขั้นตอน)
                                        </span>
                                      </div>
                                    ) : qcResolution.state === 'load_error' ? (
                                      <div className={`bg-rose-50 text-rose-700 py-3 sm:py-4 px-4 sm:px-6 rounded-xl sm:rounded-[1.5rem] font-bold text-center border border-rose-200 flex flex-col items-center justify-center gap-2`}>
                                        <span className={`flex items-center gap-1.5 uppercase tracking-widest text-rose-600 ${isMobileLayout ? 'text-[10px]' : 'text-xs sm:text-sm'}`}>
                                          <AlertCircle size={isMobileLayout ? 16 : 20}/> โหลดการตั้งค่า QC ไม่สำเร็จ
                                        </span>
                                        <span className={`font-medium ${isMobileLayout ? 'text-[9px]' : 'text-xs'}`}>{qcResolution.errorMessage}</span>
                                        <button onClick={loadQCResolution} className="px-3 py-1 bg-rose-600 text-white rounded-lg text-xs font-bold hover:bg-rose-700">ลองใหม่</button>
                                      </div>
                                    ) : qcResolution.state === 'form_v2_ready' ? (
                                      (isPendingQC || qcResolution.latestInspection?.document_status === 'pending_pe') ? (
                                        <div className="bg-purple-50/80 border border-purple-200 p-3 sm:p-4 rounded-xl sm:rounded-2xl space-y-2.5">
                                          <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                              <span className="bg-purple-600 text-white text-[10px] px-2 py-0.5 rounded-md font-bold">
                                                {qcResolution.latestInspection?.document_status === 'pending_pe' ? 'รอ PE อนุมัติเงื่อนไข' : 'QC แบบฟอร์มใหม่'}
                                              </span>
                                              <span className="text-xs font-bold text-purple-900 truncate">
                                                {qcResolution.formTemplate?.title} (v{qcResolution.formTemplate?.version})
                                              </span>
                                            </div>
                                            {qcResolution.referenceDrawing && (
                                              <span className="text-[10px] text-purple-700 font-bold bg-white px-2 py-0.5 rounded border border-purple-200">
                                                📐 มีแบบแปลน
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex gap-2">
                                            <button
                                              onClick={() => setShowQCRunner(true)}
                                              className="flex-1 bg-purple-600 hover:bg-purple-700 active:scale-95 text-white font-bold py-2.5 sm:py-3 px-4 rounded-xl text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 transition-all"
                                            >
                                              <FileText size={16} />
                                              <span>{qcResolution.latestInspection ? `เปิดฟอร์มตรวจ QC (รอบที่ ${qcResolution.latestInspection.round_number})` : 'เริ่มตรวจ QC แบบฟอร์มใหม่'}</span>
                                            </button>
                                            {qcResolution.latestInspection && (
                                              <button
                                                onClick={() => setShowQCReport(true)}
                                                className="bg-white hover:bg-purple-100 text-purple-700 border border-purple-300 font-bold py-2.5 sm:py-3 px-3 rounded-xl text-xs sm:text-sm shadow-sm flex items-center gap-1"
                                                title="ดูรายงานผลตรวจ"
                                              >
                                                <Printer size={16} />
                                                <span className="hidden sm:inline">ดูรายงาน</span>
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      ) : (
                                        <div className={`bg-[#f5f5f7] text-slate-400 py-3 sm:py-4 rounded-xl sm:rounded-[1.5rem] font-bold text-center uppercase tracking-widest border border-black/5 ${isMobileLayout ? 'text-[9px]' : 'text-xs sm:text-sm'}`}>รองานผ่าน Site Engineer ก่อน</div>
                                      )
                                    ) : (
                                      <div className="bg-slate-100 text-slate-500 py-3 rounded-xl font-bold text-center text-xs">ระบบ QC ฟอร์มใหม่</div>
                                    )
                                  ) : (isPendingQC ? (
                                   <div className={`flex flex-col ${isMobileLayout ? 'gap-2' : 'gap-3 sm:gap-4'}`}>
                                     <div className={`flex ${isMobileLayout ? 'gap-1.5' : 'gap-2 sm:gap-3'} items-center`}>
                                         <label className={`text-slate-400 hover:text-purple-600 ${isMobileLayout ? 'p-2 rounded-lg' : 'p-2 sm:p-4 rounded-xl sm:rounded-[1.5rem]'} bg-[#f5f5f7] cursor-pointer shadow-sm active:scale-90 transition-transform flex flex-col items-center justify-center`} title="รูปผลงาน"><Camera size={isMobileLayout ? 18 : 24} /><span className="text-[8px] font-bold mt-0.5">ผลงาน</span><input type="file" multiple accept="image/*" className="hidden" onChange={(e) => { setSelectedFiles(appendConstructionPreviewFiles(selectedFiles, Array.from(e.target.files || []), maxImages)); }} /></label>
                                         <input type="text" value={inputText} onChange={(e) => setInputText(e.target.value)} placeholder="ระบุความคิดเห็น..." className={`flex-1 bg-[#f5f5f7] ${isMobileLayout ? 'rounded-lg px-3 py-2.5 text-[10px]' : 'rounded-xl sm:rounded-[1.5rem] px-4 sm:px-6 py-3 sm:py-4 text-xs sm:text-sm'} font-bold outline-none focus:border-purple-500`} />
                                     </div>
                                     <div className={`flex ${isMobileLayout ? 'gap-1.5' : 'gap-2 sm:gap-4'}`}>
                                       <button onClick={() => historyReady && handleReviewAction(false)} disabled={isSending || !historyReady} className={`flex-1 bg-red-50 text-red-600 ${isMobileLayout ? 'py-2 rounded-lg text-[9px]' : 'py-3 sm:py-4 rounded-xl sm:rounded-[1.5rem] text-[10px] sm:text-sm'} font-bold border border-red-200 uppercase tracking-widest hover:bg-red-100 flex justify-center items-center gap-1.5 disabled:opacity-50`}>{isSending ? <Loader2 className="animate-spin" size={14}/> : 'ไม่อนุมัติ (แก้ 95%)'}</button>
                                       <button onClick={() => historyReady && handleReviewAction(true)} disabled={isSending || !historyReady} className={`flex-1 bg-purple-600 text-white ${isMobileLayout ? 'py-2 rounded-lg text-[9px]' : 'py-3 sm:py-4 rounded-xl sm:rounded-[1.5rem] text-[10px] sm:text-sm'} font-bold uppercase tracking-widest hover:bg-purple-700 flex justify-center items-center gap-1.5 disabled:opacity-50`}>{isSending ? <Loader2 className="animate-spin" size={14}/> : 'QC ผ่าน (Complete)'}</button>
                                     </div>
                                   </div>
                                 ) : ( <div className={`bg-[#f5f5f7] text-slate-400 py-3 sm:py-4 rounded-xl sm:rounded-[1.5rem] font-bold text-center uppercase tracking-widest border border-black/5 ${isMobileLayout ? 'text-[9px]' : 'text-xs sm:text-sm'}`}>รองานผ่าน Site Engineer ก่อน</div> )
                                  )
                                ) : (isProjectPlanner || isAdmin || isOwner) && !isQCResolutionReady ? (
                                   <div className="bg-amber-50/80 border border-amber-200 p-3 sm:p-4 rounded-xl sm:rounded-2xl flex items-center justify-center gap-2 text-amber-800 text-xs sm:text-sm font-bold">
                                     <Loader2 size={16} className="animate-spin text-amber-600" />
                                     <span>กำลังตรวจสอบข้อมูลใบตรวจ QC...</span>
                                   </div>
                                ) : (isProjectPlanner || currentUserRole === 'Project Engineer' || currentUserRole === 'Project Planner' || isAdmin || isOwner) && qcResolution?.latestInspection?.document_status === 'pending_pe' ? (
                                   <div className="bg-amber-50/90 border-2 border-amber-300 p-3 sm:p-4 rounded-xl sm:rounded-2xl space-y-2.5">
                                     <div className="flex items-center justify-between">
                                       <div className="flex items-center gap-2">
                                         <span className="bg-amber-600 text-white text-[10px] px-2 py-0.5 rounded-md font-bold">
                                           รอ PE พิจารณาเงื่อนไข
                                         </span>
                                         <span className="text-xs font-bold text-amber-950 truncate">
                                           {qcResolution.formTemplate?.title || qcResolution.latestInspection?.form_title} (รอบที่ {qcResolution.latestInspection.round_number})
                                         </span>
                                       </div>
                                       {qcResolution.referenceDrawing && (
                                         <span className="text-[10px] text-amber-800 font-bold bg-white px-2 py-0.5 rounded border border-amber-200">
                                           📐 มีแบบแปลน
                                         </span>
                                       )}
                                     </div>
                                     <div className="flex gap-2">
                                       <button
                                         onClick={() => setShowQCRunner(true)}
                                         className="flex-1 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white font-bold py-2.5 sm:py-3 px-4 rounded-xl text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 transition-all"
                                       >
                                         <FileText size={16} />
                                         <span>เปิดฟอร์มพิจารณาอนุมัติเงื่อนไข (PE Review)</span>
                                       </button>
                                       <button
                                         onClick={() => setShowQCReport(true)}
                                         className="bg-white hover:bg-amber-100 text-amber-800 border border-amber-300 font-bold py-2.5 sm:py-3 px-3 rounded-xl text-xs sm:text-sm shadow-sm flex items-center gap-1"
                                         title="ดูรายงานผลตรวจ"
                                       >
                                         <Printer size={16} />
                                         <span className="hidden sm:inline">ดูรายงาน</span>
                                       </button>
                                     </div>
                                   </div>
                                ) : isProcurement || isProjectPlanner || isOwner ? (
                                   <div className={`bg-[#f5f5f7] text-[#86868b] py-3 sm:py-4 px-4 sm:px-6 rounded-xl sm:rounded-[1.5rem] font-bold text-center uppercase tracking-widest border border-black/5 flex items-center justify-center gap-2 ${isMobileLayout ? 'text-[10px]' : 'text-xs sm:text-sm'}`}><AlertCircle size={18}/> ใช้สิทธิ์อัปเดตงานไม่ได้</div>
                               ) : (
                                 qcResolution?.latestInspection?.document_status === 'pending_pe' ? (
                                   <div className={`bg-amber-100 text-amber-800 py-3 sm:py-4 px-4 sm:px-6 rounded-xl sm:rounded-[1.5rem] font-bold text-center uppercase tracking-widest border border-amber-200 flex items-center justify-center gap-2 ${isMobileLayout ? 'text-[10px]' : 'text-xs sm:text-sm'}`}><Clock size={18}/> งานรอวิศวกรโครงการ (PE) พิจารณาอนุมัติเงื่อนไข</div>
                                 ) : isPendingSE || isPendingQC ? (
                                   <div className={`bg-orange-100 text-orange-600 py-3 sm:py-4 px-4 sm:px-6 rounded-xl sm:rounded-[1.5rem] font-bold text-center uppercase tracking-widest border border-orange-200 flex items-center justify-center gap-2 ${isMobileLayout ? 'text-[10px]' : 'text-xs sm:text-sm'}`}><Clock size={18}/> งานรอตรวจสอบ ({isPendingSE ? 'Site Engineer' : 'QC'})</div>
                                 ) : (
                                    <div className={`space-y-2 sm:space-y-4`}>
                                        {houseRegTaskKind && onSelectHouseRegSlotFile && onRemoveHouseRegSlotFile && (
                                            <HouseRegistrationPhotoSlotsCard
                                                taskKind={houseRegTaskKind}
                                                existingRecord={houseRegReadiness}
                                                stagedFiles={houseRegSlotFiles}
                                                onSelectSlotFile={onSelectHouseRegSlotFile}
                                                onRemoveSlotFile={onRemoveHouseRegSlotFile}
                                                onPreviewImage={setFullImageUrl}
                                                isForeman={isForeman}
                                                gateResult={houseRegGate}
                                                isMobileLayout={isMobileLayout}
                                            />
                                        )}
                                        {/* 🌟 ติ๊กถูก: ช่างเข้างาน / ช่างไม่เข้างาน 🌟 */}
                                        <div className="flex items-center justify-between px-1 sm:px-2 pt-0.5">
                                            <label className="flex items-center gap-2 cursor-pointer select-none group">
                                                <input 
                                                    type="checkbox" 
                                                    checked={isWorkerPresent} 
                                                    onChange={(e) => {
                                                        const checked = e.target.checked;
                                                        if (setIsWorkerPresent) setIsWorkerPresent(checked);
                                                        if (!checked) {
                                                            const currentProgress = updates.length > 0 ? updates[updates.length - 1].progress : 0;
                                                            setProgressValue(currentProgress);
                                                        }
                                                    }}
                                                    className="w-4 h-4 sm:w-5 sm:h-5 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer accent-blue-600" 
                                                />
                                                <span className={`text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors ${isWorkerPresent ? 'text-emerald-700' : 'text-rose-600'}`}>
                                                    {isWorkerPresent ? (
                                                        <>
                                                            <UserCheck size={16} className="text-emerald-600" />
                                                            <span>ช่างเข้างาน</span>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <UserX size={16} className="text-rose-600 animate-pulse" />
                                                            <span>ช่างไม่เข้างาน</span>
                                                            <span className="text-[10px] text-rose-500/80 font-normal hidden sm:inline">(ล็อก % เท่าเดิม)</span>
                                                        </>
                                                    )}
                                                </span>
                                            </label>
                                            {!isWorkerPresent && (
                                                <span className="text-[9px] sm:text-xs font-bold text-rose-600 bg-rose-100/80 border border-rose-200 px-2 py-0.5 rounded-full animate-in fade-in flex items-center gap-1">
                                                    <UserX size={12}/> รายงานไม่มีช่าง
                                                </span>
                                            )}
                                        </div>

                                        <div className={`flex items-center gap-2 sm:gap-4 ${isMobileLayout ? 'px-1' : 'px-2'} ${!isWorkerPresent ? 'opacity-40 pointer-events-none' : ''}`}>
                                            <span className={`font-bold text-[#86868b] uppercase italic tracking-widest ${isMobileLayout ? 'text-[8px]' : 'text-[10px] sm:text-xs'}`}>Progress</span>
                                            <input 
                                                type="range" 
                                                disabled={!isWorkerPresent}
                                                min={updates.length > 0 ? updates[updates.length-1].progress : 0} 
                                                max="100" 
                                                step="5" 
                                                value={progressValue} 
                                                onChange={(e) => setProgressValue(Number(e.target.value))} 
                                                className={`flex-1 accent-blue-600 ${isMobileLayout ? 'h-1.5' : 'h-2 sm:h-2.5'} bg-slate-200 rounded-lg appearance-none ${!isWorkerPresent ? 'cursor-not-allowed' : 'cursor-pointer'}`} 
                                            />
                                            <span className={`font-bold text-blue-600 text-right italic ${isMobileLayout ? 'text-sm w-10' : 'text-xl sm:text-2xl w-16 sm:w-20'}`}>{progressValue}%</span>
                                        </div>
                                        <div className={`flex items-center ${isMobileLayout ? 'gap-1.5' : 'gap-2 sm:gap-3'}`}>
                                            <label className={`text-slate-400 hover:text-blue-600 ${isMobileLayout ? 'p-2 rounded-lg' : 'p-3 sm:p-4 rounded-xl sm:rounded-[1.5rem]'} bg-[#f5f5f7] cursor-pointer shadow-sm active:scale-90 transition-transform flex flex-col items-center justify-center`} title="รูปผลงาน"><Camera size={isMobileLayout ? 18 : 24} /><span className="text-[8px] font-bold mt-0.5">ผลงาน</span><input type="file" multiple accept="image/*" className="hidden" onChange={(e) => { setSelectedFiles(appendConstructionPreviewFiles(selectedFiles, Array.from(e.target.files || []), maxImages)); }} /></label>
                                            <input 
                                                type="text" 
                                                value={inputText} 
                                                onChange={(e) => setInputText(e.target.value)} 
                                                onKeyDown={(e) => historyReady && !houseRegGate.blocked && e.key === 'Enter' && handleSendPost()}
                                                placeholder={!isWorkerPresent ? 'ระบุสาเหตุที่ไม่มีช่าง หรือกดส่งได้ทันที...' : 'อธิบายงาน...'} 
                                                className={`flex-1 bg-[#f5f5f7] ${isMobileLayout ? 'rounded-lg px-3 py-2 text-[10px]' : 'rounded-xl sm:rounded-[1.5rem] px-5 sm:px-6 py-3 sm:py-4 text-sm'} font-bold outline-none border-2 border-transparent ${!isWorkerPresent ? 'focus:border-rose-500' : 'focus:border-blue-500'} shadow-inner`} 
                                            />
                                            <button 
                                                onClick={() => historyReady && !houseRegGate.blocked && handleSendPost()}
                                                disabled={isSending || !historyReady || houseRegGate.blocked}
                                                className={`${isMobileLayout ? 'p-2 rounded-lg' : 'p-3 sm:p-4 rounded-xl sm:rounded-[1.5rem]'} text-white shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition-all ${
                                                    !isWorkerPresent 
                                                        ? 'bg-rose-600 hover:bg-rose-700' 
                                                        : progressValue === 100 
                                                        ? 'bg-orange-500 hover:bg-orange-600' 
                                                        : 'bg-blue-600 hover:bg-blue-700'
                                                }`}
                                                title={houseRegGate.blocked ? houseRegGate.message : !isWorkerPresent ? 'ส่งรายงาน: ไม่มีช่างเข้างาน' : 'ส่งอัปเดตงาน'}
                                            >
                                                {isSending ? <Loader2 className="animate-spin" size={isMobileLayout ? 18 : 24}/> : <Send size={isMobileLayout ? 18 : 24}/>}
                                            </button>
                                        </div>
                                    </div>
                                 )
                               )}
                               </fieldset>
                           </footer>
                       </div>
                   </div>
               )}

               {/* 🌟 QC INSPECTION RUNNER MODAL 🌟 */}
               {showQCRunner && qcResolution && qcResolution.formTemplate && (
                 <div className="fixed inset-0 z-[1000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-6 animate-in fade-in duration-200">
                   <div className="w-full max-w-6xl h-[92vh] flex flex-col">
                     <QCInspectionRunner
                       resolution={qcResolution}
                       plotId={selectedPlot.id}
                       projectName={selectedPlot.project_name || ''}
                       taskTemplateId={selectedTask.id}
                       taskName={selectedTask.task_name || ''}
                       houseTypeId={selectedPlot.house_type_id || selectedTask.house_type_id || ''}
                       loggedInUser={{
                         username: loggedInUser?.username || loggedInUser?.name || 'User',
                         id: loggedInUser?.id,
                         role: currentUserRole
                       }}
                       currentUserRole={currentUserRole}
                       onBack={() => {
                         setShowQCRunner(false);
                         void loadQCResolution();
                       }}
                       onInspectionUpdated={async () => {
                         setHistoryRetry(r => r + 1);
                         await loadQCResolution();
                       }}
                       isMobileLayout={isMobileLayout}
                     />
                   </div>
                 </div>
               )}

               {/* 🌟 QC INSPECTION REPORT MODAL 🌟 */}
               {showQCReport && (selectedReportInspection || qcResolution?.latestInspection) && (
                 <QCInspectionReportModal
                   isOpen={showQCReport}
                   onClose={() => {
                     setShowQCReport(false);
                     setSelectedReportInspection(null);
                   }}
                   inspection={selectedReportInspection || qcResolution.latestInspection}
                   houseTypeName={selectedPlot?.house_type_name || ''}
                 />
               )}

               {/* 🌟 1. ADMIN / PROCUREMENT FORMS 🌟 */}
               
    </>
  );
}

export default React.memo(TaskProgressView);
