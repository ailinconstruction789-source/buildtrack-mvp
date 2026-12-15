import * as THREE from 'three';
import {
  HousePlot,
  SiteCharacter,
  BuildingStageName,
  GridCellInfo,
  GraphicQuality,
  SiteEnvironment,
  EntranceGatePlacement
} from './types';
import { DEFAULT_CELL_SIZE } from './coordinates';
import { clonePrototypeModelInstance, PROTOTYPE_MODEL_SPECS } from './prototypeModels';
import { resolveWorkActivityForTask } from './eventModel';

/**
 * Procedural Low-Poly 3D Mesh Generator for Living Construction Site.
 * Creates stylized architectural houses, modular stages, characters, tools,
 * and construction site props.
 */

// Shared color palette & materials for high rendering efficiency
// Optimized architectural diorama palette: calm, natural, and readable
export const PALETTE = {
  // Ground & Roads
  groundGrass: 0x8ea87d,      // Muted architectural meadow grass
  plotLawn: 0x7fb86c,         // Fresh landscaped plot grass (when turf is planted)
  constructionSoil: 0xcab596, // Compacted sandy earth (before grass is planted)
  curbStone: 0xd8dcd7,        // Clean light concrete curb
  curbBookedGold: 0xf59e0b,   // Gold curb highlight for reserved/booked plots
  asphaltRoad: 0x363d47,      // Deep matte charcoal asphalt
  roadMarking: 0xf1f3f5,      // Clean white road markings
  dirtPath: 0xd4c2a3,         // Warm sandy construction dirt
  rebarSteel: 0x52525b,       // Structural steel rebar rod (#52525b)
  earthMound: 0xcaa97e,       // Excavated earth mound around footings

  // Building Materials
  concreteFoundation: 0xc2c7cd, // Precast / poured foundation slab
  concreteColumns: 0xb5bbc2,    // Reinforced structural columns
  redBrick: 0xb75d46,          // Natural fired clay brick
  mortar: 0xe5e7eb,            // Mortar joint line
  timberTruss: 0x8a5932,       // Timber truss members
  roofTiles: 0x64748b,         // Architectural Slate Gray (#64748b)
  roofTilesSlate: 0x64748b,
  paintedWall: 0xf8fafc,       // Soft clean alabaster wall paint
  glassWindow: 0x6ca4b8,       // Reflective architectural glass tint
  woodDoor: 0x714b28,          // Natural warm teak/timber door
  scaffoldingSteel: 0x94a3b8,   // Galvanized steel scaffolding pipes
  scaffoldingPlank: 0xc68a27,   // Treated timber scaffold deck planks

  // Hardhats & Roles
  whiteHardhat: 0xf8fafc,
  yellowHardhat: 0xf59e0b,
  orangeHardhat: 0xf97316,
  greenHardhat: 0x10b981,
  blueHardhat: 0x2563eb,
  vestOrange: 0xf97316,
  vestYellow: 0xeab308,
  vestNavy: 0x1d4ed8,
  vestGreen: 0x16a34a,
  foremanHardhat: 0xea580c,
  skinTone: 0xf6d7b0,
  jeansPants: 0x2d3748,
  boots: 0x1f2937,

  // Status & FX
  selectionGlow: 0x38bdf8,
  defectPin: 0xef4444,
  successPin: 0x22c55e,
};

// Material & Geometry caches (marked shared so per-instance disposal never corrupts cached assets)
const matCache: Record<string, THREE.Material> = {};
const geoCache: Record<string, THREE.BufferGeometry> = {};

function getMat(key: string, create: () => THREE.Material): THREE.Material {
  if (!matCache[key]) {
    const m = create();
    m.userData = { ...(m.userData || {}), isSharedPrototypeAsset: true };
    matCache[key] = m;
  }
  return matCache[key];
}

function getGeo(key: string, create: () => THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geoCache[key]) {
    const g = create();
    g.userData = { ...(g.userData || {}), isSharedPrototypeAsset: true };
    geoCache[key] = g;
  }
  return geoCache[key];
}

// Helper to construct a straight beam between two 3D points
function createBeamBetweenPoints(
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  thickness: number,
  material: THREE.Material
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const length = dir.length();
  const geo = new THREE.BoxGeometry(thickness, thickness, Math.max(0.01, length));
  const mesh = new THREE.Mesh(geo, material);

  // Position at midpoint between p1 and p2
  mesh.position.addVectors(p1, p2).multiplyScalar(0.5);

  // Orient towards dir (Three.js BoxGeometry length is along Z axis)
  const norm = dir.clone().normalize();
  const defaultDir = new THREE.Vector3(0, 0, 1);
  if (Math.abs(norm.dot(defaultDir)) > 0.9999) {
    if (norm.z < 0) mesh.rotation.y = Math.PI;
  } else {
    mesh.quaternion.setFromUnitVectors(defaultDir, norm);
  }

  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Creates custom Hip / Gable roof mesh without arbitrary double-scaling.
 * Uses exact eave corner vertices and ridge endpoints for geometrically true slope.
 */
function createHipRoofMesh(
  baseW: number,
  baseD: number,
  overhang: number,
  roofH: number,
  roofBaseY: number,
  material: THREE.Material
): THREE.Mesh {
  const w = baseW + overhang * 2;
  const d = baseD + overhang * 2;
  const halfW = w / 2;
  const halfD = d / 2;
  // Half ridge length along X axis: short ridge for square houses, proportional for long rectangular houses
  const halfL = Math.max(0.3, (w - d * 0.75) / 2);

  // 4 Corner eaves vertices (Z > 0 is front, Z < 0 is back)
  const cFL = new THREE.Vector3(-halfW, roofBaseY, halfD);
  const cFR = new THREE.Vector3(halfW, roofBaseY, halfD);
  const cBR = new THREE.Vector3(halfW, roofBaseY, -halfD);
  const cBL = new THREE.Vector3(-halfW, roofBaseY, -halfD);

  // 2 Ridge endpoints at top
  const vRL = new THREE.Vector3(-halfL, roofBaseY + roofH, 0);
  const vRR = new THREE.Vector3(halfL, roofBaseY + roofH, 0);

  const vertices: number[] = [
    // Front slope (Trapezoid = 2 triangles)
    cFL.x, cFL.y, cFL.z,   cFR.x, cFR.y, cFR.z,   vRR.x, vRR.y, vRR.z,
    cFL.x, cFL.y, cFL.z,   vRR.x, vRR.y, vRR.z,   vRL.x, vRL.y, vRL.z,
    // Back slope (Trapezoid = 2 triangles)
    cBR.x, cBR.y, cBR.z,   cBL.x, cBL.y, cBL.z,   vRL.x, vRL.y, vRL.z,
    cBR.x, cBR.y, cBR.z,   vRL.x, vRL.y, vRL.z,   vRR.x, vRR.y, vRR.z,
    // Left hip triangle
    cBL.x, cBL.y, cBL.z,   cFL.x, cFL.y, cFL.z,   vRL.x, vRL.y, vRL.z,
    // Right hip triangle
    cFR.x, cFR.y, cFR.z,   cBR.x, cBR.y, cBR.z,   vRR.x, vRR.y, vRR.z,
    // Bottom ceiling (Flat quad = 2 triangles)
    cBL.x, cBL.y, cBL.z,   cBR.x, cBR.y, cBR.z,   cFR.x, cFR.y, cFR.z,
    cBL.x, cBL.y, cBL.z,   cFR.x, cFR.y, cFR.z,   cFL.x, cFL.y, cFL.z,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Creates geometrically accurate exposed steel roof truss framework (โครงสร้างหลังคา).
 * Rafters connect from eaves up to the central ridge without reversing or warping.
 */
function createRoofFramework(
  baseW: number,
  baseD: number,
  overhang: number,
  roofH: number,
  roofBaseY: number,
  steelMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'roof_truss_framework';

  const w = baseW + overhang * 2;
  const d = baseD + overhang * 2;
  const halfW = w / 2;
  const halfD = d / 2;
  const halfL = Math.max(0.3, (w - d * 0.75) / 2);

  const cFL = new THREE.Vector3(-halfW, roofBaseY, halfD);
  const cFR = new THREE.Vector3(halfW, roofBaseY, halfD);
  const cBR = new THREE.Vector3(halfW, roofBaseY, -halfD);
  const cBL = new THREE.Vector3(-halfW, roofBaseY, -halfD);

  const vRL = new THREE.Vector3(-halfL, roofBaseY + roofH, 0);
  const vRR = new THREE.Vector3(halfL, roofBaseY + roofH, 0);

  // 1. Main Ridge Beam (อกไก่เหล็ก)
  g.add(createBeamBetweenPoints(vRL, vRR, 0.12, steelMat));

  // 2. King Posts (ดั้งเหล็กรับสัน)
  g.add(createBeamBetweenPoints(new THREE.Vector3(-halfL, roofBaseY, 0), vRL, 0.1, steelMat));
  g.add(createBeamBetweenPoints(new THREE.Vector3(halfL, roofBaseY, 0), vRR, 0.1, steelMat));

  // 3. 4 Corner Hip Rafters (ตะเเข่สัน) - connect corner eaves to ridge ends
  g.add(createBeamBetweenPoints(cFL, vRL, 0.08, steelMat));
  g.add(createBeamBetweenPoints(cBL, vRL, 0.08, steelMat));
  g.add(createBeamBetweenPoints(cFR, vRR, 0.08, steelMat));
  g.add(createBeamBetweenPoints(cBR, vRR, 0.08, steelMat));

  // 4. Intermediate Common Rafters (จันทัน) - start at eaves and rise up to ridge
  const divisions = 4;
  for (let i = -divisions; i <= divisions; i++) {
    const frac = i / divisions;
    const x = frac * halfL;

    // Front rafter (from front eaves to ridge)
    const pFrontEaves = new THREE.Vector3(x, roofBaseY, halfD);
    const pRidge = new THREE.Vector3(x, roofBaseY + roofH, 0);
    g.add(createBeamBetweenPoints(pFrontEaves, pRidge, 0.07, steelMat));

    // Back rafter (from back eaves to ridge)
    const pBackEaves = new THREE.Vector3(x, roofBaseY, -halfD);
    g.add(createBeamBetweenPoints(pBackEaves, pRidge, 0.07, steelMat));
  }

  // 5. Purlins (แปเหล็ก) - horizontal members along slopes
  const purlinMat = getMat('purlinSteel', () => new THREE.MeshLambertMaterial({ color: 0x475569 }));
  const pFrontMid1 = new THREE.Vector3(-halfW * 0.85, roofBaseY + roofH * 0.5, halfD * 0.5);
  const pFrontMid2 = new THREE.Vector3(halfW * 0.85, roofBaseY + roofH * 0.5, halfD * 0.5);
  g.add(createBeamBetweenPoints(pFrontMid1, pFrontMid2, 0.05, purlinMat));

  const pBackMid1 = new THREE.Vector3(-halfW * 0.85, roofBaseY + roofH * 0.5, -halfD * 0.5);
  const pBackMid2 = new THREE.Vector3(halfW * 0.85, roofBaseY + roofH * 0.5, -halfD * 0.5);
  g.add(createBeamBetweenPoints(pBackMid1, pBackMid2, 0.05, purlinMat));

  return g;
}

/**
 * Builds the ground lawn tiles and stone curb borders for a plot parcel.
 * If individual grid cells are provided, generates exact boundary matching the 2D layout
 * (supporting L-shaped, narrow, or stepped parcels) with exterior-only stone curbs.
 */
export function buildPlotParcelMeshes(house: HousePlot): THREE.Object3D[] {
  const meshes: THREE.Object3D[] = [];
  const isLandscaped =
    house.hasGrassLandscaped !== undefined
      ? Boolean(house.hasGrassLandscaped)
      : house.currentStage === 'completed';

  const groundMat = isLandscaped
    ? getMat('plotLawn', () => new THREE.MeshLambertMaterial({ color: PALETTE.plotLawn }))
    : getMat('constructionSoil', () => new THREE.MeshLambertMaterial({ color: PALETTE.constructionSoil }));
  const groundMeshName = isLandscaped ? 'plot_lawn_mesh' : 'plot_soil_mesh';

  const curbMat =
    house.occupancyStatus === 'booked'
      ? getMat('curbBookedGold', () => new THREE.MeshLambertMaterial({ color: PALETTE.curbBookedGold }))
      : getMat('curbStone', () => new THREE.MeshLambertMaterial({ color: PALETTE.curbStone }));

  if (house.cells && house.cells.length > 0) {
    const cellSize = DEFAULT_CELL_SIZE;
    const cellKeySet = new Set(house.cells.map(c => `${c.x},${c.y}`));

    let sumGx = 0;
    let sumGy = 0;
    for (const c of house.cells) {
      sumGx += c.x;
      sumGy += c.y;
    }
    const avgGx = sumGx / house.cells.length;
    const avgGy = sumGy / house.cells.length;

    const curbThickness = 0.16;
    const curbHeight = 0.1;

    for (const cell of house.cells) {
      const relX = (cell.x - avgGx) * cellSize;
      const relZ = (cell.y - avgGy) * cellSize;

      const lawnGeo = new THREE.BoxGeometry(cellSize - 0.04, 0.15, cellSize - 0.04);
      const lawnMesh = new THREE.Mesh(lawnGeo, groundMat);
      lawnMesh.name = groundMeshName;
      lawnMesh.position.set(relX, 0.075, relZ);
      lawnMesh.receiveShadow = true;
      meshes.push(lawnMesh);

      // Curbs on exterior edges only
      const hasTop = cellKeySet.has(`${cell.x},${cell.y - 1}`);
      const hasBottom = cellKeySet.has(`${cell.x},${cell.y + 1}`);
      const hasLeft = cellKeySet.has(`${cell.x - 1},${cell.y}`);
      const hasRight = cellKeySet.has(`${cell.x + 1},${cell.y}`);

      if (!hasTop) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(cellSize, curbHeight, curbThickness), curbMat);
        c.position.set(relX, 0.05, relZ - cellSize / 2 + curbThickness / 2);
        c.receiveShadow = true;
        meshes.push(c);
      }
      if (!hasBottom) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(cellSize, curbHeight, curbThickness), curbMat);
        c.position.set(relX, 0.05, relZ + cellSize / 2 - curbThickness / 2);
        c.receiveShadow = true;
        meshes.push(c);
      }
      if (!hasLeft) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(curbThickness, curbHeight, cellSize), curbMat);
        c.position.set(relX - cellSize / 2 + curbThickness / 2, 0.05, relZ);
        c.receiveShadow = true;
        meshes.push(c);
      }
      if (!hasRight) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(curbThickness, curbHeight, cellSize), curbMat);
        c.position.set(relX + cellSize / 2 - curbThickness / 2, 0.05, relZ);
        c.receiveShadow = true;
        meshes.push(c);
      }
    }
  } else {
    // Fallback if no cell array (e.g. legacy test data)
    const w = house.width;
    const d = house.depth;
    const lawnGeo = new THREE.BoxGeometry(w, 0.15, d);
    const lawnMesh = new THREE.Mesh(lawnGeo, groundMat);
    lawnMesh.name = groundMeshName;
    lawnMesh.position.y = 0.075;
    lawnMesh.receiveShadow = true;
    meshes.push(lawnMesh);

    const curbGeo = new THREE.BoxGeometry(w + 0.3, 0.1, d + 0.3);
    const curbMesh = new THREE.Mesh(curbGeo, curbMat);
    curbMesh.position.y = 0.05;
    curbMesh.receiveShadow = true;
    meshes.push(curbMesh);
  }

  return meshes;
}

/**
 * Creates a clean low-poly parked sedan car (exact 0.5 world-unit/meter scale)
 * for transferred / handed-over / active rented houses.
 */
export function createParkedCarMesh(variant: 'owner' | 'tenant', seedKey: string): THREE.Group {
  const car = new THREE.Group();
  car.name = variant === 'tenant' ? 'parked_car_tenant' : 'parked_car_owner';

  // Pick realistic calm car paint based on variant & deterministic plot hash
  let hash = 0;
  for (let i = 0; i < seedKey.length; i++) hash = (hash * 31 + seedKey.charCodeAt(i)) | 0;
  const ownerColors = [0xf1f5f9, 0x334155, 0x1e3a5f, 0x94a3b8];
  const tenantColors = [0x0d9488, 0x0284c7, 0x38bdf8];
  const palette = variant === 'tenant' ? tenantColors : ownerColors;
  const bodyHex = palette[Math.abs(hash) % palette.length];

  const bodyMat = getMat(`car_body_${bodyHex}`, () => new THREE.MeshLambertMaterial({ color: bodyHex }));
  const glassMat = getMat('car_glass', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));
  const tireMat = getMat('car_tire', () => new THREE.MeshLambertMaterial({ color: 0x111827 }));
  const headMat = getMat('car_headlight', () => new THREE.MeshBasicMaterial({ color: 0xfef3c7 }));
  const tailMat = getMat('car_taillight', () => new THREE.MeshBasicMaterial({ color: 0xef4444 }));

  // Lower chassis
  const body = new THREE.Mesh(getGeo('car_chassis', () => new THREE.BoxGeometry(0.95, 0.34, 2.05)), bodyMat);
  body.position.set(0, 0.31, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  car.add(body);

  // Upper cabin
  const cabin = new THREE.Mesh(getGeo('car_cabin', () => new THREE.BoxGeometry(0.82, 0.28, 1.08)), glassMat);
  cabin.position.set(0, 0.6, -0.08);
  cabin.castShadow = true;
  car.add(cabin);

  // Roof cap
  const roof = new THREE.Mesh(getGeo('car_roof', () => new THREE.BoxGeometry(0.8, 0.05, 0.96)), bodyMat);
  roof.position.set(0, 0.75, -0.08);
  car.add(roof);

  // 4 wheels
  const wheelGeo = getGeo('car_wheel', () => new THREE.CylinderGeometry(0.15, 0.15, 0.12, 8));
  for (const [wx, wz] of [[-0.46, 0.6], [0.46, 0.6], [-0.46, -0.6], [0.46, -0.6]]) {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, 0.15, wz);
    car.add(w);
  }

  // Headlights (front +Z) & Taillights (rear -Z)
  const lampGeo = getGeo('car_lamp', () => new THREE.BoxGeometry(0.18, 0.08, 0.04));
  for (const lx of [-0.31, 0.31]) {
    const hl = new THREE.Mesh(lampGeo, headMat);
    hl.position.set(lx, 0.34, 1.03);
    car.add(hl);
    const tl = new THREE.Mesh(lampGeo, tailMat);
    tl.position.set(lx, 0.34, -1.03);
    car.add(tl);
  }

  return car;
}

/**
 * Creates a clean front-yard status sign board (Available / Booked / Rental Pending / Rented).
 */
export function createOccupancySignMesh(
  status: 'available' | 'booked' | 'rental_pending' | 'rented'
): THREE.Group {
  const g = new THREE.Group();
  g.name = `occupancy_sign_${status}`;

  const postMat = getMat('sign_post_dark', () => new THREE.MeshLambertMaterial({ color: 0x334155 }));
  const boardColors: Record<typeof status, number> = {
    available: 0x10b981,      // Emerald green (ว่าง/พร้อมขาย)
    booked: 0xf59e0b,         // Rich gold/amber (จองแล้ว)
    rental_pending: 0x06b6d4, // Cyan (จองเช่า)
    rented: 0x14b8a6          // Mint teal (บ้านเช่า)
  };
  const accentColors: Record<typeof status, number> = {
    available: 0xecfdf5,
    booked: 0xfef3c7,
    rental_pending: 0xecfeff,
    rented: 0xf0fdfa
  };

  const boardMat = getMat(`occ_board_${status}`, () => new THREE.MeshLambertMaterial({ color: boardColors[status] }));
  const faceMat = getMat(`occ_face_${status}`, () => new THREE.MeshBasicMaterial({ color: accentColors[status] }));

  // Support post
  const post = new THREE.Mesh(getGeo('occ_sign_post', () => new THREE.CylinderGeometry(0.035, 0.04, 0.95, 6)), postMat);
  post.position.y = 0.475;
  post.castShadow = true;
  g.add(post);

  // Sign frame
  const board = new THREE.Mesh(getGeo('occ_sign_board', () => new THREE.BoxGeometry(0.76, 0.44, 0.06)), boardMat);
  board.position.y = 0.92;
  board.castShadow = true;
  g.add(board);

  // Inner bright stripe badge
  const stripe = new THREE.Mesh(getGeo('occ_sign_stripe', () => new THREE.BoxGeometry(0.62, 0.14, 0.072)), faceMat);
  stripe.position.y = 0.96;
  g.add(stripe);

  // For booked plots, add a small golden pennant flag atop the sign so "Booked while building" stands out
  if (status === 'booked') {
    const pennant = new THREE.Mesh(getGeo('occ_booked_pennant', () => new THREE.ConeGeometry(0.13, 0.34, 4)), boardMat);
    pennant.rotation.z = -Math.PI / 2;
    pennant.position.set(0.18, 1.24, 0);
    g.add(pennant);
  }

  return g;
}

/**
 * Creates 2 orange reflective safety cones + small yellow warning A-frame board
 * for plots with an active punch-list, rework, or open defect repair plan.
 */
export function createPunchListConesMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'punch_list_cones';

  const coneOrangeMat = getMat('cone_orange', () => new THREE.MeshLambertMaterial({ color: 0xf97316 }));
  const coneStripeMat = getMat('cone_white_stripe', () => new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
  const coneBaseMat = getMat('cone_base_dark', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));
  const aFrameMat = getMat('aframe_yellow', () => new THREE.MeshLambertMaterial({ color: 0xfacc15 }));

  const buildCone = (x: number, z: number) => {
    const c = new THREE.Group();
    c.position.set(x, 0, z);
    const base = new THREE.Mesh(getGeo('cone_base', () => new THREE.BoxGeometry(0.28, 0.04, 0.28)), coneBaseMat);
    base.position.y = 0.02;
    c.add(base);
    const body = new THREE.Mesh(getGeo('cone_body', () => new THREE.ConeGeometry(0.11, 0.42, 8)), coneOrangeMat);
    body.position.y = 0.25;
    body.castShadow = true;
    c.add(body);
    const band = new THREE.Mesh(getGeo('cone_band', () => new THREE.CylinderGeometry(0.052, 0.075, 0.08, 8)), coneStripeMat);
    band.position.y = 0.27;
    c.add(band);
    return c;
  };

  g.add(buildCone(-0.32, 0.08));
  g.add(buildCone(0.32, -0.05));

  // Small warning A-frame board between the cones
  const panel1 = new THREE.Mesh(getGeo('aframe_panel', () => new THREE.BoxGeometry(0.26, 0.36, 0.025)), aFrameMat);
  panel1.position.set(0, 0.19, 0.06);
  panel1.rotation.x = -0.22;
  panel1.castShadow = true;
  g.add(panel1);

  const panel2 = new THREE.Mesh(getGeo('aframe_panel', () => new THREE.BoxGeometry(0.26, 0.36, 0.025)), aFrameMat);
  panel2.position.set(0, 0.19, -0.06);
  panel2.rotation.x = 0.22;
  g.add(panel2);

  return g;
}

/**
 * Attaches real-world plot lifecycle storytelling props (garden shrubs, occupancy signs,
 * parked resident/tenant car, warm porch glow, and punch-list/defect safety cones)
 * cleanly inside a house's buildingGroup so they rotate & translate with the house.
 */
