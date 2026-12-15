// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  from: vi.fn(), actor: vi.fn(), getSession: vi.fn(),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { from: fixture.from, auth: { getSession: fixture.getSession } } }));
vi.mock('@/lib/auth/trustedActor', () => ({ readTrustedActor: fixture.actor }));

import {
  DEFAULT_DEMO_COLS,
  DEFAULT_DEMO_ROWS,
  analyzeDrainageSpans,
  analyzeManholeOutlets,
  calculatePipeSections1B,
  createDemoLayoutFromProduction,
  createDemoProject,
  createEmptyDemoLayout,
  createStarter10PlotsLayout,
  deleteDemoProject,
  listDemoProjects,
  parseDemoLayout,
  parseDemoProject,
  saveDemoProject,
  validateDemoProjectName,
  type DemoLayout,
} from '../demoProjects';

const userId = 'a0250000-0000-4000-8000-000000000001';
const projectId = 'a0250000-0000-4000-8000-000000000002';
const session = { user: { id: userId }, access_token: 'test-token' };
const sampleLayout = (): DemoLayout => ({
  version: 2,
  cols: 40,
  rows: 24,
  mapGrid: [
    { id: '1-1', type: 'plot', x: 1, y: 1, plotId: 'A-01' },
    { id: '2-1', type: 'road', x: 2, y: 1 },
    { id: 'fence-h-1-2', type: 'fence-h', x: 1, y: 2 },
  ],
  plots: [
    { id: 'A-01', plot_name: 'A-01', type: 'บ้านเดี่ยว', foreman: 'ช่างเอ', progress: 40, planned: 50, status: 'delayed' },
  ],
});
const row = () => ({
  id: projectId,
  name: 'โครงการทดลอง A',
  layout_data: sampleLayout(),
  revision: 1,
  created_at: '2026-11-14T00:00:00Z',
  updated_at: '2026-11-14T00:00:00Z',
  created_by: userId,
});

function reply(data: unknown, error: unknown = null) {
  const value = { data, error };
  const builder = {
    select: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    eq: vi.fn(),
    single: vi.fn().mockResolvedValue(value),
    maybeSingle: vi.fn().mockResolvedValue(value),
  };
  for (const method of ['select', 'order', 'insert', 'update', 'delete', 'eq'] as const) {
    builder[method].mockReturnValue(builder);
  }
  builder.limit.mockResolvedValue(value);
  fixture.from.mockReturnValueOnce(builder);
  return builder;
}

beforeEach(() => {
  vi.clearAllMocks();
  fixture.from.mockReset();
  fixture.actor.mockReset().mockResolvedValue({ role: 'Admin', authUserId: userId });
  fixture.getSession.mockReset().mockResolvedValue({ data: { session }, error: null });
});

