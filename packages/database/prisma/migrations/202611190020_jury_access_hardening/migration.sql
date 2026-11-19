-- Keep migration 19 immutable. Bind attestations to the observed factor version
-- and revalidate the administrative HTTP session at release confirmation.
REVOKE EXECUTE ON FUNCTION jury_record_session_mfa(text,text) FROM lumio_app;
CREATE FUNCTION jury_record_session_mfa(session_id text, factor_method text, expected_factor text, expected_digest text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF factor_method IS NULL OR factor_method NOT IN ('totp','backup') THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  INSERT INTO public.jury_session_mfa("sessionId","factorId","factorDigest",method)
    SELECT s.id,f.id,encode(sha256(convert_to(f.secret,'UTF8')),'hex'),factor_method
    FROM public.session s JOIN public."user" u ON u.id=s."userId"
    JOIN public."twoFactor" f ON f."userId"=u.id AND f.verified
    WHERE s.id=session_id AND u.id=nullif(current_setting('app.user_id',true),'')
      AND u."emailVerified" AND u."twoFactorEnabled" AND s."expiresAt">clock_timestamp()
      AND f.id=expected_factor AND encode(sha256(convert_to(f.secret,'UTF8')),'hex')=expected_digest
    ON CONFLICT("sessionId") DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION jury_record_session_mfa(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_record_session_mfa(text,text,text,text) TO lumio_app;

REVOKE EXECUTE ON FUNCTION jury_release_confirm(text,text,integer,text,text) FROM lumio_app;
CREATE FUNCTION jury_release_confirm_authenticated(tenant_id text, edition_id text, expected_version integer, manifest_id text, expected_fingerprint text, session_id text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor_id text:=nullif(current_setting('app.user_id',true),'');
BEGIN
  PERFORM public.jury_preparation_lock(tenant_id,edition_id,expected_version,true);
  PERFORM 1 FROM public."user" WHERE id=actor_id AND "emailVerified" AND "twoFactorEnabled" FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
  PERFORM 1 FROM public.session WHERE id=session_id AND "userId"=actor_id FOR SHARE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.session WHERE id=session_id AND "userId"=actor_id AND "expiresAt">clock_timestamp())
    THEN RAISE EXCEPTION 'JURY_SESSION_INVALID'; END IF;
  RETURN public.jury_release_confirm(tenant_id,edition_id,expected_version,manifest_id,expected_fingerprint);
END $$;
REVOKE ALL ON FUNCTION jury_release_confirm_authenticated(text,text,integer,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jury_release_confirm_authenticated(text,text,integer,text,text,text) TO lumio_app;
