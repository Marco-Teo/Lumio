-- Completes B2.1 without granting access to photographs, votes or manifests.
CREATE TABLE jury_invitation (
  id text PRIMARY KEY, "organizationId" text NOT NULL, "editionId" text NOT NULL,
  "recipientUserId" text NOT NULL REFERENCES "user"(id), "createdByUserId" text NOT NULL REFERENCES "user"(id),
  sections jsonb NOT NULL CHECK(jsonb_typeof(sections)='array' AND jsonb_array_length(sections)>0),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','revoked')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0), "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" timestamptz(3) NOT NULL, "acceptedAt" timestamptz(3), "revokedAt" timestamptz(3),
  UNIQUE("organizationId","editionId","recipientUserId",id),
  UNIQUE("organizationId",id),
  FOREIGN KEY("organizationId","editionId") REFERENCES edition("organizationId",id),
  CHECK((status='pending' AND "acceptedAt" IS NULL AND "revokedAt" IS NULL)
     OR (status='accepted' AND "acceptedAt" IS NOT NULL AND "revokedAt" IS NULL)
     OR (status='revoked' AND "revokedAt" IS NOT NULL))
);
CREATE INDEX jury_invitation_recipient ON jury_invitation("recipientUserId",status);
-- Recipient acceptance has no administrative membership: never forge one in
-- audit_event. This append-only journal records the actual accepting identity.
CREATE TABLE jury_invitation_event (
  id text PRIMARY KEY, "organizationId" text NOT NULL, "invitationId" text NOT NULL,
  "actorUserId" text NOT NULL REFERENCES "user"(id), action text NOT NULL CHECK(action='accepted'),
  version integer NOT NULL, "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY("organizationId","invitationId") REFERENCES jury_invitation("organizationId",id)
);
ALTER TABLE jury_assignment ADD COLUMN "invitationId" text,
  ADD CONSTRAINT jury_assignment_invitation_fk FOREIGN KEY("organizationId","editionId","jurorUserId","invitationId")
    REFERENCES jury_invitation("organizationId","editionId","recipientUserId",id);
-- Legacy preparation rows remain intact but cannot be accepted implicitly.
REVOKE EXECUTE ON FUNCTION jury_assign_section(text,text,integer,text,text) FROM lumio_app;

