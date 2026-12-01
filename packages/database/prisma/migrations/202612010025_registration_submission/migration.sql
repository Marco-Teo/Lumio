CREATE TABLE registration_submission (
 "registrationId" text PRIMARY KEY,
 "organizationId" text NOT NULL,
 "submittedAt" timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 "schemaVersion" integer NOT NULL CHECK("schemaVersion"=1),
 "contentToken" text NOT NULL CHECK("contentToken" ~ '^[a-f0-9]{64}$'),
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 UNIQUE("organizationId","registrationId"),
 FOREIGN KEY("organizationId","registrationId") REFERENCES registration("organizationId",id) ON DELETE RESTRICT
);
CREATE INDEX registration_submission_organization_time ON registration_submission("organizationId","submittedAt");
ALTER TABLE registration_submission ENABLE ROW LEVEL SECURITY;
ALTER TABLE registration_submission FORCE ROW LEVEL SECURITY;
CREATE POLICY provision ON registration_submission TO lumio_migrator USING(true) WITH CHECK(true);
REVOKE ALL ON registration_submission FROM PUBLIC,lumio_app,lumio_worker;

CREATE FUNCTION registration_submission_receipt(target text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('registrationId',s."registrationId",'submittedAt',s."submittedAt",'schemaVersion',s."schemaVersion",'contentToken',s."contentToken")
 FROM public.registration_submission s
 JOIN public.registration r ON r.id=s."registrationId" AND r."organizationId"=s."organizationId"
 JOIN public.person p ON p.id=r."personId"
 JOIN public."user" u ON u.id=p."userId"
 WHERE r.id=target AND r."organizationId"=nullif(current_setting('app.organization_id',true),'')
 AND u.id=nullif(current_setting('app.user_id',true),'') AND u."emailVerified"
$$;
REVOKE ALL ON FUNCTION registration_submission_receipt(text) FROM PUBLIC,lumio_worker;
GRANT EXECUTE ON FUNCTION registration_submission_receipt(text) TO lumio_app;

CREATE FUNCTION registration_submit(target text,expected_token text,session_id text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE reg public.registration; org_status text; edition_status text; edition_version integer;
 observation jsonb; receipt jsonb; payload jsonb; admitted_at timestamptz; actor text:=nullif(current_setting('app.user_id',true),'');
BEGIN
 -- Identity/tenant lookup before parent locks; no arbitrary cross-tenant locking.
 SELECT r.* INTO reg FROM public.registration r JOIN public.person p ON p.id=r."personId"
 JOIN public."user" u ON u.id=p."userId"
 WHERE r.id=target AND r."organizationId"=nullif(current_setting('app.organization_id',true),'')
 AND u.id=actor AND u."emailVerified";
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBMISSION_UNAVAILABLE'; END IF;
 PERFORM 1 FROM public.organization WHERE id=reg."organizationId" FOR SHARE;
 PERFORM 1 FROM public.edition WHERE id=reg."editionId" AND "organizationId"=reg."organizationId" FOR SHARE;
 SELECT * INTO reg FROM public.registration WHERE id=target AND "organizationId"=reg."organizationId" FOR UPDATE;
 -- Recheck identity after waits, and keep session revocation from racing admission.
 PERFORM 1 FROM public."user" u JOIN public.person p ON p."userId"=u.id
 JOIN public.session s ON s."userId"=u.id
 WHERE p.id=reg."personId" AND u.id=actor AND u."emailVerified"
 AND s.id=session_id AND s."expiresAt">clock_timestamp() FOR SHARE OF u,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBMISSION_SESSION'; END IF;
 receipt:=public.registration_submission_receipt(target);
 IF receipt IS NOT NULL THEN RETURN receipt; END IF;
 IF reg."configurationSnapshot"->'submissionPolicy' IS DISTINCT FROM '{"id":"free-submission-v1"}'::jsonb
 OR reg."configurationSnapshot"->>'paymentMode' IS DISTINCT FROM 'free' THEN RAISE EXCEPTION 'SUBMISSION_POLICY'; END IF;
 SELECT status INTO org_status FROM public.organization WHERE id=reg."organizationId";
 SELECT status,version INTO edition_status,edition_version FROM public.edition WHERE id=reg."editionId" AND "organizationId"=reg."organizationId";
 IF org_status<>'active' OR edition_status<>'published' OR edition_version<>reg."editionVersion" THEN RAISE EXCEPTION 'SUBMISSION_CLOSED'; END IF;
 observation:=public.registration_readiness(target);
 IF observation IS NULL THEN RAISE EXCEPTION 'SUBMISSION_UNAVAILABLE'; END IF;
 IF expected_token IS DISTINCT FROM observation->>'contentToken' THEN RAISE EXCEPTION 'SUBMISSION_STALE'; END IF;
 -- Minimum registration profile invariant, matching profileStatus. Full profile
 -- syntax is already validated by the existing participant write service.
 IF coalesce(btrim(reg."profileSnapshot"->>'firstName'),'')='' OR coalesce(btrim(reg."profileSnapshot"->>'lastName'),'')=''
 OR coalesce(reg."profileSnapshot"->>'country','') !~ '^[A-Z]{2}$' THEN RAISE EXCEPTION 'SUBMISSION_INCOMPLETE'; END IF;
 IF jsonb_array_length(observation->'works')=0 OR EXISTS(
 SELECT 1 FROM jsonb_array_elements(observation->'works') w WHERE (w->>'technicalReady')::boolean IS DISTINCT FROM true
 ) THEN RAISE EXCEPTION 'SUBMISSION_INCOMPLETE'; END IF;
 SELECT jsonb_build_object('profile',reg."profileSnapshot",'configuration',reg."configurationSnapshot",
 'editionVersion',reg."editionVersion",'regulationsAcceptedAt',reg."regulationsAcceptedAt",'privacyAcknowledgedAt',reg."privacyAcknowledgedAt",
 'works',coalesce(jsonb_agg(public.admission_content(e.id) ORDER BY e.id),'[]'::jsonb)) INTO payload
 FROM public.entry e WHERE e."registrationId"=reg.id AND e."organizationId"=reg."organizationId" AND e.active;
 -- Final admission uses the actual database clock, not the transaction/statement
 -- timestamp used by the read-only observation. No new business locks follow.
 admitted_at:=clock_timestamp();
 IF reg."configurationSnapshot"->>'opensAt' IS NULL OR reg."configurationSnapshot"->>'closesAt' IS NULL
 OR admitted_at<(reg."configurationSnapshot"->>'opensAt')::timestamptz
 OR admitted_at>=(reg."configurationSnapshot"->>'closesAt')::timestamptz THEN RAISE EXCEPTION 'SUBMISSION_CLOSED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.session WHERE id=session_id AND "userId"=actor AND "expiresAt">admitted_at) THEN RAISE EXCEPTION 'SUBMISSION_SESSION'; END IF;
 INSERT INTO public.registration_submission("registrationId","organizationId","submittedAt","schemaVersion","contentToken",snapshot)
 VALUES(target,reg."organizationId",admitted_at,1,expected_token,payload);
 INSERT INTO public.registration_event(id,"organizationId","registrationId","actorUserId",action,before,after)
 VALUES(gen_random_uuid()::text,reg."organizationId",target,actor,'registration.submitted','{}'::jsonb,
 jsonb_build_object('submittedAt',admitted_at,'schemaVersion',1,'contentToken',expected_token));
 RETURN public.registration_submission_receipt(target);
END $$;
REVOKE ALL ON FUNCTION registration_submit(text,text,text) FROM PUBLIC,lumio_worker;
GRANT EXECUTE ON FUNCTION registration_submit(text,text,text) TO lumio_app;

-- Registration updates already own their tuple lock. Media updates acquire the
-- registration lock also used by submission; existing parent lock order remains.
-- This does not touch photo_processing: earlier technical jobs may still finish.
CREATE FUNCTION guard_submitted_registration() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE reg_id text; tenant text;
BEGIN
 IF TG_TABLE_NAME='registration' THEN reg_id:=OLD.id; tenant:=OLD."organizationId";
 ELSE reg_id:=NEW."registrationId"; tenant:=NEW."organizationId"; END IF;
 PERFORM 1 FROM public.registration WHERE id=reg_id AND "organizationId"=tenant FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.registration_submission WHERE "registrationId"=reg_id AND "organizationId"=tenant) THEN
 RAISE EXCEPTION 'REGISTRATION_SUBMITTED'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_submitted_registration() FROM PUBLIC,lumio_app,lumio_worker;
CREATE TRIGGER zz_submission_guard BEFORE UPDATE ON registration FOR EACH ROW EXECUTE FUNCTION guard_submitted_registration();
CREATE TRIGGER zz_submission_guard BEFORE INSERT OR UPDATE ON entry FOR EACH ROW EXECUTE FUNCTION guard_submitted_registration();
CREATE TRIGGER zz_submission_guard BEFORE INSERT OR UPDATE ON photo FOR EACH ROW EXECUTE FUNCTION guard_submitted_registration();
CREATE TRIGGER zz_submission_guard BEFORE INSERT ON photo_revision FOR EACH ROW EXECUTE FUNCTION guard_submitted_registration();
