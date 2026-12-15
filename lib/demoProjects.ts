import { supabase } from '@/lib/supabase';
import { readTrustedActor } from '@/lib/auth/trustedActor';

export type DemoGridCellType =
  | 'plot'
  | 'road'
  | 'park'
  | 'fence-h'
  | 'fence-v'
  | 'infra-h'
  | 'infra-v'
  | 'sidewalk-h'
  | 'sidewalk-v'
  | 'drainage-h'
  | 'drainage-v'
  | 'manhole';
export type SidewalkWidthM = 0.85 | 1.15;
export type DrainagePipeSpec = 'rcp-40-std' | 'rcp-60-std' | 'rcp-60-tis3';
export type ManholeSpec = 'mh-070' | 'mh-080' | 'wq-100';
export type ManholeOutletType = 'none' | '1-way' | '2-way-straight' | '2-way-elbow' | '3-way' | '4-way';
export type DrainageFlowDir = 'none' | 'forward' | 'reverse';
export type PipeArrowDirection = 'up' | 'down' | 'left' | 'right';
export type DemoPlotStatus = 'none' | 'on-track' | 'ahead' | 'delayed' | 'completed' | 'ready_for_sale' | 'transferred';

export const SIDEWALK_WIDTH_OPTIONS: ReadonlyArray<{ widthM: SidewalkWidthM; label: string; shortLabel: string; description: string }> = [
  { widthM: 0.85, label: '0.85 ม. (ปกติ)', shortLabel: '0.85 ม.', description: 'ทางเท้าปกติ (ฝั่งไม่มีเสาไฟฟ้า)' },
  { widthM: 1.15, label: '1.15 ม. (ฝั่งเสาไฟ)', shortLabel: '1.15 ม. ⚡', description: 'ทางเท้าฝั่งเสาไฟฟ้า' },
];

export const DRAINAGE_PIPE_OPTIONS: ReadonlyArray<{
  spec: DrainagePipeSpec;
  label: string;
  shortLabel: string;
  diameterM: 0.4 | 0.6;
}> = [
  {
    spec: 'rcp-40-std',
    label: 'ท่อ คสล. ธรรมดา ขนาด 0.40x1.00 ม. อัดแรง',
    shortLabel: 'Ø0.40 ธรรมดา',
    diameterM: 0.4,
  },
  {
    spec: 'rcp-60-std',
    label: 'ท่อ คสล. ธรรมดา ขนาด 0.60x1.00 ม. อัดแรง',
    shortLabel: 'Ø0.60 ธรรมดา',
    diameterM: 0.6,
  },
  {
    spec: 'rcp-60-tis3',
    label: 'ท่อ คสล. มอก. ชั้น 3 ขนาด 0.60x1.00 ม.',
    shortLabel: 'Ø0.60 มอก.ชั้น 3',
    diameterM: 0.6,
  },
];

export const MANHOLE_SPEC_OPTIONS: ReadonlyArray<{
  spec: ManholeSpec;
  label: string;
  shortLabel: string;
  sizeM: 0.7 | 0.8 | 1.0;
}> = [
  { spec: 'mh-070', label: 'บ่อพัก 0.70 เมตร', shortLabel: 'บ่อพัก 0.70 ม.', sizeM: 0.7 },
  { spec: 'mh-080', label: 'บ่อพัก 0.80 เมตร', shortLabel: 'บ่อพัก 0.80 ม.', sizeM: 0.8 },
  { spec: 'wq-100', label: 'บ่อตรวจคุณภาพน้ำ 1.00 เมตร', shortLabel: 'บ่อตรวจน้ำ 1.00 ม.', sizeM: 1.0 },
];

export const MANHOLE_OUTLET_LABELS: Record<ManholeOutletType, { label: string; shortLabel: string }> = {
  none: { label: 'รอต่อท่อ (ยังไม่เชื่อมท่อ)', shortLabel: 'รอต่อท่อ' },
  '1-way': { label: '1 ทาง', shortLabel: '1 ทาง' },
  '2-way-straight': { label: '2 ทางตรง', shortLabel: '2 ทางตรง' },
  '2-way-elbow': { label: '2 ทางฉาก', shortLabel: '2 ทางฉาก' },
  '3-way': { label: '3 ทาง', shortLabel: '3 ทาง' },
  '4-way': { label: '4 ทาง', shortLabel: '4 ทาง' },
};

export interface ManholeOutletAnalysis {
  outletType: ManholeOutletType;
  label: string;
  shortLabel: string;
  count: number;
  connections: {
    top: boolean;
    bottom: boolean;
    left: boolean;
    right: boolean;
  };
  connectedPipeSpecs: DrainagePipeSpec[];
}

export interface ManholeSpecOutletCounts {
  total: number;
  none: number;
  '1-way': number;
  '2-way-straight': number;
  '2-way-elbow': number;
  '3-way': number;
  '4-way': number;
}

export interface ManholeNetworkAnalysis {
  byCoord: Map<string, ManholeOutletAnalysis>;
  summaryBySpec: Record<ManholeSpec, ManholeSpecOutletCounts>;
}

function emptyManholeSpecCounts(): ManholeSpecOutletCounts {
  return { total: 0, none: 0, '1-way': 0, '2-way-straight': 0, '2-way-elbow': 0, '3-way': 0, '4-way': 0 };
}

/**
 * Automatically classifies every manhole / water-quality inspection pit by inspecting
 * the 4 adjacent drainage pipe edges (top, bottom, left, right) around vertex (x, y).
 */
export function analyzeManholeOutlets(
  mapGrid: ReadonlyArray<{ type: string; x: number; y: number; pipeSpec?: string; manholeSpec?: string }>,
): ManholeNetworkAnalysis {
  const drainageEdges = new Map<string, DrainagePipeSpec>();
  for (const cell of mapGrid) {
    if (cell.type === 'drainage-h') {
      const spec: DrainagePipeSpec =
        cell.pipeSpec === 'rcp-60-tis3' || cell.pipeSpec === 'rcp-60-std' ? cell.pipeSpec : 'rcp-40-std';
      drainageEdges.set(`h:${cell.x}:${cell.y}`, spec);
    } else if (cell.type === 'drainage-v') {
      const spec: DrainagePipeSpec =
        cell.pipeSpec === 'rcp-60-tis3' || cell.pipeSpec === 'rcp-60-std' ? cell.pipeSpec : 'rcp-40-std';
      drainageEdges.set(`v:${cell.x}:${cell.y}`, spec);
    }
  }

  const byCoord = new Map<string, ManholeOutletAnalysis>();
  const summaryBySpec: Record<ManholeSpec, ManholeSpecOutletCounts> = {
    'mh-070': emptyManholeSpecCounts(),
    'mh-080': emptyManholeSpecCounts(),
    'wq-100': emptyManholeSpecCounts(),
  };

  for (const cell of mapGrid) {
    if (cell.type !== 'manhole') continue;
    const topSpec = drainageEdges.get(`v:${cell.x}:${cell.y - 1}`);
    const bottomSpec = drainageEdges.get(`v:${cell.x}:${cell.y}`);
    const leftSpec = drainageEdges.get(`h:${cell.x - 1}:${cell.y}`);
    const rightSpec = drainageEdges.get(`h:${cell.x}:${cell.y}`);

    const top = Boolean(topSpec);
    const bottom = Boolean(bottomSpec);
    const left = Boolean(leftSpec);
    const right = Boolean(rightSpec);
    const count = (top ? 1 : 0) + (bottom ? 1 : 0) + (left ? 1 : 0) + (right ? 1 : 0);

    let outletType: ManholeOutletType;
    if (count === 0) outletType = 'none';
    else if (count === 1) outletType = '1-way';
    else if (count === 2) outletType = (top && bottom) || (left && right) ? '2-way-straight' : '2-way-elbow';
    else if (count === 3) outletType = '3-way';
    else outletType = '4-way';

    const connectedPipeSpecs = Array.from(
      new Set([topSpec, bottomSpec, leftSpec, rightSpec].filter((s): s is DrainagePipeSpec => Boolean(s))),
    );
    const meta = MANHOLE_OUTLET_LABELS[outletType];

    byCoord.set(`${cell.x}:${cell.y}`, {
      outletType,
      label: meta.label,
      shortLabel: meta.shortLabel,
      count,
      connections: { top, bottom, left, right },
      connectedPipeSpecs,
    });

    const specKey: ManholeSpec =
      cell.manholeSpec === 'wq-100' || cell.manholeSpec === 'mh-080' ? cell.manholeSpec : 'mh-070';
    summaryBySpec[specKey].total += 1;
    summaryBySpec[specKey][outletType] += 1;
  }

  return { byCoord, summaryBySpec };
}

