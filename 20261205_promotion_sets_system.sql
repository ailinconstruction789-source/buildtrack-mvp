-- ==============================================================================
-- 🎁 BUILDTRACK: 3-COLUMN PROJECT PROMOTIONS & SNAPSHOT SYSTEM MIGRATION
-- Date: 2026-12-07
-- Description:
-- 1. Creates `project_promotions` table (per-project 3-column board):
--      tier = 'main'      (โปรโมชั่นหลัก / ของแถมมาตรฐาน)
--      tier = 'secondary' (โปรโมชั่นรอง / แลกเป็นส่วนลดได้)
--      tier = 'special'   (โปรโมชั่นพิเศษ / โปรประจำเดือน)
--    Date range, floor_scope, condition_config, discount_amount, and discount_timing
--    are configured ONCE at the promotion level.
-- 2. Creates `project_promotion_items` table storing clean 3-field freebies:
--      item_name (ชื่อของแถม) + room_name (ชื่อห้อง) + quantity (จำนวน)
-- 3. Extends `plot_promotions` with snapshot columns so booked plots remain frozen
--    even when promotions expire, change, or get replaced.
-- 4. Seeds default 3-column promotions for ไอลิน 4 and ไอลิน6 with updated fridge
--    sizes (บ้านชั้นเดียว 8.3 คิว, บ้านสองชั้น 13.1 คิว) and immediate 72h 50,000 THB discount.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Table: project_promotions
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_promotions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT UNIQUE,
    project_name TEXT NOT NULL,
    tier TEXT NOT NULL DEFAULT 'main'
        CHECK (tier IN ('main', 'secondary', 'special')),
    name TEXT NOT NULL,
    start_date DATE,
    end_date DATE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    floor_scope TEXT NOT NULL DEFAULT 'all'
        CHECK (floor_scope IN ('all', '1', '2')),
    condition_config JSONB,
    condition_label TEXT,
    reward_mode TEXT NOT NULL DEFAULT 'items_only'
        CHECK (reward_mode IN ('items_only', 'items_or_discount', 'discount_only')),
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    discount_timing TEXT NOT NULL DEFAULT 'transfer'
        CHECK (discount_timing IN ('booking', 'transfer')),
    remarks TEXT,
    sort_order INT NOT NULL DEFAULT 0,
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_promotions_project_tier
    ON public.project_promotions (project_name, tier, is_active);

CREATE INDEX IF NOT EXISTS idx_project_promotions_dates
    ON public.project_promotions (start_date, end_date);

-- ------------------------------------------------------------------------------
-- 2. Table: project_promotion_items (ชื่อของแถม + ชื่อห้อง + จำนวน)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_promotion_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    promotion_id UUID NOT NULL REFERENCES public.project_promotions(id) ON DELETE CASCADE,
    item_name TEXT NOT NULL,
    room_name TEXT NOT NULL DEFAULT 'ทั้งหลัง',
    quantity INT NOT NULL DEFAULT 1 CHECK (quantity >= 1),
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_promotion_items_promo_id
    ON public.project_promotion_items (promotion_id, sort_order);

-- ------------------------------------------------------------------------------
-- 3. Extend plot_promotions with Snapshot metadata (non-breaking)
-- ------------------------------------------------------------------------------
ALTER TABLE public.plot_promotions
    ADD COLUMN IF NOT EXISTS promotion_set_id UUID,
    ADD COLUMN IF NOT EXISTS promotion_set_name TEXT,
    ADD COLUMN IF NOT EXISTS section TEXT DEFAULT 'main',
    ADD COLUMN IF NOT EXISTS condition_label TEXT,
    ADD COLUMN IF NOT EXISTS cash_value NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS claim_mode TEXT DEFAULT 'item';

-- ------------------------------------------------------------------------------
-- 4. Enable RLS Policies
-- ------------------------------------------------------------------------------
ALTER TABLE public.project_promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_promotion_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all for project_promotions" ON public.project_promotions;
CREATE POLICY "Allow all for project_promotions"
    ON public.project_promotions FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all for project_promotion_items" ON public.project_promotion_items;
CREATE POLICY "Allow all for project_promotion_items"
    ON public.project_promotion_items FOR ALL USING (true) WITH CHECK (true);

