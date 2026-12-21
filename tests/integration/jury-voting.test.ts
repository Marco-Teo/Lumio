import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { juryAccessFixture } from '../fixtures/jury-access';
import { releaseJuryImages } from '../../apps/web/src/server/jury/access';
import {
  acceptJuryInvitation,
  createJuryInvitation,
} from '../../apps/web/src/server/jury/administration';

type Fixture = Awaited<ReturnType<typeof juryAccessFixture>>;
type Actor = { id: string; sessionId: string };
type View = {
  code: string;
  rulesId: string;
  contract: string;
  grantToken: string;
  state: string;
  score: number | null;
  version: number;
  updatedAt: string | null;
};
async function runtime<T>(
  actor: Actor,
  action: (c: Client) => Promise<T>,
  tenant = '',
) {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query('BEGIN');
    await c.query(
      "SELECT set_config('app.user_id',$1,true),set_config('app.organization_id',$2,true)",
      [actor.id, tenant],
    );
    const result = await action(c);
    await c.query('COMMIT');
    return result;
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    await c.end();
  }
}
const sqlError = (code: string, message?: string) => (error: unknown) => {
  const e = error as { code?: string; message?: string };
  return e.code === code && (!message || e.message === message);
};
async function target(f: Fixture, section = 'S') {
  return f.owner.juryReleaseWork.findFirstOrThrow({
    where: { releaseId: f.frozen.id, sectionCode: section },
  });
}
async function read(
  f: Fixture,
  actor = f.juryActor,
  section = 'S',
  code?: string,
) {
  const work = code ?? (await target(f, section)).anonymousCode;
  return runtime(
    actor,
    async (c) =>
      (
        await c.query<{ value: View }>(
          'SELECT public.jury_vote_read($1,$2,$3,$4) AS value',
          [actor.sessionId, f.edition.id, section, work],
        )
      ).rows[0].value,
  );
}
async function writeOn(
  c: Client,
  f: Fixture,
  view: View,
  decision: unknown,
  command = randomUUID(),
  actor = f.juryActor,
) {
  return (
    await c.query<{ value: View & { changed: boolean; commandId: string } }>(
      'SELECT public.jury_vote_write($1,$2,$3,$4,$5,$6,$7,$8::uuid,$9::jsonb) AS value',
      [
        actor.sessionId,
        f.edition.id,
        'S',
        view.code,
        view.rulesId,
        view.grantToken,
        view.version,
        command,
        JSON.stringify(decision),
      ],
    )
  ).rows[0].value;
}
const write = (
  f: Fixture,
  view: View,
  decision: unknown,
  command = randomUUID(),
  actor = f.juryActor,
) => runtime(actor, (c) => writeOn(c, f, view, decision, command, actor));
async function confirm(f: Fixture, contract = 'score-1-5-v1') {
  return runtime(
    f.admin,
    async (c) =>
      (
        await c.query<{ id: string }>(
          'SELECT public.jury_voting_confirm($1,$2,1,$3,$4) AS id',
          [f.org, f.edition.id, f.admin.sessionId, contract],
        )
      ).rows[0].id,
    f.org,
  );
}
async function activate(f: Fixture, id: string) {
  await runtime(
    f.admin,
    (c) =>
      c.query('SELECT public.jury_voting_activate($1,$2,1,$3,$4)', [
        f.org,
        f.edition.id,
        f.admin.sessionId,
        id,
      ]),
    f.org,
  );
}
async function ready(f: Fixture) {
  const id = await confirm(f);
  await releaseJuryImages(f.admin, f.org, f.edition.id, { editionVersion: 1 });
  await activate(f, id);
  return read(f);
}
async function cleanup(f: Fixture) {
  for (const table of [
    'jury_vote_event',
    'jury_vote_command',
    'jury_vote',
    'jury_voting_rules',
  ])
    await f.owner.$executeRawUnsafe(
      `DELETE FROM public.${table} WHERE "organizationId"=$1`,
      f.org,
    );
  await f.cleanup();
}
async function blocked(observer: Client, waiter: number, blocker: number) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (
      (
        await observer.query<{ blocked: boolean }>(
          'SELECT $1::integer=ANY(pg_blocking_pids($2::integer)) AS blocked',
          [blocker, waiter],
        )
      ).rows[0].blocked
    )
      return;
    await delay(10);
  }
  assert.fail(
    'The voting request must actually overlap and wait for the observed lock',
  );
}

