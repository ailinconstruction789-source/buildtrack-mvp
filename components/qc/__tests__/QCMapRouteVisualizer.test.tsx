import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import QCMapRouteVisualizer from '../QCMapRouteVisualizer';
import { QCTimeIntervalItem } from '@/lib/qc/qcTimeAnalysisService';

describe('QCMapRouteVisualizer Component (Phase 2: GPS Route Tracking)', () => {
  const mockGrid = [
    { id: 'cfg', type: 'config', cols: 20, rows: 20 },
    // Plot 57: bounds (2,2) to (3,3)
    { id: 'p57-1', type: 'plot', plotId: '57', x: 2, y: 2 },
    { id: 'p57-2', type: 'plot', plotId: '57', x: 3, y: 2 },
    { id: 'p57-3', type: 'plot', plotId: '57', x: 2, y: 3 },
    { id: 'p57-4', type: 'plot', plotId: '57', x: 3, y: 3 },

    // Road in front at y = 4 (x = 2..8)
    { id: 'r-1', type: 'road', x: 2, y: 4 },
    { id: 'r-2', type: 'road', x: 3, y: 4 },
    { id: 'r-3', type: 'road', x: 4, y: 4 },
    { id: 'r-4', type: 'road', x: 5, y: 4 },
    { id: 'r-5', type: 'road', x: 6, y: 4 },
    { id: 'r-6', type: 'road', x: 7, y: 4 },
    { id: 'r-7', type: 'road', x: 8, y: 4 },

    // Plot 58: bounds (7,2) to (8,3)
    { id: 'p58-1', type: 'plot', plotId: '58', x: 7, y: 2 },
    { id: 'p58-2', type: 'plot', plotId: '58', x: 8, y: 2 },
    { id: 'p58-3', type: 'plot', plotId: '58', x: 7, y: 3 },
    { id: 'p58-4', type: 'plot', plotId: '58', x: 8, y: 3 },
  ];

  const mockItems: QCTimeIntervalItem[] = [
    {
      id: 'insp-1',
      task_name: 'งานทาสีบ้านและรั้วปูน',
      project_name: 'ไอลิน6',
      plot_id: '57',
      round_number: 1,
      inspector_name: 'QC TOR',
      inspector_role: 'QC',
      document_status: 'approved',
      inspection_result: 'passed',
      submitted_at: '2026-11-20T09:12:14+07:00',
      submitted_at_bkk: '09:12:14',
      submitted_date_bkk: '2026-11-20',
      diff_seconds: null,
      diff_formatted: 'งานแรกของวัน',
      has_previous: false,
      prev_id: null,
      prev_task_name: null,
      prev_project_name: null,
      prev_plot_id: null,
      prev_submitted_at: null,
      prev_submitted_at_bkk: null,
      transition_type: 'first_of_day',
      transition_label: 'งานแรกของวัน',
      marker: 'none',
      marker_label: '',
      marker_explanation: 'งานแรกของวัน',
      is_simultaneous: false,
    },
    {
      id: 'insp-2',
      task_name: 'งานทำความสะอาด',
      project_name: 'ไอลิน6',
      plot_id: '57',
      round_number: 1,
      inspector_name: 'QC TOR',
      inspector_role: 'QC',
      document_status: 'approved',
      inspection_result: 'passed',
      submitted_at: '2026-11-20T09:19:25+07:00',
      submitted_at_bkk: '09:19:25',
      submitted_date_bkk: '2026-11-20',
      diff_seconds: 431,
      diff_formatted: '7 นาที 11 วินาที',
      has_previous: true,
      prev_id: 'insp-1',
      prev_task_name: 'งานทาสีบ้านและรั้วปูน',
      prev_project_name: 'ไอลิน6',
      prev_plot_id: '57',
      prev_submitted_at: '2026-11-20T09:12:14+07:00',
      prev_submitted_at_bkk: '09:12:14',
      transition_type: 'same_plot',
      transition_label: 'หลังเดิม',
      marker: 'normal',
      marker_label: 'ปกติ',
      marker_explanation: 'ช่วงเวลาปกติ',
      is_simultaneous: false,
    },
    {
      id: 'insp-3',
      task_name: 'งานติดตั้งถังเก็บน้ำ',
      project_name: 'ไอลิน6',
      plot_id: '58',
      round_number: 1,
      inspector_name: 'QC TOR',
      inspector_role: 'QC',
      document_status: 'approved',
      inspection_result: 'passed',
      submitted_at: '2026-11-20T09:35:16+07:00',
      submitted_at_bkk: '09:35:16',
      submitted_date_bkk: '2026-11-20',
      diff_seconds: 951,
      diff_formatted: '15 นาที 51 วินาที',
      has_previous: true,
      prev_id: 'insp-2',
      prev_task_name: 'งานทำความสะอาด',
      prev_project_name: 'ไอลิน6',
      prev_plot_id: '57',
      prev_submitted_at: '2026-11-20T09:19:25+07:00',
      prev_submitted_at_bkk: '09:19:25',
      transition_type: 'moving_plot',
      transition_label: 'ย้ายแปลง',
      marker: 'normal',
      marker_label: 'ปกติ',
      marker_explanation: 'ช่วงเวลาปกติ',
      is_simultaneous: false,
    },
  ];

  const mockProjects = [
    {
      name: 'ไอลิน6',
      layout_data: mockGrid,
    },
  ];

  it('renders GPS metrics, route summary, and project title', () => {
    render(
      <QCMapRouteVisualizer
        items={mockItems}
        projects={mockProjects}
        initialProjectName="ไอลิน6"
      />
    );

    expect(screen.getByText('ผังเดินตรวจ GPS เรียงตามเวลา')).toBeDefined();
    expect(screen.getByText('Phase 2')).toBeDefined();
    expect(screen.getByText(/3 \/ 3 จุด/)).toBeDefined();
    expect(screen.getByText(/2 แปลง/)).toBeDefined();
  });

  it('renders waypoint stops in sidebar and allows selecting a stop', () => {
    const handleViewInspection = vi.fn();

    render(
      <QCMapRouteVisualizer
        items={mockItems}
        projects={mockProjects}
        initialProjectName="ไอลิน6"
        onViewInspection={handleViewInspection}
      />
    );

    // Stop 1 & Stop 2 on Plot 57
    expect(screen.getAllByText('แปลง 57').length).toBeGreaterThan(0);
    expect(screen.getAllByText('แปลง 58').length).toBeGreaterThan(0);

    // Active inspection action button
    const viewBtn = screen.getByText('ดูแบบฟอร์มใบตรวจฉบับเต็ม');
    expect(viewBtn).toBeDefined();
    fireEvent.click(viewBtn);
    expect(handleViewInspection).toHaveBeenCalled();
  });

  it('supports GPS playback controls (Play, Pause, Step Next, Reset)', () => {
    render(
      <QCMapRouteVisualizer
        items={mockItems}
        projects={mockProjects}
        initialProjectName="ไอลิน6"
      />
    );

    const playBtn = screen.getByText('เล่นเส้นทาง GPS');
    expect(playBtn).toBeDefined();
    fireEvent.click(playBtn);

    // Button toggles to pause
    expect(screen.getByText('หยุดพัก')).toBeDefined();

    // Step forward
    const stepNextBtn = screen.getByTitle('จุดถัดไป');
    fireEvent.click(stepNextBtn);

    // Reset playback
    const resetBtn = screen.getByTitle('เริ่มใหม่ตั้งแต่จุดแรก');
    fireEvent.click(resetBtn);
    expect(screen.getByText('เล่นเส้นทาง GPS')).toBeDefined();
  });

  it('allows toggling between Smooth Walk and Jump to Plot playback modes', () => {
    render(
      <QCMapRouteVisualizer
        items={mockItems}
        projects={mockProjects}
        initialProjectName="ไอลิน6"
      />
    );

    const smoothBtn = screen.getByText('เดินตามถนน (Smooth)');
    const jumpBtn = screen.getByText('ข้ามทีละแปลง (Jump)');

    expect(smoothBtn).toBeDefined();
    expect(jumpBtn).toBeDefined();

    // Default mode is smooth
    expect(screen.getByText('🚶 เดินสมูท')).toBeDefined();

    // Switch to Jump mode
    fireEvent.click(jumpBtn);
    expect(screen.getByText('⚡ ข้ามแปลง')).toBeDefined();

    // Switch back to Smooth mode
    fireEvent.click(smoothBtn);
    expect(screen.getByText('🚶 เดินสมูท')).toBeDefined();
  });
});
