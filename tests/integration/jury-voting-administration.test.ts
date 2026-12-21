import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import type { Prisma } from '@lumio/database';
import { juryVotingFixture } from '../fixtures/jury-voting';
import { juryAccessFixture, requestHeaders } from '../fixtures/jury-access';
import {
  GET,
  HEAD,
  POST,
} from '../../apps/web/src/app/api/v1/organizations/[organizationId]/jury/[editionId]/route';
import { votingOverviewSchema } from '../../apps/web/src/lib/jury-voting-administration';
import { votingOverview } from '../../apps/web/src/server/jury/voting-administration';

type Fixture = Awaited<ReturnType<typeof juryVotingFixture>>;
async function call(
  f: Fixture,
  method = 'GET',
  body?: unknown,
  options: {
    cookie?: string;
    origin?: string;
    org?: string;
    edition?: string;
  } = {},
) {
  const headers = requestHeaders(options.cookie ?? f.admin.cookie);
  if (options.origin !== undefined) headers.set('Origin', options.origin);
  if (body) headers.set('Content-Type', 'application/json');
  return { GET, HEAD, POST }[method as 'GET' | 'HEAD' | 'POST'](
    new Request(
      `http://127.0.0.1:3100/api/v1/organizations/${f.org}/jury/${f.edition.id}?operation=voting`,
      { method, headers, body: body ? JSON.stringify(body) : undefined },
    ),
    {
      params: Promise.resolve({
        organizationId: options.org ?? f.org,
        editionId: options.edition ?? f.edition.id,
      }),
    },
  );
}
const confirm = {
  operation: 'confirmVoting',
  data: { editionVersion: 1, contract: 'score-1-5-v1' },
};
async function value(response: Response) {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  return votingOverviewSchema.parse(await response.json());
}
async function sql(
  f: Fixture,
  run: (client: Client) => Promise<void>,
  actor = f.admin.id,
  org = f.org,
) {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query('BEGIN READ ONLY');
    await c.query(
      "SELECT set_config('app.user_id',$1,true),set_config('app.organization_id',$2,true)",
      [actor, org],
    );
    await run(c);
  } finally {
    await c.query('ROLLBACK');
    await c.end();
  }
}
async function waitForLock(tx: Prisma.TransactionClient, count = 1) {
  const deadline = Date.now() + 1800;
  while (Date.now() < deadline) {
    // The first waiter blocks on the holder's transaction; a second waiter
    // can queue on the edition tuple instead. Both are actual DB waits.
    const [row] = await tx.$queryRaw<
      { n: bigint }[]
    >`SELECT count(*) n FROM pg_locks WHERE NOT granted AND (transactionid::text=pg_current_xact_id()::text OR (locktype='tuple' AND relation='public.edition'::regclass))`;
    if (Number(row.n) >= count) return;
    await delay(10);
  }
  assert.fail(
    'Administrative requests must really overlap at the edition lock',
  );
}

