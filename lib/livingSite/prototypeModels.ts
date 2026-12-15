import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  HousePlot,
  PrototypeExperimentConfig,
  PrototypeMatchDecision,
  PrototypeModelKey,
  PrototypePlotFitReport,
  PrototypeWorldAnchors,
  SiteCharacter
} from './types';
import { rotationToCardinalFacing } from './coordinates';

/**
 * Fixed uniform conversion from prototype reference metres to LivingSite 3D world units.
 *
 * In LivingSite:
 * - Standard 1-storey nominal width in coordinates.ts is 5.2 world units (10.4m * 0.5 = 5.2).
 * - Character low-poly scale in proceduralMeshes.ts is 0.48 (~0.5 world units per metre).
 * - Plot row spacing in demoData.ts is 14 world units (~28m), with workSpots at +3.5 world units (~7m).
 *
 * This scale is strictly uniform (scaleX === scaleY === scaleZ = 0.5) and fixed per model specification.
 * It is NEVER adjusted or stretched according to a plot's land width or depth.
 */
export const PROTOTYPE_WORLD_UNIT_SCALE = 0.5;

export interface PrototypeModelSpec {
  key: PrototypeModelKey;
  label: string;
  shortLabel: string;
  assetPath: string;
  rootNodeName: string;
  floorCount: 1 | 2;
  uniformWorldScale: number;
  rawSlabWidthM: number;
  rawSlabDepthM: number;
  rawRoofWidthM: number;
  rawRoofDepthM: number;
  rawEnvelopeWidthM: number;
  rawEnvelopeDepthM: number;
  rawHeightM: number;
  defaultEntranceAnchorLocal: { x: number; y: number; z: number };
  defaultForemanAnchorLocal: { x: number; y: number; z: number };
  preservedTraitsSummary: string[];
}

export const PROTOTYPE_MODEL_SPECS: Record<PrototypeModelKey, PrototypeModelSpec> = {
  single_storey_prototype: {
    key: 'single_storey_prototype',
    label: 'บ้านชั้นเดียวต้นแบบ (single-storey-prototype.glb)',
    shortLabel: 'single-storey-prototype.glb',
    assetPath: '/models/house-prototypes/single-storey-prototype.glb',
    rootNodeName: 'single_storey_reference_prototype',
    floorCount: 1,
    uniformWorldScale: PROTOTYPE_WORLD_UNIT_SCALE,
    rawSlabWidthM: 10.4,
    rawSlabDepthM: 12.8,
    rawRoofWidthM: 10.95,
    rawRoofDepthM: 9.95,
    rawEnvelopeWidthM: 11.55,
    rawEnvelopeDepthM: 14.0,
    rawHeightM: 6.57,
    defaultEntranceAnchorLocal: { x: -0.1, y: 0.32, z: 4.75 },
    defaultForemanAnchorLocal: { x: -0.1, y: 0, z: 7.07 },
    preservedTraitsSummary: [
      'หลังคาปั้นหยาหลักคู่หน้าจั่วมุขหน้าและหลังคาโรงรถฝั่งซ้าย',
      'โรงจอดรถเปิดโล่งฝั่งซ้ายพร้อมเสารับหลังคา',
      'โถงทางเข้าลึกถัดจากโรงรถ (entrance_anchor: [-0.1, 0.32, 4.75])',
      'จุดยืนโฟร์แมนปรับออกพ้นชายคาหน้าบ้านแล้ว (foreman_anchor: [-0.1, 0, 7.07])'
    ]
  },
  two_storey_prototype: {
    key: 'two_storey_prototype',
    label: 'บ้านสองชั้นต้นแบบ (two-storey-prototype.glb)',
    shortLabel: 'two-storey-prototype.glb',
    assetPath: '/models/house-prototypes/two-storey-prototype.glb',
    rootNodeName: 'two_storey_reference_prototype',
    floorCount: 2,
    uniformWorldScale: PROTOTYPE_WORLD_UNIT_SCALE,
    rawSlabWidthM: 9.0,
    rawSlabDepthM: 12.35,
    rawRoofWidthM: 10.2,
    rawRoofDepthM: 13.05,
    rawEnvelopeWidthM: 10.2,
    rawEnvelopeDepthM: 13.05,
    rawHeightM: 9.5,
    defaultEntranceAnchorLocal: { x: 2.55, y: 0.3, z: 5.64 },
    defaultForemanAnchorLocal: { x: 2.55, y: 0, z: 6.85 },
    preservedTraitsSummary: [
      'แผงระแนงแนวตั้งชั้นสองฝั่งซ้ายถอยเข้าแนวด้านใน (z ≈ 4.14)',
      'ผนังและหน้าต่างบานใหญ่ชั้นสองฝั่งขวายื่นออกมาด้านหน้า (z = 5.82)',
      'ราวกันตกกระจกอยู่เฉพาะช่วงระเบียง (x = -1.7 ถึง 2.1) และฝั่งซ้ายหักกลับเข้าหาขอบระแนงติดประตู',
      'เอาเสาชั้นสองมุมหน้าซ้ายออกแล้ว โดยคงเสาชั้นล่างไว้ครบ',
      'ทางเข้าหลักฝั่งขวา (entrance_anchor: [2.55, 0.3, 5.64]) และจุดยืนโฟร์แมนพ้นหน้าบ้าน (foreman_anchor: [2.55, 0, 6.85])'
    ]
  }
};

