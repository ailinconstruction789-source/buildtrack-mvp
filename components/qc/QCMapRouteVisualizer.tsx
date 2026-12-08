'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  MapPin, Play, Pause, SkipBack, SkipForward, RotateCcw,
  ZoomIn, ZoomOut, Maximize2, Layers, Compass, Clock,
  Calendar, User, AlertTriangle, Zap, CheckCircle2, XCircle,
  FileText, ChevronRight, Eye, Navigation, Info, Footprints
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { QCTimeIntervalItem } from '@/lib/qc/qcTimeAnalysisService';
import {
  buildGpsInspectionRoute,
  GPSInspectionRoute,
  RouteWaypoint,
  RouteSegment,
  GridCoord,
} from '@/lib/qc/qcMapRouteService';

interface QCMapRouteVisualizerProps {
  items: QCTimeIntervalItem[];
  projects: any[];
  initialProjectName?: string;
  onViewInspection?: (item: QCTimeIntervalItem) => void;
}

export default function QCMapRouteVisualizer({
  items,
  projects = [],
  initialProjectName,
  onViewInspection,
}: QCMapRouteVisualizerProps) {
  // Available project names from items or projects
  const availableProjects = useMemo(() => {
    const set = new Set<string>();
    items.forEach(it => {
      if (it.project_name) set.add(it.project_name);
    });
    projects.forEach(p => {
      if (p.name && !p.name.toLowerCase().includes('demo')) set.add(p.name);
    });
    return Array.from(set);
  }, [items, projects]);

  const [selectedProject, setSelectedProject] = useState<string>(() => {
    if (initialProjectName && initialProjectName !== 'all') return initialProjectName;
    return availableProjects[0] || '';
  });

  // Current project's layout data and plots
  const [layoutGrid, setLayoutGrid] = useState<any[]>([]);
  const [projectPlots, setProjectPlots] = useState<any[]>([]);
  const [loadingMap, setLoadingMap] = useState<boolean>(false);

  // Fetch or update project layout data
  useEffect(() => {
    let isMounted = true;
    async function loadProjectData() {
      if (!selectedProject) return;

      // Check if project exists in props with layout_data
      const found = projects.find(p => p.name === selectedProject);
      if (found && Array.isArray(found.layout_data) && found.layout_data.length > 0) {
        setLayoutGrid(found.layout_data);
      } else {
        setLoadingMap(true);
        try {
          const { data: pData } = await supabase
            .from('projects')
            .select('name, layout_data')
            .eq('name', selectedProject)
            .single();

          if (isMounted && pData?.layout_data) {
            setLayoutGrid(pData.layout_data);
          }
        } catch (err) {
          console.error('Error fetching project layout_data:', err);
        } finally {
          if (isMounted) setLoadingMap(false);
        }
      }

      // Load plots for plot_name mapping
      try {
        const { data: plotsData } = await supabase
          .from('plots')
          .select('id, plot_name, project_name')
          .eq('project_name', selectedProject);

        if (isMounted && plotsData) {
          setProjectPlots(plotsData);
        }
      } catch (err) {
        console.error('Error fetching project plots:', err);
      }
    }

    loadProjectData();
    return () => { isMounted = false; };
  }, [selectedProject, projects]);

  // Build the GPS Route
  const route: GPSInspectionRoute = useMemo(() => {
    return buildGpsInspectionRoute(items, selectedProject, layoutGrid, projectPlots);
  }, [items, selectedProject, layoutGrid, projectPlots]);

  // Map viewport & Zoom controls
  const [zoomLevel, setZoomLevel] = useState<number>(1.2);
  const mapContainerRef = useRef<HTMLDivElement>(null);

  // Playback state (GPS simulation)
  const [currentStopIndex, setCurrentStopIndex] = useState<number>(1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [playbackMode, setPlaybackMode] = useState<'smooth' | 'step'>('smooth');
  const [selectedWaypoint, setSelectedWaypoint] = useState<RouteWaypoint | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);

  // Smooth walking animation state
  const [walkerCoord, setWalkerCoord] = useState<GridCoord | null>(null);
  const [walkerHeading, setWalkerHeading] = useState<number>(0);
  const [isDwelling, setIsDwelling] = useState<boolean>(false);
  const [activePartialPath, setActivePartialPath] = useState<GridCoord[]>([]);
  const [activeSegmentMarker, setActiveSegmentMarker] = useState<string>('normal');

  const animRef = useRef<{
    fromStop: number;
    toStop: number;
    path: GridCoord[];
    subIndex: number;
    subProgress: number;
    isSamePlot: boolean;
    dwellRemaining: number;
    lastTimestamp: number;
    activeSegMarker: string;
  } | null>(null);

  // Active waypoint
  const activeWp = selectedWaypoint || route.waypoints[0] || null;

  // Synchronize selected waypoint when stop index changes
  useEffect(() => {
    if (route.waypoints.length > 0) {
      const idx = Math.min(Math.max(1, currentStopIndex), route.waypoints.length);
      setSelectedWaypoint(route.waypoints[idx - 1]);
    } else {
      setSelectedWaypoint(null);
    }
  }, [currentStopIndex, route.waypoints]);

  // Synchronize walker position when idle or stop index changes manually
  useEffect(() => {
    if (!isPlaying && activeWp && activeWp.hasCoordinates) {
      setWalkerCoord(activeWp.plotCenter);
      setActivePartialPath([]);
      setIsDwelling(false);
      animRef.current = null;
    }
  }, [isPlaying, activeWp]);

  // GPS Playback ticker for 'step' mode (ข้ามทีละแปลงแบบเดิม)
  useEffect(() => {
    if (!isPlaying || playbackMode !== 'step' || route.waypoints.length <= 1) return;

    const intervalTime = Math.max(300, 1600 / playbackSpeed);
    const timer = setInterval(() => {
      setCurrentStopIndex(prev => {
        if (prev >= route.waypoints.length) {
          setIsPlaying(false);
          return route.waypoints.length;
        }
        return prev + 1;
      });
    }, intervalTime);

    return () => clearInterval(timer);
  }, [isPlaying, playbackMode, playbackSpeed, route.waypoints.length]);

  // GPS Smooth Road Walking Animation ticker for 'smooth' mode
  useEffect(() => {
    if (!isPlaying || playbackMode !== 'smooth' || route.waypoints.length <= 1) {
      animRef.current = null;
      return;
    }

    let animId: number;

    const setupLeg = (fromStop: number) => {
      if (fromStop >= route.waypoints.length) {
        setIsPlaying(false);
        animRef.current = null;
        setIsDwelling(false);
        setActivePartialPath([]);
        return;
      }
      const toStop = fromStop + 1;
      const wpFrom = route.waypoints[fromStop - 1];
      const wpTo = route.waypoints[toStop - 1];

      if (!wpFrom || !wpTo) return;

      const isSamePlot = String(wpFrom.plotId) === String(wpTo.plotId);
      const seg = route.segments.find(
        s => s.fromWaypoint.stopIndex === fromStop && s.toWaypoint.stopIndex === toStop
      );

      let path: GridCoord[] = [];
      let markerStr = 'normal';

      if (isSamePlot) {
        path = [wpFrom.plotCenter, wpTo.plotCenter];
        markerStr = 'normal';
      } else if (seg && seg.pathPoints && seg.pathPoints.length >= 2) {
        path = seg.pathPoints;
        markerStr = seg.marker;
      } else {
        path = [wpFrom.plotCenter, wpTo.plotCenter];
        markerStr = wpTo.marker === 'none' ? 'normal' : wpTo.marker;
      }

      setActiveSegmentMarker(markerStr);
      animRef.current = {
        fromStop,
        toStop,
        path,
        subIndex: 0,
        subProgress: 0,
        isSamePlot,
        dwellRemaining: isSamePlot ? 0.9 / playbackSpeed : 0,
        lastTimestamp: performance.now(),
        activeSegMarker: markerStr,
      };

      if (isSamePlot) {
        setIsDwelling(true);
        setWalkerCoord(wpFrom.plotCenter);
        setActivePartialPath([]);
      } else {
        setIsDwelling(false);
      }
    };

    if (!animRef.current) {
      if (currentStopIndex >= route.waypoints.length) {
        setCurrentStopIndex(1);
        setupLeg(1);
      } else {
        setupLeg(currentStopIndex);
      }
    }

    const tick = (now: number) => {
      const state = animRef.current;
      if (!state) return;

      const dt = Math.min(0.1, (now - state.lastTimestamp) / 1000);
      state.lastTimestamp = now;

      if (state.dwellRemaining > 0) {
        state.dwellRemaining -= dt;
        if (state.dwellRemaining <= 0) {
          state.dwellRemaining = 0;
          setIsDwelling(false);
          // Advance to next leg
          if (state.toStop >= route.waypoints.length) {
            setIsPlaying(false);
            animRef.current = null;
            return;
          }
          setupLeg(state.toStop);
        }
      } else {
        // Walking along road path
        const unitsPerSec = 5.0 * playbackSpeed;
        const pCurr = state.path[state.subIndex];
        const pNext = state.path[state.subIndex + 1];

        if (!pCurr || !pNext) {
          // Finished path
          setCurrentStopIndex(state.toStop);
          setIsDwelling(true);
          state.dwellRemaining = 0.8 / playbackSpeed;
        } else {
          const segDist = Math.hypot(pNext.x - pCurr.x, pNext.y - pCurr.y) || 0.1;
          state.subProgress += (dt * unitsPerSec) / segDist;

          while (state.subProgress >= 1 && state.subIndex < state.path.length - 1) {
            state.subProgress -= 1;
            state.subIndex++;
          }

          if (state.subIndex >= state.path.length - 1) {
            // Reached destination house
            setCurrentStopIndex(state.toStop);
            const destWp = route.waypoints[state.toStop - 1];
            if (destWp && destWp.hasCoordinates) {
              setWalkerCoord(destWp.plotCenter);
            }
            setActivePartialPath([]);
            setIsDwelling(true);
            state.dwellRemaining = 0.8 / playbackSpeed;
          } else {
            // In between path[subIndex] and path[subIndex + 1]
            const currA = state.path[state.subIndex];
            const currB = state.path[state.subIndex + 1];
            const t = Math.max(0, Math.min(1, state.subProgress));
            const curX = currA.x + t * (currB.x - currA.x);
            const curY = currA.y + t * (currB.y - currA.y);
            const angle = Math.atan2(currB.y - currA.y, currB.x - currA.x) * (180 / Math.PI);

            setWalkerCoord({ x: curX, y: curY });
            setWalkerHeading(angle);
            setActivePartialPath([
              ...state.path.slice(0, state.subIndex + 1),
              { x: curX, y: curY },
            ]);
          }
        }
      }

      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(animId);
    };
  }, [isPlaying, playbackMode, playbackSpeed, currentStopIndex, route.waypoints, route.segments]);

  const handlePlayToggle = () => {
    if (currentStopIndex >= route.waypoints.length && !isPlaying) {
      setCurrentStopIndex(1);
      const firstWp = route.waypoints[0];
      if (firstWp && firstWp.hasCoordinates) {
        setWalkerCoord(firstWp.plotCenter);
      }
    }
    setIsPlaying(!isPlaying);
  };

  const handleStepPrev = () => {
    setIsPlaying(false);
    animRef.current = null;
    setActivePartialPath([]);
    setIsDwelling(false);
    setCurrentStopIndex(prev => Math.max(1, prev - 1));
  };

  const handleStepNext = () => {
    setIsPlaying(false);
    animRef.current = null;
    setActivePartialPath([]);
    setIsDwelling(false);
    setCurrentStopIndex(prev => Math.min(route.waypoints.length, prev + 1));
  };

  const handleResetPlayback = () => {
    setIsPlaying(false);
    animRef.current = null;
    setActivePartialPath([]);
    setIsDwelling(false);
    setCurrentStopIndex(1);
    const firstWp = route.waypoints[0];
    if (firstWp && firstWp.hasCoordinates) {
      setWalkerCoord(firstWp.plotCenter);
    }
  };

  // Grid dimensions
  const gridCols = Math.max(10, route.gridCols);
  const gridRows = Math.max(10, route.gridRows);

  // Grid cell sizing in pixels (scalable by zoomLevel)
  const baseCellSize = 28;
  const cellSize = baseCellSize * zoomLevel;
  const canvasWidth = gridCols * cellSize;
  const canvasHeight = gridRows * cellSize;

  // Render SVG Path strings for route segments up to the current stop
  const visibleSegments = useMemo(() => {
    return route.segments.filter(seg => seg.toWaypoint.stopIndex <= currentStopIndex);
  }, [route.segments, currentStopIndex]);

  // Convert GridCoord array to SVG path 'd' attribute
  const toSvgPath = (points: GridCoord[]) => {
    if (!points || points.length === 0) return '';
    return points.map((p, idx) => {
      const cx = (p.x + 0.5) * cellSize;
      const cy = (p.y + 0.5) * cellSize;
      return `${idx === 0 ? 'M' : 'L'} ${cx.toFixed(1)} ${cy.toFixed(1)}`;
    }).join(' ');
  };

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col space-y-0">
      {/* 🧭 Top Action Bar & GPS Metrics */}
      <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="p-2.5 bg-indigo-500/20 text-indigo-400 rounded-2xl border border-indigo-400/30 flex items-center justify-center">
            <Navigation size={20} className="animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base sm:text-lg font-black tracking-tight">
                ผังเดินตรวจ GPS เรียงตามเวลา
              </h3>
              <span className="text-[11px] font-bold bg-indigo-500/30 text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-400/20">
                Phase 2
              </span>
            </div>
            <p className="text-xs text-slate-300">
              ลากเส้นทางการเดินตรวจบนถนนโครงการเรียงตามลำดับเวลาส่งผลตรวจ
            </p>
          </div>
        </div>

        {/* Project Selector & Metrics */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 bg-white/10 border border-white/10 rounded-xl px-3 py-1.5 text-xs">
            <Layers size={14} className="text-indigo-300" />
            <select
              value={selectedProject}
              onChange={e => {
                setSelectedProject(e.target.value);
                setCurrentStopIndex(1);
                setIsPlaying(false);
              }}
              className="bg-transparent font-bold text-white outline-none cursor-pointer"
            >
              {availableProjects.map(p => (
                <option key={p} value={p} className="text-slate-900">
                  โครงการ: {p}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
              isSidebarOpen ? 'bg-indigo-600 text-white' : 'bg-white/10 text-slate-300 hover:text-white'
            }`}
          >
            <Clock size={13} />
            <span>ลำดับจุดตรวจ ({route.waypoints.length})</span>
          </button>
        </div>
      </div>

      {/* 📊 Metrics Strip */}
      <div className="bg-slate-50 border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">จุดตรวจบนผัง:</span>
            <span className="font-bold text-slate-800">
              {route.mappedStopsCount} / {route.waypoints.length} จุด
            </span>
            {route.unmappedStopsCount > 0 && (
              <span className="text-[11px] text-amber-600 font-semibold bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                (ไม่พบพิกัด {route.unmappedStopsCount} จุด)
              </span>
            )}
          </div>
          <div className="h-3 w-px bg-slate-300 hidden sm:block" />
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">ระยะเดินตามผัง:</span>
            <span className="font-bold text-indigo-700 font-mono">
              ~{route.totalDistanceGridUnits} ช่องกริด
            </span>
          </div>
          <div className="h-3 w-px bg-slate-300 hidden sm:block" />
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">แปลงที่ตรวจ:</span>
            <span className="font-bold text-slate-800">
              {route.uniquePlotsVisited} แปลง
            </span>
          </div>
          {route.startTimeBangkok && (
            <>
              <div className="h-3 w-px bg-slate-300 hidden sm:block" />
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">เวลาเริ่ม - สิ้นสุด:</span>
                <span className="font-bold text-slate-700 font-mono">
                  {route.startTimeBangkok?.split(' ')[1] || route.startTimeBangkok || ''} - {route.endTimeBangkok?.split(' ')[1] || route.endTimeBangkok || ''}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Legend */}
        <div className="flex items-center gap-3 text-[11px] text-slate-600 font-medium">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500" />
            <span>เส้นทางปกติ</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
            <span>ส่งติดกัน (&lt;60วิ)</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            <span>เว้นช่วง (&ge;30น.)</span>
          </span>
          <span className="h-3 w-px bg-slate-300 hidden md:block" />
          <span className="hidden md:inline-flex items-center gap-1 font-bold text-[10px] bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md border border-indigo-200">
            {playbackMode === 'smooth' ? '🚶 เดินสมูท' : '⚡ ข้ามแปลง'}
          </span>
        </div>
      </div>

      {/* 🗺️ Main Workspace: Interactive Map Canvas + Route Sidebar */}
      <div className="relative flex-1 flex flex-col md:flex-row overflow-hidden min-h-[580px]">
        {/* Map Viewport Area */}
        <div className="relative flex-1 bg-slate-900 overflow-auto" ref={mapContainerRef}>
          {loadingMap && (
            <div className="absolute inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center text-white text-sm font-bold gap-2">
              <div className="w-5 h-5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
              <span>กำลังโหลดแผนผังโครงการ {selectedProject}...</span>
            </div>
          )}

          {/* Floating Zoom & Map Controls */}
          <div className="absolute top-4 right-4 z-30 flex flex-col gap-1.5 bg-slate-800/90 backdrop-blur-xs p-1 rounded-2xl border border-slate-700 shadow-xl">
            <button
              type="button"
              onClick={() => setZoomLevel(prev => Math.min(2.5, prev + 0.2))}
              className="p-2 text-slate-200 hover:text-white hover:bg-slate-700 rounded-xl transition-all cursor-pointer"
              title="ซูมเข้า"
            >
              <ZoomIn size={16} />
            </button>
            <button
              type="button"
              onClick={() => setZoomLevel(prev => Math.max(0.6, prev - 0.2))}
              className="p-2 text-slate-200 hover:text-white hover:bg-slate-700 rounded-xl transition-all cursor-pointer"
              title="ซูมออก"
            >
              <ZoomOut size={16} />
            </button>
            <button
              type="button"
              onClick={() => setZoomLevel(1.2)}
              className="p-2 text-slate-200 hover:text-white hover:bg-slate-700 rounded-xl transition-all cursor-pointer"
              title="รีเซ็ตขนาดซูม"
            >
              <Maximize2 size={16} />
            </button>
          </div>

          {/* Canvas Wrapper */}
          <div
            className="relative transition-all duration-150 origin-top-left p-8"
            style={{ width: `${canvasWidth + 64}px`, height: `${canvasHeight + 64}px` }}
          >
            {/* 1. Base Map: Grid of cells, roads, plots */}
            <div
              className="relative rounded-2xl border border-slate-700/60 overflow-hidden shadow-2xl bg-slate-950"
              style={{ width: `${canvasWidth}px`, height: `${canvasHeight}px` }}
            >
              {/* Background Grid Lines */}
              <div
                className="absolute inset-0 pointer-events-none opacity-20"
                style={{
                  backgroundImage: `linear-gradient(to right, #334155 1px, transparent 1px), linear-gradient(to bottom, #334155 1px, transparent 1px)`,
                  backgroundSize: `${cellSize}px ${cellSize}px`,
                }}
              />

              {/* Layout Cells: Roads, Parks, Plots */}
              {layoutGrid.map((c: any, i: number) => {
                if (typeof c.x !== 'number' || typeof c.y !== 'number') return null;
                const left = c.x * cellSize;
                const top = c.y * cellSize;

                if (c.type === 'road') {
                  return (
                    <div
                      key={c.id || `cell-${i}`}
                      className="absolute bg-slate-700 border border-slate-600/40 pointer-events-none flex items-center justify-center"
                      style={{ left: `${left}px`, top: `${top}px`, width: `${cellSize}px`, height: `${cellSize}px` }}
                    >
                      {/* Center road dot */}
                      <span className="w-1.5 h-1.5 rounded-full bg-yellow-400/40" />
                    </div>
                  );
                }

                if (c.type === 'park') {
                  return (
                    <div
                      key={c.id || `cell-${i}`}
                      className="absolute bg-emerald-950/80 border border-emerald-800/40 pointer-events-none"
                      style={{ left: `${left}px`, top: `${top}px`, width: `${cellSize}px`, height: `${cellSize}px` }}
                    />
                  );
                }

                if (c.type === 'plot') {
                  const isVisited = route.waypoints.some(w => String(w.plotId) === String(c.plotId));
                  return (
                    <div
                      key={c.id || `cell-${i}`}
                      className={`absolute border transition-colors ${
                        isVisited
                          ? 'bg-indigo-950/70 border-indigo-500/50 hover:bg-indigo-900/80'
                          : 'bg-slate-900/90 border-slate-800'
                      }`}
                      style={{ left: `${left}px`, top: `${top}px`, width: `${cellSize}px`, height: `${cellSize}px` }}
                    />
                  );
                }

                return null;
              })}

              {/* 2. SVG Route Paths & Arrows Overlay */}
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none z-20"
                style={{ width: `${canvasWidth}px`, height: `${canvasHeight}px` }}
              >
                <defs>
                  {/* Arrowhead marker */}
                  <marker
                    id="route-arrow"
                    viewBox="0 0 10 10"
                    refX="5"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#818cf8" />
                  </marker>
                  <marker
                    id="route-arrow-rapid"
                    viewBox="0 0 10 10"
                    refX="5"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#f43f5e" />
                  </marker>
                  <marker
                    id="route-arrow-gap"
                    viewBox="0 0 10 10"
                    refX="5"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#f59e0b" />
                  </marker>
                </defs>

                {/* Render Visible Segments */}
                {visibleSegments.map((seg, sIdx) => {
                  const d = toSvgPath(seg.pathPoints);
                  const isRapid = seg.marker === 'rapid';
                  const isLongGap = seg.marker === 'long_gap';

                  const strokeColor = isRapid ? '#f43f5e' : isLongGap ? '#f59e0b' : '#6366f1';
                  const markerId = isRapid ? 'url(#route-arrow-rapid)' : isLongGap ? 'url(#route-arrow-gap)' : 'url(#route-arrow)';

                  return (
                    <g key={seg.id || sIdx}>
                      {/* Glow underlay */}
                      <path
                        d={d}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth="8"
                        strokeOpacity="0.25"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {/* Main street path */}
                      <path
                        d={d}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={seg.isAlongRoads ? '6 4' : '4 4'}
                        markerEnd={markerId}
                        className="transition-all duration-300"
                      />
                    </g>
                  );
                })}

                {/* Active in-progress walking trail along the road */}
                {playbackMode === 'smooth' && isPlaying && activePartialPath.length >= 2 && (() => {
                  const d = toSvgPath(activePartialPath);
                  const isRapid = activeSegmentMarker === 'rapid';
                  const isLongGap = activeSegmentMarker === 'long_gap';
                  const strokeColor = isRapid ? '#f43f5e' : isLongGap ? '#f59e0b' : '#38bdf8';
                  const markerId = isRapid ? 'url(#route-arrow-rapid)' : isLongGap ? 'url(#route-arrow-gap)' : 'url(#route-arrow)';

                  return (
                    <g key="active-smooth-trail">
                      {/* Active glow trail */}
                      <path
                        d={d}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth="9"
                        strokeOpacity="0.35"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {/* Active moving line */}
                      <path
                        d={d}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray="6 4"
                        markerEnd={markerId}
                        className="animate-pulse"
                      />
                    </g>
                  );
                })()}
              </svg>

              {/* 3. Waypoint Pins */}
              {route.waypoints.map(wp => {
                if (!wp.hasCoordinates) return null;
                const isReached = wp.stopIndex <= currentStopIndex;
                const isCurrent = wp.stopIndex === currentStopIndex;

                const pinLeft = (wp.plotCenter.x + 0.5) * cellSize;
                const pinTop = (wp.plotCenter.y + 0.5) * cellSize;

                return (
                  <div
                    key={wp.inspectionId}
                    onClick={() => {
                      setCurrentStopIndex(wp.stopIndex);
                      setSelectedWaypoint(wp);
                    }}
                    className={`absolute z-30 -translate-x-1/2 -translate-y-1/2 cursor-pointer transition-all duration-200 group ${
                      isReached ? 'opacity-100 scale-100' : 'opacity-40 scale-75'
                    }`}
                    style={{ left: `${pinLeft}px`, top: `${pinTop}px` }}
                  >
                    {/* Active Ping */}
                    {isCurrent && (
                      <span className="absolute -inset-2 rounded-full bg-indigo-400 opacity-75 animate-ping pointer-events-none" />
                    )}

                    {/* Pin Body */}
                    <div
                      className={`relative w-7 h-7 sm:w-8 sm:h-8 rounded-full border-2 shadow-lg flex items-center justify-center font-black text-xs transition-transform group-hover:scale-125 ${
                        isCurrent
                          ? 'bg-amber-400 text-slate-950 border-white ring-4 ring-amber-400/50 scale-110'
                          : wp.marker === 'rapid'
                          ? 'bg-rose-500 text-white border-white'
                          : wp.marker === 'long_gap'
                          ? 'bg-amber-500 text-white border-white'
                          : wp.stopIndex === 1
                          ? 'bg-emerald-500 text-white border-white'
                          : 'bg-indigo-600 text-white border-white'
                      }`}
                    >
                      {wp.stopIndex}
                    </div>

                    {/* Plot label pill */}
                    <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1 whitespace-nowrap bg-slate-900/95 text-white text-[10px] font-bold px-2 py-0.5 rounded-full border border-slate-700 shadow-md pointer-events-none">
                      แปลง {wp.plotName}
                    </div>
                  </div>
                );
              })}

              {/* 4. Active Walker Avatar (The "GPS Tracker" pointer) */}
              {activeWp && activeWp.hasCoordinates && (
                <div
                  className={`absolute z-40 -translate-x-1/2 -translate-y-1/2 pointer-events-none transition-transform ${
                    playbackMode === 'step' ? 'duration-300' : 'duration-75'
                  }`}
                  style={{
                    left: `${((walkerCoord?.x ?? activeWp.plotCenter.x) + 0.5) * cellSize}px`,
                    top: `${((walkerCoord?.y ?? activeWp.plotCenter.y) + 0.5) * cellSize}px`,
                  }}
                >
                  <div className="relative flex items-center justify-center">
                    {/* Radar ping effect */}
                    <span
                      className={`w-12 h-12 rounded-full absolute animate-ping ${
                        isDwelling ? 'bg-emerald-400/40' : 'bg-cyan-400/20'
                      }`}
                    />

                    {/* Navigation pointer circle */}
                    <div
                      className={`w-9 h-9 rounded-full border-2 flex items-center justify-center shadow-xl backdrop-blur-xs transition-all ${
                        isDwelling
                          ? 'bg-emerald-500 text-white border-white ring-4 ring-emerald-400/40 scale-110'
                          : 'bg-slate-900/95 text-cyan-300 border-cyan-400 shadow-cyan-500/50'
                      }`}
                    >
                      <Navigation
                        size={17}
                        className="transition-transform duration-100"
                        style={{
                          transform: `rotate(${walkerHeading - 45}deg)`,
                        }}
                      />
                    </div>

                    {/* Dwell status badge when inspecting house */}
                    {isDwelling && (
                      <div className="absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap bg-emerald-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-lg border border-emerald-400 animate-bounce">
                        ตรวจงาน แปลง {activeWp.plotName}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 📋 Right/Sidebar: Waypoints Timeline Drawer */}
        {isSidebarOpen && (
          <div className="w-full md:w-80 lg:w-96 bg-white border-t md:border-t-0 md:border-l border-slate-200 flex flex-col h-auto md:h-full max-h-[600px] shrink-0">
            {/* Drawer Header */}
            <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock size={16} className="text-indigo-600" />
                <h4 className="font-black text-slate-800 text-sm">
                  ลำดับเส้นทางการตรวจ ({route.waypoints.length} งาน)
                </h4>
              </div>
              <span className="text-xs font-bold text-slate-500">
                จุดที่ {currentStopIndex} / {route.waypoints.length}
              </span>
            </div>

            {/* Stops List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {route.waypoints.length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-xs">
                  ไม่พบข้อมูลการส่งผลตรวจของโครงการนี้ในวันที่เลือก
                </div>
              ) : (
                route.waypoints.map(wp => {
                  const isCurrent = wp.stopIndex === currentStopIndex;
                  const isPassed = wp.stopIndex < currentStopIndex;

                  return (
                    <div
                      key={wp.inspectionId}
                      onClick={() => {
                        setCurrentStopIndex(wp.stopIndex);
                        setSelectedWaypoint(wp);
                      }}
                      className={`p-3 rounded-2xl border text-xs transition-all cursor-pointer ${
                        isCurrent
                          ? 'bg-indigo-50 border-indigo-400 shadow-sm ring-2 ring-indigo-300/40'
                          : isPassed
                          ? 'bg-slate-50 border-slate-200 opacity-80 hover:opacity-100 hover:border-slate-300'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 ${
                            isCurrent
                              ? 'bg-indigo-600 text-white'
                              : wp.marker === 'rapid'
                              ? 'bg-rose-500 text-white'
                              : wp.marker === 'long_gap'
                              ? 'bg-amber-500 text-white'
                              : 'bg-slate-200 text-slate-700'
                          }`}>
                            {wp.stopIndex}
                          </span>
                          <div>
                            <div className="font-black text-slate-900 flex items-center gap-1.5">
                              <span>แปลง {wp.plotName}</span>
                              {wp.visitIndexOnPlot > 1 && (
                                <span className="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.2 rounded-md">
                                  ตรวจซ้ำ #{wp.visitIndexOnPlot}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-medium line-clamp-1">
                              {wp.taskTitle}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="font-mono font-bold text-slate-700 text-[11px]">
                            {wp.submittedAtBangkok?.split(' ')[1] || wp.submittedAtBangkok || ''}
                          </span>
                        </div>
                      </div>

                      {/* Transition & Time Difference */}
                      <div className="mt-2 pt-2 border-t border-slate-150 flex items-center justify-between text-[11px]">
                        <span className="text-slate-500 font-medium">
                          {wp.stopIndex === 1
                            ? 'งานแรกของวัน'
                            : wp.transitionType === 'same_plot'
                            ? 'หลังเดิม'
                            : 'ย้ายแปลง'}
                        </span>

                        <div className="flex items-center gap-1 font-bold">
                          {wp.diffSeconds !== null && (
                            <span className="font-mono text-indigo-700">
                              +{wp.diffFormatted}
                            </span>
                          )}
                          {wp.marker === 'rapid' && (
                            <span className="text-rose-600 text-[10px] bg-rose-50 px-1.5 py-0.2 rounded-md border border-rose-200">
                              ⚡ ติดกัน
                            </span>
                          )}
                          {wp.marker === 'long_gap' && (
                            <span className="text-amber-700 text-[10px] bg-amber-50 px-1.5 py-0.2 rounded-md border border-amber-200">
                              ⏳ นาน
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Active Stop Card Action Footer */}
            {activeWp && (
              <div className="p-3.5 bg-slate-900 text-white border-t border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                    <span className="text-xs font-bold text-slate-300">
                      จุดที่ {activeWp.stopIndex}: แปลง {activeWp.plotName}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-amber-300 font-bold">
                    {activeWp.submittedAtBangkok?.split(' ')[1] || activeWp.submittedAtBangkok || ''}
                  </span>
                </div>
                <div className="text-xs text-slate-300 truncate font-medium">
                  {activeWp.taskTitle}
                </div>
                {onViewInspection && (
                  <button
                    type="button"
                    onClick={() => {
                      const matchedItem = items.find(it => it.id === activeWp.inspectionId);
                      if (matchedItem) onViewInspection(matchedItem);
                    }}
                    className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
                  >
                    <FileText size={13} />
                    <span>ดูแบบฟอร์มใบตรวจฉบับเต็ม</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 🎮 Bottom Playback Scrubber Bar (GPS Video Player Style) */}
      <div className="p-4 bg-slate-900 text-white border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
        {/* Playback Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleResetPlayback}
            className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition-all cursor-pointer"
            title="เริ่มใหม่ตั้งแต่จุดแรก"
          >
            <RotateCcw size={15} />
          </button>
          <button
            type="button"
            onClick={handleStepPrev}
            disabled={currentStopIndex <= 1}
            className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition-all disabled:opacity-40 cursor-pointer"
            title="จุดก่อนหน้า"
          >
            <SkipBack size={15} />
          </button>
          <button
            type="button"
            onClick={handlePlayToggle}
            className="px-4 py-2 bg-gradient-to-r from-indigo-500 to-indigo-600 hover:from-indigo-600 hover:to-indigo-700 text-white rounded-xl font-bold text-xs shadow-md shadow-indigo-900/40 transition-all flex items-center gap-1.5 cursor-pointer"
          >
            {isPlaying ? (
              <>
                <Pause size={15} />
                <span>หยุดพัก</span>
              </>
            ) : (
              <>
                <Play size={15} />
                <span>เล่นเส้นทาง GPS</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleStepNext}
            disabled={currentStopIndex >= route.waypoints.length}
            className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition-all disabled:opacity-40 cursor-pointer"
            title="จุดถัดไป"
          >
            <SkipForward size={15} />
          </button>

          {/* Speed Toggle */}
          <div className="flex items-center bg-slate-800 rounded-xl p-0.5 border border-slate-700 ml-1">
            {[1, 2, 4].map(spd => (
              <button
                key={spd}
                type="button"
                onClick={() => setPlaybackSpeed(spd)}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  playbackSpeed === spd ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          {/* Mode Switcher: Smooth vs Step */}
          <div className="flex items-center bg-slate-800 rounded-xl p-0.5 border border-slate-700 ml-1">
            <button
              type="button"
              onClick={() => {
                setPlaybackMode('smooth');
                setIsPlaying(false);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer ${
                playbackMode === 'smooth'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="โหมดเดินสมูทตามถนนจริง"
            >
              <Footprints size={13} />
              <span>เดินตามถนน (Smooth)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaybackMode('step');
                setIsPlaying(false);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer ${
                playbackMode === 'step'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="โหมดข้ามทีละแปลงแบบเดิม"
            >
              <Zap size={13} />
              <span>ข้ามทีละแปลง (Jump)</span>
            </button>
          </div>
        </div>

        {/* Scrubber Slider */}
        <div className="flex-1 w-full flex items-center gap-3 max-w-xl">
          <span className="text-xs font-mono font-bold text-indigo-300 shrink-0">
            {activeWp?.submittedAtBangkok?.split(' ')[1] || '00:00:00'}
          </span>
          <input
            type="range"
            min="1"
            max={Math.max(1, route.waypoints.length)}
            value={currentStopIndex}
            onChange={e => {
              setIsPlaying(false);
              setCurrentStopIndex(Number(e.target.value));
            }}
            className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-700 rounded-lg outline-none"
          />
          <span className="text-xs font-bold text-slate-400 shrink-0">
            จุดที่ {currentStopIndex} / {route.waypoints.length}
          </span>
        </div>
      </div>
    </div>
  );
}