export function attachPlotLifecycleProps(
  buildingGroup: THREE.Group,
  house: HousePlot,
  slabW: number,
  slabD: number
): void {
  const propsGroup = new THREE.Group();
  propsGroup.name = 'plot_lifecycle_props';

  const isLandscaped =
    house.hasGrassLandscaped !== undefined
      ? Boolean(house.hasGrassLandscaped)
      : house.currentStage === 'completed';

  // 1. Ornamental garden shrubs on landscaped plots (when grass is planted)
  if (isLandscaped) {
    const shrubMat = getMat('garden_shrub_leaf', () => new THREE.MeshLambertMaterial({ color: 0x2e7d32 }));
    const shrubLightMat = getMat('garden_shrub_light', () => new THREE.MeshLambertMaterial({ color: 0x4caf50 }));
    const shrubGeo = getGeo('garden_shrub_sphere', () => new THREE.DodecahedronGeometry(0.26, 0));

    const shrubSpots: Array<[number, number, number]> = [
      [slabW / 2 + 0.25, 0.28, slabD / 2 - 0.85],
      [slabW / 2 + 0.32, 0.22, -slabD / 2 + 0.7],
      [-slabW / 2 - 0.25, 0.26, -slabD / 2 + 0.65]
    ];
    shrubSpots.forEach(([sx, sy, sz], idx) => {
      const bush = new THREE.Mesh(shrubGeo, idx % 2 === 0 ? shrubMat : shrubLightMat);
      bush.name = 'plot_garden_shrub';
      bush.position.set(sx, sy, sz);
      bush.scale.set(1.1, 0.85, 1.05);
      bush.castShadow = true;
      propsGroup.add(bush);
    });
  }

  // 2. Sales / Rental / Transfer / Handover visual props
  const occ = house.occupancyStatus;
  if (occ === 'available' || occ === 'booked' || occ === 'rental_pending') {
    const sign = createOccupancySignMesh(occ);
    sign.position.set(-slabW / 2 - 0.2, 0.15, slabD / 2 + 0.35);
    propsGroup.add(sign);
  } else if (occ === 'transferred' || occ === 'handover' || occ === 'rented') {
    // Parked car in the left carport / front driveway area
    const car = createParkedCarMesh(occ === 'rented' ? 'tenant' : 'owner', house.id);
    car.position.set(-slabW * 0.26, 0.16, slabD / 2 + 0.15);
    propsGroup.add(car);

    // Warm porch welcome glow lantern near front entrance
    const lanternMat = getMat('porch_warm_glow', () => new THREE.MeshBasicMaterial({ color: 0xfde68a }));
    const lantern = new THREE.Mesh(getGeo('porch_lantern', () => new THREE.SphereGeometry(0.11, 8, 8)), lanternMat);
    lantern.name = 'porch_welcome_light';
    lantern.position.set(slabW * 0.22, 1.45, slabD / 2 + 0.08);
    propsGroup.add(lantern);

    // For active rental homes, keep a neat compact mint key sign beside driveway to distinguish from owned homes
    if (occ === 'rented') {
      const rentSign = createOccupancySignMesh('rented');
      rentSign.scale.setScalar(0.78);
      rentSign.position.set(-slabW / 2 - 0.22, 0.15, slabD / 2 + 0.45);
      propsGroup.add(rentSign);
    }

    // Front-yard mailbox on occupied (transferred / handover / rented) homes
    const hasCones = Boolean(house.defectCount > 0 || house.hasRework || house.hasPunchListPlan);
    const mailbox = createMailboxMesh(occ === 'rented' ? 'tenant' : 'owner');
    mailbox.position.set(hasCones ? slabW / 2 + 0.32 : slabW * 0.44, 0.15, slabD / 2 + 0.42);
    propsGroup.add(mailbox);

    // Subtle lived-in village life: deterministic casual resident (no hardhat/vest) or pet dog on calm occupied homes
    if (!hasCones) {
      let residentHash = 0;
      for (let i = 0; i < house.id.length; i++) {
        residentHash = (residentHash * 31 + house.id.charCodeAt(i)) | 0;
      }
      const absHash = Math.abs(residentHash);

      if (absHash % 2 === 0) {
        const resident = createCasualResidentMesh(house.id);
        resident.position.set(slabW * 0.22, 0.15, slabD / 2 + 0.48);
        resident.rotation.y = (absHash % 5 - 2) * 0.22;
        propsGroup.add(resident);
      }
      if (absHash % 3 === 0) {
        const dog = createResidentDogMesh(house.id);
        const homeX = slabW * 0.06;
        const homeZ = slabD / 2 + 0.62;
        dog.position.set(homeX, 0.15, homeZ);
        dog.rotation.y = 0.35;
        dog.userData = {
          ...(dog.userData || {}),
          homeX,
          homeZ,
          walkRadiusX: Math.min(0.52, slabW * 0.16),
          walkRadiusZ: 0.24,
          walkPhase: (absHash % 628) / 100
        };
        propsGroup.add(dog);
      }
    }
  }

  // 3. Punch-list / Defect / Rework safety cones (placed front-right so never clips parked car on left)
  const needsPunchListCones = Boolean(house.defectCount > 0 || house.hasRework || house.hasPunchListPlan);
  if (needsPunchListCones) {
    const cones = createPunchListConesMesh();
    cones.position.set(slabW * 0.32, 0.15, slabD / 2 + 0.45);
    propsGroup.add(cones);
  }

  // 3b. Stage-based active construction props (rebar/formwork, brick/cement pallet, or paint/ladder)
  // Automatically removed once house reaches completed stage (100%) or occupied status
  const isActivelyUnderConstruction =
    house.currentStage !== 'completed' &&
    house.overallProgress < 100 &&
    occ !== 'transferred' &&
    occ !== 'handover' &&
    occ !== 'rented';
  if (isActivelyUnderConstruction) {
    const siteProps = createConstructionSitePropsMesh(house.currentStage);
    if (siteProps) {
      // Place cleanly on front-right or side-right margin so never overlaps occupancy signs (left) or punch cones
      const propX = needsPunchListCones ? slabW / 2 + 0.34 : slabW * 0.32;
      const propZ = needsPunchListCones ? slabD * 0.12 : slabD / 2 + 0.38;
      siteProps.position.set(propX, 0.15, propZ);
      propsGroup.add(siteProps);
    }
  }

  // 4. Sample / Showcase House props: twin fluttering J-Flags + red welcome carpet
  if (house.isSampleHouse) {
    const sampleFlags = createSampleHouseFlagsMesh(slabW, slabD);
    propsGroup.add(sampleFlags);
  }

  // 5. Realistic Backyard & Side Utilities (AC outdoor condenser with spinning fan + water storage tank)
  const isOccupiedOrShowcase = Boolean(
    occ === 'transferred' || occ === 'handover' || occ === 'rented' || house.isSampleHouse
  );
  if (house.currentStage === 'completed' || isOccupiedOrShowcase) {
    const utilities = createBackyardUtilitiesMesh(slabW, slabD, isOccupiedOrShowcase);
    propsGroup.add(utilities);
  }

  // 6. Warm Interior Window Glow panels for Night Mode (ONLY on occupied / rented / sample homes)
  if (isOccupiedOrShowcase) {
    const nightWinMat = getMat('night_window_glow_mat', () => new THREE.MeshBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.86
    }));
    const nightWinGeo = getGeo('night_window_glow_geo', () => new THREE.BoxGeometry(0.68, 0.84, 0.04));
    const frontZ = slabD / 2 + 0.02;
    const spots: Array<[number, number, number]> = [
      [-slabW * 0.28, 1.38, frontZ],
      [slabW * 0.28, 1.38, frontZ]
    ];
    if (house.floorCount === 2) {
      spots.push([-slabW * 0.26, 3.65, frontZ], [slabW * 0.26, 3.65, frontZ]);
    }
    for (const [wx, wy, wz] of spots) {
      const glow = new THREE.Mesh(nightWinGeo, nightWinMat);
      glow.name = 'night_window_glow';
      glow.position.set(wx, wy, wz);
      glow.visible = false;
      propsGroup.add(glow);
    }
  }

  if (propsGroup.children.length > 0) {
    buildingGroup.add(propsGroup);
  }
}

/**
 * Creates neutral survey representation for house types with unspecified floor count (floor_count = null).
 * Never implies a 1-storey or 2-storey house. Displays clear land boundary pegs, outline, and stand.
 */
function createUnspecifiedHouseMesh(house: HousePlot, quality: GraphicQuality = 'medium'): THREE.Group {
  const group = new THREE.Group();
  group.name = `house_${house.id}_unspecified`;
  group.position.set(house.worldX, 0, house.worldZ);

  // 1. Plot Base & Curbs
  const parcelMeshes = buildPlotParcelMeshes(house);
  parcelMeshes.forEach(m => group.add(m));

  // 2. Building Subgroup for Placement (Offset & Rotation)
  const buildingGroup = new THREE.Group();
  buildingGroup.name = 'building_subgroup';
  buildingGroup.position.set(house.placementOffset?.x || 0, 0, house.placementOffset?.z || 0);
  buildingGroup.rotation.y = house.placementRotation ?? (house.rotation || 0);

  // Decoupled building size (from house_type, NOT plot size)
  const baseW = house.buildingWidth || house.width * 0.72;
  const baseD = house.buildingDepth || house.depth * 0.72;

  // Footprint Chalk / Foundation Outline
  const lineMat = getMat('outlinePeg', () => new THREE.MeshLambertMaterial({ color: 0xf59e0b }));
  const outlineGeo = new THREE.BoxGeometry(baseW, 0.04, baseD);
  const outline = new THREE.Mesh(outlineGeo, lineMat);
  outline.position.y = 0.16;
  buildingGroup.add(outline);

  // 4 Red-and-White Land Survey Boundary Pegs (หลักหมุดที่ดิน)
  const pegGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.45, 8);
  const pegMat = getMat('pegBody', () => new THREE.MeshLambertMaterial({ color: 0xffffff }));
  const capGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.12, 8);
  const capMat = getMat('pegCap', () => new THREE.MeshLambertMaterial({ color: 0xef4444 }));

  const halfX = baseW / 2;
  const halfZ = baseD / 2;
  const corners = [
    [-halfX, -halfZ], [halfX, -halfZ],
    [-halfX, halfZ], [halfX, halfZ]
  ];

  for (const [cx, cz] of corners) {
    const pegGroup = new THREE.Group();
    pegGroup.position.set(cx, 0.15, cz);

    const body = new THREE.Mesh(pegGeo, pegMat);
    body.position.y = 0.22;
    body.castShadow = true;
    pegGroup.add(body);

    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.y = 0.38;
    pegGroup.add(cap);

    buildingGroup.add(pegGroup);
  }

  // Center Surveyor Easel / Notice Stand
  const standGroup = new THREE.Group();
  standGroup.position.set(0, 0.15, 0);

  // Tripod Legs
  const legGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.4, 6);
  const legMat = getMat('tripod', () => new THREE.MeshLambertMaterial({ color: PALETTE.timberTruss }));

  const leg1 = new THREE.Mesh(legGeo, legMat);
  leg1.position.set(0, 0.65, 0.35);
  leg1.rotation.x = -0.28;
  standGroup.add(leg1);

  const leg2 = new THREE.Mesh(legGeo, legMat);
  leg2.position.set(-0.35, 0.65, -0.2);
  leg2.rotation.z = 0.25;
  leg2.rotation.x = 0.15;
  standGroup.add(leg2);

  const leg3 = new THREE.Mesh(legGeo, legMat);
  leg3.position.set(0.35, 0.65, -0.2);
  leg3.rotation.z = -0.25;
  leg3.rotation.x = 0.15;
  standGroup.add(leg3);

  // Notice Board: "ยังไม่ระบุจำนวนชั้น"
  const boardGeo = new THREE.BoxGeometry(2.0, 1.1, 0.08);
  const boardMat = getMat('noticeBoard', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));
  const board = new THREE.Mesh(boardGeo, boardMat);
  board.position.set(0, 1.25, 0);
  board.rotation.x = -0.15;
  board.castShadow = true;
  standGroup.add(board);

  // Inner Amber Accent / Warning icon badge
  const plateGeo = new THREE.BoxGeometry(1.7, 0.8, 0.02);
  const plateMat = getMat('amberPlate', () => new THREE.MeshLambertMaterial({
    color: 0xf59e0b,
    emissive: 0x78350f,
    emissiveIntensity: 0.3
  }));
  const plate = new THREE.Mesh(plateGeo, plateMat);
  plate.position.set(0, 1.25, 0.05);
  plate.rotation.x = -0.15;
  standGroup.add(plate);

  buildingGroup.add(standGroup);

  // Plot Sign Post
  const signGroup = createPlotSign(house.plotName);
  signGroup.position.set(baseW / 2 + 0.35, 0, baseD / 2 - 0.2);
  buildingGroup.add(signGroup);

  // Out-of-bounds warning indicator if placement is invalid
  if (house.isPlacementValid === false) {
    const warnGeo = new THREE.BoxGeometry(baseW + 0.6, 0.08, baseD + 0.6);
    const warnMat = getMat('placementViolation', () => new THREE.MeshLambertMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.65
    }));
    const warnMesh = new THREE.Mesh(warnGeo, warnMat);
    warnMesh.position.y = 0.2;
    buildingGroup.add(warnMesh);
  }

  group.add(buildingGroup);

  // Defect Alert Pin (if any)
  if (house.defectCount > 0) {
    const pinGroup = createDefectPin(house.defectCount);
    pinGroup.position.set(house.placementOffset?.x || 0, 2.2, house.placementOffset?.z || 0);
    group.add(pinGroup);
  }

  return group;
}


/**
 * Creates the entire 3D mesh representation for a house plot based on its stage and floor count.
 */
export function createHouseMesh(house: HousePlot, quality: GraphicQuality = 'medium'): THREE.Group {
  // Check if this plot is matched to an active 3D prototype model and its GLB template is loaded in cache
  const protoMatch = house.prototypeMatch;
  if (protoMatch?.matched && protoMatch.shouldRenderInScene && protoMatch.modelKey) {
    const prototypeInstance = clonePrototypeModelInstance(protoMatch.modelKey);
    if (prototypeInstance) {
      const group = new THREE.Group();
      group.name = `house_${house.id}`;
      group.position.set(house.worldX, 0, house.worldZ);

      // 1. Plot Base & Stone Curbs (Accurate Parcel Land)
      const parcelMeshes = buildPlotParcelMeshes(house);
      parcelMeshes.forEach(m => group.add(m));

      // 2. Building Subgroup for Placement (Offset & Rotation)
      const buildingGroup = new THREE.Group();
      buildingGroup.name = 'building_subgroup';
      buildingGroup.position.set(house.placementOffset?.x || 0, 0, house.placementOffset?.z || 0);
      buildingGroup.rotation.y = house.placementRotation ?? (house.rotation || 0);

      // 3. Mount cloned GLB prototype instance (with uniform architectural scale & preserved anchors)
      buildingGroup.add(prototypeInstance);

      const spec = PROTOTYPE_MODEL_SPECS[protoMatch.modelKey];
      const scaledSlabW = spec.rawSlabWidthM * spec.uniformWorldScale;
      const scaledSlabD = spec.rawSlabDepthM * spec.uniformWorldScale;

      // 4. Plot Number Sign Post
      const signGroup = createPlotSign(house.plotName);
      signGroup.position.set(scaledSlabW / 2 + 0.35, 0, scaledSlabD / 2 - 0.2);
      buildingGroup.add(signGroup);

      // 4b. Plot Lifecycle Props (garden shrubs, sales/rental signs, parked car, rework cones)
      attachPlotLifecycleProps(buildingGroup, house, scaledSlabW, scaledSlabD);

      // 5. Out-of-bounds / Oversize warning indicator if placement or parcel fit is invalid
      const warnGeo = new THREE.BoxGeometry(scaledSlabW + 0.6, 0.08, scaledSlabD + 0.6);
      const warnMat = getMat('placementViolation', () => new THREE.MeshLambertMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.65
      }));
      const warnMesh = new THREE.Mesh(warnGeo, warnMat);
      warnMesh.name = 'placement_warning_marker';
      warnMesh.position.y = 0.2;
      warnMesh.visible = house.isPlacementValid === false;
      buildingGroup.add(warnMesh);

      group.add(buildingGroup);

      // 6. Defect Alert Pin (if any)
      if (house.defectCount > 0) {
        const pinGroup = createDefectPin(house.defectCount);
        pinGroup.position.set(
          house.placementOffset?.x || 0,
          spec.floorCount === 2 ? 6.8 : 4.4,
          house.placementOffset?.z || 0
        );
        group.add(pinGroup);
      }

      group.userData = {
        ...group.userData,
        isPrototypeModelRendered: true,
        renderedPrototypeKey: protoMatch.modelKey,
        prototypeAssetPath: spec.assetPath
      };

      return group;
    }
  }

  // If floor_count is unspecified (null/undefined), use neutral non-misleading surveyor model
  if (house.floorCount !== 1 && house.floorCount !== 2) {
    return createUnspecifiedHouseMesh(house, quality);
  }

  const group = new THREE.Group();
  group.name = `house_${house.id}`;
  group.position.set(house.worldX, 0, house.worldZ);

  // 1. Plot Base & Stone Curbs (Accurate Parcel Land)
  const parcelMeshes = buildPlotParcelMeshes(house);
  parcelMeshes.forEach(m => group.add(m));

  // 2. Building Subgroup for Placement (Offset & Rotation)
  const buildingGroup = new THREE.Group();
  buildingGroup.name = 'building_subgroup';
  buildingGroup.position.set(house.placementOffset?.x || 0, 0, house.placementOffset?.z || 0);
  buildingGroup.rotation.y = house.placementRotation ?? (house.rotation || 0);

  // Decoupled building size (from house_type, NOT plot size)
  const baseW = house.buildingWidth || house.width * 0.72;
  const baseD = house.buildingDepth || house.depth * 0.72;
  const isTwoStorey = house.floorCount === 2;

  const stage = house.currentStage;

  // 3. Foundation Stage (ฐานราก / ตอม่อ / พื้นคอนกรีตชั้น 1)
  const slabH = 0.35;
  const slabGeo = new THREE.BoxGeometry(baseW, slabH, baseD);
  const slabMat = getMat('foundation', () => new THREE.MeshLambertMaterial({ color: PALETTE.concreteFoundation }));
  const slabMesh = new THREE.Mesh(slabGeo, slabMat);
  slabMesh.position.y = 0.15 + slabH / 2;
  slabMesh.castShadow = true;
  slabMesh.receiveShadow = true;
  buildingGroup.add(slabMesh);

  // If Foundation Stage: add excavated earth mound and column starter rebars (เหล็กต่อตอม่อ)
  if (stage === 'foundation') {
    const moundGeo = new THREE.BoxGeometry(baseW + 0.6, 0.12, baseD + 0.6);
    const moundMat = getMat('earthMound', () => new THREE.MeshLambertMaterial({ color: PALETTE.earthMound }));
    const moundMesh = new THREE.Mesh(moundGeo, moundMat);
    moundMesh.position.y = 0.06;
    moundMesh.receiveShadow = true;
    buildingGroup.add(moundMesh);
  }

  // 3. Structure Stage - 1st Floor (เสาและคาน ชั้น 1)
  const floor1H = 2.4;
  const colSize = 0.28;
  const colGeo = new THREE.BoxGeometry(colSize, floor1H, colSize);
  const colMat = getMat('columns', () => new THREE.MeshLambertMaterial({ color: PALETTE.concreteColumns }));

  const halfX = baseW / 2 - colSize / 2;
  const halfZ = baseD / 2 - colSize / 2;
  const colPositions = [
    [-halfX, -halfZ], [halfX, -halfZ],
    [-halfX, halfZ], [halfX, halfZ],
    [0, -halfZ], [0, halfZ]
  ];

  if (stage === 'foundation') {
    // Column Starter Rebars (เหล็กหนวดกุ้งต่อตอม่อ)
    const rebarMat = getMat('rebarSteel', () => new THREE.MeshLambertMaterial({ color: PALETTE.rebarSteel }));
    const rebarGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.65, 4);
    for (const [cx, cz] of colPositions) {
      for (const [rx, rz] of [[-0.06, -0.06], [0.06, -0.06], [-0.06, 0.06], [0.06, 0.06]]) {
        const rod = new THREE.Mesh(rebarGeo, rebarMat);
        rod.position.set(cx + rx, 0.15 + slabH + 0.65 / 2, cz + rz);
        rod.castShadow = true;
        buildingGroup.add(rod);
      }
    }
  } else {
    // 1st Floor Columns
    for (const [cx, cz] of colPositions) {
      const col = new THREE.Mesh(colGeo, colMat);
      col.position.set(cx, 0.15 + slabH + floor1H / 2, cz);
      col.castShadow = true;
      col.receiveShadow = true;
      buildingGroup.add(col);
    }

    // 1st Floor Perimeter Beams
    const beamLongGeo = new THREE.BoxGeometry(baseW, colSize, colSize);
    const beam1Top1 = new THREE.Mesh(beamLongGeo, colMat);
    beam1Top1.position.set(0, 0.15 + slabH + floor1H - colSize / 2, -halfZ);
    beam1Top1.castShadow = true;
    buildingGroup.add(beam1Top1);

    const beam1Top2 = new THREE.Mesh(beamLongGeo, colMat);
    beam1Top2.position.set(0, 0.15 + slabH + floor1H - colSize / 2, halfZ);
    beam1Top2.castShadow = true;
    buildingGroup.add(beam1Top2);

    const beamCrossGeo = new THREE.BoxGeometry(colSize, colSize, baseD);
    const beam1Side1 = new THREE.Mesh(beamCrossGeo, colMat);
    beam1Side1.position.set(-halfX, 0.15 + slabH + floor1H - colSize / 2, 0);
    beam1Side1.castShadow = true;
    buildingGroup.add(beam1Side1);

    const beam1Side2 = new THREE.Mesh(beamCrossGeo, colMat);
    beam1Side2.position.set(halfX, 0.15 + slabH + floor1H - colSize / 2, 0);
    beam1Side2.castShadow = true;
    buildingGroup.add(beam1Side2);

    // If 2-Storey: add real 2nd Floor Slab, 2nd Floor Columns, and 2nd Floor Beams!
    if (isTwoStorey) {
      const slab2Y = 0.15 + slabH + floor1H;
      const slab2H = 0.2;
      // Real 2nd Floor Concrete Floor Plate
      const floor2Geo = new THREE.BoxGeometry(baseW + 0.1, slab2H, baseD + 0.1);
      const floor2Mesh = new THREE.Mesh(floor2Geo, slabMat);
      floor2Mesh.name = 'second_floor_slab';
      floor2Mesh.position.set(0, slab2Y + slab2H / 2, 0);
      floor2Mesh.castShadow = true;
      floor2Mesh.receiveShadow = true;
      buildingGroup.add(floor2Mesh);

      // 2nd Floor Columns
      const floor2H = 2.4;
      const col2Geo = new THREE.BoxGeometry(colSize * 0.9, floor2H, colSize * 0.9);
      for (const [cx, cz] of colPositions) {
        const col2 = new THREE.Mesh(col2Geo, colMat);
        col2.position.set(cx, slab2Y + slab2H + floor2H / 2, cz);
        col2.castShadow = true;
        col2.receiveShadow = true;
        buildingGroup.add(col2);
      }

      // 2nd Floor Beams
      const beam2Top1 = new THREE.Mesh(beamLongGeo, colMat);
      beam2Top1.position.set(0, slab2Y + slab2H + floor2H - colSize / 2, -halfZ);
      beam2Top1.castShadow = true;
      buildingGroup.add(beam2Top1);

      const beam2Top2 = new THREE.Mesh(beamLongGeo, colMat);
      beam2Top2.position.set(0, slab2Y + slab2H + floor2H - colSize / 2, halfZ);
      beam2Top2.castShadow = true;
      buildingGroup.add(beam2Top2);

      const beam2Side1 = new THREE.Mesh(beamCrossGeo, colMat);
      beam2Side1.position.set(-halfX, slab2Y + slab2H + floor2H - colSize / 2, 0);
      beam2Side1.castShadow = true;
      buildingGroup.add(beam2Side1);

      const beam2Side2 = new THREE.Mesh(beamCrossGeo, colMat);
      beam2Side2.position.set(halfX, slab2Y + slab2H + floor2H - colSize / 2, 0);
      beam2Side2.castShadow = true;
      buildingGroup.add(beam2Side2);
    }
  }

  // 4. Masonry Stage (ผนังก่ออิฐ / ฉาบปูน)
  if (stage === 'masonry' || stage === 'roofing' || stage === 'finishing' || stage === 'completed') {
    const wall1H = 2.2;
    const isFinished = stage === 'finishing' || stage === 'completed';
    const wallMat = isFinished
      ? getMat('paintedWall', () => new THREE.MeshLambertMaterial({ color: PALETTE.paintedWall }))
      : getMat('brickWall', () => new THREE.MeshLambertMaterial({ color: PALETTE.redBrick }));

    // 1st Floor: Back wall
    const backWallGeo = new THREE.BoxGeometry(baseW - 0.5, wall1H, 0.2);
    const backWall1 = new THREE.Mesh(backWallGeo, wallMat);
    backWall1.position.set(0, 0.15 + slabH + wall1H / 2, -baseD / 2 + 0.15);
    backWall1.castShadow = true;
    buildingGroup.add(backWall1);

    // 1st Floor: Left wall
    const sideWallGeo = new THREE.BoxGeometry(0.2, wall1H, baseD - 0.5);
    const leftWall1 = new THREE.Mesh(sideWallGeo, wallMat);
    leftWall1.position.set(-baseW / 2 + 0.15, 0.15 + slabH + wall1H / 2, 0);
    leftWall1.castShadow = true;
    buildingGroup.add(leftWall1);

    // 1st Floor: Right wall
    const rightWall1 = new THREE.Mesh(sideWallGeo, wallMat);
    rightWall1.position.set(baseW / 2 - 0.15, 0.15 + slabH + wall1H / 2, 0);
    rightWall1.castShadow = true;
    buildingGroup.add(rightWall1);

    // 1st Floor: Front wall with door cutout
    const frontSecGeo = new THREE.BoxGeometry((baseW - 1.2) / 2, wall1H, 0.2);
    const frontLeft1 = new THREE.Mesh(frontSecGeo, wallMat);
    frontLeft1.position.set(-(baseW / 4), 0.15 + slabH + wall1H / 2, baseD / 2 - 0.15);
    frontLeft1.castShadow = true;
    buildingGroup.add(frontLeft1);

    const frontRight1 = new THREE.Mesh(frontSecGeo, wallMat);
    frontRight1.position.set(baseW / 4, 0.15 + slabH + wall1H / 2, baseD / 2 - 0.15);
    frontRight1.castShadow = true;
    buildingGroup.add(frontRight1);

    // If 2-Storey: build 2nd Floor Walls!
    if (isTwoStorey) {
      const slab2Y = 0.15 + slabH + floor1H + 0.2; // top of 2nd floor slab
      const wall2H = 2.2;

      const walls2Group = new THREE.Group();
      walls2Group.name = 'second_floor_walls';

      // 2nd Floor: Back wall
      const backWall2 = new THREE.Mesh(backWallGeo, wallMat);
      backWall2.position.set(0, slab2Y + wall2H / 2, -baseD / 2 + 0.15);
      backWall2.castShadow = true;
      walls2Group.add(backWall2);

      // 2nd Floor: Left wall
      const leftWall2 = new THREE.Mesh(sideWallGeo, wallMat);
      leftWall2.position.set(-baseW / 2 + 0.15, slab2Y + wall2H / 2, 0);
      leftWall2.castShadow = true;
      walls2Group.add(leftWall2);

      // 2nd Floor: Right wall
      const rightWall2 = new THREE.Mesh(sideWallGeo, wallMat);
      rightWall2.position.set(baseW / 2 - 0.15, slab2Y + wall2H / 2, 0);
      rightWall2.castShadow = true;
      walls2Group.add(rightWall2);

      // 2nd Floor: Front wall (with window voids)
      const frontLeft2 = new THREE.Mesh(frontSecGeo, wallMat);
      frontLeft2.position.set(-(baseW / 4), slab2Y + wall2H / 2, baseD / 2 - 0.15);
      frontLeft2.castShadow = true;
      walls2Group.add(frontLeft2);

      const frontRight2 = new THREE.Mesh(frontSecGeo, wallMat);
      frontRight2.position.set(baseW / 4, slab2Y + wall2H / 2, baseD / 2 - 0.15);
      frontRight2.castShadow = true;
      walls2Group.add(frontRight2);

      buildingGroup.add(walls2Group);
    }
  }

  // 5. Roofing Stage (โครงหลังคาเหล็ก และหลังคากระเบื้อง)
  // Compute true roof base level depending on 1 vs 2 storeys
  const roofBaseY = isTwoStorey
    ? 0.15 + slabH + floor1H + 0.2 + 2.4 // Above 2nd floor (~5.45m)
    : 0.15 + slabH + floor1H;             // Above 1st floor (~2.90m)

  const roofH = Math.max(1.4, Math.min(2.2, baseD * 0.32));
  const eavesOverhang = 0.45;

  if (stage === 'roofing' || stage === 'finishing' || stage === 'completed') {
    if (stage === 'roofing') {
      // Exposed Galvanized Steel Roof Truss Framework (จันทัน แป ดั้ง อกไก่)
      const steelMat = getMat('galvanizedSteel', () => new THREE.MeshLambertMaterial({
        color: PALETTE.scaffoldingSteel
      }));
      const trussFramework = createRoofFramework(baseW, baseD, eavesOverhang, roofH, roofBaseY, steelMat);
      buildingGroup.add(trussFramework);
    } else {
      // Completed Tiled Roof (Hip / Gable geometry without double scaling)
      // Honors custom roof color from house_types if defined, otherwise defaults to Slate Gray (#64748b)
      const customRoofColor = (house as any).roofColor;
      let roofColorHex = PALETTE.roofTiles;
      if (customRoofColor) {
        if (typeof customRoofColor === 'number') {
          roofColorHex = customRoofColor;
        } else if (typeof customRoofColor === 'string') {
          const parsed = parseInt(customRoofColor.replace('#', '0x'), 16);
          if (!isNaN(parsed)) roofColorHex = parsed;
        }
      }
      const matKey = customRoofColor ? `roofTiles_${customRoofColor}` : 'roofTiles_slate';
      const roofMat = getMat(matKey, () => new THREE.MeshLambertMaterial({ color: roofColorHex }));
      const tiledRoof = createHipRoofMesh(baseW, baseD, eavesOverhang, roofH, roofBaseY, roofMat);
      tiledRoof.name = 'hip_tiled_roof';
      buildingGroup.add(tiledRoof);
    }
  }

  // 6. Finishing Stage (ประตูไม้ หน้าต่างกระจก)
  if (stage === 'finishing' || stage === 'completed') {
    // 1st Floor Front Door
    const doorGeo = new THREE.BoxGeometry(0.8, 1.8, 0.08);
    const doorMat = getMat('woodDoor', () => new THREE.MeshLambertMaterial({ color: PALETTE.woodDoor }));
    const door = new THREE.Mesh(doorGeo, doorMat);
    door.position.set(0, 0.15 + slabH + 0.9, baseD / 2 - 0.1);
    buildingGroup.add(door);

    // Front Window glass
    const winGeo = new THREE.BoxGeometry(0.7, 0.9, 0.05);
    const winMat = getMat('glass', () => new THREE.MeshLambertMaterial({
      color: PALETTE.glassWindow,
      transparent: true,
      opacity: 0.85
    }));

    // 1st Floor Windows
    const win1 = new THREE.Mesh(winGeo, winMat);
    win1.position.set(-baseW / 3.2, 0.15 + slabH + 1.2, baseD / 2 - 0.1);
    buildingGroup.add(win1);

    const win2 = new THREE.Mesh(winGeo, winMat);
    win2.position.set(baseW / 3.2, 0.15 + slabH + 1.2, baseD / 2 - 0.1);
    buildingGroup.add(win2);

    // 2nd Floor Windows (if two-storey)
    if (isTwoStorey) {
      const slab2Y = 0.15 + slabH + floor1H + 0.2;
      const win2F1 = new THREE.Mesh(winGeo, winMat);
      win2F1.position.set(-baseW / 3.2, slab2Y + 1.2, baseD / 2 - 0.1);
      buildingGroup.add(win2F1);

      const win2F2 = new THREE.Mesh(winGeo, winMat);
      win2F2.position.set(baseW / 3.2, slab2Y + 1.2, baseD / 2 - 0.1);
      buildingGroup.add(win2F2);
    }

    // Concrete Entrance Step / Threshold (บันไดทางเข้าหน้าบ้าน)
    const stepGeo = new THREE.BoxGeometry(1.4, 0.14, 0.65);
    const stepMat = getMat('entranceStep', () => new THREE.MeshLambertMaterial({ color: PALETTE.concreteFoundation }));
    const stepMesh = new THREE.Mesh(stepGeo, stepMat);
    stepMesh.position.set(0, 0.15 + 0.07, baseD / 2 + 0.25);
    stepMesh.castShadow = true;
    stepMesh.receiveShadow = true;
    buildingGroup.add(stepMesh);
  }

  // 7. Plot Number Sign Post
  const signGroup = createPlotSign(house.plotName);
  signGroup.position.set(baseW / 2 + 0.35, 0, baseD / 2 - 0.2);
  buildingGroup.add(signGroup);

  // 8. Active Scaffolding (1-tier for 1-storey, 2-tier for 2-storey)
  if (stage === 'structure' || stage === 'masonry') {
    const scafHeight = isTwoStorey ? 5.2 : 2.6;
    const scaf = createScaffolding(baseW, scafHeight, isTwoStorey);
    scaf.position.set(0, 0.15 + slabH, -baseD / 2 - 0.35);
    buildingGroup.add(scaf);
  }

  // 9. Out-of-bounds warning indicator if placement is invalid
  if (house.isPlacementValid === false) {
    const warnGeo = new THREE.BoxGeometry(baseW + 0.6, 0.08, baseD + 0.6);
    const warnMat = getMat('placementViolation', () => new THREE.MeshLambertMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.65
    }));
    const warnMesh = new THREE.Mesh(warnGeo, warnMat);
    warnMesh.position.y = 0.2;
    buildingGroup.add(warnMesh);
  }

  // Plot Lifecycle Props (garden shrubs, sales/rental signs, parked car, rework cones)
  attachPlotLifecycleProps(buildingGroup, house, baseW, baseD);

  group.add(buildingGroup);

  // 10. Defect Alert Pin (height proportional to floor count)
  if (house.defectCount > 0) {
    const pinGroup = createDefectPin(house.defectCount);
    pinGroup.position.set(house.placementOffset?.x || 0, isTwoStorey ? 6.8 : 4.4, house.placementOffset?.z || 0);
    group.add(pinGroup);
  }

  return group;
}


