-- ==============================================================================
-- BUILDTRACK: CONTRACTOR, EMPLOYER & CONTRACT MANAGEMENT SYSTEM MIGRATION
-- File: supabase/migrations/20261214_contractor_contract_management.sql
-- ==============================================================================
-- Non-destructive production migration.
-- Preserves all existing contractors (IDs, names, phones), assignments, defects,
-- projects, plots, and task_templates 100%.
-- NO DROP TABLE, NO TRUNCATE, NO deletion of production rows.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. AUTHORIZATION HELPERS (Admin, Procurement, Owner)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.bt_contract_actor_role()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_catalog
AS $$
DECLARE
  v_actor JSONB;
  v_role TEXT;
BEGIN
  -- 1) Prefer trusted actor function if installed and active
  IF to_regprocedure('public.app_current_actor()') IS NOT NULL THEN
    BEGIN
      v_actor := public.app_current_actor();
      v_role := NULLIF(BTRIM(v_actor ->> 'role'), '');
      IF v_role IS NOT NULL THEN
        RETURN v_role;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- Fall through to JWT metadata when legacy auth mode is active
      NULL;
    END;
  END IF;

  -- 2) Fallback to Supabase Auth JWT user_metadata.role (existing BuildTrack convention)
  v_role := NULLIF(BTRIM(auth.jwt() -> 'user_metadata' ->> 'role'), '');
  RETURN v_role;
END;
$$;

CREATE OR REPLACE FUNCTION public.bt_is_contract_manager()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_catalog
AS $$
  SELECT LOWER(COALESCE(public.bt_contract_actor_role(), '')) IN ('admin', 'procurement', 'owner');
$$;

REVOKE ALL ON FUNCTION public.bt_contract_actor_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bt_contract_actor_role() TO authenticated;
REVOKE ALL ON FUNCTION public.bt_is_contract_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bt_is_contract_manager() TO authenticated;

-- ==============================================================================
-- 2. DYNAMIC WORK TYPE GROUPS & WORK TYPES (Seeded from Section 7 + task_templates)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.contractor_work_type_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.contractor_work_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.contractor_work_type_groups(id) ON DELETE RESTRICT,
  code TEXT,
  display_name TEXT NOT NULL UNIQUE,
  contract_work_name TEXT NOT NULL,
  contract_title TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_work_type_names_nonempty CHECK (
    LENGTH(BTRIM(display_name)) > 0
    AND LENGTH(BTRIM(contract_work_name)) > 0
    AND LENGTH(BTRIM(contract_title)) > 0
  )
);

CREATE INDEX IF NOT EXISTS idx_contractor_work_types_group ON public.contractor_work_types(group_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_contractor_work_types_active ON public.contractor_work_types(is_active, sort_order);

CREATE TABLE IF NOT EXISTS public.contractor_work_type_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  work_type_id UUID NOT NULL REFERENCES public.contractor_work_types(id) ON DELETE CASCADE,
  task_template_id UUID REFERENCES public.task_templates(id) ON DELETE CASCADE,
  task_name_pattern TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_mapping_target CHECK (task_template_id IS NOT NULL OR NULLIF(BTRIM(task_name_pattern), '') IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_work_type_mappings_wt ON public.contractor_work_type_mappings(work_type_id);
CREATE INDEX IF NOT EXISTS idx_work_type_mappings_tt ON public.contractor_work_type_mappings(task_template_id);

-- ==============================================================================
-- 3. EMPLOYER REGISTRY (นายจ้างของช่าง — คู่สัญญาฝ่ายผู้รับจ้าง)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.contractor_employers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prefix TEXT NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  phone TEXT,
  house_no TEXT NOT NULL,
  moo TEXT,
  village TEXT,
  soi TEXT,
  road TEXT,
  subdistrict TEXT NOT NULL,
  district TEXT NOT NULL,
  province TEXT NOT NULL,
  postal_code TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_employer_required_fields CHECK (
    LENGTH(BTRIM(prefix)) > 0
    AND LENGTH(BTRIM(first_name)) > 0
    AND LENGTH(BTRIM(last_name)) > 0
    AND LENGTH(BTRIM(house_no)) > 0
    AND LENGTH(BTRIM(subdistrict)) > 0
    AND LENGTH(BTRIM(district)) > 0
    AND LENGTH(BTRIM(province)) > 0
  )
);

CREATE INDEX IF NOT EXISTS idx_contractor_employers_name ON public.contractor_employers(LOWER(first_name), LOWER(last_name));
CREATE INDEX IF NOT EXISTS idx_contractor_employers_phone ON public.contractor_employers(phone);
CREATE INDEX IF NOT EXISTS idx_contractor_employers_active ON public.contractor_employers(is_active);

CREATE TABLE IF NOT EXISTS public.employer_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employer_id UUID NOT NULL REFERENCES public.contractor_employers(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('id_doc', 'employer_doc', 'other')),
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL CHECK (file_size > 0),
  uploaded_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_employer_documents_employer ON public.employer_documents(employer_id);

-- ==============================================================================
-- 4. EXTEND EXISTING `public.contractors` TABLE (PRESERVE ALL LEGACY DATA)
-- ==============================================================================

ALTER TABLE public.contractors
  ADD COLUMN IF NOT EXISTS is_legacy BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS primary_work_type_id UUID REFERENCES public.contractor_work_types(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS current_employer_id UUID REFERENCES public.contractor_employers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deactivated_by TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_contractors_status' AND conrelid = 'public.contractors'::regclass
  ) THEN
    ALTER TABLE public.contractors
      ADD CONSTRAINT chk_contractors_status CHECK (status IN ('pending_contract', 'active', 'inactive'));
  END IF;
END $$;

-- Backfill ALL pre-existing contractors as legacy & active (never deactivate existing workers!)
UPDATE public.contractors
SET is_legacy = true,
    status = 'active',
    updated_at = COALESCE(updated_at, NOW())
WHERE is_legacy = false
  AND status = 'active'
  AND NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'contractor_contracts'
  );

