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

  it('opens the corresponding task chat or ad-hoc chat when clicking cards in รายการงานในวันนี้', async () => {
    const onOpenTaskChat = vi.fn();
    const onOpenAdhocChat = vi.fn();

    render(
      <ForemanInspectionCalendar
        plots={plots}
        taskTemplates={taskTemplates}
        schedules={schedules}
        assignments={assignments}
        allUpdatesRecord={allUpdatesRecord}
        foremenList={[{ username: 'LEAB' }, { username: 'VIEW' }]}
        projectName="ไอลิน6"
        onOpenTaskChat={onOpenTaskChat}
        onOpenAdhocChat={onOpenAdhocChat}
      />
    );

    const openToday = async () => {
      const todayBadge = await screen.findByText('วันนี้');
      fireEvent.click(todayBadge.closest('div[class*="cursor-pointer"]') || todayBadge);
      await screen.findByText('ผลการตรวจงานแยกตามโฟร์แมนในวันนี้:');
    };

    // 1. Click an in-plan task card -> navigates to its TaskProgressView chat
    await openToday();
    const inPlanCard = screen.getAllByText('งานก่ออิฐ')[0].closest('[role="button"]') as HTMLElement;
    expect(inPlanCard).not.toBeNull();
    fireEvent.click(inPlanCard);
    expect(onOpenTaskChat).toHaveBeenCalledWith(
      expect.objectContaining({ id: expect.stringMatching(/^P[12]$/) }),
      expect.objectContaining({ id: 'T1', task_name: 'งานก่ออิฐ' })
    );

    // 2. Re-open today, switch to นอกแผน -> click out-of-plan task card -> navigates to its TaskProgressView chat
    await openToday();
    fireEvent.click(screen.getByRole('button', { name: 'นอกแผน (3)' }));
    const offPlanTaskCard = screen.getByText('งานทาสีล่วงหน้า').closest('[role="button"]') as HTMLElement;
    expect(offPlanTaskCard).not.toBeNull();
    fireEvent.click(offPlanTaskCard);
    expect(onOpenTaskChat).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'P1' }),
      expect.objectContaining({ id: 'T3', task_name: 'งานทาสีล่วงหน้า' })
    );

    // 3. Re-open today, switch to นอกแผน -> click ad-hoc chat card -> calls onOpenAdhocChat
    await openToday();
    fireEvent.click(screen.getByRole('button', { name: 'นอกแผน (3)' }));
    const adhocCard = screen.getByText('[เคลียร์พื้นที่] เก็บเศษวัสดุหน้าแปลง 1').closest('[role="button"]') as HTMLElement;
    expect(adhocCard).not.toBeNull();
    fireEvent.click(adhocCard);
    expect(onOpenAdhocChat).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'adhoc_chat', plot_id: 'P1' }),
      expect.objectContaining({ id: 'P1' })
    );
  });

  it('counts worker-absent chat updates (is_worker_present: false / ไม่มีช่างเข้างาน) as ติดปัญหา instead of คืบหน้า while keeping 100% inspected', async () => {
    const denPlots = [
      { id: 'P99', plot_name: 'บ้านคุณโอ-แปลง 99', project_name: 'บ้านคุณโอ', house_type_id: 'HT99', foreman: 'DEN' },
    ];
    const denTasks = [
      { id: 'T10', house_type_id: 'HT99', task_name: 'งานประปาระบบสระพระพิฆเนศ', task_order: 1 },
      { id: 'T11', house_type_id: 'HT99', task_name: 'งานประปาระบบสระว่ายน้ำ', task_order: 2 },
      { id: 'T12', house_type_id: 'HT99', task_name: 'งานระบบไฟฟ้า (ช่างเข้าตอนบ่าย)', task_order: 3 },
    ];
    const denSchedules = {
      'P99-T10': { plot_id: 'P99', task_template_id: 'T10', planned_start: '2026-12-09', planned_end: '2026-12-09' },
      'P99-T11': { plot_id: 'P99', task_template_id: 'T11', planned_start: '2026-12-09', planned_end: '2026-12-09' },
      'P99-T12': { plot_id: 'P99', task_template_id: 'T12', planned_start: '2026-12-09', planned_end: '2026-12-09' },
    };
    const denAssignments = [
      { plot_id: 'P99', task_template_id: 'T10', current_progress: 0 },
      { plot_id: 'P99', task_template_id: 'T11', current_progress: 40 },
      { plot_id: 'P99', task_template_id: 'T12', current_progress: 25 },
    ];
    const denUpdates = [
      // T10: 0% and worker absent
      { id: 'u10', plot_id: 'P99', task_template_id: 'T10', action: 'ไม่มีช่างเข้างาน', text_content: 'วันนี้ช่างประปาไม่เข้า', progress: 0, is_worker_present: false, user_name: 'DEN', created_at: '2026-12-09T09:00:00+07:00' },
      // T11: 40% existing progress, worker absent today
      { id: 'u11', plot_id: 'P99', task_template_id: 'T11', action: 'ไม่มีช่างเข้างาน', text_content: 'ไม่มีช่างเข้างาน', progress: 40, is_worker_present: false, user_name: 'DEN', created_at: '2026-12-09T09:05:00+07:00' },
      // T12: worker absent in morning, but arrived in afternoon -> latest update is progress!
      { id: 'u12a', plot_id: 'P99', task_template_id: 'T12', action: 'ไม่มีช่างเข้างาน', text_content: 'เช้ายังไม่เข้า', progress: 0, is_worker_present: false, user_name: 'DEN', created_at: '2026-12-09T09:10:00+07:00' },
      { id: 'u12b', plot_id: 'P99', task_template_id: 'T12', action: 'อัปเดตงาน', text_content: 'ช่างเข้าเดินท่อบ่ายแล้ว', progress: 25, is_worker_present: true, user_name: 'DEN', created_at: '2026-12-09T14:00:00+07:00' },
    ];

    render(
      <ForemanInspectionCalendar
        plots={denPlots}
        taskTemplates={denTasks}
        schedules={denSchedules}
        assignments={denAssignments}
        allUpdatesRecord={denUpdates}
        foremenList={[{ username: 'DEN' }]}
        projectName="บ้านคุณโอ"
      />
    );

    const todayBadge = await screen.findByText('วันนี้');
    fireEvent.click(todayBadge.closest('div[class*="cursor-pointer"]') || todayBadge);
    await screen.findByText('ผลการตรวจงานแยกตามโฟร์แมนในวันนี้:');

    const denCard = screen.getByText('โฟร์แมน: DEN', { selector: 'p' }).closest('div[class*="rounded-xl"]') as HTMLElement;
    expect(within(denCard).getByText('100%')).toBeInTheDocument();
    expect(within(denCard).getByText('คืบหน้า 1')).toBeInTheDocument();
    expect(within(denCard).getByText('ติดปัญหา 2')).toBeInTheDocument();

    // Filter to ติดปัญหา (2) -> shows both T10 (0%) and T11 (40%) with worker-absent notes, NOT T12
    fireEvent.click(screen.getByRole('button', { name: 'ติดปัญหา (2)' }));
    expect(screen.getByText('งานประปาระบบสระพระพิฆเนศ')).toBeInTheDocument();
    expect(screen.getByText('งานประปาระบบสระว่ายน้ำ')).toBeInTheDocument();
    expect(screen.getByText('วันนี้ช่างประปาไม่เข้า')).toBeInTheDocument();
    expect(screen.queryByText('งานระบบไฟฟ้า (ช่างเข้าตอนบ่าย)')).not.toBeInTheDocument();
  });

  it('saves popup state when opening task chat and restores the exact popup and filters on return', async () => {
    let savedSnapshot: any = null;
    const onOpenTaskChat = vi.fn();
    const onSavePopupReturnState = vi.fn((snap) => {
      savedSnapshot = snap;
    });
    const onConsumePopupReturnState = vi.fn();

    const { unmount } = render(
      <ForemanInspectionCalendar
        plots={plots}
        taskTemplates={taskTemplates}
        schedules={schedules}
        assignments={assignments}
        allUpdatesRecord={allUpdatesRecord}
        foremenList={[{ username: 'LEAB' }, { username: 'VIEW' }]}
        projectName="ไอลิน6"
        onOpenTaskChat={onOpenTaskChat}
        onSavePopupReturnState={onSavePopupReturnState}
      />
    );

    // 1. Open today's popup and select foreman LEAB + status filter "ติดปัญหา"
    const todayBadge = await screen.findByText('วันนี้');
    fireEvent.click(todayBadge.closest('div[class*="cursor-pointer"]') || todayBadge);
    await screen.findByText('ผลการตรวจงานแยกตามโฟร์แมนในวันนี้:');

    const leabCard = screen.getByText('โฟร์แมน: LEAB', { selector: 'p' }).closest('div[class*="rounded-xl"]') as HTMLElement;
    fireEvent.click(leabCard);
    fireEvent.click(screen.getByRole('button', { name: 'ติดปัญหา (1)' }));

    // 2. Click into the task chat
    fireEvent.click(screen.getByText('งานฉาบปูน'));

    expect(onOpenTaskChat).toHaveBeenCalledTimes(1);
    expect(onSavePopupReturnState).toHaveBeenCalledTimes(1);
    expect(savedSnapshot).toMatchObject({
      year: 2026,
      month: 12,
      dateStr: '2026-12-09',
      selectedDayForeman: 'LEAB',
      dayTaskStatusFilter: 'roadblock',
      dayTaskSearch: '',
    });

    // 3. Simulate unmounting while in task chat, then returning with saved return state
    unmount();

    render(
      <ForemanInspectionCalendar
        plots={plots}
        taskTemplates={taskTemplates}
        schedules={schedules}
        assignments={assignments}
        allUpdatesRecord={allUpdatesRecord}
        foremenList={[{ username: 'LEAB' }, { username: 'VIEW' }]}
        projectName="ไอลิน6"
        onOpenTaskChat={onOpenTaskChat}
        initialPopupReturnState={{
          ...savedSnapshot,
          sourceView: 'foreman-workspace',
          mainTab: 'calendar',
          readyToRestore: true,
        }}
        onConsumePopupReturnState={onConsumePopupReturnState}
      />
    );

    // Popup should immediately reopen on the same date with LEAB + roadblock filter active
    expect(await screen.findByText('วันที่ 2026-12-09')).toBeInTheDocument();
    expect(screen.getByText('[โฟร์แมน: LEAB]')).toBeInTheDocument();
    expect(screen.getByText('งานฉาบปูน')).toBeInTheDocument();
    expect(screen.queryByText('งานก่ออิฐ')).not.toBeInTheDocument();
    expect(onConsumePopupReturnState).toHaveBeenCalledTimes(1);
  });
});
