import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getForemanDayOffPlanSummary } from '@/lib/foremanDuty';

vi.mock('@/lib/supabase', () => {
  const chain: any = {
    select: () => chain,
    upsert: () => chain,
    gte: () => chain,
    lte: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    then: (resolve: (val: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve),
  };
  return {
    supabase: {
      from: () => chain,
    },
  };
});

import ForemanInspectionCalendar from '../ForemanInspectionCalendar';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T06:00:00Z'));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const plots = [
  { id: 'P1', plot_name: '1', project_name: 'ไอลิน6', foreman_name: 'LEAB', house_type_id: 'ht1' },
  { id: 'P2', plot_name: '2', project_name: 'ไอลิน6', foreman_name: 'VIEW', house_type_id: 'ht1' },
];

const taskTemplates = [
  { id: 'T1', house_type_id: 'ht1', task_name: 'งานก่ออิฐ' },
  { id: 'T2', house_type_id: 'ht1', task_name: 'งานฉาบปูน' },
  { id: 'T3', house_type_id: 'ht1', task_name: 'งานทาสีล่วงหน้า' },
];

const schedules = {
  'P1-T1': { plot_id: 'P1', task_template_id: 'T1', planned_start: '2026-12-08', planned_end: '2026-12-10' },
  'P1-T2': { plot_id: 'P1', task_template_id: 'T2', planned_start: '2026-12-08', planned_end: '2026-12-10' },
  'P1-T3': { plot_id: 'P1', task_template_id: 'T3', planned_start: '2026-12-15', planned_end: '2026-12-20' },
  'P2-T1': { plot_id: 'P2', task_template_id: 'T1', planned_start: '2026-12-08', planned_end: '2026-12-10' },
};

const assignments = [
  { plot_id: 'P1', task_template_id: 'T1', current_progress: 60 },
  { plot_id: 'P1', task_template_id: 'T2', current_progress: 20, status_reason: 'waiting_material', status_note: 'รอปูน' },
  { plot_id: 'P1', task_template_id: 'T3', current_progress: 30 },
  { plot_id: 'P2', task_template_id: 'T1', current_progress: 0 },
];

const allUpdatesRecord = [
  // In-plan progress update for LEAB (P1-T1)
  { id: 'u1', plot_id: 'P1', task_template_id: 'T1', user_name: 'LEAB', action: 'อัปเดตความคืบหน้า', progress: 60, created_at: '2026-12-09T03:00:00Z' },
  // In-plan roadblock update for LEAB (P1-T2)
  { id: 'u2', plot_id: 'P1', task_template_id: 'T2', user_name: 'LEAB', action: 'แจ้งติดปัญหา', text_content: 'เหตุผล: รอวัสดุ', created_at: '2026-12-09T03:10:00Z' },
  // Off-plan (advance before planned_start) task update for LEAB (P1-T3) - updated twice today, should deduplicate to 1
  { id: 'u3', plot_id: 'P1', task_template_id: 'T3', user_name: 'LEAB', action: 'อัปเดตความคืบหน้า', progress: 20, created_at: '2026-12-09T03:20:00Z' },
  { id: 'u4', plot_id: 'P1', task_template_id: 'T3', user_name: 'LEAB', action: 'อัปเดตความคืบหน้า', progress: 30, created_at: '2026-12-09T04:00:00Z' },
  // Ad-hoc chat report for LEAB
  { id: 'u5', plot_id: 'P1', task_template_id: null, user_name: 'LEAB', action: 'รายงานนอกแผน', text_content: '[เคลียร์พื้นที่] เก็บเศษวัสดุหน้าแปลง 1', created_at: '2026-12-09T04:15:00Z' },
  // Ad-hoc chat report for VIEW
  { id: 'u6', plot_id: 'P2', task_template_id: null, user_name: 'VIEW', action: 'รายงานนอกแผน', text_content: '[ตรวจน้ำไฟ] ตรวจท่อระบายน้ำแปลง 2', created_at: '2026-12-09T04:30:00Z' },
];

