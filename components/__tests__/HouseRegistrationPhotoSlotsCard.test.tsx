import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import HouseRegistrationPhotoSlotsCard from '@/components/HouseRegistrationPhotoSlotsCard';
import { checkForemanHouseReg100Gate } from '@/lib/houseRegistration/houseRegistrationReadiness';

afterEach(() => {
  cleanup();
});

describe('HouseRegistrationPhotoSlotsCard', () => {
  it('renders compact bar by default and opens 4-direction modal on click', () => {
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

    // Compact bar shows warning immediately, modal is closed by default
    expect(screen.getByRole('alert')).toHaveTextContent('กรุณาอัปโหลดรูปบ้านครบทั้ง 4 ทิศ');
    expect(screen.queryByTestId('house-reg-photo-modal')).not.toBeInTheDocument();

    // Clicking open button shows all 4 direction slots inside centered modal
    fireEvent.click(screen.getByTestId('house-reg-open-modal-btn'));
    expect(screen.getByTestId('house-reg-photo-modal')).toBeInTheDocument();
    expect(screen.getByTestId('house-reg-slot-front')).toBeInTheDocument();
    expect(screen.getByTestId('house-reg-slot-back')).toBeInTheDocument();
    expect(screen.getByTestId('house-reg-slot-left')).toBeInTheDocument();
    expect(screen.getByTestId('house-reg-slot-right')).toBeInTheDocument();

    // Closing modal hides it again
    fireEvent.click(screen.getByRole('button', { name: 'เรียบร้อย' }));
    expect(screen.queryByTestId('house-reg-photo-modal')).not.toBeInTheDocument();
  });

  it('renders back_door slot inside modal and shows completed-once notice', () => {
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
        isMobileLayout={true}
      />,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('1/1 รูป')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('house-reg-open-modal-btn'));
    expect(screen.getByTestId('house-reg-slot-back_door')).toBeInTheDocument();
    expect(screen.getByText(/หากงานถูกตีกลับ 95%/)).toBeInTheDocument();
  });
});
