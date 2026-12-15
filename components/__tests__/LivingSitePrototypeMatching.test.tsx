import fs from 'fs';
import path from 'path';
import React from 'react';
import * as THREE from 'three';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  PROTOTYPE_MODEL_SPECS,
  resolvePrototypeModelForPlot,
  computePrototypeWorldAnchors,
  extractPrototypeWorldAnchorsFromMesh,
  verifyForemanOutsideBuildingFootprint,
  evaluatePrototypePlotFit,
  loadPrototypeModelTemplate,
  preloadPrototypeModelsForPlots,
  clonePrototypeModelInstance,
  disposeObject3DTree,
  clearPrototypeModelCache,
  setPrototypeArrayBufferFetcher,
  getPrototypeCacheStats,
  applyPrototypeExperimentToWorld
} from '@/lib/livingSite/prototypeModels';
import {
  createHouseMesh,
  createCharacterMesh,
  animateCharacter,
  createLowPolyTree,
  computeDaylightMood,
  createSitePickupTruckMesh,
  createSimsPlumbobMesh,
  createProjectStreetlampsMesh,
  computeVillageSkyBounds,
  resolveSiteWeatherCondition,
  createLivingCloudsMesh,
  createSoaringBirdsMesh,
  createRainParticlesMesh,
  createParkNetworkMesh,
  createEntranceGatehouseMesh,
  createDrivingResidentCarMesh,
  createConstructionSitePropsMesh,
  createRoadNetworkMesh,
  createUnassignedGroundMesh,
  computeSolarArcPosition,
  createNeighborhoodWalkerMesh,
  createRainRipplesMesh,
  createParkNatureFxMesh
} from '@/lib/livingSite/proceduralMeshes';
import {
  resolveAmbientSoundProfile,
  SiteAmbientAudioEngine
} from '@/lib/livingSite/ambientAudio';
import {
  buildTimeLapseMilestones,
  deriveHousesAtTimeLapseDate
} from '@/lib/livingSite/timeLapse';
import {
  resolveWorkActivityForTask,
  isCharacterActivelyWorking,
  computePlotStandingSlot
} from '@/lib/livingSite/eventModel';
import { formatWorkerThoughtBubble, selectVisibleThoughtBubbles } from '@/lib/livingSite/thoughtBubbles';
import { NavigationGrid } from '@/lib/livingSite/navigation';
import {
  SimulationStateMachine,
  resolveCharacterSeparation,
  mergeLiveCharactersWithWorld,
  SiteVehicleController,
  NeighborhoodWalkerController
} from '@/lib/livingSite/stateMachine';
import { generateDemoLivingSiteWorld } from '@/lib/livingSite/demoData';
import { adaptBuildTrackProjectToLivingSite } from '@/lib/livingSite/projectAdapter';
import { LivingSiteSimulation } from '@/components/livingSite/LivingSiteSimulation';
import { HousePlot, PrototypeExperimentConfig } from '@/lib/livingSite/types';

