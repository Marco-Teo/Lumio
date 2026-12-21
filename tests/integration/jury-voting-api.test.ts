import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { juryVotingFixture } from '../fixtures/jury-voting';
import { requestHeaders } from '../fixtures/jury-access';
import {
  juryVoteCurrentResponseSchema,
  juryVoteReceiptResponseSchema,
  juryVoteErrorSchema,
  type JuryVoteInput,
} from '../../apps/web/src/lib/jury-voting';
import {
  GET,
  HEAD,
  POST,
} from '../../apps/web/src/app/api/jury/editions/[editionId]/sections/[sectionCode]/works/[workCode]/vote/route';
import {
  createJuryInvitation,
  acceptJuryInvitation,
} from '../../apps/web/src/server/jury/administration';

type Fixture = Awaited<ReturnType<typeof juryVotingFixture>>;
async function call(
  f: Fixture,
  method = 'GET',
  body?: unknown,
  options: {
    cookie?: string;
    target?: typeof f.target;
    origin?: string;
    query?: string;
    signal?: AbortSignal;
  } = {},
) {
  const headers = requestHeaders(options.cookie ?? f.verifiedCookie);
  if (options.origin !== undefined) {
    if (options.origin) headers.set('Origin', options.origin);
    else headers.delete('Origin');
  }
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  headers.set('If-None-Match', '*');
  headers.set('Range', 'bytes=0-1');
  const request = new Request(
    `http://127.0.0.1:3100${f.path}${options.query ?? ''}`,
    {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: options.signal,
    },
  );
  return { GET, HEAD, POST }[method as 'GET' | 'HEAD' | 'POST'](request, {
    params: Promise.resolve(options.target ?? f.target),
  });
}
async function current(f: Fixture) {
  const r = await call(f);
  assert.equal(r.status, 200);
  return juryVoteCurrentResponseSchema.parse(await r.json()).evaluation;
}
async function input(
  f: Fixture,
  state: 'scored' | 'unrated' | 'abstained' = 'scored',
  score = 3,
): Promise<JuryVoteInput> {
  const v = await current(f);
  return {
    rulesId: v.rulesId,
    grantToken: v.grantToken,
    commandId: randomUUID(),
    expectedVersion: v.version,
    decision: state === 'scored' ? { state, score } : { state },
  };
}
async function error(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('Cache-Control')!, /private, no-store/);
  const e = juryVoteErrorSchema.parse(await response.json());
  assert.equal(e.code, code);
  return e;
}
async function waitForLock(
  tx: {
    $queryRaw<T>(
      strings: TemplateStringsArray,
      ...values: unknown[]
    ): Promise<T>;
  },
  count = 1,
) {
  const deadline = Date.now() + 1500;
  while (Date.now() < deadline) {
    const [row] = await tx.$queryRaw<
      { n: bigint }[]
    >`SELECT count(*) AS n FROM pg_locks WHERE NOT granted AND transactionid::text=pg_current_xact_id()::text`;
    if (Number(row.n) >= count) return;
    await delay(10);
  }
  assert.fail('Requests must actually overlap at the observed database lock');
}

