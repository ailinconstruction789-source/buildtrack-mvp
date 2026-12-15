'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { appConfirm } from '@/lib/ui/appDialog';
import {
  ArrowLeft, Building, Flag, Loader2, PlusCircle, RefreshCw, Save, Trash2, X,
} from 'lucide-react';
import MapVisualizer from '@/components/MapVisualizer';
import {
  DEFAULT_DEMO_COLS,
  DEFAULT_DEMO_ROWS,
  MAX_DEMO_COLS,
  MAX_DEMO_ROWS,
  MIN_DEMO_GRID,
  createDemoLayoutFromProduction,
  createDemoProject,
  createEmptyDemoLayout,
  createStarter10PlotsLayout,
  deleteDemoProject,
  isDemoAccessError,
  listDemoProjects,
  saveDemoProject,
  type DemoGridCell,
  type DemoLayout,
  type DemoPlot,
  type DemoPlotStatus,
  type DemoProject,
  type DrainageFlowDir,
  type DrainagePipeSpec,
  type ManholeSpec,
  type SidewalkWidthM,
} from '@/lib/demoProjects';

interface ReferenceProject {
  name: string;
  layout_data?: unknown;
}

interface ReferenceHouseType {
  id: string;
  type_name?: string;
  name?: string;
  floor_count?: number | null;
  is_infrastructure?: boolean;
}

interface ReferenceForeman {
  id: string | number;
  username: string;
}

interface Props {
  isAdmin: boolean;
  onBack: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  isMobileLayout?: boolean;
  currentUserRole?: string;
  referenceProjects?: ReferenceProject[];
  referencePlots?: Array<Record<string, unknown>>;
  houseTypes?: ReferenceHouseType[];
  foremenList?: ReferenceForeman[];
}

const HIGHLIGHT_OPTIONS: ReadonlyArray<{ value: string; label: string; dot: string }> = [
  { value: '', label: 'ไม่มาร์กสี', dot: 'bg-slate-200' },
  { value: 'red', label: 'แดง', dot: 'bg-rose-500' },
  { value: 'orange', label: 'ส้ม', dot: 'bg-orange-500' },
  { value: 'yellow', label: 'เหลือง', dot: 'bg-yellow-400' },
  { value: 'green', label: 'เขียว', dot: 'bg-emerald-500' },
  { value: 'blue', label: 'น้ำเงิน', dot: 'bg-blue-500' },
  { value: 'purple', label: 'ม่วง', dot: 'bg-purple-500' },
  { value: 'pink', label: 'ชมพู', dot: 'bg-pink-500' },
];

const STATUS_OPTIONS: ReadonlyArray<{ value: DemoPlotStatus; label: string }> = [
  { value: 'none', label: 'รอดำเนินการ' },
  { value: 'on-track', label: 'ตามแผน' },
  { value: 'ahead', label: 'เร็วกว่าแผน' },
  { value: 'delayed', label: 'ล่าช้ากว่าแผน' },
  { value: 'completed', label: 'เสร็จสมบูรณ์ (100%)' },
  { value: 'ready_for_sale', label: 'พร้อมขาย/รอโอน' },
  { value: 'transferred', label: 'โอนกรรมสิทธิ์แล้ว' },
];

function computePlotStatus(plot: DemoPlot | undefined) {
  if (!plot) {
    return { actual: 0, planned: 0, status: 'none', label: 'รอดำเนินการ', colors: 'bg-white border-slate-300 text-slate-500' };
  }
  const actual = Number(plot.progress) || 0;
  const planned = Number(plot.planned) || 0;

  if (plot.is_completed || plot.sale_status === 'transferred' || plot.status === 'transferred') {
    return {
      actual,
      planned,
      status: 'transferred',
      label: 'โอนกรรมสิทธิ์แล้ว',
      colors: 'bg-amber-100/90 border-amber-500 text-amber-800 shadow-[0_0_10px_rgba(245,158,11,0.3)]',
    };
  }
  if (plot.sale_status === 'ready_for_sale' || plot.status === 'ready_for_sale') {
    return {
      actual,
      planned,
      status: 'ready_for_sale',
      label: 'พร้อมขาย/รอโอน',
      colors: 'bg-cyan-50 border-cyan-500 text-cyan-800',
    };
  }
  if (plot.status === 'completed' || actual >= 100) {
    return { actual, planned, status: 'completed', label: 'เสร็จสมบูรณ์', colors: 'bg-emerald-50 border-emerald-500 text-emerald-800' };
  }
  if (plot.status === 'delayed') {
    return { actual, planned, status: 'delayed', label: 'ล่าช้ากว่าแผน', colors: 'bg-rose-100/90 border-rose-500 text-rose-800' };
  }
  if (plot.status === 'ahead') {
    return { actual, planned, status: 'ahead', label: 'เร็วกว่าแผน', colors: 'bg-indigo-100/90 border-indigo-500 text-indigo-800' };
  }
  if (plot.status === 'on-track') {
    return { actual, planned, status: 'on-track', label: 'ตามแผน', colors: 'bg-blue-100/90 border-blue-500 text-blue-800' };
  }
  return { actual, planned, status: 'none', label: 'รอดำเนินการ', colors: 'bg-white/90 border-slate-300 text-slate-500' };
}