CREATE INDEX IF NOT EXISTS idx_contractors_status ON public.contractors(status);
CREATE INDEX IF NOT EXISTS idx_contractors_employer ON public.contractors(current_employer_id);
CREATE INDEX IF NOT EXISTS idx_contractors_work_type ON public.contractors(primary_work_type_id);

-- Optional additive FK on plot_task_assignments (leaves contractor_name/contractor_phone untouched!)
ALTER TABLE public.plot_task_assignments
  ADD COLUMN IF NOT EXISTS contractor_id BIGINT REFERENCES public.contractors(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_pta_contractor_id ON public.plot_task_assignments(contractor_id);

-- Employer-Worker relationship history (changing employer preserves past contract history)
CREATE TABLE IF NOT EXISTS public.contractor_employer_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contractor_id BIGINT NOT NULL REFERENCES public.contractors(id) ON DELETE RESTRICT,
  employer_id UUID NOT NULL REFERENCES public.contractor_employers(id) ON DELETE RESTRICT,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_to TIMESTAMPTZ,
  change_reason TEXT,
  changed_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contractor_emp_hist_contractor ON public.contractor_employer_history(contractor_id, effective_from DESC);
CREATE INDEX IF NOT EXISTS idx_contractor_emp_hist_employer ON public.contractor_employer_history(employer_id);

-- ==============================================================================
-- 5. PROJECT CONTRACT PROFILES, LAND DEEDS & VERSIONED DOCUMENTS
--    (Links to real `public.projects(name)` PK!)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.project_contract_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name TEXT NOT NULL UNIQUE REFERENCES public.projects(name) ON UPDATE CASCADE ON DELETE RESTRICT,
  contract_project_name TEXT NOT NULL,
  address_no TEXT,
  moo TEXT,
  subdistrict TEXT NOT NULL,
  district TEXT NOT NULL,
  province TEXT NOT NULL,
  postal_code TEXT,
  default_contract_location TEXT NOT NULL DEFAULT 'ณ สำนักงานโครงการ',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.project_land_deeds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name TEXT NOT NULL REFERENCES public.projects(name) ON UPDATE CASCADE ON DELETE RESTRICT,
  deed_number TEXT NOT NULL,
  land_number TEXT,
  survey_page TEXT,
  location_detail TEXT,
  related_plot_ids TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_project_deed_number UNIQUE (project_name, deed_number)
);

CREATE INDEX IF NOT EXISTS idx_project_land_deeds_project ON public.project_land_deeds(project_name, is_active);

CREATE TABLE IF NOT EXISTS public.project_contract_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name TEXT NOT NULL REFERENCES public.projects(name) ON UPDATE CASCADE ON DELETE RESTRICT,
  land_deed_id UUID REFERENCES public.project_land_deeds(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'land_deed',
      'site_plan',
      'house_plan',
      'construction_std',
      'material_spec',
      'work_procedure',
      'quotation',
      'other'
    )
  ),
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1 CHECK (version_number >= 1),
  parent_document_id UUID REFERENCES public.project_contract_documents(id) ON DELETE SET NULL,
  is_current BOOLEAN NOT NULL DEFAULT true,
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL CHECK (file_size > 0),
  sha256_hash TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  uploaded_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_contract_docs_project ON public.project_contract_documents(project_name, is_current, sort_order);
CREATE INDEX IF NOT EXISTS idx_project_contract_docs_deed ON public.project_contract_documents(land_deed_id);