test('private voting API saves and retrieves portfolio evaluations without confusing receipts with current state', async (t) => {
  const f = await juryVotingFixture();
  try {
    const initial = await current(f);
    assert.equal(initial.state, 'unrated');
    assert.equal(initial.score, null);
    assert.equal(initial.version, 0);
    const head = await call(f, 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    assert.equal(head.headers.get('Vary'), 'Cookie');
    assert.equal(head.headers.has('ETag'), false);
    const first = await input(f);
    const response = await call(f, 'POST', first);
    assert.equal(response.status, 200);
    const saved = juryVoteReceiptResponseSchema.parse(await response.json());
    assert.equal(saved.kind, 'receipt');
    assert.equal(saved.receipt.score, 3);
    assert.equal(saved.receipt.version, 1);
    const changed = await call(f, 'POST', await input(f, 'scored', 5));
    assert.equal(changed.status, 200);
    const retry = await call(f, 'POST', first);
    assert.equal(retry.status, 200);
    assert.deepEqual(await retry.json(), saved); // The original response was lost to the client.
    const now = await current(f);
    assert.equal(now.version, 2);
    assert.equal(now.score, 5);
    await error(
      await call(f, 'POST', { ...first, commandId: randomUUID() }),
      409,
      'VERSION_CONFLICT',
    );
    await error(
      await call(f, 'POST', {
        ...first,
        decision: { state: 'scored', score: 2 },
      }),
      409,
      'COMMAND_CONFLICT',
    );
    await error(
      await call(f, 'POST', {
        ...(await input(f)),
        grantToken: 'b'.repeat(64),
      }),
      409,
      'CONTEXT_STALE',
    );
    assert.equal(
      (await call(f, 'POST', await input(f, 'abstained'))).status,
      200,
    );
    assert.equal((await current(f)).state, 'abstained');
    assert.equal((await current(f)).score, null);
    assert.equal(
      (await call(f, 'POST', await input(f, 'unrated'))).status,
      200,
    );
    assert.equal((await current(f)).state, 'unrated');
    assert.equal((await current(f)).version, 4);
    assert.equal(
      await f.owner.juryVote.count({ where: { organizationId: f.org } }),
      1,
    );
    assert.equal(
      await f.owner.juryReleasePhoto.count({
        where: {
          releaseId: f.frozen.id,
          entryId: (
            await f.owner.juryVote.findFirstOrThrow({
              where: { organizationId: f.org },
            })
          ).entryId,
        },
      }),
      2,
    );
    await t.test(
      'rejects invalid scores and actor/tenant injection without changing stored state',
      async () => {
        const before = await current(f),
          valid = await input(f);
        for (const score of [0, 6, 1.5, '3', null])
          await error(
            await call(f, 'POST', {
              ...valid,
              decision: { state: 'scored', score },
            }),
            400,
            'INVALID_REQUEST',
          );
        for (const extra of [
          { userId: randomUUID() },
          { organizationId: randomUUID() },
          { photoId: randomUUID() },
        ])
          await error(
            await call(f, 'POST', { ...valid, ...extra }),
            400,
            'INVALID_REQUEST',
          );
        await error(
          await call(f, 'POST', {
            ...valid,
            decision: { state: 'abstained', score: null },
          }),
          400,
          'INVALID_REQUEST',
        );
        assert.deepEqual(await current(f), before);
      },
    );
    await t.test(
      'requires current session MFA and shared Origin protection',
      async () => {
        await error(
          await call(f, 'POST', await input(f), {
            origin: 'https://other.invalid',
          }),
          403,
          'ACCESS_UNAVAILABLE',
        );
        await error(
          await call(f, 'POST', await input(f), { origin: '' }),
          403,
          'ACCESS_UNAVAILABLE',
        );
        await error(
          await call(f, 'GET', undefined, { cookie: '' }),
          401,
          'SESSION_INVALID',
        );
        await error(
          await call(f, 'GET', undefined, { cookie: f.legacyCookie }),
          403,
          'MFA_REQUIRED',
        );
        const h = await call(f, 'HEAD', undefined, { cookie: '' });
        assert.equal(h.status, 401);
        assert.equal(await h.text(), '');
        const proof = await f.owner.jurySessionMfa.findUniqueOrThrow({
          where: { sessionId: f.juryActor.sessionId },
        });
        await f.owner.jurySessionMfa.delete({
          where: { sessionId: proof.sessionId },
        });
        try {
          await error(await call(f), 403, 'MFA_REQUIRED');
        } finally {
          await f.owner.jurySessionMfa.create({ data: proof });
        }
      },
    );
  } finally {
    await f.cleanup();
  }
});

test('private voting API isolates users, tenants, sections and frozen work identifiers', async () => {
  const f = await juryVotingFixture(),
    other = await juryVotingFixture();
  try {
    await call(f, 'POST', await input(f, 'scored', 5));
    await error(
      await call(f, 'GET', undefined, { cookie: other.verifiedCookie }),
      404,
      'ACCESS_UNAVAILABLE',
    );
    await error(
      await call(other, 'POST', await input(other), {
        cookie: f.verifiedCookie,
      }),
      404,
      'ACCESS_UNAVAILABLE',
    );
    await error(
      await call(f, 'GET', undefined, {
        target: { ...f.target, sectionCode: 'T' },
      }),
      404,
      'ACCESS_UNAVAILABLE',
    );
    await error(
      await call(f, 'GET', undefined, {
        target: { ...f.target, workCode: other.target.workCode },
      }),
      404,
      'VOTING_UNAVAILABLE',
    );
    await error(
      await call(f, 'GET', undefined, {
        target: { ...f.target, editionId: 'invalid' },
      }),
      400,
      'INVALID_REQUEST',
    );
    await error(
      await call(f, 'GET', undefined, {
        query: `?jurorUserId=${other.juror.id}`,
      }),
      400,
      'INVALID_REQUEST',
    );
    const invitation = await createJuryInvitation(
      f.admin,
      f.org,
      f.edition.id,
      { editionVersion: 1, email: other.juror.email, sections: ['S'] },
    );
    await acceptJuryInvitation(other.juror, {
      invitationId: invitation.id,
      version: 1,
    });
    const ownResponse = await call(f, 'GET', undefined, {
      cookie: other.verifiedCookie,
    });
    assert.equal(ownResponse.status, 200);
    const own = juryVoteCurrentResponseSchema.parse(
      await ownResponse.json(),
    ).evaluation;
    assert.equal(own.score, null);
    assert.equal(own.version, 0);
    assert.equal(
      (
        await call(
          f,
          'POST',
          {
            rulesId: own.rulesId,
            grantToken: own.grantToken,
            expectedVersion: own.version,
            commandId: randomUUID(),
            decision: { state: 'scored', score: 1 },
          },
          { cookie: other.verifiedCookie },
        )
      ).status,
      200,
    );
    assert.equal((await current(f)).score, 5);
    const json = JSON.stringify(await (await call(f)).json());
    for (const secret of [
      f.juror.email,
      other.juror.email,
      'Identifying private title',
      'storageKey',
      'registrationId',
      'entryId',
      'releaseId',
    ])
      assert.equal(json.includes(secret), false);
  } finally {
    await f.cleanup();
    await other.cleanup();
  }
});

test('private voting API reports unavailable modes without activating them', async () => {
  const f = await juryVotingFixture({ activate: false });
  try {
    await error(await call(f), 404, 'VOTING_UNAVAILABLE');
    assert.equal(
      await f.owner.juryVotingRules.count({ where: { organizationId: f.org } }),
      0,
    );
  } finally {
    await f.cleanup();
  }
});

test('private voting API serializes first concurrent requests and never overwrites a version conflict', async () => {
  const f = await juryVotingFixture();
  try {
    const a = await input(f, 'scored', 1),
      b = {
        ...a,
        commandId: randomUUID(),
        decision: { state: 'scored', score: 5 },
      };
    let first!: Promise<Response>, second!: Promise<Response>;
    await f.owner.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM edition WHERE id=${f.edition.id} FOR UPDATE`;
      first = call(f, 'POST', a);
      second = call(f, 'POST', b);
      await waitForLock(tx, 2);
    });
    const responses = await Promise.all([first, second]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
    await error(
      responses.find((r) => r.status === 409)!,
      409,
      'VERSION_CONFLICT',
    );
    assert.equal((await current(f)).version, 1);
    assert.equal(
      await f.owner.juryVoteCommand.count({ where: { organizationId: f.org } }),
      1,
    );
    assert.equal(
      await f.owner.juryVoteEvent.count({ where: { organizationId: f.org } }),
      1,
    );
  } finally {
    await f.cleanup();
  }
});

test('private voting API rolls back on lock timeout; retry of the same command can then succeed', async () => {
  const f = await juryVotingFixture();
  try {
    await call(f, 'POST', await input(f));
    const before = await current(f),
      command = await input(f, 'scored', 5);
    await f.owner.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM jury_vote WHERE "organizationId"=${f.org} FOR UPDATE`;
        const pending = call(f, 'POST', command);
        await waitForLock(tx);
        const result = await error(await pending, 503, 'TEMPORARY_ERROR');
        assert.equal(result.outcome, 'not-applied');
      },
      { timeout: 10000 },
    );
    assert.deepEqual(await current(f), before);
    assert.equal(
      await f.owner.juryVoteCommand.count({ where: { id: command.commandId } }),
      0,
    );
    assert.equal((await call(f, 'POST', command)).status, 200);
    assert.equal((await current(f)).score, 5);
  } finally {
    await f.cleanup();
  }
});

