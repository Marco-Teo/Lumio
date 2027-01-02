import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { createDatabase } from '@lumio/database';
import { database } from '../../apps/web/src/server/database';
import { authentication } from '../../apps/web/src/server/auth';
import { emptyEdition } from '../../apps/web/src/lib/competitions';
import {
  saveEdition,
  saveContest,
} from '../../apps/web/src/server/competitions';
import { saveJuryCalendar } from '../../apps/web/src/server/jury/administration';
import {
  organizerDraftInvitation,
  recipientDraftInvitation,
} from '../../apps/web/src/lib/jury-draft-invitations';
import * as adminApi from '../../apps/web/src/app/api/v1/organizations/[organizationId]/jury/[editionId]/draft-invitations/route';
import * as inboxApi from '../../apps/web/src/app/api/jury/draft-invitations/route';
import { GET as works } from '../../apps/web/src/app/api/jury/editions/[editionId]/sections/[sectionCode]/works/route';
import { requestHeaders, responseCookies } from '../fixtures/jury-access';

const origin = 'http://127.0.0.1:3100';
function request(cookie: string, body?: unknown, source = origin) {
  const headers = requestHeaders(cookie);
  headers.set('Origin', source);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  return new Request(origin + '/draft-invitations', {
    headers,
    method: body === undefined ? 'GET' : 'POST',
    body: JSON.stringify(body),
  });
}
async function check(pending: Promise<Response>, status = 200) {
  const response = await pending;
  assert.match(response.headers.get('Cache-Control')!, /private, no-store/);
  assert.equal(response.status, status);
  const value = await response.json();
  if (status >= 400) {
    assert.deepEqual(Object.keys(value).sort(), [
      'code',
      'message',
      'requestId',
    ]);
    assert.doesNotMatch(
      JSON.stringify(value),
      /Prisma|P0001|JURY_|@example|SELECT|sessionId/i,
    );
  }
  return value;
}

