import { Prisma } from '@lumio/database';
import { z } from 'zod';
import { database } from '../database';
import { AccessError } from '../authorization';
import { CompetitionError } from '../competitions';
import { ownRegistration, type ParticipantActor } from './index';
import { submissionReceiptRow } from './submission-state';
import {
  submissionInputSchema,
  submissionReceiptSchema,
} from '../../lib/registration-submission';

export async function submissionReceipt(
  actor: ParticipantActor,
  registrationId: string,
) {
  if (!actor.emailVerified) throw new AccessError(403);
  return database().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
    await ownRegistration(tx, registrationId);
    return submissionReceiptRow(tx, registrationId);
  });
}

export async function submitRegistration(
  actor: ParticipantActor & { sessionId: string },
  registrationId: string,
  input: unknown,
) {
  if (!actor.emailVerified) throw new AccessError(403);
  const data = submissionInputSchema.parse(input);
  try {
    return await database().$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
        await ownRegistration(tx, registrationId);
        const [{ receipt }] = await tx.$queryRaw<
          { receipt: unknown }[]
        >`SELECT public.registration_submit(${registrationId},${data.contentToken},${actor.sessionId}) AS receipt`;
        return submissionReceiptSchema.parse(receipt);
      },
      { isolationLevel: 'ReadCommitted', timeout: 25000 },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2010'
    ) {
      const parsed = z
        .object({
          driverAdapterError: z.object({
            cause: z.object({ originalMessage: z.string() }),
          }),
        })
        .safeParse(error.meta);
      const code = parsed.success
        ? parsed.data.driverAdapterError.cause.originalMessage
        : '';
      if (code === 'SUBMISSION_UNAVAILABLE') throw new AccessError(404);
      if (code === 'SUBMISSION_SESSION') throw new AccessError(401);
      const messages: Record<string, string> = {
        SUBMISSION_POLICY:
          'L’edizione non supporta l’invio definitivo gratuito.',
        SUBMISSION_CLOSED:
          'L’invio non è disponibile: controlla la scadenza e lo stato dell’edizione.',
        SUBMISSION_STALE:
          'Il riepilogo è cambiato. Rileggi i contenuti prima di inviare.',
        SUBMISSION_INCOMPLETE:
          'Completa i dati e tutte le opere e attendi le verifiche tecniche.',
      };
      if (messages[code]) throw new CompetitionError(409, messages[code]);
    }
    throw error;
  }
}