/**
 * Creates seamless road network mesh strictly from 2D road grid cells using THREE.InstancedMesh
 * (reduces hundreds of road/curb/marking draw calls down to <= 5 GPU draw calls for 100-300 plot projects).
 * External kerbs only; connected adjacent road cells blend seamlessly without internal curbs.
 */
export function createRoadNetworkMesh(roadCells: GridCellInfo[], cellSize = DEFAULT_CELL_SIZE): THREE.Group {
  const group = new THREE.Group();
  group.name = 'road_network';
  if (!roadCells || roadCells.length === 0) return group;

  const roadMat = getMat('asphaltRoad', () => new THREE.MeshLambertMaterial({ color: PALETTE.asphaltRoad }));
  const curbMat = getMat('curbStone', () => new THREE.MeshLambertMaterial({ color: PALETTE.curbStone }));
  const markMat = getMat('roadMarking', () => new THREE.MeshLambertMaterial({ color: PALETTE.roadMarking }));

  const curbThickness = 0.15;
  const curbHeight = 0.06;

  const hCurbPos: Array<[number, number, number]> = [];
  const vCurbPos: Array<[number, number, number]> = [];
  const hMarkPos: Array<[number, number, number]> = [];
  const vMarkPos: Array<[number, number, number]> = [];

  const dummy = new THREE.Object3D();

  // 1. Batched Asphalt Road Tiles (1 Draw Call)
  const roadGeo = getGeo(`road_tile_${cellSize}`, () => new THREE.BoxGeometry(cellSize, 0.04, cellSize));
  const roadInst = new THREE.InstancedMesh(roadGeo, roadMat, roadCells.length);
  roadInst.name = 'road_asphalt_instanced';
  roadInst.receiveShadow = true;

  for (let i = 0; i < roadCells.length; i++) {
    const rc = roadCells[i];
    dummy.position.set(rc.worldX, 0.02, rc.worldZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    roadInst.setMatrixAt(i, dummy.matrix);

    const adj = rc.adj || { top: false, bottom: false, left: false, right: false };

    // Outer boundary kerbs only
    if (!adj.top) hCurbPos.push([rc.worldX, 0.05, rc.worldZ - cellSize / 2 + curbThickness / 2]);
    if (!adj.bottom) hCurbPos.push([rc.worldX, 0.05, rc.worldZ + cellSize / 2 - curbThickness / 2]);
    if (!adj.left) vCurbPos.push([rc.worldX - cellSize / 2 + curbThickness / 2, 0.05, rc.worldZ]);
    if (!adj.right) vCurbPos.push([rc.worldX + cellSize / 2 - curbThickness / 2, 0.05, rc.worldZ]);

    // Road dashed centerline markings for straight sections
    if (adj.left && adj.right && !adj.top && !adj.bottom) {
      hMarkPos.push([rc.worldX, 0.045, rc.worldZ]);
    } else if (adj.top && adj.bottom && !adj.left && !adj.right) {
      vMarkPos.push([rc.worldX, 0.045, rc.worldZ]);
    }
  }
  roadInst.instanceMatrix.needsUpdate = true;
  group.add(roadInst);

  const mountInstanced = (
    name: string,
    positions: Array<[number, number, number]>,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    receiveShadow: boolean
  ) => {
    if (positions.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, positions.length);
    inst.name = name;
    inst.receiveShadow = receiveShadow;
    for (let i = 0; i < positions.length; i++) {
      dummy.position.set(positions[i][0], positions[i][1], positions[i][2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  };

  mountInstanced(
    'road_curb_h_instanced',
    hCurbPos,
    getGeo(`road_curb_h_${cellSize}`, () => new THREE.BoxGeometry(cellSize, curbHeight, curbThickness)),
    curbMat,
    true
  );
  mountInstanced(
    'road_curb_v_instanced',
    vCurbPos,
    getGeo(`road_curb_v_${cellSize}`, () => new THREE.BoxGeometry(curbThickness, curbHeight, cellSize)),
    curbMat,
    true
  );
  mountInstanced(
    'road_mark_h_instanced',
    hMarkPos,
    getGeo(`road_mark_h_${cellSize}`, () => new THREE.BoxGeometry(cellSize * 0.6, 0.01, 0.12)),
    markMat,
    false
  );
  mountInstanced(
    'road_mark_v_instanced',
    vMarkPos,
    getGeo(`road_mark_v_${cellSize}`, () => new THREE.BoxGeometry(0.12, 0.01, cellSize * 0.6)),
    markMat,
    false
  );

  return group;
}


/**
 * Creates green park / garden mesh strictly on park cells with InstancedMesh turf tiles,
 * trees, benches, occasional seated park visitors, shrubs, and evening bollard lamps.
 */
export function createParkNetworkMesh(parkCells: GridCellInfo[], cellSize = DEFAULT_CELL_SIZE): THREE.Group {
  const group = new THREE.Group();
  group.name = 'park_network';
  if (!parkCells || parkCells.length === 0) return group;

  const parkMat = getMat('parkLawn', () => new THREE.MeshLambertMaterial({ color: 0x86efac }));
  const parkTileGeo = getGeo(`park_tile_geo_${cellSize}`, () => new THREE.BoxGeometry(cellSize - 0.04, 0.03, cellSize - 0.04));

  // Batched Park Lawn Tiles (1 Draw Call)
  const turfInst = new THREE.InstancedMesh(parkTileGeo, parkMat, parkCells.length);
  turfInst.name = 'park_turf_instanced';
  turfInst.receiveShadow = true;
  const dummy = new THREE.Object3D();

  let seatedCount = 0;

  for (let i = 0; i < parkCells.length; i++) {
    const pc = parkCells[i];
    dummy.position.set(pc.worldX, 0.015, pc.worldZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    turfInst.setMatrixAt(i, dummy.matrix);

    const pattern = Math.abs(pc.gx * 3 + pc.gy * 5) % 4;
    if (pattern === 0 || pattern === 2) {
      // Staggered decorative tree (sways gently in wind via env_tree)
      const treeScale = pattern === 0 ? 0.92 : 0.72;
      const tree = createLowPolyTree(pc.worldX - 0.45, pc.worldZ - 0.35, treeScale);
      group.add(tree);

      // Garden bollard lantern beside path (glows warm golden during evening/rain)
      if (pattern === 0) {
        const bollard = createParkBollardLampMesh();
        bollard.position.set(pc.worldX + 0.85, 0.03, pc.worldZ + 0.75);
        group.add(bollard);
      }
    } else if (pattern === 1) {
      // Wooden park bench + small shade tree behind it + occasional relaxed seated resident
      const bench = createParkBenchMesh();
      bench.position.set(pc.worldX, 0.03, pc.worldZ + 0.25);
      bench.rotation.y = pc.gx % 2 === 0 ? 0 : Math.PI / 2;
      if (seatedCount < 4) {
        const visitor = createSeatedParkVisitorMesh(`park_bench_${pc.gx}_${pc.gy}`);
        visitor.position.set(-0.2, 0.34, 0.04);
        bench.add(visitor);
        seatedCount++;
      }
      group.add(bench);

      const smallTree = createLowPolyTree(pc.worldX + 0.85, pc.worldZ - 0.8, 0.62);
      group.add(smallTree);
    } else {
      // Open lawn pocket with ornamental garden shrub + garden bollard lamp
      const shrubMat = getMat('garden_shrub_leaf', () => new THREE.MeshLambertMaterial({ color: 0x2e7d32 }));
      const shrubGeo = getGeo('garden_shrub_sphere', () => new THREE.DodecahedronGeometry(0.26, 0));
      const bush = new THREE.Mesh(shrubGeo, shrubMat);
      bush.name = 'plot_garden_shrub';
      bush.position.set(pc.worldX - 0.5, 0.24, pc.worldZ + 0.35);
      bush.scale.set(1.2, 0.85, 1.15);
      bush.castShadow = true;
      group.add(bush);

      const bollard = createParkBollardLampMesh();
      bollard.position.set(pc.worldX + 0.65, 0.03, pc.worldZ - 0.55);
      group.add(bollard);
    }
  }
  turfInst.instanceMatrix.needsUpdate = true;
  group.add(turfInst);

  return group;
}


/**
 * Creates neutral site compacted earth ground for unassigned cells within the project grid
 * using a single THREE.InstancedMesh (1 GPU draw call regardless of grid size).
 */
export function createUnassignedGroundMesh(unassignedCells: GridCellInfo[], cellSize = DEFAULT_CELL_SIZE): THREE.Group {
  const group = new THREE.Group();
  group.name = 'unassigned_ground';
  if (!unassignedCells || unassignedCells.length === 0) return group;

  const dirtMat = getMat('siteDirt', () => new THREE.MeshLambertMaterial({ color: PALETTE.dirtPath }));
  const dirtGeo = getGeo(`unassigned_dirt_${cellSize}`, () => new THREE.BoxGeometry(cellSize, 0.02, cellSize));
  const inst = new THREE.InstancedMesh(dirtGeo, dirtMat, unassignedCells.length);
  inst.name = 'unassigned_ground_instanced';
  inst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < unassignedCells.length; i++) {
    const uc = unassignedCells[i];
    dummy.position.set(uc.worldX, 0.01, uc.worldZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  group.add(inst);

  return group;
}


/**
 * Creates plot number sign post in front of property.
 */
function createPlotSign(plotName: string): THREE.Group {
  const g = new THREE.Group();
  const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.8, 6);
  const poleMat = getMat('pole', () => new THREE.MeshLambertMaterial({ color: 0x475569 }));
  const pole = new THREE.Mesh(poleGeo, poleMat);
  pole.position.y = 0.4;
  g.add(pole);

  const boardGeo = new THREE.BoxGeometry(0.6, 0.35, 0.06);
  const boardMat = getMat('signBoard', () => new THREE.MeshLambertMaterial({ color: 0xffffff }));
  const board = new THREE.Mesh(boardGeo, boardMat);
  board.position.y = 0.8;
  g.add(board);

  return g;
}

/**
 * Creates floating alert pin for open defects.
 */
function createDefectPin(defectCount: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'defect_pin';

  const coneGeo = new THREE.ConeGeometry(0.28, 0.55, 8);
  const coneMat = getMat('defectMat', () => new THREE.MeshLambertMaterial({
    color: PALETTE.defectPin,
    emissive: 0x991b1b,
    emissiveIntensity: 0.35
  }));
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.rotation.x = Math.PI;
  cone.position.y = 0.25;
  g.add(cone);

  const sphereGeo = new THREE.SphereGeometry(0.2, 8, 8);
  const sphere = new THREE.Mesh(sphereGeo, coneMat);
  sphere.position.y = 0.55;
  g.add(sphere);

  return g;
}

/**
 * Creates modular construction scaffolding.
 */
function createScaffolding(width: number, height: number, isTwoStorey: boolean = false): THREE.Group {
  const g = new THREE.Group();
  const poleGeo = new THREE.CylinderGeometry(0.035, 0.035, height, 6);
  const poleMat = getMat('scafPole', () => new THREE.MeshLambertMaterial({ color: PALETTE.scaffoldingSteel }));

  const p1 = new THREE.Mesh(poleGeo, poleMat);
  p1.position.set(-width / 2.5, height / 2, 0);
  p1.castShadow = true;
  g.add(p1);

  const p2 = new THREE.Mesh(poleGeo, poleMat);
  p2.position.set(width / 2.5, height / 2, 0);
  p2.castShadow = true;
  g.add(p2);

  // Planks
  const plankGeo = new THREE.BoxGeometry(width * 0.9, 0.06, 0.4);
  const plankMat = getMat('scafPlank', () => new THREE.MeshLambertMaterial({ color: PALETTE.scaffoldingPlank }));

  const plankLevels = isTwoStorey ? [0.25, 0.55, 0.85] : [0.45, 0.85];
  for (const lvl of plankLevels) {
    const plank = new THREE.Mesh(plankGeo, plankMat);
    plank.position.set(0, height * lvl, 0);
    plank.castShadow = true;
    g.add(plank);
  }

  return g;
}

function hashWorkerPhase(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return (Math.abs(h) % 628) / 100;
}

/**
 * Creates an articulated, trade-specific 3D Worker Mesh with waist, neck, shoulder, elbow,
 * and hip pivots, trade-accurate uniform, safety gear, hand tools, and ground props.
 * Uses shared cached geometries & materials for minimal GPU memory and 60fps smoothness.
 */
export function createCharacterMesh(char: SiteCharacter): THREE.Group {
  const root = new THREE.Group();
  root.name = `char_${char.id}`;
  root.position.set(char.x, 0, char.z);
  root.rotation.y = char.rotationY || 0;

  // Determine effective trade activity for uniform & tool loadout
  const effectiveActivity =
    char.simActivity === 'working_trowel' ||
    char.simActivity === 'working_hammer' ||
    char.simActivity === 'working_steel' ||
    char.simActivity === 'working_mep' ||
    char.simActivity === 'working_paint' ||
    char.simActivity === 'working_inspect'
      ? char.simActivity
      : resolveWorkActivityForTask(char.role, char.taskName, char.actionDetail);

  // Base scale (~1.72m stylized construction worker)
  const s = 0.5;
  root.scale.set(s, s, s);

  // Shared materials
  const skinMat = getMat('skin', () => new THREE.MeshLambertMaterial({ color: PALETTE.skinTone }));
  const bootsMat = getMat('boots', () => new THREE.MeshLambertMaterial({ color: PALETTE.boots }));
  const stripeMat = getMat('vestStripe', () => new THREE.MeshLambertMaterial({ color: 0xecfccb }));
  const beltMat = getMat('toolBelt', () => new THREE.MeshLambertMaterial({ color: 0x3b2f2f }));
  const darkMetalMat = getMat('darkMetal', () => new THREE.MeshLambertMaterial({ color: 0x334155 }));
  const brightSteelMat = getMat('brightSteel', () => new THREE.MeshLambertMaterial({ color: 0xcbd5e1 }));
  const woodMat = getMat('toolWood', () => new THREE.MeshLambertMaterial({ color: 0x9a6434 }));
  const gloveMat = getMat('workGlove', () => new THREE.MeshLambertMaterial({ color: 0x475569 }));

  // Trade-specific uniform colors & hardhat
  let shirtColor = 0x334155;
  let vestColor = PALETTE.vestOrange;
  let pantsColor = PALETTE.jeansPants;
  let hardhatColor = PALETTE.yellowHardhat;
  let hasVest = true;

  if (char.role === 'qc') {
    // QC Inspector: Emerald Green Hardhat + Emerald High-Vis Vest
    shirtColor = 0xe2e8f0;
    vestColor = PALETTE.vestGreen;
    pantsColor = 0x1e293b;
    hardhatColor = PALETTE.greenHardhat;
  } else if (char.role === 'engineer') {
    // Site Engineer: Pure White Hardhat + White Shirt + Royal Navy Vest
    shirtColor = 0xffffff;
    vestColor = PALETTE.vestNavy;
    pantsColor = 0x1e293b;
    hardhatColor = PALETTE.whiteHardhat;
  } else if (char.role === 'foreman') {
    // Foreman: High-Vis Safety Orange Hardhat + High-Vis Orange Vest
    shirtColor = 0x334155;
    vestColor = PALETTE.vestOrange;
    pantsColor = 0x1f2937;
    hardhatColor = PALETTE.foremanHardhat;
  } else if (effectiveActivity === 'working_inspect') {
    shirtColor = 0xe2e8f0;
    vestColor = 0x84cc16;
    pantsColor = 0x1e293b;
    hardhatColor = PALETTE.whiteHardhat;
  } else if (effectiveActivity === 'working_paint') {
    shirtColor = 0xf1f5f9; // Clean painter coveralls
    vestColor = 0xf8fafc;
    pantsColor = 0xe2e8f0;
    hardhatColor = PALETTE.whiteHardhat;
    hasVest = false;
  } else if (effectiveActivity === 'working_mep' || char.role === 'mep') {
    shirtColor = 0x1d4ed8; // Technician royal blue uniform
    vestColor = 0x2563eb;
    pantsColor = 0x1e3a5f;
    hardhatColor = PALETTE.blueHardhat;
  } else if (effectiveActivity === 'working_steel' || char.role === 'steel') {
    shirtColor = 0x7c2d12; // Heavy flame-resistant work shirt
    vestColor = 0xd97706;
    pantsColor = 0x1f2937;
    hardhatColor = PALETTE.yellowHardhat;
  } else if (effectiveActivity === 'working_hammer' || char.role === 'carpenter') {
    shirtColor = 0x475569;
    vestColor = PALETTE.vestYellow;
    pantsColor = 0x374151;
    hardhatColor = PALETTE.yellowHardhat;
  } else {
    // Masonry / Plastering
    shirtColor = 0x475569;
    vestColor = PALETTE.vestOrange;
    pantsColor = PALETTE.jeansPants;
    hardhatColor = PALETTE.orangeHardhat;
  }

  const shirtMat = getMat(`shirt_${shirtColor}`, () => new THREE.MeshLambertMaterial({ color: shirtColor }));
  const vestMat = getMat(`vest_${vestColor}`, () => new THREE.MeshLambertMaterial({ color: vestColor }));
  const pantsMat = getMat(`pants_${pantsColor}`, () => new THREE.MeshLambertMaterial({ color: pantsColor }));
  const helmetMat = getMat(`helmet_${hardhatColor}`, () => new THREE.MeshLambertMaterial({ color: hardhatColor }));

  // =========================================================================
  // 1. LEGS (Hip Pivots + Work Boots)
  // =========================================================================
  const legGeo = getGeo('char_leg', () => new THREE.BoxGeometry(0.19, 0.72, 0.2));
  const bootGeo = getGeo('char_boot', () => new THREE.BoxGeometry(0.21, 0.16, 0.28));

  const buildLeg = (name: string, xPos: number) => {
    const pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(xPos, 0.88, 0);

    const leg = new THREE.Mesh(legGeo, pantsMat);
    leg.position.y = -0.36;
    leg.castShadow = true;
    pivot.add(leg);

    const boot = new THREE.Mesh(bootGeo, bootsMat);
    boot.position.set(0, -0.8, 0.04);
    boot.castShadow = true;
    pivot.add(boot);

    return pivot;
  };

  root.add(buildLeg('leftLeg', -0.15));
  root.add(buildLeg('rightLeg', 0.15));

  // =========================================================================
  // 2. UPPER BODY GROUP (Waist Pivot for leaning, crouching, twisting)
  // =========================================================================
  const upperBody = new THREE.Group();
  upperBody.name = 'upperBody';
  upperBody.position.set(0, 0.88, 0);

  // Torso & Vest
  const torsoGeo = getGeo('char_torso', () => new THREE.BoxGeometry(0.54, 0.68, 0.3));
  const torso = new THREE.Mesh(torsoGeo, hasVest ? vestMat : shirtMat);
  torso.position.y = 0.36;
  torso.castShadow = true;
  upperBody.add(torso);

  // Reflective Neon Safety Stripes on Vest
  if (hasVest) {
    const stripeHGeo = getGeo('char_stripe_h', () => new THREE.BoxGeometry(0.56, 0.055, 0.32));
    const stripe1 = new THREE.Mesh(stripeHGeo, stripeMat);
    stripe1.position.y = 0.24;
    upperBody.add(stripe1);

    const stripe2 = new THREE.Mesh(stripeHGeo, stripeMat);
    stripe2.position.y = 0.44;
    upperBody.add(stripe2);
  }

  // Utility Belt
  const beltGeo = getGeo('char_belt', () => new THREE.BoxGeometry(0.56, 0.09, 0.33));
  const belt = new THREE.Mesh(beltGeo, beltMat);
  belt.position.y = 0.05;
  upperBody.add(belt);

  // =========================================================================
  // 3. HEAD & SAFETY HELMET (Neck Pivot for scanning / nodding)
  // =========================================================================
  const headGroup = new THREE.Group();
  headGroup.name = 'headGroup';
  headGroup.position.set(0, 0.72, 0);

  const headGeo = getGeo('char_head', () => new THREE.BoxGeometry(0.32, 0.34, 0.32));
  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.y = 0.18;
  head.castShadow = true;
  headGroup.add(head);

  // Subtle facial orientation cue (eyes/visor brow on +Z front face)
  const eyeGeo = getGeo('char_eye', () => new THREE.BoxGeometry(0.05, 0.04, 0.02));
  const eyeMat = getMat('charEye', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.07, 0.2, 0.165);
  headGroup.add(leftEye);
  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.07, 0.2, 0.165);
  headGroup.add(rightEye);

  // Domed Safety Hardhat + Front Brim
  const helmetGeo = getGeo('char_helmet_dome', () => new THREE.CylinderGeometry(0.19, 0.24, 0.19, 8));
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.position.y = 0.38;
  helmet.castShadow = true;
  headGroup.add(helmet);

  const brimGeo = getGeo('char_helmet_brim', () => new THREE.BoxGeometry(0.38, 0.04, 0.44));
  const brim = new THREE.Mesh(brimGeo, helmetMat);
  brim.position.set(0, 0.3, 0.05);
  headGroup.add(brim);

  // Welding / Safety Goggles on Steel & MEP workers
  if (effectiveActivity === 'working_steel' || effectiveActivity === 'working_mep') {
    const visorGeo = getGeo('char_visor', () => new THREE.BoxGeometry(0.28, 0.1, 0.05));
    const visorMat = getMat('visorDark', () => new THREE.MeshLambertMaterial({ color: 0x0f172a }));
    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0, 0.22, 0.175);
    headGroup.add(visor);
  }

  upperBody.add(headGroup);

  // =========================================================================
  // 4. ARTICULATED ARMS (Shoulder + Forearm Elbow Pivots + Trade Tools)
  // =========================================================================
  const upperArmGeo = getGeo('char_upper_arm', () => new THREE.BoxGeometry(0.16, 0.34, 0.16));
  const forearmGeo = getGeo('char_forearm', () => new THREE.BoxGeometry(0.14, 0.32, 0.14));
  const handGeo = getGeo('char_hand', () => new THREE.BoxGeometry(0.13, 0.11, 0.13));

  const buildArm = (shoulderName: string, forearmName: string, xPos: number) => {
    const shoulder = new THREE.Group();
    shoulder.name = shoulderName;
    shoulder.position.set(xPos, 0.64, 0);

    const upper = new THREE.Mesh(upperArmGeo, shirtMat);
    upper.position.y = -0.17;
    upper.castShadow = true;
    shoulder.add(upper);

    const forearm = new THREE.Group();
    forearm.name = forearmName;
    forearm.position.set(0, -0.32, 0);

    const lower = new THREE.Mesh(forearmGeo, effectiveActivity === 'working_paint' ? shirtMat : skinMat);
    lower.position.y = -0.15;
    lower.castShadow = true;
    forearm.add(lower);

    const hand = new THREE.Mesh(handGeo, effectiveActivity === 'working_steel' ? gloveMat : skinMat);
    hand.position.y = -0.32;
    forearm.add(hand);

    shoulder.add(forearm);
    return { shoulder, forearm };
  };

  const leftArmRig = buildArm('leftArm', 'leftForearm', -0.35);
  const rightArmRig = buildArm('rightArm', 'rightForearm', 0.35);

  // =========================================================================
  // 5. TRADE-SPECIFIC HAND TOOLS & GROUND WORK PROPS
  // =========================================================================
  const groundProp = new THREE.Group();
  groundProp.name = 'groundProp';

  if (effectiveActivity === 'working_trowel') {
    // Left hand: Square Steel Mortar Hawk (เกรียงถาดปูน) + Wet Mortar Mound
    const hawkBoard = new THREE.Mesh(
      getGeo('tool_hawk', () => new THREE.BoxGeometry(0.32, 0.03, 0.32)),
      brightSteelMat
    );
    hawkBoard.position.set(0, -0.32, 0.16);
    leftArmRig.forearm.add(hawkBoard);

    const mortarMound = new THREE.Mesh(
      getGeo('tool_mortar', () => new THREE.BoxGeometry(0.2, 0.08, 0.2)),
      getMat('wetMortar', () => new THREE.MeshLambertMaterial({ color: 0x94a3b8 }))
    );
    mortarMound.position.set(0, -0.27, 0.16);
    leftArmRig.forearm.add(mortarMound);

    // Right hand: Wooden-Handle Steel Trowel (เกรียงฉาบปูน)
    const trowelHandle = new THREE.Mesh(
      getGeo('tool_trowel_h', () => new THREE.CylinderGeometry(0.025, 0.025, 0.16, 6)),
      woodMat
    );
    trowelHandle.rotation.x = Math.PI / 2;
    trowelHandle.position.set(0, -0.33, 0.1);
    rightArmRig.forearm.add(trowelHandle);

    const trowelBlade = new THREE.Mesh(
      getGeo('tool_trowel_b', () => new THREE.BoxGeometry(0.14, 0.025, 0.24)),
      brightSteelMat
    );
    trowelBlade.position.set(0, -0.33, 0.28);
    rightArmRig.forearm.add(trowelBlade);

    // Ground Prop: Black Mortar Bucket + Mini Red Brick Stack
    const bucket = new THREE.Mesh(
      getGeo('prop_bucket', () => new THREE.CylinderGeometry(0.24, 0.19, 0.34, 8)),
      darkMetalMat
    );
    bucket.position.set(-0.62, 0.17, 0.35);
    bucket.castShadow = true;
    groundProp.add(bucket);

    const brickMat = getMat('propBrick', () => new THREE.MeshLambertMaterial({ color: PALETTE.redBrick }));
    const brickGeo = getGeo('prop_brick', () => new THREE.BoxGeometry(0.26, 0.1, 0.14));
    const b1 = new THREE.Mesh(brickGeo, brickMat);
    b1.position.set(0.58, 0.05, 0.38);
    groundProp.add(b1);
    const b2 = new THREE.Mesh(brickGeo, brickMat);
    b2.position.set(0.62, 0.15, 0.36);
    b2.rotation.y = 0.25;
    groundProp.add(b2);
  } else if (effectiveActivity === 'working_hammer') {
    // Right hand: Real Claw Hammer (ค้อนหงอน - handle + perpendicular steel head)
    const hammerHandle = new THREE.Mesh(
      getGeo('tool_hammer_h', () => new THREE.CylinderGeometry(0.026, 0.028, 0.44, 6)),
      woodMat
    );
    hammerHandle.rotation.x = Math.PI / 2;
    hammerHandle.position.set(0, -0.33, 0.2);
    rightArmRig.forearm.add(hammerHandle);

    const hammerHead = new THREE.Mesh(
      getGeo('tool_hammer_head', () => new THREE.BoxGeometry(0.09, 0.24, 0.09)),
      darkMetalMat
    );
    hammerHead.position.set(0, -0.33, 0.42);
    rightArmRig.forearm.add(hammerHead);

    // Left hand: Timber Formwork Stud / Spirit Level
    const timberPiece = new THREE.Mesh(
      getGeo('tool_timber', () => new THREE.BoxGeometry(0.09, 0.1, 0.65)),
      getMat('propTimber', () => new THREE.MeshLambertMaterial({ color: 0xd99b52 }))
    );
    timberPiece.position.set(0.08, -0.33, 0.24);
    leftArmRig.forearm.add(timberPiece);

    // Ground Prop: Timber Stack
    const plankGeo = getGeo('prop_plank', () => new THREE.BoxGeometry(0.85, 0.08, 0.22));
    const plank = new THREE.Mesh(plankGeo, woodMat);
    plank.position.set(0.55, 0.04, 0.45);
    plank.rotation.y = 0.3;
    groundProp.add(plank);
  } else if (effectiveActivity === 'working_steel') {
    // Right hand: Welding Electrode Holder / Rebar Pliers + Pulsing Spark Node
    const torchBody = new THREE.Mesh(
      getGeo('tool_torch', () => new THREE.CylinderGeometry(0.03, 0.04, 0.38, 6)),
      darkMetalMat
    );
    torchBody.rotation.x = Math.PI / 2;
    torchBody.position.set(0, -0.33, 0.2);
    rightArmRig.forearm.add(torchBody);

    const spark = new THREE.Mesh(
      getGeo('tool_spark', () => new THREE.OctahedronGeometry(0.11, 0)),
      getMat('weldSpark', () =>
        new THREE.MeshBasicMaterial({
          color: 0xfef08a
        })
      )
    );
    spark.name = 'workSpark';
    spark.position.set(0, -0.33, 0.44);
    spark.visible = false;
    rightArmRig.forearm.add(spark);

    // Left hand: Rebar Rod / Guard
    const rebarHand = new THREE.Mesh(
      getGeo('tool_rebar_h', () => new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6)),
      darkMetalMat
    );
    rebarHand.rotation.z = Math.PI / 2;
    rebarHand.position.set(0.12, -0.33, 0.22);
    leftArmRig.forearm.add(rebarHand);

    // Ground Prop: Rebar Bundle
    const rebarBundle = new THREE.Mesh(
      getGeo('prop_rebar', () => new THREE.CylinderGeometry(0.07, 0.07, 1.0, 6)),
      darkMetalMat
    );
    rebarBundle.rotation.z = Math.PI / 2;
    rebarBundle.position.set(0.1, 0.07, 0.56);
    groundProp.add(rebarBundle);
  } else if (effectiveActivity === 'working_mep') {
    // Right hand: Cordless Power Drill (สว่านไร้สาย)
    const drillGrip = new THREE.Mesh(
      getGeo('tool_drill_g', () => new THREE.BoxGeometry(0.07, 0.16, 0.08)),
      getMat('drillBody', () => new THREE.MeshLambertMaterial({ color: 0x0284c7 }))
    );
    drillGrip.position.set(0, -0.33, 0.08);
    rightArmRig.forearm.add(drillGrip);

    const drillMotor = new THREE.Mesh(
      getGeo('tool_drill_m', () => new THREE.BoxGeometry(0.09, 0.11, 0.24)),
      getMat('drillBody', () => new THREE.MeshLambertMaterial({ color: 0x0284c7 }))
    );
    drillMotor.position.set(0, -0.26, 0.15);
    rightArmRig.forearm.add(drillMotor);

    const drillBit = new THREE.Mesh(
      getGeo('tool_drill_b', () => new THREE.CylinderGeometry(0.015, 0.015, 0.18, 6)),
      brightSteelMat
    );
    drillBit.rotation.x = Math.PI / 2;
    drillBit.position.set(0, -0.26, 0.34);
    rightArmRig.forearm.add(drillBit);

    // Left hand: Yellow Electrical Conduit / Pipe
    const pipe = new THREE.Mesh(
      getGeo('tool_pipe', () => new THREE.CylinderGeometry(0.03, 0.03, 0.85, 6)),
      getMat('conduitYellow', () => new THREE.MeshLambertMaterial({ color: 0xeab308 }))
    );
    pipe.position.set(0, -0.22, 0.2);
    leftArmRig.forearm.add(pipe);

    // Ground Prop: Red Technician Toolbox
    const toolbox = new THREE.Mesh(
      getGeo('prop_toolbox', () => new THREE.BoxGeometry(0.42, 0.24, 0.24)),
      getMat('toolboxRed', () => new THREE.MeshLambertMaterial({ color: 0xdc2626 }))
    );
    toolbox.position.set(0.55, 0.12, 0.35);
    toolbox.castShadow = true;
    groundProp.add(toolbox);
  } else if (effectiveActivity === 'working_paint') {
    // Right hand (guided by both hands): Long Extension-Pole Paint Roller (ลูกกลิ้งทาสีด้ามยาว)
    const pole = new THREE.Mesh(
      getGeo('tool_roller_pole', () => new THREE.CylinderGeometry(0.024, 0.024, 1.35, 6)),
      brightSteelMat
    );
    pole.position.set(-0.12, 0.1, 0.28);
    pole.rotation.x = 0.22;
    rightArmRig.forearm.add(pole);

    const rollerHead = new THREE.Mesh(
      getGeo('tool_roller_head', () => new THREE.CylinderGeometry(0.075, 0.075, 0.36, 8)),
      getMat('paintRoller', () => new THREE.MeshLambertMaterial({ color: 0xfefce8 }))
    );
    rollerHead.rotation.z = Math.PI / 2;
    rollerHead.position.set(-0.12, 0.78, 0.44);
    rightArmRig.forearm.add(rollerHead);

    // Ground Prop: White Paint Bucket with Rim
    const paintBucket = new THREE.Mesh(
      getGeo('prop_paint_bucket', () => new THREE.CylinderGeometry(0.22, 0.2, 0.34, 8)),
      getMat('paintBucketMat', () => new THREE.MeshLambertMaterial({ color: 0xf8fafc }))
    );
    paintBucket.position.set(-0.55, 0.17, 0.38);
    paintBucket.castShadow = true;
    groundProp.add(paintBucket);

    const paintRim = new THREE.Mesh(
      getGeo('prop_paint_rim', () => new THREE.CylinderGeometry(0.23, 0.23, 0.06, 8)),
      getMat('paintRimMat', () => new THREE.MeshLambertMaterial({ color: 0x38bdf8 }))
    );
    paintRim.position.set(-0.55, 0.31, 0.38);
    groundProp.add(paintRim);
  } else {
    // Inspection (QC / Engineer / Foreman): Detailed Clipboard/Tablet in left hand + Pen in right hand
    const board = new THREE.Mesh(
      getGeo('tool_clip_board', () => new THREE.BoxGeometry(0.32, 0.42, 0.035)),
      char.role === 'engineer' ? darkMetalMat : woodMat
    );
    board.position.set(0.04, -0.32, 0.2);
    board.rotation.x = -0.55;
    leftArmRig.forearm.add(board);

    const sheet = new THREE.Mesh(
      getGeo('tool_clip_sheet', () => new THREE.BoxGeometry(0.26, 0.34, 0.015)),
      getMat(char.role === 'engineer' ? 'tabletScreen' : 'clipboard', () =>
        new THREE.MeshLambertMaterial({ color: char.role === 'engineer' ? 0xbae6fd : 0xffffff })
      )
    );
    sheet.position.set(0.04, -0.31, 0.225);
    sheet.rotation.x = -0.55;
    leftArmRig.forearm.add(sheet);

    const pen = new THREE.Mesh(
      getGeo('tool_pen', () => new THREE.CylinderGeometry(0.016, 0.012, 0.22, 6)),
      darkMetalMat
    );
    pen.rotation.x = Math.PI / 2;
    pen.position.set(0, -0.32, 0.16);
    rightArmRig.forearm.add(pen);

    // Role-specific distinguishing gear:
    // Site Engineer carries a rolled white blueprint tube at back/hip
    if (char.role === 'engineer') {
      const blueprint = new THREE.Mesh(
        getGeo('tool_blueprint_roll', () => new THREE.CylinderGeometry(0.045, 0.045, 0.56, 8)),
        getMat('blueprintWhite', () => new THREE.MeshLambertMaterial({ color: 0xf8fafc }))
      );
      blueprint.name = 'engineer_blueprint_roll';
      blueprint.rotation.z = 0.35;
      blueprint.position.set(0.24, 0.22, -0.18);
      upperBody.add(blueprint);
    }

    // Foreman carries a walkie-talkie radio with antenna clipped on chest/shoulder
    if (char.role === 'foreman') {
      const radioBody = new THREE.Mesh(
        getGeo('tool_radio_body', () => new THREE.BoxGeometry(0.075, 0.16, 0.05)),
        darkMetalMat
      );
      radioBody.name = 'foreman_walkie_talkie';
      radioBody.position.set(-0.2, 0.36, 0.18);
      upperBody.add(radioBody);

      const antenna = new THREE.Mesh(
        getGeo('tool_radio_antenna', () => new THREE.CylinderGeometry(0.008, 0.008, 0.18, 5)),
        darkMetalMat
      );
      antenna.position.set(-0.2, 0.52, 0.18);
      upperBody.add(antenna);
    }
  }

  upperBody.add(leftArmRig.shoulder);
  upperBody.add(rightArmRig.shoulder);
  root.add(upperBody);

  if (groundProp.children.length > 0) {
    root.add(groundProp);
  }

  // 6. Lightweight Pooled Micro Work FX (shared geometry & material, zero shadows, LOD-gated)
  const workFxGroup = new THREE.Group();
  workFxGroup.name = 'work_fx_group';
  workFxGroup.visible = false;

  if (effectiveActivity === 'working_steel') {
    const sparkGeo = getGeo('fx_spark_octa', () => new THREE.OctahedronGeometry(0.045, 0));
    const sparkGoldMat = getMat('fx_spark_gold', () => new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    const sparkOrangeMat = getMat('fx_spark_orange', () => new THREE.MeshBasicMaterial({ color: 0xf97316 }));
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Mesh(sparkGeo, i % 2 === 0 ? sparkGoldMat : sparkOrangeMat);
      p.name = `fx_spark_${i}`;
      workFxGroup.add(p);
    }
  } else if (effectiveActivity === 'working_trowel' || effectiveActivity === 'working_hammer') {
    const dustGeo = getGeo('fx_dust_octa', () => new THREE.OctahedronGeometry(0.055, 0));
    const dustMat = getMat('fx_dust_light', () => new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.72 }));
    const sawdustMat = getMat('fx_dust_warm', () => new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.75 }));
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Mesh(dustGeo, effectiveActivity === 'working_hammer' ? sawdustMat : dustMat);
      p.name = `fx_dust_${i}`;
      workFxGroup.add(p);
    }
  } else if (effectiveActivity === 'working_paint') {
    const mistGeo = getGeo('fx_paint_dot', () => new THREE.OctahedronGeometry(0.042, 0));
    const mistMat = getMat('fx_paint_mist', () => new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.8 }));
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Mesh(mistGeo, mistMat);
      p.name = `fx_paint_${i}`;
      workFxGroup.add(p);
    }
  } else if (effectiveActivity === 'working_mep') {
    const pipGeo = getGeo('fx_mep_pip', () => new THREE.OctahedronGeometry(0.042, 0));
    const pipMat = getMat('fx_mep_cyan', () => new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    for (let i = 0; i < 2; i++) {
      const p = new THREE.Mesh(pipGeo, pipMat);
      p.name = `fx_mep_${i}`;
      workFxGroup.add(p);
    }
  } else if (effectiveActivity === 'working_inspect') {
    const checkGeo = getGeo('fx_inspect_diamond', () => new THREE.OctahedronGeometry(0.075, 0));
    const checkMat = getMat('fx_inspect_green', () => new THREE.MeshBasicMaterial({ color: 0x22c55e }));
    const diamond = new THREE.Mesh(checkGeo, checkMat);
    diamond.name = 'fx_inspect_badge';
    workFxGroup.add(diamond);
  }

  if (workFxGroup.children.length > 0) {
    root.add(workFxGroup);
  }

  // 7. Urgent Sims Plumbob above blocked / rework characters (zero shadow, shared asset)
  if (char.businessState === 'blocked' || char.simActivity === 'blocked_warning') {
    const urgentDiamond = createSimsPlumbobMesh('urgent');
    urgentDiamond.name = 'urgent_plumbob';
    urgentDiamond.position.set(0, 2.24, 0);
    root.add(urgentDiamond);
  }

  root.userData.effectiveActivity = effectiveActivity;
  root.userData.animPhase = hashWorkerPhase(char.id);
  root.userData.uniformStyle = {
    role: char.role,
    hardhatColor,
    vestColor,
    shirtColor
  };

  return root;
}