-- ------------------------------------------------------------------------------
-- 5. Seed Default 3-Column Promotions (ไอลิน 4 & ไอลิน6)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_id UUID;
BEGIN
    -- ===================== ไอลิน 4 (สันทราย 4) =====================
    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al4-main-std', 'ไอลิน 4', 'main', 'ของแถมมาตรฐาน ไอลิน สันทราย 4',
        DATE '2026-10-21', NULL, TRUE, 'all',
        '{"action":"none","rule":"within_after_booking"}'::jsonb, NULL,
        'items_only', 0, 'transfer', 1, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'แอร์ ขนาด 12,000 BTU', 'ห้องนอนมาสเตอร์', 1, 1),
            (v_id, 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 2),
            (v_id, 'สนามหญ้า (ไทรเกาหลี 15-20 ต้น)', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 3),
            (v_id, 'เคลือบทรายล้าง', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 4),
            (v_id, 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 5),
            (v_id, 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2570', 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', 1, 6);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al4-sec-furn-1f', 'ไอลิน 4', 'secondary', 'ชุดเฟอร์นิเจอร์ + ผ้าม่าน (บ้านชั้นเดียว)',
        DATE '2026-10-21', NULL, TRUE, '1',
        '{"action":"none","rule":"within_after_booking"}'::jsonb, NULL,
        'items_or_discount', 100000, 'booking', 1, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)', 'ทั้งหลัง', 1, 1);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al4-sec-furn-2f', 'ไอลิน 4', 'secondary', 'ชุดเฟอร์นิเจอร์ + ผ้าม่าน (บ้านสองชั้น)',
        DATE '2026-10-21', NULL, TRUE, '2',
        '{"action":"none","rule":"within_after_booking"}'::jsonb, NULL,
        'items_or_discount', 150000, 'booking', 2, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)', 'ทั้งหลัง', 1, 1);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al4-sp-72h', 'ไอลิน 4', 'special', 'โปรจองด่วน 72 ชม.',
        DATE '2026-10-21', NULL, TRUE, 'all',
        '{"action":"book","rule":"within_after_visit","duration_value":72,"duration_unit":"hours"}'::jsonb,
        'จองบ้านภายใน 72 ชั่วโมงหลังเข้าชมโครงการ',
        'discount_only', 50000, 'booking', 1, 'System'
    ) ON CONFLICT (code) DO NOTHING;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al4-sp-30d', 'ไอลิน 4', 'special', 'โปรโอนไว 30 วัน',
        DATE '2026-10-21', NULL, TRUE, 'all',
        '{"action":"transfer","rule":"within_after_booking","duration_value":30,"duration_unit":"days"}'::jsonb,
        'โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง',
        'items_or_discount', 10000, 'transfer', 2, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'แอร์ ขนาด 12,000 BTU', 'ห้องนอน 2', 1, 1);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al4-sp-7d-1f', 'ไอลิน 4', 'special', 'โปรโอนหลังอนุมัติ 7 วัน (บ้านชั้นเดียว)',
        DATE '2026-10-21', NULL, TRUE, '1',
        '{"action":"transfer","rule":"within_after_loan_approved","duration_value":7,"duration_unit":"days"}'::jsonb,
        'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
        'items_or_discount', 15000, 'transfer', 3, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'Smart TV 55 นิ้ว', 'ห้องโถง / Living Room', 1, 1),
            (v_id, 'ตู้เย็น ขนาด 8.3 คิว', 'ห้องครัว', 1, 2);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al4-sp-7d-2f', 'ไอลิน 4', 'special', 'โปรโอนหลังอนุมัติ 7 วัน (บ้านสองชั้น)',
        DATE '2026-10-21', NULL, TRUE, '2',
        '{"action":"transfer","rule":"within_after_loan_approved","duration_value":7,"duration_unit":"days"}'::jsonb,
        'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
        'items_or_discount', 15000, 'transfer', 4, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'Smart TV 55 นิ้ว', 'ห้องโถง / Living Room', 1, 1),
            (v_id, 'ตู้เย็น ขนาด 13.1 คิว', 'ห้องครัว', 1, 2);
    END IF;

    -- ===================== ไอลิน6 (สันพระเนตร) =====================
    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al6-main-std', 'ไอลิน6', 'main', 'ของแถมมาตรฐาน ไอลิน 6 สันพระเนตร',
        DATE '2026-11-22', NULL, TRUE, 'all',
        '{"action":"none","rule":"within_after_booking"}'::jsonb, NULL,
        'items_only', 0, 'transfer', 1, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'แอร์ ขนาด 12,000 BTU', 'ห้องนอนมาสเตอร์', 1, 1),
            (v_id, 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 2),
            (v_id, 'สนามหญ้า (ไทรเกาหลี 15-20 ต้น)', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 3),
            (v_id, 'เคลือบทรายล้าง', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 4),
            (v_id, 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน', 'ภายนอกบ้าน & ของแถมพิเศษ', 1, 5),
            (v_id, 'เตาแก๊ส + เครื่องดูดควัน Hafele', 'ห้องครัว', 1, 6),
            (v_id, 'เคาน์เตอร์ครัว', 'ห้องครัว', 1, 7),
            (v_id, 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2571', 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', 1, 8);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al6-sec-furn-1f', 'ไอลิน6', 'secondary', 'ชุดเฟอร์นิเจอร์ + ผ้าม่าน (บ้านชั้นเดียว)',
        DATE '2026-11-22', NULL, TRUE, '1',
        '{"action":"none","rule":"within_after_booking"}'::jsonb, NULL,
        'items_or_discount', 100000, 'booking', 1, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)', 'ทั้งหลัง', 1, 1);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al6-sec-furn-2f', 'ไอลิน6', 'secondary', 'ชุดเฟอร์นิเจอร์ + ผ้าม่าน (บ้านสองชั้น)',
        DATE '2026-11-22', NULL, TRUE, '2',
        '{"action":"none","rule":"within_after_booking"}'::jsonb, NULL,
        'items_or_discount', 150000, 'booking', 2, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)', 'ทั้งหลัง', 1, 1);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al6-sp-72h', 'ไอลิน6', 'special', 'โปรจองด่วน 72 ชม.',
        DATE '2026-11-22', NULL, TRUE, 'all',
        '{"action":"book","rule":"within_after_visit","duration_value":72,"duration_unit":"hours"}'::jsonb,
        'จองบ้านภายใน 72 ชั่วโมงหลังเข้าชมโครงการ',
        'discount_only', 50000, 'booking', 1, 'System'
    ) ON CONFLICT (code) DO NOTHING;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al6-sp-30d-1f', 'ไอลิน6', 'special', 'โปรโอนไว 30 วัน (บ้านชั้นเดียว)',
        DATE '2026-11-22', NULL, TRUE, '1',
        '{"action":"transfer","rule":"within_after_booking","duration_value":30,"duration_unit":"days"}'::jsonb,
        'โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง',
        'items_or_discount', 30000, 'transfer', 2, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'แอร์ ขนาด 18,000 BTU', 'ห้องโถง / Living Room', 1, 1),
            (v_id, 'แอร์ ขนาด 12,000 BTU', 'ห้องนอน 2', 1, 2);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al6-sp-30d-2f', 'ไอลิน6', 'special', 'โปรโอนไว 30 วัน (บ้านสองชั้น)',
        DATE '2026-11-22', NULL, TRUE, '2',
        '{"action":"transfer","rule":"within_after_booking","duration_value":30,"duration_unit":"days"}'::jsonb,
        'โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง',
        'items_or_discount', 40000, 'transfer', 3, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'แอร์ ขนาด 18,000 BTU', 'ห้องโถง / Living Room', 1, 1),
            (v_id, 'แอร์ ขนาด 12,000 BTU', 'ห้องนอน 2', 2, 2);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al6-sp-7d-1f', 'ไอลิน6', 'special', 'โปรโอนหลังอนุมัติ 7 วัน (บ้านชั้นเดียว)',
        DATE '2026-11-22', NULL, TRUE, '1',
        '{"action":"transfer","rule":"within_after_loan_approved","duration_value":7,"duration_unit":"days"}'::jsonb,
        'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
        'items_or_discount', 15000, 'transfer', 4, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'Smart TV 55 นิ้ว', 'ห้องโถง / Living Room', 1, 1),
            (v_id, 'ตู้เย็น ขนาด 8.3 คิว', 'ห้องครัว', 1, 2);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al6-sp-7d-2f', 'ไอลิน6', 'special', 'โปรโอนหลังอนุมัติ 7 วัน (บ้านสองชั้น)',
        DATE '2026-11-22', NULL, TRUE, '2',
        '{"action":"transfer","rule":"within_after_loan_approved","duration_value":7,"duration_unit":"days"}'::jsonb,
        'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
        'items_or_discount', 20000, 'transfer', 5, 'System'
    ) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        INSERT INTO public.project_promotion_items (promotion_id, item_name, room_name, quantity, sort_order) VALUES
            (v_id, 'Smart TV 55 นิ้ว', 'ห้องโถง / Living Room', 1, 1),
            (v_id, 'ตู้เย็น ขนาด 13.1 คิว', 'ห้องครัว', 1, 2);
    END IF;

    INSERT INTO public.project_promotions (
        code, project_name, tier, name, start_date, end_date, is_active,
        floor_scope, condition_config, condition_label,
        reward_mode, discount_amount, discount_timing, sort_order, created_by
    ) VALUES (
        'al6-sp-dec-2569', 'ไอลิน6', 'special', 'โปรประจำเดือน ธ.ค. 69 (โอนภายในสิ้นปี)',
        DATE '2026-11-22', DATE '2026-12-31', TRUE, 'all',
        '{"action":"transfer","rule":"before_date","deadline_date":"2026-12-31"}'::jsonb,
        'โอนกรรมสิทธิ์ภายในวันที่ 31 ธันวาคม 2569',
        'discount_only', 50000, 'transfer', 6, 'System'
    ) ON CONFLICT (code) DO NOTHING;
END $$;

NOTIFY pgrst, 'reload schema';
