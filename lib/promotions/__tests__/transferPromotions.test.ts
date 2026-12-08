import { describe, it, expect } from 'vitest';
import {
  buildTransferPromoDecisionPatch,
  evaluateTransferPromotionDeadline,
  getDefaultTransferPromoDecision,
  partitionPlotPromotions,
} from '../transferPromotions';

describe('transferPromotions (deadline, countdown & transfer-day verification)', () => {
  it('evaluates fixed calendar deadline (before_date) into on_track, urgent, and expired accurately', () => {
    const row = {
      id: 'tp-dec',
      category: 'ส่วนลดโปรโมชั่น',
      item_name: 'โปรประจำเดือน ธ.ค. 69 (โอนภายในสิ้นปี)',
      status: 'pending',
      remarks: 'โอนกรรมสิทธิ์ภายในวันที่ 31 ธันวาคม 2569 | เงื่อนไขวันโอน ฿50,000 บาท',
    };

    const onTrack = evaluateTransferPromotionDeadline(row, { referenceDate: '2026-12-10' });
    expect(onTrack.deadlineDateStr).toBe('2026-12-31');
    expect(onTrack.daysRemaining).toBe(21);
    expect(onTrack.eligibility).toBe('on_track');
    expect(onTrack.cashValue).toBe(50000);
    expect(onTrack.isCashOrDiscount).toBe(true);
    expect(getDefaultTransferPromoDecision(onTrack)).toBe('approve');

    const urgent = evaluateTransferPromotionDeadline(row, { referenceDate: '2026-12-29' });
    expect(urgent.daysRemaining).toBe(2);
    expect(urgent.eligibility).toBe('urgent');

    const expired = evaluateTransferPromotionDeadline(row, { referenceDate: '2027-01-05' });
    expect(expired.daysRemaining).toBe(-5);
    expect(expired.eligibility).toBe('expired');
    expect(getDefaultTransferPromoDecision(expired)).toBe('forfeit');
  });

  it('computes 30-day post-booking deadline from bookingDate (or row created_at fallback)', () => {
    const row = {
      id: 'tp-30d',
      category: 'ห้องโถง / Living Room',
      item_name: 'แอร์ ขนาด 18,000 BTU',
      status: 'pending',
      remarks: 'โปร: โปรโอนไว 30 วัน | เงื่อนไข: โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง',
      created_at: '2026-12-01T09:00:00Z',
    };

    // 2026-12-01 + 30 days = 2026-12-31
    const res = evaluateTransferPromotionDeadline(row, {
      bookingDate: '2026-12-01',
      referenceDate: '2026-12-20',
    });
    expect(res.ruleType).toBe('within_after_booking');
    expect(res.deadlineDateStr).toBe('2026-12-31');
    expect(res.daysRemaining).toBe(11);
    expect(res.eligibility).toBe('on_track');
  });

  it('shows awaiting_trigger for 7-day post-loan-approval until loanApprovedDate is recorded', () => {
    const row = {
      id: 'tp-7d',
      category: 'ห้องครัว',
      item_name: 'ตู้เย็น ขนาด 13.1 คิว',
      status: 'pending',
      remarks: 'โปร: โปรโอนหลังอนุมัติ 7 วัน | เงื่อนไข: โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
    };

    const waiting = evaluateTransferPromotionDeadline(row, { referenceDate: '2026-12-10' });
    expect(waiting.eligibility).toBe('awaiting_trigger');
    expect(waiting.deadlineDateStr).toBeNull();
    expect(waiting.statusBadgeText).toContain('รอเริ่มนับหลังสินเชื่ออนุมัติ');

    const withApproval = evaluateTransferPromotionDeadline(row, {
      loanApprovedDate: '2026-12-10',
      referenceDate: '2026-12-15',
    });
    expect(withApproval.deadlineDateStr).toBe('2026-12-17');
    expect(withApproval.daysRemaining).toBe(2);
    expect(withApproval.eligibility).toBe('urgent');
  });

  it('partitions regular physical freebies, booking-day 72h discount, and transfer-conditioned promos cleanly', () => {
    const rows = [
      { id: '1', category: 'ห้องนอนมาสเตอร์', item_name: 'แอร์ ขนาด 12,000 BTU', status: 'installed' },
      { id: '2', category: 'ส่วนลดโปรโมชั่น', item_name: 'โปรจองด่วน 72 ชม.', status: 'installed', remarks: 'ลดทันทีตั้งแต่วันจอง ฿50,000 บาท' },
      { id: '3', category: 'ส่วนลดโปรโมชั่น', item_name: 'โปรประจำเดือน ธ.ค. 69', status: 'pending', remarks: 'โอนกรรมสิทธิ์ภายในวันที่ 31 ธันวาคม 2569 | เงื่อนไขวันโอน ฿50,000 บาท' },
      { id: '4', category: 'ห้องครัว', item_name: 'ตู้เย็น ขนาด 8.3 คิว', status: 'pending', remarks: 'โปร: โปรโอนหลังอนุมัติ 7 วัน | เงื่อนไข: โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ' },
    ];

    const parted = partitionPlotPromotions(rows, { referenceDate: '2026-12-10' });
    expect(parted.regularFreebies).toHaveLength(1);
    expect(parted.regularFreebies[0].item_name).toBe('แอร์ ขนาด 12,000 BTU');
    expect(parted.bookingDayDiscounts).toHaveLength(1);
    expect(parted.bookingDayDiscounts[0].item_name).toBe('โปรจองด่วน 72 ชม.');
    expect(parted.transferConditioned).toHaveLength(2);
  });

  it('builds correct plot_promotions update patches for approve, forfeit, and override decisions', () => {
    const cashPromo = evaluateTransferPromotionDeadline(
      {
        id: 'tp-cash',
        category: 'ส่วนลดโปรโมชั่น',
        item_name: 'โปรประจำเดือน ธ.ค. 69',
        status: 'pending',
        remarks: 'โอนกรรมสิทธิ์ภายในวันที่ 31 ธันวาคม 2569 | เงื่อนไขวันโอน ฿50,000 บาท',
      },
      { referenceDate: '2027-01-05' }
    );

    const forfeitPatch = buildTransferPromoDecisionPatch(cashPromo, 'forfeit', {
      transferDateStr: '2027-01-05',
      actorLabel: 'Sales Bell',
    });
    expect(forfeitPatch.status).toBe('forfeited');
    expect(forfeitPatch.remarks).toContain('[ตัดสิทธิ์วันโอน');

    const overridePatch = buildTransferPromoDecisionPatch(cashPromo, 'override', {
      transferDateStr: '2027-01-05',
      actorLabel: 'Boss',
      overrideReason: 'แบงก์ล่าช้า ผู้บริหารอนุมัติ',
    });
    expect(overridePatch.status).toBe('installed');
    expect(overridePatch.remarks).toContain('[อนุโลมสิทธิ์วันโอน');
    expect(overridePatch.remarks).toContain('แบงก์ล่าช้า ผู้บริหารอนุมัติ');

    const approvePatch = buildTransferPromoDecisionPatch(cashPromo, 'approve', {
      transferDateStr: '2026-12-28',
      actorLabel: 'Sales Bell',
    });
    expect(approvePatch.status).toBe('installed');
    expect(approvePatch.remarks).toContain('[อนุมัติสิทธิ์วันโอน');
  });
});
