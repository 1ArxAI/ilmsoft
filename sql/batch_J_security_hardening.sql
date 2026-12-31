-- Batch J: security hardening (2026-12-31).
-- 1. Scope active_school_ids() to the caller's own schools so neither anon nor another tenant can
--    enumerate active paying school UUIDs via PostgREST RPC.
-- 2. Set fixed search_path = public on the 4 remaining SECURITY DEFINER functions.
-- 3. Revoke anon EXECUTE on authenticated-only RPCs and revoke PUBLIC/anon/authenticated EXECUTE
--    on internal helper/trigger functions that are only invoked by SECURITY DEFINER functions/triggers.
-- 4. Remove image/svg+xml from the public `logos` storage bucket and scope logo uploads/updates/deletes
--    to school owners writing under their own `<school_id>/` folder.

BEGIN;

-- 1. Scope active_school_ids() to caller's own schools (same RLS semantics for every write policy,
--    zero cross-tenant or anonymous enumeration when called as an RPC).
CREATE OR REPLACE FUNCTION public.active_school_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path = public
AS $$
  SELECT s.id
  FROM schools s
  WHERE s.credit_expires_at > now()
    AND (
      s.user_id = auth.uid()
      OR EXISTS (
        SELECT 1 FROM school_members m
        WHERE m.school_id = s.id AND m.user_id = auth.uid() AND m.status = 'active'
      )
    );
$$;

-- 2. Lock search_path on remaining SECURITY DEFINER functions.
ALTER FUNCTION public.approve_credit_request(uuid, uuid) SET search_path = public;
ALTER FUNCTION public.create_default_classes()           SET search_path = public;
ALTER FUNCTION public.log_audit_event()                  SET search_path = public;
ALTER FUNCTION public.user_school_ids()                  SET search_path = public;

-- 3. Tighten EXECUTE privileges (never revoke member_school_ids / owner_school_ids / active_school_ids /
--    is_platform_admin / verify_invite from anon because TO public RLS policies or /join/:token use them).
REVOKE EXECUTE ON FUNCTION public.school_is_active(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_default_classes() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.log_audit_event() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user_onboarding() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.approve_credit_request(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.generate_bulk_fees(uuid, text[], uuid[], boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.generate_individual_fee(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.user_school_ids() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.approve_credit_request(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.generate_bulk_fees(uuid, text[], uuid[], boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.generate_individual_fee(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.user_school_ids() TO authenticated, service_role;

-- 4. Harden `logos` storage bucket: disallow SVG in public bucket.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']
WHERE id = 'logos';

-- 5. Scope `logos` bucket writes to school owners under `<school_id>/...` (reads stay public).
DROP POLICY IF EXISTS "Logos_auth_upload" ON storage.objects;
DROP POLICY IF EXISTS "Logos_owner_insert" ON storage.objects;
DROP POLICY IF EXISTS "Logos_owner_update" ON storage.objects;
DROP POLICY IF EXISTS "Logos_owner_delete" ON storage.objects;

CREATE POLICY "Logos_owner_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'logos'
    AND left(name, 36) IN (SELECT owner_school_ids()::text)
    AND substr(name, 37, 1) IN ('/', '-')
  );

CREATE POLICY "Logos_owner_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'logos'
    AND left(name, 36) IN (SELECT owner_school_ids()::text)
    AND substr(name, 37, 1) IN ('/', '-')
  )
  WITH CHECK (
    bucket_id = 'logos'
    AND left(name, 36) IN (SELECT owner_school_ids()::text)
    AND substr(name, 37, 1) IN ('/', '-')
  );

CREATE POLICY "Logos_owner_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'logos'
    AND left(name, 36) IN (SELECT owner_school_ids()::text)
    AND substr(name, 37, 1) IN ('/', '-')
  );

COMMIT;