function createDiskArrayBufferFetcher() {
  return async (assetPath: string): Promise<ArrayBuffer> => {
    const relativePath = assetPath.replace(/^\//, '');
    const fullPath = path.join(process.cwd(), 'public', relativePath);
    const buf = fs.readFileSync(fullPath);
    // Copy into current realm ArrayBuffer so JSDOM's Uint8Array / TextDecoder / GLTFLoader.parse work seamlessly
    const ab = new ArrayBuffer(buf.byteLength);
    new Uint8Array(ab).set(buf);
    return ab;
  };
}

describe('Prototype 3D House Model Matching, Anchors & Scene Integration', () => {
  beforeEach(() => {
    clearPrototypeModelCache();
    setPrototypeArrayBufferFetcher(createDiskArrayBufferFetcher());

    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      roundRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 60 })),
      setTransform: vi.fn(),
      resetTransform: vi.fn(),
      createRadialGradient: vi.fn(() => ({
        addColorStop: vi.fn()
      })),
      setLineDash: vi.fn()
    })) as any;
  });

  afterEach(() => {
    clearPrototypeModelCache();
    setPrototypeArrayBufferFetcher(null);
  });

  // ==========================================================================
  // A. Model Matching Tests
  // ==========================================================================
  describe('A. การจับคู่โมเดล (Model Matching Rules)', () => {
    const activePreviewConfig: PrototypeExperimentConfig = {
      enabled: true,
      stageMode: 'prototype_preview',
      allowProvisionalFloorCountMatch: true,
      allowedPlotIds: null
    };

    it('matches designated 1-storey plot to single-storey-prototype.glb and 2-storey plot to two-storey-prototype.glb', () => {
      const demoWorld = generateDemoLivingSiteWorld();
      const plot1F = demoWorld.houses.find(h => h.id === 'demo_B05')!;
      const plot2F = demoWorld.houses.find(h => h.id === 'demo_A06')!;

      const match1F = resolvePrototypeModelForPlot(plot1F, activePreviewConfig);
      expect(match1F.matched).toBe(true);
      expect(match1F.modelKey).toBe('single_storey_prototype');
      expect(match1F.assetPath).toBe('/models/house-prototypes/single-storey-prototype.glb');
      expect(match1F.matchBasis).toBe('explicit_house_type_id');
      expect(match1F.confidence).toBe('high_explicit_id');
      expect(match1F.shouldRenderInScene).toBe(true);

      const match2F = resolvePrototypeModelForPlot(plot2F, activePreviewConfig);
      expect(match2F.matched).toBe(true);
      expect(match2F.modelKey).toBe('two_storey_prototype');
      expect(match2F.assetPath).toBe('/models/house-prototypes/two-storey-prototype.glb');
      expect(match2F.matchBasis).toBe('explicit_house_type_id');
      expect(match2F.confidence).toBe('high_explicit_id');
      expect(match2F.shouldRenderInScene).toBe(true);
    });

    it('keeps original neutral surveyor model for unassigned / unlinked plots and never defaults unknown types to 2-storey', () => {
      const demoWorld = generateDemoLivingSiteWorld();
      const unassignedPlot = demoWorld.houses.find(h => h.id === 'demo_B04')!;

      const decision = resolvePrototypeModelForPlot(unassignedPlot, activePreviewConfig);
      expect(decision.matched).toBe(false);
      expect(decision.modelKey).toBeNull();
      expect(decision.shouldRenderInScene).toBe(false);
      expect(decision.matchBasis).toBe('unmatched_missing_data');

      // Rendering mesh for unmatched null-floor plot produces the neutral surveyor mesh
      const mesh = createHouseMesh({ ...unassignedPlot, prototypeMatch: decision });
      expect(mesh.name).toBe('house_demo_B04_unspecified');
      expect((mesh as any).userData?.isPrototypeModelRendered).toBeFalsy();
    });

    it('never guesses from "1" or "2" in house type names or plot numbers and distinguishes similar names by house_type_id', () => {
      // Case 1: Name contains "2 ชั้น" and plot name contains "2", but floor_count is null and house_type_id is unmapped
      const misleadingNamePlot = {
        id: 'plot_22',
        plotName: 'A-02',
        houseType: 'บ้านเดี่ยว Type 2 พิเศษ (รุ่น 2)',
        houseTypeId: 'ht_unknown_999',
        floorCount: null,
        currentStage: 'completed' as const,
        overallProgress: 100
      };
      const decision1 = resolvePrototypeModelForPlot(misleadingNamePlot, activePreviewConfig);
      expect(decision1.matched).toBe(false);
      expect(decision1.modelKey).toBeNull();

      // Case 2: Two house types with very similar names ("Type Nordic 1" vs "Type Nordic 2")
      // where "Type Nordic 2" is actually a 1-storey house and "Type Nordic 1" is a 2-storey house!
      const customExplicitMap = {
        'uuid-nordic-variant-2': 'single_storey_prototype' as const,
        'uuid-nordic-variant-1': 'two_storey_prototype' as const
      };

      const plotVariant2As1Storey = {
        id: 'P_101',
        plotName: 'P-101',
        houseType: 'Type Nordic 2 (รุ่นที่ 2)',
        houseTypeId: 'uuid-nordic-variant-2',
        floorCount: 1,
        currentStage: 'completed' as const,
        overallProgress: 100
      };
      const plotVariant1As2Storey = {
        id: 'P_102',
        plotName: 'P-102',
        houseType: 'Type Nordic 1 (รุ่นที่ 1)',
        houseTypeId: 'uuid-nordic-variant-1',
        floorCount: 2,
        currentStage: 'completed' as const,
        overallProgress: 100
      };

      const resA = resolvePrototypeModelForPlot(plotVariant2As1Storey, activePreviewConfig, customExplicitMap);
      const resB = resolvePrototypeModelForPlot(plotVariant1As2Storey, activePreviewConfig, customExplicitMap);

      expect(resA.modelKey).toBe('single_storey_prototype');
      expect(resB.modelKey).toBe('two_storey_prototype');
    });

    it('clearly labels floor_count-based matching as provisional and disables it when strict ID-only mode is selected', () => {
      const dbPlot = {
        id: 'P_DB_1',
        plotName: 'แปลง 15',
        houseType: 'แบบบ้านสิรินธร',
        houseTypeId: 'uuid-db-house-type-1',
        floorCount: 1,
        currentStage: 'completed' as const,
        overallProgress: 100
      };

      const provisionalMatch = resolvePrototypeModelForPlot(dbPlot, {
        enabled: true,
        stageMode: 'completed_only',
        allowProvisionalFloorCountMatch: true
      });
      expect(provisionalMatch.matched).toBe(true);
      expect(provisionalMatch.modelKey).toBe('single_storey_prototype');
      expect(provisionalMatch.isProvisionalFloorMatch).toBe(true);
      expect(provisionalMatch.matchBasis).toBe('provisional_floor_count');
      expect(provisionalMatch.reason).toContain('การจับคู่ชั่วคราวตามจำนวนชั้นจริง');

      const strictIdOnly = resolvePrototypeModelForPlot(dbPlot, {
        enabled: true,
        stageMode: 'completed_only',
        allowProvisionalFloorCountMatch: false
      });
      expect(strictIdOnly.matched).toBe(false);
      expect(strictIdOnly.modelKey).toBeNull();
      expect(strictIdOnly.matchBasis).toBe('unmatched_unknown_house_type');
    });
  });

  // ==========================================================================
  // B. Position, Scale, Rotation (0°, 90°, 180°, 270°) & Person Anchor Tests
  // ==========================================================================
  describe('B. ตำแหน่ง ขนาด ทิศ (0°, 90°, 180°, 270°) และตำแหน่งคน (Anchors)', () => {
    it('loads both GLB files with intact latest architectural details and anchors', async () => {
      const tpl1 = await loadPrototypeModelTemplate('single_storey_prototype');
      const tpl2 = await loadPrototypeModelTemplate('two_storey_prototype');

      expect(tpl1).not.toBeNull();
      expect(tpl2).not.toBeNull();

      // Single-storey checks: roof, carport, entrance_anchor, and foreman_anchor moved out clear of front
      expect(tpl1!.getObjectByName('roof_carport_roof')).toBeDefined();
      expect(tpl1!.getObjectByName('roof_main_roof')).toBeDefined();
      const ea1 = tpl1!.getObjectByName('entrance_anchor')!;
      const fa1 = tpl1!.getObjectByName('foreman_anchor')!;
      expect(ea1.position.x).toBeCloseTo(-0.1, 2);
      expect(ea1.position.y).toBeCloseTo(0.32, 2);
      expect(ea1.position.z).toBeCloseTo(4.75, 2);
      expect(fa1.position.x).toBeCloseTo(-0.1, 2);
      expect(fa1.position.y).toBeCloseTo(0, 2);
      expect(fa1.position.z).toBeCloseTo(7.07, 2);

      // Two-storey checks: recessed left screen, projecting right 2nd-floor window, partial balcony rail + left turnback
      expect(tpl2!.getObjectByName('upper_screen_left_wood')).toBeDefined();
      expect(tpl2!.getObjectByName('walls_upper_front_right_wall')).toBeDefined();
      expect(tpl2!.getObjectByName('balcony_rail_frame')).toBeDefined();
      expect(tpl2!.getObjectByName('balcony_rail_left_frame')).toBeDefined();
      const ea2 = tpl2!.getObjectByName('entrance_anchor')!;
      const fa2 = tpl2!.getObjectByName('foreman_anchor')!;
      expect(ea2.position.x).toBeCloseTo(2.55, 2);
      expect(ea2.position.y).toBeCloseTo(0.3, 2);
      expect(ea2.position.z).toBeCloseTo(5.64, 2);
      expect(fa2.position.x).toBeCloseTo(2.55, 2);
      expect(fa2.position.y).toBeCloseTo(0, 2);
      expect(fa2.position.z).toBeCloseTo(6.85, 2);
    });

    it('rotates house and transforms entrance_anchor and foreman_anchor accurately at 0°, 90°, 180°, and 270°', async () => {
      await loadPrototypeModelTemplate('single_storey_prototype');
      await loadPrototypeModelTemplate('two_storey_prototype');

      const angles = [
        { deg: 0, rad: 0, expectedFacing: 'south' },
        { deg: 90, rad: Math.PI / 2, expectedFacing: 'east' },
        { deg: 180, rad: Math.PI, expectedFacing: 'north' },
        { deg: 270, rad: (3 * Math.PI) / 2, expectedFacing: 'west' }
      ];

      for (const modelKey of ['single_storey_prototype', 'two_storey_prototype'] as const) {
        const spec = PROTOTYPE_MODEL_SPECS[modelKey];

        for (const { deg, rad, expectedFacing } of angles) {
          const plot: HousePlot = {
            id: `plot_${modelKey}_${deg}`,
            plotName: `P-${deg}`,
            houseType: spec.label,
            houseTypeId: modelKey === 'single_storey_prototype' ? 'ht_demo_compact_1f' : 'ht_demo_alpha_2f',
            floorCount: spec.floorCount,
            gridX: 4,
            gridZ: 4,
            worldX: 10,
            worldZ: -20,
            width: 7.2,
            depth: 6.8,
            rotation: rad,
            placementOffset: { x: 0.5, z: -0.25 },
            placementRotation: rad,
            currentStage: 'completed',
            stageProgress: { foundation: 100, structure: 100, masonry: 100, roofing: 100, finishing: 100 },
            overallProgress: 100,
            activeWorkerIds: [],
            defectCount: 0,
            defects: [],
            lastUpdateText: 'เสร็จสมบูรณ์',
            lastUpdateTime: '10:00',
            entrancePos: { x: 10, z: -16 },
            workSpots: []
          };

          const decision = resolvePrototypeModelForPlot(plot, {
            enabled: true,
            stageMode: 'completed_only',
            allowProvisionalFloorCountMatch: true
          });
          plot.prototypeMatch = decision;

          const computedAnchors = computePrototypeWorldAnchors({
            modelKey,
            plotWorldX: plot.worldX,
            plotWorldZ: plot.worldZ,
            placementOffset: plot.placementOffset,
            placementRotation: plot.placementRotation
          });

          expect(computedAnchors.facingDirection).toBe(expectedFacing);

          // Mount actual 3D house mesh and extract anchors directly from Three.js scene graph
          const houseMesh = createHouseMesh(plot, 'medium');
          const meshAnchors = extractPrototypeWorldAnchorsFromMesh(houseMesh, modelKey);
          expect(meshAnchors).not.toBeNull();

          expect(meshAnchors!.entranceWorld.x).toBeCloseTo(computedAnchors.entranceWorld.x, 3);
          expect(meshAnchors!.entranceWorld.z).toBeCloseTo(computedAnchors.entranceWorld.z, 3);
          expect(meshAnchors!.foremanWorld.x).toBeCloseTo(computedAnchors.foremanWorld.x, 3);
          expect(meshAnchors!.foremanWorld.z).toBeCloseTo(computedAnchors.foremanWorld.z, 3);

          // Verify person at foreman_anchor is outside the building slab, on the ground (y=0), and facing entrance
          const clearance = verifyForemanOutsideBuildingFootprint(plot, computedAnchors);
          expect(clearance.isOutsideSlab).toBe(true);
          expect(clearance.isOnGround).toBe(true);
        }
      }
    });

    it('keeps each plot instance anchor independent and never mixes anchors across multiple houses', async () => {
      await loadPrototypeModelTemplate('single_storey_prototype');
      await loadPrototypeModelTemplate('two_storey_prototype');

      const demoWorld = generateDemoLivingSiteWorld();
      const config: PrototypeExperimentConfig = {
        enabled: true,
        stageMode: 'completed_only',
        allowProvisionalFloorCountMatch: true
      };

      const appliedInitial = applyPrototypeExperimentToWorld({
        houses: demoWorld.houses,
        characters: demoWorld.characters,
        config
      });

      const houseA06Initial = appliedInitial.houses.find(h => h.id === 'demo_A06')!;
      const houseB05Initial = appliedInitial.houses.find(h => h.id === 'demo_B05')!;

      // No synthetic prototype person models should be spawned
      expect(appliedInitial.characters.filter(c => c.isPinnedToPrototypeAnchor).length).toBe(0);
      expect(houseA06Initial.prototypeWorldAnchors).toBeDefined();
      expect(houseB05Initial.prototypeWorldAnchors).toBeDefined();

      // Now rotate ONLY demo_A06 by 90 degrees (PI/2) and verify demo_B05's anchors do NOT move
      const rotatedHouses = demoWorld.houses.map(h =>
        h.id === 'demo_A06' ? { ...h, placementRotation: Math.PI / 2, rotation: Math.PI / 2 } : h
      );
      const appliedAfterRotate = applyPrototypeExperimentToWorld({
        houses: rotatedHouses,
        characters: demoWorld.characters,
        config
      });

      const houseA06Rotated = appliedAfterRotate.houses.find(h => h.id === 'demo_A06')!;
      const houseB05After = appliedAfterRotate.houses.find(h => h.id === 'demo_B05')!;

      // A06 anchor moved to rotated East-facing coordinate
      expect(houseA06Rotated.prototypeWorldAnchors!.foremanWorld.x).not.toBeCloseTo(
        houseA06Initial.prototypeWorldAnchors!.foremanWorld.x,
        2
      );
      expect(houseA06Rotated.prototypeWorldAnchors!.foremanWorld.z).not.toBeCloseTo(
        houseA06Initial.prototypeWorldAnchors!.foremanWorld.z,
        2
      );

      // B05 anchor is completely untouched
      expect(houseB05After.prototypeWorldAnchors!.foremanWorld.x).toBeCloseTo(
        houseB05Initial.prototypeWorldAnchors!.foremanWorld.x,
        4
      );
      expect(houseB05After.prototypeWorldAnchors!.foremanWorld.z).toBeCloseTo(
        houseB05Initial.prototypeWorldAnchors!.foremanWorld.z,
        4
      );
      expect(houseB05After.prototypeWorldAnchors!.entranceWorld.x).toBeCloseTo(
        houseB05Initial.prototypeWorldAnchors!.entranceWorld.x,
        4
      );
      expect(houseB05After.prototypeWorldAnchors!.entranceWorld.z).toBeCloseTo(
        houseB05Initial.prototypeWorldAnchors!.entranceWorld.z,
        4
      );
    });

    it('never stretches or shrinks model scale by plot size and truthfully reports when prototype exceeds plot parcel', async () => {
      await loadPrototypeModelTemplate('single_storey_prototype');

      // Plot with small parcel depth 6.0 (like demo_B05: 6.5 x 6.0) vs large parcel (12.0 x 12.0)
      const demoWorld = generateDemoLivingSiteWorld();
      const smallPlot = { ...demoWorld.houses.find(h => h.id === 'demo_B05')!, width: 6.5, depth: 6.0 };
      const largePlot = { ...smallPlot, id: 'demo_large', width: 12.0, depth: 12.0 };

      const config: PrototypeExperimentConfig = {
        enabled: true,
        stageMode: 'completed_only',
        allowProvisionalFloorCountMatch: true
      };

      const applied = applyPrototypeExperimentToWorld({
        houses: [smallPlot, largePlot],
        characters: [],
        config
      });

      const meshSmall = createHouseMesh(applied.houses[0]);
      const meshLarge = createHouseMesh(applied.houses[1]);

      const protoSmall = meshSmall.getObjectByName('prototype_model_instance')!;
      const protoLarge = meshLarge.getObjectByName('prototype_model_instance')!;

      // Uniform scale is strictly identical (0.5, 0.5, 0.5) regardless of plot parcel dimensions
      expect(protoSmall.scale.x).toBe(0.5);
      expect(protoSmall.scale.y).toBe(0.5);
      expect(protoSmall.scale.z).toBe(0.5);
      expect(protoLarge.scale.toArray()).toEqual(protoSmall.scale.toArray());

      // Fit report truthfully flags that single-storey slab depth (6.40) exceeds smallPlot depth (6.00)
      const fitSmall = evaluatePrototypePlotFit(smallPlot, 'single_storey_prototype');
      expect(fitSmall.fitsSlabInParcel).toBe(false);
      expect(fitSmall.fitStatusText).toContain('เกินขอบเขตแปลง');

      const fitLarge = evaluatePrototypePlotFit(largePlot, 'single_storey_prototype');
      expect(fitLarge.fitsSlabInParcel).toBe(true);
      expect(fitLarge.fitsEnvelopeInParcel).toBe(true);
    });
  });

  // ==========================================================================
  // C. Existing Workflows & Construction Stage Integrity
  // ==========================================================================
  describe('C. การทำงานเดิม และความถูกต้องของสถานะก่อสร้าง (Existing Workflows & Reversible Toggle)', () => {
    it('preserves construction stage meshes for in-progress plots in completed_only mode and reverts cleanly when experiment is toggled off', async () => {
      render(<LivingSiteSimulation initialPrototypeExperiment={{ enabled: false }} />);

      const toggleBtn = screen.getByTestId('toggle-prototype-experiment-btn');
      expect(toggleBtn).toHaveTextContent('ทดลองบ้านต้นแบบ 3D: ปิด');

      // Enable prototype experiment
      fireEvent.click(toggleBtn);
      expect(toggleBtn).toHaveTextContent('ทดลองบ้านต้นแบบ 3D: เปิด');

      await waitFor(() => {
        expect(screen.getByTestId('prototype-experiment-panel')).toBeInTheDocument();
      });

      // Search and select in-progress plot A-05 (16% foundation, 1-storey)
      const searchInput = screen.getByPlaceholderText('ค้นหาเลขแปลง, ชื่อช่าง หรือบทบาท...');
      fireEvent.change(searchInput, { target: { value: 'A-05' } });

      expect(screen.getByText(/แปลง A-05/)).toBeInTheDocument();
      const protoCard = screen.getByTestId('selected-house-prototype-card');
      // Shows that A-05 is matched to single-storey-prototype.glb but retains foundation stage mesh in completed_only mode
      expect(protoCard).toHaveTextContent('single-storey-prototype.glb');
      expect(protoCard).toHaveTextContent('คงโมเดลตามขั้นก่อสร้างจริง');

      // Select completed 1-storey plot B-05 (100% completed)
      fireEvent.change(searchInput, { target: { value: 'B-05' } });
      expect(screen.getByText(/แปลง B-05/)).toBeInTheDocument();
      expect(screen.getByTestId('selected-house-prototype-card')).toHaveTextContent('foreman_anchor (จุดยืนคน):');

      // Turn experiment OFF -> immediately reverts to standard procedural mode
      fireEvent.click(toggleBtn);
      expect(toggleBtn).toHaveTextContent('ทดลองบ้านต้นแบบ 3D: ปิด');
      expect(screen.queryByTestId('prototype-experiment-panel')).not.toBeInTheDocument();
      expect(screen.getByTestId('selected-house-prototype-card')).toHaveTextContent(
        'โหมดทดลองโมเดลบ้านต้นแบบปิดอยู่'
      );
    });
  });

  // ==========================================================================
  // D. Resilience, Caching, Stale-Load Guard & Disposal
  // ==========================================================================
  describe('D. ความทนทาน แคช และการคืนทรัพยากร (Resilience, Caching & Disposal)', () => {
    it('caches GLB templates per model type without re-fetching for multiple plots and isolates disposal per instance', async () => {
      const demoWorld = generateDemoLivingSiteWorld();
      const config: PrototypeExperimentConfig = {
        enabled: true,
        stageMode: 'prototype_preview',
        allowProvisionalFloorCountMatch: true
      };

      const applied = applyPrototypeExperimentToWorld({
        houses: demoWorld.houses,
        characters: demoWorld.characters,
        config
      });

      const preloadRes = await preloadPrototypeModelsForPlots(applied.houses, config);
      expect(preloadRes.loadedKeys).toContain('single_storey_prototype');
      expect(preloadRes.loadedKeys).toContain('two_storey_prototype');
      expect(preloadRes.failedKeys.length).toBe(0);

      // Even though 11 plots matched across 1-storey and 2-storey types, network fetch ran only ONCE per model kind (2 total)
      const stats = getPrototypeCacheStats();
      expect(stats.totalFetchCount).toBe(2);

      // Create multiple 3D house meshes and dispose one; verify cached template and other instances remain uncorrupted
      const house1 = applied.houses.find(h => h.id === 'demo_A06')!;
      const house2 = applied.houses.find(h => h.id === 'demo_B06')!;

      const mesh1 = createHouseMesh(house1);
      const mesh2 = createHouseMesh(house2);
      expect((mesh1 as any).userData.isPrototypeModelRendered).toBe(true);
      expect((mesh2 as any).userData.isPrototypeModelRendered).toBe(true);

      // Dispose mesh1
      disposeObject3DTree(mesh1);

      // Cloning another instance for house2 still works cleanly from the intact template cache
      const mesh3 = createHouseMesh(house2);
      expect((mesh3 as any).userData.isPrototypeModelRendered).toBe(true);
      expect(mesh3.getObjectByName('entrance_anchor')).toBeDefined();
      expect(mesh3.getObjectByName('foreman_anchor')).toBeDefined();
    });

    it('falls back cleanly to procedural house mesh when GLB loading fails without breaking the 3D map', async () => {
      setPrototypeArrayBufferFetcher(async (assetPath: string) => {
        throw new Error(`Simulated network failure for ${assetPath}`);
      });

      const demoWorld = generateDemoLivingSiteWorld();
      const config: PrototypeExperimentConfig = {
        enabled: true,
        stageMode: 'completed_only',
        allowProvisionalFloorCountMatch: true
      };

      const applied = applyPrototypeExperimentToWorld({
        houses: demoWorld.houses,
        characters: demoWorld.characters,
        config
      });

      const preloadRes = await preloadPrototypeModelsForPlots(applied.houses, config);
      expect(preloadRes.loadedKeys.length).toBe(0);
      expect(preloadRes.failedKeys.length).toBe(2);

      // When createHouseMesh runs after load failure, it falls back to the procedural house mesh without throwing
      const completedHouse = applied.houses.find(h => h.id === 'demo_A06')!;
      const fallbackMesh = createHouseMesh(completedHouse);
      expect(fallbackMesh).toBeDefined();
      expect((fallbackMesh as any).userData?.isPrototypeModelRendered).toBeFalsy();
      expect(fallbackMesh.getObjectByName('hip_tiled_roof')).toBeDefined();
    });

    it('clears previous project selection and ignores stale model state when switching projects', async () => {
      const projA = {
        selectedProject: { id: 'proj_A', name: 'โครงการ A' },
        plots: [{ id: 'PA_1', plot_name: 'A-01', house_type_id: 'ht_demo_compact_1f' }],
        houseTypes: [{ id: 'ht_demo_compact_1f', type_name: 'บ้านชั้นเดียว A', floor_count: 1 }]
      };
      const projB = {
        selectedProject: { id: 'proj_B', name: 'โครงการ B' },
        plots: [{ id: 'PB_1', plot_name: 'B-99', house_type_id: 'ht_demo_alpha_2f' }],
        houseTypes: [{ id: 'ht_demo_alpha_2f', type_name: 'บ้านสองชั้น B', floor_count: 2 }]
      };

      const { rerender } = render(
        <LivingSiteSimulation
          {...projA}
          initialPrototypeExperiment={{ enabled: true, stageMode: 'prototype_preview' }}
        />
      );

      // Select plot A-01 in Project A
      const searchInput = screen.getByPlaceholderText('ค้นหาเลขแปลง, ชื่อช่าง หรือบทบาท...');
      fireEvent.change(searchInput, { target: { value: 'A-01' } });
      expect(screen.getByText(/แปลง A-01/)).toBeInTheDocument();

      // Switch to Project B -> old selected house A-01 is cleared and Project B is displayed
      rerender(
        <LivingSiteSimulation
          {...projB}
          initialPrototypeExperiment={{ enabled: true, stageMode: 'prototype_preview' }}
        />
      );
      await waitFor(() => {
        expect(screen.getByText('โครงการ B')).toBeInTheDocument();
        expect(screen.queryByText(/แปลง A-01/)).not.toBeInTheDocument();
      });
    });
  });

  // ==========================================================================
  // E. Trade-Specific 3D Worker Models & Realistic Work Animations
  // ==========================================================================
  describe('E. โมเดลคนงาน 3D ตามหมวดงานและท่าทางทำงานจริง (Trade Workers)', () => {
    it('resolves all 6 construction work categories accurately from role and task description', () => {
      expect(resolveWorkActivityForTask('mason', 'งานก่ออิฐมวลเบาและฉาบปูน')).toBe('working_trowel');
      expect(resolveWorkActivityForTask('carpenter', 'งานเข้าแบบหล่อเสาชั้น 2')).toBe('working_hammer');
      expect(resolveWorkActivityForTask('steel', 'ผูกเหล็กเสริมคานคอดินและเชื่อมแปหลังคา')).toBe('working_steel');
      expect(resolveWorkActivityForTask('mep', 'เดินท่อร้อยสายไฟเมนและท่อประปา')).toBe('working_mep');
      expect(resolveWorkActivityForTask('mason', 'ทาสีรองพื้นและสีจริงภายนอก')).toBe('working_paint');
      expect(resolveWorkActivityForTask('qc', 'ตรวจเช็กลิสต์งานสีและประตูหน้าต่าง')).toBe('working_inspect');
      expect(resolveWorkActivityForTask('engineer', 'เทียบแบบ As-Built')).toBe('working_inspect');
    });

    it('filters active working/patrolling characters only and excludes resting avatars', () => {
      const demoWorld = generateDemoLivingSiteWorld();
      const activeWorkers = demoWorld.characters.filter(c => isCharacterActivelyWorking(c));

      // Resting worker is excluded; active patrolling foreman is included
      expect(activeWorkers.find(c => c.id === 'worker_rest_01')).toBeUndefined();
      expect(activeWorkers.find(c => c.id === 'worker_foreman')).toBeDefined();

      // Active trade workers on in-progress plots are included covering all 6 activities + walking patrol
      const activities = new Set(activeWorkers.map(c => c.simActivity));
      expect(activities.has('working_trowel')).toBe(true);
      expect(activities.has('working_hammer')).toBe(true);
      expect(activities.has('working_steel')).toBe(true);
      expect(activities.has('working_mep')).toBe(true);
      expect(activities.has('working_paint')).toBe(true);
      expect(activities.has('working_inspect')).toBe(true);
      expect(activities.has('walking')).toBe(true);

      // Completed plots (A-06, B-05, B-06) have zero assigned active workers
      expect(activeWorkers.some(c => ['demo_A06', 'demo_B05', 'demo_B06'].includes(c.currentPlotId || ''))).toBe(false);
    });

    it('runs lively perimeter work routines for trade workers and road patrol for supervisors without visiting completed plots', () => {
      const demoWorld = generateDemoLivingSiteWorld();
      const nav = new NavigationGrid(demoWorld.environment.width, demoWorld.environment.depth, 1.0);
      nav.bakeWorld(demoWorld.environment, demoWorld.houses);
      const sm = new SimulationStateMachine(nav, demoWorld.environment, demoWorld.houses);

      // 1. Trade worker (mason on A-03) starts working, then walks to another perimeter spot around A-03 and resumes working_trowel
      let mason = { ...demoWorld.characters.find(c => c.id === 'worker_03')! };
      const startX = mason.x;
      const startZ = mason.z;
      let sawWalking = false;
      let resumedWorkAtNewSpot = false;

      for (let i = 0; i < 400; i++) {
        mason = sm.updateCharacter(mason, 0.05);
        if (mason.simActivity === 'walking') {
          sawWalking = true;
        }
        if (
          sawWalking &&
          mason.simActivity === 'working_trowel' &&
          Math.hypot(mason.x - startX, mason.z - startZ) > 0.8
        ) {
          resumedWorkAtNewSpot = true;
          break;
        }
      }
      expect(sawWalking).toBe(true);
      expect(resumedWorkAtNewSpot).toBe(true);

      // 2. QC inspector patrols between active plots only (never visits completed A-06, B-05, B-06)
      let qc = { ...demoWorld.characters.find(c => c.id === 'worker_qc')! };
      const visitedTargets = new Set<string>();
      for (let i = 0; i < 500; i++) {
        qc = sm.updateCharacter(qc, 0.05);
        if (qc.targetPlotId) visitedTargets.add(qc.targetPlotId);
      }
      expect(visitedTargets.size).toBeGreaterThanOrEqual(2);
      expect(visitedTargets.has('demo_A06')).toBe(false);
      expect(visitedTargets.has('demo_B05')).toBe(false);
      expect(visitedTargets.has('demo_B06')).toBe(false);
    });

    it('hides stationary ground props while a worker is walking and shows them when working', () => {
      const demoWorld = generateDemoLivingSiteWorld();
      const painter = demoWorld.characters.find(c => c.id === 'worker_04')!;
      const mesh = createCharacterMesh(painter);
      const groundProp = mesh.getObjectByName('groundProp')!;
      expect(groundProp).toBeDefined();

      animateCharacter(mesh, { ...painter, simActivity: 'walking' }, 1.0);
      expect(groundProp.visible).toBe(false);

      animateCharacter(mesh, { ...painter, simActivity: 'working_paint' }, 1.0);
      expect(groundProp.visible).toBe(true);
    });

    it('builds articulated worker rigs with waist/head/elbow pivots and animates all 6 trade activities cleanly', () => {
      const demoWorld = generateDemoLivingSiteWorld();
      const activeWorkers = demoWorld.characters.filter(c => isCharacterActivelyWorking(c));

      for (const worker of activeWorkers) {
        const mesh = createCharacterMesh(worker);
        expect(mesh.getObjectByName('upperBody')).toBeDefined();
        expect(mesh.getObjectByName('headGroup')).toBeDefined();
        expect(mesh.getObjectByName('leftArm')).toBeDefined();
        expect(mesh.getObjectByName('rightArm')).toBeDefined();
        expect(mesh.getObjectByName('leftForearm')).toBeDefined();
        expect(mesh.getObjectByName('rightForearm')).toBeDefined();

        if (worker.simActivity === 'working_steel') {
          expect(mesh.getObjectByName('workSpark')).toBeDefined();
        }

        // Run multiple animation frames without throwing and confirm pivots animate
        animateCharacter(mesh, worker, 0.5);
        const upperBody = mesh.getObjectByName('upperBody')!;
        const rightArm = mesh.getObjectByName('rightArm')!;
        expect(Math.abs(rightArm.rotation.x) + Math.abs(upperBody.rotation.x)).toBeGreaterThan(0.1);
      }
    });

    it('blocks off-project unassigned land and routes strictly along connected project roads', () => {
      // Simulate an L-shaped real project layout (like the 80-plot site) where Plot 8 (top-left)
      // and Plot 51 (bottom-right) are connected via an L-shaped road around a large unassigned void.
      const mapGrid: any[] = [
        { type: 'config', cols: 12, rows: 10 },
        // Plot 8 at (2, 1) facing road row y=2
        { type: 'plot', plotId: 'P8', x: 2, y: 1 },
        // Plot 51 at (6, 7) facing road row y=6
        { type: 'plot', plotId: 'P51', x: 6, y: 7 },
        // L-shaped connected road: horizontal along y=2 from x=2..8, then vertical down x=8 from y=2..6, then left y=6 from x=8..6
        ...[2, 3, 4, 5, 6, 7, 8].map(x => ({ type: 'road', x, y: 2 })),
        ...[3, 4, 5, 6].map(y => ({ type: 'road', x: 8, y })),
        ...[6, 7].map(x => ({ type: 'road', x, y: 6 })),
        // Disconnected island Plot 99 at (1, 8) with NO connecting road
        { type: 'plot', plotId: 'P99', x: 1, y: 8 }
      ];

      const adapted = adaptBuildTrackProjectToLivingSite({
        projectName: 'โครงการทดสอบถนนจริง',
        selectedDate: '2026-11-25',
        plots: [
          { id: 'P8', plot_name: 'แปลง 8', house_type_id: 'ht_1' },
          { id: 'P51', plot_name: 'แปลง 51', house_type_id: 'ht_1' },
          { id: 'P99', plot_name: 'แปลง 99', house_type_id: 'ht_1' }
        ],
        houseTypes: [{ id: 'ht_1', type_name: 'บ้านชั้นเดียว', floor_count: 1 }],
        mapGrid,
        gridCols: 12,
        gridRows: 10
      });

      const nav = new NavigationGrid(adapted.environment.width, adapted.environment.depth, 1.0);
      nav.bakeWorld(adapted.environment, adapted.houses);

      // 1. Center of the unassigned void (gx=4, gy=4) MUST be non-walkable
      const voidCell = adapted.environment.unassignedCells!.find(c => c.gx === 4 && c.gy === 4)!;
      expect(voidCell).toBeDefined();
      expect(nav.isWorldWalkable(voidCell.worldX, voidCell.worldZ)).toBe(false);

      // 2. Path from Plot 8 road entrance to Plot 51 road entrance MUST exist and NEVER enter unassigned land
      const roadAtP8 = adapted.environment.roadCells!.find(r => r.gx === 2 && r.gy === 2)!;
      const roadAtP51 = adapted.environment.roadCells!.find(r => r.gx === 6 && r.gy === 6)!;
      const path = nav.findPath(
        { x: roadAtP8.worldX, z: roadAtP8.worldZ },
        { x: roadAtP51.worldX, z: roadAtP51.worldZ }
      );
      expect(path.length).toBeGreaterThanOrEqual(3); // Must turn along the L-shaped road (at least 3 waypoints)

      // Sample densely along every path segment to prove zero crossing into unassigned off-project land
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        const steps = Math.max(4, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) * 2));
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const sx = a.x + (b.x - a.x) * t;
          const sz = a.z + (b.z - a.z) * t;
          expect(nav.isWorldWalkable(sx, sz)).toBe(true);
        }
      }

      // 3. Path to disconnected island Plot 99 MUST return empty [] (never shortcut across off-project void)
      const plot99 = adapted.houses.find(h => h.id === 'P99')!;
      const disconnectedPath = nav.findPath(
        { x: roadAtP8.worldX, z: roadAtP8.worldZ },
        plot99.entrancePos
      );
      expect(disconnectedPath).toEqual([]);
    });

    it('allows toggling active trade worker models on and off in UI', () => {
      render(<LivingSiteSimulation />);
      const workerToggle = screen.getByTestId('toggle-active-workers-btn');
      expect(workerToggle).toHaveTextContent('คนงานตามหมวดงาน: เปิด');
      fireEvent.click(workerToggle);
      expect(workerToggle).toHaveTextContent('คนงานตามหมวดงาน: ปิด');
    });
  });

  describe('F. ฟองความคิดคนงานสไตล์ The Sims (Thought Bubbles)', () => {
    it('formats concise trade-specific thoughts and marks blocked workers as urgent', () => {
      const world = generateDemoLivingSiteWorld();
      const targetPlot = world.houses[0];

      const painterThought = formatWorkerThoughtBubble(
        {
          ...world.characters[0],
          role: 'mason',
          simActivity: 'working_paint',
          businessState: 'in_progress',
          currentPlotId: targetPlot.id,
          targetPlotId: targetPlot.id
        },
        world.houses
      );
      expect(painterThought.icon).toBe('🎨');
      expect(painterThought.text).toContain(targetPlot.plotName);
      expect(painterThought.isUrgent).toBe(false);

      const blockedThought = formatWorkerThoughtBubble(
        {
          ...world.characters[0],
          businessState: 'blocked',
          simActivity: 'blocked_warning',
          currentPlotId: targetPlot.id,
          targetPlotId: targetPlot.id
        },
        world.houses
      );
      expect(blockedThought.icon).toBe('⚠️');
      expect(blockedThought.tone).toBe('urgent');
      expect(blockedThought.isUrgent).toBe(true);
    });

    it('limits bubbles to max 2, rotates organically over time, respects far-zoom LOD, and returns empty when disabled', () => {
      const world = generateDemoLivingSiteWorld();
      const activeChars = world.characters.filter(isCharacterActivelyWorking);
      expect(activeChars.length).toBeGreaterThan(2);

      // Disabled -> always empty
      expect(
        selectVisibleThoughtBubbles({
          characters: activeChars,
          houses: world.houses,
          timeSec: 1.5,
          camZoom: 34,
          enabled: false
        })
      ).toEqual([]);

      // Normal zoom -> max 2 bubbles, rotates to different workers across cycles
      const atT1 = selectVisibleThoughtBubbles({
        characters: activeChars,
        houses: world.houses,
        timeSec: 1.5,
        camZoom: 34,
        enabled: true
      });
      expect(atT1.length).toBeGreaterThan(0);
      expect(atT1.length).toBeLessThanOrEqual(2);

      const atT2 = selectVisibleThoughtBubbles({
        characters: activeChars,
        houses: world.houses,
        timeSec: 5.7,
        camZoom: 34,
        enabled: true
      });
      expect(atT2.length).toBeGreaterThan(0);
      expect(atT2.length).toBeLessThanOrEqual(2);
      expect(atT2.map(b => b.charId)).not.toEqual(atT1.map(b => b.charId));

      // Far overview zoom -> suppresses routine bubbles, keeps only selected or urgent
      const farRoutineOnly = selectVisibleThoughtBubbles({
        characters: activeChars.map(c => ({ ...c, businessState: 'in_progress' as const, role: 'mason' as const, simActivity: 'working_trowel' as const })),
        houses: world.houses,
        timeSec: 1.5,
        camZoom: 60,
        enabled: true
      });
      expect(farRoutineOnly).toHaveLength(0);

      const farWithSelected = selectVisibleThoughtBubbles({
        characters: activeChars.map(c => ({ ...c, businessState: 'in_progress' as const, role: 'mason' as const, simActivity: 'working_trowel' as const })),
        houses: world.houses,
        timeSec: 1.5,
        camZoom: 60,
        enabled: true,
        selectedCharacterId: activeChars[0].id
      });
      expect(farWithSelected).toHaveLength(1);
      expect(farWithSelected[0].charId).toBe(activeChars[0].id);
      expect(farWithSelected[0].opacity).toBe(1);
    });

    it('exposes a toggle button for Sims-style worker thought bubbles in LivingSiteUI', () => {
      render(<LivingSiteSimulation />);
      const bubbleToggle = screen.getByTestId('toggle-thought-bubbles-btn');
      expect(bubbleToggle).toHaveTextContent('ความคิดคนงาน: เปิด');
      fireEvent.click(bubbleToggle);
      expect(bubbleToggle).toHaveTextContent('ความคิดคนงาน: ปิด');
    });
  });

  describe('G. พร็อพสถานะแปลง (ดิน/หญ้า/จอง/โอน/เช่า/เก็บงาน) และแยกชุด QC / วิศวกร / โฟร์แมน', () => {
    it('renders construction soil before landscaping and fresh grass + garden shrubs once grass is planted', () => {
      const world = generateDemoLivingSiteWorld();
      const soilHouse = world.houses.find(h => h.plotName === 'A-03')!;
      const grassHouse = world.houses.find(h => h.plotName === 'A-06')!;

      const soilMesh = createHouseMesh({ ...soilHouse, hasGrassLandscaped: false });
      expect(soilMesh.getObjectByName('plot_soil_mesh')).toBeTruthy();
      expect(soilMesh.getObjectByName('plot_lawn_mesh')).toBeFalsy();
      expect(soilMesh.getObjectByName('plot_garden_shrub')).toBeFalsy();

      const grassMesh = createHouseMesh({ ...grassHouse, hasGrassLandscaped: true });
      expect(grassMesh.getObjectByName('plot_lawn_mesh')).toBeTruthy();
      expect(grassMesh.getObjectByName('plot_soil_mesh')).toBeFalsy();
      expect(grassMesh.getObjectByName('plot_garden_shrub')).toBeTruthy();
    });

    it('attaches occupancy signs, parked resident/tenant cars, porch lights, and punch-list cones accurately', () => {
      const world = generateDemoLivingSiteWorld();
      const base = world.houses[0];

      const bookedMesh = createHouseMesh({ ...base, occupancyStatus: 'booked', defectCount: 0, hasPunchListPlan: false });
      expect(bookedMesh.getObjectByName('occupancy_sign_booked')).toBeTruthy();
      expect(bookedMesh.getObjectByName('parked_car_owner')).toBeFalsy();

      const transferredMesh = createHouseMesh({ ...base, currentStage: 'completed', hasGrassLandscaped: true, occupancyStatus: 'transferred', defectCount: 0, hasPunchListPlan: false });
      expect(transferredMesh.getObjectByName('parked_car_owner')).toBeTruthy();
      expect(transferredMesh.getObjectByName('porch_welcome_light')).toBeTruthy();
      expect(transferredMesh.getObjectByName('punch_list_cones')).toBeFalsy();

      const handoverWithServiceMesh = createHouseMesh({ ...base, currentStage: 'completed', hasGrassLandscaped: true, occupancyStatus: 'handover', defectCount: 1, hasPunchListPlan: true });
      expect(handoverWithServiceMesh.getObjectByName('parked_car_owner')).toBeTruthy();
      expect(handoverWithServiceMesh.getObjectByName('punch_list_cones')).toBeTruthy();

      const rentedMesh = createHouseMesh({ ...base, currentStage: 'completed', hasGrassLandscaped: true, occupancyStatus: 'rented', defectCount: 0, hasPunchListPlan: false });
      expect(rentedMesh.getObjectByName('parked_car_tenant')).toBeTruthy();
      expect(rentedMesh.getObjectByName('occupancy_sign_rented')).toBeTruthy();
    });

    it('derives grass landscaping, punch-list plan, and occupancyStatus from real Supabase project data', () => {
      const adapted = adaptBuildTrackProjectToLivingSite({
        projectName: 'โครงการทดสอบ',
        plots: [
          { id: 'P1', plot_name: '1', house_type_id: 'ht1', overall_progress: 65, sale_status: 'reserved', has_customer: true },
          { id: 'P2', plot_name: '2', house_type_id: 'ht1', overall_progress: 100, sale_status: 'transferred', has_customer: true },
          { id: 'P3', plot_name: '3', house_type_id: 'ht1', overall_progress: 100, sale_status: 'Rented', has_customer: true, current_tenant_name: 'คุณเช่า', lease_start_date: '2026-10-01' },
          // Real BuildTrack 2D map pattern: clicking "โอนแล้ว" sets is_completed: true while sale_status may stay null
          { id: 'P4', plot_name: '4', house_type_id: 'ht1', overall_progress: 100, is_completed: true, has_customer: true, sale_status: null },
          // Real useBuildTrackData pattern: booked leads get computedSaleStatus = 'sold' & internal construction handover_status = 'completed' -> must stay 'booked' (NO parked car!)
          { id: 'P5', plot_name: '5', house_type_id: 'ht1', overall_progress: 100, is_completed: false, handover_status: 'completed', has_customer: true, sale_status: 'sold' },
          // Grass & punch-list driven purely by allUpdatesRecord (when plotTaskAssignments is empty for this plot)
          { id: 'P6', plot_name: '6', house_type_id: 'ht1', overall_progress: 80, has_customer: true, sale_status: null }
        ],
        houseTypes: [{ id: 'ht1', type_name: 'Type A', floor_count: 2 }],
        taskTemplates: [
          { id: 't_grass', task_name: 'งานปูหญ้าและจัดสวน' },
          { id: 't_punch', task_name: 'แผนเก็บงานก่อนโอน' }
        ],
        plotTaskAssignments: [
          { plot_id: 'P1', task_template_id: 't_grass', current_progress: 100 },
          { plot_id: 'P1', task_template_id: 't_punch', current_progress: 50 }
        ],
        allUpdatesRecord: [
          { plot_id: 'P6', task_template_id: 't_grass', progress: 100, created_at: '2026-11-29T09:00:00Z' },
          { plot_id: 'P6', task_template_id: 't_punch', progress: 40, created_at: '2026-11-30T09:00:00Z' }
        ],
        defects: [],
        selectedDate: '2026-11-30'
      });

      const p1 = adapted.houses.find(h => h.id === 'P1')!;
      const p2 = adapted.houses.find(h => h.id === 'P2')!;
      const p3 = adapted.houses.find(h => h.id === 'P3')!;
      const p4 = adapted.houses.find(h => h.id === 'P4')!;
      const p5 = adapted.houses.find(h => h.id === 'P5')!;
      const p6 = adapted.houses.find(h => h.id === 'P6')!;

      expect(p1.hasGrassLandscaped).toBe(true);
      expect(p1.hasPunchListPlan).toBe(true);
      expect(p1.occupancyStatus).toBe('booked');

      // Strictly matches 2D MapVisualizer: plots without a 100% completed grass task must stay soil (not auto-green)
      expect(p2.hasGrassLandscaped).toBe(false);
      expect(p2.occupancyStatus).toBe('transferred');

      expect(p3.hasGrassLandscaped).toBe(false);
      expect(p3.occupancyStatus).toBe('rented');

      expect(p4.occupancyStatus).toBe('transferred');
      expect(p4.hasGrassLandscaped).toBe(false);

      // Booked lead with sale_status='sold' + internal handover_status='completed' must remain 'booked' (no car)
      expect(p5.occupancyStatus).toBe('booked');
      expect(createHouseMesh(p5).getObjectByName('parked_car_owner')).toBeFalsy();

      expect(p6.occupancyStatus).toBe('booked');
      expect(p6.hasGrassLandscaped).toBe(true);
      expect(p6.hasPunchListPlan).toBe(true);
    });

    it('visually distinguishes QC, Site Engineer, and Foreman with unique hardhats, vests, and role gear', () => {
      const world = generateDemoLivingSiteWorld();
      const baseChar = world.characters[0];

      const qcMesh = createCharacterMesh({ ...baseChar, id: 'c_qc', role: 'qc', simActivity: 'working_inspect' });
      const engMesh = createCharacterMesh({ ...baseChar, id: 'c_eng', role: 'engineer', simActivity: 'working_inspect' });
      const fmMesh = createCharacterMesh({ ...baseChar, id: 'c_fm', role: 'foreman', simActivity: 'working_inspect' });

      const qcStyle = qcMesh.userData.uniformStyle;
      const engStyle = engMesh.userData.uniformStyle;
      const fmStyle = fmMesh.userData.uniformStyle;

      // All 3 supervisory roles must have distinct helmet & vest colors
      expect(new Set([qcStyle.hardhatColor, engStyle.hardhatColor, fmStyle.hardhatColor]).size).toBe(3);
      expect(new Set([qcStyle.vestColor, engStyle.vestColor, fmStyle.vestColor]).size).toBe(3);

      // Distinct role-specific gear
      expect(engMesh.getObjectByName('engineer_blueprint_roll')).toBeTruthy();
      expect(fmMesh.getObjectByName('foreman_walkie_talkie')).toBeTruthy();
      expect(qcMesh.getObjectByName('engineer_blueprint_roll')).toBeFalsy();
      expect(qcMesh.getObjectByName('foreman_walkie_talkie')).toBeFalsy();
    });
  });

  describe('H. ระบบกันคนยืนทับกันหน้าบ้าน (Slot Spreading & Personal-Space Separation)', () => {
    it('spaces multiple actors reporting on the same plot into distinct side-by-side standing slots', () => {
      const adapted = adaptBuildTrackProjectToLivingSite({
        projectName: 'โครงการทดสอบ',
        plots: [
          { id: '16', plot_name: '16', house_type_id: 'ht1', overall_progress: 100, has_customer: true }
        ],
        houseTypes: [{ id: 'ht1', type_name: 'Type A', floor_count: 1 }],
        taskTemplates: [{ id: 't1', task_name: 'งานตรวจรับมอบ' }],
        allUpdatesRecord: [
          { id: 'u1', plot_id: '16', task_template_id: 't1', user_name: 'BANK', role: 'Site Engineer', action: 'Site Engineer อนุมัติ', progress: 100, created_at: '2026-11-30T09:00:00Z' },
          { id: 'u2', plot_id: '16', task_template_id: 't1', user_name: 'Nok', role: 'QC', action: 'QC ตรวจผ่าน', progress: 100, created_at: '2026-11-30T09:10:00Z' },
          { id: 'u3', plot_id: '16', task_template_id: 't1', user_name: 'Somchai', role: 'Foreman', action: 'ส่งงาน 100%', progress: 100, created_at: '2026-11-30T09:20:00Z' }
        ],
        defects: [],
        selectedDate: '2026-11-30'
      });

      const charsOn16 = adapted.characters.filter(c => c.currentPlotId === '16');
      expect(charsOn16.length).toBe(3);

      // Every pair of co-located characters must stand cleanly separated (never stacked at identical x,z)
      for (let i = 0; i < charsOn16.length; i++) {
        for (let j = i + 1; j < charsOn16.length; j++) {
          const dist = Math.hypot(charsOn16[i].x - charsOn16[j].x, charsOn16[i].z - charsOn16[j].z);
          expect(dist).toBeGreaterThanOrEqual(0.85);
        }
      }

      // Standing slot helper produces distinct coordinates per slot index
      const h16 = adapted.houses[0];
      const s0 = computePlotStandingSlot(h16, 0);
      const s1 = computePlotStandingSlot(h16, 1);
      const s2 = computePlotStandingSlot(h16, 2);
      expect(Math.hypot(s1.x - s0.x, s1.z - s0.z)).toBeGreaterThanOrEqual(0.85);
      expect(Math.hypot(s2.x - s0.x, s2.z - s0.z)).toBeGreaterThanOrEqual(0.85);
      expect(Math.hypot(s1.x - s2.x, s1.z - s2.z)).toBeGreaterThanOrEqual(1.7);
    });

    it('smoothly separates overlapping characters via resolveCharacterSeparation without NaN or stacking', () => {
      const world = generateDemoLivingSiteWorld();
      const base = world.characters[0];
      const overlapping = [
        { ...base, id: 'overlap_a', x: 5.0, z: 5.0, simActivity: 'working_inspect' as const },
        { ...base, id: 'overlap_b', x: 5.0, z: 5.0, simActivity: 'working_inspect' as const },
        { ...base, id: 'overlap_c', x: 5.05, z: 5.02, simActivity: 'working_trowel' as const }
      ];

      for (let step = 0; step < 12; step++) {
        resolveCharacterSeparation(overlapping, 0.05, 0.88, null);
      }

      for (let i = 0; i < overlapping.length; i++) {
        expect(Number.isFinite(overlapping[i].x)).toBe(true);
        expect(Number.isFinite(overlapping[i].z)).toBe(true);
        for (let j = i + 1; j < overlapping.length; j++) {
          const dist = Math.hypot(overlapping[i].x - overlapping[j].x, overlapping[i].z - overlapping[j].z);
          expect(dist).toBeGreaterThanOrEqual(0.85);
        }
      }
    });
  });

  describe('I. ความมีชีวิตชีวาสไตล์ The Sims (Social Huddle, Micro Work FX & Wind Sway)', () => {
    it('triggers a brief Sims social huddle facing each other with chat thought, then ends cleanly into cooldown', () => {
      const world = generateDemoLivingSiteWorld();
      const nav = new NavigationGrid(world.environment.width, world.environment.depth, 1.0);
      nav.bakeWorld(world.environment, world.houses);
      const sm = new SimulationStateMachine(nav, world.environment, world.houses);

      const base = world.characters[0];
      const qc = {
        ...base,
        id: 'huddle_qc',
        role: 'qc' as const,
        currentPlotId: 'demo_A01',
        x: 0,
        z: 0,
        rotationY: 0,
        simActivity: 'working_inspect' as const,
        businessState: 'in_progress' as const
      };
      const foreman = {
        ...base,
        id: 'huddle_fm',
        role: 'foreman' as const,
        currentPlotId: 'demo_A01',
        x: 1.2,
        z: 0,
        rotationY: 0,
        simActivity: 'working_inspect' as const,
        businessState: 'in_progress' as const
      };

      const pair = [qc, foreman];
      sm.updateSocialInteractions(pair, 0.05);

      expect(qc.isSocialHuddle).toBe(true);
      expect(foreman.isSocialHuddle).toBe(true);
      expect(qc.huddlePartnerId).toBe('huddle_fm');
      expect(foreman.huddlePartnerId).toBe('huddle_qc');
      expect(qc.huddleThoughtText).toBeTruthy();

      // Both characters turn toward each other (+X vs -X)
      expect(qc.rotationY).toBeCloseTo(Math.PI / 2, 1);
      expect(foreman.rotationY).toBeCloseTo(-Math.PI / 2, 1);

      // Thought bubble formats the active huddle chat line with 💬 icon
      const thought = formatWorkerThoughtBubble(qc, world.houses);
      expect(thought.icon).toBe('💬');
      expect(thought.text).toBe(qc.huddleThoughtText);

      // Advance past 3.4s huddle duration -> huddle finishes cleanly & enters cooldown
      for (let i = 0; i < 20; i++) {
        sm.updateSocialInteractions(pair, 0.2);
      }
      expect(qc.isSocialHuddle).toBe(false);
      expect(foreman.isSocialHuddle).toBe(false);
    });

    it('mounts lightweight shadowless Micro Work FX, respects LOD enableFx toggle, and plays chat pose during huddle', () => {
      const world = generateDemoLivingSiteWorld();
      const base = world.characters[0];

      const mason = { ...base, id: 'fx_mason', role: 'mason' as const, simActivity: 'working_trowel' as const };
      const masonMesh = createCharacterMesh(mason);
      const fxGroup = masonMesh.getObjectByName('work_fx_group') as THREE.Group;
      expect(fxGroup).toBeTruthy();
      expect(fxGroup.children.length).toBeGreaterThan(0);
      fxGroup.children.forEach(c => expect(c.castShadow).toBe(false));

      // Enabled FX turns visible during active trade work
      animateCharacter(masonMesh, mason, 1.5, { enableFx: true });
      expect(fxGroup.visible).toBe(true);

      // Disabled FX (low quality / far zoom LOD) hides FX cleanly
      animateCharacter(masonMesh, mason, 1.5, { enableFx: false });
      expect(fxGroup.visible).toBe(false);

      // Social huddle hides work tool FX and plays nodding/gesturing pose
      animateCharacter(masonMesh, { ...mason, isSocialHuddle: true }, 1.2, { enableFx: true });
      expect(fxGroup.visible).toBe(false);

      // Project trees expose env_tree name for zero-traversal cached wind sway
      const tree = createLowPolyTree(4, 5, 1.1);
      expect(tree.name).toBe('env_tree');
    });
  });

  describe('J. แก้อาการคนเดินแล้ววาร์ป + แสงตามเวลา + รถกระบะไซต์งาน + เพชร Plumbob', () => {
    it('preserves live walking coordinates across React re-renders and resets only when sourceEventId changes', () => {
      const world = generateDemoLivingSiteWorld();
      const base = world.characters[0];

      const initialWorldChar = {
        ...base,
        id: 'walker_1',
        sourceEventId: 'evt_100',
        x: 0,
        z: 0,
        simActivity: 'working_inspect' as const,
        path: [],
        pathIndex: 0
      };
      const midWalkLiveChar = {
        ...initialWorldChar,
        x: 4.6,
        z: -2.2,
        simActivity: 'walking' as const,
        path: [{ x: 6, z: -2.2 }, { x: 8, z: -2.2 }],
        pathIndex: 0
      };

      // Re-render with identical world character (e.g. from thought bubble state update) must NOT warp back to (0,0)
      const mergedSameEvent = mergeLiveCharactersWithWorld([midWalkLiveChar], [initialWorldChar]);
      expect(mergedSameEvent[0].x).toBe(4.6);
      expect(mergedSameEvent[0].z).toBe(-2.2);
      expect(mergedSameEvent[0].simActivity).toBe('walking');
      expect(mergedSameEvent[0].path.length).toBe(2);

      // Replay time change (new sourceEventId) cleanly adopts new world coordinates
      const nextReplayChar = {
        ...initialWorldChar,
        sourceEventId: 'evt_200',
        x: -10,
        z: 8
      };
      const mergedNewEvent = mergeLiveCharactersWithWorld([midWalkLiveChar], [nextReplayChar]);
      expect(mergedNewEvent[0].x).toBe(-10);
      expect(mergedNewEvent[0].z).toBe(8);
    });

    it('computes distinct morning, midday, and golden evening daylight moods with evening porch glow', () => {
      const morning = computeDaylightMood('07:30');
      const midday = computeDaylightMood('12:00');
      const evening = computeDaylightMood('17:30');

      expect(morning.period).toBe('morning');
      expect(midday.period).toBe('midday');
      expect(midday.eveningGlowFactor).toBe(0);
      expect(evening.period).toBe('evening');
      expect(evening.eveningGlowFactor).toBeGreaterThan(0.7);
      expect(evening.sunHex).not.toBe(midday.sunHex);
    });

    it('drives site pickup truck strictly along project roads and yields politely for nearby workers', () => {
      const world = generateDemoLivingSiteWorld();
      const nav = new NavigationGrid(world.environment.width, world.environment.depth, 1.0);
      nav.bakeWorld(world.environment, world.houses);

      const vc = new SiteVehicleController(nav, world.environment, world.houses, 1);
      const vehicles = vc.getVehicles();
      expect(vehicles.length).toBe(1);

      const startX = vehicles[0].x;
      const startZ = vehicles[0].z;
      for (let i = 0; i < 10; i++) {
        vc.update(0.1, []);
      }
      const movedDist = Math.hypot(vehicles[0].x - startX, vehicles[0].z - startZ);
      expect(movedDist).toBeGreaterThan(0.5);

      // Sidewalk worker standing 1.3 units to the side of the road must NOT block the truck
      const targetPt = vehicles[0].path[vehicles[0].pathIndex];
      if (targetPt) {
        const dx = targetPt.x - vehicles[0].x;
        const dz = targetPt.z - vehicles[0].z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const ux = dx / len;
        const uz = dz / len;

        const sidewalkWorker = {
          ...world.characters[0],
          id: 'sidewalk_worker',
          x: vehicles[0].x + ux * 1.1 - uz * 1.3,
          z: vehicles[0].z + uz * 1.1 + ux * 1.3
        };
        vc.update(0.1, [sidewalkWorker]);
        expect(vehicles[0].isYielding).toBe(false);

        // Stationary worker directly in front of bumper causes a polite yield, then truck bypasses after 2.0s (never deadlocks)
        const blockingWorker = {
          ...world.characters[0],
          id: 'road_crosser',
          x: vehicles[0].x + ux * 1.1,
          z: vehicles[0].z + uz * 1.1
        };
        vc.update(0.1, [blockingWorker]);
        expect(vehicles[0].isYielding).toBe(true);

        const posBeforeBypassX = vehicles[0].x;
        const posBeforeBypassZ = vehicles[0].z;
        for (let step = 0; step < 15; step++) {
          vc.update(0.2, [blockingWorker]);
        }
        expect(vehicles[0].isYielding).toBe(false);
        expect(Math.hypot(vehicles[0].x - posBeforeBypassX, vehicles[0].z - posBeforeBypassZ)).toBeGreaterThan(0.2);
      }

      const truckMesh = createSitePickupTruckMesh(0);
      expect(truckMesh.name).toBe('site_pickup_truck');
      expect(truckMesh.getObjectByName('truck_beacon')).toBeTruthy();
    });

    it('creates Sims Plumbob meshes and mounts urgent red plumbob only on blocked workers', () => {
      const selectedPlumbob = createSimsPlumbobMesh('selected');
      const urgentPlumbob = createSimsPlumbobMesh('urgent');
      expect(selectedPlumbob.name).toBe('sims_plumbob');
      expect(urgentPlumbob.name).toBe('sims_plumbob');

      const world = generateDemoLivingSiteWorld();
      const base = world.characters[0];
      const normalMesh = createCharacterMesh({ ...base, id: 'norm_w', businessState: 'in_progress', simActivity: 'working_trowel' });
      const blockedMesh = createCharacterMesh({ ...base, id: 'blk_w', businessState: 'blocked', simActivity: 'blocked_warning' });

      expect(normalMesh.getObjectByName('urgent_plumbob')).toBeFalsy();
      expect(blockedMesh.getObjectByName('urgent_plumbob')).toBeTruthy();
    });
  });

  describe('K. ถนน 4 ทิศไม่กินแปลงบ้าน + เสาไฟถนน + ชีวิตลูกบ้านในบ้านโอนแล้ว', () => {
    it('routes pickup truck strictly along orthogonal 4-way road centerlines (zero diagonal plot clipping) and varies destinations', () => {
      const cellSize = 4.0;
      const roadCells = [
        // Main horizontal avenue (gy = 5, gx = 0..10)
        ...Array.from({ length: 11 }, (_, gx) => ({ gx, gy: 5, worldX: gx * cellSize - 20, worldZ: 0 })),
        // Vertical side street 1 (gx = 2, gy = 1..9)
        ...Array.from({ length: 9 }, (_, idx) => {
          const gy = idx + 1;
          return { gx: 2, gy, worldX: 2 * cellSize - 20, worldZ: (gy - 5) * cellSize };
        }).filter(c => c.gy !== 5),
        // Vertical side street 2 (gx = 8, gy = 1..9)
        ...Array.from({ length: 9 }, (_, idx) => {
          const gy = idx + 1;
          return { gx: 8, gy, worldX: 8 * cellSize - 20, worldZ: (gy - 5) * cellSize };
        }).filter(c => c.gy !== 5)
      ];

      const world = generateDemoLivingSiteWorld();
      const realEnv = {
        ...world.environment,
        width: 60,
        depth: 60,
        gridCols: 15,
        gridRows: 15,
        cellSize,
        roadCells,
        roads: []
      };
      const nav = new NavigationGrid(realEnv.width, realEnv.depth, 1.0);
      nav.bakeWorld(realEnv, []);

      const vc = new SiteVehicleController(nav, realEnv, [], 1);
      const truck = vc.getVehicles()[0];
      expect(truck).toBeTruthy();
      expect(truck.path.length).toBeGreaterThan(0);

      // Every segment along the truck's path must be strictly orthogonal (zero diagonal cutting across plot corners!)
      let prevX = truck.x;
      let prevZ = truck.z;
      for (const wp of truck.path) {
        const dx = Math.abs(wp.x - prevX);
        const dz = Math.abs(wp.z - prevZ);
        expect(Math.min(dx, dz)).toBeLessThan(0.01);
        prevX = wp.x;
        prevZ = wp.z;
      }

      // Advance across multiple trips and confirm the truck visits varied destinations across streets
      const visitedKeys = new Set<string>();
      if (truck.currentNodeKey) visitedKeys.add(truck.currentNodeKey);
      for (let i = 0; i < 320; i++) {
        vc.update(0.2, []);
        if (truck.currentNodeKey) visitedKeys.add(truck.currentNodeKey);
      }
      expect(visitedKeys.size).toBeGreaterThanOrEqual(3);

      // Project streetlamps place neatly spaced poles with evening halos along road curbs
      const lamps = createProjectStreetlampsMesh(realEnv);
      expect(lamps.children.length).toBeGreaterThanOrEqual(3);
      expect(lamps.getObjectByName('streetlamp_bulb')).toBeTruthy();
      expect(lamps.getObjectByName('streetlamp_halo')).toBeTruthy();
    });

    it('mounts residential mailbox, casual civilian resident, and pet dog only on occupied (transferred/rented) homes', () => {
      const world = generateDemoLivingSiteWorld();
      const base = world.houses[0];

      // Booked (not yet occupied) must NOT show residential mailbox, resident, or dog
      const bookedMesh = createHouseMesh({ ...base, id: 'res_booked', occupancyStatus: 'booked', defectCount: 0, hasPunchListPlan: false });
      expect(bookedMesh.getObjectByName('resident_mailbox')).toBeFalsy();
      expect(bookedMesh.getObjectByName('resident_avatar')).toBeFalsy();
      expect(bookedMesh.getObjectByName('resident_dog')).toBeFalsy();

      // Across several transferred homes, mailboxes appear on every home and casual residents + dogs appear deterministically
      let mailboxCount = 0;
      let residentCount = 0;
      let dogCount = 0;
      for (let i = 0; i < 6; i++) {
        const mesh = createHouseMesh({
          ...base,
          id: `occ_home_${i}`,
          currentStage: 'completed',
          occupancyStatus: 'transferred',
          defectCount: 0,
          hasPunchListPlan: false
        });
        if (mesh.getObjectByName('resident_mailbox')) mailboxCount++;
        if (mesh.getObjectByName('resident_avatar')) residentCount++;
        if (mesh.getObjectByName('resident_dog')) dogCount++;
      }
      expect(mailboxCount).toBe(6);
      expect(residentCount).toBeGreaterThan(0);
      expect(dogCount).toBeGreaterThan(0);
    });
  });

  describe('L. ท้องฟ้ามีชีวิตและฝนตามพยากรณ์อากาศของระบบ (Living Sky & Top-Bar Weather Sync)', () => {
    it('maps BuildTrack top-bar weatherInfo accurately into sunny, cloudy, rain, and storm 3D conditions', () => {
      const clear = resolveSiteWeatherCondition({ currentDetails: { icon: '☀️', text: 'ฟ้าใส แดดแรง' } });
      expect(clear.kind).toBe('clear');
      expect(clear.isRaining).toBe(false);
      expect(clear.showBirds).toBe(true);

      const rain = resolveSiteWeatherCondition({ currentDetails: { icon: '🌧️', text: 'ฝนตก' } });
      expect(rain.kind).toBe('rain');
      expect(rain.isRaining).toBe(true);
      expect(rain.rainIntensity).toBeGreaterThan(0.5);
      expect(rain.showBirds).toBe(false);

      const storm = resolveSiteWeatherCondition({ currentDetails: { icon: '⛈️', text: 'ฝนตกหนัก' } });
      expect(storm.kind).toBe('storm');
      expect(storm.isRaining).toBe(true);
      expect(storm.rainIntensity).toBe(1);
      expect(storm.showBirds).toBe(false);
      expect(storm.cloudColorHex).not.toBe(clear.cloudColorHex);
    });

    it('builds lightweight shadowless clouds strictly inside active village bounds, articulated birds, and 1-draw-call rain', () => {
      // Simulate asymmetric village (houses clustered in bottom-left quadrant of a huge outer grid)
      const villageBounds = computeVillageSkyBounds(
        { width: 140, depth: 140, roadCells: [{ gx: 2, gy: 2, worldX: -28, worldZ: 18 }] },
        [
          { worldX: -36, worldZ: 12, width: 6, depth: 6 },
          { worldX: -12, worldZ: 30, width: 6, depth: 6 }
        ]
      );
      expect(villageBounds.maxX).toBeLessThan(0); // Never expands into empty +X outer terrain!

      const clouds = createLivingCloudsMesh(villageBounds, 5);
      expect(clouds.name).toBe('living_clouds_group');
      expect(clouds.children.length).toBe(5);
      const cloudMat = clouds.userData.cloudMat as THREE.MeshBasicMaterial;
      expect(cloudMat).toBeInstanceOf(THREE.MeshBasicMaterial);
      expect(cloudMat.depthWrite).toBe(false);
      expect(cloudMat.opacity).toBeLessThan(0.6);
      clouds.children.forEach(c => {
        expect(c.position.x).toBeGreaterThanOrEqual(villageBounds.minX);
        expect(c.position.x).toBeLessThanOrEqual(villageBounds.maxX);
        expect(c.position.z).toBeGreaterThanOrEqual(villageBounds.minZ);
        expect(c.position.z).toBeLessThanOrEqual(villageBounds.maxZ);
        expect(c.position.y).toBeLessThan(12);
      });

      const birds = createSoaringBirdsMesh(3, villageBounds);
      expect(birds.name).toBe('soaring_birds_group');
      expect(birds.children.length).toBe(3);
      expect(birds.children[0].getObjectByName('left_wing')).toBeTruthy();
      expect(birds.children[0].getObjectByName('right_wing')).toBeTruthy();

      const rain = createRainParticlesMesh(villageBounds, 200);
      expect(rain).toBeInstanceOf(THREE.LineSegments);
      expect(rain.name).toBe('living_rain_lines');
      expect(rain.visible).toBe(false);
      expect(rain.userData.speeds).toBeInstanceOf(Float32Array);
      expect(rain.userData.lengths).toBeInstanceOf(Float32Array);
      expect((rain.userData.rainMat as THREE.LineBasicMaterial).depthWrite).toBe(false);
      const posAttr = rain.geometry.getAttribute('position');
      expect(posAttr.count).toBe(400); // 200 line streaks * 2 vertices each
    });

    it('steers walking characters apart cleanly with right-hand passing avoidance and 1.15 separation', () => {
      const world = generateDemoLivingSiteWorld();
      const base = world.characters[0];
      const walkers = [
        { ...base, id: 'walk_a', x: 0, z: 0, rotationY: 0, simActivity: 'walking' as const },
        { ...base, id: 'walk_b', x: 0.1, z: 0.4, rotationY: Math.PI, simActivity: 'walking' as const }
      ];
      for (let i = 0; i < 10; i++) {
        resolveCharacterSeparation(walkers, 0.05, 1.15, null);
      }
      const dist = Math.hypot(walkers[0].x - walkers[1].x, walkers[0].z - walkers[1].z);
      expect(dist).toBeGreaterThanOrEqual(1.1);
    });
  });

  describe('M. บ้านตัวอย่าง (J-Flag) + โหมดพรีเซนต์ + สวนส่วนกลาง + หลังบ้าน (แอร์/แทงก์น้ำ)', () => {
    it('detects sample_house from Supabase highlight_note and renders twin J-Flags + welcome carpet', () => {
      const adapted = adaptBuildTrackProjectToLivingSite({
        projectName: 'ไอลิน6',
        plots: [
          { id: '1', plot_name: '1', house_type_id: 'ht1', overall_progress: 100, sale_status: 'ready_for_sale', highlight_note: 'sample_house' },
          { id: '2', plot_name: '2', house_type_id: 'ht1', overall_progress: 40, sale_status: 'active', highlight_note: null }
        ],
        houseTypes: [{ id: 'ht1', type_name: 'Type A', floor_count: 1 }],
        taskTemplates: [],
        defects: [],
        selectedDate: '2026-12-01'
      });

      const samplePlot = adapted.houses.find(h => h.id === '1')!;
      const normalPlot = adapted.houses.find(h => h.id === '2')!;
      expect(samplePlot.isSampleHouse).toBe(true);
      expect(normalPlot.isSampleHouse).toBe(false);

      const sampleMesh = createHouseMesh(samplePlot);
      expect(sampleMesh.getObjectByName('sample_house_flags')).toBeTruthy();
      expect(sampleMesh.getObjectByName('jflag_banner')).toBeTruthy();
      expect(sampleMesh.getObjectByName('sample_house_carpet')).toBeTruthy();
      expect(sampleMesh.getObjectByName('backyard_utilities')).toBeTruthy();
      expect(sampleMesh.getObjectByName('ac_fan_blade')).toBeTruthy();
      expect(sampleMesh.getObjectByName('backyard_water_tank')).toBeTruthy();

      const unfinishedMesh = createHouseMesh({ ...normalPlot, currentStage: 'structure' });
      expect(unfinishedMesh.getObjectByName('sample_house_flags')).toBeFalsy();
      expect(unfinishedMesh.getObjectByName('backyard_utilities')).toBeFalsy();
    });

    it('enriches common park cells with trees, wooden benches, shrubs, and evening bollard lamps', () => {
      const parkCells = [
        { gx: 0, gy: 0, worldX: 0, worldZ: 0 },
        { gx: 1, gy: 0, worldX: 4, worldZ: 0 },
        { gx: 2, gy: 0, worldX: 8, worldZ: 0 },
        { gx: 3, gy: 0, worldX: 12, worldZ: 0 }
      ];
      const park = createParkNetworkMesh(parkCells, 4);
      expect(park.getObjectByName('env_tree')).toBeTruthy();
      expect(park.getObjectByName('park_bench')).toBeTruthy();
      expect(park.getObjectByName('park_bollard_lamp')).toBeTruthy();
      expect(park.getObjectByName('streetlamp_halo')).toBeTruthy();
    });

    it('exposes Cinematic Auto-Orbit, Daylight/Evening/Night switcher, and Weather Preview switcher in LivingSiteUI', () => {
      render(<LivingSiteSimulation selectedProject={{ id: 'demo_pres', name: 'โครงการพรีเซนต์' }} />);

      const orbitBtn = screen.getByRole('button', { name: /หมุนชม/i });
      expect(orbitBtn).toBeTruthy();
      fireEvent.click(orbitBtn);
      expect(screen.getByRole('button', { name: /กำลังหมุนชม/i })).toBeTruthy();

      const lightBtn = screen.getByRole('button', { name: /แสงอัตโนมัติ/i });
      expect(lightBtn).toBeTruthy();
      fireEvent.click(lightBtn);
      expect(screen.getByRole('button', { name: /เย็นเปิดไฟ/i })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /เย็นเปิดไฟ/i }));
      expect(screen.getByRole('button', { name: /กลางคืน/i })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /กลางคืน/i }));
      expect(screen.getByRole('button', { name: /กลางวัน/i })).toBeTruthy();

      const weatherBtn = screen.getByRole('button', { name: /อากาศจริง/i });
      expect(weatherBtn).toBeTruthy();
      fireEvent.click(weatherBtn);
      expect(screen.getByRole('button', { name: /ฝนตก/i })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /ฝนตก/i }));
      expect(screen.getByRole('button', { name: /พายุฝน/i })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /พายุฝน/i }));
      expect(screen.getByRole('button', { name: /ฟ้าใส/i })).toBeTruthy();

      const gateBtn = screen.getByRole('button', { name: /ป้อมยาม/i });
      expect(gateBtn).toBeTruthy();
      fireEvent.click(gateBtn);
      expect(screen.getByText(/คลิกบนถนนปากทางเพื่อวางป้อม รปภ\./i)).toBeTruthy();
    });

    it('supports Cozy Night Mode with lit windows on occupied homes and explicit guardhouse placement', () => {
      const night = computeDaylightMood('20:30');
      expect(night.period).toBe('night');
      expect(night.nightGlowFactor).toBe(1);
      expect(night.eveningGlowFactor).toBe(1);

      const world = generateDemoLivingSiteWorld();
      const base = world.houses[0];

      const occupiedMesh = createHouseMesh({ ...base, id: 'night_occ', currentStage: 'completed', occupancyStatus: 'transferred' });
      expect(occupiedMesh.getObjectByName('night_window_glow')).toBeTruthy();

      const buildingMesh = createHouseMesh({ ...base, id: 'night_bld', currentStage: 'masonry', occupancyStatus: 'booked', isSampleHouse: false });
      expect(buildingMesh.getObjectByName('night_window_glow')).toBeFalsy();

      // Demo mode renders default entrance gatehouse
      const demoGate = createEntranceGatehouseMesh(world.environment);
      expect(demoGate).toBeTruthy();
      expect(demoGate!.name).toBe('entrance_gatehouse');
      expect(demoGate!.getObjectByName('guardhouse_booth')).toBeTruthy();
      expect(demoGate!.getObjectByName('entrance_arch')).toBeTruthy();
      expect(demoGate!.getObjectByName('gate_barrier_arm')).toBeTruthy();

      // Real project mode NEVER auto-guesses a wrong dead-end alley without explicit placement
      const realEnv = {
        ...world.environment,
        demoDecorationsEnabled: false,
        roadCells: [{ gx: 0, gy: 18, worldX: -20, worldZ: 12 }]
      };
      expect(createEntranceGatehouseMesh(realEnv, null)).toBeNull();

      // Explicit user placement mounts cleanly at the chosen entrance road coordinates
      const placedGate = createEntranceGatehouseMesh(realEnv, { x: -20, z: 12, rotationY: Math.PI / 2 }, 'ไอลิน 6');
      expect(placedGate).toBeTruthy();
      expect(placedGate!.position.x).toBe(-20);
      expect(placedGate!.position.z).toBe(12);
      expect(placedGate!.rotation.y).toBeCloseTo(Math.PI / 2, 3);
      expect(placedGate!.getObjectByName('entrance_project_sign')?.userData?.projectName).toBe('ไอลิน 6');
      expect(placedGate!.getObjectByName('security_guard_avatar')).toBeTruthy();
      expect(placedGate!.getObjectByName('guard_right_arm')).toBeTruthy();
      expect(placedGate!.getObjectByName('guard_head')).toBeTruthy();
    });
  });

  describe('N. ป้ายซุ้มโครงการ/รปภ. + พร็อพก่อสร้าง + ไฟหน้ารถ/หมาวิ่ง/รถลูกบ้าน + เสียงบรรยากาศ + ซ่อนป้ายแปลง', () => {
    it('attaches stage-accurate construction material props on unfinished plots and removes them when completed', () => {
      const world = generateDemoLivingSiteWorld();
      const base = world.houses[0];

      const structMesh = createHouseMesh({ ...base, currentStage: 'structure', overallProgress: 25, occupancyStatus: 'available' });
      expect(structMesh.getObjectByName('construction_props_structure')).toBeTruthy();

      const masonryMesh = createHouseMesh({ ...base, currentStage: 'masonry', overallProgress: 55, occupancyStatus: 'booked' });
      expect(masonryMesh.getObjectByName('construction_props_masonry')).toBeTruthy();

      const finishMesh = createHouseMesh({ ...base, currentStage: 'finishing', overallProgress: 85, occupancyStatus: 'available' });
      expect(finishMesh.getObjectByName('construction_props_finishing')).toBeTruthy();

      const doneMesh = createHouseMesh({ ...base, currentStage: 'completed', overallProgress: 100, occupancyStatus: 'transferred' });
      expect(doneMesh.getObjectByName('construction_props_structure')).toBeFalsy();
      expect(doneMesh.getObjectByName('construction_props_masonry')).toBeFalsy();
      expect(doneMesh.getObjectByName('construction_props_finishing')).toBeFalsy();
      expect(createConstructionSitePropsMesh('completed')).toBeNull();
    });

    it('adds automatic headlight beams to trucks & resident cars, spawns driving resident sedans, and configures roaming dog yard bounds', () => {
      const pickup = createSitePickupTruckMesh(0);
      expect(pickup.getObjectByName('vehicle_headlight_beam')).toBeTruthy();
      expect(pickup.getObjectByName('vehicle_headlight_beam')?.visible).toBe(false);

      const residentCar = createDrivingResidentCarMesh(0);
      expect(residentCar.name).toBe('driving_resident_car');
      expect(residentCar.getObjectByName('vehicle_headlight_beam')).toBeTruthy();

      // Resident car spawns cleanly in Demo world (which has occupied transferred homes) and stays on road centerlines
      const demoWorld = generateDemoLivingSiteWorld();
      const nav = new NavigationGrid(demoWorld.environment.width, demoWorld.environment.depth, 1.0);
      nav.bakeWorld(demoWorld.environment, demoWorld.houses);
      const vc = new SiteVehicleController(nav, demoWorld.environment, demoWorld.houses, 1, 1, demoWorld.environment.entranceGate);
      const vehicles = vc.getVehicles();
      expect(vehicles.some(v => v.vehicleKind === 'pickup')).toBe(true);
      expect(vehicles.some(v => v.vehicleKind === 'resident_car')).toBe(true);

      // Verify occupied homes with dogs carry front-yard roaming radius metadata
      let foundRoamingDog = false;
      for (let i = 0; i < 6; i++) {
        const mesh = createHouseMesh({
          ...demoWorld.houses[0],
          id: `roam_dog_home_${i}`,
          currentStage: 'completed',
          occupancyStatus: 'transferred',
          defectCount: 0,
          hasPunchListPlan: false
        });
        const dog = mesh.getObjectByName('resident_dog');
        if (dog) {
          expect(typeof dog.userData?.homeX).toBe('number');
          expect(dog.userData?.walkRadiusX).toBeGreaterThan(0);
          expect(dog.userData?.walkRadiusZ).toBeGreaterThan(0);
          foundRoamingDog = true;
          break;
        }
      }
      expect(foundRoamingDog).toBe(true);
    });

    it('resolves ambient sound profiles accurately for day, night, rain, and storm, and exposes plot-label & audio toggles in UI', () => {
      const dayClear = resolveAmbientSoundProfile('midday', 'clear');
      expect(dayClear.bedType).toBe('breeze');
      expect(dayClear.enableBirds).toBe(true);
      expect(dayClear.enableCrickets).toBe(false);

      const nightClear = resolveAmbientSoundProfile('night', 'clear');
      expect(nightClear.bedType).toBe('night_air');
      expect(nightClear.enableCrickets).toBe(true);
      expect(nightClear.enableBirds).toBe(false);

      const rainDay = resolveAmbientSoundProfile('midday', 'rain');
      expect(rainDay.bedType).toBe('rain');
      expect(rainDay.enableBirds).toBe(false);
      expect(rainDay.enableThunder).toBe(false);

      const storm = resolveAmbientSoundProfile('evening', 'storm');
      expect(storm.bedType).toBe('storm');
      expect(storm.enableThunder).toBe(true);

      // Engine starts disabled and safely handles JSDOM without AudioContext
      const engine = new SiteAmbientAudioEngine();
      expect(engine.isEnabled()).toBe(false);
      engine.updateMood('night', 'clear');
      expect(engine.getProfile().enableCrickets).toBe(true);
      engine.setEnabled(true);
      engine.setEnabled(false);
      engine.dispose();

      // UI toggles for Plot Labels and Ambient Audio
      render(<LivingSiteSimulation selectedProject={{ id: 'demo_n', name: 'ไอลิน 6' }} />);
      const labelToggle = screen.getByTestId('toggle-plot-labels-btn');
      expect(labelToggle).toHaveTextContent('ซ่อนป้ายแปลง');
      fireEvent.click(labelToggle);
      expect(labelToggle).toHaveTextContent('แสดงป้ายแปลง');

      const audioToggle = screen.getByTestId('toggle-ambient-audio-btn');
      expect(audioToggle).toHaveTextContent('เสียงบรรยากาศ');
      fireEvent.click(audioToggle);
      expect(audioToggle).toHaveTextContent('เปิดเสียงอยู่');
    });
  });

  describe('O. 4D Time-Lapse + วิเคราะห์แดด-เงา/เข็มทิศ + ชีวิตหมู่บ้าน + ธรรมชาติ/พายุ + InstancedMesh', () => {
    it('builds 4D Time-Lapse milestones from real task updates and grows houses monotonically to exact live state', () => {
      const world = generateDemoLivingSiteWorld('2026-12-02');
      const plotA = {
        ...world.houses[0],
        id: 'P_TL_1',
        plotName: '1',
        overallProgress: 100,
        currentStage: 'completed' as const,
        hasGrassLandscaped: true,
        occupancyStatus: 'transferred' as const
      };
      const updates = [
        { plot_id: 'P_TL_1', task_template_id: 't1', progress: 50, created_at: '2026-10-01T09:00:00Z' },
        { plot_id: 'P_TL_1', task_template_id: 't1', progress: 100, created_at: '2026-10-20T09:00:00Z' },
        { plot_id: 'P_TL_1', task_template_id: 't2', progress: 100, created_at: '2026-11-15T09:00:00Z' }
      ];
      const templates = [
        { id: 't1', task_name: 'งานโครงสร้าง' },
        { id: 't2', task_name: 'งานปูหญ้า' }
      ];

      const milestones = buildTimeLapseMilestones(updates, '2026-12-02', false);
      expect(milestones.length).toBeGreaterThanOrEqual(3);
      expect(milestones[0].dateStr).toBe('2026-10-01');
      expect(milestones[milestones.length - 1].dateStr).toBe('2026-12-02');

      // Early milestone: partial progress, not yet completed, grass not yet laid, car not parked yet
      const early = deriveHousesAtTimeLapseDate({
        houses: [plotA],
        allUpdatesRecord: updates,
        taskTemplates: templates,
        milestones,
        milestoneIndex: 0,
        isDemoMode: false
      });
      expect(early.houses[0].overallProgress).toBeLessThan(100);
      expect(early.houses[0].currentStage).not.toBe('completed');
      expect(early.houses[0].hasGrassLandscaped).toBe(false);
      expect(early.houses[0].occupancyStatus).toBe('booked');

      // Final milestone: exact 100% live parity
      const present = deriveHousesAtTimeLapseDate({
        houses: [plotA],
        allUpdatesRecord: updates,
        taskTemplates: templates,
        milestones,
        milestoneIndex: milestones.length - 1,
        isDemoMode: false
      });
      expect(present.houses[0].overallProgress).toBe(100);
      expect(present.houses[0].currentStage).toBe('completed');
      expect(present.houses[0].hasGrassLandscaped).toBe(true);
      expect(present.houses[0].occupancyStatus).toBe('transferred');
    });

    it('sweeps solar arc smoothly East -> Overhead -> West and exposes Time-Lapse & Sun/Compass controls in UI', () => {
      const morningPos = computeSolarArcPosition(7.0);
      const noonPos = computeSolarArcPosition(12.0);
      const eveningPos = computeSolarArcPosition(17.0);

      expect(morningPos[0]).toBeGreaterThan(30); // East (+X)
      expect(noonPos[1]).toBeGreaterThan(morningPos[1]); // Highest at noon
      expect(Math.abs(noonPos[0])).toBeLessThan(1);
      expect(eveningPos[0]).toBeLessThan(-30); // West (-X)

      render(<LivingSiteSimulation selectedProject={{ id: 'demo_o', name: 'ไอลิน 6' }} />);

      const tlBtn = screen.getByTestId('toggle-timelapse-btn');
      fireEvent.click(tlBtn);
      expect(screen.getByTestId('timelapse-scrubber-bar')).toBeTruthy();

      const sunBtn = screen.getByTestId('toggle-sun-panel-btn');
      fireEvent.click(sunBtn);
      expect(screen.getByTestId('sun-shadow-bar')).toBeTruthy();
      expect(screen.getByTestId('live-compass-rose')).toBeTruthy();
    });

    it('batches roads, unassigned terrain, and park turf into InstancedMesh and builds neighborhood walkers, seated park visitors, hazard flashers, ripples, butterflies & fireflies', () => {
      const roadCells = Array.from({ length: 10 }, (_, i) => ({
        gx: i,
        gy: 2,
        worldX: i * 4,
        worldZ: 8,
        adj: { top: false, bottom: false, left: i > 0, right: i < 9 }
      }));
      const unassignedCells = Array.from({ length: 12 }, (_, i) => ({
        gx: i,
        gy: 0,
        worldX: i * 4,
        worldZ: 0
      }));
      const parkCells = [
        { gx: 0, gy: 1, worldX: 0, worldZ: 4 },
        { gx: 1, gy: 1, worldX: 4, worldZ: 4 },
        { gx: 2, gy: 1, worldX: 8, worldZ: 4 }
      ];

      // 1. Feature 14: InstancedMesh batching for roads, unassigned terrain, and park turf
      const roadGroup = createRoadNetworkMesh(roadCells, 4);
      expect(roadGroup.getObjectByName('road_asphalt_instanced')).toBeInstanceOf(THREE.InstancedMesh);
      expect(roadGroup.getObjectByName('road_curb_h_instanced')).toBeInstanceOf(THREE.InstancedMesh);
      expect(roadGroup.getObjectByName('road_mark_h_instanced')).toBeInstanceOf(THREE.InstancedMesh);

      const dirtGroup = createUnassignedGroundMesh(unassignedCells, 4);
      expect(dirtGroup.children.length).toBe(1);
      expect(dirtGroup.getObjectByName('unassigned_ground_instanced')).toBeInstanceOf(THREE.InstancedMesh);

      const parkGroup = createParkNetworkMesh(parkCells, 4);
      expect(parkGroup.getObjectByName('park_turf_instanced')).toBeInstanceOf(THREE.InstancedMesh);
      // Feature 10: Seated park resident on bench
      expect(parkGroup.getObjectByName('park_seated_resident')).toBeTruthy();

      // Feature 10: Truck hazard flashers + Neighborhood Walkers (Dog-walker & Jogger)
      const truck = createSitePickupTruckMesh(0);
      expect(truck.getObjectByName('truck_hazard_flasher')).toBeTruthy();

      const demoWorld = generateDemoLivingSiteWorld();
      const wc = new NeighborhoodWalkerController(demoWorld.environment, demoWorld.houses, 2);
      const walkers = wc.getWalkers();
      expect(walkers.length).toBe(2);
      expect(walkers[0].withDog).toBe(true);
      const startX = walkers[0].x;
      wc.update(0.5);
      expect(walkers[0].x).not.toBe(startX);

      const dogWalkerMesh = createNeighborhoodWalkerMesh('w1', true);
      expect(dogWalkerMesh.getObjectByName('walker_pet_dog')).toBeTruthy();
      expect(dogWalkerMesh.getObjectByName('walker_left_leg')).toBeTruthy();

      // Feature 11: Rain ripples + Park butterflies & night fireflies
      const bounds = computeVillageSkyBounds(demoWorld.environment, demoWorld.houses);
      const ripples = createRainRipplesMesh(roadCells, bounds, 8);
      expect(ripples.name).toBe('rain_ripples_group');
      expect(ripples.visible).toBe(false);
      expect(ripples.children.length).toBeGreaterThan(0);

      const natureFx = createParkNatureFxMesh(parkCells, bounds);
      expect(natureFx.butterflies.name).toBe('park_butterflies_group');
      expect(natureFx.butterflies.children.length).toBeGreaterThan(0);
      expect(natureFx.fireflies.name).toBe('park_fireflies_group');
      expect(natureFx.fireflies.visible).toBe(false);
      expect(natureFx.fireflies.children.length).toBeGreaterThan(0);
    });
  });
});
