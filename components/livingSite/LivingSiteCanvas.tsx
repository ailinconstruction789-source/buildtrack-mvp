'use client';

import React, { useRef, useEffect, useCallback, useState } from 'react';
import * as THREE from 'three';
import {
  LivingSiteWorld,
  HousePlot,
  SiteCharacter,
  GraphicQuality,
  EntranceGatePlacement
} from '@/lib/livingSite/types';
import {
  createHouseMesh,
  createCharacterMesh,
  animateCharacter,
  createLowPolyTree,
  createRestPavilion,
  createStorageYard,
  createRoadNetworkMesh,
  createParkNetworkMesh,
  createUnassignedGroundMesh,
  createInspectionFlagMesh,
  createDefectMarkerMesh,
  createActivityPinMesh,
  createPlotSummaryBadgeSprite,
  computeDaylightMood,
  createSitePickupTruckMesh,
  createDrivingResidentCarMesh,
  createSimsPlumbobMesh,
  createProjectStreetlampsMesh,
  createEntranceGatehouseMesh,
  computeVillageSkyBounds,
  resolveSiteWeatherCondition,
  createLivingCloudsMesh,
  createSoaringBirdsMesh,
  createRainParticlesMesh,
  createNeighborhoodWalkerMesh,
  createRainRipplesMesh,
  createParkNatureFxMesh,
  type SiteWeatherCondition,
  PALETTE
} from '@/lib/livingSite/proceduralMeshes';
import { DEFAULT_CELL_SIZE } from '@/lib/livingSite/coordinates';
import {
  SimulationStateMachine,
  resolveCharacterSeparation,
  mergeLiveCharactersWithWorld,
  SiteVehicleController,
  NeighborhoodWalkerController
} from '@/lib/livingSite/stateMachine';
import { NavigationGrid } from '@/lib/livingSite/navigation';
import { SiteDisplayMode } from '@/lib/livingSite/types';
import { isCharacterActivelyWorking, resolveWorkActivityForTask } from '@/lib/livingSite/eventModel';
import {
  disposeObject3DTree,
  extractPrototypeWorldAnchorsFromMesh,
  isPrototypeTemplateCached
} from '@/lib/livingSite/prototypeModels';
import {
  selectVisibleThoughtBubbles,
  type ScheduledThoughtBubble
} from '@/lib/livingSite/thoughtBubbles';

interface ProjectedThoughtBubble extends ScheduledThoughtBubble {
  screenX: number;
  screenY: number;
}

export interface LivingSiteCanvasProps {
  world: LivingSiteWorld;
  quality: GraphicQuality;
  displayMode?: SiteDisplayMode;
  selectedHouseId?: string;
  selectedCharacterId?: string;
  followedCharacterId?: string;
  roleFilter: string;
  prototypeCacheEpoch?: number;
  showCharacterModels?: boolean;
  showThoughtBubbles?: boolean;
  showPlotLabels?: boolean;
  activeWorkersOnly?: boolean;
  timeOfDayStr?: string;
  weatherInfo?: any;
  isAutoOrbit?: boolean;
  onStopAutoOrbit?: () => void;
  customGatePlacement?: EntranceGatePlacement | null;
  isPlacingGate?: boolean;
  onPlaceGate?: (placement: EntranceGatePlacement) => void;
  onCameraRotationChange?: (rotationRad: number) => void;
  onSelectHouse: (house: HousePlot | null) => void;
  onSelectCharacter: (char: SiteCharacter | null) => void;
  onFollowCharacter: (charId: string | null) => void;
  onSelectFacility?: (facility: any) => void;
  onWorldTick?: (updatedCharacters: SiteCharacter[]) => void;
}

export interface CanvasCameraControls {
  resetToIsometric: () => void;
  fitAll: () => void;
  rotateCW: () => void;
  rotateCCW: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomByFactor: (factor: number) => void;
  focusPlot: (plotId: string) => void;
}

