import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PROJECT_PROMOTIONS,
  buildProjectAvailabilityCards,
  calculateProjectPromotionsBooking,
  getActivePromotionsForBooking,
  getProjectPromotionStatus,
  isPlotVacantForPromoLobby,
  isPromotionAutoEligibleAtBooking,
} from '../projectPromotions';
import type { ProjectPromotion } from '@/types/promotions';

describe('projectPromotions domain logic (3-column, 2-level, lifecycle & snapshot)', () => {
  it('identifies vacant vs unavailable plots and builds Project Cards Lobby accurately', () => {
    const plots = [
      { id: 'al4-1', project_name: 'ไอลิน 4', sale_status: 'ready_for_sale', has_customer: false },
      { id: 'al4-2', project_name: 'ไอลิน 4', sale_status: 'available', has_customer: false },
      { id: 'al4-3', project_name: 'ไอลิน 4', sale_status: 'booked', has_customer: true },
      { id: 'al6-1', project_name: 'ไอลิน6', sale_status: 'normal', has_customer: false },
      { id: 'al6-infra', project_name: 'ไอลิน6', sale_status: 'normal', has_customer: false, house_types: { is_infrastructure: true } },
      { id: 'al6-rent', project_name: 'ไอลิน6', sale_status: 'normal', has_customer: false, current_tenant_name: 'ผู้เช่า A' },
      { id: 'sold-1', project_name: 'โครงการขายหมด', sale_status: 'transferred', has_customer: true },
      { id: 'sold-2', project_name: 'โครงการขายหมด', sale_status: 'normal', has_customer: false, highlight_note: 'จอง: คุณเอ' },
      { id: 'ext-1', project_name: 'โครงการนอกระบบ', sale_status: 'available', has_customer: false },
    ];

    const projects = [
      { name: 'ไอลิน 4', is_external: false },
      { name: 'ไอลิน6', is_external: false },
      { name: 'โครงการขายหมด', is_external: false },
      { name: 'โครงการนอกระบบ', is_external: true },
    ];

    expect(isPlotVacantForPromoLobby(plots[0])).toBe(true);
    expect(isPlotVacantForPromoLobby(plots[2])).toBe(false);
    expect(isPlotVacantForPromoLobby(plots[4])).toBe(false);
    expect(isPlotVacantForPromoLobby(plots[5])).toBe(false);
    expect(isPlotVacantForPromoLobby(plots[7])).toBe(false);

    const cards = buildProjectAvailabilityCards(plots, projects);

    // Excludes external projects
    expect(cards.find((c) => c.projectName === 'โครงการนอกระบบ')).toBeUndefined();

    const al4 = cards.find((c) => c.projectName === 'ไอลิน 4');
    const al6 = cards.find((c) => c.projectName === 'ไอลิน6');
    const soldOut = cards.find((c) => c.projectName === 'โครงการขายหมด');

    expect(al4).toMatchObject({ totalPlots: 3, availablePlots: 2, hasAvailable: true });
    expect(al6).toMatchObject({ totalPlots: 2, availablePlots: 1, hasAvailable: true });
    expect(soldOut).toMatchObject({ totalPlots: 2, availablePlots: 0, hasAvailable: false });
  });

  it('filters active 3-column promotions for Booking (hides expired, upcoming, inactive) and separates 1F 8.3Q vs 2F 13.1Q', () => {
    const expiredMonthly: ProjectPromotion = {
      id: 'exp-1',
      project_name: 'ไอลิน6',
      tier: 'special',
      name: 'โปรเดือนเก่าที่หมดอายุแล้ว',
      start_date: '2026-01-01',
      end_date: '2026-01-31',
      is_active: true,
      floor_scope: 'all',
      reward_mode: 'discount_only',
      discount_amount: 99000,
      discount_timing: 'booking',
      sort_order: 90,
      items: [],
    };
    const upcomingMonthly: ProjectPromotion = {
      id: 'up-1',
      project_name: 'ไอลิน6',
      tier: 'special',
      name: 'โปรเดือนหน้า (ยังไม่เริ่ม)',
      start_date: '2027-01-01',
      end_date: '2027-01-31',
      is_active: true,
      floor_scope: 'all',
      reward_mode: 'discount_only',
      discount_amount: 88000,
      discount_timing: 'booking',
      sort_order: 91,
      items: [],
    };

    const refDate = '2026-12-07';
    expect(getProjectPromotionStatus(expiredMonthly, refDate)).toBe('expired');
    expect(getProjectPromotionStatus(upcomingMonthly, refDate)).toBe('upcoming');

    const allList = [...DEFAULT_PROJECT_PROMOTIONS, expiredMonthly, upcomingMonthly];

    const grouped1F = getActivePromotionsForBooking(allList, 'ไอลิน 6 สันพระเนตร', 1, refDate);
    expect(grouped1F.main.length).toBeGreaterThan(0);
    expect(grouped1F.secondary.every((p) => p.floor_scope === 'all' || p.floor_scope === '1')).toBe(true);
    expect(grouped1F.secondary[0].discount_amount).toBe(100000);
    expect(grouped1F.special.some((p) => p.id === 'exp-1')).toBe(false);
    expect(grouped1F.special.some((p) => p.id === 'up-1')).toBe(false);
    expect(
      grouped1F.special.some((p) => p.items.some((it) => it.item_name.includes('8.3 คิว')))
    ).toBe(true);
    expect(
      grouped1F.special.some((p) => p.items.some((it) => it.item_name.includes('13.1 คิว')))
    ).toBe(false);

    const grouped2F = getActivePromotionsForBooking(allList, 'ไอลิน6', 2, refDate);
    expect(grouped2F.secondary[0].discount_amount).toBe(150000);
    expect(
      grouped2F.special.some((p) => p.items.some((it) => it.item_name.includes('13.1 คิว')))
    ).toBe(true);
    expect(
      grouped2F.special.some((p) => p.items.some((it) => it.item_name.includes('8.3 คิว')))
    ).toBe(false);
  });

  it('auto-qualifies 72-hour booking discount only when visit timestamp is within 72h', () => {
    const promo72h = DEFAULT_PROJECT_PROMOTIONS.find((p) => p.id === 'builtin-al6-sp-72h')!;
    const now = new Date('2026-12-07T12:00:00Z');

    expect(isPromotionAutoEligibleAtBooking(promo72h, null, now)).toBe(false);
    expect(isPromotionAutoEligibleAtBooking(promo72h, '2026-12-06T12:00:00Z', now)).toBe(true); // 24h ago
    expect(isPromotionAutoEligibleAtBooking(promo72h, '2026-12-01T12:00:00Z', now)).toBe(false); // 6 days ago
  });

  it('calculates immediate booking-day discounts, transfer bonuses, and frozen plot_promotions snapshots with room_name', () => {
    const refDate = '2026-12-07';
    const grouped2F = getActivePromotionsForBooking(DEFAULT_PROJECT_PROMOTIONS, 'ไอลิน6', 2, refDate);
    const activePromos = [...grouped2F.main, ...grouped2F.secondary, ...grouped2F.special];

    const sec2F = grouped2F.secondary[0];
    const promo72h = grouped2F.special.find((p) => p.id === 'builtin-al6-sp-72h')!;
    const promo7d2F = grouped2F.special.find((p) => p.id === 'builtin-al6-sp-7d-2f')!;
    const promo30d2F = grouped2F.special.find((p) => p.id === 'builtin-al6-sp-30d-2f')!;

    const result = calculateProjectPromotionsBooking({
      promotions: activePromos,
      promoChoices: {
        [sec2F.id]: 'discount', // -150,000 immediate booking discount
        [promo72h.id]: 'discount', // -50,000 immediate booking discount
        [promo7d2F.id]: 'items', // TV 55" (ห้องโถง) + ตู้เย็น 13.1 คิว (ห้องครัว)
        [promo30d2F.id]: 'discount', // 40,000 transfer-day bonus (NOT booking-day)
      },
      selectedMainFreebies: [
        {
          category: 'ห้องนอนมาสเตอร์',
          item_name: 'แอร์ ขนาด 12,000 BTU',
          quantity: 1,
          promotion_set_name: 'ของแถมมาตรฐาน ไอลิน 6 สันพระเนตร',
        },
      ],
      legacyFullCashMode: false,
      legacyFullCashAmount: 0,
      extraManualDiscount: 10000,
      floorCount: 2,
    });

    // Booking-day total = 150,000 (secondary) + 50,000 (72h) + 10,000 (manual) = 210,000
    expect(result.totalBookingDayDiscount).toBe(210000);
    // Transfer-day bonus = 40,000 (30-day transfer)
    expect(result.totalTransferConditionDiscount).toBe(40000);

    // Frozen snapshot rows preserve room_name in category
    const fridgeRow = result.promoRows.find((r) => r.item_name.includes('13.1 คิว'));
    expect(fridgeRow).toBeDefined();
    expect(fridgeRow?.category).toBe('ห้องครัว');
    expect(fridgeRow?.claim_mode).toBe('item');

    const discount72hRow = result.promoRows.find((r) => r.item_name === 'โปรจองด่วน 72 ชม.');
    expect(discount72hRow).toBeDefined();
    expect(discount72hRow?.category).toBe('ส่วนลดโปรโมชั่น');
    expect(discount72hRow?.cash_value).toBe(50000);
    expect(discount72hRow?.claim_mode).toBe('discount');
  });
});