export const MANHOLE_HALF_WIDTH_M: Record<ManholeSpec, number> = {
  'mh-070': 0.35,
  'mh-080': 0.4,
  'wq-100': 0.5,
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Rule 1B (per-span rounding for 1.00 m RCP pipe sections):
 * - Remainder === 0 -> whole sections
 * - 0 < remainder <= 0.50 m -> +0.5 section (half-pipe cut)
 * - remainder > 0.50 m -> +1 full section
 */
export function calculatePipeSections1B(netLengthM: number): number {
  if (!Number.isFinite(netLengthM) || netLengthM <= 0) return 0;
  const rounded = round2(netLengthM);
  const whole = Math.floor(rounded);
  const remainder = round2(rounded - whole);
  if (remainder <= 0) return whole;
  if (remainder <= 0.5) return whole + 0.5;
  return whole + 1;
}

export interface DrainageSpanEndpoint {
  x: number;
  y: number;
  coordKey: string;
  manholeCode: string | null;
  manholeSpec: ManholeSpec | null;
  halfWidthDeductM: number;
}

export interface DrainagePipeSpan {
  spanId: string;
  anchorCellId: string;
  pipeSpec: DrainagePipeSpec;
  edgeCellIds: string[];
  edgeCount: number;
  start: DrainageSpanEndpoint;
  end: DrainageSpanEndpoint;
  label: string;
  forwardLabel: string;
  reverseLabel: string;
  flowDir: DrainageFlowDir;
  manualFlowDir: DrainageFlowDir;
  flowSource: 'auto' | 'manual' | 'none';
  midX: number;
  midY: number;
  distanceM: number | null;
  deductionM: number;
  netLengthM: number | null;
  sections1B: number | null;
}

export interface DrainagePipeSpecSummary {
  spec: DrainagePipeSpec;
  spanCount: number;
  measuredSpanCount: number;
  totalCenterToCenterM: number;
  totalDeductionM: number;
  totalNetLengthM: number;
  totalSections1B: number;
  orderWholeSections: number;
}

export interface DrainageNetworkSummary {
  manholeCodesByCoord: Map<string, string>;
  edgeArrowByCellId: Map<string, PipeArrowDirection>;
  spans: DrainagePipeSpan[];
  summaryByPipeSpec: Record<DrainagePipeSpec, DrainagePipeSpecSummary>;
  totalMeasuredSpans: number;
  totalSpans: number;
  grandTotalCenterToCenterM: number;
  grandTotalDeductionM: number;
  grandTotalNetLengthM: number;
  grandTotalSections1B: number;
}

interface InternalDrainageEdge {
  cellId: string;
  dir: 'h' | 'v';
  x: number;
  y: number;
  aKey: string;
  bKey: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  pipeSpec: DrainagePipeSpec;
  spanDistanceM?: number;
  flowDir?: 'forward' | 'reverse';
}

/**
 * Extracts all drainage pipe spans between manholes (and open pipe ends),
 * assigns stable MH-1 / WQ-1 codes, deducts half-manhole widths from C-C distances,
 * computes per-span and per-spec 1B pipe section totals, and resolves flow arrows per edge.
 */
export function analyzeDrainageSpans(
  mapGrid: ReadonlyArray<{
    id?: string;
    type: string;
    x: number;
    y: number;
    pipeSpec?: string;
    manholeSpec?: string;
    spanDistanceM?: number;
    flowDir?: string;
  }>,
): DrainageNetworkSummary {
  // 1. Collect & sort manholes top-to-bottom, left-to-right for deterministic codes (MH-1.., WQ-1..)
  const manholes = mapGrid
    .filter(c => c.type === 'manhole')
    .map(c => ({
      x: c.x,
      y: c.y,
      coordKey: `${c.x}:${c.y}`,
      spec: (c.manholeSpec === 'wq-100' || c.manholeSpec === 'mh-080' ? c.manholeSpec : 'mh-070') as ManholeSpec,
    }))
    .sort((a, b) => (a.y - b.y) || (a.x - b.x));

  const manholeByCoord = new Map<string, { x: number; y: number; spec: ManholeSpec; code: string }>();
  const manholeCodesByCoord = new Map<string, string>();
  let mhIndex = 0;
  let wqIndex = 0;
  for (const mh of manholes) {
    if (manholeByCoord.has(mh.coordKey)) continue;
    const code = mh.spec === 'wq-100' ? `WQ-${++wqIndex}` : `MH-${++mhIndex}`;
    manholeByCoord.set(mh.coordKey, { x: mh.x, y: mh.y, spec: mh.spec, code });
    manholeCodesByCoord.set(mh.coordKey, code);
  }

  // 2. Build undirected edge list & adjacency map for drainage pipes
  const edges: InternalDrainageEdge[] = [];
  const adj = new Map<string, InternalDrainageEdge[]>();
  const addAdj = (key: string, edge: InternalDrainageEdge) => {
    const bucket = adj.get(key);
    if (bucket) bucket.push(edge);
    else adj.set(key, [edge]);
  };

  for (const c of mapGrid) {
    if (c.type !== 'drainage-h' && c.type !== 'drainage-v') continue;
    const dir = c.type === 'drainage-h' ? 'h' : 'v';
    const ax = c.x;
    const ay = c.y;
    const bx = dir === 'h' ? c.x + 1 : c.x;
    const by = dir === 'v' ? c.y + 1 : c.y;
    const aKey = `${ax}:${ay}`;
    const bKey = `${bx}:${by}`;
    const pipeSpec: DrainagePipeSpec =
      c.pipeSpec === 'rcp-60-tis3' || c.pipeSpec === 'rcp-60-std' ? c.pipeSpec : 'rcp-40-std';
    const cellId = c.id || `drainage-${dir}-${c.x}-${c.y}`;
    const edge: InternalDrainageEdge = {
      cellId,
      dir,
      x: c.x,
      y: c.y,
      aKey,
      bKey,
      ax,
      ay,
      bx,
      by,
      pipeSpec,
      spanDistanceM:
        typeof c.spanDistanceM === 'number' && Number.isFinite(c.spanDistanceM) && c.spanDistanceM > 0
          ? round2(c.spanDistanceM)
          : undefined,
      flowDir: c.flowDir === 'forward' || c.flowDir === 'reverse' ? c.flowDir : undefined,
    };
    edges.push(edge);
    addAdj(aKey, edge);
    addAdj(bKey, edge);
  }

  const isStopVertex = (vKey: string): boolean => {
    if (manholeByCoord.has(vKey)) return true;
    const inc = adj.get(vKey);
    if (!inc || inc.length !== 2) return true;
    return inc[0].pipeSpec !== inc[1].pipeSpec;
  };

  const makeEndpoint = (vKey: string): DrainageSpanEndpoint => {
    const [xs, ys] = vKey.split(':');
    const x = Number(xs);
    const y = Number(ys);
    const mh = manholeByCoord.get(vKey);
    if (mh) {
      return {
        x,
        y,
        coordKey: vKey,
        manholeCode: mh.code,
        manholeSpec: mh.spec,
        halfWidthDeductM: MANHOLE_HALF_WIDTH_M[mh.spec],
      };
    }
    return {
      x,
      y,
      coordKey: vKey,
      manholeCode: null,
      manholeSpec: null,
      halfWidthDeductM: 0,
    };
  };

  const visitedEdges = new Set<string>();
  const rawSpans: Array<{ startKey: string; endKey: string; chain: InternalDrainageEdge[] }> = [];

  const traceChain = (startKey: string, firstEdge: InternalDrainageEdge) => {
    const chain: InternalDrainageEdge[] = [firstEdge];
    visitedEdges.add(firstEdge.cellId);
    let currKey = firstEdge.aKey === startKey ? firstEdge.bKey : firstEdge.aKey;

    while (!isStopVertex(currKey) && currKey !== startKey) {
      const inc = adj.get(currKey) ?? [];
      const nextEdge = inc.find(e => !visitedEdges.has(e.cellId));
      if (!nextEdge) break;
      visitedEdges.add(nextEdge.cellId);
      chain.push(nextEdge);
      currKey = nextEdge.aKey === currKey ? nextEdge.bKey : nextEdge.aKey;
    }

    rawSpans.push({ startKey, endKey: currKey, chain });
  };

  // Start from all stop vertices (manholes, junctions, spec transitions, dead ends)
  const sortedVertexKeys = Array.from(adj.keys()).sort((a, b) => {
    const [ax, ay] = a.split(':').map(Number);
    const [bx, by] = b.split(':').map(Number);
    return (ay - by) || (ax - bx);
  });

  for (const vKey of sortedVertexKeys) {
    if (!isStopVertex(vKey)) continue;
    const inc = (adj.get(vKey) ?? []).slice().sort((a, b) => a.cellId.localeCompare(b.cellId));
    for (const edge of inc) {
      if (visitedEdges.has(edge.cellId)) continue;
      traceChain(vKey, edge);
    }
  }

  // Fallback for any pure closed loop with zero manholes / zero junctions
  for (const edge of edges) {
    if (visitedEdges.has(edge.cellId)) continue;
    traceChain(edge.aKey, edge);
  }

  // 2.5 Compute shortest-path distance (in edge hops) from every wq-100 water quality pit (sink)
  // so water automatically flows downstream toward the nearest wq-100 pit.
  const distFromSink = new Map<string, number>();
  const bfsQueue: string[] = [];
  for (const [vKey, mh] of manholeByCoord.entries()) {
    if (mh.spec === 'wq-100' && adj.has(vKey)) {
      distFromSink.set(vKey, 0);
      bfsQueue.push(vKey);
    }
  }
  for (let head = 0; head < bfsQueue.length; head++) {
    const currKey = bfsQueue[head];
    const currDist = distFromSink.get(currKey)!;
    for (const edge of adj.get(currKey) ?? []) {
      const nextKey = edge.aKey === currKey ? edge.bKey : edge.aKey;
      if (!distFromSink.has(nextKey)) {
        distFromSink.set(nextKey, currDist + 1);
        bfsQueue.push(nextKey);
      }
    }
  }

  const edgeArrowByCellId = new Map<string, PipeArrowDirection>();

  const spans: DrainagePipeSpan[] = rawSpans.map(({ startKey, endKey, chain }) => {
    const epA = makeEndpoint(startKey);
    const epB = makeEndpoint(endKey);
    // Order endpoints cleanly: manhole first (or top-to-bottom, left-to-right)
    const shouldSwap =
      (!epA.manholeCode && Boolean(epB.manholeCode))
      || (Boolean(epA.manholeCode) === Boolean(epB.manholeCode) && ((epB.y < epA.y) || (epB.y === epA.y && epB.x < epA.x)));
    const start = shouldSwap ? epB : epA;
    const end = shouldSwap ? epA : epB;
    const orderedChain = shouldSwap ? [...chain].reverse() : chain;

    // Anchor cell is deterministically the lexicographically smallest cellId in the span
    const sortedCellIds = orderedChain.map(e => e.cellId).sort();
    const anchorCellId = sortedCellIds[0];
    const spanId = `${start.coordKey}__${end.coordKey}__${anchorCellId}`;

    // Read distance and manual flow override from anchor cell first, or fallback to any cell in chain
    const anchorEdge = orderedChain.find(e => e.cellId === anchorCellId);
    const fallbackEdge = orderedChain.find(e => e.spanDistanceM !== undefined);
    const distanceM = anchorEdge?.spanDistanceM ?? fallbackEdge?.spanDistanceM ?? null;
    const fallbackFlow = orderedChain.find(e => e.flowDir !== undefined);
    const manualFlowDir: DrainageFlowDir = anchorEdge?.flowDir ?? fallbackFlow?.flowDir ?? 'none';

    // Determine effective flow direction: manual override takes priority; otherwise auto-route toward wq-100.
    let flowDir: DrainageFlowDir = 'none';
    let flowSource: 'auto' | 'manual' | 'none' = 'none';
    if (manualFlowDir !== 'none') {
      flowDir = manualFlowDir;
      flowSource = 'manual';
    } else if (distFromSink.size > 0) {
      const startDeg = (adj.get(start.coordKey) ?? []).length;
      const endDeg = (adj.get(end.coordKey) ?? []).length;
      const startIsWq = start.manholeSpec === 'wq-100';
      const endIsWq = end.manholeSpec === 'wq-100';
      const startIsOpenEnd = !start.manholeCode && startDeg === 1;
      const endIsOpenEnd = !end.manholeCode && endDeg === 1;

      if (startIsWq && endIsOpenEnd) {
        // Outfall pipe discharging from water quality pit to open public drain
        flowDir = 'forward';
        flowSource = 'auto';
      } else if (endIsWq && startIsOpenEnd) {
        flowDir = 'reverse';
        flowSource = 'auto';
      } else {
        const dStart = distFromSink.get(start.coordKey);
        const dEnd = distFromSink.get(end.coordKey);
        if (dStart !== undefined && dEnd !== undefined) {
          if (dStart > dEnd) {
            flowDir = 'forward';
            flowSource = 'auto';
          } else if (dEnd > dStart) {
            flowDir = 'reverse';
            flowSource = 'auto';
          }
        }
      }
    }

    // Compute per-edge visual arrow direction along the chain from start -> end (or reversed)
    if (flowDir !== 'none') {
      let currKey = start.coordKey;
      for (const edge of orderedChain) {
        const forwardGoesAToB = edge.aKey === currKey;
        const goesAToB = flowDir === 'forward' ? forwardGoesAToB : !forwardGoesAToB;
        const arrow: PipeArrowDirection =
          edge.dir === 'h'
            ? (goesAToB ? 'right' : 'left')
            : (goesAToB ? 'down' : 'up');
        edgeArrowByCellId.set(edge.cellId, arrow);
        currKey = forwardGoesAToB ? edge.bKey : edge.aKey;
      }
    }

    // Midpoint along chain for placing the floating distance badge
    let midX = 0;
    let midY = 0;
    if (orderedChain.length % 2 === 1) {
      const midEdge = orderedChain[Math.floor(orderedChain.length / 2)];
      midX = midEdge.dir === 'h' ? midEdge.x + 0.5 : midEdge.x;
      midY = midEdge.dir === 'v' ? midEdge.y + 0.5 : midEdge.y;
    } else {
      const leftEdge = orderedChain[orderedChain.length / 2 - 1];
      const rightEdge = orderedChain[orderedChain.length / 2];
      const sharedKey =
        leftEdge.aKey === rightEdge.aKey || leftEdge.aKey === rightEdge.bKey
          ? leftEdge.aKey
          : leftEdge.bKey;
      const [mx, my] = sharedKey.split(':').map(Number);
      midX = mx;
      midY = my;
    }

    const deductionM = round2(start.halfWidthDeductM + end.halfWidthDeductM);
    const netLengthM = distanceM !== null ? round2(Math.max(0, distanceM - deductionM)) : null;
    const sections1B = netLengthM !== null ? calculatePipeSections1B(netLengthM) : null;

    const startLabel = start.manholeCode ?? 'ปลายท่อ';
    const endLabel = end.manholeCode ?? 'ปลายท่อ';
    const forwardLabel = `${startLabel} → ${endLabel}`;
    const reverseLabel = `${endLabel} → ${startLabel}`;
    const label =
      flowDir === 'forward'
        ? forwardLabel
        : flowDir === 'reverse'
          ? reverseLabel
          : `${startLabel} ↔ ${endLabel}`;

    return {
      spanId,
      anchorCellId,
      pipeSpec: orderedChain[0].pipeSpec,
      edgeCellIds: orderedChain.map(e => e.cellId),
      edgeCount: orderedChain.length,
      start,
      end,
      label,
      forwardLabel,
      reverseLabel,
      flowDir,
      manualFlowDir,
      flowSource,
      midX,
      midY,
      distanceM,
      deductionM,
      netLengthM,
      sections1B,
    };
  });

  spans.sort((a, b) => (a.start.y - b.start.y) || (a.start.x - b.start.x) || a.spanId.localeCompare(b.spanId));

  const emptySummary = (spec: DrainagePipeSpec): DrainagePipeSpecSummary => ({
    spec,
    spanCount: 0,
    measuredSpanCount: 0,
    totalCenterToCenterM: 0,
    totalDeductionM: 0,
    totalNetLengthM: 0,
    totalSections1B: 0,
    orderWholeSections: 0,
  });

  const summaryByPipeSpec: Record<DrainagePipeSpec, DrainagePipeSpecSummary> = {
    'rcp-40-std': emptySummary('rcp-40-std'),
    'rcp-60-std': emptySummary('rcp-60-std'),
    'rcp-60-tis3': emptySummary('rcp-60-tis3'),
  };

  let totalMeasuredSpans = 0;
  let grandTotalCenterToCenterM = 0;
  let grandTotalDeductionM = 0;
  let grandTotalNetLengthM = 0;
  let grandTotalSections1B = 0;
  for (const span of spans) {
    const bucket = summaryByPipeSpec[span.pipeSpec];
    bucket.spanCount += 1;
    if (span.distanceM !== null && span.netLengthM !== null && span.sections1B !== null) {
      totalMeasuredSpans += 1;
      bucket.measuredSpanCount += 1;
      bucket.totalCenterToCenterM = round2(bucket.totalCenterToCenterM + span.distanceM);
      bucket.totalDeductionM = round2(bucket.totalDeductionM + span.deductionM);
      bucket.totalNetLengthM = round2(bucket.totalNetLengthM + span.netLengthM);
      bucket.totalSections1B = round2(bucket.totalSections1B + span.sections1B);
      bucket.orderWholeSections = Math.ceil(bucket.totalSections1B);

      grandTotalCenterToCenterM = round2(grandTotalCenterToCenterM + span.distanceM);
      grandTotalDeductionM = round2(grandTotalDeductionM + span.deductionM);
      grandTotalNetLengthM = round2(grandTotalNetLengthM + span.netLengthM);
      grandTotalSections1B = round2(grandTotalSections1B + span.sections1B);
    }
  }

  return {
    manholeCodesByCoord,
    edgeArrowByCellId,
    spans,
    summaryByPipeSpec,
    totalMeasuredSpans,
    totalSpans: spans.length,
    grandTotalCenterToCenterM,
    grandTotalDeductionM,
    grandTotalNetLengthM,
    grandTotalSections1B,
  };
}

export interface DemoGridCell {
  id: string;
  type: DemoGridCellType;
  x: number;
  y: number;
  plotId?: string | null;
  widthM?: SidewalkWidthM;
  pipeSpec?: DrainagePipeSpec;
  manholeSpec?: ManholeSpec;
  spanDistanceM?: number;
  flowDir?: 'forward' | 'reverse';
}

export interface DemoPlot {
  id: string;
  plot_name: string;
  house_type_id?: string | null;
  type?: string;
  foreman?: string;
  is_completed?: boolean;
  has_customer?: boolean;
  sale_status?: string | null;
  highlight_color?: string | null;
  highlight_note?: string | null;
  progress?: number;
  planned?: number;
  status?: DemoPlotStatus;
}

export interface DemoLayout {
  version: 2;
  cols: number;
  rows: number;
  mapGrid: DemoGridCell[];
  plots: DemoPlot[];
}

export interface DemoProject {
  id: string;
  name: string;
  layout_data: DemoLayout;
  revision: number;
  created_at: string;
  updated_at: string;
  created_by: string;
}

export const DEFAULT_DEMO_COLS = 40;
export const DEFAULT_DEMO_ROWS = 24;
export const MIN_DEMO_GRID = 4;
export const MAX_DEMO_COLS = 100;
export const MAX_DEMO_ROWS = 80;

const table = 'admin_demo_projects';
const projection = 'id,name,layout_data,revision,created_at,updated_at,created_by';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const gridCellTypes = new Set<string>([
  'plot', 'road', 'park', 'fence-h', 'fence-v', 'infra-h', 'infra-v', 'sidewalk-h', 'sidewalk-v', 'drainage-h', 'drainage-v', 'manhole',
]);
const edgeCellTypes = new Set<string>(['fence-h', 'fence-v', 'infra-h', 'infra-v', 'sidewalk-h', 'sidewalk-v', 'drainage-h', 'drainage-v', 'manhole']);
const sidewalkCellTypes = new Set<string>(['sidewalk-h', 'sidewalk-v']);
const drainageCellTypes = new Set<string>(['drainage-h', 'drainage-v']);
const validSidewalkWidths = new Set<number>([0.85, 1.15]);
const validPipeSpecs = new Set<string>(['rcp-40-std', 'rcp-60-std', 'rcp-60-tis3']);
const validManholeSpecs = new Set<string>(['mh-070', 'mh-080', 'wq-100']);
const plotStatuses = new Set<string>(['none', 'on-track', 'ahead', 'delayed', 'completed', 'ready_for_sale', 'transferred']);
const legacyV1Kinds = new Set<string>(['plot', 'road', 'earthwork', 'fence', 'drainage', 'water', 'electric', 'pole', 'walkway']);
const invalidData = 'ข้อมูลโครงการ Demo ไม่ถูกต้อง กรุณาโหลดใหม่';
const changedSession = 'บัญชีผู้ใช้เปลี่ยนระหว่างดำเนินการ กรุณาเปิดโครงการ Demo ใหม่';

export function isDemoAccessError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : '';
  return message === changedSession
    || message.includes('เฉพาะ Admin')
    || message.includes('ยังยืนยันสิทธิ์ของบัญชีไม่ได้');
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function hasControlChars(value: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(value);
}

function clampGridSize(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

export function validateDemoProjectName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || [...value.trim()].length > 100 || hasControlChars(value)) {
    throw new Error('กรุณาระบุชื่อโครงการ Demo ความยาว 1–100 ตัวอักษร');
  }
  return value.trim();
}

