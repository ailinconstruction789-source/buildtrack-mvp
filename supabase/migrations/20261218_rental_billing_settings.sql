-- ==============================================================================
-- BUILDTRACK: GLOBAL RENTAL BILLING & COMPANY HEADER SETTINGS
-- File: supabase/migrations/20261218_rental_billing_settings.sql
-- ==============================================================================
-- Non-destructive additive migration.
-- Stores a single shared company header & bank account profile used across all
-- projects for Rental Invoices and Receipts.
-- - Readable by all authenticated staff
-- - Editable by Admin, Owner, and Sales
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.rental_billing_settings (
  id TEXT PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  company_name TEXT NOT NULL DEFAULT 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด',
  company_address TEXT NOT NULL DEFAULT '51 หมู่ที่ 1 ตำบลสันทรายหลวง อำเภอสันทราย จังหวัดเชียงใหม่ 50210',
  tax_id TEXT NOT NULL DEFAULT '0505560008767',
  logo_text TEXT NOT NULL DEFAULT 'AL',
  contact_phone TEXT NOT NULL DEFAULT '',
  bank_name TEXT NOT NULL DEFAULT 'ธนาคารกสิกรไทย (KBANK)',
  bank_account_no TEXT NOT NULL DEFAULT '',
  bank_account_name TEXT NOT NULL DEFAULT 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด',
  bank_branch TEXT NOT NULL DEFAULT 'สาขาสันทราย เชียงใหม่',
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.rental_billing_settings (
  id,
  company_name,
  company_address,
  tax_id,
  logo_text,
  contact_phone,
  bank_name,
  bank_account_no,
  bank_account_name,
  bank_branch,
  updated_by
)
VALUES (
  'default',
  'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด',
  '51 หมู่ที่ 1 ตำบลสันทรายหลวง อำเภอสันทราย จังหวัดเชียงใหม่ 50210',
  '0505560008767',
  'AL',
  '',
  'ธนาคารกสิกรไทย (KBANK)',
  '',
  'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด',
  'สาขาสันทราย เชียงใหม่',
  'system'
)
ON CONFLICT (id) DO NOTHING;

-- Helper: allow Admin, Owner, or Sales to manage rental billing settings
CREATE OR REPLACE FUNCTION public.bt_can_manage_rental_billing()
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
  IF lower(btrim(v_role)) IN ('admin', 'owner', 'sales') THEN
    RETURN true;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    SELECT u.role INTO v_role
    FROM public.users u
    WHERE u.auth_user_id = auth.uid()
    LIMIT 1;
    IF lower(btrim(COALESCE(v_role, ''))) IN ('admin', 'owner', 'sales') THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$;

ALTER TABLE public.rental_billing_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bt_auth_select_rental_billing_settings" ON public.rental_billing_settings;
CREATE POLICY "bt_auth_select_rental_billing_settings"
  ON public.rental_billing_settings
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "bt_manage_insert_rental_billing_settings" ON public.rental_billing_settings;
CREATE POLICY "bt_manage_insert_rental_billing_settings"
  ON public.rental_billing_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (public.bt_can_manage_rental_billing());

DROP POLICY IF EXISTS "bt_manage_update_rental_billing_settings" ON public.rental_billing_settings;
CREATE POLICY "bt_manage_update_rental_billing_settings"
  ON public.rental_billing_settings
  FOR UPDATE
  TO authenticated
  USING (public.bt_can_manage_rental_billing())
  WITH CHECK (public.bt_can_manage_rental_billing());

GRANT SELECT, INSERT, UPDATE ON public.rental_billing_settings TO authenticated;

COMMIT;
