import type { Prisma } from '@lumio/database';
import { CompetitionError } from '../competitions';
import { submissionReceiptSchema } from '../../lib/registration-submission';

export async function submissionReceiptRow(
  tx: Prisma.TransactionClient,
  registrationId: string,
) {
  const [{ receipt }] = await tx.$queryRaw<
    { receipt: unknown }[]
  >`SELECT public.registration_submission_receipt(${registrationId}) AS receipt`;
  return receipt === null ? null : submissionReceiptSchema.parse(receipt);
}
export async function assertRegistrationMutable(
  tx: Prisma.TransactionClient,
  registrationId: string,
) {
  if (await submissionReceiptRow(tx, registrationId))
    throw new CompetitionError(
      409,
      'L’iscrizione è già stata inviata: i contenuti non sono più modificabili.',
    );
}
