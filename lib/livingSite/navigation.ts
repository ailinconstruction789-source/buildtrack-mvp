import { NavPoint, NavNode, HousePlot, SiteEnvironment } from './types';
import { gridToWorld as mapGridToWorld } from './coordinates';

/**
 * 2D Navigation Grid and A* Pathfinding for Living Construction Site.
 * Characters walk strictly on walkable road/path/grass terrain and avoid
 * house footprints, fences, and obstacles.
 */
export class NavigationGrid {
  private width: number;
  private depth: number;
  private cellSize: number;
  private cols: number;
  private rows: number;
  private grid: NavNode[][];

  constructor(width: number, depth: number, cellSize: number = 1.0) {
    this.width = width;
    this.depth = depth;
    this.cellSize = cellSize;
    this.cols = Math.ceil(width / cellSize);
    this.rows = Math.ceil(depth / cellSize);
    this.grid = [];
    this.initGrid();
  }

  private initGrid(defaultWalkable: boolean = true, defaultCost: number = 6.0) {
    this.grid = [];
    for (let gz = 0; gz < this.rows; gz++) {
      const row: NavNode[] = [];
      for (let gx = 0; gx < this.cols; gx++) {
        row.push({
          gx,
          gz,
          walkable: defaultWalkable,
          cost: defaultWalkable ? defaultCost : 999,
          type: defaultWalkable ? 'grass' : 'obstacle'
        });
      }
      this.grid.push(row);
    }
  }

  /**
   * World to grid coordinate converter.
   * World center (0,0) maps to center of grid.
   */
  public worldToGrid(wx: number, wz: number): { gx: number; gz: number } {
    const halfW = this.width / 2;
    const halfD = this.depth / 2;
    const gx = Math.floor((wx + halfW) / this.cellSize);
    const gz = Math.floor((wz + halfD) / this.cellSize);
    return {
      gx: Math.max(0, Math.min(this.cols - 1, gx)),
      gz: Math.max(0, Math.min(this.rows - 1, gz))
    };
  }

  /**
   * Grid to world coordinate converter.
   */
  public gridToWorld(gx: number, gz: number): NavPoint {
    const halfW = this.width / 2;
    const halfD = this.depth / 2;
    return {
      x: (gx + 0.5) * this.cellSize - halfW,
      z: (gz + 0.5) * this.cellSize - halfD
    };
  }

  public isWalkable(gx: number, gz: number): boolean {
    if (!Number.isFinite(gx) || !Number.isFinite(gz)) return false;
    if (gx < 0 || gx >= this.cols || gz < 0 || gz >= this.rows) return false;
    return Boolean(this.grid[gz]?.[gx]?.walkable);
  }