test('score-1-5-v1 requires explicit immutable rules and activation; journals are atomic and idempotent', async (t) => {
  const f = await juryAccessFixture({ photosPerWork: 2 });
  try {
    await t.test(
      'confirming rules neither releases images nor activates voting',
      async () => {
        const id = await confirm(f);
        assert.equal(await confirm(f), id);
        assert.equal(
          (await f.owner.juryVotingRules.findUniqueOrThrow({ where: { id } }))
            .activatedAt,
          null,
        );
        await assert.rejects(
          activate(f, id),
          sqlError('P0001', 'JURY_VOTING_UNAVAILABLE'),
        );
        await assert.rejects(read(f), sqlError('P0001', 'JURY_UNAVAILABLE'));
        await releaseJuryImages(f.admin, f.org, f.edition.id, {
          editionVersion: 1,
        });
        await assert.rejects(
          read(f),
          sqlError('P0001', 'JURY_VOTING_UNAVAILABLE'),
        );
        await activate(f, id);
        await activate(f, id);
        const first = await read(f);
        assert.equal(first.state, 'unrated');
        assert.equal(first.score, null);
        assert.equal(first.version, 0);
        assert.equal(
          await f.owner.juryVote.count({ where: { organizationId: f.org } }),
          0,
        );
        await assert.rejects(
          confirm(f, '1-10'),
          sqlError('P0001', 'JURY_VOTING_UNSUPPORTED'),
        );
        await assert.rejects(
          runtime(
            f.admin,
            (c) =>
              c.query('SELECT public.jury_voting_confirm($1,$2,1,$3,$4)', [
                f.org,
                f.edition.id,
                f.admin.sessionId,
                'score-1-5-v1',
              ]),
            randomUUID(),
          ),
          sqlError('P0001', 'JURY_UNAVAILABLE'),
        );
      },
    );
    await t.test(
      'invalid scores/states and foreign fields leave no vote, receipt or event',
      async () => {
        const v = await read(f);
        for (const decision of [
          null,
          [],
          {},
          { state: 'scored' },
          ...[0, 6, 1.5, '3', null].map((score) => ({
            state: 'scored',
            score,
          })),
          { state: 'abstained', score: null },
          { state: 'scored', score: 3, author: 'forbidden' },
        ])
          await assert.rejects(
            write(f, v, decision),
            sqlError('P0001', 'JURY_VOTE_INVALID'),
          );
        assert.equal(
          await f.owner.juryVote.count({ where: { organizationId: f.org } }),
          0,
        );
        assert.equal(
          await f.owner.juryVoteCommand.count({
            where: { organizationId: f.org },
          }),
          0,
        );
      },
    );
    await t.test(
      'all integer scores, abstention and withdrawal share one portfolio vote with monotonic versions',
      async () => {
        for (const score of [1, 2, 3, 4, 5]) {
          const before = await read(f);
          const result = await write(f, before, { state: 'scored', score });
          assert.equal(result.score, score);
          assert.equal(result.version, before.version + 1);
        }
        let before = await read(f);
        await write(f, before, { state: 'abstained' });
        before = await read(f);
        assert.equal(before.state, 'abstained');
        assert.equal(before.score, null);
        await write(f, before, { state: 'unrated' });
        const after = await read(f);
        assert.equal(after.state, 'unrated');
        assert.equal(after.version, 7);
        assert.equal(
          await f.owner.juryVote.count({ where: { organizationId: f.org } }),
          1,
        );
        assert.equal(
          await f.owner.juryVoteEvent.count({
            where: { organizationId: f.org },
          }),
          7,
        );
        const history = await f.owner.juryVoteEvent.findMany({
          where: { organizationId: f.org },
          orderBy: { createdAt: 'asc' },
        });
        assert.deepEqual(history[0].before, {
          state: 'unrated',
          score: null,
          version: 0,
        });
        assert.deepEqual(history.at(-1)!.after, {
          state: 'unrated',
          score: null,
          version: 7,
        });
      },
    );
    await t.test(
      'lost response retry returns the original receipt, not a later vote; no-op does not add a change event',
      async () => {
        const before = await read(f),
          command = randomUUID();
        const result = await write(
          f,
          before,
          { state: 'scored', score: 3 },
          command,
        );
        const current = await read(f);
        await write(f, current, { state: 'scored', score: 4 });
        assert.deepEqual(
          await write(f, before, { state: 'scored', score: 3 }, command),
          result,
        );
        await assert.rejects(
          write(f, before, { state: 'scored', score: 5 }, command),
          sqlError('P0001', 'JURY_VOTE_COMMAND_CONFLICT'),
        );
        await assert.rejects(
          write(f, before, { state: 'scored', score: 4 }),
          sqlError('P0001', 'JURY_VOTE_STALE'),
        );
        const events = await f.owner.juryVoteEvent.count({
          where: { organizationId: f.org },
        });
        const unchanged = await write(f, await read(f), {
          state: 'scored',
          score: 4,
        });
        assert.equal(unchanged.changed, false);
        assert.equal((await read(f)).version, unchanged.version);
        assert.equal(
          await f.owner.juryVoteEvent.count({
            where: { organizationId: f.org },
          }),
          events,
        );
        assert.equal(
          await f.owner.juryVoteCommand.count({
            where: { organizationId: f.org },
          }),
          events + 1,
        );
      },
    );
    await t.test(
      'outer transaction rollback restores current state and both journals',
      async () => {
        const before = await read(f),
          command = randomUUID();
        await assert.rejects(
          runtime(f.juryActor, async (c) => {
            await writeOn(c, f, before, { state: 'scored', score: 1 }, command);
            throw new Error('ROLLBACK_TEST');
          }),
          /ROLLBACK_TEST/,
        );
        assert.deepEqual(await read(f), before);
        assert.equal(
          await f.owner.juryVoteCommand.count({ where: { id: command } }),
          0,
        );
        assert.equal(
          await f.owner.juryVoteEvent.count({ where: { commandId: command } }),
          0,
        );
      },
    );
    await t.test(
      'SQL tables, private helpers, rules and journals cannot be rewritten by runtime roles',
      async () => {
        for (const table of [
          'jury_voting_rules',
          'jury_vote',
          'jury_vote_event',
          'jury_vote_command',
        ]) {
          await assert.rejects(
            runtime(f.juryActor, (c) =>
              c.query(`SELECT * FROM public.${table}`),
            ),
            sqlError('42501'),
          );
          await assert.rejects(
            runtime(
              f.admin,
              (c) => c.query(`DELETE FROM public.${table}`),
              f.org,
            ),
            sqlError('42501'),
          );
          const rows = await f.owner.$queryRawUnsafe<
            { relrowsecurity: boolean; relforcerowsecurity: boolean }[]
          >(
            `SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='public.${table}'::regclass`,
          );
          assert.equal(rows[0].relrowsecurity, true);
          assert.equal(rows[0].relforcerowsecurity, true);
        }
        await assert.rejects(
          runtime(f.juryActor, (c) =>
            c.query('SELECT public.jury_vote_context($1,$2,$3,$4)', [
              f.juryActor.sessionId,
              f.edition.id,
              'S',
              randomUUID(),
            ]),
          ),
          sqlError('42501'),
        );
        await assert.rejects(
          f.owner
            .$executeRaw`UPDATE jury_voting_rules SET contract='score-1-10-v1' WHERE "organizationId"=${f.org}`,
          /JURY_VOTE_IMMUTABLE/,
        );
        await assert.rejects(
          f.owner
            .$executeRaw`UPDATE jury_vote_command SET result='{}'::jsonb WHERE "organizationId"=${f.org}`,
          /JURY_VOTE_IMMUTABLE/,
        );
        await assert.rejects(
          f.owner
            .$executeRaw`UPDATE jury_vote_event SET after='{}'::jsonb WHERE "organizationId"=${f.org}`,
          /JURY_VOTE_IMMUTABLE/,
        );
        assert.equal((await read(f)).score, 4);
      },
    );
    await t.test(
      'capabilities have migrator ownership, safe search_path and minimum grants; no worker privileges',
      async () => {
        const functions = await f.owner.$queryRaw<
          {
            proname: string;
            owner: string;
            prosecdef: boolean;
            proconfig: string[];
            app: boolean;
            worker: boolean;
            public: boolean;
          }[]
        >`SELECT p.proname,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proconfig,
        has_function_privilege('lumio_app',p.oid,'EXECUTE') AS app,
        has_function_privilege('lumio_worker',p.oid,'EXECUTE') AS worker,
        EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
        AND p.proname IN ('jury_voting_admin_lock','jury_voting_confirm','jury_voting_activate','jury_vote_context','jury_vote_read','jury_vote_write')`;
        assert.equal(functions.length, 6);
        for (const fn of functions) {
          assert.equal(fn.owner, 'lumio_migrator');
          assert.equal(fn.prosecdef, true);
          assert.deepEqual(fn.proconfig, [
            'search_path=pg_catalog, public, pg_temp',
          ]);
          assert.equal(
            fn.app,
            !['jury_voting_admin_lock', 'jury_vote_context'].includes(
              fn.proname,
            ),
          );
          assert.equal(fn.worker, false);
          assert.equal(fn.public, false);
        }
        const tables = await f.owner.$queryRaw<
          { app: boolean; worker: boolean }[]
        >`SELECT
        has_table_privilege('lumio_app',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS app,
        has_table_privilege('lumio_worker',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS worker
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
        AND c.relname IN ('jury_voting_rules','jury_vote','jury_vote_command','jury_vote_event')`;
        assert.equal(tables.length, 4);
        for (const table of tables) {
          assert.equal(table.app, false);
          assert.equal(table.worker, false);
        }
      },
    );
    await t.test(
      'session-bound MFA, email and current session remain mandatory for the new capability',
      async () => {
        const v = await read(f);
        const proof = await f.owner.jurySessionMfa.findUniqueOrThrow({
          where: { sessionId: f.juryActor.sessionId },
        });
        await f.owner.jurySessionMfa.delete({
          where: { sessionId: proof.sessionId },
        });
        try {
          await assert.rejects(
            write(f, v, { state: 'scored', score: 2 }),
            sqlError('P0001', 'JURY_MFA_REQUIRED'),
          );
        } finally {
          await f.owner.jurySessionMfa.create({ data: proof });
        }
        await f.owner.user.update({
          where: { id: f.juror.id },
          data: { emailVerified: false },
        });
        try {
          await assert.rejects(read(f), sqlError('P0001', 'JURY_MFA_REQUIRED'));
        } finally {
          await f.owner.user.update({
            where: { id: f.juror.id },
            data: { emailVerified: true },
          });
        }
        await assert.rejects(
          read(f, { id: f.juror.id, sessionId: randomUUID() }),
          sqlError('P0001', 'JURY_SESSION_INVALID'),
        );
        assert.deepEqual(await read(f), v);
      },
    );
  } finally {
    await cleanup(f);
  }
});

