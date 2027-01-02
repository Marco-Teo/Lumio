import { expect, it } from 'vitest';
import { zonedCalendarInput } from './jury-calendar';
import {
  canProposeDraftInvitation,
  draftInvitationReply,
  draftInvitationWindow,
  draftVotingTerms,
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
  votingMethod: '1-5',
  votingWindow: null,
  status: 'pending',
} as const;
const reply = { invitationId: id, version: 1, decision: 'accepted' } as const;
const calendar = {
  startsAt: '2026-03-08T06:30:00Z',
  endsAt: '2026-03-08T07:30:00Z',
  timeZone: 'America/New_York',
};

it('keeps the reply deadline and voting instants in their own time zones across DST', () => {
  const deadline = draftInvitationWindow(
    new Date('2026-03-01T10:00:00Z'),
    new Date('2026-03-02T10:00:00Z'),
    'pending',
  );
  const invitation = recipientDraftInvitation.parse({
    ...recipient,
    expiresAt: deadline.expiresAt,
    ...draftVotingTerms(recipient, calendar),
  });
  expect(zonedCalendarInput(invitation.expiresAt, invitation.timeZone)).toBe(
    '2026-03-04T11:00',
  );
  const window = invitation.votingWindow!;
  expect(zonedCalendarInput(window.startsAt, window.timeZone)).toBe(
    '2026-03-08T01:30',
  );
  expect(zonedCalendarInput(window.endsAt, window.timeZone)).toBe(
    '2026-03-08T03:30',
  );
  expect(invitation.sections).toEqual(recipient.sections);
});

it('reports a missing window even with a jury date and preserves each configured method', () => {
  for (const votingMethod of [
    '1-5',
    '1-10',
    'yes-no',
    'admission',
    'shortlist',
    'ranking',
  ] as const) {
    const edition = {
      votingMethod,
      juryAt: calendar.startsAt,
      regulations: 'Private draft',
    };
    expect(draftVotingTerms(edition, null)).toEqual({
      votingMethod,
      votingWindow: null,
    });
  }
  for (const bad of [
    { votingMethod: 'future' },
    { votingMethod: undefined },
    { votingWindow: undefined },
    { juryAt: calendar.startsAt },
    { timeZone: '+02:00' },
  ])
    expect(
      recipientDraftInvitation.safeParse({ ...recipient, ...bad }).success,
    ).toBe(false);
});

it('checks the order of instants, including repeated local times, and prevents nested disclosures', () => {
  const repeated = {
    startsAt: '2026-10-25T02:30:00+02:00',
    endsAt: '2026-10-25T02:30:00+01:00',
    timeZone: 'Europe/Rome',
  };
  const internal = {
    ...repeated,
    version: 3,
    finalized: false,
    concluded: false,
  };
  expect(draftVotingTerms(recipient, internal).votingWindow).toEqual(repeated);
  for (const [schema, item] of [
    [recipientDraftInvitation, recipient],
    [organizerDraftInvitation, { ...recipient, recipientName: 'Tizio' }],
  ] as const) {
    expect(
      schema.parse({ ...item, votingWindow: repeated }).votingWindow,
    ).toEqual(repeated);
    for (const bad of [
      internal,
      { ...repeated, startsAt: repeated.endsAt },
      { ...repeated, endsAt: '2026-10-25T00:00:00Z' },
      { ...calendar, startsAt: undefined },
      { ...calendar, endsAt: null },
      { ...calendar, timeZone: 'Invalid/Zone' },
      { ...calendar, timeZone: undefined },
      { ...calendar, startsAt: '2026-03-08T02:30:00' },
      { ...calendar, canVote: true },
      { ...calendar, photos: [] },
    ]) {
      expect(schema.safeParse({ ...item, votingWindow: bad }).success).toBe(
        false,
      );
    }
  }
});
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

it.each([
  'accepted',
  'declined',
  'revoked',
  'invalidated',
  'excluded',
] as const)('keeps %s closed even before expiry', (state) => {
  for (const now of [created, end]) {
    const window = draftInvitationWindow(created, now, state);
    expect(window.status).toBe(state);
    expect(window.canRespond).toBe(false);
    expect(
      matchesOpenDraftInvitation({ ...pending, status: state }, reply, now),
    ).toBe(false);
  }
});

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
  for (const state of [
    'revoked',
    'declined',
    'invalidated',
    'excluded',
    'expired',
  ] as const)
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
