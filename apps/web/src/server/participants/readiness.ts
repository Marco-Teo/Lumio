import { z } from 'zod';
import { database } from '../database';
import { AccessError } from '../authorization';
import { ownRegistration, type ParticipantActor } from './index';
import { profileStatus, snapshotProfile } from '../../lib/participants';
import { editionSchema } from '../../lib/competitions';
import { admissionOwnerStateSchema } from '../../lib/admissions';
import { supportsSubmission } from '../../lib/registration-submission';
import { submissionReceiptRow } from './submission-state';
import {
  readinessObservationSchema,
  readinessProblems,
} from '../../lib/registration-readiness';

export async function registrationReadiness(
  actor: ParticipantActor,
  registrationId: string,
) {
  if (!actor.emailVerified)
    throw new AccessError(403, 'Verifica la tua email.');
  return database().$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
      const registration = await ownRegistration(tx, registrationId);
      const [{ observation }] = await tx.$queryRaw<
        { observation: unknown }[]
      >`SELECT public.registration_readiness(${registrationId}) AS observation`;
      if (!observation) throw new AccessError(404);
      const data = readinessObservationSchema.parse(observation);
      const { profile } = snapshotProfile(registration.profileSnapshot);
      const profileComplete = profileStatus(profile) === 'entries_incomplete';
      const configuration = editionSchema.parse(
        registration.configurationSnapshot,
      );
      const [{ items }] = await tx.$queryRaw<
        { items: unknown }[]
      >`SELECT public.admission_owner_states(${registrationId}) AS items`;
      const admissions = new Map(
        z
          .array(admissionOwnerStateSchema)
          .parse(items)
          .map((state) => [state.entryId, state]),
      );
      const problems = readinessProblems(
        data,
        profileComplete,
        configuration.paymentMode === 'free',
      );
      const receipt = await submissionReceiptRow(tx, registrationId);
      return {
        schemaVersion: 1 as const,
        observedAt: data.observedAt,
        contentToken: data.contentToken,
        profileComplete,
        technicalComplete:
          profileComplete &&
          data.works.length > 0 &&
          data.works.every((work) => work.technicalReady),
        readyAtObservation: problems.length === 0,
        availability: {
          organizationActive: data.organizationActive,
          editionPublished: data.editionPublished,
          editionVersionMatches: data.editionVersionMatches,
          window: data.window,
          free: configuration.paymentMode === 'free',
        },
        submission: {
          policySupported: supportsSubmission(configuration),
          alreadySubmitted: receipt !== null,
          canSubmitNow:
            supportsSubmission(configuration) &&
            receipt === null &&
            problems.length === 0,
          // Compatibility alias: supported policy without an existing receipt,
          // not a promise that the current content/window permits submission.
          available: supportsSubmission(configuration) && !receipt,
          receipt,
          message: receipt
            ? 'Iscrizione inviata: contenuti non modificabili.'
            : supportsSubmission(configuration)
              ? 'Il comando server ricontrolla i requisiti prima di confermare l’invio.'
              : 'L’edizione non supporta l’invio definitivo. Il riepilogo non costituisce un invio.',
        },
        works: data.works.map((work) => ({
          ...work,
          admission: admissions.get(work.id) ?? null,
        })),
        problems,
      };
    },
    { isolationLevel: 'RepeatableRead' },
  );
}
