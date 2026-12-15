'use client';

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import {
  LivingSiteWorld,
  HousePlot,
  SiteCharacter,
  GraphicQuality,
  SiteDisplayMode,
  SiteActivityEvent,
  AttentionPoint,
  InspectionQueueItem,
  PrototypeExperimentConfig,
  PrototypeModelKey,
  EntranceGatePlacement
} from '@/lib/livingSite/types';
import { generateDemoLivingSiteWorld } from '@/lib/livingSite/demoData';
import { adaptBuildTrackProjectToLivingSite, AdaptProjectDataParams } from '@/lib/livingSite/projectAdapter';
import { deriveSiteStateAtTime } from '@/lib/livingSite/eventModel';
import { validateBuildingPlacement, rotationToCardinalFacing } from '@/lib/livingSite/coordinates';
import {
  DEFAULT_PROTOTYPE_EXPERIMENT_CONFIG,
  applyPrototypeExperimentToWorld,
  preloadPrototypeModelsForPlots
} from '@/lib/livingSite/prototypeModels';
import { LivingSiteCanvas, CanvasCameraControls } from './LivingSiteCanvas';
import { LivingSiteUI } from './LivingSiteUI';
import { LivingSiteListView } from './LivingSiteListView';
import { SiteAmbientAudioEngine } from '@/lib/livingSite/ambientAudio';
import { computeDaylightMood, resolveSiteWeatherCondition } from '@/lib/livingSite/proceduralMeshes';
import {
  buildTimeLapseMilestones,
  deriveHousesAtTimeLapseDate
} from '@/lib/livingSite/timeLapse';

export interface LivingSiteSimulationProps {
  selectedProject?: any;
  plots?: any[];
  plotBounds?: Record<string, { minX: number; minY: number; maxX: number; maxY: number }>;
  mapGrid?: any[];
  gridCols?: number;
  gridRows?: number;
  plotStatusCache?: Record<string, { planned: number; actual: number; status: string; label: string }>;
  getPlotOverallStatus?: (plotId: string) => any;
  plotsActiveToday?: Set<string>;
  allUpdatesRecord?: any[];
  plotTaskAssignments?: any[];
  defects?: any[];
  taskTemplates?: any[];
  houseTypes?: any[];
  selectedDate?: string;
  weatherInfo?: any;
  setSelectedPlot?: (plot: any) => void;
  setSelectedTask?: (task: any) => void;
  setView?: (v: string) => void;
  initialPrototypeExperiment?: Partial<PrototypeExperimentConfig>;
}

const EMPTY_ARRAY: any[] = [];
const EMPTY_OBJECT: Record<string, any> = {};
const EMPTY_STRING_SET = new Set<string>();

