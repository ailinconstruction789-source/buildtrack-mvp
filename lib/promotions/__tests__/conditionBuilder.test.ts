import { describe, it, expect } from 'vitest';
import {
  formatBookingWindowLabel,
  formatCommonFeeItemName,
  formatConditionLabel,
  formatRewardBundleName,
  getDateRangePreset,
  isWithinBookingWindow,
  parseCommonFeeFromName,
  parseConditionLabelToConfig,
  parseRewardBundleFromItem,
} from '../conditionBuilder';

describe('Structured Condition Builder & Presets', () => {
  it('formats duration-based and calendar-date conditions cleanly into Thai labels', () => {
    expect(
      formatConditionLabel({
        action: 'transfer',
        rule: 'within_after_booking',
        duration_value: 30,
        duration_unit: 'days',
      })
    ).toBe('โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง');

    expect(
      formatConditionLabel({
        action: 'transfer',
        rule: 'within_after_loan_approved',
        duration_value: 7,
        duration_unit: 'days',
      })
    ).toBe('โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ');

    expect(
      formatConditionLabel({
        action: 'transfer',
        rule: 'before_date',
        deadline_date: '2026-12-31',
      })
    ).toBe('โอนกรรมสิทธิ์ภายในวันที่ 31 ธันวาคม 2569');

    expect(
      formatConditionLabel({
        action: 'book',
        rule: 'within_after_visit',
        duration_value: 72,
        duration_unit: 'hours',
      })
    ).toBe('จองบ้านภายใน 72 ชั่วโมงหลังเข้าชมโครงการ');

    expect(
      formatConditionLabel({
        action: 'transfer',
        rule: 'payment_method',
        payment_method: 'cash',
      })
    ).toBe('โอนกรรมสิทธิ์ (เฉพาะซื้อเงินสด)');
  });

  it('parses legacy free-text condition labels back into structured configs', () => {
    expect(parseConditionLabelToConfig('โอนภายใน 30 วันหลังจอง')).toMatchObject({
      action: 'transfer',
      rule: 'within_after_booking',
      duration_value: 30,
      duration_unit: 'days',
    });

    expect(parseConditionLabelToConfig('โอนหลังจากอนุมัติภายใน 7 วัน')).toMatchObject({
      action: 'transfer',
      rule: 'within_after_loan_approved',
      duration_value: 7,
      duration_unit: 'days',
    });

    expect(parseConditionLabelToConfig('โอนกรรมสิทธิ์บ้านภายใน 31 ธันวาคม 2569')).toMatchObject({
      action: 'transfer',
      rule: 'before_date',
      deadline_date: '2026-12-31',
    });
  });

  it('evaluates dynamic booking windows (hours, days, same-day, deadline date)', () => {
    const now = new Date('2026-12-07T10:00:00+07:00');

    // 48-hour window
    const cfg48h = { enabled: true, rule: 'within_after_visit' as const, duration_value: 48, duration_unit: 'hours' as const };
    expect(formatBookingWindowLabel(cfg48h)).toBe('จองบ้านหลังมาดูภายใน 48 ชั่วโมง');
    expect(isWithinBookingWindow('2026-12-06T10:00:00+07:00', cfg48h, now).eligible).toBe(true);
    expect(isWithinBookingWindow('2026-12-04T09:00:00+07:00', cfg48h, now).eligible).toBe(false);

    // Same-day visit window
    const cfgSameDay = { enabled: true, rule: 'same_day_visit' as const, duration_value: 24, duration_unit: 'hours' as const };
    expect(isWithinBookingWindow('2026-12-07T08:00:00+07:00', cfgSameDay, now).eligible).toBe(true);
    expect(isWithinBookingWindow('2026-12-06T18:00:00+07:00', cfgSameDay, now).eligible).toBe(false);

    // Deadline date window
    const cfgDate = { enabled: true, rule: 'before_date' as const, duration_value: 72, duration_unit: 'hours' as const, deadline_date: '2026-12-31' };
    expect(isWithinBookingWindow(null, cfgDate, now).eligible).toBe(true);
  });

  it('formats & parses common fee dates and multi-item reward bundles', () => {
    const feeText = formatCommonFeeItemName({ rate_per_sqw: 10, free_until_date: '2028-12-31' });
    expect(feeText).toBe('ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2571');
    expect(parseCommonFeeFromName(feeText)).toEqual({ rate_per_sqw: 10, free_until_date: '2028-12-31' });

    const bundleName = formatRewardBundleName([
      { item_name: 'แอร์ ขนาด 18,000 BTU', category: 'เครื่องใช้ไฟฟ้า', quantity: 1 },
      { item_name: 'แอร์ ขนาด 12,000 BTU', category: 'เครื่องใช้ไฟฟ้า', quantity: 2 },
    ]);
    expect(bundleName).toBe('แอร์ ขนาด 18,000 BTU (1 ตัว) + แอร์ ขนาด 12,000 BTU (2 ตัว)');

    const parsed = parseRewardBundleFromItem({
      id: 'x',
      section: 'special',
      floor_scope: '1',
      category: 'เครื่องใช้ไฟฟ้า',
      item_name: 'Smart TV 55 นิ้ว + ตู้เย็น ขนาด 8.3 คิว',
      quantity: 1,
      reward_type: 'item_or_cash',
      cash_value: 15000,
      discount_timing: 'transfer',
      sort_order: 1,
    });
    expect(parsed).toEqual([
      { item_name: 'Smart TV 55 นิ้ว', category: 'เครื่องใช้ไฟฟ้า', quantity: 1 },
      { item_name: 'ตู้เย็น ขนาด 8.3 คิว', category: 'เครื่องใช้ไฟฟ้า', quantity: 1 },
    ]);
  });

  it('computes quick date range presets accurately', () => {
    const sampleDate = new Date('2026-12-07T10:00:00+07:00');
    expect(getDateRangePreset('this_month', sampleDate)).toEqual({
      start_date: '2026-12-01',
      end_date: '2026-12-31',
    });
    expect(getDateRangePreset('next_month', sampleDate)).toEqual({
      start_date: '2027-01-01',
      end_date: '2027-01-31',
    });
    expect(getDateRangePreset('no_expiry', sampleDate)).toEqual({
      start_date: '2026-12-07',
      end_date: null,
    });
  });
});
