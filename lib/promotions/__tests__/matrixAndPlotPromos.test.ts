import { describe, it, expect } from 'vitest';
import {
  buildDynamicMatrixRoomGroups,
  inferPlotPromoChoicesFromRows,
  summarizePlotPromosForMatrix,
} from '../matrixAndPlotPromos';
import { DEFAULT_PROJECT_PROMOTIONS, getActivePromotionsForBooking } from '../projectPromotions';
import type { ProjectPromotion } from '@/types/promotions';

const simpleNormalize = (cat?: string | null, name?: string | null) => ({
  category: (cat || 'ภายนอกบ้าน & ของแถมพิเศษ').trim(),
  item_name: (name || '').trim(),
});

describe('matrixAndPlotPromos helpers', () => {
  it('merges dynamic items from project 3-column promotions and custom plot freebies into room groups', () => {
    const customPromo: ProjectPromotion = {
      id: 'p-custom-1',
      project_name: 'ไอลิน6',
      tier: 'main',
      name: 'โปรเสริมไอลิน6',
      start_date: null,
      end_date: null,
      is_active: true,
      floor_scope: 'all',
      reward_mode: 'items_only',
      discount_amount: 0,
      discount_timing: 'transfer',
      sort_order: 5,
      items: [
        { id: 'ci-1', item_name: 'ประตูรั้วรีโมทอัตโนมัติ', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      ],
    };

    const { roomGroups, flatItems } = buildDynamicMatrixRoomGroups({
      baseRoomGroups: [
        {
          room: 'ทั้งหลัง',
          icon: '🪟',
          items: [{ category: 'ทั้งหลัง', item_name: 'ผ้าม่านกัน UV ทั้งหลัง', quantity: 1 }],
        },
      ],
      projectPromotions: [...DEFAULT_PROJECT_PROMOTIONS, customPromo],
      selectedProjectName: 'ไอลิน6',
      allProjectPlotPromotions: {
        'AL6-01': [
          { id: 'x1', category: 'ห้องน้ำ', item_name: 'เครื่องทำน้ำอุ่น 4500W', quantity: 2, status: 'pending' },
          { id: 'x2', category: 'ส่วนลดโปรโมชั่น', item_name: 'โปรจองด่วน 72 ชม.', quantity: 1, status: 'installed' },
        ],
      },
      normalizeFn: simpleNormalize,
    });

    // Keeps base items + merges dynamic promo item + merges custom plot item (excluding discount rows)
    expect(flatItems.some((i) => i.item_name === 'ผ้าม่านกัน UV ทั้งหลัง')).toBe(true);
    expect(flatItems.some((i) => i.item_name === 'ประตูรั้วรีโมทอัตโนมัติ')).toBe(true);
    expect(flatItems.some((i) => i.item_name === 'เครื่องทำน้ำอุ่น 4500W' && i.room === 'ห้องน้ำ')).toBe(true);
    expect(flatItems.some((i) => i.item_name === 'โปรจองด่วน 72 ชม.')).toBe(false);
    expect(roomGroups.some((g) => g.room === 'ห้องน้ำ')).toBe(true);
  });

  it('summarizes a plot with Main freebies + Secondary no-furniture discount + 72h discount + Transfer promos without marking it bare-house', () => {
    const plotRows = [
      { id: 'm1', category: 'ห้องนอนมาสเตอร์', item_name: 'แอร์ ขนาด 12,000 BTU', quantity: 1, status: 'installed' },
      { id: 'm2', category: 'ภายนอกบ้าน & ของแถมพิเศษ', item_name: 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง', quantity: 1, status: 'pending' },
      {
        id: 'sec-disc',
        category: 'ส่วนลดโปรโมชั่น',
        item_name: 'ส่วนลดไม่รับ ชุดเฟอร์นิเจอร์ + ผ้าม่าน (บ้านสองชั้น)',
        quantity: 1,
        status: 'installed',
        remarks: 'ลดทันทีวันจอง ฿150,000 บาท',
      },
      {
        id: 'sp-72h',
        category: 'ส่วนลดโปรโมชั่น',
        item_name: 'โปรจองด่วน 72 ชม.',
        quantity: 1,
        status: 'installed',
        remarks: 'จองบ้านภายใน 72 ชั่วโมงหลังเข้าชมโครงการ | ลดทันทีวันจอง ฿50,000 บาท',
      },
      {
        id: 'sp-7d-fridge',
        category: 'ห้องครัว',
        item_name: 'ตู้เย็น ขนาด 13.1 คิว',
        quantity: 1,
        status: 'pending',
        remarks: 'โปร: โปรโอนหลังอนุมัติ 7 วัน | เงื่อนไข: โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
      },
    ];

    const summary = summarizePlotPromosForMatrix(plotRows, { referenceDate: '2026-12-08' });
    expect(summary.isLegacyFullCash).toBe(false);
    expect(summary.totalPhysicalCount).toBe(2);
    expect(summary.installedCount).toBe(1);
    expect(summary.progressPercent).toBe(50);
    expect(summary.bookingDayDiscounts).toHaveLength(2);
    expect(summary.totalDiscountAmount).toBe(200000);
    expect(summary.transferConditioned).toHaveLength(1);
    expect(summary.transferConditioned[0].row.item_name).toBe('ตู้เย็น ขนาด 13.1 คิว');
  });

  it('infers Secondary and Special choices cleanly from existing plot_promotions rows', () => {
    const active2F = getActivePromotionsForBooking(DEFAULT_PROJECT_PROMOTIONS, 'ไอลิน6', 2, '2026-12-08');
    const sec2F = active2F.secondary[0];
    const sp72h = active2F.special.find((p) => p.id === 'builtin-al6-sp-72h')!;
    const sp7d2F = active2F.special.find((p) => p.id === 'builtin-al6-sp-7d-2f')!;

    const choices = inferPlotPromoChoicesFromRows({
      secondaryPromos: active2F.secondary,
      specialPromos: active2F.special,
      existingRows: [
        {
          id: 'd1',
          category: 'ส่วนลดโปรโมชั่น',
          item_name: `ส่วนลดไม่รับ ${sec2F.name}`,
          status: 'installed',
        },
        {
          id: 'd2',
          category: 'ส่วนลดโปรโมชั่น',
          item_name: 'โปรจองด่วน 72 ชม.',
          status: 'installed',
        },
        {
          id: 'i1',
          category: 'ห้องครัว',
          item_name: 'ตู้เย็น ขนาด 13.1 คิว',
          status: 'pending',
        },
      ],
      normalizeFn: simpleNormalize,
    });

    expect(choices[sec2F.id]).toBe('discount');
    expect(choices[sp72h.id]).toBe('discount');
    expect(choices[sp7d2F.id]).toBe('items');
  });
});
