BEGIN;

-- B3.1 only: no HTTP endpoint, automatic activation, scores aggregation or results.
-- Composite keys preserve the tenant and edition on every voting relationship.
ALTER TABLE public.jury_release_work ADD CONSTRAINT jury_work_vote_target UNIQUE("organizationId","releaseId","entryId");
ALTER TABLE public.jury_assignment ADD CONSTRAINT jury_vote_assignment_context UNIQUE("organizationId","editionId","jurorUserId",id);

CREATE TABLE public.jury_voting_rules (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 "organizationId" text NOT NULL, "editionId" text NOT NULL, "releaseId" text NOT NULL UNIQUE,
 contract text NOT NULL CHECK(contract='score-1-5-v1'),
 "confirmedByUserId" text NOT NULL REFERENCES public."user"(id),
 "confirmedAt" timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 "activatedByUserId" text REFERENCES public."user"(id), "activatedAt" timestamptz(6),
 UNIQUE("organizationId","editionId","releaseId",id), UNIQUE("organizationId","editionId","releaseId"),
 FOREIGN KEY("organizationId","editionId","releaseId") REFERENCES public.jury_release("organizationId","editionId",id),
 CHECK(("activatedAt" IS NULL)=("activatedByUserId" IS NULL))
);
CREATE TABLE public.jury_vote (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 "organizationId" text NOT NULL, "editionId" text NOT NULL, "releaseId" text NOT NULL,
 "entryId" text NOT NULL, "jurorUserId" text NOT NULL REFERENCES public."user"(id), "rulesId" text NOT NULL,
 state text NOT NULL DEFAULT 'unrated' CHECK(state IN ('unrated','scored','abstained')),
 score integer, version integer NOT NULL DEFAULT 0 CHECK(version>=0), "updatedAt" timestamptz(6),
 UNIQUE("releaseId","entryId","jurorUserId"), UNIQUE("organizationId",id),
 FOREIGN KEY("organizationId","releaseId","entryId") REFERENCES public.jury_release_work("organizationId","releaseId","entryId"),
 FOREIGN KEY("organizationId","editionId","releaseId","rulesId") REFERENCES public.jury_voting_rules("organizationId","editionId","releaseId",id),
 CHECK((state='scored' AND score IS NOT NULL AND score BETWEEN 1 AND 5) OR (state<>'scored' AND score IS NULL)),
 CHECK((version=0 AND state='unrated' AND "updatedAt" IS NULL) OR (version>0 AND "updatedAt" IS NOT NULL))
);
CREATE TABLE public.jury_vote_command (
 id text NOT NULL, "jurorUserId" text NOT NULL, "organizationId" text NOT NULL, "editionId" text NOT NULL,
 "voteId" text NOT NULL, "assignmentId" text NOT NULL, "assignmentVersion" integer NOT NULL CHECK("assignmentVersion">0),
 request jsonb NOT NULL, result jsonb NOT NULL, "createdAt" timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY("jurorUserId",id), UNIQUE("organizationId","jurorUserId",id),
 FOREIGN KEY("organizationId","voteId") REFERENCES public.jury_vote("organizationId",id),
 FOREIGN KEY("organizationId","editionId","jurorUserId","assignmentId") REFERENCES public.jury_assignment("organizationId","editionId","jurorUserId",id)
);
CREATE TABLE public.jury_vote_event (
 "organizationId" text NOT NULL, "jurorUserId" text NOT NULL, "commandId" text NOT NULL,
 before jsonb NOT NULL, after jsonb NOT NULL, "createdAt" timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY("jurorUserId","commandId"), UNIQUE("organizationId","jurorUserId","commandId"),
 FOREIGN KEY("organizationId","jurorUserId","commandId") REFERENCES public.jury_vote_command("organizationId","jurorUserId",id)
);
CREATE INDEX jury_vote_own ON public.jury_vote("jurorUserId","releaseId");
CREATE INDEX jury_vote_command_history ON public.jury_vote_command("organizationId","voteId","createdAt");

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['jury_voting_rules','jury_vote','jury_vote_command','jury_vote_event'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,lumio_app,lumio_worker',t);
  EXECUTE format('CREATE POLICY provision ON public.%I TO lumio_migrator USING(true) WITH CHECK(true)',t);
 END LOOP;
END $$;

CREATE FUNCTION public.guard_jury_voting_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 -- Trusted maintenance/test cleanup only; no runtime DELETE grant or capability.
 IF TG_OP='DELETE' THEN
  IF current_user<>'lumio_migrator' THEN RAISE EXCEPTION 'JURY_VOTE_IMMUTABLE'; END IF;
  RETURN OLD;
 END IF;
 IF TG_TABLE_NAME='jury_voting_rules' THEN
  IF (to_jsonb(NEW)-'activatedAt'-'activatedByUserId') IS DISTINCT FROM (to_jsonb(OLD)-'activatedAt'-'activatedByUserId')
   OR OLD."activatedAt" IS NOT NULL OR NEW."activatedAt" IS NULL THEN RAISE EXCEPTION 'JURY_VOTE_IMMUTABLE'; END IF;
 ELSIF TG_TABLE_NAME='jury_vote' THEN
  IF (to_jsonb(NEW)-'state'-'score'-'version'-'updatedAt') IS DISTINCT FROM (to_jsonb(OLD)-'state'-'score'-'version'-'updatedAt')
   OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'JURY_VOTE_IMMUTABLE'; END IF;
 ELSE RAISE EXCEPTION 'JURY_VOTE_IMMUTABLE';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_jury_voting_identity() FROM PUBLIC,lumio_app,lumio_worker;
CREATE TRIGGER jury_rules_identity BEFORE UPDATE OR DELETE ON public.jury_voting_rules FOR EACH ROW EXECUTE FUNCTION public.guard_jury_voting_identity();
CREATE TRIGGER jury_vote_identity BEFORE UPDATE OR DELETE ON public.jury_vote FOR EACH ROW EXECUTE FUNCTION public.guard_jury_voting_identity();
CREATE TRIGGER jury_command_append_only BEFORE UPDATE OR DELETE ON public.jury_vote_command FOR EACH ROW EXECUTE FUNCTION public.guard_jury_voting_identity();
CREATE TRIGGER jury_vote_event_append_only BEFORE UPDATE OR DELETE ON public.jury_vote_event FOR EACH ROW EXECUTE FUNCTION public.guard_jury_voting_identity();

-- Same parent lock order as existing administrative capabilities. Session proof
-- requirements remain those of administrative operations, not jury membership.
CREATE FUNCTION public.jury_voting_admin_lock(tenant text, edition_id text, edition_version integer, session_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor text:=nullif(current_setting('app.user_id',true),''); BEGIN
 PERFORM public.jury_preparation_lock(tenant,edition_id,edition_version,true);
 PERFORM 1 FROM public."user" WHERE id=actor AND "emailVerified" AND "twoFactorEnabled" FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'JURY_UNAVAILABLE'; END IF;
 PERFORM 1 FROM public.session WHERE id=session_id AND "userId"=actor FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.session WHERE id=session_id AND "userId"=actor AND "expiresAt">clock_timestamp()) THEN RAISE EXCEPTION 'JURY_SESSION_INVALID'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.jury_voting_admin_lock(text,text,integer,text) FROM PUBLIC,lumio_app,lumio_worker;

CREATE FUNCTION public.jury_voting_confirm(tenant text, edition_id text, edition_version integer, session_id text, contract_id text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE manifest text; rules_id text; BEGIN
 PERFORM public.jury_voting_admin_lock(tenant,edition_id,edition_version,session_id);
 IF contract_id IS DISTINCT FROM 'score-1-5-v1' THEN RAISE EXCEPTION 'JURY_VOTING_UNSUPPORTED'; END IF;
 SELECT r.id INTO manifest FROM public.jury_release r JOIN public.edition_revision e
  ON e."organizationId"=r."organizationId" AND e."editionId"=r."editionId" AND e.version=r."editionVersion"
  WHERE r."organizationId"=tenant AND r."editionId"=edition_id AND r.state='frozen' AND e.configuration->>'votingMethod'='1-5';
 IF manifest IS NULL THEN RAISE EXCEPTION 'JURY_VOTING_UNSUPPORTED'; END IF;
 SELECT id INTO rules_id FROM public.jury_voting_rules WHERE "releaseId"=manifest;
 IF rules_id IS NULL THEN
  INSERT INTO public.jury_voting_rules("organizationId","editionId","releaseId",contract,"confirmedByUserId")
   VALUES(tenant,edition_id,manifest,contract_id,nullif(current_setting('app.user_id',true),'')) RETURNING id INTO rules_id;
 END IF;
 PERFORM public.jury_voting_admin_lock(tenant,edition_id,edition_version,session_id);
 RETURN rules_id;
END $$;
REVOKE ALL ON FUNCTION public.jury_voting_confirm(text,text,integer,text,text) FROM PUBLIC,lumio_worker;
GRANT EXECUTE ON FUNCTION public.jury_voting_confirm(text,text,integer,text,text) TO lumio_app;

CREATE FUNCTION public.jury_voting_activate(tenant text, edition_id text, edition_version integer, session_id text, rules_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE r public.jury_voting_rules%ROWTYPE; BEGIN
 PERFORM public.jury_voting_admin_lock(tenant,edition_id,edition_version,session_id);
 SELECT * INTO r FROM public.jury_voting_rules WHERE id=rules_id AND "organizationId"=tenant AND "editionId"=edition_id FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.jury_release_access WHERE "organizationId"=tenant AND "editionId"=edition_id AND "releaseId"=r."releaseId")
  OR NOT EXISTS(SELECT 1 FROM public.jury_calendar WHERE "organizationId"=tenant AND "editionId"=edition_id AND "endsAt">clock_timestamp() AND "concludedAt" IS NULL AND "finalizedAt" IS NULL)
  THEN RAISE EXCEPTION 'JURY_VOTING_UNAVAILABLE'; END IF;
 PERFORM public.jury_voting_admin_lock(tenant,edition_id,edition_version,session_id);
 IF r."activatedAt" IS NULL THEN
  UPDATE public.jury_voting_rules SET "activatedAt"=clock_timestamp(),"activatedByUserId"=nullif(current_setting('app.user_id',true),'') WHERE id=r.id;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.jury_voting_activate(text,text,integer,text,text) FROM PUBLIC,lumio_worker;
GRANT EXECUTE ON FUNCTION public.jury_voting_activate(text,text,integer,text,text) TO lumio_app;

-- Private context: never return these internal IDs to a future HTTP caller.
CREATE FUNCTION public.jury_vote_context(session_id text, edition_id text, section_code text, work_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE tenant text; result jsonb; BEGIN
 tenant:=public.jury_access_lock(session_id,edition_id,section_code);
 SELECT jsonb_build_object('organizationId',tenant,'releaseId',w."releaseId",'entryId',w."entryId",'rulesId',r.id,
  'assignmentId',a.id,'assignmentVersion',a.version,'grantToken',encode(sha256(convert_to(a.id||':'||a.version::text,'UTF8')),'hex')) INTO result
 FROM public.jury_release_work w JOIN public.jury_voting_rules r ON r."releaseId"=w."releaseId" AND r."organizationId"=w."organizationId"
 JOIN public.jury_assignment a ON a."organizationId"=w."organizationId" AND a."editionId"=w."editionId" AND a."sectionCode"=w."sectionCode"
 WHERE w."organizationId"=tenant AND w."editionId"=edition_id AND w."sectionCode"=section_code AND w."anonymousCode"=work_code
  AND r.contract='score-1-5-v1' AND r."activatedAt" IS NOT NULL
  AND a."jurorUserId"=nullif(current_setting('app.user_id',true),'') AND a."revokedAt" IS NULL
 FOR SHARE OF r;
 IF result IS NULL THEN RAISE EXCEPTION 'JURY_VOTING_UNAVAILABLE'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.jury_vote_context(text,text,text,text) FROM PUBLIC,lumio_app,lumio_worker;

CREATE FUNCTION public.jury_vote_read(session_id text, edition_id text, section_code text, work_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ctx jsonb; v public.jury_vote%ROWTYPE; BEGIN
 ctx:=public.jury_vote_context(session_id,edition_id,section_code,work_code);
 SELECT * INTO v FROM public.jury_vote WHERE "releaseId"=ctx->>'releaseId' AND "entryId"=ctx->>'entryId' AND "jurorUserId"=nullif(current_setting('app.user_id',true),'');
 PERFORM public.jury_vote_context(session_id,edition_id,section_code,work_code);
 RETURN jsonb_build_object('code',work_code,'rulesId',ctx->>'rulesId','contract','score-1-5-v1','grantToken',ctx->>'grantToken',
  'state',coalesce(v.state,'unrated'),'score',v.score,'version',coalesce(v.version,0),'updatedAt',v."updatedAt");
END $$;
REVOKE ALL ON FUNCTION public.jury_vote_read(text,text,text,text) FROM PUBLIC,lumio_worker;
GRANT EXECUTE ON FUNCTION public.jury_vote_read(text,text,text,text) TO lumio_app;

CREATE FUNCTION public.jury_vote_write(session_id text, edition_id text, section_code text, work_code text,
 rules_id text, grant_token text, expected_version integer, command_id uuid, decision jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ctx jsonb; final_ctx jsonb; actor text:=nullif(current_setting('app.user_id',true),'');
 v public.jury_vote%ROWTYPE; previous jsonb; request_data jsonb; receipt public.jury_vote_command%ROWTYPE;
 answer jsonb; next_state text; next_score integer; changed boolean;
BEGIN
 ctx:=public.jury_vote_context(session_id,edition_id,section_code,work_code);
 IF rules_id IS DISTINCT FROM ctx->>'rulesId' OR grant_token IS DISTINCT FROM ctx->>'grantToken' THEN RAISE EXCEPTION 'JURY_VOTE_CONTEXT_STALE'; END IF;
 IF expected_version IS NULL OR expected_version<0 OR command_id IS NULL OR jsonb_typeof(decision) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'JURY_VOTE_INVALID'; END IF;
 next_state:=decision->>'state';
 IF next_state='scored' THEN
  IF decision-'state'-'score'<>'{}'::jsonb OR jsonb_typeof(decision->'score') IS DISTINCT FROM 'number'
   OR (decision->>'score') !~ '^[1-5]$' THEN RAISE EXCEPTION 'JURY_VOTE_INVALID'; END IF;
  next_score:=(decision->>'score')::integer;
 ELSIF next_state IN ('abstained','unrated') THEN
  IF decision-'state'<>'{}'::jsonb THEN RAISE EXCEPTION 'JURY_VOTE_INVALID'; END IF;
 ELSE RAISE EXCEPTION 'JURY_VOTE_INVALID'; END IF;
 request_data:=jsonb_build_object('edition',edition_id,'section',section_code,'code',work_code,'rulesId',rules_id,
  'grantToken',grant_token,'version',expected_version,'decision',decision);
 -- Transaction-scoped command lock covers the same command aimed at two works.
 -- Hash collisions only serialize unrelated commands; they do not grant access.
 PERFORM pg_advisory_xact_lock(hashtextextended('jury-vote:'||actor||':'||command_id::text,0));
 SELECT * INTO receipt FROM public.jury_vote_command WHERE "jurorUserId"=actor AND id=command_id::text;
 IF FOUND THEN
  final_ctx:=public.jury_vote_context(session_id,edition_id,section_code,work_code);
  IF final_ctx IS DISTINCT FROM ctx THEN RAISE EXCEPTION 'JURY_VOTE_CONTEXT_STALE'; END IF;
  IF receipt.request IS DISTINCT FROM request_data THEN RAISE EXCEPTION 'JURY_VOTE_COMMAND_CONFLICT'; END IF;
  RETURN receipt.result;
 END IF;
 -- No missing-row race: the uniqueness check can wait, then the row is read
 -- in a new statement and locked. Final authorization is deliberately later.
 INSERT INTO public.jury_vote("organizationId","editionId","releaseId","entryId","jurorUserId","rulesId")
 VALUES(ctx->>'organizationId',edition_id,ctx->>'releaseId',ctx->>'entryId',actor,rules_id)
 ON CONFLICT("releaseId","entryId","jurorUserId") DO NOTHING;
 SELECT * INTO v FROM public.jury_vote WHERE "releaseId"=ctx->>'releaseId' AND "entryId"=ctx->>'entryId' AND "jurorUserId"=actor FOR UPDATE;
 final_ctx:=public.jury_vote_context(session_id,edition_id,section_code,work_code);
 IF final_ctx IS DISTINCT FROM ctx THEN RAISE EXCEPTION 'JURY_VOTE_CONTEXT_STALE'; END IF;
 IF v.version IS DISTINCT FROM expected_version THEN RAISE EXCEPTION 'JURY_VOTE_STALE'; END IF;
 previous:=jsonb_build_object('state',v.state,'score',v.score,'version',v.version);
 changed:=ROW(v.state,v.score) IS DISTINCT FROM ROW(next_state,next_score);
 IF changed THEN
  UPDATE public.jury_vote SET state=next_state,score=next_score,version=version+1,"updatedAt"=clock_timestamp()
   WHERE id=v.id RETURNING * INTO v;
 END IF;
 answer:=jsonb_build_object('code',work_code,'rulesId',rules_id,'contract','score-1-5-v1','state',v.state,
  'score',v.score,'version',v.version,'updatedAt',v."updatedAt",'commandId',command_id::text,'changed',changed);
 INSERT INTO public.jury_vote_command(id,"jurorUserId","organizationId","editionId","voteId","assignmentId","assignmentVersion",request,result)
 VALUES(command_id::text,actor,v."organizationId",edition_id,v.id,ctx->>'assignmentId',(ctx->>'assignmentVersion')::integer,request_data,answer);
 IF changed THEN
  INSERT INTO public.jury_vote_event("organizationId","jurorUserId","commandId",before,after)
   VALUES(v."organizationId",actor,command_id::text,previous,jsonb_build_object('state',v.state,'score',v.score,'version',v.version));
 END IF;
 RETURN answer;
END $$;
REVOKE ALL ON FUNCTION public.jury_vote_write(text,text,text,text,text,text,integer,uuid,jsonb) FROM PUBLIC,lumio_worker;
GRANT EXECUTE ON FUNCTION public.jury_vote_write(text,text,text,text,text,text,integer,uuid,jsonb) TO lumio_app;

COMMIT;