test('private voting API denies expiry and revocation after real lock waits, including old receipt retries', async (t) => {
  for (const change of ['expiry', 'revocation'] as const)
    await t.test(
      `session ${change} while waiting prevents a vote`,
      async () => {
        const f = await juryVotingFixture();
        try {
          const command = await input(f);
          let pending!: Promise<Response>;
          await f.owner.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM edition WHERE id=${f.edition.id} FOR UPDATE`;
            pending = call(f, 'POST', command);
            await waitForLock(tx);
            if (change === 'expiry')
              await tx.session.update({
                where: { id: f.juryActor.sessionId },
                data: { expiresAt: new Date(0) },
              });
            else
              await tx.session.delete({ where: { id: f.juryActor.sessionId } });
          });
          await error(await pending, 401, 'SESSION_INVALID');
          assert.equal(
            await f.owner.juryVoteCommand.count({
              where: { id: command.commandId },
            }),
            0,
          );
          assert.equal(
            await f.owner.juryVote.count({ where: { organizationId: f.org } }),
            0,
          );
        } finally {
          await f.cleanup();
        }
      },
    );
  await t.test(
    'deadline expires while the command waits for the vote row',
    async () => {
      const f = await juryVotingFixture();
      try {
        await call(f, 'POST', await input(f));
        const command = await input(f, 'scored', 5);
        let pending!: Promise<Response>;
        await f.owner.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM jury_vote WHERE "organizationId"=${f.org} FOR UPDATE`;
          await tx.$executeRaw`UPDATE jury_calendar SET "endsAt"=clock_timestamp()+interval '600 milliseconds' WHERE "editionId"=${f.edition.id}`;
          pending = call(f, 'POST', command);
          await waitForLock(tx);
          while (
            !(
              await tx.$queryRaw<
                { expired: boolean }[]
              >`SELECT clock_timestamp()>="endsAt" AS expired FROM jury_calendar WHERE "editionId"=${f.edition.id}`
            )[0].expired
          )
            await delay(10);
        });
        await error(await pending, 409, 'VOTING_CLOSED');
        await error(await call(f), 409, 'VOTING_CLOSED');
        assert.equal(
          await f.owner.juryVoteCommand.count({
            where: { id: command.commandId },
          }),
          0,
        );
      } finally {
        await f.cleanup();
      }
    },
  );
  await t.test(
    'revocation followed by reinvitation does not authorize stale commands or duplicate a vote',
    async () => {
      const f = await juryVotingFixture();
      try {
        const command = await input(f);
        const original = await call(f, 'POST', command);
        assert.equal(original.status, 200);
        let pending!: Promise<Response>;
        await f.owner.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.user_id',${f.admin.id},true),set_config('app.organization_id',${f.org},true)`;
          await tx.$queryRaw`SELECT id FROM edition WHERE id=${f.edition.id} FOR UPDATE`;
          pending = call(f, 'POST', command);
          await waitForLock(tx);
          await tx.$queryRaw`SELECT public.jury_revoke_assignment(${f.org},${f.edition.id},1,${f.assignment.id},1)::text`;
        });
        await error(await pending, 404, 'ACCESS_UNAVAILABLE');
        const invitation = await createJuryInvitation(
          f.admin,
          f.org,
          f.edition.id,
          { editionVersion: 1, email: f.juror.email, sections: ['S'] },
        );
        await acceptJuryInvitation(f.juror, {
          invitationId: invitation.id,
          version: 1,
        });
        assert.equal((await current(f)).score, 3);
        await error(await call(f, 'POST', command), 409, 'CONTEXT_STALE');
        assert.equal(
          await f.owner.juryVote.count({ where: { organizationId: f.org } }),
          1,
        );
      } finally {
        await f.cleanup();
      }
    },
  );
});