/**
 * Animates articulated worker pivots (waist, head, shoulders, elbows, legs, welding sparks)
 * with realistic trade-specific working motions and zero per-frame allocations.
 */
export function animateCharacter(
  mesh: THREE.Group,
  char: SiteCharacter,
  timeSec: number,
  options?: { enableFx?: boolean }
) {
  let limbs = mesh.userData.limbs;
  if (!limbs) {
    limbs = {
      upperBody: mesh.getObjectByName('upperBody'),
      headGroup: mesh.getObjectByName('headGroup'),
      leftArm: mesh.getObjectByName('leftArm'),
      rightArm: mesh.getObjectByName('rightArm'),
      leftForearm: mesh.getObjectByName('leftForearm'),
      rightForearm: mesh.getObjectByName('rightForearm'),
      leftLeg: mesh.getObjectByName('leftLeg'),
      rightLeg: mesh.getObjectByName('rightLeg'),
      workSpark: mesh.getObjectByName('workSpark'),
      groundProp: mesh.getObjectByName('groundProp'),
      workFxGroup: mesh.getObjectByName('work_fx_group'),
      urgentPlumbob: mesh.getObjectByName('urgent_plumbob')
    };
    mesh.userData.limbs = limbs;
  }

  const {
    upperBody,
    headGroup,
    leftArm,
    rightArm,
    leftForearm,
    rightForearm,
    leftLeg,
    rightLeg,
    workSpark,
    groundProp,
    workFxGroup,
    urgentPlumbob
  } = limbs;

  if (!leftArm || !rightArm || !leftLeg || !rightLeg) return;

  // Spin & gently bob urgent red Sims Plumbob above blocked/rework workers
  if (urgentPlumbob) {
    urgentPlumbob.visible = char.businessState === 'blocked' || char.simActivity === 'blocked_warning';
    if (urgentPlumbob.visible) {
      urgentPlumbob.rotation.y = timeSec * 2.4;
      urgentPlumbob.position.y = 2.24 + Math.sin(timeSec * 3.8) * 0.08;
    }
  }

  // Hide stationary ground props (paint bucket, mortar bucket, toolbox, rebar bundle) while walking
  if (groundProp) {
    groundProp.visible = char.simActivity !== 'walking' && char.simActivity !== 'resting';
  }

  const t = timeSec + (mesh.userData.animPhase || 0);

  // Reset secondary axes cleanly before applying trade pose
  if (upperBody) {
    upperBody.rotation.set(0, 0, 0);
    upperBody.position.y = 0.88;
  }
  if (headGroup) {
    headGroup.rotation.set(0, 0, 0);
  }
  leftArm.rotation.set(0, 0, 0);
  rightArm.rotation.set(0, 0, 0);
  if (leftForearm) leftForearm.rotation.set(0, 0, 0);
  if (rightForearm) rightForearm.rotation.set(0, 0, 0);
  leftLeg.rotation.set(0, 0, 0);
  rightLeg.rotation.set(0, 0, 0);
  if (workSpark) workSpark.visible = false;
  if (workFxGroup) workFxGroup.visible = false;

  // Sims-style social huddle animation (facing partner, nodding, expressive hand gesture)
  if (char.isSocialHuddle && char.simActivity !== 'walking') {
    mesh.position.y = 0;
    const talkCycle = Math.sin(t * 4.4);
    const nod = Math.sin(t * 5.2);
    if (upperBody) {
      upperBody.rotation.x = 0.06;
      upperBody.rotation.y = Math.sin(t * 2.1) * 0.09;
    }
    if (headGroup) {
      headGroup.rotation.x = nod * 0.14;
      headGroup.rotation.y = Math.sin(t * 2.3) * 0.14;
    }
    leftArm.rotation.x = -0.42;
    leftArm.rotation.y = 0.22;
    if (leftForearm) leftForearm.rotation.x = -0.45;
    rightArm.rotation.x = -0.68 + talkCycle * 0.2;
    rightArm.rotation.y = -0.15 + Math.cos(t * 3.2) * 0.16;
    if (rightForearm) rightForearm.rotation.x = -0.55 + Math.cos(t * 4.4) * 0.22;
    return;
  }

  switch (char.simActivity) {
    case 'walking': {
      const walkFreq = 7.2;
      const swing = Math.sin(t * walkFreq);
      leftLeg.rotation.x = swing * 0.58;
      rightLeg.rotation.x = -swing * 0.58;
      leftArm.rotation.x = -swing * 0.45;
      rightArm.rotation.x = swing * 0.45;
      if (leftForearm) leftForearm.rotation.x = -0.35 - Math.max(0, swing) * 0.25;
      if (rightForearm) rightForearm.rotation.x = -0.35 - Math.max(0, -swing) * 0.25;
      if (upperBody) upperBody.rotation.y = swing * 0.1;
      mesh.position.y = Math.abs(Math.sin(t * walkFreq)) * 0.06;
      break;
    }

    case 'working_trowel': {
      // Masonry / Plastering: scoop mortar from left-hand hawk, sweep smoothly up/across wall
      mesh.position.y = 0;
      const cycle = t * 3.1;
      const sweep = Math.sin(cycle);
      const lift = Math.cos(cycle);

      leftLeg.rotation.x = 0.14;
      rightLeg.rotation.x = -0.14;
      if (upperBody) {
        upperBody.rotation.x = 0.16 + lift * 0.05;
        upperBody.rotation.y = sweep * 0.16;
      }
      // Left hand holds mortar hawk steadily forward
      leftArm.rotation.x = -0.65;
      leftArm.rotation.z = -0.1;
      if (leftForearm) leftForearm.rotation.x = -0.55;

      // Right hand arcs smoothly spreading plaster across wall
      rightArm.rotation.x = -0.95 - lift * 0.35;
      rightArm.rotation.y = sweep * 0.32;
      rightArm.rotation.z = 0.15 + sweep * 0.18;
      if (rightForearm) rightForearm.rotation.x = -0.45 + lift * 0.25;

      if (headGroup) {
        headGroup.rotation.y = sweep * 0.22;
        headGroup.rotation.x = 0.08 - lift * 0.1;
      }
      break;
    }

    case 'working_hammer': {
      // Carpentry / Formwork / Structure: crisp rhythmic hammer strikes with impact snap
      mesh.position.y = 0;
      const raw = Math.sin(t * 5.2);
      // Sharp impact curve: slow wind-up, fast snap strike
      const strike = raw > 0 ? Math.pow(raw, 0.55) : -Math.pow(-raw, 2.2);

      leftLeg.rotation.x = -0.22;
      rightLeg.rotation.x = 0.22;
      if (upperBody) {
        upperBody.rotation.x = 0.18 + Math.max(0, -strike) * 0.12;
        upperBody.rotation.y = -0.15 + strike * 0.14;
      }
      // Left arm braces timber formwork steady
      leftArm.rotation.x = -0.75;
      leftArm.rotation.y = 0.25;
      if (leftForearm) leftForearm.rotation.x = -0.45;

      // Right arm winds back high then drives claw hammer down sharply
      rightArm.rotation.x = -1.15 - strike * 0.72;
      if (rightForearm) rightForearm.rotation.x = -0.55 - Math.max(0, strike) * 0.45;

      if (headGroup) {
        headGroup.rotation.x = 0.18 + Math.max(0, -strike) * 0.08;
      }
      break;
    }

    case 'working_steel': {
      // Steel / Rebar / Welding: crouched stance, both hands focused in front + rhythmic spark pulses
      mesh.position.y = 0;
      leftLeg.rotation.x = -0.22;
      rightLeg.rotation.x = 0.22;
      if (upperBody) {
        upperBody.position.y = 0.82;
        upperBody.rotation.x = 0.36 + Math.sin(t * 2.2) * 0.04;
        upperBody.rotation.y = Math.sin(t * 1.6) * 0.12;
      }
      // Both arms brought together in front working on rebar/weld seam
      leftArm.rotation.x = -0.82;
      leftArm.rotation.y = 0.35;
      if (leftForearm) leftForearm.rotation.x = -0.52;

      rightArm.rotation.x = -0.85 + Math.sin(t * 8.5) * 0.06;
      rightArm.rotation.y = -0.32 + Math.cos(t * 4.0) * 0.12;
      if (rightForearm) rightForearm.rotation.x = -0.48 + Math.sin(t * 9.0) * 0.08;

      if (headGroup) {
        headGroup.rotation.x = 0.28;
      }

      // Intermittent welding/cutting spark flash (bursts of ~0.8s every 2.2s)
      if (workSpark) {
        const burstCycle = (t % 2.2);
        const isSparking = burstCycle < 0.75 && Math.sin(t * 36) > 0.15;
        workSpark.visible = isSparking;
        if (isSparking) {
          const pulse = 0.75 + Math.abs(Math.sin(t * 44)) * 0.85;
          workSpark.scale.set(pulse, pulse, pulse);
        }
      }
      break;
    }

    case 'working_mep': {
      // MEP Electrical / Plumbing: holding conduit overhead/wall + cordless drill vibration & press
      mesh.position.y = 0;
      const pressCycle = Math.sin(t * 2.4);
      const isDrilling = pressCycle > -0.15;
      const vib = isDrilling ? Math.sin(t * 32) * 0.035 : 0;

      leftLeg.rotation.x = 0.1;
      rightLeg.rotation.x = -0.1;
      if (upperBody) {
        upperBody.rotation.x = -0.06 + (isDrilling ? 0.08 : 0);
      }
      // Left hand holds conduit pipe up against wall
      leftArm.rotation.x = -1.35;
      leftArm.rotation.y = 0.18;
      if (leftForearm) leftForearm.rotation.x = -0.45;

      // Right hand aims cordless drill forward/upward with high-frequency vibration when pressing
      rightArm.rotation.x = -1.25 - (isDrilling ? 0.14 : -0.12) + vib;
      rightArm.rotation.y = -0.12 + vib * 0.8;
      if (rightForearm) rightForearm.rotation.x = -0.35 + vib;

      if (headGroup) {
        headGroup.rotation.x = -0.22; // Looking up at conduit joint
        headGroup.rotation.y = -0.08;
      }
      break;
    }

    case 'working_paint': {
      // Painting / Finishing: smooth long vertical roller strokes up and down with body rise/dip
      mesh.position.y = 0;
      const stroke = Math.sin(t * 2.6);
      // Periodic dip toward paint bucket every ~5 seconds
      const bucketDip = Math.sin(t * 0.9) < -0.82 ? 1 : 0;

      leftLeg.rotation.x = 0.12;
      rightLeg.rotation.x = -0.12;

      if (bucketDip) {
        if (upperBody) {
          upperBody.rotation.x = 0.25;
          upperBody.rotation.y = 0.35;
        }
        rightArm.rotation.x = -0.55;
        leftArm.rotation.x = -0.45;
        if (headGroup) headGroup.rotation.x = 0.28;
      } else {
        if (upperBody) {
          upperBody.position.y = 0.88 + stroke * 0.03;
          upperBody.rotation.x = 0.06 - stroke * 0.08;
          upperBody.rotation.y = Math.sin(t * 0.65) * 0.12;
        }
        // Both arms roll extension pole up and down smoothly
        rightArm.rotation.x = -1.15 - stroke * 0.48;
        leftArm.rotation.x = -0.95 - stroke * 0.42;
        leftArm.rotation.y = 0.28;
        if (rightForearm) rightForearm.rotation.x = -0.28 + stroke * 0.18;
        if (leftForearm) leftForearm.rotation.x = -0.38 + stroke * 0.16;

        if (headGroup) {
          headGroup.rotation.x = -0.12 - stroke * 0.18; // Eyes follow roller up and down wall
        }
      }
      break;
    }

    case 'working_inspect': {
      // QC / Engineer / Foreman: alternating between scanning building left-right and writing checklist
      mesh.position.y = 0;
      const phase = t % 4.8;
      const isWriting = phase > 2.6;

      // Left arm holds clipboard/tablet steadily at chest level
      leftArm.rotation.x = -0.78;
      leftArm.rotation.y = 0.32;
      if (leftForearm) leftForearm.rotation.x = -0.68;

      if (isWriting) {
        // Look down at clipboard & tick checklist with right-hand pen
        if (headGroup) {
          headGroup.rotation.x = 0.32;
          headGroup.rotation.y = 0.12;
        }
        rightArm.rotation.x = -0.82;
        rightArm.rotation.y = -0.38 + Math.sin(t * 11) * 0.08;
        if (rightForearm) rightForearm.rotation.x = -0.62 + Math.cos(t * 11) * 0.1;
      } else {
        // Look up & scan building left-to-right
        if (headGroup) {
          headGroup.rotation.x = -0.2;
          headGroup.rotation.y = Math.sin(t * 1.5) * 0.42;
        }
        if (upperBody) {
          upperBody.rotation.y = Math.sin(t * 1.5) * 0.14;
        }
        rightArm.rotation.x = -0.35;
        if (rightForearm) rightForearm.rotation.x = -0.45;
      }
      break;
    }

    case 'resting': {
      mesh.position.y = 0;
      leftArm.rotation.x = Math.sin(t * 1.5) * 0.08;
      rightArm.rotation.x = -Math.sin(t * 1.5) * 0.08;
      break;
    }

    default: {
      mesh.position.y = 0;
      break;
    }
  }

  // Animate pooled Micro Work FX particles with zero per-frame allocations (LOD & quality gated)
  if (workFxGroup && options?.enableFx !== false && char.simActivity.startsWith('working_')) {
    const children = workFxGroup.children;
    if (char.simActivity === 'working_steel') {
      const burstCycle = t % 2.2;
      const isSparking = burstCycle < 0.85;
      workFxGroup.visible = isSparking;
      if (isSparking) {
        for (let i = 0; i < children.length; i++) {
          const p = children[i];
          const life = ((t * 3.4 + i * 0.33) % 1);
          const angle = i * 2.1 + Math.floor(t * 3.4) * 0.9;
          p.position.set(
            Math.cos(angle) * (0.08 + life * 0.28),
            1.02 + life * 0.32 - life * life * 0.22,
            0.44 + Math.sin(angle) * 0.14
          );
          const s = Math.max(0.05, (1 - life) * 1.15);
          p.scale.set(s, s, s);
        }
      }
    } else if (char.simActivity === 'working_trowel' || char.simActivity === 'working_hammer') {
      workFxGroup.visible = true;
      for (let i = 0; i < children.length; i++) {
        const p = children[i];
        const life = ((t * 1.45 + i * 0.34) % 1);
        p.position.set(
          Math.sin(t * 2.0 + i * 2.1) * 0.18,
          1.08 + life * 0.42,
          0.38 + life * 0.12
        );
        const s = Math.max(0.05, Math.sin(life * Math.PI) * 1.1);
        p.scale.set(s, s, s);
      }
    } else if (char.simActivity === 'working_paint') {
      workFxGroup.visible = true;
      const stroke = Math.sin(t * 2.6);
      for (let i = 0; i < children.length; i++) {
        const p = children[i];
        const life = ((t * 1.8 + i * 0.33) % 1);
        p.position.set(
          (i - 1) * 0.12 + Math.sin(t * 3 + i) * 0.05,
          1.35 + stroke * 0.25 + life * 0.18,
          0.46 + life * 0.08
        );
        const s = Math.max(0.05, Math.sin(life * Math.PI) * 0.95);
        p.scale.set(s, s, s);
      }
    } else if (char.simActivity === 'working_mep') {
      const isDrilling = Math.sin(t * 2.4) > -0.15;
      workFxGroup.visible = isDrilling;
      if (isDrilling) {
        for (let i = 0; i < children.length; i++) {
          const p = children[i];
          const life = ((t * 4.2 + i * 0.5) % 1);
          p.position.set(
            0.08 + (i === 0 ? -1 : 1) * life * 0.16,
            1.44 + life * 0.18,
            0.38 + life * 0.1
          );
          const s = Math.max(0.05, (1 - life) * 1.0);
          p.scale.set(s, s, s);
        }
      }
    } else if (char.simActivity === 'working_inspect') {
      // Subtle Sims task-check green diamond floating periodically during checklist tick phase
      const phase = t % 4.8;
      const showCheck = phase > 2.8 && phase < 4.5;
      workFxGroup.visible = showCheck;
      if (showCheck && children[0]) {
        const life = (phase - 2.8) / 1.7;
        const badge = children[0];
        badge.position.set(0.16, 1.92 + life * 0.36, 0.08);
        badge.rotation.y = t * 3.2;
        const s = Math.max(0.05, Math.sin(life * Math.PI) * 1.15);
        badge.scale.set(s, s * 1.35, s);
      }
    }
  }
}

