BEGIN;
-- Immutable offer, tied to the exact saved revision. No operational assignment.
CREATE TABLE public.jury_draft_invitation (
  id text PRIMARY KEY,
  "organizationId" text NOT NULL,
  "editionId" text NOT NULL,
  "editionVersion" integer NOT NULL,
  "recipientUserId" text NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
  mandates jsonb NOT NULL CHECK (jsonb_typeof(mandates)='array' AND jsonb_array_length(mandates)>0),
  terms jsonb NOT NULL,
  "createdAt" timestamptz(3) NOT NULL,
  "expiresAt" timestamptz(3) NOT NULL CHECK ("expiresAt"="createdAt"+interval '72 hours'),
  UNIQUE ("organizationId",id),
  FOREIGN KEY ("organizationId","editionId","editionVersion")
    REFERENCES public.edition_revision("organizationId","editionId",version) ON DELETE RESTRICT
);
CREATE INDEX draft_inbox ON public.jury_draft_invitation("recipientUserId","createdAt");
CREATE INDEX draft_edition ON public.jury_draft_invitation("organizationId","editionId","editionVersion");

-- Latest event is the current state. Expiry is derived only for pending offers.
CREATE TABLE public.jury_draft_event (
  "organizationId" text NOT NULL,
  "invitationId" text NOT NULL,
  version integer NOT NULL CHECK(version>0),
  status text NOT NULL CHECK(status IN ('pending','accepted','declined','invalidated','revoked')),
  "actorUserId" text NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
  "createdAt" timestamptz(3) NOT NULL,
  PRIMARY KEY ("organizationId","invitationId",version),
  FOREIGN KEY ("organizationId","invitationId") REFERENCES public.jury_draft_invitation("organizationId",id) ON DELETE RESTRICT
);
ALTER TABLE public.jury_draft_invitation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jury_draft_invitation FORCE ROW LEVEL SECURITY;
ALTER TABLE public.jury_draft_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jury_draft_event FORCE ROW LEVEL SECURITY;
CREATE POLICY provision ON public.jury_draft_invitation TO lumio_migrator USING(true) WITH CHECK(true);
CREATE POLICY provision ON public.jury_draft_event TO lumio_migrator USING(true) WITH CHECK(true);
REVOKE ALL ON public.jury_draft_invitation,public.jury_draft_event FROM PUBLIC,lumio_app,lumio_worker;

-- Both existing save paths serialize on edition. Capture the first actual
-- change in that transaction, even if a later save restores the old values.
CREATE FUNCTION public.jury_draft_invalidate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE scope jsonb; observed timestamptz:=clock_timestamp();
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.edition d WHERE d.id=NEW."editionId"
    AND d."organizationId"=NEW."organizationId" AND d.status='draft') THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='edition_revision' THEN
    scope:=NEW."sectionMandates";
    IF NOT EXISTS(SELECT 1 FROM public.edition WHERE id=NEW."editionId" AND version=NEW.version)
      THEN RETURN NEW; END IF;
    IF NEW.configuration->>'closesAt' IS NULL OR EXISTS(
      SELECT 1 FROM public.jury_calendar WHERE "editionId"=NEW."editionId"
      AND "startsAt"<(NEW.configuration->>'closesAt')::timestamptz)
      THEN scope:=NULL; END IF;
  END IF;
  INSERT INTO public.jury_draft_event
    SELECT i."organizationId",i.id,e.version+1,'invalidated',current_setting('app.user_id'),observed
    FROM public.jury_draft_invitation i
    CROSS JOIN LATERAL (SELECT version,status FROM public.jury_draft_event
      WHERE "organizationId"=i."organizationId" AND "invitationId"=i.id ORDER BY version DESC LIMIT 1) e
    WHERE i."organizationId"=NEW."organizationId" AND i."editionId"=NEW."editionId"
      AND (scope @> i.mandates) IS NOT TRUE
      AND (e.status='accepted' OR (e.status='pending' AND i."expiresAt">observed));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.jury_draft_invalidate() FROM PUBLIC,lumio_app,lumio_worker;
CREATE TRIGGER jury_draft_revision AFTER INSERT ON public.edition_revision
  FOR EACH ROW EXECUTE FUNCTION public.jury_draft_invalidate();
CREATE TRIGGER jury_draft_calendar AFTER UPDATE ON public.jury_calendar
  FOR EACH ROW WHEN ((OLD."startsAt",OLD."endsAt",OLD."timeZone") IS DISTINCT FROM
                     (NEW."startsAt",NEW."endsAt",NEW."timeZone"))
  EXECUTE FUNCTION public.jury_draft_invalidate();