export function createEmptyDemoLayout(cols = DEFAULT_DEMO_COLS, rows = DEFAULT_DEMO_ROWS): DemoLayout {
  return {
    version: 2,
    cols: clampGridSize(cols, MIN_DEMO_GRID, MAX_DEMO_COLS, DEFAULT_DEMO_COLS),
    rows: clampGridSize(rows, MIN_DEMO_GRID, MAX_DEMO_ROWS, DEFAULT_DEMO_ROWS),
    mapGrid: [],
    plots: [],
  };
}

export interface StarterHouseTypeRef {
  id: string;
  type_name?: string;
  name?: string;
  floor_count?: number | null;
  is_infrastructure?: boolean;
}

/**
 * Generates a clean 10-plot starter layout on a 26x16 grid:
 * - North row (A-01..A-05): 5 single-story houses (บ้านชั้นเดียว)
 * - Center road: y = 6..7 between North & South plots
 * - South row (B-01..B-05): 5 two-story houses (บ้านสองชั้น)
 */
export function createStarter10PlotsLayout(houseTypes: ReadonlyArray<StarterHouseTypeRef> = []): DemoLayout {
  const cols = 26;
  const rows = 16;
  const nonInfraTypes = houseTypes.filter(ht => !ht.is_infrastructure);
  const singleStoryType = nonInfraTypes.find(ht => {
    const label = `${ht.type_name ?? ''} ${ht.name ?? ''}`;
    return ht.floor_count === 1 || label.includes('ชั้นเดียว') || label.includes('1 ชั้น');
  });
  const twoStoryType = nonInfraTypes.find(ht => {
    const label = `${ht.type_name ?? ''} ${ht.name ?? ''}`;
    return ht.floor_count === 2 || label.includes('สองชั้น') || label.includes('2 ชั้น');
  });

  const singleStoryLabel = singleStoryType
    ? `บ้านชั้นเดียว (${singleStoryType.type_name || singleStoryType.name})`
    : 'บ้านชั้นเดียว';
  const twoStoryLabel = twoStoryType
    ? `บ้านสองชั้น (${twoStoryType.type_name || twoStoryType.name})`
    : 'บ้านสองชั้น';

  const plots: DemoPlot[] = [];
  const mapGrid: DemoGridCell[] = [];
  const startXs = [3, 7, 11, 15, 19];

  // 5 บ้านชั้นเดียว (ฝั่งเหนือ: A-01..A-05, y = 2..5)
  startXs.forEach((startX, index) => {
    const plotName = `A-0${index + 1}`;
    plots.push({
      id: plotName,
      plot_name: plotName,
      house_type_id: singleStoryType ? String(singleStoryType.id) : null,
      type: singleStoryLabel,
      progress: 0,
      planned: 0,
      status: 'none',
      is_completed: false,
      has_customer: false,
    });
    for (let x = startX; x < startX + 4; x++) {
      for (let y = 2; y <= 5; y++) {
        mapGrid.push({ id: `${x}-${y}`, type: 'plot', x, y, plotId: plotName });
      }
    }
  });

  // ถนน คสล. กว้าง 2 ช่องคั่นกลาง (y = 6..7, x = 1..24)
  for (let x = 1; x <= 24; x++) {
    for (let y = 6; y <= 7; y++) {
      mapGrid.push({ id: `${x}-${y}`, type: 'road', x, y });
    }
  }

  // 5 บ้านสองชั้น (ฝั่งใต้: B-01..B-05, y = 8..11)
  startXs.forEach((startX, index) => {
    const plotName = `B-0${index + 1}`;
    plots.push({
      id: plotName,
      plot_name: plotName,
      house_type_id: twoStoryType ? String(twoStoryType.id) : null,
      type: twoStoryLabel,
      progress: 0,
      planned: 0,
      status: 'none',
      is_completed: false,
      has_customer: false,
    });
    for (let x = startX; x < startX + 4; x++) {
      for (let y = 8; y <= 11; y++) {
        mapGrid.push({ id: `${x}-${y}`, type: 'plot', x, y, plotId: plotName });
      }
    }
  });

  return parseDemoLayout({ version: 2, cols, rows, mapGrid, plots });
}