test('private draft invitation routes use authenticated sessions and reconcile lost responses', async () => {
  const owner = createDatabase(process.env.MIGRATION_DATABASE_URL!);
  const org = randomUUID(),
    other = randomUUID(),
    ids: string[] = [];
  const auth = authentication();
  const password = randomUUID();
  const hash = await (await auth.$context).password.hash(password);
  // Sign in existing synthetic accounts, then attach the same MFA proof as the SQL fixture.
  async function account(name: string) {
    const id = randomUUID(),
      email = id + '@example.invalid';
    ids.push(id);
    await owner.user.create({ data: { id, email, name, emailVerified: true } });
    await owner.account.create({
      data: {
        id,
        accountId: id,
        userId: id,
        providerId: 'credential',
        password: hash,
      },
    });
    const login = await auth.api.signInEmail({
      body: { email, password },
      asResponse: true,
    });
    assert.equal(login.status, 200);
    const cookie = responseCookies(login);
    const session = await auth.api.getSession({
      headers: requestHeaders(cookie),
    });
    assert.ok(session);
    const sessionId = session.session.id,
      secret = randomUUID();
    await owner.user.update({
      where: { id },
      data: { twoFactorEnabled: true },
    });
    await owner.twoFactor.create({
      data: { id, userId: id, secret, backupCodes: '[]' },
    });
    await owner.jurySessionMfa.create({
      data: {
        sessionId,
        factorId: id,
        method: 'totp',
        factorDigest: createHash('sha256').update(secret).digest('hex'),
      },
    });
    return {
      id,
      email,
      cookie,
      sessionId,
      emailVerified: true,
      twoFactorEnabled: true,
    };
  }
  try {
    const admin = await account('Organizer'),
      a = await account('Tizio'),
      b = await account('Caio'),
      c = await account('Sempronio'),
      foreign = await account('Foreign');
    for (const [id, actor] of [
      [org, admin],
      [other, foreign],
    ] as const) {
      await owner.organization.create({
        data: {
          id,
          name: 'Synthetic',
          slug: 'draft-' + id,
          contactEmail: actor.email,
        },
      });
      await owner.organizationMembership.create({
        data: { organizationId: id, userId: actor.id },
      });
    }
    const contest = await saveContest(admin, org, {
      name: 'Draft jury',
      slug: 'draft-jury',
      description: '',
    });
    const base = Date.now(),
      at = (days: number) => new Date(base + days * 86400000).toISOString();
    const { id: editionId } = await saveEdition(admin, org, contest.id, {
      configuration: {
        ...emptyEdition('Draft jury', 'draft-jury', '2027'),
        regulations: 'Private draft details',
        closesAt: at(1),
        sections: [
          {
            code: 'S',
            name: 'Single',
            type: 'single',
            minImages: 1,
            maxImages: 1,
            feeCents: 0,
            description: '',
            theme: '',
            specificRules: '',
          },
        ],
      },
    });
    const ctx = { params: Promise.resolve({ organizationId: org, editionId }) };
    const schedule = (version: number) =>
      saveJuryCalendar(admin, org, editionId, {
        editionVersion: 1,
        version,
        startsAt: at(2 + version),
        endsAt: at(4),
        timeZone: 'Europe/Rome',
        operation: 'save',
      });
    await schedule(0);
    const command = (email: string) => ({
      operation: 'invite',
      data: { editionVersion: 1, calendarVersion: 1, email, sections: ['S'] },
    });
    const post = (body: unknown, status = 201) =>
      check(adminApi.POST(request(admin.cookie, body), ctx), status);
    const reply = (invitationId: string, decision = 'accepted') => ({
      invitationId,
      decision,
      version: 1,
    });
    const inbox = async (cookie: string) =>
      recipientDraftInvitation
        .array()
        .parse(await check(inboxApi.GET(request(cookie))));
    const list = async () =>
      organizerDraftInvitation
        .array()
        .parse(await check(adminApi.GET(request(admin.cookie), ctx)));
    await check(inboxApi.GET(request('')), 401);
    await check(adminApi.GET(request(foreign.cookie), ctx), 404);
    await check(
      adminApi.POST(request(foreign.cookie, command(a.email)), ctx),
      404,
    );
    await check(
      adminApi.GET(request(admin.cookie), {
        params: Promise.resolve({ organizationId: org, editionId: 'bad' }),
      }),
      400,
    );
    await check(
      adminApi.POST(
        request(admin.cookie, command(a.email), 'https://other.invalid'),
        ctx,
      ),
      403,
    );
    await post(command(randomUUID() + '@example.invalid'), 409);
    for (const extra of [
      { email: 'invalid' },
      { sections: ['S', 'S'] },
      { sessionId: admin.sessionId },
      { calendarVersion: 0 },
      { editionVersion: 2147483648 },
    ]) {
      await post(
        { operation: 'invite', data: { ...command(a.email).data, ...extra } },
        400,
      );
    }
    assert.deepEqual(await list(), []);
    // Ignore the committed response, recover the ID via GET and retry the same request.
    assert.equal(
      (await adminApi.POST(request(admin.cookie, command(a.email)), ctx))
        .status,
      201,
    );
    const [first] = await list();
    await post(command(a.email), 409);
    assert.equal((await list()).length, 1);
    const second = await post(command(b.email)),
      third = await post(command(c.email));
    const mine = await inbox(a.cookie);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].id, first.id);
    assert.doesNotMatch(
      JSON.stringify(mine),
      /recipientName|Private draft details|@example|organizationId|mandates/,
    );
    assert.deepEqual(await inbox(foreign.cookie), []);
    await check(inboxApi.POST(request(b.cookie, reply(first.id))), 404);
    await check(inboxApi.POST(request(a.cookie, reply(first.id), '')), 403);
    await check(
      inboxApi.POST(request(a.cookie, { ...reply(first.id), actorId: b.id })),
      400,
    );
    await check(
      inboxApi.POST(request(a.cookie, { ...reply(first.id), version: 2 })),
      409,
    );
    assert.equal(
      (await inboxApi.POST(request(a.cookie, reply(first.id)))).status,
      200,
    );
    assert.equal((await inbox(a.cookie))[0].status, 'accepted');
    await check(inboxApi.POST(request(a.cookie, reply(first.id))));
    await check(
      inboxApi.POST(request(a.cookie, reply(first.id, 'declined'))),
      409,
    );
    assert.equal(
      await owner.juryDraftEvent.count({ where: { invitationId: first.id } }),
      2,
    );
    await check(inboxApi.POST(request(b.cookie, reply(second.invitationId))));
    assert.deepEqual(
      (await list()).map((i) => [i.recipientName, i.status]).sort(),
      [
        ['Caio', 'accepted'],
        ['Sempronio', 'pending'],
        ['Tizio', 'accepted'],
      ],
    );
    assert.equal(await owner.juryAssignment.count({ where: { editionId } }), 0);
    assert.equal(
      (
        await works(request(a.cookie), {
          params: Promise.resolve({ editionId, sectionCode: 'S' }),
        })
      ).status,
      404,
    );
    const revoke = {
      operation: 'revokeInvitation',
      data: { invitationId: third.invitationId, version: 1 },
    };
    await post(revoke, 200);
    await post(revoke, 200);
    await check(
      inboxApi.POST(request(c.cookie, reply(third.invitationId))),
      409,
    );
    assert.equal((await inbox(c.cookie))[0].status, 'revoked');
    const declined = await post(command(c.email));
    await check(
      inboxApi.POST(
        request(c.cookie, reply(declined.invitationId, 'declined')),
      ),
    );
    const expired = await post(command(c.email));
    await owner.juryDraftInvitation.update({
      where: { id: expired.invitationId },
      data: { createdAt: new Date(at(-4)), expiresAt: new Date(at(-1)) },
    });
    await check(
      inboxApi.POST(request(c.cookie, reply(expired.invitationId))),
      409,
    );
    const pending = await post(command(c.email));
    await schedule(1);
    await check(
      inboxApi.POST(request(c.cookie, reply(pending.invitationId))),
      409,
    );
    assert.deepEqual((await inbox(c.cookie)).map((i) => i.status).sort(), [
      'declined',
      'expired',
      'invalidated',
      'revoked',
    ]);
    assert.equal((await inbox(a.cookie))[0].status, 'invalidated');
    await owner.jurySessionMfa.delete({ where: { sessionId: b.sessionId } });
    await check(inboxApi.GET(request(b.cookie)), 403);
    await owner.user.update({
      where: { id: admin.id },
      data: { emailVerified: false },
    });
    await check(adminApi.GET(request(admin.cookie), ctx), 403);
  } finally {
    const where = { organizationId: { in: [org, other] } };
    await owner.juryDraftEvent.deleteMany({ where });
    await owner.juryDraftInvitation.deleteMany({ where });
    await owner.juryCalendar.deleteMany({ where });
    await owner.auditEvent.deleteMany({ where });
    await owner.section.deleteMany({ where });
    await owner.editionRevision.deleteMany({ where });
    await owner.edition.deleteMany({ where });
    await owner.contest.deleteMany({ where });
    await owner.organizationMembership.deleteMany({ where });
    await owner.organization.deleteMany({
      where: { id: where.organizationId },
    });
    await owner.person.deleteMany({ where: { userId: { in: ids } } });
    await owner.user.deleteMany({ where: { id: { in: ids } } });
    await Promise.all([owner.$disconnect(), database().$disconnect()]);
  }
});
