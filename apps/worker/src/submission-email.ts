import { submissionEmailSchema, openToken } from '@lumio/jobs';
import type { EmailMessage } from '@lumio/jobs/mail';
import { z } from 'zod';

const envelope = z.object({ encryptedReceipt: z.string().min(1) }).strict();

export function submissionEmail(
  event: {
    organizationId: string | null;
    registrationId: string | null;
    payload: unknown;
  },
  key: string,
  appUrl: string,
): EmailMessage {
  const payload = envelope.parse(event.payload);
  const receipt = submissionEmailSchema.parse(
    JSON.parse(openToken(payload.encryptedReceipt, key)),
  );
  if (
    receipt.registrationId !== event.registrationId ||
    receipt.organizationId !== event.organizationId
  )
    throw new Error('INVALID_PAYLOAD');
  const date = new Intl.DateTimeFormat('it-IT', {
    dateStyle: 'long',
    timeStyle: 'long',
    timeZone: 'Europe/Rome',
  }).format(new Date(receipt.submittedAt));
  const link = new URL(`/registrations/${receipt.registrationId}`, appUrl);
  return {
    to: receipt.to,
    subject: 'Lumio — iscrizione definitivamente inviata',
    text: `La tua iscrizione è stata definitivamente inviata.\n\nConcorso: ${receipt.contestName}\nEdizione: ${receipt.editionName}\nData di invio: ${date} (Europe/Rome)\nRiferimento iscrizione: ${receipt.registrationId}\n\nI contenuti inviati non sono più modificabili. L’invio definitivo non equivale all’ammissione amministrativa delle opere, che rimane una decisione separata dell’organizzatore.\n\nAccedi a Lumio per consultare la tua iscrizione:\n${link.toString()}`,
  };
}
