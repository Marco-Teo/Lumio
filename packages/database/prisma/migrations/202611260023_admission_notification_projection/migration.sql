-- B2.4.1: read capabilities only. Decision history, outbox and manifests are untouched.
CREATE FUNCTION admission_notice_thumbnail(notice_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('organizationId',pr."organizationId",'revisionId',pr.id,'previewKey',pp."previewKey")
 FROM public.admission_notification n
 JOIN public.work_decision w ON w.id=n.id AND w."organizationId"=n."organizationId"
 JOIN public.registration r ON r.id=n."registrationId" AND r."organizationId"=n."organizationId"
 JOIN public.person person ON person.id=r."personId"
 JOIN public."user" u ON u.id=person."userId" AND u.id=n."recipientUserId" AND u."emailVerified"
 JOIN public.entry e ON e.id=n."entryId" AND e."organizationId"=n."organizationId" AND e.active
 JOIN LATERAL (SELECT value->>'revisionId' AS id FROM jsonb_array_elements(w.content->'photos') ORDER BY (value->>'position')::integer LIMIT 1) first_photo ON true
 JOIN public.photo_revision pr ON pr.id=first_photo.id
 JOIN public.photo p ON p.id=pr."photoId" AND p."entryId"=e.id AND p."organizationId"=e."organizationId" AND p.active AND p."currentRevision"=pr.number
 JOIN public.photo_processing pp ON pp."revisionId"=pr.id AND pp.status='ready'
 WHERE n.id=notice_id AND u.id=nullif(current_setting('app.user_id',true),'')
 AND pr."organizationId"=n."organizationId" AND pr."registrationId"=n."registrationId"
 AND pp."previewKey"=pr."organizationId"||'/preview/'||pr.id
 AND w.version=(SELECT max(version) FROM public.work_decision WHERE "entryId"=w."entryId")
$$;
REVOKE ALL ON FUNCTION admission_notice_thumbnail(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_notice_thumbnail(text) TO lumio_app;

CREATE FUNCTION admission_current_notifications(registration_filter text DEFAULT NULL,page_number integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; BEGIN
 IF page_number IS NULL OR page_number<0 OR page_number>100000 THEN RAISE EXCEPTION 'ADMISSION_INVALID'; END IF;
 WITH current_notices AS MATERIALIZED (
  SELECT n.id,n."registrationId",n."entryId",n."readAt",w."createdAt",w.state,w.reason,w.content->>'title' AS title,
   r."contestName",r."configurationSnapshot"->>'name' AS "editionName",e.active AS available,
   w.content IS DISTINCT FROM public.admission_content(w."entryId") AS "needsReview",
   CASE WHEN w.content=public.admission_content(w."entryId") THEN w.state ELSE 'pending' END AS "currentState"
  FROM public.admission_notification n
  JOIN public.work_decision w ON w.id=n.id AND w."organizationId"=n."organizationId" AND w."registrationId"=n."registrationId" AND w."entryId"=n."entryId"
  JOIN public.registration r ON r.id=n."registrationId" AND r."organizationId"=n."organizationId"
  JOIN public.person p ON p.id=r."personId"
  JOIN public."user" u ON u.id=p."userId" AND u.id=n."recipientUserId" AND u."emailVerified"
  JOIN public.entry e ON e.id=n."entryId" AND e."organizationId"=n."organizationId"
  WHERE u.id=nullif(current_setting('app.user_id',true),'')
  AND w.version=(SELECT max(version) FROM public.work_decision WHERE "entryId"=w."entryId")
 ), filtered AS (SELECT * FROM current_notices WHERE registration_filter IS NULL OR "registrationId"=registration_filter),
 page AS (SELECT * FROM filtered ORDER BY "createdAt" DESC,id DESC LIMIT 20 OFFSET page_number*20)
 SELECT jsonb_build_object(
  'items',coalesce((SELECT jsonb_agg(to_jsonb(p)||jsonb_build_object('superseded',p."needsReview",'thumbnailAvailable',public.admission_notice_thumbnail(p.id) IS NOT NULL) ORDER BY p."createdAt" DESC,p.id DESC) FROM page p),'[]'::jsonb),
  'total',(SELECT count(*) FROM filtered),
  'unread',(SELECT count(*) FROM current_notices WHERE "readAt" IS NULL),
  'page',page_number,
  'states',CASE WHEN registration_filter IS NULL THEN '[]'::jsonb ELSE public.admission_owner_states(registration_filter) END,
  'enabled',coalesce((SELECT enabled FROM public.admission_email_preference WHERE "userId"=nullif(current_setting('app.user_id',true),'')),true)
 ) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION admission_current_notifications(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admission_current_notifications(text,integer) TO lumio_app;
