-- Metadata only. Images and work listings still require the B2.3a capabilities.
CREATE FUNCTION jury_assignments(session_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor_id text:=nullif(current_setting('app.user_id',true),''); item record;
  instant timestamptz; result jsonb:='[]'::jsonb; availability text;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.session s JOIN public."user" u ON u.id=s."userId"
    JOIN public.jury_session_mfa p ON p."sessionId"=s.id
    JOIN public."twoFactor" f ON f.id=p."factorId" AND f."userId"=u.id
    WHERE s.id=session_id AND u.id=actor_id AND s."expiresAt">clock_timestamp()
      AND u."emailVerified" AND u."twoFactorEnabled" AND f.verified
      AND p."factorDigest"=encode(sha256(convert_to(f.secret,'UTF8')),'hex'))
    THEN RAISE EXCEPTION 'JURY_MFA_REQUIRED'; END IF;
  FOR item IN SELECT DISTINCT a."organizationId" AS tenant,a."editionId" AS edition,a."sectionCode" AS section
    FROM public.jury_assignment a WHERE a."jurorUserId"=actor_id AND a."revokedAt" IS NULL
    ORDER BY a."organizationId",a."editionId",a."sectionCode"
  LOOP
    -- Same lock order as B2.3a and administrative mutations.
    PERFORM 1 FROM public.organization WHERE id=item.tenant AND status='active' FOR SHARE;
    IF NOT FOUND THEN CONTINUE; END IF;
    PERFORM 1 FROM public.edition WHERE id=item.edition AND "organizationId"=item.tenant AND status='published' FOR SHARE;
    IF NOT FOUND THEN CONTINUE; END IF;
    PERFORM 1 FROM public."user" WHERE id=actor_id AND "emailVerified" AND "twoFactorEnabled" FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'JURY_MFA_REQUIRED'; END IF;
    PERFORM 1 FROM public.session WHERE id=session_id AND "userId"=actor_id FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'JURY_SESSION_INVALID'; END IF;
    IF EXISTS(SELECT 1 FROM public.organization_membership WHERE "organizationId"=item.tenant AND "userId"=actor_id)
      OR EXISTS(SELECT 1 FROM public.registration r JOIN public.person p ON p.id=r."personId"
        WHERE r."editionId"=item.edition AND p."userId"=actor_id)
      THEN CONTINUE; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.jury_assignment a JOIN public.jury_invitation i
      ON i.id=a."invitationId" AND i."organizationId"=a."organizationId" AND i."editionId"=a."editionId"
      AND i."recipientUserId"=a."jurorUserId"
      WHERE a."organizationId"=item.tenant AND a."editionId"=item.edition AND a."sectionCode"=item.section
        AND a."jurorUserId"=actor_id AND a."revokedAt" IS NULL AND i.status='accepted'
        AND i."acceptedAt" IS NOT NULL AND i."revokedAt" IS NULL AND i.sections ? item.section)
      THEN CONTINUE; END IF;
    instant:=clock_timestamp();
    availability:='unavailable';
    SELECT CASE WHEN c."concludedAt" IS NOT NULL OR c."finalizedAt" IS NOT NULL OR instant>=c."endsAt" THEN 'closed'
      WHEN instant<c."startsAt" THEN 'upcoming'
      WHEN NOT EXISTS(SELECT 1 FROM public.jury_release r WHERE r."editionId"=item.edition AND r.state='frozen') THEN 'unavailable'
      WHEN EXISTS(SELECT 1 FROM public.jury_release r WHERE r."editionId"=item.edition
        AND public.jury_release_images(item.tenant,r.id) IS NULL) THEN 'preparing'
      WHEN NOT EXISTS(SELECT 1 FROM public.jury_release_access WHERE "editionId"=item.edition) THEN 'unreleased'
      ELSE 'available' END INTO availability FROM public.jury_calendar c WHERE c."editionId"=item.edition;
    IF availability='available' THEN
      -- Never infer operational access from metadata or the existence of an assignment.
      BEGIN
        PERFORM public.jury_access_lock(session_id,item.edition,item.section);
      EXCEPTION WHEN raise_exception THEN availability:='unavailable'; END;
    END IF;
    SELECT result || jsonb_build_array(jsonb_build_object('editionId',d.id,'editionName',d.name,
      'sectionCode',s.code,'sectionName',s.name,'status',coalesce(availability,'unavailable'),
      'startsAt',c."startsAt",'endsAt',c."endsAt",'timeZone',c."timeZone")) INTO result
      FROM public.edition d JOIN public.section s ON s."editionId"=d.id AND s."organizationId"=d."organizationId" AND s.code=item.section
      LEFT JOIN public.jury_calendar c ON c."editionId"=d.id WHERE d.id=item.edition;
  END LOOP;
  IF NOT EXISTS(SELECT 1 FROM public.session s JOIN public."user" u ON u.id=s."userId"
    JOIN public.jury_session_mfa p ON p."sessionId"=s.id JOIN public."twoFactor" f ON f.id=p."factorId" AND f."userId"=u.id
    WHERE s.id=session_id AND u.id=actor_id AND s."expiresAt">clock_timestamp() AND u."emailVerified"
      AND u."twoFactorEnabled" AND f.verified AND p."factorDigest"=encode(sha256(convert_to(f.secret,'UTF8')),'hex'))
    THEN RAISE EXCEPTION 'JURY_SESSION_INVALID'; END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION jury_assignments(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_assignments(text) TO lumio_app;
