-- Owner-only observation; no writes, new tables or grants on internal helpers.
CREATE FUNCTION registration_readiness(target_registration text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 WITH owned AS (
   SELECT r.*, d.status AS edition_status, d.version AS edition_version,
          o.status AS organization_status
   FROM public.registration r
   JOIN public.person p ON p.id=r."personId"
   JOIN public."user" u ON u.id=p."userId"
   JOIN public.edition d ON d.id=r."editionId" AND d."organizationId"=r."organizationId"
   JOIN public.organization o ON o.id=r."organizationId"
   WHERE r.id=target_registration
     AND r."organizationId"=nullif(current_setting('app.organization_id',true),'')
     AND u.id=nullif(current_setting('app.user_id',true),'') AND u."emailVerified"
 ), works AS (
   SELECT e.id, e."sectionCode", e.title, e.active,
     public.admission_content(e.id) AS content,
     public.jury_technical_candidate(r."organizationId",r."editionId",e.id) IS NOT NULL AS ready,
     coalesce((SELECT jsonb_agg(jsonb_build_object(
       'position',p.position,'revisionId',pr.id,'currentRevision',p."currentRevision",
       'status',CASE WHEN pr.id IS NULL THEN 'missing_revision'
                     WHEN pp."revisionId" IS NULL THEN 'missing_processing' ELSE pp.status END
     ) ORDER BY p.position)
       FROM public.photo p
       LEFT JOIN public.photo_revision pr ON pr."photoId"=p.id AND pr.number=p."currentRevision"
         AND pr."organizationId"=p."organizationId" AND pr."registrationId"=p."registrationId"
       LEFT JOIN public.photo_processing pp ON pp."revisionId"=pr.id
         AND pp."organizationId"=pr."organizationId" AND pp."registrationId"=pr."registrationId"
       WHERE p."entryId"=e.id AND p."registrationId"=r.id
         AND p."organizationId"=r."organizationId" AND p.active),'[]'::jsonb) AS photos
   FROM owned r JOIN public.entry e ON e."registrationId"=r.id AND e."organizationId"=r."organizationId"
 )
 SELECT jsonb_build_object(
   'observedAt',statement_timestamp(),
   'organizationActive',r.organization_status='active',
   'editionPublished',r.edition_status='published',
   'editionVersionMatches',r.edition_version=r."editionVersion",
   'window',CASE
     WHEN r."configurationSnapshot"->>'opensAt' IS NULL OR r."configurationSnapshot"->>'closesAt' IS NULL THEN 'unconfigured'
     WHEN statement_timestamp()<(r."configurationSnapshot"->>'opensAt')::timestamptz THEN 'upcoming'
     WHEN statement_timestamp()<(r."configurationSnapshot"->>'closesAt')::timestamptz THEN 'open'
     ELSE 'closed' END,
   'contentToken',encode(sha256(convert_to(jsonb_build_object(
     'schemaVersion',1,'registrationId',r.id,'version',r.version,
     'profile',r."profileSnapshot",'configuration',r."configurationSnapshot",
     'regulationsAcceptedAt',r."regulationsAcceptedAt",'privacyAcknowledgedAt',r."privacyAcknowledgedAt",
     'works',coalesce((SELECT jsonb_agg(jsonb_build_object('content',w.content,'photos',w.photos) ORDER BY w.id) FROM works w),'[]'::jsonb)
   )::text,'UTF8')),'hex'),
   'works',coalesce((SELECT jsonb_agg(jsonb_build_object(
     'id',w.id,'sectionCode',w."sectionCode",'title',w.title,'technicalReady',w.ready,
     'photos',coalesce((SELECT jsonb_agg(jsonb_build_object('position',p->'position','status',p->'status') ORDER BY (p->>'position')::int)
                       FROM jsonb_array_elements(w.photos) p),'[]'::jsonb)
   ) ORDER BY w.id) FROM works w WHERE w.active),'[]'::jsonb)
 ) FROM owned r
$$;

REVOKE ALL ON FUNCTION registration_readiness(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION registration_readiness(text) FROM lumio_worker;
GRANT EXECUTE ON FUNCTION registration_readiness(text) TO lumio_app;
