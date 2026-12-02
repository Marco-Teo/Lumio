ALTER TABLE outbox_event DROP CONSTRAINT outbox_event_type_check, DROP CONSTRAINT outbox_event_check;
ALTER TABLE outbox_event ADD CONSTRAINT outbox_event_type_check CHECK(type IN ('organization.invite','system.ping','registration.started','photo.process','admission.digest','registration.submission-confirmed'));
ALTER TABLE outbox_event ADD CONSTRAINT outbox_event_check CHECK(
 (type='admission.digest' AND "organizationId" IS NOT NULL AND "admissionBatchId" IS NOT NULL AND "registrationId" IS NULL AND "invitationId" IS NULL AND "photoRevisionId" IS NULL AND payload='{}'::jsonb)
 OR ("admissionBatchId" IS NULL AND (
 (type='system.ping' AND "organizationId" IS NULL AND "invitationId" IS NULL AND "registrationId" IS NULL AND "photoRevisionId" IS NULL)
 OR (type='organization.invite' AND "organizationId" IS NOT NULL AND "invitationId" IS NOT NULL AND "registrationId" IS NULL AND "photoRevisionId" IS NULL)
 OR (type='registration.submission-confirmed' AND "organizationId" IS NOT NULL AND "invitationId" IS NULL AND "registrationId" IS NOT NULL AND "photoRevisionId" IS NULL AND payload ? 'encryptedReceipt' AND jsonb_typeof(payload->'encryptedReceipt')='string' AND payload=jsonb_build_object('encryptedReceipt',payload->'encryptedReceipt'))
 OR (type='registration.started' AND "organizationId" IS NOT NULL AND "invitationId" IS NULL AND "registrationId" IS NOT NULL AND "photoRevisionId" IS NULL)
 OR (type='photo.process' AND "organizationId" IS NOT NULL AND "invitationId" IS NULL AND "registrationId" IS NULL AND "photoRevisionId" IS NOT NULL AND payload=jsonb_build_object('revisionId',"photoRevisionId")) )));

CREATE POLICY submission_receipt_create ON public.outbox_event FOR INSERT TO lumio_app WITH CHECK (
 type='registration.submission-confirmed'
 AND "organizationId"=nullif(current_setting('app.organization_id',true),'')
 AND EXISTS(SELECT 1 FROM public.registration r WHERE r.id="registrationId" AND r."organizationId"=outbox_event."organizationId")
 AND public.registration_submission_receipt("registrationId") IS NOT NULL
);