test('voting isolates tenants, sections, jurors and manifest targets; reinvitation never revives old commands', async () => {
  const f = await juryAccessFixture(),
    other = await juryAccessFixture();
  try {
    const view = await ready(f);
    await ready(other);
    const command = randomUUID();
    await write(f, view, { state: 'scored', score: 5 }, command);
    await assert.rejects(
      read(f, other.juryActor),
      sqlError('P0001', 'JURY_UNAVAILABLE'),
    );
    await assert.rejects(
      read(other, f.juryActor),
      sqlError('P0001', 'JURY_UNAVAILABLE'),
    );
    await assert.rejects(
      read(f, f.juryActor, 'T'),
      sqlError('P0001', 'JURY_UNAVAILABLE'),
    );
    await assert.rejects(
      read(f, f.juryActor, 'S', (await target(other)).anonymousCode),
      sqlError('P0001', 'JURY_VOTING_UNAVAILABLE'),
    );
    const outside = await f.owner.entry.create({
      data: {
        organizationId: f.org,
        registrationId: f.registration.id,
        sectionCode: 'S',
        title: 'Synthetic not frozen',
      },
    });
    await assert.rejects(
      read(f, f.juryActor, 'S', outside.anonymousCode),
      sqlError('P0001', 'JURY_VOTING_UNAVAILABLE'),
    );
    await assert.rejects(
      read(f, { id: f.juror.id, sessionId: other.juryActor.sessionId }),
      sqlError('P0001', 'JURY_SESSION_INVALID'),
    );
    const invited = await createJuryInvitation(f.admin, f.org, f.edition.id, {
      editionVersion: 1,
      email: other.juror.email,
      sections: ['S'],
    });
    await acceptJuryInvitation(other.juror, {
      invitationId: invited.id,
      version: 1,
    });
    const own = await read(f, other.juryActor);
    assert.equal(own.version, 0);
    assert.equal(own.score, null);
    await write(
      f,
      own,
      { state: 'scored', score: 1 },
      randomUUID(),
      other.juryActor,
    );
    assert.equal((await read(f)).score, 5);
    assert.equal((await read(f, other.juryActor)).score, 1);
    await runtime(
      f.admin,
      (c) =>
        c.query('SELECT public.jury_revoke_assignment($1,$2,1,$3,1)', [
          f.org,
          f.edition.id,
          f.assignment.id,
        ]),
      f.org,
    );
    await assert.rejects(
      write(f, view, { state: 'scored', score: 5 }, command),
      sqlError('P0001', 'JURY_UNAVAILABLE'),
    );
    const again = await createJuryInvitation(f.admin, f.org, f.edition.id, {
      editionVersion: 1,
      email: f.juror.email,
      sections: ['S'],
    });
    await acceptJuryInvitation(f.juror, { invitationId: again.id, version: 1 });
    const restored = await read(f);
    assert.equal(restored.score, 5);
    assert.notEqual(restored.grantToken, view.grantToken);
    await assert.rejects(
      write(f, view, { state: 'scored', score: 5 }, command),
      sqlError('P0001', 'JURY_VOTE_CONTEXT_STALE'),
    );
    await write(f, restored, { state: 'abstained' });
    assert.equal(
      await f.owner.juryVote.count({
        where: { organizationId: f.org, jurorUserId: f.juror.id },
      }),
      1,
    );
  } finally {
    await cleanup(f);
    await cleanup(other);
  }
});

