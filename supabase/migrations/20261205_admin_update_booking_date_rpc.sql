-- Allow ONLY Admin role to update booking dates across sales.booked_at and leads.booking_date
-- (supports active, transferred, handover, rental, and cancelled deals while respecting all RLS & cutover guards).

-- 1. Ensure crm_external_private.guard_cutover_sale() checks exact scoped
--    sales_private.crm_post_booking_external_sale_allowed() BEFORE Native Sidebar field-list
--    checks, so SECURITY DEFINER RPCs issuing exact post_booking_external_write_permits
--    (like admin_update_booking_date) succeed in Native Sidebar mode while direct client
--    writes to booked_at remain strictly blocked.
DO $wire_cutover_sale_guard_booking_date$
BEGIN
  IF to_regprocedure('crm_external_private.guard_cutover_sale()') IS NOT NULL THEN
    EXECUTE $sale_guard_fn$
      CREATE OR REPLACE FUNCTION crm_external_private.guard_cutover_sale()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = ''
      AS $guard$
      DECLARE
        permit crm_external_private.sales_cutover_permits%ROWTYPE;
        source crm_external_private.prepared_booking_sales%ROWTYPE;
        baseline jsonb;
        allowed boolean := false;
        v_crm_role text := NULL;
        v_native_mode boolean := false;
        v_old_json jsonb := NULL;
        v_new_json jsonb := NULL;
      BEGIN
        IF TG_OP = 'TRUNCATE' THEN
          RAISE EXCEPTION 'EXTERNAL_CUTOVER_TRUNCATE_FORBIDDEN';
        END IF;

        v_old_json := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE pg_catalog.to_jsonb(OLD) END;
        v_new_json := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE pg_catalog.to_jsonb(NEW) END;

        IF pg_catalog.to_regprocedure('sales_recovery_private.row_allowed(text,text,jsonb,jsonb)') IS NOT NULL THEN
          EXECUTE 'SELECT sales_recovery_private.row_allowed($1,$2,$3,$4)' INTO allowed
            USING TG_TABLE_NAME, TG_OP, v_old_json, v_new_json;
          IF allowed IS TRUE THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
        END IF;

        IF pg_catalog.to_regprocedure('rental_source_retirement_private.sale_allowed(text,jsonb,jsonb)') IS NOT NULL THEN
          EXECUTE 'SELECT rental_source_retirement_private.sale_allowed($1,$2,$3)' INTO allowed
            USING TG_OP, v_old_json, v_new_json;
          IF allowed IS TRUE THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
        END IF;

        SELECT * INTO permit FROM crm_external_private.sales_cutover_permits
        WHERE transaction_id = pg_catalog.txid_current() AND backend_pid = pg_catalog.pg_backend_pid();

        IF permit.transaction_id IS NULL THEN
          -- Actively consume scoped Phase 2 transactional sale_tx_write_permits
          IF TG_OP IN ('INSERT', 'UPDATE')
             AND TG_TABLE_SCHEMA = 'public'
             AND TG_TABLE_NAME = 'sales'
             AND pg_catalog.to_regprocedure('sales_private.sale_tx_permit_allowed(text,jsonb,jsonb)') IS NOT NULL
             AND sales_private.sale_tx_permit_allowed(TG_OP, v_old_json, v_new_json) THEN
            RETURN NEW;
          END IF;

          -- Exact-row SECURITY DEFINER RPC permits (post-booking, forecast date, admin booking date)
          IF TG_OP = 'UPDATE' AND pg_catalog.to_regprocedure('sales_private.crm_post_booking_external_sale_allowed(jsonb,jsonb)') IS NOT NULL THEN
            EXECUTE 'SELECT sales_private.crm_post_booking_external_sale_allowed($1,$2)' INTO allowed
              USING v_old_json, v_new_json;
            IF allowed IS TRUE THEN RETURN NEW; END IF;
          END IF;

          -- Preserved Native Sidebar compatibility (exact Lead/plot identity, no imported fields or bypass permits)
          IF TG_OP IN ('INSERT', 'UPDATE') AND TG_TABLE_SCHEMA = 'public' AND TG_TABLE_NAME = 'sales'
             AND auth.uid() IS NOT NULL
             AND pg_catalog.to_regprocedure('public.crm_v2_role()') IS NOT NULL
             AND pg_catalog.to_regclass('public.crm_settings') IS NOT NULL THEN
            EXECUTE 'SELECT public.crm_v2_role()' INTO v_crm_role;
            EXECUTE 'SELECT NOT EXISTS(SELECT 1 FROM public.crm_settings WHERE central_intake_enabled OR booking_enabled OR post_booking_enabled)'
              INTO v_native_mode;
            IF v_crm_role IN ('sales', 'admin')
               AND v_native_mode
               AND NEW.lead_id IS NOT NULL AND NEW.plot_id IS NOT NULL
               AND NEW.project_interest_id IS NULL
               AND NULLIF(pg_catalog.btrim(COALESCE(v_new_json ->> 'external_booking_id', '')), '') IS NULL
               AND NULLIF(pg_catalog.btrim(COALESCE(v_new_json ->> 'external_source_stage', '')), '') IS NULL
               AND EXISTS (
                 SELECT 1 FROM public.leads l JOIN public.plots p ON p.id = NEW.plot_id
                 WHERE l.id = NEW.lead_id AND l.project_name = p.project_name
               ) THEN
              IF TG_OP = 'UPDATE' THEN
                IF OLD.lead_id IS NOT NULL AND OLD.project_interest_id IS NULL
                   AND NULLIF(pg_catalog.btrim(COALESCE(v_old_json ->> 'external_booking_id', '')), '') IS NULL
                   AND NULLIF(pg_catalog.btrim(COALESCE(v_old_json ->> 'external_source_stage', '')), '') IS NULL
                   AND (v_old_json - ARRAY['sale_price','land_office_price','bank_name','payment_method','contract_status','crm_stage',
                     'contracted_at','transferred_at','crm_handover_at','cancelled_at','cancellation_reason','cancellation_category',
                     'expected_transfer_date','updated_at'])
                     IS NOT DISTINCT FROM
                     (v_new_json - ARRAY['sale_price','land_office_price','bank_name','payment_method','contract_status','crm_stage',
                     'contracted_at','transferred_at','crm_handover_at','cancelled_at','cancellation_reason','cancellation_category',
                     'expected_transfer_date','updated_at']) THEN
                  RETURN NEW;
                END IF;
              ELSE
                PERFORM 1 FROM public.plots WHERE id = NEW.plot_id FOR UPDATE;
                IF NEW.contract_status = 'Reserved' AND NEW.crm_stage = 'booked'
                   AND NEW.payment_method IN ('cash', 'mortgage') AND NEW.sale_price >= 0 AND NEW.booking_amount >= 0
                   AND NOT EXISTS (
                     SELECT 1 FROM public.sales s
                     WHERE s.plot_id = NEW.plot_id
                       AND COALESCE(s.contract_status, '') NOT IN ('Cancelled', 'Rejected')
                   ) THEN
                  RETURN NEW;
                END IF;
              END IF;
              RAISE EXCEPTION 'NATIVE_SIDEBAR_IDENTITY_OR_FIELDS_FORBIDDEN';
            END IF;
          END IF;

          IF pg_catalog.to_regprocedure('sales_revision_private.allowed(text,jsonb,jsonb)') IS NOT NULL THEN
            EXECUTE 'SELECT sales_revision_private.allowed($1,$2,$3)' INTO allowed
              USING TG_OP, v_old_json, v_new_json;
            IF allowed IS TRUE THEN RETURN NEW; END IF;
          END IF;

          IF pg_catalog.to_regprocedure('crm_external_private.booking_sale_allowed(text,jsonb,jsonb)') IS NOT NULL THEN
            EXECUTE 'SELECT crm_external_private.booking_sale_allowed($1,$2,$3)' INTO allowed
              USING TG_OP, v_old_json, v_new_json;
            IF allowed IS TRUE THEN RETURN NEW; END IF;
          END IF;

          IF EXISTS (
            SELECT 1 FROM crm_external_private.sales_cutover_receipts c
            WHERE NOT EXISTS (SELECT 1 FROM crm_external_private.sales_rollback_receipts r WHERE r.batch_id = c.batch_id)
          ) THEN
            RAISE EXCEPTION 'EXTERNAL_CUTOVER_SALES_SEALED';
          END IF;

          IF TG_OP <> 'DELETE' AND (
            NULLIF(pg_catalog.btrim(COALESCE(v_new_json ->> 'external_booking_id', '')), '') IS NOT NULL
            OR NULLIF(pg_catalog.btrim(COALESCE(v_new_json ->> 'external_source_stage', '')), '') IS NOT NULL
            OR (TG_NARGS > 0 AND EXISTS (
              SELECT 1 FROM pg_catalog.jsonb_array_elements_text(TG_ARGV[0]::jsonb) k
              WHERE v_new_json -> k IS DISTINCT FROM 'null'::jsonb
            ))
          ) THEN
            RAISE EXCEPTION 'CRM_FOUNDATION_COLUMNS_SEALED';
          END IF;

          RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
        END IF;

        IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'EXTERNAL_CUTOVER_UPDATE_FORBIDDEN'; END IF;
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;

        IF permit.operation = 'rollback' THEN
          SELECT row_value INTO baseline FROM crm_external_private.sales_cutover_receipts r,
            LATERAL pg_catalog.jsonb_array_elements(r.before_sales) row_value
            WHERE r.batch_id = permit.batch_id AND row_value ->> 'id' = NEW.id::text;
          IF baseline IS NULL OR baseline IS DISTINCT FROM v_new_json THEN
            RAISE EXCEPTION 'EXTERNAL_CUTOVER_RESTORE_EVIDENCE_REQUIRED';
          END IF;
          RETURN NEW;
        END IF;

        SELECT * INTO source FROM crm_external_private.prepared_booking_sales
        WHERE id = NEW.external_booking_id AND batch_id = permit.batch_id;
        IF source.id IS NULL OR (source.payload ->> 'eligible_for_release_review')::boolean IS DISTINCT FROM true
           OR NEW.id IS DISTINCT FROM source.id OR NEW.external_source_stage IS DISTINCT FROM source.stage OR NEW.lead_id IS NOT NULL
           OR NEW.project_interest_id IS DISTINCT FROM (source.payload ->> 'interest_id')::uuid
           OR NEW.plot_id IS DISTINCT FROM source.plot_id OR NEW.crm_stage IS DISTINCT FROM source.stage
           OR NEW.sale_price IS DISTINCT FROM (source.payload ->> 'sale_price')::numeric
           OR NEW.booking_amount IS DISTINCT FROM (source.payload ->> 'deposit_amount')::numeric
           OR NEW.closing_sales_user_id IS DISTINCT FROM (source.payload ->> 'closing_sales_user_id')::uuid
           OR NEW.payment_method IS DISTINCT FROM (source.payload ->> 'payment_method')
           OR NEW.cancellation_reason IS DISTINCT FROM (source.payload ->> 'cancellation_reason')
           OR NEW.contract_status IS DISTINCT FROM (CASE source.stage WHEN 'booked' THEN 'Reserved' WHEN 'transferred' THEN 'Transferred' ELSE 'Cancelled' END)
           OR NEW.booking_route IS DISTINCT FROM 'legacy_import'
           OR NEW.booking_route_reason IS DISTINCT FROM 'External snapshot: ' || source.booking_key
           OR NEW.booking_round IS NOT NULL OR NEW.previous_sale_id IS NOT NULL
           OR NEW.booked_at IS NOT NULL OR NEW.cancelled_at IS NOT NULL
           OR NEW.contracted_at IS NOT NULL OR NEW.crm_handover_at IS NOT NULL
           OR NEW.list_price IS NOT NULL OR NEW.discount_amount IS NOT NULL
           OR NEW.bank_status IS NOT NULL OR NEW.bank_name IS NOT NULL OR NEW.land_office_price IS NOT NULL
           OR NEW.transferred_at IS NOT NULL OR NEW.expected_transfer_date IS NOT NULL
           OR NEW.legacy_cancellation_batch_id IS NOT NULL OR NEW.cancellation_category IS NOT NULL THEN
          RAISE EXCEPTION 'EXTERNAL_CUTOVER_SALE_EVIDENCE_REQUIRED';
        END IF;
        RETURN NEW;
      END;
      $guard$;
    $sale_guard_fn$;
    REVOKE ALL ON FUNCTION crm_external_private.guard_cutover_sale() FROM PUBLIC, anon, authenticated;
  END IF;