test('administrative voting capability is read-only, narrow and session/tenant authorized', async (t) => {
  const f = await juryVotingFixture({ activate: false });
  try {
    await t.test(
      'safe owner, search_path, STABLE, no PUBLIC/worker execution or table grants',
      async () => {
        const [row] = await f.owner.$queryRaw<
          {
            owner: string;
            stable: string;
            definer: boolean;
            config: string[];
            app: boolean;
            worker: boolean;
            publicExecute: boolean;
          }[]
        >`SELECT pg_get_userbyid(p.proowner) owner,p.provolatile::text stable,p.prosecdef definer,p.proconfig config,has_function_privilege('lumio_app',p.oid,'EXECUTE') app,has_function_privilege('lumio_worker',p.oid,'EXECUTE') worker,EXISTS(SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') "publicExecute" FROM pg_proc p WHERE p.oid='public.jury_voting_overview(text,text,text)'::regprocedure`;
        assert.deepEqual(row, {
          owner: 'lumio_migrator',
          stable: 's',
          definer: true,
          config: ['search_path=pg_catalog, public, pg_temp'],
          app: true,
          worker: false,
          publicExecute: false,
        });
        for (const table of [
          'jury_voting_rules',
          'jury_vote',
          'jury_vote_event',
          'jury_vote_command',
        ]) {
          const [p] = await f.owner.$queryRawUnsafe<
            { read: boolean; write: boolean }[]
          >(
            "SELECT has_table_privilege('lumio_app',$1,'SELECT') read,has_table_privilege('lumio_app',$1,'INSERT,UPDATE,DELETE') write",
            `public.${table}`,
          );
          assert.deepEqual(p, { read: false, write: false });
        }
      },
    );
    await t.test(
      'READ ONLY transaction succeeds without writes and returns no votes or identities',
      async () => {
        await sql(f, async (c) => {
          const { rows } = await c.query(
            'SELECT public.jury_voting_overview($1,$2,$3) value',
            [f.org, f.edition.id, f.admin.sessionId],
          );
          const v = votingOverviewSchema.parse(rows[0].value);
          assert.equal(v.canConfirm, true);
          assert.equal(v.confirmedAt, null);
          assert.equal(v.activatedAt, null);
          assert.equal(v.calendarState, 'open');
          assert.equal(v.released, true);
          const serialized = JSON.stringify(v);
          for (const secret of [f.admin.id, f.juror.id, f.admin.email])
            assert.ok(!serialized.includes(secret));
        });
      },
    );
    await t.test(
      'SQL rejects actor, session, MFA, email and tenant manipulation',
      async () => {
        for (const [actor, org, session, code] of [
          [f.juror.id, f.org, f.admin.sessionId, 'JURY_UNAVAILABLE'],
          [f.admin.id, randomUUID(), f.admin.sessionId, 'JURY_UNAVAILABLE'],
          [f.admin.id, f.org, randomUUID(), 'JURY_SESSION_INVALID'],
        ] as const)
          await sql(
            f,
            async (c) => {
              await assert.rejects(
                c.query('SELECT public.jury_voting_overview($1,$2,$3)', [
                  f.org,
                  f.edition.id,
                  session,
                ]),
                { code: 'P0001', message: code },
              );
            },
            actor,
            org,
          );
        for (const field of ['emailVerified', 'twoFactorEnabled'] as const) {
          await f.owner.user.update({
            where: { id: f.admin.id },
            data: { [field]: false },
          });
          try {
            await sql(f, async (c) => {
              await assert.rejects(
                c.query('SELECT public.jury_voting_overview($1,$2,$3)', [
                  f.org,
                  f.edition.id,
                  f.admin.sessionId,
                ]),
                { code: 'P0001', message: 'JURY_UNAVAILABLE' },
              );
            });
          } finally {
            await f.owner.user.update({
              where: { id: f.admin.id },
              data: { [field]: true },
            });
          }
        }
      },
    );
    await t.test(
      'GET/HEAD authorization, Origin, validation and private sanitized errors',
      async () => {
        assert.equal(
          (await call(f, 'GET', undefined, { cookie: '' })).status,
          401,
        );
        assert.equal(
          (await call(f, 'HEAD', undefined, { cookie: '' })).status,
          401,
        );
        assert.equal(
          (await call(f, 'GET', undefined, { cookie: f.verifiedCookie }))
            .status,
          404,
        );
        assert.equal(
          (await call(f, 'GET', undefined, { org: randomUUID() })).status,
          404,
        );
        assert.equal(
          (await call(f, 'GET', undefined, { edition: randomUUID() })).status,
          404,
        );
        assert.equal(
          (await call(f, 'POST', confirm, { origin: 'https://other.invalid' }))
            .status,
          403,
        );
        assert.equal(
          (
            await call(f, 'POST', {
              ...confirm,
              data: { ...confirm.data, actorId: f.admin.id },
            })
          ).status,
          400,
        );
        assert.equal(
          (
            await call(f, 'POST', {
              ...confirm,
              data: { ...confirm.data, contract: 'score-1-10-v1' },
            })
          ).status,
          400,
        );
        assert.equal(
          (
            await call(f, 'POST', {
              ...confirm,
              data: { ...confirm.data, editionVersion: 2 },
            })
          ).status,
          409,
        );
        const head = await call(f, 'HEAD');
        assert.equal(head.status, 200);
        assert.equal(await head.text(), '');
        assert.equal(head.headers.get('Cache-Control'), 'no-store');
        assert.equal(
          await f.owner.juryVotingRules.count({
            where: { organizationId: f.org },
          }),
          0,
        );
      },
    );
  } finally {
    await f.cleanup();
  }
});

