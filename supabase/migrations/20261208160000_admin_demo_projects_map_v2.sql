-- Upgrade isolated Admin Demo Projects sandbox to v2 layout format matching the
-- production MapVisualizer grid (`plot`, `road`, `park`, `fence-h`, `fence-v`,
-- `infra-h`, `infra-v`) plus sandbox-local plots, while keeping legacy v1 rows valid.
-- Also grants Admin-only DELETE (enforced by existing FORCE RLS policy).
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

DO $preflight$
BEGIN
  IF to_regclass('public.admin_demo_projects') IS NULL
    OR to_regprocedure('buildtrack_demo_private.valid_layout(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'DEMO_PROJECT_BASE_MIGRATION_REQUIRED';
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION buildtrack_demo_private.valid_layout(value jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = ''
AS $validation$
DECLARE
  cell jsonb;
  plot_item jsonb;
  identifiers text[] := ARRAY[]::text[];
  positions text[] := ARRAY[]::text[];
  plot_ids text[] := ARRAY[]::text[];
  position_key text;
  v_cols integer;
  v_rows integer;
  v_max_x integer;
  v_max_y integer;
  v_type text;
BEGIN
  IF value IS NULL OR jsonb_typeof(value) <> 'object'
    OR octet_length(value::text) > 2097152 THEN
    RETURN false;
  END IF;

  -- Legacy v1 rows remain readable/valid until cleaned up or migrated.
  IF value->'version' = '1'::jsonb THEN
    IF octet_length(value::text) > 1048576
      OR (SELECT count(*) FROM jsonb_object_keys(value)) <> 4
      OR value->'cols' IS DISTINCT FROM '24'::jsonb
      OR value->'rows' IS DISTINCT FROM '16'::jsonb
      OR jsonb_typeof(value->'cells') IS DISTINCT FROM 'array' THEN
      RETURN false;
    END IF;
    IF jsonb_array_length(value->'cells') > 3456 THEN RETURN false; END IF;
    FOR cell IN SELECT * FROM jsonb_array_elements(value->'cells') LOOP
      IF jsonb_typeof(cell) <> 'object'
        OR (SELECT count(*) FROM jsonb_object_keys(cell)) <> 4
        OR jsonb_typeof(cell->'id') IS DISTINCT FROM 'string'
        OR length(btrim(cell->>'id')) NOT BETWEEN 1 AND 100
        OR (cell->>'id') ~ '[[:cntrl:]]'
        OR jsonb_typeof(cell->'kind') IS DISTINCT FROM 'string'
        OR cell->>'kind' NOT IN ('plot','road','earthwork','fence','drainage','water','electric','pole','walkway')
        OR jsonb_typeof(cell->'x') IS DISTINCT FROM 'number'
        OR jsonb_typeof(cell->'y') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
      IF (cell->>'x')::numeric <> trunc((cell->>'x')::numeric)
        OR (cell->>'y')::numeric <> trunc((cell->>'y')::numeric)
        OR (cell->>'x')::numeric NOT BETWEEN 0 AND 23
        OR (cell->>'y')::numeric NOT BETWEEN 0 AND 15 THEN RETURN false; END IF;
      position_key := (cell->>'kind') || ':' || ((cell->>'x')::integer)::text || ':' || ((cell->>'y')::integer)::text;
      IF cell->>'id' = ANY(identifiers) OR position_key = ANY(positions) THEN RETURN false; END IF;
      identifiers := array_append(identifiers, cell->>'id');
      positions := array_append(positions, position_key);
    END LOOP;
    RETURN true;
  END IF;

  -- Version 2: matches production MapVisualizer (`mapGrid` + sandbox `plots`).
  IF value->'version' IS DISTINCT FROM '2'::jsonb
    OR (SELECT count(*) FROM jsonb_object_keys(value)) <> 5
    OR jsonb_typeof(value->'cols') IS DISTINCT FROM 'number'
    OR jsonb_typeof(value->'rows') IS DISTINCT FROM 'number'
    OR jsonb_typeof(value->'mapGrid') IS DISTINCT FROM 'array'
    OR jsonb_typeof(value->'plots') IS DISTINCT FROM 'array' THEN
    RETURN false;
  END IF;

  IF (value->>'cols')::numeric <> trunc((value->>'cols')::numeric)
    OR (value->>'rows')::numeric <> trunc((value->>'rows')::numeric) THEN
    RETURN false;
  END IF;

  v_cols := (value->>'cols')::integer;
  v_rows := (value->>'rows')::integer;
  IF v_cols NOT BETWEEN 4 AND 100 OR v_rows NOT BETWEEN 4 AND 80 THEN
    RETURN false;
  END IF;

  IF jsonb_array_length(value->'mapGrid') > 12000
    OR jsonb_array_length(value->'plots') > 500 THEN
    RETURN false;
  END IF;

  FOR plot_item IN SELECT * FROM jsonb_array_elements(value->'plots') LOOP
    IF jsonb_typeof(plot_item) <> 'object'
      OR jsonb_typeof(plot_item->'id') IS DISTINCT FROM 'string'
      OR length(btrim(plot_item->>'id')) NOT BETWEEN 1 AND 100
      OR (plot_item->>'id') ~ '[[:cntrl:]]'
      OR jsonb_typeof(plot_item->'plot_name') IS DISTINCT FROM 'string'
      OR length(btrim(plot_item->>'plot_name')) NOT BETWEEN 1 AND 100
      OR (plot_item->>'plot_name') ~ '[[:cntrl:]]' THEN
      RETURN false;
    END IF;
    IF plot_item->>'id' = ANY(plot_ids) THEN RETURN false; END IF;
    plot_ids := array_append(plot_ids, plot_item->>'id');
  END LOOP;

  FOR cell IN SELECT * FROM jsonb_array_elements(value->'mapGrid') LOOP
    IF jsonb_typeof(cell) <> 'object'
      OR jsonb_typeof(cell->'id') IS DISTINCT FROM 'string'
      OR length(btrim(cell->>'id')) NOT BETWEEN 1 AND 120
      OR (cell->>'id') ~ '[[:cntrl:]]'
      OR jsonb_typeof(cell->'type') IS DISTINCT FROM 'string'
      OR jsonb_typeof(cell->'x') IS DISTINCT FROM 'number'
      OR jsonb_typeof(cell->'y') IS DISTINCT FROM 'number' THEN
      RETURN false;
    END IF;

    v_type := cell->>'type';
    IF v_type NOT IN ('plot','road','park','fence-h','fence-v','infra-h','infra-v','sidewalk-h','sidewalk-v','drainage-h','drainage-v','manhole') THEN
      RETURN false;
    END IF;

    IF (cell->>'x')::numeric <> trunc((cell->>'x')::numeric)
      OR (cell->>'y')::numeric <> trunc((cell->>'y')::numeric) THEN
      RETURN false;
    END IF;

    IF v_type IN ('fence-h','fence-v','infra-h','infra-v','sidewalk-h','sidewalk-v','drainage-h','drainage-v','manhole') THEN
      v_max_x := v_cols;
      v_max_y := v_rows;
    ELSE
      v_max_x := v_cols - 1;
      v_max_y := v_rows - 1;
    END IF;

    IF (cell->>'x')::integer NOT BETWEEN 0 AND v_max_x
      OR (cell->>'y')::integer NOT BETWEEN 0 AND v_max_y THEN
      RETURN false;
    END IF;

    IF cell ? 'widthM' AND jsonb_typeof(cell->'widthM') <> 'null' THEN
      IF v_type NOT IN ('sidewalk-h','sidewalk-v')
        OR jsonb_typeof(cell->'widthM') <> 'number'
        OR (cell->>'widthM')::numeric NOT IN (0.85, 1.15) THEN
        RETURN false;
      END IF;
    END IF;

    IF cell ? 'pipeSpec' AND jsonb_typeof(cell->'pipeSpec') <> 'null' THEN
      IF v_type NOT IN ('drainage-h','drainage-v')
        OR jsonb_typeof(cell->'pipeSpec') <> 'string'
        OR cell->>'pipeSpec' NOT IN ('rcp-40-std','rcp-60-std','rcp-60-tis3') THEN
        RETURN false;
      END IF;
    END IF;

    IF cell ? 'manholeSpec' AND jsonb_typeof(cell->'manholeSpec') <> 'null' THEN
      IF v_type <> 'manhole'
        OR jsonb_typeof(cell->'manholeSpec') <> 'string'
        OR cell->>'manholeSpec' NOT IN ('mh-070','mh-080','wq-100') THEN
        RETURN false;
      END IF;
    END IF;

    IF cell ? 'spanDistanceM' AND jsonb_typeof(cell->'spanDistanceM') <> 'null' THEN
      IF v_type NOT IN ('drainage-h','drainage-v')
        OR jsonb_typeof(cell->'spanDistanceM') <> 'number'
        OR (cell->>'spanDistanceM')::numeric <= 0
        OR (cell->>'spanDistanceM')::numeric > 5000 THEN
        RETURN false;
      END IF;
    END IF;

    IF cell ? 'flowDir' AND jsonb_typeof(cell->'flowDir') <> 'null' THEN
      IF v_type NOT IN ('drainage-h','drainage-v')
        OR jsonb_typeof(cell->'flowDir') <> 'string'
        OR cell->>'flowDir' NOT IN ('forward','reverse') THEN
        RETURN false;
      END IF;
    END IF;

    IF cell ? 'plotId' AND jsonb_typeof(cell->'plotId') <> 'null' THEN
      IF jsonb_typeof(cell->'plotId') <> 'string'
        OR length(cell->>'plotId') > 100
        OR (cell->>'plotId') ~ '[[:cntrl:]]' THEN
        RETURN false;
      END IF;
    END IF;

    IF cell->>'id' = ANY(identifiers) THEN RETURN false; END IF;
    identifiers := array_append(identifiers, cell->>'id');
  END LOOP;

  RETURN true;
EXCEPTION WHEN invalid_parameter_value OR numeric_value_out_of_range OR invalid_text_representation THEN
  RETURN false;
END;
$validation$;

ALTER TABLE public.admin_demo_projects
  ALTER COLUMN layout_data SET DEFAULT '{"version":2,"cols":40,"rows":24,"mapGrid":[],"plots":[]}'::jsonb;

-- Allow verified Admins (enforced by admin_demo_projects_admin_only RLS policy) to delete sandbox projects.
GRANT DELETE ON public.admin_demo_projects TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
