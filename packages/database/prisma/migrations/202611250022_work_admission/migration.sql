-- B2.4. Existing manifests are deliberately untouched. New freezes require review.
CREATE TABLE work_decision (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 "organizationId" text NOT NULL,"registrationId" text NOT NULL,"entryId" text NOT NULL,
 version integer NOT NULL CHECK(version>0), content jsonb NOT NULL,
 state text NOT NULL CHECK(state IN ('admitted','rejected')),
 reason text CHECK(length(reason) BETWEEN 1 AND 2000),
 "actorUserId" text NOT NULL REFERENCES public."user"(id),
 "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((state='rejected' AND reason IS NOT NULL AND reason ~ '[^[:space:]]') OR (state='admitted' AND reason IS NULL)),
 UNIQUE("entryId",version), UNIQUE("organizationId","registrationId","entryId",id),
 FOREIGN KEY("organizationId","registrationId","entryId") REFERENCES entry("organizationId","registrationId",id)
);
CREATE TABLE admission_notification (
 id text PRIMARY KEY REFERENCES work_decision(id),
 "organizationId" text NOT NULL,"registrationId" text NOT NULL,"entryId" text NOT NULL,
 "recipientUserId" text NOT NULL REFERENCES public."user"(id),"readAt" timestamptz,
 FOREIGN KEY("organizationId","registrationId","entryId",id) REFERENCES work_decision("organizationId","registrationId","entryId",id)
);
CREATE INDEX admission_notification_owner ON admission_notification("recipientUserId",id);
CREATE TABLE work_review_generation (
 "entryId" text PRIMARY KEY,"organizationId" text NOT NULL,"registrationId" text NOT NULL,
 version integer NOT NULL CHECK(version>0),
 FOREIGN KEY("organizationId","registrationId","entryId") REFERENCES entry("organizationId","registrationId",id) ON DELETE CASCADE
);
CREATE TABLE admission_email_preference (
 "userId" text PRIMARY KEY REFERENCES public."user"(id), enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE admission_email_batch (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 "organizationId" text NOT NULL,"registrationId" text NOT NULL,
 "recipientUserId" text NOT NULL REFERENCES public."user"(id),
 "dueAt" timestamptz NOT NULL,
 UNIQUE("registrationId","recipientUserId","dueAt"),
 UNIQUE("organizationId",id),
 FOREIGN KEY("organizationId","registrationId") REFERENCES registration("organizationId",id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['work_decision','admission_notification','admission_email_preference','admission_email_batch','work_review_generation'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY provision ON %I TO lumio_migrator USING(true) WITH CHECK(true)',t);
 END LOOP;
END $$;
-- New delivery identity keeps both existing outbox uniqueness constraints intact.
ALTER TABLE outbox_event ADD COLUMN "admissionBatchId" text UNIQUE;
ALTER TABLE outbox_event ADD CONSTRAINT outbox_admission_tenant_fk FOREIGN KEY("organizationId","admissionBatchId") REFERENCES admission_email_batch("organizationId",id);
ALTER TABLE outbox_event ADD COLUMN "availableAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE outbox_event DROP CONSTRAINT outbox_event_type_check, DROP CONSTRAINT outbox_event_check;
ALTER TABLE outbox_event ADD CONSTRAINT outbox_event_type_check CHECK(type IN ('organization.invite','system.ping','registration.started','photo.process','admission.digest'));
ALTER TABLE outbox_event ADD CONSTRAINT outbox_event_check CHECK(
 (type='admission.digest' AND "organizationId" IS NOT NULL AND "admissionBatchId" IS NOT NULL AND "registrationId" IS NULL AND "invitationId" IS NULL AND "photoRevisionId" IS NULL AND payload='{}'::jsonb)
 OR ("admissionBatchId" IS NULL AND (
 (type='system.ping' AND "organizationId" IS NULL AND "invitationId" IS NULL AND "registrationId" IS NULL AND "photoRevisionId" IS NULL)
 OR (type='organization.invite' AND "organizationId" IS NOT NULL AND "invitationId" IS NOT NULL AND "registrationId" IS NULL AND "photoRevisionId" IS NULL)
 OR (type='registration.started' AND "organizationId" IS NOT NULL AND "invitationId" IS NULL AND "registrationId" IS NOT NULL AND "photoRevisionId" IS NULL)
 OR (type='photo.process' AND "organizationId" IS NOT NULL AND "invitationId" IS NULL AND "registrationId" IS NULL AND "photoRevisionId" IS NOT NULL AND payload=jsonb_build_object('revisionId',"photoRevisionId")) )));

-- A canonical content snapshot, not just Entry.version: titles and all active
-- positions/revisions participate. No storage keys or identities are returned.
CREATE FUNCTION admission_content(target text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('generation',coalesce((SELECT version FROM public.work_review_generation WHERE "entryId"=e.id),0),'version',e.version,'title',e.title,'sectionCode',e."sectionCode",'active',e.active,'photos',coalesce((
 SELECT jsonb_agg(jsonb_build_object('position',p.position,'title',p.title,'revisionId',r.id) ORDER BY p.position)
 FROM public.photo p LEFT JOIN public.photo_revision r ON r."organizationId"=p."organizationId" AND r."photoId"=p.id AND r.number=p."currentRevision"
 WHERE p."entryId"=e.id AND p.active),'[]'::jsonb)) FROM public.entry e WHERE e.id=target
$$;
REVOKE ALL ON FUNCTION admission_content(text) FROM PUBLIC;

-- Serialize every relevant participant mutation with reviews. SHARE on edition
-- is compatible with the participant window lock, exclusive freezes wait for it.
CREATE FUNCTION admission_mutation_lock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE edition_id text; BEGIN
 SELECT "editionId" INTO edition_id FROM public.registration WHERE id=NEW."registrationId" AND "organizationId"=NEW."organizationId";
 PERFORM 1 FROM public.organization WHERE id=NEW."organizationId" FOR SHARE;
 PERFORM 1 FROM public.edition WHERE id=edition_id AND "organizationId"=NEW."organizationId" FOR SHARE;
 PERFORM 1 FROM public.registration WHERE id=NEW."registrationId" AND "organizationId"=NEW."organizationId" FOR UPDATE;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION admission_mutation_lock() FROM PUBLIC;
CREATE TRIGGER admission_lock BEFORE INSERT OR UPDATE ON entry FOR EACH ROW EXECUTE FUNCTION admission_mutation_lock();
CREATE TRIGGER admission_lock BEFORE INSERT OR UPDATE ON photo FOR EACH ROW EXECUTE FUNCTION admission_mutation_lock();
CREATE FUNCTION admission_content_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE work_id text; BEGIN
 IF TG_TABLE_NAME='entry' THEN
  IF TG_OP='UPDATE' AND (NEW.title,NEW.active,NEW.version,NEW."sectionCode") IS NOT DISTINCT FROM (OLD.title,OLD.active,OLD.version,OLD."sectionCode") THEN RETURN NEW; END IF;
  work_id:=NEW.id;
 ELSE
  IF TG_OP='UPDATE' AND (NEW.title,NEW.active,NEW."currentRevision",NEW.position) IS NOT DISTINCT FROM (OLD.title,OLD.active,OLD."currentRevision",OLD.position) THEN RETURN NEW; END IF;
  work_id:=NEW."entryId";
 END IF;
 INSERT INTO public.work_review_generation("entryId","organizationId","registrationId",version) VALUES(work_id,NEW."organizationId",NEW."registrationId",1)
 ON CONFLICT("entryId") DO UPDATE SET version=public.work_review_generation.version+1;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION admission_content_changed() FROM PUBLIC;
CREATE TRIGGER admission_generation AFTER INSERT OR UPDATE ON entry FOR EACH ROW EXECUTE FUNCTION admission_content_changed();
CREATE TRIGGER admission_generation AFTER INSERT OR UPDATE ON photo FOR EACH ROW EXECUTE FUNCTION admission_content_changed();

-- One timestamp determines both the decision and its fixed UTC digest window.
CREATE FUNCTION admission_batch_deadline(decided_at timestamptz) RETURNS timestamptz
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog,public AS $$
 SELECT to_timestamp((floor(extract(epoch FROM decided_at)/300)+1)*300)
$$;
REVOKE ALL ON FUNCTION admission_batch_deadline(timestamptz) FROM PUBLIC;

CREATE FUNCTION admission_decide(tenant text, edition_id text, target text, expected_content text, expected_version integer, decision text, explanation text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE reg public.registration%ROWTYPE; previous public.work_decision%ROWTYPE; current_content jsonb; decision_id text; batch_id text; recipient text; membership_id text; decided_at timestamptz; BEGIN
 IF public.can_manage_competitions(tenant) IS DISTINCT FROM true THEN RAISE EXCEPTION 'ADMISSION_UNAVAILABLE'; END IF;
 PERFORM 1 FROM public.organization WHERE id=tenant AND status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMISSION_UNAVAILABLE'; END IF;
 PERFORM 1 FROM public.edition WHERE id=edition_id AND "organizationId"=tenant AND status='published' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMISSION_UNAVAILABLE'; END IF;
 SELECT r.* INTO reg FROM public.registration r JOIN public.entry e ON e."registrationId"=r.id AND e."organizationId"=r."organizationId"
 WHERE e.id=target AND r."organizationId"=tenant AND r."editionId"=edition_id FOR UPDATE OF r;
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMISSION_UNAVAILABLE'; END IF;
 -- Authorization may have changed while either parent lock was pending.
 IF public.can_manage_competitions(tenant) IS DISTINCT FROM true THEN RAISE EXCEPTION 'ADMISSION_UNAVAILABLE'; END IF;
 IF EXISTS(SELECT 1 FROM public.jury_release_work WHERE "entryId"=target AND "organizationId"=tenant) THEN RAISE EXCEPTION 'ADMISSION_FROZEN'; END IF;
 current_content:=public.admission_content(target);
 IF current_content->>'active' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'ADMISSION_STALE'; END IF;
 SELECT * INTO previous FROM public.work_decision WHERE "entryId"=target ORDER BY version DESC LIMIT 1;
 IF encode(sha256(convert_to(current_content::text,'UTF8')),'hex') IS DISTINCT FROM expected_content OR coalesce(previous.version,0) IS DISTINCT FROM expected_version THEN RAISE EXCEPTION 'ADMISSION_STALE'; END IF;
 IF decision NOT IN ('admitted','rejected') OR decision IS NULL OR (decision='rejected' AND (explanation IS NULL OR explanation !~ '[^[:space:]]' OR length(explanation)>2000)) THEN RAISE EXCEPTION 'ADMISSION_REASON'; END IF;
 IF decision='admitted' AND public.jury_technical_candidate(tenant,edition_id,target) IS NULL THEN RAISE EXCEPTION 'ADMISSION_TECHNICAL'; END IF;
 decided_at:=clock_timestamp();
 INSERT INTO public.work_decision("organizationId","registrationId","entryId",version,content,state,reason,"actorUserId","createdAt")
 VALUES(tenant,reg.id,target,coalesce(previous.version,0)+1,current_content,decision,CASE WHEN decision='rejected' THEN btrim(explanation) END,nullif(current_setting('app.user_id',true),''),decided_at) RETURNING id INTO decision_id;
 SELECT "userId" INTO recipient FROM public.person WHERE id=reg."personId";
 INSERT INTO public.admission_notification(id,"organizationId","registrationId","entryId","recipientUserId") VALUES(decision_id,tenant,reg.id,target,recipient);
 INSERT INTO public.admission_email_batch("organizationId","registrationId","recipientUserId","dueAt")
 VALUES(tenant,reg.id,recipient,public.admission_batch_deadline(decided_at))
 ON CONFLICT("registrationId","recipientUserId","dueAt") DO UPDATE SET "registrationId"=EXCLUDED."registrationId" RETURNING id INTO batch_id;
 INSERT INTO public.outbox_event(id,"organizationId",type,payload,"admissionBatchId","availableAt") SELECT gen_random_uuid()::text,tenant,'admission.digest','{}',batch_id,"dueAt" FROM public.admission_email_batch WHERE id=batch_id ON CONFLICT("admissionBatchId") DO NOTHING;
 SELECT id INTO membership_id FROM public.organization_membership WHERE "organizationId"=tenant AND "userId"=nullif(current_setting('app.user_id',true),'');
 INSERT INTO public.audit_event(id,"organizationId","actorUserId","actorMembershipId",action,"entityId",before,after)
 VALUES(gen_random_uuid()::text,tenant,nullif(current_setting('app.user_id',true),''),membership_id,'entry.admission',target,
 CASE WHEN previous.id IS NOT NULL THEN to_jsonb(previous) END,jsonb_build_object('decisionId',decision_id,'editionId',edition_id,'registrationId',reg.id,'content',current_content,'state',decision,'reason',CASE WHEN decision='rejected' THEN btrim(explanation) END));
 RETURN decision_id;
END $$;
REVOKE ALL ON FUNCTION admission_decide(text,text,text,text,integer,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_decide(text,text,text,text,integer,text,text) TO lumio_app;

-- Preserve technical candidate discovery; add the new administrative gate.
ALTER FUNCTION jury_work_candidate(text,text,text) RENAME TO jury_technical_candidate;
CREATE FUNCTION jury_work_candidate(tenant_id text, edition_id text, entry_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT public.jury_technical_candidate(tenant_id,edition_id,entry_id)
 WHERE public.can_manage_competitions(tenant_id) AND EXISTS(SELECT 1 FROM public.work_decision w WHERE w."entryId"=entry_id AND w."organizationId"=tenant_id AND w.state='admitted'
 AND w.content=public.admission_content(entry_id) AND w.version=(SELECT max(version) FROM public.work_decision WHERE "entryId"=entry_id))
$$;
REVOKE ALL ON FUNCTION jury_work_candidate(text,text,text) FROM PUBLIC;

CREATE FUNCTION admission_works(tenant text, edition_id text, page_number integer, filter_state text, registration_filter text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; BEGIN
 IF public.can_manage_competitions(tenant) IS DISTINCT FROM true OR NOT EXISTS(SELECT 1 FROM public.edition WHERE id=edition_id AND "organizationId"=tenant) THEN RAISE EXCEPTION 'ADMISSION_UNAVAILABLE'; END IF;
 IF page_number<0 OR page_number>100000 OR filter_state NOT IN ('all','pending','admitted','rejected','technical') THEN RAISE EXCEPTION 'ADMISSION_INVALID'; END IF;
 WITH works AS (
 SELECT e.id,e."registrationId",e."sectionCode",e.title,e.version,
 encode(sha256(convert_to(public.admission_content(e.id)::text,'UTF8')),'hex') AS token,coalesce(w.version,0) AS "decisionVersion",
 CASE WHEN w.content=public.admission_content(e.id) THEN w.state ELSE 'pending' END AS state,
 CASE WHEN w.content=public.admission_content(e.id) THEN w.reason END AS reason,
 (w.id IS NOT NULL AND w.content<>public.admission_content(e.id)) AS "needsReview",
 public.jury_technical_candidate(tenant,edition_id,e.id) IS NOT NULL AS "technicalReady",
 EXISTS(SELECT 1 FROM public.jury_release_work WHERE "entryId"=e.id AND "organizationId"=tenant) AS frozen,
 coalesce((SELECT jsonb_agg(jsonb_build_object('position',p.position,'title',p.title,'revisionId',pr.id,'status',pp.status,'errorCode',pp."errorCode") ORDER BY p.position)
 FROM public.photo p LEFT JOIN public.photo_revision pr ON pr."photoId"=p.id AND pr.number=p."currentRevision" AND pr."organizationId"=tenant
 LEFT JOIN public.photo_processing pp ON pp."revisionId"=pr.id WHERE p."entryId"=e.id AND p.active),'[]'::jsonb) AS photos
 FROM public.entry e JOIN public.registration r ON r.id=e."registrationId" AND r."organizationId"=e."organizationId"
 LEFT JOIN LATERAL(SELECT * FROM public.work_decision WHERE "entryId"=e.id ORDER BY version DESC LIMIT 1) w ON true
 WHERE e."organizationId"=tenant AND r."editionId"=edition_id AND e.active
 ), filtered AS(SELECT * FROM works WHERE (filter_state='all' OR (state=filter_state AND (filter_state<>'pending' OR NOT frozen)) OR (filter_state='technical' AND NOT "technicalReady")) AND (registration_filter IS NULL OR "registrationId"=registration_filter))
 SELECT jsonb_build_object('registrationState',(SELECT CASE WHEN (configuration->>'opensAt') IS NULL OR (configuration->>'closesAt') IS NULL THEN 'unconfigured' WHEN clock_timestamp()<(configuration->>'opensAt')::timestamptz THEN 'upcoming' WHEN clock_timestamp()<(configuration->>'closesAt')::timestamptz THEN 'open' ELSE 'closed' END FROM public.edition_revision WHERE "organizationId"=tenant AND "editionId"=edition_id ORDER BY version DESC LIMIT 1),'total',(SELECT count(*) FROM filtered),'items',coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM(SELECT * FROM filtered ORDER BY id LIMIT 20 OFFSET page_number*20) x),'[]'::jsonb),
 'counts',(SELECT jsonb_build_object('total',count(*),'pending',count(*) FILTER(WHERE state='pending' AND NOT frozen),'historicalFrozen',count(*) FILTER(WHERE frozen AND "decisionVersion"=0),'admitted',count(*) FILTER(WHERE state='admitted'),'rejected',count(*) FILTER(WHERE state='rejected'),'technical',count(*) FILTER(WHERE NOT "technicalReady")) FROM works),
 'registrations',(SELECT count(*) FROM public.registration WHERE "organizationId"=tenant AND "editionId"=edition_id)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION admission_works(text,text,integer,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_works(text,text,integer,text,text) TO lumio_app;

CREATE FUNCTION admission_preview(tenant text, edition_id text, revision_id text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result text; BEGIN
 IF public.can_manage_competitions(tenant) IS DISTINCT FROM true THEN RAISE EXCEPTION 'ADMISSION_UNAVAILABLE'; END IF;
 SELECT pp."previewKey" INTO result FROM public.photo_revision pr JOIN public.photo p ON p.id=pr."photoId" AND p."organizationId"=pr."organizationId" AND p."currentRevision"=pr.number
 JOIN public.entry e ON e.id=p."entryId" AND e."organizationId"=p."organizationId" JOIN public.registration r ON r.id=e."registrationId" AND r."organizationId"=e."organizationId"
 JOIN public.photo_processing pp ON pp."revisionId"=pr.id WHERE pr.id=revision_id AND pr."organizationId"=tenant AND r."editionId"=edition_id AND pp.status='ready'
 AND pp."previewKey"=pr."organizationId"||'/preview/'||pr.id AND p.active AND e.active;
 IF result IS NULL THEN RAISE EXCEPTION 'ADMISSION_UNAVAILABLE'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION admission_preview(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_preview(text,text,text) TO lumio_app;

CREATE FUNCTION admission_inbox(registration_filter text DEFAULT NULL,page_number integer DEFAULT 0) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."createdAt" DESC,x.id DESC),'[]'::jsonb) FROM (
 SELECT n.id,n."registrationId",n."entryId",n."readAt",w."createdAt",w.state,w.reason,w.content->>'title' AS title,r."contestName",r."configurationSnapshot"->>'name' AS "editionName",
 (w.version<>(SELECT max(version) FROM public.work_decision WHERE "entryId"=w."entryId") OR w.content<>public.admission_content(w."entryId")) AS superseded
 FROM public.admission_notification n JOIN public.work_decision w ON w.id=n.id JOIN public.registration r ON r.id=n."registrationId" AND r."organizationId"=n."organizationId"
 JOIN public.person p ON p.id=r."personId" JOIN public."user" u ON u.id=p."userId"
 WHERE n."recipientUserId"=nullif(current_setting('app.user_id',true),'') AND p."userId"=n."recipientUserId" AND u."emailVerified"
 AND (registration_filter IS NULL OR n."registrationId"=registration_filter)
 ORDER BY w."createdAt" DESC,w.id DESC LIMIT 20 OFFSET least(greatest(page_number,0),100000)*20
 ) x
$$;
REVOKE ALL ON FUNCTION admission_inbox(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_inbox(text,integer) TO lumio_app;
CREATE POLICY own_preference ON admission_email_preference TO lumio_app USING("userId"=nullif(current_setting('app.user_id',true),'')) WITH CHECK("userId"=nullif(current_setting('app.user_id',true),''));
GRANT SELECT,INSERT,UPDATE ON admission_email_preference TO lumio_app;
CREATE POLICY own_notification ON admission_notification FOR SELECT TO lumio_app USING("recipientUserId"=nullif(current_setting('app.user_id',true),''));
CREATE POLICY read_notification ON admission_notification FOR UPDATE TO lumio_app USING("recipientUserId"=nullif(current_setting('app.user_id',true),'')) WITH CHECK("recipientUserId"=nullif(current_setting('app.user_id',true),''));
GRANT SELECT ON admission_notification TO lumio_app;
GRANT UPDATE("readAt") ON admission_notification TO lumio_app;

-- Narrow worker capability: no audit, images, participant profile or storage keys.
CREATE FUNCTION admission_digest(batch_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; BEGIN
 SELECT jsonb_build_object('registrationId',r.id,'to',u.email,'contestName',r."contestName",'editionName',r."configurationSnapshot"->>'name',
 'items',coalesce((SELECT jsonb_agg(jsonb_build_object('title',w.content->>'title','state',w.state,'reason',w.reason) ORDER BY w."entryId") FROM public.work_decision w
 WHERE w."registrationId"=r.id AND w.content=public.admission_content(w."entryId") AND w."createdAt"<b."dueAt"
 AND w.version=(SELECT max(version) FROM public.work_decision WHERE "entryId"=w."entryId")
 AND EXISTS(SELECT 1 FROM public.admission_notification n WHERE n.id=w.id AND n."recipientUserId"=u.id)
 AND EXISTS(SELECT 1 FROM public.work_decision d WHERE d."entryId"=w."entryId" AND d."createdAt">=b."dueAt"-interval '5 minutes' AND d."createdAt"<b."dueAt")), '[]'::jsonb)) INTO result
 FROM public.admission_email_batch b JOIN public.registration r ON r.id=b."registrationId" AND r."organizationId"=b."organizationId"
 JOIN public.person p ON p.id=r."personId" JOIN public."user" u ON u.id=p."userId" AND u.id=b."recipientUserId"
 JOIN public.organization o ON o.id=r."organizationId" AND o.status='active'
 WHERE b.id=batch_id AND b."dueAt"<=clock_timestamp() AND u."emailVerified" AND coalesce((SELECT enabled FROM public.admission_email_preference WHERE "userId"=u.id),true)
 AND EXISTS(SELECT 1 FROM public.outbox_event ev WHERE ev.id=nullif(current_setting('app.admission_event_id',true),'') AND ev."admissionBatchId"=b.id AND ev."organizationId"=b."organizationId" AND ev.type='admission.digest' AND ev.status IN ('pending','queued'));
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION admission_digest(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_digest(text) TO lumio_worker;
CREATE FUNCTION admission_batch_due(batch_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$ SELECT coalesce((SELECT "dueAt"<=clock_timestamp() FROM public.admission_email_batch WHERE id=batch_id),false) $$;
REVOKE ALL ON FUNCTION admission_batch_due(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_batch_due(text) TO lumio_worker;

-- Match decision lock order: registration BEFORE outbox. Otherwise a decision
-- committing across a five-minute boundary could be omitted from a completed
-- batch, or a worker holding the event lock could deadlock with that decision.
CREATE FUNCTION admission_delivery_lock(event_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM 1 FROM public.registration r JOIN public.admission_email_batch b ON b."registrationId"=r.id AND b."organizationId"=r."organizationId"
 JOIN public.outbox_event ev ON ev."admissionBatchId"=b.id AND ev."organizationId"=b."organizationId"
 WHERE ev.id=event_id AND ev.type='admission.digest' FOR UPDATE OF r;
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMISSION_UNAVAILABLE'; END IF;
END $$;
REVOKE ALL ON FUNCTION admission_delivery_lock(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_delivery_lock(text) TO lumio_worker;

CREATE FUNCTION admission_owner_states(registration_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('entryId',e.id,'title',e.title,'state',CASE WHEN w.content=public.admission_content(e.id) THEN w.state ELSE 'pending' END,
 'historicalFrozen',w.id IS NULL AND EXISTS(SELECT 1 FROM public.jury_release_work WHERE "entryId"=e.id AND "organizationId"=e."organizationId"),
 'reason',CASE WHEN w.content=public.admission_content(e.id) THEN w.reason END,
 'needsReview',w.id IS NOT NULL AND w.content<>public.admission_content(e.id)) ORDER BY e.id),'[]'::jsonb)
 FROM public.entry e JOIN public.registration r ON r.id=e."registrationId" AND r."organizationId"=e."organizationId"
 JOIN public.person p ON p.id=r."personId" JOIN public."user" u ON u.id=p."userId"
 LEFT JOIN LATERAL(SELECT * FROM public.work_decision WHERE "entryId"=e.id ORDER BY version DESC LIMIT 1) w ON true
 WHERE r.id=registration_id AND e.active AND u.id=nullif(current_setting('app.user_id',true),'') AND u."emailVerified"
$$;
REVOKE ALL ON FUNCTION admission_owner_states(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_owner_states(text) TO lumio_app;

CREATE FUNCTION admission_registrations(tenant text,edition_id text,page_number integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; BEGIN
 IF public.can_manage_competitions(tenant) IS DISTINCT FROM true OR NOT EXISTS(SELECT 1 FROM public.edition WHERE id=edition_id AND "organizationId"=tenant) THEN RAISE EXCEPTION 'ADMISSION_UNAVAILABLE'; END IF;
 IF page_number<0 OR page_number>100000 THEN RAISE EXCEPTION 'ADMISSION_INVALID'; END IF;
 SELECT jsonb_build_object('total',(SELECT count(*) FROM public.registration WHERE "organizationId"=tenant AND "editionId"=edition_id),
 'items',coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM(
 SELECT r.id,r."createdAt",(SELECT count(*) FROM public.entry e WHERE e."registrationId"=r.id AND e."organizationId"=tenant AND e.active) AS works
 FROM public.registration r WHERE r."organizationId"=tenant AND r."editionId"=edition_id ORDER BY r.id LIMIT 20 OFFSET page_number*20) x),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION admission_registrations(text,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_registrations(text,text,integer) TO lumio_app;

-- Titles belong to organizer review only, never the anonymous jury projection.
CREATE FUNCTION admission_candidates(tenant text,edition_id text,expected_version integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE candidates jsonb; result jsonb; BEGIN
 candidates:=public.jury_preparation_candidates(tenant,edition_id,expected_version);
 SELECT coalesce(jsonb_agg(c||jsonb_build_object('title',e.title)),'[]'::jsonb) INTO result
 FROM jsonb_array_elements(candidates) c JOIN public.entry e ON e.id=c->>'entryId' AND e."organizationId"=tenant;
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION admission_candidates(text,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_candidates(text,text,integer) TO lumio_app;
