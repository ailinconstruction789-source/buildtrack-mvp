import { describe, it, expect } from 'vitest';
import {
  checkForemanHouseReg100Gate,
  countReadinessPhotos,
  formatHouseRegChatCaption,
  getHouseRegistrationTaskKind,
  isHouseRegistrationNotification,
  type PlotHouseRegistrationReadiness,
} from '@/lib/houseRegistration/houseRegistrationReadiness';

function makeReadiness(overrides: Partial<PlotHouseRegistrationReadiness> = {}): PlotHouseRegistrationReadiness {
  return {
    plot_id: 'PLOT-1',
    project_name: 'ไอลิน 6',
    front_photo_url: null,
    back_photo_url: null,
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
    ...overrides,
  };
}

describe('houseRegistrationReadiness business rules', () => {
  it('matches only exact aluminum and door installation tasks and excludes unrelated door tasks', () => {
    expect(getHouseRegistrationTaskKind('งานหน้าต่าง และประตูอลูมิเนียม')).toBe('aluminum_4_sides');
    expect(getHouseRegistrationTaskKind('งานหน้าต่างและประตูอลูมิเนียม')).toBe('aluminum_4_sides');
    expect(getHouseRegistrationTaskKind('งานติดตั้งบานประตู')).toBe('door_back_door');

    expect(getHouseRegistrationTaskKind('งานประตูเหล็กเลื่อน')).toBeNull();
    expect(getHouseRegistrationTaskKind('งานทาสีรั้วเหล็กและประตูเหล็ก')).toBeNull();
    expect(getHouseRegistrationTaskKind('งานเทพื้นโรงจอดรถและเทรางประตูเลื่อน ฐานแท้งค์น้ำ  และฝาบ่อเกรอะ')).toBeNull();
    expect(getHouseRegistrationTaskKind('งานปูกระเบื้อง')).toBeNull();
  });

  it('blocks ONLY Foreman at 100% until all 4 aluminum directions are uploaded or staged', () => {
    const partial = makeReadiness({
      front_photo_url: 'https://example.com/front.jpg',
      back_photo_url: 'https://example.com/back.jpg',
    });

    // Foreman at 95% -> allowed
    const at95 = checkForemanHouseReg100Gate({
      isForeman: true,
      taskKind: 'aluminum_4_sides',
      targetProgress: 95,
      isWorkerPresent: true,
      existingRecord: partial,
      stagedSlotKeys: new Set(),
    });
    expect(at95.blocked).toBe(false);

    // Foreman at 100% missing left & right -> blocked
    const at100Missing = checkForemanHouseReg100Gate({
      isForeman: true,
      taskKind: 'aluminum_4_sides',
      targetProgress: 100,
      isWorkerPresent: true,
      existingRecord: partial,
      stagedSlotKeys: new Set(),
    });
    expect(at100Missing.blocked).toBe(true);
    expect(at100Missing.missingSlots.map((s) => s.key)).toEqual(['left', 'right']);
    expect(at100Missing.message).toContain('ด้านซ้าย');
    expect(at100Missing.message).toContain('ด้านขวา');

    // Foreman at 100% staging the remaining 2 directions -> allowed
    const at100Staged = checkForemanHouseReg100Gate({
      isForeman: true,
      taskKind: 'aluminum_4_sides',
      targetProgress: 100,
      isWorkerPresent: true,
      existingRecord: partial,
      stagedSlotKeys: new Set(['left', 'right']),
    });
    expect(at100Staged.blocked).toBe(false);

    // Non-Foreman (Admin / SE / QC) at 100% with missing photos -> NOT blocked
    const adminAt100 = checkForemanHouseReg100Gate({
      isForeman: false,
      taskKind: 'aluminum_4_sides',
      targetProgress: 100,
      isWorkerPresent: true,
      existingRecord: partial,
      stagedSlotKeys: new Set(),
    });
    expect(adminAt100.blocked).toBe(false);
  });

  it('does NOT re-block Foreman after a 95% rejection once required photos were submitted once', () => {
    const completedOnceAlum = makeReadiness({ aluminum_completed_once: true });
    const reSubmitAlum = checkForemanHouseReg100Gate({
      isForeman: true,
      taskKind: 'aluminum_4_sides',
      targetProgress: 100,
      isWorkerPresent: true,
      existingRecord: completedOnceAlum,
      stagedSlotKeys: new Set(),
    });
    expect(reSubmitAlum.blocked).toBe(false);
    expect(reSubmitAlum.alreadySatisfiedOnce).toBe(true);

    const completedOnceDoor = makeReadiness({ back_door_completed_once: true });
    const reSubmitDoor = checkForemanHouseReg100Gate({
      isForeman: true,
      taskKind: 'door_back_door',
      targetProgress: 100,
      isWorkerPresent: true,
      existingRecord: completedOnceDoor,
      stagedSlotKeys: new Set(),
    });
    expect(reSubmitDoor.blocked).toBe(false);
    expect(reSubmitDoor.alreadySatisfiedOnce).toBe(true);
  });

  it('blocks Foreman at 100% on door task until back_door photo is provided', () => {
    const empty = makeReadiness();
    const blocked = checkForemanHouseReg100Gate({
      isForeman: true,
      taskKind: 'door_back_door',
      targetProgress: 100,
      isWorkerPresent: true,
      existingRecord: empty,
      stagedSlotKeys: new Set(),
    });
    expect(blocked.blocked).toBe(true);
    expect(blocked.missingSlots.map((s) => s.key)).toEqual(['back_door']);

    const allowed = checkForemanHouseReg100Gate({
      isForeman: true,
      taskKind: 'door_back_door',
      targetProgress: 100,
      isWorkerPresent: true,
      existingRecord: empty,
      stagedSlotKeys: new Set(['back_door']),
    });
    expect(allowed.blocked).toBe(false);
  });

  it('counts all 5 photos, formats chat captions, and identifies house registration notifications', () => {
    const full = makeReadiness({
      front_photo_url: 'u1',
      back_photo_url: 'u2',
      left_photo_url: 'u3',
      right_photo_url: 'u4',
      back_door_photo_url: 'u5',
    });
    expect(countReadinessPhotos(full)).toEqual({
      aluminumCount: 4,
      backDoorCount: 1,
      totalCount: 5,
      isAllFiveComplete: true,
    });

    expect(formatHouseRegChatCaption(['front', 'back'])).toBe('📸 รูปขอทะเบียนบ้าน: ด้านหน้า, ด้านหลัง');
    expect(formatHouseRegChatCaption(['back_door'])).toBe('📸 รูปขอทะเบียนบ้าน: ประตูด้านหลัง');
    expect(isHouseRegistrationNotification('🏠 [พร้อมขอทะเบียนบ้าน] แปลง 12 พร้อมแล้ว')).toBe(true);
    expect(isHouseRegistrationNotification('ตีกลับงานโดย QC')).toBe(false);
  });
});