-- ==============================================================================
-- 6. CONTRACT TEMPLATES, CONCURRENT SEQUENCE, DRAFTS, CONTRACTS & AUDIT TRAIL
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.contract_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  current_version INTEGER NOT NULL DEFAULT 1,
  locked_company_info JSONB NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.contract_number_sequences (
  be_year INTEGER PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.next_contract_number(p_be_year INTEGER)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_seq INTEGER;
BEGIN
  IF p_be_year IS NULL OR p_be_year < 2500 OR p_be_year > 3000 THEN
    RAISE EXCEPTION 'INVALID_BE_YEAR';
  END IF;

  INSERT INTO public.contract_number_sequences (be_year, last_seq, updated_at)
  VALUES (p_be_year, 1, NOW())
  ON CONFLICT (be_year)
  DO UPDATE SET
    last_seq = public.contract_number_sequences.last_seq + 1,
    updated_at = NOW()
  RETURNING last_seq INTO v_seq;

  RETURN FORMAT('BT-%s-%s', p_be_year, LPAD(v_seq::TEXT, 5, '0'));
END;
$$;

REVOKE ALL ON FUNCTION public.next_contract_number(INTEGER) FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.contract_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_type TEXT NOT NULL CHECK (flow_type IN ('new_contractor', 'existing_contractor', 'additional_contract')),
  contractor_id BIGINT REFERENCES public.contractors(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  current_step INTEGER NOT NULL DEFAULT 1 CHECK (current_step BETWEEN 1 AND 6),
  payload JSONB NOT NULL DEFAULT '{}'::JSONB,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalizing', 'finalized', 'abandoned')),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contract_drafts_status ON public.contract_drafts(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_contract_drafts_contractor ON public.contract_drafts(contractor_id);

CREATE TABLE IF NOT EXISTS public.contractor_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_number TEXT NOT NULL UNIQUE,
  contractor_id BIGINT NOT NULL REFERENCES public.contractors(id) ON DELETE RESTRICT,
  employer_id UUID NOT NULL REFERENCES public.contractor_employers(id) ON DELETE RESTRICT,
  project_name TEXT NOT NULL REFERENCES public.projects(name) ON UPDATE CASCADE ON DELETE RESTRICT,
  plot_ids TEXT[] NOT NULL DEFAULT '{}',
  work_type_id UUID NOT NULL REFERENCES public.contractor_work_types(id) ON DELETE RESTRICT,
  template_key TEXT NOT NULL DEFAULT 'buildtrack-master-17-clauses',
  template_version INTEGER NOT NULL DEFAULT 1,
  version_number INTEGER NOT NULL DEFAULT 1 CHECK (version_number >= 1),
  parent_contract_id UUID REFERENCES public.contractor_contracts(id) ON DELETE SET NULL,
  contract_date DATE NOT NULL,
  contract_location TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  duration_days INTEGER NOT NULL CHECK (duration_days >= 1),
  actual_signed_date DATE,
  signed_at TIMESTAMPTZ,
  signed_uploaded_by TEXT,
  status TEXT NOT NULL DEFAULT 'pending_signature' CHECK (
    status IN ('pending_signature', 'signed', 'completed', 'cancelled')
  ),
  cancel_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  cancelled_by TEXT,
  snapshot_data JSONB NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_contract_dates_order CHECK (end_date >= start_date),
  CONSTRAINT chk_contract_duration_matches CHECK (duration_days = (end_date - start_date) + 1),
  CONSTRAINT chk_contract_cancel_reason CHECK (status <> 'cancelled' OR NULLIF(BTRIM(cancel_reason), '') IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_contractor_contracts_contractor ON public.contractor_contracts(contractor_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_contractor_contracts_employer ON public.contractor_contracts(employer_id);
CREATE INDEX IF NOT EXISTS idx_contractor_contracts_project ON public.contractor_contracts(project_name);
CREATE INDEX IF NOT EXISTS idx_contractor_contracts_status ON public.contractor_contracts(status, end_date);
CREATE INDEX IF NOT EXISTS idx_contractor_contracts_work_type ON public.contractor_contracts(work_type_id);

CREATE TABLE IF NOT EXISTS public.contract_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES public.contractor_contracts(id) ON DELETE RESTRICT,
  doc_kind TEXT NOT NULL CHECK (
    doc_kind IN ('generated_docx', 'generated_pdf', 'bundled_pdf', 'signed_pdf', 'amended_doc')
  ),
  version_number INTEGER NOT NULL DEFAULT 1 CHECK (version_number >= 1),
  file_name TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL CHECK (file_size > 0),
  sha256_hash TEXT,
  is_immutable BOOLEAN NOT NULL DEFAULT true,
  uploaded_by TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contract_documents_contract ON public.contract_documents(contract_id, doc_kind, version_number DESC);

CREATE TABLE IF NOT EXISTS public.contract_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES public.contractor_contracts(id) ON DELETE CASCADE,
  project_document_id UUID REFERENCES public.project_contract_documents(id) ON DELETE SET NULL,
  land_deed_id UUID REFERENCES public.project_land_deeds(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  document_snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contract_attachments_contract ON public.contract_attachments(contract_id, sort_order);

CREATE TABLE IF NOT EXISTS public.contract_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID REFERENCES public.contractor_contracts(id) ON DELETE SET NULL,
  contractor_id BIGINT REFERENCES public.contractors(id) ON DELETE SET NULL,
  employer_id UUID REFERENCES public.contractor_employers(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  actor_username TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contract_activity_logs_contract ON public.contract_activity_logs(contract_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contract_activity_logs_contractor ON public.contract_activity_logs(contractor_id, created_at DESC);

-- ==============================================================================
-- 7. INTEGRITY & IMMUTABILITY TRIGGERS (DB-LEVEL ENFORCEMENT)
-- ==============================================================================

-- 7.1 Enforce: new contractors CANNOT be created bypassing contract issuance RPC,
--     and contractors with contract history cannot be hard-deleted.
CREATE OR REPLACE FUNCTION public.trg_contractors_contract_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF current_setting('app.allow_contractor_contract_rpc', true) IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'CONTRACT_REQUIRED_FOR_NEW_CONTRACTOR: การเพิ่มช่างใหม่ต้องดำเนินการผ่านขั้นตอนสร้างสัญญาจ้างช่างให้สำเร็จก่อน';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.contractor_contracts WHERE contractor_id = OLD.id) THEN
      RAISE EXCEPTION USING
        ERRCODE = '23503',
        MESSAGE = 'CONTRACTOR_HAS_CONTRACTS: ไม่สามารถลบช่างที่มีประวัติสัญญาแล้วได้ กรุณาใช้การปิดการใช้งานแทน';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.is_legacy = false AND NEW.status = 'active' AND OLD.status = 'pending_contract' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.contractor_contracts
        WHERE contractor_id = NEW.id AND status IN ('pending_signature', 'signed', 'completed')
      ) THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'CONTRACT_REQUIRED_TO_ACTIVATE_CONTRACTOR';
      END IF;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_contractors_contract_guard ON public.contractors;
CREATE TRIGGER trg_contractors_contract_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.contractors
FOR EACH ROW
EXECUTE FUNCTION public.trg_contractors_contract_guard();

-- 7.2 Enforce: immutable contract snapshots & immutable/signed documents cannot be overwritten
CREATE OR REPLACE FUNCTION public.trg_contract_snapshot_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.snapshot_data IS DISTINCT FROM OLD.snapshot_data
     OR NEW.contract_number IS DISTINCT FROM OLD.contract_number
     OR NEW.contractor_id IS DISTINCT FROM OLD.contractor_id
     OR NEW.employer_id IS DISTINCT FROM OLD.employer_id
     OR NEW.project_name IS DISTINCT FROM OLD.project_name
     OR NEW.work_type_id IS DISTINCT FROM OLD.work_type_id THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'CONTRACT_SNAPSHOT_IMMUTABLE: ข้อมูลหลักและ Snapshot ของสัญญาที่ออกแล้วไม่สามารถแก้ไขทับได้';
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_contract_snapshot_immutable ON public.contractor_contracts;
CREATE TRIGGER trg_contract_snapshot_immutable
BEFORE UPDATE ON public.contractor_contracts
FOR EACH ROW
EXECUTE FUNCTION public.trg_contract_snapshot_immutable();

CREATE OR REPLACE FUNCTION public.trg_contract_documents_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.is_immutable = true OR OLD.doc_kind = 'signed_pdf') THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'SIGNED_OR_ISSUED_DOCUMENT_IMMUTABLE: ห้ามแก้ไขทับเอกสารสัญญาที่ออกแล้วหรือเอกสารที่ลงนามแล้ว';
  END IF;
  IF TG_OP = 'DELETE' AND (OLD.is_immutable = true OR OLD.doc_kind = 'signed_pdf') THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'SIGNED_OR_ISSUED_DOCUMENT_IMMUTABLE: ห้ามลบเอกสารสัญญาที่ออกแล้วหรือเอกสารที่ลงนามแล้ว';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_contract_documents_immutable ON public.contract_documents;
CREATE TRIGGER trg_contract_documents_immutable
BEFORE UPDATE OR DELETE ON public.contract_documents
FOR EACH ROW
EXECUTE FUNCTION public.trg_contract_documents_immutable();

-- ==============================================================================
-- 8. ATOMIC RPC: FINALIZE CONTRACT & ACTIVATE CONTRACTOR (IDEMPOTENT)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.finalize_contractor_contract(
  p_flow_type TEXT,
  p_idempotency_key TEXT,
  p_draft_id UUID,
  p_contractor_id BIGINT,
  p_worker_name TEXT,
  p_worker_phone TEXT,
  p_worker_notes TEXT,
  p_employer_id UUID,
  p_project_name TEXT,
  p_plot_ids TEXT[],
  p_work_type_id UUID,
  p_contract_date DATE,
  p_contract_location TEXT,
  p_start_date DATE,
  p_end_date DATE,
  p_duration_days INTEGER,
  p_be_year INTEGER,
  p_parent_contract_id UUID,
  p_snapshot_data JSONB,
  p_documents JSONB,
  p_attachments JSONB,
  p_actor_username TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_catalog
AS $$
DECLARE
  v_role TEXT;
  v_existing RECORD;
  v_contractor_id BIGINT;
  v_prev_employer_id UUID;
  v_contract_number TEXT;
  v_contract_id UUID;
  v_version_number INTEGER := 1;
  v_doc JSONB;
  v_att JSONB;
BEGIN
  -- 1. Strict authorization check
  v_role := COALESCE(public.bt_contract_actor_role(), '');
  IF LOWER(v_role) NOT IN ('admin', 'procurement', 'owner') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'FORBIDDEN_CONTRACT_MANAGER_REQUIRED';
  END IF;

  IF NULLIF(BTRIM(p_idempotency_key), '') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  -- 2. Idempotency check (retry-safe & multi-tab safe)
  SELECT id, contract_number, contractor_id
  INTO v_existing
  FROM public.contractor_contracts
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'contract_id', v_existing.id,
      'contract_number', v_existing.contract_number,
      'contractor_id', v_existing.contractor_id,
      'idempotent_hit', true
    );
  END IF;

  -- 3. Validate core references & dates
  IF p_end_date < p_start_date OR p_duration_days <> ((p_end_date - p_start_date) + 1) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_CONTRACT_DATE_RANGE';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.contractor_employers WHERE id = p_employer_id) THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'EMPLOYER_NOT_FOUND';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.projects WHERE name = p_project_name) THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'PROJECT_NOT_FOUND';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.contractor_work_types WHERE id = p_work_type_id) THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'WORK_TYPE_NOT_FOUND';
  END IF;

  -- 4. Unlock contractor insert guard strictly for this transaction
  PERFORM set_config('app.allow_contractor_contract_rpc', 'true', true);

  IF p_flow_type = 'new_contractor' THEN
    IF NULLIF(BTRIM(p_worker_name), '') IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'WORKER_NAME_REQUIRED';
    END IF;

    INSERT INTO public.contractors (
      name, phone, is_legacy, status, primary_work_type_id, current_employer_id, notes, updated_at
    )
    VALUES (
      BTRIM(p_worker_name),
      NULLIF(BTRIM(p_worker_phone), ''),
      false,
      'active',
      p_work_type_id,
      p_employer_id,
      NULLIF(BTRIM(p_worker_notes), ''),
      NOW()
    )
    RETURNING id INTO v_contractor_id;

    INSERT INTO public.contractor_employer_history (
      contractor_id, employer_id, effective_from, change_reason, changed_by
    )
    VALUES (
      v_contractor_id, p_employer_id, NOW(), 'เพิ่มช่างใหม่พร้อมออกสัญญาจ้างช่าง', p_actor_username
    );
  ELSE
    IF p_contractor_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EXISTING_CONTRACTOR_ID_REQUIRED';
    END IF;

    SELECT id, current_employer_id
    INTO v_contractor_id, v_prev_employer_id
    FROM public.contractors
    WHERE id = p_contractor_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'CONTRACTOR_NOT_FOUND';
    END IF;

    UPDATE public.contractors
    SET status = 'active',
        primary_work_type_id = COALESCE(primary_work_type_id, p_work_type_id),
        current_employer_id = p_employer_id,
        updated_at = NOW()
    WHERE id = v_contractor_id;

    IF v_prev_employer_id IS DISTINCT FROM p_employer_id THEN
      UPDATE public.contractor_employer_history
      SET effective_to = NOW()
      WHERE contractor_id = v_contractor_id AND effective_to IS NULL;

      INSERT INTO public.contractor_employer_history (
        contractor_id, employer_id, effective_from, change_reason, changed_by
      )
      VALUES (
        v_contractor_id, p_employer_id, NOW(), 'อัปเดตนายจ้างจากการออกสัญญาจ้างช่าง', p_actor_username
      );
    END IF;
  END IF;

  -- 5. Compute version if derived from a parent contract
  IF p_parent_contract_id IS NOT NULL THEN
    SELECT COALESCE(version_number, 1) + 1
    INTO v_version_number
    FROM public.contractor_contracts
    WHERE id = p_parent_contract_id;
    v_version_number := COALESCE(v_version_number, 1);
  END IF;

  -- 6. Generate concurrent-safe contract number (BT-YYYY-NNNNN)
  v_contract_number := public.next_contract_number(p_be_year);

  -- 7. Insert immutable contract record with snapshot
  INSERT INTO public.contractor_contracts (
    contract_number,
    contractor_id,
    employer_id,
    project_name,
    plot_ids,
    work_type_id,
    template_key,
    template_version,
    version_number,
    parent_contract_id,
    contract_date,
    contract_location,
    start_date,
    end_date,
    duration_days,
    status,
    snapshot_data,
    idempotency_key,
    created_by,
    issued_at
  )
  VALUES (
    v_contract_number,
    v_contractor_id,
    p_employer_id,
    p_project_name,
    COALESCE(p_plot_ids, '{}'),
    p_work_type_id,
    'buildtrack-master-17-clauses',
    1,
    v_version_number,
    p_parent_contract_id,
    p_contract_date,
    BTRIM(p_contract_location),
    p_start_date,
    p_end_date,
    p_duration_days,
    'pending_signature',
    jsonb_set(p_snapshot_data, '{worker,contractor_id}', to_jsonb(v_contractor_id), true),
    p_idempotency_key,
    p_actor_username,
    NOW()
  )
  RETURNING id INTO v_contract_id;

  -- 8. Insert generated contract files (.docx, .pdf, bundled .pdf)
  FOR v_doc IN SELECT * FROM jsonb_array_elements(COALESCE(p_documents, '[]'::JSONB)) LOOP
    INSERT INTO public.contract_documents (
      contract_id, doc_kind, version_number, file_name, storage_path,
      mime_type, file_size, sha256_hash, is_immutable, uploaded_by
    )
    VALUES (
      v_contract_id,
      v_doc ->> 'doc_kind',
      COALESCE((v_doc ->> 'version_number')::INTEGER, 1),
      v_doc ->> 'file_name',
      v_doc ->> 'storage_path',
      v_doc ->> 'mime_type',
      (v_doc ->> 'file_size')::BIGINT,
      v_doc ->> 'sha256_hash',
      true,
      p_actor_username
    );
  END LOOP;

  -- 9. Insert immutable attachment snapshots
  FOR v_att IN SELECT * FROM jsonb_array_elements(COALESCE(p_attachments, '[]'::JSONB)) LOOP
    INSERT INTO public.contract_attachments (
      contract_id, project_document_id, land_deed_id, sort_order, document_snapshot
    )
    VALUES (
      v_contract_id,
      NULLIF(v_att ->> 'project_document_id', '')::UUID,
      NULLIF(v_att ->> 'land_deed_id', '')::UUID,
      COALESCE((v_att ->> 'sort_order')::INTEGER, 0),
      v_att
    );
  END LOOP;

  -- 10. Mark draft finalized if applicable
  IF p_draft_id IS NOT NULL THEN
    UPDATE public.contract_drafts
    SET status = 'finalized',
        contractor_id = v_contractor_id,
        updated_at = NOW()
    WHERE id = p_draft_id;
  END IF;

  -- 11. Audit trail
  INSERT INTO public.contract_activity_logs (
    contract_id, contractor_id, employer_id, action, actor_username, actor_role, details
  )
  VALUES (
    v_contract_id,
    v_contractor_id,
    p_employer_id,
    CASE WHEN p_flow_type = 'new_contractor' THEN 'CONTRACT_ISSUED_NEW_CONTRACTOR'
         WHEN p_flow_type = 'existing_contractor' THEN 'CONTRACT_ISSUED_LEGACY_CONTRACTOR'
         ELSE 'CONTRACT_ISSUED_ADDITIONAL' END,
    p_actor_username,
    v_role,
    jsonb_build_object(
      'contract_number', v_contract_number,
      'project_name', p_project_name,
      'work_type_id', p_work_type_id,
      'version_number', v_version_number
    )
  );

  RETURN jsonb_build_object(
    'contract_id', v_contract_id,
    'contract_number', v_contract_number,
    'contractor_id', v_contractor_id,
    'idempotent_hit', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_contractor_contract(
  TEXT, TEXT, UUID, BIGINT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT[], UUID, DATE, TEXT, DATE, DATE, INTEGER, INTEGER, UUID, JSONB, JSONB, JSONB, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_contractor_contract(
  TEXT, TEXT, UUID, BIGINT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT[], UUID, DATE, TEXT, DATE, DATE, INTEGER, INTEGER, UUID, JSONB, JSONB, JSONB, TEXT
) TO authenticated;

-- ==============================================================================
-- 9. ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================

-- 9.1 Public `contractors` table:
--     Operational workers remain readable by all authenticated roles (Foreman, SE, QC, etc.)
--     Write/Update allowed for Admin, Procurement, Owner (direct INSERT blocked by trigger above)
ALTER TABLE public.contractors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow auth all contractors" ON public.contractors;
DROP POLICY IF EXISTS "Allow admin write contractors" ON public.contractors;
DROP POLICY IF EXISTS "Allow read contractors" ON public.contractors;
DROP POLICY IF EXISTS "bt_contractors_select_authenticated" ON public.contractors;
DROP POLICY IF EXISTS "bt_contractors_update_managers" ON public.contractors;
DROP POLICY IF EXISTS "bt_contractors_delete_managers" ON public.contractors;

CREATE POLICY "bt_contractors_select_authenticated"
  ON public.contractors FOR SELECT TO authenticated
  USING (status <> 'pending_contract' OR public.bt_is_contract_manager());

CREATE POLICY "bt_contractors_update_managers"
  ON public.contractors FOR UPDATE TO authenticated
  USING (public.bt_is_contract_manager())
  WITH CHECK (public.bt_is_contract_manager());

CREATE POLICY "bt_contractors_delete_managers"
  ON public.contractors FOR DELETE TO authenticated
  USING (public.bt_is_contract_manager());

-- 9.2 Sensitive Contract, Employer, Land Deed & Document Tables:
--     Strictly restricted to Admin, Procurement, Owner!
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'contractor_work_type_groups',
    'contractor_work_types',
    'contractor_work_type_mappings',
    'contractor_employers',
    'employer_documents',
    'contractor_employer_history',
    'project_contract_profiles',
    'project_land_deeds',
    'project_contract_documents',
    'contract_templates',
    'contract_number_sequences',
    'contract_drafts',
    'contractor_contracts',
    'contract_documents',
    'contract_attachments',
    'contract_activity_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "bt_managers_all_%s" ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "bt_managers_all_%s" ON public.%I FOR ALL TO authenticated USING (public.bt_is_contract_manager()) WITH CHECK (public.bt_is_contract_manager())',
      tbl, tbl
    );
  END LOOP;
END $$;

-- ==============================================================================
-- 10. PRIVATE SUPABASE STORAGE BUCKET & STORAGE POLICIES
-- ==============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'contractor-contracts-private',
  'contractor-contracts-private',
  false,
  15728640,
  ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "bt_contracts_storage_select" ON storage.objects;
DROP POLICY IF EXISTS "bt_contracts_storage_insert" ON storage.objects;
DROP POLICY IF EXISTS "bt_contracts_storage_update" ON storage.objects;
DROP POLICY IF EXISTS "bt_contracts_storage_delete" ON storage.objects;

CREATE POLICY "bt_contracts_storage_select"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'contractor-contracts-private' AND public.bt_is_contract_manager());

CREATE POLICY "bt_contracts_storage_insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'contractor-contracts-private' AND public.bt_is_contract_manager());

CREATE POLICY "bt_contracts_storage_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'contractor-contracts-private' AND public.bt_is_contract_manager())
  WITH CHECK (bucket_id = 'contractor-contracts-private' AND public.bt_is_contract_manager());

CREATE POLICY "bt_contracts_storage_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'contractor-contracts-private' AND public.bt_is_contract_manager());

-- ==============================================================================
-- 11. SEED MASTER TEMPLATE METADATA & 7 GROUPS / 60 INITIAL WORK TYPES
-- ==============================================================================

INSERT INTO public.contract_templates (template_key, name, current_version, locked_company_info, is_active)
VALUES (
  'buildtrack-master-17-clauses',
  'สัญญาจ้างช่างมาตรฐาน BuildTrack (17 ข้อ ต้นฉบับ)',
  1,
  jsonb_build_object(
    'legal_name', 'บริษัท สมสมัยพร็อพเพอร์ตี้ จำกัด',
    'authorized_signatory', 'นายกษิเดช  สมมิตร',
    'address', 'บ้านเลขที่  51 หมู่ที่ 1 ตำบลสันทรายหลวง อำเภอสันทราย จังหวัดเชียงใหม่',
    'signature_display_name', 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด โดยนายกษิเดช สมมิตร'
  ),
  true
)
ON CONFLICT (template_key) DO NOTHING;

-- Seed 7 Work Type Groups
INSERT INTO public.contractor_work_type_groups (name, sort_order) VALUES
  ('งานเตรียมพื้นที่และฐานราก', 1),
  ('งานโครงสร้าง', 2),
  ('งานหลังคา', 3),
  ('งานสถาปัตยกรรม', 4),
  ('งานระบบ', 5),
  ('งานภายนอกและสาธารณูปโภค', 6),
  ('งานตกแต่งและส่งมอบ', 7)
ON CONFLICT (name) DO NOTHING;

-- Seed 60 Initial Work Types (58 from Section 7 + 2 verified from BuildTrack task_templates)
WITH seed(grp, code, display_name, work_name, title, ord) AS (
  VALUES
    -- กลุ่ม 1 งานเตรียมพื้นที่และฐานราก
    ('งานเตรียมพื้นที่และฐานราก', '01', 'ช่างสำรวจและวางผัง', 'งานสำรวจและวางผัง', 'สัญญาจ้างงานสำรวจและวางผัง', 1),
    ('งานเตรียมพื้นที่และฐานราก', '02', 'ช่างปรับพื้นที่และถมดิน', 'งานปรับพื้นที่และถมดิน', 'สัญญาจ้างงานปรับพื้นที่และถมดิน', 2),
    ('งานเตรียมพื้นที่และฐานราก', '03', 'ช่างขุดดิน', 'งานขุดดิน', 'สัญญาจ้างงานขุดดิน', 3),
    ('งานเตรียมพื้นที่และฐานราก', '04', 'ช่างเสาเข็ม', 'งานเสาเข็ม', 'สัญญาจ้างงานเสาเข็ม', 4),
    ('งานเตรียมพื้นที่และฐานราก', '05', 'ช่างฐานราก', 'งานฐานราก', 'สัญญาจ้างงานฐานราก', 5),
    -- กลุ่ม 2 งานโครงสร้าง
    ('งานโครงสร้าง', '06', 'ช่างโครงสร้าง', 'งานโครงสร้าง', 'สัญญาจ้างงานโครงสร้าง', 6),
    ('งานโครงสร้าง', '07', 'ช่างไม้แบบ', 'งานไม้แบบ', 'สัญญาจ้างงานไม้แบบ', 7),
    ('งานโครงสร้าง', '08', 'ช่างผูกเหล็ก', 'งานผูกเหล็ก', 'สัญญาจ้างงานผูกเหล็ก', 8),
    ('งานโครงสร้าง', '09', 'ช่างเทคอนกรีต', 'งานเทคอนกรีต', 'สัญญาจ้างงานเทคอนกรีต', 9),
    ('งานโครงสร้าง', '10', 'ช่างพื้นสำเร็จรูป', 'งานพื้นสำเร็จรูป', 'สัญญาจ้างงานพื้นสำเร็จรูป', 10),
    ('งานโครงสร้าง', '11', 'ช่างบันได', 'งานบันได', 'สัญญาจ้างงานบันได', 11),
    ('งานโครงสร้าง', '12', 'ช่างเหล็กและเชื่อม', 'งานเหล็กและเชื่อม', 'สัญญาจ้างงานเหล็กและเชื่อม', 12),
    -- กลุ่ม 3 งานหลังคา
    ('งานหลังคา', '13', 'ช่างโครงหลังคา', 'งานโครงหลังคา', 'สัญญาจ้างงานโครงหลังคา', 13),
    ('งานหลังคา', '14', 'ช่างมุงหลังคา', 'งานมุงหลังคา', 'สัญญาจ้างงานมุงหลังคา', 14),
    ('งานหลังคา', '15', 'ช่างเชิงชาย', 'งานเชิงชาย', 'สัญญาจ้างงานเชิงชาย', 15),
    ('งานหลังคา', '16', 'ช่างรางน้ำฝน', 'งานรางน้ำฝน', 'สัญญาจ้างงานรางน้ำฝน', 16),
    ('งานหลังคา', '17', 'ช่างฉนวนกันความร้อน', 'งานฉนวนกันความร้อน', 'สัญญาจ้างงานฉนวนกันความร้อน', 17),
    -- กลุ่ม 4 งานสถาปัตยกรรม
    ('งานสถาปัตยกรรม', '18', 'ช่างก่ออิฐ', 'งานก่ออิฐ', 'สัญญาจ้างงานก่ออิฐ', 18),
    ('งานสถาปัตยกรรม', '19', 'ช่างฉาบปูน', 'งานฉาบปูน', 'สัญญาจ้างงานฉาบปูน', 19),
    ('งานสถาปัตยกรรม', '20', 'ช่างก่อฉาบ', 'งานก่อฉาบ', 'สัญญาจ้างงานก่อฉาบ', 20),
    ('งานสถาปัตยกรรม', '21', 'ช่างกระเบื้อง', 'งานกระเบื้อง', 'สัญญาจ้างงานกระเบื้อง', 21),
    ('งานสถาปัตยกรรม', '22', 'ช่างปูพื้น', 'งานปูพื้น', 'สัญญาจ้างงานปูพื้น', 22),
    ('งานสถาปัตยกรรม', '23', 'ช่างฝ้าเพดาน', 'งานฝ้าเพดาน', 'สัญญาจ้างงานฝ้าเพดาน', 23),
    ('งานสถาปัตยกรรม', '24', 'ช่างผนังเบา', 'งานผนังเบา', 'สัญญาจ้างงานผนังเบา', 24),
    ('งานสถาปัตยกรรม', '25', 'ช่างทาสี', 'งานทาสี', 'สัญญาจ้างงานทาสี', 25),
    ('งานสถาปัตยกรรม', '26', 'ช่างกันซึม', 'งานกันซึม', 'สัญญาจ้างงานกันซึม', 26),
    ('งานสถาปัตยกรรม', '27', 'ช่างประตูและหน้าต่าง', 'งานประตูและหน้าต่าง', 'สัญญาจ้างงานประตูและหน้าต่าง', 27),
    ('งานสถาปัตยกรรม', '28', 'ช่างอลูมิเนียมและกระจก', 'งานอลูมิเนียมและกระจก', 'สัญญาจ้างงานอลูมิเนียมและกระจก', 28),
    ('งานสถาปัตยกรรม', '29', 'ช่างไม้', 'งานไม้', 'สัญญาจ้างงานไม้', 29),
    ('งานสถาปัตยกรรม', '30', 'ช่างบัวและตกแต่ง', 'งานบัวและตกแต่ง', 'สัญญาจ้างงานบัวและตกแต่ง', 30),
    ('งานสถาปัตยกรรม', '31', 'ช่างหินและเคาน์เตอร์', 'งานหินและเคาน์เตอร์', 'สัญญาจ้างงานหินและเคาน์เตอร์', 31),
    -- กลุ่ม 5 งานระบบ
    ('งานระบบ', '32', 'ช่างไฟฟ้า', 'งานไฟฟ้า', 'สัญญาจ้างงานไฟฟ้า', 32),
    ('งานระบบ', '33', 'ช่างประปา', 'งานประปา', 'สัญญาจ้างงานประปา', 33),
    ('งานระบบ', '34', 'ช่างสุขาภิบาล', 'งานสุขาภิบาล', 'สัญญาจ้างงานสุขาภิบาล', 34),
    ('งานระบบ', '35', 'ช่างติดตั้งสุขภัณฑ์', 'งานติดตั้งสุขภัณฑ์', 'สัญญาจ้างงานติดตั้งสุขภัณฑ์', 35),
    ('งานระบบ', '36', 'ช่างระบบระบายน้ำ', 'งานระบบระบายน้ำ', 'สัญญาจ้างงานระบบระบายน้ำ', 36),
    ('งานระบบ', '37', 'ช่างเครื่องปรับอากาศ', 'งานเครื่องปรับอากาศ', 'สัญญาจ้างงานเครื่องปรับอากาศ', 37),
    ('งานระบบ', '38', 'ช่างระบบสื่อสาร', 'งานระบบสื่อสาร', 'สัญญาจ้างงานระบบสื่อสาร', 38),
    ('งานระบบ', '39', 'ช่างกล้องวงจรปิด', 'งานกล้องวงจรปิด', 'สัญญาจ้างงานกล้องวงจรปิด', 39),
    ('งานระบบ', '40', 'ช่างระบบพลังงานแสงอาทิตย์', 'งานระบบพลังงานแสงอาทิตย์', 'สัญญาจ้างงานระบบพลังงานแสงอาทิตย์', 40),
    -- กลุ่ม 6 งานภายนอกและสาธารณูปโภค
    ('งานภายนอกและสาธารณูปโภค', '41', 'ช่างรั้วและกำแพง', 'งานรั้วและกำแพง', 'สัญญาจ้างงานรั้วและกำแพง', 41),
    ('งานภายนอกและสาธารณูปโภค', '42', 'ช่างประตูรั้ว', 'งานประตูรั้ว', 'สัญญาจ้างงานประตูรั้ว', 42),
    ('งานภายนอกและสาธารณูปโภค', '43', 'ช่างถนน', 'งานถนน', 'สัญญาจ้างงานถนน', 43),
    ('งานภายนอกและสาธารณูปโภค', '44', 'ช่างทางเท้า', 'งานทางเท้า', 'สัญญาจ้างงานทางเท้า', 44),
    ('งานภายนอกและสาธารณูปโภค', '45', 'ช่างลานจอดรถ', 'งานลานจอดรถ', 'สัญญาจ้างงานลานจอดรถ', 45),
    ('งานภายนอกและสาธารณูปโภค', '46', 'ช่างท่อระบายน้ำ', 'งานท่อระบายน้ำ', 'สัญญาจ้างงานท่อระบายน้ำ', 46),
    ('งานภายนอกและสาธารณูปโภค', '47', 'ช่างบ่อพัก', 'งานบ่อพัก', 'สัญญาจ้างงานบ่อพัก', 47),
    ('งานภายนอกและสาธารณูปโภค', '48', 'ช่างจัดสวนและภูมิทัศน์', 'งานจัดสวนและภูมิทัศน์', 'สัญญาจ้างงานจัดสวนและภูมิทัศน์', 48),
    ('งานภายนอกและสาธารณูปโภค', '49', 'ช่างสาธารณูปโภค', 'งานสาธารณูปโภค', 'สัญญาจ้างงานสาธารณูปโภค', 49),
    ('งานภายนอกและสาธารณูปโภค', '50', 'ช่างระบบไฟฟ้าภายนอก', 'งานระบบไฟฟ้าภายนอก', 'สัญญาจ้างงานระบบไฟฟ้าภายนอก', 50),
    ('งานภายนอกและสาธารณูปโภค', '59', 'ช่างทรายล้าง', 'งานทรายล้าง', 'สัญญาจ้างงานทรายล้าง', 59),
    ('งานภายนอกและสาธารณูปโภค', '60', 'ช่างสระว่ายน้ำ', 'งานสระว่ายน้ำ', 'สัญญาจ้างงานสระว่ายน้ำ', 60),
    -- กลุ่ม 7 งานตกแต่งและส่งมอบ
    ('งานตกแต่งและส่งมอบ', '51', 'ช่างเฟอร์นิเจอร์', 'งานเฟอร์นิเจอร์', 'สัญญาจ้างงานเฟอร์นิเจอร์', 51),
    ('งานตกแต่งและส่งมอบ', '52', 'ช่างบิวท์อิน', 'งานบิวท์อิน', 'สัญญาจ้างงานบิวท์อิน', 52),
    ('งานตกแต่งและส่งมอบ', '53', 'ช่างตกแต่งภายใน', 'งานตกแต่งภายใน', 'สัญญาจ้างงานตกแต่งภายใน', 53),
    ('งานตกแต่งและส่งมอบ', '54', 'ช่างทำความสะอาด', 'งานทำความสะอาด', 'สัญญาจ้างงานทำความสะอาด', 54),
    ('งานตกแต่งและส่งมอบ', '55', 'ช่างเก็บรายละเอียด', 'งานเก็บรายละเอียด', 'สัญญาจ้างงานเก็บรายละเอียด', 55),
    ('งานตกแต่งและส่งมอบ', '56', 'ช่างแก้ไขข้อบกพร่อง', 'งานแก้ไขข้อบกพร่อง', 'สัญญาจ้างงานแก้ไขข้อบกพร่อง', 56),
    ('งานตกแต่งและส่งมอบ', '57', 'ช่างซ่อมแซม', 'งานซ่อมแซม', 'สัญญาจ้างงานซ่อมแซม', 57),
    ('งานตกแต่งและส่งมอบ', '58', 'ช่างงานอื่น ๆ', 'งานอื่น ๆ', 'สัญญาจ้างงานอื่น ๆ', 58)
)
INSERT INTO public.contractor_work_types (group_id, code, display_name, contract_work_name, contract_title, sort_order)
SELECT g.id, s.code, s.display_name, s.work_name, s.title, s.ord
FROM seed s
JOIN public.contractor_work_type_groups g ON g.name = s.grp
ON CONFLICT (display_name) DO NOTHING;

COMMIT;
