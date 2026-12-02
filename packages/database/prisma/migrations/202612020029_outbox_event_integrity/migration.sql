CREATE FUNCTION public.guard_outbox_event_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF ROW(NEW.id,NEW.type,NEW."organizationId",NEW."registrationId",
        NEW."invitationId",NEW."photoRevisionId",NEW."admissionBatchId",
        NEW.payload,NEW."createdAt")
 IS DISTINCT FROM
    ROW(OLD.id,OLD.type,OLD."organizationId",OLD."registrationId",
        OLD."invitationId",OLD."photoRevisionId",OLD."admissionBatchId",
        OLD.payload,OLD."createdAt") THEN
  RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='OUTBOX_EVENT_IDENTITY_IMMUTABLE';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_outbox_event_identity() FROM PUBLIC,lumio_app,lumio_worker;
CREATE TRIGGER outbox_event_identity_guard BEFORE UPDATE ON public.outbox_event
FOR EACH ROW EXECUTE FUNCTION public.guard_outbox_event_identity();