/**
 * Pure read-only clone of a production project's layout_data and plots into an isolated DemoLayout.
 * Never mutates or writes back to production projects/plots.
 */
export function createDemoLayoutFromProduction(
  projectLayoutData: unknown,
  projectPlots: ReadonlyArray<Record<string, unknown>>,
): DemoLayout {
  const rawList = Array.isArray(projectLayoutData) ? projectLayoutData : [];
  const configCell = rawList.find(item => record(item) && item.type === 'config') as Record<string, unknown> | undefined;
  const cols = clampGridSize(Number(configCell?.cols ?? DEFAULT_DEMO_COLS), MIN_DEMO_GRID, MAX_DEMO_COLS, DEFAULT_DEMO_COLS);
  const rows = clampGridSize(Number(configCell?.rows ?? DEFAULT_DEMO_ROWS), MIN_DEMO_GRID, MAX_DEMO_ROWS, DEFAULT_DEMO_ROWS);

  const seenPlotIds = new Set<string>();
  const plots: DemoPlot[] = [];
  for (const rawPlot of projectPlots) {
    if (!record(rawPlot)) continue;
    const rawId = rawPlot.id !== undefined && rawPlot.id !== null ? String(rawPlot.id).trim() : '';
    if (!rawId || rawId.length > 100 || hasControlChars(rawId) || seenPlotIds.has(rawId)) continue;
    const rawName = typeof rawPlot.plot_name === 'string' && rawPlot.plot_name.trim() ? rawPlot.plot_name.trim() : rawId;
    if (rawName.length > 100 || hasControlChars(rawName)) continue;
    seenPlotIds.add(rawId);
    const houseTypeId = rawPlot.house_type_id !== undefined && rawPlot.house_type_id !== null && String(rawPlot.house_type_id).trim()
      ? String(rawPlot.house_type_id).trim().slice(0, 100)
      : null;
    const typeLabel = typeof rawPlot.type === 'string' && !hasControlChars(rawPlot.type)
      ? rawPlot.type.trim().slice(0, 100)
      : undefined;
    const foreman = typeof rawPlot.foreman === 'string' && !hasControlChars(rawPlot.foreman)
      ? rawPlot.foreman.trim().slice(0, 100)
      : undefined;
    const saleStatus = typeof rawPlot.sale_status === 'string' && !hasControlChars(rawPlot.sale_status)
      ? rawPlot.sale_status.trim().slice(0, 50)
      : null;
    const highlightColor = typeof rawPlot.highlight_color === 'string' && !hasControlChars(rawPlot.highlight_color)
      ? rawPlot.highlight_color.trim().slice(0, 30)
      : null;
    const highlightNote = typeof rawPlot.highlight_note === 'string' && !hasControlChars(rawPlot.highlight_note)
      ? rawPlot.highlight_note.trim().slice(0, 200)
      : null;
    const progressNum = Number(rawPlot.progress);
    const progress = Number.isFinite(progressNum) ? Math.max(0, Math.min(100, Math.round(progressNum))) : 0;

    plots.push({
      id: rawId,
      plot_name: rawName,
      house_type_id: houseTypeId,
      ...(typeLabel ? { type: typeLabel } : {}),
      ...(foreman ? { foreman } : {}),
      is_completed: Boolean(rawPlot.is_completed),
      has_customer: Boolean(rawPlot.has_customer),
      ...(saleStatus ? { sale_status: saleStatus } : {}),
      ...(highlightColor ? { highlight_color: highlightColor } : {}),
      ...(highlightNote ? { highlight_note: highlightNote } : {}),
      progress,
      planned: 0,
      status: rawPlot.is_completed ? 'transferred' : progress >= 100 ? 'completed' : progress > 0 ? 'on-track' : 'none',
    });
    if (plots.length >= 500) break;
  }

  const seenCellIds = new Set<string>();
  const mapGrid: DemoGridCell[] = [];
  for (const item of rawList) {
    if (!record(item) || typeof item.type !== 'string' || !gridCellTypes.has(item.type)) continue;
    const x = Number(item.x);
    const y = Number(item.y);
    const isEdge = edgeCellTypes.has(item.type);
    const maxX = isEdge ? cols : cols - 1;
    const maxY = isEdge ? rows : rows - 1;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > maxX || y < 0 || y > maxY) continue;
    const rawId = typeof item.id === 'string' && item.id.trim() && item.id.length <= 120 && !hasControlChars(item.id)
      ? item.id.trim()
      : `${item.type}-${x}-${y}`;
    if (seenCellIds.has(rawId)) continue;
    seenCellIds.add(rawId);
    const plotId = item.plotId !== undefined && item.plotId !== null && String(item.plotId).trim()
      ? String(item.plotId).trim().slice(0, 100)
      : null;
    const rawWidth = Number(item.widthM);
    const widthM: SidewalkWidthM | undefined = sidewalkCellTypes.has(item.type)
      ? (rawWidth === 1.15 ? 1.15 : 0.85)
      : undefined;
    const rawPipeSpec = typeof item.pipeSpec === 'string' && validPipeSpecs.has(item.pipeSpec)
      ? (item.pipeSpec as DrainagePipeSpec)
      : undefined;
    const pipeSpec: DrainagePipeSpec | undefined = drainageCellTypes.has(item.type)
      ? (rawPipeSpec ?? 'rcp-40-std')
      : undefined;
    const rawManholeSpec = typeof item.manholeSpec === 'string' && validManholeSpecs.has(item.manholeSpec)
      ? (item.manholeSpec as ManholeSpec)
      : undefined;
    const manholeSpec: ManholeSpec | undefined = item.type === 'manhole'
      ? (rawManholeSpec ?? 'mh-070')
      : undefined;
    const rawSpanDist = Number(item.spanDistanceM);
    const spanDistanceM: number | undefined = drainageCellTypes.has(item.type) && Number.isFinite(rawSpanDist) && rawSpanDist > 0 && rawSpanDist <= 5000
      ? round2(rawSpanDist)
      : undefined;
    const flowDir: 'forward' | 'reverse' | undefined =
      drainageCellTypes.has(item.type) && (item.flowDir === 'forward' || item.flowDir === 'reverse')
        ? item.flowDir
        : undefined;
    mapGrid.push({
      id: rawId,
      type: item.type as DemoGridCellType,
      x,
      y,
      ...(plotId ? { plotId } : {}),
      ...(widthM !== undefined ? { widthM } : {}),
      ...(pipeSpec !== undefined ? { pipeSpec } : {}),
      ...(manholeSpec !== undefined ? { manholeSpec } : {}),
      ...(spanDistanceM !== undefined ? { spanDistanceM } : {}),
      ...(flowDir !== undefined ? { flowDir } : {}),
    });
    if (mapGrid.length >= 12000) break;
  }

  return parseDemoLayout({ version: 2, cols, rows, mapGrid, plots });
}

