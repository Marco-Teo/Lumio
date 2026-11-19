-- Revocation remains possible after archival, including legacy assignments
-- without an invitation. Creation/acceptance and calendar guards are unchanged.
CREATE OR REPLACE FUNCTION jury_revoke_assignment(tenant_id text, edition_id text, expected_version integer, assignment_id text, assignment_version integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor_id text := nullif(current_setting('app.user_id',true),'');
BEGIN
  PERFORM public.jury_calendar_lock(tenant_id,edition_id,expected_version,true);
  UPDATE public.jury_assignment SET "revokedAt"=clock_timestamp(),version=version+1
    WHERE id=assignment_id AND "organizationId"=tenant_id AND "editionId"=edition_id AND version=assignment_version AND "revokedAt" IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_STALE'; END IF;
  INSERT INTO public.audit_event(id,"organizationId","actorUserId","actorMembershipId",action,"entityId",after)
    SELECT gen_random_uuid()::text,tenant_id,actor_id,m.id,'jury.revoked',assignment_id,jsonb_build_object('version',assignment_version+1)
    FROM public.organization_membership m WHERE m."organizationId"=tenant_id AND m."userId"=actor_id;
END $$;
REVOKE ALL ON FUNCTION jury_revoke_assignment(text,text,integer,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_revoke_assignment(text,text,integer,text,integer) TO lumio_app;
