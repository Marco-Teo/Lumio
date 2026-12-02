-- Permissive policies are OR-ed, including outbox_platform. This INSERT-only
-- guard is AND-ed with them for the new event; other event types are unchanged.
CREATE POLICY submission_receipt_guard ON public.outbox_event
AS RESTRICTIVE FOR INSERT TO lumio_app
WITH CHECK (
 type <> 'registration.submission-confirmed'
 OR coalesce((
  "organizationId" IS NOT NULL AND "registrationId" IS NOT NULL
  AND "organizationId"=nullif(current_setting('app.organization_id',true),'')
  AND EXISTS(SELECT 1 FROM public.registration r
   WHERE r.id=outbox_event."registrationId"
   AND r."organizationId"=outbox_event."organizationId")
  AND public.registration_submission_receipt("registrationId") IS NOT NULL
 ),false)
);
