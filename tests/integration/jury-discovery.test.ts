import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { juryAccessFixture, requestHeaders } from '../fixtures/jury-access';
import { GET } from '../../apps/web/src/app/api/jury/assignments/route';
import { releaseJuryImages } from '../../apps/web/src/server/jury/access';
import { database } from '../../apps/web/src/server/database';

test('discovery is session-bound, metadata-only and cannot revive a revoked assignment', async () => {
  const f = await juryAccessFixture({ processImages: false });
  const discover = (cookie = f.verifiedCookie) =>
    GET(
      new Request('http://127.0.0.1:3100/api/jury/assignments', {
        headers: requestHeaders(cookie),
      }),
    );
  try {
    assert.equal((await discover('')).status, 401);
    assert.equal((await discover(f.legacyCookie)).status, 403);
    const before = await discover();
    assert.match(before.headers.get('cache-control')!, /no-store/);
    const initial = await before.json();
    assert.equal(initial.length, 1);
    assert.equal(initial[0].editionId, f.edition.id);
    assert.equal(initial[0].sectionCode, 'S');
    assert.equal(initial[0].status, 'preparing');
    await f.processCopies();
    assert.equal((await (await discover()).json())[0].status, 'unreleased');
    assert.deepEqual(Object.keys(initial[0]).sort(), [
      'editionId',
      'editionName',
      'endsAt',
      'sectionCode',
      'sectionName',
      'startsAt',
      'status',
      'timeZone',
    ]);
    await releaseJuryImages(f.admin, f.org, f.edition.id, {
      editionVersion: 1,
    });
    assert.equal((await (await discover()).json())[0].status, 'available');
    const acceptedAt = new Date();
    for (const status of ['pending', 'revoked']) {
      await f.owner.juryInvitation.update({
        where: { id: f.invitation.id },
        data: {
          status,
          acceptedAt: status === 'pending' ? null : acceptedAt,
          revokedAt: status === 'revoked' ? new Date() : null,
          expiresAt: new Date(0),
        },
      });
      assert.deepEqual(await (await discover()).json(), []);
    }
    await f.owner.juryInvitation.update({
      where: { id: f.invitation.id },
      data: { status: 'accepted', acceptedAt, revokedAt: null },
    });
    assert.equal((await (await discover()).json())[0].status, 'available'); // accepted grants do not expire at the invitation's acceptance deadline
    await f.owner.juryCalendar.update({
      where: { editionId: f.edition.id },
      data: { startsAt: new Date(Date.now() + 60000) },
    });
    assert.equal((await (await discover()).json())[0].status, 'upcoming');
    await f.owner.juryCalendar.update({
      where: { editionId: f.edition.id },
      data: { startsAt: new Date(f.at(-1)), endsAt: new Date(Date.now() - 1) },
    });
    assert.equal((await (await discover()).json())[0].status, 'closed');
    await f.owner.organization.update({
      where: { id: f.org },
      data: { status: 'suspended' },
    });
    assert.deepEqual(await (await discover()).json(), []);
    await f.owner.organization.update({
      where: { id: f.org },
      data: { status: 'active' },
    });
    let pending: Promise<Response> | undefined;
    await f.owner.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM edition WHERE id=${f.edition.id} FOR UPDATE`;
      pending = discover();
      let waiting = false;
      for (let i = 0; i < 100; i++) {
        const [row] = await tx.$queryRaw<
          { waiting: boolean }[]
        >`SELECT EXISTS(SELECT 1 FROM pg_locks WHERE NOT granted AND transactionid::text=pg_current_xact_id()::text) AS waiting`;
        if (row.waiting) {
          waiting = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 10));
      }
      assert.equal(waiting, true);
      await tx.$executeRaw`SELECT set_config('app.user_id',${f.admin.id},true)`;
      await tx.$executeRaw`SELECT set_config('app.organization_id',${f.org},true)`;
      await tx.$queryRaw`SELECT public.jury_revoke_assignment(${f.org},${f.edition.id},1,${f.assignment.id},1)::text`;
    });
    assert.ok(pending);
    assert.deepEqual(await (await pending).json(), []);
    assert.deepEqual(await (await discover()).json(), []);
    const [grants] = await f.owner.$queryRaw<
      {
        owner: string;
        security: boolean;
        config: string[];
        worker: boolean;
        public: boolean;
      }[]
    >`SELECT pg_get_userbyid(proowner) AS owner,prosecdef AS security,proconfig AS config,has_function_privilege('lumio_worker',oid,'EXECUTE') AS worker,EXISTS(SELECT 1 FROM aclexplode(proacl) WHERE grantee=0 AND privilege_type='EXECUTE') AS public FROM pg_proc WHERE oid='jury_assignments(text)'::regprocedure`;
    assert.equal(grants.owner, 'lumio_migrator');
    assert.equal(grants.security, true);
    assert.deepEqual(grants.config, ['search_path=pg_catalog, public']);
    assert.equal(grants.worker, false);
    assert.equal(grants.public, false);
    await assert.rejects(
      database()
        .$queryRaw`SELECT public.jury_assignments(${f.juryActor.sessionId})`,
    );
  } finally {
    await f.cleanup();
  }
});
