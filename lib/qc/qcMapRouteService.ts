/**
 * QC Map Route Service (Phase 2: GPS Inspection Route Tracking)
 * 
 * Computes geographic inspection routes on the project map grid.
 * Finds paths along estate roads using 2D grid BFS pathfinding.
 * Adheres strictly to read-only analytics: does not alter historic inspection or project data.
 */

import {
  QCTimeIntervalItem,
  QCTimeMarker,
  QCTransitionType,
} from './qcTimeAnalysisService';

export interface GridCoord {
  x: number;
  y: number;
}

export interface PlotBound {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface RouteWaypoint {
  stopIndex: number; // 1-based (1, 2, 3...)
  inspectionId: string;
  plotId: string;
  plotName: string;
  projectName: string;
  inspectorName: string;
  submittedAt: string;
  submittedAtBangkok: string;
  taskTitle: string;
  inspectionResult: string;
  diffSeconds: number | null;
  diffFormatted: string;
  marker: QCTimeMarker;
  transitionType: QCTransitionType;
  plotCenter: GridCoord;
  frontagePoint: GridCoord;
  plotBounds: PlotBound | null;
  hasCoordinates: boolean;
  visitIndexOnPlot: number; // 1st visit, 2nd visit, etc.
}

export interface RouteSegment {
  id: string;
  fromWaypoint: RouteWaypoint;
  toWaypoint: RouteWaypoint;
  pathPoints: GridCoord[];
  isAlongRoads: boolean;
  distanceGridUnits: number;
  marker: QCTimeMarker;
  transitionType: QCTransitionType;
  diffSeconds: number;
  diffFormatted: string;
}

export interface GPSInspectionRoute {
  projectName: string;
  gridCols: number;
  gridRows: number;
  waypoints: RouteWaypoint[];
  segments: RouteSegment[];
  totalDistanceGridUnits: number;
  uniquePlotsVisited: number;
  startTimeBangkok: string | null;
  endTimeBangkok: string | null;
  mappedStopsCount: number;
  unmappedStopsCount: number;
}

/**
 * Extracts plot bounding boxes and indexes them by raw ID and plot_name.
 */
export function extractPlotBoundsMap(
  mapGrid: any[],
  plots: any[] = []
): Map<string, PlotBound> {
  const boundsMap = new Map<string, PlotBound>();

  // Helper map from plots
  const plotById = new Map<string, any>();
  const plotByName = new Map<string, any>();
  plots.forEach(p => {
    if (p.id) plotById.set(String(p.id), p);
    if (p.plot_name) plotByName.set(String(p.plot_name), p);
  });

  (mapGrid || []).filter(c => c && c.type === 'plot' && c.plotId !== undefined).forEach(cell => {
    const rawId = String(cell.plotId);
    const matched = plotById.get(rawId) || plotByName.get(rawId);

    const update = (key: string) => {
      const b = boundsMap.get(key);
      if (!b) {
        boundsMap.set(key, { minX: cell.x, maxX: cell.x, minY: cell.y, maxY: cell.y });
      } else {
        b.minX = Math.min(b.minX, cell.x);
        b.maxX = Math.max(b.maxX, cell.x);
        b.minY = Math.min(b.minY, cell.y);
        b.maxY = Math.max(b.maxY, cell.y);
      }
    };

    update(rawId);
    if (matched) {
      if (matched.id) update(String(matched.id));
      if (matched.plot_name) update(String(matched.plot_name));
    }
  });

  return boundsMap;
}

/**
 * Builds a Set of road cell coordinates "x,y" from the map grid.
 */
export function extractRoadCoordSet(mapGrid: any[]): Set<string> {
  const set = new Set<string>();
  (mapGrid || []).filter(c => c && c.type === 'road').forEach(c => {
    if (typeof c.x === 'number' && typeof c.y === 'number') {
      set.add(`${c.x},${c.y}`);
    }
  });
  return set;
}

/**
 * Determines the road frontage point adjacent to a plot's boundary.
 * If no adjacent road cell exists, defaults to the plot center.
 */
export function findPlotFrontagePoint(
  bounds: PlotBound,
  roadSet: Set<string>
): GridCoord {
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;

  const candidateRoads: GridCoord[] = [];

  // Top and bottom boundaries
  for (let x = bounds.minX; x <= bounds.maxX; x++) {
    if (roadSet.has(`${x},${bounds.minY - 1}`)) {
      candidateRoads.push({ x, y: bounds.minY - 1 });
    }
    if (roadSet.has(`${x},${bounds.maxY + 1}`)) {
      candidateRoads.push({ x, y: bounds.maxY + 1 });
    }
  }

  // Left and right boundaries
  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    if (roadSet.has(`${bounds.minX - 1},${y}`)) {
      candidateRoads.push({ x: bounds.minX - 1, y });
    }
    if (roadSet.has(`${bounds.maxX + 1},${y}`)) {
      candidateRoads.push({ x: bounds.maxX + 1, y });
    }
  }

