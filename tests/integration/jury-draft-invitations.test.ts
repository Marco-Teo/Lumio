import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { createDatabase } from '@lumio/database';
import { database } from '../../apps/web/src/server/database';
import { emptyEdition } from '../../apps/web/src/lib/competitions';
import {
  saveEdition,
  saveContest,
} from '../../apps/web/src/server/competitions';
import { mandates } from '../../apps/web/src/server/competitions/section-mandates';
import { saveJuryCalendar } from '../../apps/web/src/server/jury/administration';
import {
  createDraftInvitation,
  ownDraftInvitations,
  editionDraftInvitations,
  replyToDraftInvitation,
  revokeDraftInvitation,
} from '../../apps/web/src/server/jury/draft-invitations';

test('private draft offers and immutable replies follow the communicated conditions', async (t) => {
  const owner = createDatabase(process.env.MIGRATION_DATABASE_URL!);
  const org = randomUUID(),
    other = randomUUID();
  const actors = ['Organizer', 'Tizio', 'Caio', 'Sempronio', 'Foreign'].map(
    (name) => {
      const id = randomUUID();
      return {
        name,
        id,
        email: id + '@example.invalid',
        sessionId: randomUUID(),
        emailVerified: true,
        twoFactorEnabled: true,
      };
    },
  );
  const [admin, a, b, c, foreign] = actors;
  const at = (days: number) => new Date(base + days * 86400000).toISOString();
  const base = Date.now();
  const config = {
    ...emptyEdition('Draft jury', 'draft-jury', '2027'),
    closesAt: at(1),
    sections: ['S', 'T'].map((code) => ({
      code,
      name: 'Section ' + code,
      type: 'single' as const,
      minImages: 1,
      maxImages: 1,
      feeCents: 0,
      description: '',
      theme: '',
      specificRules: '',
    })),
  };
  try {
    for (const { sessionId, ...user } of actors) {
      await owner.user.create({ data: user });
      await owner.session.create({
        data: {
          id: sessionId,
          token: randomUUID(),
          userId: user.id,
          expiresAt: new Date(at(1)),
        },
      });
      const secret = randomUUID();
      await owner.twoFactor.create({
        data: { id: user.id, userId: user.id, secret, backupCodes: '[]' },
      });
      await owner.jurySessionMfa.create({
        data: {
          sessionId,
          factorId: user.id,
          method: 'totp',
          factorDigest: createHash('sha256').update(secret).digest('hex'),
        },
      });
    }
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
    const { id: editionId } = await saveEdition(admin, org, contest.id, {
      configuration: config,
    });
    const target = { organizationId: org, editionId };
    const keys = mandates
      .parse(
        (await owner.editionRevision.findFirstOrThrow({ where: target }))
          .sectionMandates,
      )
      .map((s) => s.key);
    let editionVersion = 1,
      calendarVersion = 0;
    const schedule = async (timeZone = 'Europe/Rome', startsAt = at(2)) => {
      calendarVersion = (
        await saveJuryCalendar(admin, org, editionId, {
          editionVersion,
          version: calendarVersion,
          startsAt,
          endsAt: at(4),
          timeZone,
          operation: 'save',
        })
      ).version;
    };
    const invite = (actor: typeof a, sections = ['S', 'T']) =>
      createDraftInvitation(admin, target, {
        editionVersion,
        calendarVersion: calendarVersion || 1,
        email: actor.email,
        sections,
      });
    const answer = (
      actor: typeof a,
      invitationId: string,
      decision = 'accepted',
    ) => replyToDraftInvitation(actor, { invitationId, decision, version: 1 });
    const list = () => editionDraftInvitations(admin, target);
    const state = async (id: string) =>
      (await list()).find((i) => i.id === id)?.status;
    const history = async (invitationId: string) =>
      (
        await owner.juryDraftEvent.findMany({
          where: { invitationId },
          orderBy: { version: 'asc' },
        })
      ).map((e) => e.status);
    await assert.rejects(invite(a), { status: 409, message: /inizio/ });
    await schedule();
    const first = await invite(a),
      second = await invite(b, ['S']),
      third = await invite(c);
    await assert.rejects(invite(a, ['T']), { status: 409 });
    await Promise.all([answer(a, first), answer(a, first), answer(b, second)]);
    await assert.rejects(answer(a, first, 'declined'), { status: 409 });
    assert.deepEqual(await history(first), ['pending', 'accepted']);
    assert.deepEqual(
      (await list()).map((i) => [i.recipientName, i.status]).sort(),
      [
        ['Caio', 'accepted'],
        ['Sempronio', 'pending'],
        ['Tizio', 'accepted'],
      ],
    );
    const [mine] = await ownDraftInvitations(a);
    assert.equal(mine.id, first);
    assert.equal(mine.sections.length, 2);
    assert.equal(mine.votingMethod, config.votingMethod);
    assert.equal(Date.parse(mine.votingWindow!.startsAt), Date.parse(at(2)));
    assert.equal('recipientName' in mine, false);
    assert.equal(await owner.juryAssignment.count({ where: target }), 0);
    assert.equal(await owner.juryInvitation.count({ where: target }), 0);
    await assert.rejects(answer(b, third), { status: 404 });
    await assert.rejects(
      ownDraftInvitations({ ...a, sessionId: b.sessionId }),
      { status: 401 },
    );
    await assert.rejects(editionDraftInvitations(foreign, target), {
      status: 404,
    });
    assert.deepEqual(
      await editionDraftInvitations(foreign, {
        organizationId: other,
        editionId,
      }),
      [],
    );
    await assert.rejects(
      revokeDraftInvitation(
        foreign,
        { organizationId: other, editionId },
        { invitationId: third, version: 1 },
      ),
      { status: 404 },
    );
    const saved = await owner.juryDraftInvitation.findUniqueOrThrow({
      where: { id: first },
    });
    assert.equal(
      saved.expiresAt.getTime() - saved.createdAt.getTime(),
      72 * 3600000,
    );
    await schedule(
      'Europe/Rome',
      new Date(Date.parse(at(2)) + 3600000)
        .toISOString()
        .replace('Z', '+01:00'),
    );
    const save = async () => {
      await saveEdition(
        admin,
        org,
        contest.id,
        { configuration: config, version: editionVersion, sectionKeys: keys },
        editionId,
      );
      editionVersion++;
    };
    await save();
    assert.equal(await state(first), 'accepted');
    config.sections[1].theme = 'Changed';
    await save();
    assert.equal(await state(first), 'invalidated');
    assert.equal(await state(second), 'accepted');
    assert.equal(await state(third), 'invalidated');
    await assert.rejects(answer(c, third), { status: 409 });
    await schedule('UTC');
    await schedule();
    assert.deepEqual(await history(second), [
      'pending',
      'accepted',
      'invalidated',
    ]);
    const renewed = await invite(a);
    await answer(a, renewed);
    await schedule('Europe/Rome', at(3));
    await schedule();
    assert.equal(await state(renewed), 'invalidated');
    const declined = await invite(b);
    await answer(b, declined, 'declined');
    assert.equal(await state(declined), 'declined');
    const revoked = await invite(b);
    await revokeDraftInvitation(admin, target, {
      invitationId: revoked,
      version: 1,
    });
    await assert.rejects(answer(b, revoked), { status: 409 });
    assert.equal(await state(revoked), 'revoked');
    await owner.jurySessionMfa.delete({ where: { sessionId: b.sessionId } });
    await assert.rejects(ownDraftInvitations(b), { status: 403 });

    // A synthetic clock boundary on the fixture only. Production commands take no client time.
    const expire = async (id: string, ms: number) => owner.$executeRaw`
 UPDATE jury_draft_invitation SET "expiresAt"=x.at,"createdAt"=x.at-interval '72 hours'
 FROM (SELECT clock_timestamp()+${ms}::int*interval '1 millisecond' AS at) x WHERE id=${id}`;
    const expired = await invite(c);
    await expire(expired, 0);
    assert.equal(await state(expired), 'expired');
    await assert.rejects(answer(c, expired), { status: 409 });
    await expire(renewed, 0);
    assert.equal(await state(renewed), 'invalidated');
    const connect = async (actor: typeof a) => {
      const db = new Client({ connectionString: process.env.DATABASE_URL });
      await db.connect();
      const pid = (
        await db.query(
          "SELECT pg_backend_pid() AS pid,set_config('app.user_id',$1,false),set_config('app.organization_id',$2,false)",
          [actor.id, actor === admin ? org : ''],
        )
      ).rows[0].pid;
      return { db, pid };
    };
    const organizer = await connect(admin),
      juror = await connect(c);
    try {
      const permissions = await organizer.db.query(`
        SELECT proname,pg_get_userbyid(proowner) AS owner,
          has_function_privilege('lumio_app',oid,'EXECUTE') AS app,
          has_function_privilege('lumio_worker',oid,'EXECUTE') AS worker
        FROM pg_proc WHERE pronamespace='public'::regnamespace
          AND proname LIKE 'jury_draft_%' ORDER BY proname`);
      assert.deepEqual(
        permissions.rows,
        ['guard', 'invalidate', 'list', 'write'].map((name) => ({
          proname: 'jury_draft_' + name,
          owner: 'lumio_migrator',
          app: ['list', 'write'].includes(name),
          worker: false,
        })),
      );
      for (const table of ['jury_draft_invitation', 'jury_draft_event']) {
        const [acl] = (
          await organizer.db.query(
            "SELECT relforcerowsecurity AND relrowsecurity AS forced,has_table_privilege('lumio_app',oid,'SELECT,INSERT,UPDATE,DELETE') AS app,has_table_privilege('lumio_worker',oid,'SELECT,INSERT,UPDATE,DELETE') AS worker FROM pg_class WHERE relname=$1",
            [table],
          )
        ).rows;
        assert.deepEqual(acl, { forced: true, app: false, worker: false });
      }
      const respond = (id: string) =>
        juror.db.query(
          "SELECT jury_draft_write($1,'accepted',NULL,NULL,1,$2,NULL,NULL,NULL)",
          [c.sessionId, id],
        );
      const change = () =>
        organizer.db.query(
          "SELECT jury_calendar_save($1,$2,$3,$4,$5,$6,'Europe/Rome','save')",
          [
            org,
            editionId,
            editionVersion,
            calendarVersion,
            at(2.5),
            at(4 + calendarVersion),
          ],
        );
      const wait = async (
        blocker: typeof organizer,
        waiter: typeof organizer,
      ) => {
        const end = Date.now() + 5000;
        while (Date.now() < end) {
          if (
            (
              await blocker.db.query(
                'SELECT $1::integer=ANY(pg_blocking_pids($2::integer)) AS blocked',
                [blocker.pid, waiter.pid],
              )
            ).rows[0].blocked
          )
            return;
        }
        assert.fail('Expected real overlap on the edition lock');
      };
      const id = await invite(c);
      await juror.db.query('BEGIN');
      await respond(id);
      assert.equal(
        (
          await juror.db.query('SELECT id FROM edition WHERE id=$1', [
            editionId,
          ])
        ).rowCount,
        0,
      );
      await juror.db.query('ROLLBACK');
      assert.deepEqual(await history(id), ['pending']);
      await organizer.db.query('BEGIN');
      await change();
      await organizer.db.query('ROLLBACK');
      assert.deepEqual(await history(id), ['pending']);
      for (const replyFirst of [true, false]) {
        await t.test(
          replyFirst ? 'consent before save' : 'save before reply',
          async () => {
            const current = replyFirst ? id : await invite(c);
            const [first, second] = replyFirst
              ? [juror, organizer]
              : [organizer, juror];
            await first.db.query('BEGIN');
            try {
              if (replyFirst) await respond(current);
              else await change();
              const result = replyFirst
                ? change().then(() => true)
                : assert.rejects(respond(current), {
                    code: 'P0001',
                    message: 'JURY_INVITATION_INVALID',
                  });
              await wait(first, second);
              await first.db.query('COMMIT');
              await result;
              calendarVersion++;
              assert.deepEqual(
                await history(current),
                replyFirst
                  ? ['pending', 'accepted', 'invalidated']
                  : ['pending', 'invalidated'],
              );
            } finally {
              await first.db.query('ROLLBACK');
            }
          },
        );
      }
      const late = await invite(c);
      await organizer.db.query('BEGIN');
      await organizer.db.query(
        'SELECT id FROM edition WHERE id=$1 FOR UPDATE',
        [editionId],
      );
      await expire(late, 1500);
      const refused = assert.rejects(respond(late), {
        code: 'P0001',
        message: 'JURY_INVITATION_INVALID',
      });
      await wait(organizer, juror);
      assert.equal(await state(late), 'pending');
      const until = Date.now() + 5000;
      while ((await state(late)) === 'pending') {
        await delay(25);
        assert.ok(Date.now() < until);
      }
      await organizer.db.query('COMMIT');
      await refused;
      assert.deepEqual(await history(late), ['pending']);
      const accepted = await invite(a);
      await answer(a, accepted);
      await expire(accepted, 0);
      assert.equal(await state(accepted), 'accepted');
      await revokeDraftInvitation(admin, target, {
        invitationId: accepted,
        version: 2,
      });
      assert.deepEqual(await history(accepted), [
        'pending',
        'accepted',
        'revoked',
      ]);
      assert.equal(await owner.juryAssignment.count({ where: target }), 0);
    } finally {
      await Promise.all([organizer.db.end(), juror.db.end()]);
    }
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
    await owner.person.deleteMany({
      where: { userId: { in: actors.map((a) => a.id) } },
    });
    await owner.user.deleteMany({
      where: { id: { in: actors.map((a) => a.id) } },
    });
    await Promise.all([owner.$disconnect(), database().$disconnect()]);
  }
});
