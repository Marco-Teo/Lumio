-- Private preparation only. The frozen manifest is never changed or released.
ALTER TABLE jury_release_photo ADD CONSTRAINT jury_photo_asset_source
  UNIQUE("organizationId","releaseId","revisionId");
CREATE TABLE jury_image (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "organizationId" text NOT NULL, "releaseId" text NOT NULL, "revisionId" text NOT NULL,
  recipe text NOT NULL CHECK(recipe='jury-png-srgb-v1'),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','ready','failed')),
  generation integer NOT NULL DEFAULT 1 CHECK(generation>0),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  token text, "leaseUntil" timestamptz, "nextAttemptAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "errorCode" text CHECK("errorCode" IN ('SOURCE_UNAVAILABLE','SOURCE_INTEGRITY','UNSUPPORTED_IMAGE','RESOURCE_LIMIT','PREPARATION_FAILED')),
  sha256 text, bytes integer, width integer, height integer, "bitDepth" integer,
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE("releaseId","revisionId",recipe),
  FOREIGN KEY("organizationId","releaseId","revisionId")
    REFERENCES jury_release_photo("organizationId","releaseId","revisionId") ON DELETE RESTRICT,
  CHECK((status='processing')=(token IS NOT NULL AND "leaseUntil" IS NOT NULL)),
  CHECK((status='ready')=(sha256 IS NOT NULL AND bytes IS NOT NULL AND width IS NOT NULL AND height IS NOT NULL AND "bitDepth" IS NOT NULL)),
  CHECK(sha256 IS NULL OR sha256 ~ '^[a-f0-9]{64}$'),
  CHECK(bytes IS NULL OR bytes>0),
  CHECK(width IS NULL OR width>0), CHECK(height IS NULL OR height>0),
  CHECK(width IS NULL OR width::bigint*height<=40000000),
  CHECK("bitDepth" IS NULL OR "bitDepth" IN (8,16))
);
-- Database-wide single rendering slot, independent of BullMQ process count.
CREATE UNIQUE INDEX jury_image_one_processing ON jury_image(status) WHERE status='processing';
CREATE INDEX jury_image_dispatch ON jury_image(status,"nextAttemptAt");
ALTER TABLE jury_image ENABLE ROW LEVEL SECURITY;
ALTER TABLE jury_image FORCE ROW LEVEL SECURITY;
CREATE POLICY provision ON jury_image TO lumio_migrator USING(true) WITH CHECK(true);
CREATE POLICY admin_read ON jury_image FOR SELECT TO lumio_app
  USING(public.can_manage_competitions("organizationId"));
GRANT SELECT ON jury_image TO lumio_app;