  if (candidateRoads.length === 0) {
    return { x: centerX, y: centerY };
  }

  // Pick the candidate closest to the plot center
  candidateRoads.sort((a, b) => {
    const distA = Math.hypot(a.x - centerX, a.y - centerY);
    const distB = Math.hypot(b.x - centerX, b.y - centerY);
    return distA - distB;
  });

  return candidateRoads[0];
}

/**
 * BFS pathfinder along the road network.
 * Finds shortest walkable path on the road grid from start to end.
 */
export function findRoadPath(
  roadSet: Set<string>,
  start: GridCoord,
  end: GridCoord,
  maxCols = 100,
  maxRows = 100
): GridCoord[] | null {
  const startKey = `${Math.round(start.x)},${Math.round(start.y)}`;
  const endKey = `${Math.round(end.x)},${Math.round(end.y)}`;

  if (startKey === endKey) {
    return [start];
  }

  const queue: GridCoord[] = [{ x: Math.round(start.x), y: Math.round(start.y) }];
  const visited = new Set<string>([startKey]);
  const parent = new Map<string, GridCoord>();

  const directions = [
    { x: 0, y: 1 },
    { x: 0, y: -1 },
    { x: 1, y: 0 },
    { x: -1, y: 0 },
  ];

  let reached = false;

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currKey = `${curr.x},${curr.y}`;

    if (currKey === endKey) {
      reached = true;
      break;
    }

    for (const d of directions) {
      const nx = curr.x + d.x;
      const ny = curr.y + d.y;
      if (nx < 0 || ny < 0 || nx >= maxCols || ny >= maxRows) continue;

      const nKey = `${nx},${ny}`;
      if (visited.has(nKey)) continue;

      // Passable if it is a road or the target destination
      if (roadSet.has(nKey) || nKey === endKey) {
        visited.add(nKey);
        parent.set(nKey, curr);
        queue.push({ x: nx, y: ny });
      }
    }
  }

  if (!reached) {
    return null;
  }

  // Trace back path
  const path: GridCoord[] = [];
  let curr: GridCoord | undefined = { x: Math.round(end.x), y: Math.round(end.y) };
  while (curr) {
    path.unshift(curr);
    const key = `${curr.x},${curr.y}`;
    if (key === startKey) break;
    curr = parent.get(key);
  }

  return path;
}

/**
 * Calculates Euclidean path distance in grid units.
 */
