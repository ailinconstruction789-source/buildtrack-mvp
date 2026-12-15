-- ==============================================================================
-- BUILDTRACK: HOUSE REGISTRATION READINESS & NOTIFICATION WORKFLOW
-- File: supabase/migrations/20261215_house_registration_readiness.sql
-- ==============================================================================
-- Non-destructive additive migration.
-- 1. Stores configurable notification recipients for House Registration (default: NOOK)
--    so NOOK keeps primary role = 'Sales' without affecting Sales RLS policies.
-- 2. Tracks the 5 required photos per plot:
--      - Aluminum task ("งานหน้าต่าง และประตูอลูมิเนียม"): front, back, left, right
--      - Door task ("งานติดตั้งบานประตู"): back_door
--    Enforces one-time 100% gate for Foreman (not re-blocked after 95% rejection).
-- 3. Provides atomic idempotent RPC `notify_house_registration_ready` to notify
--    configured recipients exactly once per plot when all 5 photos are complete.
-- ==============================================================================

BEGIN;

-- 1. Configurable recipients table (keeps NOOK's primary role as Sales)
CREATE TABLE IF NOT EXISTS public.house_registration_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT 'ผู้รับผิดชอบขอทะเบียนบ้าน',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.house_registration_recipients (username, label, is_active, created_by)
VALUES ('NOOK', 'ผู้รับผิดชอบขอทะเบียนบ้าน', true, 'system')
ON CONFLICT (username) DO NOTHING;

-- 2. Per-plot house registration photo readiness & one-time notification state
CREATE TABLE IF NOT EXISTS public.plot_house_registration_readiness (
  plot_id TEXT PRIMARY KEY REFERENCES public.plots(id) ON DELETE CASCADE,
  project_name TEXT,
  front_photo_url TEXT,
  back_photo_url TEXT,
  left_photo_url TEXT,
  right_photo_url TEXT,
  back_door_photo_url TEXT,
  aluminum_completed_once BOOLEAN NOT NULL DEFAULT false,
  back_door_completed_once BOOLEAN NOT NULL DEFAULT false,
  aluminum_task_template_id TEXT,
  door_task_template_id TEXT,
  aluminum_submitted_at TIMESTAMPTZ,
  aluminum_submitted_by TEXT,
  back_door_submitted_at TIMESTAMPTZ,
  back_door_submitted_by TEXT,
  ready_at TIMESTAMPTZ,
  notified_at TIMESTAMPTZ,
  notified_recipients TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plot_house_reg_readiness_project
  ON public.plot_house_registration_readiness(project_name);

CREATE INDEX IF NOT EXISTS idx_plot_house_reg_readiness_ready_notified
  ON public.plot_house_registration_readiness(ready_at, notified_at);

-- 3. Helper to check Admin role safely (compatible with Supabase Auth metadata & public.users)
CREATE OR REPLACE FUNCTION public.bt_is_admin_actor()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  v_role := COALESCE(
    auth.jwt() -> 'user_metadata' ->> 'role',
    auth.jwt() -> 'app_metadata' ->> 'role',
    ''
  );
  IF lower(v_role) = 'admin' THEN
    RETURN true;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    SELECT u.role INTO v_role
    FROM public.users u
    WHERE u.auth_user_id = auth.uid()
    LIMIT 1;
    IF lower(COALESCE(v_role, '')) = 'admin' THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$;

-- 4. Row Level Security
ALTER TABLE public.house_registration_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plot_house_registration_readiness ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bt_auth_select_house_reg_recipients" ON public.house_registration_recipients;
CREATE POLICY "bt_auth_select_house_reg_recipients"
  ON public.house_registration_recipients
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "bt_admin_manage_house_reg_recipients" ON public.house_registration_recipients;
CREATE POLICY "bt_admin_manage_house_reg_recipients"
  ON public.house_registration_recipients
  FOR ALL
  TO authenticated
  USING (public.bt_is_admin_actor())
  WITH CHECK (public.bt_is_admin_actor());

DROP POLICY IF EXISTS "bt_auth_select_plot_house_reg_readiness" ON public.plot_house_registration_readiness;
CREATE POLICY "bt_auth_select_plot_house_reg_readiness"
  ON public.plot_house_registration_readiness
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "bt_auth_insert_plot_house_reg_readiness" ON public.plot_house_registration_readiness;
CREATE POLICY "bt_auth_insert_plot_house_reg_readiness"
  ON public.plot_house_registration_readiness
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "bt_auth_update_plot_house_reg_readiness" ON public.plot_house_registration_readiness;
CREATE POLICY "bt_auth_update_plot_house_reg_readiness"
  ON public.plot_house_registration_readiness
  FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- 5. Atomic, idempotent one-time notification RPC when all 5 photos are complete
CREATE OR REPLACE FUNCTION public.notify_house_registration_ready(
  p_plot_id TEXT,
  p_triggered_by TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.plot_house_registration_readiness%ROWTYPE;
  v_plot_name TEXT;
  v_project_name TEXT;
  v_reg_status TEXT;
  v_recipients TEXT[];
  v_recipient TEXT;
  v_message TEXT;
BEGIN
  IF p_plot_id IS NULL OR btrim(p_plot_id) = '' THEN
    RETURN jsonb_build_object('notified', false, 'reason', 'invalid_plot_id');
  END IF;

  SELECT *
  INTO v_row
  FROM public.plot_house_registration_readiness
  WHERE plot_id = p_plot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('notified', false, 'reason', 'not_found');
  END IF;

  -- Require all 5 photos: 4 directions (aluminum) + back door (door installation)
  IF COALESCE(btrim(v_row.front_photo_url), '') = ''
     OR COALESCE(btrim(v_row.back_photo_url), '') = ''
     OR COALESCE(btrim(v_row.left_photo_url), '') = ''
     OR COALESCE(btrim(v_row.right_photo_url), '') = ''
     OR COALESCE(btrim(v_row.back_door_photo_url), '') = '' THEN
    RETURN jsonb_build_object('notified', false, 'reason', 'incomplete_photos');
  END IF;

  -- Already notified once: do not duplicate
  IF v_row.notified_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'notified', false,
      'reason', 'already_notified',
      'recipients', to_jsonb(COALESCE(v_row.notified_recipients, '{}'::TEXT[]))
    );
  END IF;

  SELECT p.plot_name, p.project_name, p.registration_status
  INTO v_plot_name, v_project_name, v_reg_status
  FROM public.plots p
  WHERE p.id = p_plot_id;

  -- Mark ready_at now
  UPDATE public.plot_house_registration_readiness
  SET
    ready_at = COALESCE(ready_at, NOW()),
    project_name = COALESCE(project_name, v_project_name),
    updated_at = NOW()
  WHERE plot_id = p_plot_id;

  -- Skip notification if house registration is already in progress or received
  IF COALESCE(v_reg_status, 'NotStarted') IN ('Submitting', 'Waiting', 'Received') THEN
    RETURN jsonb_build_object(
      'notified', false,
      'reason', 'already_in_progress_or_received',
      'registration_status', v_reg_status
    );
  END IF;

  SELECT ARRAY_AGG(DISTINCT username ORDER BY username)
  INTO v_recipients
  FROM public.house_registration_recipients
  WHERE is_active = true AND btrim(username) <> '';

  IF v_recipients IS NULL OR array_length(v_recipients, 1) IS NULL THEN
    v_recipients := ARRAY['NOOK'];
  END IF;

  v_message := '🏠 [พร้อมขอทะเบียนบ้าน] แปลง '
    || COALESCE(NULLIF(btrim(v_plot_name), ''), p_plot_id)
    || CASE WHEN COALESCE(btrim(v_project_name), '') <> '' THEN ' (' || btrim(v_project_name) || ')' ELSE '' END
    || ' ส่งรูปบ้านครบ 4 ทิศ (งานอลูมิเนียม) และประตูด้านหลังครบแล้ว คลิกเพื่อดู/โหลดรูปและเริ่มขอทะเบียนบ้าน';

  FOREACH v_recipient IN ARRAY v_recipients LOOP
    INSERT INTO public.notifications (
      plot_id,
      task_template_id,
      message,
      target_user,
      target_role,
      is_read
    )
    VALUES (
      p_plot_id,
      NULL,
      v_message,
      v_recipient,
      NULL,
      false
    );
  END LOOP;

  UPDATE public.plot_house_registration_readiness
  SET
    ready_at = COALESCE(ready_at, NOW()),
    notified_at = NOW(),
    notified_recipients = v_recipients,
    updated_at = NOW()
  WHERE plot_id = p_plot_id;

  RETURN jsonb_build_object(
    'notified', true,
    'recipients', to_jsonb(v_recipients),
    'triggered_by', p_triggered_by
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.notify_house_registration_ready(TEXT, TEXT) TO authenticated;

COMMIT;
