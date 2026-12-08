import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import QCTimeAnalysisTab from '../QCTimeAnalysisTab';
import * as timeAnalysisService from '@/lib/qc/qcTimeAnalysisService';

describe('QCTimeAnalysisTab Component', () => {
  const mockRawRecords: timeAnalysisService.RawQCInspectionRecord[] = [
    {
      id: 'insp-1',
      project_name: 'ไอลิน6',
      plot_id: '57',
      task_template_id: 't-paint',
      task_name: 'งานทาสีบ้านและรั้วปูน',
      inspector_name: 'TOR',
      document_status: 'approved',
      inspection_result: 'passed',
      submitted_at: '2026-11-20T02:12:14.000Z', // 09:12:14 BKK
    },
    {
      id: 'insp-2',
      project_name: 'ไอลิน6',
      plot_id: '57',
      task_template_id: 't-clean',
      task_name: 'งานทำความสะอาด',
      inspector_name: 'TOR',
      document_status: 'approved',
      inspection_result: 'passed',
      submitted_at: '2026-11-20T02:19:25.000Z', // 09:19:25 BKK (+7m 11s)
    },
    {
      id: 'insp-3',
      project_name: 'ไอลิน6',
      plot_id: '58',
      task_template_id: 't-tank',
      task_name: 'งานติดตั้งถังเก็บน้ำ',
      inspector_name: 'TOR',
      document_status: 'approved',
      inspection_result: 'passed',
      submitted_at: '2026-11-20T02:35:16.000Z', // 09:35:16 BKK (+15m 51s, moving plot)
    },
    {
      id: 'insp-4',
      project_name: 'ไอลิน6',
      plot_id: '58',
      task_template_id: 't-rapid',
      task_name: 'งานเก็บรอยต่อ',
      inspector_name: 'TOR',
      document_status: 'approved',
      inspection_result: 'passed',
      submitted_at: '2026-11-20T02:35:46.000Z', // 09:35:46 BKK (+30s, rapid)
    },
    {
      id: 'insp-5',
      project_name: 'ไอลิน6',
      plot_id: '62',
      task_template_id: 't-long',
      task_name: 'งานประตูอลูมิเนียม',
      inspector_name: 'TOR',
      document_status: 'approved',
      inspection_result: 'passed',
      submitted_at: '2026-11-20T06:45:36.000Z', // 13:45:36 BKK (> 4 hrs, long gap)
    },
  ];

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(timeAnalysisService, 'fetchQCInspectionTimeRecords').mockResolvedValue({
      data: mockRawRecords,
    });
  });

  it('renders mandatory explanation notice and scope banner', async () => {
    render(<QCTimeAnalysisTab defaultDate="2026-11-20" />);

    await waitFor(() => {
      expect(screen.getByText(/วิเคราะห์ช่วงเวลาระหว่างส่งผลตรวจ โดยช่วงเวลาอาจรวมการตรวจ การเคลื่อนย้าย การรอ และกิจกรรมระหว่างงาน/)).toBeDefined();
    }, { timeout: 3000 });

    expect(screen.getByText(/ขอบเขต: วิเคราะห์เฉพาะแบบฟอร์มใหม่/)).toBeDefined();
    expect(screen.getByText('วิเคราะห์เวลาตรวจ (QC Inspection Time Analysis)')).toBeDefined();
  });

  it('calculates and displays summary KPIs correctly', async () => {
    render(<QCTimeAnalysisTab defaultDate="2026-11-20" />);

    await waitFor(() => {
      expect(screen.getByText('ใบตรวจที่มีเวลาส่ง')).toBeDefined();
    }, { timeout: 3000 });

    // 5 inspections
    expect(screen.getAllByText('5').length).toBeGreaterThan(0);

    // Intervals: N - 1 = 4
    expect(screen.getByText('ช่วงที่คำนวณได้')).toBeDefined();
    expect(screen.getAllByText('4').length).toBeGreaterThan(0);

    // Check rapid (<60s) and long gap (>=30m) count badges in summary
    expect(screen.getByText(/ส่งติดกัน: 1/)).toBeDefined();
    expect(screen.getByText(/เว้นนาน: 1/)).toBeDefined();

    // Check median section exists
    expect(screen.getByText(/ค่ากลาง \(Median\) แยกกลุ่ม/)).toBeDefined();
    expect(screen.getAllByText(/หลังเดิม/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/ย้ายแปลง/).length).toBeGreaterThan(0);
  });

  it('renders detailed table with correct transition and marker tags', async () => {
    render(<QCTimeAnalysisTab defaultDate="2026-11-20" />);

    await waitFor(() => {
      expect(screen.getAllByText(/งานทาสีบ้านและรั้วปูน/).length).toBeGreaterThan(0);
    }, { timeout: 3000 });

    // First task has no predecessor
    expect(screen.getByText('(ไม่มีรายการก่อนหน้า - งานแรกของวัน)')).toBeDefined();

    // Second task is same plot (57 -> 57)
    expect(screen.getAllByText('หลังเดิม').length).toBeGreaterThan(0);
    expect(screen.getByText('7 นาที 11 วินาที')).toBeDefined();

    // Third task is moving plot (57 -> 58)
    expect(screen.getAllByText('ย้ายแปลง').length).toBeGreaterThan(0);

    // Fourth task has rapid marker badge
    expect(screen.getAllByText('ส่งผลติดกัน').length).toBeGreaterThan(0);
    expect(screen.getByText('30 วินาที')).toBeDefined();

    // Fifth task has long gap marker badge
    expect(screen.getAllByText('เว้นช่วงนาน').length).toBeGreaterThan(0);
  });

  it('allows opening threshold adjustment panel and updating threshold', async () => {
    render(<QCTimeAnalysisTab defaultDate="2026-11-20" />);

    await waitFor(() => {
      expect(screen.getByText('ปรับเกณฑ์เวลา')).toBeDefined();
    }, { timeout: 3000 });

    const adjustBtn = screen.getByText('ปรับเกณฑ์เวลา');
    fireEvent.click(adjustBtn);

    expect(screen.getByText('เกณฑ์ส่งผลติดกัน (วินาที):')).toBeDefined();
    expect(screen.getByText('เกณฑ์เว้นช่วงนาน (นาที):')).toBeDefined();
    expect(screen.getByText('บันทึกเกณฑ์ที่ใช้')).toBeDefined();
  });

  it('switches between Table view and Timeline view', async () => {
    render(<QCTimeAnalysisTab defaultDate="2026-11-20" />);

    await waitFor(() => {
      expect(screen.getAllByText(/งานทาสีบ้านและรั้วปูน/).length).toBeGreaterThan(0);
    }, { timeout: 3000 });

    const timelineBtn = screen.getByTitle('มุมมองไทม์ไลน์');
    fireEvent.click(timelineBtn);

    // In timeline view, connector badges like "ย้ายแปลง (57 ➔ 58)" appear
    expect(screen.getByText(/ย้ายแปลง \(57 ➔ 58\)/)).toBeDefined();

    // Switch to GPS Map view
    const mapBtn = screen.getByTitle('มุมมองผังเดินตรวจ GPS บนแผนที่');
    fireEvent.click(mapBtn);

    // Should display GPS Route Visualizer title & metrics
    expect(screen.getByText('ผังเดินตรวจ GPS เรียงตามเวลา')).toBeDefined();
    expect(screen.getByText(/ลากเส้นทางการเดินตรวจบนถนนโครงการ/)).toBeDefined();
  });
});
