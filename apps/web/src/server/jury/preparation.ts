import { z } from 'zod';
import { Prisma } from '@lumio/database';
import {
  manage,
  CompetitionError,
  type CompetitionActor,
} from '../competitions';
import { AccessError } from '../authorization';

// Administrative contracts, NEVER jury response DTOs. No names, titles, paths,
// author fields or client-selected anonymous codes enter the immutable manifest.
export const jurySelectionSchema = z
  .object({
    entryId: z.string().min(1),
    entryVersion: z.number().int().positive(),
    photos: z
      .array(
        z
          .object({
            position: z.number().int().min(1).max(100),
            revisionId: z.string().min(1),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
const candidateSchema = jurySelectionSchema
  .extend({
    sectionCode: z.string().min(1),
    anonymousCode: z.uuidv4(),
  })
  .strict();
const versionSchema = z.number().int().positive();

async function preparation<T>(
  actor: CompetitionActor,
  organizationId: string,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return juryOperation(() => manage(actor, organizationId, action));
}

export async function juryOperation<T>(action: () => Promise<T>) {
  try {
    return await action();
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2010'
    ) {
      const detail = z
        .object({
          driverAdapterError: z.object({
            cause: z.object({
              originalCode: z.literal('P0001'),
              originalMessage: z.string(),
            }),
          }),
        })
        .safeParse(error.meta);
      const code = detail.success
        ? detail.data.driverAdapterError.cause.originalMessage
        : '';
      if (code === 'JURY_UNAVAILABLE') throw new AccessError(404);
      if (code === 'JURY_SESSION_INVALID') throw new AccessError(401);
      if (code === 'JURY_MFA_REQUIRED')
        throw new AccessError(
          403,
          'Completa un nuovo accesso con codice autenticatore o codice di recupero per consultare la giuria.',
        );
      const messages: Record<string, string> = {
        JURY_RELEASE_NOT_READY:
          'Configura il calendario e completa tutte le copie del manifest prima del rilascio.',
        JURY_NOT_FROZEN:
          'Congela prima la selezione delle opere complete. La preparazione non concede accesso alla giuria.',
        JURY_INVITATION_INVALID:
          'L’invito è scaduto, revocato o già utilizzato. Ricarica gli inviti.',
        JURY_INVITEE_UNAVAILABLE:
          'Non è disponibile un account Lumio per questa email.',
        JURY_INVALID_SECTIONS:
          'Seleziona sezioni valide di questa edizione, senza duplicati.',
        JURY_INVALID_CALENDAR:
          'Controlla inizio, fine e fuso: l’inizio non può precedere la chiusura delle iscrizioni.',
        JURY_REOPEN_REQUIRED:
          'Le votazioni sono già chiuse. Serve una riapertura esplicita.',
        JURY_FINALIZED:
          'I risultati sono finalizzati: non sono consentite modifiche o riaperture ordinarie.',
        JURY_CONCLUDED: 'La giuria di questa edizione è conclusa.',
        JURY_STALE: 'La versione è cambiata. Ricarica la preparazione.',
        JURY_NOT_CLOSED:
          'Attendi la scadenza delle iscrizioni prima di selezionare le opere.',
        JURY_INELIGIBLE:
          'Il giurato deve avere email verificata e MFA attiva e non può essere amministratore o partecipante di questa edizione.',
        JURY_DUPLICATE: 'Il giurato è già assegnato a questa sezione.',
        JURY_ALREADY_FROZEN:
          'La selezione è già congelata e non può essere riscritta.',
        JURY_SELECTION_CHANGED:
          'Una delle opere è cambiata o non è completa. Ricarica e verifica la selezione.',
        JURY_INVALID_SELECTION:
          'Seleziona almeno un’opera completa, senza duplicati.',
      };
      if (Object.hasOwn(messages, code))
        throw new CompetitionError(409, messages[code]);
    }
    throw error;
  }
}

export async function revokeJuryAssignment(
  actor: CompetitionActor,
  organizationId: string,
  editionId: string,
  input: unknown,
) {
  const data = z
    .object({
      editionVersion: versionSchema,
      assignmentId: z.string().min(1),
      version: versionSchema,
    })
    .strict()
    .parse(input);
  return preparation(actor, organizationId, async (tx) => {
    await tx.$queryRaw`SELECT public.jury_revoke_assignment(${organizationId},${editionId},${data.editionVersion},${data.assignmentId},${data.version})::text`;
    return { version: data.version + 1, revoked: true } as const;
  });
}

export async function juryPreparationCandidates(
  actor: CompetitionActor,
  organizationId: string,
  editionId: string,
  editionVersion: number,
) {
  versionSchema.parse(editionVersion);
  return preparation(actor, organizationId, async (tx) => {
    const [row] = await tx.$queryRaw<
      { items: unknown }[]
    >`SELECT public.jury_preparation_candidates(${organizationId},${editionId},${editionVersion}) AS items`;
    return z.array(candidateSchema).parse(row.items);
  });
}

export async function freezeJurySelection(
  actor: CompetitionActor,
  organizationId: string,
  editionId: string,
  input: unknown,
) {
  const data = z
    .object({
      editionVersion: versionSchema,
      selection: z.array(jurySelectionSchema).min(1),
    })
    .strict()
    .parse(input);
  return preparation(actor, organizationId, async (tx) => {
    const [row] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT public.jury_freeze_selection(${organizationId},${editionId},${data.editionVersion},${JSON.stringify(data.selection)}::jsonb) AS id`;
    return { id: row.id, state: 'frozen' } as const;
  });
}