describe('demo map data v2', () => {
  it('creates an empty 40x24 MapVisualizer-compatible layout by default', () => {
    const empty = createEmptyDemoLayout();
    expect(empty).toEqual({
      version: 2,
      cols: DEFAULT_DEMO_COLS,
      rows: DEFAULT_DEMO_ROWS,
      mapGrid: [],
      plots: [],
    });
    expect(parseDemoLayout(empty)).toEqual(empty);
  });

  it('creates a valid 10-plot starter layout split evenly into 5 single-story and 5 two-story houses with a center road', () => {
    const starter = createStarter10PlotsLayout([
      { id: 'ht-1', type_name: 'โมจิ', floor_count: 1, is_infrastructure: false },
      { id: 'ht-2', type_name: 'สิรินธร', floor_count: 2, is_infrastructure: false },
    ]);
    expect(parseDemoLayout(starter)).toEqual(starter);
    expect(starter.plots).toHaveLength(10);
    const singleStory = starter.plots.filter(p => p.type?.includes('บ้านชั้นเดียว'));
    const twoStory = starter.plots.filter(p => p.type?.includes('บ้านสองชั้น'));
    expect(singleStory).toHaveLength(5);
    expect(twoStory).toHaveLength(5);
    expect(singleStory.every(p => p.house_type_id === 'ht-1')).toBe(true);
    expect(twoStory.every(p => p.house_type_id === 'ht-2')).toBe(true);
    expect(starter.mapGrid.some(c => c.type === 'road')).toBe(true);
  });

  it('clones production project layout_data and plots cleanly into v2 sandbox layout', () => {
    const cloned = createDemoLayoutFromProduction(
      [
        { id: 'GRID_CONFIG', type: 'config', cols: 30, rows: 18 },
        { id: '1-1', type: 'plot', x: 1, y: 1, plotId: 'P-1' },
        { id: '2-1', type: 'road', x: 2, y: 1 },
        { id: '3-1', type: 'park', x: 3, y: 1 },
        { id: 'fence-v-30-5', type: 'fence-v', x: 30, y: 5 },
        { id: 'infra-h-1-18-INF1', type: 'infra-h', x: 1, y: 18, plotId: 'INF1' },
      ],
      [
        { id: 'P-1', plot_name: 'A-01', project_name: 'โครงการจริง', house_type_id: 'ht-1', type: 'Type A', foreman: 'ช่างบี', progress: 65, is_completed: false, has_customer: true },
      ],
    );
    expect(cloned.version).toBe(2);
    expect(cloned.cols).toBe(30);
    expect(cloned.rows).toBe(18);
    expect(cloned.mapGrid).toHaveLength(5);
    expect(cloned.plots).toHaveLength(1);
    expect(cloned.plots[0]).toMatchObject({ id: 'P-1', plot_name: 'A-01', house_type_id: 'ht-1', progress: 65, has_customer: true });
    expect(parseDemoLayout(cloned)).toEqual(cloned);
  });

  it('normalizes legacy v1 rows safely to a clean empty v2 layout on read', () => {
    const legacyV1 = {
      version: 1,
      cols: 24,
      rows: 16,
      cells: [{ id: 'road-1-2', x: 1, y: 2, kind: 'road' }],
    };
    expect(parseDemoLayout(legacyV1)).toEqual(createEmptyDemoLayout());
  });

  it.each([
    null,
    {},
    { version: 3, cols: 40, rows: 24, mapGrid: [], plots: [] },
    { version: 2, cols: 3, rows: 24, mapGrid: [], plots: [] },
    { version: 2, cols: 40, rows: 81, mapGrid: [], plots: [] },
    { version: 2, cols: 40, rows: 24, mapGrid: [], plots: [], extra: true },
    { version: 2, cols: 10, rows: 10, mapGrid: [{ id: 'a', type: 'road', x: 10, y: 0 }], plots: [] },
    { version: 2, cols: 10, rows: 10, mapGrid: [{ id: 'a', type: 'fence-v', x: 11, y: 0 }], plots: [] },
    { version: 2, cols: 10, rows: 10, mapGrid: [{ id: 'a', type: 'unknown', x: 0, y: 0 }], plots: [] },
    { version: 2, cols: 10, rows: 10, mapGrid: [{ id: 's1', type: 'sidewalk-h', x: 0, y: 1, widthM: 1.5 }], plots: [] },
    { version: 2, cols: 10, rows: 10, mapGrid: [{ id: 'r1', type: 'road', x: 0, y: 0, widthM: 0.85 }], plots: [] },
    { version: 2, cols: 10, rows: 10, mapGrid: [{ id: 'd1', type: 'drainage-h', x: 0, y: 1, pipeSpec: 'bad-spec' }], plots: [] },
    { version: 2, cols: 10, rows: 10, mapGrid: [{ id: 'd2', type: 'drainage-h', x: 0, y: 1, flowDir: 'sideways' }], plots: [] },
    { version: 2, cols: 10, rows: 10, mapGrid: [{ id: 'm1', type: 'manhole', x: 0, y: 1, pipeSpec: 'rcp-40-std' }], plots: [] },
    { version: 2, cols: 10, rows: 10, mapGrid: [{ id: 'm2', type: 'manhole', x: 0, y: 1, manholeSpec: 'bad-mh' }], plots: [] },
    { version: 2, cols: 10, rows: 10, mapGrid: [{ id: 'r2', type: 'road', x: 0, y: 0, manholeSpec: 'mh-070' }], plots: [] },
    { version: 2, cols: 10, rows: 10, mapGrid: [], plots: [{ id: '', plot_name: 'A-01' }] },
  ])('rejects malformed or out-of-bounds geometry %j', value => {
    expect(() => parseDemoLayout(value)).toThrow();
  });

  it('parses horizontal and vertical sidewalks with 0.85 m and 1.15 m widths', () => {
    const layoutWithSidewalks = {
      version: 2,
      cols: 20,
      rows: 12,
      mapGrid: [
        { id: 'sidewalk-h-2-5', type: 'sidewalk-h', x: 2, y: 5, widthM: 0.85 },
        { id: 'sidewalk-h-2-6', type: 'sidewalk-h', x: 2, y: 6, widthM: 1.15 },
        { id: 'sidewalk-v-3-4', type: 'sidewalk-v', x: 3, y: 4, widthM: 1.15 },
      ],
      plots: [],
    };
    expect(parseDemoLayout(layoutWithSidewalks)).toEqual(layoutWithSidewalks);
  });

  it('parses all 3 RCP drainage pipe specs and all 3 manhole specs co-located with sidewalks and roads', () => {
    const layoutWithDrainage = {
      version: 2,
      cols: 20,
      rows: 12,
      mapGrid: [
        { id: 'sidewalk-h-2-5', type: 'sidewalk-h', x: 2, y: 5, widthM: 0.85 },
        { id: 'drainage-h-2-5', type: 'drainage-h', x: 2, y: 5, pipeSpec: 'rcp-40-std' },
        { id: 'drainage-h-3-5', type: 'drainage-h', x: 3, y: 5, pipeSpec: 'rcp-60-std' },
        { id: 'drainage-v-4-5', type: 'drainage-v', x: 4, y: 5, pipeSpec: 'rcp-60-tis3' },
        { id: 'manhole-2-5', type: 'manhole', x: 2, y: 5, manholeSpec: 'mh-070' },
        { id: 'manhole-3-5', type: 'manhole', x: 3, y: 5, manholeSpec: 'mh-080' },
        { id: 'manhole-4-5', type: 'manhole', x: 4, y: 5, manholeSpec: 'wq-100' },
      ],
      plots: [],
    };
    expect(parseDemoLayout(layoutWithDrainage)).toEqual(layoutWithDrainage);
    // Also normalizes explicit plotId: null on input cleanly by omitting it
    const withNullPlotId = parseDemoLayout({
      ...layoutWithDrainage,
      mapGrid: [{ id: '1-6', type: 'road', x: 1, y: 6, plotId: null }],
    });
    expect(withNullPlotId.mapGrid[0]).toEqual({ id: '1-6', type: 'road', x: 1, y: 6 });
    expect('plotId' in withNullPlotId.mapGrid[0]).toBe(false);
  });

  it('automatically classifies manhole outlets (1-way, 2-way straight, 2-way elbow, 3-way, 4-way, none) across all 3 manhole specs', () => {
    const analysis = analyzeManholeOutlets([
      // Horizontal main line y=5: x=1..4
      { type: 'drainage-h', x: 1, y: 5, pipeSpec: 'rcp-40-std' },
      { type: 'drainage-h', x: 2, y: 5, pipeSpec: 'rcp-40-std' },
      { type: 'drainage-h', x: 3, y: 5, pipeSpec: 'rcp-60-std' },
      // Vertical branch crossing down at x=3, y=5 and up at x=3, y=4
      { type: 'drainage-v', x: 3, y: 5, pipeSpec: 'rcp-60-tis3' },
      { type: 'drainage-v', x: 4, y: 5, pipeSpec: 'rcp-60-tis3' },
      // 4-way cross at (6, 5)
      { type: 'drainage-h', x: 5, y: 5, pipeSpec: 'rcp-60-std' },
      { type: 'drainage-h', x: 6, y: 5, pipeSpec: 'rcp-60-std' },
      { type: 'drainage-v', x: 6, y: 4, pipeSpec: 'rcp-60-tis3' },
      { type: 'drainage-v', x: 6, y: 5, pipeSpec: 'rcp-60-tis3' },

      // Manholes:
      { type: 'manhole', x: 1, y: 5, manholeSpec: 'mh-070' }, // 1-way (right only)
      { type: 'manhole', x: 2, y: 5, manholeSpec: 'mh-070' }, // 2-way-straight (left + right)
      { type: 'manhole', x: 3, y: 5, manholeSpec: 'mh-080' }, // 3-way (left + right + bottom)
      { type: 'manhole', x: 4, y: 5, manholeSpec: 'wq-100' }, // 2-way-elbow (left + bottom)
      { type: 'manhole', x: 6, y: 5, manholeSpec: 'mh-080' }, // 4-way (all 4)
      { type: 'manhole', x: 9, y: 9, manholeSpec: 'mh-070' }, // none (no pipe)
    ]);

    expect(analysis.byCoord.get('1:5')?.outletType).toBe('1-way');
    expect(analysis.byCoord.get('2:5')?.outletType).toBe('2-way-straight');
    expect(analysis.byCoord.get('3:5')?.outletType).toBe('3-way');
    expect(analysis.byCoord.get('3:5')?.connectedPipeSpecs).toEqual(['rcp-60-tis3', 'rcp-40-std', 'rcp-60-std']);
    expect(analysis.byCoord.get('4:5')?.outletType).toBe('2-way-elbow');
    expect(analysis.byCoord.get('6:5')?.outletType).toBe('4-way');
    expect(analysis.byCoord.get('9:9')?.outletType).toBe('none');

    expect(analysis.summaryBySpec['mh-070']).toEqual({
      total: 3,
      none: 1,
      '1-way': 1,
      '2-way-straight': 1,
      '2-way-elbow': 0,
      '3-way': 0,
      '4-way': 0,
    });
    expect(analysis.summaryBySpec['mh-080']).toEqual({
      total: 2,
      none: 0,
      '1-way': 0,
      '2-way-straight': 0,
      '2-way-elbow': 0,
      '3-way': 1,
      '4-way': 1,
    });
    expect(analysis.summaryBySpec['wq-100']).toEqual({
      total: 1,
      none: 0,
      '1-way': 0,
      '2-way-straight': 0,
      '2-way-elbow': 1,
      '3-way': 0,
      '4-way': 0,
    });
  });

  it('computes 1B pipe section rounding (<= 0.50 m = half section, > 0.50 m = 1 full section) and deducts half-manhole widths across spans', () => {
    expect(calculatePipeSections1B(0)).toBe(0);
    expect(calculatePipeSections1B(11.0)).toBe(11);
    expect(calculatePipeSections1B(11.3)).toBe(11.5);
    expect(calculatePipeSections1B(11.5)).toBe(11.5);
    expect(calculatePipeSections1B(11.51)).toBe(12);
    expect(calculatePipeSections1B(11.7)).toBe(12);

    const network = analyzeDrainageSpans([
      // Span 1: MH-1 (0.70m, 1:5) <-> MH-2 (0.70m, 3:5), Ø0.40, C-C = 12.00 m -> deduct 0.70 -> net 11.30 -> 11.5 sections
      { id: 'drainage-h-1-5', type: 'drainage-h', x: 1, y: 5, pipeSpec: 'rcp-40-std', spanDistanceM: 12 },
      { id: 'drainage-h-2-5', type: 'drainage-h', x: 2, y: 5, pipeSpec: 'rcp-40-std' },
      // Span 2: MH-2 (0.70m, 3:5) <-> MH-3 (0.70m, 5:5), Ø0.40, C-C = 12.00 m -> deduct 0.70 -> net 11.30 -> 11.5 sections
      // Combined Ø0.40 = 11.5 + 11.5 = 23 sections exact!
      { id: 'drainage-h-3-5', type: 'drainage-h', x: 3, y: 5, pipeSpec: 'rcp-40-std', spanDistanceM: 12 },
      { id: 'drainage-h-4-5', type: 'drainage-h', x: 4, y: 5, pipeSpec: 'rcp-40-std' },
      // Span 3: MH-3 (0.70m, 5:5) <-> WQ-1 (1.00m, 5:7), Ø0.60 TIS3 road crossing, C-C = 8.00 m -> deduct 0.35 + 0.50 = 0.85 -> net 7.15 -> 7.5 sections
      { id: 'drainage-v-5-5', type: 'drainage-v', x: 5, y: 5, pipeSpec: 'rcp-60-tis3', spanDistanceM: 8 },
      { id: 'drainage-v-5-6', type: 'drainage-v', x: 5, y: 6, pipeSpec: 'rcp-60-tis3' },
      // Span 4: WQ-1 (1.00m, 5:7) -> open outfall end (6:7), Ø0.60 std, C-C = 4.20 m -> deduct 0.50 -> net 3.70 -> 4 sections
      { id: 'drainage-h-5-7', type: 'drainage-h', x: 5, y: 7, pipeSpec: 'rcp-60-std', spanDistanceM: 4.2 },

      { id: 'manhole-1-5', type: 'manhole', x: 1, y: 5, manholeSpec: 'mh-070' },
      { id: 'manhole-3-5', type: 'manhole', x: 3, y: 5, manholeSpec: 'mh-070' },
      { id: 'manhole-5-5', type: 'manhole', x: 5, y: 5, manholeSpec: 'mh-070' },
      { id: 'manhole-5-7', type: 'manhole', x: 5, y: 7, manholeSpec: 'wq-100' },
    ]);

    expect(network.manholeCodesByCoord.get('1:5')).toBe('MH-1');
    expect(network.manholeCodesByCoord.get('3:5')).toBe('MH-2');
    expect(network.manholeCodesByCoord.get('5:5')).toBe('MH-3');
    expect(network.manholeCodesByCoord.get('5:7')).toBe('WQ-1');
    expect(network.totalSpans).toBe(4);
    expect(network.totalMeasuredSpans).toBe(4);
    expect(network.grandTotalCenterToCenterM).toBe(36.2);
    expect(network.grandTotalDeductionM).toBe(2.75);
    expect(network.grandTotalNetLengthM).toBe(33.45);
    expect(network.grandTotalSections1B).toBe(34.5);

    expect(network.summaryByPipeSpec['rcp-40-std']).toMatchObject({
      spanCount: 2,
      measuredSpanCount: 2,
      totalCenterToCenterM: 24,
      totalDeductionM: 1.4,
      totalNetLengthM: 22.6,
      totalSections1B: 23,
      orderWholeSections: 23,
    });
    expect(network.summaryByPipeSpec['rcp-60-tis3']).toMatchObject({
      spanCount: 1,
      measuredSpanCount: 1,
      totalCenterToCenterM: 8,
      totalDeductionM: 0.85,
      totalNetLengthM: 7.15,
      totalSections1B: 7.5,
      orderWholeSections: 8,
    });
    expect(network.summaryByPipeSpec['rcp-60-std']).toMatchObject({
      spanCount: 1,
      measuredSpanCount: 1,
      totalCenterToCenterM: 4.2,
      totalDeductionM: 0.5,
      totalNetLengthM: 3.7,
      totalSections1B: 4,
      orderWholeSections: 4,
    });
  });

  it('resolves per-edge water flow arrows along straight and L-bent spans for both forward and reverse directions', () => {
    const forwardNet = analyzeDrainageSpans([
      // L-shaped span from MH-1 (1, 2) -> right to (2, 2) -> down to MH-2 (2, 3)
      { id: 'drainage-h-1-2', type: 'drainage-h', x: 1, y: 2, pipeSpec: 'rcp-40-std', flowDir: 'forward' },
      { id: 'drainage-v-2-2', type: 'drainage-v', x: 2, y: 2, pipeSpec: 'rcp-40-std' },
      { id: 'manhole-1-2', type: 'manhole', x: 1, y: 2, manholeSpec: 'mh-070' },
      { id: 'manhole-2-3', type: 'manhole', x: 2, y: 3, manholeSpec: 'mh-070' },
    ]);
    expect(forwardNet.spans[0].label).toBe('MH-1 → MH-2');
    expect(forwardNet.edgeArrowByCellId.get('drainage-h-1-2')).toBe('right');
    expect(forwardNet.edgeArrowByCellId.get('drainage-v-2-2')).toBe('down');

    const reverseNet = analyzeDrainageSpans([
      { id: 'drainage-h-1-2', type: 'drainage-h', x: 1, y: 2, pipeSpec: 'rcp-40-std', flowDir: 'reverse' },
      { id: 'drainage-v-2-2', type: 'drainage-v', x: 2, y: 2, pipeSpec: 'rcp-40-std' },
      { id: 'manhole-1-2', type: 'manhole', x: 1, y: 2, manholeSpec: 'mh-070' },
      { id: 'manhole-2-3', type: 'manhole', x: 2, y: 3, manholeSpec: 'mh-070' },
    ]);
    expect(reverseNet.spans[0].label).toBe('MH-2 → MH-1');
    expect(reverseNet.edgeArrowByCellId.get('drainage-h-1-2')).toBe('left');
    expect(reverseNet.edgeArrowByCellId.get('drainage-v-2-2')).toBe('up');
  });

  it('automatically routes water flow toward wq-100 water quality pits and out the wq-100 open outfall pipe', () => {
    // Tree:
    // MH-1 (1,5) -- MH-2 (3,5) -- WQ-1 (5,5) -- [open outfall (6,5)]
    //                  |
    //               MH-3 (3,7)
    const net = analyzeDrainageSpans([
      { id: 'drainage-h-1-5', type: 'drainage-h', x: 1, y: 5, pipeSpec: 'rcp-40-std' },
      { id: 'drainage-h-2-5', type: 'drainage-h', x: 2, y: 5, pipeSpec: 'rcp-40-std' },
      { id: 'drainage-h-3-5', type: 'drainage-h', x: 3, y: 5, pipeSpec: 'rcp-60-std' },
      { id: 'drainage-h-4-5', type: 'drainage-h', x: 4, y: 5, pipeSpec: 'rcp-60-std' },
      { id: 'drainage-h-5-5', type: 'drainage-h', x: 5, y: 5, pipeSpec: 'rcp-60-tis3' }, // outfall out of WQ-1
      { id: 'drainage-v-3-5', type: 'drainage-v', x: 3, y: 5, pipeSpec: 'rcp-40-std' },
      { id: 'drainage-v-3-6', type: 'drainage-v', x: 3, y: 6, pipeSpec: 'rcp-40-std' },

      { id: 'manhole-1-5', type: 'manhole', x: 1, y: 5, manholeSpec: 'mh-070' },
      { id: 'manhole-3-5', type: 'manhole', x: 3, y: 5, manholeSpec: 'mh-080' },
      { id: 'manhole-5-5', type: 'manhole', x: 5, y: 5, manholeSpec: 'wq-100' },
      { id: 'manhole-3-7', type: 'manhole', x: 3, y: 7, manholeSpec: 'mh-070' },
    ]);

    // MH-1 -> MH-2 (right), MH-3 -> MH-2 (up), MH-2 -> WQ-1 (right), WQ-1 -> outfall (right)
    expect(net.edgeArrowByCellId.get('drainage-h-1-5')).toBe('right');
    expect(net.edgeArrowByCellId.get('drainage-h-2-5')).toBe('right');
    expect(net.edgeArrowByCellId.get('drainage-v-3-5')).toBe('up');
    expect(net.edgeArrowByCellId.get('drainage-v-3-6')).toBe('up');
    expect(net.edgeArrowByCellId.get('drainage-h-3-5')).toBe('right');
    expect(net.edgeArrowByCellId.get('drainage-h-4-5')).toBe('right');
    expect(net.edgeArrowByCellId.get('drainage-h-5-5')).toBe('right');

    const spanLabels = net.spans.map(s => `${s.label} [${s.flowSource}]`);
    expect(spanLabels).toEqual(
      expect.arrayContaining([
        'MH-1 → MH-2 [auto]',
        'MH-3 → MH-2 [auto]',
        'MH-2 → WQ-1 [auto]',
        'WQ-1 → ปลายท่อ [auto]',
      ]),
    );
  });

  it('validates project identity, revisions and timestamps', () => {
    expect(parseDemoProject(row())).toEqual(row());
    for (const patch of [{ id: 'bad' }, { created_by: null }, { revision: 0 }, { revision: 1.5 }, { updated_at: 'bad' }]) {
      expect(() => parseDemoProject({ ...row(), ...patch })).toThrow();
    }
  });

  it('trims names and rejects blank, control characters and oversized names', () => {
    expect(validateDemoProjectName('  Demo A  ')).toBe('Demo A');
    for (const name of ['', '   ', 'demo\nA', 'a'.repeat(101), null]) {
      expect(() => validateDemoProjectName(name)).toThrow();
    }
  });
});