/**
 * Centralized explicit house_type_id -> PrototypeModelKey mapping registry.
 * Only verified house_type_ids belong here. Never match by plot number, array order, or string guessing.
 */
export const EXPLICIT_HOUSE_TYPE_ID_TO_PROTOTYPE: Readonly<Record<string, PrototypeModelKey>> = {
  ht_demo_compact_1f: 'single_storey_prototype',
  ht_demo_single_1f: 'single_storey_prototype',
  ht_demo_alpha_2f: 'two_storey_prototype',
  ht_demo_beta_2f: 'two_storey_prototype'
};

export const DEFAULT_PROTOTYPE_EXPERIMENT_CONFIG: PrototypeExperimentConfig = {
  enabled: false,
  stageMode: 'completed_only',
  allowProvisionalFloorCountMatch: true,
  allowedPlotIds: null
};

/**
 * Centralized function to resolve which prototype model (if any) matches a given plot.
 *
 * Rules enforced:
 * 1. Never matches by array index, random choice, plot number, or "1"/"2" in type_name/plotName.
 * 2. Never defaults unknown or null-floor house types to 2-storey.
 * 3. Distinguishes high-confidence explicit house_type_id matches from provisional floor_count matches.
 * 4. Respects construction stages: in 'completed_only' mode, in-progress plots (< 100%) retain their
 *    true construction stage mesh rather than turning into completed GLB houses prematurely.
 */