CREATE TABLE jury_calendar (
  "editionId" text PRIMARY KEY, "organizationId" text NOT NULL, version integer NOT NULL CHECK(version>0),
  "startsAt" timestamptz(3) NOT NULL, "endsAt" timestamptz(3) NOT NULL, "timeZone" text NOT NULL,
  "concludedAt" timestamptz(3), "finalizedAt" timestamptz(3),
  UNIQUE("organizationId","editionId"),
  CHECK("startsAt"<"endsAt"), FOREIGN KEY("organizationId","editionId") REFERENCES edition("organizationId",id)
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['jury_invitation','jury_invitation_event','jury_calendar'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY provision ON %I TO lumio_migrator USING(true) WITH CHECK(true)',t);
    EXECUTE format('CREATE POLICY preparation_read ON %I FOR SELECT TO lumio_app USING(public.can_manage_competitions("organizationId"))',t);
    EXECUTE format('GRANT SELECT ON %I TO lumio_app',t);
  END LOOP;
END $$;

CREATE FUNCTION jury_calendar_lock(tenant_id text, edition_id text, expected_version integer, archived_allowed boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE d public.edition%ROWTYPE; config jsonb;
BEGIN
  IF public.can_manage_competitions(tenant_id) IS DISTINCT FROM true THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  PERFORM 1 FROM public.organization WHERE id=tenant_id AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  SELECT * INTO d FROM public.edition WHERE id=edition_id AND "organizationId"=tenant_id FOR UPDATE;
  IF NOT FOUND OR (d.status='archived' AND NOT archived_allowed) THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  IF d.version IS DISTINCT FROM expected_version THEN RAISE EXCEPTION 'JURY_STALE'; END IF;
  SELECT configuration INTO config FROM public.edition_revision WHERE "organizationId"=tenant_id AND "editionId"=edition_id AND version=expected_version;
  RETURN config;
END $$;
REVOKE ALL ON FUNCTION jury_calendar_lock(text,text,integer,boolean) FROM PUBLIC;

CREATE FUNCTION jury_calendar_save(tenant_id text, edition_id text, edition_version integer, calendar_version integer,
  starts_at timestamptz, ends_at timestamptz, time_zone text, operation text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE config jsonb; old_row public.jury_calendar%ROWTYPE; next_version integer; now_at timestamptz;
BEGIN
  config := public.jury_calendar_lock(tenant_id,edition_id,edition_version);
  SELECT * INTO old_row FROM public.jury_calendar WHERE "editionId"=edition_id;
  now_at := clock_timestamp(); -- after parent locks, never transaction start time
  IF coalesce(old_row.version,0) IS DISTINCT FROM calendar_version THEN RAISE EXCEPTION 'JURY_STALE'; END IF;
  IF old_row."finalizedAt" IS NOT NULL THEN RAISE EXCEPTION 'JURY_FINALIZED'; END IF;
  IF old_row."concludedAt" IS NOT NULL THEN RAISE EXCEPTION 'JURY_CONCLUDED'; END IF;
  IF operation IS NULL OR operation NOT IN ('save','reopen') THEN RAISE EXCEPTION 'JURY_INVALID_CALENDAR'; END IF;
  IF starts_at IS NULL OR ends_at IS NULL OR starts_at>=ends_at OR config->>'closesAt' IS NULL
    OR starts_at<(config->>'closesAt')::timestamptz OR time_zone IS NULL
    OR NOT (time_zone='UTC' OR time_zone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+.-]+)+$')
    OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=time_zone)
    THEN RAISE EXCEPTION 'JURY_INVALID_CALENDAR'; END IF;
  IF old_row."endsAt"<=now_at AND operation<>'reopen' THEN RAISE EXCEPTION 'JURY_REOPEN_REQUIRED'; END IF;
  IF operation='reopen' AND (old_row.version IS NULL OR old_row."endsAt">now_at OR ends_at<=now_at)
    THEN RAISE EXCEPTION 'JURY_INVALID_CALENDAR'; END IF;
  -- A new schedule cannot be created already expired.
  IF old_row.version IS NULL AND ends_at<=now_at THEN RAISE EXCEPTION 'JURY_INVALID_CALENDAR'; END IF;
  next_version := calendar_version+1;
  INSERT INTO public.jury_calendar("organizationId","editionId",version,"startsAt","endsAt","timeZone")
    VALUES(tenant_id,edition_id,next_version,starts_at,ends_at,time_zone)
    ON CONFLICT("editionId") DO UPDATE SET version=excluded.version,"startsAt"=excluded."startsAt","endsAt"=excluded."endsAt","timeZone"=excluded."timeZone";
  INSERT INTO public.audit_event(id,"organizationId","actorUserId","actorMembershipId",action,"entityId",before,after)
    SELECT gen_random_uuid()::text,tenant_id,m."userId",m.id,CASE WHEN operation='reopen' THEN 'jury.calendar_reopened' ELSE 'jury.calendar_saved' END,edition_id,
      coalesce(to_jsonb(old_row),'{}'::jsonb),jsonb_build_object('version',next_version,'startsAt',starts_at,'endsAt',ends_at,'timeZone',time_zone)
    FROM public.organization_membership m WHERE m."organizationId"=tenant_id AND m."userId"=nullif(current_setting('app.user_id',true),'');
  RETURN next_version;
END $$;
REVOKE ALL ON FUNCTION jury_calendar_save(text,text,integer,integer,timestamptz,timestamptz,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_calendar_save(text,text,integer,integer,timestamptz,timestamptz,text,text) TO lumio_app;

-- Scheduling fact only, NOT an authorization or a readiness/release assertion.
CREATE FUNCTION jury_calendar_current(tenant_id text, edition_id text) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT EXISTS(SELECT 1 FROM public.jury_calendar c JOIN public.edition d ON d.id=c."editionId" AND d."organizationId"=c."organizationId"
    JOIN public.organization o ON o.id=d."organizationId"
    JOIN public.edition_revision r ON r."editionId"=d.id AND r."organizationId"=d."organizationId" AND r.version=d.version
    WHERE c."organizationId"=tenant_id AND c."editionId"=edition_id AND d.status='published' AND o.status='active'
    AND c."concludedAt" IS NULL AND c."finalizedAt" IS NULL AND r.configuration->>'closesAt' IS NOT NULL
    AND c."startsAt">=(r.configuration->>'closesAt')::timestamptz
    AND c."startsAt"<=clock_timestamp() AND clock_timestamp()<c."endsAt")
$$;
REVOKE ALL ON FUNCTION jury_calendar_current(text,text) FROM PUBLIC;

CREATE FUNCTION jury_invite_create(tenant_id text, edition_id text, edition_version integer, recipient_email text, section_codes jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE recipient_id text; invitation_id text:=gen_random_uuid()::text;
BEGIN
  PERFORM public.jury_preparation_lock(tenant_id,edition_id,edition_version,false);
  IF jsonb_typeof(section_codes) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'JURY_INVALID_SECTIONS'; END IF;
  IF jsonb_array_length(section_codes)=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(section_codes) s WHERE jsonb_typeof(s)<>'string')
    OR (SELECT count(DISTINCT s) FROM jsonb_array_elements_text(section_codes) s)<>jsonb_array_length(section_codes)
    OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(section_codes) s WHERE NOT EXISTS(
      SELECT 1 FROM public.section WHERE "organizationId"=tenant_id AND "editionId"=edition_id AND code=s))
    THEN RAISE EXCEPTION 'JURY_INVALID_SECTIONS'; END IF;
  SELECT id INTO recipient_id FROM public."user" WHERE lower(email)=lower(trim(recipient_email));
  IF recipient_id IS NULL THEN RAISE EXCEPTION 'JURY_INVITEE_UNAVAILABLE'; END IF;
  IF EXISTS(SELECT 1 FROM public.jury_assignment WHERE "editionId"=edition_id AND "jurorUserId"=recipient_id AND "revokedAt" IS NULL AND section_codes ? "sectionCode")
    OR EXISTS(SELECT 1 FROM public.jury_invitation WHERE "editionId"=edition_id AND "recipientUserId"=recipient_id AND status='pending' AND "expiresAt">clock_timestamp()
      AND sections ?| ARRAY(SELECT jsonb_array_elements_text(section_codes))) THEN RAISE EXCEPTION 'JURY_DUPLICATE'; END IF;
  INSERT INTO public.jury_invitation(id,"organizationId","editionId","recipientUserId","createdByUserId",sections,"expiresAt")
    VALUES(invitation_id,tenant_id,edition_id,recipient_id,nullif(current_setting('app.user_id',true),''),section_codes,clock_timestamp()+interval '72 hours');
  INSERT INTO public.audit_event(id,"organizationId","actorUserId","actorMembershipId",action,"entityId",after)
    SELECT gen_random_uuid()::text,tenant_id,m."userId",m.id,'jury.invited',invitation_id,jsonb_build_object('editionId',edition_id,'sections',section_codes)
    FROM public.organization_membership m WHERE m."organizationId"=tenant_id AND m."userId"=nullif(current_setting('app.user_id',true),'');
  RETURN invitation_id;
END $$;
REVOKE ALL ON FUNCTION jury_invite_create(text,text,integer,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_invite_create(text,text,integer,text,jsonb) TO lumio_app;

CREATE FUNCTION jury_invite_accept(invitation_id text, expected_version integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE inv public.jury_invitation%ROWTYPE; tenant_id text; edition_id text; section_code text; actor_id text:=nullif(current_setting('app.user_id',true),'');
BEGIN
  SELECT "organizationId","editionId" INTO tenant_id,edition_id FROM public.jury_invitation WHERE id=invitation_id AND "recipientUserId"=actor_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  PERFORM 1 FROM public.organization WHERE id=tenant_id AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  PERFORM 1 FROM public.edition WHERE id=edition_id AND "organizationId"=tenant_id AND status='published' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  SELECT * INTO inv FROM public.jury_invitation WHERE id=invitation_id FOR UPDATE;
  IF inv.version IS DISTINCT FROM expected_version OR inv.status<>'pending' OR inv."expiresAt"<=clock_timestamp() THEN RAISE EXCEPTION 'JURY_INVITATION_INVALID'; END IF;
  PERFORM 1 FROM public."user" WHERE id=actor_id AND "emailVerified" AND "twoFactorEnabled" FOR SHARE;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM public.organization_membership WHERE "organizationId"=tenant_id AND "userId"=actor_id)
    OR EXISTS(SELECT 1 FROM public.registration r JOIN public.person p ON p.id=r."personId" WHERE r."editionId"=edition_id AND p."userId"=actor_id)
    THEN RAISE EXCEPTION 'JURY_INELIGIBLE'; END IF;
  IF EXISTS(SELECT 1 FROM public.jury_calendar WHERE "editionId"=edition_id AND ("finalizedAt" IS NOT NULL OR "concludedAt" IS NOT NULL)) THEN RAISE EXCEPTION 'JURY_CONCLUDED'; END IF;
  IF EXISTS(SELECT 1 FROM public.jury_assignment WHERE "editionId"=edition_id AND "jurorUserId"=actor_id AND "revokedAt" IS NULL AND inv.sections ? "sectionCode") THEN RAISE EXCEPTION 'JURY_DUPLICATE'; END IF;
  FOR section_code IN SELECT jsonb_array_elements_text(inv.sections) LOOP
    INSERT INTO public.jury_assignment(id,"organizationId","editionId","sectionCode","jurorUserId","createdByUserId","invitationId")
      VALUES(gen_random_uuid()::text,tenant_id,edition_id,section_code,actor_id,inv."createdByUserId",inv.id);
  END LOOP;
  UPDATE public.jury_invitation SET status='accepted',version=version+1,"acceptedAt"=clock_timestamp() WHERE id=inv.id;
  INSERT INTO public.jury_invitation_event(id,"organizationId","invitationId","actorUserId",action,version)
    VALUES(gen_random_uuid()::text,tenant_id,inv.id,actor_id,'accepted',expected_version+1);
  -- No author/registration/revision data or manifest is returned.
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'sectionCode',"sectionCode",'version',version) ORDER BY "sectionCode"),'[]'::jsonb)
    FROM public.jury_assignment WHERE "invitationId"=inv.id);
