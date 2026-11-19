import { z } from 'zod';
import { database } from '../database';
import { manage, type CompetitionActor } from '../competitions';
import { AccessError } from '../authorization';
import { requireAdministrativeMfa } from '../authorization/administration';
import { juryOperation } from './preparation';
import { juryCalendarInput } from '../../lib/jury-calendar';

const version = z.number().int().positive();
const invitationResult = z.array(
  z.object({ id: z.string(), sectionCode: z.string(), version }).strict(),
);
export const juryInboxSchema = z.array(
  z
    .object({
      id: z.string(),
      version,
      organizationName: z.string(),
      editionName: z.string(),
      sections: z.array(z.string()),
      status: z.enum(['pending', 'accepted', 'revoked', 'expired']),
      expiresAt: z.string(),
    })
    .strict(),
);

export async function juryOverview(
  actor: CompetitionActor,
  organizationId: string,
  editionId: string,
) {
  return manage(actor, organizationId, async (tx) => {
    if (
      !(await tx.edition.findFirst({
        where: { id: editionId, organizationId },
      }))
    )
      throw new AccessError(404);
    const calendar = await tx.juryCalendar.findUnique({ where: { editionId } });
    const invitations = await tx.juryInvitation.findMany({
      where: { editionId, organizationId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        version: true,
        sections: true,
        status: true,
        expiresAt: true,
        recipient: { select: { email: true } },
      },
    });
    const assignments = await tx.juryAssignment.findMany({
      where: { editionId, organizationId },
      select: {
        id: true,
        version: true,
        sectionCode: true,
        revokedAt: true,
        invitationId: true,
      },
    });
    const manifest = await tx.juryRelease.findFirst({
      where: { organizationId, editionId },
      select: { id: true, access: { select: { version: true } } },
    });
    const required = manifest
      ? await tx.juryReleasePhoto.count({
          where: { organizationId, releaseId: manifest.id },
        })
      : 0;
    const images = manifest
      ? await tx.juryImage.groupBy({
          by: ['status'],
          where: {
            organizationId,
            releaseId: manifest.id,
            recipe: 'jury-png-srgb-v1',
          },
          _count: true,
        })
      : [];
    const count = (status: string) =>
      images.find((item) => item.status === status)?._count ?? 0;
    // Use the database clock after all lookups/locks, with the recipient's same
    // inclusive expiry rule. Never rewrite pending invitation history.
    const [clock] = await tx.$queryRaw<
      { instant: Date }[]
    >`SELECT clock_timestamp() AS instant`;
    return {
      preparation: {
        frozen: !!manifest,
        required,
        ready: count('ready'),
        processing: count('processing'),
        failed: count('failed'),
        pending: count('pending'),
        complete: required > 0 && count('ready') === required,
        released: !!manifest?.access,
      },
      calendar: calendar
        ? {
            version: calendar.version,
            startsAt: calendar.startsAt.toISOString(),
            endsAt: calendar.endsAt.toISOString(),
            timeZone: calendar.timeZone,
            concluded: !!calendar.concludedAt,
            finalized: !!calendar.finalizedAt,
          }
        : null,
      invitations: invitations.map((i) => ({
        id: i.id,
        version: i.version,
        sections: z.array(z.string()).parse(i.sections),
        status:
          i.status === 'pending' && i.expiresAt <= clock.instant
            ? 'expired'
            : i.status,
        expiresAt: i.expiresAt.toISOString(),
        recipientEmail: i.recipient.email,
      })),
      assignments: assignments.map((a) => ({
        id: a.id,
        version: a.version,
        sectionCode: a.sectionCode,
        revoked: !!a.revokedAt,
        invitationId: a.invitationId,
      })),
    };
  });
}
export async function saveJuryCalendar(
  actor: CompetitionActor,
  organizationId: string,
  editionId: string,
  input: unknown,
) {
  const data = juryCalendarInput.parse(input);
  return juryOperation(() =>
    manage(actor, organizationId, async (tx) => {
      const [row] = await tx.$queryRaw<
        { version: number }[]
      >`SELECT jury_calendar_save(${organizationId},${editionId},${data.editionVersion},${data.version},${new Date(data.startsAt)}::timestamptz,${new Date(data.endsAt)}::timestamptz,${data.timeZone},${data.operation}) AS version`;
      return { version: row.version };
    }),
  );
}
export async function createJuryInvitation(
  actor: CompetitionActor,
  organizationId: string,
  editionId: string,
  input: unknown,
) {
  const data = z
    .object({
      editionVersion: version,
      email: z.email(),
      sections: z.array(z.string().min(1)).min(1),
    })
    .strict()
    .parse(input);
  return juryOperation(() =>
    manage(actor, organizationId, async (tx) => {
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT jury_invite_create(${organizationId},${editionId},${data.editionVersion},${data.email},${JSON.stringify(data.sections)}::jsonb) AS id`;
      return { id: row.id, version: 1 };
    }),
  );
}
export async function revokeJuryInvitation(
  actor: CompetitionActor,
  organizationId: string,
  editionId: string,
  input: unknown,
) {
  const data = z
    .object({
      editionVersion: version,
      invitationId: z.string().min(1),
      version,
    })
    .strict()
    .parse(input);
  return juryOperation(() =>
    manage(actor, organizationId, async (tx) => {
      await tx.$queryRaw`SELECT jury_invite_revoke(${organizationId},${editionId},${data.editionVersion},${data.invitationId},${data.version})::text`;
      return { revoked: true };
    }),
  );
}
export async function ownJuryInvitations(actor: CompetitionActor) {
  if (!actor.emailVerified) throw new AccessError(403);
  return database().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
    const [row] = await tx.$queryRaw<
      { items: unknown }[]
    >`SELECT own_jury_invitations() AS items`;
    return juryInboxSchema.parse(row.items);
  });
}
export async function acceptJuryInvitation(
  actor: CompetitionActor,
  input: unknown,
) {
  if (!actor.emailVerified) throw new AccessError(403);
  requireAdministrativeMfa(actor);
  const data = z
    .object({ invitationId: z.string().min(1), version })
    .strict()
    .parse(input);
  return juryOperation(() =>
    database().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
      const [row] = await tx.$queryRaw<
        { items: unknown }[]
      >`SELECT jury_invite_accept(${data.invitationId},${data.version}) AS items`;
      return invitationResult.parse(row.items);
    }),
  );
}
