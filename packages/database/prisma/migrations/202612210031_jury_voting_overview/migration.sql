BEGIN;

-- Administrative observation only. Commands remain the capabilities in migration 30.
-- STABLE rejects writes, including when invoked from a READ ONLY transaction.
CREATE FUNCTION public.jury_voting_overview(tenant text, edition_id text, session_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
 actor text:=nullif(current_setting('app.user_id',true),'');
 observed timestamptz:=clock_timestamp();
 e public.edition%ROWTYPE;
 configuration jsonb;
 manifest public.jury_release%ROWTYPE;
 rules public.jury_voting_rules%ROWTYPE;
 calendar public.jury_calendar%ROWTYPE;
 manifest_method text;
 compatible boolean;
 released boolean;
 preparable boolean;
 temporal text;
BEGIN
 IF actor IS NULL OR tenant IS DISTINCT FROM nullif(current_setting('app.organization_id',true),'')
  OR NOT public.can_manage_competitions(tenant) THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.session s JOIN public."user" u ON u.id=s."userId"
  WHERE s.id=session_id AND s."userId"=actor AND s."expiresAt">observed
   AND u."emailVerified" AND u."twoFactorEnabled") THEN RAISE EXCEPTION 'JURY_SESSION_INVALID'; END IF;
 SELECT * INTO e FROM public.edition WHERE id=edition_id AND "organizationId"=tenant;
 IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
 SELECT r.configuration INTO configuration FROM public.edition_revision r
  WHERE r."organizationId"=tenant AND r."editionId"=e.id AND r.version=e.version;
 SELECT * INTO manifest FROM public.jury_release WHERE "organizationId"=tenant AND "editionId"=e.id AND state='frozen';
 IF manifest.id IS NOT NULL THEN
  SELECT r.configuration->>'votingMethod' INTO manifest_method FROM public.edition_revision r
   WHERE r."organizationId"=tenant AND r."editionId"=e.id AND r.version=manifest."editionVersion";
  SELECT * INTO rules FROM public.jury_voting_rules WHERE "organizationId"=tenant AND "editionId"=e.id AND "releaseId"=manifest.id;
 END IF;
 SELECT * INTO calendar FROM public.jury_calendar WHERE "organizationId"=tenant AND "editionId"=e.id;
 compatible:=coalesce(manifest_method='1-5',false);
 released:=EXISTS(SELECT 1 FROM public.jury_release_access a
  WHERE a."organizationId"=tenant AND a."editionId"=e.id AND a."releaseId"=manifest.id);
 preparable:=e.status='published' AND manifest.id IS NOT NULL AND compatible
  AND configuration->>'closesAt' IS NOT NULL AND (configuration->>'closesAt')::timestamptz<=observed;
 temporal:=CASE WHEN calendar."editionId" IS NULL THEN 'missing'
  WHEN calendar."finalizedAt" IS NOT NULL THEN 'finalized'
  WHEN calendar."concludedAt" IS NOT NULL THEN 'concluded'
  WHEN observed>=calendar."endsAt" THEN 'closed'
  WHEN observed<calendar."startsAt" THEN 'upcoming' ELSE 'open' END;
 -- An observation is not an authorization receipt; commands recheck after locks.
 IF NOT EXISTS(SELECT 1 FROM public.session WHERE id=session_id AND "userId"=actor AND "expiresAt">clock_timestamp())
  THEN RAISE EXCEPTION 'JURY_SESSION_INVALID'; END IF;
 RETURN jsonb_build_object(
  'editionVersion',e.version,'editionStatus',e.status,
  'configuredMethod',configuration->>'votingMethod','manifestMethod',manifest_method,
  'compatible',compatible,'manifestFrozen',manifest.id IS NOT NULL,'released',released,
  'rulesId',rules.id,'contract',rules.contract,'confirmedAt',rules."confirmedAt",'activatedAt',rules."activatedAt",
  'calendarState',temporal,'startsAt',calendar."startsAt",'endsAt',calendar."endsAt",'timeZone',calendar."timeZone",
  'observedAt',observed,'canConfirm',coalesce(preparable,false),
  'canActivate',coalesce(preparable AND rules.id IS NOT NULL AND released
   AND calendar."endsAt">observed AND calendar."concludedAt" IS NULL AND calendar."finalizedAt" IS NULL,false));
END $$;
ALTER FUNCTION public.jury_voting_overview(text,text,text) OWNER TO lumio_migrator;
REVOKE ALL ON FUNCTION public.jury_voting_overview(text,text,text) FROM PUBLIC,lumio_app,lumio_worker;
GRANT EXECUTE ON FUNCTION public.jury_voting_overview(text,text,text) TO lumio_app;

COMMIT;