export function resolvePrototypeModelForPlot(
  plot: Pick<
    HousePlot,
    | 'id'
    | 'plotName'
    | 'houseType'
    | 'houseTypeId'
    | 'isInfrastructure'
    | 'floorCount'
    | 'currentStage'
    | 'overallProgress'
  >,
  config: PrototypeExperimentConfig = DEFAULT_PROTOTYPE_EXPERIMENT_CONFIG,
  customExplicitMap?: Record<string, PrototypeModelKey>
): PrototypeMatchDecision {
  const normalizedHouseTypeId =
    plot.houseTypeId !== null &&
    plot.houseTypeId !== undefined &&
    String(plot.houseTypeId).trim() !== ''
      ? String(plot.houseTypeId).trim()
      : null;

  const floorCount: number | null =
    plot.floorCount === 1 || plot.floorCount === 2 ? plot.floorCount : null;

  if (!config.enabled) {
    return {
      matched: false,
      modelKey: null,
      modelLabel: 'โมเดลขั้นตอนก่อสร้างมาตรฐาน (Procedural)',
      assetPath: null,
      matchBasis: 'experiment_disabled',
      confidence: 'none',
      isProvisionalFloorMatch: false,
      shouldRenderInScene: false,
      stageDeferredReason: null,
      reason: 'โหมดทดลองโมเดลบ้านต้นแบบปิดอยู่ (แสดงโมเดลมาตรฐานเดิม)',
      houseTypeId: normalizedHouseTypeId,
      houseTypeName: plot.houseType,
      floorCount
    };
  }

  if (
    Array.isArray(config.allowedPlotIds) &&
    config.allowedPlotIds.length > 0 &&
    !config.allowedPlotIds.includes(plot.id)
  ) {
    return {
      matched: false,
      modelKey: null,
      modelLabel: 'โมเดลขั้นตอนก่อสร้างมาตรฐาน (นอกขอบเขตแปลงทดลอง)',
      assetPath: null,
      matchBasis: 'out_of_experiment_scope',
      confidence: 'none',
      isProvisionalFloorMatch: false,
      shouldRenderInScene: false,
      stageDeferredReason: null,
      reason: `แปลง ${plot.plotName} อยู่นอกขอบเขตแปลงทดลองที่เลือกไว้`,
      houseTypeId: normalizedHouseTypeId,
      houseTypeName: plot.houseType,
      floorCount
    };
  }

  if (plot.isInfrastructure) {
    return {
      matched: false,
      modelKey: null,
      modelLabel: 'ยังไม่จับคู่ (งานสาธารณูปโภค)',
      assetPath: null,
      matchBasis: 'unmatched_infrastructure',
      confidence: 'none',
      isProvisionalFloorMatch: false,
      shouldRenderInScene: false,
      stageDeferredReason: null,
      reason: 'รายการนี้เป็นหมวดสาธารณูปโภค ไม่ใช่แบบบ้านพักอาศัย จึงไม่จับคู่โมเดลบ้าน',
      houseTypeId: normalizedHouseTypeId,
      houseTypeName: plot.houseType,
      floorCount
    };
  }

  const explicitRegistry = {
    ...EXPLICIT_HOUSE_TYPE_ID_TO_PROTOTYPE,
    ...(customExplicitMap || {})
  };

  let matchedKey: PrototypeModelKey | null = null;
  let matchBasis: PrototypeMatchDecision['matchBasis'] = 'unmatched_missing_data';
  let confidence: PrototypeMatchDecision['confidence'] = 'none';
  let isProvisionalFloorMatch = false;
  let reason = '';

  // 1. Primary Match: Explicit house_type_id in centralized registry
  if (normalizedHouseTypeId && explicitRegistry[normalizedHouseTypeId]) {
    const candidateKey = explicitRegistry[normalizedHouseTypeId];
    const spec = PROTOTYPE_MODEL_SPECS[candidateKey];

    // Guard against contradictory floor_count in DB vs explicit map
    if (floorCount !== null && floorCount !== spec.floorCount) {
      return {
        matched: false,
        modelKey: null,
        modelLabel: 'ยังไม่จับคู่ (ข้อมูลจำนวนชั้นขัดแย้งกับรหัสแบบบ้าน)',
        assetPath: null,
        matchBasis: 'unmatched_unknown_house_type',
        confidence: 'none',
        isProvisionalFloorMatch: false,
        shouldRenderInScene: false,
        stageDeferredReason: null,
        reason: `ยังไม่จับคู่: รหัสแบบบ้าน ${normalizedHouseTypeId} กำหนดไว้ ${spec.floorCount} ชั้น แต่ข้อมูล floor_count เป็น ${floorCount} ชั้น`,
        houseTypeId: normalizedHouseTypeId,
        houseTypeName: plot.houseType,
        floorCount
      };
    }

    matchedKey = candidateKey;
    matchBasis = 'explicit_house_type_id';
    confidence = 'high_explicit_id';
    isProvisionalFloorMatch = false;
    reason = `จับคู่โดยตรงผ่านรหัสแบบบ้าน house_type_id="${normalizedHouseTypeId}" → ${spec.shortLabel}`;
  } else if (
    // 2. Secondary Match: Provisional floor_count match (strictly from verified floor_count column, requires houseTypeId)
    config.allowProvisionalFloorCountMatch &&
    normalizedHouseTypeId !== null &&
    (floorCount === 1 || floorCount === 2)
  ) {
    matchedKey = floorCount === 1 ? 'single_storey_prototype' : 'two_storey_prototype';
    const spec = PROTOTYPE_MODEL_SPECS[matchedKey];
    matchBasis = 'provisional_floor_count';
    confidence = 'provisional_floor_count';
    isProvisionalFloorMatch = true;
    reason = `การจับคู่ชั่วคราวตามจำนวนชั้นจริง (house_type_id="${normalizedHouseTypeId}", floor_count=${floorCount}) → ${spec.shortLabel} (ไม่ใช่การยืนยันแบบสถาปัตยกรรมเดียวกัน)`;
  } else {
    // 3. Unmatched: Missing house_type_id, null floor_count, or unknown house_type_id when provisional mode is off
    const isUnknownIdOnly =
      normalizedHouseTypeId !== null &&
      (floorCount === 1 || floorCount === 2) &&
      !config.allowProvisionalFloorCountMatch;

    return {
      matched: false,
      modelKey: null,
      modelLabel: 'ยังไม่จับคู่ (คงโมเดลเดิม)',
      assetPath: null,
      matchBasis: isUnknownIdOnly ? 'unmatched_unknown_house_type' : 'unmatched_missing_data',
      confidence: 'none',
      isProvisionalFloorMatch: false,
      shouldRenderInScene: false,
      stageDeferredReason: null,
      reason: isUnknownIdOnly
        ? `ยังไม่จับคู่: รหัสแบบบ้าน "${normalizedHouseTypeId}" ยังไม่อยู่ในทะเบียนจับคู่โดยตรง และปิดการใช้จำนวนชั้นชั่วคราวไว้`
        : `ยังไม่จับคู่: ข้อมูล house_type_id (${normalizedHouseTypeId ?? 'ไม่มี'}) หรือ floor_count (${floorCount ?? 'null'}) ไม่เพียงพอ — คงโมเดลเดิม`,
      houseTypeId: normalizedHouseTypeId,
      houseTypeName: plot.houseType,
      floorCount
    };
  }

  const spec = PROTOTYPE_MODEL_SPECS[matchedKey];
  const isCompletedStage = plot.currentStage === 'completed' || plot.overallProgress >= 100;

  let shouldRenderInScene = false;
  let stageDeferredReason: string | null = null;

  if (isCompletedStage) {
    shouldRenderInScene = true;
    stageDeferredReason = null;
  } else if (config.stageMode === 'prototype_preview') {
    shouldRenderInScene = true;
    stageDeferredReason = `แสดงรูปทรงบ้านต้นแบบในโหมด Preview ทดลอง (สถานะก่อสร้างจริงยังเป็นขั้น ${plot.currentStage} ${plot.overallProgress}%)`;
  } else {
    shouldRenderInScene = false;
    stageDeferredReason = `จับคู่กับ ${spec.shortLabel} แล้ว แต่คงโมเดลตามขั้นก่อสร้างจริง (${plot.currentStage} ${plot.overallProgress}%) เนื่องจากโมเดล GLB ต้นแบบเป็นรูปทรงบ้านสร้างเสร็จ`;
  }

  return {
    matched: true,
    modelKey: matchedKey,
    modelLabel: spec.label,
    assetPath: spec.assetPath,
    matchBasis,
    confidence,
    isProvisionalFloorMatch,
    shouldRenderInScene,
    stageDeferredReason,
    reason,
    houseTypeId: normalizedHouseTypeId,
    houseTypeName: plot.houseType,
    floorCount
  };
}

