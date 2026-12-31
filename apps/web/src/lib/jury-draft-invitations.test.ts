import { expect, it } from 'vitest';
import {
  canProposeDraftInvitation,
  draftInvitationReply,
  draftInvitationWindow,
  matchesOpenDraftInvitation,
  organizerDraftInvitation,
  recipientDraftInvitation,
} from './jury-draft-invitations';

const id = '62938562-45ad-44af-8654-6671ad5388f9';
const created = new Date('2026-03-27T10:00:00Z');
const end = new Date('2026-03-30T10:00:00Z'); // crosses the Rome DST change
const recipient = {
  id,
  version: 1,
  organizationName: 'Circolo',
  competitionName: 'Paesaggi',
  editionName: 'Primavera',
  sections: [
    { code: 'A', name: 'Monti' },
    { code: 'B', name: 'Mari' },
  ],
  expiresAt: end.toISOString(),
  timeZone: 'Europe/Rome',
  status: 'pending',
} as const;
const reply = { invitationId: id, version: 1, decision: 'accepted' } as const;
const pending = {
  id,
  version: 1,
  createdAt: created,
  status: 'pending',
} as const;

it.each([-1, 0, 1])(
  'checks both replies at deadline offset %i ms',
  (offset) => {
    const window = draftInvitationWindow(
      created,
      new Date(end.getTime() + offset),
      'pending',
    );
    expect(window.expiresAt).toBe(end.toISOString());
    expect(window.status).toBe(offset < 0 ? 'pending' : 'expired');
    expect(window.canRespond).toBe(offset < 0);
    for (const decision of ['accepted', 'declined']) {
      const command = draftInvitationReply.parse({ ...reply, decision });
      expect(
        matchesOpenDraftInvitation(
          pending,
          command,
          new Date(end.getTime() + offset),
        ),
      ).toBe(offset < 0);
    }
  },
);

it.each(['accepted', 'declined', 'revoked', 'excluded'] as const)(
  'keeps %s closed even before expiry',
  (state) => {
    for (const now of [created, end]) {
      const window = draftInvitationWindow(created, now, state);
      expect(window.status).toBe(state);
      expect(window.canRespond).toBe(false);
      expect(
        matchesOpenDraftInvitation({ ...pending, status: state }, reply, now),
      ).toBe(false);
    }
  },
);

it('rejects stale, unrelated and out-of-contract responses', () => {
  expect(
    matchesOpenDraftInvitation(pending, { ...reply, version: 2 }, created),
  ).toBe(false);
  expect(
    matchesOpenDraftInvitation(
      pending,
      { ...reply, invitationId: 'other' },
      created,
    ),
  ).toBe(false);
  for (const extra of [
    { decision: 'revoked' },
    { version: 0 },
    { recipientUserId: 'other' },
    { sections: ['A'] },
    { serverNow: 0 },
  ]) {
    expect(draftInvitationReply.safeParse({ ...reply, ...extra }).success).toBe(
      false,
    );
  }
});

const scope = {
  organizationId: 'org',
  editionId: 'edition',
  sections: [
    { key: 'one', revision: 1 },
    { key: 'two', revision: 2 },
  ],
};
it('requires continuity of every mandate, independently of row order or reused labels', () => {
  const [a, b] = scope.sections;
  expect(
    canProposeDraftInvitation('accepted', scope, {
      ...scope,
      sections: [b, a],
    }),
  ).toBe(true);
  for (const proposed of [
    null,
    { ...scope, organizationId: 'other' },
    { ...scope, editionId: 'other' },
    ...[
      [a],
      [a, a],
      [a, { ...b, key: 'replacement' }],
      [a, { ...b, revision: 3 }],
      [a, b, { key: 'three', revision: 1 }],
    ].map((sections) => ({ ...scope, sections })),
  ]) {
    expect(canProposeDraftInvitation('accepted', scope, proposed)).toBe(false);
  }
});

it('allows proposing Tizio and Caio while Sempronio can still reply', () => {
  const people = [
    ['Tizio', 'accepted'],
    ['Caio', 'accepted'],
    ['Sempronio', 'pending'],
  ] as const;
  const candidates = people.filter(([, state]) =>
    canProposeDraftInvitation(
      draftInvitationWindow(created, created, state).status,
      scope,
      scope,
    ),
  );
  expect(candidates.map(([name]) => name)).toEqual(['Tizio', 'Caio']);
  for (const state of ['revoked', 'declined', 'excluded', 'expired'] as const)
    expect(canProposeDraftInvitation(state, scope, scope)).toBe(false);
});

it('limits each projection, including nested section data', () => {
  const organizer = { ...recipient, recipientName: 'Tizio' };
  expect(recipientDraftInvitation.parse(recipient)).toEqual(recipient);
  expect(organizerDraftInvitation.parse(organizer)).toEqual(organizer);
  expect(recipientDraftInvitation.safeParse(organizer).success).toBe(false);
  expect(organizerDraftInvitation.safeParse(recipient).success).toBe(false);
  for (const [schema, item] of [
    [recipientDraftInvitation, recipient],
    [organizerDraftInvitation, organizer],
  ] as const) {
    for (const extra of [
      { draft: {} },
      { invitees: [] },
      { registrations: [] },
      { photos: [] },
      { participant: {} },
      { assignmentId: id },
      { canVote: true },
      { sections: [{ ...recipient.sections[0], photos: [] }] },
      { sections: [] },
      { timeZone: 'invalid' },
      { expiresAt: 'tomorrow' },
    ]) {
      expect(schema.safeParse({ ...item, ...extra }).success).toBe(false);
    }
  }
});
