import { z } from 'zod';
import {
  editionSchema,
  sectionSchema,
  type EditionConfiguration,
} from './competitions';
import { juryCalendarInput } from './jury-calendar';

const label = z.string().trim().min(1);
const version = z.number().int().positive().max(2147483647);
const decision = z.enum(['accepted', 'declined']);
const status = z.enum([
  'pending',
  ...decision.options,
  'expired',
  'revoked',
  'invalidated',
  'excluded',
]);

export const draftInvitationReply = z.strictObject({
  invitationId: z.uuid(),
  version,
  decision,
});

export const draftInvitationCreate = z.strictObject({
  editionVersion: version,
  calendarVersion: version,
  email: z.email().max(254),
  sections: z
    .array(sectionSchema.shape.code)
    .min(1)
    .max(100)
    .refine((codes) => new Set(codes).size === codes.length),
});
export const draftInvitationRevoke = draftInvitationReply.pick({
  invitationId: true,
  version: true,
});
export const draftInvitationCommand = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('invite'),
    data: draftInvitationCreate,
  }),
  z.strictObject({
    operation: z.literal('revokeInvitation'),
    data: draftInvitationRevoke,
  }),
]);

const { startsAt, endsAt, timeZone } = juryCalendarInput.shape;
const votingWindow = z
  .strictObject({ startsAt, endsAt, timeZone })
  .refine((window) => Date.parse(window.startsAt) < Date.parse(window.endsAt));

// A configured method is not proof of activation. Never substitute 1-5.
const votingTerms = z.strictObject({
  votingMethod: editionSchema.shape.votingMethod,
  votingWindow: votingWindow.nullable(),
});

// Use only the organizer's calendar projection. juryAt is a separate reference
// date and cannot supply either boundary, even when the calendar is missing.
export function draftVotingTerms(
  edition: Pick<EditionConfiguration, 'votingMethod'>,
  calendar: z.input<typeof votingWindow> | null,
) {
  return votingTerms.parse({
    votingMethod: edition.votingMethod,
    votingWindow:
      calendar === null
        ? null
        : {
            startsAt: calendar.startsAt,
            endsAt: calendar.endsAt,
            timeZone: calendar.timeZone,
          },
  });
}

// No assignment or access rights are part of either projection.
export const recipientDraftInvitation = z.strictObject({
  id: z.uuid(),
  version,
  organizationName: label,
  competitionName: label,
  editionName: label,
  sections: z
    .array(z.strictObject({ code: label, name: label }))
    .min(1)
    .refine(
      (items) => new Set(items.map((item) => item.code)).size === items.length,
    ),
  status,
  ...votingTerms.shape,
  // Deadline and display zone for the reply only.
  expiresAt: z.iso.datetime({ offset: true }),
  timeZone,
});

export const organizerDraftInvitation = recipientDraftInvitation.extend({
  recipientName: label,
});

export type RecipientDraftInvitation = z.infer<typeof recipientDraftInvitation>;
export type OrganizerDraftInvitation = z.infer<typeof organizerDraftInvitation>;

const responseWindow = 72 * 60 * 60 * 1000;

// Both instants come from the server. Expiry is derived only for pending replies.
export function draftInvitationWindow(
  createdAt: Date,
  serverNow: Date,
  recorded: Exclude<RecipientDraftInvitation['status'], 'expired'>,
) {
  const start = createdAt.getTime();
  const now = serverNow.getTime();
  if (!Number.isFinite(now) || now < start)
    throw new RangeError('Invalid server time');
  const end = start + responseWindow;
  const current: RecipientDraftInvitation['status'] =
    recorded === 'pending' && now >= end ? 'expired' : recorded;
  return {
    expiresAt: new Date(end).toISOString(),
    status: current,
    canRespond: current === 'pending',
  };
}

// Pure precondition only. The future write must recheck ownership and time under lock.
export function matchesOpenDraftInvitation(
  invitation: Pick<RecipientDraftInvitation, 'id' | 'version'> & {
    createdAt: Date;
    status: Exclude<RecipientDraftInvitation['status'], 'expired'>;
  },
  reply: z.infer<typeof draftInvitationReply>,
  serverNow: Date,
) {
  return (
    draftInvitationWindow(invitation.createdAt, serverNow, invitation.status)
      .canRespond &&
    invitation.id === reply.invitationId &&
    invitation.version === reply.version
  );
}

// Internal evidence supplied by the server, never by the reply. A stable key
// survives harmless saves. Recreating a section requires a different key,
// changing its mandate requires a new revision. Neither is the draft row ID.
type SectionMandate = Readonly<{ key: string; revision: number }>;
type InvitationScope = Readonly<{
  organizationId: string;
  editionId: string;
  sections: readonly SectionMandate[];
}>;

// Only a candidate for explicit consideration, never a publication decision.
// Compare the whole invitation with its proposed scope, not the entire edition.
export function canProposeDraftInvitation(
  state: RecipientDraftInvitation['status'],
  invited: InvitationScope,
  proposed: InvitationScope | null,
): boolean {
  if (
    state !== 'accepted' ||
    !proposed ||
    !invited.organizationId ||
    !invited.editionId ||
    invited.organizationId !== proposed.organizationId ||
    invited.editionId !== proposed.editionId ||
    !invited.sections.length ||
    invited.sections.length !== proposed.sections.length
  )
    return false;
  const expected = new Map(invited.sections.map((s) => [s.key, s.revision]));
  if (expected.size !== invited.sections.length) return false;
  return proposed.sections.every(
    ({ key, revision }) =>
      key.trim().length > 0 &&
      Number.isSafeInteger(revision) &&
      revision > 0 &&
      expected.get(key) === revision &&
      expected.delete(key),
  );
}
