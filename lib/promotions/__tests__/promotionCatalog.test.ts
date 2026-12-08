import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PROMOTION_SETS,
  calculateBookingPromotions,
  detectFloorCountFromPlot,
  doesPromotionSetMatchProject,
  getApplicablePromotionSets,
  getItemsForFloor,
  getPromotionSetScheduleStatus,
  isWithin72HoursOfVisit,
} from '../promotionCatalog';
import type { PromotionSet } from '@/types/promotions';

describe('Promotion Catalog & Rules Engine', () => {
  it('configures updated refrigerator sizes (1F 8.3 คิว, 2F 13.1 คิว) across both Ailin 4 and Ailin 6 default sets', () => {
    const ailin4 = DEFAULT_PROMOTION_SETS.find((s) => s.id === 'builtin-ailin4-base')!;
    const ailin6 = DEFAULT_PROMOTION_SETS.find((s) => s.id === 'builtin-ailin6-base')!;

    for (const set of [ailin4, ailin6]) {
      const special1F = getItemsForFloor(
        set.items.filter((i) => i.section === 'special'),
        1
      );
      const special2F = getItemsForFloor(
        set.items.filter((i) => i.section === 'special'),
        2
      );

      expect(special1F.some((i) => i.item_name.includes('8.3 คิว'))).toBe(true);
      expect(special1F.some((i) => i.item_name.includes('6.6'))).toBe(false);

      expect(special2F.some((i) => i.item_name.includes('13.1 คิว'))).toBe(true);
      expect(special2F.some((i) => i.item_name.includes('14.1'))).toBe(false);
    }
  });

  it('deducts 50,000 THB immediately on booking day when 72-hour booking discount is active', () => {
    const ailin6 = DEFAULT_PROMOTION_SETS.find((s) => s.id === 'builtin-ailin6-base')!;
    const result = calculateBookingPromotions({
      primarySet: ailin6,
      floorCount: 1,
      furnitureMode: 'with_furniture',
      apply72hDiscount: true,
      selectedStandardItems: ailin6.items
        .filter((i) => i.section === 'standard')
        .map((i) => ({ category: i.category, item_name: i.item_name, quantity: i.quantity })),
      specialChoices: {
        'al6-sp-1f-1': 'item',
        'al6-sp-1f-2': 'item',
        'al6-sp-1f-3': 'cash', // Transfer-day condition discount (50,000)
      },
      extraManualDiscount: 0,
    });

    expect(result.booking72hDiscount).toBe(50000);
    expect(result.furnitureDiscount).toBe(0);
    expect(result.totalBookingDayDiscount).toBe(50000);
    expect(result.totalTransferConditionDiscount).toBe(50000);
    expect(result.promoRows.some((r) => r.item_name.includes('72 ชั่วโมง') && r.claim_mode === 'discount')).toBe(true);
    expect(result.promoRows.some((r) => r.item_name.includes('8.3 คิว'))).toBe(true);
  });

  it('applies Option 2 no-furniture discount (100k for 1F, 150k for 2F) + 72h 50k discount immediately while keeping standard freebies', () => {
    const ailin4 = DEFAULT_PROMOTION_SETS.find((s) => s.id === 'builtin-ailin4-base')!;

    const res1F = calculateBookingPromotions({
      primarySet: ailin4,
      floorCount: 1,
      furnitureMode: 'no_furniture_discount',
      apply72hDiscount: true,
      selectedStandardItems: [{ category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: 'เคลือบทรายล้าง', quantity: 1 }],
      specialChoices: { 'al4-sp-1f-2': 'item' },
    });
    expect(res1F.furnitureDiscount).toBe(100000);
    expect(res1F.booking72hDiscount).toBe(50000);
    expect(res1F.totalBookingDayDiscount).toBe(150000);
    expect(res1F.promoRows.some((r) => r.item_name === 'เคลือบทรายล้าง')).toBe(true);

    const res2F = calculateBookingPromotions({
      primarySet: ailin4,
      floorCount: 2,
      furnitureMode: 'no_furniture_discount',
      apply72hDiscount: true,
      selectedStandardItems: [{ category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: 'เคลือบทรายล้าง', quantity: 1 }],
      specialChoices: { 'al4-sp-2f-2': 'item' },
    });
    expect(res2F.furnitureDiscount).toBe(150000);
    expect(res2F.totalBookingDayDiscount).toBe(200000);
    expect(res2F.promoRows.some((r) => r.item_name.includes('13.1 คิว'))).toBe(true);
  });

  it('supports combining a Base Set with a Monthly Add-on Set and booking-day special discounts', () => {
    const ailin6 = DEFAULT_PROMOTION_SETS.find((s) => s.id === 'builtin-ailin6-base')!;
    const monthlySet: PromotionSet = {
      id: 'monthly-dec-2026',
      name: 'ของแถมประจำเดือน ธ.ค. 69',
      set_type: 'monthly',
      project_names: ['ไอลิน6'],
      start_date: '2026-12-01',
      end_date: '2026-12-31',
      is_active: true,
      is_default: false,
      booking_72h_discount: 0,
      booking_72h_label: '',
      furniture_option_enabled: false,
      furniture_1f_label: '',
      furniture_2f_label: '',
      furniture_1f_discount: 0,
      furniture_2f_discount: 0,
      items: [
        {
          id: 'm-1',
          section: 'special',
          floor_scope: 'all',
          category: 'ส่วนลดโปรโมชั่น',
          item_name: 'ส่วนลดพิเศษประจำเดือน ธ.ค.',
          quantity: 1,
          condition_label: 'จองภายในเดือน ธ.ค. 69',
          reward_type: 'discount',
          cash_value: 20000,
          discount_timing: 'booking',
          sort_order: 1,
        },
      ],
    };

    const result = calculateBookingPromotions({
      primarySet: ailin6,
      addonSets: [monthlySet],
      floorCount: 2,
      furnitureMode: 'with_furniture',
      apply72hDiscount: true,
      selectedStandardItems: [],
      specialChoices: { 'm-1': 'cash' },
    });

    expect(result.booking72hDiscount).toBe(50000);
    expect(result.immediateSpecialDiscount).toBe(20000);
    expect(result.totalBookingDayDiscount).toBe(70000);
    expect(result.summaryLines.some((l) => l.includes('ของแถมประจำเดือน ธ.ค. 69'))).toBe(true);
  });

  it('matches projects (including Thai aliases) and evaluates date validity windows accurately', () => {
    const ailin4 = DEFAULT_PROMOTION_SETS.find((s) => s.id === 'builtin-ailin4-base')!;
    const ailin6 = DEFAULT_PROMOTION_SETS.find((s) => s.id === 'builtin-ailin6-base')!;

    expect(doesPromotionSetMatchProject(ailin4, 'ไอลิน 4')).toBe(true);
    expect(doesPromotionSetMatchProject(ailin4, 'ไอลิน สันทราย 4')).toBe(true);
    expect(doesPromotionSetMatchProject(ailin4, 'ไอลิน6')).toBe(false);

    expect(doesPromotionSetMatchProject(ailin6, 'ไอลิน6')).toBe(true);
    expect(doesPromotionSetMatchProject(ailin6, 'ไอลิน 6 สันพระเนตร')).toBe(true);

    // Date schedule checks
    expect(getPromotionSetScheduleStatus(ailin6, '2026-11-21')).toBe('upcoming');
    expect(getPromotionSetScheduleStatus(ailin6, '2026-11-22')).toBe('active');
    expect(
      getPromotionSetScheduleStatus({ is_active: true, start_date: '2026-11-01', end_date: '2026-11-30' }, '2026-12-01')
    ).toBe('expired');
    expect(
      getPromotionSetScheduleStatus({ is_active: false, start_date: '2026-11-01', end_date: '2026-12-31' }, '2026-12-05')
    ).toBe('inactive');

    // Applicable sets order: project-specific base set comes before universal fallback
    const matched = getApplicablePromotionSets(DEFAULT_PROMOTION_SETS, 'ไอลิน6', '2026-12-05');
    expect(matched[0].id).toBe('builtin-ailin6-base');
    expect(matched.some((s) => s.id === 'builtin-universal-base')).toBe(true);
    expect(matched.some((s) => s.id === 'builtin-ailin4-base')).toBe(false);
  });

  it('detects floor_count from database house_types and checks 72-hour visit eligibility', () => {
    expect(detectFloorCountFromPlot({ house_types: { type_name: 'Any', floor_count: 2 } })).toEqual({
      floorCount: 2,
      source: 'database',
    });
    expect(detectFloorCountFromPlot({ house_types: { type_name: 'บ้านเดี่ยวชั้นเดียว', floor_count: null } })).toEqual({
      floorCount: 1,
      source: 'inferred',
    });

    const bookingNow = new Date('2026-12-05T12:00:00Z');
    expect(isWithin72HoursOfVisit('2026-12-04T12:00:00Z', bookingNow).eligible).toBe(true);
    expect(isWithin72HoursOfVisit('2026-12-01T10:00:00Z', bookingNow).eligible).toBe(false);
  });
});
