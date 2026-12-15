-- ==============================================================================
-- BUILDTRACK: HIRING COMPANY DOCUMENTS (เอกสารประกอบฝั่งผู้ว่าจ้าง)
-- File: supabase/migrations/20261214_hiring_company_documents.sql
-- ==============================================================================
-- Non-destructive additive migration.
-- Stores reusable company documents (company certificate, signatory ID, VAT cert, etc.)
-- that can be attached automatically when issuing/printing contractor contracts.
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.hiring_company_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_type TEXT NOT NULL CHECK (doc_type IN ('company_cert', 'signatory_id', 'vat_cert', 'other')),
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL CHECK (file_size > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  uploaded_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hiring_company_docs_active_sort
  ON public.hiring_company_documents(is_active, sort_order, created_at);

ALTER TABLE public.hiring_company_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bt_managers_all_hiring_company_documents" ON public.hiring_company_documents;
CREATE POLICY "bt_managers_all_hiring_company_documents"
  ON public.hiring_company_documents
  FOR ALL
  TO authenticated
  USING (public.bt_is_contract_manager())
  WITH CHECK (public.bt_is_contract_manager());

COMMIT;
