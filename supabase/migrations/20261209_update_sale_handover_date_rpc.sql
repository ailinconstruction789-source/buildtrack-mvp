-- Allow ALL Sales and Admin roles to transition transferred -> handover and/or update handover dates
-- on sales (including legacy-import, unlinked, and external-cutover records protected by RLS and cutover guards),
-- while syncing public.plots.handover_completed_at and handover_status in the same transaction.

CREATE OR REPLACE FUNCTION public.update_sale_handover_date(
  p_sale_id uuid,
  p_handover_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_crm_role text := '';
  v_legacy_role text := '';
  v_jwt_role text := '';
  v_sale public.sales%ROWTYPE;
  v_new_row public.sales%ROWTYPE;
  v_handover_ts timestamptz;
  v_now timestamptz := clock_timestamp();
  v_old_sale jsonb;
  v_new_sale jsonb;
  v_plot_updated boolean := false;
  v_issued_sale_tx_permit boolean := false;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'CRM_HANDOVER_FORBIDDEN';
  END IF;

  IF to_regprocedure('public.crm_v2_role()') IS NOT NULL THEN
    v_crm_role := lower(btrim(COALESCE(public.crm_v2_role(), '')));
    IF v_crm_role IN ('sales', 'admin') THEN
      -- authorized via reviewed CRM V2 role
      NULL;
    ELSIF v_crm_role <> '' THEN
      -- explicit non-writer role (e.g. owner) is strictly rejected
      RAISE EXCEPTION 'CRM_HANDOVER_FORBIDDEN';
    END IF;
  END IF;

  -- Fallback role verification when crm_v2_role() is not installed or returns empty
  IF v_crm_role NOT IN ('sales', 'admin') THEN
    IF to_regclass('public.users') IS NOT NULL THEN
      EXECUTE $q$
        SELECT lower(btrim(COALESCE(role, '')))
        FROM public.users
        WHERE id::text = $1::text
           OR (to_jsonb(users) ->> 'auth_user_id') = $1::text
        LIMIT 1
      $q$ INTO v_legacy_role USING v_actor_id;
    END IF;

    v_jwt_role := lower(btrim(COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', '')));

    IF COALESCE(NULLIF(v_legacy_role, ''), v_jwt_role) NOT IN ('sales', 'sale', 'admin', 'administrator', 'superadmin', 'manager') THEN
      RAISE EXCEPTION 'CRM_HANDOVER_FORBIDDEN';
    END IF;
  END IF;

  IF p_sale_id IS NULL THEN
    RAISE EXCEPTION 'CRM_SALE_NOT_FOUND';
  END IF;

  IF p_handover_date IS NULL
     OR p_handover_date < DATE '1900-01-01'
     OR p_handover_date > DATE '9999-12-31' THEN
    RAISE EXCEPTION 'CRM_HANDOVER_INVALID_DATE';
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

  -- Store at 05:00:00Z (= 12:00:00+07:00 noon Bangkok) so both UTC ISO prefix and Asia/Bangkok date resolve to p_handover_date
  v_handover_ts := (p_handover_date::timestamp + interval '5 hours') AT TIME ZONE 'UTC';

  -- Case A: External/CRM-V2 sale with project_interest_id transitioning transferred -> handover
  -- Must satisfy crm_post_booking_protect_transfer() which requires post_booking_write_permits
  -- and isolates (crm_stage, crm_handover_date) from crm_handover_at.
  IF v_sale.project_interest_id IS NOT NULL
     AND COALESCE(lower(btrim(v_sale.crm_stage)), '') = 'transferred' THEN
    v_new_row := v_sale;
    v_new_row.crm_stage := 'handover';
    v_new_row.crm_handover_date := COALESCE(v_sale.crm_handover_date, p_handover_date);
    v_new_row.updated_at := v_now;
    v_old_sale := to_jsonb(v_sale);
    v_new_sale := to_jsonb(v_new_row);

    IF to_regclass('sales_private.booking_write_permits') IS NOT NULL THEN
      INSERT INTO sales_private.booking_write_permits (transaction_id, backend_pid)
      VALUES (txid_current(), pg_backend_pid())
      ON CONFLICT (transaction_id) DO UPDATE SET backend_pid = EXCLUDED.backend_pid;
    END IF;

    IF to_regclass('sales_private.post_booking_write_permits') IS NOT NULL THEN
      INSERT INTO sales_private.post_booking_write_permits (transaction_id, backend_pid)
      VALUES (txid_current(), pg_backend_pid())
      ON CONFLICT (transaction_id) DO UPDATE SET backend_pid = EXCLUDED.backend_pid;
    END IF;

    IF to_regclass('sales_private.post_booking_external_write_permits') IS NOT NULL THEN
      INSERT INTO sales_private.post_booking_external_write_permits (
        transaction_id, backend_pid, actor_user_id, old_sale, new_sale
      ) VALUES (
        txid_current(), pg_backend_pid(), v_actor_id, v_old_sale, v_new_sale
      )
      ON CONFLICT (transaction_id) DO UPDATE
        SET backend_pid = EXCLUDED.backend_pid,
            actor_user_id = EXCLUDED.actor_user_id,
            old_sale = EXCLUDED.old_sale,
            new_sale = EXCLUDED.new_sale;
    END IF;

    UPDATE public.sales
    SET crm_stage = 'handover',
        crm_handover_date = COALESCE(crm_handover_date, p_handover_date),
        updated_at = v_now
    WHERE id = v_sale.id;

    IF to_regclass('sales_private.post_booking_write_permits') IS NOT NULL THEN
      DELETE FROM sales_private.post_booking_write_permits
      WHERE transaction_id = txid_current() AND backend_pid = pg_backend_pid();
    END IF;

    SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id FOR UPDATE;
  END IF;

  -- Case B: Update crm_handover_at (and for non-project_interest_id sales, ensure crm_stage = 'handover' & contract_status = 'Transferred')
  IF v_sale.crm_handover_at IS DISTINCT FROM v_handover_ts
     OR (v_sale.project_interest_id IS NULL AND (
       COALESCE(lower(btrim(v_sale.crm_stage)), '') <> 'handover'
       OR COALESCE(v_sale.contract_status, '') <> 'Transferred'
     )) THEN
    v_new_row := v_sale;
    v_new_row.crm_handover_at := v_handover_ts;
    v_new_row.updated_at := v_now;
    IF v_sale.project_interest_id IS NULL THEN
      v_new_row.crm_stage := 'handover';
      v_new_row.contract_status := 'Transferred';
    END IF;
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
        v_new_row.contract_status,
        v_new_row.crm_stage
      )
      ON CONFLICT DO NOTHING;
      v_issued_sale_tx_permit := true;
    END IF;

    IF v_sale.project_interest_id IS NULL THEN
      UPDATE public.sales
      SET crm_stage = 'handover',
          contract_status = 'Transferred',
          crm_handover_at = v_handover_ts,
          updated_at = v_now
      WHERE id = v_sale.id;
    ELSE
      UPDATE public.sales
      SET crm_handover_at = v_handover_ts,
          updated_at = v_now
      WHERE id = v_sale.id;
    END IF;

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
  END IF;

  -- Sync plots.handover_completed_at and handover_status without touching stock occupancy columns
  -- Runs as SECURITY DEFINER so Sales users succeed even though direct plots RLS excludes Sales.
  IF NULLIF(btrim(COALESCE(v_sale.plot_id, '')), '') IS NOT NULL THEN
    UPDATE public.plots
    SET handover_completed_at = v_handover_ts,
        handover_status = 'completed'
    WHERE id = v_sale.plot_id;
    v_plot_updated := FOUND;
  END IF;

  RETURN jsonb_build_object(
    'sale_id', v_sale.id,
    'plot_id', v_sale.plot_id,
    'crm_stage', 'handover',
    'handover_date', to_char(p_handover_date, 'YYYY-MM-DD'),
    'crm_handover_at', v_handover_ts,
    'plot_updated', v_plot_updated
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_sale_handover_date(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_sale_handover_date(uuid, date) TO authenticated;

NOTIFY pgrst, 'reload schema';