/**
 * Evaluates whether the prototype model's fixed architectural footprint fits inside a plot's parcel.
 * Never shrinks or distorts the model to hide an oversize condition; reports the exact fit status.
 */
export function evaluatePrototypePlotFit(
  plot: Pick<HousePlot, 'width' | 'depth' | 'placementOffset' | 'placementRotation' | 'rotation'>,
  modelKey: PrototypeModelKey
): PrototypePlotFitReport {
  const spec = PROTOTYPE_MODEL_SPECS[modelKey];
  const s = spec.uniformWorldScale;

  const sceneSlabWidth = Number((spec.rawSlabWidthM * s).toFixed(3));
  const sceneSlabDepth = Number((spec.rawSlabDepthM * s).toFixed(3));
  const sceneEnvelopeWidth = Number((spec.rawEnvelopeWidthM * s).toFixed(3));
  const sceneEnvelopeDepth = Number((spec.rawEnvelopeDepthM * s).toFixed(3));

  const rot = plot.placementRotation ?? (plot.rotation || 0);
  const cosR = Math.abs(Math.cos(rot));
  const sinR = Math.abs(Math.sin(rot));

  // Rotated axis-aligned bounding box of the slab and total roof envelope in plot-local space
  const rotatedSlabW = sceneSlabWidth * cosR + sceneSlabDepth * sinR;
  const rotatedSlabD = sceneSlabWidth * sinR + sceneSlabDepth * cosR;

  const rotatedEnvW = sceneEnvelopeWidth * cosR + sceneEnvelopeDepth * sinR;
  const rotatedEnvD = sceneEnvelopeWidth * sinR + sceneEnvelopeDepth * cosR;

  const offsetX = Math.abs(plot.placementOffset?.x || 0);
  const offsetZ = Math.abs(plot.placementOffset?.z || 0);

  const halfParcelW = plot.width / 2;
  const halfParcelD = plot.depth / 2;

  const fitsSlabInParcel =
    rotatedSlabW / 2 + offsetX <= halfParcelW + 0.01 &&
    rotatedSlabD / 2 + offsetZ <= halfParcelD + 0.01;

  const fitsEnvelopeInParcel =
    rotatedEnvW / 2 + offsetX <= halfParcelW + 0.01 &&
    rotatedEnvD / 2 + offsetZ <= halfParcelD + 0.01;

  // Also check if raw reference metre dimensions (e.g. 10.4x12.8m) exceed plot unit numbers
  const exceedsRawNominalDimensions =
    spec.rawSlabWidthM > plot.width || spec.rawSlabDepthM > plot.depth;

  let fitStatusText = '';
  if (!fitsSlabInParcel) {
    fitStatusText = `ฐานโมเดลต้นแบบ (${rotatedSlabW.toFixed(2)}×${rotatedSlabD.toFixed(2)} หน่วย / อ้างอิง ${spec.rawSlabWidthM}×${spec.rawSlabDepthM} ม.) เกินขอบเขตแปลง (${plot.width.toFixed(2)}×${plot.depth.toFixed(2)} หน่วย) — คงสัดส่วนจริงของแบบบ้านโดยไม่ย่อหรือบีบโมเดล`;
  } else if (!fitsEnvelopeInParcel) {
    fitStatusText = `ฐานบ้านอยู่ในแปลง แต่ชายคาโมเดลต้นแบบ (${rotatedEnvW.toFixed(2)}×${rotatedEnvD.toFixed(2)} หน่วย) ล้ำขอบเขตแปลง (${plot.width.toFixed(2)}×${plot.depth.toFixed(2)} หน่วย) — คงสัดส่วนจริงโดยไม่ย่อซ่อนปัญหา`;
  } else {
    fitStatusText = `โมเดลต้นแบบ (${rotatedSlabW.toFixed(2)}×${rotatedSlabD.toFixed(2)} หน่วย / อ้างอิงประมาณการ ${spec.rawSlabWidthM}×${spec.rawSlabDepthM} ม.) อยู่ในขอบเขตแปลง (${plot.width.toFixed(2)}×${plot.depth.toFixed(2)} หน่วย)`;
  }

  return {
    modelKey,
    uniformScale: s,
    rawSlabWidthM: spec.rawSlabWidthM,
    rawSlabDepthM: spec.rawSlabDepthM,
    rawEnvelopeWidthM: spec.rawEnvelopeWidthM,
    rawEnvelopeDepthM: spec.rawEnvelopeDepthM,
    sceneSlabWidth,
    sceneSlabDepth,
    sceneEnvelopeWidth,
    sceneEnvelopeDepth,
    plotParcelWidth: plot.width,
    plotParcelDepth: plot.depth,
    fitsSlabInParcel,
    fitsEnvelopeInParcel,
    exceedsRawNominalDimensions,
    fitStatusText
  };
}

