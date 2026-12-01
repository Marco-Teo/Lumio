import { z } from 'zod';
import { database } from '../database';
import { AccessError } from '../authorization';
import { ownRegistration, type ParticipantActor } from './index';
import { profileStatus, snapshotProfile } from '../../lib/participants';
import { editionSchema } from '../../lib/competitions';
import { admissionOwnerStateSchema } from '../../lib/admissions';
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
          available: false as const,
          message:
            'L’invio definitivo non è ancora disponibile. Il futuro invio dovrà ricontrollare tutti i requisiti.',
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