-- Internal guard. As in voting, administrators require administrative MFA,
-- jurors must also present proof for this session and the current factor.
CREATE FUNCTION public.jury_draft_guard(sid text, tenant text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor text:=nullif(current_setting('app.user_id',true),'');
BEGIN
  IF tenant IS NOT NULL THEN
    PERFORM 1 FROM public.organization_membership WHERE "organizationId"=tenant AND "userId"=actor AND role='admin' FOR SHARE;
    IF NOT FOUND OR public.can_manage_competitions(tenant) IS NOT TRUE THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  END IF;
  PERFORM 1 FROM public."user" WHERE id=actor AND "emailVerified" AND "twoFactorEnabled" FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  PERFORM 1 FROM public.session WHERE id=sid AND "userId"=actor FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_SESSION_INVALID'; END IF;
  IF tenant IS NULL THEN
    PERFORM 1 FROM public.jury_session_mfa p JOIN public."twoFactor" f ON f.id=p."factorId"
      WHERE p."sessionId"=sid AND f."userId"=actor AND f.verified
      AND p."factorDigest"=encode(sha256(convert_to(f.secret,'UTF8')),'hex') FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'JURY_MFA_REQUIRED'; END IF;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.session WHERE id=sid AND "userId"=actor AND "expiresAt">clock_timestamp())
    THEN RAISE EXCEPTION 'JURY_SESSION_INVALID'; END IF;
  RETURN actor;
END $$;
REVOKE ALL ON FUNCTION public.jury_draft_guard(text,text) FROM PUBLIC,lumio_app,lumio_worker;

