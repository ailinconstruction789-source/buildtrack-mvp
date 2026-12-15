import React, { useState, useEffect, useMemo, useRef, useTransition } from 'react';
import { 
  Map as MapIcon, Monitor, Search, ZoomOut, ZoomIn, Loader2, Paintbrush, 
  Eraser, Pickaxe, HardHat, Activity, Trash2, Settings, PlusCircle, Grid, Filter, X, TreePine, Check, Flag, FileSpreadsheet, Palette, Gift, Zap, Ruler
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import WeeklyProgressReportModal from './WeeklyProgressReportModal';
import MeterStatusBadges from './MeterStatusBadges';
import { buildMapAssignmentIndex, buildMapHistoryIndex, buildMapTaskIndex, indexFirstBy } from '@/lib/constructionMapIndex';
import {
  analyzeDrainageSpans,
  analyzeManholeOutlets,
  calculatePipeSections1B,
  type DrainageFlowDir,
  type ManholeOutletType,
  type PipeArrowDirection,
} from '@/lib/demoProjects';

interface MapVisualizerProps {
  view: string;
  setView: (v: string) => void;
  selectedProject: any;
  isAdmin: boolean;
  currentUserRole: string;
  isMobileLayout: boolean;
  isEditMapMode: boolean;
  setIsEditMapMode: (b: boolean) => void;
  gridCols: number;
  setGridCols: (n: number) => void;
  gridRows: number;
  setGridRows: (n: number) => void;
  mapZoom: number;
  handleZoomIn: () => void;
  handleZoomOut: () => void;
  handleZoomReset: () => void;
  mapTool: string;
  setMapTool: (t: string) => void;
  mapSelectedPlot: string;
  setMapSelectedPlot: (p: string) => void;
  plots: any[];
  isSubmitting: boolean;
  handleSaveMap: () => void;
  mapGrid: any[];
  gridMap?: Map<string, any>;
  getAdjacency: (x: number, y: number, type: string, plotId: string | null) => any;
  handleMouseDown: (x: number, y: number) => void;
  handleMouseEnter: (x: number, y: number) => void;
  handleMouseUp: () => void;
  setSelectedPlot: (p: any) => void;
  setSelectedTask?: (t: any) => void;
  setTaskReturnView?: (v: string) => void;
  plotBounds: any;
  getPlotOverallStatus: (id: string) => any;
  allUpdatesRecord: any[];
  defects?: any[];
  taskTemplates: any[];
  assignments: any[];
  searchTask: string;
  setSearchTask: (s: string) => void;
  schedules?: any;
  taskDates?: any;
  plotsActiveToday: Set<string>;
  plotsHandoverActiveToday?: Set<string>;
  searchPlot: string;
  setSearchPlot: (s: string) => void;
  filterForeman: string;
  setFilterForeman: (s: string) => void;
  foremenList: any[];
  displayPlots: any[];
  handleDeletePlot: (id: string) => void;
  handleEditPlot: (p: any) => void;
  handleMarkPlot?: (p: any) => void;
  setIsPresentationOpen: (b: boolean) => void;
  setCurrentSlideIndex: (i: number) => void;
  handleTogglePlotCustomer?: (plotId: string, currentState: boolean) => void;
  handleTogglePlotCompleted?: (plotId: string, currentState: boolean, actualProgress: number, hasCustomer: boolean) => void;
  handleLegacyProjectComplete?: () => void;
  handleLegacyProjectUndoTransfer?: () => void;
  loading: boolean;
  houseTypes?: any[];
  isSandbox?: boolean;
  sidewalkWidth?: 0.85 | 1.15;
  setSidewalkWidth?: (w: 0.85 | 1.15) => void;
  onSidewalkEdge?: (dir: 'h' | 'v', x: number, y: number, mode: 'add' | 'erase') => void;
  drainagePipeSpec?: 'rcp-40-std' | 'rcp-60-std' | 'rcp-60-tis3';
  setDrainagePipeSpec?: (spec: 'rcp-40-std' | 'rcp-60-std' | 'rcp-60-tis3') => void;
  onDrainageEdge?: (dir: 'h' | 'v', x: number, y: number, mode: 'add' | 'erase') => void;
  manholeSpec?: 'mh-070' | 'mh-080' | 'wq-100';
  setManholeSpec?: (spec: 'mh-070' | 'mh-080' | 'wq-100') => void;
  onManholeNode?: (x: number, y: number, mode: 'add' | 'erase') => void;
  onSetDrainageSpanDistance?: (edgeCellIds: string[], anchorCellId: string, distanceM: number | null) => void;
  onSetDrainageSpanFlow?: (edgeCellIds: string[], anchorCellId: string, flowDir: DrainageFlowDir) => void;
}

const FLOW_ARROW_ROTATION: Record<PipeArrowDirection, number> = {
  right: 0,
  down: 90,
  left: 180,
  up: 270,
};

const MANHOLE_SPEC_META: Record<
  'mh-070' | 'mh-080' | 'wq-100',
  {
    label: string;
    shortLabel: string;
    sizePx: number;
    outerClassName: string;
    innerClassName: string;
    previewClassName: string;
    activeButtonClassName: string;
  }
> = {
  'mh-070': {
    label: 'บ่อพัก 0.70 เมตร',
    shortLabel: 'บ่อพัก 0.70 ม.',
    sizePx: 14,
    outerClassName: 'rounded-[3px] border-2 border-white bg-teal-800 shadow-sm ring-1 ring-teal-950/60',
    innerClassName: 'h-1 w-1 rounded-[1px] bg-teal-200',
    previewClassName: 'rounded-[3px] border-2 border-white bg-teal-700/85 ring-2 ring-teal-950',
    activeButtonClassName: 'bg-teal-800 text-white shadow-xs',
  },
  'mh-080': {
    label: 'บ่อพัก 0.80 เมตร',
    shortLabel: 'บ่อพัก 0.80 ม.',
    sizePx: 17,
    outerClassName: 'rounded-[3px] border-2 border-white bg-cyan-800 shadow-md ring-1 ring-cyan-950/70',
    innerClassName: 'h-1.5 w-1.5 rounded-[1px] border border-cyan-100 bg-cyan-300',
    previewClassName: 'rounded-[3px] border-2 border-white bg-cyan-700/85 ring-2 ring-cyan-950',
    activeButtonClassName: 'bg-cyan-800 text-white shadow-xs',
  },
  'wq-100': {
    label: 'บ่อตรวจคุณภาพน้ำ 1.00 เมตร',
    shortLabel: 'บ่อตรวจน้ำ 1.00 ม.',
    sizePx: 20,
    outerClassName: 'rounded-full border-2 border-white bg-emerald-700 shadow-md ring-2 ring-emerald-950/70',
    innerClassName: 'h-2 w-2 rounded-full border border-white bg-emerald-300',
    previewClassName: 'rounded-full border-2 border-white bg-emerald-600/85 ring-2 ring-emerald-950',
    activeButtonClassName: 'bg-emerald-700 text-white shadow-xs',
  },
};

const DRAINAGE_PIPE_META: Record<
  'rcp-40-std' | 'rcp-60-std' | 'rcp-60-tis3',
  {
    label: string;
    shortLabel: string;
    thicknessPx: number;
    className: string;
    previewClassName: string;
    bgH: string;
    bgV: string;
  }
> = {
  'rcp-40-std': {
    label: 'ท่อ คสล. ธรรมดา ขนาด 0.40x1.00 ม. อัดแรง',
    shortLabel: 'Ø0.40 ธรรมดา',
    thicknessPx: 4,
    className: 'bg-teal-600 shadow-2xs',
    previewClassName: 'bg-teal-500/85 ring-2 ring-teal-700',
    bgH: 'repeating-linear-gradient(90deg, #0f766e 0px, #0f766e 8px, #5eead4 8px, #5eead4 10px)',
    bgV: 'repeating-linear-gradient(180deg, #0f766e 0px, #0f766e 8px, #5eead4 8px, #5eead4 10px)',
  },
  'rcp-60-std': {
    label: 'ท่อ คสล. ธรรมดา ขนาด 0.60x1.00 ม. อัดแรง',
    shortLabel: 'Ø0.60 ธรรมดา',
    thicknessPx: 6,
    className: 'bg-sky-600 shadow-xs',
    previewClassName: 'bg-sky-500/85 ring-2 ring-sky-700',
    bgH: 'repeating-linear-gradient(90deg, #0369a1 0px, #0369a1 8px, #bae6fd 8px, #bae6fd 10px)',
    bgV: 'repeating-linear-gradient(180deg, #0369a1 0px, #0369a1 8px, #bae6fd 8px, #bae6fd 10px)',
  },
  'rcp-60-tis3': {
    label: 'ท่อ คสล. มอก. ชั้น 3 ขนาด 0.60x1.00 ม.',
    shortLabel: 'Ø0.60 มอก.ชั้น 3',
    thicknessPx: 7,
    className: 'bg-indigo-700 border border-white/80 shadow-sm',
    previewClassName: 'bg-indigo-600/85 ring-2 ring-indigo-900',
    bgH: 'repeating-linear-gradient(90deg, #3730a3 0px, #3730a3 7px, #e0e7ff 7px, #e0e7ff 10px)',
    bgV: 'repeating-linear-gradient(180deg, #3730a3 0px, #3730a3 7px, #e0e7ff 7px, #e0e7ff 10px)',
  },
};

const TaskSearchRadar = ({ 
  uniqueTaskNamesList, 
  searchTask, 
  setSearchTask, 
  isMobile 
}: { 
  uniqueTaskNamesList: string[]; 
  searchTask: string; 
  setSearchTask: (s: string) => void; 
  isMobile?: boolean; 
}) => {
  const [localSearchTask, setLocalSearchTask] = useState(searchTask);

  useEffect(() => {
    setLocalSearchTask(searchTask);
  }, [searchTask]);

  const handleSearchClick = () => {
    setSearchTask(localSearchTask);
  };

  const handleClearSearch = () => {
    setLocalSearchTask('');
    setSearchTask('');
  };

  const filteredTaskNamesList = useMemo(() => {
    if (!localSearchTask.trim()) return uniqueTaskNamesList;
    return uniqueTaskNamesList.filter((name: any) => name.toLowerCase().includes(localSearchTask.toLowerCase()));
  }, [uniqueTaskNamesList, localSearchTask]);

  return (
    <div className={`${isMobile ? 'lg:hidden w-full mb-4 sm:mb-6' : 'relative hidden lg:flex mr-2 w-80'} group items-center gap-2 z-30`}>
       <div className="relative flex-1">
         <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
         <input 
           type="text" 
           placeholder="พิมพ์ชื่องานเพื่อดูสถานะ (กด Enter)..." 
           value={localSearchTask} 
           onChange={(e) => setLocalSearchTask(e.target.value)} 
           onKeyDown={(e) => e.key === 'Enter' && handleSearchClick()}
           className="w-full bg-[#f5f5f7] border border-black/5 rounded-lg pl-8 pr-8 py-2 text-xs font-bold outline-none focus:border-indigo-500 text-[#1d1d1f] shadow-sm peer" 
         />
         {localSearchTask && (
           <button onClick={handleClearSearch} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-500">
             <X size={14} />
           </button>
         )}
         <div className={`absolute top-full left-0 mt-1 w-full ${isMobile ? 'max-h-48' : 'max-h-60'} overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-xl opacity-0 invisible peer-focus:opacity-100 peer-focus:visible group-hover:opacity-100 group-hover:visible z-[100] transition-all`}>
            {filteredTaskNamesList.map((taskName: any) => (
              <div 
                key={taskName} 
                onMouseDown={(e) => { e.preventDefault(); setLocalSearchTask(taskName); setSearchTask(taskName); }}
                className={`px-3 py-2 hover:bg-blue-50 cursor-pointer ${isMobile ? 'text-xs' : 'text-[10px]'} font-bold text-slate-700 truncate border-b border-slate-50 last:border-0`}
              >
                {taskName}
              </div>
            ))}
            {filteredTaskNamesList.length === 0 && (
              <div className="px-3 py-4 text-center text-slate-400 text-[10px] italic">ไม่พบชื่องานนี้</div>
            )}
         </div>
       </div>
    </div>
  );
};

const MapVisualizer = function MapVisualizer(props: MapVisualizerProps) {
  const {
    view, setView, selectedProject, isAdmin, currentUserRole, isMobileLayout,
    isEditMapMode, setIsEditMapMode, gridCols, setGridCols, gridRows, setGridRows,
    mapZoom, handleZoomIn, handleZoomOut, handleZoomReset, mapTool, setMapTool,
    mapSelectedPlot, setMapSelectedPlot, plots, isSubmitting, handleSaveMap,
    mapGrid, getAdjacency, handleMouseDown, handleMouseEnter, handleMouseUp,
    setSelectedPlot, setSelectedTask, setTaskReturnView, plotBounds, getPlotOverallStatus, allUpdatesRecord,
    taskTemplates, assignments, searchTask, setSearchTask, schedules, taskDates,
    plotsActiveToday, plotsHandoverActiveToday, searchPlot, setSearchPlot, filterForeman, setFilterForeman,
    foremenList, displayPlots, handleDeletePlot, handleEditPlot, handleMarkPlot,
    setIsPresentationOpen, setCurrentSlideIndex,
    handleTogglePlotCustomer, handleTogglePlotCompleted,
    handleLegacyProjectComplete, handleLegacyProjectUndoTransfer,
    loading, houseTypes, gridMap, defects, isSandbox = false,
    sidewalkWidth = 0.85, setSidewalkWidth, onSidewalkEdge,
    drainagePipeSpec = 'rcp-40-std', setDrainagePipeSpec, onDrainageEdge,
    manholeSpec = 'mh-070', setManholeSpec, onManholeNode,
    onSetDrainageSpanDistance, onSetDrainageSpanFlow
  } = props;

  const [isUtilityMode, setIsUtilityMode] = useState(false);
  const [isWeeklyReportOpen, setIsWeeklyReportOpen] = useState(false);
  const [showColorLegend, setShowColorLegend] = useState(false);
  const [showSpanTable, setShowSpanTable] = useState(false);
  const [editingSpanId, setEditingSpanId] = useState<string | null>(null);
  const [spanDistanceInput, setSpanDistanceInput] = useState('');
  const [spanFlowInput, setSpanFlowInput] = useState<DrainageFlowDir>('none');
  const [isPending, startTransition] = useTransition();
  const [hoveredGridEdge, setHoveredGridEdge] = useState<{ dir: 'h' | 'v'; x: number; y: number } | null>(null);
  const [hoveredGridVertex, setHoveredGridVertex] = useState<{ x: number; y: number } | null>(null);
  const gridCanvasRef = useRef<HTMLDivElement | null>(null);
  const isEdgeToolDraggingRef = useRef(false);
  const isManholeDraggingRef = useRef(false);
  const eraserLayerRef = useRef<'manhole' | 'drainage' | 'sidewalk' | 'cell' | null>(null);
  const lastEdgeDirRef = useRef<'h' | 'v' | null>(null);

  const resolveNearestGridEdge = (clientX: number, clientY: number, preferDir: 'h' | 'v' | null = null) => {
    const el = gridCanvasRef.current;
    if (!el || gridCols <= 0 || gridRows <= 0) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const gx = ((clientX - rect.left) / rect.width) * gridCols;
    const gy = ((clientY - rect.top) / rect.height) * gridRows;
    const nearestH = Math.max(0, Math.min(gridRows, Math.round(gy)));
    const nearestV = Math.max(0, Math.min(gridCols, Math.round(gx)));
    const distH = Math.abs(gy - nearestH);
    const distV = Math.abs(gx - nearestV);
    const dir: 'h' | 'v' =
      preferDir && Math.abs(distH - distV) < 0.08
        ? preferDir
        : distH <= distV
          ? 'h'
          : 'v';
    if (dir === 'h') {
      return { dir, x: Math.max(0, Math.min(gridCols - 1, Math.floor(gx))), y: nearestH, dist: distH };
    }
    return { dir, x: nearestV, y: Math.max(0, Math.min(gridRows - 1, Math.floor(gy))), dist: distV };
  };

  const resolveNearestGridVertex = (clientX: number, clientY: number) => {
    const el = gridCanvasRef.current;
    if (!el || gridCols <= 0 || gridRows <= 0) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const gx = ((clientX - rect.left) / rect.width) * gridCols;
    const gy = ((clientY - rect.top) / rect.height) * gridRows;
    const vx = Math.max(0, Math.min(gridCols, Math.round(gx)));
    const vy = Math.max(0, Math.min(gridRows, Math.round(gy)));
    return { x: vx, y: vy, dist: Math.hypot(gx - vx, gy - vy) };
  };

  const utilityOverlayIndex = useMemo(() => {
    let normal085 = 0;
    let pole115 = 0;
    let rcp40Std = 0;
    let rcp60Std = 0;
    let rcp60Tis3 = 0;
    let mh070 = 0;
    let mh080 = 0;
    let wq100 = 0;
    const manholeKeys = new Set<string>();
    const drainageEdgeKeys = new Set<string>();
    const sidewalkEdgeKeys = new Set<string>();

    for (const c of mapGrid || []) {
      if (c.type === 'sidewalk-h' || c.type === 'sidewalk-v') {
        if (Number(c.widthM) === 1.15) pole115++;
        else normal085++;
        sidewalkEdgeKeys.add(`${c.type === 'sidewalk-h' ? 'h' : 'v'}:${c.x}:${c.y}`);
      } else if (c.type === 'drainage-h' || c.type === 'drainage-v') {
        if (c.pipeSpec === 'rcp-60-tis3') rcp60Tis3++;
        else if (c.pipeSpec === 'rcp-60-std') rcp60Std++;
        else rcp40Std++;
        drainageEdgeKeys.add(`${c.type === 'drainage-h' ? 'h' : 'v'}:${c.x}:${c.y}`);
      } else if (c.type === 'manhole') {
        if (c.manholeSpec === 'wq-100') wq100++;
        else if (c.manholeSpec === 'mh-080') mh080++;
        else mh070++;
        manholeKeys.add(`${c.x}:${c.y}`);
      }
    }
    return {
      normal085,
      pole115,
      sidewalkTotal: normal085 + pole115,
      rcp40Std,
      rcp60Std,
      rcp60Tis3,
      drainageTotal: rcp40Std + rcp60Std + rcp60Tis3,
      mh070,
      mh080,
      wq100,
      manholes: mh070 + mh080 + wq100,
      manholeKeys,
      drainageEdgeKeys,
      sidewalkEdgeKeys,
    };
  }, [mapGrid]);

  const manholeNetwork = useMemo(() => analyzeManholeOutlets(mapGrid || []), [mapGrid]);
  const drainageNetwork = useMemo(() => analyzeDrainageSpans(mapGrid || []), [mapGrid]);
  const editingSpan = useMemo(
    () => (editingSpanId ? drainageNetwork.spans.find(s => s.spanId === editingSpanId) ?? null : null),
    [editingSpanId, drainageNetwork.spans],
  );

  const openSpanDistanceEditor = (spanId: string, currentDistance: number | null, currentFlow: DrainageFlowDir = 'none') => {
    setEditingSpanId(spanId);
    setSpanDistanceInput(currentDistance !== null ? String(currentDistance) : '');
    setSpanFlowInput(currentFlow);
  };

  // 🎁 รายการของแถมสำหรับฝ่ายก่อสร้าง (Read-only)
  const [promotionsMap, setPromotionsMap] = useState<Record<string, any[]>>({});
  const [selectedPromoPlot, setSelectedPromoPlot] = useState<any | null>(null);

  const getPlotPromotions = (plot: any) => {
    if (!plot) return [];
    const pId = String(plot.id);
    const pName = plot.plot_name ? String(plot.plot_name) : '';
    return promotionsMap[pId] || (pName ? promotionsMap[pName] : []) || [];
  };

  useEffect(() => {
    if (isSandbox || !plots || plots.length === 0) return;
    const plotIds = plots.map((p: any) => p.id).filter(Boolean);
    if (plotIds.length === 0) return;

    let isMounted = true;

    const fetchPromotions = async () => {
      try {
        const { data, error } = await supabase
          .from('plot_promotions')
          .select('id, plot_id, category, item_name, quantity, status, delivery_date, remarks')
          .in('plot_id', plotIds);

        if (error) {
          console.error('Failed to fetch plot promotions for map:', error);
          return;
        }

        if (isMounted && data) {
          const promoMap: Record<string, any[]> = {};
          data.forEach((p: any) => {
            if (
              p.category === 'เปลี่ยนเป็นเงินสด' ||
              p.category === 'cash_discount' ||
              p.category === 'ส่วนลดโปรโมชั่น' ||
              p.section === 'discount' ||
              p.claim_mode === 'discount' ||
              p.status === 'forfeited' ||
              (p.item_name && p.item_name.includes('เปลี่ยนเป็นส่วนลดเงินสด'))
            ) {
              return;
            }
            const key = String(p.plot_id);
            if (!promoMap[key]) promoMap[key] = [];
            promoMap[key].push(p);
          });
          setPromotionsMap(promoMap);
        }
      } catch (err) {
        console.error('Error fetching promotions for map:', err);
      }
    };

    fetchPromotions();

    const promoChannel = supabase
      .channel('map-promotions-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'plot_promotions' },
        () => {
          fetchPromotions();
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(promoChannel);
    };
  }, [isSandbox, plots]);

  const plotsById = useMemo(() => indexFirstBy(plots || [], p => p.id), [plots]);
  const normalizedPlotsById = useMemo(() => indexFirstBy(plots || [], p => String(p.id)), [plots]);
  const houseTypesById = useMemo(() => indexFirstBy(houseTypes || [], h => h.id), [houseTypes]);
  const normalizedHouseTypesById = useMemo(() => indexFirstBy(houseTypes || [], h => String(h.id)), [houseTypes]);
  const taskIndex = useMemo(() => buildMapTaskIndex(taskTemplates || []), [taskTemplates]);
  const historyIndex = useMemo(() => buildMapHistoryIndex(allUpdatesRecord || [], taskIndex.grassTaskIds), [allUpdatesRecord, taskIndex]);
  const assignmentIndex = useMemo(() => buildMapAssignmentIndex(assignments || [], taskIndex.grassTaskIds), [assignments, taskIndex]);
  const cellGrid = useMemo(() => gridMap || indexFirstBy(
    (mapGrid || []).filter(c => typeof c.x === 'number' && typeof c.y === 'number' && (c.type === 'plot' || c.type === 'road' || c.type === 'park')),
    c => `${c.x}-${c.y}`,
  ), [mapGrid, gridMap]);

  // 🌳 คำนวณขอบเขตและจุดศูนย์กลางของพื้นที่สวนสาธารณะ สำหรับแสดงป้ายชื่อสวน
  const parkBounds = useMemo(() => {
    const parkCells = (mapGrid || []).filter((c: any) => c.type === 'park' && typeof c.x === 'number' && typeof c.y === 'number');
    if (parkCells.length === 0) return null;
    const xs = parkCells.map((c: any) => c.x);
    const ys = parkCells.map((c: any) => c.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const midX = Math.round((minX + maxX) / 2);
    const midY = Math.round((minY + maxY) / 2);
    return { minX, maxX, minY, maxY, midX, midY, total: parkCells.length };
  }, [mapGrid]);

  // 👷‍♂️ วิศวกรโครงการ (Site Engineer - หมวกขาว) และ 👷‍♀️ QC (หมวกเขียว) ที่เข้าตรวจในแปลงวันนี้
  const roleActivitiesToday = useMemo(() => {
    const today = new Date().toLocaleDateString('en-CA');
    const engineerMap = new Map<string, { user: string; action: string; time: string }>();
    const qcMap = new Map<string, { user: string; action: string; time: string }>();

    (allUpdatesRecord || []).forEach((u: any) => {
      if (!u.created_at || !u.plot_id) return;
      const updDate = new Date(u.created_at).toLocaleDateString('en-CA');
      if (updDate !== today) return;

      const pId = String(u.plot_id);
      const roleLower = (u.role || '').toLowerCase();
      const actionLower = (u.action || '').toLowerCase();

      // Check Site Engineer
      const isEng = roleLower.includes('engineer') || roleLower.includes('วิศวกร') || actionLower.includes('site engineer') || actionLower.includes('วิศวกร');
      if (isEng && !engineerMap.has(pId)) {
        engineerMap.set(pId, {
          user: u.user_name || 'วิศวกรโครงการ',
          action: u.action || 'เข้าตรวจสอบงาน',
          time: new Date(u.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
        });
      }

      // Check QC
      const isQc = roleLower.includes('qc') || roleLower.includes('ควบคุมคุณภาพ') || actionLower.includes('qc');
      if (isQc && !qcMap.has(pId)) {
        qcMap.set(pId, {
          user: u.user_name || 'เจ้าหน้าที่ QC',
          action: u.action || 'เข้าตรวจงาน QC',
          time: new Date(u.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
        });
      }
    });

    // ตรวจสอบจาก defects วันนี้ด้วย (กรณี QC แจ้ง Defect)
    (defects || []).forEach((d: any) => {
      if (!d.created_at || !d.plot_id) return;
      const dDate = new Date(d.created_at).toLocaleDateString('en-CA');
      if (dDate !== today) return;
      const pId = String(d.plot_id);
      if (!qcMap.has(pId)) {
        qcMap.set(pId, {
          user: d.reported_by || 'เจ้าหน้าที่ QC',
          action: 'แจ้งรายการแก้ไข (Defect)',
          time: new Date(d.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
        });
      }
    });

    return { engineerMap, qcMap };
  }, [allUpdatesRecord, defects]);

  // 🚀 Performance Fix: Memoize Plot Statuses
  const plotStatusCache = useMemo(() => {
    const cache: Record<string, any> = {};
    plots?.forEach((p: any) => {
      cache[p.id] = getPlotOverallStatus(p.id);
    });
    return cache;
  }, [plots, getPlotOverallStatus]);

  // 🚀 Performance Fix: Memoize the Task List for the Dropdown
  const uniqueTaskNamesList = useMemo(() => {
    const projectHouseTypes = new Set(plots?.filter((p: any) => p.project_name === selectedProject?.name).map((p: any) => p.house_type_id));
    return Array.from(new Set(
      taskTemplates?.filter((t:any) => projectHouseTypes.has(t.house_type_id))
      .map((t:any) => t.task_name)
    )).sort();
  }, [taskTemplates, plots, selectedProject?.name]);

  // 🌟 เมื่อคลิกที่แปลงบ้าน: ถ้ากำลังค้นหางานอยู่และแปลงนั้นมีงานที่ค้นหา ให้เปิดห้องแชท/ไทม์ไลน์ของงานนั้นโดยตรง
  const handlePlotClick = (plotInfo: any) => {
    if (isEditMapMode) return;
    setSelectedPlot(plotInfo);
    const hasSearched = Boolean(searchTask && searchTask.trim() !== '');
    const plotTaskMatch = hasSearched 
      ? taskTemplates?.find((t: any) => String(t.house_type_id) === String(plotInfo.house_type_id) && (t.task_name === searchTask || t.task_name === searchTask.trim())) 
      : null;

    if (hasSearched && plotTaskMatch && setSelectedTask && setTaskReturnView) {
      setSelectedTask(plotTaskMatch);
      setTaskReturnView('project-detail');
      setView('task-progress');
    } else {
      setView('house-detail');
    }
  };

  return (
    <>
{/* 🗺️ View: Project Detail & Map Builder */}
               {view === 'project-detail' && selectedProject && (
                 <div className="animate-in slide-in-from-right duration-300">
                   <div className="flex justify-between items-end mb-4 sm:mb-6">
                      {/* 🗺️ Header Row */}
                      {isAdmin && (
                        <div className="flex flex-wrap justify-end gap-1.5 sm:gap-3">
                          {handleLegacyProjectUndoTransfer && (
                            <button onClick={handleLegacyProjectUndoTransfer} className="flex items-center gap-1 sm:gap-2 px-2.5 sm:px-5 py-1.5 sm:py-3 rounded-lg sm:rounded-full font-bold text-[10px] sm:text-sm bg-white text-rose-500 border border-rose-200 hover:bg-rose-50 transition-colors shadow-sm sm:shadow-md" title="ยกเลิกสถานะโอนแล้วทุกแปลง"><X size={14} className="sm:w-4 sm:h-4"/> ยกเลิกสถานะโอนทั้งโครงการ</button>
                          )}
                          {handleLegacyProjectComplete && (
                            <button onClick={handleLegacyProjectComplete} className="flex items-center gap-1 sm:gap-2 px-2.5 sm:px-5 py-1.5 sm:py-3 rounded-lg sm:rounded-full font-bold text-[10px] sm:text-sm bg-white text-emerald-600 border border-emerald-200 hover:bg-emerald-50 transition-colors shadow-sm sm:shadow-md"><Check size={14} className="sm:w-4 sm:h-4"/> สร้างเสร็จทั้งโครงการ</button>
                          )}
                          <button onClick={() => setView('admin-plot')} className="flex items-center gap-1 sm:gap-2 px-2.5 sm:px-5 py-1.5 sm:py-3 rounded-lg sm:rounded-full font-bold text-[10px] sm:text-sm bg-white text-blue-600 border border-blue-200 hover:bg-blue-50 transition-colors shadow-sm sm:shadow-md"><PlusCircle size={14} className="sm:w-4 sm:h-4"/> เพิ่มแปลง</button>
                          <button onClick={() => startTransition(() => setIsEditMapMode(!isEditMapMode))} className={`flex items-center gap-1 sm:gap-2 px-2.5 sm:px-5 py-1.5 sm:py-3 rounded-lg sm:rounded-full font-bold text-[10px] sm:text-sm transition-colors shadow-sm sm:shadow-md ${isEditMapMode ? 'bg-orange-500 text-white' : 'bg-slate-800 text-white hover:bg-slate-700'}`}>
                            {isPending ? <Loader2 size={14} className="sm:w-4 sm:h-4 animate-spin"/> : <Grid size={14} className="sm:w-4 sm:h-4"/>} {isEditMapMode ? 'ปิดจัดผัง' : 'จัดผัง'}
                          </button>
                        </div>
                      )}
                   </div>

                   <div className="mb-6 sm:mb-8 p-4 sm:p-8 bg-white rounded-2xl sm:rounded-[2.5rem] shadow-xl border border-black/5 overflow-hidden relative">
                     <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 sm:mb-6 gap-3 sm:gap-4">
                        <div>
                          <h2 className="text-xl sm:text-4xl font-bold text-[#1d1d1f] italic uppercase tracking-tighter">{selectedProject.name} MAP</h2>
                          <p className="text-[#86868b] text-[10px] sm:text-sm font-bold uppercase tracking-widest flex items-center gap-1.5 sm:gap-2 mt-0.5 sm:mt-1"><MapIcon size={12} className="sm:w-4 sm:h-4"/> จำลองผังโครงการ ({gridCols}x{gridRows} Grid)</p>
                          {/* 🎨 แถบสรุปสถานะสี & กิจกรรมในแปลง */}
                          <div className="flex items-center gap-1 sm:gap-1.5 mt-2 flex-wrap">
                            {/* สีสถานะแปลง */}
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded-md shadow-2xs" title="โอนกรรมสิทธิ์เรียบร้อยแล้ว">
                              <span className="w-2 h-2 rounded-full bg-amber-500"></span> 🔑 โอนแล้ว
                            </span>
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] font-bold text-emerald-900 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded-md shadow-2xs" title="งานก่อสร้างเสร็จ 100% ครบถ้วน">
                              <span className="w-2 h-2 rounded-full bg-emerald-500"></span> เสร็จ 100%
                            </span>
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] font-bold text-cyan-900 bg-cyan-50 border border-cyan-300 px-2 py-0.5 rounded-md shadow-2xs" title="งานหลักในแผนเสร็จ 100% ผ่าน QC พร้อมขาย">
                              <span className="w-2 h-2 rounded-full bg-cyan-500"></span> พร้อมขาย
                            </span>
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] font-bold text-blue-900 bg-blue-50 border border-blue-300 px-2 py-0.5 rounded-md shadow-2xs" title="งานกำลังก่อสร้างดำเนินไปตามแผน">
                              <span className="w-2 h-2 rounded-full bg-blue-500"></span> ตามแผน
                            </span>
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] font-bold text-rose-900 bg-rose-50 border border-rose-300 px-2 py-0.5 rounded-md shadow-2xs" title="งานก่อสร้างล่าช้ากว่าแผน">
                              <span className="w-2 h-2 rounded-full bg-rose-500"></span> ล่าช้า
                            </span>
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] font-bold text-teal-900 bg-teal-50 border border-teal-300 px-2 py-0.5 rounded-md shadow-2xs" title="บ้านเช่า / มีผู้เช่าพักอาศัยอยู่ (Active Lease)">
                              <span className="w-2 h-2 rounded-full bg-teal-500"></span> 🏷️ บ้านเช่า
                            </span>
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded-md shadow-2xs" title="บ้านที่มีรายการของแถม/โปรโมชั่นที่ต้องติดตั้ง (Read-only)">
                              <span className="w-2 h-2 rounded-full bg-amber-500"></span> 🎁 ของแถม
                            </span>

                            <div className="h-3.5 w-px bg-slate-300 mx-0.5 hidden sm:block"></div>

                            {/* สัญลักษณ์กิจกรรมวันนี้ */}
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md shadow-2xs">
                              <span className="w-2 h-2 rounded-full bg-yellow-400"></span> ⛏️ ช่างเข้างาน
                            </span>
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md shadow-2xs">
                              <span className="w-2 h-2 rounded-full bg-sky-800"></span> ⛑️ วิศวกรตรวจ
                            </span>
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md shadow-2xs">
                              <span className="w-2 h-2 rounded-full bg-emerald-600"></span> ⛑️ QC ตรวจ
                            </span>

                            {(onSidewalkEdge || utilityOverlayIndex.sidewalkTotal > 0) && (
                              <>
                                <div className="h-3.5 w-px bg-slate-300 mx-0.5 hidden sm:block"></div>
                                <span className="inline-flex items-center gap-1.5 text-[9px] sm:text-[11px] font-bold text-stone-800 bg-stone-100 border border-stone-300 px-2 py-0.5 rounded-md shadow-2xs" title="ทางเท้าปกติ กว้าง 0.85 เมตร">
                                  <span className="inline-block w-3.5 h-1.5 rounded-xs bg-stone-400 border border-stone-600"></span>
                                  ทางเท้า 0.85 ม.{utilityOverlayIndex.normal085 > 0 ? ` (${utilityOverlayIndex.normal085})` : ''}
                                </span>
                                <span className="inline-flex items-center gap-1.5 text-[9px] sm:text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-400 px-2 py-0.5 rounded-md shadow-2xs" title="ทางเท้าฝั่งเสาไฟฟ้า กว้าง 1.15 เมตร">
                                  <span className="inline-block w-3.5 h-2.5 rounded-xs bg-amber-300 border border-amber-600"></span>
                                  ทางเท้า 1.15 ม. ฝั่งเสาไฟ{utilityOverlayIndex.pole115 > 0 ? ` (${utilityOverlayIndex.pole115})` : ''}
                                </span>
                              </>
                            )}
                            {(isUtilityMode || isEditMapMode) && (onDrainageEdge || onManholeNode || utilityOverlayIndex.drainageTotal > 0 || utilityOverlayIndex.manholes > 0) && (
                              <>
                                <span className="inline-flex items-center gap-1.5 text-[9px] sm:text-[11px] font-bold text-teal-900 bg-teal-50 border border-teal-300 px-2 py-0.5 rounded-md shadow-2xs" title={DRAINAGE_PIPE_META['rcp-40-std'].label}>
                                  <span className="inline-block w-3.5 h-1 rounded-xs bg-teal-600"></span>
                                  Ø0.40 ธรรมดา{utilityOverlayIndex.rcp40Std > 0 ? ` (${utilityOverlayIndex.rcp40Std})` : ''}
                                </span>
                                <span className="inline-flex items-center gap-1.5 text-[9px] sm:text-[11px] font-bold text-sky-900 bg-sky-50 border border-sky-300 px-2 py-0.5 rounded-md shadow-2xs" title={DRAINAGE_PIPE_META['rcp-60-std'].label}>
                                  <span className="inline-block w-3.5 h-1.5 rounded-xs bg-sky-600"></span>
                                  Ø0.60 ธรรมดา{utilityOverlayIndex.rcp60Std > 0 ? ` (${utilityOverlayIndex.rcp60Std})` : ''}
                                </span>
                                <span className="inline-flex items-center gap-1.5 text-[9px] sm:text-[11px] font-bold text-indigo-900 bg-indigo-50 border border-indigo-300 px-2 py-0.5 rounded-md shadow-2xs" title={DRAINAGE_PIPE_META['rcp-60-tis3'].label}>
                                  <span className="inline-block w-3.5 h-2 rounded-xs bg-indigo-700 border border-indigo-200"></span>
                                  Ø0.60 มอก.ชั้น 3{utilityOverlayIndex.rcp60Tis3 > 0 ? ` (${utilityOverlayIndex.rcp60Tis3})` : ''}
                                </span>
                                <span className="inline-flex items-center gap-1.5 text-[9px] sm:text-[11px] font-bold text-teal-950 bg-teal-50 border border-teal-400 px-2 py-0.5 rounded-md shadow-2xs" title={MANHOLE_SPEC_META['mh-070'].label}>
                                  <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-teal-800 border border-white ring-1 ring-teal-950/60"></span>
                                  บ่อพัก 0.70 ม.{utilityOverlayIndex.mh070 > 0 ? ` (${utilityOverlayIndex.mh070})` : ''}
                                </span>
                                <span className="inline-flex items-center gap-1.5 text-[9px] sm:text-[11px] font-bold text-cyan-950 bg-cyan-50 border border-cyan-400 px-2 py-0.5 rounded-md shadow-2xs" title={MANHOLE_SPEC_META['mh-080'].label}>
                                  <span className="inline-block w-3 h-3 rounded-[2px] bg-cyan-800 border border-white ring-1 ring-cyan-950/60"></span>
                                  บ่อพัก 0.80 ม.{utilityOverlayIndex.mh080 > 0 ? ` (${utilityOverlayIndex.mh080})` : ''}
                                </span>
                                <span className="inline-flex items-center gap-1.5 text-[9px] sm:text-[11px] font-bold text-emerald-950 bg-emerald-50 border border-emerald-400 px-2 py-0.5 rounded-md shadow-2xs" title={MANHOLE_SPEC_META['wq-100'].label}>
                                  <span className="inline-block w-3 h-3 rounded-full bg-emerald-700 border border-white ring-1 ring-emerald-950/60"></span>
                                  บ่อตรวจน้ำ 1.00 ม.{utilityOverlayIndex.wq100 > 0 ? ` (${utilityOverlayIndex.wq100})` : ''}
                                </span>
                              </>
                            )}

                            {/* ปุ่มเปิด/ปิดคำอธิบายสีทั้งหมด */}
                            <button
                              onClick={() => setShowColorLegend(!showColorLegend)}
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[9px] sm:text-[11px] font-black transition-all border shadow-2xs ml-auto sm:ml-1 cursor-pointer ${
                                showColorLegend 
                                  ? 'bg-indigo-600 text-white border-indigo-700 shadow-sm' 
                                  : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50'
                              }`}
                              title="คลิกเพื่อดูคำอธิบายสีและสัญลักษณ์ทั้งหมดแบบละเอียด"
                            >
                              <Palette size={12} className={showColorLegend ? 'text-white' : 'text-indigo-600'} />
                              <span>{showColorLegend ? 'ซ่อนคำอธิบาย' : '🎨 คำอธิบายสี & สัญลักษณ์ทั้งหมด'}</span>
                            </button>
                          </div>
                        </div>
                        
                        <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
                          {/* 📊 ปุ่มสรุปความคืบหน้ารายสัปดาห์ (Weekly Progress Report & Export) */}
                          <button 
                            onClick={() => setIsWeeklyReportOpen(true)} 
                            className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-md transition-all flex items-center gap-1.5 shrink-0"
                            title="สรุปความคืบหน้ารายสัปดาห์ และส่งออกรายงาน (Excel/PDF)"
                          >
                            <FileSpreadsheet size={16} /> 
                            <span className="hidden sm:inline">สรุปรายสัปดาห์ / Export</span>
                            <span className="inline sm:hidden">สรุปสัปดาห์</span>
                          </button>

                          {/* 🌟 ปุ่มเปิด Presentation Mode */}
                          {['Project Planner', 'Project Engineer', 'Admin', 'Owner'].includes(currentUserRole) && (
                              <button onClick={() => { setIsPresentationOpen(true); setCurrentSlideIndex(0); }} className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-md transition-all flex items-center gap-1.5 shrink-0">
                                <Monitor size={16} /> <span className="hidden sm:inline">Presentation Mode</span><span className="inline sm:hidden">โหมดนำเสนอ</span>
                              </button>
                          )}
                          
                          {/* 🌟 UX: ช่องค้นหาชื่องาน (Task Radar) 🌟 */}
                          <TaskSearchRadar uniqueTaskNamesList={uniqueTaskNamesList} searchTask={searchTask} setSearchTask={setSearchTask} />

                          <div className="flex bg-[#f5f5f7] rounded-lg border border-black/5 shadow-sm p-1">
                             
                           {/* 🌟 โหมดสาธารณูปโภค (Utility Mode) */}
                           <button 
                             onClick={() => startTransition(() => setIsUtilityMode(!isUtilityMode))} 
                             className={`px-3 py-2 sm:px-4 sm:py-2.5 rounded-lg sm:rounded-xl font-bold text-xs sm:text-sm shadow-sm transition-all flex items-center gap-1.5 ${isUtilityMode ? 'bg-cyan-600 text-white hover:bg-cyan-700' : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'}`}
                           >
                             {isPending ? <Loader2 size={16} className="animate-spin" /> : (isUtilityMode ? '🛣️ โหมดสาธารณูปโภค' : '🏡 โหมดบ้าน')}
                           </button>

                             <button onClick={handleZoomOut} className="p-1.5 sm:p-2.5 text-[#86868b] hover:text-blue-600 hover:bg-white rounded-md sm:rounded-lg transition-colors"><ZoomOut size={16} className="sm:w-5 sm:h-5"/></button>
                             <button onClick={handleZoomReset} className="px-2 sm:px-4 text-[10px] sm:text-sm font-bold text-[#86868b] hover:text-blue-600 hover:bg-white rounded-md sm:rounded-lg transition-colors">{Math.round(mapZoom * 100)}%</button>
                             <button onClick={handleZoomIn} className="p-1.5 sm:p-2.5 text-[#86868b] hover:text-blue-600 hover:bg-white rounded-md sm:rounded-lg transition-colors"><ZoomIn size={16} className="sm:w-5 sm:h-5"/></button>
                          </div>
                          {isEditMapMode && (
                            <button onClick={handleSaveMap} disabled={isSubmitting} className="bg-blue-600 text-white px-4 sm:px-8 py-2 sm:py-3.5 rounded-lg sm:rounded-xl font-bold shadow-lg hover:bg-blue-700 flex items-center justify-center gap-1.5 sm:gap-2 flex-1 sm:flex-none text-xs sm:text-base">
                              {isSubmitting ? <Loader2 className="animate-spin" size={16}/> : 'บันทึก'}
                            </button>
                          )}
                        </div>
                     </div>

                     {/* 🌟 Color & Status Legend Card (คำอธิบายสีและสัญลักษณ์แบบละเอียด) 🌟 */}
                     {showColorLegend && (
                       <div className="mb-4 sm:mb-6 p-4 sm:p-5 bg-gradient-to-br from-slate-50 via-white to-indigo-50/30 border-2 border-indigo-100 rounded-2xl shadow-md animate-in fade-in slide-in-from-top-2">
                         <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-3.5">
                           <div className="flex items-center gap-2">
                             <div className="p-1.5 rounded-lg bg-indigo-600 text-white shadow-xs">
                               <Palette size={16} />
                             </div>
                             <div>
                               <h3 className="text-xs sm:text-sm font-black text-slate-800">คู่มือคำอธิบายสีแปลง และ สัญลักษณ์ผังโครงการ</h3>
                               <p className="text-[10px] sm:text-xs text-slate-500 font-medium">มาตรฐานการแสดงผลสถานะงานก่อสร้าง และ สถานะการส่งมอบโอนกรรมสิทธิ์</p>
                             </div>
                           </div>
                           <button 
                             onClick={() => setShowColorLegend(false)}
                             className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                             title="ปิดคำอธิบาย"
                           >
                             <X size={16} />
                           </button>
                         </div>

                         {/* หมวดหมู่ 1: ความหมายสีของแปลง */}
                         <div className="mb-4">
                           <div className="text-[11px] sm:text-xs font-black text-slate-700 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                             <span>🎨 ความหมายสีของแปลงบ้าน (Plot Status Colors):</span>
                           </div>
                           <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                             
                             {/* สีทอง */}
                             <div className="p-2.5 rounded-xl bg-amber-50/90 border-2 border-amber-500 shadow-xs flex items-start gap-2.5">
                               <div className="w-5 h-5 rounded-lg bg-amber-400 border border-amber-600 flex items-center justify-center text-xs shrink-0 mt-0.5">
                                 🔑
                               </div>
                               <div className="min-w-0">
                                 <div className="flex items-center gap-1 font-black text-amber-950 text-xs">
                                   <span>สีทอง (Gold)</span>
                                   <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-amber-200/80 text-amber-900">ขั้นสูงสุด</span>
                                 </div>
                                 <p className="text-[10px] sm:text-[11px] text-amber-900 font-bold mt-0.5">โอนกรรมสิทธิ์แล้ว</p>
                                 <p className="text-[9px] text-amber-700 mt-0.5 leading-snug">บ้านส่งมอบและบันทึกโอนในระบบเรียบร้อย (`is_completed: true` หรือ `transferred`)</p>
                                </div>
                             </div>

                             {/* สีเขียว */}
                             <div className="p-2.5 rounded-xl bg-emerald-50/90 border-2 border-emerald-500 shadow-xs flex items-start gap-2.5">
                               <div className="w-5 h-5 rounded-lg bg-emerald-400 border border-emerald-600 flex items-center justify-center text-xs shrink-0 mt-0.5 text-white font-black">
                                 ✓
                               </div>
                               <div className="min-w-0">
                                 <div className="flex items-center gap-1 font-black text-emerald-950 text-xs">
                                   <span>สีเขียว 100% (Green)</span>
                                 </div>
                                 <p className="text-[10px] sm:text-[11px] text-emerald-900 font-bold mt-0.5">สร้างเสร็จสมบูรณ์</p>
                                 <p className="text-[9px] text-emerald-700 mt-0.5 leading-snug">งานก่อสร้างและงานตรวจผ่านครบ 100% (พร้อมให้ลูกค้าตรวจรับ หรือ สต็อกสร้างเสร็จสมบูรณ์)</p>
                               </div>
                             </div>

                             {/* สีฟ้าอมเขียว Cyan */}
                             <div className="p-2.5 rounded-xl bg-cyan-50/90 border-2 border-cyan-500 shadow-xs flex items-start gap-2.5">
                               <div className="w-5 h-5 rounded-lg bg-cyan-400 border border-cyan-600 flex items-center justify-center text-xs shrink-0 mt-0.5">
                                 🏷️
                               </div>
                               <div className="min-w-0">
                                 <div className="flex items-center gap-1 font-black text-cyan-950 text-xs">
                                   <span>สีฟ้าอมเขียว (Cyan)</span>
                                 </div>
                                 <p className="text-[10px] sm:text-[11px] text-cyan-900 font-bold mt-0.5">บ้านพร้อมขาย / รอโอน</p>
                                 <p className="text-[9px] text-cyan-700 mt-0.5 leading-snug">งานหลักในแผนก่อสร้างเสร็จผ่าน QC 100% และเปิดขาย (`ready_for_sale`)</p>
                               </div>
                             </div>

                             {/* สีน้ำเงิน */}
                             <div className="p-2.5 rounded-xl bg-blue-50/90 border-2 border-blue-500 shadow-xs flex items-start gap-2.5">
                               <div className="w-5 h-5 rounded-lg bg-blue-400 border border-blue-600 flex items-center justify-center text-xs shrink-0 mt-0.5 text-white font-black">
                                 ▶
                               </div>
                               <div className="min-w-0">
                                 <div className="flex items-center gap-1 font-black text-blue-950 text-xs">
                                   <span>สีน้ำเงิน (Blue)</span>
                                 </div>
                                 <p className="text-[10px] sm:text-[11px] text-blue-900 font-bold mt-0.5">กำลังทำตามแผน (On Track)</p>
                                 <p className="text-[9px] text-blue-700 mt-0.5 leading-snug">ความคืบหน้างานจริงดำเนินไปตรงตามแผนงาน (ผลต่างเปอร์เซ็นต์เป็น 0% หรือปกติ)</p>
                               </div>
                             </div>

                             {/* สีคราม Indigo */}
                             <div className="p-2.5 rounded-xl bg-indigo-50/90 border-2 border-indigo-500 shadow-xs flex items-start gap-2.5">
                               <div className="w-5 h-5 rounded-lg bg-indigo-400 border border-indigo-600 flex items-center justify-center text-xs shrink-0 mt-0.5 text-white font-black">
                                 ▲
                               </div>
                               <div className="min-w-0">
                                 <div className="flex items-center gap-1 font-black text-indigo-950 text-xs">
                                   <span>สีคราม (Indigo)</span>
                                 </div>
                                 <p className="text-[10px] sm:text-[11px] text-indigo-900 font-bold mt-0.5">เร็วกว่าแผน (Ahead)</p>
                                 <p className="text-[9px] text-indigo-700 mt-0.5 leading-snug">งานก่อสร้างจริงเสร็จนำหน้าแผนงาน (แสดงเปอร์เซ็นต์ความต่างเป็นบวก เช่น +5%)</p>
                               </div>
                             </div>

                             {/* สีแดง Rose */}
                             <div className="p-2.5 rounded-xl bg-rose-50/90 border-2 border-rose-500 shadow-xs flex items-start gap-2.5">
                               <div className="w-5 h-5 rounded-lg bg-rose-400 border border-rose-600 flex items-center justify-center text-xs shrink-0 mt-0.5 text-white font-black">
                                 ▼
                               </div>
                               <div className="min-w-0">
                                 <div className="flex items-center gap-1 font-black text-rose-950 text-xs">
                                   <span>สีแดง (Rose/Red)</span>
                                 </div>
                                 <p className="text-[10px] sm:text-[11px] text-rose-900 font-bold mt-0.5">ล่าช้ากว่าแผน (Delayed)</p>
                                 <p className="text-[9px] text-rose-700 mt-0.5 leading-snug">งานก่อสร้างช้ากว่าแผน (แสดงผลต่างเปอร์เซ็นต์เป็นลบ เช่น -10%)</p>
                               </div>
                             </div>

                             {/* สีเทา Slate */}
                             <div className="p-2.5 rounded-xl bg-slate-50/90 border-2 border-slate-300 shadow-xs flex items-start gap-2.5">
                               <div className="w-5 h-5 rounded-lg bg-slate-300 border border-slate-400 flex items-center justify-center text-xs shrink-0 mt-0.5 text-slate-600 font-black">
                                 -
                               </div>
                               <div className="min-w-0">
                                 <div className="flex items-center gap-1 font-black text-slate-900 text-xs">
                                   <span>สีเทา (Slate)</span>
                                 </div>
                                 <p className="text-[10px] sm:text-[11px] text-slate-700 font-bold mt-0.5">รอดำเนินการ (Pending)</p>
                                 <p className="text-[9px] text-slate-500 mt-0.5 leading-snug">ยังไม่เริ่มดำเนินงาน (ความคืบหน้า 0%)</p>
                               </div>
                             </div>

                           </div>
                         </div>

                         {/* หมวดหมู่ 2: ความหมายของสัญลักษณ์ & ไอคอน */}
                         <div className="pt-3 border-t border-slate-200">
                           <div className="text-[11px] sm:text-xs font-black text-slate-700 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                             <span>💡 สัญลักษณ์และไอคอนบนแปลงบ้าน (Symbols & Badges):</span>
                           </div>
                           <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] sm:text-xs">
                             <div className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 shadow-2xs">
                               <span className="text-base">🔑</span>
                               <div>
                                 <span className="font-black text-slate-800">กุญแจทอง</span>
                                 <p className="text-[9px] text-slate-500">โอนกรรมสิทธิ์ให้ลูกค้าแล้ว</p>
                               </div>
                             </div>

                             <div className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 shadow-2xs">
                               <span className="text-base">👤</span>
                               <div>
                                 <span className="font-black text-slate-800">คน (Customer)</span>
                                 <p className="text-[9px] text-slate-500">มีลูกค้าจอง / ทำสัญญาแล้ว</p>
                               </div>
                             </div>

                             <div className="flex items-center gap-2 p-2 rounded-lg bg-teal-50/80 border border-teal-300 shadow-2xs">
                               <span className="bg-teal-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded shadow-2xs">🏷️ เช่า</span>
                               <div>
                                 <span className="font-black text-teal-950">บ้านเช่า (Active Lease)</span>
                                 <p className="text-[9px] text-teal-700">มีผู้เช่าพักอาศัยอยู่</p>
                               </div>

                             <div className="flex items-center gap-2 p-2 rounded-lg bg-amber-50/80 border border-amber-300 shadow-2xs">
                               <span className="bg-amber-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded shadow-2xs">🎁 ของแถม</span>
                               <div>
                                 <span className="font-black text-amber-950">รายการของแถม (Promotions)</span>
                                 <p className="text-[9px] text-amber-700">ฝ่ายขายบันทึกไว้ / ช่างดูเพื่อเตรียมติดตั้ง</p>
                               </div>
                             </div>
                             </div>

                             <div className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 shadow-2xs">
                               <div className="w-5 h-5 rounded-full bg-yellow-400 flex items-center justify-center text-slate-900 text-[10px] font-black shrink-0">
                                 ⛏️
                               </div>
                               <div>
                                 <span className="font-black text-slate-800">ค้อนเหลือง (บนแปลง)</span>
                                 <p className="text-[9px] text-slate-500">มีอัปเดตงานก่อสร้างวันนี้</p>
                               </div>
                             </div>

                             <div className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 shadow-2xs">
                               <div className="w-5 h-5 rounded-full bg-purple-600 flex items-center justify-center text-white text-[10px] font-black shrink-0">
                                 ⛏️
                               </div>
                               <div>
                                 <span className="font-black text-slate-800">ค้อนม่วง (ล่างแปลง)</span>
                                 <p className="text-[9px] text-slate-500">มีงานตรวจรับมอบบ้านวันนี้</p>
                               </div>
                             </div>

                             <div className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 shadow-2xs">
                               <div className="w-5 h-5 rounded-full bg-sky-800 flex items-center justify-center text-white text-[10px] font-black shrink-0">
                                 ⛑️
                               </div>
                               <div>
                                 <span className="font-black text-slate-800">หมวกขาว (วิศวกร)</span>
                                 <p className="text-[9px] text-slate-500">วิศวกรโครงการเข้าตรวจวันนี้</p>
                               </div>
                             </div>

                             <div className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 shadow-2xs">
                               <div className="w-5 h-5 rounded-full bg-emerald-600 flex items-center justify-center text-white text-[10px] font-black shrink-0">
                                 ⛑️
                               </div>
                               <div>
                                 <span className="font-black text-slate-800">หมวกเขียว (QC)</span>
                                 <p className="text-[9px] text-slate-500">เจ้าหน้าที่ QC เข้าตรวจวันนี้</p>
                               </div>
                             </div>

                             <div className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 shadow-2xs">
                               <span className="text-base animate-pulse">🚨</span>
                               <div>
                                 <span className="font-black text-rose-700">สัญญาณเตือนภัย</span>
                                 <p className="text-[9px] text-slate-500">เร่งด่วน! ล่าช้า + มีลูกค้า</p>
                               </div>
                             </div>

                             <div className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 shadow-2xs">
                               <span className="text-base">🌿</span>
                               <div>
                                 <span className="font-black text-emerald-800">ลายหญ้า</span>
                                 <p className="text-[9px] text-slate-500">งานปูหญ้าเสร็จ 100%</p>
                               </div>
                             </div>
                           </div>
                         </div>
                       </div>
                     )}

                     {/* Mobile Search Bar */}
                     <TaskSearchRadar uniqueTaskNamesList={uniqueTaskNamesList} searchTask={searchTask} setSearchTask={setSearchTask} isMobile={true} />

                     {isEditMapMode && (
                       <div className="flex flex-col xl:flex-row gap-3 sm:gap-4 mb-4 sm:mb-6 p-3 sm:p-5 bg-[#f5f5f7] rounded-xl sm:rounded-2xl border border-black/5 shadow-inner">
                         <div className="flex flex-wrap gap-1.5 sm:gap-3">
                            <button onClick={() => setMapTool('plot')} className={`px-2 sm:px-4 py-1.5 sm:py-3 rounded-lg sm:rounded-xl font-bold text-[10px] sm:text-sm border-2 flex items-center gap-1.5 sm:gap-2 ${mapTool === 'plot' ? 'bg-emerald-500 text-white border-emerald-500 shadow-sm' : 'bg-white text-emerald-600 border-emerald-200'}`}><Paintbrush size={12} className="sm:w-4 sm:h-4"/> ระบายบ้าน</button>
                            {mapTool === 'plot' && (
                              <select value={mapSelectedPlot} onChange={e => setMapSelectedPlot(e.target.value)} className="bg-white border border-black/10 rounded-lg sm:rounded-xl px-2 sm:px-3 py-1.5 sm:py-3 text-[10px] sm:text-sm font-bold outline-none text-emerald-800 shadow-sm"><option value="">-- รหัสแปลง --</option>{plots.filter((p: any) => p.project_name === selectedProject.name).map((p: any) => <option key={p.id} value={p.id}>{p.plot_name || p.id}</option>)}</select>
                            )}
                            <div className="w-px h-8 sm:h-12 bg-slate-300 mx-1 sm:mx-2 self-center hidden sm:block"></div>
                            <button onClick={() => setMapTool('road')} className={`px-2 sm:px-4 py-1.5 sm:py-3 rounded-lg sm:rounded-xl font-bold text-[10px] sm:text-sm border-2 flex items-center gap-1.5 sm:gap-2 ${mapTool === 'road' ? 'bg-slate-700 text-white border-slate-700 shadow-sm' : 'bg-white text-[#86868b] border-black/5'}`}>สร้างถนน</button>
                            {onSidewalkEdge && setSidewalkWidth && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setMapTool('sidewalk')}
                                  className={`px-2 sm:px-4 py-1.5 sm:py-3 rounded-lg sm:rounded-xl font-bold text-[10px] sm:text-sm border-2 flex items-center gap-1.5 sm:gap-2 ${mapTool === 'sidewalk' ? 'bg-amber-600 text-white border-amber-600 shadow-sm' : 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50'}`}
                                >
                                  ทางเท้า
                                </button>
                                {mapTool === 'sidewalk' && (
                                  <div className="flex items-center gap-1 rounded-lg sm:rounded-xl border border-amber-300 bg-amber-50/90 p-1 shadow-2xs" role="group" aria-label="เลือกขนาดทางเท้า">
                                    <button
                                      type="button"
                                      aria-pressed={sidewalkWidth === 0.85}
                                      onClick={() => setSidewalkWidth(0.85)}
                                      className={`px-2.5 py-1.5 rounded-md sm:rounded-lg text-[10px] sm:text-xs font-bold transition-all ${sidewalkWidth === 0.85 ? 'bg-stone-700 text-white shadow-xs' : 'bg-white text-stone-700 hover:bg-stone-100'}`}
                                    >
                                      0.85 ม. (ปกติ)
                                    </button>
                                    <button
                                      type="button"
                                      aria-pressed={sidewalkWidth === 1.15}
                                      onClick={() => setSidewalkWidth(1.15)}
                                      className={`px-2.5 py-1.5 rounded-md sm:rounded-lg text-[10px] sm:text-xs font-bold flex items-center gap-1 transition-all ${sidewalkWidth === 1.15 ? 'bg-amber-600 text-white shadow-xs' : 'bg-white text-amber-900 hover:bg-amber-100'}`}
                                    >
                                      <Zap size={12} /> 1.15 ม. (ฝั่งเสาไฟ)
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                            {onDrainageEdge && setDrainagePipeSpec && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setMapTool('drainage')}
                                  className={`px-2 sm:px-4 py-1.5 sm:py-3 rounded-lg sm:rounded-xl font-bold text-[10px] sm:text-sm border-2 flex items-center gap-1.5 sm:gap-2 ${mapTool === 'drainage' ? 'bg-teal-700 text-white border-teal-700 shadow-sm' : 'bg-white text-teal-800 border-teal-200 hover:bg-teal-50'}`}
                                >
                                  ท่อ คสล.
                                </button>
                                {mapTool === 'drainage' && (
                                  <div className="flex flex-wrap items-center gap-1 rounded-lg sm:rounded-xl border border-teal-300 bg-teal-50/90 p-1 shadow-2xs" role="group" aria-label="เลือกขนาดท่อ คสล.">
                                    {(['rcp-40-std', 'rcp-60-std', 'rcp-60-tis3'] as const).map(spec => {
                                      const meta = DRAINAGE_PIPE_META[spec];
                                      const active = drainagePipeSpec === spec;
                                      const activeStyle =
                                        spec === 'rcp-60-tis3'
                                          ? 'bg-indigo-700 text-white shadow-xs'
                                          : spec === 'rcp-60-std'
                                            ? 'bg-sky-700 text-white shadow-xs'
                                            : 'bg-teal-700 text-white shadow-xs';
                                      return (
                                        <button
                                          key={spec}
                                          type="button"
                                          title={meta.label}
                                          aria-pressed={active}
                                          onClick={() => setDrainagePipeSpec(spec)}
                                          className={`px-2.5 py-1.5 rounded-md sm:rounded-lg text-[10px] sm:text-xs font-bold transition-all ${active ? activeStyle : 'bg-white text-slate-700 hover:bg-slate-100'}`}
                                        >
                                          {meta.shortLabel}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </>
                            )}
                            {onManholeNode && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setMapTool('manhole')}
                                  className={`px-2 sm:px-4 py-1.5 sm:py-3 rounded-lg sm:rounded-xl font-bold text-[10px] sm:text-sm border-2 flex items-center gap-1.5 sm:gap-2 ${mapTool === 'manhole' ? 'bg-teal-900 text-white border-teal-900 shadow-sm' : 'bg-white text-teal-900 border-slate-300 hover:bg-slate-50'}`}
                                >
                                  บ่อพัก
                                </button>
                                {mapTool === 'manhole' && setManholeSpec && (
                                  <div className="flex flex-wrap items-center gap-1 rounded-lg sm:rounded-xl border border-emerald-300 bg-emerald-50/90 p-1 shadow-2xs" role="group" aria-label="เลือกชนิดและขนาดบ่อพัก">
                                    {(['mh-070', 'mh-080', 'wq-100'] as const).map(spec => {
                                      const meta = MANHOLE_SPEC_META[spec];
                                      const active = manholeSpec === spec;
                                      return (
                                        <button
                                          key={spec}
                                          type="button"
                                          title={meta.label}
                                          aria-pressed={active}
                                          onClick={() => setManholeSpec(spec)}
                                          className={`px-2.5 py-1.5 rounded-md sm:rounded-lg text-[10px] sm:text-xs font-bold transition-all ${active ? meta.activeButtonClassName : 'bg-white text-slate-700 hover:bg-slate-100'}`}
                                        >
                                          {meta.shortLabel}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </>
                            )}
                            <button onClick={() => setMapTool('park')} className={`px-2 sm:px-4 py-1.5 sm:py-3 rounded-lg sm:rounded-xl font-bold text-[10px] sm:text-sm border-2 flex items-center gap-1.5 sm:gap-2 ${mapTool === 'park' ? 'bg-emerald-500 text-white border-emerald-500 shadow-sm' : 'bg-white text-[#86868b] border-black/5'}`}><TreePine size={12} className="sm:w-4 sm:h-4"/> สร้างสวน</button>
                            <button onClick={() => setMapTool('fence')} className={`px-2 sm:px-4 py-1.5 sm:py-3 rounded-lg sm:rounded-xl font-bold text-[10px] sm:text-sm border-2 flex items-center gap-1.5 sm:gap-2 ${mapTool === 'fence' ? 'bg-orange-500 text-white border-orange-500 shadow-sm' : 'bg-white text-[#86868b] border-black/5'}`}>สร้างเส้นรั้ว</button>
                            <div className="w-px h-8 sm:h-12 bg-slate-300 mx-1 sm:mx-2 self-center hidden sm:block"></div>
                            <button onClick={() => setMapTool('eraser')} className={`px-2 sm:px-4 py-1.5 sm:py-3 rounded-lg sm:rounded-xl font-bold text-[10px] sm:text-sm border-2 flex items-center gap-1.5 sm:gap-2 ml-auto ${mapTool === 'eraser' ? 'bg-rose-500 text-white border-rose-500 shadow-sm' : 'bg-white text-[#86868b] border-black/5'}`}><Eraser size={12} className="sm:w-4 sm:h-4"/> ลบ</button>
                         </div>
                         <div className="flex items-center gap-2 sm:gap-3 bg-white px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl shadow-sm border border-black/5 xl:ml-auto w-fit">
                            <span className="text-[9px] sm:text-xs font-bold text-[#86868b] uppercase">ขนาด Grid</span>
                            <input type="number" value={gridCols} onChange={e=>setGridCols(Number(e.target.value))} className="w-10 sm:w-16 text-center text-[10px] sm:text-sm font-bold border border-black/5 rounded outline-none focus:border-blue-500 bg-[#f5f5f7] p-1 sm:p-1.5"/>
                            <span className="text-[10px] sm:text-sm text-slate-400">x</span>
                            <input type="number" value={gridRows} onChange={e=>setGridRows(Number(e.target.value))} className="w-10 sm:w-16 text-center text-[10px] sm:text-sm font-bold border border-black/5 rounded outline-none focus:border-blue-500 bg-[#f5f5f7] p-1 sm:p-1.5"/>
                         </div>
                       </div>
                     )}

                     {/* 📊 สรุปแบบบ่อพัก + ปริมาณท่อ คสล. อัตโนมัติ (หักครึ่งบ่อพัก · แบบ 1B แบ่งครึ่งท่อนเมื่อเศษ ≤ 0.50 ม.) */}
                     {(isUtilityMode || isEditMapMode) && (utilityOverlayIndex.manholes > 0 || drainageNetwork.totalSpans > 0) && (
                       <div
                         className="mb-4 space-y-3 rounded-xl sm:rounded-2xl border border-teal-200 bg-teal-50/60 px-3.5 py-3 text-xs shadow-2xs"
                         aria-label="สรุปแบบบ่อพักอัตโนมัติ"
                       >
                         {utilityOverlayIndex.manholes > 0 && (
                           <div>
                             <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                               <span className="font-black text-teal-950">
                                 สรุปแบบบ่อพักอัตโนมัติ (คิดจากแนวท่อ คสล. ที่เชื่อมต่อ)
                               </span>
                               <span className="text-[11px] font-bold text-teal-800">
                                 รวมทั้งหมด {utilityOverlayIndex.manholes} บ่อ
                               </span>
                             </div>
                             <div className="flex flex-col gap-1.5">
                               {(['mh-070', 'mh-080', 'wq-100'] as const).map(spec => {
                                 const counts = manholeNetwork.summaryBySpec[spec];
                                 if (counts.total === 0) return null;
                                 const meta = MANHOLE_SPEC_META[spec];
                                 const outletChips: Array<{ key: ManholeOutletType; label: string; style: string }> = [
                                   { key: '1-way', label: '1 ทาง', style: 'bg-white text-slate-800 border-slate-300' },
                                   { key: '2-way-straight', label: '2 ทางตรง', style: 'bg-sky-50 text-sky-900 border-sky-300' },
                                   { key: '2-way-elbow', label: '2 ทางฉาก', style: 'bg-indigo-50 text-indigo-900 border-indigo-300' },
                                   { key: '3-way', label: '3 ทาง', style: 'bg-teal-100 text-teal-950 border-teal-400' },
                                   { key: '4-way', label: '4 ทาง', style: 'bg-amber-100 text-amber-950 border-amber-400' },
                                   { key: 'none', label: 'รอต่อท่อ', style: 'bg-slate-100 text-slate-500 border-slate-300' },
                                 ];
                                 return (
                                   <div
                                     key={spec}
                                     data-manhole-summary-spec={spec}
                                     className="flex flex-wrap items-center gap-1.5 rounded-lg border border-teal-200/80 bg-white/90 px-2.5 py-1.5"
                                   >
                                     <span className="font-extrabold text-slate-900 min-w-[135px]">
                                       {meta.shortLabel} ({counts.total} บ่อ):
                                     </span>
                                     {outletChips.map(chip =>
                                       counts[chip.key] > 0 ? (
                                         <span
                                           key={chip.key}
                                           className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold ${chip.style}`}
                                         >
                                           {chip.label} <strong>{counts[chip.key]}</strong>
                                         </span>
                                       ) : null,
                                     )}
                                   </div>
                                 );
                               })}
                             </div>
                           </div>
                         )}

                         {drainageNetwork.totalSpans > 0 && (
                           <div className={utilityOverlayIndex.manholes > 0 ? 'border-t border-teal-200/80 pt-2.5' : ''}>
                             <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                               <span className="font-black text-slate-900 flex items-center gap-1.5">
                                 <Ruler size={14} className="text-teal-700" />
                                 สรุปความยาวท่อ คสล. แยกตามขนาด (หักครึ่งบ่อพัก · เศษ ≤ 0.50 ม. = ครึ่งท่อน)
                               </span>
                               <div className="flex items-center gap-2">
                                 <span className="text-[11px] font-bold text-slate-600">
                                   ระบุระยะแล้ว {drainageNetwork.totalMeasuredSpans}/{drainageNetwork.totalSpans} ช่วง
                                 </span>
                                 <button
                                   type="button"
                                   onClick={() => setShowSpanTable(v => !v)}
                                   className="rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-[11px] font-bold text-teal-900 hover:bg-teal-100 transition-colors"
                                 >
                                   {showSpanTable ? 'ซ่อนตารางช่วงท่อ' : `กรอก/ดูตารางช่วงท่อ (${drainageNetwork.totalSpans})`}
                                 </button>
                               </div>
                             </div>

                             <div
                               data-pipe-grand-total-cc
                               className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50/90 px-3 py-2 shadow-2xs"
                             >
                               <div className="flex flex-wrap items-baseline gap-2">
                                 <span className="text-[11px] font-extrabold text-amber-950">
                                   ความยาว C–C รวมทั้งหมด (สำหรับคิดค่าแรง):
                                 </span>
                                 <span className="text-base font-black text-amber-900">
                                   {drainageNetwork.grandTotalCenterToCenterM.toFixed(2)} เมตร
                                 </span>
                               </div>
                               <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-amber-900">
                                 {(['rcp-40-std', 'rcp-60-std', 'rcp-60-tis3'] as const).map(spec => {
                                   const s = drainageNetwork.summaryByPipeSpec[spec];
                                   if (s.totalCenterToCenterM <= 0) return null;
                                   return (
                                     <span key={spec} className="rounded-md border border-amber-300 bg-white/90 px-2 py-0.5">
                                       {DRAINAGE_PIPE_META[spec].shortLabel}: {s.totalCenterToCenterM.toFixed(2)} ม.
                                     </span>
                                   );
                                 })}
                               </div>
                             </div>

                             <div className="grid gap-2 sm:grid-cols-3" aria-label="สรุปปริมาณท่อ คสล. แยกตามขนาด">
                               {(['rcp-40-std', 'rcp-60-std', 'rcp-60-tis3'] as const).map(spec => {
                                 const s = drainageNetwork.summaryByPipeSpec[spec];
                                 const meta = DRAINAGE_PIPE_META[spec];
                                 const borderTone =
                                   spec === 'rcp-60-tis3'
                                     ? 'border-indigo-200 bg-indigo-50/40'
                                     : spec === 'rcp-60-std'
                                       ? 'border-sky-200 bg-sky-50/40'
                                       : 'border-teal-200 bg-white';
                                 return (
                                   <div
                                     key={spec}
                                     data-pipe-summary-spec={spec}
                                     className={`rounded-xl border p-2.5 ${borderTone} ${s.spanCount === 0 ? 'opacity-55' : ''}`}
                                   >
                                     <div className="text-[11px] font-extrabold text-slate-900 leading-snug">
                                       {meta.label}
                                     </div>
                                     <div className="mt-1.5 flex items-baseline justify-between gap-2">
                                       <span className="text-base font-black text-slate-900">
                                         {s.totalSections1B > 0 ? `${s.totalSections1B} ท่อน` : '0 ท่อน'}
                                       </span>
                                       <span className="text-[11px] font-bold text-teal-800">
                                         สุทธิ {s.totalNetLengthM.toFixed(2)} ม.
                                       </span>
                                     </div>
                                     <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500">
                                       <span>
                                         C–C {s.totalCenterToCenterM.toFixed(2)} ม. (หักบ่อ {s.totalDeductionM.toFixed(2)} ม.)
                                       </span>
                                       {s.totalSections1B % 1 !== 0 && (
                                         <span className="font-bold text-amber-800">
                                           สั่งซื้อ {s.orderWholeSections} ท่อน
                                         </span>
                                       )}
                                     </div>
                                   </div>
                                 );
                               })}
                             </div>

                             {showSpanTable && (
                               <div className="mt-2.5 overflow-x-auto rounded-xl border border-teal-200 bg-white">
                                 <table className="w-full text-left text-[11px]">
                                   <thead className="bg-slate-100 text-slate-700">
                                     <tr>
                                       <th className="px-2.5 py-1.5 font-bold">ช่วงระหว่างบ่อพัก</th>
                                       <th className="px-2.5 py-1.5 font-bold">ชนิดท่อ</th>
                                       <th className="px-2.5 py-1.5 font-bold">ทิศน้ำไหล</th>
                                       <th className="px-2.5 py-1.5 text-right font-bold">ระยะ C–C (ม.)</th>
                                       <th className="px-2.5 py-1.5 text-right font-bold">หักครึ่งบ่อ (ม.)</th>
                                       <th className="px-2.5 py-1.5 text-right font-bold">ท่อสุทธิ (ม.)</th>
                                       <th className="px-2.5 py-1.5 text-right font-bold">จำนวนท่อน (1B)</th>
                                     </tr>
                                   </thead>
                                   <tbody className="divide-y divide-slate-100">
                                     {drainageNetwork.spans.map(span => (
                                       <tr key={span.spanId} className="hover:bg-teal-50/40">
                                         <td className="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">{span.label}</td>
                                         <td className="px-2.5 py-1.5 text-slate-700 whitespace-nowrap">
                                           {DRAINAGE_PIPE_META[span.pipeSpec].shortLabel}
                                         </td>
                                         <td className="px-2.5 py-1.5 whitespace-nowrap">
                                           {onSetDrainageSpanFlow ? (
                                             <button
                                               type="button"
                                               onClick={() => {
                                                 const nextFlow: DrainageFlowDir =
                                                   span.manualFlowDir === 'none'
                                                     ? 'forward'
                                                     : span.manualFlowDir === 'forward'
                                                       ? 'reverse'
                                                       : 'none';
                                                 onSetDrainageSpanFlow(span.edgeCellIds, span.anchorCellId, nextFlow);
                                               }}
                                               className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                                                 span.flowSource === 'auto'
                                                   ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                                                   : span.flowSource === 'manual'
                                                     ? 'border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
                                                     : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                                               }`}
                                               title="คลิกเพื่อสลับระหว่าง อัตโนมัติ (ไหลไปบ่อตรวจน้ำ) หรือกำหนดทิศทางเอง"
                                             >
                                               {span.flowDir === 'forward'
                                                 ? `💧 ${span.forwardLabel}${span.flowSource === 'auto' ? ' (อัตโนมัติ)' : ''}`
                                                 : span.flowDir === 'reverse'
                                                   ? `💧 ${span.reverseLabel}${span.flowSource === 'auto' ? ' (อัตโนมัติ)' : ''}`
                                                   : 'อัตโนมัติ (วางบ่อตรวจน้ำ)'}
                                             </button>
                                           ) : (
                                             <span className="text-slate-500">
                                               {span.flowDir === 'forward'
                                                 ? span.forwardLabel
                                                 : span.flowDir === 'reverse'
                                                   ? span.reverseLabel
                                                   : '-'}
                                             </span>
                                           )}
                                         </td>
                                         <td className="px-2.5 py-1.5 text-right whitespace-nowrap">
                                           {onSetDrainageSpanDistance ? (
                                             <button
                                               type="button"
                                               onClick={() => openSpanDistanceEditor(span.spanId, span.distanceM, span.manualFlowDir)}
                                               className={`rounded-md border px-2 py-0.5 text-[11px] font-bold transition-colors ${
                                                 span.distanceM !== null
                                                   ? 'border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100'
                                                   : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                               }`}
                                             >
                                               {span.distanceM !== null ? `${span.distanceM.toFixed(2)} ม.` : '+ ระบุระยะ'}
                                             </button>
                                           ) : (
                                             <span>{span.distanceM !== null ? `${span.distanceM.toFixed(2)} ม.` : '-'}</span>
                                           )}
                                         </td>
                                         <td className="px-2.5 py-1.5 text-right text-slate-500">
                                           -{span.deductionM.toFixed(2)}
                                         </td>
                                         <td className="px-2.5 py-1.5 text-right font-bold text-slate-900">
                                           {span.netLengthM !== null ? `${span.netLengthM.toFixed(2)}` : '-'}
                                         </td>
                                         <td className="px-2.5 py-1.5 text-right font-black text-teal-900">
                                           {span.sections1B !== null ? `${span.sections1B} ท่อน` : '-'}
                                         </td>
                                       </tr>
                                     ))}
                                   </tbody>
                                   <tfoot className="bg-amber-50/80 border-t-2 border-amber-200 font-extrabold text-slate-900">
                                     <tr>
                                       <td colSpan={3} className="px-2.5 py-2">
                                         รวมทั้งหมด ({drainageNetwork.totalMeasuredSpans}/{drainageNetwork.totalSpans} ช่วง)
                                       </td>
                                       <td className="px-2.5 py-2 text-right text-amber-900">
                                         {drainageNetwork.grandTotalCenterToCenterM.toFixed(2)} ม.
                                       </td>
                                       <td className="px-2.5 py-2 text-right text-slate-600">
                                         -{drainageNetwork.grandTotalDeductionM.toFixed(2)}
                                       </td>
                                       <td className="px-2.5 py-2 text-right text-teal-900">
                                         {drainageNetwork.grandTotalNetLengthM.toFixed(2)}
                                       </td>
                                       <td className="px-2.5 py-2 text-right font-black text-teal-950">
                                         {drainageNetwork.grandTotalSections1B} ท่อน
                                       </td>
                                     </tr>
                                   </tfoot>
                                 </table>
                               </div>
                             )}
                           </div>
                         )}
                       </div>
                     )}

                     {/* 🌟 UX Blueprint Map 🌟 */}
                     {(() => {
                       const isDrawingInfraGlobal = isEditMapMode && mapTool === 'plot' && mapSelectedPlot && normalizedHouseTypesById.get(String(normalizedPlotsById.get(String(mapSelectedPlot))?.house_type_id))?.is_infrastructure;
                       return (
                       <div className="w-full overflow-auto pb-4 custom-scrollbar bg-slate-300 rounded-xl sm:rounded-3xl border-2 sm:border-4 border-slate-400 shadow-inner relative" style={{ height: isMobileLayout ? '350px' : '75vh' }}>

                       <div 
                          ref={gridCanvasRef}
                          className={`relative mx-auto bg-slate-300 select-none origin-top-left transition-transform duration-200 shrink-0 ${isEditMapMode ? 'cursor-crosshair' : 'cursor-grab'}`} 
                          style={{ 
                             width: `${gridCols * 40}px`, 
                             minWidth: `${gridCols * 40}px`,
                             height: `${gridRows * 40}px`, 
                             transform: `scale(${mapZoom})`,
                             backgroundImage: `radial-gradient(#94a3b8 1.5px, transparent 1.5px)`,
                             backgroundSize: `40px 40px` // Dot grid pattern
                          }} 
                          onMouseLeave={() => {
                            isEdgeToolDraggingRef.current = false;
                            isManholeDraggingRef.current = false;
                            eraserLayerRef.current = null;
                            lastEdgeDirRef.current = null;
                            setHoveredGridEdge(null);
                            setHoveredGridVertex(null);
                            handleMouseUp();
                          }}
                          onMouseUp={() => {
                            isEdgeToolDraggingRef.current = false;
                            isManholeDraggingRef.current = false;
                            eraserLayerRef.current = null;
                            lastEdgeDirRef.current = null;
                            handleMouseUp();
                          }}
                          onMouseMove={(e) => {
                            if (!isEditMapMode) return;
                            if ((mapTool === 'sidewalk' && onSidewalkEdge) || (mapTool === 'drainage' && onDrainageEdge)) {
                              const edge = resolveNearestGridEdge(e.clientX, e.clientY, isEdgeToolDraggingRef.current ? lastEdgeDirRef.current : null);
                              if (!edge) return;
                              setHoveredGridEdge({ dir: edge.dir, x: edge.x, y: edge.y });
                              if (hoveredGridVertex) setHoveredGridVertex(null);
                              if (isEdgeToolDraggingRef.current) {
                                lastEdgeDirRef.current = edge.dir;
                                if (mapTool === 'sidewalk') onSidewalkEdge?.(edge.dir, edge.x, edge.y, 'add');
                                else onDrainageEdge?.(edge.dir, edge.x, edge.y, 'add');
                              }
                            } else if (mapTool === 'manhole' && onManholeNode) {
                              const vertex = resolveNearestGridVertex(e.clientX, e.clientY);
                              if (!vertex) return;
                              setHoveredGridVertex({ x: vertex.x, y: vertex.y });
                              if (hoveredGridEdge) setHoveredGridEdge(null);
                              if (isManholeDraggingRef.current) {
                                onManholeNode(vertex.x, vertex.y, 'add');
                              }
                            } else if (mapTool === 'eraser' && eraserLayerRef.current && eraserLayerRef.current !== 'cell') {
                              if (eraserLayerRef.current === 'manhole' && onManholeNode) {
                                const vertex = resolveNearestGridVertex(e.clientX, e.clientY);
                                if (vertex && vertex.dist <= 0.3) onManholeNode(vertex.x, vertex.y, 'erase');
                              } else if (eraserLayerRef.current === 'drainage' && onDrainageEdge) {
                                const edge = resolveNearestGridEdge(e.clientX, e.clientY, null);
                                if (edge && edge.dist <= 0.3) onDrainageEdge(edge.dir, edge.x, edge.y, 'erase');
                              } else if (eraserLayerRef.current === 'sidewalk' && onSidewalkEdge) {
                                const edge = resolveNearestGridEdge(e.clientX, e.clientY, null);
                                if (edge && edge.dist <= 0.3) onSidewalkEdge(edge.dir, edge.x, edge.y, 'erase');
                              }
                            } else {
                              if (hoveredGridEdge) setHoveredGridEdge(null);
                              if (hoveredGridVertex) setHoveredGridVertex(null);
                            }
                          }}
                       >
                         <div 
                           className={`absolute inset-0 grid transition-all ${isDrawingInfraGlobal ? 'opacity-40 grayscale' : ''}`} 
                           style={{ gridTemplateColumns: `repeat(${gridCols}, 1fr)`, gridTemplateRows: `repeat(${gridRows}, 1fr)` }}
                           onMouseDown={(e) => {
                             if (isEditMapMode && ((mapTool === 'sidewalk' && onSidewalkEdge) || (mapTool === 'drainage' && onDrainageEdge))) {
                               const edge = resolveNearestGridEdge(e.clientX, e.clientY, null);
                               if (edge) {
                                 isEdgeToolDraggingRef.current = true;
                                 lastEdgeDirRef.current = edge.dir;
                                 setHoveredGridEdge({ dir: edge.dir, x: edge.x, y: edge.y });
                                 if (mapTool === 'sidewalk') onSidewalkEdge?.(edge.dir, edge.x, edge.y, 'add');
                                 else onDrainageEdge?.(edge.dir, edge.x, edge.y, 'add');
                               }
                               return;
                             }
                             if (isEditMapMode && mapTool === 'manhole' && onManholeNode) {
                               const vertex = resolveNearestGridVertex(e.clientX, e.clientY);
                               if (vertex) {
                                 isManholeDraggingRef.current = true;
                                 setHoveredGridVertex({ x: vertex.x, y: vertex.y });
                                 onManholeNode(vertex.x, vertex.y, 'add');
                               }
                               return;
                             }
                             if (isEditMapMode && mapTool === 'eraser' && (onManholeNode || onDrainageEdge || onSidewalkEdge)) {
                               const vertex = resolveNearestGridVertex(e.clientX, e.clientY);
                               if (vertex && vertex.dist <= 0.28 && onManholeNode && utilityOverlayIndex.manholeKeys.has(`${vertex.x}:${vertex.y}`)) {
                                 eraserLayerRef.current = 'manhole';
                                 onManholeNode(vertex.x, vertex.y, 'erase');
                                 return;
                               }
                               const edge = resolveNearestGridEdge(e.clientX, e.clientY, null);
                               if (edge && edge.dist <= 0.28 && onDrainageEdge && utilityOverlayIndex.drainageEdgeKeys.has(`${edge.dir}:${edge.x}:${edge.y}`)) {
                                 eraserLayerRef.current = 'drainage';
                                 onDrainageEdge(edge.dir, edge.x, edge.y, 'erase');
                                 return;
                               }
                               if (edge && edge.dist <= 0.28 && onSidewalkEdge && utilityOverlayIndex.sidewalkEdgeKeys.has(`${edge.dir}:${edge.x}:${edge.y}`)) {
                                 eraserLayerRef.current = 'sidewalk';
                                 onSidewalkEdge(edge.dir, edge.x, edge.y, 'erase');
                                 return;
                               }
                               eraserLayerRef.current = 'cell';
                             }
                             const t = (e.target as HTMLElement).closest('[data-x]');
                             if (t) handleMouseDown(parseInt(t.getAttribute('data-x') || '0'), parseInt(t.getAttribute('data-y') || '0'));
                           }}
                           onMouseOver={(e) => {
                             if (isEditMapMode && (mapTool === 'sidewalk' || mapTool === 'drainage' || mapTool === 'manhole')) return;
                             if (isEditMapMode && mapTool === 'eraser' && eraserLayerRef.current && eraserLayerRef.current !== 'cell') return;
                             const t = (e.target as HTMLElement).closest('[data-x]');
                             if (t) handleMouseEnter(parseInt(t.getAttribute('data-x') || '0'), parseInt(t.getAttribute('data-y') || '0'));
                           }}
                           onClick={(e) => {
                             if (isEditMapMode) return;
                             const t = (e.target as HTMLElement).closest('[data-plot-id]');
                             const plotId = t?.getAttribute('data-plot-id');
                              if (plotId) {
                                const plotInfo = plotsById.get(plotId);
                                if (plotInfo) { handlePlotClick(plotInfo); }
                              }
                           }}
                         >
                           {Array.from({length: gridCols * gridRows}).map((_, i) => {
                             const x = i % gridCols, y = Math.floor(i / gridCols);
                             const cellData = cellGrid.get(`${x}-${y}`);
                             
                             let baseStyles = 'border-r border-b border-transparent '; // Remove solid grid lines
                             if (isEditMapMode && !cellData) baseStyles += 'hover:bg-slate-400/30 ';

                             if (cellData?.type === 'plot') {
                               const adj = getAdjacency(x, y, 'plot', cellData.plotId);
                               baseStyles = 'bg-emerald-100/50 border-emerald-300 ';
                               // Remove inner borders for contiguous plots
                               if (adj.hasTop) baseStyles += '!border-t-0 '; if (adj.hasBottom) baseStyles += '!border-b-0 '; if (adj.hasLeft) baseStyles += '!border-l-0 '; if (adj.hasRight) baseStyles += '!border-r-0 ';
                             } else if (cellData?.type === 'road') { 
                               baseStyles = 'bg-slate-200 flex items-center justify-center border-slate-300 '; 
                             } else if (cellData?.type === 'park') {
                                const adj = getAdjacency(x, y, 'park', null);
                                baseStyles = 'bg-emerald-50/90 border-emerald-300/80 flex items-center justify-center relative ';
                                if (adj.hasTop) baseStyles += '!border-t-0 '; if (adj.hasBottom) baseStyles += '!border-b-0 '; if (adj.hasLeft) baseStyles += '!border-l-0 '; if (adj.hasRight) baseStyles += '!border-r-0 ';
                              }

                             return (
                               <div key={i} data-x={x} data-y={y} data-plot-id={cellData?.type === 'plot' ? cellData.plotId : undefined} className={`relative transition-colors duration-75 border ${baseStyles}`}>
                                 {cellData?.type === 'road' && (() => {
                                    const adj = getAdjacency(x, y, 'road', null);
                                    return (<>{adj.hasLeft && adj.hasRight && !adj.hasTop && !adj.hasBottom && <div className="w-full h-0 border-t-2 border-dashed border-yellow-500/40 pointer-events-none" />}{adj.hasTop && adj.hasBottom && !adj.hasLeft && !adj.hasRight && <div className="h-full w-0 border-l-2 border-dashed border-yellow-500/40 pointer-events-none" />}{adj.hasTop && adj.hasBottom && adj.hasLeft && adj.hasRight && <div className="w-2 h-2 bg-yellow-500/40 rounded-full pointer-events-none" />}</>);
                                 })()}
                                 {cellData?.type === 'park' && (
                                   <div 
                                     className="absolute inset-0 pointer-events-none z-0 opacity-45" 
                                     style={{ 
                                       backgroundImage: `url("data:image/svg+xml;utf8,<svg width='40' height='40' xmlns='http://www.w3.org/2000/svg'><g stroke='%2316a34a' stroke-width='1.2' stroke-linecap='round' fill='none'><path d='M10,25 Q12,18 15,12 M10,25 Q15,22 20,18 M10,25 Q8,18 5,14' /><path d='M30,15 Q32,8 35,2 M30,15 Q35,12 40,8 M30,15 Q28,8 25,4' /></g></svg>")`,
                                       backgroundSize: '30px 30px'
                                     }} 
                                   />
                                 )}
                                </div>
                              );
                            })}
                         </div>
                         {/* 🌟 ซ่อนเส้นประรั้วในโหมดดูผังปกติ (แสดงเป็นเส้นบางเฉพาะตอนเปิดโหมดแก้ไขผัง เพื่อความสบายตาและไม่บดบังแปลงบ้าน) */}
                         {isEditMapMode && mapGrid.filter((c: any) => c.type === 'fence-h').map((c: any) => (<div key={c.id} className={`absolute border-t-2 border-dashed border-slate-300 z-20 pointer-events-none transition-all ${isDrawingInfraGlobal ? 'opacity-40 grayscale' : ''} ${isUtilityMode ? 'hidden' : ''}`} style={{ left: `${(c.x / gridCols) * 100}%`, top: `${(c.y / gridRows) * 100}%`, width: `${(1 / gridCols) * 100}%`, height: '4px', transform: 'translateY(-50%)' }} />))}
                         {isEditMapMode && mapGrid.filter((c: any) => c.type === 'fence-v').map((c: any) => (<div key={c.id} className={`absolute border-l-2 border-dashed border-slate-300 z-20 pointer-events-none transition-all ${isDrawingInfraGlobal ? 'opacity-40 grayscale' : ''} ${isUtilityMode ? 'hidden' : ''}`} style={{ left: `${(c.x / gridCols) * 100}%`, top: `${(c.y / gridRows) * 100}%`, width: '4px', height: `${(1 / gridRows) * 100}%`, transform: 'translateX(-50%)' }} />))}

                         {/* 🚶 ทางเท้า (Sidewalk: 0.85 ม. ปกติ / 1.15 ม. ฝั่งเสาไฟฟ้า) */}
                         {mapGrid.filter((c: any) => c.type === 'sidewalk-h').map((c: any) => {
                           const isPoleSide = Number(c.widthM) === 1.15;
                           return (
                             <div
                               key={c.id}
                               data-sidewalk-width={isPoleSide ? '1.15' : '0.85'}
                               title={isPoleSide ? 'ทางเท้า 1.15 ม. (ฝั่งเสาไฟฟ้า)' : 'ทางเท้า 0.85 ม. (ปกติ)'}
                               className={`absolute z-[45] pointer-events-none flex items-center justify-center ${
                                 isPoleSide
                                   ? 'bg-amber-200 border-y-2 border-amber-600 shadow-2xs'
                                   : 'bg-stone-300 border-y border-stone-600'
                               }`}
                               style={{
                                 left: `${(c.x / gridCols) * 100}%`,
                                 top: `${(c.y / gridRows) * 100}%`,
                                 width: `${(1 / gridCols) * 100}%`,
                                 height: isPoleSide ? '11px' : '7px',
                                 transform: 'translateY(-50%)',
                                 backgroundImage: isPoleSide
                                   ? 'repeating-linear-gradient(90deg, rgba(180,83,9,0.22) 0px, rgba(180,83,9,0.22) 1px, transparent 1px, transparent 10px)'
                                   : 'repeating-linear-gradient(90deg, rgba(87,83,78,0.28) 0px, rgba(87,83,78,0.28) 1px, transparent 1px, transparent 10px)',
                               }}
                             >
                               {isPoleSide && (
                                 <span className="h-1.5 w-1.5 rounded-full bg-amber-800 border border-white/90" />
                               )}
                             </div>
                           );
                         })}
                         {mapGrid.filter((c: any) => c.type === 'sidewalk-v').map((c: any) => {
                           const isPoleSide = Number(c.widthM) === 1.15;
                           return (
                             <div
                               key={c.id}
                               data-sidewalk-width={isPoleSide ? '1.15' : '0.85'}
                               title={isPoleSide ? 'ทางเท้า 1.15 ม. (ฝั่งเสาไฟฟ้า)' : 'ทางเท้า 0.85 ม. (ปกติ)'}
                               className={`absolute z-[45] pointer-events-none flex items-center justify-center ${
                                 isPoleSide
                                   ? 'bg-amber-200 border-x-2 border-amber-600 shadow-2xs'
                                   : 'bg-stone-300 border-x border-stone-600'
                               }`}
                               style={{
                                 left: `${(c.x / gridCols) * 100}%`,
                                 top: `${(c.y / gridRows) * 100}%`,
                                 width: isPoleSide ? '11px' : '7px',
                                 height: `${(1 / gridRows) * 100}%`,
                                 transform: 'translateX(-50%)',
                                 backgroundImage: isPoleSide
                                   ? 'repeating-linear-gradient(180deg, rgba(180,83,9,0.22) 0px, rgba(180,83,9,0.22) 1px, transparent 1px, transparent 10px)'
                                   : 'repeating-linear-gradient(180deg, rgba(87,83,78,0.28) 0px, rgba(87,83,78,0.28) 1px, transparent 1px, transparent 10px)',
                               }}
                             >
                               {isPoleSide && (
                                 <span className="h-1.5 w-1.5 rounded-full bg-amber-800 border border-white/90" />
                               )}
                             </div>
                           );
                         })}

                         {/* 🟢 ท่อ คสล./ท่อใยหินระบายน้ำ (แสดงในโหมดสาธารณูปโภค และตอนจัดผัง) */}
                         {(isUtilityMode || isEditMapMode) && mapGrid.filter((c: any) => c.type === 'drainage-h').map((c: any) => {
                           const specKey: 'rcp-40-std' | 'rcp-60-std' | 'rcp-60-tis3' =
                             c.pipeSpec === 'rcp-60-tis3' || c.pipeSpec === 'rcp-60-std' ? c.pipeSpec : 'rcp-40-std';
                           const meta = DRAINAGE_PIPE_META[specKey];
                           const arrow = drainageNetwork.edgeArrowByCellId.get(c.id);
                           return (
                             <div
                               key={c.id}
                               data-pipe-spec={specKey}
                               data-flow-arrow={arrow}
                               title={meta.label}
                               className={`absolute z-[48] pointer-events-none rounded-full flex items-center justify-center ${meta.className}`}
                               style={{
                                 left: `${(c.x / gridCols) * 100}%`,
                                 top: `${(c.y / gridRows) * 100}%`,
                                 width: `${(1 / gridCols) * 100}%`,
                                 height: `${meta.thicknessPx}px`,
                                 transform: 'translateY(-50%)',
                                 backgroundImage: meta.bgH,
                               }}
                             >
                               {arrow && (
                                 <svg
                                   viewBox="0 0 12 12"
                                   className="h-3.5 w-3.5 shrink-0 drop-shadow-xs"
                                   style={{ transform: `rotate(${FLOW_ARROW_ROTATION[arrow]}deg)` }}
                                   aria-hidden="true"
                                 >
                                   <path d="M2 1.5 L10.5 6 L2 10.5 L4.2 6 Z" fill="#ffffff" stroke="#0f172a" strokeWidth="1.2" strokeLinejoin="round" />
                                 </svg>
                               )}
                             </div>
                           );
                         })}
                         {(isUtilityMode || isEditMapMode) && mapGrid.filter((c: any) => c.type === 'drainage-v').map((c: any) => {
                           const specKey: 'rcp-40-std' | 'rcp-60-std' | 'rcp-60-tis3' =
                             c.pipeSpec === 'rcp-60-tis3' || c.pipeSpec === 'rcp-60-std' ? c.pipeSpec : 'rcp-40-std';
                           const meta = DRAINAGE_PIPE_META[specKey];
                           const arrow = drainageNetwork.edgeArrowByCellId.get(c.id);
                           return (
                             <div
                               key={c.id}
                               data-pipe-spec={specKey}
                               data-flow-arrow={arrow}
                               title={meta.label}
                               className={`absolute z-[48] pointer-events-none rounded-full flex items-center justify-center ${meta.className}`}
                               style={{
                                 left: `${(c.x / gridCols) * 100}%`,
                                 top: `${(c.y / gridRows) * 100}%`,
                                 width: `${meta.thicknessPx}px`,
                                 height: `${(1 / gridRows) * 100}%`,
                                 transform: 'translateX(-50%)',
                                 backgroundImage: meta.bgV,
                               }}
                             >
                               {arrow && (
                                 <svg
                                   viewBox="0 0 12 12"
                                   className="h-3.5 w-3.5 shrink-0 drop-shadow-xs"
                                   style={{ transform: `rotate(${FLOW_ARROW_ROTATION[arrow]}deg)` }}
                                   aria-hidden="true"
                                 >
                                   <path d="M2 1.5 L10.5 6 L2 10.5 L4.2 6 Z" fill="#ffffff" stroke="#0f172a" strokeWidth="1.2" strokeLinejoin="round" />
                                 </svg>
                               )}
                             </div>
                           );
                         })}

                         {/* ⬛ บ่อพัก 0.70 ม. / บ่อพัก 0.80 ม. / บ่อตรวจคุณภาพน้ำ 1.00 ม. (แสดงในโหมดสาธารณูปโภค และตอนจัดผัง) */}
                         {(isUtilityMode || isEditMapMode) && mapGrid.filter((c: any) => c.type === 'manhole').map((c: any) => {
                           const specKey: 'mh-070' | 'mh-080' | 'wq-100' =
                             c.manholeSpec === 'wq-100' || c.manholeSpec === 'mh-080' ? c.manholeSpec : 'mh-070';
                           const meta = MANHOLE_SPEC_META[specKey];
                           const analysis = manholeNetwork.byCoord.get(`${c.x}:${c.y}`);
                           const outletType = analysis?.outletType ?? 'none';
                           const outletLabel = analysis?.label ?? 'รอต่อท่อ (ยังไม่เชื่อมท่อ)';
                           const pipeLabels = (analysis?.connectedPipeSpecs ?? [])
                             .map(p => DRAINAGE_PIPE_META[p].shortLabel)
                             .join(', ');
                           const tooltip = pipeLabels
                             ? `${meta.label} · ${outletLabel} (ต่อท่อ: ${pipeLabels})`
                             : `${meta.label} · ${outletLabel}`;
                           const conn = analysis?.connections ?? { top: false, bottom: false, left: false, right: false };

                           const manholeCode = drainageNetwork.manholeCodesByCoord.get(`${c.x}:${c.y}`);
                           const fullTitle = manholeCode ? `${manholeCode} · ${tooltip}` : tooltip;

                           return (
                             <div
                               key={c.id}
                               data-manhole={`${c.x}:${c.y}`}
                               data-manhole-spec={specKey}
                               data-manhole-outlet={outletType}
                               title={fullTitle}
                               className={`absolute z-[51] pointer-events-none flex items-center justify-center ${meta.outerClassName}`}
                               style={{
                                 left: `${(c.x / gridCols) * 100}%`,
                                 top: `${(c.y / gridRows) * 100}%`,
                                 width: `${meta.sizePx}px`,
                                 height: `${meta.sizePx}px`,
                                 transform: 'translate(-50%, -50%)',
                               }}
                             >
                               {manholeCode && (
                                 <span className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-slate-900/90 px-1 py-[1px] text-[8px] font-black leading-none text-white shadow-2xs">
                                   {manholeCode}
                                 </span>
                               )}
                               <svg viewBox="0 0 16 16" className="h-full w-full" aria-hidden="true">
                                 {conn.top && <line x1="8" y1="8" x2="8" y2="1" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" />}
                                 {conn.bottom && <line x1="8" y1="8" x2="8" y2="15" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" />}
                                 {conn.left && <line x1="8" y1="8" x2="1" y2="8" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" />}
                                 {conn.right && <line x1="8" y1="8" x2="15" y2="8" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" />}
                                 <circle cx="8" cy="8" r={analysis && analysis.count > 0 ? '2.2' : '2'} fill={analysis && analysis.count > 0 ? '#ffffff' : '#99f6e4'} />
                               </svg>
                             </div>
                           );
                         })}

                         {/* 📏 ป้ายคลิกระบุระยะระหว่างบ่อพักกลางแต่ละช่วงท่อ (แสดงในโหมดสาธารณูปโภค และตอนจัดผัง) */}
                         {(isUtilityMode || isEditMapMode) && drainageNetwork.spans.map(span => {
                           const hasDist = span.distanceM !== null;
                           const spanTooltip = hasDist
                             ? `${span.label} (${DRAINAGE_PIPE_META[span.pipeSpec].shortLabel}) · C–C ${span.distanceM!.toFixed(2)} ม. · หักครึ่งบ่อ ${span.deductionM.toFixed(2)} ม. · สุทธิ ${span.netLengthM!.toFixed(2)} ม. (${span.sections1B} ท่อน)`
                             : `${span.label} (${DRAINAGE_PIPE_META[span.pipeSpec].shortLabel}) · คลิกเพื่อระบุระยะกึ่งกลางบ่อ–กึ่งกลางบ่อ (เมตร)`;
                           return (
                             <button
                               key={span.spanId}
                               type="button"
                               data-drainage-span={span.anchorCellId}
                               title={spanTooltip}
                               onMouseDown={e => e.stopPropagation()}
                               onClick={e => {
                                 e.stopPropagation();
                                 if (onSetDrainageSpanDistance || onSetDrainageSpanFlow) {
                                   openSpanDistanceEditor(span.spanId, span.distanceM, span.manualFlowDir);
                                 }
                               }}
                               className={`absolute z-[56] -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full px-1.5 py-[2px] text-[9px] font-black leading-none shadow-sm transition-transform hover:scale-110 ${
                                 onSetDrainageSpanDistance || onSetDrainageSpanFlow ? 'cursor-pointer pointer-events-auto' : 'pointer-events-none'
                               } ${
                                 hasDist
                                   ? 'border border-teal-700 bg-white/95 text-teal-950'
                                   : 'border border-dashed border-amber-600 bg-amber-50/95 text-amber-900'
                               }`}
                               style={{
                                 left: `${(span.midX / gridCols) * 100}%`,
                                 top: `${(span.midY / gridRows) * 100}%`,
                               }}
                             >
                               {hasDist ? `${span.distanceM} ม.` : '+ ระยะ'}
                             </button>
                           );
                         })}

                         {/* 🚶/🟢 เส้น Preview นำทางขณะชี้เมาส์ในโหมดวาดทางเท้าหรือท่อ คสล. */}
                         {isEditMapMode && (mapTool === 'sidewalk' || mapTool === 'drainage') && hoveredGridEdge && (
                           <div
                             className={`absolute z-[54] pointer-events-none rounded-xs opacity-85 ${
                               mapTool === 'drainage'
                                 ? DRAINAGE_PIPE_META[drainagePipeSpec].previewClassName
                                 : sidewalkWidth === 1.15
                                   ? 'bg-amber-400/80 ring-2 ring-amber-600'
                                   : 'bg-stone-500/75 ring-2 ring-stone-700'
                             }`}
                             style={
                               hoveredGridEdge.dir === 'h'
                                 ? {
                                     left: `${(hoveredGridEdge.x / gridCols) * 100}%`,
                                     top: `${(hoveredGridEdge.y / gridRows) * 100}%`,
                                     width: `${(1 / gridCols) * 100}%`,
                                     height:
                                       mapTool === 'drainage'
                                         ? `${DRAINAGE_PIPE_META[drainagePipeSpec].thicknessPx}px`
                                         : sidewalkWidth === 1.15
                                           ? '11px'
                                           : '7px',
                                     transform: 'translateY(-50%)',
                                   }
                                 : {
                                     left: `${(hoveredGridEdge.x / gridCols) * 100}%`,
                                     top: `${(hoveredGridEdge.y / gridRows) * 100}%`,
                                     width:
                                       mapTool === 'drainage'
                                         ? `${DRAINAGE_PIPE_META[drainagePipeSpec].thicknessPx}px`
                                         : sidewalkWidth === 1.15
                                           ? '11px'
                                           : '7px',
                                     height: `${(1 / gridRows) * 100}%`,
                                     transform: 'translateX(-50%)',
                                   }
                             }
                           />
                         )}

                         {/* ⬛ จุด Preview นำทางขณะชี้เมาส์ในโหมดวางบ่อพัก */}
                         {isEditMapMode && mapTool === 'manhole' && hoveredGridVertex && (
                           <div
                             className={`absolute z-[54] pointer-events-none ${MANHOLE_SPEC_META[manholeSpec].previewClassName}`}
                             style={{
                               left: `${(hoveredGridVertex.x / gridCols) * 100}%`,
                               top: `${(hoveredGridVertex.y / gridRows) * 100}%`,
                               width: `${MANHOLE_SPEC_META[manholeSpec].sizePx + 1}px`,
                               height: `${MANHOLE_SPEC_META[manholeSpec].sizePx + 1}px`,
                               transform: 'translate(-50%, -50%)',
                             }}
                           />
                         )}
                         
                         
                         {/* 🌟 Infrastructure Edge Lines 🌟 */}
                         {mapGrid.filter((c: any) => c.type === 'infra-h').map((c: any) => {
                              const plotInfo = plotsById.get(c.plotId);
                              const statusInfo = !isEditMapMode && plotInfo && plotStatusCache[plotInfo.id] ? plotStatusCache[plotInfo.id] : { status: 'on-track', actual: 0 };
                              
                              let infraColor = "bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.6)]"; // default
                              if (plotInfo) {
                                  if (isEditMapMode) {
                                      const hName = houseTypesById.get(plotInfo.house_type_id)?.name || '';
                                      if (hName.includes('ทางเท้า')) infraColor = "bg-slate-600";
                                      else if (hName.includes('ประปา') || hName.includes('น้ำ')) infraColor = "bg-sky-500";
                                      else if (hName.includes('ไฟ')) infraColor = "bg-yellow-400";
                                      else if (hName.includes('ท่อ')) infraColor = "bg-stone-500";
                                      else infraColor = "bg-indigo-400";
                                  } else if (isUtilityMode) {
                                      if (plotInfo.is_completed || statusInfo.actual === 100) infraColor = "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]";
                                      else if (statusInfo.status === 'delayed') infraColor = "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]";
                                      else if (statusInfo.actual > 0) infraColor = "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)]";
                                      else infraColor = "bg-slate-500 shadow-[0_0_8px_rgba(100,116,139,0.8)]";
                                  }
                              }
                              
                              return (
                                 <div 
                                     key={c.id} 
                                     className={`absolute z-[55] ${infraColor} ${!isEditMapMode ? 'cursor-pointer hover:bg-cyan-400 hover:scale-110' : 'pointer-events-none'} ${!isUtilityMode && !isEditMapMode ? 'hidden' : ''}`} 
                                     style={{ left: `${(c.x / gridCols) * 100}%`, top: `${(c.y / gridRows) * 100}%`, width: `${(1 / gridCols) * 100}%`, height: '8px', transform: 'translateY(-50%)', borderRadius: '4px' }} 
                                     onClick={(e) => {
                                         if (!isEditMapMode && plotInfo) {
                                             e.stopPropagation();
                                             setSelectedPlot(plotInfo);
                                             setView('house-detail');
                                         }
                                     }}
                                 />
                              );
                         })}
                         {mapGrid.filter((c: any) => c.type === 'infra-v').map((c: any) => {
                              const plotInfo = plotsById.get(c.plotId);
                              const statusInfo = !isEditMapMode && plotInfo && plotStatusCache[plotInfo.id] ? plotStatusCache[plotInfo.id] : { status: 'on-track', actual: 0 };
                              
                              let infraColor = "bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.6)]"; // default
                              if (plotInfo) {
                                  if (isEditMapMode) {
                                      const hName = houseTypesById.get(plotInfo.house_type_id)?.name || '';
                                      if (hName.includes('ทางเท้า')) infraColor = "bg-slate-600";
                                      else if (hName.includes('ประปา') || hName.includes('น้ำ')) infraColor = "bg-sky-500";
                                      else if (hName.includes('ไฟ')) infraColor = "bg-yellow-400";
                                      else if (hName.includes('ท่อ')) infraColor = "bg-stone-500";
                                      else infraColor = "bg-indigo-400";
                                  } else if (isUtilityMode) {
                                      if (plotInfo.is_completed || statusInfo.actual === 100) infraColor = "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]";
                                      else if (statusInfo.status === 'delayed') infraColor = "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]";
                                      else if (statusInfo.actual > 0) infraColor = "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)]";
                                      else infraColor = "bg-slate-500 shadow-[0_0_8px_rgba(100,116,139,0.8)]";
                                  }
                              }
                              
                              return (
                                 <div 
                                     key={c.id} 
                                     className={`absolute z-[55] ${infraColor} ${!isEditMapMode ? 'cursor-pointer hover:bg-cyan-400 hover:scale-110' : 'pointer-events-none'} ${!isUtilityMode && !isEditMapMode ? 'hidden' : ''}`} 
                                     style={{ left: `${(c.x / gridCols) * 100}%`, top: `${(c.y / gridRows) * 100}%`, width: '8px', height: `${(1 / gridRows) * 100}%`, transform: 'translateX(-50%)', borderRadius: '4px' }} 
                                     onClick={(e) => {
                                         if (!isEditMapMode && plotInfo) {
                                             e.stopPropagation();
                                             setSelectedPlot(plotInfo);
                                             setView('house-detail');
                                         }
                                     }}
                                 />
                              );
                         })}


                          {/* 🌳 ป้ายกำกับชื่อสวนสาธารณะ (วางตรงกึ่งกลางของพื้นที่สวนทั้งโซนอย่างแม่นยำ) */}
                          {parkBounds && (
                            <div 
                              className="absolute pointer-events-none z-[60] flex items-center justify-center transition-all"
                              style={{ 
                                left: `${(parkBounds.minX / gridCols) * 100}%`, 
                                top: `${(parkBounds.minY / gridRows) * 100}%`, 
                                width: `${((parkBounds.maxX - parkBounds.minX + 1) / gridCols) * 100}%`, 
                                height: `${((parkBounds.maxY - parkBounds.minY + 1) / gridRows) * 100}%` 
                              }}
                            >
                              <div className="whitespace-nowrap bg-white/95 backdrop-blur-xs px-3 sm:px-4 py-1.5 rounded-full border border-emerald-400 shadow-md flex items-center gap-1.5 text-emerald-950 font-black text-xs sm:text-sm">
                                <span className="text-emerald-600 text-sm sm:text-base">🌳</span>
                                <span>สวนสาธารณะ</span>
                              </div>
                            </div>
                          )}

                          {/* 🌟 UX Blueprint: Smart Hover Tooltips & Contractor Filter 🌟 */}
                         {Object.entries(plotBounds).map(([plotId, bounds]:any) => {
                           const plotInfo = plotsById.get(plotId); if (!plotInfo) return null;
                           const w = bounds.maxX - bounds.minX + 1, h = bounds.maxY - bounds.minY + 1;

                           const isInfra = houseTypesById.get(plotInfo.house_type_id)?.is_infrastructure || false;
                           
                           let utilityModeClass = '';
                           
                           if (isDrawingInfraGlobal) {
                               if (!isInfra) {
                                   utilityModeClass = "opacity-40 grayscale pointer-events-none";
                               }
                           } else if (isUtilityMode) {
                              if (isInfra) {
                                  utilityModeClass = "ring-4 ring-cyan-500 shadow-[0_0_15px_rgba(6,182,212,0.8)] z-[55] bg-cyan-100/90";
                              } else {
                                  utilityModeClass = "opacity-20 grayscale pointer-events-none";
                              }
                           } else {
                              if (isInfra && !isEditMapMode) {
                                  utilityModeClass = "opacity-50 grayscale"; // wait, why were we dimming infra previously? if it's not edit map mode?
                                  // actually, infra is now drawn as edges, so infra cards are not really needed to be visible, but we can leave it.
                              }
                           }

                           const statusInfo = isEditMapMode ? { planned: 0, actual: 0, status: 'on-track', label: '' } : (plotStatusCache[plotInfo.id] || { planned: 0, actual: 0, status: 'on-track', label: '' });

                           // 🌟 หางานล่าสุดที่มีการอัปเดตของแปลงนี้
                           const latestUpdate = historyIndex.latestByPlot.get(plotInfo.id);
                           const latestTask = latestUpdate ? taskIndex.byId.get(latestUpdate.task_template_id) : null;
                           const latestTaskStr = latestTask ? `${latestTask.task_name} (${latestUpdate.progress}%)` : 'ยังไม่มีงานอัปเดต';

                           // 🌿 ตรวจสอบสถานะงาน "งานปูหญ้า" ว่าเสร็จ 100% หรือไม่
                           const latestGrassUpdate = historyIndex.latestGrassByPlot.get(plotInfo.id);
                           const grassAssignment = assignmentIndex.firstGrassByPlot.get(String(plotInfo.id));
                           const isGrassPlanted = latestGrassUpdate
                             ? Number(latestGrassUpdate.progress) === 100
                             : Number(grassAssignment?.current_progress) === 100;

                           // ดักจับว่าแปลงนี้ใช้ช่างที่เรากำลังค้นหาอยู่หรือไม่

                            const hasSearchedTask = searchTask.trim() !== '';
                            const plotTaskMatch = hasSearchedTask ? taskIndex.byNormalizedHouseAndName.get(String(plotInfo.house_type_id))?.get(searchTask) : null;
                            const isMatchTask = !!plotTaskMatch;

                            const isActiveToday = plotsActiveToday.has(plotId) || plotsActiveToday.has(String(plotId));
                            const isHandoverActiveToday = plotsHandoverActiveToday?.has(plotId) || plotsHandoverActiveToday?.has(String(plotId));

                           // ปรับสไตล์เอฟเฟกต์ไฮไลท์งาน
                           let searchHighlightClass = "opacity-100 scale-100";
                           let cardBorderClass = statusInfo.colors; 
                           let taskStatusBadge = null;
                           let taskProgressBar = null;

                           if (hasSearchedTask) {
                              if (isMatchTask) {
                                 // ดึงข้อมูล Schedule และ Update
                                 const tKey = `${plotId}-${plotTaskMatch.id}`;
                                 const tPlan = schedules?.[tKey];
                                 const tAct = assignmentIndex.lastByPlotAndTask.get(plotId)?.get(plotTaskMatch.id);
                                 
                                 const currentProgress = tAct?.current_progress || 0;
                                 
                                 let badgeLine1 = '';
                                 let badgeLine2 = '';
                                 let badgeColorClass = '';

                                 if (currentProgress === 100) {
                                    cardBorderClass = "bg-emerald-50 border-emerald-500 text-emerald-900 shadow-[0_0_15px_rgba(16,185,129,0.8)] border-[3px]";
                                    badgeLine1 = "🟢 เสร็จแล้ว";
                                    badgeLine2 = "100%";
                                    badgeColorClass = "bg-emerald-700/95";
                                 } else if (currentProgress > 0) {
                                    cardBorderClass = "bg-amber-50 border-amber-500 text-amber-900 shadow-[0_0_15px_rgba(245,158,11,0.8)] border-[3px]";
                                    badgeLine1 = "🟡 กำลังทำ";
                                    badgeLine2 = `${currentProgress}%`;
                                    badgeColorClass = "bg-amber-700/95";
                                    searchHighlightClass = "opacity-100 scale-105 z-50 animate-pulse";
                                 } else {
                                    let isLateToStart = false;
                                    if (tPlan?.planned_start) {
                                        const today = new Date();
                                        today.setHours(0, 0, 0, 0);
                                        const pStart = new Date(tPlan.planned_start);
                                        pStart.setHours(0, 0, 0, 0);
                                        if (pStart < today) isLateToStart = true;
                                    }

                                    if (isLateToStart) {
                                        cardBorderClass = "bg-rose-50 border-rose-500 text-rose-900 shadow-[0_0_15px_rgba(244,63,94,0.8)] border-[3px]";
                                        searchHighlightClass = "opacity-100 scale-105 z-50 animate-pulse";
                                    } else {
                                        cardBorderClass = "bg-slate-100 border-slate-400 text-slate-700 shadow-sm border-[2px]";
                                    }
                                    
                                    badgeLine1 = "⚪ ยังไม่เริ่ม";
                                    if (tPlan?.planned_start) {
                                       const pStart = new Date(tPlan.planned_start).toLocaleDateString('th-TH', { month: 'short', day: 'numeric' });
                                       badgeLine2 = `รอ ${pStart}`;
                                    } else {
                                       badgeLine2 = "-";
                                    }
                                    badgeColorClass = "bg-slate-700/95";
                                 }

                                 taskStatusBadge = (
                                    <div className="absolute -bottom-3 sm:-bottom-4 left-1/2 -translate-x-1/2 flex flex-col z-50 rounded-md overflow-hidden shadow-lg border border-white/20 hover:scale-110 transition-transform">
                                       <div className={`flex flex-col items-center justify-center text-white font-bold px-1.5 sm:px-2 py-0.5 sm:py-1 ${badgeColorClass} min-w-[50px] sm:min-w-[60px] max-w-[80px]`}>
                                          <span className="text-[7px] sm:text-[8px] whitespace-nowrap">{badgeLine1}</span>
                                          {badgeLine2 && <span className="text-[6px] sm:text-[7px] text-white/80 whitespace-nowrap leading-tight mt-[1px]">{badgeLine2}</span>}
                                       </div>
                                       {/* Progress Bar (Thin line at the bottom of the tag) */}
                                       <div className="w-full h-[2px] sm:h-[3px] bg-slate-300">
                                          <div className={`h-full ${currentProgress === 100 ? 'bg-emerald-400' : 'bg-amber-400'}`} style={{width: `${currentProgress}%`}}></div>
                                       </div>
                                    </div>
                                 );
                                 
                                 taskProgressBar = null;

                              } else {
                                 // ถ้าไม่มีงานนี้: ปรับจางลงมาก
                                 searchHighlightClass = "opacity-10 scale-95 grayscale pointer-events-none";
                              }
                           } else {
                              // ถ้าไม่ได้ค้นหาช่าง ให้ใส่สไตล์ Overdue / ล่าช้ากว่าแผน
                              const isOverdue = statusInfo.planned === 100 && statusInfo.actual < 100 && statusInfo.status !== 'ready_for_sale' && statusInfo.status !== 'transferred' && !plotInfo.is_completed;
                              const isDelayed = statusInfo.status === 'delayed' && statusInfo.status !== 'ready_for_sale' && statusInfo.status !== 'transferred' && !plotInfo.is_completed;
                              const isCritical = (isOverdue || isDelayed) && plotInfo.has_customer;

                              if (isCritical) {
                                  cardBorderClass = "bg-rose-50 border-rose-600 text-rose-900 shadow-[0_0_15px_rgba(225,29,72,0.6)] border-[3px]";
                                  searchHighlightClass = "animate-pulse";
                              } else if (isOverdue) {
                                  cardBorderClass = "bg-orange-50 border-orange-500 text-orange-900 border-[2px]";
                              } else if (isDelayed) {
                                  cardBorderClass = "bg-rose-50 border-rose-500 text-rose-900 border-[2px]";
                              }
                           }

                            let highlightRingClass = !(isEditMapMode || isUtilityMode) && plotInfo.highlight_color ? {
                              'red': 'ring-[3px] sm:ring-[4px] ring-rose-500 ring-offset-2 ring-offset-white',
                              'orange': 'ring-[3px] sm:ring-[4px] ring-orange-500 ring-offset-2 ring-offset-white',
                              'yellow': 'ring-[3px] sm:ring-[4px] ring-yellow-400 ring-offset-2 ring-offset-white',
                              'green': 'ring-[3px] sm:ring-[4px] ring-emerald-500 ring-offset-2 ring-offset-white',
                              'blue': 'ring-[3px] sm:ring-[4px] ring-blue-500 ring-offset-2 ring-offset-white',
                              'purple': 'ring-[3px] sm:ring-[4px] ring-purple-500 ring-offset-2 ring-offset-white',
                              'pink': 'ring-[3px] sm:ring-[4px] ring-pink-500 ring-offset-2 ring-offset-white',
                            }[plotInfo.highlight_color as string] || '' : '';

                             if (isEditMapMode && isDrawingInfraGlobal && !isInfra) {
                                 cardBorderClass = "bg-slate-200 border-slate-300 text-slate-400 border-[2px]";
                                 highlightRingClass = "";
                             } else if (isEditMapMode && !isDrawingInfraGlobal) {
                                 cardBorderClass = "bg-white border-slate-200 text-slate-500 border-[2px]";
                             }

                           const engVisit = roleActivitiesToday.engineerMap.get(String(plotId));
                           const qcVisit = roleActivitiesToday.qcMap.get(String(plotId));
                           const isEngineerActiveToday = !!engVisit;
                           const isQcActiveToday = !!qcVisit;

                           return (
                             <div key={`label-${plotId}`} className={`absolute flex items-center justify-center p-1 transition-all ${isEditMapMode ? 'opacity-50 pointer-events-none' : 'hover:z-50 cursor-pointer group'} ${searchHighlightClass} ${utilityModeClass}`} style={{ left: `${(bounds.minX / gridCols) * 100}%`, top: `${(bounds.minY / gridRows) * 100}%`, width: `${(w / gridCols) * 100}%`, height: `${(h / gridRows) * 100}%` }} onClick={() => handlePlotClick(plotInfo)}>
                             
                                {/* 🌟 Role Activity Badges Row (ขอบบนของแปลง) 🌟 */}
                                {!isEditMapMode && !isUtilityMode && (isActiveToday || isEngineerActiveToday || isQcActiveToday) && (
                                   <div className="absolute top-1/5 left-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center gap-0.5 sm:gap-1 z-[60] pointer-events-auto">
                                      {/* ⛏️ 1. อัปเดตงานก่อสร้าง (อันเดิม 100%: Pickaxe สีเหลือง) */}
                                      {isActiveToday && (
                                         <div 
                                            className="bg-yellow-400 text-slate-900 rounded-full p-1 sm:p-1.5 shadow-lg animate-bounce border-2 border-white flex items-center justify-center shrink-0 cursor-pointer" 
                                            title="มีการอัปเดตงานก่อสร้างในแปลงนี้วันนี้"
                                         >
                                            <Pickaxe size={14} className="w-3 h-3 sm:w-4 sm:h-4"/>
                                         </div>
                                      )}

                                      {/* ⛑️ 2. Site Engineer (หมวกสีขาว) */}
                                      {isEngineerActiveToday && (
                                         <div 
                                            className="bg-sky-800 text-white rounded-full p-1 sm:p-1.5 shadow-lg animate-bounce border-2 border-white flex items-center justify-center shrink-0 cursor-pointer" 
                                            style={{ animationDelay: '0.15s' }}
                                            title={`วิศวกรโครงการ (${engVisit?.user || 'Site Engineer'}) เข้าตรวจวันนี้ เวลา ${engVisit?.time || ''} น. [${engVisit?.action || ''}]`}
                                         >
                                            <HardHat size={14} className="w-3 h-3 sm:w-4 sm:h-4 text-white fill-white"/>
                                         </div>
                                      )}

                                      {/* ⛑️ 3. QC (หมวกสีเขียว) */}
                                      {isQcActiveToday && (
                                         <div 
                                            className="bg-emerald-600 text-white rounded-full p-1 sm:p-1.5 shadow-lg animate-bounce border-2 border-white flex items-center justify-center shrink-0 cursor-pointer" 
                                            style={{ animationDelay: '0.3s' }}
                                            title={`เจ้าหน้าที่ QC (${qcVisit?.user || 'QC'}) เข้าตรวจวันนี้ เวลา ${qcVisit?.time || ''} น. [${qcVisit?.action || ''}]`}
                                         >
                                            <HardHat size={14} className="w-3 h-3 sm:w-4 sm:h-4 text-emerald-100 fill-emerald-200"/>
                                         </div>
                                      )}
                                   </div>
                                )}

                                {/* 🟣 โค้ดใหม่: จัดวางไอคอน Pickaxe สีม่วงสำหรับงานตรวจรับมอบบ้าน ไว้ที่กึ่งกลางขอบล่างของแปลง (ไม่ทับเปอร์เซ็นต์ผลต่าง และซ่อนเมื่อค้นหางานเพื่อไม่บังป้ายค้นหา) */}
                                {isHandoverActiveToday && !isEditMapMode && !isUtilityMode && !hasSearchedTask && (
                                   <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 bg-purple-600 text-white rounded-full p-1 sm:p-1.5 shadow-lg animate-bounce z-[60] border-2 border-white" title="มีการอัปเดตงานตรวจรับมอบบ้านในแปลงนี้วันนี้">
                                      <Pickaxe size={14} className="w-3 h-3 sm:w-4 sm:h-4"/>
                                   </div>
                                )}

                                <div className={`w-full h-full border-[2px] sm:border-[3px] rounded-md sm:rounded-lg shadow-sm backdrop-blur-sm flex flex-col items-center justify-center relative transition-all group-hover:shadow-md group-hover:scale-[1.02] ${cardBorderClass} ${highlightRingClass} overflow-hidden`}>
                                     {/* 🌟 LITE MODE สำหรับ Edit Map 🌟 */}
                                     {(isEditMapMode || isUtilityMode) && (
                                       <div className="flex flex-col items-center justify-center w-full h-full relative z-10 opacity-70">
                                         <span className="font-bold text-xs sm:text-lg text-slate-800">{plotInfo.plot_name || plotInfo.id}</span>
                                       </div>
                                     )}
                                     
                                     {/* 🌟 FULL MODE สำหรับ View ปกติ 🌟 */}
                                     {!(isEditMapMode || isUtilityMode) && (
                                       <>

                                   
                                    {/* 🌿 ลาย Grass Hatch ของ AutoCAD (งานปูหญ้าเสร็จ 100%) */}
                                    {isGrassPlanted && (
                                       <div className="absolute inset-0 pointer-events-none z-0 opacity-40" style={{ 
                                          backgroundImage: `url("data:image/svg+xml;utf8,<svg width='40' height='40' xmlns='http://www.w3.org/2000/svg'><g stroke='%2316a34a' stroke-width='1.2' stroke-linecap='round' fill='none'><path d='M10,25 Q12,18 15,12 M10,25 Q15,22 20,18 M10,25 Q8,18 5,14' /><path d='M30,15 Q32,8 35,2 M30,15 Q35,12 40,8 M30,15 Q28,8 25,4' /></g></svg>")`,
                                          backgroundSize: '30px 30px'
                                       }}></div>
                                    )}

                                   {/* แสดงชื่อแปลงเป็นหลัก */}
                                   <div className="flex items-center gap-0.5 sm:gap-1 relative z-10 flex-wrap justify-center">
                                      <span className={`font-black text-xs sm:text-base tracking-tight ${isGrassPlanted ? 'bg-white/80 px-1.5 py-0.5 rounded shadow-sm' : ''}`}>{plotInfo.plot_name || plotInfo.id}</span>
                                      {(plotInfo.is_completed || plotInfo.sale_status === 'transferred' || statusInfo.status === 'transferred') && <span className={`text-[10px] sm:text-xs ${isGrassPlanted ? 'bg-white/80 rounded-full shadow-sm px-0.5' : ''}`} title="โอนกรรมสิทธิ์แล้ว / สร้างเสร็จพร้อมโอน">🔑</span>}
                                      {plotInfo.has_customer && (
                                         <span 
                                            className={`text-[10px] sm:text-xs px-0.5 rounded-full transition-all ${
                                               statusInfo.status === 'delayed' && !plotInfo.is_completed 
                                               ? 'bg-orange-400 shadow-[0_0_8px_rgba(251,146,60,0.8)] animate-pulse border border-orange-300' 
                                               : (isGrassPlanted ? 'bg-white/80 shadow-sm' : '')
                                            }`} 
                                            title={statusInfo.status === 'delayed' && !plotInfo.is_completed ? "มีลูกค้าจองแล้ว (งานล่าช้ากว่าแผน)" : "มีลูกค้าจองแล้ว"}
                                         >
                                            👤
                                         </span>
                                      )}
                                      {(plotInfo.current_tenant_name || plotInfo.rental_program || plotInfo.sale_status === "Rented") && (
                                         <span 
                                            className="bg-teal-600 text-white text-[8px] sm:text-[9px] font-black px-1 sm:px-1.5 py-[1px] rounded shadow-2xs flex items-center gap-0.5 leading-none shrink-0" 
                                            title={`บ้านเช่า (มีผู้พักอาศัย)${plotInfo.current_tenant_name ? `: ${plotInfo.current_tenant_name}` : ""}`}
                                         >
                                            <span>🏷️</span>
                                            <span className="hidden sm:inline font-black">เช่า</span>
                                         </span>
                                      )}
                                      {/* 🎁 ป้ายของแถม (Promotions - Read-only) */}
                                       {(() => {
                                          const promos = getPlotPromotions(plotInfo);
                                          if (promos.length === 0) return null;
                                          const installedCount = promos.filter((p: any) => p.status === 'installed').length;
                                          const isAllInstalled = installedCount === promos.length;
                                          const tooltipText = `🎁 รายการของแถม (${installedCount}/${promos.length} ติดตั้งแล้ว):\n` +
                                            promos.map((p: any) => `• ${p.item_name} ${p.quantity > 1 ? `x${p.quantity}` : ''} [${p.status === 'installed' ? 'ติดตั้งแล้ว' : p.status === 'delivered' ? 'ของส่งแล้ว' : 'รอดำเนินการ'}]`).join('\n') +
                                            '\n(คลิกเพื่อดูรายการละเอียด - ฝ่ายขายเป็นผู้บันทึก)';

                                          return (
                                             <button
                                                type="button"
                                                onClick={(e) => {
                                                   e.stopPropagation();
                                                   setSelectedPromoPlot(plotInfo);
                                                }}
                                                className={`${
                                                   isAllInstalled
                                                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                                      : 'bg-amber-500 hover:bg-amber-600 text-white'
                                                } text-[8px] sm:text-[9px] font-black px-1 sm:px-1.5 py-[1px] rounded shadow-2xs flex items-center gap-0.5 leading-none shrink-0 cursor-pointer transition-transform hover:scale-105`}
                                                title={tooltipText}
                                             >
                                                <span>🎁</span>
                                                <span className="font-black">{promos.length}</span>
                                             </button>
                                          );
                                       })()}
                                       <MeterStatusBadges plot={plotInfo} size="xs" interactive={false} />
                                   </div>

                                   {/* 🌟 บรรทัดที่ 2: ป้ายความต่าง แผน vs จริง (แบบที่ 1 - ขยายขนาดตัวเลขให้ชัดเจน) 🌟 */}
                                   {(!hasSearchedTask) && (() => {
                                      const actualVal = Math.round(Number(statusInfo.actual) || 0);
                                      const plannedVal = Math.round(Number(statusInfo.planned) || 0);
                                      const diff = actualVal - plannedVal;

                                      // 🌟 เมื่อบ้านเสร็จแล้ว 100% หรือโอนแล้ว -> ซ่อนป้าย 100% เพื่อให้กล่องแปลงโล่งสะอาดตา (สีกรอบเขียวบอกสถานะแล้ว)
                                      if (plotInfo.is_completed || actualVal === 100) {
                                         return null;
                                      }

                                      if (actualVal > 0 || plannedVal > 0) {
                                         if (diff < 0) {
                                            return (
                                               <span className="relative z-10 text-[9px] sm:text-xs font-black px-1.5 sm:px-2 py-[2px] rounded-md bg-rose-100 text-rose-700 border border-rose-300 leading-none mt-0.5 sm:mt-1 shadow-xs whitespace-nowrap" title={`ทำจริง ${actualVal}% | แผน ${plannedVal}% (ช้ากว่าแผน ${diff}%)`}>
                                                  {diff}%
                                               </span>
                                            );
                                         } else if (diff > 0) {
                                            return (
                                               <span className="relative z-10 text-[9px] sm:text-xs font-black px-1.5 sm:px-2 py-[2px] rounded-md bg-emerald-100 text-emerald-700 border border-emerald-300 leading-none mt-0.5 sm:mt-1 shadow-xs whitespace-nowrap" title={`ทำจริง ${actualVal}% | แผน ${plannedVal}% (เร็วกว่าแผน +${diff}%)`}>
                                                  +{diff}%
                                               </span>
                                            );
                                         } else {
                                            return (
                                               <span className="relative z-10 text-[9px] sm:text-xs font-black px-1.5 sm:px-2 py-[2px] rounded-md bg-blue-50 text-blue-700 border border-blue-200 leading-none mt-0.5 sm:mt-1 shadow-xs whitespace-nowrap" title={`ทำจริง ${actualVal}% | แผน ${plannedVal}% (ตรงตามแผน 0%)`}>
                                                  0%
                                               </span>
                                            );
                                         }
                                      }

                                      return (
                                         <span className="relative z-10 text-[9px] sm:text-xs font-bold px-1.5 sm:px-2 py-[2px] rounded-md bg-slate-100 text-slate-400 border border-slate-200 leading-none mt-0.5 sm:mt-1 whitespace-nowrap" title="ยังไม่เริ่มดำเนินงาน (0%)">
                                            0%
                                         </span>
                                      );
                                   })()}
                                   
                                   {/* 🌟 ไอคอนแจ้งเตือนเร่งด่วนพิเศษ (แสดงเฉพาะแปลงที่มีลูกค้า + งานล่าช้า โดยไม่บังเลขแปลง) 🌟 */}
                                   {(!hasSearchedTask) && (() => {
                                      const isOverdue = statusInfo.planned === 100 && statusInfo.actual < 100 && statusInfo.status !== 'ready_for_sale' && statusInfo.status !== 'transferred' && !plotInfo.is_completed;
                                      const isDelayed = statusInfo.status === 'delayed' && statusInfo.status !== 'ready_for_sale' && statusInfo.status !== 'transferred' && !plotInfo.is_completed;
                                      const isCritical = (isOverdue || isDelayed) && plotInfo.has_customer;
                                      if (isCritical) {
                                         return <div className="absolute top-0.5 right-0.5 text-[9px] sm:text-xs z-30 animate-pulse" title="เร่งด่วนพิเศษ! ลูกค้ารออยู่และงานล่าช้ากว่าแผน">🚨</div>;
                                      }
                                      return null;
                                   })()}
                                   </>
                                 )}
                                 </div>
                                 
                                 {/* Tooltip รายละเอียดเมื่อเอาเมาส์ชี้ (คงเดิมไว้ทั้งหมด) */}
                                 {!isEditMapMode && (
                                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-[160px] sm:w-[180px] bg-slate-900 text-white rounded-xl sm:rounded-2xl shadow-2xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all p-3 sm:p-4 pointer-events-none z-[100] border border-slate-700">
                                      <div className="flex justify-between items-center w-full mb-1 sm:mb-2">
                                         <div className="flex items-center gap-1">
                                            <span className="font-bold text-xs sm:text-sm">{plotInfo.id}</span>
                                            {(plotInfo.is_completed || plotInfo.sale_status === 'transferred' || statusInfo.status === 'transferred') && <span className="bg-amber-500 text-white text-[8px] px-1 rounded-sm" title="โอนกรรมสิทธิ์แล้ว / สร้างเสร็จพร้อมโอน">🔑</span>}
                                            {plotInfo.has_customer && <span className="bg-blue-500 text-white text-[8px] px-1 rounded-sm" title="มีลูกค้าจองแล้ว">👤</span>}
                                         </div>
                                         <span className={`text-[8px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-full ${statusInfo.status === 'delayed' ? 'bg-rose-500 text-white' : statusInfo.status === 'completed' ? 'bg-emerald-500 text-white' : statusInfo.status === 'ahead' ? 'bg-indigo-500 text-white' : statusInfo.status === 'on-track' ? 'bg-blue-500 text-white' : 'bg-slate-600 text-slate-300'}`}>{statusInfo.label}</span>
                                      </div>
                                      {plotInfo.highlight_color && (
                                        <div className="bg-white/10 px-1.5 py-1 rounded text-[9px] font-bold mb-2 flex items-center gap-1">
                                          <Flag size={10} className="text-white" /> {plotInfo.highlight_note || 'มีการมาร์ก'}
                                        </div>
                                      )}
                                      <p className="text-[9px] sm:text-[10px] text-slate-400 mb-1 sm:mb-2 flex items-center gap-1 sm:gap-1.5"><HardHat size={10} className="sm:w-3 sm:h-3"/> {plotInfo.foreman || 'ไม่ระบุ'}</p>
                                      
                                      {/* 🌟 กล่องแสดงงานล่าสุดใน Tooltip */}
                                      <div className="bg-slate-800/80 p-1.5 sm:p-2 rounded-lg border border-slate-700/50 mb-2 sm:mb-3">
                                         <p className="text-[8px] text-[#86868b] uppercase font-bold tracking-widest mb-0.5 flex items-center gap-1"><Activity size={8}/> งานล่าสุด:</p>
                                         <p className="text-[9px] sm:text-[10px] text-amber-400 font-bold truncate">{latestTaskStr}</p>
                                      </div>
                                      
                                      <div className="w-full space-y-1.5 sm:space-y-2 mt-1">
                                         <div className="flex justify-between text-[8px] sm:text-[10px] font-bold text-slate-400 leading-none"><span>Plan</span><span>{statusInfo.planned}%</span></div>
                                         <div className="w-full bg-slate-700 h-1 sm:h-1.5 rounded-full overflow-hidden"><div className="bg-slate-400 h-full" style={{width:`${statusInfo.planned}%`}}></div></div>
                                         
                                         <div className="flex justify-between text-[8px] sm:text-[10px] font-bold text-slate-400 leading-none pt-1">
                                            <span>Actual</span>
                                            <div className="flex items-center gap-1">
                                               <span className={statusInfo.status === 'delayed' ? 'text-rose-400' : 'text-blue-400'}>{statusInfo.actual}%</span>
                                               {Math.round(statusInfo.actual - statusInfo.planned) !== 0 && (
                                                  <span className={`text-[8px] font-bold ${statusInfo.actual < statusInfo.planned ? 'text-rose-400' : 'text-emerald-400'}`}>
                                                     ({statusInfo.actual >= statusInfo.planned ? '+' : ''}{Math.round(statusInfo.actual - statusInfo.planned)}%)
                                                  </span>
                                               )}
                                            </div>
                                         </div>
                                         <div className="w-full bg-slate-700 h-1 sm:h-1.5 rounded-full overflow-hidden"><div className={`h-full ${statusInfo.status === 'delayed' ? 'bg-rose-500' : 'bg-blue-500'}`} style={{width:`${statusInfo.actual}%`}}></div></div>
                                      </div>
                                      <div className="absolute top-full left-1/2 -translate-x-1/2 border-[5px] sm:border-[6px] border-transparent border-t-slate-900"></div>
                                   </div>
                                 )}
                             </div>
                           )
                         })}

                         {/* 🌟 🌟 Layer ที่ 2: ป้ายสถานะงานแบบลอย (Floating Badge) 🌟 🌟 
                              แยกออกมาวาดทีหลัง เพื่อให้ป้ายอยู่บนสุดเสมอ ไม่ถูกบ้านแปลงด้านล่างทับ */}
                         {Object.entries(plotBounds).map(([plotId, bounds]:any) => {
                           const plotInfo = plotsById.get(plotId); if (!plotInfo) return null;
                           const w = bounds.maxX - bounds.minX + 1, h = bounds.maxY - bounds.minY + 1;
                           
                           const hasSearchedTask = searchTask.trim() !== '';
                           const plotTaskMatch = hasSearchedTask ? taskIndex.byHouseAndName.get(plotInfo.house_type_id)?.get(searchTask) : null;
                           const isMatchTask = !!plotTaskMatch;

                           if (!hasSearchedTask || !isMatchTask) return null;

                           const tKey = `${plotId}-${plotTaskMatch.id}`;
                           const tPlan = schedules?.[tKey];
                           const tAct = assignmentIndex.lastByPlotAndTask.get(plotId)?.get(plotTaskMatch.id);
                           
                           const currentProgress = tAct?.current_progress || 0;
                           
                           let badgeLine1 = '';
                           let badgeLine2 = '';
                           let badgeColorClass = '';

                           if (currentProgress === 100) {
                              badgeLine1 = "🟢 เสร็จแล้ว";
                              badgeLine2 = "100%";
                              badgeColorClass = "bg-emerald-700/95";
                           } else if (currentProgress > 0) {
                              badgeLine1 = "🟡 กำลังทำ";
                              badgeLine2 = `${currentProgress}%`;
                              badgeColorClass = "bg-amber-700/95";
                           } else {
                              let isLateToStart = false;
                              let lateDays = 0;
                              if (tPlan?.planned_start) {
                                  const today = new Date();
                                  today.setHours(0, 0, 0, 0);
                                  const pStart = new Date(tPlan.planned_start);
                                  pStart.setHours(0, 0, 0, 0);
                                  if (pStart < today) {
                                      isLateToStart = true;
                                      lateDays = Math.floor((today.getTime() - pStart.getTime()) / (1000 * 60 * 60 * 24));
                                  }
                              }

                              if (isLateToStart) {
                                 badgeLine1 = "🔴 เริ่มงานช้า!";
                                 const pStartStr = new Date(tPlan.planned_start).toLocaleDateString('th-TH', { month: 'short', day: 'numeric' });
                                 badgeLine2 = `แผน: ${pStartStr}`;
                                 badgeColorClass = "bg-rose-600/95";
                              } else {
                                 badgeLine1 = "⚪ ยังไม่เริ่ม";
                                 if (tPlan?.planned_start) {
                                    const pStart = new Date(tPlan.planned_start).toLocaleDateString('th-TH', { month: 'short', day: 'numeric' });
                                    badgeLine2 = `รอ ${pStart}`;
                                 } else {
                                    badgeLine2 = "-";
                                 }
                                 badgeColorClass = "bg-slate-700/95";
                              }
                           }

                           return (
                             <div key={`badge-${plotId}`} className="absolute pointer-events-none z-[80]" style={{ left: `${(bounds.minX / gridCols) * 100}%`, top: `${(bounds.minY / gridRows) * 100}%`, width: `${(w / gridCols) * 100}%`, height: `${(h / gridRows) * 100}%` }}>
                                <div 
                                  onClick={() => handlePlotClick(plotInfo)} 
                                  className="absolute -bottom-3 sm:-bottom-4 left-1/2 -translate-x-1/2 flex flex-col rounded-md overflow-hidden shadow-lg border border-white/20 transition-transform hover:scale-110 pointer-events-auto cursor-pointer"
                                  title="คลิกเพื่อเข้าห้องแชทของงานนี้"
                                >
                                   <div className={`flex flex-col items-center justify-center text-white font-bold px-1.5 sm:px-2 py-0.5 sm:py-1 ${badgeColorClass} min-w-[50px] sm:min-w-[60px] max-w-[80px]`}>
                                      <span className="text-[7px] sm:text-[8px] whitespace-nowrap">{badgeLine1}</span>
                                      {badgeLine2 && <span className="text-[6px] sm:text-[7px] text-white/80 whitespace-nowrap leading-tight mt-[1px]">{badgeLine2}</span>}
                                   </div>
                                   <div className="w-full h-[2px] sm:h-[3px] bg-slate-300">
                                      <div className={`h-full ${currentProgress === 100 ? 'bg-emerald-400' : 'bg-amber-400'}`} style={{width: `${currentProgress}%`}}></div>
                                   </div>
                                </div>
                             </div>
                           );
                         })}
                       </div>
                     </div>
                   );
                 })()}
                   </div>

                   <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 sm:mb-6 mt-8 sm:mt-12 gap-3 sm:gap-4">
                      <h3 className="font-bold text-xl tracking-tight sm:text-3xl text-[#1d1d1f] italic uppercase">Plot Directory</h3>
                      <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 w-full sm:w-auto">
                        <div className="relative flex-1 sm:w-64"><Search className="absolute left-3 sm:left-4 top-1/2 -translate-y-1/2 text-slate-400 sm:w-[18px] sm:h-[18px]" size={14}/><input type="text" placeholder="ค้นหาแปลง (เช่น A-01)" value={searchPlot} onChange={(e) => setSearchPlot(e.target.value)} className="w-full bg-white border border-black/5 rounded-lg sm:rounded-xl pl-9 sm:pl-11 pr-3 sm:pr-4 py-2 sm:py-3.5 text-xs sm:text-sm font-bold outline-none focus:border-blue-500 text-[#1d1d1f] shadow-sm" /></div>
                        {currentUserRole !== 'Foreman' && (
                           <div className="relative flex-1 sm:w-64"><Filter className="absolute left-3 sm:left-4 top-1/2 -translate-y-1/2 text-slate-400 sm:w-[18px] sm:h-[18px]" size={14}/><select value={filterForeman} onChange={(e) => setFilterForeman(e.target.value)} className="w-full bg-white border border-black/5 rounded-lg sm:rounded-xl pl-9 sm:pl-11 pr-3 sm:pr-4 py-2 sm:py-3.5 text-xs sm:text-sm font-bold outline-none focus:border-blue-500 text-[#1d1d1f] appearance-none shadow-sm cursor-pointer"><option value="">โฟร์แมนทั้งหมด</option>{foremenList.map((f: any) => <option key={f.id} value={f.username}>{f.username}</option>)}</select></div>
                        )}
                      </div>
                   </div>
                   
                   <div className={`grid gap-4 sm:gap-6 ${isMobileLayout ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-4'}`}>
                        {displayPlots.map((plot: any) => {
                        // 🌟 ดึงข้อมูล Status ของแปลงนั้นๆ เพื่อเอา % แผนงาน (planned) และ % งานจริง (actual) 🌟
                        const statusInfo = plotStatusCache[plot.id] || { actual: 0, planned: 0, status: 'none' };
                        
                        // 🌟 หางานล่าสุดที่มีการอัปเดตของการ์ดแปลงนี้
                        const latestUpdate = historyIndex.latestByPlot.get(plot.id);
                        const latestTask = latestUpdate ? taskIndex.byId.get(latestUpdate.task_template_id) : null;
                        const latestTaskStr = latestTask ? `${latestTask.task_name} (${latestUpdate.progress}%)` : 'ยังไม่มีงานอัปเดต';

                        return (
                          <div key={plot.id} onClick={() => handlePlotClick(plot)} className="relative group w-full bg-white p-4 sm:p-8 rounded-xl sm:rounded-[2.5rem] border border-black/5 text-left hover:border-blue-500 hover:shadow-xl hover:-translate-y-1 transition-all flex flex-col justify-between h-full cursor-pointer">
                           {/* 🌟 ปุ่มลบแปลงบ้าน (เห็นเฉพาะ Admin) 🌟 */}
                            {isAdmin && (
                              <button onClick={(e) => { e.stopPropagation(); handleDeletePlot(plot.id); }} className="absolute top-3 right-3 sm:top-5 sm:right-5 p-1.5 sm:p-2 bg-rose-50 text-rose-500 rounded-lg opacity-0 group-hover:opacity-100 hover:bg-rose-500 hover:text-white transition-all z-20 shadow-sm" title="ลบแปลงนี้">
                                <Trash2 size={16} />
                              </button>
                            )} 
                            {/* 🌟 เพิ่มปุ่มแก้ไข (ใหม่) วางไว้ทางซ้ายของปุ่มลบเล็กน้อย */}
                            {isAdmin && (
                              <button onClick={(e) => { e.stopPropagation(); handleEditPlot(plot); }} className="absolute top-3 right-12 sm:top-5 sm:right-16 p-1.5 sm:p-2 bg-blue-50 text-blue-500 rounded-lg opacity-0 group-hover:opacity-100 hover:bg-blue-500 hover:text-white transition-all z-20 shadow-sm" title="แก้ไขแปลงนี้">
                                <Settings size={16} />
                              </button>
                            )}
                            {/* 🌟 ปุ่มมาร์กแปลง (Highlight) วางซ้ายสุด */}
                            {isAdmin && handleMarkPlot && (
                              <button onClick={(e) => { e.stopPropagation(); handleMarkPlot(plot); }} className="absolute top-3 right-20 sm:top-5 sm:right-28 p-1.5 sm:p-2 bg-indigo-50 text-indigo-500 rounded-lg opacity-0 group-hover:opacity-100 hover:bg-indigo-500 hover:text-white transition-all z-20 shadow-sm" title="มาร์กแปลงนี้ (Highlight)">
                                <Flag size={16} />
                              </button>
                            )}
                            {/* ส่วนหัวของการ์ด: จัดเลขแปลง + ปุ่มโอน + ป้ายสถานะให้กว้างขวางไม่บีบอัด */}
                            <div className="flex justify-between items-start w-full mb-2 sm:mb-3 gap-2">
                              {/* 🌟 แสดง Banner การมาร์ก (Highlight) */}
                              {plot.highlight_color && (
                                <div className={`absolute top-0 left-0 w-full text-center py-1 sm:py-1.5 rounded-t-xl sm:rounded-t-[2.5rem] font-bold text-[10px] sm:text-xs text-white z-10 shadow-sm flex items-center justify-center gap-1.5
                                  ${plot.highlight_color === 'red' ? 'bg-rose-500' : ''}
                                  ${plot.highlight_color === 'orange' ? 'bg-orange-500' : ''}
                                  ${plot.highlight_color === 'yellow' ? 'bg-yellow-400 text-slate-800' : ''}
                                  ${plot.highlight_color === 'green' ? 'bg-emerald-500' : ''}
                                  ${plot.highlight_color === 'blue' ? 'bg-blue-500' : ''}
                                  ${plot.highlight_color === 'purple' ? 'bg-purple-500' : ''}
                                  ${plot.highlight_color === 'pink' ? 'bg-pink-500' : ''}
                                `}>
                                  <Flag size={12} /> {plot.highlight_note || 'มีการมาร์กแปลงนี้'}
                                </div>
                              )}

                              <div className={`flex flex-col gap-1.5 min-w-0 flex-1 ${plot.highlight_color ? 'mt-4 sm:mt-5' : ''}`}>
                                <div className="flex items-center gap-2.5 flex-wrap">
                                  <h3 className="${isMobileLayout ? 'text-2xl' : 'text-3xl sm:text-4xl'} font-black text-[#1d1d1f] tracking-tight leading-none">
                                    {plot.plot_name || plot.id}
                                  </h3>
                                  {isAdmin && handleTogglePlotCompleted && (
                                    <button 
                                      onClick={(e) => { e.stopPropagation(); handleTogglePlotCompleted(plot.id, !!plot.is_completed, statusInfo.actual, !!plot.has_customer); }} 
                                      className={`py-1 px-2.5 rounded-lg text-[10px] sm:text-xs font-bold transition-all border shrink-0 cursor-pointer ${
                                        plot.is_completed ? 'bg-emerald-50 text-emerald-600 border-emerald-200 hover:bg-emerald-100' : 'bg-[#f5f5f7] text-[#86868b] border-slate-200 hover:bg-slate-200'
                                      }`}
                                      title={plot.is_completed ? 'คลิกเพื่อเปลี่ยนเป็นพร้อมโอน' : 'คลิกเพื่อบันทึกโอนแล้ว'}
                                    >
                                      🔑 {plot.is_completed ? 'โอนแล้ว' : 'พร้อมโอน'}
                                    </button>
                                  )}
                                </div>

                                <div className="flex gap-1.5 items-center flex-wrap pt-0.5">
                                  {(plot.is_completed || plot.sale_status === 'transferred' || statusInfo.status === 'transferred') && (
                                    <span className="bg-amber-500 text-white text-[10px] px-2 py-0.5 rounded-full font-bold shadow-2xs" title="โอนกรรมสิทธิ์แล้ว / สร้างเสร็จพร้อมโอน">
                                      🔑 โอนแล้ว
                                    </span>
                                  )}
                                  {plot.has_customer && (
                                    <span className="bg-blue-500 text-white text-[10px] px-2 py-0.5 rounded-full font-bold shadow-2xs" title="มีลูกค้าจองแล้ว">
                                      👤 จองแล้ว
                                    </span>
                                  )}
                                  {(plot.current_tenant_name || plot.rental_program || plot.sale_status === "Rented") && (
                                    <span className="bg-teal-600 text-white text-[10px] px-2 py-0.5 rounded-full font-bold shadow-2xs flex items-center gap-1" title={`บ้านเช่า (มีผู้พักอาศัย)${plot.current_tenant_name ? `: ${plot.current_tenant_name}` : ""}`}>
                                      🏷️ บ้านเช่า {plot.current_tenant_name ? `(${plot.current_tenant_name})` : ""}
                                    </span>
                                  )}
                                  {/* 🎁 ป้ายของแถมในการ์ด */}
                                  {(() => {
                                     const cardPromos = getPlotPromotions(plot);
                                     if (cardPromos.length === 0) return null;
                                     const installedCount = cardPromos.filter((p: any) => p.status === 'installed').length;
                                     const isAllInstalled = installedCount === cardPromos.length;
                                     return (
                                        <button
                                           type="button"
                                           onClick={(e) => {
                                              e.stopPropagation();
                                              setSelectedPromoPlot(plot);
                                           }}
                                           className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-bold shadow-2xs border transition-transform hover:scale-105 cursor-pointer ${
                                              isAllInstalled 
                                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                                : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                                           }`}
                                           title="คลิกเพื่อดูรายการของแถมทั้งหมด (ฝ่ายขายบันทึกไว้)"
                                        >
                                           <span>🎁</span>
                                           <span>ของแถม {cardPromos.length} รายการ</span>
                                           <span className="text-[9px] opacity-80">({installedCount}/{cardPromos.length} ติดตั้งแล้ว)</span>
                                        </button>
                                     );
                                  })()}
                                  <MeterStatusBadges plot={plot} size="sm" interactive={false} />
                                </div>
                              </div>

                              <span className={`text-[9px] sm:text-[11px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap shrink-0 shadow-2xs ${
                                statusInfo.status === 'delayed' ? 'bg-rose-100 text-rose-700 border border-rose-200' :
                                statusInfo.status === 'completed' ? 'bg-emerald-100 text-emerald-700 border border-emerald-200' :
                                statusInfo.status === 'ahead' ? 'bg-indigo-100 text-indigo-700 border border-indigo-200' :
                                statusInfo.status === 'on-track' ? 'bg-blue-100 text-blue-700 border border-blue-200' :
                                'bg-[#f5f5f7] text-[#86868b] border border-slate-200'
                              }`}>
                                {statusInfo.label}
                              </span>
                            </div>

                            <div className={`${isMobileLayout ? 'text-[9px]' : 'text-base'} font-bold text-[#86868b] mb-1 sm:mb-3 flex items-center gap-1.5`}><HardHat size={isMobileLayout ? 12 : 18} className="text-orange-500" /> {plot.foreman || 'ไม่ระบุ'}</div>
                            <p className={`${isMobileLayout ? 'text-[8px]' : 'text-xs'} text-slate-400 font-bold uppercase tracking-wider mb-2 sm:mb-3`}>{plot.type}</p>
                            
                            {/* 🌟 กล่องแสดงงานล่าสุดของการ์ด */}
                            <div className="bg-blue-50/50 border border-blue-100 rounded-lg p-2 sm:p-3 mb-3 sm:mb-4 flex items-center gap-2">
                               <Activity size={isMobileLayout ? 12 : 16} className="text-blue-500 shrink-0"/>
                               <div className="min-w-0 flex-1">
                                  <p className="text-[8px] sm:text-[10px] text-slate-400 font-bold uppercase">อัปเดตล่าสุด</p>
                                  <p className="text-[10px] sm:text-xs font-bold text-blue-700 truncate">{latestTaskStr}</p>
                               </div>
                            </div>
                            
                            {/* 🌟 ส่วนแถบ Progress: แบ่งเป็น Plan และ Actual 🌟 */}
                            
                            {/* 🌟 ส่วนแถบ Progress: แบ่งเป็น Plan และ Actual 🌟 */}
                            <div className="w-full mt-auto space-y-2 sm:space-y-4">
                              
                              {/* แถบ Plan (แผนงาน) */}
                              <div>
                                <div className={`flex items-center justify-between font-bold ${isMobileLayout ? 'text-[8px]' : 'text-[10px] sm:text-xs'} mb-1 sm:mb-1.5`}>
                                  <span className="text-slate-400 uppercase tracking-widest">Plan (แผน)</span>
                                  <span className="text-[#86868b]">{statusInfo.planned}%</span>
                                </div>
                                <div className="h-1.5 sm:h-2.5 bg-[#f5f5f7] rounded-full overflow-hidden">
                                  <div className="h-full bg-slate-300 transition-all duration-500" style={{width: `${statusInfo.planned}%`}}></div>
                                </div>
                              </div>

                              {/* แถบ Actual (งานจริง) */}
                              <div>
                                <div className={`flex items-center justify-between font-bold ${isMobileLayout ? 'text-[8px]' : 'text-[10px] sm:text-xs'} mb-1 sm:mb-1.5`}>
                                  <span className="text-slate-400 uppercase tracking-widest">Actual (จริง)</span>
                                  <span className={`${statusInfo.status === 'delayed' ? 'text-rose-500' : 'text-blue-600'} ${isMobileLayout ? 'text-sm' : 'text-lg'}`}>{statusInfo.actual}%</span>
                                </div>
                                <div className="h-1.5 sm:h-2.5 bg-[#f5f5f7] rounded-full overflow-hidden">
                                  <div className={`h-full transition-all duration-500 ${statusInfo.status === 'delayed' ? 'bg-rose-500' : 'bg-blue-500'}`} style={{width: `${statusInfo.actual}%`}}></div>
                                </div>
                              </div>

                            </div>
                            
                                 {/* ไอคอนจอบสีเหลืองในการ์ด (ผมปรับให้อยู่ตรงกลางบนเหมือนกันเพื่อความสวยงามครับ) */}

                            {plotsActiveToday.has(plot.id) && !isEditMapMode && ( 
<div className="absolute -top-2 left-1/2 -translate-x-1/2 sm:-top-3 bg-yellow-400 text-slate-900 rounded-full p-1 sm:p-1.5 shadow-sm sm:shadow-md animate-bounce border-2 border-white" title="มีการทำงานในแปลงนี้วันนี้">
                                  <Pickaxe size={isMobileLayout ? 12 : 16} />
                              </div> 
                            )}

                            {/* 🟣 ไอคอนจอบสีม่วงในการ์ด (งานตรวจรับมอบบ้านวันนี้) */}
                            {plotsHandoverActiveToday?.has(plot.id) && !isEditMapMode && ( 
                              <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 sm:-bottom-3 bg-purple-600 text-white rounded-full p-1 sm:p-1.5 shadow-sm sm:shadow-md animate-bounce border-2 border-white" title="มีการอัปเดตงานตรวจรับมอบบ้านในแปลงนี้วันนี้">
                                  <Pickaxe size={isMobileLayout ? 12 : 16} />
                              </div> 
                            )}
                          </div>
                        );
                      })}
                   </div>
                  </div>
                )}

                {/* 🎁 Read-Only Promotions Modal สำหรับฝ่ายก่อสร้างดูรายการของแถม */}
                {selectedPromoPlot && (
                  <div 
                    className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in"
                    onClick={() => setSelectedPromoPlot(null)}
                  >
                    <div 
                      className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 animate-in zoom-in-95"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* Header */}
                      <div className="bg-gradient-to-r from-amber-500 to-amber-600 px-5 py-4 text-white flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center text-lg">
                            🎁
                          </div>
                          <div>
                            <h3 className="font-black text-base sm:text-lg leading-tight">
                              รายการของแถม · แปลง {selectedPromoPlot.plot_name || selectedPromoPlot.id}
                            </h3>
                            <p className="text-[11px] text-amber-100 font-bold flex items-center gap-1.5 mt-0.5">
                              <span>🔒 ฝ่ายก่อสร้างดูอย่างเดียว (Read-Only)</span>
                              <span>•</span>
                              <span>บันทึกโดยฝ่ายขาย</span>
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedPromoPlot(null)}
                          className="text-white/80 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          <X size={20} />
                        </button>
                      </div>

                      {/* Content */}
                      <div className="p-5 max-h-[70vh] overflow-y-auto space-y-3">
                        {(() => {
                          const promos = getPlotPromotions(selectedPromoPlot);
                          if (promos.length === 0) {
                            return (
                              <div className="py-8 text-center text-slate-400">
                                <Gift className="w-12 h-12 mx-auto mb-2 text-slate-300" />
                                <p className="font-bold text-sm">ไม่มีรายการของแถมที่ต้องติดตั้งในแปลงนี้</p>
                                <p className="text-xs text-slate-400 mt-1">(หากเป็นส่วนลดเงินสด จะไม่แสดงในหน้านี้)</p>
                              </div>
                            );
                          }

                          const installedCount = promos.filter((p: any) => p.status === 'installed').length;
                          const deliveredCount = promos.filter((p: any) => p.status === 'delivered').length;
                          const pendingCount = promos.filter((p: any) => p.status === 'pending' || !p.status).length;

                          return (
                            <>
                              {/* Summary stat cards */}
                              <div className="grid grid-cols-3 gap-2 text-center">
                                <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                                  <span className="text-[10px] font-bold text-slate-500 block uppercase">ทั้งหมด</span>
                                  <span className="text-lg font-black text-slate-800">{promos.length}</span>
                                </div>
                                <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                                  <span className="text-[10px] font-bold text-amber-700 block uppercase">รอติดตั้ง</span>
                                  <span className="text-lg font-black text-amber-700">{pendingCount + deliveredCount}</span>
                                </div>
                                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                                  <span className="text-[10px] font-bold text-emerald-700 block uppercase">ติดตั้งแล้ว</span>
                                  <span className="text-lg font-black text-emerald-700">{installedCount}</span>
                                </div>
                              </div>

                              {/* Items List */}
                              <div className="space-y-2 pt-2">
                                <p className="text-xs font-black text-slate-700 uppercase tracking-wider">
                                  รายละเอียดของแถมแต่ละชิ้น:
                                </p>
                                {promos.map((item: any, idx: number) => {
                                  const isInstalled = item.status === 'installed';
                                  const isDelivered = item.status === 'delivered';

                                  return (
                                    <div 
                                      key={item.id || idx}
                                      className="p-3 rounded-xl border border-slate-200 bg-white hover:border-amber-300 transition-colors shadow-2xs flex items-start justify-between gap-3"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                          <span className="font-black text-sm text-slate-800">{item.item_name}</span>
                                          {item.quantity > 1 && (
                                            <span className="text-[10px] font-black bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">
                                              x{item.quantity}
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 font-bold">
                                          <span className="bg-slate-100 px-2 py-0.5 rounded text-[10px] text-slate-600">
                                            {item.category || 'ทั่วไป'}
                                          </span>
                                          {item.remarks && (
                                            <span className="italic text-slate-400 truncate max-w-[200px]" title={item.remarks}>
                                              หมายเหตุ: {item.remarks}
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      <div className="shrink-0 text-right">
                                        {isInstalled ? (
                                          <span className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-700 bg-emerald-100 border border-emerald-300 px-2.5 py-1 rounded-full shadow-2xs">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> ติดตั้งแล้ว
                                          </span>
                                        ) : isDelivered ? (
                                          <span className="inline-flex items-center gap-1 text-[10px] font-black text-blue-700 bg-blue-100 border border-blue-300 px-2.5 py-1 rounded-full shadow-2xs">
                                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span> ของมาส่งแล้ว
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 text-[10px] font-black text-amber-700 bg-amber-100 border border-amber-300 px-2.5 py-1 rounded-full shadow-2xs">
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span> รอดำเนินการ
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          );
                        })()}
                      </div>

                      {/* Footer */}
                      <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-between items-center text-xs">
                        <span className="text-slate-400 font-bold text-[11px]">
                          *หากต้องการเปลี่ยนแปลงสถานะ กรุณาแจ้งฝ่ายขาย
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedPromoPlot(null)}
                          className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl shadow-xs transition-colors cursor-pointer"
                        >
                          ปิดหน้าต่าง
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* 📏 หน้าต่างระบุระยะระหว่างบ่อพัก (Center-to-Center) + ทิศทางน้ำไหล พร้อมคำนวณหักครึ่งบ่อ & แบบ 1B สด */}
                {editingSpan && (onSetDrainageSpanDistance || onSetDrainageSpanFlow) && (
                  <div
                    className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
                    onClick={() => setEditingSpanId(null)}
                  >
                    <div
                      className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="bg-teal-800 px-5 py-3.5 text-white flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Ruler size={18} />
                          <div>
                            <h3 className="font-black text-sm sm:text-base leading-tight">
                              ระยะ & ทิศน้ำไหล · {editingSpan.label}
                            </h3>
                            <p className="text-[11px] text-teal-100 font-semibold">
                              {DRAINAGE_PIPE_META[editingSpan.pipeSpec].label}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditingSpanId(null)}
                          className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10"
                        >
                          <X size={18} />
                        </button>
                      </div>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = spanDistanceInput.trim();
                          if (onSetDrainageSpanDistance) {
                            if (!trimmed) {
                              onSetDrainageSpanDistance(editingSpan.edgeCellIds, editingSpan.anchorCellId, null);
                            } else {
                              const parsed = Number(trimmed);
                              if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 5000) return;
                              onSetDrainageSpanDistance(editingSpan.edgeCellIds, editingSpan.anchorCellId, Math.round(parsed * 100) / 100);
                            }
                          }
                          if (onSetDrainageSpanFlow) {
                            onSetDrainageSpanFlow(editingSpan.edgeCellIds, editingSpan.anchorCellId, spanFlowInput);
                          }
                          setEditingSpanId(null);
                        }}
                        className="p-5 space-y-4"
                      >
                        {onSetDrainageSpanFlow && (
                          <div>
                            <span className="block text-xs font-bold text-slate-700 mb-1.5">
                              ทิศทางลูกศรน้ำไหล (ค่าเริ่มต้นไหลเข้าบ่อตรวจคุณภาพน้ำอัตโนมัติ)
                            </span>
                            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="เลือกทิศทางน้ำไหล">
                              <button
                                type="button"
                                aria-pressed={spanFlowInput === 'none'}
                                onClick={() => setSpanFlowInput('none')}
                                className={`rounded-xl border px-2 py-2 text-[11px] font-bold transition-all ${
                                  spanFlowInput === 'none'
                                    ? 'border-emerald-700 bg-emerald-700 text-white shadow-xs'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                                }`}
                              >
                                อัตโนมัติ (ไป WQ)
                              </button>
                              <button
                                type="button"
                                aria-pressed={spanFlowInput === 'forward'}
                                onClick={() => setSpanFlowInput('forward')}
                                className={`rounded-xl border px-2 py-2 text-[11px] font-bold transition-all ${
                                  spanFlowInput === 'forward'
                                    ? 'border-sky-700 bg-sky-600 text-white shadow-xs'
                                    : 'border-sky-200 bg-sky-50 text-sky-900 hover:bg-sky-100'
                                }`}
                              >
                                {editingSpan.forwardLabel}
                              </button>
                              <button
                                type="button"
                                aria-pressed={spanFlowInput === 'reverse'}
                                onClick={() => setSpanFlowInput('reverse')}
                                className={`rounded-xl border px-2 py-2 text-[11px] font-bold transition-all ${
                                  spanFlowInput === 'reverse'
                                    ? 'border-sky-700 bg-sky-600 text-white shadow-xs'
                                    : 'border-sky-200 bg-sky-50 text-sky-900 hover:bg-sky-100'
                                }`}
                              >
                                {editingSpan.reverseLabel}
                              </button>
                            </div>
                          </div>
                        )}

                        <div>
                          <label htmlFor="drainage-span-distance-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                            ระยะกึ่งกลางบ่อถึงกึ่งกลางบ่อ (เมตร)
                          </label>
                          <input
                            id="drainage-span-distance-input"
                            type="number"
                            step="0.01"
                            min="0.01"
                            max="5000"
                            autoFocus
                            value={spanDistanceInput}
                            onChange={(e) => setSpanDistanceInput(e.target.value)}
                            placeholder="เช่น 12.00 หรือ 12.50"
                            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-base font-bold text-slate-900 outline-none focus:border-teal-600 focus:bg-white"
                          />
                        </div>

                        {(() => {
                          const val = Number(spanDistanceInput);
                          const isValid = spanDistanceInput.trim() !== '' && Number.isFinite(val) && val > 0;
                          const net = isValid ? Math.max(0, Math.round((val - editingSpan.deductionM) * 100) / 100) : null;
                          const sections = net !== null ? calculatePipeSections1B(net) : null;
                          return (
                            <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs space-y-1">
                              <div className="flex justify-between text-slate-600">
                                <span>หักครึ่งบ่อพัก ({editingSpan.start.manholeCode ? `${editingSpan.start.manholeCode}: -${editingSpan.start.halfWidthDeductM.toFixed(2)}` : 'ปลายท่อ: 0'}{editingSpan.end.manholeCode ? ` / ${editingSpan.end.manholeCode}: -${editingSpan.end.halfWidthDeductM.toFixed(2)}` : ' / ปลายท่อ: 0'}):</span>
                                <strong className="text-slate-800">-{editingSpan.deductionM.toFixed(2)} ม.</strong>
                              </div>
                              <div className="flex justify-between text-slate-700">
                                <span>ความยาวท่อสุทธิ:</span>
                                <strong className="text-teal-900">{net !== null ? `${net.toFixed(2)} เมตร` : '-'}</strong>
                              </div>
                              <div className="flex justify-between text-slate-800 pt-1 border-t border-teal-200">
                                <span className="font-bold">จำนวนท่อน (แบบ 1B · เศษ ≤ 0.50 = ครึ่งท่อน):</span>
                                <strong className="text-sm font-black text-teal-950">{sections !== null ? `${sections} ท่อน` : '-'}</strong>
                              </div>
                            </div>
                          );
                        })()}

                        <div className="flex items-center justify-between gap-2 pt-1">
                          {editingSpan.distanceM !== null && onSetDrainageSpanDistance ? (
                            <button
                              type="button"
                              onClick={() => {
                                onSetDrainageSpanDistance(editingSpan.edgeCellIds, editingSpan.anchorCellId, null);
                                setEditingSpanId(null);
                              }}
                              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                            >
                              ล้างระยะ
                            </button>
                          ) : <span />}
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingSpanId(null)}
                              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                            >
                              ยกเลิก
                            </button>
                            <button
                              type="submit"
                              className="rounded-xl bg-teal-700 hover:bg-teal-800 px-5 py-2 text-xs font-bold text-white shadow-xs"
                            >
                              บันทึกระยะ
                            </button>
                          </div>
                        </div>
                      </form>
                    </div>
                  </div>
                )}

                <WeeklyProgressReportModal
                  isOpen={isWeeklyReportOpen}
                  onClose={() => setIsWeeklyReportOpen(false)}
                  selectedProject={selectedProject}
                  plots={plots}
                  houseTypes={houseTypes}
                  foremenList={foremenList}
                  assignments={assignments}
                  taskTemplates={taskTemplates}
                  allUpdatesRecord={allUpdatesRecord}
                  getPlotOverallStatus={getPlotOverallStatus}
                  onSelectPlot={(plot) => {
                    setIsWeeklyReportOpen(false);
                    setSelectedPlot(plot);
                    setView('house-detail');
                  }}
                />
    </>
  );
}

export default React.memo(MapVisualizer);
