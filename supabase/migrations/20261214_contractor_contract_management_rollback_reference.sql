-- ==============================================================================
-- BUILDTRACK: NON-DESTRUCTIVE ROLLBACK REFERENCE
-- File: supabase/migrations/20261214_contractor_contract_management_rollback_reference.sql
-- ==============================================================================
-- IMPORTANT:
-- This rollback script NEVER executes DROP TABLE, TRUNCATE, or DELETE on
-- production data. It safely disables the new insert trigger on `contractors`
-- and restores legacy write access if an emergency rollback is needed while
-- preserving all issued contracts, snapshots, and legacy contractor records.
-- ==============================================================================

BEGIN;

-- 1. Remove the new-contractor insert guard trigger (preserves all columns & rows)
DROP TRIGGER IF EXISTS trg_contractors_contract_guard ON public.contractors;

-- 2. Restore broad manager write policy on `contractors` if rolling back UI
DROP POLICY IF EXISTS "bt_contractors_insert_rollback" ON public.contractors;
CREATE POLICY "bt_contractors_insert_rollback"
  ON public.contractors FOR INSERT TO authenticated
  WITH CHECK (public.bt_is_contract_manager());

-- NOTE: All new tables (`contractor_employers`, `contractor_contracts`,
-- `contract_documents`, etc.) and files in `contractor-contracts-private`
-- remain intact as an immutable archive for legal/audit compliance.

COMMIT;
