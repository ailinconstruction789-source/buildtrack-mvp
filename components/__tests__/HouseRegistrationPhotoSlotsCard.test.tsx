import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import HouseRegistrationPhotoSlotsCard from '@/components/HouseRegistrationPhotoSlotsCard';
import { checkForemanHouseReg100Gate } from '@/lib/houseRegistration/houseRegistrationReadiness';

afterEach(() => {
  cleanup();
});

describe('HouseRegistrationPhotoSlotsCard', () => {
  it('renders 4 direction slots for aluminum task and displays Foreman 100% gate warning when missing', () => {
    const gate = checkForemanHouseReg100Gate({
      isForeman: true,
      taskKind: 'aluminum_4_sides',
      targetProgress: 100,
      isWorkerPresent: true,
      existingRecord: null,
      stagedSlotKeys: new Set(),
    });

    render(
      <HouseRegistrationPhotoSlotsCard
        taskKind="aluminum_4_sides"
        existingRecord={null}
        stagedFiles={{}}
        onSelectSlotFile={vi.fn()}
        onRemoveSlotFile={vi.fn()}
        onPreviewImage={vi.fn()}
        isForeman={true}
        gateResult={gate}
        isMobileLayout={false}
      />,
    );

    expect(screen.getByTestId('house-reg-slot-front')).toBeInTheDocument();
    expect(screen.getByTestId('house-reg-slot-back')).toBeInTheDocument();
    expect(screen.getByTestId('house-reg-slot-left')).toBeInTheDocument();
    expect(screen.getByTestId('house-reg-slot-right')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('กรุณาอัปโหลดรูปบ้านครบทั้ง 4 ทิศ');
  });

  it('renders back_door slot for door installation task and shows completed-once notice', () => {
    const existing = {
      plot_id: 'P1',
      project_name: 'ไอลิน 6',
      front_photo_url: null,
      back_photo_url: null,
      left_photo_url: null,
      right_photo_url: null,
      back_door_photo_url: 'https://example.com/back-door.jpg',
      aluminum_completed_once: false,
      back_door_completed_once: true,
      aluminum_task_template_id: null,
      door_task_template_id: 't2',
      aluminum_submitted_at: null,
      aluminum_submitted_by: null,
      back_door_submitted_at: '2026-12-15T00:00:00Z',
      back_door_submitted_by: 'ForemanA',
      ready_at: null,
      notified_at: null,
      notified_recipients: [],
    };
    const gate = checkForemanHouseReg100Gate({
      isForeman: true,
      taskKind: 'door_back_door',
      targetProgress: 100,
      isWorkerPresent: true,
      existingRecord: existing,
      stagedSlotKeys: new Set(),
    });

    render(
      <HouseRegistrationPhotoSlotsCard
        taskKind="door_back_door"
        existingRecord={existing}
        stagedFiles={{}}
        onSelectSlotFile={vi.fn()}
        onRemoveSlotFile={vi.fn()}
        onPreviewImage={vi.fn()}
        isForeman={true}
        gateResult={gate}
        isMobileLayout={false}
      />,
    );

    expect(screen.getByTestId('house-reg-slot-back_door')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText(/หากงานถูกตีกลับ 95%/)).toBeInTheDocument();
  });
});