export function calculatePathDistance(points: GridCoord[]): number {
  if (points.length < 2) return 0;
  let dist = 0;
  for (let i = 1; i < points.length; i++) {
    dist += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return Number(dist.toFixed(2));
}

/**
 * Compiles a full GPS Inspection Route for a given project from ordered interval items.
 */
export function buildGpsInspectionRoute(
  items: QCTimeIntervalItem[],
  projectName: string,
  mapGrid: any[] = [],
  plots: any[] = []
): GPSInspectionRoute {
  // Extract grid dimensions
  const cfg = (mapGrid || []).find(c => c && c.type === 'config') || {};
  const gridCols = cfg.cols || 40;
  const gridRows = cfg.rows || 30;

  const boundsMap = extractPlotBoundsMap(mapGrid, plots);
  const roadSet = extractRoadCoordSet(mapGrid);

  // Filter items belonging to this project (or all if specified)
  const projectItems = items.filter(it => !projectName || it.project_name === projectName);

  const waypoints: RouteWaypoint[] = [];
  const plotVisitCounters = new Map<string, number>();

  projectItems.forEach((it, idx) => {
    const rawPlotId = it.plot_id;
    const bounds = boundsMap.get(rawPlotId) || boundsMap.get(String(rawPlotId)) || null;

    const currentVisits = (plotVisitCounters.get(rawPlotId) || 0) + 1;
    plotVisitCounters.set(rawPlotId, currentVisits);

    let center: GridCoord;
    let frontage: GridCoord;

    if (bounds) {
      center = {
        x: (bounds.minX + bounds.maxX) / 2,
        y: (bounds.minY + bounds.maxY) / 2,
      };
      frontage = findPlotFrontagePoint(bounds, roadSet);
    } else {
      // Fallback coordinate for unmapped plots
      center = { x: -1, y: -1 };
      frontage = { x: -1, y: -1 };
    }

    waypoints.push({
      stopIndex: idx + 1,
      inspectionId: it.id,
      plotId: it.plot_id,
      plotName: it.plot_id,
      projectName: it.project_name,
      inspectorName: it.inspector_name,
      submittedAt: it.submitted_at,
      submittedAtBangkok: it.submitted_at_bkk,
      taskTitle: it.task_name,
      inspectionResult: it.inspection_result,
      diffSeconds: it.diff_seconds,
      diffFormatted: it.diff_formatted,
      marker: it.marker,
      transitionType: it.transition_type,
      plotCenter: center,
      frontagePoint: frontage,
      plotBounds: bounds,
      hasCoordinates: bounds !== null,
      visitIndexOnPlot: currentVisits,
    });
  });

  const segments: RouteSegment[] = [];
  let totalDistance = 0;

  for (let i = 1; i < waypoints.length; i++) {
    const fromWp = waypoints[i - 1];
    const toWp = waypoints[i];

    // Only connect if both waypoints have valid map coordinates
    if (!fromWp.hasCoordinates || !toWp.hasCoordinates) {
      continue;
    }

    // If same plot, distance is 0 and no street navigation needed
    if (fromWp.plotId === toWp.plotId) {
      continue;
    }

    // Try finding path along the road network
    const roadPath = findRoadPath(roadSet, fromWp.frontagePoint, toWp.frontagePoint, gridCols, gridRows);

    let pathPoints: GridCoord[];
    let isAlongRoads = false;

    if (roadPath && roadPath.length > 0) {
      isAlongRoads = true;
      pathPoints = [
        fromWp.plotCenter,
        fromWp.frontagePoint,
        ...roadPath,
        toWp.frontagePoint,
        toWp.plotCenter,
      ];
    } else {
      // Graceful direct-line fallback
      pathPoints = [fromWp.plotCenter, toWp.plotCenter];
    }

    // Deduplicate consecutive identical points
    const cleanPoints: GridCoord[] = [];
    pathPoints.forEach(pt => {
      const last = cleanPoints[cleanPoints.length - 1];
      if (!last || last.x !== pt.x || last.y !== pt.y) {
        cleanPoints.push(pt);
      }
    });

    const dist = calculatePathDistance(cleanPoints);
    totalDistance += dist;

    segments.push({
      id: `seg-${fromWp.inspectionId}-${toWp.inspectionId}`,
      fromWaypoint: fromWp,
      toWaypoint: toWp,
      pathPoints: cleanPoints,
      isAlongRoads,
      distanceGridUnits: dist,
      marker: toWp.marker,
      transitionType: toWp.transitionType,
      diffSeconds: toWp.diffSeconds || 0,
      diffFormatted: toWp.diffFormatted,
    });
  }

  const uniquePlots = new Set(waypoints.map(w => w.plotId)).size;
  const mappedCount = waypoints.filter(w => w.hasCoordinates).length;

  return {
    projectName,
    gridCols,
    gridRows,
    waypoints,
    segments,
    totalDistanceGridUnits: Number(totalDistance.toFixed(1)),
    uniquePlotsVisited: uniquePlots,
    startTimeBangkok: waypoints[0]?.submittedAtBangkok || null,
    endTimeBangkok: waypoints[waypoints.length - 1]?.submittedAtBangkok || null,
    mappedStopsCount: mappedCount,
    unmappedStopsCount: waypoints.length - mappedCount,
  };
}
