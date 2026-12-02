-- Private classifier: no runtime grants and no owner receipt API reuse.
CREATE FUNCTION public.jury_submission_state(tenant text, registration_id text) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT CASE
 WHEN NOT (r."configurationSnapshot" ? 'submissionPolicy') THEN 'legacy'
 WHEN r."configurationSnapshot"->'submissionPolicy' = '{"id":"free-submission-v1"}'::jsonb
 AND r."configurationSnapshot"->>'paymentMode'='free'
 THEN CASE WHEN EXISTS(SELECT 1 FROM public.registration_submission s
 WHERE s."registrationId"=r.id AND s."organizationId"=r."organizationId")
 THEN 'submitted' ELSE 'pending' END
 ELSE 'unsupported' END
 FROM public.registration r WHERE r.id=registration_id AND r."organizationId"=tenant
$$;
REVOKE ALL ON FUNCTION public.jury_submission_state(text,text) FROM PUBLIC,lumio_app,lumio_worker;

CREATE OR REPLACE FUNCTION jury_work_candidate(tenant_id text, edition_id text, entry_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT public.jury_technical_candidate(tenant_id,edition_id,entry_id)
 WHERE EXISTS(SELECT 1 FROM public.entry e WHERE e.id=entry_id AND e."organizationId"=tenant_id
 AND public.jury_submission_state(tenant_id,e."registrationId") IN ('legacy','submitted'))
 AND public.can_manage_competitions(tenant_id) AND EXISTS(SELECT 1 FROM public.work_decision w WHERE w."entryId"=entry_id AND w."organizationId"=tenant_id AND w.state='admitted'
 AND w.content=public.admission_content(entry_id) AND w.version=(SELECT max(version) FROM public.work_decision WHERE "entryId"=entry_id))
$$;
REVOKE ALL ON FUNCTION jury_work_candidate(text,text,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION admission_works(tenant text, edition_id text, page_number integer, filter_state text, registration_filter text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; BEGIN
 IF public.can_manage_competitions(tenant) IS DISTINCT FROM true OR NOT EXISTS(SELECT 1 FROM public.edition WHERE id=edition_id AND "organizationId"=tenant) THEN RAISE EXCEPTION 'ADMISSION_UNAVAILABLE'; END IF;
 IF page_number<0 OR page_number>100000 OR filter_state NOT IN ('all','pending','admitted','rejected','technical') THEN RAISE EXCEPTION 'ADMISSION_INVALID'; END IF;
 WITH works AS (
 SELECT e.id,e."registrationId",e."sectionCode",e.title,e.version,
 public.jury_submission_state(tenant,e."registrationId") AS "submissionState",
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
