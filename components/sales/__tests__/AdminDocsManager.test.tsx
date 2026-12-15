import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import AdminDocsManager from '@/components/sales/AdminDocsManager';

vi.mock('@/lib/houseRegistration/houseRegistrationReadiness', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/houseRegistration/houseRegistrationReadiness')>();
  return {
    ...actual,
    fetchAllHouseRegistrationReadiness: vi.fn().mockResolvedValue({
      tableMissing: false,
      map: {
        'P-READY': {
          plot_id: 'P-READY',
          project_name: 'ไอลิน 6',
          front_photo_url: 'https://example.com/1.jpg',
          back_photo_url: 'https://example.com/2.jpg',
          left_photo_url: 'https://example.com/3.jpg',
          right_photo_url: 'https://example.com/4.jpg',
          back_door_photo_url: 'https://example.com/5.jpg',
          aluminum_completed_once: true,
          back_door_completed_once: true,
          aluminum_task_template_id: null,
          door_task_template_id: null,
          aluminum_submitted_at: null,
          aluminum_submitted_by: null,
          back_door_submitted_at: null,
          back_door_submitted_by: null,
          ready_at: '2026-12-15T00:00:00Z',
          notified_at: '2026-12-15T00:00:00Z',
          notified_recipients: ['NOOK'],
        },
        'P-PARTIAL': {
          plot_id: 'P-PARTIAL',
          project_name: 'ไอลิน 6',
          front_photo_url: 'https://example.com/1.jpg',
          back_photo_url: 'https://example.com/2.jpg',
          left_photo_url: null,
          right_photo_url: null,
          back_door_photo_url: null,
          aluminum_completed_once: false,
          back_door_completed_once: false,
          aluminum_task_template_id: null,
          door_task_template_id: null,
          aluminum_submitted_at: null,
          aluminum_submitted_by: null,
          back_door_submitted_at: null,
          back_door_submitted_by: null,
          ready_at: null,
          notified_at: null,
          notified_recipients: [],
        },
      },
    }),
    fetchHouseRegistrationRecipients: vi.fn().mockResolvedValue({
      tableMissing: false,
      recipients: [{ id: 'r1', username: 'NOOK', label: 'ผู้รับผิดชอบขอทะเบียนบ้าน', is_active: true }],
    }),
  };
});

afterEach(() => {
  cleanup();
});

describe('AdminDocsManager house registration photo readiness', () => {
  const plots: any[] = [
    { id: 'P-READY', plot_name: '101', project_name: 'ไอลิน 6', registration_status: 'NotStarted' },
    { id: 'P-PARTIAL', plot_name: '102', project_name: 'ไอลิน 6', registration_status: 'NotStarted' },
    { id: 'P-EMPTY', plot_name: '103', project_name: 'ไอลิน 6', registration_status: 'NotStarted' },
  ];

  it('shows ready vs incomplete badges for every plot and filters accurately', async () => {
    render(
      <AdminDocsManager
        plots={plots}
        onUpdate={vi.fn()}
        currentUserRole="Sales"
        currentUserName="NOOK"
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('house-reg-cell-status-P-READY')).toHaveTextContent('ขอทะเบียนบ้านได้ (รูปครบ 5/5)');
    });

    expect(screen.getByTestId('house-reg-cell-status-P-PARTIAL')).toHaveTextContent('รูปยังไม่ครบ · ยังขอไม่ได้ (2/5)');
    expect(screen.getByTestId('house-reg-cell-status-P-PARTIAL')).toHaveTextContent('อลูมิเนียม 2/4 ทิศ');
    expect(screen.getByTestId('house-reg-cell-status-P-PARTIAL')).toHaveTextContent('ประตูหลัง 0/1');

    expect(screen.getByTestId('house-reg-cell-status-P-EMPTY')).toHaveTextContent('รูปยังไม่ครบ · ยังขอไม่ได้ (0/5)');

    // Filter to only ready plots
    fireEvent.click(screen.getByRole('button', { name: /ขอทะเบียนบ้านได้ \(1\)/ }));
    expect(screen.getByText(/แปลง 101/)).toBeInTheDocument();
    expect(screen.queryByText(/แปลง 102/)).not.toBeInTheDocument();
    expect(screen.queryByText(/แปลง 103/)).not.toBeInTheDocument();

    // Filter to incomplete plots
    fireEvent.click(screen.getByRole('button', { name: /รูปยังไม่ครบ \(2\)/ }));
    expect(screen.queryByText(/แปลง 101/)).not.toBeInTheDocument();
    expect(screen.getByText(/แปลง 102/)).toBeInTheDocument();
    expect(screen.getByText(/แปลง 103/)).toBeInTheDocument();
  });
});