function isValidLegacyV1Layout(value: Record<string, unknown>): boolean {
  if (!exactKeys(value, ['version', 'cols', 'rows', 'cells'])
    || value.version !== 1 || value.cols !== 24 || value.rows !== 16
    || !Array.isArray(value.cells) || value.cells.length > 24 * 16 * legacyV1Kinds.size) {
    return false;
  }
  const ids = new Set<string>();
  const positions = new Set<string>();
  for (const raw of value.cells) {
    if (!record(raw) || !exactKeys(raw, ['id', 'x', 'y', 'kind']) || typeof raw.id !== 'string'
      || !raw.id.trim() || raw.id.length > 100 || hasControlChars(raw.id)
      || typeof raw.x !== 'number' || !Number.isInteger(raw.x) || raw.x < 0 || raw.x >= 24
      || typeof raw.y !== 'number' || !Number.isInteger(raw.y) || raw.y < 0 || raw.y >= 16
      || typeof raw.kind !== 'string' || !legacyV1Kinds.has(raw.kind)) {
      return false;
    }
    const key = `${raw.kind}:${raw.x}:${raw.y}`;
    if (ids.has(raw.id) || positions.has(key)) return false;
    ids.add(raw.id);
    positions.add(key);
  }
  return true;
}

export function parseDemoLayout(value: unknown): DemoLayout {
  if (!record(value)) throw new Error(invalidData);

  // Gracefully normalize any legacy v1 demo rows already stored in Supabase to a clean v2 map canvas.
  if (value.version === 1) {
    if (!isValidLegacyV1Layout(value)) throw new Error(invalidData);
    return createEmptyDemoLayout();
  }

  if (!exactKeys(value, ['version', 'cols', 'rows', 'mapGrid', 'plots'])
    || value.version !== 2
    || typeof value.cols !== 'number' || !Number.isInteger(value.cols) || value.cols < MIN_DEMO_GRID || value.cols > MAX_DEMO_COLS
    || typeof value.rows !== 'number' || !Number.isInteger(value.rows) || value.rows < MIN_DEMO_GRID || value.rows > MAX_DEMO_ROWS
    || !Array.isArray(value.mapGrid) || value.mapGrid.length > 12000
    || !Array.isArray(value.plots) || value.plots.length > 500) {
    throw new Error(invalidData);
  }

  const cols = value.cols;
  const rows = value.rows;

  const plotIds = new Set<string>();
  const plots: DemoPlot[] = value.plots.map(raw => {
    if (!record(raw)
      || typeof raw.id !== 'string' || !raw.id.trim() || raw.id.length > 100 || hasControlChars(raw.id)
      || typeof raw.plot_name !== 'string' || !raw.plot_name.trim() || raw.plot_name.length > 100 || hasControlChars(raw.plot_name)
      || plotIds.has(raw.id)) {
      throw new Error(invalidData);
    }
    plotIds.add(raw.id);

    const parsed: DemoPlot = {
      id: raw.id.trim(),
      plot_name: raw.plot_name.trim(),
    };
    if (raw.house_type_id !== undefined && raw.house_type_id !== null) {
      if (typeof raw.house_type_id !== 'string' || raw.house_type_id.length > 100 || hasControlChars(raw.house_type_id)) {
        throw new Error(invalidData);
      }
      parsed.house_type_id = raw.house_type_id.trim() || null;
    } else if (raw.house_type_id === null) {
      parsed.house_type_id = null;
    }
    if (raw.type !== undefined) {
      if (typeof raw.type !== 'string' || raw.type.length > 100 || hasControlChars(raw.type)) throw new Error(invalidData);
      parsed.type = raw.type;
    }
    if (raw.foreman !== undefined) {
      if (typeof raw.foreman !== 'string' || raw.foreman.length > 100 || hasControlChars(raw.foreman)) throw new Error(invalidData);
      parsed.foreman = raw.foreman;
    }
    if (raw.is_completed !== undefined) {
      if (typeof raw.is_completed !== 'boolean') throw new Error(invalidData);
      parsed.is_completed = raw.is_completed;
    }
    if (raw.has_customer !== undefined) {
      if (typeof raw.has_customer !== 'boolean') throw new Error(invalidData);
      parsed.has_customer = raw.has_customer;
    }
    if (raw.sale_status !== undefined && raw.sale_status !== null) {
      if (typeof raw.sale_status !== 'string' || raw.sale_status.length > 50 || hasControlChars(raw.sale_status)) {
        throw new Error(invalidData);
      }
      parsed.sale_status = raw.sale_status;
    } else if (raw.sale_status === null) {
      parsed.sale_status = null;
    }
    if (raw.highlight_color !== undefined && raw.highlight_color !== null) {
      if (typeof raw.highlight_color !== 'string' || raw.highlight_color.length > 30 || hasControlChars(raw.highlight_color)) {
        throw new Error(invalidData);
      }
      parsed.highlight_color = raw.highlight_color;
    } else if (raw.highlight_color === null) {
      parsed.highlight_color = null;
    }
    if (raw.highlight_note !== undefined && raw.highlight_note !== null) {
      if (typeof raw.highlight_note !== 'string' || raw.highlight_note.length > 200 || hasControlChars(raw.highlight_note)) {
        throw new Error(invalidData);
      }
      parsed.highlight_note = raw.highlight_note;
    } else if (raw.highlight_note === null) {
      parsed.highlight_note = null;
    }
    if (raw.progress !== undefined) {
      if (typeof raw.progress !== 'number' || !Number.isFinite(raw.progress) || raw.progress < 0 || raw.progress > 100) {
        throw new Error(invalidData);
      }
      parsed.progress = Math.round(raw.progress);
    }
    if (raw.planned !== undefined) {
      if (typeof raw.planned !== 'number' || !Number.isFinite(raw.planned) || raw.planned < 0 || raw.planned > 100) {
        throw new Error(invalidData);
      }
      parsed.planned = Math.round(raw.planned);
    }
    if (raw.status !== undefined) {
      if (typeof raw.status !== 'string' || !plotStatuses.has(raw.status)) throw new Error(invalidData);
      parsed.status = raw.status as DemoPlotStatus;
    }
    return parsed;
  });

  const cellIds = new Set<string>();
  const mapGrid: DemoGridCell[] = value.mapGrid.map(raw => {
    if (!record(raw)
      || typeof raw.id !== 'string' || !raw.id.trim() || raw.id.length > 120 || hasControlChars(raw.id)
      || typeof raw.type !== 'string' || !gridCellTypes.has(raw.type)
      || typeof raw.x !== 'number' || !Number.isInteger(raw.x)
      || typeof raw.y !== 'number' || !Number.isInteger(raw.y)
      || cellIds.has(raw.id)) {
      throw new Error(invalidData);
    }
    const isEdge = edgeCellTypes.has(raw.type);
    const maxX = isEdge ? cols : cols - 1;
    const maxY = isEdge ? rows : rows - 1;
    if (raw.x < 0 || raw.x > maxX || raw.y < 0 || raw.y > maxY) {
      throw new Error(invalidData);
    }
    cellIds.add(raw.id);

    let plotId: string | null = null;
    if (raw.plotId !== undefined && raw.plotId !== null) {
      if (typeof raw.plotId !== 'string' || raw.plotId.length > 100 || hasControlChars(raw.plotId)) {
        throw new Error(invalidData);
      }
      plotId = raw.plotId.trim() || null;
    }

    let widthM: SidewalkWidthM | undefined;
    if (sidewalkCellTypes.has(raw.type)) {
      if (raw.widthM === undefined || raw.widthM === null) {
        widthM = 0.85;
      } else if (typeof raw.widthM === 'number' && validSidewalkWidths.has(raw.widthM)) {
        widthM = raw.widthM as SidewalkWidthM;
      } else {
        throw new Error(invalidData);
      }
    } else if (raw.widthM !== undefined) {
      throw new Error(invalidData);
    }

    let pipeSpec: DrainagePipeSpec | undefined;
    if (drainageCellTypes.has(raw.type)) {
      if (raw.pipeSpec === undefined || raw.pipeSpec === null) {
        pipeSpec = 'rcp-40-std';
      } else if (typeof raw.pipeSpec === 'string' && validPipeSpecs.has(raw.pipeSpec)) {
        pipeSpec = raw.pipeSpec as DrainagePipeSpec;
      } else {
        throw new Error(invalidData);
      }
    } else if (raw.pipeSpec !== undefined) {
      throw new Error(invalidData);
    }

    let manholeSpec: ManholeSpec | undefined;
    if (raw.type === 'manhole') {
      if (raw.manholeSpec === undefined || raw.manholeSpec === null) {
        manholeSpec = 'mh-070';
      } else if (typeof raw.manholeSpec === 'string' && validManholeSpecs.has(raw.manholeSpec)) {
        manholeSpec = raw.manholeSpec as ManholeSpec;
      } else {
        throw new Error(invalidData);
      }
    } else if (raw.manholeSpec !== undefined) {
      throw new Error(invalidData);
    }

    let spanDistanceM: number | undefined;
    if (raw.spanDistanceM !== undefined && raw.spanDistanceM !== null) {
      if (!drainageCellTypes.has(raw.type)
        || typeof raw.spanDistanceM !== 'number'
        || !Number.isFinite(raw.spanDistanceM)
        || raw.spanDistanceM <= 0
        || raw.spanDistanceM > 5000) {
        throw new Error(invalidData);
      }
      spanDistanceM = round2(raw.spanDistanceM);
    }

    let flowDir: 'forward' | 'reverse' | undefined;
    if (raw.flowDir !== undefined && raw.flowDir !== null) {
      if (!drainageCellTypes.has(raw.type) || (raw.flowDir !== 'forward' && raw.flowDir !== 'reverse')) {
        throw new Error(invalidData);
      }
      flowDir = raw.flowDir;
    }

    return {
      id: raw.id,
      type: raw.type as DemoGridCellType,
      x: raw.x,
      y: raw.y,
      ...(plotId ? { plotId } : {}),
      ...(widthM !== undefined ? { widthM } : {}),
      ...(pipeSpec !== undefined ? { pipeSpec } : {}),
      ...(manholeSpec !== undefined ? { manholeSpec } : {}),
      ...(spanDistanceM !== undefined ? { spanDistanceM } : {}),
      ...(flowDir !== undefined ? { flowDir } : {}),
    };
  });

  return { version: 2, cols, rows, mapGrid, plots };
}