export const LivingSiteCanvas = React.forwardRef<CanvasCameraControls, LivingSiteCanvasProps>(
  (
    {
      world,
      quality,
      displayMode = 'inspection',
      selectedHouseId,
      selectedCharacterId,
      followedCharacterId,
      roleFilter,
      prototypeCacheEpoch = 0,
      showCharacterModels = true,
      showThoughtBubbles = true,
      showPlotLabels = true,
      activeWorkersOnly = true,
      timeOfDayStr,
      weatherInfo,
      isAutoOrbit = false,
      onStopAutoOrbit,
      customGatePlacement = null,
      isPlacingGate = false,
      onPlaceGate,
      onCameraRotationChange,
      onSelectHouse,
      onSelectCharacter,
      onFollowCharacter,
      onSelectFacility,
      onWorldTick
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    // References for Three.js state that don't trigger React renders
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.OrthographicCamera | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);

    // Scene groups for separated lifecycle
    const envGroupRef = useRef<THREE.Group | null>(null);
    const housesGroupRef = useRef<THREE.Group | null>(null);
    const markersGroupRef = useRef<THREE.Group | null>(null);
    const charactersGroupRef = useRef<THREE.Group | null>(null);
    const vehiclesGroupRef = useRef<THREE.Group | null>(null);
    const gateGroupRef = useRef<THREE.Group | null>(null);
    const lodBadgesGroupRef = useRef<THREE.Group | null>(null);
    const selectionHighlightGroupRef = useRef<THREE.Group | null>(null);
    const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
    const dirLightRef = useRef<THREE.DirectionalLight | null>(null);
    const selectedPlumbobRef = useRef<THREE.Group | null>(null);

    // Meshes maps
    const houseMeshesRef = useRef<Map<string, THREE.Group>>(new Map());
    const characterMeshesRef = useRef<Map<string, THREE.Group>>(new Map());
    const vehicleMeshesRef = useRef<Map<string, THREE.Group>>(new Map());
    const vehicleControllerRef = useRef<SiteVehicleController | null>(null);
    const porchLightsRef = useRef<THREE.Object3D[]>([]);
    const streetlampHalosRef = useRef<THREE.Object3D[]>([]);
    const residentHeadsRef = useRef<Array<{ obj: THREE.Object3D; phase: number }>>([]);
    const dogTailsRef = useRef<Array<{ obj: THREE.Object3D; phase: number }>>([]);
    const residentDogsRef = useRef<Array<{ obj: THREE.Object3D; homeX: number; homeZ: number; rx: number; rz: number; phase: number }>>([]);
    const jflagBannersRef = useRef<Array<{ obj: THREE.Object3D; phase: number }>>([]);
    const acFansRef = useRef<THREE.Object3D[]>([]);
    const nightWindowsRef = useRef<THREE.Object3D[]>([]);
    const headlightBeamsRef = useRef<THREE.Object3D[]>([]);
    const gateBarrierRef = useRef<{
      arm: THREE.Object3D;
      x: number;
      z: number;
      angle: number;
      guardRightArm?: THREE.Object3D | null;
      guardHead?: THREE.Object3D | null;
    } | null>(null);
    const isAutoOrbitRef = useRef<boolean>(isAutoOrbit);
    isAutoOrbitRef.current = isAutoOrbit;
    const onStopAutoOrbitRef = useRef(onStopAutoOrbit);
    onStopAutoOrbitRef.current = onStopAutoOrbit;
    const isPlacingGateRef = useRef<boolean>(isPlacingGate);
    isPlacingGateRef.current = isPlacingGate;
    const onPlaceGateRef = useRef(onPlaceGate);
    onPlaceGateRef.current = onPlaceGate;
    const environmentDataRef = useRef(world.environment);
    environmentDataRef.current = world.environment;
    const cloudsGroupRef = useRef<THREE.Group | null>(null);
    const birdsGroupRef = useRef<THREE.Group | null>(null);
    const rainLinesRef = useRef<THREE.LineSegments | null>(null);
    const rainRipplesGroupRef = useRef<THREE.Group | null>(null);
    const butterfliesGroupRef = useRef<THREE.Group | null>(null);
    const firefliesGroupRef = useRef<THREE.Group | null>(null);
    const walkersGroupRef = useRef<THREE.Group | null>(null);
    const walkerMeshesRef = useRef<Map<string, THREE.Group>>(new Map());
    const walkerControllerRef = useRef<NeighborhoodWalkerController | null>(null);
    const lightningStateRef = useRef({
      nextFlashAtSec: 6.5,
      flashEndAtSec: 0,
      isFlashing: false,
      baseBgHex: 0xf6f7f5,
      baseHemiIntensity: 0.7
    });
    const onCameraRotationChangeRef = useRef(onCameraRotationChange);
    onCameraRotationChangeRef.current = onCameraRotationChange;
    const lastNotifiedRotRef = useRef<number>(Math.PI / 4);
    const weatherConditionRef = useRef<SiteWeatherCondition>(resolveSiteWeatherCondition(weatherInfo));
    weatherConditionRef.current = resolveSiteWeatherCondition(weatherInfo);
    const animFrameRef = useRef<number>(0);
    const isTabHiddenRef = useRef<boolean>(false);

    // Dynamic props cached in refs for high-frequency animation loop
    const roleFilterRef = useRef<string>(roleFilter);
    roleFilterRef.current = roleFilter;

    const showCharacterModelsRef = useRef<boolean>(showCharacterModels);
    showCharacterModelsRef.current = showCharacterModels;

    const showThoughtBubblesRef = useRef<boolean>(showThoughtBubbles);
    showThoughtBubblesRef.current = showThoughtBubbles;

    const showPlotLabelsRef = useRef<boolean>(showPlotLabels);
    showPlotLabelsRef.current = showPlotLabels;

    const qualityRef = useRef<GraphicQuality>(quality);
    qualityRef.current = quality;

    const swayTargetsRef = useRef<Array<{ obj: THREE.Object3D; phase: number; amp: number }>>([]);
    const applyDaylightMood = useCallback((timeStr?: string, liveWeatherInfo?: any) => {
      const mood = computeDaylightMood(timeStr);
      const weather = resolveSiteWeatherCondition(liveWeatherInfo);
      weatherConditionRef.current = weather;

      const bgHex =
        mood.period === 'night'
          ? mood.bgHex
          : weather.isRaining && weather.skyBgOverrideHex
          ? weather.skyBgOverrideHex
          : mood.period === 'midday' && weather.skyBgOverrideHex
          ? weather.skyBgOverrideHex
          : mood.bgHex;
      const baseHemi = mood.hemiIntensity * (weather.isRaining ? 0.92 : 1);
      lightningStateRef.current.baseBgHex = bgHex;
      lightningStateRef.current.baseHemiIntensity = baseHemi;
      lightningStateRef.current.isFlashing = false;

      if (sceneRef.current) {
        sceneRef.current.background = new THREE.Color(bgHex);
        // Subtle horizon blend fog softens distant terrain edges while keeping all village houses 100% crisp
        sceneRef.current.fog =
          qualityRef.current !== 'low' ? new THREE.FogExp2(bgHex, 0.0022) : null;
      }
      if (hemiLightRef.current) {
        hemiLightRef.current.color.setHex(mood.hemiSkyHex);
        hemiLightRef.current.groundColor.setHex(mood.hemiGroundHex);
        hemiLightRef.current.intensity = baseHemi;
      }
      if (dirLightRef.current) {
        dirLightRef.current.color.setHex(mood.sunHex);
        dirLightRef.current.intensity = mood.sunIntensity * weather.sunIntensityScale;
        dirLightRef.current.position.set(mood.sunPos[0], mood.sunPos[1], mood.sunPos[2]);
      }

      // Sync cloud tint, bird visibility, rain FX, puddles, butterflies & fireflies
      if (cloudsGroupRef.current?.userData?.cloudMat) {
        const cloudHex = mood.period === 'night' ? 0x64748b : weather.cloudColorHex;
        (cloudsGroupRef.current.userData.cloudMat as THREE.MeshBasicMaterial).color.setHex(cloudHex);
      }
      if (birdsGroupRef.current) {
        birdsGroupRef.current.visible = qualityRef.current !== 'low' && weather.showBirds && mood.period !== 'night';
      }
      if (rainLinesRef.current) {
        rainLinesRef.current.visible = qualityRef.current !== 'low' && weather.isRaining;
        const rainMat = rainLinesRef.current.userData?.rainMat as THREE.LineBasicMaterial | undefined;
        if (rainMat && weather.isRaining) {
          rainMat.opacity = weather.kind === 'storm' ? 0.48 : 0.34;
        }
      }
      if (rainRipplesGroupRef.current) {
        rainRipplesGroupRef.current.visible = qualityRef.current !== 'low' && weather.isRaining;
      }
      if (butterfliesGroupRef.current) {
        butterfliesGroupRef.current.visible =
          qualityRef.current !== 'low' && !weather.isRaining && mood.period !== 'night';
      }
      if (firefliesGroupRef.current) {
        firefliesGroupRef.current.visible =
          qualityRef.current !== 'low' && !weather.isRaining && mood.period === 'night';
      }

      // Warm lit interior house windows ONLY on occupied/showcase homes during night mode
      const windowsLit = mood.nightGlowFactor >= 0.6;
      for (let i = 0; i < nightWindowsRef.current.length; i++) {
        nightWindowsRef.current[i].visible = windowsLit;
      }

      // Make warm porch lanterns & project streetlamps glow prominently during golden hour / evening or rain
      const effectiveGlow = Math.max(mood.eveningGlowFactor, weather.isRaining ? 0.55 : 0);
      const porchScale = 1 + effectiveGlow * 0.75;
      for (let i = 0; i < porchLightsRef.current.length; i++) {
        porchLightsRef.current[i].scale.setScalar(porchScale);
      }
      const lampsLit = effectiveGlow >= 0.15;
      const haloScale = 0.8 + effectiveGlow * 0.7;
      for (let i = 0; i < streetlampHalosRef.current.length; i++) {
        const halo = streetlampHalosRef.current[i];
        halo.visible = lampsLit;
        if (lampsLit) {
          halo.scale.setScalar(haloScale);
        }
      }

      // Automatic vehicle headlight beams during evening, night, or rainy weather
      const headlightsOn = mood.period === 'night' || effectiveGlow >= 0.2 || weather.isRaining;
      for (let i = 0; i < headlightBeamsRef.current.length; i++) {
        headlightBeamsRef.current[i].visible = headlightsOn;
      }
    }, []);

    const refreshSwayTargets = useCallback(() => {
      const targets: Array<{ obj: THREE.Object3D; phase: number; amp: number }> = [];
      const porches: THREE.Object3D[] = [];
      const lampHalos: THREE.Object3D[] = [];
      const resHeads: Array<{ obj: THREE.Object3D; phase: number }> = [];
      const tails: Array<{ obj: THREE.Object3D; phase: number }> = [];
      const dogs: Array<{ obj: THREE.Object3D; homeX: number; homeZ: number; rx: number; rz: number; phase: number }> = [];
      const flags: Array<{ obj: THREE.Object3D; phase: number }> = [];
      const fans: THREE.Object3D[] = [];
      const nightWins: THREE.Object3D[] = [];
      const headlights: THREE.Object3D[] = [];
      let idx = 0;
      const collect = (root: THREE.Object3D | null) => {
        if (!root) return;
        root.traverse(obj => {
          if (obj.name === 'plot_garden_shrub') {
            targets.push({ obj, phase: idx * 1.37, amp: 0.048 });
            idx++;
          } else if (obj.name === 'env_tree') {
            targets.push({ obj, phase: idx * 1.91, amp: 0.032 });
            idx++;
          } else if (obj.name === 'porch_welcome_light') {
            porches.push(obj);
          } else if (obj.name === 'streetlamp_halo') {
            lampHalos.push(obj);
          } else if (obj.name === 'resident_head') {
            resHeads.push({ obj, phase: idx * 1.13 });
            idx++;
          } else if (obj.name === 'dog_tail') {
            tails.push({ obj, phase: idx * 1.71 });
            idx++;
          } else if (obj.name === 'resident_dog' && typeof obj.userData?.homeX === 'number') {
            dogs.push({
              obj,
              homeX: obj.userData.homeX,
              homeZ: obj.userData.homeZ,
              rx: obj.userData.walkRadiusX || 0.44,
              rz: obj.userData.walkRadiusZ || 0.22,
              phase: obj.userData.walkPhase || idx * 1.5
            });
            idx++;
          } else if (obj.name === 'jflag_banner') {
            flags.push({ obj, phase: idx * 1.43 });
            idx++;
          } else if (obj.name === 'ac_fan_blade') {
            fans.push(obj);
          } else if (obj.name === 'night_window_glow') {
            nightWins.push(obj);
          } else if (obj.name === 'vehicle_headlight_beam') {
            headlights.push(obj);
          }
        });
      };
      collect(envGroupRef.current);
      collect(housesGroupRef.current);
      collect(gateGroupRef.current);
      collect(vehiclesGroupRef.current);
      swayTargetsRef.current = targets;
      porchLightsRef.current = porches;
      streetlampHalosRef.current = lampHalos;
      residentHeadsRef.current = resHeads;
      dogTailsRef.current = tails;
      residentDogsRef.current = dogs;
      jflagBannersRef.current = flags;
      acFansRef.current = fans;
      nightWindowsRef.current = nightWins;
      headlightBeamsRef.current = headlights;
    }, []);

    const displayModeRef = useRef<SiteDisplayMode>(displayMode);
    displayModeRef.current = displayMode;

    const selectedHouseIdRef = useRef<string | undefined>(selectedHouseId);
    selectedHouseIdRef.current = selectedHouseId;

    const selectedCharacterIdRef = useRef<string | undefined>(selectedCharacterId);
    selectedCharacterIdRef.current = selectedCharacterId;

    const followedCharacterIdRef = useRef<string | undefined>(followedCharacterId);
    followedCharacterIdRef.current = followedCharacterId;

    const housesDataRef = useRef<HousePlot[]>(world.houses);
    housesDataRef.current = world.houses;

    // Preserve live walking positions across React re-renders (e.g. thought bubble updates) so characters never warp!
    const charactersDataRef = useRef<SiteCharacter[]>(world.characters);
    useEffect(() => {
      charactersDataRef.current = mergeLiveCharactersWithWorld(charactersDataRef.current, world.characters);
    }, [world.characters]);

    const [thoughtBubbles, setThoughtBubbles] = useState<ProjectedThoughtBubble[]>([]);
    const lastBubbleUpdateMsRef = useRef<number>(0);
    const lastBubbleSigRef = useRef<string>('');
    const bubbleVecRef = useRef<THREE.Vector3>(new THREE.Vector3());

    const onFollowCharacterRef = useRef(onFollowCharacter);
    onFollowCharacterRef.current = onFollowCharacter;

    // Camera state
    const camState = useRef({
      targetX: 0,
      targetZ: 0,
      currentX: 0,
      currentZ: 0,
      zoom: 38,
      targetZoom: 38,
      rotation: Math.PI / 4, // 45 deg isometric
      targetRotation: Math.PI / 4,
      pitch: 0.615, // standard isometric angle ~35.26°
      isDragging: false,
      isRotating: false,
      lastMouseX: 0,
      lastMouseY: 0,
      dragDistance: 0
    });

    // Navigation & FSM refs
    const navGridRef = useRef<NavigationGrid | null>(null);
    const stateMachineRef = useRef<SimulationStateMachine | null>(null);

    // 1. ENGINE & RENDERER SETUP (Runs strictly on mount and quality change - NEVER on selection or filter!)
    useEffect(() => {
      if (!canvasRef.current || !containerRef.current) return;

      const container = containerRef.current;
      const canvas = canvasRef.current;
      const containerSize = {
        width: container.clientWidth || 800,
        height: container.clientHeight || 600
      };
      const width = containerSize.width;
      const height = containerSize.height;

      // Create Scene
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0xf6f7f5); // Warm neutral architectural diorama base (Stone / Alabaster)
      scene.fog = null; // Crisp view across entire project without milky white haze
      sceneRef.current = scene;

      // Group hierarchy for modular rendering and updates
      const envGroup = new THREE.Group();
      envGroup.name = 'env_group';
      scene.add(envGroup);
      envGroupRef.current = envGroup;

      const housesGroup = new THREE.Group();
      housesGroup.name = 'houses_group';
      scene.add(housesGroup);
      housesGroupRef.current = housesGroup;

      const markersGroup = new THREE.Group();
      markersGroup.name = 'markers_group';
      scene.add(markersGroup);
      markersGroupRef.current = markersGroup;

      const charactersGroup = new THREE.Group();
      charactersGroup.name = 'characters_group';
      scene.add(charactersGroup);
      charactersGroupRef.current = charactersGroup;

      const vehiclesGroup = new THREE.Group();
      vehiclesGroup.name = 'vehicles_group';
      scene.add(vehiclesGroup);
      vehiclesGroupRef.current = vehiclesGroup;

      const walkersGroup = new THREE.Group();
      walkersGroup.name = 'walkers_group';
      scene.add(walkersGroup);
      walkersGroupRef.current = walkersGroup;

      const gateGroup = new THREE.Group();
      gateGroup.name = 'gate_group';
      scene.add(gateGroup);
      gateGroupRef.current = gateGroup;

      const selectedPlumbob = createSimsPlumbobMesh('selected');
      selectedPlumbob.visible = false;
      scene.add(selectedPlumbob);
      selectedPlumbobRef.current = selectedPlumbob;

      const lodBadgesGroup = new THREE.Group();
      lodBadgesGroup.name = 'lod_badges_group';
      scene.add(lodBadgesGroup);
      lodBadgesGroupRef.current = lodBadgesGroup;

      const selectionHighlightGroup = new THREE.Group();
      selectionHighlightGroup.name = 'selection_highlight_group';
      scene.add(selectionHighlightGroup);
      selectionHighlightGroupRef.current = selectionHighlightGroup;

      // Orthographic Camera for crisp isometric view
      const aspect = width / height;
      const frustumSize = camState.current.zoom;
      const camera = new THREE.OrthographicCamera(
        (-frustumSize * aspect) / 2,
        (frustumSize * aspect) / 2,
        frustumSize / 2,
        -frustumSize / 2,
        -200,
        500
      );
      cameraRef.current = camera;

      // WebGL Renderer with sRGB color space & ACES Filmic Tone Mapping
      let renderer: THREE.WebGLRenderer | null = null;
      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          antialias: quality !== 'low',
          powerPreference: 'high-performance'
        });
        renderer.setSize(width, height, false);

        // Clamped Pixel Ratio per graphic tier
        const targetPixelRatio =
          quality === 'high'
            ? Math.min(window.devicePixelRatio || 1, 2.0)
            : quality === 'medium'
            ? Math.min(window.devicePixelRatio || 1, 1.5)
            : 1.0;
        renderer.setPixelRatio(targetPixelRatio);

        // Correct Modern Color Space & Tone Mapping
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.0;

        if (quality === 'high') {
          renderer.shadowMap.enabled = true;
          renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        } else if (quality === 'medium') {
          renderer.shadowMap.enabled = true;
          renderer.shadowMap.type = THREE.PCFShadowMap;
        } else {
          renderer.shadowMap.enabled = false;
        }
      } catch (err) {
        // Graceful fallback dummy renderer for headless test runners
        renderer = {
          setSize: () => {},
          setPixelRatio: () => {},
          render: () => {},
          dispose: () => {},
          shadowMap: { enabled: false, type: 0 },
          info: { render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 } }
        } as any;
      }
      rendererRef.current = renderer;

      // Lighting: Balanced warm sunlight + soft sky hemisphere (dynamically adjusted by daylight mood)
      const hemiLight = new THREE.HemisphereLight(0xfcfdfb, 0x94a3b8, 0.70);
      scene.add(hemiLight);
      hemiLightRef.current = hemiLight;

      const dirLight = new THREE.DirectionalLight(0xfffbf2, 1.15);
      dirLight.position.set(45, 65, 35);
      if (quality !== 'low') {
        dirLight.castShadow = true;
        dirLight.shadow.mapSize.width = quality === 'high' ? 1024 : 512;
        dirLight.shadow.mapSize.height = quality === 'high' ? 1024 : 512;
        dirLight.shadow.camera.near = 10;
        dirLight.shadow.camera.far = 180;
        const d = 55;
        dirLight.shadow.camera.left = -d;
        dirLight.shadow.camera.right = d;
        dirLight.shadow.camera.top = d;
        dirLight.shadow.camera.bottom = -d;
        dirLight.shadow.bias = -0.0003;
        dirLight.shadow.normalBias = 0.04; // Reduces shadow acne on low-poly slopes and eaves
      }
      scene.add(dirLight);
      dirLightRef.current = dirLight;
      applyDaylightMood(timeOfDayStr, weatherInfo);

      // Resize handling: uses ResizeObserver for accurate container tracking, with window resize fallback
      const handleWindowResize = () => {
        if (!containerRef.current || !rendererRef.current || !cameraRef.current) return;
        const w = containerRef.current.clientWidth || 800;
        const h = containerRef.current.clientHeight || 600;
        containerSize.width = w;
        containerSize.height = h;
        rendererRef.current.setSize(w, h, false);
        const asp = w / h;
        const f = camState.current.zoom;
        cameraRef.current.left = (-f * asp) / 2;
        cameraRef.current.right = (f * asp) / 2;
        cameraRef.current.top = f / 2;
        cameraRef.current.bottom = -f / 2;
        cameraRef.current.updateProjectionMatrix();
      };

      let resizeObserver: ResizeObserver | null = null;
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(entries => {
          if (!entries[0] || !rendererRef.current || !cameraRef.current) return;
          const { width: w, height: h } = entries[0].contentRect;
          if (w === 0 || h === 0) return;

          containerSize.width = w;
          containerSize.height = h;
          rendererRef.current.setSize(w, h, false);
          const asp = w / h;
          const f = camState.current.zoom;
          cameraRef.current.left = (-f * asp) / 2;
          cameraRef.current.right = (f * asp) / 2;
          cameraRef.current.top = f / 2;
          cameraRef.current.bottom = -f / 2;
          cameraRef.current.updateProjectionMatrix();
        });
        resizeObserver.observe(container);
      } else {
        window.addEventListener('resize', handleWindowResize);
      }

      // Visibility Listener: pauses render/sim while tab is hidden, avoids time-jumping when returning
      const handleVisibilityChange = () => {
        isTabHiddenRef.current = document.hidden;
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);

      // Reduced motion check
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      // 60 FPS Render Loop
      let lastTime = performance.now();
      let lastProjZoom = -1;
      let lastProjAspect = -1;

      const animate = (now: number) => {
        animFrameRef.current = requestAnimationFrame(animate);

        if (isTabHiddenRef.current) {
          lastTime = now;
          return;
        }

        const dt = Math.min((now - lastTime) / 1000, 0.05); // clamped delta time
        lastTime = now;

        // Camera smoothing & Following
        const cs = camState.current;
        const followId = followedCharacterIdRef.current;
        if (followId) {
          const followChar = charactersDataRef.current.find(c => c.id === followId);
          if (followChar) {
            cs.targetX = followChar.x;
            cs.targetZ = followChar.z;
          }
        }

        // Cinematic Drone Auto-Orbit (smooth slow 360 tour; yields immediately on manual pointer drag)
        if (isAutoOrbitRef.current && !cs.isDragging && !cs.isRotating) {
          cs.targetRotation += dt * 0.22;
        }

        // Fast direct response while dragging; snappy smooth glide when navigating/focusing
        if (prefersReducedMotion || cs.isDragging) {
          cs.currentX = cs.targetX;
          cs.currentZ = cs.targetZ;
          cs.zoom += (cs.targetZoom - cs.zoom) * 0.25;
          if (!cs.isRotating) {
            cs.rotation = cs.targetRotation;
          } else {
            cs.rotation += (cs.targetRotation - cs.rotation) * 0.35;
          }
        } else {
          cs.currentX += (cs.targetX - cs.currentX) * 0.24;
          cs.currentZ += (cs.targetZ - cs.currentZ) * 0.24;
          cs.zoom += (cs.targetZoom - cs.zoom) * 0.25;
          cs.rotation += (cs.targetRotation - cs.rotation) * 0.24;
        }

        if (cameraRef.current) {
          const asp = containerSize.width / containerSize.height;
          if (Math.abs(cs.zoom - lastProjZoom) > 0.001 || Math.abs(asp - lastProjAspect) > 0.0005) {
            cameraRef.current.left = (-cs.zoom * asp) / 2;
            cameraRef.current.right = (cs.zoom * asp) / 2;
            cameraRef.current.top = cs.zoom / 2;
            cameraRef.current.bottom = -cs.zoom / 2;
            cameraRef.current.updateProjectionMatrix();
            lastProjZoom = cs.zoom;
            lastProjAspect = asp;
          }

          // Isometric camera orbit calculation
          const camDist = 120;
          const eyeX = cs.currentX + Math.sin(cs.rotation) * Math.cos(cs.pitch) * camDist;
          const eyeY = Math.sin(cs.pitch) * camDist;
          const eyeZ = cs.currentZ + Math.cos(cs.rotation) * Math.cos(cs.pitch) * camDist;

          cameraRef.current.position.set(eyeX, eyeY, eyeZ);
          cameraRef.current.lookAt(cs.currentX, 0, cs.currentZ);

          if (Math.abs(cs.rotation - lastNotifiedRotRef.current) > 0.03) {
            lastNotifiedRotRef.current = cs.rotation;
            onCameraRotationChangeRef.current?.(cs.rotation);
          }
        }

        // Zoom Level of Detail (LOD) & Display Mode
        const isFarZoom = cs.zoom > 62;
        const currentDisplayMode = displayModeRef.current;
        const showCharacters =
          showCharacterModelsRef.current && (!isFarZoom || currentDisplayMode === 'presentation');

        if (lodBadgesGroupRef.current) {
          lodBadgesGroupRef.current.visible =
            showPlotLabelsRef.current && (currentDisplayMode === 'inspection' || isFarZoom);
        }
        if (charactersGroupRef.current) {
          charactersGroupRef.current.visible = showCharacters;
        }

        // Update characters simulation & animation ONLY for mounted 3D worker meshes (zero CPU waste on hidden workers)
        const sm = stateMachineRef.current;
        if (sm && showCharacterModelsRef.current && characterMeshesRef.current.size > 0) {
          const updatedChars: SiteCharacter[] = [];
          const mountedChars: SiteCharacter[] = [];
          const currentFilter = roleFilterRef.current;
          const timeSec = now / 1000;
          const turnLerp = Math.min(1, dt * 10);

          for (let i = 0; i < charactersDataRef.current.length; i++) {
            const char = charactersDataRef.current[i];
            const mesh = characterMeshesRef.current.get(char.id);
            if (!mesh) {
              updatedChars.push(char);
              continue;
            }

            const updated = sm.updateCharacter(char, dt, undefined, charactersDataRef.current);
            updatedChars.push(updated);
            mountedChars.push(updated);
          }

          // Smooth personal-space separation + walking passing avoidance so workers never collide or stack
          resolveCharacterSeparation(mountedChars, dt, 1.15, navGridRef.current);

          // Sims-style brief social huddles (facing partner, nodding, short work-chat thought)
          sm.updateSocialInteractions(mountedChars, dt);

          // Gate Micro Work FX strictly by graphic quality & close-to-medium zoom for guaranteed 60fps
          const enableMicroFx = qualityRef.current !== 'low' && cs.zoom <= 48;

          for (let i = 0; i < mountedChars.length; i++) {
            const updated = mountedChars[i];
            const mesh = characterMeshesRef.current.get(updated.id);
            if (!mesh) continue;

            // Smoothly update 3D mesh position, shortest-arc yaw heading, and trade-specific limb animations
            mesh.position.set(updated.x, updated.y, updated.z);
            const yawDiff = Math.atan2(
              Math.sin(updated.rotationY - mesh.rotation.y),
              Math.cos(updated.rotationY - mesh.rotation.y)
            );
            mesh.rotation.y += yawDiff * turnLerp;

            // Only animate limbs if characters are within visible range
            if (showCharacters) {
              animateCharacter(mesh, updated, timeSec, { enableFx: enableMicroFx });
            }

            if (currentFilter !== 'all') {
              const isMatch =
                (currentFilter === 'mason' && (updated.role === 'mason' || updated.role === 'carpenter' || updated.role === 'steel')) ||
                (currentFilter === 'mep' && updated.role === 'mep') ||
                (currentFilter === 'foreman' && updated.role === 'foreman') ||
                (currentFilter === 'engineer' && updated.role === 'engineer') ||
                (currentFilter === 'qc' && updated.role === 'qc');
              mesh.visible = isMatch;
            } else {
              mesh.visible = true;
            }
          }
          charactersDataRef.current = updatedChars;
        }

        // Subtle organic wind sway & lived-in resident/pet micro-animations (cached, zero per-frame traversal)
        if (qualityRef.current !== 'low' && cs.zoom <= 58) {
          const swayTime = now / 1000;
          const targets = swayTargetsRef.current;
          for (let i = 0; i < targets.length; i++) {
            const item = targets[i];
            item.obj.rotation.z = Math.sin(swayTime * 1.65 + item.phase) * item.amp;
            item.obj.rotation.x = Math.cos(swayTime * 1.15 + item.phase) * (item.amp * 0.45);
          }
          const resHeads = residentHeadsRef.current;
          for (let i = 0; i < resHeads.length; i++) {
            const r = resHeads[i];
            r.obj.rotation.y = Math.sin(swayTime * 0.9 + r.phase) * 0.35;
          }
          const tails = dogTailsRef.current;
          for (let i = 0; i < tails.length; i++) {
            const dtItem = tails[i];
            dtItem.obj.rotation.z = Math.sin(swayTime * 9.5 + dtItem.phase) * 0.48;
          }
          // Playful resident dogs trotting gently in a figure-8 inside their front yard with brief sniff pauses
          const dogs = residentDogsRef.current;
          for (let i = 0; i < dogs.length; i++) {
            const d = dogs[i];
            const cycle = (swayTime * 0.52 + d.phase) % (Math.PI * 2.5);
            const activeAngle = Math.min(cycle, Math.PI * 2);
            const isMoving = cycle < Math.PI * 2;
            const nx = d.homeX + Math.sin(activeAngle) * d.rx;
            const nz = d.homeZ + Math.sin(activeAngle * 2) * d.rz;
            d.obj.position.x = nx;
            d.obj.position.z = nz;
            if (isMoving) {
              const vx = Math.cos(activeAngle) * d.rx;
              const vz = Math.cos(activeAngle * 2) * 2 * d.rz;
              d.obj.rotation.y = Math.atan2(vx, vz);
              d.obj.position.y = 0.15 + Math.abs(Math.sin(swayTime * 9.5 + d.phase)) * 0.032;
            } else {
              d.obj.position.y = 0.15;
            }
          }
          const flags = jflagBannersRef.current;
          for (let i = 0; i < flags.length; i++) {
            const fItem = flags[i];
            fItem.obj.rotation.y = Math.sin(swayTime * 3.8 + fItem.phase) * 0.24;
            fItem.obj.rotation.z = Math.cos(swayTime * 2.4 + fItem.phase) * 0.05;
          }
          const fans = acFansRef.current;
          for (let i = 0; i < fans.length; i++) {
            fans[i].rotation.x += dt * 5.2;
          }
        }

        // Sims Plumbob diamond spinning above the selected or followed character
        const plumbob = selectedPlumbobRef.current;
        if (plumbob) {
          const focusCharId = selectedCharacterIdRef.current || followedCharacterIdRef.current;
          const focusMesh = focusCharId ? characterMeshesRef.current.get(focusCharId) : undefined;
          if (showCharacters && focusMesh && focusMesh.visible) {
            const pTime = now / 1000;
            plumbob.visible = true;
            plumbob.position.set(
              focusMesh.position.x,
              focusMesh.position.y + 2.28 + Math.sin(pTime * 3.4) * 0.08,
              focusMesh.position.z
            );
            plumbob.rotation.y = pTime * 2.1;
          } else {
            plumbob.visible = false;
          }
        }

        // Site pickup trucks driving smoothly along real project roads
        const vc = vehicleControllerRef.current;
        const vGroup = vehiclesGroupRef.current;
        if (vc && vGroup) {
          vGroup.visible = qualityRef.current !== 'low' && cs.zoom <= 68;
          if (vGroup.visible) {
            const visibleRoadChars = charactersDataRef.current.filter(c => {
              const m = characterMeshesRef.current.get(c.id);
              return Boolean(m && m.visible);
            });
            const vList = vc.update(dt, visibleRoadChars);
            const vTime = now / 1000;
            for (let i = 0; i < vList.length; i++) {
              const v = vList[i];
              const vMesh = vehicleMeshesRef.current.get(v.id);
              if (!vMesh) continue;
              vMesh.position.set(v.x, 0.03, v.z);
              vMesh.rotation.y = v.rotationY;
              const beacon = vMesh.getObjectByName('truck_beacon');
              if (beacon) {
                const pulse = v.pauseSec > 0 || v.isYielding ? (Math.sin(vTime * 8) > 0 ? 1.25 : 0.7) : 1.0;
                beacon.scale.setScalar(pulse);
              }
              // Blink amber hazard flashers when pickup truck stops for material drop-off
              if (v.vehicleKind !== 'resident_car') {
                const hazardOn = v.pauseSec > 0 && Math.sin(vTime * 7.5) > 0;
                for (let cIdx = 0; cIdx < vMesh.children.length; cIdx++) {
                  const child = vMesh.children[cIdx];
                  if (child.name === 'truck_hazard_flasher') {
                    child.visible = hazardOn;
                  }
                }
              }
            }

            // Smoothly lift security barrier gate & animate uniformed guard waving whenever a vehicle approaches
            const gate = gateBarrierRef.current;
            if (gate) {
              const vehicleNearGate = vList.some(v => Math.hypot(v.x - gate.x, v.z - gate.z) < 7.2);
              const targetAngle = vehicleNearGate ? 1.22 : 0;
              gate.angle += (targetAngle - gate.angle) * Math.min(1, dt * 6.0);
              gate.arm.rotation.z = gate.angle;

              if (gate.guardRightArm) {
                const targetArmX = vehicleNearGate ? -2.35 : 0;
                const waveZ = vehicleNearGate ? Math.sin(vTime * 8.5) * 0.34 : 0;
                gate.guardRightArm.rotation.x += (targetArmX - gate.guardRightArm.rotation.x) * Math.min(1, dt * 7);
                gate.guardRightArm.rotation.z = waveZ;
              }
              if (gate.guardHead) {
                gate.guardHead.rotation.y = vehicleNearGate ? 0.28 : Math.sin(vTime * 0.8) * 0.25;
              }
            }
          }
        }

        // Peaceful village joggers & resident dog-walkers along road curbs
        const wc = walkerControllerRef.current;
        const wGroup = walkersGroupRef.current;
        if (wc && wGroup) {
          wGroup.visible = qualityRef.current !== 'low' && cs.zoom <= 58 && !weatherConditionRef.current.isRaining;
          if (wGroup.visible) {
            const wList = wc.update(dt);
            const wTime = now / 1000;
            for (let i = 0; i < wList.length; i++) {
              const w = wList[i];
              const wMesh = walkerMeshesRef.current.get(w.id);
              if (!wMesh) continue;
              const freq = w.withDog ? 5.6 : 8.4;
              const swing = Math.sin(wTime * freq + w.phase);
              wMesh.position.set(w.x, 0.04 + Math.abs(swing) * (w.withDog ? 0.03 : 0.055), w.z);
              wMesh.rotation.y = w.rotationY;

              const ll = wMesh.getObjectByName('walker_left_leg');
              const rl = wMesh.getObjectByName('walker_right_leg');
              const la = wMesh.getObjectByName('walker_left_arm');
              const ra = wMesh.getObjectByName('walker_right_arm');
              const amp = w.withDog ? 0.45 : 0.68;
              if (ll) ll.rotation.x = swing * amp;
              if (rl) rl.rotation.x = -swing * amp;
              if (la) la.rotation.x = -swing * amp * 0.85;
              if (ra) ra.rotation.x = w.withDog ? -0.35 : swing * amp * 0.85;

              if (w.withDog) {
                const pet = wMesh.getObjectByName('walker_pet_dog');
                if (pet) {
                  pet.position.y = Math.abs(Math.sin(wTime * 9.5 + w.phase)) * 0.04;
                  const pTail = pet.getObjectByName('dog_tail');
                  if (pTail) pTail.rotation.z = Math.sin(wTime * 11 + w.phase) * 0.48;
                }
              }
            }
          }
        }

        // Living Sky: drifting low-poly clouds, soaring birds (dry days), and 1-draw-call rain (synced to top-bar forecast)
        if (qualityRef.current !== 'low') {
          const skyTime = now / 1000;
          const cloudsGroup = cloudsGroupRef.current;
          if (cloudsGroup) {
            const cChildren = cloudsGroup.children;
            for (let i = 0; i < cChildren.length; i++) {
              const cloud = cChildren[i];
              const ud = cloud.userData;
              cloud.position.x += (ud.speed || 0.38) * dt;
              const minX = typeof ud.minX === 'number' ? ud.minX : -(ud.spanX || 40) / 2;
              const maxX = typeof ud.maxX === 'number' ? ud.maxX : (ud.spanX || 40) / 2;
              if (cloud.position.x > maxX) {
                cloud.position.x = minX;
              }
              cloud.position.y = (ud.baseY || 10) + Math.sin(skyTime * 0.45 + (ud.phase || 0)) * 0.18;
            }
          }

          const birdsGroup = birdsGroupRef.current;
          if (birdsGroup && birdsGroup.visible) {
            const bChildren = birdsGroup.children;
            for (let i = 0; i < bChildren.length; i++) {
              const bird = bChildren[i];
              const ud = bird.userData;
              const theta = skyTime * (ud.angularSpeed || 0.2) + (ud.phase || 0);
              const rx = ud.orbitRadiusX || 14;
              const rz = ud.orbitRadiusZ || 10;
              const bx = (ud.centerX || 0) + Math.cos(theta) * rx;
              const bz = (ud.centerZ || 0) + Math.sin(theta) * rz;
              const vx = -Math.sin(theta) * rx;
              const vz = Math.cos(theta) * rz;
              bird.position.set(bx, (ud.altitude || 13) + Math.sin(skyTime * 1.1 + i) * 0.35, bz);
              bird.rotation.y = Math.atan2(vx, vz);

              const flap = Math.sin(skyTime * 7.5 + i * 1.9) * 0.52;
              const lw = bird.getObjectByName('left_wing');
              const rw = bird.getObjectByName('right_wing');
              if (lw) lw.rotation.z = flap;
              if (rw) rw.rotation.z = -flap;
            }
          }

          const rainLines = rainLinesRef.current;
          if (rainLines && rainLines.visible) {
            const ud = rainLines.userData;
            const posAttr = rainLines.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
            if (posAttr && ud?.seeds) {
              const arr = posAttr.array as Float32Array;
              const seeds = ud.seeds as Float32Array;
              const speeds = ud.speeds as Float32Array | undefined;
              const lengths = ud.lengths as Float32Array | undefined;
              const count = ud.dropCount as number;
              const maxH = ud.maxHeight as number;
              const defaultLen = ud.streakLen as number;
              const slantX = ud.slantX as number;
              const baseFallSpeed = 9.5 + weatherConditionRef.current.rainIntensity * 6.5;

              for (let i = 0; i < count; i++) {
                const spd = speeds ? speeds[i] : 1;
                const sLen = lengths ? lengths[i] : defaultLen;
                const dropTravel = (skyTime * baseFallSpeed * spd) % maxH;
                let y = seeds[i * 3 + 1] - dropTravel;
                if (y < 0) y += maxH;
                // Drift along wind slant consistently with streak angle so drops fall organically
                const windDriftX = ((maxH - y) / maxH) * (slantX * 14);
                const x = seeds[i * 3] - windDriftX;
                const z = seeds[i * 3 + 2];
                const idx = i * 6;
                arr[idx] = x;
                arr[idx + 1] = y;
                arr[idx + 2] = z;
                arr[idx + 3] = x + slantX;
                arr[idx + 4] = y + sLen;
                arr[idx + 5] = z;
              }
              posAttr.needsUpdate = true;
            }
          }

          // Expanding translucent puddle ripples on roads while raining
          const ripples = rainRipplesGroupRef.current;
          if (ripples && ripples.visible) {
            const rChildren = ripples.children;
            for (let i = 0; i < rChildren.length; i++) {
              const ring = rChildren[i];
              const ud = ring.userData;
              const cycle = (skyTime * (ud.speed || 1.2) + (ud.phase || 0)) % 1.0;
              const sc = 0.35 + cycle * 1.65;
              ring.scale.setScalar(sc);
            }
          }

          // Fluttering pastel butterflies above parks on dry sunny days
          const bfGroup = butterfliesGroupRef.current;
          if (bfGroup && bfGroup.visible && cs.zoom <= 58) {
            const bfList = bfGroup.children;
            for (let i = 0; i < bfList.length; i++) {
              const bf = bfList[i];
              const ud = bf.userData;
              const t = skyTime * (ud.speed || 0.9) + (ud.phase || 0);
              const bx = ud.anchorX + Math.sin(t) * (ud.radiusX || 1.3);
              const bz = ud.anchorZ + Math.sin(t * 2) * (ud.radiusZ || 0.9);
              const by = 0.95 + Math.sin(t * 3.1) * 0.32;
              bf.position.set(bx, by, bz);
              bf.rotation.y = Math.atan2(Math.cos(t) * (ud.radiusX || 1.3), Math.cos(t * 2) * 2 * (ud.radiusZ || 0.9));
              const flap = Math.sin(skyTime * 18 + i * 1.7) * 0.85;
              const lw = bf.getObjectByName('bf_left_wing');
              const rw = bf.getObjectByName('bf_right_wing');
              if (lw) lw.rotation.y = flap;
              if (rw) rw.rotation.y = -flap;
            }
          }

          // Glowing golden fireflies drifting peacefully over parks at night
          const ffGroup = firefliesGroupRef.current;
          if (ffGroup && ffGroup.visible && cs.zoom <= 62) {
            const ffList = ffGroup.children;
            for (let i = 0; i < ffList.length; i++) {
              const orb = ffList[i];
              const ud = orb.userData;
              const t = skyTime * (ud.speed || 0.6) + (ud.phase || 0);
              orb.position.set(
                ud.anchorX + Math.sin(t) * 1.15,
                0.75 + Math.sin(t * 1.7) * 0.38,
                ud.anchorZ + Math.cos(t * 1.3) * 1.15
              );
              const glow = 0.65 + (Math.sin(skyTime * 3.8 + (ud.phase || 0)) * 0.5 + 0.5) * 0.85;
              orb.scale.setScalar(glow);
            }
          }

          // Subtle brief sky lightning flash during storm mode
          const ls = lightningStateRef.current;
          if (weatherConditionRef.current.kind === 'storm' && sceneRef.current && hemiLightRef.current) {
            if (!ls.isFlashing && skyTime >= ls.nextFlashAtSec) {
              ls.isFlashing = true;
              ls.flashEndAtSec = skyTime + 0.14;
              ls.nextFlashAtSec = skyTime + 7.5 + ((Math.sin(skyTime * 13.7) * 0.5 + 0.5) * 5.5);
              sceneRef.current.background = new THREE.Color(0xf8fafc);
              hemiLightRef.current.intensity = Math.min(1.6, ls.baseHemiIntensity + 0.75);
            } else if (ls.isFlashing && skyTime >= ls.flashEndAtSec) {
              ls.isFlashing = false;
              sceneRef.current.background = new THREE.Color(ls.baseBgHex);
              hemiLightRef.current.intensity = ls.baseHemiIntensity;
            }
          } else if (ls.isFlashing && sceneRef.current && hemiLightRef.current) {
            ls.isFlashing = false;
            sceneRef.current.background = new THREE.Color(ls.baseBgHex);
            hemiLightRef.current.intensity = ls.baseHemiIntensity;
          }
        }

        if (renderer && scene && camera) {
          renderer.render(scene, camera);
        }

        // Update Sims-style worker thought bubbles at ~16Hz (max 2 bubbles, de-overlapped, zero clutter)
        if (camera && now - lastBubbleUpdateMsRef.current >= 60) {
          lastBubbleUpdateMsRef.current = now;
          if (!showCharacters || !showThoughtBubblesRef.current || characterMeshesRef.current.size === 0) {
            if (lastBubbleSigRef.current !== '') {
              lastBubbleSigRef.current = '';
              setThoughtBubbles([]);
            }
          } else {
            const visibleChars = charactersDataRef.current.filter(c => {
              const m = characterMeshesRef.current.get(c.id);
              return Boolean(m && m.visible);
            });
            const scheduled = selectVisibleThoughtBubbles({
              characters: visibleChars,
              houses: housesDataRef.current,
              timeSec: now / 1000,
              camZoom: cs.zoom,
              enabled: true,
              selectedCharacterId: selectedCharacterIdRef.current,
              followedCharacterId: followedCharacterIdRef.current,
              maxConcurrent: 2
            });

            const projected: ProjectedThoughtBubble[] = [];
            const vec = bubbleVecRef.current;
            for (const b of scheduled) {
              vec.set(b.worldX, b.worldY, b.worldZ).project(camera);
              // Keep strictly inside visible viewport bounds with clean margins
              if (vec.z < -1 || vec.z > 1) continue;
              const sx = (vec.x * 0.5 + 0.5) * containerSize.width;
              const sy = (-vec.y * 0.5 + 0.5) * containerSize.height;
              if (sx < 64 || sx > containerSize.width - 64 || sy < 56 || sy > containerSize.height - 40) {
                continue;
              }
              // De-overlap bubbles so two clouds never collide on screen
              const overlaps = projected.some(
                p => Math.abs(p.screenX - sx) < 135 && Math.abs(p.screenY - sy) < 46
              );
              if (overlaps) continue;
              projected.push({
                ...b,
                screenX: Math.round(sx),
                screenY: Math.round(sy)
              });
            }

            const sig = projected
              .map(b => `${b.charId}:${b.text}:${b.opacity}:${Math.round(b.screenX / 2)}:${Math.round(b.screenY / 2)}`)
              .join('|');
            if (sig !== lastBubbleSigRef.current) {
              lastBubbleSigRef.current = sig;
              setThoughtBubbles(projected);
            }
          }
        }
      };

      animFrameRef.current = requestAnimationFrame(animate);

      // Cleanup on unmount or quality change
      return () => {
        cancelAnimationFrame(animFrameRef.current);
        if (resizeObserver) {
          resizeObserver.disconnect();
        } else {
          window.removeEventListener('resize', handleWindowResize);
        }
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        houseMeshesRef.current.forEach((mesh) => disposeObject3DTree(mesh));
        characterMeshesRef.current.forEach((mesh) => disposeObject3DTree(mesh));
        if (renderer) {
          renderer.dispose();
        }
        houseMeshesRef.current.clear();
        characterMeshesRef.current.clear();
      };
    }, [quality]);

    // 2. ENVIRONMENT & STATIC TERRAIN (Only updates when environment changes)
    useEffect(() => {
      const envGroup = envGroupRef.current;
      if (!envGroup) return;

      // Clear existing environment
      while (envGroup.children.length > 0) {
        envGroup.remove(envGroup.children[0]);
      }

      // Ground plane
      const groundGeo = new THREE.PlaneGeometry(world.environment.width + 60, world.environment.depth + 60);
      const groundMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
      const ground = new THREE.Mesh(groundGeo, groundMat);
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = 0;
      ground.receiveShadow = true;
      envGroup.add(ground);

      // Unassigned compacted soil
      if (world.environment.unassignedCells && world.environment.unassignedCells.length > 0) {
        const unassignedMesh = createUnassignedGroundMesh(world.environment.unassignedCells, world.environment.cellSize);
        envGroup.add(unassignedMesh);
      }

      // Roads
      if (world.environment.roadCells && world.environment.roadCells.length > 0) {
        const roadNetwork = createRoadNetworkMesh(world.environment.roadCells, world.environment.cellSize);
        envGroup.add(roadNetwork);
      } else if (world.environment.roads && world.environment.roads.length > 0) {
        for (const road of world.environment.roads) {
          const rLenX = Math.abs(road.endX - road.startX) || road.width;
          const rLenZ = Math.abs(road.endZ - road.startZ) || road.width;
          const roadGeo = new THREE.PlaneGeometry(rLenX, rLenZ);
          const roadMat = new THREE.MeshLambertMaterial({ color: PALETTE.asphaltRoad });
          const roadMesh = new THREE.Mesh(roadGeo, roadMat);
          roadMesh.rotation.x = -Math.PI / 2;
          roadMesh.position.set((road.startX + road.endX) / 2, 0.02, (road.startZ + road.endZ) / 2);
          roadMesh.receiveShadow = true;
          envGroup.add(roadMesh);
        }
      }

      // Parks / Green spaces
      if (world.environment.parkCells && world.environment.parkCells.length > 0) {
        const parkNetwork = createParkNetworkMesh(world.environment.parkCells, world.environment.cellSize);
        envGroup.add(parkNetwork);
      }

      // Demo Facilities (only if demoDecorationsEnabled)
      if (world.environment.demoDecorationsEnabled && world.environment.restArea && world.environment.restArea.width > 0) {
        const restPavilion = createRestPavilion(world.environment.restArea);
        envGroup.add(restPavilion);

        const storageYard = createStorageYard(world.environment.storageArea);
        envGroup.add(storageYard);
      }

      // Trees
      for (const t of world.environment.trees) {
        const tree = createLowPolyTree(t.x, t.z, t.scale);
        envGroup.add(tree);
      }

      // Project Streetlamps & Living Sky strictly bounded over the built village
      cloudsGroupRef.current = null;
      birdsGroupRef.current = null;
      rainLinesRef.current = null;
      rainRipplesGroupRef.current = null;
      butterfliesGroupRef.current = null;
      firefliesGroupRef.current = null;
      if (quality !== 'low') {
        const streetlamps = createProjectStreetlampsMesh(world.environment);
        if (streetlamps.children.length > 0) {
          envGroup.add(streetlamps);
        }

        const skyBounds = computeVillageSkyBounds(world.environment, world.houses);

        const clouds = createLivingCloudsMesh(skyBounds, quality === 'high' ? 5 : 4);
        envGroup.add(clouds);
        cloudsGroupRef.current = clouds;

        const birds = createSoaringBirdsMesh(quality === 'high' ? 4 : 3, skyBounds);
        envGroup.add(birds);
        birdsGroupRef.current = birds;

        const rain = createRainParticlesMesh(skyBounds, quality === 'high' ? 300 : 220);
        envGroup.add(rain);
        rainLinesRef.current = rain;

        const ripples = createRainRipplesMesh(
          world.environment.roadCells,
          skyBounds,
          quality === 'high' ? 22 : 14
        );
        envGroup.add(ripples);
        rainRipplesGroupRef.current = ripples;

        const natureFx = createParkNatureFxMesh(world.environment.parkCells, skyBounds);
        envGroup.add(natureFx.butterflies);
        envGroup.add(natureFx.fireflies);
        butterfliesGroupRef.current = natureFx.butterflies;
        firefliesGroupRef.current = natureFx.fireflies;
      }

      // Initialize / update Navigation Grid, State Machine & Road-Bound Site Vehicles
      const nav = new NavigationGrid(world.environment.width, world.environment.depth, 1.0);
      nav.bakeWorld(world.environment, world.houses);
      navGridRef.current = nav;
      stateMachineRef.current = new SimulationStateMachine(nav, world.environment, world.houses);

      const vGroup = vehiclesGroupRef.current;
      if (vGroup) {
        vehicleMeshesRef.current.forEach(m => {
          vGroup.remove(m);
          disposeObject3DTree(m);
        });
        vehicleMeshesRef.current.clear();

        const maxTrucks = quality === 'low' ? 0 : quality === 'high' ? 2 : 1;
        const maxResidentCars = quality === 'low' ? 0 : 1;
        const vc = new SiteVehicleController(
          nav,
          world.environment,
          world.houses,
          maxTrucks,
          maxResidentCars,
          customGatePlacement || world.environment.entranceGate || null
        );
        vehicleControllerRef.current = vc;
        for (const v of vc.getVehicles()) {
          const vehicleMesh =
            v.vehicleKind === 'resident_car'
              ? createDrivingResidentCarMesh(v.variantIndex)
              : createSitePickupTruckMesh(v.variantIndex);
          vehicleMesh.position.set(v.x, 0.03, v.z);
          vehicleMesh.rotation.y = v.rotationY;
          vGroup.add(vehicleMesh);
          vehicleMeshesRef.current.set(v.id, vehicleMesh);
        }
      }

      // Mount peaceful village joggers & dog-walkers along road sidewalks
      const wGroup = walkersGroupRef.current;
      if (wGroup) {
        walkerMeshesRef.current.forEach(m => {
          wGroup.remove(m);
          disposeObject3DTree(m);
        });
        walkerMeshesRef.current.clear();
        const maxWalkers = quality === 'low' ? 0 : quality === 'high' ? 2 : 1;
        const wc = new NeighborhoodWalkerController(world.environment, world.houses, maxWalkers);
        walkerControllerRef.current = wc;
        for (const w of wc.getWalkers()) {
          const wMesh = createNeighborhoodWalkerMesh(w.id, w.withDog);
          wMesh.position.set(w.x, 0.04, w.z);
          wMesh.rotation.y = w.rotationY;
          wGroup.add(wMesh);
          walkerMeshesRef.current.set(w.id, wMesh);
        }
      }

      refreshSwayTargets();
      applyDaylightMood(timeOfDayStr, weatherInfo);
    }, [world.environment, quality]);

    // 2b. Dedicated Entrance Guardhouse mount (updates instantaneously on place/rotate/remove without rebuilding scene)
    useEffect(() => {
      const gateGroup = gateGroupRef.current;
      if (!gateGroup) return;

      while (gateGroup.children.length > 0) {
        const child = gateGroup.children[0];
        gateGroup.remove(child);
        disposeObject3DTree(child);
      }
      gateBarrierRef.current = null;

      if (quality !== 'low') {
        const gatehouse = createEntranceGatehouseMesh(
          world.environment,
          customGatePlacement,
          world.projectName
        );
        if (gatehouse) {
          gateGroup.add(gatehouse);
          const arm = gatehouse.getObjectByName('gate_barrier_arm');
          if (arm) {
            gateBarrierRef.current = {
              arm,
              x: Number(gatehouse.userData?.gateX) || 0,
              z: Number(gatehouse.userData?.gateZ) || 0,
              angle: 0,
              guardRightArm: gatehouse.getObjectByName('guard_right_arm'),
              guardHead: gatehouse.getObjectByName('guard_head')
            };
          }
        }
      }

      // Keep resident car entrance-gate route target synced to user's placed guardhouse
      vehicleControllerRef.current?.setGatePosition(
        customGatePlacement || (world.environment.demoDecorationsEnabled ? world.environment.entranceGate : null) || null
      );

      refreshSwayTargets();
      applyDaylightMood(timeOfDayStr, weatherInfo);
    }, [world.environment, world.projectName, customGatePlacement, quality]);

    // 2c. Dynamic Daylight & Top-Bar Weather Forecast sync (Replay time or live Bangkok wall-clock every 60s)
    useEffect(() => {
      applyDaylightMood(timeOfDayStr, weatherInfo);
      if (timeOfDayStr) return;
      const timer = setInterval(() => applyDaylightMood(undefined, weatherInfo), 60000);
      return () => clearInterval(timer);
    }, [timeOfDayStr, weatherInfo, applyDaylightMood]);

    // 3. HOUSES MESH MANAGEMENT (Differential update - in-place transform when nudging/rotating!)
    useEffect(() => {
      const housesGroup = housesGroupRef.current;
      if (!housesGroup) return;

      const currentMap = houseMeshesRef.current;
      const newIds = new Set(world.houses.map(h => h.id));

      // Remove deleted houses and dispose their instance geometries/materials
      currentMap.forEach((mesh, id) => {
        if (!newIds.has(id)) {
          housesGroup.remove(mesh);
          disposeObject3DTree(mesh);
          currentMap.delete(id);
        }
      });

      // Add or incrementally update houses
      for (const house of world.houses) {
        const expectedPrototypeKey =
          house.prototypeMatch?.matched &&
          house.prototypeMatch.shouldRenderInScene &&
          house.prototypeMatch.modelKey &&
          isPrototypeTemplateCached(house.prototypeMatch.modelKey)
            ? house.prototypeMatch.modelKey
            : null;

        const existing = currentMap.get(house.id);
        if (!existing) {
          const hMesh = createHouseMesh(house, quality);
          const renderedProtoKey = (hMesh as any).userData?.renderedPrototypeKey || null;
          (hMesh as any).userData = {
            ...(hMesh as any).userData,
            type: 'house',
            id: house.id,
            plotName: house.plotName,
            stage: house.currentStage,
            floorCount: house.floorCount,
            houseType: house.houseType,
            hasGrassLandscaped: house.hasGrassLandscaped,
            occupancyStatus: house.occupancyStatus,
            isSampleHouse: house.isSampleHouse,
            hasPunchListPlan: house.hasPunchListPlan,
            defectCount: house.defectCount,
            renderedPrototypeKey: renderedProtoKey
          };
          if (renderedProtoKey) {
            (hMesh as any).userData.liveWorldAnchors = extractPrototypeWorldAnchorsFromMesh(
              hMesh,
              renderedProtoKey
            );
          }
          housesGroup.add(hMesh);
          currentMap.set(house.id, hMesh);
        } else {
          // Check if architectural structure, lifecycle props, or prototype model assignment changed
          const uData = (existing as any).userData || {};
          if (
            uData.stage !== house.currentStage ||
            uData.floorCount !== house.floorCount ||
            uData.houseType !== house.houseType ||
            uData.hasGrassLandscaped !== house.hasGrassLandscaped ||
            uData.occupancyStatus !== house.occupancyStatus ||
            uData.isSampleHouse !== house.isSampleHouse ||
            uData.hasPunchListPlan !== house.hasPunchListPlan ||
            uData.defectCount !== house.defectCount ||
            (uData.renderedPrototypeKey || null) !== expectedPrototypeKey
          ) {
            housesGroup.remove(existing);
            disposeObject3DTree(existing);
            const hMesh = createHouseMesh(house, quality);
            const renderedProtoKey = (hMesh as any).userData?.renderedPrototypeKey || null;
            (hMesh as any).userData = {
              ...(hMesh as any).userData,
              type: 'house',
              id: house.id,
              plotName: house.plotName,
              stage: house.currentStage,
              floorCount: house.floorCount,
              houseType: house.houseType,
              hasGrassLandscaped: house.hasGrassLandscaped,
              occupancyStatus: house.occupancyStatus,
              isSampleHouse: house.isSampleHouse,
              hasPunchListPlan: house.hasPunchListPlan,
              defectCount: house.defectCount,
              renderedPrototypeKey: renderedProtoKey
            };
            if (renderedProtoKey) {
              (hMesh as any).userData.liveWorldAnchors = extractPrototypeWorldAnchorsFromMesh(
                hMesh,
                renderedProtoKey
              );
            }
            housesGroup.add(hMesh);
            currentMap.set(house.id, hMesh);
          } else {
            // Fast in-place placement update (0.01ms)
            existing.position.set(house.worldX, 0, house.worldZ);
            const subgroup = existing.getObjectByName('building_subgroup');
            if (subgroup) {
              subgroup.position.set(house.placementOffset?.x || 0, 0, house.placementOffset?.z || 0);
              subgroup.rotation.y = house.placementRotation ?? (house.rotation || 0);

              const warnMesh = subgroup.getObjectByName('placement_warning_marker');
              if (warnMesh) {
                warnMesh.visible = house.isPlacementValid === false;
              }
            }
            if (uData.renderedPrototypeKey) {
              uData.liveWorldAnchors = extractPrototypeWorldAnchorsFromMesh(
                existing,
                uData.renderedPrototypeKey
              );
            }
          }
        }
      }

      // Sync navigation grid and state machine when houses change
      if (navGridRef.current) {
        navGridRef.current.bakeWorld(world.environment, world.houses);
      }
      if (stateMachineRef.current) {
        stateMachineRef.current.updateWorld(world.houses, world.environment);
      }
      refreshSwayTargets();
      applyDaylightMood(timeOfDayStr, weatherInfo);
    }, [world.houses, quality, prototypeCacheEpoch]);

    // 4. CHARACTERS MESH MANAGEMENT (Renders trade-specific worker models ONLY for active work when enabled)
    useEffect(() => {
      const charactersGroup = charactersGroupRef.current;
      if (!charactersGroup) return;

      const currentMap = characterMeshesRef.current;

      if (!showCharacterModels) {
        currentMap.forEach((mesh, id) => {
          charactersGroup.remove(mesh);
          disposeObject3DTree(mesh);
          currentMap.delete(id);
        });
        charactersGroup.visible = false;
        return;
      }

      const maxVisibleWorkers = quality === 'low' ? 8 : quality === 'medium' ? 16 : 28;
      const filteredChars = activeWorkersOnly
        ? world.characters.filter(c => isCharacterActivelyWorking(c))
        : world.characters;
      const eligibleChars = filteredChars.slice(0, maxVisibleWorkers);

      const newIds = new Set(eligibleChars.map(c => c.id));

      currentMap.forEach((mesh, id) => {
        if (!newIds.has(id)) {
          charactersGroup.remove(mesh);
          disposeObject3DTree(mesh);
          currentMap.delete(id);
        }
      });

      for (const char of eligibleChars) {
        const tradeActivity =
          char.simActivity === 'working_trowel' ||
          char.simActivity === 'working_hammer' ||
          char.simActivity === 'working_steel' ||
          char.simActivity === 'working_mep' ||
          char.simActivity === 'working_paint' ||
          char.simActivity === 'working_inspect'
            ? char.simActivity
            : resolveWorkActivityForTask(char.role, char.taskName, char.actionDetail);

        const existingMesh = currentMap.get(char.id);
        const needsRebuild =
          existingMesh &&
          ((existingMesh as any).userData?.tradeActivity !== tradeActivity ||
            (existingMesh as any).userData?.role !== char.role);

        if (!existingMesh || needsRebuild) {
          if (existingMesh) {
            charactersGroup.remove(existingMesh);
            disposeObject3DTree(existingMesh);
            currentMap.delete(char.id);
          }
          const cMesh = createCharacterMesh(char);
          (cMesh as any).userData = {
            ...(cMesh as any).userData,
            type: 'character',
            id: char.id,
            name: char.name,
            role: char.role,
            tradeActivity,
            isPinnedToPrototypeAnchor: Boolean(char.isPinnedToPrototypeAnchor),
            prototypeAnchorPlotId: char.prototypeAnchorPlotId || null
          };
          charactersGroup.add(cMesh);
          currentMap.set(char.id, cMesh);
        } else if (char.isPinnedToPrototypeAnchor) {
          existingMesh.position.set(char.x, char.y, char.z);
          existingMesh.rotation.y = char.rotationY || 0;
        }
      }
      charactersGroup.visible = true;
    }, [world.characters, showCharacterModels, activeWorkersOnly, quality]);

    // 5. INSPECTION FLAGS, DEFECT MARKERS & ACTIVITY PINS
    useEffect(() => {
      const markersGroup = markersGroupRef.current;
      const lodGroup = lodBadgesGroupRef.current;
      if (!markersGroup || !lodGroup) return;

      while (markersGroup.children.length > 0) {
        markersGroup.remove(markersGroup.children[0]);
      }
      while (lodGroup.children.length > 0) {
        lodGroup.remove(lodGroup.children[0]);
      }

      for (const house of world.houses) {
        const entX = house.entrancePos.x;
        const entZ = house.entrancePos.z;
        const bWorldX = house.buildingWorldX ?? house.worldX;
        const bWorldZ = house.buildingWorldZ ?? house.worldZ;

        // A. Inspection Flag (รอตรวจ / Rework)
        const pending = house.pendingInspections || [];
        if (house.hasPendingInspection || pending.length > 0) {
          const rework = pending.find(p => p.statusFor === 'Rework');
          const urgent = pending.some(p => p.isUrgent);
          const statusFor = rework ? 'Rework' : pending[0]?.statusFor || 'Site Engineer';
          const flagMesh = createInspectionFlagMesh(statusFor, urgent);
          flagMesh.position.set(entX + 0.8, 0, entZ);
          markersGroup.add(flagMesh);
        }

        // B. Defect Alert Marker
        if (house.hasOpenDefects || house.defectCount > 0) {
          const isCritical = house.defects?.some(d => d.severity === 'critical');
          const defMesh = createDefectMarkerMesh(house.defectCount || 1, isCritical);
          defMesh.position.set(entX - 0.8, 0, entZ);
          markersGroup.add(defMesh);
        }

        // C. Activity Pins for earlier reports at this plot today
        if (house.activityMarkers && house.activityMarkers.length > 0) {
          // Keep pins strictly clustered within 0.35m of entrance doorstep, max 3 pins, never leaking onto road
          const maxPins = Math.min(house.activityMarkers.length, 3);
          for (let idx = 0; idx < maxPins; idx++) {
            const pin = createActivityPinMesh();
            const angle = (idx / Math.max(1, maxPins)) * (Math.PI * 0.7) - (Math.PI * 0.35);
            const pinDist = 0.32;
            const offsetX = Math.sin(angle) * pinDist;
            const offsetZ = -Math.cos(angle) * pinDist;
            pin.position.set(entX + offsetX, 0, entZ + offsetZ);
            markersGroup.add(pin);
          }
        }

        // D. LOD Plot Summary Badge (Approach 1: Clear Separation of House Progress vs Today's Action)
        let badgeType: 'defect' | 'inspection' | 'normal' = 'normal';
        const houseStatusText = (house.currentStage === 'completed' || house.overallProgress >= 100)
          ? 'สร้างเสร็จสมบูรณ์ 🔑'
          : `ความคืบหน้าบ้าน ${house.overallProgress}%`;

        if (house.hasRework) {
          badgeType = 'defect';
        } else if (house.hasPendingInspection) {
          badgeType = 'inspection';
        } else if (house.defectCount > 0) {
          badgeType = 'defect';
        }

        const todayText = house.todayHasActivity
          ? `${house.todayIcon || '🟢'} วันนี้: ${house.todayActionText}${house.todayActorName ? ` (${house.todayActorName})` : ''}`
          : '⚪ วันนี้: ไม่มีรายงานใหม่';

        const badgeSprite = createPlotSummaryBadgeSprite(
          house.plotName,
          houseStatusText,
          todayText,
          badgeType
        );
        badgeSprite.position.set(bWorldX, 3.8, bWorldZ);
        lodGroup.add(badgeSprite);
      }
    }, [world.houses, displayMode]);

    // 6. SELECTION HIGHLIGHT OVERLAY (Zero scene recreation, zero per-frame traversal)
    useEffect(() => {
      const group = selectionHighlightGroupRef.current;
      if (!group) return;

      // Clear existing highlight meshes
      while (group.children.length > 0) {
        const child = group.children.pop()!;
        if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach(m => m.dispose());
          } else if (child.material instanceof THREE.Material) {
            child.material.dispose();
          }
        }
      }

      if (!selectedHouseId) {
        group.visible = false;
        return;
      }

      const house = world.houses.find(h => h.id === selectedHouseId);
      if (!house) {
        group.visible = false;
        return;
      }

      group.visible = true;
      group.position.set(house.worldX, 0, house.worldZ);

      const cellSize = DEFAULT_CELL_SIZE;
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.16,
        depthWrite: false
      });
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        linewidth: 2,
        transparent: true,
        opacity: 0.85
      });

      if (house.cells && house.cells.length > 0) {
        let sumGx = 0;
        let sumGy = 0;
        for (const c of house.cells) {
          sumGx += c.x;
          sumGy += c.y;
        }
        const avgGx = sumGx / house.cells.length;
        const avgGy = sumGy / house.cells.length;

        for (const cell of house.cells) {
          const relX = (cell.x - avgGx) * cellSize;
          const relZ = (cell.y - avgGy) * cellSize;
          const tileGeo = new THREE.PlaneGeometry(cellSize - 0.06, cellSize - 0.06);
          const tileMesh = new THREE.Mesh(tileGeo, fillMat);
          tileMesh.rotation.x = -Math.PI / 2;
          tileMesh.position.set(relX, 0.16, relZ);
          group.add(tileMesh);

          const edgesGeo = new THREE.EdgesGeometry(tileGeo);
          const wireMesh = new THREE.LineSegments(edgesGeo, edgeMat);
          wireMesh.rotation.x = -Math.PI / 2;
          wireMesh.position.set(relX, 0.17, relZ);
          group.add(wireMesh);
        }
      } else {
        const tileGeo = new THREE.PlaneGeometry(house.width, house.depth);
        const tileMesh = new THREE.Mesh(tileGeo, fillMat);
        tileMesh.rotation.x = -Math.PI / 2;
        tileMesh.position.set(0, 0.16, 0);
        group.add(tileMesh);

        const edgesGeo = new THREE.EdgesGeometry(tileGeo);
        const wireMesh = new THREE.LineSegments(edgesGeo, edgeMat);
        wireMesh.rotation.x = -Math.PI / 2;
        wireMesh.position.set(0, 0.17, 0);
        group.add(wireMesh);
      }
    }, [selectedHouseId, world.houses]);

    // 6. ROLE FILTER VISIBILITY (Fast in-place toggle without recreation)
    useEffect(() => {
      characterMeshesRef.current.forEach((mesh, id) => {
        const char = charactersDataRef.current.find(c => c.id === id);
        if (!char) return;

        if (roleFilter !== 'all') {
          const isMatch =
            (roleFilter === 'mason' && (char.role === 'mason' || char.role === 'carpenter' || char.role === 'steel')) ||
            (roleFilter === 'mep' && char.role === 'mep') ||
            (roleFilter === 'foreman' && char.role === 'foreman') ||
            (roleFilter === 'engineer' && char.role === 'engineer') ||
            (roleFilter === 'qc' && char.role === 'qc');
          mesh.visible = isMatch;
        } else {
          mesh.visible = true;
        }
      });
    }, [roleFilter]);

    // 7. MOUSE & POINTER CONTROLS (Pan, Rotate, Zoom, Select)
    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (isAutoOrbitRef.current) {
        onStopAutoOrbitRef.current?.();
      }
      const cs = camState.current;
      cs.isDragging = true;
      cs.isRotating = e.button === 2 || e.shiftKey;
      cs.lastMouseX = e.clientX;
      cs.lastMouseY = e.clientY;
      cs.dragDistance = 0;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const cs = camState.current;
      if (!cs.isDragging) return;

      const dx = e.clientX - cs.lastMouseX;
      const dy = e.clientY - cs.lastMouseY;
      cs.lastMouseX = e.clientX;
      cs.lastMouseY = e.clientY;
      cs.dragDistance += Math.hypot(dx, dy);

      if (cs.isRotating) {
        cs.targetRotation += dx * 0.008;
        cs.rotation += (cs.targetRotation - cs.rotation) * 0.35;
      } else {
        if (followedCharacterIdRef.current) {
          onFollowCharacterRef.current(null);
        }
        const h = containerRef.current?.clientHeight || 600;
        const sinPitch = Math.sin(cs.pitch) || 0.577; // sin(0.615) ~ 0.577

        // Exact 1:1 ground-to-screen pixel mapping in orthographic projection:
        const worldPerPixel = cs.zoom / h;
        const worldGroundY = worldPerPixel / sinPitch;

        const forwardX = -Math.sin(cs.rotation);
        const forwardZ = -Math.cos(cs.rotation);
        const rightX = Math.cos(cs.rotation);
        const rightZ = -Math.sin(cs.rotation);

        const deltaX = rightX * (dx * worldPerPixel) - forwardX * (dy * worldGroundY);
        const deltaZ = rightZ * (dx * worldPerPixel) - forwardZ * (dy * worldGroundY);

        cs.targetX -= deltaX;
        cs.targetZ -= deltaZ;

        // Instant direct tracking while dragging - zero input lag!
        cs.currentX = cs.targetX;
        cs.currentZ = cs.targetZ;
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const cs = camState.current;
      cs.isDragging = false;
      cs.isRotating = false;
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch (_) {}

      // Discriminate between Click and Drag (< 6px = click)
      if (cs.dragDistance < 6) {
        performRaycastClick(e.clientX, e.clientY);
      }
    };

    const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const cs = camState.current;
      cs.isDragging = false;
      cs.isRotating = false;
    };

    // Non-passive native wheel listener to strictly prevent browser window / page scrolling during 3D zoom
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const handleWheelNative = (e: WheelEvent) => {
        // Stop the browser from scrolling the outer web page
        e.preventDefault();
        e.stopPropagation();

        const cs = camState.current;
        const zoomFactor = e.deltaY > 0 ? 1.12 : 0.88;
        cs.targetZoom = Math.max(16, Math.min(85, cs.targetZoom * zoomFactor));
      };

      canvas.addEventListener('wheel', handleWheelNative, { passive: false });

      return () => {
        canvas.removeEventListener('wheel', handleWheelNative);
      };
    }, []);

    // Raycast click detection for houses, characters, and facilities
    const performRaycastClick = (clientX: number, clientY: number) => {
      if (!canvasRef.current || !cameraRef.current || !sceneRef.current) return;
      const rect = canvasRef.current.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, cameraRef.current);

      // Interactive Entrance Guardhouse placement mode: click anywhere on the entrance road to snap & place!
      if (isPlacingGateRef.current && onPlaceGateRef.current) {
        const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        const hitPoint = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(groundPlane, hitPoint)) {
          let x = Number(hitPoint.x.toFixed(2));
          let z = Number(hitPoint.z.toFixed(2));
          let rotationY = 0;

          const roadCells = environmentDataRef.current?.roadCells;
          if (roadCells && roadCells.length > 0) {
            let nearest = roadCells[0];
            let bestDist = Infinity;
            for (const rc of roadCells) {
              const d = Math.hypot(rc.worldX - x, rc.worldZ - z);
              if (d < bestDist) {
                bestDist = d;
                nearest = rc;
              }
            }
            if (nearest && bestDist <= 6.5) {
              x = nearest.worldX;
              z = nearest.worldZ;
              const roadSet = new Set(roadCells.map(c => `${c.gx},${c.gy}`));
              const hasEW = roadSet.has(`${nearest.gx + 1},${nearest.gy}`) || roadSet.has(`${nearest.gx - 1},${nearest.gy}`);
              const hasNS = roadSet.has(`${nearest.gx},${nearest.gy + 1}`) || roadSet.has(`${nearest.gx},${nearest.gy - 1}`);
              rotationY = hasEW && !hasNS ? Math.PI / 2 : 0;
            }
          }

          onPlaceGateRef.current({ x, z, rotationY });
          return;
        }
      }

      // Check characters first
      const charGroups = Array.from(characterMeshesRef.current.values()).filter(m => m.visible);
      const charIntersects = raycaster.intersectObjects(charGroups, true);
      if (charIntersects.length > 0) {
        let rootGroup: any = charIntersects[0].object;
        while (rootGroup && (!rootGroup.userData || rootGroup.userData.type !== 'character')) {
          rootGroup = rootGroup.parent;
        }
        if (rootGroup && rootGroup.userData) {
          const char = charactersDataRef.current.find(c => c.id === rootGroup.userData.id);
          if (char) {
            onSelectCharacter(char);
            return;
          }
        }
      }

      // Check houses
      const houseGroups = Array.from(houseMeshesRef.current.values());
      const houseIntersects = raycaster.intersectObjects(houseGroups, true);
      if (houseIntersects.length > 0) {
        let rootGroup: any = houseIntersects[0].object;
        while (rootGroup && (!rootGroup.userData || rootGroup.userData.type !== 'house')) {
          rootGroup = rootGroup.parent;
        }
        if (rootGroup && rootGroup.userData) {
          const house = world.houses.find(h => h.id === rootGroup.userData.id);
          if (house) {
            onSelectHouse(house);
            return;
          }
        }
      }

      // Check facilities (Rest Pavilion / Storage Yard)
      const allSceneObjects = sceneRef.current.children;
      const allIntersects = raycaster.intersectObjects(allSceneObjects, true);
      for (const hit of allIntersects) {
        let parent: any = hit.object;
        while (parent && (!parent.userData || parent.userData.type !== 'facility')) {
          parent = parent.parent;
        }
        if (parent && parent.userData && parent.userData.type === 'facility') {
          onSelectFacility?.(parent.userData);
          return;
        }
      }

      // Clicked on empty terrain: deselect
      onSelectHouse(null);
      onSelectCharacter(null);
      onSelectFacility?.(null);
    };

    // Double click to focus on a house
    const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!canvasRef.current || !cameraRef.current || !sceneRef.current) return;
      const rect = canvasRef.current.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, cameraRef.current);
      const houseGroups = Array.from(houseMeshesRef.current.values());
      const houseIntersects = raycaster.intersectObjects(houseGroups, true);

      if (houseIntersects.length > 0) {
        let rootGroup: any = houseIntersects[0].object;
        while (rootGroup && (!rootGroup.userData || rootGroup.userData.type !== 'house')) {
          rootGroup = rootGroup.parent;
        }
        if (rootGroup && rootGroup.userData) {
          const house = world.houses.find(h => h.id === rootGroup.userData.id);
          if (house) {
            onSelectHouse(house);
            const rightX = Math.sin(camState.current.targetRotation);
            const rightZ = -Math.cos(camState.current.targetRotation);
            camState.current.targetX = house.worldX + rightX * 3.6;
            camState.current.targetZ = house.worldZ + rightZ * 3.6;
            camState.current.targetZoom = 28;
          }
        }
      }
    };

    // Expose imperative camera controls
    React.useImperativeHandle(ref, () => ({
      resetToIsometric: () => {
        camState.current.targetRotation = Math.PI / 4;
        camState.current.targetX = 0;
        camState.current.targetZ = 0;
        camState.current.targetZoom = 38;
        onFollowCharacterRef.current(null);
      },
      fitAll: () => {
        camState.current.targetX = 0;
        camState.current.targetZ = 0;
        camState.current.targetZoom = 56;
        onFollowCharacterRef.current(null);
      },
      rotateCW: () => {
        camState.current.targetRotation += Math.PI / 4;
      },
      rotateCCW: () => {
        camState.current.targetRotation -= Math.PI / 4;
      },
      zoomIn: () => {
        camState.current.targetZoom = Math.max(16, camState.current.targetZoom * 0.8);
      },
      zoomOut: () => {
        camState.current.targetZoom = Math.min(85, camState.current.targetZoom * 1.25);
      },
      zoomByFactor: (factor: number) => {
        camState.current.targetZoom = Math.max(16, Math.min(85, camState.current.targetZoom * factor));
      },
      focusPlot: (plotId: string) => {
        const house = world.houses.find(h => h.id === plotId || h.plotName === plotId);
        if (house) {
          onSelectHouse(house);
          const rightX = Math.sin(camState.current.targetRotation);
          const rightZ = -Math.cos(camState.current.targetRotation);
          camState.current.targetX = house.worldX + rightX * 3.6;
          camState.current.targetZ = house.worldZ + rightZ * 3.6;
          camState.current.targetZoom = 28;
        }
      }
    }));

    return (
      <div
        ref={containerRef}
        className="relative w-full h-full select-none overflow-hidden rounded-3xl bg-slate-950 overscroll-contain"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onDoubleClick={handleDoubleClick}
          onContextMenu={e => e.preventDefault()}
          className="w-full h-full cursor-grab active:cursor-grabbing block outline-none select-none touch-none"
        />

        {/* Sims-style floating worker thought bubbles (non-interactive overlay, max 2 concurrent) */}
        {showThoughtBubbles && showCharacterModels && thoughtBubbles.length > 0 && (
          <div
            data-testid="worker-thought-bubbles-layer"
            className="pointer-events-none absolute inset-0 overflow-hidden z-10"
          >
            {thoughtBubbles.map(b => {
              const toneClasses =
                b.tone === 'urgent'
                  ? 'bg-rose-50/95 border-rose-300 text-rose-900 shadow-rose-900/20'
                  : b.tone === 'inspect'
                  ? 'bg-emerald-50/95 border-emerald-300 text-emerald-950 shadow-emerald-900/15'
                  : 'bg-white/95 border-slate-200/90 text-slate-800 shadow-slate-900/20';

              return (
                <div
                  key={b.charId}
                  data-testid={`thought-bubble-${b.charId}`}
                  style={{
                    transform: `translate3d(${b.screenX}px, ${b.screenY}px, 0) translate(-50%, -100%)`,
                    opacity: b.opacity
                  }}
                  className="absolute left-0 top-0 will-change-transform transition-opacity duration-200 flex flex-col items-center"
                >
                  <div
                    className={`px-2.5 py-1 rounded-2xl border shadow-lg backdrop-blur-xs flex items-center gap-1.5 whitespace-nowrap ${toneClasses}`}
                  >
                    <span className="text-xs leading-none" aria-hidden="true">
                      {b.icon}
                    </span>
                    <span className="text-[11px] font-bold tracking-tight leading-tight">
                      {b.text}
                    </span>
                  </div>
                  {/* Trailing Sims-style thought dots */}
                  <span
                    className={`w-2 h-2 rounded-full border -mt-0.5 shadow-xs ${
                      b.tone === 'urgent'
                        ? 'bg-rose-50 border-rose-300'
                        : b.tone === 'inspect'
                        ? 'bg-emerald-50 border-emerald-300'
                        : 'bg-white border-slate-200'
                    }`}
                  />
                  <span
                    className={`w-1.5 h-1.5 rounded-full border mt-0.5 shadow-xs ${
                      b.tone === 'urgent'
                        ? 'bg-rose-50 border-rose-300'
                        : b.tone === 'inspect'
                        ? 'bg-emerald-50 border-emerald-300'
                        : 'bg-white border-slate-200'
                    }`}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }
);

LivingSiteCanvas.displayName = 'LivingSiteCanvas';
