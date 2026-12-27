-- ==============================================================================
-- 🎁 BUILDTRACK: SEED 3-COLUMN PROMOTIONS FOR โยริว & ไอลิน 3 (ไอลิน สันทราย 2)
-- Date: 2026-12-27
-- Safe / Idempotent: Uses ON CONFLICT (code) DO NOTHING so re-running never duplicates.
-- ==============================================================================

DO $$
DECLARE
    v_id UUID;
BEGIN
    -- ==========================================================================
    -- 1. โครงการ โยริว (หมู่บ้านจัดสรรโยริว)
    -- ==========================================================================
    -- 1A. โปรโมชั่นหลัก (ของแถมมาตรฐาน)
    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, remarks, sort_order, created_by
    ) VALUES (
        'yr-main-std', 'โยริว', 'main', 'ของแถมมาตรฐาน โยริว',
        NULL, NULL, TRUE, 'all',
        '{"action":"none","rule":"within_after_booking"}'::jsonb, NULL,
        'items_only', 0, 'transfer', 'คิดเป็นเดือน เก็บเป็นปี', 1, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2570', 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', 1, 1);
    END IF;

    -- 1B. โปรโมชั่นพิเศษ: โอนบ้านภายใน 60 วัน รับส่วนลด 100,000 บาท
    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, remarks, sort_order, created_by
    ) VALUES (
        'yr-sp-60d', 'โยริว', 'special', 'โปรโอนไว 60 วัน',
        NULL, NULL, TRUE, 'all',
        '{"action":"transfer","rule":"within_after_booking","duration_value":60,"duration_unit":"days"}'::jsonb,
        'โอนกรรมสิทธิ์ภายใน 60 วันหลังวันจอง',
        'discount_only', 100000, 'transfer', NULL, 1, 'System'
    ) ON CONFLICT (code) DO NOTHING;

    -- 1C. โปรโมชั่นพิเศษ: โอนบ้านภายใน 7 วันหลังจากอนุมัติ ได้ TV + ตู้เย็น (รับของแถมอย่างเดียว)
    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, remarks, sort_order, created_by
    ) VALUES (
        'yr-sp-7d', 'โยริว', 'special', 'โปรพิเศษ โอนภายใน 7 วันหลังอนุมัติ',
        NULL, NULL, TRUE, 'all',
        '{"action":"transfer","rule":"within_after_loan_approved","duration_value":7,"duration_unit":"days"}'::jsonb,
        'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
        'items_only', 0, 'transfer', NULL, 2, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'TV', 'ห้องโถง / Living Room', 1, 1),
            (v_id, 'ตู้เย็น', 'ห้องครัว', 1, 2);
    END IF;

    -- ==========================================================================
    -- 2. โครงการ ไอลิน 3 (ราคาขายโครงการไอลิน สันทราย 2)
    -- ==========================================================================
    -- 2A. โปรโมชั่นหลัก: ชุดบ้านเปล่า
    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, remarks, sort_order, created_by
    ) VALUES (
        'al3-main-std', 'ไอลิน 3', 'main', 'ของแถมมาตรฐาน ไอลิน สันทราย 2 (บ้านเปล่า)',
        NULL, NULL, TRUE, 'all',
        '{"action":"none","rule":"within_after_booking"}'::jsonb, NULL,
        'items_only', 0, 'transfer',
        'จอง 20,000 บาท • หลังจอง 7 วันทำสัญญา 100,000 บาท (ไม่มีการแบ่งชำระ)',
        1, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'แอร์ ขนาด 12,000 BTU', 'ห้องนอนมาสเตอร์', 2, 1),
            (v_id, 'ปั๊มน้ำ + แทงก์น้ำ', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 2),
            (v_id, 'จัดสวน', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 3),
            (v_id, 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2570', 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', 1, 4);
    END IF;

    -- 2B. โปรโมชั่นรอง: ชุดบ้านตัวอย่าง / Pool Villa (ยังแลกเป็นส่วนลดไม่ได้)
    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, remarks, sort_order, created_by
    ) VALUES (
        'al3-sec-showhouse', 'ไอลิน 3', 'secondary',
        'ชุดบ้านตัวอย่าง / Pool Villa (บ้าน + บิ้วอิน และเฟอร์นิเจอร์ + สระว่ายน้ำ)',
        NULL, NULL, TRUE, 'all',
        '{"action":"none","rule":"within_after_booking"}'::jsonb, NULL,
        'items_only', 0, 'booking',
        'สำหรับบ้านตัวอย่าง / Pool Villa • ยังไม่เปิดแลกเป็นส่วนลด',
        1, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'แอร์', 'ทั้งหลัง', 5, 1),
            (v_id, 'ปั๊มน้ำ + แทงก์น้ำ', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 2),
            (v_id, 'บิ้วอินทั้งหลัง', 'ทั้งหลัง', 1, 3),
            (v_id, 'เฟอร์นิเจอร์ทุกห้อง', 'ทั้งหลัง', 1, 4),
            (v_id, 'ทีวี 65 นิ้ว', 'ห้องโถง / Living Room', 1, 5),
            (v_id, 'ทีวี 75 นิ้ว', 'ห้องโถง / Living Room', 1, 6),
            (v_id, 'ผ้าม่านทั้งหลัง', 'ทั้งหลัง', 1, 7),
            (v_id, 'จัดสวน', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 8);
    END IF;
END $$;