CREATE FUNCTION public.jury_draft_list(sid text, tenant text, eid text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor text; observed timestamptz;
BEGIN
  IF (tenant IS NULL)<>(eid IS NULL) THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  actor:=public.jury_draft_guard(sid,tenant);
  observed:=clock_timestamp();
  RETURN (SELECT coalesce(jsonb_agg(i.terms || jsonb_build_object('id',i.id,'version',e.version,
    'expiresAt',i."expiresAt",'status',CASE WHEN e.status='pending' AND observed>=i."expiresAt" THEN 'expired' ELSE e.status END)
    || CASE WHEN tenant IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('recipientName',u.name) END
    ORDER BY i."createdAt" DESC,i.id),'[]'::jsonb)
    FROM public.jury_draft_invitation i
    JOIN public."user" u ON u.id=i."recipientUserId"
    JOIN public.organization o ON o.id=i."organizationId" AND o.status='active'
    JOIN public.edition d ON d.id=i."editionId" AND d."organizationId"=o.id AND d.status='draft'
    CROSS JOIN LATERAL (SELECT version,status FROM public.jury_draft_event
      WHERE "organizationId"=o.id AND "invitationId"=i.id ORDER BY version DESC LIMIT 1) e
    WHERE (tenant IS NULL AND i."recipientUserId"=actor) OR (o.id=tenant AND d.id=eid));
END $$;
REVOKE ALL ON FUNCTION public.jury_draft_list(text,text,text) FROM PUBLIC,lumio_worker;
GRANT EXECUTE ON FUNCTION public.jury_draft_list(text,text,text) TO lumio_app;

-- Resolve recipient commands from ownership, never from a caller-selected tenant.
CREATE FUNCTION public.jury_draft_write(sid text, op text, tenant text, eid text,
  expected integer, iid text, email_address text, codes jsonb, calendar_version integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  actor text:=nullif(current_setting('app.user_id',true),'');
  responding boolean:=op IN ('accepted','declined');
  d public.edition%ROWTYPE; r public.edition_revision%ROWTYPE; c public.jury_calendar%ROWTYPE;
  i public.jury_draft_invitation%ROWTYPE; e public.jury_draft_event%ROWTYPE;
  observed timestamptz; recipient text; scope jsonb; labels jsonb; snapshot jsonb;
BEGIN
  IF op IS NULL OR op NOT IN ('create','accepted','declined','revoked') OR expected IS NULL
    THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  IF responding THEN
    SELECT "organizationId","editionId" INTO tenant,eid FROM public.jury_draft_invitation
      WHERE id=iid AND "recipientUserId"=actor;
    IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  ELSIF public.can_manage_competitions(tenant) IS NOT TRUE THEN RAISE EXCEPTION 'JURY_UNAVAILABLE';
  END IF;
  PERFORM 1 FROM public.organization WHERE id=tenant AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  SELECT * INTO d FROM public.edition WHERE id=eid AND "organizationId"=tenant AND status='draft' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  SELECT * INTO r FROM public.edition_revision WHERE "organizationId"=tenant AND "editionId"=eid AND version=d.version;
  SELECT * INTO c FROM public.jury_calendar WHERE "organizationId"=tenant AND "editionId"=eid FOR SHARE;
  IF op='create' THEN
    SELECT id INTO recipient FROM public."user" WHERE lower(email)=lower(trim(email_address)) FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'JURY_INVITEE_UNAVAILABLE'; END IF;
  ELSE
    SELECT * INTO i FROM public.jury_draft_invitation WHERE "organizationId"=tenant AND "editionId"=eid AND id=iid FOR UPDATE;
    IF NOT FOUND OR (responding AND i."recipientUserId"<>actor) THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
    SELECT * INTO e FROM public.jury_draft_event WHERE "organizationId"=tenant AND "invitationId"=iid ORDER BY version DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
    recipient:=i."recipientUserId";
  END IF;
  PERFORM public.jury_draft_guard(sid,CASE WHEN NOT responding THEN tenant END);
  observed:=clock_timestamp();
  IF op<>'create' THEN
    IF e.status=op AND e.version=expected+1 AND e."actorUserId"=actor THEN RETURN iid; END IF;
    IF e.version<>expected OR NOT (e.status='pending' AND observed<i."expiresAt"
      OR op='revoked' AND e.status='accepted') THEN RAISE EXCEPTION 'JURY_INVITATION_INVALID'; END IF;
  END IF;
  IF op<>'revoked' THEN
    IF c.version IS NULL OR c."concludedAt" IS NOT NULL OR c."finalizedAt" IS NOT NULL
      OR c."endsAt"<=observed OR r.configuration->>'closesAt' IS NULL
      OR c."startsAt"<(r.configuration->>'closesAt')::timestamptz THEN RAISE EXCEPTION 'JURY_INVALID_CALENDAR'; END IF;
    IF r."sectionMandates" IS NULL OR r.configuration ? 'regulatoryProfile'
      OR r.configuration->>'votingMethod' IS NULL THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
    IF op<>'declined' AND (EXISTS(SELECT 1 FROM public.organization_membership WHERE "organizationId"=tenant AND "userId"=recipient)
      OR EXISTS(SELECT 1 FROM public.registration a JOIN public.person p ON p.id=a."personId"
        WHERE a."editionId"=eid AND p."userId"=recipient)) THEN RAISE EXCEPTION 'JURY_INELIGIBLE'; END IF;
    IF responding AND ((r."sectionMandates" @> i.mandates) IS NOT TRUE
      OR c."startsAt" IS DISTINCT FROM (i.terms#>>'{votingWindow,startsAt}')::timestamptz
      OR c."endsAt" IS DISTINCT FROM (i.terms#>>'{votingWindow,endsAt}')::timestamptz
      OR c."timeZone" IS DISTINCT FROM i.terms->>'timeZone'
      OR r.configuration->>'votingMethod' IS DISTINCT FROM i.terms->>'votingMethod')
      THEN RAISE EXCEPTION 'JURY_INVITATION_INVALID'; END IF;
  END IF;
  IF op='create' THEN
    IF d.version<>expected OR c.version IS DISTINCT FROM calendar_version THEN RAISE EXCEPTION 'JURY_STALE'; END IF;
    IF jsonb_typeof(codes) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'JURY_INVALID_SECTIONS'; END IF;
    SELECT jsonb_agg(r."sectionMandates"->(n::int-1) ORDER BY n),
      jsonb_agg(jsonb_build_object('code',s->>'code','name',s->>'name') ORDER BY n)
      INTO scope,labels FROM jsonb_array_elements(r.configuration->'sections') WITH ORDINALITY AS x(s,n)
      WHERE codes ? (s->>'code');
    IF scope IS NULL OR jsonb_array_length(scope)<>jsonb_array_length(codes)
      OR EXISTS(SELECT 1 FROM jsonb_array_elements(scope) m WHERE m->>'key' IS NULL OR m->>'revision' IS NULL)
      THEN RAISE EXCEPTION 'JURY_INVALID_SECTIONS'; END IF;
    IF EXISTS(SELECT 1 FROM public.jury_draft_invitation old_i
      CROSS JOIN LATERAL (SELECT status FROM public.jury_draft_event WHERE "organizationId"=tenant
        AND "invitationId"=old_i.id ORDER BY version DESC LIMIT 1) last_event
      WHERE old_i."organizationId"=tenant AND old_i."editionId"=eid AND old_i."recipientUserId"=recipient
        AND (last_event.status='accepted' OR (last_event.status='pending' AND old_i."expiresAt">observed))
        AND EXISTS(SELECT 1 FROM jsonb_array_elements(scope) m WHERE old_i.mandates @> jsonb_build_array(m)))
      THEN RAISE EXCEPTION 'JURY_DUPLICATE'; END IF;
    SELECT jsonb_build_object('organizationName',o.name,'competitionName',a.name,'editionName',d.name,
      'sections',labels,'votingMethod',r.configuration->>'votingMethod','timeZone',c."timeZone",
      'votingWindow',jsonb_build_object('startsAt',c."startsAt",'endsAt',c."endsAt",'timeZone',c."timeZone"))
      INTO snapshot FROM public.organization o JOIN public.contest a ON a."organizationId"=o.id
      WHERE o.id=tenant AND a.id=d."contestId";
    iid:=gen_random_uuid()::text;
    INSERT INTO public.jury_draft_invitation VALUES
      (iid,tenant,eid,d.version,recipient,scope,snapshot,observed,observed+interval '72 hours');
  END IF;
  INSERT INTO public.jury_draft_event VALUES(tenant,iid,coalesce(e.version,0)+1,
    CASE WHEN op='create' THEN 'pending' ELSE op END,actor,observed);
  RETURN iid;
END $$;
REVOKE ALL ON FUNCTION public.jury_draft_write(text,text,text,text,integer,text,text,jsonb,integer) FROM PUBLIC,lumio_worker;
GRANT EXECUTE ON FUNCTION public.jury_draft_write(text,text,text,text,integer,text,text,jsonb,integer) TO lumio_app;
COMMIT;
