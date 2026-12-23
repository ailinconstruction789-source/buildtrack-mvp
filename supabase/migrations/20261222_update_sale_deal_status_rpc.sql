-- Unified SECURITY DEFINER RPC allowing ALL Sales and Admin roles to update
-- post-booking deal status and fields (booked, contracted, downpayment, document_prep,
-- loan_submitted, loan_rejected, transfer_pending, transferred, handover, sale_price,
-- land_office_price, bank_name, payment_method, and lifecycle dates) on any active
-- purchase sale (including legacy_import, unlinked, and cutover-sealed sales),
-- while syncing public.plots in the same transaction.
-- Cancellations continue to use public.sales_tx_cancel_purchase exclusively.

CREATE OR REPLACE FUNCTION public.update_sale_deal_status(
  p_sale_id uuid,
  p_crm_stage text DEFAULT NULL,
  p_contract_status text DEFAULT NULL,
  p_sale_price numeric DEFAULT NULL,
  p_update_sale_price boolean DEFAULT false,
  p_land_office_price numeric DEFAULT NULL,
  p_update_land_office_price boolean DEFAULT false,
  p_bank_name text DEFAULT NULL,
  p_update_bank_name boolean DEFAULT false,
  p_payment_method text DEFAULT NULL,
  p_contracted_at timestamptz DEFAULT NULL,
  p_transferred_at timestamptz DEFAULT NULL,
  p_handover_date date DEFAULT NULL,
  p_crm_handover_at timestamptz DEFAULT NULL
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
  v_plot public.plots%ROWTYPE;
  v_has_plot boolean := false;
  v_now timestamptz := clock_timestamp();
  v_old_sale jsonb;
  v_new_sale jsonb;
  v_target_stage text;
  v_target_contract_status text;
  v_target_plot_status text;
  v_intermediate_plot_status text;
  v_handover_ts timestamptz;
  v_transfer_date date;
  v_handover_date date;
  v_plot_updated boolean := false;
  v_issued_sale_tx_permit boolean := false;
  v_issued_plot_permit boolean := false;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'CRM_DEAL_STATUS_FORBIDDEN';
  END IF;

  -- 1. Role authorization (allow ALL Sales and Admin; strictly reject Owner/other)
  IF to_regprocedure('public.crm_v2_role()') IS NOT NULL THEN
    v_crm_role := lower(btrim(COALESCE(public.crm_v2_role(), '')));
    IF v_crm_role IN ('sales', 'admin') THEN
      NULL;
    ELSIF v_crm_role <> '' THEN
      RAISE EXCEPTION 'CRM_DEAL_STATUS_FORBIDDEN';
    END IF;
  END IF;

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
      RAISE EXCEPTION 'CRM_DEAL_STATUS_FORBIDDEN';
    END IF;
  END IF;

  IF p_sale_id IS NULL THEN
    RAISE EXCEPTION 'CRM_SALE_NOT_FOUND';
  END IF;

  IF p_crm_stage IS NOT NULL THEN
    v_target_stage := lower(btrim(p_crm_stage));
    IF v_target_stage NOT IN (
      'booked', 'contracted', 'downpayment', 'document_prep',
      'loan_submitted', 'loan_rejected', 'loan_approved',
      'transfer_pending', 'transferred', 'handover'
    ) THEN
      RAISE EXCEPTION 'CRM_DEAL_STATUS_INVALID_STAGE';
    END IF;
  END IF;

  IF p_update_sale_price AND p_sale_price IS NOT NULL AND p_sale_price < 0 THEN
    RAISE EXCEPTION 'CRM_DEAL_STATUS_INVALID_PRICE';
  END IF;

  IF p_update_land_office_price AND p_land_office_price IS NOT NULL AND p_land_office_price < 0 THEN
    RAISE EXCEPTION 'CRM_DEAL_STATUS_INVALID_PRICE';
  END IF;

  IF p_payment_method IS NOT NULL AND lower(btrim(p_payment_method)) NOT IN ('cash', 'mortgage') THEN
    RAISE EXCEPTION 'CRM_DEAL_STATUS_INVALID_PAYMENT_METHOD';
  END IF;

  IF p_handover_date IS NOT NULL
     AND (p_handover_date < DATE '1900-01-01' OR p_handover_date > DATE '9999-12-31') THEN
    RAISE EXCEPTION 'CRM_HANDOVER_INVALID_DATE';
  END IF;

  IF to_regprocedure('customer_source_membership_private.sale_member(uuid)') IS NOT NULL
     AND NOT customer_source_membership_private.sale_member(p_sale_id) THEN
    RAISE EXCEPTION 'CRM_SOURCE_RETIRED';
  END IF;

  -- Lock sale row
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

  -- Resolve target stage & contract_status
  v_target_stage := COALESCE(v_target_stage, NULLIF(lower(btrim(COALESCE(v_sale.crm_stage, ''))), ''), 'booked');
  v_target_contract_status := COALESCE(
    NULLIF(btrim(COALESCE(p_contract_status, '')), ''),
    CASE
      WHEN v_target_stage IN ('transferred', 'handover') THEN 'Transferred'
      WHEN v_target_stage = 'booked' THEN 'Reserved'
      ELSE 'Contracted'
    END
  );

  -- Resolve handover timestamp/date if transitioning to or updating handover
  IF p_handover_date IS NOT NULL THEN
    v_handover_date := p_handover_date;
    v_handover_ts := (p_handover_date::timestamp + interval '5 hours') AT TIME ZONE 'UTC';
  ELSIF p_crm_handover_at IS NOT NULL THEN
    v_handover_ts := p_crm_handover_at;
    v_handover_date := (p_crm_handover_at AT TIME ZONE 'Asia/Bangkok')::date;
  ELSE
    v_handover_ts := v_sale.crm_handover_at;
    v_handover_date := CASE
      WHEN v_sale.crm_handover_date IS NOT NULL THEN v_sale.crm_handover_date
      WHEN v_sale.crm_handover_at IS NOT NULL THEN (v_sale.crm_handover_at AT TIME ZONE 'Asia/Bangkok')::date
      ELSE NULL
    END;
  END IF;

  v_transfer_date := CASE
    WHEN p_transferred_at IS NOT NULL THEN (p_transferred_at AT TIME ZONE 'Asia/Bangkok')::date
    WHEN v_sale.crm_transfer_date IS NOT NULL THEN v_sale.crm_transfer_date
    WHEN v_sale.transferred_at IS NOT NULL THEN (v_sale.transferred_at AT TIME ZONE 'Asia/Bangkok')::date
    ELSE (v_now AT TIME ZONE 'Asia/Bangkok')::date
  END;

  -- Lock associated plot if present
  IF NULLIF(btrim(COALESCE(v_sale.plot_id, '')), '') IS NOT NULL THEN
    SELECT * INTO v_plot
    FROM public.plots
    WHERE id = v_sale.plot_id
    FOR UPDATE;
    v_has_plot := FOUND;
  END IF;

  -- Issue plot_stock_write_permits BEFORE sales DML so AFTER trigger trigger_sync_plot_customer_status
  -- and explicit plots sync pass guard_booking_plot_stock() cleanly.
  IF v_has_plot AND to_regclass('sales_private.plot_stock_write_permits') IS NOT NULL THEN
    v_target_plot_status := CASE
      WHEN v_target_stage IN ('transferred', 'handover') THEN 'transferred'
      ELSE COALESCE(NULLIF(v_plot.sale_status, ''), 'reserved')
    END;
    v_intermediate_plot_status := CASE
      WHEN v_target_contract_status = 'Transferred' THEN 'transferred'
      ELSE v_plot.sale_status
    END;

    INSERT INTO sales_private.plot_stock_write_permits (
      transaction_id,
      backend_pid,
      actor_user_id,
      plot_id,
      command,
      expected_has_customer,
      expected_sale_status,
      allowed_intermediate_sale_status
    )
    VALUES (
      txid_current(),
      pg_backend_pid(),
      v_actor_id,
      v_plot.id,
      'purchase_ensure_sale',
      true,
      v_target_plot_status,
      v_intermediate_plot_status
    )
    ON CONFLICT (transaction_id, backend_pid, plot_id) DO UPDATE
      SET actor_user_id = EXCLUDED.actor_user_id,
          command = EXCLUDED.command,
          expected_has_customer = EXCLUDED.expected_has_customer,
          expected_sale_status = EXCLUDED.expected_sale_status,
          allowed_intermediate_sale_status = EXCLUDED.allowed_intermediate_sale_status;
    v_issued_plot_permit := true;
  END IF;

  -- Handle CRM-V2 / project_interest_id stage transitions that crm_post_booking_protect_transfer isolates
  IF v_sale.project_interest_id IS NOT NULL
     AND COALESCE(lower(btrim(v_sale.crm_stage)), '') = 'transferred'
     AND v_target_stage = 'handover' THEN
    v_new_row := v_sale;
    v_new_row.crm_stage := 'handover';
    v_new_row.crm_handover_date := COALESCE(v_sale.crm_handover_date, v_handover_date, (v_now AT TIME ZONE 'Asia/Bangkok')::date);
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
    SET crm_stage = v_new_row.crm_stage,
        crm_handover_date = v_new_row.crm_handover_date,
        updated_at = v_now
    WHERE id = v_sale.id;

    IF to_regclass('sales_private.post_booking_write_permits') IS NOT NULL THEN
      DELETE FROM sales_private.post_booking_write_permits
      WHERE transaction_id = txid_current() AND backend_pid = pg_backend_pid();
    END IF;

    SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id FOR UPDATE;
  ELSIF v_sale.project_interest_id IS NOT NULL
        AND COALESCE(lower(btrim(v_sale.crm_stage)), '') = 'transfer_pending'
        AND v_target_stage = 'transferred' THEN
    v_new_row := v_sale;
    v_new_row.crm_stage := 'transferred';
    v_new_row.contract_status := 'Transferred';
    v_new_row.crm_transfer_date := COALESCE(v_sale.crm_transfer_date, v_transfer_date);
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
    SET crm_stage = v_new_row.crm_stage,
        contract_status = v_new_row.contract_status,
        crm_transfer_date = v_new_row.crm_transfer_date,
        updated_at = v_now
    WHERE id = v_sale.id;

    IF to_regclass('sales_private.post_booking_write_permits') IS NOT NULL THEN
      DELETE FROM sales_private.post_booking_write_permits
      WHERE transaction_id = txid_current() AND backend_pid = pg_backend_pid();
    END IF;

    SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id FOR UPDATE;
  END IF;

  -- Build the strongly-typed target row so to_jsonb(v_new_row) matches to_jsonb(NEW) exactly
  v_new_row := v_sale;
  IF v_sale.project_interest_id IS NULL THEN
    v_new_row.crm_stage := v_target_stage;
    v_new_row.contract_status := v_target_contract_status;
  ELSIF v_target_stage NOT IN ('transferred', 'handover') THEN
    v_new_row.crm_stage := v_target_stage;
    v_new_row.contract_status := v_target_contract_status;
  END IF;

  IF p_update_sale_price THEN
    v_new_row.sale_price := p_sale_price;
  END IF;
  IF p_update_land_office_price THEN
    v_new_row.land_office_price := p_land_office_price;
  END IF;
  IF p_update_bank_name THEN
    v_new_row.bank_name := NULLIF(btrim(COALESCE(p_bank_name, '')), '');
  END IF;
  IF p_payment_method IS NOT NULL THEN
    v_new_row.payment_method := lower(btrim(p_payment_method));
  END IF;
  IF p_contracted_at IS NOT NULL THEN
    v_new_row.contracted_at := p_contracted_at;
  END IF;
  IF p_transferred_at IS NOT NULL THEN
    v_new_row.transferred_at := p_transferred_at;
  END IF;
  IF v_handover_ts IS NOT NULL AND (v_target_stage = 'handover' OR p_handover_date IS NOT NULL OR p_crm_handover_at IS NOT NULL) THEN
    v_new_row.crm_handover_at := v_handover_ts;
  END IF;
  v_new_row.updated_at := v_now;

  v_old_sale := to_jsonb(v_sale);
  v_new_sale := to_jsonb(v_new_row);

  IF (v_old_sale - 'updated_at') IS DISTINCT FROM (v_new_sale - 'updated_at') THEN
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
      ON CONFLICT (transaction_id, backend_pid, sale_id) DO UPDATE
        SET actor_user_id = EXCLUDED.actor_user_id,
            plot_id = EXCLUDED.plot_id,
            lead_id = EXCLUDED.lead_id,
            command = EXCLUDED.command,
            expected_op = EXCLUDED.expected_op,
            expected_contract_status = EXCLUDED.expected_contract_status,
            expected_crm_stage = EXCLUDED.expected_crm_stage;
      v_issued_sale_tx_permit := true;
    END IF;

    UPDATE public.sales
    SET crm_stage = v_new_row.crm_stage,
        contract_status = v_new_row.contract_status,
        sale_price = v_new_row.sale_price,
        land_office_price = v_new_row.land_office_price,
        bank_name = v_new_row.bank_name,
        payment_method = v_new_row.payment_method,
        contracted_at = v_new_row.contracted_at,
        transferred_at = v_new_row.transferred_at,
        crm_handover_at = v_new_row.crm_handover_at,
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
  END IF;

  -- Sync public.plots as SECURITY DEFINER (allows Sales to sync plot status/handover cleanly)
  IF v_has_plot THEN
    IF v_target_stage = 'handover' THEN
      UPDATE public.plots
      SET sale_status = 'transferred',
          has_customer = true,
          handover_completed_at = COALESCE(v_handover_ts, handover_completed_at),
          handover_status = 'completed'
      WHERE id = v_plot.id;
      v_plot_updated := FOUND;
    ELSIF v_target_stage = 'transferred' THEN
      UPDATE public.plots
      SET sale_status = 'transferred',
          has_customer = true
      WHERE id = v_plot.id;
      v_plot_updated := FOUND;
    END IF;
  END IF;

  IF v_issued_plot_permit THEN
    DELETE FROM sales_private.plot_stock_write_permits
    WHERE transaction_id = txid_current()
      AND backend_pid = pg_backend_pid()
      AND plot_id = v_plot.id;
  END IF;

  RETURN jsonb_build_object(
    'sale_id', v_sale.id,
    'plot_id', v_sale.plot_id,
    'crm_stage', v_new_row.crm_stage,
    'contract_status', v_new_row.contract_status,
    'sale_price', v_new_row.sale_price,
    'land_office_price', v_new_row.land_office_price,
    'bank_name', v_new_row.bank_name,
    'payment_method', v_new_row.payment_method,
    'transferred_at', v_new_row.transferred_at,
    'crm_handover_at', v_new_row.crm_handover_at,
    'plot_updated', v_plot_updated
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_sale_deal_status(uuid, text, text, numeric, boolean, numeric, boolean, text, boolean, text, timestamptz, timestamptz, date, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_sale_deal_status(uuid, text, text, numeric, boolean, numeric, boolean, text, boolean, text, timestamptz, timestamptz, date, timestamptz) TO authenticated;

NOTIFY pgrst, 'reload schema';