CREATE FUNCTION jury_prepare_images(tenant_id text, edition_id text, expected_version integer, retry_failed boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE manifest_id text; affected integer;
BEGIN
  PERFORM public.jury_preparation_lock(tenant_id,edition_id,expected_version,true);
  SELECT id INTO manifest_id FROM public.jury_release
    WHERE "organizationId"=tenant_id AND "editionId"=edition_id AND state='frozen';
  IF manifest_id IS NULL THEN RAISE EXCEPTION 'JURY_NOT_FROZEN'; END IF;
  INSERT INTO public.jury_image("organizationId","releaseId","revisionId",recipe)
    SELECT tenant_id,manifest_id,"revisionId",'jury-png-srgb-v1' FROM public.jury_release_photo
    WHERE "organizationId"=tenant_id AND "releaseId"=manifest_id
    ON CONFLICT("releaseId","revisionId",recipe) DO NOTHING;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF retry_failed IS TRUE THEN
    UPDATE public.jury_image SET status='pending',attempts=0,generation=generation+1,
      "nextAttemptAt"=clock_timestamp(),"errorCode"=NULL
      WHERE "organizationId"=tenant_id AND "releaseId"=manifest_id AND status='failed';
  END IF;
  INSERT INTO public.audit_event(id,"organizationId","actorUserId","actorMembershipId",action,"entityId",after)
    SELECT gen_random_uuid()::text,tenant_id,m."userId",m.id,'jury.images_requested',manifest_id,
      jsonb_build_object('created',affected,'retryFailed',coalesce(retry_failed,false))
    FROM public.organization_membership m WHERE m."organizationId"=tenant_id
      AND m."userId"=nullif(current_setting('app.user_id',true),'');
  RETURN affected;
END $$;
REVOKE ALL ON FUNCTION jury_prepare_images(text,text,integer,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_prepare_images(text,text,integer,boolean) TO lumio_app;

-- Minimal durable dispatch projection. No authors, storage keys or source data.
CREATE FUNCTION jury_image_jobs() RETURNS TABLE(id text,generation integer)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT i.id,i.generation FROM public.jury_image i
    JOIN public.jury_release r ON r.id=i."releaseId" AND r."organizationId"=i."organizationId"
    JOIN public.edition d ON d.id=r."editionId" AND d."organizationId"=r."organizationId"
    JOIN public.organization o ON o.id=i."organizationId"
  WHERE o.status='active' AND d.status='published' AND r.state='frozen' AND
    ((i.status='pending' AND i."nextAttemptAt"<=clock_timestamp()) OR
     (i.status='processing' AND i."leaseUntil"<=clock_timestamp()))
  ORDER BY i."createdAt",i.id LIMIT 50
$$;
REVOKE ALL ON FUNCTION jury_image_jobs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_image_jobs() TO lumio_worker;

CREATE FUNCTION jury_image_claim(task_id text, task_generation integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE task public.jury_image%ROWTYPE; result jsonb;
BEGIN
  -- Short transaction; native rendering never holds a database transaction open.
  PERFORM pg_advisory_xact_lock(190018);
  UPDATE public.jury_image SET status=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END,
    token=NULL,"leaseUntil"=NULL,"errorCode"='PREPARATION_FAILED',"nextAttemptAt"=clock_timestamp()
    WHERE status='processing' AND "leaseUntil"<=clock_timestamp();
  IF EXISTS(SELECT 1 FROM public.jury_image WHERE status='processing') THEN RETURN NULL; END IF;
  SELECT * INTO task FROM public.jury_image WHERE id=task_id FOR UPDATE;
  IF NOT FOUND OR task.generation<>task_generation OR task.status<>'pending'
    OR task.attempts>=5 OR task."nextAttemptAt">clock_timestamp() THEN RETURN NULL; END IF;
  -- These joins are the source authority: never Photo.currentRevision.
  SELECT jsonb_build_object('id',i.id,'organizationId',i."organizationId",'recipe',i.recipe,
    'sourceKey',pr."storageKey",'sourceBytes',pr.bytes,'sourceSha256',pr.sha256)
    INTO result FROM public.jury_image i
    JOIN public.jury_release_photo rp ON rp."organizationId"=i."organizationId" AND rp."releaseId"=i."releaseId" AND rp."revisionId"=i."revisionId"
    JOIN public.jury_release r ON r.id=rp."releaseId" AND r."organizationId"=rp."organizationId"
    JOIN public.edition d ON d.id=r."editionId" AND d."organizationId"=r."organizationId"
    JOIN public.organization o ON o.id=r."organizationId"
    JOIN public.photo_revision pr ON pr.id=rp."revisionId" AND pr."organizationId"=rp."organizationId" AND pr."registrationId"=rp."registrationId"
    JOIN public.photo_processing pp ON pp."revisionId"=pr.id AND pp."organizationId"=pr."organizationId"
    WHERE i.id=task_id AND r.state='frozen' AND d.status='published' AND o.status='active' AND pp.status='ready';
  IF result IS NULL THEN RETURN NULL; END IF;
  UPDATE public.jury_image SET status='processing',token=gen_random_uuid()::text,
    "leaseUntil"=clock_timestamp()+interval '2 minutes',attempts=attempts+1,"errorCode"=NULL
    WHERE id=task_id RETURNING * INTO task;
  RETURN result || jsonb_build_object('token',task.token);
END $$;
REVOKE ALL ON FUNCTION jury_image_claim(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_image_claim(text,integer) TO lumio_worker;

CREATE FUNCTION jury_image_finish(task_id text, claim_token text, output jsonb, failure text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE task public.jury_image%ROWTYPE;
BEGIN
  SELECT * INTO task FROM public.jury_image WHERE id=task_id FOR UPDATE;
  IF NOT FOUND OR task.status<>'processing' OR task.token IS DISTINCT FROM claim_token
    OR task."leaseUntil"<=clock_timestamp() THEN RETURN false; END IF;
  IF failure IS NULL THEN
    IF output IS NULL OR jsonb_typeof(output)<>'object'
      OR (SELECT count(*) FROM jsonb_object_keys(output))<>6
      OR NOT(output ?& ARRAY['recipe','sha256','bytes','width','height','bitDepth'])
      OR output->>'recipe' IS DISTINCT FROM task.recipe THEN RAISE EXCEPTION 'JURY_INVALID_IMAGE'; END IF;
    UPDATE public.jury_image SET status='ready',token=NULL,"leaseUntil"=NULL,"errorCode"=NULL,
      sha256=output->>'sha256',bytes=(output->>'bytes')::integer,width=(output->>'width')::integer,
      height=(output->>'height')::integer,"bitDepth"=(output->>'bitDepth')::integer WHERE id=task_id;
  ELSE
    IF output IS NOT NULL THEN RAISE EXCEPTION 'JURY_INVALID_IMAGE'; END IF;
    UPDATE public.jury_image SET status=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END,
      token=NULL,"leaseUntil"=NULL,"errorCode"=failure,
      "nextAttemptAt"=clock_timestamp()+make_interval(secs=>power(2,attempts)::integer)
      WHERE id=task_id;
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION jury_image_finish(text,text,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_image_finish(text,text,jsonb,text) TO lumio_worker;
