import { describe, it, expect } from 'vitest';
import {
  extractPlotBoundsMap,
  extractRoadCoordSet,
  findPlotFrontagePoint,
  findRoadPath,
  calculatePathDistance,
  buildGpsInspectionRoute,
} from '../qcMapRouteService';
import { QCTimeIntervalItem } from '../qcTimeAnalysisService';

describe('QC Map Route Service (GPS Route Tracking)', () => {
  const mockGrid = [
    { id: 'cfg', type: 'config', cols: 20, rows: 20 },
    // Plot 1: bounds (2,2) to (3,3)
    { id: 'p1-1', type: 'plot', plotId: '1', x: 2, y: 2 },
    { id: 'p1-2', type: 'plot', plotId: '1', x: 3, y: 2 },
    { id: 'p1-3', type: 'plot', plotId: '1', x: 2, y: 3 },
    { id: 'p1-4', type: 'plot', plotId: '1', x: 3, y: 3 },

    // Road in front of Plot 1 at y = 4 (x = 2..8)
    { id: 'r-1', type: 'road', x: 2, y: 4 },
    { id: 'r-2', type: 'road', x: 3, y: 4 },
    { id: 'r-3', type: 'road', x: 4, y: 4 },
    { id: 'r-4', type: 'road', x: 5, y: 4 },
    { id: 'r-5', type: 'road', x: 6, y: 4 },
    { id: 'r-6', type: 'road', x: 7, y: 4 },
    { id: 'r-7', type: 'road', x: 8, y: 4 },

    // Plot 2: bounds (7,2) to (8,3)
    { id: 'p2-1', type: 'plot', plotId: '2', x: 7, y: 2 },
    { id: 'p2-2', type: 'plot', plotId: '2', x: 8, y: 2 },
    { id: 'p2-3', type: 'plot', plotId: '2', x: 7, y: 3 },
    { id: 'p2-4', type: 'plot', plotId: '2', x: 8, y: 3 },
  ];

  it('extractPlotBoundsMap correctly computes bounding box for each plot', () => {
    const bounds = extractPlotBoundsMap(mockGrid);
    expect(bounds.has('1')).toBe(true);
    expect(bounds.get('1')).toEqual({ minX: 2, maxX: 3, minY: 2, maxY: 3 });

    expect(bounds.has('2')).toBe(true);
    expect(bounds.get('2')).toEqual({ minX: 7, maxX: 8, minY: 2, maxY: 3 });
  });

  it('extractRoadCoordSet correctly extracts all road coordinates', () => {
    const roadSet = extractRoadCoordSet(mockGrid);
    expect(roadSet.size).toBe(7);
    expect(roadSet.has('2,4')).toBe(true);
    expect(roadSet.has('5,4')).toBe(true);
    expect(roadSet.has('8,4')).toBe(true);
    expect(roadSet.has('0,0')).toBe(false);
  });

  it('findPlotFrontagePoint picks adjacent road cell closest to plot center', () => {
    const roadSet = extractRoadCoordSet(mockGrid);
    const p1Bounds = { minX: 2, maxX: 3, minY: 2, maxY: 3 };
    const frontage = findPlotFrontagePoint(p1Bounds, roadSet);

    // Adjacent road at y=4, x=2 or x=3
    expect(frontage.y).toBe(4);
    expect([2, 3]).toContain(frontage.x);
  });

  it('findPlotFrontagePoint falls back to plot center when no adjacent road exists', () => {
    const emptyRoadSet = new Set<string>();
    const bounds = { minX: 10, maxX: 12, minY: 10, maxY: 12 };
    const frontage = findPlotFrontagePoint(bounds, emptyRoadSet);

    expect(frontage.x).toBe(11);
    expect(frontage.y).toBe(11);
  });

  it('findRoadPath finds connected road path between two frontage points', () => {
    const roadSet = extractRoadCoordSet(mockGrid);
    const start = { x: 2, y: 4 };
    const end = { x: 8, y: 4 };

    const path = findRoadPath(roadSet, start, end, 20, 20);
    expect(path).not.toBeNull();
    expect(path!.length).toBe(7); // 2,4 -> 3,4 -> 4,4 -> 5,4 -> 6,4 -> 7,4 -> 8,4
    expect(path![0]).toEqual(start);
    expect(path![path!.length - 1]).toEqual(end);
  });

  it('findRoadPath returns null when there is no road connecting the points', () => {
    const roadSet = new Set(['1,1', '2,1']); // disconnected
    const start = { x: 1, y: 1 };
    const end = { x: 10, y: 10 };

    const path = findRoadPath(roadSet, start, end, 20, 20);
    expect(path).toBeNull();
  });

  it('calculatePathDistance returns correct euclidean distance', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 3, y: 4 }, // dist = 5
      { x: 3, y: 6 }, // dist = 2
    ];
    expect(calculatePathDistance(pts)).toBe(7);
  });

  it('buildGpsInspectionRoute creates full route with waypoints and road segments', () => {
    const items: QCTimeIntervalItem[] = [
      {
        id: 'insp-1',
        task_name: 'งานโครงสร้าง',
        project_name: 'ไอลิน6',
        plot_id: '1',
        round_number: 1,
        inspector_name: 'QC TOR',
        inspector_role: 'QC',
        document_status: 'approved',
        inspection_result: 'pass',
        submitted_at: '2026-11-23T09:00:00+07:00',
        submitted_at_bkk: '09:00:00',
        submitted_date_bkk: '2026-11-23',
        has_previous: false,
        prev_id: null,
        prev_task_name: null,
        prev_project_name: null,
        prev_plot_id: null,
        prev_submitted_at: null,
        prev_submitted_at_bkk: null,
        diff_seconds: null,
        diff_formatted: 'งานแรกของวัน',
        transition_type: 'first_of_day',
        transition_label: 'งานแรกของวัน',
        marker: 'none',
        marker_label: '',
        marker_explanation: 'งานแรก',
        is_simultaneous: false,
      },
      {
        id: 'insp-2',
        task_name: 'งานมุงหลังคา',
        project_name: 'ไอลิน6',
        plot_id: '1',
        round_number: 1,
        inspector_name: 'QC TOR',
        inspector_role: 'QC',
        document_status: 'approved',
        inspection_result: 'pass',
        submitted_at: '2026-11-23T09:10:00+07:00',
        submitted_at_bkk: '09:10:00',
        submitted_date_bkk: '2026-11-23',
        has_previous: true,
        prev_id: 'insp-1',
        prev_task_name: 'งานโครงสร้าง',
        prev_project_name: 'ไอลิน6',
        prev_plot_id: '1',
        prev_submitted_at: '2026-11-23T09:00:00+07:00',
        prev_submitted_at_bkk: '09:00:00',
        diff_seconds: 600,
        diff_formatted: '10 นาที 0 วินาที',
        transition_type: 'same_plot',
        transition_label: 'หลังเดิม',
        marker: 'normal',
        marker_label: 'ปกติ',
        marker_explanation: 'ปกติ',
        is_simultaneous: false,
      },
      {
        id: 'insp-3',
        task_name: 'งานทาสี',
        project_name: 'ไอลิน6',
        plot_id: '2',
        round_number: 1,
        inspector_name: 'QC TOR',
        inspector_role: 'QC',
        document_status: 'approved',
        inspection_result: 'pass',
        submitted_at: '2026-11-23T09:25:00+07:00',
        submitted_at_bkk: '09:25:00',
        submitted_date_bkk: '2026-11-23',
        has_previous: true,
        prev_id: 'insp-2',
        prev_task_name: 'งานมุงหลังคา',
        prev_project_name: 'ไอลิน6',
        prev_plot_id: '1',
        prev_submitted_at: '2026-11-23T09:10:00+07:00',
        prev_submitted_at_bkk: '09:10:00',
        diff_seconds: 900,
        diff_formatted: '15 นาที 0 วินาที',
        transition_type: 'moving_plot',
        transition_label: 'ย้ายแปลง',
        marker: 'normal',
        marker_label: 'ปกติ',
        marker_explanation: 'ปกติ',
        is_simultaneous: false,
      },
    ];

    const route = buildGpsInspectionRoute(items, 'ไอลิน6', mockGrid);

    expect(route.waypoints.length).toBe(3);
    expect(route.uniquePlotsVisited).toBe(2);
    expect(route.mappedStopsCount).toBe(3);
    expect(route.unmappedStopsCount).toBe(0);

    // Stop 1 & 2 are on plot 1 (visitIndexOnPlot: 1 and 2)
    expect(route.waypoints[0].visitIndexOnPlot).toBe(1);
    expect(route.waypoints[1].visitIndexOnPlot).toBe(2);

    // Only 1 moving segment (from Plot 1 to Plot 2, because Stop 1->2 is on the same plot)
    expect(route.segments.length).toBe(1);
    const seg = route.segments[0];
    expect(seg.isAlongRoads).toBe(true);
    expect(seg.fromWaypoint.plotId).toBe('1');
    expect(seg.toWaypoint.plotId).toBe('2');
    expect(seg.pathPoints.length).toBeGreaterThan(4);
  });
});