END $$;
REVOKE ALL ON FUNCTION jury_invite_accept(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_invite_accept(text,integer) TO lumio_app;

CREATE FUNCTION jury_invite_revoke(tenant_id text, edition_id text, edition_version integer, invitation_id text, expected_version integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.jury_calendar_lock(tenant_id,edition_id,edition_version,true);
  UPDATE public.jury_invitation SET status='revoked',version=version+1,"revokedAt"=clock_timestamp()
    WHERE id=invitation_id AND "organizationId"=tenant_id AND "editionId"=edition_id AND version=expected_version AND status<>'revoked';
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_STALE'; END IF;
  UPDATE public.jury_assignment SET "revokedAt"=clock_timestamp(),version=version+1 WHERE "invitationId"=invitation_id AND "revokedAt" IS NULL;
  INSERT INTO public.audit_event(id,"organizationId","actorUserId","actorMembershipId",action,"entityId",after)
    SELECT gen_random_uuid()::text,tenant_id,m."userId",m.id,'jury.invitation_revoked',invitation_id,jsonb_build_object('version',expected_version+1)
    FROM public.organization_membership m WHERE m."organizationId"=tenant_id AND m."userId"=nullif(current_setting('app.user_id',true),'');
END $$;
REVOKE ALL ON FUNCTION jury_invite_revoke(text,text,integer,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_invite_revoke(text,text,integer,text,integer) TO lumio_app;

CREATE FUNCTION own_jury_invitations() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id,'version',i.version,'organizationName',o.name,'editionName',d.name,
    'sections',i.sections,'status',CASE WHEN i.status='pending' AND i."expiresAt"<=CURRENT_TIMESTAMP THEN 'expired' ELSE i.status END,'expiresAt',i."expiresAt") ORDER BY i."createdAt" DESC),'[]'::jsonb)
  FROM public.jury_invitation i JOIN public.organization o ON o.id=i."organizationId" JOIN public.edition d ON d.id=i."editionId" AND d."organizationId"=i."organizationId"
  JOIN public."user" u ON u.id=i."recipientUserId" AND u.id=nullif(current_setting('app.user_id',true),'') AND u."emailVerified"
$$;
REVOKE ALL ON FUNCTION own_jury_invitations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION own_jury_invitations() TO lumio_app;