test('administrative confirmation and activation are explicit, concurrent, idempotent and audited', async (t) => {
  const f = await juryVotingFixture({ activate: false });
  try {
    await t.test(
      'two genuinely overlapping confirmations create one immutable ruleset and audit',
      async () => {
        let a!: Promise<Response>, b!: Promise<Response>;
        await f.owner.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM edition WHERE id=${f.edition.id} FOR UPDATE`;
          a = call(f, 'POST', confirm);
          b = call(f, 'POST', confirm);
          await waitForLock(tx, 2);
        });
        const first = await value(await a),
          second = await value(await b);
        assert.equal(first.rulesId, second.rulesId);
        assert.ok(first.confirmedAt);
        assert.equal(first.activatedAt, null);
        assert.equal(
          await f.owner.juryVotingRules.count({
            where: { organizationId: f.org },
          }),
          1,
        );
        assert.equal(
          await f.owner.auditEvent.count({
            where: { organizationId: f.org, action: 'jury.voting.confirmed' },
          }),
          1,
        );
        await assert.rejects(
          f.owner.juryVotingRules.update({
            where: { id: first.rulesId! },
            data: { confirmedAt: new Date() },
          }),
          /JURY_VOTE_IMMUTABLE/,
        );
      },
    );
    await t.test(
      'activation checks release, rules identity and calendar; upcoming activation does not open voting',
      async () => {
        const v = await value(await call(f));
        const activation = {
          operation: 'activateVoting',
          data: { editionVersion: 1, rulesId: v.rulesId },
        };
        assert.equal(
          (
            await call(f, 'POST', {
              ...activation,
              data: { editionVersion: 1, rulesId: randomUUID() },
            })
          ).status,
          409,
        );
        const calendar = await f.owner.juryCalendar.findUniqueOrThrow({
          where: { editionId: f.edition.id },
        });
        await f.owner.juryCalendar.update({
          where: { editionId: f.edition.id },
          data: { startsAt: f.at(-2), endsAt: f.at(-1) },
        });
        assert.equal((await value(await call(f))).calendarState, 'closed');
        assert.equal((await call(f, 'POST', activation)).status, 409);
        await f.owner.juryCalendar.update({
          where: { editionId: f.edition.id },
          data: { startsAt: f.at(1), endsAt: f.at(2) },
        });
        let a!: Promise<Response>, b!: Promise<Response>;
        await f.owner.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM edition WHERE id=${f.edition.id} FOR UPDATE`;
          a = call(f, 'POST', activation);
          b = call(f, 'POST', activation);
          await waitForLock(tx, 2);
        });
        const first = await value(await a),
          second = await value(await b);
        assert.ok(first.activatedAt);
        assert.equal(first.activatedAt, second.activatedAt);
        assert.equal(first.calendarState, 'upcoming');
        assert.equal(
          await f.owner.auditEvent.count({
            where: { organizationId: f.org, action: 'jury.voting.activated' },
          }),
          1,
        );
        const { GET: readVote } =
          await import('../../apps/web/src/app/api/jury/editions/[editionId]/sections/[sectionCode]/works/[workCode]/vote/route');
        assert.equal(
          (
            await readVote(
              new Request(`http://127.0.0.1:3100${f.path}`, {
                headers: requestHeaders(f.verifiedCookie),
              }),
              { params: Promise.resolve(f.target) },
            )
          ).status,
          409,
        );
        await f.owner.juryCalendar.update({
          where: { editionId: f.edition.id },
          data: { startsAt: calendar.startsAt, endsAt: calendar.endsAt },
        });
        assert.equal((await value(await call(f))).calendarState, 'open');
      },
    );
    await t.test(
      'expired administrative session after lock wait cannot reuse a command',
      async () => {
        const session = await f.owner.session.findUniqueOrThrow({
          where: { id: f.admin.sessionId },
        });
        let pending!: Promise<Response>;
        try {
          await f.owner.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM edition WHERE id=${f.edition.id} FOR UPDATE`;
            pending = call(f, 'POST', confirm);
            await waitForLock(tx);
            await f.owner.session.update({
              where: { id: f.admin.sessionId },
              data: { expiresAt: new Date(0) },
            });
          });
          assert.equal((await pending).status, 401);
        } finally {
          await f.owner.session.update({
            where: { id: f.admin.sessionId },
            data: { expiresAt: session.expiresAt },
          });
        }
      },
    );
    await t.test(
      'revoked administrative session after lock wait cannot reuse an idempotent command',
      async () => {
        let pending!: Promise<Response>;
        await f.owner.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM edition WHERE id=${f.edition.id} FOR UPDATE`;
          pending = call(f, 'POST', confirm);
          await waitForLock(tx);
          await f.owner.session.delete({ where: { id: f.admin.sessionId } });
        });
        assert.equal((await pending).status, 401);
        assert.equal(
          await f.owner.auditEvent.count({
            where: { organizationId: f.org, action: 'jury.voting.confirmed' },
          }),
          1,
        );
      },
    );
  } finally {
    await f.cleanup();
  }
});