export function parseDemoProject(value: unknown): DemoProject {
  if (!record(value) || typeof value.id !== 'string' || !uuid.test(value.id)
    || typeof value.created_by !== 'string' || !uuid.test(value.created_by)
    || typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 1
    || typeof value.created_at !== 'string' || !Number.isFinite(Date.parse(value.created_at))
    || typeof value.updated_at !== 'string' || !Number.isFinite(Date.parse(value.updated_at))) {
    throw new Error(invalidData);
  }
  return {
    id: value.id,
    name: validateDemoProjectName(value.name),
    layout_data: parseDemoLayout(value.layout_data),
    revision: value.revision,
    created_at: value.created_at,
    updated_at: value.updated_at,
    created_by: value.created_by,
  };
}

function databaseError(error: unknown): never {
  const code = record(error) ? String(error.code ?? '') : '';
  if (['PGRST202', 'PGRST205', '42P01', '42703', '42883'].includes(code)) {
    throw new Error('ระบบ Demo ยังไม่ได้ติดตั้งฐานข้อมูล กรุณาติดตั้ง migration สำหรับโครงการ Demo');
  }
  if (code === '23514') {
    throw new Error('ฐานข้อมูลโครงการ Demo ยังเป็นเวอร์ชันเดิม กรุณารัน migration ล่าสุด (20261208160000_admin_demo_projects_map_v2.sql) ก่อนบันทึก');
  }
  if (['42501', 'PGRST301', 'PGRST302', 'PGRST303'].includes(code)) {
    throw new Error('เฉพาะ Admin ที่เข้าสู่ระบบเท่านั้นที่ดำเนินการนี้ได้ (หรือยังไม่ได้รัน migration ล่าสุด)');
  }
  throw new Error('ดำเนินการกับโครงการ Demo ไม่สำเร็จ กรุณาลองใหม่หรือโหลดรายการอีกครั้ง');
}