export const LivingSiteSimulation: React.FC<LivingSiteSimulationProps> = ({
  selectedProject,
  plots = EMPTY_ARRAY,
  plotBounds = EMPTY_OBJECT,
  mapGrid = EMPTY_ARRAY,
  gridCols = 30,
  gridRows = 20,
  plotStatusCache = EMPTY_OBJECT,
  getPlotOverallStatus,
  plotsActiveToday = EMPTY_STRING_SET,
  allUpdatesRecord = EMPTY_ARRAY,
  plotTaskAssignments = EMPTY_ARRAY,
  defects = EMPTY_ARRAY,
  taskTemplates = EMPTY_ARRAY,
  houseTypes = EMPTY_ARRAY,
  selectedDate = new Date().toISOString().slice(0, 10),
  weatherInfo,
  setSelectedPlot,
  setSelectedTask,
  setView,
  initialPrototypeExperiment
}) => {
  const cameraRef = useRef<CanvasCameraControls | null>(null);
  const simWrapperRef = useRef<HTMLDivElement | null>(null);

  // Fullscreen mode state
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen(prev => !prev);
  }, []);

  // Listen for Escape key to exit fullscreen
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen]);

  // Non-passive wheel listener on simulation container to strictly prevent outer page scrolling during 3D zoom
  useEffect(() => {
    const el = simWrapperRef.current;
    if (!el) return;

    const handleWheelNative = (e: WheelEvent) => {
      // If the cursor is inside an inner scrollable panel (like plot details or timeline drawer)
      const target = e.target as HTMLElement | null;
      const scrollable = target?.closest('.overflow-y-auto, .overflow-auto');
      if (scrollable && scrollable.scrollHeight > scrollable.clientHeight) {
        // Allow inner list to scroll normally, but stop event from propagating to outer window
        e.stopPropagation();
        return;
      }

      // Over 3D scene or UI control bar: zoom the 3D camera and strictly prevent outer window from scrolling!
      e.preventDefault();
      e.stopPropagation();

      const factor = e.deltaY > 0 ? 1.12 : 0.88;
      cameraRef.current?.zoomByFactor(factor);
    };

    el.addEventListener('wheel', handleWheelNative, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheelNative);
    };
  }, []);

  // 1. WebGL Support Detection
  const [isWebGLSupported, setIsWebGLSupported] = useState<boolean>(true);

  useEffect(() => {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      setIsWebGLSupported(!!gl);
    } catch {
      setIsWebGLSupported(false);
    }
  }, []);

  // 2. Data Modes: 'demo' vs 'live'
  // When plots are provided, start in Live Data mode; otherwise default to Demo simulation
  const [isDemoMode, setIsDemoMode] = useState<boolean>(plots.length === 0);

  // 3. UI State & Exploration Controls
  const [quality, setQuality] = useState<GraphicQuality>('medium');
  const [displayMode, setDisplayMode] = useState<SiteDisplayMode>('inspection');
  const [viewMode, setViewMode] = useState<'3d' | 'list'>('3d');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedHouse, setSelectedHouse] = useState<HousePlot | null>(null);
  const [selectedCharacter, setSelectedCharacter] = useState<SiteCharacter | null>(null);
  const [selectedFacility, setSelectedFacility] = useState<any | null>(null);
  const [followedCharacterId, setFollowedCharacterId] = useState<string | null>(null);
  const [showActiveWorkers, setShowActiveWorkers] = useState<boolean>(true);
  const [showThoughtBubbles, setShowThoughtBubbles] = useState<boolean>(true);
  const [showPlotLabels, setShowPlotLabels] = useState<boolean>(true);
  const [isAmbientAudioEnabled, setIsAmbientAudioEnabled] = useState<boolean>(false);
  const ambientAudioRef = useRef<SiteAmbientAudioEngine | null>(null);
  const [isAutoOrbit, setIsAutoOrbit] = useState<boolean>(false);
  const [lightingOverride, setLightingOverride] = useState<'auto' | 'evening' | 'night' | 'midday'>('auto');
  const [weatherOverride, setWeatherOverride] = useState<'live' | 'rain' | 'storm' | 'clear'>('live');
  const [isPlacingGate, setIsPlacingGate] = useState<boolean>(false);
  const [customGatePlacement, setCustomGatePlacement] = useState<EntranceGatePlacement | null>(null);

  const cycleLightingOverride = useCallback(() => {
    setLightingOverride(prev =>
      prev === 'auto' ? 'evening' : prev === 'evening' ? 'night' : prev === 'night' ? 'midday' : 'auto'
    );
  }, []);

  const cycleWeatherOverride = useCallback(() => {
    setWeatherOverride(prev =>
      prev === 'live' ? 'rain' : prev === 'rain' ? 'storm' : prev === 'storm' ? 'clear' : 'live'
    );
  }, []);

  const effectiveWeatherInfo = useMemo(() => {
    if (weatherOverride === 'rain') return { currentDetails: { icon: '🌧️', text: 'ฝนตก' } };
    if (weatherOverride === 'storm') return { currentDetails: { icon: '⛈️', text: 'ฝนตกหนัก' } };
    if (weatherOverride === 'clear') return { currentDetails: { icon: '☀️', text: 'ฟ้าใส แดดแรง' } };
    return weatherInfo;
  }, [weatherOverride, weatherInfo]);

  // Exploration Tools State: Attention Queue, Day Replay, 4D Time-Lapse & Sun Path Analyzer
  const [currentAttentionIndex, setCurrentAttentionIndex] = useState<number>(0);
  const [isReplayActive, setIsReplayActive] = useState<boolean>(false);
  const [replayTime, setReplayTime] = useState<string>('12:00');
  const [isReplayPlaying, setIsReplayPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<number>(1);

  // 4D Construction Time-Lapse Scrubber
  const [isTimeLapseOpen, setIsTimeLapseOpen] = useState<boolean>(false);
  const [isTimeLapsePlaying, setIsTimeLapsePlaying] = useState<boolean>(false);
  const [timeLapseSpeed, setTimeLapseSpeed] = useState<number>(1);
  const timeLapseMilestones = useMemo(
    () => buildTimeLapseMilestones(allUpdatesRecord, selectedDate, isDemoMode),
    [allUpdatesRecord, selectedDate, isDemoMode]
  );
  const [timeLapseIndex, setTimeLapseIndex] = useState<number>(Math.max(0, timeLapseMilestones.length - 1));

  useEffect(() => {
    setTimeLapseIndex(Math.max(0, timeLapseMilestones.length - 1));
    setIsTimeLapsePlaying(false);
  }, [timeLapseMilestones.length, isDemoMode]);

  useEffect(() => {
    if (!isTimeLapseOpen || !isTimeLapsePlaying || timeLapseMilestones.length < 2) return;
    const timer = setInterval(() => {
      setTimeLapseIndex(prev => {
        if (prev >= timeLapseMilestones.length - 1) {
          setIsTimeLapsePlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, Math.max(240, 1100 / timeLapseSpeed));
    return () => clearInterval(timer);
  }, [isTimeLapseOpen, isTimeLapsePlaying, timeLapseSpeed, timeLapseMilestones.length]);

  // Sun & Shadow Path Analyzer (06:00 - 18:00) + Live Compass Angle
  const [isSunPanelOpen, setIsSunPanelOpen] = useState<boolean>(false);
  const [sunHour, setSunHour] = useState<number>(10.5);
  const [cameraRotationRad, setCameraRotationRad] = useState<number>(Math.PI / 4);

  const sunTimeStr = useMemo(() => {
    const h = Math.floor(sunHour);
    const m = Math.round((sunHour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }, [sunHour]);

  const effectiveTimeOfDayStr = isSunPanelOpen
    ? sunTimeStr
    : isReplayActive
    ? replayTime
    : lightingOverride === 'evening'
    ? '17:30'
    : lightingOverride === 'night'
    ? '20:30'
    : lightingOverride === 'midday'
    ? '12:00'
    : undefined;

  // Web Audio Ambient Site Sound Engine (strictly OFF until user clicks 🔊)
  useEffect(() => {
    if (isAmbientAudioEnabled && !ambientAudioRef.current) {
      ambientAudioRef.current = new SiteAmbientAudioEngine();
    }
    const engine = ambientAudioRef.current;
    if (!engine) return;
    const mood = computeDaylightMood(effectiveTimeOfDayStr);
    const weather = resolveSiteWeatherCondition(effectiveWeatherInfo);
    engine.updateMood(mood.period, weather.kind);
    engine.setEnabled(isAmbientAudioEnabled);
  }, [isAmbientAudioEnabled, effectiveTimeOfDayStr, effectiveWeatherInfo]);

  useEffect(() => {
    return () => {
      ambientAudioRef.current?.dispose();
      ambientAudioRef.current = null;
    };
  }, []);

  // Day Replay Auto-Playback Timer
  useEffect(() => {
    if (!isReplayActive || !isReplayPlaying) return;

    const interval = setInterval(() => {
      setReplayTime(prev => {
        const [h, m] = prev.split(':').map(Number);
        let totalMin = h * 60 + m + 10;
        if (totalMin > 18 * 60) {
          setIsReplayPlaying(false);
          return '18:00';
        }
        const nextH = Math.floor(totalMin / 60);
        const nextM = totalMin % 60;
        return `${String(nextH).padStart(2, '0')}:${String(nextM).padStart(2, '0')}`;
      });
    }, 800 / replaySpeed);

    return () => clearInterval(interval);
  }, [isReplayActive, isReplayPlaying, replaySpeed]);

  // House Placement Local State & Saving Status
  const [customPlacements, setCustomPlacements] = useState<
    Record<string, { offsetX: number; offsetZ: number; rotation: number }>
  >({});
  const [isSavingPlacement, setIsSavingPlacement] = useState<boolean>(false);
  const [savePlacementStatus, setSavePlacementStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Prototype 3D Model Experiment State (Opt-in, reversible, scoped)
  const [prototypeConfig, setPrototypeConfig] = useState<PrototypeExperimentConfig>(() => ({
    ...DEFAULT_PROTOTYPE_EXPERIMENT_CONFIG,
    ...(initialPrototypeExperiment || {})
  }));
  const [prototypeCacheEpoch, setPrototypeCacheEpoch] = useState<number>(0);
  const [prototypeLoadStatus, setPrototypeLoadStatus] = useState<{
    isLoading: boolean;
    loadedKeys: PrototypeModelKey[];
    failedKeys: Array<{ key: PrototypeModelKey; error: string }>;
  }>({
    isLoading: false,
    loadedKeys: [],
    failedKeys: []
  });
  const loadRequestEpochRef = useRef<number>(0);

  // Clear custom placements & selected house when switching projects so old project state never leaks
  const activeProjectKey = isDemoMode
    ? 'DEMO_PROJECT'
    : String(selectedProject?.id || selectedProject?.name || 'LIVE_PROJECT');
  const prevProjectKeyRef = useRef<string>(activeProjectKey);
  useEffect(() => {
    if (prevProjectKeyRef.current !== activeProjectKey) {
      prevProjectKeyRef.current = activeProjectKey;
      setSelectedHouse(null);
      setSelectedCharacter(null);
      setSelectedFacility(null);
      setIsPlacingGate(false);
    }
  }, [activeProjectKey]);

  // Load saved per-project Entrance Gatehouse placement from localStorage
  useEffect(() => {
    try {
      const storageKey = `buildtrack_3d_gate_${activeProjectKey}`;
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Number.isFinite(parsed.x) && Number.isFinite(parsed.z)) {
          setCustomGatePlacement({
            x: Number(parsed.x),
            z: Number(parsed.z),
            rotationY: Number(parsed.rotationY) || 0
          });
          return;
        }
      }
    } catch {
      // Ignore storage errors
    }
    setCustomGatePlacement(null);
  }, [activeProjectKey]);

  const handlePlaceGate = useCallback(
    (placement: EntranceGatePlacement) => {
      setCustomGatePlacement(placement);
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(`buildtrack_3d_gate_${activeProjectKey}`, JSON.stringify(placement));
        }
      } catch {
        // Ignore storage errors
      }
    },
    [activeProjectKey]
  );

  const handleRotateGate = useCallback(() => {
    setCustomGatePlacement(prev => {
      if (!prev) return prev;
      const next: EntranceGatePlacement = {
        ...prev,
        rotationY: (prev.rotationY + Math.PI / 2) % (Math.PI * 2)
      };
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(`buildtrack_3d_gate_${activeProjectKey}`, JSON.stringify(next));
        }
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, [activeProjectKey]);

  const handleRemoveGate = useCallback(() => {
    setCustomGatePlacement(null);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(`buildtrack_3d_gate_${activeProjectKey}`);
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeProjectKey]);

  // 4. Generate or Adapt World Data
  const world = useMemo<LivingSiteWorld>(() => {
    const rawWorld = isDemoMode
      ? generateDemoLivingSiteWorld(selectedDate, selectedProject?.name)
      : adaptBuildTrackProjectToLivingSite({
          projectName: selectedProject?.name || 'โครงการ BuildTrack',
          selectedDate,
          plots,
          plotBounds,
          mapGrid,
          gridCols,
          gridRows,
          allUpdatesRecord,
          plotTaskAssignments,
          defects,
          taskTemplates,
          houseTypes,
          plotStatusCache,
          getPlotOverallStatus,
          plotsActiveToday
        });

    const placedHouses =
      Object.keys(customPlacements).length === 0
        ? rawWorld.houses
        : rawWorld.houses.map(h => {
            const custom = customPlacements[h.id];
            if (!custom) return h;
            const { offsetX, offsetZ, rotation } = custom;
            const bWorldX = (h.parcelCenterX ?? h.worldX) + offsetX;
            const bWorldZ = (h.parcelCenterZ ?? h.worldZ) + offsetZ;
            const facing = rotationToCardinalFacing(rotation);

            const check =
              h.cells && h.cells.length > 0
                ? validateBuildingPlacement({
                    plotCells: h.cells,
                    roadCells: (rawWorld.environment.roadCells as any) || [],
                    anchorWorld: { x: h.parcelCenterX ?? h.worldX, z: h.parcelCenterZ ?? h.worldZ },
                    offsetX,
                    offsetZ,
                    rotation,
                    buildingWidth: h.buildingWidth || 5.2,
                    buildingDepth: h.buildingDepth || 5.0,
                    cols: gridCols,
                    rows: gridRows
                  })
                : { isValid: true };

            return {
              ...h,
              placementOffset: { x: offsetX, z: offsetZ },
              placementRotation: rotation,
              facingDirection: facing,
              buildingWorldX: bWorldX,
              buildingWorldZ: bWorldZ,
              isPlacementValid: check.isValid,
              placementViolationText: check.reason
            };
          });

    const protoApplied = applyPrototypeExperimentToWorld({
      houses: placedHouses,
      characters: rawWorld.characters,
      config: prototypeConfig
    });

    return {
      ...rawWorld,
      houses: protoApplied.houses,
      characters: protoApplied.characters
    };
  }, [
    isDemoMode,
    selectedProject,
    selectedDate,
    plots,
    plotBounds,
    mapGrid,
    gridCols,
    gridRows,
    allUpdatesRecord,
    defects,
    taskTemplates,
    houseTypes,
    plotStatusCache,
    getPlotOverallStatus,
    plotsActiveToday,
    customPlacements,
    prototypeConfig
  ]);

  // Derive stable sorted string of prototype model keys needed for the current world
  const neededPrototypeKeysStr = useMemo(() => {
    if (!prototypeConfig.enabled) return '';
    const keys = new Set<PrototypeModelKey>();
    for (const h of world.houses) {
      if (h.prototypeMatch?.matched && h.prototypeMatch.shouldRenderInScene && h.prototypeMatch.modelKey) {
        keys.add(h.prototypeMatch.modelKey);
      }
    }
    return Array.from(keys).sort().join(',');
  }, [prototypeConfig.enabled, world.houses]);

  const housesForPreloadRef = useRef(world.houses);
  housesForPreloadRef.current = world.houses;

  // Preload prototype GLB models with stale-load cancellation on project/config change
  useEffect(() => {
    loadRequestEpochRef.current += 1;
    const myEpoch = loadRequestEpochRef.current;
    let cancelled = false;

    if (!prototypeConfig.enabled || !neededPrototypeKeysStr) {
      setPrototypeLoadStatus(prev =>
        prev.isLoading || prev.loadedKeys.length > 0 || prev.failedKeys.length > 0
          ? { isLoading: false, loadedKeys: [], failedKeys: [] }
          : prev
      );
      return;
    }

    setPrototypeLoadStatus(prev => (prev.isLoading ? prev : { ...prev, isLoading: true }));

    preloadPrototypeModelsForPlots(housesForPreloadRef.current, prototypeConfig).then(res => {
      if (cancelled || loadRequestEpochRef.current !== myEpoch) {
        return;
      }
      setPrototypeLoadStatus({
        isLoading: false,
        loadedKeys: res.loadedKeys,
        failedKeys: res.failedKeys
      });
      setPrototypeCacheEpoch(prev => prev + 1);
    });

    return () => {
      cancelled = true;
    };
  }, [
    activeProjectKey,
    prototypeConfig.enabled,
    neededPrototypeKeysStr
  ]);

  // 4D Construction Time-Lapse derived state (when 4D Scrubber is open)
  const timeLapseResult = useMemo(() => {
    if (!isTimeLapseOpen) return null;
    return deriveHousesAtTimeLapseDate({
      houses: world.houses,
      allUpdatesRecord,
      taskTemplates,
      milestones: timeLapseMilestones,
      milestoneIndex: timeLapseIndex,
      isDemoMode
    });
  }, [isTimeLapseOpen, world.houses, allUpdatesRecord, taskTemplates, timeLapseMilestones, timeLapseIndex, isDemoMode]);

  // Active World (Sliced truthfully during 4D Time-Lapse or Day Replay, or using real-time world)
  const activeWorld = useMemo<LivingSiteWorld>(() => {
    if (isTimeLapseOpen && timeLapseResult) {
      const protoTimed = applyPrototypeExperimentToWorld({
        houses: timeLapseResult.houses,
        characters: world.characters,
        config: prototypeConfig
      });
      return {
        ...world,
        houses: protoTimed.houses,
        characters: protoTimed.characters
      };
    }

    if (!isReplayActive || !world.events || world.events.length === 0) {
      return world;
    }

    const cutoffIso = `${selectedDate}T${replayTime}:00+07:00`;
    const { characters: slicedChars, updatedHouses: slicedHouses } = deriveSiteStateAtTime({
      events: world.events,
      houses: world.houses,
      cutoffTimeIso: cutoffIso
    });

    const protoSliced = applyPrototypeExperimentToWorld({
      houses: slicedHouses,
      characters: slicedChars,
      config: prototypeConfig
    });

    return {
      ...world,
      characters: protoSliced.characters,
      houses: protoSliced.houses
    };
  }, [world, isTimeLapseOpen, timeLapseResult, isReplayActive, replayTime, selectedDate, prototypeConfig]);

  // Keep selectedHouse actively in sync with updated world coordinates and placement validation
  const activeSelectedHouse = useMemo(() => {
    if (!selectedHouse) return null;
    return activeWorld.houses.find(h => h.id === selectedHouse.id) || selectedHouse;
  }, [activeWorld.houses, selectedHouse]);

  // Attention Queue Handlers
  const handleAttentionSelect = useCallback((item: AttentionPoint) => {
    const targetHouse = activeWorld.houses.find(h => h.id === item.plotId || h.plotName === item.plotName);
    if (targetHouse) {
      setSelectedHouse(targetHouse);
      setSelectedCharacter(null);
      setSelectedFacility(null);
      cameraRef.current?.focusPlot(targetHouse.id);
    }
  }, [activeWorld.houses]);

  const handleNextAttention = useCallback(() => {
    const list = activeWorld.attentionPoints || [];
    if (list.length === 0) return;
    const nextIdx = (currentAttentionIndex + 1) % list.length;
    setCurrentAttentionIndex(nextIdx);
    handleAttentionSelect(list[nextIdx]);
  }, [activeWorld.attentionPoints, currentAttentionIndex, handleAttentionSelect]);

  const handlePrevAttention = useCallback(() => {
    const list = activeWorld.attentionPoints || [];
    if (list.length === 0) return;
    const prevIdx = (currentAttentionIndex - 1 + list.length) % list.length;
    setCurrentAttentionIndex(prevIdx);
    handleAttentionSelect(list[prevIdx]);
  }, [activeWorld.attentionPoints, currentAttentionIndex, handleAttentionSelect]);

  const handleSelectEvent = useCallback((event: SiteActivityEvent) => {
    const targetHouse = activeWorld.houses.find(h => h.id === event.plotId || h.plotName === event.plotName);
    if (targetHouse) {
      setSelectedHouse(targetHouse);
      setSelectedCharacter(null);
      setSelectedFacility(null);
      cameraRef.current?.focusPlot(targetHouse.id);
    }
  }, [activeWorld.houses]);

  // Placement Control Handlers
  const handleRotateHouse = useCallback((plotId: string, deltaAngle: number) => {
    const house = world.houses.find(h => h.id === plotId);
    if (!house) return;
    const currentRot = house.placementRotation || 0;
    const nextRot = Math.round((currentRot + deltaAngle) / (Math.PI / 2)) * (Math.PI / 2);
    setCustomPlacements(prev => ({
      ...prev,
      [plotId]: {
        offsetX: prev[plotId]?.offsetX ?? (house.placementOffset?.x || 0),
        offsetZ: prev[plotId]?.offsetZ ?? (house.placementOffset?.z || 0),
        rotation: nextRot
      }
    }));
    setSavePlacementStatus(null);
  }, [world.houses]);

  const handleNudgeHouse = useCallback((plotId: string, dx: number, dz: number) => {
    const house = world.houses.find(h => h.id === plotId);
    if (!house) return;
    const currentOffset = house.placementOffset || { x: 0, z: 0 };
    setCustomPlacements(prev => ({
      ...prev,
      [plotId]: {
        offsetX: Number(((prev[plotId]?.offsetX ?? currentOffset.x) + dx).toFixed(2)),
        offsetZ: Number(((prev[plotId]?.offsetZ ?? currentOffset.z) + dz).toFixed(2)),
        rotation: prev[plotId]?.rotation ?? (house.placementRotation || 0)
      }
    }));
    setSavePlacementStatus(null);
  }, [world.houses]);

  const handleResetPlacement = useCallback((plotId: string) => {
    setCustomPlacements(prev => {
      const next = { ...prev };
      delete next[plotId];
      return next;
    });
    setSavePlacementStatus(null);
  }, []);

  const handleSavePlacement = useCallback(async (plotId: string) => {
    const house = world.houses.find(h => h.id === plotId);
    if (!house) return;
    if (house.isPlacementValid === false) {
      setSavePlacementStatus({
        type: 'error',
        message: 'ไม่สามารถบันทึกได้เนื่องจากตัวบ้านล้ำออกนอกแนวเขตแปลง'
      });
      return;
    }

    setIsSavingPlacement(true);
    setSavePlacementStatus(null);

    try {
      if (isDemoMode || !selectedProject?.name) {
        setSavePlacementStatus({
          type: 'success',
          message: 'บันทึกตำแหน่งในเซสชันเรียบร้อย (โหมดจำลอง)'
        });
        return;
      }

      const existingLayout = Array.isArray(selectedProject.layout_data) ? selectedProject.layout_data : [];
      const filteredLayout = existingLayout.filter(
        (item: any) => !(item.type === 'placement' && String(item.plotId) === String(plotId))
      );
      const newPlacementItem = {
        id: `PLACEMENT_${plotId}`,
        type: 'placement',
        plotId: plotId,
        offsetX: house.placementOffset?.x || 0,
        offsetZ: house.placementOffset?.z || 0,
        rotation: house.placementRotation || 0,
        facing: house.facingDirection || 'south'
      };
      const updatedLayout = [...filteredLayout, newPlacementItem];

      const { error } = await supabase
        .from('projects')
        .update({ layout_data: updatedLayout })
        .eq('name', selectedProject.name);

      if (error) throw error;

      selectedProject.layout_data = updatedLayout;
      setSavePlacementStatus({
        type: 'success',
        message: 'บันทึกตำแหน่งตัวบ้านในผังโครงการเรียบร้อย'
      });
    } catch (err: any) {
      setSavePlacementStatus({
        type: 'error',
        message: err.message || 'บันทึกไม่สำเร็จ'
      });
    } finally {
      setIsSavingPlacement(false);
    }
  }, [world.houses, isDemoMode, selectedProject]);

  // 5. Search filtering & auto camera focus
  const handleSearchChange = (q: string) => {
    setSearchQuery(q);
    if (!q.trim()) return;

    const lower = q.toLowerCase();
    // Search house plot
    const matchedHouse = world.houses.find(
      h => h.plotName.toLowerCase().includes(lower) || h.id.toLowerCase().includes(lower)
    );
    if (matchedHouse) {
      setSelectedHouse(matchedHouse);
      setSelectedCharacter(null);
      cameraRef.current?.focusPlot(matchedHouse.id);
      return;
    }

    // Search character
    const matchedChar = world.characters.find(
      c => c.name.toLowerCase().includes(lower) || c.roleLabel.toLowerCase().includes(lower)
    );
    if (matchedChar) {
      setSelectedCharacter(matchedChar);
      setSelectedHouse(null);
      setFollowedCharacterId(matchedChar.id);
    }
  };

  const handleOpenFullPlotDetail = (plotId: string) => {
    const rawPlot = plots.find(p => String(p.id) === plotId || p.plot_name === plotId);
    if (rawPlot && setSelectedPlot) {
      setSelectedPlot(rawPlot);
      if (setView) setView('detail');
    }
  };

  const totalPlotsCount = useMemo(() => {
    return activeWorld.houses.length;
  }, [activeWorld.houses]);

  const activePlotsCount = useMemo(() => {
    if (isDemoMode) {
      return activeWorld.houses.filter(h => h.activeWorkerIds.length > 0).length;
    }
    return plots.filter(p => plotsActiveToday.has(String(p.id)) || plotsActiveToday.has(p.plot_name)).length;
  }, [isDemoMode, activeWorld.houses, plots, plotsActiveToday]);

  return (
    <div
      className={`font-sans overscroll-contain transition-all duration-300 ${
        isFullscreen
          ? 'fixed inset-0 z-50 w-screen h-screen rounded-none bg-slate-950 overflow-hidden'
          : 'relative w-full rounded-3xl overflow-hidden shadow-2xl border border-slate-800 bg-slate-950'
      }`}
    >
      {/* 3D WebGL Canvas or Fallback List */}
      {viewMode === '3d' && isWebGLSupported ? (
        <div
          ref={simWrapperRef}
          className={`relative w-full overscroll-contain ${
            isFullscreen ? 'h-full' : 'h-[760px] lg:h-[840px] min-h-[680px]'
          }`}
        >
          <LivingSiteCanvas
            ref={cameraRef}
            world={activeWorld}
            quality={quality}
            displayMode={displayMode}
            selectedHouseId={activeSelectedHouse?.id}
            selectedCharacterId={selectedCharacter?.id}
            followedCharacterId={followedCharacterId || undefined}
            roleFilter={roleFilter}
            prototypeCacheEpoch={prototypeCacheEpoch}
            showCharacterModels={showActiveWorkers}
            showThoughtBubbles={showThoughtBubbles}
            showPlotLabels={showPlotLabels}
            activeWorkersOnly={true}
            timeOfDayStr={effectiveTimeOfDayStr}
            weatherInfo={effectiveWeatherInfo}
            isAutoOrbit={isAutoOrbit}
            onStopAutoOrbit={() => setIsAutoOrbit(false)}
            customGatePlacement={customGatePlacement}
            isPlacingGate={isPlacingGate}
            onPlaceGate={handlePlaceGate}
            onCameraRotationChange={setCameraRotationRad}
            onSelectHouse={h => {
              setSelectedHouse(h);
              if (h) {
                setSelectedCharacter(null);
                setSelectedFacility(null);
              }
            }}
            onSelectCharacter={c => {
              setSelectedCharacter(c);
              if (c) {
                setSelectedHouse(null);
                setSelectedFacility(null);
              }
            }}
            onSelectFacility={f => {
              setSelectedFacility(f);
              if (f) {
                setSelectedHouse(null);
                setSelectedCharacter(null);
              }
            }}
            onFollowCharacter={setFollowedCharacterId}
          />

          {/* Floating UI HUD */}
          <LivingSiteUI
            projectName={activeWorld.projectName}
            dateStr={activeWorld.dateStr}
            scaleLabel={activeWorld.environment.scaleLabel}
            isDemoMode={isDemoMode}
            quality={quality}
            displayMode={displayMode}
            viewMode={viewMode}
            roleFilter={roleFilter}
            searchQuery={searchQuery}
            totalPlotsCount={totalPlotsCount}
            activePlotsCount={activePlotsCount}
            selectedHouse={activeSelectedHouse}
            selectedCharacter={selectedCharacter}
            selectedFacility={selectedFacility}
            followedCharacterId={followedCharacterId}
            events={activeWorld.events || []}
            attentionPoints={activeWorld.attentionPoints || []}
            pendingInspections={activeWorld.pendingInspections || []}
            currentAttentionIndex={currentAttentionIndex}
            onNextAttention={handleNextAttention}
            onPrevAttention={handlePrevAttention}
            onSelectAttentionPoint={handleAttentionSelect}
            isReplayActive={isReplayActive}
            replayTime={replayTime}
            isReplayPlaying={isReplayPlaying}
            replaySpeed={replaySpeed}
            onToggleReplay={() => {
              setIsReplayActive(!isReplayActive);
              setIsReplayPlaying(false);
            }}
            onReplayTimeChange={setReplayTime}
            onToggleReplayPlay={() => setIsReplayPlaying(!isReplayPlaying)}
            onChangeReplaySpeed={setReplaySpeed}
            onSelectEvent={handleSelectEvent}
            onChangeDisplayMode={setDisplayMode}
            onToggleDemoMode={() => setIsDemoMode(!isDemoMode)}
            onChangeQuality={setQuality}
            onChangeViewMode={setViewMode}
            onChangeRoleFilter={setRoleFilter}
            onChangeSearchQuery={handleSearchChange}
            onSelectHouse={h => {
              setSelectedHouse(h);
              if (h) {
                setSelectedCharacter(null);
                setSelectedFacility(null);
              }
            }}
            onSelectCharacter={c => {
              setSelectedCharacter(c);
              if (c) {
                setSelectedHouse(null);
                setSelectedFacility(null);
              }
            }}
            onSelectFacility={setSelectedFacility}
            onRotateHouse={handleRotateHouse}
            onNudgeHouse={handleNudgeHouse}
            onSavePlacement={handleSavePlacement}
            onResetPlacement={handleResetPlacement}
            isSavingPlacement={isSavingPlacement}
            savePlacementStatus={savePlacementStatus}
            onFollowCharacter={setFollowedCharacterId}
            onResetCamera={() => {
              setIsAutoOrbit(false);
              cameraRef.current?.resetToIsometric();
            }}
            onFitAll={() => cameraRef.current?.fitAll()}
            isAutoOrbit={isAutoOrbit}
            onToggleAutoOrbit={() => setIsAutoOrbit(prev => !prev)}
            lightingOverride={lightingOverride}
            onCycleLightingOverride={cycleLightingOverride}
            weatherOverride={weatherOverride}
            onCycleWeatherOverride={cycleWeatherOverride}
            isPlacingGate={isPlacingGate}
            hasCustomGate={Boolean(customGatePlacement)}
            onTogglePlacingGate={() => setIsPlacingGate(prev => !prev)}
            onRotateGate={handleRotateGate}
            onRemoveGate={handleRemoveGate}
            onRotateCW={() => cameraRef.current?.rotateCW()}
            onRotateCCW={() => cameraRef.current?.rotateCCW()}
            onZoomIn={() => cameraRef.current?.zoomIn()}
            onZoomOut={() => cameraRef.current?.zoomOut()}
            onOpenFullPlotDetail={handleOpenFullPlotDetail}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
            houses={activeWorld.houses}
            prototypeConfig={prototypeConfig}
            onChangePrototypeConfig={setPrototypeConfig}
            prototypeLoadStatus={prototypeLoadStatus}
            showActiveWorkers={showActiveWorkers}
            onToggleActiveWorkers={() => setShowActiveWorkers(prev => !prev)}
            showThoughtBubbles={showThoughtBubbles}
            onToggleThoughtBubbles={() => setShowThoughtBubbles(prev => !prev)}
            showPlotLabels={showPlotLabels}
            onTogglePlotLabels={() => setShowPlotLabels(prev => !prev)}
            isAmbientAudioEnabled={isAmbientAudioEnabled}
            onToggleAmbientAudio={() => setIsAmbientAudioEnabled(prev => !prev)}
            isTimeLapseOpen={isTimeLapseOpen}
            isTimeLapsePlaying={isTimeLapsePlaying}
            timeLapseSpeed={timeLapseSpeed}
            timeLapseMilestones={timeLapseMilestones}
            timeLapseIndex={timeLapseIndex}
            timeLapseSummary={timeLapseResult?.summary || null}
            onToggleTimeLapse={() => {
              setIsTimeLapseOpen(prev => {
                const next = !prev;
                if (next) {
                  setIsReplayActive(false);
                  setIsReplayPlaying(false);
                  setIsSunPanelOpen(false);
                  setTimeLapseIndex(0);
                  setIsTimeLapsePlaying(true);
                } else {
                  setIsTimeLapsePlaying(false);
                }
                return next;
              });
            }}
            onToggleTimeLapsePlay={() => {
              setIsTimeLapsePlaying(prev => {
                if (!prev && timeLapseIndex >= timeLapseMilestones.length - 1) {
                  setTimeLapseIndex(0);
                }
                return !prev;
              });
            }}
            onChangeTimeLapseIndex={idx => {
              setIsTimeLapsePlaying(false);
              setTimeLapseIndex(idx);
            }}
            onChangeTimeLapseSpeed={setTimeLapseSpeed}
            isSunPanelOpen={isSunPanelOpen}
            sunHour={sunHour}
            sunTimeStr={sunTimeStr}
            cameraRotationRad={cameraRotationRad}
            onToggleSunPanel={() => {
              setIsSunPanelOpen(prev => {
                const next = !prev;
                if (next) {
                  setIsTimeLapseOpen(false);
                  setIsTimeLapsePlaying(false);
                  setIsReplayActive(false);
                }
                return next;
              });
            }}
            onChangeSunHour={setSunHour}
          />
        </div>
      ) : (
        <div className="p-4 bg-slate-900 text-white min-h-[760px] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-800/80 rounded-2xl border border-slate-700">
            <div>
              <h2 className="text-base font-black">{activeWorld.projectName}</h2>
              <p className="text-xs text-slate-400">
                {!isWebGLSupported
                  ? '⚠️ อุปกรณ์หรือเบราว์เซอร์ไม่รองรับ WebGL กำลังแสดงผลในโหมดตารางข้อความ'
                  : 'โหมดแสดงผลแบบตารางข้อความ (Accessible List)'}
              </p>
            </div>
            {isWebGLSupported && (
              <button
                onClick={() => setViewMode('3d')}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl shadow transition"
              >
                สลับกลับสู่มุมมอง 3D Simulation
              </button>
            )}
          </div>

          <LivingSiteListView
            houses={activeWorld.houses}
            characters={activeWorld.characters}
            teams={activeWorld.teams}
            onSelectHouse={setSelectedHouse}
            onSelectCharacter={setSelectedCharacter}
          />
        </div>
      )}
    </div>
  );
};
