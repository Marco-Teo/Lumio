-- B2.3a: append-only publication and per-session MFA; frozen manifests unchanged.
CREATE TABLE jury_session_mfa (
  "sessionId" text PRIMARY KEY REFERENCES session(id) ON DELETE CASCADE,
  "factorId" text NOT NULL REFERENCES "twoFactor"(id) ON DELETE CASCADE,
  "factorDigest" text NOT NULL,
  method text NOT NULL CHECK(method IN ('totp','backup')),
  "verifiedAt" timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE jury_release_access (
  "releaseId" text PRIMARY KEY, "organizationId" text NOT NULL, "editionId" text NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1 CHECK(version=1),
  fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
  "imageCount" integer NOT NULL CHECK("imageCount">0),
  "releasedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "releasedByUserId" text NOT NULL REFERENCES "user"(id),
  UNIQUE("organizationId","editionId","releaseId"),
  FOREIGN KEY("organizationId","editionId","releaseId") REFERENCES jury_release("organizationId","editionId",id)
);
ALTER TABLE jury_session_mfa ENABLE ROW LEVEL SECURITY;
ALTER TABLE jury_session_mfa FORCE ROW LEVEL SECURITY;
CREATE POLICY provision ON jury_session_mfa TO lumio_migrator USING(true) WITH CHECK(true);
ALTER TABLE jury_release_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE jury_release_access FORCE ROW LEVEL SECURITY;
CREATE POLICY provision ON jury_release_access TO lumio_migrator USING(true) WITH CHECK(true);
CREATE POLICY admin_read ON jury_release_access FOR SELECT TO lumio_app USING(public.can_manage_competitions("organizationId"));
GRANT SELECT ON jury_release_access TO lumio_app;

-- Called only by the trusted successful TOTP/backup authentication hook.
CREATE FUNCTION jury_record_session_mfa(session_id text, factor_method text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF factor_method IS NULL OR factor_method NOT IN ('totp','backup') THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  INSERT INTO public.jury_session_mfa("sessionId","factorId","factorDigest",method)
    SELECT s.id,f.id,encode(sha256(convert_to(f.secret,'UTF8')),'hex'),factor_method
    FROM public.session s JOIN public."user" u ON u.id=s."userId"
    JOIN public."twoFactor" f ON f."userId"=u.id AND f.verified
    WHERE s.id=session_id AND u.id=nullif(current_setting('app.user_id',true),'')
      AND u."emailVerified" AND u."twoFactorEnabled" AND s."expiresAt">clock_timestamp()
    ON CONFLICT("sessionId") DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION jury_record_session_mfa(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_record_session_mfa(text,text) TO lumio_app;

CREATE FUNCTION jury_release_images(tenant_id text, manifest_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT CASE WHEN count(*)>0 AND count(*)=count(i.id) THEN
    jsonb_agg(jsonb_build_object('assetId',i.id,'organizationId',i."organizationId",'recipe',i.recipe,
      'bytes',i.bytes,'sha256',i.sha256) ORDER BY i.id) ELSE NULL END
  FROM public.jury_release_photo p LEFT JOIN public.jury_image i
    ON i."organizationId"=p."organizationId" AND i."releaseId"=p."releaseId" AND i."revisionId"=p."revisionId"
    AND i.recipe='jury-png-srgb-v1' AND i.status='ready'
  WHERE p."organizationId"=tenant_id AND p."releaseId"=manifest_id
$$;
REVOKE ALL ON FUNCTION jury_release_images(text,text) FROM PUBLIC;

CREATE FUNCTION jury_release_plan(tenant_id text, edition_id text, expected_version integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE manifest_id text; images jsonb;
BEGIN
  PERFORM public.jury_preparation_lock(tenant_id,edition_id,expected_version,true);
  IF NOT EXISTS(SELECT 1 FROM public.jury_calendar WHERE "organizationId"=tenant_id AND "editionId"=edition_id
    AND "concludedAt" IS NULL AND "finalizedAt" IS NULL) THEN RAISE EXCEPTION 'JURY_RELEASE_NOT_READY'; END IF;
  SELECT id INTO manifest_id FROM public.jury_release WHERE "organizationId"=tenant_id AND "editionId"=edition_id AND state='frozen';
  images:=public.jury_release_images(tenant_id,manifest_id);
  IF images IS NULL THEN RAISE EXCEPTION 'JURY_RELEASE_NOT_READY'; END IF;
  RETURN jsonb_build_object('releaseId',manifest_id,'images',images,
    'fingerprint',encode(sha256(convert_to(images::text,'UTF8')),'hex'));
END $$;
REVOKE ALL ON FUNCTION jury_release_plan(text,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_release_plan(text,text,integer) TO lumio_app;

CREATE FUNCTION jury_release_confirm(tenant_id text, edition_id text, expected_version integer, manifest_id text, expected_fingerprint text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE plan jsonb; inserted integer;
BEGIN
  plan:=public.jury_release_plan(tenant_id,edition_id,expected_version);
  IF plan->>'releaseId' IS DISTINCT FROM manifest_id OR plan->>'fingerprint' IS DISTINCT FROM expected_fingerprint
    THEN RAISE EXCEPTION 'JURY_STALE'; END IF;
  INSERT INTO public.jury_release_access("releaseId","organizationId","editionId",fingerprint,"imageCount","releasedByUserId")
    VALUES(manifest_id,tenant_id,edition_id,expected_fingerprint,jsonb_array_length(plan->'images'),nullif(current_setting('app.user_id',true),''))
    ON CONFLICT("releaseId") DO NOTHING;
  GET DIAGNOSTICS inserted=ROW_COUNT;
  IF inserted=1 THEN
    INSERT INTO public.audit_event(id,"organizationId","actorUserId","actorMembershipId",action,"entityId",after)
      SELECT gen_random_uuid()::text,tenant_id,m."userId",m.id,'jury.released',manifest_id,
        jsonb_build_object('version',1,'images',jsonb_array_length(plan->'images'),'fingerprint',expected_fingerprint)
      FROM public.organization_membership m WHERE m."organizationId"=tenant_id AND m."userId"=nullif(current_setting('app.user_id',true),'');
  END IF;
  RETURN 1;
END $$;
REVOKE ALL ON FUNCTION jury_release_confirm(text,text,integer,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_release_confirm(text,text,integer,text,text) TO lumio_app;

-- Private helper: parent locks serialize with revocations/calendar/suspension.
-- Session and user locks serialize with logout and account/MFA changes.
CREATE FUNCTION jury_access_lock(session_id text, edition_id text, section_code text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE tenant_id text; actor_id text:=nullif(current_setting('app.user_id',true),''); instant timestamptz;
BEGIN
  SELECT "organizationId" INTO tenant_id FROM public.edition WHERE id=edition_id;
  IF tenant_id IS NULL THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  PERFORM 1 FROM public.organization WHERE id=tenant_id AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  PERFORM 1 FROM public.edition WHERE id=edition_id AND "organizationId"=tenant_id AND status='published' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  PERFORM 1 FROM public."user" WHERE id=actor_id AND "emailVerified" AND "twoFactorEnabled" FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_MFA_REQUIRED'; END IF;
  PERFORM 1 FROM public.session WHERE id=session_id AND "userId"=actor_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_SESSION_INVALID'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.jury_session_mfa p JOIN public."twoFactor" f ON f.id=p."factorId"
    WHERE p."sessionId"=session_id AND f."userId"=actor_id AND f.verified
      AND p."factorDigest"=encode(sha256(convert_to(f.secret,'UTF8')),'hex')) THEN RAISE EXCEPTION 'JURY_MFA_REQUIRED'; END IF;
  IF EXISTS(SELECT 1 FROM public.organization_membership WHERE "organizationId"=tenant_id AND "userId"=actor_id)
    OR EXISTS(SELECT 1 FROM public.registration r JOIN public.person p ON p.id=r."personId" WHERE r."editionId"=edition_id AND p."userId"=actor_id)
    THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.jury_assignment a JOIN public.jury_invitation i
    ON i.id=a."invitationId" AND i."organizationId"=a."organizationId" AND i."editionId"=a."editionId" AND i."recipientUserId"=a."jurorUserId"
    WHERE a."organizationId"=tenant_id AND a."editionId"=edition_id AND a."sectionCode"=section_code
      AND a."jurorUserId"=actor_id AND a."revokedAt" IS NULL AND i.status='accepted'
      AND i."acceptedAt" IS NOT NULL AND i."revokedAt" IS NULL AND i.sections ? section_code)
    THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.jury_release_access a JOIN public.jury_release r
    ON r.id=a."releaseId" AND r."organizationId"=a."organizationId" AND r."editionId"=a."editionId"
    WHERE a."organizationId"=tenant_id AND a."editionId"=edition_id AND r.state='frozen')
    THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  instant:=clock_timestamp();
  IF NOT EXISTS(SELECT 1 FROM public.session WHERE id=session_id AND "userId"=actor_id AND "expiresAt">instant)
    THEN RAISE EXCEPTION 'JURY_SESSION_INVALID'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.jury_calendar c JOIN public.edition_revision r
    ON r."organizationId"=c."organizationId" AND r."editionId"=c."editionId"
    JOIN public.edition d ON d.id=r."editionId" AND d."organizationId"=r."organizationId" AND d.version=r.version
    WHERE c."organizationId"=tenant_id AND c."editionId"=edition_id AND c."concludedAt" IS NULL AND c."finalizedAt" IS NULL
      AND c."startsAt">=(r.configuration->>'closesAt')::timestamptz AND c."startsAt"<=instant AND instant<c."endsAt")
    THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  RETURN tenant_id;
END $$;
REVOKE ALL ON FUNCTION jury_access_lock(text,text,text) FROM PUBLIC;

CREATE FUNCTION jury_works(session_id text, edition_id text, section_code text, after_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE tenant_id text; result jsonb;
BEGIN
  tenant_id:=public.jury_access_lock(session_id,edition_id,section_code);
  SELECT coalesce(jsonb_agg(work ORDER BY work->>'code'),'[]'::jsonb) INTO result FROM (
    SELECT jsonb_build_object('code',w."anonymousCode",'photos',(
      SELECT jsonb_agg(jsonb_build_object('position',p.position,'assetId',i.id) ORDER BY p.position)
      FROM public.jury_release_photo p JOIN public.jury_image i ON i."organizationId"=p."organizationId"
        AND i."releaseId"=p."releaseId" AND i."revisionId"=p."revisionId" AND i.status='ready' AND i.recipe='jury-png-srgb-v1'
      WHERE p."organizationId"=tenant_id AND p."releaseId"=w."releaseId" AND p."entryId"=w."entryId")) AS work
    FROM public.jury_release_work w JOIN public.jury_release_access a ON a."releaseId"=w."releaseId" AND a."organizationId"=w."organizationId"
    WHERE w."organizationId"=tenant_id AND w."editionId"=edition_id AND w."sectionCode"=section_code
      AND (after_code IS NULL OR w."anonymousCode">after_code)
    ORDER BY w."anonymousCode" LIMIT 51
  ) works;
  PERFORM public.jury_access_lock(session_id,edition_id,section_code);
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION jury_works(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_works(text,text,text,text) TO lumio_app;

CREATE FUNCTION jury_image_context(session_id text, edition_id text, section_code text, asset_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE tenant_id text; result jsonb;
BEGIN
  tenant_id:=public.jury_access_lock(session_id,edition_id,section_code);
  SELECT jsonb_build_object('assetId',i.id,'organizationId',i."organizationId",'recipe',i.recipe,'bytes',i.bytes,'sha256',i.sha256)
    INTO result FROM public.jury_image i
    JOIN public.jury_release_photo p ON p."organizationId"=i."organizationId" AND p."releaseId"=i."releaseId" AND p."revisionId"=i."revisionId"
    JOIN public.jury_release_work w ON w."releaseId"=p."releaseId" AND w."entryId"=p."entryId" AND w."organizationId"=p."organizationId"
    JOIN public.jury_release_access a ON a."releaseId"=w."releaseId" AND a."organizationId"=w."organizationId"
    WHERE i.id=asset_id AND i."organizationId"=tenant_id AND w."editionId"=edition_id AND w."sectionCode"=section_code
      AND i.status='ready' AND i.recipe='jury-png-srgb-v1';
  IF result IS NULL THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  PERFORM public.jury_access_lock(session_id,edition_id,section_code);
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION jury_image_context(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_image_context(text,text,text,text) TO lumio_app;