async function requireAdmin() {
  const actor = await readTrustedActor(supabase);
  if (actor.role !== 'Admin') throw new Error('เฉพาะ Admin เท่านั้นที่เข้าถึงโครงการ Demo ได้');
  const result = await supabase.auth.getSession();
  const session = result.data.session;
  if (result.error || !session || session.user.id !== actor.authUserId) throw new Error(changedSession);
  return { userId: actor.authUserId, token: session.access_token };
}

async function checkSession(expected: { userId: string; token: string }) {
  const result = await supabase.auth.getSession();
  if (result.error || result.data.session?.user.id !== expected.userId
    || result.data.session.access_token !== expected.token) {
    throw new Error(changedSession);
  }
}

export async function listDemoProjects(): Promise<DemoProject[]> {
  const session = await requireAdmin();
  const result = await supabase.from(table).select(projection).order('created_at', { ascending: false }).order('id').limit(201);
  await checkSession(session);
  if (result.error) databaseError(result.error);
  if (!Array.isArray(result.data)) throw new Error(invalidData);
  if (result.data.length > 200) throw new Error('มีโครงการ Demo มากกว่า 200 โครงการ กรุณาให้ผู้ดูแลจัดการรายการก่อนเปิดใช้งาน');
  return result.data.map(parseDemoProject);
}