  /**
   * Bake environment and house obstacles into the navigation grid.
   *
   * Strict Project Boundary & Road-First Routing:
   * - In real project grids (roadCells / unassignedCells present):
   *   * Off-project & unassigned land is strictly NON-walkable (walkable = false).
   *   * Only project roads (cost 1.0), parks (cost 6.0), and exterior plot yards (cost 10.0) are walkable.
   *   * Therefore inter-plot travel ALWAYS follows the black project roads and never cuts across
   *     neighboring off-project land or other plots' yards.
   * - In Demo/legacy mode (roads segments without roadCells):
   *   * Roads have cost 1.0 while open grass has cost 6.0 so workers strongly stick to roads.
   */
  public bakeWorld(environment: SiteEnvironment, houses: HousePlot[]) {
    const hasRealProjectGrid = Boolean(
      (environment.roadCells && environment.roadCells.length > 0) ||
      (environment.unassignedCells && environment.unassignedCells.length > 0)
    );

    // Real projects start completely non-walkable outside explicit project cells;
    // Demo/synthetic worlds start walkable with high grass cost so roads (cost 1.0) dominate.
    this.initGrid(!hasRealProjectGrid, 6.0);

    const mapCellSize = environment.cellSize || 3.5;
    const halfMapCell = mapCellSize / 2;

    // Helper to stamp a world-space rectangle onto the navigation grid
    const stampWorldRect = (
      minX: number,
      maxX: number,
      minZ: number,
      maxZ: number,
      walkable: boolean,
      cost: number,
      type: NavNode['type']
    ) => {
      const gMin = this.worldToGrid(minX, minZ);
      const gMax = this.worldToGrid(maxX, maxZ);
      for (let gz = gMin.gz; gz <= gMax.gz; gz++) {
        for (let gx = gMin.gx; gx <= gMax.gx; gx++) {
          if (gz >= 0 && gz < this.rows && gx >= 0 && gx < this.cols) {
            this.grid[gz][gx].walkable = walkable;
            this.grid[gz][gx].cost = cost;
            this.grid[gz][gx].type = type;
          }
        }
      }
    };

    // 1. In real projects, mark plot parcel yards as walkable with high cost (10.0)
    //    so workers can work around their own house & step onto adjacent roads without shortcutting across plots
    if (hasRealProjectGrid) {
      const gridCols = environment.gridCols || 20;
      const gridRows = environment.gridRows || 16;

      for (const house of houses) {
        if (house.cells && house.cells.length > 0) {
          for (const c of house.cells) {
            const wPos = mapGridToWorld(c.x, c.y, gridCols, gridRows, mapCellSize);
            stampWorldRect(
              wPos.x - halfMapCell,
              wPos.x + halfMapCell,
              wPos.z - halfMapCell,
              wPos.z + halfMapCell,
              true,
              10.0,
              'path'
            );
          }
        } else {
          stampWorldRect(
            house.worldX - house.width / 2,
            house.worldX + house.width / 2,
            house.worldZ - house.depth / 2,
            house.worldZ + house.depth / 2,
            true,
            10.0,
            'path'
          );
        }
      }
    }

    // 2. Mark Park Cells (Walkable with moderate cost)
    if (environment.parkCells && environment.parkCells.length > 0) {
      for (const pc of environment.parkCells) {
        stampWorldRect(
          pc.worldX - halfMapCell,
          pc.worldX + halfMapCell,
          pc.worldZ - halfMapCell,
          pc.worldZ + halfMapCell,
          true,
          6.0,
          'grass'
        );
      }
    }

    // 3. Mark Roads from environment (lowest cost = 1.0 so road network is the primary corridor)
    if (environment.roadCells && environment.roadCells.length > 0) {
      // Slight overlap (+0.15) guarantees adjacent road cells never leave a 1-pixel unwalkable seam
      const roadHalf = halfMapCell + 0.15;
      for (const rc of environment.roadCells) {
        stampWorldRect(
          rc.worldX - roadHalf,
          rc.worldX + roadHalf,
          rc.worldZ - roadHalf,
          rc.worldZ + roadHalf,
          true,
          1.0,
          'road'
        );
      }
    } else if (environment.roads && environment.roads.length > 0) {
      for (const r of environment.roads) {
        const minX = Math.min(r.startX, r.endX) - r.width / 2;
        const maxX = Math.max(r.startX, r.endX) + r.width / 2;
        const minZ = Math.min(r.startZ, r.endZ) - r.width / 2;
        const maxZ = Math.max(r.startZ, r.endZ) + r.width / 2;
        stampWorldRect(minX, maxX, minZ, maxZ, true, 1.0, 'road');
      }
    }

    // 4. Mark Special Zones (Only if demo decorations enabled or non-zero size)
    const markZone = (area: { x: number; z: number; width: number; depth: number }, type: 'rest' | 'storage') => {
      if (!area || area.width <= 0 || area.depth <= 0) return;
      stampWorldRect(
        area.x - area.width / 2,
        area.x + area.width / 2,
        area.z - area.depth / 2,
        area.z + area.depth / 2,
        true,
        1.2,
        type
      );
    };
    if (environment.demoDecorationsEnabled) {
      markZone(environment.restArea, 'rest');
      markZone(environment.storageArea, 'storage');
    }

    // 5. Explicitly lock out unassigned / off-project land cells (never walkable)
    if (environment.unassignedCells && environment.unassignedCells.length > 0) {
      // Slightly inset by 0.25 so neighboring road edges stay intact while all unassigned interiors are blocked
      const unassignedHalf = Math.max(0.2, halfMapCell - 0.25);
      for (const uc of environment.unassignedCells) {
        stampWorldRect(
          uc.worldX - unassignedHalf,
          uc.worldX + unassignedHalf,
          uc.worldZ - unassignedHalf,
          uc.worldZ + unassignedHalf,
          false,
          999,
          'obstacle'
        );
      }
    }

    // 6. Mark Placed Buildings as NON-walkable Obstacles
    // (Open plot lawn / setbacks remain walkable so workers can walk around)
    for (const house of houses) {
      const bCenterX = house.buildingWorldX ?? (house.worldX + (house.placementOffset?.x || 0));
      const bCenterZ = house.buildingWorldZ ?? (house.worldZ + (house.placementOffset?.z || 0));
      const bWidth = house.buildingWidth || house.width * 0.72;
      const bDepth = house.buildingDepth || house.depth * 0.72;

      // Inset footprint slightly so workers can walk right at exterior walls
      const halfW = (bWidth * 0.85) / 2;
      const halfD = (bDepth * 0.85) / 2;

      stampWorldRect(
        bCenterX - halfW,
        bCenterX + halfW,
        bCenterZ - halfD,
        bCenterZ + halfD,
        false,
        999,
        'building'
      );

      // Ensure house entrance and workspots are explicitly WALKABLE
      // (In real projects, only enable them if they aren't stamped onto off-project obstacle void)
      const markSpotWalkable = (pt: NavPoint) => {
        const g = this.worldToGrid(pt.x, pt.z);
        const node = this.grid[g.gz]?.[g.gx];
        if (!node) return;
        if (hasRealProjectGrid && node.type === 'obstacle') {
          return;
        }
        node.walkable = true;
        node.cost = node.type === 'road' ? 1.0 : 2.0;
        if (node.type !== 'road') {
          node.type = 'workspot';
        }
      };

      markSpotWalkable(house.entrancePos);
      for (const sp of house.workSpots) {
        markSpotWalkable(sp);
      }
    }
  }