/**
 * Creates Low-Poly Tree (Stylized Pine or Deciduous).
 */
export function createLowPolyTree(x: number, z: number, scale: number = 1.0): THREE.Group {
  const g = new THREE.Group();
  g.name = 'env_tree';
  g.position.set(x, 0, z);
  g.scale.set(scale, scale, scale);

  // Trunk
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.24, 1.2, 6);
  const trunkMat = getMat('trunk', () => new THREE.MeshLambertMaterial({ color: 0x5c3a21 }));
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.position.y = 0.6;
  trunk.castShadow = true;
  g.add(trunk);

  // Foliage (stacked cones)
  const foliageMat = getMat('foliage', () => new THREE.MeshLambertMaterial({ color: 0x3e7b45 }));
  const f1 = new THREE.Mesh(new THREE.ConeGeometry(1.2, 1.4, 7), foliageMat);
  f1.position.y = 1.5;
  f1.castShadow = true;
  g.add(f1);

  const f2 = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.2, 7), foliageMat);
  f2.position.y = 2.2;
  f2.castShadow = true;
  g.add(f2);

  return g;
}

/**
 * Creates Rest Pavilion (จุดพักคนงาน).
 */
export function createRestPavilion(area: { x: number; z: number; width: number; depth: number; label: string }): THREE.Group {
  const g = new THREE.Group();
  g.name = 'facility_rest_pavilion';
  g.position.set(area.x, 0, area.z);
  (g as any).userData = {
    type: 'facility',
    id: 'demo_rest_pavilion',
    name: area.label || 'ศาลาพักคนงาน & ปฐมพยาบาล',
    source: 'demo_facility'
  };

  // Ground platform
  const platGeo = new THREE.BoxGeometry(area.width, 0.15, area.depth);
  const platMat = getMat('restPlat', () => new THREE.MeshLambertMaterial({ color: 0xe2e8f0 }));
  const plat = new THREE.Mesh(platGeo, platMat);
  plat.position.y = 0.075;
  plat.receiveShadow = true;
  g.add(plat);

  // Canopy Roof with 4 poles
  const poleMat = getMat('pole', () => new THREE.MeshLambertMaterial({ color: 0x475569 }));
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.2, 6);
  const px = area.width / 2 - 0.3;
  const pz = area.depth / 2 - 0.3;

  for (const [cx, cz] of [[-px, -pz], [px, -pz], [-px, pz], [px, pz]]) {
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(cx, 1.1, cz);
    pole.castShadow = true;
    g.add(pole);
  }

  // Fabric Canopy
  const canopyGeo = new THREE.ConeGeometry(Math.max(area.width, area.depth) * 0.7, 0.8, 4);
  const canopyMat = getMat('canopy', () => new THREE.MeshLambertMaterial({ color: 0x0284c7 }));
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 2.5, 0);
  canopy.rotation.y = Math.PI / 4;
  canopy.scale.set(area.width / 4, 1, area.depth / 4);
  canopy.castShadow = true;
  g.add(canopy);

  // Wooden Benches
  const benchGeo = new THREE.BoxGeometry(area.width * 0.6, 0.3, 0.4);
  const benchMat = getMat('bench', () => new THREE.MeshLambertMaterial({ color: 0xb45309 }));
  const bench = new THREE.Mesh(benchGeo, benchMat);
  bench.position.set(0, 0.25, 0);
  g.add(bench);

  return g;
}

/**
 * Creates Material Storage Yard (จุดรวมวัสดุ).
 */
export function createStorageYard(area: { x: number; z: number; width: number; depth: number }): THREE.Group {
  const g = new THREE.Group();
  g.name = 'facility_storage_yard';
  g.position.set(area.x, 0, area.z);
  (g as any).userData = {
    type: 'facility',
    id: 'demo_storage_yard',
    name: 'ลานรวมวัสดุ & พาเลตปูน-เหล็ก',
    source: 'demo_facility'
  };

  // Gravel floor
  const gravelGeo = new THREE.BoxGeometry(area.width, 0.1, area.depth);
  const gravelMat = getMat('gravel', () => new THREE.MeshLambertMaterial({ color: 0x94a3b8 }));
  const gravel = new THREE.Mesh(gravelGeo, gravelMat);
  gravel.position.y = 0.05;
  gravel.receiveShadow = true;
  g.add(gravel);

  // Wooden Pallets with Rebar & Brick stacks
  const palletMat = getMat('pallet', () => new THREE.MeshLambertMaterial({ color: 0xd97706 }));
  const brickMat = getMat('brick', () => new THREE.MeshLambertMaterial({ color: PALETTE.redBrick }));
  const rebarMat = getMat('rebar', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));

  // Pallet 1: Brick stacks
  const p1 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.15, 1.2), palletMat);
  p1.position.set(-1.2, 0.15, -0.8);
  g.add(p1);
  const bricks = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.6, 1.0), brickMat);
  bricks.position.set(-1.2, 0.52, -0.8);
  bricks.castShadow = true;
  g.add(bricks);

  // Pallet 2: Steel rebar bundles
  const p2 = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.15, 0.8), palletMat);
  p2.position.set(1.0, 0.15, 0.8);
  g.add(p2);
  const rebars = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.8, 8), rebarMat);
  rebars.rotation.z = Math.PI / 2;
  rebars.position.set(1.0, 0.45, 0.8);
  rebars.castShadow = true;
  g.add(rebars);

  return g;
}


/**
 * Creates a 3D Inspection Flag / Beacon Mesh for plots with tasks waiting for inspection or rework.
 */
export function createInspectionFlagMesh(
  statusFor: 'Site Engineer' | 'QC' | 'Rework',
  isUrgent: boolean = false
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'inspection_flag_marker';

  let color = 0xf59e0b; // Amber (Site Engineer)
  if (statusFor === 'QC') color = 0x10b981; // Emerald (QC)
  if (statusFor === 'Rework') color = 0xef4444; // Red (Rework)

  // 1. Thin Flag Pole
  const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.4, 8);
  const poleMat = getMat('flag_pole', () => new THREE.MeshBasicMaterial({ color: 0x64748b }));
  const pole = new THREE.Mesh(poleGeo, poleMat);
  pole.position.y = 1.2;
  g.add(pole);

  // 2. Triangular Flag Banner
  const flagShape = new THREE.Shape();
  flagShape.moveTo(0, 0);
  flagShape.lineTo(0.7, 0.25);
  flagShape.lineTo(0, 0.5);
  flagShape.closePath();

  const flagGeo = new THREE.ShapeGeometry(flagShape);
  const flagMat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.DoubleSide
  });
  const flagMesh = new THREE.Mesh(flagGeo, flagMat);
  flagMesh.position.set(0.04, 1.8, 0);
  g.add(flagMesh);

  // 3. Top Glowing Beacon Orb
  const orbGeo = new THREE.SphereGeometry(isUrgent ? 0.16 : 0.12, 8, 8);
  const orbMat = new THREE.MeshBasicMaterial({ color });
  const orb = new THREE.Mesh(orbGeo, orbMat);
  orb.position.y = 2.45;
  g.add(orb);

  return g;
}

/**
 * Creates a Defect Alert Marker Mesh (3D Caution Diamond / Alert Beacon).
 */
export function createDefectMarkerMesh(count: number = 1, isCritical: boolean = false): THREE.Group {
  const g = new THREE.Group();
  g.name = 'defect_alert_marker';

  const color = isCritical ? 0xdc2626 : 0xf97316;

  // Diamond Octahedron
  const diamondGeo = new THREE.OctahedronGeometry(isCritical ? 0.35 : 0.28);
  const diamondMat = new THREE.MeshBasicMaterial({
    color,
    wireframe: false
  });
  const diamond = new THREE.Mesh(diamondGeo, diamondMat);
  diamond.position.y = 2.0;
  diamond.rotation.y = Math.PI / 4;
  g.add(diamond);

  // Support Stem
  const stemGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.8, 8);
  const stemMat = getMat('defect_stem', () => new THREE.MeshBasicMaterial({ color: 0x475569 }));
  const stem = new THREE.Mesh(stemGeo, stemMat);
  stem.position.y = 0.9;
  g.add(stem);

  return g;
}

/**
 * Creates an Activity Pin Mesh (indicates earlier reports at this plot today).
 */
export function createActivityPinMesh(colorHex: string = '#38bdf8'): THREE.Group {
  const g = new THREE.Group();
  g.name = 'activity_pin_marker';

  const colNum = parseInt(colorHex.replace('#', '0x'), 16) || 0x38bdf8;

  // Disc footpad
  const discGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.04, 16);
  const discMat = new THREE.MeshBasicMaterial({
    color: colNum,
    transparent: true,
    opacity: 0.75
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.y = 0.05;
  g.add(disc);

  // Pin needle
  const needleGeo = new THREE.ConeGeometry(0.12, 0.45, 8);
  const needleMat = new THREE.MeshBasicMaterial({ color: colNum });
  const needle = new THREE.Mesh(needleGeo, needleMat);
  needle.rotation.x = Math.PI;
  needle.position.y = 0.32;
  g.add(needle);

  return g;
}

/**
 * Creates a 2D Billboard Canvas Sprite for Plot Summary Badges (Far Zoom LOD).
 * Implements clean 3-line layout separating House Overall Completion from Today's Action.
 */
export function createPlotSummaryBadgeSprite(
  plotName: string,
  houseStatusText: string,
  todayActionText?: string,
  badgeType: 'defect' | 'inspection' | 'normal' = 'normal'
): THREE.Sprite {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      // Rounded Card Background: modern deep dark slate card
      ctx.fillStyle = badgeType === 'defect'
        ? '#450a0a'
        : badgeType === 'inspection'
        ? '#451a03'
        : '#0f172a';
      ctx.beginPath();
      if (typeof (ctx as any).roundRect === 'function') {
        (ctx as any).roundRect(8, 8, 304, 144, 22);
      } else {
        ctx.rect(8, 8, 304, 144);
      }
      ctx.fill();

      // Card Border
      ctx.strokeStyle = badgeType === 'defect'
        ? '#ef4444'
        : badgeType === 'inspection'
        ? '#f59e0b'
        : '#38bdf8';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Line 1: Plot Name Text (เลขแปลง)
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`แปลง ${plotName}`, 160, 42);

      // Line 2: House Completion % (ความคืบหน้าบ้าน จาก ProjectMap)
      ctx.font = 'bold 22px sans-serif';
      ctx.fillStyle = houseStatusText.includes('100%') || houseStatusText.includes('เสร็จ')
        ? '#4ade80'
        : '#38bdf8';
      ctx.fillText(houseStatusText, 160, 80);

      // Subtle Divider Line
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(32, 102);
      ctx.lineTo(288, 102);
      ctx.stroke();

      // Line 3: Today's Action & Reporter (เหตุการณ์วันนี้)
      ctx.font = 'bold 19px sans-serif';
      const effectiveToday = todayActionText || '⚪ วันนี้: ไม่มีรายงานใหม่';
      ctx.fillStyle = effectiveToday.includes('🟢')
        ? '#86efac'
        : effectiveToday.includes('🔴')
        ? '#fca5a5'
        : effectiveToday.includes('🔨') || effectiveToday.includes('📦')
        ? '#fde047'
        : effectiveToday.includes('⚠️')
        ? '#fdba74'
        : '#94a3b8';
      ctx.fillText(effectiveToday, 160, 126);

      const texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter;
      const mat = new THREE.SpriteMaterial({ map: texture, depthTest: false });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(4.4, 2.2, 1);
      sprite.position.y = 3.9;
      sprite.name = 'lod_badge_' + plotName;
      return sprite;
    }
  } catch {
    // Fallback if canvas is unavailable
  }

  // Fallback Sprite
  const fallbackMat = new THREE.SpriteMaterial({ color: 0x38bdf8 });
  const sprite = new THREE.Sprite(fallbackMat);
  sprite.scale.set(4.4, 2.2, 1);
  sprite.position.y = 3.9;
  return sprite;
}

export interface DaylightMood {
  period: 'morning' | 'midday' | 'evening' | 'night';
  bgHex: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  sunHex: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  /** 0.0 (midday) to 1.0 (evening/night) controlling streetlamp & porch glow prominence */
  eveningGlowFactor: number;
  /** 0.0 (day) to 1.0 (full night) controlling warm lit house windows */
  nightGlowFactor: number;
}

/**
 * Computes a realistic Thailand-latitude solar arc position [x, y, z] for any hour between 06:00 and 18:00.
 * +X = East (morning sunrise), -X = West (afternoon sunset), +Z = South sun tilt.
 */
export function computeSolarArcPosition(totalHours: number): [number, number, number] {
  const clamped = Math.max(6, Math.min(18, totalHours));
  // t goes 0 (06:00 East) -> 0.5 (12:00 Overhead) -> 1.0 (18:00 West)
  const t = (clamped - 6) / 12;
  const angle = t * Math.PI;
  const x = Number((Math.cos(angle) * 64).toFixed(2));
  const y = Number((18 + Math.sin(angle) * 56).toFixed(2));
  const z = Number((22 + Math.sin(angle) * 14).toFixed(2));
  return [x, y, z];
}

/**
 * Computes calm, architectural daylight/night lighting mood from a Bangkok 'HH:mm' timestamp
 * (or current Asia/Bangkok wall-clock time when omitted). Zero per-frame cost.
 */
