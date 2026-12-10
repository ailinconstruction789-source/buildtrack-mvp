-- Allow Sales and Admin roles to update final transfer pricing (sale_price and land_office_price)
-- on transferred or handed-over sales (including legacy-import and external-cutover records
-- protected by RLS and cutover guards).

CREATE OR REPLACE FUNCTION public.update_sale_transfer_pricing(
  p_sale_id uuid,
  p_sale_price numeric DEFAULT NULL,
  p_land_office_price numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_crm_role text;
  v_legacy_role text;
  v_sale public.sales%ROWTYPE;
  v_new_row public.sales%ROWTYPE;
  v_old_sale jsonb;
  v_new_sale jsonb;
  v_now timestamptz := clock_timestamp();
  v_issued_sale_tx_permit boolean := false;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'CRM_TRANSFER_PRICING_FORBIDDEN';
  END IF;

  IF to_regprocedure('public.crm_v2_role()') IS NOT NULL THEN
    v_crm_role := lower(btrim(COALESCE(public.crm_v2_role(), '')));
    IF v_crm_role NOT IN ('sales', 'admin') THEN
      RAISE EXCEPTION 'CRM_TRANSFER_PRICING_FORBIDDEN';
    END IF;
  ELSIF to_regclass('public.users') IS NOT NULL THEN
    EXECUTE $q$
      SELECT lower(btrim(COALESCE(role, '')))
      FROM public.users
      WHERE id::text = $1::text
         OR (to_jsonb(users) ->> 'auth_user_id') = $1::text
      LIMIT 1
    $q$ INTO v_legacy_role USING v_actor_id;

    IF v_legacy_role NOT IN ('sales', 'sale', 'admin', 'administrator', 'superadmin', 'manager') THEN
      RAISE EXCEPTION 'CRM_TRANSFER_PRICING_FORBIDDEN';
    END IF;
  ELSE
    RAISE EXCEPTION 'CRM_TRANSFER_PRICING_FORBIDDEN';
  END IF;

  IF p_sale_id IS NULL THEN
    RAISE EXCEPTION 'CRM_SALE_NOT_FOUND';
  END IF;

  IF (p_sale_price IS NOT NULL AND p_sale_price < 0)
     OR (p_land_office_price IS NOT NULL AND p_land_office_price < 0) THEN
    RAISE EXCEPTION 'CRM_TRANSFER_PRICING_INVALID';
  END IF;

  IF to_regprocedure('customer_source_membership_private.sale_member(uuid)') IS NOT NULL
     AND NOT customer_source_membership_private.sale_member(p_sale_id) THEN
    RAISE EXCEPTION 'CRM_SOURCE_RETIRED';
  END IF;

  SELECT * INTO v_sale
  FROM public.sales
  WHERE id = p_sale_id
  FOR UPDATE;

  IF v_sale.id IS NULL THEN
    RAISE EXCEPTION 'CRM_SALE_NOT_FOUND';
  END IF;

  IF COALESCE(lower(btrim(v_sale.crm_stage)), '') = 'cancelled'
     OR COALESCE(lower(btrim(v_sale.contract_status)), '') = 'cancelled' THEN
    RAISE EXCEPTION 'CRM_BOOKING_CONFLICT';
  END IF;

  IF v_sale.sale_price IS NOT DISTINCT FROM p_sale_price
     AND v_sale.land_office_price IS NOT DISTINCT FROM p_land_office_price THEN
    RETURN jsonb_build_object(
      'sale_id', v_sale.id,
      'sale_price', v_sale.sale_price,
      'land_office_price', v_sale.land_office_price
    );
  END IF;

  -- Construct v_new_sale through a strongly-typed public.sales%ROWTYPE record so column types
  -- (e.g. numeric(15,2) scale) serialize identically to to_jsonb(NEW) in BEFORE UPDATE triggers.
  v_new_row := v_sale;
  v_new_row.sale_price := p_sale_price;
  v_new_row.land_office_price := p_land_office_price;
  v_new_row.updated_at := v_now;
  v_old_sale := to_jsonb(v_sale);
  v_new_sale := to_jsonb(v_new_row);

  IF to_regclass('sales_private.booking_write_permits') IS NOT NULL THEN
    INSERT INTO sales_private.booking_write_permits (transaction_id, backend_pid)
    VALUES (txid_current(), pg_backend_pid())
    ON CONFLICT (transaction_id) DO UPDATE
      SET backend_pid = EXCLUDED.backend_pid;
  END IF;

  IF to_regclass('sales_private.post_booking_external_write_permits') IS NOT NULL THEN
    INSERT INTO sales_private.post_booking_external_write_permits (
      transaction_id,
      backend_pid,
      actor_user_id,
      old_sale,
      new_sale
    )
    VALUES (
      txid_current(),
      pg_backend_pid(),
      v_actor_id,
      v_old_sale,
      v_new_sale
    )
    ON CONFLICT (transaction_id) DO UPDATE
      SET backend_pid = EXCLUDED.backend_pid,
          actor_user_id = EXCLUDED.actor_user_id,
          old_sale = EXCLUDED.old_sale,
          new_sale = EXCLUDED.new_sale;
  END IF;

  IF to_regclass('sales_private.sale_tx_write_permits') IS NOT NULL
     AND v_sale.lead_id IS NOT NULL
     AND NULLIF(btrim(COALESCE(v_sale.plot_id, '')), '') IS NOT NULL
     AND v_sale.project_interest_id IS NULL
     AND NULLIF(btrim(COALESCE(v_old_sale ->> 'external_booking_id', '')), '') IS NULL
     AND NULLIF(btrim(COALESCE(v_old_sale ->> 'external_source_stage', '')), '') IS NULL THEN
    INSERT INTO sales_private.sale_tx_write_permits (
      transaction_id,
      backend_pid,
      actor_user_id,
      sale_id,
      plot_id,
      lead_id,
      command,
      expected_op,
      expected_contract_status,
      expected_crm_stage
    )
    VALUES (
      txid_current(),
      pg_backend_pid(),
      v_actor_id,
      v_sale.id,
      v_sale.plot_id,
      v_sale.lead_id,
      'purchase_ensure_sale',
      'UPDATE',
      v_sale.contract_status,
      v_sale.crm_stage
    )
    ON CONFLICT DO NOTHING;
    v_issued_sale_tx_permit := true;
  END IF;

  UPDATE public.sales
  SET sale_price = p_sale_price,
      land_office_price = p_land_office_price,
      updated_at = v_now
  WHERE id = v_sale.id;

  IF v_issued_sale_tx_permit THEN
    DELETE FROM sales_private.sale_tx_write_permits
    WHERE transaction_id = txid_current()
      AND backend_pid = pg_backend_pid()
      AND sale_id = v_sale.id;
  END IF;

  IF to_regclass('sales_private.booking_write_permits') IS NOT NULL THEN
    DELETE FROM sales_private.booking_write_permits
    WHERE transaction_id = txid_current() AND backend_pid = pg_backend_pid();
  END IF;

  IF to_regclass('sales_private.post_booking_external_write_permits') IS NOT NULL THEN
    DELETE FROM sales_private.post_booking_external_write_permits
    WHERE transaction_id = txid_current() AND backend_pid = pg_backend_pid();
  END IF;

  RETURN jsonb_build_object(
    'sale_id', v_sale.id,
    'sale_price', p_sale_price,
    'land_office_price', p_land_office_price
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_sale_transfer_pricing(uuid, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_sale_transfer_pricing(uuid, numeric, numeric) TO authenticated;

NOTIFY pgrst, 'reload schema';