  /**
   * Find nearest walkable grid cell if a target happens to be blocked.
   */
  public findNearestWalkable(gx: number, gz: number, maxRadius: number = 8): { gx: number; gz: number } {
    if (this.isWalkable(gx, gz)) return { gx, gz };

    for (let r = 1; r <= maxRadius; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) === r || Math.abs(dz) === r) {
            const nx = gx + dx;
            const nz = gz + dz;
            if (this.isWalkable(nx, nz)) {
              return { gx: nx, gz: nz };
            }
          }
        }
      }
    }
    return { gx, gz };
  }

  public getNodeAtWorld(wx: number, wz: number): NavNode | null {
    const { gx, gz } = this.worldToGrid(wx, wz);
    return this.grid[gz]?.[gx] || null;
  }

  public isWorldWalkable(wx: number, wz: number): boolean {
    const { gx, gz } = this.worldToGrid(wx, wz);
    return this.isWalkable(gx, gz);
  }

  /**
   * A* Pathfinding from world start to world target.
   * Returns an empty array if no connected walkable path exists (never warps across blocked off-project land).
   */
  public findPath(startPos: NavPoint, targetPos: NavPoint): NavPoint[] {
    let startGrid = this.worldToGrid(startPos.x, startPos.z);
    let targetGrid = this.worldToGrid(targetPos.x, targetPos.z);

    if (!this.isWalkable(startGrid.gx, startGrid.gz)) {
      startGrid = this.findNearestWalkable(startGrid.gx, startGrid.gz, 4);
      if (!this.isWalkable(startGrid.gx, startGrid.gz)) {
        return [];
      }
    }

    if (!this.isWalkable(targetGrid.gx, targetGrid.gz)) {
      targetGrid = this.findNearestWalkable(targetGrid.gx, targetGrid.gz, 4);
      if (!this.isWalkable(targetGrid.gx, targetGrid.gz)) {
        return [];
      }
    }

    if (startGrid.gx === targetGrid.gx && startGrid.gz === targetGrid.gz) {
      return this.isWorldWalkable(targetPos.x, targetPos.z)
        ? [{ x: targetPos.x, z: targetPos.z }]
        : [this.gridToWorld(targetGrid.gx, targetGrid.gz)];
    }

    interface AStarNode {
      gx: number;
      gz: number;
      g: number;
      h: number;
      f: number;
      parent?: AStarNode;
    }

    const key = (x: number, z: number) => `${x},${z}`;
    const openSet: Map<string, AStarNode> = new Map();
    const closedSet: Set<string> = new Set();

    const heuristic = (ax: number, az: number, bx: number, bz: number) => {
      const dx = Math.abs(ax - bx);
      const dz = Math.abs(az - bz);
      // Octile distance heuristic (admissible since min terrain cost = 1.0)
      return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz);
    };

    const startNode: AStarNode = {
      gx: startGrid.gx,
      gz: startGrid.gz,
      g: 0,
      h: heuristic(startGrid.gx, startGrid.gz, targetGrid.gx, targetGrid.gz),
      f: 0
    };
    startNode.f = startNode.h;
    openSet.set(key(startGrid.gx, startGrid.gz), startNode);

    // 8-directional neighbors: straight (1) & diagonal (sqrt2)
    const neighbors = [
      { dx: 1, dz: 0, dist: 1.0 },
      { dx: -1, dz: 0, dist: 1.0 },
      { dx: 0, dz: 1, dist: 1.0 },
      { dx: 0, dz: -1, dist: 1.0 },
      { dx: 1, dz: 1, dist: 1.414 },
      { dx: -1, dz: 1, dist: 1.414 },
      { dx: 1, dz: -1, dist: 1.414 },
      { dx: -1, dz: -1, dist: 1.414 }
    ];

    let iterations = 0;
    const maxIterations = Math.max(4500, this.cols * this.rows);

    while (openSet.size > 0 && iterations++ < maxIterations) {
      // Pick node with lowest f
      let current: AStarNode | null = null;
      for (const node of openSet.values()) {
        if (!current || node.f < current.f) {
          current = node;
        }
      }

      if (!current) break;

      if (current.gx === targetGrid.gx && current.gz === targetGrid.gz) {
        // Complete connected path found!
        return this.reconstructPath(current, targetPos, targetGrid);
      }

      const currKey = key(current.gx, current.gz);
      openSet.delete(currKey);
      closedSet.add(currKey);

      for (const offset of neighbors) {
        const nx = current.gx + offset.dx;
        const nz = current.gz + offset.dz;
        const nKey = key(nx, nz);

        if (closedSet.has(nKey)) continue;
        if (!this.isWalkable(nx, nz)) continue;

        // Prevent corner cutting if either orthogonal neighbor is blocked
        if (offset.dx !== 0 && offset.dz !== 0) {
          if (!this.isWalkable(current.gx + offset.dx, current.gz) ||
              !this.isWalkable(current.gx, current.gz + offset.dz)) {
            continue;
          }
        }

        const terrainCost = this.grid[nz][nx].cost;
        const tentativeG = current.g + offset.dist * terrainCost;

        let neighborNode = openSet.get(nKey);
        if (!neighborNode) {
          neighborNode = {
            gx: nx,
            gz: nz,
            g: tentativeG,
            h: heuristic(nx, nz, targetGrid.gx, targetGrid.gz),
            f: 0,
            parent: current
          };
          neighborNode.f = neighborNode.g + neighborNode.h;
          openSet.set(nKey, neighborNode);
        } else if (tentativeG < neighborNode.g) {
          neighborNode.g = tentativeG;
          neighborNode.f = neighborNode.g + neighborNode.h;
          neighborNode.parent = current;
        }
      }
    }

    // No connected walkable path exists: return empty instead of cutting across blocked off-project land
    return [];
  }

  private reconstructPath(
    endNode: any,
    finalTarget: NavPoint,
    resolvedTargetGrid: { gx: number; gz: number }
  ): NavPoint[] {
    const waypoints: NavPoint[] = [];
    let cur = endNode;
    while (cur) {
      waypoints.unshift(this.gridToWorld(cur.gx, cur.gz));
      cur = cur.parent;
    }

    if (waypoints.length > 0) {
      const exactTargetGrid = this.worldToGrid(finalTarget.x, finalTarget.z);
      // Snap final waypoint to exact finalTarget only if it matches the resolved walkable target cell
      if (
        exactTargetGrid.gx === resolvedTargetGrid.gx &&
        exactTargetGrid.gz === resolvedTargetGrid.gz &&
        this.isWalkable(exactTargetGrid.gx, exactTargetGrid.gz)
      ) {
        waypoints[waypoints.length - 1] = { x: finalTarget.x, z: finalTarget.z };
      }
    }

    return this.smoothPath(waypoints);
  }

  /**
   * Terrain-cost-aware path smoothing:
   * Never collapses a road-following turn into a diagonal shortcut across higher-cost lawns or blocked corners.
   */
  private smoothPath(path: NavPoint[]): NavPoint[] {
    if (path.length <= 2) return path;

    const smoothed: NavPoint[] = [path[0]];
    let currentIndex = 0;

    while (currentIndex < path.length - 1) {
      let farthestVisible = currentIndex + 1;

      for (let nextIndex = path.length - 1; nextIndex > currentIndex + 1; nextIndex--) {
        if (this.hasLineOfSight(path[currentIndex], path[nextIndex])) {
          farthestVisible = nextIndex;
          break;
        }
      }

      smoothed.push(path[farthestVisible]);
      currentIndex = farthestVisible;
    }

    return smoothed;
  }

  /**
   * Bresenham ray check ensuring:
   * 1. Every traversed cell is walkable (zero off-project or building clipping)
   * 2. Diagonal steps check both orthogonal neighbors (zero corner clipping)
   * 3. Road paths never smooth across significantly higher-cost off-road lawn/plot cells
   */
  private hasLineOfSight(p1: NavPoint, p2: NavPoint): boolean {
    const g1 = this.worldToGrid(p1.x, p1.z);
    const g2 = this.worldToGrid(p2.x, p2.z);

    if (!this.isWalkable(g1.gx, g1.gz) || !this.isWalkable(g2.gx, g2.gz)) {
      return false;
    }

    const startCost = this.grid[g1.gz][g1.gx].cost;
    const endCost = this.grid[g2.gz][g2.gx].cost;
    const maxAllowedCost = Math.max(startCost, endCost) + 0.5;

    const dx = Math.abs(g2.gx - g1.gx);
    const dz = Math.abs(g2.gz - g1.gz);
    const sx = g1.gx < g2.gx ? 1 : -1;
    const sz = g1.gz < g2.gz ? 1 : -1;
    let err = dx - dz;

    let cx = g1.gx;
    let cz = g1.gz;

    while (cx !== g2.gx || cz !== g2.gz) {
      if (!this.isWalkable(cx, cz) || this.grid[cz][cx].cost > maxAllowedCost) {
        return false;
      }

      const prevX = cx;
      const prevZ = cz;
      const e2 = 2 * err;
      if (e2 > -dz) {
        err -= dz;
        cx += sx;
      }
      if (e2 < dx) {
        err += dx;
        cz += sz;
      }

      // Guard against diagonal corner clipping across non-walkable/high-cost corners
      if (cx !== prevX && cz !== prevZ) {
        if (
          !this.isWalkable(cx, prevZ) ||
          !this.isWalkable(prevX, cz) ||
          this.grid[prevZ][cx].cost > maxAllowedCost ||
          this.grid[cz][prevX].cost > maxAllowedCost
        ) {
          return false;
        }
      }
    }

    return this.isWalkable(g2.gx, g2.gz) && this.grid[g2.gz][g2.gx].cost <= maxAllowedCost;
  }
}
