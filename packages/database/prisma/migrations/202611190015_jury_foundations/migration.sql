-- B2.1: administrative preparation only. No jury SELECT policy, file access,
-- worker grant or released state exists in this increment.
CREATE TABLE jury_assignment (
  id text PRIMARY KEY, "organizationId" text NOT NULL, "editionId" text NOT NULL,
  "sectionCode" text NOT NULL, "jurorUserId" text NOT NULL REFERENCES "user"(id),
  "createdByUserId" text NOT NULL REFERENCES "user"(id),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "revokedAt" timestamp(3),
  FOREIGN KEY("organizationId","editionId","sectionCode") REFERENCES section("organizationId","editionId",code)
);
CREATE UNIQUE INDEX jury_assignment_active ON jury_assignment("editionId","sectionCode","jurorUserId") WHERE "revokedAt" IS NULL;
CREATE INDEX jury_assignment_juror ON jury_assignment("jurorUserId","editionId");
CREATE TABLE jury_release (
  id text PRIMARY KEY, "organizationId" text NOT NULL, "editionId" text NOT NULL UNIQUE,
  "editionVersion" integer NOT NULL, "createdByUserId" text NOT NULL REFERENCES "user"(id),
  state text NOT NULL DEFAULT 'frozen' CHECK(state='frozen'),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("organizationId","editionId",id),
  FOREIGN KEY("organizationId","editionId","editionVersion") REFERENCES edition_revision("organizationId","editionId",version)
);
CREATE TABLE jury_release_work (
  "releaseId" text NOT NULL, "organizationId" text NOT NULL, "editionId" text NOT NULL,
  "registrationId" text NOT NULL, "entryId" text NOT NULL, "entryVersion" integer NOT NULL CHECK("entryVersion">0),
  "sectionCode" text NOT NULL, "anonymousCode" text NOT NULL,
  PRIMARY KEY("releaseId","entryId"), UNIQUE("releaseId","anonymousCode"),
  UNIQUE("organizationId","registrationId","releaseId","entryId"),
  FOREIGN KEY("organizationId","editionId","releaseId") REFERENCES jury_release("organizationId","editionId",id),
  FOREIGN KEY("organizationId","registrationId","entryId") REFERENCES entry("organizationId","registrationId",id),
  FOREIGN KEY("organizationId","editionId","sectionCode") REFERENCES section("organizationId","editionId",code)
);
CREATE TABLE jury_release_photo (
  "releaseId" text NOT NULL, "organizationId" text NOT NULL, "registrationId" text NOT NULL,
  "entryId" text NOT NULL, position integer NOT NULL CHECK(position BETWEEN 1 AND 100),
  "revisionId" text NOT NULL,
  PRIMARY KEY("releaseId","entryId",position), UNIQUE("releaseId","revisionId"),
  FOREIGN KEY("organizationId","registrationId","releaseId","entryId") REFERENCES jury_release_work("organizationId","registrationId","releaseId","entryId"),
  FOREIGN KEY("organizationId","registrationId","revisionId") REFERENCES photo_revision("organizationId","registrationId",id)
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['jury_assignment','jury_release','jury_release_work','jury_release_photo'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY provision ON %I TO lumio_migrator USING(true) WITH CHECK(true)',t);
    EXECUTE format('CREATE POLICY preparation_read ON %I FOR SELECT TO lumio_app USING(public.can_manage_competitions("organizationId"))',t);
    EXECUTE format('GRANT SELECT ON %I TO lumio_app',t);
  END LOOP;
END $$;

-- All mutations serialize org -> edition, including raw capability callers.
-- SECURITY DEFINER never treats platform privileges as tenant membership.
CREATE FUNCTION jury_preparation_lock(tenant_id text, edition_id text, expected_version integer, closed_required boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE config jsonb; edition_row public.edition%ROWTYPE;
BEGIN
  IF public.can_manage_competitions(tenant_id) IS DISTINCT FROM true THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  PERFORM 1 FROM public.organization WHERE id=tenant_id AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  SELECT * INTO edition_row FROM public.edition WHERE id=edition_id AND "organizationId"=tenant_id FOR UPDATE;
  IF NOT FOUND OR edition_row.status<>'published' THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  IF edition_row.version IS DISTINCT FROM expected_version THEN RAISE EXCEPTION 'JURY_STALE'; END IF;
  SELECT configuration INTO config FROM public.edition_revision
    WHERE "organizationId"=tenant_id AND "editionId"=edition_id AND version=expected_version;
  IF closed_required AND ((config->>'closesAt') IS NULL OR (config->>'closesAt')::timestamptz > CURRENT_TIMESTAMP) THEN RAISE EXCEPTION 'JURY_NOT_CLOSED'; END IF;
  RETURN config;
END $$;
REVOKE ALL ON FUNCTION jury_preparation_lock(text,text,integer,boolean) FROM PUBLIC;

CREATE FUNCTION jury_assign_section(tenant_id text, edition_id text, expected_version integer, section_code text, juror_id text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE assignment_id text := gen_random_uuid()::text; actor_id text := nullif(current_setting('app.user_id',true),'');
BEGIN
  PERFORM public.jury_preparation_lock(tenant_id,edition_id,expected_version,false);
  IF NOT EXISTS(SELECT 1 FROM public.section WHERE "organizationId"=tenant_id AND "editionId"=edition_id AND code=section_code)
    THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  PERFORM 1 FROM public."user" WHERE id=juror_id AND "emailVerified" AND "twoFactorEnabled" FOR SHARE;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM public.organization_membership WHERE "organizationId"=tenant_id AND "userId"=juror_id)
    OR EXISTS(SELECT 1 FROM public.registration r JOIN public.person p ON p.id=r."personId" WHERE r."editionId"=edition_id AND p."userId"=juror_id)
    THEN RAISE EXCEPTION 'JURY_INELIGIBLE'; END IF;
  IF EXISTS(SELECT 1 FROM public.jury_assignment WHERE "editionId"=edition_id AND "sectionCode"=section_code AND "jurorUserId"=juror_id AND "revokedAt" IS NULL)
    THEN RAISE EXCEPTION 'JURY_DUPLICATE'; END IF;
  INSERT INTO public.jury_assignment(id,"organizationId","editionId","sectionCode","jurorUserId","createdByUserId")
    VALUES(assignment_id,tenant_id,edition_id,section_code,juror_id,actor_id);
  INSERT INTO public.audit_event(id,"organizationId","actorUserId","actorMembershipId",action,"entityId",after)
    SELECT gen_random_uuid()::text,tenant_id,actor_id,m.id,'jury.assigned',assignment_id,jsonb_build_object('editionId',edition_id,'sectionCode',section_code,'jurorUserId',juror_id)
    FROM public.organization_membership m WHERE m."organizationId"=tenant_id AND m."userId"=actor_id;
  RETURN assignment_id;
END $$;
REVOKE ALL ON FUNCTION jury_assign_section(text,text,integer,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_assign_section(text,text,integer,text,text) TO lumio_app;

CREATE FUNCTION jury_revoke_assignment(tenant_id text, edition_id text, expected_version integer, assignment_id text, assignment_version integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor_id text := nullif(current_setting('app.user_id',true),'');
BEGIN
  PERFORM public.jury_preparation_lock(tenant_id,edition_id,expected_version,false);
  UPDATE public.jury_assignment SET "revokedAt"=CURRENT_TIMESTAMP,version=version+1
    WHERE id=assignment_id AND "organizationId"=tenant_id AND "editionId"=edition_id AND version=assignment_version AND "revokedAt" IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_STALE'; END IF;
  INSERT INTO public.audit_event(id,"organizationId","actorUserId","actorMembershipId",action,"entityId",after)
    SELECT gen_random_uuid()::text,tenant_id,actor_id,m.id,'jury.revoked',assignment_id,jsonb_build_object('version',assignment_version+1)
    FROM public.organization_membership m WHERE m."organizationId"=tenant_id AND m."userId"=actor_id;
END $$;
REVOKE ALL ON FUNCTION jury_revoke_assignment(text,text,integer,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_revoke_assignment(text,text,integer,text,integer) TO lumio_app;

-- Inverse conflicts: neither invitation acceptance nor participant registration
-- may turn an assigned juror into an administrator/participant. Parent locks
-- serialize these checks with assignment, even without the TypeScript service.
CREATE FUNCTION guard_jury_role_conflict() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE identity_id text;
BEGIN
  IF TG_TABLE_NAME='organization_membership' THEN
    PERFORM 1 FROM public.organization WHERE id=NEW."organizationId" FOR UPDATE;
    IF EXISTS(SELECT 1 FROM public.jury_assignment WHERE "organizationId"=NEW."organizationId" AND "jurorUserId"=NEW."userId" AND "revokedAt" IS NULL)
      THEN RAISE EXCEPTION 'JURY_ROLE_CONFLICT'; END IF;
  ELSE
    PERFORM 1 FROM public.organization WHERE id=NEW."organizationId" FOR SHARE;
    PERFORM 1 FROM public.edition WHERE id=NEW."editionId" AND "organizationId"=NEW."organizationId" FOR SHARE;
    SELECT "userId" INTO identity_id FROM public.person WHERE id=NEW."personId";
    IF EXISTS(SELECT 1 FROM public.jury_assignment WHERE "editionId"=NEW."editionId" AND "jurorUserId"=identity_id AND "revokedAt" IS NULL)
      THEN RAISE EXCEPTION 'JURY_ROLE_CONFLICT'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_jury_role_conflict() FROM PUBLIC;
CREATE TRIGGER membership_jury_conflict BEFORE INSERT OR UPDATE ON organization_membership FOR EACH ROW EXECUTE FUNCTION guard_jury_role_conflict();
CREATE TRIGGER registration_jury_conflict BEFORE INSERT OR UPDATE OF "personId","editionId","organizationId" ON registration FOR EACH ROW EXECUTE FUNCTION guard_jury_role_conflict();

-- A candidate is a complete active work, never a final registration or a payment
-- assertion. Missing/pending/rejected current revisions exclude the whole work.
CREATE FUNCTION jury_work_candidate(tenant_id text, edition_id text, entry_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT jsonb_build_object('entryId',e.id,'entryVersion',e.version,'sectionCode',e."sectionCode",'anonymousCode',e."anonymousCode",'photos',photos.items)
  FROM public.entry e JOIN public.registration r ON r.id=e."registrationId" AND r."organizationId"=e."organizationId"
  JOIN public.edition d ON d.id=r."editionId" AND d."organizationId"=r."organizationId" AND d.version=r."editionVersion"
  CROSS JOIN LATERAL (SELECT s FROM jsonb_array_elements(r."configurationSnapshot"->'sections') s WHERE s->>'code'=e."sectionCode") section_config
  CROSS JOIN LATERAL (
    SELECT count(*) AS n,bool_and(coalesce(pp.status='ready' AND pr.id IS NOT NULL,false)) AS ready,
      jsonb_agg(jsonb_build_object('position',p.position,'revisionId',pr.id) ORDER BY p.position) AS items
    FROM public.photo p LEFT JOIN public.photo_revision pr ON pr."photoId"=p.id AND pr.number=p."currentRevision" AND pr."organizationId"=p."organizationId" AND pr."registrationId"=p."registrationId"
    LEFT JOIN public.photo_processing pp ON pp."revisionId"=pr.id AND pp."organizationId"=pr."organizationId"
    WHERE p."entryId"=e.id AND p."organizationId"=e."organizationId" AND p."registrationId"=e."registrationId" AND p.active
  ) photos
  WHERE e.id=entry_id AND e."organizationId"=tenant_id AND r."editionId"=edition_id AND e.active
    AND photos.n BETWEEN (s->>'minImages')::integer AND (s->>'maxImages')::integer AND photos.ready
$$;
REVOKE ALL ON FUNCTION jury_work_candidate(text,text,text) FROM PUBLIC;

CREATE FUNCTION jury_preparation_candidates(tenant_id text, edition_id text, expected_version integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.jury_preparation_lock(tenant_id,edition_id,expected_version,true);
  SELECT coalesce(jsonb_agg(candidate ORDER BY candidate->>'entryId'),'[]'::jsonb) INTO result FROM (
    SELECT public.jury_work_candidate(tenant_id,edition_id,e.id) AS candidate
    FROM public.entry e JOIN public.registration r ON r.id=e."registrationId" AND r."organizationId"=e."organizationId"
    WHERE e."organizationId"=tenant_id AND r."editionId"=edition_id
  ) candidates WHERE candidate IS NOT NULL;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION jury_preparation_candidates(text,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_preparation_candidates(text,text,integer) TO lumio_app;

CREATE FUNCTION jury_freeze_selection(tenant_id text, edition_id text, expected_version integer, selection jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE release_id text := gen_random_uuid()::text; chosen jsonb; candidate jsonb; photo jsonb; registration_id text;
  actor_id text := nullif(current_setting('app.user_id',true),'');
BEGIN
  PERFORM public.jury_preparation_lock(tenant_id,edition_id,expected_version,true);
  IF jsonb_typeof(selection) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'JURY_INVALID_SELECTION'; END IF;
  IF jsonb_array_length(selection)<1 THEN RAISE EXCEPTION 'JURY_INVALID_SELECTION'; END IF;
  IF EXISTS(SELECT 1 FROM public.jury_release WHERE "editionId"=edition_id) THEN RAISE EXCEPTION 'JURY_ALREADY_FROZEN'; END IF;
  IF (SELECT count(DISTINCT s->>'entryId') FROM jsonb_array_elements(selection) s)<>jsonb_array_length(selection) THEN RAISE EXCEPTION 'JURY_INVALID_SELECTION'; END IF;
  INSERT INTO public.jury_release(id,"organizationId","editionId","editionVersion","createdByUserId") VALUES(release_id,tenant_id,edition_id,expected_version,actor_id);
  FOR chosen IN SELECT * FROM jsonb_array_elements(selection) LOOP
    candidate := public.jury_work_candidate(tenant_id,edition_id,chosen->>'entryId');
    IF candidate IS NULL OR (candidate-'sectionCode'-'anonymousCode') IS DISTINCT FROM chosen THEN RAISE EXCEPTION 'JURY_SELECTION_CHANGED'; END IF;
    SELECT "registrationId" INTO registration_id FROM public.entry WHERE id=chosen->>'entryId' AND "organizationId"=tenant_id;
    INSERT INTO public.jury_release_work("releaseId","organizationId","editionId","registrationId","entryId","entryVersion","sectionCode","anonymousCode")
      VALUES(release_id,tenant_id,edition_id,registration_id,chosen->>'entryId',(candidate->>'entryVersion')::integer,candidate->>'sectionCode',candidate->>'anonymousCode');
    FOR photo IN SELECT * FROM jsonb_array_elements(candidate->'photos') LOOP
      INSERT INTO public.jury_release_photo("releaseId","organizationId","registrationId","entryId",position,"revisionId")
        VALUES(release_id,tenant_id,registration_id,chosen->>'entryId',(photo->>'position')::integer,photo->>'revisionId');
    END LOOP;
  END LOOP;
  INSERT INTO public.audit_event(id,"organizationId","actorUserId","actorMembershipId",action,"entityId",after)
    SELECT gen_random_uuid()::text,tenant_id,actor_id,m.id,'jury.frozen',release_id,jsonb_build_object('editionId',edition_id,'works',jsonb_array_length(selection),'state','frozen')
    FROM public.organization_membership m WHERE m."organizationId"=tenant_id AND m."userId"=actor_id;
  RETURN release_id;
END $$;
REVOKE ALL ON FUNCTION jury_freeze_selection(text,text,integer,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_freeze_selection(text,text,integer,jsonb) TO lumio_app;
