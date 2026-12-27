import React from 'react';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import CentralLeadBookingModal from '../CentralLeadBookingModal';
import {
  DEFAULT_PROJECT_PROMOTIONS,
  calculateProjectPromotionsBooking,
  getActivePromotionsForBooking,
} from '@/lib/promotions/projectPromotions';

const mockPlotData = {
  id: 'AL6-05',
  plot_number: 'AL6-05',
  plot_name: 'แปลง AL6-05',
  project_name: 'ไอลิน6',
  house_type_id: 'ht-2f',
  house_types: { type_name: 'บ้านเดี่ยว 2 ชั้น', floor_count: 2 },
  land_size: 60,
  selling_price: 3000000,
  sale_status: 'ready_for_sale',
};

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn((table: string) => {
      if (table === 'plots') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              or: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: mockPlotData, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'vw_plot_progress') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: { overall_progress: 100 }, error: null }),
            }),
          }),
        };
      }
      if (table === 'task_templates' || table === 'plot_task_schedules' || table === 'plot_task_assignments') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        };
      }
      if (table === 'plot_promotions') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        };
      }
      return {};
    }),
  },
}));

vi.mock('@/lib/sales/plotAvailabilityClient', () => ({
  loadAvailablePlots: vi.fn().mockResolvedValue([
    { id: 'AL6-05', project_name: 'ไอลิน6', plot_name: 'แปลง AL6-05', has_customer: false, sale_status: 'available' },
  ]),
}));

vi.mock('../LeadPicker', () => ({ default: () => null }));

