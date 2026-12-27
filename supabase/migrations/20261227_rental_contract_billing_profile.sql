-- Corporate Tenant Invoice / Withholding Tax 5% Billing Profile on rental_contracts
-- Allows storing Billing Tenant Name (Company Name override for invoices/receipts),
-- Tenant Address, Tenant Tax ID, House Number (e.g. 212/35, 162/6),
-- Withholding Tax 5% mode (none / gross_up_5 / deduct_5), and default invoice remarks per contract.

ALTER TABLE public.rental_contracts
  ADD COLUMN IF NOT EXISTS billing_tenant_name TEXT,
  ADD COLUMN IF NOT EXISTS tenant_address TEXT,
  ADD COLUMN IF NOT EXISTS tenant_tax_id TEXT,
  ADD COLUMN IF NOT EXISTS house_number TEXT,
  ADD COLUMN IF NOT EXISTS withholding_tax_mode TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS invoice_remarks TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'rental_contracts_withholding_tax_mode_check'
  ) THEN
    ALTER TABLE public.rental_contracts
      ADD CONSTRAINT rental_contracts_withholding_tax_mode_check
      CHECK (withholding_tax_mode IN ('none', 'gross_up_5', 'deduct_5'));
  END IF;
END $$;

-- Drop previous 6-parameter signature if already applied so re-running is idempotent
DROP FUNCTION IF EXISTS public.update_rental_contract_billing_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT);

-- RPC fallback so Sales, Admin, and Owner can save corporate billing details reliably under RLS
CREATE OR REPLACE FUNCTION public.update_rental_contract_billing_profile(
  p_contract_id UUID,
  p_billing_tenant_name TEXT DEFAULT NULL,
  p_tenant_address TEXT DEFAULT NULL,
  p_tenant_tax_id TEXT DEFAULT NULL,
  p_house_number TEXT DEFAULT NULL,
  p_withholding_tax_mode TEXT DEFAULT 'none',
  p_invoice_remarks TEXT DEFAULT NULL
)
RETURNS public.rental_contracts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_mode TEXT;
  v_updated public.rental_contracts%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  SELECT LOWER(COALESCE(role, '')) INTO v_role
  FROM public.profiles
  WHERE id = auth.uid()
  LIMIT 1;

  IF v_role NOT IN ('admin', 'owner', 'sales') THEN
    RAISE EXCEPTION 'FORBIDDEN_ROLE';
  END IF;

  v_mode := COALESCE(NULLIF(TRIM(p_withholding_tax_mode), ''), 'none');
  IF v_mode NOT IN ('none', 'gross_up_5', 'deduct_5') THEN
    RAISE EXCEPTION 'INVALID_WITHHOLDING_TAX_MODE';
  END IF;

  UPDATE public.rental_contracts
  SET
    billing_tenant_name = NULLIF(TRIM(COALESCE(p_billing_tenant_name, '')), ''),
    tenant_address = NULLIF(TRIM(COALESCE(p_tenant_address, '')), ''),
    tenant_tax_id = NULLIF(TRIM(COALESCE(p_tenant_tax_id, '')), ''),
    house_number = NULLIF(TRIM(COALESCE(p_house_number, '')), ''),
    withholding_tax_mode = v_mode,
    invoice_remarks = NULLIF(TRIM(COALESCE(p_invoice_remarks, '')), ''),
    updated_at = NOW()
  WHERE id = p_contract_id
  RETURNING * INTO v_updated;

  IF v_updated.id IS NULL THEN
    RAISE EXCEPTION 'RENTAL_CONTRACT_NOT_FOUND';
  END IF;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_rental_contract_billing_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_rental_contract_billing_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- Add Prepared By name & signature image URL to shared rental_billing_settings
ALTER TABLE public.rental_billing_settings
  ADD COLUMN IF NOT EXISTS prepared_by_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS prepared_by_signature_url TEXT NOT NULL DEFAULT '';