describe('admin demo persistence', () => {
  it.each(['Owner', 'QC', 'Sales', 'Foreman', 'Project Engineer'])('never queries demo data for %s', async role => {
    fixture.actor.mockResolvedValue({ role, authUserId: userId });
    await expect(listDemoProjects()).rejects.toThrow('Admin');
    await expect(createDemoProject('Demo', projectId)).rejects.toThrow('Admin');
    await expect(saveDemoProject(row(), createEmptyDemoLayout())).rejects.toThrow('Admin');
    await expect(deleteDemoProject(row())).rejects.toThrow('Admin');
    expect(fixture.from).not.toHaveBeenCalled();
  });

  it('requires trusted auth without a browser role fallback', async () => {
    fixture.actor.mockRejectedValue(new Error('trusted auth unavailable'));
    await expect(listDemoProjects()).rejects.toThrow('trusted auth unavailable');
    expect(fixture.from).not.toHaveBeenCalled();
  });

  it('reads only the isolated table and rejects silently truncated lists', async () => {
    reply([row()]);
    expect(await listDemoProjects()).toEqual([row()]);
    expect(fixture.from).toHaveBeenCalledExactlyOnceWith('admin_demo_projects');
    reply(Array.from({ length: 201 }, row));
    await expect(listDemoProjects()).rejects.toThrow('200');
  });

  it('discards a response after account or token changes', async () => {
    reply([row()]);
    fixture.getSession
      .mockResolvedValueOnce({ data: { session }, error: null })
      .mockResolvedValueOnce({ data: { session: { ...session, access_token: 'other-token' } }, error: null });
    await expect(listDemoProjects()).rejects.toThrow('บัญชีผู้ใช้เปลี่ยน');
  });

  it('reports a missing schema without falling back to real projects', async () => {
    reply(null, { code: 'PGRST205' });
    await expect(listDemoProjects()).rejects.toThrow('migration');
    expect(fixture.from).toHaveBeenCalledExactlyOnceWith('admin_demo_projects');
  });

  it('reports v1 constraint errors clearly when migration v2 has not been applied', async () => {
    reply(null, { code: '23514' });
    await expect(createDemoProject('โครงการใหม่', projectId)).rejects.toThrow('20261208160000_admin_demo_projects_map_v2.sql');
  });

  it('creates a project with an empty v2 layout and stable retry ID', async () => {
    const emptyRow = { ...row(), layout_data: createEmptyDemoLayout() };
    const query = reply(emptyRow);
    const result = await createDemoProject(' โครงการทดลอง A ', projectId);
    expect(result.id).toBe(projectId);
    expect(query.insert).toHaveBeenCalledWith({
      id: projectId,
      name: 'โครงการทดลอง A',
      layout_data: createEmptyDemoLayout(),
    });
  });

  it('recovers the same create request after an uncertain result, without overwriting it', async () => {
    const emptyRow = { ...row(), layout_data: createEmptyDemoLayout() };
    reply(null, { code: '23505' });
    const recovery = reply(emptyRow);
    expect(await createDemoProject('โครงการทดลอง A', projectId)).toEqual(emptyRow);
    expect(recovery.eq).toHaveBeenCalledWith('id', projectId);
    expect(recovery.update).not.toHaveBeenCalled();
  });

  it('rejects retry IDs used for a different payload or creator', async () => {
    const emptyRow = { ...row(), layout_data: createEmptyDemoLayout() };
    reply(null, { code: '23505' });
    reply({ ...emptyRow, name: 'changed' });
    await expect(createDemoProject('โครงการทดลอง A', projectId)).rejects.toThrow('ถูกใช้แล้ว');
    reply(null, { code: '23505' });
    reply({ ...emptyRow, created_by: 'a0250000-0000-4000-8000-000000000003' });
    await expect(createDemoProject('โครงการทดลอง A', projectId)).rejects.toThrow('ถูกใช้แล้ว');
  });

  it('saves only against the expected revision and detects conflicts', async () => {
    const layout = sampleLayout();
    layout.mapGrid.pop();
    const query = reply({ ...row(), layout_data: layout, revision: 2 });
    expect((await saveDemoProject(row(), layout)).revision).toBe(2);
    expect(query.update).toHaveBeenCalledWith({ layout_data: layout });
    expect(query.eq).toHaveBeenCalledWith('id', projectId);
    expect(query.eq).toHaveBeenCalledWith('revision', 1);
    reply(null);
    await expect(saveDemoProject(row(), layout)).rejects.toThrow('ถูกแก้ไขแล้ว');
  });

  it('deletes a demo project by id only for verified Admin', async () => {
    const query = reply({ id: projectId });
    await expect(deleteDemoProject(row())).resolves.toBeUndefined();
    expect(query.delete).toHaveBeenCalledOnce();
    expect(query.eq).toHaveBeenCalledWith('id', projectId);
  });
});