describe('CentralLeadBookingModal - 3-Column Promotions, Fridge Sizes (8.3Q/13.1Q), and 72h Immediate Discount', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('loads active 3-column promotions for Ailin 6 (2F 13.1Q fridge), deducts 72h 50k & secondary 150k immediately, and updates to 8.3Q & 100k when switching to 1F', async () => {
    render(
      <CentralLeadBookingModal
        isOpen={true}
        onClose={vi.fn()}
        customer={{ id: 'lead-1', name: 'คุณลูกค้า ทดสอบ', status: 'Visit' }}
        initialInterest={{ projectName: 'ไอลิน6', plotId: 'AL6-05' }}
        projects={['ไอลิน6', 'ไอลิน 4']}
        salesOwners={[{ userId: 'u1', displayName: 'Sales Bell' }]}
        currentUser={{ userId: 'u1', displayName: 'Sales Bell' }}
      />
    );

    // Wait for plot price & 2-storey detection (13.1 คิว)
    await waitFor(() => {
      expect(screen.getByPlaceholderText('เช่น 2,793,000')).toHaveValue('3,000,000');
      expect(screen.getByText(/ตู้เย็น ขนาด 13\.1 คิว/)).toBeInTheDocument();
    });

    // Toggle 72-hour booking discount -> 3,000,000 - 50,000 = 2,950,000 immediately
    const checkbox72h = screen.getByRole('checkbox', { name: /โปรจองด่วน 72 ชม\./i });
    fireEvent.click(checkbox72h);

    await waitFor(() => {
      expect(screen.getByText('฿2,950,000')).toBeInTheDocument();
    });

    // Click secondary promotion "ไม่เอาแลกส่วนลด ฿150,000" for 2-storey -> extra -150,000 => 2,800,000
    fireEvent.click(screen.getByRole('button', { name: /ไม่เอาแลกส่วนลด ฿150,000/i }));

    await waitFor(() => {
      expect(screen.getByText('฿2,800,000')).toBeInTheDocument();
    });

    // Switch to 1-storey -> fridge becomes 8.3 คิว and secondary discount button shows ฿100,000
    fireEvent.click(screen.getByRole('button', { name: /1 ชั้น \(8\.3 คิว\)/i }));

    await waitFor(() => {
      expect(screen.getByText(/ตู้เย็น ขนาด 8\.3 คิว/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /ไม่เอาแลกส่วนลด ฿100,000/i })).toBeInTheDocument();
    });

    // Clicking secondary discount on 1-storey deducts 100,000 => 2,900,000
    fireEvent.click(screen.getByRole('button', { name: /ไม่เอาแลกส่วนลด ฿100,000/i }));

    await waitFor(() => {
      expect(screen.getByText('฿2,900,000')).toBeInTheDocument();
    });
  });

  it('loads Yoryu promotions (common fee, 60d transfer 100k discount, 7d post-approval TV + fridge items-only) and matches aliases', async () => {
    const byName = getActivePromotionsForBooking(DEFAULT_PROJECT_PROMOTIONS, 'โยริว', 1, '2026-12-27');
    const byAlias = getActivePromotionsForBooking(DEFAULT_PROJECT_PROMOTIONS, 'หมู่บ้านจัดสรรโยริว', 1, '2026-12-27');
    expect(byAlias.main.length).toBe(byName.main.length);

    expect(byName.main).toHaveLength(1);
    expect(byName.main[0].items.map((i) => i.item_name)).toContain(
      'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2570'
    );
    expect(byName.secondary).toHaveLength(0);
    expect(byName.special).toHaveLength(2);

    const promo60d = byName.special.find((p) => p.code === 'yr-sp-60d')!;
    expect(promo60d.reward_mode).toBe('discount_only');
    expect(promo60d.discount_amount).toBe(100000);
    expect(promo60d.discount_timing).toBe('transfer');
    expect(promo60d.condition_config).toMatchObject({
      action: 'transfer',
      rule: 'within_after_booking',
      duration_value: 60,
      duration_unit: 'days',
    });

    const promo7d = byName.special.find((p) => p.code === 'yr-sp-7d')!;
    expect(promo7d.reward_mode).toBe('items_only');
    expect(promo7d.discount_amount).toBe(0);
    expect(promo7d.items.map((i) => i.item_name)).toEqual(['TV', 'ตู้เย็น']);

    render(
      <CentralLeadBookingModal
        isOpen={true}
        onClose={vi.fn()}
        customer={{ id: 'lead-yr', name: 'คุณลูกค้า โยริว', status: 'Visit' }}
        initialInterest={{ projectName: 'โยริว', plotId: 'YR-33' }}
        projects={['โยริว', 'ไอลิน 3']}
        salesOwners={[{ userId: 'u1', displayName: 'Sales Bell' }]}
        currentUser={{ userId: 'u1', displayName: 'Sales Bell' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/โปรโอนไว 60 วัน/)).toBeInTheDocument();
      expect(screen.getByText(/โปรพิเศษ โอนภายใน 7 วันหลังอนุมัติ/)).toBeInTheDocument();
      expect(screen.getByText(/TV \[ห้องโถง \/ Living Room\] ×1/)).toBeInTheDocument();
      expect(screen.getByText(/ตู้เย็น \[ห้องครัว\] ×1/)).toBeInTheDocument();
    });
    // 7-day TV + fridge is items_only -> should NOT show a "ตีเป็นเงิน" cash exchange button
    expect(screen.queryByRole('button', { name: /ตีเป็นเงิน/i })).not.toBeInTheDocument();
  });

  it('loads Ailin 3 (Sansai 2) promotions: empty-house main package + non-discountable show-house secondary defaulting to opt-in (none)', async () => {
    const grouped = getActivePromotionsForBooking(DEFAULT_PROJECT_PROMOTIONS, 'ไอลิน 3', 2, '2026-12-27');
    expect(grouped.main).toHaveLength(1);
    expect(grouped.main[0].items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ item_name: 'แอร์ ขนาด 12,000 BTU', quantity: 2 }),
        expect.objectContaining({ item_name: 'ปั๊มน้ำ + แทงก์น้ำ', quantity: 1 }),
        expect.objectContaining({ item_name: 'จัดสวน', quantity: 1 }),
        expect.objectContaining({ item_name: 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2570', quantity: 1 }),
      ])
    );

    expect(grouped.secondary).toHaveLength(1);
    const showHouse = grouped.secondary[0];
    expect(showHouse.reward_mode).toBe('items_only');
    expect(showHouse.discount_amount).toBe(0);
    expect(showHouse.items).toHaveLength(8);
    expect(showHouse.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ item_name: 'แอร์', quantity: 5 }),
        expect.objectContaining({ item_name: 'ทีวี 65 นิ้ว', quantity: 1 }),
        expect.objectContaining({ item_name: 'ทีวี 75 นิ้ว', quantity: 1 }),
        expect.objectContaining({ item_name: 'บิ้วอินทั้งหลัง', quantity: 1 }),
        expect.objectContaining({ item_name: 'เฟอร์นิเจอร์ทุกห้อง', quantity: 1 }),
        expect.objectContaining({ item_name: 'ผ้าม่านทั้งหลัง', quantity: 1 }),
      ])
    );

    // Calculation engine: when show-house is opted-in ('items'), produces 8 secondary item rows and 0 discount
    const calcOptIn = calculateProjectPromotionsBooking({
      promotions: [...grouped.main, ...grouped.secondary],
      promoChoices: { [showHouse.id]: 'items' },
      selectedMainFreebies: [],
      floorCount: 2,
    });
    expect(calcOptIn.totalBookingDayDiscount).toBe(0);
    expect(calcOptIn.promoRows).toHaveLength(8);

    render(
      <CentralLeadBookingModal
        isOpen={true}
        onClose={vi.fn()}
        customer={{ id: 'lead-al3', name: 'คุณลูกค้า ไอลิน3', status: 'Visit' }}
        initialInterest={{ projectName: 'ไอลิน 3', plotId: 'AL3-64' }}
        projects={['ไอลิน 3', 'โยริว']}
        salesOwners={[{ userId: 'u1', displayName: 'Sales Bell' }]}
        currentUser={{ userId: 'u1', displayName: 'Sales Bell' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/ชุดบ้านตัวอย่าง \/ Pool Villa/)).toBeInTheDocument();
      expect(screen.getByText(/ยังไม่เปิดแลกส่วนลด/)).toBeInTheDocument();
    });

    // No cash-discount button for items_only secondary package
    expect(screen.queryByRole('button', { name: /ไม่เอาแลกส่วนลด/i })).not.toBeInTheDocument();
    // Defaults to "ไม่รับ" (active slate-700 styling) so regular empty-house bookings do not accidentally attach show-house items
    const noneBtn = screen.getByRole('button', { name: 'ไม่รับ' });
    expect(noneBtn.className).toContain('bg-slate-700');

    // Sales can opt-in by clicking "🛋️ รับของแถม" for show-house plots
    const itemsBtn = screen.getByRole('button', { name: /🛋️ รับของแถม/i });
    fireEvent.click(itemsBtn);
    await waitFor(() => {
      expect(itemsBtn.className).toContain('bg-amber-500');
    });
  });
});