test('confirmation does not release photographs and activation requires their explicit release', async () => {
  const f = await juryAccessFixture({ processImages: false });
  const { changeVoting } =
    await import('../../apps/web/src/server/jury/voting-administration');
  try {
    const before = await votingOverview(f.admin, f.org, f.edition.id);
    assert.equal(before.released, false);
    assert.equal(before.canConfirm, true);
    assert.equal(before.canActivate, false);
    const confirmed = await changeVoting(
      f.admin,
      f.org,
      f.edition.id,
      'confirmVoting',
      confirm.data,
    );
    assert.ok(confirmed.confirmedAt);
    assert.equal(confirmed.released, false);
    assert.equal(confirmed.activatedAt, null);
    await assert.rejects(
      changeVoting(f.admin, f.org, f.edition.id, 'activateVoting', {
        editionVersion: 1,
        rulesId: confirmed.rulesId,
      }),
      { status: 409 },
    );
    assert.equal(
      await f.owner.auditEvent.count({
        where: { organizationId: f.org, action: 'jury.voting.activated' },
      }),
      0,
    );
  } finally {
    await f.owner.juryVotingRules.deleteMany({
      where: { organizationId: f.org },
    });
    await f.cleanup();
  }
});

test('unsupported historical manifest remains inactive without conversion', async () => {
  const f = await juryAccessFixture({
    votingMethod: '1-10',
    processImages: false,
  });
  try {
    const v = await votingOverview(f.admin, f.org, f.edition.id);
    assert.equal(v.configuredMethod, '1-10');
    assert.equal(v.manifestMethod, '1-10');
    assert.equal(v.compatible, false);
    assert.equal(v.canConfirm, false);
    assert.equal(v.confirmedAt, null);
    const { changeVoting } =
      await import('../../apps/web/src/server/jury/voting-administration');
    await assert.rejects(
      changeVoting(f.admin, f.org, f.edition.id, 'confirmVoting', confirm.data),
      { status: 409 },
    );
    assert.equal(
      await f.owner.juryVotingRules.count({ where: { organizationId: f.org } }),
      0,
    );
  } finally {
    await f.cleanup();
  }
});