describe('ForemanInspectionCalendar per-foreman progress, roadblock, and off-plan counts', () => {
  it('combines off-plan task updates (deduplicated) and ad-hoc chat reports per foreman', () => {
    const res = getForemanDayOffPlanSummary({
      targetDate: '2026-12-09',
      plots,
      taskTemplates,
      schedules,
      assignments,
      allUpdatesRecord,
      foremenList: [{ username: 'LEAB' }, { username: 'VIEW' }],
      projectName: 'ไอลิน6',
    });

    // LEAB has 1 deduplicated off-plan task (P1-T3) + 1 ad-hoc chat report = 2
    // VIEW has 1 ad-hoc chat report = 1
    expect(res.total).toBe(3);
    expect(res.byForeman['leab']).toBe(2);
    expect(res.byForeman['view']).toBe(1);
  });

  it('displays คืบหน้า, ติดปัญหา, and นอกแผน on all-foremen and per-foreman cards and filters off-plan items', async () => {
    render(
      <ForemanInspectionCalendar
        plots={plots}
        taskTemplates={taskTemplates}
        schedules={schedules}
        assignments={assignments}
        allUpdatesRecord={allUpdatesRecord}
        foremenList={[{ username: 'LEAB' }, { username: 'VIEW' }]}
        projectName="ไอลิน6"
      />
    );

    // Click today's cell (day 9) in the calendar grid
    const todayBadge = await screen.findByText('วันนี้');
    fireEvent.click(todayBadge.closest('div[class*="cursor-pointer"]') || todayBadge);

    await screen.findByText('ผลการตรวจงานแยกตามโฟร์แมนในวันนี้:');

    // All-foremen card shows total คืบหน้า 1, ติดปัญหา 1, นอกแผน 3
    const allCard = screen.getByText('โฟร์แมนทุกคน (รวมทุกไซต์)').closest('div[class*="rounded-xl"]') as HTMLElement;
    expect(within(allCard).getByText('คืบหน้า 1')).toBeInTheDocument();
    expect(within(allCard).getByText('ติดปัญหา 1')).toBeInTheDocument();
    expect(within(allCard).getByText('นอกแผน 3')).toBeInTheDocument();

    // LEAB card shows คืบหน้า 1, ติดปัญหา 1, นอกแผน 2
    const leabCard = screen.getByText('โฟร์แมน: LEAB', { selector: 'p' }).closest('div[class*="rounded-xl"]') as HTMLElement;
    expect(within(leabCard).getByText('คืบหน้า 1')).toBeInTheDocument();
    expect(within(leabCard).getByText('ติดปัญหา 1')).toBeInTheDocument();
    expect(within(leabCard).getByText('นอกแผน 2')).toBeInTheDocument();

    // VIEW card shows คืบหน้า 0, ติดปัญหา 0, นอกแผน 1
    const viewCard = screen.getByText('โฟร์แมน: VIEW', { selector: 'p' }).closest('div[class*="rounded-xl"]') as HTMLElement;
    expect(within(viewCard).getByText('คืบหน้า 0')).toBeInTheDocument();
    expect(within(viewCard).getByText('ติดปัญหา 0')).toBeInTheDocument();
    expect(within(viewCard).getByText('นอกแผน 1')).toBeInTheDocument();

    // Click LEAB card, then click นอกแผน (2) filter pill
    fireEvent.click(leabCard);
    const offPlanPill = screen.getByRole('button', { name: 'นอกแผน (2)' });
    fireEvent.click(offPlanPill);

    expect(screen.getByText('งานทาสีล่วงหน้า')).toBeInTheDocument();
    expect(screen.getByText('[เคลียร์พื้นที่] เก็บเศษวัสดุหน้าแปลง 1')).toBeInTheDocument();
    expect(screen.queryByText('[ตรวจน้ำไฟ] ตรวจท่อระบายน้ำแปลง 2')).not.toBeInTheDocument();
  });
});