export function computeDaylightMood(timeStr?: string): DaylightMood {
  let hours = 12;
  let minutes = 0;

  if (timeStr && /^\d{1,2}:\d{2}/.test(timeStr.trim())) {
    const [hStr, mStr] = timeStr.trim().split(':');
    const parsedH = Number(hStr);
    const parsedM = Number(mStr);
    if (Number.isFinite(parsedH) && Number.isFinite(parsedM)) {
      hours = parsedH;
      minutes = parsedM;
    }
  } else {
    const now = new Date();
    const bkk = new Date(now.getTime() + (now.getTimezoneOffset() + 420) * 60000);
    hours = bkk.getHours();
    minutes = bkk.getMinutes();
  }

  const totalHours = hours + minutes / 60;

  // Full Night (19:00+ or before 05:30): cozy readable twilight-navy with glowing streetlights & warm house windows
  if (totalHours >= 19.0 || totalHours < 5.5) {
    return {
      period: 'night',
      bgHex: 0x1e293b,
      hemiSkyHex: 0x475569,
      hemiGroundHex: 0x1e293b,
      hemiIntensity: 0.62,
      sunHex: 0x93c5fd,
      sunIntensity: 0.58,
      sunPos: [-42, 54, 28],
      eveningGlowFactor: 1.0,
      nightGlowFactor: 1.0
    };
  }

  const solarPos = computeSolarArcPosition(totalHours);

  // Morning (05:30 - 09:30): crisp soft warm sunrise from East (+X)
  if (totalHours < 9.5) {
    const earlyFactor = Math.max(0.08, Math.min(0.45, (9.5 - totalHours) / 4));
    return {
      period: 'morning',
      bgHex: 0xf4f6f9,
      hemiSkyHex: 0xfff8eb,
      hemiGroundHex: 0x94a3b8,
      hemiIntensity: 0.72,
      sunHex: 0xfff0d4,
      sunIntensity: 1.08,
      sunPos: solarPos,
      eveningGlowFactor: Number(earlyFactor.toFixed(2)),
      nightGlowFactor: 0
    };
  }

  // Late Afternoon / Golden Evening (15:30 - 19:00): warm sunset glow from West (-X) & bright welcoming porch lights
  if (totalHours >= 15.5) {
    const factor = Math.max(0.25, Math.min(1, (totalHours - 15.5) / 2.2));
    return {
      period: 'evening',
      bgHex: factor > 0.65 ? 0xeae2d6 : 0xf1ece3,
      hemiSkyHex: 0xfde6c8,
      hemiGroundHex: 0x64748b,
      hemiIntensity: 0.68,
      sunHex: 0xffc88a,
      sunIntensity: 1.02,
      sunPos: solarPos,
      eveningGlowFactor: Number(factor.toFixed(2)),
      nightGlowFactor: factor > 0.85 ? 0.5 : 0
    };
  }

  // Midday (09:30 - 15:30): clear balanced architectural studio daylight with continuous solar shadow sweep
  return {
    period: 'midday',
    bgHex: 0xf6f7f5,
    hemiSkyHex: 0xfcfdfb,
    hemiGroundHex: 0x94a3b8,
    hemiIntensity: 0.70,
    sunHex: 0xfffbf2,
    sunIntensity: 1.15,
    sunPos: solarPos,
    eveningGlowFactor: 0,
    nightGlowFactor: 0
  };
}

/**
 * Creates a clean low-poly construction site pickup truck carrying timber/material cargo
 * that drives strictly along project road networks (shared cached geometries & materials).
 */
export function createSitePickupTruckMesh(variantIndex = 0): THREE.Group {
  const truck = new THREE.Group();
  truck.name = 'site_pickup_truck';

  const cabHex = variantIndex % 2 === 0 ? 0xf8fafc : 0xe2e8f0;
  const cabMat = getMat(`truck_cab_${cabHex}`, () => new THREE.MeshLambertMaterial({ color: cabHex }));
  const stripeMat = getMat('truck_orange_stripe', () => new THREE.MeshLambertMaterial({ color: 0xf97316 }));
  const bedMat = getMat('truck_bed_slate', () => new THREE.MeshLambertMaterial({ color: 0x475569 }));
  const glassMat = getMat('car_glass', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));
  const tireMat = getMat('car_tire', () => new THREE.MeshLambertMaterial({ color: 0x111827 }));
  const headMat = getMat('car_headlight', () => new THREE.MeshBasicMaterial({ color: 0xfef3c7 }));
  const tailMat = getMat('car_taillight', () => new THREE.MeshBasicMaterial({ color: 0xef4444 }));
  const beaconMat = getMat('truck_beacon_amber', () => new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  const woodMat = getMat('truck_cargo_wood', () => new THREE.MeshLambertMaterial({ color: 0xc68a27 }));
  const brickMat = getMat('truck_cargo_brick', () => new THREE.MeshLambertMaterial({ color: 0xb75d46 }));

  // Lower chassis (+Z is front)
  const chassis = new THREE.Mesh(getGeo('truck_chassis', () => new THREE.BoxGeometry(1.12, 0.34, 2.55)), cabMat);
  chassis.position.set(0, 0.34, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  truck.add(chassis);

  // High-vis contractor side stripe
  const stripe = new THREE.Mesh(getGeo('truck_stripe', () => new THREE.BoxGeometry(1.15, 0.08, 2.48)), stripeMat);
  stripe.position.set(0, 0.36, 0);
  truck.add(stripe);

  // Front cab (toward +Z)
  const cab = new THREE.Mesh(getGeo('truck_cab_box', () => new THREE.BoxGeometry(1.04, 0.44, 0.96)), cabMat);
  cab.position.set(0, 0.72, 0.46);
  cab.castShadow = true;
  truck.add(cab);

  const windshield = new THREE.Mesh(getGeo('truck_windshield', () => new THREE.BoxGeometry(0.96, 0.32, 0.99)), glassMat);
  windshield.position.set(0, 0.73, 0.47);
  truck.add(windshield);

  // Amber safety roof beacon
  const beacon = new THREE.Mesh(getGeo('truck_beacon', () => new THREE.CylinderGeometry(0.065, 0.075, 0.1, 8)), beaconMat);
  beacon.name = 'truck_beacon';
  beacon.position.set(0, 0.99, 0.46);
  truck.add(beacon);

  // Rear flatbed & construction cargo (toward -Z)
  const bed = new THREE.Mesh(getGeo('truck_bed', () => new THREE.BoxGeometry(1.06, 0.22, 1.24)), bedMat);
  bed.position.set(0, 0.58, -0.62);
  bed.castShadow = true;
  truck.add(bed);

  const timber = new THREE.Mesh(getGeo('truck_cargo_timber', () => new THREE.BoxGeometry(0.36, 0.2, 1.05)), woodMat);
  timber.position.set(-0.22, 0.74, -0.64);
  truck.add(timber);

  const bricks = new THREE.Mesh(getGeo('truck_cargo_bricks', () => new THREE.BoxGeometry(0.38, 0.24, 0.65)), brickMat);
  bricks.position.set(0.22, 0.75, -0.74);
  truck.add(bricks);

  // 4 Wheels
  const wheelGeo = getGeo('truck_wheel', () => new THREE.CylinderGeometry(0.18, 0.18, 0.14, 8));
  for (const [wx, wz] of [[-0.55, 0.78], [0.55, 0.78], [-0.55, -0.74], [0.55, -0.74]]) {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, 0.18, wz);
    truck.add(w);
  }

  // Headlights (+Z) & Taillights (-Z)
  const lampGeo = getGeo('car_lamp', () => new THREE.BoxGeometry(0.18, 0.08, 0.04));
  const beamGeo = getGeo('vehicle_headlight_cone', () => new THREE.PlaneGeometry(0.92, 2.75));
  const beamMat = getMat('vehicle_headlight_beam_mat', () => new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide
  }));
  const haloGeo = getGeo('vehicle_headlight_halo_geo', () => new THREE.SphereGeometry(0.14, 8, 8));
  const haloMat = getMat('vehicle_headlight_halo_mat', () => new THREE.MeshBasicMaterial({
    color: 0xfef9c3,
    transparent: true,
    opacity: 0.65,
    depthWrite: false
  }));

  for (const lx of [-0.36, 0.36]) {
    const hl = new THREE.Mesh(lampGeo, headMat);
    hl.position.set(lx, 0.38, 1.28);
    truck.add(hl);

    // Evening/Night/Rain projected road headlight beam + warm bulb halo
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.name = 'vehicle_headlight_beam';
    beam.rotation.x = -Math.PI / 2;
    beam.position.set(lx * 1.15, 0.09, 2.66);
    beam.visible = false;
    truck.add(beam);

    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.name = 'vehicle_headlight_beam';
    halo.position.set(lx, 0.38, 1.32);
    halo.visible = false;
    truck.add(halo);

    const tl = new THREE.Mesh(lampGeo, tailMat);
    tl.position.set(lx, 0.38, -1.28);
    truck.add(tl);

    // Amber hazard flasher bulbs (blink automatically when truck stops to unload materials)
    const hazardGeo = getGeo('truck_hazard_bulb', () => new THREE.SphereGeometry(0.085, 6, 6));
    const frontHz = new THREE.Mesh(hazardGeo, beaconMat);
    frontHz.name = 'truck_hazard_flasher';
    frontHz.position.set(lx * 1.45, 0.4, 1.24);
    frontHz.visible = false;
    truck.add(frontHz);

    const rearHz = new THREE.Mesh(hazardGeo, beaconMat);
    rearHz.name = 'truck_hazard_flasher';
    rearHz.position.set(lx * 1.45, 0.4, -1.24);
    rearHz.visible = false;
    truck.add(rearHz);
  }

  return truck;
}

/**
 * Creates a driving civilian resident sedan car (for transferred / occupied homes)
 * with automatic evening/night/rain headlight beams.
 */
export function createDrivingResidentCarMesh(variantIndex = 0): THREE.Group {
  const car = createParkedCarMesh('owner', `driving_resident_car_${variantIndex}`);
  car.name = 'driving_resident_car';

  const beamGeo = getGeo('vehicle_headlight_cone', () => new THREE.PlaneGeometry(0.92, 2.75));
  const beamMat = getMat('vehicle_headlight_beam_mat', () => new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide
  }));
  const haloGeo = getGeo('vehicle_headlight_halo_geo', () => new THREE.SphereGeometry(0.14, 8, 8));
  const haloMat = getMat('vehicle_headlight_halo_mat', () => new THREE.MeshBasicMaterial({
    color: 0xfef9c3,
    transparent: true,
    opacity: 0.65,
    depthWrite: false
  }));

  for (const lx of [-0.31, 0.31]) {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.name = 'vehicle_headlight_beam';
    beam.rotation.x = -Math.PI / 2;
    beam.position.set(lx * 1.12, 0.08, 2.42);
    beam.visible = false;
    car.add(beam);

    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.name = 'vehicle_headlight_beam';
    halo.position.set(lx, 0.34, 1.08);
    halo.visible = false;
    car.add(halo);
  }

  return car;
}

/**
 * Creates stage-accurate construction site material stacks for unfinished plots:
 * - foundation / structure: rebar bundle + timber formwork planks + safety cone
 * - masonry / roofing: red brick pallet + stacked cement bags + mortar trough
 * - finishing: white/cyan paint buckets + yellow A-frame step ladder + safety cone
 */
export function createConstructionSitePropsMesh(stage: BuildingStageName): THREE.Group | null {
  if (stage === 'completed') return null;

  const g = new THREE.Group();
  const coneOrangeMat = getMat('cone_orange', () => new THREE.MeshLambertMaterial({ color: 0xf97316 }));
  const coneStripeMat = getMat('cone_white_stripe', () => new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
  const coneBaseMat = getMat('cone_base_dark', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));

  const addMiniCone = (x: number, z: number) => {
    const c = new THREE.Group();
    c.position.set(x, 0, z);
    const base = new THREE.Mesh(getGeo('cone_base', () => new THREE.BoxGeometry(0.28, 0.04, 0.28)), coneBaseMat);
    base.position.y = 0.02;
    c.add(base);
    const body = new THREE.Mesh(getGeo('cone_body', () => new THREE.ConeGeometry(0.11, 0.42, 8)), coneOrangeMat);
    body.position.y = 0.25;
    body.castShadow = true;
    c.add(body);
    const band = new THREE.Mesh(getGeo('cone_band', () => new THREE.CylinderGeometry(0.052, 0.075, 0.08, 8)), coneStripeMat);
    band.position.y = 0.27;
    c.add(band);
    g.add(c);
  };

  if (stage === 'foundation' || stage === 'structure') {
    g.name = 'construction_props_structure';
    const steelMat = getMat('site_rebar_mat', () => new THREE.MeshLambertMaterial({ color: 0x475569 }));
    const woodMat = getMat('site_timber_mat', () => new THREE.MeshLambertMaterial({ color: 0xc68a27 }));

    // Stacked steel rebar rods
    const rodGeo = getGeo('site_rebar_rod', () => new THREE.CylinderGeometry(0.032, 0.032, 1.05, 6));
    for (let i = 0; i < 3; i++) {
      const rod = new THREE.Mesh(rodGeo, steelMat);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(-0.08, 0.04 + (i === 2 ? 0.055 : 0), -0.14 + (i % 2) * 0.08);
      rod.castShadow = true;
      g.add(rod);
    }

    // Timber formwork stack
    const plankGeo = getGeo('site_formwork_plank', () => new THREE.BoxGeometry(0.92, 0.09, 0.22));
    for (let i = 0; i < 2; i++) {
      const p = new THREE.Mesh(plankGeo, woodMat);
      p.position.set(-0.05, 0.045 + i * 0.095, 0.14);
      p.rotation.y = i * 0.08;
      p.castShadow = true;
      g.add(p);
    }

    addMiniCone(0.46, 0.16);
    return g;
  }

  if (stage === 'masonry' || stage === 'roofing') {
    g.name = 'construction_props_masonry';
    const brickMat = getMat('site_brick_pallet_mat', () => new THREE.MeshLambertMaterial({ color: PALETTE.redBrick }));
    const palletMat = getMat('site_pallet_wood', () => new THREE.MeshLambertMaterial({ color: 0x92400e }));
    const cementMat = getMat('site_cement_bag_mat', () => new THREE.MeshLambertMaterial({ color: 0xd6d3d1 }));
    const troughMat = getMat('site_mortar_trough', () => new THREE.MeshLambertMaterial({ color: 0x334155 }));

    // Wooden pallet + stacked red bricks
    const pallet = new THREE.Mesh(getGeo('site_pallet_geo', () => new THREE.BoxGeometry(0.66, 0.06, 0.56)), palletMat);
    pallet.position.set(-0.22, 0.03, 0);
    g.add(pallet);

    const bricks = new THREE.Mesh(getGeo('site_brick_stack_geo', () => new THREE.BoxGeometry(0.56, 0.36, 0.46)), brickMat);
    bricks.position.set(-0.22, 0.24, 0);
    bricks.castShadow = true;
    g.add(bricks);

    // 2 stacked cement bags
    const bagGeo = getGeo('site_cement_bag_geo', () => new THREE.BoxGeometry(0.42, 0.11, 0.28));
    for (let i = 0; i < 2; i++) {
      const bag = new THREE.Mesh(bagGeo, cementMat);
      bag.position.set(0.36, 0.055 + i * 0.11, -0.06);
      bag.rotation.y = i * 0.14;
      bag.castShadow = true;
      g.add(bag);
    }

    // Small mortar trough
    const trough = new THREE.Mesh(getGeo('site_trough_geo', () => new THREE.BoxGeometry(0.36, 0.14, 0.24)), troughMat);
    trough.position.set(0.34, 0.07, 0.24);
    g.add(trough);

    return g;
  }

  // Finishing stage: paint buckets + yellow step ladder + safety cone
  g.name = 'construction_props_finishing';
  const bucketMat = getMat('paintBucketMat', () => new THREE.MeshLambertMaterial({ color: 0xf8fafc }));
  const lidMat = getMat('paintRimMat', () => new THREE.MeshLambertMaterial({ color: 0x38bdf8 }));
  const ladderMat = getMat('site_ladder_yellow', () => new THREE.MeshLambertMaterial({ color: 0xfacc15 }));

  const bucketGeo = getGeo('site_paint_can', () => new THREE.CylinderGeometry(0.14, 0.13, 0.26, 8));
  const lidGeo = getGeo('site_paint_lid', () => new THREE.CylinderGeometry(0.145, 0.145, 0.03, 8));
  for (const [bx, bz] of [[-0.28, 0.06], [-0.04, 0.22]]) {
    const can = new THREE.Mesh(bucketGeo, bucketMat);
    can.position.set(bx, 0.13, bz);
    can.castShadow = true;
    g.add(can);
    const lid = new THREE.Mesh(lidGeo, lidMat);
    lid.position.set(bx, 0.27, bz);
    g.add(lid);
  }

  // Compact A-frame step ladder
  const legGeo = getGeo('site_ladder_leg', () => new THREE.BoxGeometry(0.05, 0.86, 0.28));
  const l1 = new THREE.Mesh(legGeo, ladderMat);
  l1.position.set(0.24, 0.42, -0.1);
  l1.rotation.z = -0.18;
  l1.castShadow = true;
  g.add(l1);
  const l2 = new THREE.Mesh(legGeo, ladderMat);
  l2.position.set(0.42, 0.42, -0.1);
  l2.rotation.z = 0.18;
  l2.castShadow = true;
  g.add(l2);

  addMiniCone(0.38, 0.26);
  return g;
}

/**
 * Creates an iconic translucent faceted Sims Plumbob status diamond (zero shadow, shared assets).
 */
export function createSimsPlumbobMesh(tone: 'selected' | 'urgent'): THREE.Group {
  const g = new THREE.Group();
  g.name = 'sims_plumbob';

  const outerHex = tone === 'urgent' ? 0xef4444 : 0x22c55e;
  const innerHex = tone === 'urgent' ? 0xfca5a5 : 0x86efac;

  const outerMat = getMat(`plumbob_outer_${tone}`, () => new THREE.MeshBasicMaterial({
    color: outerHex,
    transparent: true,
    opacity: 0.85
  }));
  const innerMat = getMat(`plumbob_inner_${tone}`, () => new THREE.MeshBasicMaterial({
    color: innerHex
  }));

  const outer = new THREE.Mesh(getGeo('plumbob_octa_outer', () => new THREE.OctahedronGeometry(0.16, 0)), outerMat);
  outer.scale.set(0.92, 1.65, 0.92);
  g.add(outer);

  const inner = new THREE.Mesh(getGeo('plumbob_octa_inner', () => new THREE.OctahedronGeometry(0.085, 0)), innerMat);
  inner.scale.set(0.85, 1.5, 0.85);
  g.add(inner);

  return g;
}

/**
 * Creates a neat front-yard residential mailbox for transferred / handed-over / rented homes.
 */
export function createMailboxMesh(variant: 'owner' | 'tenant' = 'owner'): THREE.Group {
  const g = new THREE.Group();
  g.name = 'resident_mailbox';

  const postMat = getMat('mailbox_post', () => new THREE.MeshLambertMaterial({ color: 0x334155 }));
  const boxHex = variant === 'tenant' ? 0x0f766e : 0xdc2626;
  const boxMat = getMat(`mailbox_box_${boxHex}`, () => new THREE.MeshLambertMaterial({ color: boxHex }));
  const trimMat = getMat('mailbox_trim', () => new THREE.MeshLambertMaterial({ color: 0xf8fafc }));

  const post = new THREE.Mesh(getGeo('mailbox_post_geo', () => new THREE.CylinderGeometry(0.03, 0.035, 0.72, 6)), postMat);
  post.position.y = 0.36;
  post.castShadow = true;
  g.add(post);

  const box = new THREE.Mesh(getGeo('mailbox_box_geo', () => new THREE.BoxGeometry(0.24, 0.2, 0.32)), boxMat);
  box.position.y = 0.78;
  box.castShadow = true;
  g.add(box);

  const slot = new THREE.Mesh(getGeo('mailbox_slot_geo', () => new THREE.BoxGeometry(0.18, 0.04, 0.02)), trimMat);
  slot.position.set(0, 0.8, 0.165);
  g.add(slot);

  return g;
}

/**
 * Creates a casual civilian homeowner/resident (NO hardhat, NO safety vest)
 * standing relaxed in the front yard of an occupied home, clearly distinct from site staff.
 */
export function createCasualResidentMesh(seedKey: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'resident_avatar';

  let hash = 0;
  for (let i = 0; i < seedKey.length; i++) hash = (hash * 37 + seedKey.charCodeAt(i)) | 0;
  const shirtPalette = [0xec4899, 0x8b5cf6, 0x0ea5e9, 0x14b8a6, 0xf43f5e];
  const hairPalette = [0x1e293b, 0x3f2a1d, 0x111827];
  const shirtHex = shirtPalette[Math.abs(hash) % shirtPalette.length];
  const hairHex = hairPalette[Math.abs(hash >> 2) % hairPalette.length];

  const skinMat = getMat('skin', () => new THREE.MeshLambertMaterial({ color: PALETTE.skinTone }));
  const shirtMat = getMat(`resident_shirt_${shirtHex}`, () => new THREE.MeshLambertMaterial({ color: shirtHex }));
  const pantsMat = getMat('resident_pants', () => new THREE.MeshLambertMaterial({ color: 0x334155 }));
  const hairMat = getMat(`resident_hair_${hairHex}`, () => new THREE.MeshLambertMaterial({ color: hairHex }));

  // Legs
  const legGeo = getGeo('res_leg', () => new THREE.BoxGeometry(0.14, 0.56, 0.15));
  const lLeg = new THREE.Mesh(legGeo, pantsMat);
  lLeg.position.set(-0.09, 0.28, 0);
  lLeg.castShadow = true;
  g.add(lLeg);
  const rLeg = new THREE.Mesh(legGeo, pantsMat);
  rLeg.position.set(0.09, 0.28, 0);
  rLeg.castShadow = true;
  g.add(rLeg);

  // Casual polo torso
  const torso = new THREE.Mesh(getGeo('res_torso', () => new THREE.BoxGeometry(0.36, 0.48, 0.2)), shirtMat);
  torso.position.set(0, 0.8, 0);
  torso.castShadow = true;
  g.add(torso);

  // Relaxed arms
  const armGeo = getGeo('res_arm', () => new THREE.BoxGeometry(0.11, 0.42, 0.11));
  const lArm = new THREE.Mesh(armGeo, skinMat);
  lArm.position.set(-0.24, 0.78, 0);
  g.add(lArm);
  const rArm = new THREE.Mesh(armGeo, skinMat);
  rArm.position.set(0.24, 0.78, 0);
  g.add(rArm);

  // Head + natural hair (zero hardhat)
  const headGroup = new THREE.Group();
  headGroup.name = 'resident_head';
  headGroup.position.set(0, 1.16, 0);

  const head = new THREE.Mesh(getGeo('res_head', () => new THREE.SphereGeometry(0.15, 8, 8)), skinMat);
  head.castShadow = true;
  headGroup.add(head);

  const hair = new THREE.Mesh(getGeo('res_hair', () => new THREE.SphereGeometry(0.16, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58)), hairMat);
  hair.position.y = 0.02;
  headGroup.add(hair);

  g.add(headGroup);
  return g;
}

/**
 * Creates a cute low-poly pet dog sitting in the front yard of an occupied home with a wagging tail.
 */
export function createResidentDogMesh(seedKey: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'resident_dog';

  let hash = 0;
  for (let i = 0; i < seedKey.length; i++) hash = (hash * 29 + seedKey.charCodeAt(i)) | 0;
  const furPalette = [0xd97706, 0xf3e8d2, 0x92400e, 0x78716c];
  const furHex = furPalette[Math.abs(hash) % furPalette.length];

  const furMat = getMat(`dog_fur_${furHex}`, () => new THREE.MeshLambertMaterial({ color: furHex }));
  const earMat = getMat('dog_ear_dark', () => new THREE.MeshLambertMaterial({ color: 0x451a03 }));
  const collarMat = getMat('dog_collar_red', () => new THREE.MeshLambertMaterial({ color: 0xef4444 }));

  // Body
  const body = new THREE.Mesh(getGeo('dog_body', () => new THREE.BoxGeometry(0.22, 0.2, 0.42)), furMat);
  body.position.set(0, 0.24, 0);
  body.castShadow = true;
  g.add(body);

  // 4 short legs
  const legGeo = getGeo('dog_leg', () => new THREE.BoxGeometry(0.06, 0.16, 0.06));
  for (const [lx, lz] of [[-0.07, 0.13], [0.07, 0.13], [-0.07, -0.13], [0.07, -0.13]]) {
    const leg = new THREE.Mesh(legGeo, furMat);
    leg.position.set(lx, 0.08, lz);
    g.add(leg);
  }

  // Collar + Head + Floppy Ears
  const collar = new THREE.Mesh(getGeo('dog_collar', () => new THREE.BoxGeometry(0.18, 0.05, 0.06)), collarMat);
  collar.position.set(0, 0.34, 0.17);
  g.add(collar);

  const head = new THREE.Mesh(getGeo('dog_head', () => new THREE.BoxGeometry(0.18, 0.17, 0.2)), furMat);
  head.position.set(0, 0.42, 0.22);
  head.castShadow = true;
  g.add(head);

  const earGeo = getGeo('dog_ear', () => new THREE.BoxGeometry(0.05, 0.1, 0.07));
  for (const ex of [-0.1, 0.1]) {
    const ear = new THREE.Mesh(earGeo, earMat);
    ear.position.set(ex, 0.43, 0.2);
    g.add(ear);
  }

  // Wagging tail pivot
  const tailPivot = new THREE.Group();
  tailPivot.name = 'dog_tail';
  tailPivot.position.set(0, 0.3, -0.2);
  const tail = new THREE.Mesh(getGeo('dog_tail_geo', () => new THREE.BoxGeometry(0.05, 0.18, 0.05)), furMat);
  tail.position.set(0, 0.07, -0.04);
  tail.rotation.x = -0.5;
  tailPivot.add(tail);
  g.add(tailPivot);

  return g;
}

/**
 * Creates a single architectural low-poly project streetlamp with warm evening bulb & glow halo.
 */
