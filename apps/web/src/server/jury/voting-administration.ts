import { Prisma } from '@lumio/database';
import { z } from 'zod';
import {
  manage,
  CompetitionError,
  type CompetitionActor,
} from '../competitions';
import { juryOperation } from './preparation';
import {
  votingOverviewSchema,
  confirmVotingInput,
  activateVotingInput,
} from '../../lib/jury-voting-administration';

type Actor = CompetitionActor & { sessionId: string };
async function overview(
  tx: Prisma.TransactionClient,
  actor: Actor,
  org: string,
  edition: string,
) {
  const [row] = await tx.$queryRaw<
    { value: unknown }[]
  >`SELECT public.jury_voting_overview(${org},${edition},${actor.sessionId}) AS value`;
  return votingOverviewSchema.parse(row?.value);
}
async function operation<T>(action: () => Promise<T>) {
  return juryOperation(async () => {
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
                originalCode: z.string(),
                originalMessage: z.string(),
              }),
            }),
          })
          .safeParse(error.meta);
        if (
          detail.success &&
          detail.data.driverAdapterError.cause.originalCode === 'P0001'
        ) {
          const code = detail.data.driverAdapterError.cause.originalMessage;
          if (code === 'JURY_VOTING_UNSUPPORTED')
            throw new CompetitionError(
              409,
              'Il manifest non supporta il contratto di voto 1–5. Nessuna modalità è stata convertita.',
            );
          if (code === 'JURY_VOTING_UNAVAILABLE')
            throw new CompetitionError(
              409,
              'Attivazione non disponibile. Controlla regole, rilascio delle opere e calendario.',
            );
        }
      }
      throw error;
    }
  });
}
export async function votingOverview(
  actor: Actor,
  org: string,
  edition: string,
) {
  return operation(() =>
    manage(actor, org, (tx) => overview(tx, actor, org, edition)),
  );
}
export async function changeVoting(
  actor: Actor,
  org: string,
  edition: string,
  command: 'confirmVoting' | 'activateVoting',
  input: unknown,
) {
  const data =
    command === 'confirmVoting'
      ? confirmVotingInput.parse(input)
      : activateVotingInput.parse(input);
  return operation(() =>
    manage(actor, org, async (tx, membershipId) => {
      // Same parent ordering as the SQL commands. Serialize observation and audit
      // so duplicate requests cannot append a second transition event.
      await tx.$queryRaw`SELECT id FROM public.edition WHERE id=${edition} AND "organizationId"=${org} FOR UPDATE`;
      const before = await overview(tx, actor, org, edition);
      if ('contract' in data) {
        await tx.$queryRaw`SELECT public.jury_voting_confirm(${org},${edition},${data.editionVersion},${actor.sessionId},${data.contract})`;
      } else {
        await tx.$executeRaw`SELECT public.jury_voting_activate(${org},${edition},${data.editionVersion},${actor.sessionId},${data.rulesId})`;
      }
      const after = await overview(tx, actor, org, edition);
      const field = command === 'confirmVoting' ? 'confirmedAt' : 'activatedAt';
      if (before[field] === null && after[field] !== null) {
        await tx.auditEvent.create({
          data: {
            organizationId: org,
            actorUserId: actor.id,
            actorMembershipId: membershipId,
            entityId: edition,
            action:
              command === 'confirmVoting'
                ? 'jury.voting.confirmed'
                : 'jury.voting.activated',
            before: { rulesId: before.rulesId, at: before[field] },
            after: {
              rulesId: after.rulesId,
              contract: after.contract,
              at: after[field],
            },
          },
        });
      }
      return after; // manage resolves only after the actual transaction commit.
    }),
  );
}
