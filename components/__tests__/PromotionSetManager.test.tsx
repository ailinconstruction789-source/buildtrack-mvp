import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import PromotionSetManager from '../PromotionSetManager';
import { DEFAULT_PROJECT_PROMOTIONS } from '@/lib/promotions/projectPromotions';
import type { ProjectPromotion } from '@/types/promotions';

const serviceMocks = vi.hoisted(() => ({
  saveProjectPromotion: vi.fn(),
  deleteProjectPromotion: vi.fn(),
  toggleProjectPromotionActive: vi.fn(),
  rolloverProjectPromotionVersion: vi.fn(),
  copyPromotionsToProject: vi.fn(),
}));

vi.mock('@/lib/promotions/projectPromotionsService', () => ({
  saveProjectPromotion: serviceMocks.saveProjectPromotion,
  deleteProjectPromotion: serviceMocks.deleteProjectPromotion,
  toggleProjectPromotionActive: serviceMocks.toggleProjectPromotionActive,
  rolloverProjectPromotionVersion: serviceMocks.rolloverProjectPromotionVersion,
  copyPromotionsToProject: serviceMocks.copyPromotionsToProject,
}));

const mockPlots = [
  { id: 'al4-1', project_name: 'ไอลิน 4', sale_status: 'ready_for_sale', has_customer: false },
  { id: 'al6-1', project_name: 'ไอลิน6', sale_status: 'available', has_customer: false },
  { id: 'al6-2', project_name: 'ไอลิน6', sale_status: 'ready_for_sale', has_customer: false },
  { id: 'sold-1', project_name: 'โครงการขายหมด', sale_status: 'transferred', has_customer: true },
];

const mockProjects = [
  { name: 'ไอลิน 4', is_external: false },
  { name: 'ไอลิน6', is_external: false },
  { name: 'โครงการขายหมด', is_external: false },
];

describe('PromotionSetManager (2-Screen Project Lobby -> 3-Column Board)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    serviceMocks.saveProjectPromotion.mockImplementation(async (promo) => ({
      promotion: { ...promo, id: promo.id || 'saved-promo-1' },
      source: 'supabase',
    }));
    serviceMocks.rolloverProjectPromotionVersion.mockImplementation(async (_oldPromo, nextPromo) => ({
      promotion: { ...nextPromo, id: 'rolled-promo-2' },
      source: 'supabase',
    }));
  });

  it('shows only projects with vacant plots in the lobby by default, opens 3-column board, and creates a 2-level promotion with condition builder & room-tagged freebies', async () => {
    const onPromotionsChanged = vi.fn();
    const onNotify = vi.fn();

    const expiredPromo: ProjectPromotion = {
      id: 'exp-al6-1',
      project_name: 'ไอลิน6',
      tier: 'special',
      name: 'โปรเก่าเดือน ต.ค. 68',
      start_date: '2025-10-01',
      end_date: '2025-10-31',
      is_active: true,
      floor_scope: 'all',
      reward_mode: 'discount_only',
      discount_amount: 30000,
      discount_timing: 'booking',
      sort_order: 99,
      items: [],
    };

    render(
      <PromotionSetManager
        promotions={[...DEFAULT_PROJECT_PROMOTIONS, expiredPromo]}
        plots={mockPlots}
        projects={mockProjects}
        onPromotionsChanged={onPromotionsChanged}
        onNotify={onNotify}
      />
    );

    // Screen A: Only vacant-plot projects appear by default
    expect(screen.getByText('ไอลิน 4')).toBeInTheDocument();
    expect(screen.getByText('ไอลิน6')).toBeInTheDocument();
    expect(screen.getByText('ว่าง 2 แปลง')).toBeInTheDocument();
    expect(screen.queryByText('โครงการขายหมด')).not.toBeInTheDocument();

    // Toggling "แสดงโครงการที่ขายหมดแล้ว" reveals sold-out project
    fireEvent.click(screen.getByLabelText(/แสดงโครงการที่ขายหมดแล้ว/i));
    expect(screen.getByText('โครงการขายหมด')).toBeInTheDocument();

    // Click "ไอลิน6" project card -> opens Screen B (3-Column Board)
    fireEvent.click(screen.getByRole('button', { name: /ไอลิน6/i }));

    // Verify 3 Columns exist
    expect(screen.getByText(/1\. โปรโมชั่นหลัก/)).toBeInTheDocument();
    expect(screen.getByText(/2\. โปรโมชั่นรอง/)).toBeInTheDocument();
    expect(screen.getByText(/3\. โปรพิเศษ \/ โปรประจำเดือน/)).toBeInTheDocument();

    // Verify updated 8.3Q & 13.1Q fridge items appear on board
    expect(screen.getByText('ตู้เย็น ขนาด 8.3 คิว')).toBeInTheDocument();
    expect(screen.getByText('ตู้เย็น ขนาด 13.1 คิว')).toBeInTheDocument();

    // Expired promo is hidden from main 3 columns and shown in Archive Drawer
    expect(screen.queryByText('โปรเก่าเดือน ต.ค. 68')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /ประวัติที่หมดอายุ \(1\)/i }));
    expect(screen.getByText('โปรเก่าเดือน ต.ค. 68')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /นำกลับมาใช้รอบใหม่/i })).toBeInTheDocument();

    // Click "+ เพิ่มโปรพิเศษ" to open 2-level editor
    fireEvent.click(screen.getByRole('button', { name: /เพิ่มโปรพิเศษ/i }));

    // Level 1: Promotion name + quick date preset + structured Condition Builder (calendar deadline)
    const nameInput = screen.getByPlaceholderText(/เช่น ของแถมมาตรฐาน/i);
    fireEvent.change(nameInput, { target: { value: 'โปรประจำเดือน ธ.ค. 69' } });

    fireEvent.click(screen.getByRole('button', { name: /ตลอดเดือนนี้/i }));

    fireEvent.change(screen.getByLabelText('ข้อกำหนดเงื่อนไข'), {
      target: { value: 'before_date' },
    });
    fireEvent.change(screen.getByLabelText('วันที่เส้นตายเงื่อนไข'), {
      target: { value: '2026-12-25' },
    });
    expect(screen.getByText(/โอนกรรมสิทธิ์ภายในวันที่ 25 ธันวาคม 2569/)).toBeInTheDocument();

    // Level 2: Freebie row with ONLY item_name + room_name + quantity
    fireEvent.change(screen.getByLabelText('ชื่อของแถมรายการที่ 1'), {
      target: { value: 'ตู้เย็น ขนาด 13.1 คิว' },
    });
    fireEvent.change(screen.getByLabelText('ห้องของรายการที่ 1'), {
      target: { value: 'ห้องครัว' },
    });
    fireEvent.change(screen.getByLabelText('จำนวนรายการที่ 1'), {
      target: { value: '1' },
    });

    // Save promotion
    fireEvent.click(screen.getByRole('button', { name: /บันทึกโปรโมชั่น/i }));

    await waitFor(() => {
      expect(serviceMocks.saveProjectPromotion).toHaveBeenCalledWith(
        expect.objectContaining({
          project_name: 'ไอลิน6',
          tier: 'special',
          name: 'โปรประจำเดือน ธ.ค. 69',
          condition_label: 'โอนกรรมสิทธิ์ภายในวันที่ 25 ธันวาคม 2569',
          items: [
            expect.objectContaining({
              item_name: 'ตู้เย็น ขนาด 13.1 คิว',
              room_name: 'ห้องครัว',
              quantity: 1,
            }),
          ],
        })
      );
      expect(onPromotionsChanged).toHaveBeenCalledTimes(1);
    });
  }, 15000);
});