END;
$wire_cutover_sale_guard_booking_date$;

-- 2. Strict Admin-only RPC to update booking dates across sales.booked_at & leads.booking_date
CREATE OR REPLACE FUNCTION public.admin_update_booking_date(
  p_booking_date date,
  p_sale_id uuid DEFAULT NULL,
  p_lead_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_crm_role text;
  v_has_active_admin boolean := false;
  v_legacy_role text;
  v_sale public.sales%ROWTYPE;
  v_lead_id uuid := p_lead_id;
  v_found_lead_id uuid := NULL;
  v_booked_ts timestamptz;
  v_old_sale jsonb;
  v_new_sale jsonb;
BEGIN
  -- 1. Strict Admin-only authorization (never allow sales, owner, manager, or anon)
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'ADMIN_BOOKING_DATE_FORBIDDEN';
  END IF;

  IF to_regprocedure('public.crm_v2_role()') IS NOT NULL THEN
    v_crm_role := lower(btrim(COALESCE(public.crm_v2_role(), '')));
    IF v_crm_role <> 'admin' THEN
      RAISE EXCEPTION 'ADMIN_BOOKING_DATE_FORBIDDEN';
    END IF;

    IF to_regclass('sales_private.crm_user_roles') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM sales_private.crm_user_roles WHERE user_id = $1 AND is_active = true AND lower(btrim(role)) = ''admin'')'
        INTO v_has_active_admin USING v_actor_id;
      IF NOT v_has_active_admin THEN
        RAISE EXCEPTION 'ADMIN_BOOKING_DATE_FORBIDDEN';
      END IF;
    END IF;
  ELSIF to_regclass('public.users') IS NOT NULL THEN
    EXECUTE $q$
      SELECT lower(btrim(COALESCE(role, '')))
      FROM public.users
      WHERE id::text = $1::text
         OR (to_jsonb(users) ->> 'auth_user_id') = $1::text
      LIMIT 1
    $q$ INTO v_legacy_role USING v_actor_id;

    IF v_legacy_role IS DISTINCT FROM 'admin' THEN
      RAISE EXCEPTION 'ADMIN_BOOKING_DATE_FORBIDDEN';
    END IF;
  ELSE
    RAISE EXCEPTION 'ADMIN_BOOKING_DATE_FORBIDDEN';
  END IF;

  -- 2. Validate inputs
  IF p_booking_date IS NULL
     OR p_booking_date < DATE '1900-01-01'
     OR p_booking_date > DATE '9999-12-31' THEN
    RAISE EXCEPTION 'ADMIN_BOOKING_DATE_INVALID';
  END IF;

  IF p_sale_id IS NULL AND v_lead_id IS NULL THEN
    RAISE EXCEPTION 'ADMIN_BOOKING_TARGET_REQUIRED';
  END IF;

  -- Store at 05:00:00Z (= 12:00:00+07:00 noon Bangkok) so both UTC ISO prefix and Asia/Bangkok date resolve to p_booking_date
  v_booked_ts := (p_booking_date::timestamp + interval '5 hours') AT TIME ZONE 'UTC';

  -- 3. Lock target sale (if provided or linked by lead_id)
  IF p_sale_id IS NOT NULL THEN
    IF to_regprocedure('customer_source_membership_private.sale_member(uuid)') IS NOT NULL
       AND NOT customer_source_membership_private.sale_member(p_sale_id) THEN
      RAISE EXCEPTION 'CRM_SOURCE_RETIRED';
    END IF;

    SELECT * INTO v_sale
    FROM public.sales
    WHERE id = p_sale_id
    FOR UPDATE;

    IF v_sale.id IS NOT NULL AND v_lead_id IS NULL THEN
      v_lead_id := v_sale.lead_id;
    END IF;
  ELSIF v_lead_id IS NOT NULL THEN
    SELECT * INTO v_sale
    FROM public.sales
    WHERE lead_id = v_lead_id
    ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST
    LIMIT 1
    FOR UPDATE;
  END IF;

  -- Lock target lead (if provided or discovered from sale.lead_id)
  IF v_lead_id IS NOT NULL THEN
    SELECT id INTO v_found_lead_id
    FROM public.leads
    WHERE id = v_lead_id
    FOR UPDATE;
  END IF;

  IF v_sale.id IS NULL AND v_found_lead_id IS NULL THEN
    RAISE EXCEPTION 'ADMIN_BOOKING_TARGET_NOT_FOUND';
  END IF;

  -- 4. Update public.sales.booked_at through exact scoped write permits (supports active, transferred, and cancelled rows)
  IF v_sale.id IS NOT NULL AND v_sale.booked_at IS DISTINCT FROM v_booked_ts THEN
    v_old_sale := to_jsonb(v_sale);
    v_new_sale := v_old_sale || jsonb_build_object('booked_at', v_booked_ts);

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

    UPDATE public.sales
    SET booked_at = v_booked_ts
    WHERE id = v_sale.id;

    IF to_regclass('sales_private.booking_write_permits') IS NOT NULL THEN
      DELETE FROM sales_private.booking_write_permits
      WHERE transaction_id = txid_current() AND backend_pid = pg_backend_pid();
    END IF;

    IF to_regclass('sales_private.post_booking_external_write_permits') IS NOT NULL THEN
      DELETE FROM sales_private.post_booking_external_write_permits
      WHERE transaction_id = txid_current() AND backend_pid = pg_backend_pid();
    END IF;
  END IF;

  -- 5. Sync public.leads.booking_date (if linked lead exists)
  IF v_found_lead_id IS NOT NULL THEN
    UPDATE public.leads
    SET booking_date = v_booked_ts
    WHERE id = v_found_lead_id;
  END IF;

  RETURN jsonb_build_object(
    'sale_id', v_sale.id,
    'lead_id', v_found_lead_id,
    'booking_date', to_char(p_booking_date, 'YYYY-MM-DD'),
    'booked_at', v_booked_ts
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_booking_date(date, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_booking_date(date, uuid, uuid) TO authenticated;
