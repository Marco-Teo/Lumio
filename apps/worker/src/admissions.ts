import { z } from 'zod';
import type { Prisma } from '@lumio/database';
import type { EmailMessage } from '@lumio/jobs/mail';

const digestSchema = z.object({
  registrationId: z.string(),
  to: z.email(),
  contestName: z.string(),
  editionName: z.string(),
  items: z.array(
    z.object({
      title: z.string(),
      state: z.enum(['admitted', 'rejected']),
      reason: z.string().nullable(),
    }),
  ),
});
export async function deliverAdmissionDigest(
  tx: Prisma.TransactionClient,
  event: { id: string; admissionBatchId: string | null },
  appUrl: string,
  sendEmail: (message: EmailMessage) => Promise<void>,
) {
  if (!event.admissionBatchId) throw new Error('INVALID_ADMISSION_EVENT');
  await tx.$executeRaw`SELECT set_config('app.admission_event_id',${event.id},true)`;
  const [{ digest }] = await tx.$queryRaw<
    { digest: unknown }[]
  >`SELECT public.admission_digest(${event.admissionBatchId}) AS digest`;
  if (digest === null) return;
  const data = digestSchema.parse(digest);
  if (!data.items.length) return;
  const link = new URL(`/registrations/${data.registrationId}`, appUrl);
  await sendEmail({
    to: data.to,
    subject: 'Lumio — aggiornamento esiti delle opere',
    text: `Concorso: ${data.contestName}\nEdizione: ${data.editionName}\n\n${data.items.map((item) => `${item.title}: ${item.state === 'admitted' ? 'ammessa' : `rifiutata — ${item.reason}`}`).join('\n')}\n\nQuesti esiti aggiornano eventuali comunicazioni precedenti. Consulta lo stato corrente e le scadenze nella tua iscrizione:\n${link}\nL’ammissione non implica la selezione o il rilascio alla giuria.`,
  });
}