function clampGridInput(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

/** Separate Admin-only sandbox reusing the production MapVisualizer without writing to real projects/plots. */
export default function AdminDemoProjects({
  isAdmin,
  onBack,
  onDirtyChange,
  isMobileLayout = false,
  currentUserRole = 'Admin',
  referenceProjects = [],
  referencePlots = [],
  houseTypes = [],
  foremenList = [],
}: Props) {
  const [projects, setProjects] = useState<DemoProject[]>([]);
  const [selected, setSelected] = useState<DemoProject | null>(null);
  const [layout, setLayout] = useState<DemoLayout | null>(null);
  const [newProjectName, setNewProjectName] = useState('');
  const [cloneSourceName, setCloneSourceName] = useState('__starter_10__');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dirty, setDirty] = useState(false);

  // MapVisualizer editor states (matching production app/page.tsx)
  const [isEditMapMode, setIsEditMapMode] = useState(false);
  const [mapZoom, setMapZoom] = useState(1);
  const [mapTool, setMapTool] = useState('plot');
  const [sidewalkWidth, setSidewalkWidth] = useState<SidewalkWidthM>(0.85);
  const [drainagePipeSpec, setDrainagePipeSpec] = useState<DrainagePipeSpec>('rcp-40-std');
  const [manholeSpec, setManholeSpec] = useState<ManholeSpec>('mh-070');
  const [mapSelectedPlot, setMapSelectedPlot] = useState('');
  const [isDrawing, setIsDrawing] = useState(false);
  const [lastDrawCell, setLastDrawCell] = useState<{ x: number; y: number } | null>(null);
  const [searchTask, setSearchTask] = useState('');
  const [searchPlot, setSearchPlot] = useState('');
  const [filterForeman, setFilterForeman] = useState('');

  // Sandbox modals (Add/Edit Plot & Highlight Plot)
  const [plotModalOpen, setPlotModalOpen] = useState(false);
  const [editingPlotId, setEditingPlotId] = useState<string | null>(null);
  const [plotForm, setPlotForm] = useState<{
    plot_name: string;
    house_type_id: string;
    type: string;
    foreman: string;
    status: DemoPlotStatus;
    planned: number;
    progress: number;
    has_customer: boolean;
    is_completed: boolean;
  }>({
    plot_name: '',
    house_type_id: '',
    type: '',
    foreman: '',
    status: 'none',
    planned: 0,
    progress: 0,
    has_customer: false,
    is_completed: false,
  });
  const [markPlotTarget, setMarkPlotTarget] = useState<DemoPlot | null>(null);
  const [markColor, setMarkColor] = useState('');
  const [markNote, setMarkNote] = useState('');

  const epoch = useRef(0);
  const createRequest = useRef<{ key: string; id: string } | null>(null);
  const operation = useRef(false);

  const normalizedHouseTypes = useMemo(
    () => houseTypes.map(item => ({
      ...item,
      name: item.name || item.type_name || '',
      type_name: item.type_name || item.name || '',
    })),
    [houseTypes],
  );

  const houseTypesById = useMemo(() => {
    const map = new Map<string, (typeof normalizedHouseTypes)[number]>();
    for (const item of normalizedHouseTypes) map.set(String(item.id), item);
    return map;
  }, [normalizedHouseTypes]);

  const mapGrid = useMemo(() => layout?.mapGrid ?? [], [layout]);
  const gridCols = layout?.cols ?? DEFAULT_DEMO_COLS;
  const gridRows = layout?.rows ?? DEFAULT_DEMO_ROWS;

  const sandboxPlots = useMemo(() => {
    if (!selected || !layout) return [];
    return layout.plots.map(plot => ({
      ...plot,
      project_name: selected.name,
      progress: plot.progress ?? 0,
    }));
  }, [selected, layout]);

  const sandboxPlotsById = useMemo(() => {
    const map = new Map<string, DemoPlot>();
    for (const plot of layout?.plots ?? []) map.set(String(plot.id), plot);
    return map;
  }, [layout]);

  const displayPlots = useMemo(() => {
    const q = searchPlot.trim().toLowerCase();
    return sandboxPlots.filter(plot => {
      if (q && !String(plot.plot_name || plot.id).toLowerCase().includes(q)) return false;
      if (filterForeman && plot.foreman !== filterForeman) return false;
      return true;
    });
  }, [sandboxPlots, searchPlot, filterForeman]);

  const plotBounds = useMemo(() => {
    const bounds: Record<string, { minX: number; maxX: number; minY: number; maxY: number }> = {};
    for (const cell of mapGrid) {
      if (cell.type !== 'plot' || !cell.plotId) continue;
      const existing = bounds[cell.plotId];
      if (!existing) {
        bounds[cell.plotId] = { minX: cell.x, maxX: cell.x, minY: cell.y, maxY: cell.y };
      } else {
        existing.minX = Math.min(existing.minX, cell.x);
        existing.maxX = Math.max(existing.maxX, cell.x);
        existing.minY = Math.min(existing.minY, cell.y);
        existing.maxY = Math.max(existing.maxY, cell.y);
      }
    }
    return bounds;
  }, [mapGrid]);

  const clearWorkspaceState = useCallback(() => {
    setProjects([]);
    setSelected(null);
    setLayout(null);
    setLoaded(false);
    setDirty(false);
    setIsEditMapMode(false);
    setPlotModalOpen(false);
    setMarkPlotTarget(null);
    createRequest.current = null;
  }, []);

  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    const current = ++epoch.current;
    clearWorkspaceState();
    setError('');
    setNotice('');
    setBusy(false);
    operation.current = false;
    if (!isAdmin) return;
    listDemoProjects()
      .then(rows => {
        if (epoch.current === current) {
          setProjects(rows);
          setLoaded(true);
        }
      })
      .catch(reason => {
        if (epoch.current === current) {
          setError(reason instanceof Error ? reason.message : 'โหลดโครงการ Demo ไม่สำเร็จ');
        }
      });
    return () => {
      epoch.current++;
    };
  }, [isAdmin, clearWorkspaceState]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const mayLeave = useCallback(
    async () => !dirty || (await appConfirm('ผังยังไม่ได้บันทึก ต้องการออกและทิ้งการแก้ไขหรือไม่?')),
    [dirty],
  );

  async function openProject(project: DemoProject) {
    if (busy || !(await mayLeave())) return;
    setSelected(project);
    setLayout(project.layout_data);
    setDirty(false);
    setIsEditMapMode(false);
    setMapZoom(1);
    setMapTool('plot');
    setMapSelectedPlot(project.layout_data.plots[0]?.id ?? '');
    setSearchPlot('');
    setFilterForeman('');
    setSearchTask('');
    setError('');
    setNotice('');
  }

  async function backToProjectList() {
    if (busy || !(await mayLeave())) return;
    setSelected(null);
    setLayout(null);
    setDirty(false);
    setIsEditMapMode(false);
    setPlotModalOpen(false);
    setMarkPlotTarget(null);
    setError('');
    setNotice('');
  }

  async function reload() {
    if (!isAdmin || operation.current || busy || !(await mayLeave())) return;
    operation.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    const current = epoch.current;
    const selectedId = selected?.id;
    try {
      const rows = await listDemoProjects();
      if (epoch.current !== current) return;
      const latest = selectedId ? rows.find(row => row.id === selectedId) ?? null : null;
      setProjects(rows);
      setSelected(latest);
      setLayout(latest ? latest.layout_data : null);
      setLoaded(true);
      setDirty(false);
      setNotice('โหลดข้อมูลโครงการ Demo ล่าสุดแล้ว');
    } catch (reason) {
      if (epoch.current !== current) return;
      if (isDemoAccessError(reason)) clearWorkspaceState();
      setError(reason instanceof Error ? reason.message : 'โหลดโครงการ Demo ไม่สำเร็จ');
    } finally {
      operation.current = false;
      if (epoch.current === current) setBusy(false);
    }
  }

  async function handleCreateProject(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = newProjectName.trim();
    if (!isAdmin || !loaded || operation.current || !trimmed || !(await mayLeave())) return;
    operation.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    const current = epoch.current;
    const reqKey = `${trimmed}::${cloneSourceName}`;
    if (createRequest.current?.key !== reqKey) {
      createRequest.current = { key: reqKey, id: crypto.randomUUID() };
    }
    try {
      let initialLayout = createEmptyDemoLayout();
      if (cloneSourceName === '__starter_10__') {
        initialLayout = createStarter10PlotsLayout(normalizedHouseTypes);
      } else if (cloneSourceName) {
        const sourceProj = referenceProjects.find(p => p.name === cloneSourceName);
        if (sourceProj) {
          const sourcePlots = referencePlots.filter(p => String(p.project_name ?? '') === sourceProj.name);
          initialLayout = createDemoLayoutFromProduction(sourceProj.layout_data, sourcePlots);
        }
      }
      const project = await createDemoProject(trimmed, createRequest.current.id, initialLayout);
      if (epoch.current !== current) return;
      setProjects(rows => [project, ...rows.filter(row => row.id !== project.id)]);
      setSelected(project);
      setLayout(project.layout_data);
      setDirty(false);
      setIsEditMapMode(false);
      setMapZoom(1);
      setMapSelectedPlot(project.layout_data.plots[0]?.id ?? '');
      setNewProjectName('');
      setCloneSourceName('__starter_10__');
      createRequest.current = null;
      setNotice('สร้างโครงการ Demo เรียบร้อยแล้ว');
    } catch (reason) {
      if (epoch.current !== current) return;
      if (isDemoAccessError(reason)) clearWorkspaceState();
      setError(reason instanceof Error ? reason.message : 'สร้างโครงการ Demo ไม่สำเร็จ');
    } finally {
      operation.current = false;
      if (epoch.current === current) setBusy(false);
    }
  }

  async function handleDeleteProject(project: DemoProject, event: React.MouseEvent) {
    event.stopPropagation();
    if (!isAdmin || operation.current || busy) return;
    if (!(await appConfirm(`ต้องการลบโครงการ Demo "${project.name}" หรือไม่?`))) return;
    operation.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    const current = epoch.current;
    try {
      await deleteDemoProject(project);
      if (epoch.current !== current) return;
      setProjects(rows => rows.filter(row => row.id !== project.id));
      if (selected?.id === project.id) {
        setSelected(null);
        setLayout(null);
        setDirty(false);
      }
      setNotice(`ลบโครงการ Demo "${project.name}" แล้ว`);
    } catch (reason) {
      if (epoch.current !== current) return;
      if (isDemoAccessError(reason)) clearWorkspaceState();
      setError(reason instanceof Error ? reason.message : 'ลบโครงการ Demo ไม่สำเร็จ');
    } finally {
      operation.current = false;
      if (epoch.current === current) setBusy(false);
    }
  }

  const handleSaveMap = useCallback(async () => {
    if (!isAdmin || !selected || !layout || operation.current) return;
    if (!dirty) {
      setIsEditMapMode(false);
      return;
    }
    operation.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    const current = epoch.current;
    try {
      const saved = await saveDemoProject(selected, layout);
      if (epoch.current !== current) return;
      setSelected(saved);
      setLayout(saved.layout_data);
      setDirty(false);
      setIsEditMapMode(false);
      setProjects(rows => rows.map(row => (row.id === saved.id ? saved : row)));
      setNotice('บันทึกแผนผัง Demo เรียบร้อยแล้ว');
    } catch (reason) {
      if (epoch.current !== current) return;
      if (isDemoAccessError(reason)) clearWorkspaceState();
      setError(reason instanceof Error ? reason.message : 'บันทึกไม่สำเร็จ การแก้ไขยังอยู่บนหน้าจอ');
    } finally {
      operation.current = false;
      if (epoch.current === current) setBusy(false);
    }
  }, [isAdmin, selected, layout, dirty, clearWorkspaceState]);

  const setGridCols = useCallback((cols: number) => {
    setLayout(prev => {
      if (!prev) return prev;
      const nextCols = clampGridInput(cols, MIN_DEMO_GRID, MAX_DEMO_COLS, prev.cols);
      if (nextCols === prev.cols) return prev;
      const nextGrid = prev.mapGrid.filter(cell => {
        const isRightBoundInclusive =
          cell.type === 'fence-h' || cell.type === 'fence-v' || cell.type === 'infra-h' || cell.type === 'infra-v'
          || cell.type === 'sidewalk-v' || cell.type === 'drainage-v' || cell.type === 'manhole';
        return cell.x <= (isRightBoundInclusive ? nextCols : nextCols - 1);
      });
      return { ...prev, cols: nextCols, mapGrid: nextGrid };
    });
    setDirty(true);
  }, []);

  const setGridRows = useCallback((rows: number) => {
    setLayout(prev => {
      if (!prev) return prev;
      const nextRows = clampGridInput(rows, MIN_DEMO_GRID, MAX_DEMO_ROWS, prev.rows);
      if (nextRows === prev.rows) return prev;
      const nextGrid = prev.mapGrid.filter(cell => {
        const isBottomBoundInclusive =
          cell.type === 'fence-h' || cell.type === 'fence-v' || cell.type === 'infra-h' || cell.type === 'infra-v'
          || cell.type === 'sidewalk-h' || cell.type === 'drainage-h' || cell.type === 'manhole';
        return cell.y <= (isBottomBoundInclusive ? nextRows : nextRows - 1);
      });
      return { ...prev, rows: nextRows, mapGrid: nextGrid };
    });
    setDirty(true);
  }, []);

  const getAdjacency = useCallback(
    (x: number, y: number, type: string, plotId: string | null) => ({
      hasTop: mapGrid.some(c => c.x === x && c.y === y - 1 && c.type === type && (type !== 'plot' || c.plotId === plotId)),
      hasBottom: mapGrid.some(c => c.x === x && c.y === y + 1 && c.type === type && (type !== 'plot' || c.plotId === plotId)),
      hasLeft: mapGrid.some(c => c.x === x - 1 && c.y === y && c.type === type && (type !== 'plot' || c.plotId === plotId)),
      hasRight: mapGrid.some(c => c.x === x + 1 && c.y === y && c.type === type && (type !== 'plot' || c.plotId === plotId)),
    }),
    [mapGrid],
  );

  const isSelectedPlotInfra = useMemo(() => {
    if (!mapSelectedPlot) return false;
    const plot = sandboxPlotsById.get(String(mapSelectedPlot));
    if (!plot?.house_type_id) return false;
    return Boolean(houseTypesById.get(String(plot.house_type_id))?.is_infrastructure);
  }, [mapSelectedPlot, sandboxPlotsById, houseTypesById]);

  const paintCell = useCallback(
    (x: number, y: number) => {
      setLayout(prev => {
        if (!prev) return prev;
        if (x < 0 || x >= prev.cols || y < 0 || y >= prev.rows) return prev;
        const nextType = mapTool as DemoGridCell['type'];
        const filtered = prev.mapGrid.filter(
          c => !((c.type === 'plot' || c.type === 'road' || c.type === 'park') && c.x === x && c.y === y),
        );
        const nextCell: DemoGridCell = {
          id: `${x}-${y}`,
          type: nextType,
          x,
          y,
          ...(mapTool === 'plot' && mapSelectedPlot ? { plotId: mapSelectedPlot } : {}),
        };
        return { ...prev, mapGrid: [...filtered, nextCell] };
      });
      setDirty(true);
      setNotice('');
    },
    [mapTool, mapSelectedPlot],
  );

  const eraseCell = useCallback((x: number, y: number) => {
    setLayout(prev => {
      if (!prev) return prev;
      const nextGrid = prev.mapGrid.filter(
        c => !((c.type === 'plot' || c.type === 'road' || c.type === 'park') && c.x === x && c.y === y),
      );
      if (nextGrid.length === prev.mapGrid.length) return prev;
      return { ...prev, mapGrid: nextGrid };
    });
    setDirty(true);
    setNotice('');
  }, []);

  const toggleEdge = useCallback(
    (prefix: 'fence' | 'infra', dir: 'h' | 'v', x: number, y: number, mode: 'add' | 'erase', plotId?: string | null) => {
      setLayout(prev => {
        if (!prev) return prev;
        if (x < 0 || x > prev.cols || y < 0 || y > prev.rows) return prev;
        const type = `${prefix}-${dir}` as DemoGridCell['type'];
        const id = prefix === 'infra' && plotId ? `infra-${dir}-${x}-${y}-${plotId}` : `${prefix}-${dir}-${x}-${y}`;
        if (mode === 'add') {
          if (prev.mapGrid.some(c => c.id === id)) return prev;
          return {
            ...prev,
            mapGrid: [...prev.mapGrid, { id, type, x, y, ...(prefix === 'infra' && plotId ? { plotId } : {}) }],
          };
        }
        const nextGrid = prev.mapGrid.filter(
          c => !(c.x === x && c.y === y && (c.type === `fence-${dir}` || c.type === `infra-${dir}` || c.type === `sidewalk-${dir}`)),
        );
        if (nextGrid.length === prev.mapGrid.length) return prev;
        return { ...prev, mapGrid: nextGrid };
      });
      setDirty(true);
      setNotice('');
    },
    [],
  );

  const handleSidewalkEdge = useCallback(
    (dir: 'h' | 'v', x: number, y: number, mode: 'add' | 'erase') => {
      if (busy || !layout) return;
      const maxX = dir === 'h' ? layout.cols - 1 : layout.cols;
      const maxY = dir === 'h' ? layout.rows : layout.rows - 1;
      if (x < 0 || x > maxX || y < 0 || y > maxY) return;
      const type = `sidewalk-${dir}` as DemoGridCell['type'];
      const id = `sidewalk-${dir}-${x}-${y}`;

      if (mode === 'erase') {
        const hasTarget = layout.mapGrid.some(c => c.type === type && c.x === x && c.y === y);
        if (!hasTarget) return;
        setLayout(prev => {
          if (!prev) return prev;
          return { ...prev, mapGrid: prev.mapGrid.filter(c => !(c.type === type && c.x === x && c.y === y)) };
        });
        setDirty(true);
        setNotice('');
        return;
      }

      const existing = layout.mapGrid.find(c => c.type === type && c.x === x && c.y === y);
      if (existing && existing.widthM === sidewalkWidth) return;
      setLayout(prev => {
        if (!prev) return prev;
        const withoutOld = prev.mapGrid.filter(c => !(c.type === type && c.x === x && c.y === y));
        return {
          ...prev,
          mapGrid: [...withoutOld, { id, type, x, y, widthM: sidewalkWidth }],
        };
      });
      setDirty(true);
      setNotice('');
    },
    [busy, layout, sidewalkWidth],
  );

  const handleDrainageEdge = useCallback(
    (dir: 'h' | 'v', x: number, y: number, mode: 'add' | 'erase') => {
      if (busy || !layout) return;
      const maxX = dir === 'h' ? layout.cols - 1 : layout.cols;
      const maxY = dir === 'h' ? layout.rows : layout.rows - 1;
      if (x < 0 || x > maxX || y < 0 || y > maxY) return;
      const type = `drainage-${dir}` as DemoGridCell['type'];
      const id = `drainage-${dir}-${x}-${y}`;

      if (mode === 'erase') {
        const hasTarget = layout.mapGrid.some(c => c.type === type && c.x === x && c.y === y);
        if (!hasTarget) return;
        setLayout(prev => {
          if (!prev) return prev;
          return { ...prev, mapGrid: prev.mapGrid.filter(c => !(c.type === type && c.x === x && c.y === y)) };
        });
        setDirty(true);
        setNotice('');
        return;
      }

      const existing = layout.mapGrid.find(c => c.type === type && c.x === x && c.y === y);
      if (existing && existing.pipeSpec === drainagePipeSpec) return;
      setLayout(prev => {
        if (!prev) return prev;
        const withoutOld = prev.mapGrid.filter(c => !(c.type === type && c.x === x && c.y === y));
        return {
          ...prev,
          mapGrid: [...withoutOld, { id, type, x, y, pipeSpec: drainagePipeSpec }],
        };
      });
      setDirty(true);
      setNotice('');
    },
    [busy, layout, drainagePipeSpec],
  );

  const handleManholeNode = useCallback(
    (x: number, y: number, mode: 'add' | 'erase') => {
      if (busy || !layout) return;
      if (x < 0 || x > layout.cols || y < 0 || y > layout.rows) return;
      const id = `manhole-${x}-${y}`;

      if (mode === 'erase') {
        const hasTarget = layout.mapGrid.some(c => c.type === 'manhole' && c.x === x && c.y === y);
        if (!hasTarget) return;
        setLayout(prev => {
          if (!prev) return prev;
          return { ...prev, mapGrid: prev.mapGrid.filter(c => !(c.type === 'manhole' && c.x === x && c.y === y)) };
        });
        setDirty(true);
        setNotice('');
        return;
      }

      const existing = layout.mapGrid.find(c => c.type === 'manhole' && c.x === x && c.y === y);
      if (existing && (existing.manholeSpec ?? 'mh-070') === manholeSpec) return;
      setLayout(prev => {
        if (!prev) return prev;
        const withoutOld = prev.mapGrid.filter(c => !(c.type === 'manhole' && c.x === x && c.y === y));
        return {
          ...prev,
          mapGrid: [...withoutOld, { id, type: 'manhole', x, y, manholeSpec }],
        };
      });
      setDirty(true);
      setNotice('');
    },
    [busy, layout, manholeSpec],
  );

  const handleSetDrainageSpanDistance = useCallback(
    (edgeCellIds: string[], anchorCellId: string, distanceM: number | null) => {
      if (busy || !layout) return;
      const edgeSet = new Set(edgeCellIds);
      setLayout(prev => {
        if (!prev) return prev;
        const nextGrid = prev.mapGrid.map(cell => {
          if (!edgeSet.has(cell.id)) return cell;
          const rest = { ...cell };
          delete rest.spanDistanceM;
          if (cell.id === anchorCellId && distanceM !== null && Number.isFinite(distanceM) && distanceM > 0) {
            return { ...rest, spanDistanceM: Math.round(distanceM * 100) / 100 };
          }
          return rest;
        });
        return { ...prev, mapGrid: nextGrid };
      });
      setDirty(true);
      setNotice('');
    },
    [busy, layout],
  );

  const handleSetDrainageSpanFlow = useCallback(
    (edgeCellIds: string[], anchorCellId: string, flowDir: DrainageFlowDir) => {
      if (busy || !layout) return;
      const edgeSet = new Set(edgeCellIds);
      setLayout(prev => {
        if (!prev) return prev;
        const nextGrid = prev.mapGrid.map(cell => {
          if (!edgeSet.has(cell.id)) return cell;
          const rest = { ...cell };
          delete rest.flowDir;
          if (cell.id === anchorCellId && (flowDir === 'forward' || flowDir === 'reverse')) {
            return { ...rest, flowDir };
          }
          return rest;
        });
        return { ...prev, mapGrid: nextGrid };
      });
      setDirty(true);
      setNotice('');
    },
    [busy, layout],
  );

  const handleMouseDown = useCallback(
    (x: number, y: number) => {
      if (!isEditMapMode || busy) return;
      setIsDrawing(true);
      setLastDrawCell({ x, y });
      if (mapTool === 'eraser') {
        eraseCell(x, y);
      } else if (mapTool === 'plot' || mapTool === 'road' || mapTool === 'park') {
        if (mapTool === 'plot' && !mapSelectedPlot) {
          setIsDrawing(false);
          setError('กรุณาเลือกรหัสแปลงก่อนระบาย (หรือกด "เพิ่มแปลง" เพื่อสร้างแปลงใหม่)');
          return;
        }
        setError('');
        if (!(mapTool === 'plot' && isSelectedPlotInfra)) {
          paintCell(x, y);
        }
      }
    },
    [isEditMapMode, busy, mapTool, mapSelectedPlot, isSelectedPlotInfra, eraseCell, paintCell],
  );

  const handleMouseEnter = useCallback(
    (x: number, y: number) => {
      if (!isDrawing || !isEditMapMode || busy) return;
      if (mapTool === 'fence' || mapTool === 'eraser') {
        if (lastDrawCell) {
          const dx = x - lastDrawCell.x;
          const dy = y - lastDrawCell.y;
          if (Math.abs(dx) >= 1 && dy === 0) {
            toggleEdge('fence', 'v', Math.max(x, lastDrawCell.x), y, mapTool === 'eraser' ? 'erase' : 'add');
          } else if (Math.abs(dy) >= 1 && dx === 0) {
            toggleEdge('fence', 'h', x, Math.max(y, lastDrawCell.y), mapTool === 'eraser' ? 'erase' : 'add');
          }
        }
        if (mapTool === 'eraser') eraseCell(x, y);
        setLastDrawCell({ x, y });
      } else if (mapTool === 'plot' && isSelectedPlotInfra && mapSelectedPlot) {
        if (lastDrawCell) {
          const dx = x - lastDrawCell.x;
          const dy = y - lastDrawCell.y;
          if (Math.abs(dx) >= 1 && dy === 0) {
            toggleEdge('infra', 'v', Math.max(x, lastDrawCell.x), y, 'add', mapSelectedPlot);
          } else if (Math.abs(dy) >= 1 && dx === 0) {
            toggleEdge('infra', 'h', x, Math.max(y, lastDrawCell.y), 'add', mapSelectedPlot);
          }
        }
        setLastDrawCell({ x, y });
      } else {
        paintCell(x, y);
        setLastDrawCell({ x, y });
      }
    },
    [isDrawing, isEditMapMode, busy, mapTool, lastDrawCell, isSelectedPlotInfra, mapSelectedPlot, toggleEdge, eraseCell, paintCell],
  );

  const handleMouseUp = useCallback(() => {
    setIsDrawing(false);
    setLastDrawCell(null);
  }, []);

  const getPlotOverallStatus = useCallback(
    (plotId: string) => computePlotStatus(sandboxPlotsById.get(String(plotId))),
    [sandboxPlotsById],
  );

  async function handleApplyStarter10Plots() {
    if (busy || !layout) return;
    const hasExisting = layout.plots.length > 0 || layout.mapGrid.length > 0;
    if (hasExisting && !(await appConfirm('แทนที่ผังปัจจุบันด้วยแปลงทดลอง 10 แปลง (บ้านชั้นเดียว 5 / บ้านสองชั้น 5) หรือไม่?'))) {
      return;
    }
    const starter = createStarter10PlotsLayout(normalizedHouseTypes);
    setLayout(starter);
    setMapSelectedPlot(starter.plots[0]?.id ?? '');
    setDirty(true);
    setError('');
    setNotice('จัดวางแปลงทดลอง 10 แปลง (A-01..A-05 บ้านชั้นเดียว 5 แปลง / B-01..B-05 บ้านสองชั้น 5 แปลง) แล้ว กด "บันทึกผัง Demo" เพื่อบันทึก');
  }

  function openAddPlotModal() {
    const defaultHouseType = normalizedHouseTypes[0];
    setEditingPlotId(null);
    setPlotForm({
      plot_name: '',
      house_type_id: defaultHouseType ? String(defaultHouseType.id) : '',
      type: defaultHouseType ? defaultHouseType.type_name : '',
      foreman: foremenList[0]?.username ?? '',
      status: 'none',
      planned: 0,
      progress: 0,
      has_customer: false,
      is_completed: false,
    });
    setPlotModalOpen(true);
  }

  function openEditPlotModal(plot: DemoPlot) {
    setEditingPlotId(plot.id);
    setPlotForm({
      plot_name: plot.plot_name || plot.id,
      house_type_id: plot.house_type_id ?? '',
      type: plot.type ?? '',
      foreman: plot.foreman ?? '',
      status: plot.status ?? 'none',
      planned: plot.planned ?? 0,
      progress: plot.progress ?? 0,
      has_customer: Boolean(plot.has_customer),
      is_completed: Boolean(plot.is_completed),
    });
    setPlotModalOpen(true);
  }

  function handleSavePlotForm(event: React.FormEvent) {
    event.preventDefault();
    const plotName = plotForm.plot_name.trim();
    if (!plotName || !layout) return;
    const selectedHouseType = houseTypesById.get(plotForm.house_type_id);
    const resolvedType = selectedHouseType?.type_name || plotForm.type.trim() || 'บ้านเดี่ยว';
    const nextPlotId = editingPlotId ?? plotName;

    if (!editingPlotId && layout.plots.some(p => p.id === nextPlotId || p.plot_name === plotName)) {
      setError(`มีรหัสแปลง "${plotName}" อยู่ในโครงการนี้แล้ว`);
      return;
    }

    const nextPlot: DemoPlot = {
      ...(editingPlotId ? sandboxPlotsById.get(editingPlotId) : {}),
      id: nextPlotId,
      plot_name: plotName,
      house_type_id: plotForm.house_type_id || null,
      type: resolvedType,
      foreman: plotForm.foreman.trim() || undefined,
      status: plotForm.status,
      planned: Math.max(0, Math.min(100, Math.round(Number(plotForm.planned) || 0))),
      progress: Math.max(0, Math.min(100, Math.round(Number(plotForm.progress) || 0))),
      has_customer: plotForm.has_customer,
      is_completed: plotForm.is_completed || plotForm.status === 'transferred',
      sale_status: plotForm.status === 'transferred' ? 'transferred' : plotForm.status === 'ready_for_sale' ? 'ready_for_sale' : null,
    };

    setLayout(prev => {
      if (!prev) return prev;
      const plots = editingPlotId
        ? prev.plots.map(p => (p.id === editingPlotId ? nextPlot : p))
        : [...prev.plots, nextPlot];
      return { ...prev, plots };
    });
    if (!editingPlotId) {
      setMapSelectedPlot(nextPlot.id);
    }
    setPlotModalOpen(false);
    setDirty(true);
    setError('');
    setNotice(editingPlotId ? `อัปเดตแปลง ${plotName} แล้ว (กด "บันทึก" เพื่อบันทึกลงระบบ)` : `เพิ่มแปลง ${plotName} แล้ว (กด "จัดผัง" เพื่อวางลงแผนผังและกด "บันทึก")`);
  }

  async function handleDeletePlot(plotId: string) {
    if (!layout) return;
    const target = sandboxPlotsById.get(String(plotId));
    if (!(await appConfirm(`ต้องการลบแปลง "${target?.plot_name || plotId}" ออกจากโครงการ Demo หรือไม่?`))) return;
    setLayout(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        plots: prev.plots.filter(p => p.id !== plotId),
        mapGrid: prev.mapGrid.filter(c => c.plotId !== plotId),
      };
    });
    if (mapSelectedPlot === plotId) setMapSelectedPlot('');
    setDirty(true);
    setNotice(`ลบแปลง "${target?.plot_name || plotId}" แล้ว`);
  }

  function handleTogglePlotCompleted(plotId: string, currentState: boolean) {
    setLayout(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        plots: prev.plots.map(p => (p.id === plotId ? { ...p, is_completed: !currentState, status: !currentState ? 'transferred' : 'completed' } : p)),
      };
    });
    setDirty(true);
  }

  function handleOpenMarkPlot(plot: DemoPlot) {
    setMarkPlotTarget(plot);
    setMarkColor(plot.highlight_color ?? '');
    setMarkNote(plot.highlight_note ?? '');
  }

  function handleSaveMarkPlot(event: React.FormEvent) {
    event.preventDefault();
    if (!markPlotTarget) return;
    setLayout(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        plots: prev.plots.map(p =>
          p.id === markPlotTarget.id
            ? { ...p, highlight_color: markColor || null, highlight_note: markColor ? (markNote.trim() || null) : null }
            : p,
        ),
      };
    });
    setMarkPlotTarget(null);
    setDirty(true);
  }

  const handleVisualizerSetView = useCallback(
    (nextView: string) => {
      if (nextView === 'admin-plot') {
        openAddPlotModal();
      } else if (nextView === 'dashboard') {
        backToProjectList();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [normalizedHouseTypes, foremenList, busy, dirty],
  );

  const handleVisualizerSelectPlot = useCallback((plot: DemoPlot) => {
    if (plot) openEditPlotModal(plot);
  }, []);

  if (!isAdmin) {
    return <p role="alert" className="p-6 text-slate-600">โครงการ Demo ใช้งานได้เฉพาะ Admin</p>;
  }

  return (
    <section className="mx-auto max-w-7xl space-y-5 p-3 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (selected) void backToProjectList();
            else if (await mayLeave()) onBack();
          }}
          className="flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-slate-900 disabled:opacity-50"
        >
          <ArrowLeft size={16} /> {selected ? 'กลับรายการโครงการ Demo' : 'กลับหน้าโครงการ'}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {selected && (
            <button
              type="button"
              disabled={busy || !dirty}
              onClick={() => void handleSaveMap()}
              className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Save size={15} /> บันทึกผัง Demo
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void reload()}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={15} className={busy ? 'animate-spin' : ''} /> โหลดข้อมูลล่าสุด
          </button>
          <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-bold text-violet-800">
            DEMO · ADMIN ONLY
          </span>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-800">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          {notice}
        </p>
      )}
      {!loaded && !error && (
        <p role="status" className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="animate-spin" size={18} /> กำลังตรวจสิทธิ์และโหลดโครงการ Demo…
        </p>
      )}

      {/* Project List View (mirrors DashboardOverview + Add Project) */}
      {!selected || !layout ? (
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">โครงการ Demo</h1>
            <p className="mt-1 text-sm text-slate-500">
              ใช้ระบบผังโครงการเดิม (MapVisualizer) แบบแยกข้อมูลออกจากโครงการจริงทั้งหมด
            </p>
          </div>

          <form
            onSubmit={handleCreateProject}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
          >
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-800">
              <PlusCircle size={18} className="text-violet-600" /> สร้างโครงการใหม่
            </h2>
            <div className="grid gap-3 sm:grid-cols-[1fr_280px_auto] items-end">
              <div>
                <label htmlFor="demo-project-name" className="block text-xs font-bold text-slate-600 mb-1.5">
                  ชื่อโครงการ
                </label>
                <input
                  id="demo-project-name"
                  value={newProjectName}
                  maxLength={100}
                  disabled={busy || !loaded}
                  onChange={event => setNewProjectName(event.target.value)}
                  placeholder="ระบุชื่อโครงการ..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-violet-500 focus:bg-white"
                  required
                />
              </div>

              <div>
                <label htmlFor="demo-clone-source" className="block text-xs font-bold text-slate-600 mb-1.5">
                  ข้อมูลเริ่มต้น
                </label>
                <select
                  id="demo-clone-source"
                  value={cloneSourceName}
                  disabled={busy || !loaded}
                  onChange={event => setCloneSourceName(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-semibold outline-none focus:border-violet-500 focus:bg-white"
                >
                  <option value="__starter_10__">ผังทดลอง 10 แปลง (ชั้นเดียว 5 / สองชั้น 5)</option>
                  <option value="">ผังเปล่า (40×24 Grid)</option>
                  {referenceProjects.map(proj => (
                    <option key={proj.name} value={proj.name}>
                      คัดลอกจาก: {proj.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={busy || !loaded || !newProjectName.trim()}
                className="rounded-xl bg-slate-900 hover:bg-slate-800 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50 transition-all"
              >
                {busy ? 'กำลังสร้าง…' : 'สร้างโครงการ'}
              </button>
            </div>
          </form>

          {loaded && projects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
              <Building size={36} className="mx-auto mb-3 text-slate-300" />
              <p className="font-semibold">ยังไม่มีโครงการในพื้นที่ทดลอง</p>
              <p className="mt-1 text-xs">สร้างโครงการใหม่ด้านบนเพื่อเริ่มใช้งานผังโครงการ</p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map(project => (
                <div
                  key={project.id}
                  onClick={() => openProject(project)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openProject(project);
                    }
                  }}
                  className="group relative cursor-pointer overflow-hidden rounded-[2rem] border border-slate-200 bg-white p-6 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-violet-300 hover:shadow-md"
                >
                  <button
                    type="button"
                    disabled={busy}
                    onClick={event => void handleDeleteProject(project, event)}
                    className="absolute top-4 right-4 z-10 rounded-full bg-rose-50 p-2 text-rose-500 opacity-0 transition-all hover:bg-rose-500 hover:text-white group-hover:opacity-100 focus:opacity-100"
                    title="ลบโครงการ Demo"
                    aria-label={`ลบโครงการ ${project.name}`}
                  >
                    <Trash2 size={16} />
                  </button>
                  <Building
                    size={92}
                    className="pointer-events-none absolute -right-5 -bottom-5 rotate-12 text-slate-100 transition-colors group-hover:text-violet-50"
                  />
                  <div className="relative z-10 space-y-2 pr-8">
                    <h3 className="truncate text-xl font-bold text-slate-900">{project.name}</h3>
                    <p className="text-xs font-semibold text-slate-500">
                      {project.layout_data.plots.length} แปลง · ผัง {project.layout_data.cols}×{project.layout_data.rows} Grid
                    </p>
                    <p className="text-[11px] text-slate-400">
                      DEMO · ฉบับบันทึก {project.revision}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Project Detail View: Reuses the exact production MapVisualizer */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-sm text-slate-900">{selected.name}</strong>
              <span>· ฉบับบันทึก {selected.revision}</span>
              <span>· {layout.plots.length} แปลง</span>
              {dirty && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-800">มีการแก้ไขที่ยังไม่บันทึก</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleApplyStarter10Plots}
                className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
              >
                วางแปลงทดลอง 10 แปลง (ชั้นเดียว 5 / สองชั้น 5)
              </button>
              <span className="text-[11px] text-slate-400">
                ข้อมูลทั้งหมดบันทึกเฉพาะในพื้นที่ทดลอง ไม่กระทบโครงการจริง
              </span>
            </div>
          </div>

          <MapVisualizer
            isSandbox
            loading={false}
            view="project-detail"
            setView={handleVisualizerSetView}
            selectedProject={{ name: selected.name, id: selected.id }}
            isAdmin={isAdmin}
            currentUserRole={currentUserRole}
            isMobileLayout={isMobileLayout}
            isEditMapMode={isEditMapMode}
            setIsEditMapMode={setIsEditMapMode}
            gridCols={gridCols}
            setGridCols={setGridCols}
            gridRows={gridRows}
            setGridRows={setGridRows}
            mapZoom={mapZoom}
            handleZoomIn={() => setMapZoom(z => Math.min(2, Number((z + 0.1).toFixed(2))))}
            handleZoomOut={() => setMapZoom(z => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
            handleZoomReset={() => setMapZoom(1)}
            mapTool={mapTool}
            setMapTool={setMapTool}
            sidewalkWidth={sidewalkWidth}
            setSidewalkWidth={setSidewalkWidth}
            onSidewalkEdge={handleSidewalkEdge}
            drainagePipeSpec={drainagePipeSpec}
            setDrainagePipeSpec={setDrainagePipeSpec}
            onDrainageEdge={handleDrainageEdge}
            manholeSpec={manholeSpec}
            setManholeSpec={setManholeSpec}
            onManholeNode={handleManholeNode}
            onSetDrainageSpanDistance={handleSetDrainageSpanDistance}
            onSetDrainageSpanFlow={handleSetDrainageSpanFlow}
            mapSelectedPlot={mapSelectedPlot}
            setMapSelectedPlot={setMapSelectedPlot}
            plots={sandboxPlots}
            isSubmitting={busy}
            handleSaveMap={handleSaveMap}
            mapGrid={mapGrid}
            getAdjacency={getAdjacency}
            handleMouseDown={handleMouseDown}
            handleMouseEnter={handleMouseEnter}
            handleMouseUp={handleMouseUp}
            setSelectedPlot={handleVisualizerSelectPlot}
            plotBounds={plotBounds}
            getPlotOverallStatus={getPlotOverallStatus}
            allUpdatesRecord={[]}
            defects={[]}
            taskTemplates={[]}
            assignments={[]}
            searchTask={searchTask}
            setSearchTask={setSearchTask}
            schedules={{}}
            taskDates={{}}
            plotsActiveToday={new Set()}
            plotsHandoverActiveToday={new Set()}
            searchPlot={searchPlot}
            setSearchPlot={setSearchPlot}
            filterForeman={filterForeman}
            setFilterForeman={setFilterForeman}
            foremenList={foremenList}
            displayPlots={displayPlots}
            handleDeletePlot={handleDeletePlot}
            handleEditPlot={openEditPlotModal}
            handleMarkPlot={handleOpenMarkPlot}
            handleTogglePlotCompleted={(plotId, currentState) => handleTogglePlotCompleted(plotId, currentState)}
            houseTypes={normalizedHouseTypes}
            setIsPresentationOpen={() => {}}
            setCurrentSlideIndex={() => {}}
          />
        </div>
      )}

      {/* Sandbox Add / Edit Plot Modal */}
      {plotModalOpen && selected && (
        <div
          className="fixed inset-0 z-[999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setPlotModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {editingPlotId ? `แก้ไขแปลง ${plotForm.plot_name}` : 'เพิ่มแปลงใหม่ (Demo)'}
              </h3>
              <button
                type="button"
                onClick={() => setPlotModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSavePlotForm} className="space-y-4">
              <div>
                <label htmlFor="demo-plot-name" className="mb-1 block text-xs font-bold text-slate-600">
                  รหัสแปลง / ชื่อแปลง *
                </label>
                <input
                  id="demo-plot-name"
                  required
                  maxLength={100}
                  value={plotForm.plot_name}
                  onChange={e => setPlotForm(prev => ({ ...prev, plot_name: e.target.value }))}
                  placeholder="เช่น A-01, B-02, ทางเท้าซอย 1"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="demo-plot-house-type" className="mb-1 block text-xs font-bold text-slate-600">
                    แบบบ้าน / สาธารณูปโภค
                  </label>
                  {normalizedHouseTypes.length > 0 ? (
                    <select
                      id="demo-plot-house-type"
                      value={plotForm.house_type_id}
                      onChange={e => {
                        const ht = houseTypesById.get(e.target.value);
                        setPlotForm(prev => ({
                          ...prev,
                          house_type_id: e.target.value,
                          type: ht?.type_name ?? prev.type,
                        }));
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-semibold outline-none focus:border-blue-500 focus:bg-white"
                    >
                      <option value="">-- ไม่ระบุ --</option>
                      {normalizedHouseTypes.map(ht => (
                        <option key={ht.id} value={ht.id}>
                          {ht.is_infrastructure ? `[สาธารณูปโภค] ${ht.type_name}` : ht.type_name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="demo-plot-house-type"
                      value={plotForm.type}
                      onChange={e => setPlotForm(prev => ({ ...prev, type: e.target.value }))}
                      placeholder="เช่น บ้านเดี่ยว Type A"
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-blue-500 focus:bg-white"
                    />
                  )}
                </div>

                <div>
                  <label htmlFor="demo-plot-foreman" className="mb-1 block text-xs font-bold text-slate-600">
                    โฟร์แมนผู้รับผิดชอบ
                  </label>
                  {foremenList.length > 0 ? (
                    <select
                      id="demo-plot-foreman"
                      value={plotForm.foreman}
                      onChange={e => setPlotForm(prev => ({ ...prev, foreman: e.target.value }))}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-semibold outline-none focus:border-blue-500 focus:bg-white"
                    >
                      <option value="">ไม่ระบุ</option>
                      {foremenList.map(f => (
                        <option key={f.id} value={f.username}>
                          {f.username}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="demo-plot-foreman"
                      value={plotForm.foreman}
                      onChange={e => setPlotForm(prev => ({ ...prev, foreman: e.target.value }))}
                      placeholder="ชื่อโฟร์แมน (ไม่บังคับ)"
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-blue-500 focus:bg-white"
                    />
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="demo-plot-status" className="mb-1 block text-xs font-bold text-slate-600">
                    สถานะบนผัง
                  </label>
                  <select
                    id="demo-plot-status"
                    value={plotForm.status}
                    onChange={e => setPlotForm(prev => ({ ...prev, status: e.target.value as DemoPlotStatus }))}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold outline-none focus:border-blue-500 focus:bg-white"
                  >
                    {STATUS_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="demo-plot-planned" className="mb-1 block text-xs font-bold text-slate-600">
                    แผนงาน (%)
                  </label>
                  <input
                    id="demo-plot-planned"
                    type="number"
                    min={0}
                    max={100}
                    value={plotForm.planned}
                    onChange={e => setPlotForm(prev => ({ ...prev, planned: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="demo-plot-progress" className="mb-1 block text-xs font-bold text-slate-600">
                    งานจริง (%)
                  </label>
                  <input
                    id="demo-plot-progress"
                    type="number"
                    min={0}
                    max={100}
                    value={plotForm.progress}
                    onChange={e => setPlotForm(prev => ({ ...prev, progress: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={plotForm.has_customer}
                    onChange={e => setPlotForm(prev => ({ ...prev, has_customer: e.target.checked }))}
                  />
                  👤 มีลูกค้าจองแล้ว
                </label>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={plotForm.is_completed}
                    onChange={e => setPlotForm(prev => ({ ...prev, is_completed: e.target.checked }))}
                  />
                  🔑 โอนแล้ว
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPlotModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-700"
                >
                  {editingPlotId ? 'บันทึกการแก้ไขแปลง' : 'ยืนยันเพิ่มแปลง'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sandbox Highlight / Mark Plot Modal */}
      {markPlotTarget && (
        <div
          className="fixed inset-0 z-[999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setMarkPlotTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Flag size={18} className="text-indigo-600" /> มาร์กแปลง {markPlotTarget.plot_name}
              </h3>
              <button
                type="button"
                onClick={() => setMarkPlotTarget(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveMarkPlot} className="space-y-4">
              <div className="grid grid-cols-4 gap-2">
                {HIGHLIGHT_OPTIONS.map(opt => (
                  <button
                    key={opt.value || 'none'}
                    type="button"
                    onClick={() => setMarkColor(opt.value)}
                    className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold ${
                      markColor === opt.value ? 'border-indigo-500 bg-indigo-50 text-indigo-900' : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    <span className={`h-3 w-3 rounded-full ${opt.dot}`} />
                    {opt.label}
                  </button>
                ))}
              </div>
              <div>
                <label htmlFor="demo-mark-note" className="mb-1 block text-xs font-bold text-slate-600">
                  หมายเหตุ
                </label>
                <input
                  id="demo-mark-note"
                  maxLength={200}
                  value={markNote}
                  onChange={e => setMarkNote(e.target.value)}
                  placeholder="ระบุหมายเหตุ (ถ้ามี)..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold outline-none focus:border-indigo-500 focus:bg-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMarkPlotTarget(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-bold text-white hover:bg-indigo-700"
                >
                  บันทึกการมาร์ก
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