/**
 * Computes world positions for entrance_anchor and foreman_anchor using an exact
 * Three.js Object3D transform hierarchy (plot position + building offset + Y rotation + uniform scale).
 */
export function computePrototypeWorldAnchors(params: {
  modelKey: PrototypeModelKey;
  plotWorldX: number;
  plotWorldZ: number;
  placementOffset?: { x: number; z: number };
  placementRotation?: number;
  uniformScale?: number;
  entranceLocalOverride?: { x: number; y: number; z: number };
  foremanLocalOverride?: { x: number; y: number; z: number };
}): PrototypeWorldAnchors {
  const spec = PROTOTYPE_MODEL_SPECS[params.modelKey];
  const uniformScale = params.uniformScale ?? spec.uniformWorldScale;
  const rotationRad = params.placementRotation ?? 0;
  const offsetX = params.placementOffset?.x || 0;
  const offsetZ = params.placementOffset?.z || 0;

  const entranceLocal = params.entranceLocalOverride || spec.defaultEntranceAnchorLocal;
  const foremanLocal = params.foremanLocalOverride || spec.defaultForemanAnchorLocal;

  // Build temporary Three.js transform hierarchy matching houseGroup -> building_subgroup -> prototypeRoot -> anchors
  const houseGroup = new THREE.Group();
  houseGroup.position.set(params.plotWorldX, 0, params.plotWorldZ);

  const buildingSubgroup = new THREE.Group();
  buildingSubgroup.position.set(offsetX, 0, offsetZ);
  buildingSubgroup.rotation.y = rotationRad;
  houseGroup.add(buildingSubgroup);

  const prototypeRoot = new THREE.Group();
  prototypeRoot.scale.set(uniformScale, uniformScale, uniformScale);
  buildingSubgroup.add(prototypeRoot);

  const entranceNode = new THREE.Object3D();
  entranceNode.name = 'entrance_anchor';
  entranceNode.position.set(entranceLocal.x, entranceLocal.y, entranceLocal.z);
  prototypeRoot.add(entranceNode);

  const foremanNode = new THREE.Object3D();
  foremanNode.name = 'foreman_anchor';
  foremanNode.position.set(foremanLocal.x, foremanLocal.y, foremanLocal.z);
  prototypeRoot.add(foremanNode);

  houseGroup.updateMatrixWorld(true);

  const entranceVec = new THREE.Vector3();
  const foremanVec = new THREE.Vector3();
  entranceNode.getWorldPosition(entranceVec);
  foremanNode.getWorldPosition(foremanVec);

  const entranceWorld = {
    x: Number(entranceVec.x.toFixed(4)),
    y: Number(entranceVec.y.toFixed(4)),
    z: Number(entranceVec.z.toFixed(4))
  };

  // Foreman stands on the ground plane (y = 0) at the transformed foreman_anchor X/Z
  const foremanWorld = {
    x: Number(foremanVec.x.toFixed(4)),
    y: 0,
    z: Number(foremanVec.z.toFixed(4))
  };

  // Orient foreman to face toward the house's entrance_anchor
  const dxToEntrance = entranceWorld.x - foremanWorld.x;
  const dzToEntrance = entranceWorld.z - foremanWorld.z;
  const foremanFacingRotationRad = Number(Math.atan2(dxToEntrance, dzToEntrance).toFixed(4));

  return {
    modelKey: params.modelKey,
    uniformScale,
    rotationRad,
    facingDirection: rotationToCardinalFacing(rotationRad),
    entranceLocal: { ...entranceLocal },
    foremanLocal: { ...foremanLocal },
    entranceWorld,
    foremanWorld,
    foremanFacingRotationRad
  };
}

/**
 * Extracts world anchor coordinates directly from a mounted Three.js house mesh instance
 * that contains a cloned prototype model with 'entrance_anchor' and 'foreman_anchor' child nodes.
 */
export function extractPrototypeWorldAnchorsFromMesh(
  houseMeshGroup: THREE.Object3D,
  modelKey: PrototypeModelKey
): PrototypeWorldAnchors | null {
  const prototypeInstance = houseMeshGroup.getObjectByName('prototype_model_instance');
  if (!prototypeInstance) return null;

  const entranceNode = prototypeInstance.getObjectByName('entrance_anchor');
  const foremanNode = prototypeInstance.getObjectByName('foreman_anchor');
  if (!entranceNode || !foremanNode) return null;

  houseMeshGroup.updateMatrixWorld(true);

  const entranceVec = new THREE.Vector3();
  const foremanVec = new THREE.Vector3();
  entranceNode.getWorldPosition(entranceVec);
  foremanNode.getWorldPosition(foremanVec);

  const buildingSubgroup = houseMeshGroup.getObjectByName('building_subgroup');
  const rotationRad = buildingSubgroup ? buildingSubgroup.rotation.y : 0;
  const uniformScale = prototypeInstance.scale.x;

  const entranceWorld = {
    x: Number(entranceVec.x.toFixed(4)),
    y: Number(entranceVec.y.toFixed(4)),
    z: Number(entranceVec.z.toFixed(4))
  };
  const foremanWorld = {
    x: Number(foremanVec.x.toFixed(4)),
    y: 0,
    z: Number(foremanVec.z.toFixed(4))
  };

  const foremanFacingRotationRad = Number(
    Math.atan2(entranceWorld.x - foremanWorld.x, entranceWorld.z - foremanWorld.z).toFixed(4)
  );

  return {
    modelKey,
    uniformScale,
    rotationRad,
    facingDirection: rotationToCardinalFacing(rotationRad),
    entranceLocal: {
      x: Number(entranceNode.position.x.toFixed(4)),
      y: Number(entranceNode.position.y.toFixed(4)),
      z: Number(entranceNode.position.z.toFixed(4))
    },
    foremanLocal: {
      x: Number(foremanNode.position.x.toFixed(4)),
      y: Number(foremanNode.position.y.toFixed(4)),
      z: Number(foremanNode.position.z.toFixed(4))
    },
    entranceWorld,
    foremanWorld,
    foremanFacingRotationRad
  };
}