export async function createDemoProject(
  name: string,
  requestId: string,
  initialLayout?: DemoLayout,
): Promise<DemoProject> {
  const cleanName = validateDemoProjectName(name);
  if (!uuid.test(requestId)) throw new Error(invalidData);
  const layout = initialLayout ? parseDemoLayout(initialLayout) : createEmptyDemoLayout();
  const session = await requireAdmin();
  const result = await supabase.from(table).insert({ id: requestId, name: cleanName, layout_data: layout }).select(projection).single();
  await checkSession(session);
  if (result.error?.code === '23505') {
    const existing = await supabase.from(table).select(projection).eq('id', requestId).maybeSingle();
    await checkSession(session);
    if (existing.error) databaseError(existing.error);
    const project = parseDemoProject(existing.data);
    if (project.created_by !== session.userId || project.name !== cleanName
      || project.revision !== 1 || JSON.stringify(project.layout_data) !== JSON.stringify(layout)) {
      throw new Error('คำขอสร้าง Demo นี้ถูกใช้แล้ว กรุณาโหลดรายการก่อนสร้างใหม่');
    }
    return project;
  }
  if (result.error) databaseError(result.error);
  const project = parseDemoProject(result.data);
  if (project.id !== requestId || project.name !== cleanName || project.created_by !== session.userId) throw new Error(invalidData);
  return project;
}

export async function saveDemoProject(project: DemoProject, layout: DemoLayout): Promise<DemoProject> {
  const current = parseDemoProject(project);
  const nextLayout = parseDemoLayout(layout);
  const session = await requireAdmin();
  const result = await supabase.from(table).update({ layout_data: nextLayout })
    .eq('id', current.id).eq('revision', current.revision).select(projection).maybeSingle();
  await checkSession(session);
  if (result.error) databaseError(result.error);
  if (!result.data) throw new Error('โครงการ Demo ถูกแก้ไขแล้วหรือสิทธิ์เปลี่ยน กรุณาโหลดใหม่ก่อนบันทึก');
  const saved = parseDemoProject(result.data);
  if (saved.id !== current.id || saved.revision !== current.revision + 1) throw new Error(invalidData);
  return saved;
}

export async function deleteDemoProject(project: DemoProject): Promise<void> {
  const current = parseDemoProject(project);
  const session = await requireAdmin();
  const result = await supabase.from(table).delete().eq('id', current.id).select('id').maybeSingle();
  await checkSession(session);
  if (result.error) databaseError(result.error);
  if (!result.data) throw new Error('ไม่พบโครงการ Demo ที่ต้องการลบ หรือสิทธิ์ไม่เพียงพอ');
}