test('an unsupported published method cannot be silently activated as score-1-5-v1', async () => {
  const f = await juryAccessFixture({
    votingMethod: '1-10',
    processImages: false,
  });
  try {
    await assert.rejects(
      confirm(f),
      sqlError('P0001', 'JURY_VOTING_UNSUPPORTED'),
    );
    assert.equal(
      await f.owner.juryVotingRules.count({ where: { organizationId: f.org } }),
      0,
    );
  } finally {
    await cleanup(f);
  }
});

test('first votes and identical concurrent commands have real lock overlap and no lost updates', async () => {
  const f = await juryAccessFixture();
  const observer = new Client({
    connectionString: process.env.ADMIN_DATABASE_URL,
  });
  await observer.connect();
  try {
    const view = await ready(f),
      command = randomUUID();
    let release!: () => void,
      entered!: (pid: number) => void,
      waiter!: (pid: number) => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const firstEntered = new Promise<number>((r) => {
      entered = r;
    });
    const secondEntered = new Promise<number>((r) => {
      waiter = r;
    });
    const first = runtime(f.juryActor, async (c) => {
      const result = await writeOn(
        c,
        f,
        view,
        { state: 'scored', score: 2 },
        command,
      );
      entered(
        (await c.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
          .rows[0].pid,
      );
      await gate;
      return result;
    });
    const blocker = await firstEntered;
    const second = runtime(f.juryActor, async (c) => {
      waiter(
        (await c.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
          .rows[0].pid,
      );
      return writeOn(c, f, view, { state: 'scored', score: 2 }, command);
    });
    try {
      await blocked(observer, await secondEntered, blocker);
    } finally {
      release();
    }
    assert.deepEqual(await first, await second);
    assert.equal(
      await f.owner.juryVote.count({ where: { organizationId: f.org } }),
      1,
    );
    assert.equal(
      await f.owner.juryVoteEvent.count({ where: { organizationId: f.org } }),
      1,
    );
    // A second first-vote race with distinct command IDs must be a version conflict.
    const otherInvite = await createJuryInvitation(
      f.admin,
      f.org,
      f.edition.id,
      { editionVersion: 1, email: f.juror.email, sections: ['T'] },
    );
    await acceptJuryInvitation(f.juror, {
      invitationId: otherInvite.id,
      version: 1,
    });
    const tview = await read(f, f.juryActor, 'T');
    const query =
      "SELECT public.jury_vote_write($1,$2,'T',$3,$4,$5,0,$6::uuid,$7::jsonb)";
    let releaseT!: () => void,
      enteredT!: (pid: number) => void,
      waiterT!: (pid: number) => void;
    const gateT = new Promise<void>((r) => {
      releaseT = r;
    });
    const lockedT = new Promise<number>((r) => {
      enteredT = r;
    });
    const waitingT = new Promise<number>((r) => {
      waiterT = r;
    });
    const params = (score: number) => [
      f.juryActor.sessionId,
      f.edition.id,
      tview.code,
      tview.rulesId,
      tview.grantToken,
      randomUUID(),
      JSON.stringify({ state: 'scored', score }),
    ];
    const a = runtime(f.juryActor, async (c) => {
      await c.query(query, params(1));
      enteredT(
        (await c.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
          .rows[0].pid,
      );
      await gateT;
    });
    const pid = await lockedT;
    const b = runtime(f.juryActor, async (c) => {
      waiterT(
        (await c.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
          .rows[0].pid,
      );
      await c.query(query, params(5));
    });
    const rejection = assert.rejects(b, sqlError('P0001', 'JURY_VOTE_STALE'));
    try {
      await blocked(observer, await waitingT, pid);
    } finally {
      releaseT();
    }
    await a;
    await rejection;
    assert.equal((await read(f, f.juryActor, 'T')).score, 1);
  } finally {
    await observer.end();
    await cleanup(f);
  }
});

test('deadline and session expiry after the vote-row wait deny changes and receipts', async () => {
  const f = await juryAccessFixture();
  const observer = new Client({
    connectionString: process.env.ADMIN_DATABASE_URL,
  });
  await observer.connect();
  try {
    const view = await ready(f);
    await write(f, view, { state: 'scored', score: 2 });
    const previousEnd = (
      await f.owner.juryCalendar.findUniqueOrThrow({
        where: { editionId: f.edition.id },
      })
    ).endsAt;
    for (const kind of ['calendar', 'session'] as const) {
      const originalSession = await f.owner.session.findUniqueOrThrow({
        where: { id: f.juryActor.sessionId },
      });
      const v = await read(f),
        command = randomUUID();
      let pending: Promise<unknown> | undefined;
      try {
        await f.owner.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM jury_vote WHERE "organizationId"=${f.org} FOR UPDATE`;
            const [holder] = await tx.$queryRaw<
              { pid: number }[]
            >`SELECT pg_backend_pid() AS pid`;
            // Set an actual upcoming deadline; release based on the DB clock, not a fixed sleep.
            if (kind === 'calendar')
              await tx.$executeRaw`UPDATE jury_calendar SET "endsAt"=clock_timestamp()+interval '2 seconds' WHERE "editionId"=${f.edition.id}`;
            else
              await tx.$executeRaw`UPDATE session SET "expiresAt"=clock_timestamp()+interval '2 seconds' WHERE id=${f.juryActor.sessionId}`;
            let announced!: (pid: number) => void;
            const announcedPid = new Promise<number>((r) => {
              announced = r;
            });
            pending = runtime(f.juryActor, async (c) => {
              announced(
                (
                  await c.query<{ pid: number }>(
                    'SELECT pg_backend_pid() AS pid',
                  )
                ).rows[0].pid,
              );
              return writeOn(c, f, v, { state: 'scored', score: 5 }, command);
            });
            void pending.catch(() => {});
            await blocked(observer, await announcedPid, holder.pid);
            while (true) {
              const [clock] =
                kind === 'calendar'
                  ? await tx.$queryRaw<
                      { expired: boolean }[]
                    >`SELECT clock_timestamp()>="endsAt" AS expired FROM jury_calendar WHERE "editionId"=${f.edition.id}`
                  : await tx.$queryRaw<
                      { expired: boolean }[]
                    >`SELECT clock_timestamp()>="expiresAt" AS expired FROM session WHERE id=${f.juryActor.sessionId}`;
              if (clock.expired) break;
              await delay(10);
            }
          },
          { timeout: 10000 },
        );
        await assert.rejects(
          pending!,
          sqlError(
            'P0001',
            kind === 'calendar' ? 'JURY_UNAVAILABLE' : 'JURY_SESSION_INVALID',
          ),
        );
        assert.equal(
          await f.owner.juryVoteCommand.count({ where: { id: command } }),
          0,
        );
      } finally {
        await f.owner.juryCalendar.update({
          where: { editionId: f.edition.id },
          data: { endsAt: previousEnd },
        });
        await f.owner.session.update({
          where: { id: originalSession.id },
          data: { expiresAt: originalSession.expiresAt },
        });
      }
      assert.equal((await read(f)).score, 2);
    }
  } finally {
    await observer.end();
    await cleanup(f);
  }
});

test('revocation committed while a vote waits for the edition lock wins before admission', async () => {
  const f = await juryAccessFixture();
  const observer = new Client({
    connectionString: process.env.ADMIN_DATABASE_URL,
  });
  await observer.connect();
  try {
    const v = await ready(f),
      command = randomUUID();
    let pending: Promise<unknown> | undefined;
    await f.owner.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id',${f.admin.id},true),set_config('app.organization_id',${f.org},true)`;
      await tx.$queryRaw`SELECT id FROM edition WHERE id=${f.edition.id} FOR UPDATE`;
      const [holder] = await tx.$queryRaw<
        { pid: number }[]
      >`SELECT pg_backend_pid() AS pid`;
      let announce!: (pid: number) => void;
      const pid = new Promise<number>((r) => {
        announce = r;
      });
      pending = runtime(f.juryActor, async (c) => {
        announce(
          (await c.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
            .rows[0].pid,
        );
        return writeOn(c, f, v, { state: 'scored', score: 5 }, command);
      });
      void pending.catch(() => {});
      await blocked(observer, await pid, holder.pid);
      await tx.$queryRaw`SELECT jury_revoke_assignment(${f.org},${f.edition.id},1,${f.assignment.id},1)::text`;
    });
    await assert.rejects(pending!, sqlError('P0001', 'JURY_UNAVAILABLE'));
    assert.equal(
      await f.owner.juryVote.count({ where: { organizationId: f.org } }),
      0,
    );
    assert.equal(
      await f.owner.juryVoteCommand.count({ where: { id: command } }),
      0,
    );
  } finally {
    await observer.end();
    await cleanup(f);
  }
});