/**
 * Verifies that a plot's computed foreman_anchor world position lies outside the house's
 * rotated slab footprint (never colliding with walls or columns) and on the ground plane (y = 0).
 */
export function verifyForemanOutsideBuildingFootprint(
  plot: Pick<HousePlot, 'worldX' | 'worldZ' | 'placementOffset' | 'placementRotation' | 'rotation'>,
  anchors: PrototypeWorldAnchors
): { isOutsideSlab: boolean; clearanceWorldUnits: number; isOnGround: boolean } {
  const spec = PROTOTYPE_MODEL_SPECS[anchors.modelKey];
  const halfSlabW = (spec.rawSlabWidthM * anchors.uniformScale) / 2;
  const halfSlabD = (spec.rawSlabDepthM * anchors.uniformScale) / 2;

  const centerWorldX = plot.worldX + (plot.placementOffset?.x || 0);
  const centerWorldZ = plot.worldZ + (plot.placementOffset?.z || 0);
  const rot = plot.placementRotation ?? (plot.rotation || 0);

  // Inverse rotate foreman world offset back into building-local world-scaled space
  const dx = anchors.foremanWorld.x - centerWorldX;
  const dz = anchors.foremanWorld.z - centerWorldZ;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const localScaledX = dx * cosR - dz * sinR;
  const localScaledZ = dx * sinR + dz * cosR;

  const excessX = Math.abs(localScaledX) - halfSlabW;
  const excessZ = Math.abs(localScaledZ) - halfSlabD;
  const clearanceWorldUnits = Number(Math.max(excessX, excessZ).toFixed(4));

  return {
    isOutsideSlab: clearanceWorldUnits > 0.05,
    clearanceWorldUnits,
    isOnGround: Math.abs(anchors.foremanWorld.y) < 1e-4
  };
}

// ============================================================================
// GLB Model Template Cache, Async Loader, Safe Cloner & Disposal
// ============================================================================

const templateCache = new Map<PrototypeModelKey, THREE.Group>();
const inflightLoads = new Map<PrototypeModelKey, Promise<THREE.Group>>();
const loadErrors = new Map<PrototypeModelKey, string>();
let totalNetworkFetchCount = 0;

export type PrototypeArrayBufferFetcher = (assetPath: string) => Promise<ArrayBuffer>;

