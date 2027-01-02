import { z } from 'zod';
import type { Prisma } from '@lumio/database';
import { database } from '../database';
import { manage, type CompetitionActor } from '../competitions';
import { juryOperation } from './preparation';
import {
  draftInvitationReply,
  organizerDraftInvitation,
  recipientDraftInvitation,
} from '../../lib/jury-draft-invitations';

type Actor = CompetitionActor & { sessionId: string };
type Target = { organizationId: string; editionId: string };
const version = z.number().int().positive();
const create = z.strictObject({
  editionVersion: version,
  calendarVersion: version,
  email: z.email(),
  sections: z.array(z.string().trim().min(1)).min(1).max(100),
});
const revoke = draftInvitationReply.pick({ invitationId: true, version: true });

function inbox<T>(
  actor: Actor,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return juryOperation(() =>
    database().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
      return run(tx);
    }),
  );
}

export function ownDraftInvitations(actor: Actor) {
  return inbox(actor, async (tx) => {
    const [row] = await tx.$queryRaw<
      { items: unknown }[]
    >`SELECT public.jury_draft_list(${actor.sessionId},NULL,NULL) AS items`;
    return recipientDraftInvitation.array().parse(row.items);
  });
}

export function editionDraftInvitations(actor: Actor, target: Target) {
  return juryOperation(() =>
    manage(actor, target.organizationId, async (tx) => {
      const [row] = await tx.$queryRaw<
        { items: unknown }[]
      >`SELECT public.jury_draft_list(${actor.sessionId},${target.organizationId},${target.editionId}) AS items`;
      return organizerDraftInvitation.array().parse(row.items);
    }),
  );
}

export function createDraftInvitation(
  actor: Actor,
  target: Target,
  input: unknown,
) {
  const data = create.parse(input);
  return juryOperation(() =>
    manage(actor, target.organizationId, async (tx) => {
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT public.jury_draft_write(${actor.sessionId},'create',${target.organizationId},${target.editionId},${data.editionVersion}::int,NULL,${data.email},${JSON.stringify(data.sections)}::jsonb,${data.calendarVersion}::int) AS id`;
      return z.uuid().parse(row.id);
    }),
  );
}

export function revokeDraftInvitation(
  actor: Actor,
  target: Target,
  input: unknown,
) {
  const data = revoke.parse(input);
  return juryOperation(() =>
    manage(actor, target.organizationId, async (tx) => {
      await tx.$executeRaw`SELECT public.jury_draft_write(${actor.sessionId},'revoked',${target.organizationId},${target.editionId},${data.version}::int,${data.invitationId},NULL,NULL,NULL)`;
    }),
  );
}

export function replyToDraftInvitation(actor: Actor, input: unknown) {
  const data = draftInvitationReply.parse(input);
  return inbox(actor, async (tx) => {
    await tx.$executeRaw`SELECT public.jury_draft_write(${actor.sessionId},${data.decision},NULL,NULL,${data.version}::int,${data.invitationId},NULL,NULL,NULL)`;
  });
}
