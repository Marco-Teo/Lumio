import '../../scripts/testing/preflight';
import { test, after } from 'node:test';
import { database } from '../../apps/web/src/server/database';
after(() => database().$disconnect());
import assert from 'node:assert/strict';
import { createDatabase, type PrismaClient } from '@lumio/database';
import { juryAccessFixture } from '../fixtures/jury-access';
import {
  reviewedWorks,
  reviewPreview,
  decideWork,
} from '../../apps/web/src/server/admissions';
import { GET as notificationFeedGet } from '../../apps/web/src/app/api/account/notifications/route';
import { requestHeaders } from '../fixtures/jury-access';
import { admitReady } from '../fixtures/admit-ready';
import { juryPreparationCandidates } from '../../apps/web/src/server/jury/preparation';

async function waitForLock(owner: PrismaClient, pid: () => number) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const [{ waiting }] = await owner.$queryRaw<
      { waiting: boolean }[]
    >`SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=${pid()} AND NOT granted) AS waiting`;
    if (waiting) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('The mutation did not reach its database lock');
}

test('an administrative decision cannot outlive MFA revocation while waiting for its registration lock', async () => {
  const fixture = await juryAccessFixture({
    processImages: false,
    beforeFreeze: async ({ owner, org, editionId, registrationId, admin }) => {
      const app = createDatabase(process.env.DATABASE_URL!);
      const work = (await reviewedWorks(admin, org, editionId, 0, 'all'))
        .items[0];
      let release = () => {},
        held = () => {},
        pid = 0;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const locked = new Promise<void>((resolve) => {
        held = resolve;
      });
      const blocker = owner.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM registration WHERE id=${registrationId} FOR UPDATE`;
        held();
        await gate;
      });
      await locked;
      const decision = app.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.user_id',${admin.id},true)`;
        await tx.$executeRaw`SELECT set_config('app.organization_id',${org},true)`;
        pid = (
          await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`
        )[0].pid;
        return tx.$queryRaw`SELECT admission_decide(${org},${editionId},${work.id},${work.token},${work.decisionVersion},'admitted',NULL)`;
      });
      const result = decision.then(
        (value) => ({ ok: true, value }),
        (error) => ({ ok: false, error }),
      );
      try {
        await waitForLock(owner, () => pid);
        await owner.user.update({
          where: { id: admin.id },
          data: { twoFactorEnabled: false },
        });
        release();
        await blocker;
        assert.equal(
          (await result).ok,
          false,
          'MFA revoked during the wait must prevent the decision',
        );
        assert.equal(
          (
            await owner.$queryRaw<
              { n: number }[]
            >`SELECT count(*)::integer AS n FROM work_decision WHERE "entryId"=${work.id}`
          )[0].n,
          0,
        );
      } finally {
        release();
        await blocker;
        await result;
        await owner.user.update({
          where: { id: admin.id },
          data: { twoFactorEnabled: true },
        });
        await app.$disconnect();
      }
    },
  });
  await fixture.cleanup();
});

test('freezing cannot bypass MFA revocation while waiting for the edition lock', async () => {
  const fixture = await juryAccessFixture({
    processImages: false,
    beforeFreeze: async ({ owner, org, editionId, admin }) => {
      await admitReady(admin, org, editionId);
      const candidate = (
        await juryPreparationCandidates(admin, org, editionId, 1)
      )[0];
      const selection = JSON.stringify([
        {
          entryId: candidate.entryId,
          entryVersion: candidate.entryVersion,
          photos: candidate.photos,
        },
      ]);
      const app = createDatabase(process.env.DATABASE_URL!);
      let release = () => {},
        held = () => {},
        pid = 0;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const locked = new Promise<void>((resolve) => {
        held = resolve;
      });
      const blocker = owner.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM edition WHERE id=${editionId} FOR UPDATE`;
        held();
        await gate;
      });
      await locked;
      const freeze = app.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.user_id',${admin.id},true)`;
        await tx.$executeRaw`SELECT set_config('app.organization_id',${org},true)`;
        pid = (
          await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`
        )[0].pid;
        return tx.$queryRaw`SELECT jury_freeze_selection(${org},${editionId},1,${selection}::jsonb)`;
      });
      const result = freeze.then(
        (value) => ({ ok: true, value }),
        (error) => ({ ok: false, error }),
      );
      try {
        await waitForLock(owner, () => pid);
        await owner.user.update({
          where: { id: admin.id },
          data: { twoFactorEnabled: false },
        });
        release();
        await blocker;
        assert.equal(
          (await result).ok,
          false,
          'the new manifest must recheck authorization after its lock wait',
        );
        assert.equal(
          await owner.juryRelease.count({
            where: { editionId, organizationId: org },
          }),
          0,
        );
      } finally {
        release();
        await blocker;
        await result;
        await owner.user.update({
          where: { id: admin.id },
          data: { twoFactorEnabled: true },
        });
        await app.$disconnect();
      }
    },
  });
  await fixture.cleanup();
});

test('five-minute deadlines use the stored decision instant at UTC boundaries and across time zones', async () => {
  const owner = createDatabase(process.env.MIGRATION_DATABASE_URL!);
  try {
    const cases = [
      ['2026-11-26T12:04:59.999999Z', '2026-11-26T12:05:00.000Z'],
      ['2026-11-26T12:05:00.000000Z', '2026-11-26T12:10:00.000Z'],
      ['2026-11-26T23:59:59.999999Z', '2026-11-27T00:00:00.000Z'],
      ['2026-10-25T02:04:59.999999+02:00', '2026-10-25T00:05:00.000Z'],
    ];
    for (const [input, expected] of cases) {
      const [{ due }] = await owner.$queryRaw<
        { due: Date }[]
      >`SELECT admission_batch_deadline(${input}::timestamptz) AS due`;
      assert.equal(due.toISOString(), expected);
    }
  } finally {
    await owner.$disconnect();
  }
  const fixture = await juryAccessFixture({
    processImages: false,
    beforeFreeze: async ({ owner, org, editionId, admin }) => {
      await admitReady(admin, org, editionId);
      const [{ valid }] = await owner.$queryRaw<
        { valid: boolean }[]
      >`SELECT bool_and(EXISTS(SELECT 1 FROM admission_email_batch b WHERE b."registrationId"=d."registrationId" AND b."organizationId"=d."organizationId" AND b."dueAt"=admission_batch_deadline(d."createdAt"))) AS valid FROM work_decision d WHERE d."organizationId"=${org}`;
      assert.equal(valid, true);
    },
  });
  await fixture.cleanup();
});

test('administrative previews fail closed if processing metadata points to an original', async () => {
  const fixture = await juryAccessFixture({
    processImages: false,
    beforeFreeze: async ({ owner, org, editionId, admin }) => {
      const revision = (await reviewedWorks(admin, org, editionId, 0, 'all'))
        .items[0].photos[0].revisionId!;
      const processing = await owner.photoProcessing.findUniqueOrThrow({
        where: { revisionId: revision },
      });
      await owner.photoProcessing.update({
        where: { revisionId: revision },
        data: { previewKey: `${org}/original/${revision}` },
      });
      try {
        await assert.rejects(reviewPreview(admin, org, editionId, revision));
      } finally {
        await owner.photoProcessing.update({
          where: { revisionId: revision },
          data: { previewKey: processing.previewKey },
        });
      }
    },
  });
  await fixture.cleanup();
});

test('the owner notification feed never mixes decision snapshots during concurrent changes', async () => {
  const fixture = await juryAccessFixture({
    processImages: false,
    participantSession: true,
    beforeFreeze: async ({
      org,
      editionId,
      registrationId,
      admin,
      participantCookie,
    }) => {
      const work = (await reviewedWorks(admin, org, editionId, 0, 'all'))
        .items[0];
      let mismatches = 0;
      const writer = (async () => {
        for (let i = 0; i < 25; i++)
          await decideWork(admin, org, editionId, {
            entryId: work.id,
            token: work.token,
            decisionVersion: i,
            state: i % 2 ? 'rejected' : 'admitted',
            reason: i % 2 ? 'Synthetic changed decision' : undefined,
          });
      })();
      try {
        for (let i = 0; i < 30; i++) {
          const response = await notificationFeedGet(
            new Request(
              `http://127.0.0.1:3100/api/account/notifications?registrationId=${registrationId}`,
              { headers: requestHeaders(participantCookie!) },
            ),
          );
          assert.equal(response.status, 200);
          const feed = (await response.json()) as {
            items: { entryId: string; state: string; superseded: boolean }[];
            states: { entryId: string; state: string }[];
          };
          const notice = feed.items.find(
              (n) => n.entryId === work.id && !n.superseded,
            ),
            state = feed.states.find((n) => n.entryId === work.id);
          if (notice && state && notice.state !== state.state) mismatches++;
        }
      } finally {
        await writer;
      }
      assert.equal(
        mismatches,
        0,
        'notices and current work state must share one read snapshot',
      );
    },
  });
  await fixture.cleanup();
});