const defaultBrowserBufferFetcher: PrototypeArrayBufferFetcher = async (assetPath: string) => {
  const response = await fetch(assetPath);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} loading ${assetPath}`);
  }
  return response.arrayBuffer();
};

let activeBufferFetcher: PrototypeArrayBufferFetcher = defaultBrowserBufferFetcher;

/**
 * Allows unit tests to inject a custom ArrayBuffer loader (e.g. reading from disk or simulating load failures)
 * while production code uses standard browser fetch('/models/house-prototypes/...').
 */
export function setPrototypeArrayBufferFetcher(fetcher: PrototypeArrayBufferFetcher | null): void {
  activeBufferFetcher = fetcher || defaultBrowserBufferFetcher;
}

export function getPrototypeCacheStats(): {
  cachedKeys: PrototypeModelKey[];
  errorKeys: Record<string, string>;
  totalFetchCount: number;
} {
  const errorKeys: Record<string, string> = {};
  loadErrors.forEach((msg, k) => {
    errorKeys[k] = msg;
  });
  return {
    cachedKeys: Array.from(templateCache.keys()),
    errorKeys,
    totalFetchCount: totalNetworkFetchCount
  };
}

export function isPrototypeTemplateCached(modelKey: PrototypeModelKey): boolean {
  return templateCache.has(modelKey);
}

export function getPrototypeLoadError(modelKey: PrototypeModelKey): string | null {
  return loadErrors.get(modelKey) || null;
}

/**
 * Parses a raw GLB ArrayBuffer into a validated THREE.Group template containing
 * 'entrance_anchor' and 'foreman_anchor'.
 */
export function parsePrototypeGlbArrayBuffer(
  arrayBuffer: ArrayBuffer,
  modelKey: PrototypeModelKey
): Promise<THREE.Group> {
  const spec = PROTOTYPE_MODEL_SPECS[modelKey];
  const loader = new GLTFLoader();

  return new Promise<THREE.Group>((resolve, reject) => {
    try {
      loader.parse(
        arrayBuffer,
        '',
        (gltf) => {
          const sceneRoot = gltf.scene;
          const modelRoot =
            (sceneRoot.getObjectByName(spec.rootNodeName) as THREE.Group | undefined) ||
            (sceneRoot.children[0] as THREE.Group | undefined) ||
            sceneRoot;

          const entranceAnchor = modelRoot.getObjectByName('entrance_anchor');
          const foremanAnchor = modelRoot.getObjectByName('foreman_anchor');

          if (!entranceAnchor || !foremanAnchor) {
            reject(
              new Error(
                `GLB model ${spec.shortLabel} is missing required anchor nodes (entrance_anchor / foreman_anchor)`
              )
            );
            return;
          }

          const templateGroup = new THREE.Group();
          templateGroup.name = spec.rootNodeName;
          templateGroup.userData = {
            ...modelRoot.userData,
            prototypeModelKey: modelKey,
            isCachedPrototypeTemplate: true
          };

          // Clone children into clean template root and mark geometries/materials as shared GPU assets
          for (const child of modelRoot.children) {
            const clonedChild = child.clone(true);
            clonedChild.traverse((node) => {
              if (node instanceof THREE.Mesh) {
                node.castShadow = true;
                node.receiveShadow = true;
                if (node.geometry) {
                  node.geometry.userData = {
                    ...(node.geometry.userData || {}),
                    isSharedPrototypeAsset: true
                  };
                }
                if (Array.isArray(node.material)) {
                  node.material.forEach((m) => {
                    m.userData = { ...(m.userData || {}), isSharedPrototypeAsset: true };
                  });
                } else if (node.material) {
                  node.material.userData = {
                    ...(node.material.userData || {}),
                    isSharedPrototypeAsset: true
                  };
                }
              }
            });
            templateGroup.add(clonedChild);
          }

          resolve(templateGroup);
        },
        (err) => {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      );
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

/**
 * Loads and caches a prototype model template by key.
 * Subsequent requests for the same modelKey reuse the cached template or in-flight Promise.
 */
export async function loadPrototypeModelTemplate(
  modelKey: PrototypeModelKey
): Promise<THREE.Group | null> {
  if (templateCache.has(modelKey)) {
    return templateCache.get(modelKey)!;
  }

  if (inflightLoads.has(modelKey)) {
    try {
      return await inflightLoads.get(modelKey)!;
    } catch {
      return null;
    }
  }

  const spec = PROTOTYPE_MODEL_SPECS[modelKey];
  const loadPromise = (async () => {
    totalNetworkFetchCount += 1;
    const buffer = await activeBufferFetcher(spec.assetPath);
    const template = await parsePrototypeGlbArrayBuffer(buffer, modelKey);
    templateCache.set(modelKey, template);
    loadErrors.delete(modelKey);
    return template;
  })();

  inflightLoads.set(modelKey, loadPromise);

  try {
    const result = await loadPromise;
    inflightLoads.delete(modelKey);
    return result;
  } catch (err: any) {
    inflightLoads.delete(modelKey);
    const msg = err?.message || `โหลดไฟล์โมเดล ${spec.shortLabel} ไม่สำเร็จ`;
    loadErrors.set(modelKey, msg);
    return null;
  }
}

/**
 * Preloads all required prototype model templates for the given plots.
 */
export async function preloadPrototypeModelsForPlots(
  plots: HousePlot[],
  config: PrototypeExperimentConfig
): Promise<{
  loadedKeys: PrototypeModelKey[];
  failedKeys: Array<{ key: PrototypeModelKey; error: string }>;
}> {
  if (!config.enabled) {
    return { loadedKeys: [], failedKeys: [] };
  }

  const neededKeys = new Set<PrototypeModelKey>();
  for (const plot of plots) {
    const decision = plot.prototypeMatch || resolvePrototypeModelForPlot(plot, config);
    if (decision.matched && decision.modelKey && decision.shouldRenderInScene) {
      neededKeys.add(decision.modelKey);
    }
  }

  const loadedKeys: PrototypeModelKey[] = [];
  const failedKeys: Array<{ key: PrototypeModelKey; error: string }> = [];

  await Promise.all(
    Array.from(neededKeys).map(async (key) => {
      const tpl = await loadPrototypeModelTemplate(key);
      if (tpl) {
        loadedKeys.push(key);
      } else {
        failedKeys.push({
          key,
          error: loadErrors.get(key) || `ไม่สามารถโหลดโมเดล ${key} ได้`
        });
      }
    })
  );

  return { loadedKeys, failedKeys };
}

/**
 * Safely clones an independent THREE.Group instance from the cached prototype template for a single plot.
 *
 * - Shares cached template BufferGeometries and Materials across plots (tagged with isSharedPrototypeAsset)
 *   for minimal GPU memory and fast instantiation, while giving every plot its own Object3D hierarchy.
 * - disposeObject3DTree skips shared template geometries/materials so disposing one plot NEVER corrupts
 *   the cached template or other plots.
 * - Preserves 'entrance_anchor' and 'foreman_anchor' child nodes in the cloned hierarchy.
 * - Applies the model's fixed uniform architectural scale (scaleX === scaleY === scaleZ).
 */
export function clonePrototypeModelInstance(modelKey: PrototypeModelKey): THREE.Group | null {
  const template = templateCache.get(modelKey);
  if (!template) return null;

  const spec = PROTOTYPE_MODEL_SPECS[modelKey];
  const instance = template.clone(true);
  instance.name = 'prototype_model_instance';
  instance.userData = {
    ...template.userData,
    isCachedPrototypeTemplate: false,
    isPrototypeInstance: true,
    prototypeModelKey: modelKey,
    assetPath: spec.assetPath
  };

  instance.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.castShadow = true;
      node.receiveShadow = true;
    }
  });

  // Apply uniform scale strictly from house type prototype spec
  const s = spec.uniformWorldScale;
  instance.scale.set(s, s, s);

  return instance;
}

/**
 * Safely disposes geometries and materials inside an Object3D subtree.
 * By default preserves shared cached prototype template geometries/materials so
 * removing or rebuilding one house instance never corrupts the cache or sibling plots.
 */
export function disposeObject3DTree(
  root: THREE.Object3D | null | undefined,
  options?: { includeSharedPrototypeAssets?: boolean }
): void {
  if (!root) return;
  const includeShared = Boolean(options?.includeSharedPrototypeAssets);
  root.traverse((node) => {
    if (node instanceof THREE.Mesh || node instanceof THREE.LineSegments) {
      if (node.geometry && (includeShared || !node.geometry.userData?.isSharedPrototypeAsset)) {
        node.geometry.dispose?.();
      }
      if (Array.isArray(node.material)) {
        node.material.forEach((m) => {
          if (m && (includeShared || !m.userData?.isSharedPrototypeAsset)) {
            m.dispose?.();
          }
        });
      } else if (node.material && (includeShared || !node.material.userData?.isSharedPrototypeAsset)) {
        node.material.dispose?.();
      }
    }
  });
}

/**
 * Clears the entire prototype model cache and disposes cached template resources.
 */
export function clearPrototypeModelCache(): void {
  templateCache.forEach((tpl) => {
    disposeObject3DTree(tpl, { includeSharedPrototypeAssets: true });
  });
  templateCache.clear();
  inflightLoads.clear();
  loadErrors.clear();
  totalNetworkFetchCount = 0;
}

/**
 * Applies prototype matching, world anchor calculation, plot fit evaluation, and dedicated
 * foreman placement at foreman_anchor across a LivingSiteWorld's houses and characters.
 *
 * When config.enabled is false, returns the original houses and characters untouched.
 */
export function applyPrototypeExperimentToWorld(params: {
  houses: HousePlot[];
  characters: SiteCharacter[];
  config: PrototypeExperimentConfig;
  customExplicitMap?: Record<string, PrototypeModelKey>;
}): {
  houses: HousePlot[];
  characters: SiteCharacter[];
} {
  const { houses, characters, config, customExplicitMap } = params;

  const updatedHouses: HousePlot[] = houses.map((house) => {
    const decision = resolvePrototypeModelForPlot(house, config, customExplicitMap);

    if (!decision.matched || !decision.modelKey) {
      return {
        ...house,
        prototypeMatch: decision,
        prototypeWorldAnchors: null,
        prototypePlotFit: null
      };
    }

    const fitReport = evaluatePrototypePlotFit(house, decision.modelKey);
    const rotationRad = house.placementRotation ?? (house.rotation || 0);
    const anchors = computePrototypeWorldAnchors({
      modelKey: decision.modelKey,
      plotWorldX: house.worldX,
      plotWorldZ: house.worldZ,
      placementOffset: house.placementOffset,
      placementRotation: rotationRad
    });

    if (!decision.shouldRenderInScene) {
      return {
        ...house,
        prototypeMatch: decision,
        prototypeWorldAnchors: anchors,
        prototypePlotFit: fitReport
      };
    }

    // When rendering the prototype model in scene, bind entrancePos and workSpots to the model's world anchors
    const isPlacementValid =
      house.isPlacementValid !== false && fitReport.fitsSlabInParcel && fitReport.fitsEnvelopeInParcel;
    const placementViolationText =
      house.placementViolationText ||
      (!fitReport.fitsSlabInParcel || !fitReport.fitsEnvelopeInParcel ? fitReport.fitStatusText : undefined);

    return {
      ...house,
      prototypeMatch: decision,
      prototypeWorldAnchors: anchors,
      prototypePlotFit: fitReport,
      isPlacementValid,
      placementViolationText,
      entrancePos: {
        x: anchors.foremanWorld.x,
        z: anchors.foremanWorld.z
      },
      workSpots: [
        { x: anchors.foremanWorld.x, z: anchors.foremanWorld.z },
        { x: anchors.entranceWorld.x, z: anchors.entranceWorld.z }
      ]
    };
  });

  // Do not spawn synthetic 3D person/foreman models for prototype houses;
  // keep only existing site records without pinned prototype person avatars.
  const baseCharacters = characters.filter((c) => !c.isPinnedToPrototypeAnchor);

  return {
    houses: updatedHouses,
    characters: baseCharacters
  };
}