export function createStreetlampMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'project_streetlamp';

  const poleMat = getMat('streetlamp_pole', () => new THREE.MeshLambertMaterial({ color: 0x334155 }));
  const bulbMat = getMat('streetlamp_bulb_mat', () => new THREE.MeshBasicMaterial({ color: 0xfef3c7 }));
  const haloMat = getMat('streetlamp_halo_mat', () => new THREE.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.32
  }));

  const base = new THREE.Mesh(getGeo('lamp_base', () => new THREE.CylinderGeometry(0.12, 0.15, 0.22, 6)), poleMat);
  base.position.y = 0.11;
  g.add(base);

  const pole = new THREE.Mesh(getGeo('lamp_pole', () => new THREE.CylinderGeometry(0.045, 0.065, 2.75, 6)), poleMat);
  pole.position.y = 1.48;
  pole.castShadow = true;
  g.add(pole);

  // Cantilevered arm pointing toward +Z (rotated toward road center)
  const arm = new THREE.Mesh(getGeo('lamp_arm', () => new THREE.BoxGeometry(0.06, 0.06, 0.62)), poleMat);
  arm.position.set(0, 2.84, 0.26);
  g.add(arm);

  const hood = new THREE.Mesh(getGeo('lamp_hood', () => new THREE.BoxGeometry(0.24, 0.07, 0.34)), poleMat);
  hood.position.set(0, 2.86, 0.52);
  g.add(hood);

  const bulb = new THREE.Mesh(getGeo('lamp_bulb', () => new THREE.SphereGeometry(0.095, 8, 8)), bulbMat);
  bulb.name = 'streetlamp_bulb';
  bulb.position.set(0, 2.79, 0.52);
  g.add(bulb);

  const halo = new THREE.Mesh(getGeo('lamp_halo', () => new THREE.SphereGeometry(0.28, 8, 8)), haloMat);
  halo.name = 'streetlamp_halo';
  halo.position.set(0, 2.76, 0.52);
  halo.visible = false;
  g.add(halo);

  return g;
}

/**
 * Places neatly spaced architectural streetlamps along road curbs of real project layouts
 * (or Demo avenues), facing inward toward road center and never obstructing vehicle lanes.
 */
export function createProjectStreetlampsMesh(environment: SiteEnvironment): THREE.Group {
  const group = new THREE.Group();
  group.name = 'project_streetlamps_group';

  const placed: Array<{ x: number; z: number }> = [];
  const minSpacing = 14.5;

  if (environment.roadCells && environment.roadCells.length > 0) {
    const cellSize = environment.cellSize || DEFAULT_CELL_SIZE;
    const roadSet = new Set(environment.roadCells.map(c => `${c.gx},${c.gy}`));
    const curbOffset = cellSize * 0.44;

    for (const rc of environment.roadCells) {
      // Find a curb edge (adjacent non-road side) so the lamp stands neatly on the sidewalk edge
      let offX = 0;
      let offZ = 0;
      let rotY = 0;

      if (!roadSet.has(`${rc.gx},${rc.gy - 1}`)) {
        offZ = -curbOffset;
        rotY = 0; // arm faces +Z into road
      } else if (!roadSet.has(`${rc.gx},${rc.gy + 1}`)) {
        offZ = curbOffset;
        rotY = Math.PI; // arm faces -Z into road
      } else if (!roadSet.has(`${rc.gx - 1},${rc.gy}`)) {
        offX = -curbOffset;
        rotY = Math.PI / 2; // arm faces +X into road
      } else if (!roadSet.has(`${rc.gx + 1},${rc.gy}`)) {
        offX = curbOffset;
        rotY = -Math.PI / 2; // arm faces -X into road
      } else {
        continue; // Interior intersection tile — skip
      }

      const wx = rc.worldX + offX;
      const wz = rc.worldZ + offZ;
      if (placed.some(p => Math.hypot(p.x - wx, p.z - wz) < minSpacing)) continue;

      const lamp = createStreetlampMesh();
      lamp.position.set(wx, 0, wz);
      lamp.rotation.y = rotY;
      group.add(lamp);
      placed.push({ x: wx, z: wz });
    }
  } else if (environment.roads && environment.roads.length > 0) {
    const demoSpots: Array<[number, number, number]> = [
      [-2.1, -14, Math.PI / 2],
      [2.1, 0, -Math.PI / 2],
      [-2.1, 14, Math.PI / 2],
      [-16, -7.8, 0],
      [16, -7.8, 0],
      [-16, 6.2, 0],
      [16, 6.2, 0]
    ];
    for (const [x, z, rotY] of demoSpots) {
      const lamp = createStreetlampMesh();
      lamp.position.set(x, 0, z);
      lamp.rotation.y = rotY;
      group.add(lamp);
    }
  }

  return group;
}

export interface VillageSkyBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
  spanX: number;
  spanZ: number;
}

/**
 * Computes tight sky bounds strictly around the actual built village (houses + roads),
 * so clouds, soaring birds, and rain never drift out over empty outer terrain or white canvas.
 */
export function computeVillageSkyBounds(
  environment: Pick<SiteEnvironment, 'width' | 'depth' | 'roadCells'>,
  houses: Array<Pick<HousePlot, 'worldX' | 'worldZ' | 'width' | 'depth'>>
): VillageSkyBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const h of houses) {
    const hw = (h.width || 6) / 2;
    const hd = (h.depth || 6) / 2;
    if (h.worldX - hw < minX) minX = h.worldX - hw;
    if (h.worldX + hw > maxX) maxX = h.worldX + hw;
    if (h.worldZ - hd < minZ) minZ = h.worldZ - hd;
    if (h.worldZ + hd > maxZ) maxZ = h.worldZ + hd;
  }

  if (environment.roadCells && environment.roadCells.length > 0) {
    for (const rc of environment.roadCells) {
      if (rc.worldX - 2 < minX) minX = rc.worldX - 2;
      if (rc.worldX + 2 > maxX) maxX = rc.worldX + 2;
      if (rc.worldZ - 2 < minZ) minZ = rc.worldZ - 2;
      if (rc.worldZ + 2 > maxZ) maxZ = rc.worldZ + 2;
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minZ) || !Number.isFinite(maxZ)) {
    const hw = Math.max(16, (environment.width || 48) * 0.42);
    const hd = Math.max(14, (environment.depth || 40) * 0.42);
    minX = -hw;
    maxX = hw;
    minZ = -hd;
    maxZ = hd;
  } else {
    // Keep tight margin (2 units) strictly around the actual village footprint
    minX -= 2;
    maxX += 2;
    minZ -= 2;
    maxZ += 2;
  }

  return {
    minX,
    maxX,
    minZ,
    maxZ,
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    spanX: Math.max(16, maxX - minX),
    spanZ: Math.max(14, maxZ - minZ)
  };
}

export interface SiteWeatherCondition {
  kind: 'clear' | 'partly_cloudy' | 'overcast' | 'rain' | 'storm';
  isRaining: boolean;
  rainIntensity: number;
  cloudColorHex: number;
  showBirds: boolean;
  skyBgOverrideHex?: number;
  sunIntensityScale: number;
  label: string;
}

/**
 * Maps BuildTrack's existing top-bar `weatherInfo` (from `useWeather` / Open-Meteo)
 * into clean 3D Living Sky parameters (clouds, birds, rain intensity, overcast tint).
 */
export function resolveSiteWeatherCondition(weatherInfo?: any): SiteWeatherCondition {
  const icon = String(weatherInfo?.currentDetails?.icon || '').trim();
  const text = String(weatherInfo?.currentDetails?.text || '').trim();
  const combined = `${icon} ${text}`;

  if (icon === '🌩️' || icon === '⛈️' || /พายุ|ฝนตกหนัก/i.test(combined)) {
    return {
      kind: 'storm',
      isRaining: true,
      rainIntensity: 1.0,
      cloudColorHex: 0xcbd5e1,
      showBirds: false,
      skyBgOverrideHex: 0xdbe3ec,
      sunIntensityScale: 0.72,
      label: text || 'ฝนตกหนัก'
    };
  }

  if (icon === '🌧️' || /ฝนตก/i.test(combined)) {
    return {
      kind: 'rain',
      isRaining: true,
      rainIntensity: 0.68,
      cloudColorHex: 0xdbe4ee,
      showBirds: false,
      skyBgOverrideHex: 0xe3eaf2,
      sunIntensityScale: 0.80,
      label: text || 'ฝนตก'
    };
  }

  if (icon === '☁️' || icon === '🌫️' || /เมฆหนา|หมอก/i.test(combined)) {
    return {
      kind: 'overcast',
      isRaining: false,
      rainIntensity: 0,
      cloudColorHex: 0xf1f5f9,
      showBirds: true,
      skyBgOverrideHex: 0xedf1f5,
      sunIntensityScale: 0.90,
      label: text || 'เมฆหนา'
    };
  }

  if (icon === '🌤️' || icon === '⛅' || /เมฆบาง/i.test(combined)) {
    return {
      kind: 'partly_cloudy',
      isRaining: false,
      rainIntensity: 0,
      cloudColorHex: 0xffffff,
      showBirds: true,
      sunIntensityScale: 0.98,
      label: text || 'มีเมฆบางส่วน'
    };
  }

  return {
    kind: 'clear',
    isRaining: false,
    rainIntensity: 0,
    cloudColorHex: 0xffffff,
    showBirds: true,
    sunIntensityScale: 1.0,
    label: text || 'ฟ้าใส'
  };
}

/**
 * Creates soft, translucent puffy white sky clouds strictly bounded over the actual built village.
 * Uses unlit MeshBasicMaterial (depthWrite: false) so undersides never darken into grey rocks.
 */
export function createLivingCloudsMesh(
  envWidthOrBounds: number | VillageSkyBounds,
  envDepthOrCount?: number,
  countArg = 4
): THREE.Group {
  const bounds: VillageSkyBounds =
    typeof envWidthOrBounds === 'object'
      ? envWidthOrBounds
      : {
          minX: -envWidthOrBounds / 2,
          maxX: envWidthOrBounds / 2,
          minZ: -(envDepthOrCount || 40) / 2,
          maxZ: (envDepthOrCount || 40) / 2,
          centerX: 0,
          centerZ: 0,
          spanX: envWidthOrBounds,
          spanZ: envDepthOrCount || 40
        };
  const count = typeof envWidthOrBounds === 'object' ? (envDepthOrCount ?? 4) : countArg;

  const group = new THREE.Group();
  group.name = 'living_clouds_group';

  const lobeGeo = getGeo('sky_cloud_puff', () => new THREE.SphereGeometry(1.1, 10, 8));
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.44,
    depthWrite: false
  });
  group.userData.cloudMat = cloudMat;

  // Keep cloud center strictly inside [minX + pad, maxX - pad] & [minZ + pad, maxZ - pad]
  const padX = Math.min(4, bounds.spanX * 0.12);
  const padZ = Math.min(4, bounds.spanZ * 0.14);
  const minX = bounds.minX + padX;
  const maxX = Math.max(minX + 4, bounds.maxX - padX);
  const minZ = bounds.minZ + padZ;
  const maxZ = Math.max(minZ + 4, bounds.maxZ - padZ);
  const innerSpanX = maxX - minX;
  const innerSpanZ = maxZ - minZ;

  for (let i = 0; i < count; i++) {
    const cloud = new THREE.Group();
    cloud.name = `sky_cloud_${i}`;
    const lobeSpecs: Array<[number, number, number, number]> = [
      [0, 0.14, 0, 1.18],
      [-1.08, -0.04, 0.18, 0.9],
      [1.08, -0.05, -0.14, 0.94],
      [-0.45, 0.24, -0.32, 0.78],
      [0.48, 0.22, 0.28, 0.8]
    ];
    for (const [lx, ly, lz, sc] of lobeSpecs) {
      const m = new THREE.Mesh(lobeGeo, cloudMat);
      m.position.set(lx, ly, lz);
      m.scale.set(sc * 1.32, sc * 0.48, sc * 0.96);
      cloud.add(m);
    }

    const baseX = minX + ((i + 0.5) / count) * innerSpanX;
    const baseZ = minZ + (((i * 2 + 1) % (count * 2)) / (count * 2)) * innerSpanZ;
    const scale = 0.92 + (i % 3) * 0.18;
    // Calibrated altitude (9.6..11.0) so in Orthographic Isometric camera clouds float right over roofs, not off-map
    cloud.position.set(baseX, 9.6 + (i % 2) * 1.3, baseZ);
    cloud.scale.setScalar(scale);
    cloud.userData = {
      speed: 0.38 + (i % 3) * 0.14,
      minX,
      maxX,
      spanX: innerSpanX,
      baseY: cloud.position.y,
      phase: i * 1.7
    };
    group.add(cloud);
  }

  return group;
}

/**
 * Creates tiny stylized low-poly birds with articulated flapping wings soaring over the actual village center.
 */
export function createSoaringBirdsMesh(count = 3, bounds?: VillageSkyBounds): THREE.Group {
  const group = new THREE.Group();
  group.name = 'soaring_birds_group';

  const bodyGeo = getGeo('sky_bird_body', () => new THREE.BoxGeometry(0.12, 0.08, 0.34));
  const wingGeo = getGeo('sky_bird_wing', () => new THREE.BoxGeometry(0.36, 0.03, 0.16));
  const bodyMat = getMat('sky_bird_mat', () => new THREE.MeshLambertMaterial({ color: 0xf8fafc }));
  const wingMat = getMat('sky_bird_wing_mat', () => new THREE.MeshLambertMaterial({ color: 0x64748b }));

  const baseCenterX = bounds?.centerX ?? 0;
  const baseCenterZ = bounds?.centerZ ?? 0;
  const maxRx = bounds ? Math.max(6, Math.min(18, bounds.spanX * 0.34)) : 16;
  const maxRz = bounds ? Math.max(5, Math.min(14, bounds.spanZ * 0.34)) : 12;

  for (let i = 0; i < count; i++) {
    const bird = new THREE.Group();
    bird.name = `sky_bird_${i}`;

    const body = new THREE.Mesh(bodyGeo, bodyMat);
    bird.add(body);

    const leftWing = new THREE.Group();
    leftWing.name = 'left_wing';
    leftWing.position.set(-0.06, 0.02, 0);
    const lwMesh = new THREE.Mesh(wingGeo, wingMat);
    lwMesh.position.x = -0.18;
    leftWing.add(lwMesh);
    bird.add(leftWing);

    const rightWing = new THREE.Group();
    rightWing.name = 'right_wing';
    rightWing.position.set(0.06, 0.02, 0);
    const rwMesh = new THREE.Mesh(wingGeo, wingMat);
    rwMesh.position.x = 0.18;
    rightWing.add(rwMesh);
    bird.add(rightWing);

    const frac = 0.55 + (i / Math.max(1, count)) * 0.45;
    bird.userData = {
      orbitRadiusX: maxRx * frac,
      orbitRadiusZ: maxRz * frac,
      centerX: baseCenterX + (i - 1) * 2.2,
      centerZ: baseCenterZ + (i % 2 === 0 ? -1.8 : 1.8),
      altitude: 8.6 + i * 0.9,
      angularSpeed: 0.2 + i * 0.045,
      phase: i * 2.15
    };
    group.add(bird);
  }

  return group;
}

/**
 * Creates a single-draw-call THREE.LineSegments rain sheet centered over the actual built village.
 */
export function createRainParticlesMesh(
  envWidthOrBounds: number | VillageSkyBounds,
  envDepthOrDropCount?: number,
  dropCountArg = 280
): THREE.LineSegments {
  const bounds: VillageSkyBounds =
    typeof envWidthOrBounds === 'object'
      ? envWidthOrBounds
      : {
          minX: -envWidthOrBounds / 2,
          maxX: envWidthOrBounds / 2,
          minZ: -(envDepthOrDropCount || 40) / 2,
          maxZ: (envDepthOrDropCount || 40) / 2,
          centerX: 0,
          centerZ: 0,
          spanX: envWidthOrBounds,
          spanZ: envDepthOrDropCount || 40
        };
  const dropCount = typeof envWidthOrBounds === 'object' ? (envDepthOrDropCount ?? 260) : dropCountArg;

  const spanX = Math.max(24, bounds.spanX + 4);
  const spanZ = Math.max(20, bounds.spanZ + 4);
  const maxHeight = 16;
  const streakLen = 0.48;
  const slantX = 0.1;

  const positions = new Float32Array(dropCount * 2 * 3);
  const seeds = new Float32Array(dropCount * 3); // x, y, z base per drop
  const speeds = new Float32Array(dropCount);    // independent per-drop fall speed multiplier
  const lengths = new Float32Array(dropCount);   // subtle per-drop streak variation

  // Non-linear hash PRNG eliminates diagonal grid patterns for organic natural rain
  const hash01 = (n: number) => {
    const s = Math.sin(n) * 43758.5453123;
    return s - Math.floor(s);
  };

  for (let i = 0; i < dropCount; i++) {
    const rx = hash01(i * 12.9898 + 1.23);
    const ry = hash01(i * 78.233 + 4.56);
    const rz = hash01(i * 39.425 + 7.89);
    const rs = hash01(i * 93.117 + 2.34);
    const rl = hash01(i * 51.731 + 9.12);

    const x = bounds.centerX + (rx - 0.5) * spanX;
    const y = ry * maxHeight;
    const z = bounds.centerZ + (rz - 0.5) * spanZ;

    seeds[i * 3] = x;
    seeds[i * 3 + 1] = y;
    seeds[i * 3 + 2] = z;
    speeds[i] = 0.82 + rs * 0.48;
    lengths[i] = streakLen * (0.78 + rl * 0.44);

    const baseIdx = i * 6;
    positions[baseIdx] = x;
    positions[baseIdx + 1] = y;
    positions[baseIdx + 2] = z;
    positions[baseIdx + 3] = x + slantX;
    positions[baseIdx + 4] = y + lengths[i];
    positions[baseIdx + 5] = z;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.LineBasicMaterial({
    color: 0xdbeafe,
    transparent: true,
    opacity: 0.36,
    depthWrite: false
  });

  const rain = new THREE.LineSegments(geo, mat);
  rain.name = 'living_rain_lines';
  rain.visible = false;
  rain.userData = {
    dropCount,
    maxHeight,
    streakLen,
    slantX,
    seeds,
    speeds,
    lengths,
    rainMat: mat
  };

  return rain;
}

/**
 * Creates twin fluttering architectural J-Flags + crimson welcome carpet for Sample/Showcase houses.
 */
export function createSampleHouseFlagsMesh(slabW: number, slabD: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'sample_house_flags';

  const poleMat = getMat('jflag_pole_mat', () => new THREE.MeshLambertMaterial({ color: 0xe2e8f0 }));
  const baseMat = getMat('jflag_base_mat', () => new THREE.MeshLambertMaterial({ color: 0x334155 }));
  const goldBannerMat = getMat('jflag_banner_gold', () => new THREE.MeshLambertMaterial({ color: 0xf59e0b, side: THREE.DoubleSide }));
  const indigoBannerMat = getMat('jflag_banner_indigo', () => new THREE.MeshLambertMaterial({ color: 0x4f46e5, side: THREE.DoubleSide }));
  const carpetMat = getMat('sample_carpet_red', () => new THREE.MeshLambertMaterial({ color: 0xbe123c }));

  const poleGeo = getGeo('jflag_pole_geo', () => new THREE.CylinderGeometry(0.025, 0.032, 2.25, 6));
  const armGeo = getGeo('jflag_arm_geo', () => new THREE.BoxGeometry(0.46, 0.03, 0.03));
  const baseGeo = getGeo('jflag_base_geo', () => new THREE.BoxGeometry(0.28, 0.06, 0.28));
  const bannerGeo = getGeo('jflag_banner_geo', () => new THREE.BoxGeometry(0.42, 1.25, 0.025));

  const buildFlag = (x: number, z: number, mat: THREE.Material) => {
    const fg = new THREE.Group();
    fg.position.set(x, 0.15, z);

    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.y = 0.03;
    fg.add(base);

    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 1.15;
    pole.castShadow = true;
    fg.add(pole);

    const arm = new THREE.Mesh(armGeo, poleMat);
    arm.position.set(0.22, 2.24, 0);
    fg.add(arm);

    const bannerPivot = new THREE.Group();
    bannerPivot.name = 'jflag_banner';
    bannerPivot.position.set(0.03, 1.6, 0);
    const banner = new THREE.Mesh(bannerGeo, mat);
    banner.position.set(0.21, 0, 0);
    banner.castShadow = true;
    bannerPivot.add(banner);
    fg.add(bannerPivot);

    return fg;
  };

  g.add(buildFlag(-slabW * 0.48, slabD / 2 + 0.5, goldBannerMat));
  g.add(buildFlag(slabW * 0.48, slabD / 2 + 0.5, indigoBannerMat));

  // Red VIP welcome runner carpet at front entrance
  const carpet = new THREE.Mesh(getGeo('sample_carpet_geo', () => new THREE.BoxGeometry(0.95, 0.025, 1.35)), carpetMat);
  carpet.name = 'sample_house_carpet';
  carpet.position.set(0, 0.165, slabD / 2 + 0.42);
  carpet.receiveShadow = true;
  g.add(carpet);

  return g;
}

/**
 * Creates a wooden park bench for common project park areas.
 */
export function createParkBenchMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'park_bench';

  const woodMat = getMat('bench_wood', () => new THREE.MeshLambertMaterial({ color: 0xb45309 }));
  const legMat = getMat('bench_metal', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));

  const seat = new THREE.Mesh(getGeo('bench_seat', () => new THREE.BoxGeometry(1.15, 0.07, 0.38)), woodMat);
  seat.position.set(0, 0.34, 0);
  seat.castShadow = true;
  g.add(seat);

  const back = new THREE.Mesh(getGeo('bench_back', () => new THREE.BoxGeometry(1.15, 0.28, 0.06)), woodMat);
  back.position.set(0, 0.54, -0.17);
  back.rotation.x = -0.15;
  back.castShadow = true;
  g.add(back);

  const legGeo = getGeo('bench_leg', () => new THREE.BoxGeometry(0.08, 0.34, 0.34));
  for (const lx of [-0.46, 0.46]) {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(lx, 0.17, 0);
    g.add(leg);
  }

  return g;
}

/**
 * Creates a low garden bollard lantern for common parks that glows warmly during evening/rain.
 */
export function createParkBollardLampMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'park_bollard_lamp';

  const bodyMat = getMat('streetlamp_pole', () => new THREE.MeshLambertMaterial({ color: 0x334155 }));
  const bulbMat = getMat('streetlamp_bulb_mat', () => new THREE.MeshBasicMaterial({ color: 0xfef3c7 }));
  const haloMat = getMat('streetlamp_halo_mat', () => new THREE.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.32
  }));

  const post = new THREE.Mesh(getGeo('bollard_post', () => new THREE.CylinderGeometry(0.06, 0.075, 0.68, 6)), bodyMat);
  post.position.y = 0.34;
  post.castShadow = true;
  g.add(post);

  const bulb = new THREE.Mesh(getGeo('bollard_bulb', () => new THREE.CylinderGeometry(0.055, 0.055, 0.12, 6)), bulbMat);
  bulb.name = 'streetlamp_bulb';
  bulb.position.y = 0.72;
  g.add(bulb);

  const cap = new THREE.Mesh(getGeo('bollard_cap', () => new THREE.CylinderGeometry(0.08, 0.08, 0.05, 6)), bodyMat);
  cap.position.y = 0.8;
  g.add(cap);

  const halo = new THREE.Mesh(getGeo('bollard_halo', () => new THREE.SphereGeometry(0.22, 8, 8)), haloMat);
  halo.name = 'streetlamp_halo';
  halo.position.y = 0.72;
  halo.visible = false;
  g.add(halo);

  return g;
}

/**
 * Creates realistic completed-home side & backyard utilities:
 * - Side outdoor AC condenser unit with a spinning fan blade (spins when occupied/showcase)
 * - Backyard granite-blue cylindrical water storage tank on a concrete plinth
 */
export function createBackyardUtilitiesMesh(
  slabW: number,
  slabD: number,
  shouldSpinAcFan: boolean
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'backyard_utilities';

  const acBodyMat = getMat('ac_body_white', () => new THREE.MeshLambertMaterial({ color: 0xf1f5f9 }));
  const acDarkMat = getMat('ac_grille_dark', () => new THREE.MeshLambertMaterial({ color: 0x334155 }));
  const fanBladeMat = getMat('ac_fan_blade_mat', () => new THREE.MeshLambertMaterial({ color: 0x94a3b8 }));
  const tankMat = getMat('water_tank_blue', () => new THREE.MeshLambertMaterial({ color: 0x2563eb }));
  const tankLidMat = getMat('water_tank_lid', () => new THREE.MeshLambertMaterial({ color: 0x1e3a8a }));
  const plinthMat = getMat('foundation', () => new THREE.MeshLambertMaterial({ color: PALETTE.concreteFoundation }));

  // 1. Outdoor AC Condenser Unit mounted neatly on right side exterior wall
  const acGroup = new THREE.Group();
  acGroup.name = 'ac_condenser_unit';
  acGroup.position.set(slabW / 2 + 0.18, 0.48, -slabD * 0.18);

  const acBox = new THREE.Mesh(getGeo('ac_box_geo', () => new THREE.BoxGeometry(0.28, 0.48, 0.62)), acBodyMat);
  acBox.castShadow = true;
  acGroup.add(acBox);

  const grille = new THREE.Mesh(getGeo('ac_grille_geo', () => new THREE.CylinderGeometry(0.17, 0.17, 0.03, 10)), acDarkMat);
  grille.rotation.z = Math.PI / 2;
  grille.position.set(0.14, 0, -0.06);
  acGroup.add(grille);

  // Fan rotor pivot (spins around X axis facing outward when occupied/showcase)
  const fanPivot = new THREE.Group();
  fanPivot.name = shouldSpinAcFan ? 'ac_fan_blade' : 'ac_fan_idle';
  fanPivot.position.set(0.16, 0, -0.06);

  const bladeGeo = getGeo('ac_blade_geo', () => new THREE.BoxGeometry(0.02, 0.28, 0.06));
  const b1 = new THREE.Mesh(bladeGeo, fanBladeMat);
  const b2 = new THREE.Mesh(bladeGeo, fanBladeMat);
  b2.rotation.x = Math.PI / 2;
  fanPivot.add(b1);
  fanPivot.add(b2);
  acGroup.add(fanPivot);
  g.add(acGroup);

  // 2. Backyard Water Storage Tank on low concrete plinth at rear-left corner
  const tankGroup = new THREE.Group();
  tankGroup.name = 'backyard_water_tank';
  tankGroup.position.set(-slabW * 0.34, 0.15, -slabD / 2 - 0.38);

  const plinth = new THREE.Mesh(getGeo('tank_plinth_geo', () => new THREE.BoxGeometry(0.76, 0.08, 0.76)), plinthMat);
  plinth.position.y = 0.04;
  tankGroup.add(plinth);

  const tankBody = new THREE.Mesh(getGeo('tank_body_geo', () => new THREE.CylinderGeometry(0.32, 0.34, 0.92, 10)), tankMat);
  tankBody.position.y = 0.54;
  tankBody.castShadow = true;
  tankGroup.add(tankBody);

  const tankLid = new THREE.Mesh(getGeo('tank_lid_geo', () => new THREE.CylinderGeometry(0.16, 0.26, 0.12, 10)), tankLidMat);
  tankLid.position.y = 1.04;
  tankGroup.add(tankLid);
  g.add(tankGroup);

  return g;
}

/**
 * Creates a crisp CanvasTexture project signboard for the entrance arch beam.
 */
function createGateProjectSignMesh(projectName?: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'entrance_project_sign';

  const label = (projectName || 'BUILDTRACK').trim().slice(0, 22) || 'BUILDTRACK';
  let faceMat: THREE.Material;

  try {
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        // Deep architectural navy slate plate
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 512, 128);

        // Golden border trim
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 8;
        ctx.strokeRect(8, 8, 496, 112);

        // Crisp centered project title
        ctx.fillStyle = '#fef3c7';
        const fontSize = label.length > 14 ? 38 : label.length > 9 ? 46 : 54;
        ctx.font = `bold ${fontSize}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 256, 66);

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        faceMat = new THREE.MeshBasicMaterial({ map: tex });
      } else {
        faceMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
      }
    } else {
      faceMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    }
  } catch {
    faceMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  }

  const plateGeo = getGeo('gate_sign_plate_geo', () => new THREE.PlaneGeometry(3.2, 0.72));

  // Front face (+Z)
  const frontPlate = new THREE.Mesh(plateGeo, faceMat);
  frontPlate.position.set(0, 0, 0.365);
  g.add(frontPlate);

  // Back face (-Z) so project name is readable from any isometric rotation
  const backPlate = new THREE.Mesh(plateGeo, faceMat);
  backPlate.rotation.y = Math.PI;
  backPlate.position.set(0, 0, -0.365);
  g.add(backPlate);

  g.userData = { projectName: label };
  return g;
}

/**
 * Creates a uniformed security guard avatar standing beside the entrance guardhouse
 * with an articulated head and waving right arm when vehicles approach the barrier.
 */
function createSecurityGuardMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'security_guard_avatar';

  const skinMat = getMat('skin', () => new THREE.MeshLambertMaterial({ color: PALETTE.skinTone }));
  const shirtMat = getMat('guard_shirt_sky', () => new THREE.MeshLambertMaterial({ color: 0xbae6fd }));
  const pantsMat = getMat('guard_pants_navy', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));
  const capMat = getMat('guard_cap_navy', () => new THREE.MeshLambertMaterial({ color: 0x0f172a }));
  const goldMat = getMat('guard_badge_gold', () => new THREE.MeshLambertMaterial({ color: 0xf59e0b }));

  const legGeo = getGeo('res_leg', () => new THREE.BoxGeometry(0.14, 0.56, 0.15));
  const lLeg = new THREE.Mesh(legGeo, pantsMat);
  lLeg.position.set(-0.09, 0.28, 0);
  lLeg.castShadow = true;
  g.add(lLeg);
  const rLeg = new THREE.Mesh(legGeo, pantsMat);
  rLeg.position.set(0.09, 0.28, 0);
  rLeg.castShadow = true;
  g.add(rLeg);

  const torso = new THREE.Mesh(getGeo('res_torso', () => new THREE.BoxGeometry(0.36, 0.48, 0.2)), shirtMat);
  torso.position.set(0, 0.8, 0);
  torso.castShadow = true;
  g.add(torso);

  // Gold security badge on left chest + navy belt
  const badge = new THREE.Mesh(getGeo('guard_badge_geo', () => new THREE.BoxGeometry(0.07, 0.07, 0.03)), goldMat);
  badge.position.set(0.08, 0.88, 0.11);
  g.add(badge);

  const belt = new THREE.Mesh(getGeo('guard_belt_geo', () => new THREE.BoxGeometry(0.38, 0.06, 0.22)), capMat);
  belt.position.set(0, 0.58, 0);
  g.add(belt);

  // Left arm (relaxed at side)
  const armGeo = getGeo('res_arm', () => new THREE.BoxGeometry(0.11, 0.42, 0.11));
  const lArm = new THREE.Mesh(armGeo, shirtMat);
  lArm.position.set(-0.24, 0.78, 0);
  g.add(lArm);

  // Articulated right arm pivot (salutes / waves when vehicles pass through gate)
  const rightArmPivot = new THREE.Group();
  rightArmPivot.name = 'guard_right_arm';
  rightArmPivot.position.set(0.24, 0.98, 0);
  const rArmMesh = new THREE.Mesh(armGeo, shirtMat);
  rArmMesh.position.set(0, -0.2, 0);
  rArmMesh.castShadow = true;
  rightArmPivot.add(rArmMesh);
  g.add(rightArmPivot);

  // Articulated head + peaked security cap
  const headGroup = new THREE.Group();
  headGroup.name = 'guard_head';
  headGroup.position.set(0, 1.16, 0);

  const head = new THREE.Mesh(getGeo('res_head', () => new THREE.SphereGeometry(0.15, 8, 8)), skinMat);
  head.castShadow = true;
  headGroup.add(head);

  const capCrown = new THREE.Mesh(getGeo('guard_cap_crown', () => new THREE.CylinderGeometry(0.15, 0.16, 0.1, 8)), capMat);
  capCrown.position.y = 0.11;
  headGroup.add(capCrown);

  const capBrim = new THREE.Mesh(getGeo('guard_cap_brim', () => new THREE.BoxGeometry(0.22, 0.025, 0.16)), capMat);
  capBrim.position.set(0, 0.07, 0.11);
  headGroup.add(capBrim);

  const capEmblem = new THREE.Mesh(getGeo('guard_cap_emblem', () => new THREE.BoxGeometry(0.06, 0.04, 0.02)), goldMat);
  capEmblem.position.set(0, 0.12, 0.16);
  headGroup.add(capEmblem);

  g.add(headGroup);
  return g;
}

/**
 * Creates a modern architectural main entrance security guardhouse + overhead arch + project signboard
 * + uniformed security guard + auto-lifting barrier gate.
 * - Uses explicit `customPlacement` when placed by the user on a real project road.
 * - Uses Demo `entranceGate` ONLY in Demo mode (`demoDecorationsEnabled`).
 * - Returns null on real projects when no explicit gate placement has been set (never guesses a wrong dead-end alley!).
 */
export function createEntranceGatehouseMesh(
  environment: SiteEnvironment,
  customPlacement?: EntranceGatePlacement | null,
  projectName?: string
): THREE.Group | null {
  let gateX = 0;
  let gateZ = 0;
  let rotY = 0; // 0 = road runs N-S (barrier spans along X across the road)
  let found = false;

  if (customPlacement && Number.isFinite(customPlacement.x) && Number.isFinite(customPlacement.z)) {
    gateX = customPlacement.x;
    gateZ = customPlacement.z;
    rotY = Number.isFinite(customPlacement.rotationY) ? customPlacement.rotationY : 0;
    found = true;
  } else if (environment.demoDecorationsEnabled && environment.entranceGate && (environment.roads?.length || 0) > 0) {
    gateX = environment.entranceGate.x;
    gateZ = environment.entranceGate.z - 1.5;
    rotY = 0;
    found = true;
  }

  if (!found) return null;

  const group = new THREE.Group();
  group.name = 'entrance_gatehouse';
  group.position.set(gateX, 0, gateZ);
  group.rotation.y = rotY;
  group.userData = { gateX, gateZ };

  const wallMat = getMat('gate_wall_white', () => new THREE.MeshLambertMaterial({ color: 0xf8fafc }));
  const accentMat = getMat('gate_accent_slate', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));
  const roofMat = getMat('gate_roof_gold', () => new THREE.MeshLambertMaterial({ color: 0xd97706 }));
  const glassMat = getMat('car_glass', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));
  const barrierRedMat = getMat('gate_barrier_red', () => new THREE.MeshLambertMaterial({ color: 0xef4444 }));
  const barrierWhiteMat = getMat('gate_barrier_white', () => new THREE.MeshLambertMaterial({ color: 0xf8fafc }));
  const bulbMat = getMat('streetlamp_bulb_mat', () => new THREE.MeshBasicMaterial({ color: 0xfef3c7 }));
  const haloMat = getMat('streetlamp_halo_mat', () => new THREE.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.34
  }));

  // Guardhouse booth placed neatly beside the left road curb (x = -2.35)
  const booth = new THREE.Group();
  booth.name = 'guardhouse_booth';
  booth.position.set(-2.35, 0, 0);

  const boothBody = new THREE.Mesh(getGeo('gate_booth_body', () => new THREE.BoxGeometry(1.15, 2.1, 1.35)), wallMat);
  boothBody.position.y = 1.05;
  boothBody.castShadow = true;
  booth.add(boothBody);

  const boothWin = new THREE.Mesh(getGeo('gate_booth_win', () => new THREE.BoxGeometry(1.2, 0.72, 0.86)), glassMat);
  boothWin.position.set(0, 1.4, 0);
  booth.add(boothWin);

  const boothRoof = new THREE.Mesh(getGeo('gate_booth_roof', () => new THREE.BoxGeometry(1.42, 0.16, 1.62)), accentMat);
  boothRoof.position.y = 2.18;
  boothRoof.castShadow = true;
  booth.add(boothRoof);

  // Warm guardhouse lamp (glows at evening/night/rain via streetlamp_halo)
  const lampBulb = new THREE.Mesh(getGeo('lamp_bulb', () => new THREE.SphereGeometry(0.095, 8, 8)), bulbMat);
  lampBulb.name = 'streetlamp_bulb';
  lampBulb.position.set(0.62, 1.98, 0.35);
  booth.add(lampBulb);

  const lampHalo = new THREE.Mesh(getGeo('lamp_halo', () => new THREE.SphereGeometry(0.28, 8, 8)), haloMat);
  lampHalo.name = 'streetlamp_halo';
  lampHalo.position.set(0.62, 1.98, 0.35);
  lampHalo.visible = false;
  booth.add(lampHalo);

  group.add(booth);

  // Right-side stone gate pillar (x = +2.2) + high architectural entrance beam (clearance y = 3.2 above trucks)
  const rightPillar = new THREE.Mesh(getGeo('gate_right_pillar', () => new THREE.BoxGeometry(0.55, 3.2, 0.65)), accentMat);
  rightPillar.position.set(2.2, 1.6, 0);
  rightPillar.castShadow = true;
  group.add(rightPillar);

  const leftPillar = new THREE.Mesh(getGeo('gate_left_pillar', () => new THREE.BoxGeometry(0.45, 3.2, 0.55)), accentMat);
  leftPillar.position.set(-1.65, 1.6, 0);
  leftPillar.castShadow = true;
  group.add(leftPillar);

  const archBeam = new THREE.Mesh(getGeo('gate_arch_beam', () => new THREE.BoxGeometry(4.4, 0.42, 0.68)), accentMat);
  archBeam.name = 'entrance_arch';
  archBeam.position.set(0.28, 3.25, 0);
  archBeam.castShadow = true;
  group.add(archBeam);

  const archTrim = new THREE.Mesh(getGeo('gate_arch_trim', () => new THREE.BoxGeometry(3.8, 0.12, 0.72)), roofMat);
  archTrim.position.set(0.28, 3.25, 0);
  group.add(archTrim);

  // Project Name Signboard mounted prominently on the arch fascia (double-sided for isometric visibility)
  const signBacking = new THREE.Mesh(getGeo('gate_sign_backing', () => new THREE.BoxGeometry(3.32, 0.82, 0.7)), accentMat);
  signBacking.position.set(0.28, 3.78, 0);
  signBacking.castShadow = true;
  group.add(signBacking);

  const projectSign = createGateProjectSignMesh(projectName);
  projectSign.position.set(0.28, 3.78, 0);
  group.add(projectSign);

  // Uniformed Security Guard standing beside the booth (waves right arm when vehicles approach!)
  const guard = createSecurityGuardMesh();
  guard.position.set(-1.78, 0, 0.88);
  guard.rotation.y = Math.PI * 0.32;
  group.add(guard);

  // Barrier motor box + pivoting red-white striped arm (rotates smoothly around Z from 0 to +1.22 rad)
  const motorBox = new THREE.Mesh(getGeo('gate_motor_box', () => new THREE.BoxGeometry(0.28, 0.85, 0.28)), roofMat);
  motorBox.position.set(-1.42, 0.425, 0.32);
  motorBox.castShadow = true;
  group.add(motorBox);

  const barrierPivot = new THREE.Group();
  barrierPivot.name = 'gate_barrier_arm';
  barrierPivot.position.set(-1.35, 0.76, 0.32);

  const segGeo = getGeo('gate_barrier_seg', () => new THREE.BoxGeometry(0.52, 0.08, 0.07));
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Mesh(segGeo, i % 2 === 0 ? barrierRedMat : barrierWhiteMat);
    seg.position.set(0.28 + i * 0.52, 0, 0);
    seg.castShadow = true;
    barrierPivot.add(seg);
  }
  group.add(barrierPivot);

  return group;
}

/**
 * Creates a relaxed casual resident seated on a common park bench (no hardhat/vest).
 */
export function createSeatedParkVisitorMesh(seedKey: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'park_seated_resident';

  let hash = 0;
  for (let i = 0; i < seedKey.length; i++) hash = (hash * 31 + seedKey.charCodeAt(i)) | 0;
  const shirtPalette = [0x0ea5e9, 0xf43f5e, 0x8b5cf6, 0x10b981, 0xf59e0b];
  const shirtHex = shirtPalette[Math.abs(hash) % shirtPalette.length];

  const skinMat = getMat('skin', () => new THREE.MeshLambertMaterial({ color: PALETTE.skinTone }));
  const shirtMat = getMat(`park_vis_shirt_${shirtHex}`, () => new THREE.MeshLambertMaterial({ color: shirtHex }));
  const pantsMat = getMat('resident_pants', () => new THREE.MeshLambertMaterial({ color: 0x334155 }));
  const hairMat = getMat('resident_hair_0x1e293b', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));

  // Seated thighs + lower legs
  const thighGeo = getGeo('park_vis_thigh', () => new THREE.BoxGeometry(0.13, 0.12, 0.3));
  const shinGeo = getGeo('park_vis_shin', () => new THREE.BoxGeometry(0.12, 0.3, 0.12));
  for (const lx of [-0.085, 0.085]) {
    const thigh = new THREE.Mesh(thighGeo, pantsMat);
    thigh.position.set(lx, 0.06, 0.12);
    g.add(thigh);
    const shin = new THREE.Mesh(shinGeo, pantsMat);
    shin.position.set(lx, -0.1, 0.24);
    g.add(shin);
  }

  // Torso leaning slightly back on bench
  const torso = new THREE.Mesh(getGeo('res_torso', () => new THREE.BoxGeometry(0.36, 0.48, 0.2)), shirtMat);
  torso.position.set(0, 0.32, -0.02);
  torso.rotation.x = -0.1;
  torso.castShadow = true;
  g.add(torso);

  // Relaxed arms
  const armGeo = getGeo('park_vis_arm', () => new THREE.BoxGeometry(0.1, 0.32, 0.1));
  for (const ax of [-0.22, 0.22]) {
    const arm = new THREE.Mesh(armGeo, skinMat);
    arm.position.set(ax, 0.28, 0.05);
    arm.rotation.x = -0.45;
    g.add(arm);
  }

  // Head looking gently around (reuses resident_head animation!)
  const headGroup = new THREE.Group();
  headGroup.name = 'resident_head';
  headGroup.position.set(0, 0.68, -0.04);
  const head = new THREE.Mesh(getGeo('res_head', () => new THREE.SphereGeometry(0.15, 8, 8)), skinMat);
  head.castShadow = true;
  headGroup.add(head);
  const hair = new THREE.Mesh(
    getGeo('res_hair', () => new THREE.SphereGeometry(0.16, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58)),
    hairMat
  );
  hair.position.y = 0.02;
  headGroup.add(hair);
  g.add(headGroup);

  return g;
}

/**
 * Creates a casual village jogger or resident dog-walker strolling peacefully along road curbs.
 * Clearly distinct from construction workers (no hardhat/vest, casual sportswear + optional leashed dog).
 */
export function createNeighborhoodWalkerMesh(seedKey: string, withDog = false): THREE.Group {
  const g = new THREE.Group();
  g.name = withDog ? 'neighborhood_dog_walker' : 'neighborhood_jogger';

  let hash = 0;
  for (let i = 0; i < seedKey.length; i++) hash = (hash * 37 + seedKey.charCodeAt(i)) | 0;
  const shirtPalette = [0x06b6d4, 0xec4899, 0x10b981, 0x8b5cf6, 0xf97316];
  const shirtHex = shirtPalette[Math.abs(hash) % shirtPalette.length];

  const skinMat = getMat('skin', () => new THREE.MeshLambertMaterial({ color: PALETTE.skinTone }));
  const shirtMat = getMat(`walker_shirt_${shirtHex}`, () => new THREE.MeshLambertMaterial({ color: shirtHex }));
  const shortsMat = getMat('walker_shorts', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));
  const shoeMat = getMat('walker_shoe', () => new THREE.MeshLambertMaterial({ color: 0xf8fafc }));
  const hairMat = getMat('resident_hair_0x1e293b', () => new THREE.MeshLambertMaterial({ color: 0x1e293b }));

  const legGeo = getGeo('walker_leg_geo', () => new THREE.BoxGeometry(0.13, 0.5, 0.14));
  const shoeGeo = getGeo('walker_shoe_geo', () => new THREE.BoxGeometry(0.14, 0.1, 0.22));
  const buildLeg = (name: string, xPos: number) => {
    const pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(xPos, 0.54, 0);
    const leg = new THREE.Mesh(legGeo, shortsMat);
    leg.position.y = -0.25;
    leg.castShadow = true;
    pivot.add(leg);
    const shoe = new THREE.Mesh(shoeGeo, shoeMat);
    shoe.position.set(0, -0.5, 0.04);
    pivot.add(shoe);
    return pivot;
  };
  g.add(buildLeg('walker_left_leg', -0.09));
  g.add(buildLeg('walker_right_leg', 0.09));

  const torso = new THREE.Mesh(getGeo('res_torso', () => new THREE.BoxGeometry(0.36, 0.48, 0.2)), shirtMat);
  torso.position.set(0, 0.8, 0);
  torso.castShadow = true;
  g.add(torso);

  const armGeo = getGeo('res_arm', () => new THREE.BoxGeometry(0.11, 0.42, 0.11));
  const buildArm = (name: string, xPos: number) => {
    const pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(xPos, 0.96, 0);
    const mesh = new THREE.Mesh(armGeo, skinMat);
    mesh.position.y = -0.2;
    pivot.add(mesh);
    return pivot;
  };
  g.add(buildArm('walker_left_arm', -0.24));
  g.add(buildArm('walker_right_arm', 0.24));

  const head = new THREE.Mesh(getGeo('res_head', () => new THREE.SphereGeometry(0.15, 8, 8)), skinMat);
  head.position.set(0, 1.18, 0);
  head.castShadow = true;
  g.add(head);

  const hair = new THREE.Mesh(
    getGeo('res_hair', () => new THREE.SphereGeometry(0.16, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58)),
    hairMat
  );
  hair.position.set(0, 1.2, 0);
  g.add(hair);

  if (withDog) {
    const dog = createResidentDogMesh(`${seedKey}_pet`);
    dog.name = 'walker_pet_dog';
    dog.position.set(0.46, 0, 0.55);
    g.add(dog);

    // Subtle red leash line connecting right hand to dog collar
    const leashMat = getMat('dog_collar_red', () => new THREE.MeshLambertMaterial({ color: 0xef4444 }));
    const leash = createBeamBetweenPoints(
      new THREE.Vector3(0.24, 0.62, 0.08),
      new THREE.Vector3(0.46, 0.34, 0.7),
      0.022,
      leashMat
    );
    leash.castShadow = false;
    g.add(leash);
  }

  return g;
}

/**
 * Creates pooled translucent rain puddle ripples on asphalt roads (visible only during rain/storm).
 */
export function createRainRipplesMesh(
  roadCells: GridCellInfo[] | undefined,
  bounds: VillageSkyBounds,
  maxRipples = 18
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'rain_ripples_group';
  group.visible = false;

  const ringGeo = getGeo('rain_ripple_ring', () => new THREE.RingGeometry(0.14, 0.22, 12));
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  const spots: Array<[number, number]> = [];
  if (roadCells && roadCells.length > 0) {
    const step = Math.max(1, Math.floor(roadCells.length / maxRipples));
    for (let i = 0; i < roadCells.length && spots.length < maxRipples; i += step) {
      const rc = roadCells[i];
      spots.push([rc.worldX + ((i % 3) - 1) * 0.45, rc.worldZ + (((i * 2) % 3) - 1) * 0.45]);
    }
  } else {
    for (let i = 0; i < Math.min(12, maxRipples); i++) {
      const t = i / 12;
      spots.push([bounds.centerX + (t - 0.5) * bounds.spanX * 0.5, bounds.centerZ + ((i % 3) - 1) * 6]);
    }
  }

  spots.forEach(([x, z], idx) => {
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.name = `rain_ripple_${idx}`;
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.055, z);
    ring.userData = { phase: idx * 0.63, speed: 1.15 + (idx % 3) * 0.22 };
    group.add(ring);
  });

  group.userData = { ringMat };
  return group;
}

/**
 * Creates playful micro-wildlife over common parks (or village center fallback):
 * - Sunny daytime: fluttering pastel butterflies (`park_butterflies_group`)
 * - Nighttime: soft glowing golden fireflies (`park_fireflies_group`)
 */
export function createParkNatureFxMesh(
  parkCells: GridCellInfo[] | undefined,
  bounds: VillageSkyBounds
): { butterflies: THREE.Group; fireflies: THREE.Group } {
  const anchors: Array<{ x: number; z: number }> = [];
  if (parkCells && parkCells.length > 0) {
    const step = Math.max(1, Math.floor(parkCells.length / 6));
    for (let i = 0; i < parkCells.length && anchors.length < 6; i += step) {
      anchors.push({ x: parkCells[i].worldX, z: parkCells[i].worldZ });
    }
  } else {
    anchors.push(
      { x: bounds.centerX - 4, z: bounds.centerZ - 2 },
      { x: bounds.centerX + 4, z: bounds.centerZ + 2 },
      { x: bounds.centerX, z: bounds.centerZ }
    );
  }

  // 1. Daytime Butterflies
  const butterflies = new THREE.Group();
  butterflies.name = 'park_butterflies_group';
  const wingGeo = getGeo('butterfly_wing_geo', () => new THREE.PlaneGeometry(0.16, 0.12));
  const colors = [0xfef08a, 0xf9a8d4, 0x93c5fd, 0xfdba74];

  anchors.forEach((a, idx) => {
    const bf = new THREE.Group();
    bf.name = `park_butterfly_${idx}`;
    const mat = getMat(`butterfly_mat_${colors[idx % colors.length]}`, () =>
      new THREE.MeshBasicMaterial({ color: colors[idx % colors.length], side: THREE.DoubleSide })
    );

    const lw = new THREE.Mesh(wingGeo, mat);
    lw.name = 'bf_left_wing';
    lw.position.x = -0.08;
    bf.add(lw);

    const rw = new THREE.Mesh(wingGeo, mat);
    rw.name = 'bf_right_wing';
    rw.position.x = 0.08;
    bf.add(rw);

    bf.position.set(a.x, 1.1, a.z);
    bf.userData = {
      anchorX: a.x,
      anchorZ: a.z,
      radiusX: 1.2 + (idx % 3) * 0.45,
      radiusZ: 0.9 + ((idx + 1) % 3) * 0.35,
      phase: idx * 1.45,
      speed: 0.85 + (idx % 3) * 0.2
    };
    butterflies.add(bf);
  });

  // 2. Nighttime Glowing Fireflies
  const fireflies = new THREE.Group();
  fireflies.name = 'park_fireflies_group';
  fireflies.visible = false;
  const ffGeo = getGeo('firefly_orb_geo', () => new THREE.SphereGeometry(0.065, 6, 6));
  const ffMat = getMat('firefly_orb_mat', () =>
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.88 })
  );

  const ffCount = Math.min(12, anchors.length * 2);
  for (let i = 0; i < ffCount; i++) {
    const a = anchors[i % anchors.length];
    const orb = new THREE.Mesh(ffGeo, ffMat);
    orb.name = `park_firefly_${i}`;
    orb.position.set(a.x, 0.9, a.z);
    orb.userData = {
      anchorX: a.x + ((i % 2) * 2 - 1) * 0.6,
      anchorZ: a.z + (((i >> 1) % 2) * 2 - 1) * 0.6,
      phase: i * 1.17,
      speed: 0.55 + (i % 4) * 0.14
    };
    fireflies.add(orb);
  }

  return { butterflies, fireflies };
}
