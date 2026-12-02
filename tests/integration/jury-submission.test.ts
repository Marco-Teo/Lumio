import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { setTimeout as delay } from 'node:timers/promises';
import { juryAccessFixture, requestHeaders } from '../fixtures/jury-access';
import { admitReady } from '../fixtures/admit-ready';
import {
  juryPreparationCandidates,
  freezeJurySelection,
} from '../../apps/web/src/server/jury/preparation';
import {
  reviewedWorks,
  decideWork,
} from '../../apps/web/src/server/admissions';
import { authentication } from '../../apps/web/src/server/auth';
import { registrationReadiness } from '../../apps/web/src/server/participants/readiness';
import { submitRegistration } from '../../apps/web/src/server/participants/submission';

test('new jury manifests require submission only for the explicit free policy', async (t) => {
  const f = await juryAccessFixture({
    processImages: false,
    participantSession: true,
    beforeFreeze: async (ctx) => {
      const { owner, org, editionId, registrationId, admin } = ctx;
      await admitReady(admin, org, editionId);
      const list = () => juryPreparationCandidates(admin, org, editionId, 1);
      const legacy = await list();
      assert.ok(legacy.length > 1);
      const selection = legacy.map(({ entryId, entryVersion, photos }) => ({
        entryId,
        entryVersion,
        photos,
      }));
      const registration = await owner.registration.findUniqueOrThrow({
        where: { id: registrationId },
      });
      const config = registration.configurationSnapshot as Record<
        string,
        unknown
      >;
      const policy = {
        ...config,
        submissionPolicy: { id: 'free-submission-v1' },
        paymentMode: 'free',
        closesAt: new Date(Date.now() + 600000).toISOString(),
      };
      await owner.registration.update({
        where: { id: registrationId },
        data: { configurationSnapshot: policy },
      });
      await t.test(
        'admitted but unsubmitted remains technically ready, excluded and cannot freeze via direct service',
        async () => {
          assert.deepEqual(await list(), []);
          const works = await reviewedWorks(admin, org, editionId, 0, 'all');
          assert.equal(works.items.length, legacy.length);
          assert.ok(
            works.items.every(
              (w) =>
                w.state === 'admitted' &&
                w.technicalReady &&
                w.submissionState === 'pending',
            ),
          );
          await assert.rejects(
            freezeJurySelection(admin, org, editionId, {
              editionVersion: 1,
              selection: selection.slice(0, 1),
            }),
            {
              status: 409,
              message:
                'Una delle opere è cambiata o non è completa. Ricarica e verifica la selezione.',
            },
          );
          assert.equal(
            await owner.juryRelease.count({ where: { editionId } }),
            0,
          );
        },
      );
      await t.test(
        'unknown, null and inconsistent policies fail closed without changing technical readiness',
        async () => {
          for (const change of [
            { submissionPolicy: { id: 'future' } },
            { submissionPolicy: null },
            { paymentMode: 'manual' },
          ]) {
            await owner.registration.update({
              where: { id: registrationId },
              data: { configurationSnapshot: { ...policy, ...change } },
            });
            assert.deepEqual(await list(), []);
            assert.ok(
              (
                await reviewedWorks(admin, org, editionId, 0, 'all')
              ).items.every(
                (w) => w.submissionState === 'unsupported' && w.technicalReady,
              ),
            );
          }
          await owner.registration.update({
            where: { id: registrationId },
            data: { configurationSnapshot: policy },
          });
        },
      );
      const session = await authentication().api.getSession({
        headers: requestHeaders(ctx.participantCookie!),
      });
      assert.ok(session);
      const actor = { ...session.user, sessionId: session.session.id };
      const ready = await registrationReadiness(actor, registrationId);
      assert.equal(ready.technicalComplete, true);
      await t.test(
        'another receipt does not authorize this registration and helper has no runtime grants',
        async () => {
          const other = await juryAccessFixture({ processImages: false });
          try {
            await other.owner.registrationSubmission.create({
              data: {
                organizationId: other.org,
                registrationId: other.registration.id,
                contentToken: '0'.repeat(64),
                schemaVersion: 1,
                snapshot: {},
              },
            });
            assert.deepEqual(await list(), []);
            const [privileges] = await owner.$queryRaw<
              { app: boolean; worker: boolean }[]
            >`SELECT has_function_privilege('lumio_app','public.jury_submission_state(text,text)','EXECUTE') AS app,has_function_privilege('lumio_worker','public.jury_submission_state(text,text)','EXECUTE') AS worker`;
            assert.deepEqual(privileges, { app: false, worker: false });
          } finally {
            await other.owner.registrationSubmission.deleteMany({
              where: { organizationId: other.org },
            });
            await other.cleanup();
          }
        },
      );
      await submitRegistration(actor, registrationId, {
        schemaVersion: 1,
        contentToken: ready.contentToken,
      });
      await t.test(
        'submission allows selection without SMTP; administrative rejection still excludes and mixed freeze rolls back',
        async () => {
          assert.deepEqual(await list(), legacy);
          const work = (await reviewedWorks(admin, org, editionId, 0, 'all'))
            .items[0];
          await decideWork(admin, org, editionId, {
            entryId: work.id,
            token: work.token,
            decisionVersion: work.decisionVersion,
            state: 'rejected',
            reason: 'Synthetic rejection',
          });
          assert.equal((await list()).length, legacy.length - 1);
          // Put a valid work first, so rollback must undo an inserted manifest
          // work as well as the release header before rejecting the final work.
          const mixed = [
            ...selection.filter((item) => item.entryId !== work.id),
            ...selection.filter((item) => item.entryId === work.id),
          ];
          await assert.rejects(
            freezeJurySelection(admin, org, editionId, {
              editionVersion: 1,
              selection: mixed,
            }),
            {
              status: 409,
              message:
                'Una delle opere è cambiata o non è completa. Ricarica e verifica la selezione.',
            },
          );
          assert.equal(
            await owner.juryRelease.count({ where: { editionId } }),
            0,
          );
          const current = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === work.id)!;
          await decideWork(admin, org, editionId, {
            entryId: current.id,
            token: current.token,
            decisionVersion: current.decisionVersion,
            state: 'admitted',
          });
          assert.deepEqual(await list(), legacy);
          const processing = await owner.photoProcessing.findFirstOrThrow({
            where: { registrationId },
          });
          await owner.photoProcessing.update({
            where: { revisionId: processing.revisionId },
            data: { status: 'failed', previewKey: null },
          });
          assert.ok((await list()).length < legacy.length);
          await owner.photoProcessing.update({
            where: { revisionId: processing.revisionId },
            data: { status: 'ready', previewKey: processing.previewKey },
          });
          assert.deepEqual(await list(), legacy);
        },
      );
    },
  });
  try {
    const before = await f.owner.juryReleaseWork.findMany({
      where: { releaseId: f.frozen.id },
      include: { photos: true },
    });
    assert.ok(before.length);
    assert.deepEqual(
      await f.owner.juryReleaseWork.findMany({
        where: { releaseId: f.frozen.id },
        include: { photos: true },
      }),
      before,
    );
    await assert.rejects(
      juryPreparationCandidates(
        { ...f.admin, id: 'other-user' },
        f.org,
        f.edition.id,
        1,
      ),
      { status: 404 },
    );
  } finally {
    await f.owner.registrationSubmission.deleteMany({
      where: { organizationId: f.org },
    });
    await f.owner.registrationEvent.deleteMany({
      where: { organizationId: f.org },
    });
    await f.cleanup();
  }
});

test('freeze waits for a concurrent submission and observes its committed receipt', async () => {
  const f = await juryAccessFixture({
    processImages: false,
    participantSession: true,
    beforeFreeze: async (ctx) => {
      const { owner, org, editionId, registrationId, admin } = ctx;
      await admitReady(admin, org, editionId);
      const selection = (
        await juryPreparationCandidates(admin, org, editionId, 1)
      ).map(({ entryId, entryVersion, photos }) => ({
        entryId,
        entryVersion,
        photos,
      }));
      const row = await owner.registration.findUniqueOrThrow({
        where: { id: registrationId },
      });
      await owner.registration.update({
        where: { id: registrationId },
        data: {
          configurationSnapshot: {
            ...(row.configurationSnapshot as object),
            submissionPolicy: { id: 'free-submission-v1' },
            closesAt: new Date(Date.now() + 600000).toISOString(),
          },
        },
      });
      const session = await authentication().api.getSession({
        headers: requestHeaders(ctx.participantCookie!),
      });
      assert.ok(session);
      const actor = { ...session.user, sessionId: session.session.id };
      const input = await registrationReadiness(actor, registrationId);
      let unlock!: () => void, entered!: (pid: number) => void;
      const gate = new Promise<void>((r) => {
        unlock = r;
      });
      const locked = new Promise<number>((r) => {
        entered = r;
      });
      const writer = owner.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true),set_config('app.organization_id',${org},true)`;
          await tx.$queryRaw`SELECT public.registration_submit(${registrationId},${input.contentToken},${actor.sessionId})`;
          const [pid] = await tx.$queryRaw<
            { pid: number }[]
          >`SELECT pg_backend_pid() AS pid`;
          entered(pid.pid);
          await gate;
        },
        { timeout: 10000 },
      );
      const pid = await locked;
      const freezing = freezeJurySelection(admin, org, editionId, {
        editionVersion: 1,
        selection,
      });
      const observer = new Client({
        connectionString: process.env.ADMIN_DATABASE_URL,
      });
      try {
        await observer.connect();
        let blocked = false;
        for (let n = 0; n < 100; n++) {
          const result = await observer.query(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND usename='lumio_app' AND $1=ANY(pg_blocking_pids(pid))",
            [pid],
          );
          if (result.rows[0].n > 0) {
            blocked = true;
            break;
          }
          await delay(20);
        }
        assert.equal(
          blocked,
          true,
          'Freeze must really wait for the submission lock',
        );
      } finally {
        unlock();
        await writer;
        await observer.end();
      }
      await freezing;
      assert.equal(
        await owner.juryReleaseWork.count({ where: { editionId } }),
        selection.length,
      );
    },
  });
  try {
    assert.ok(f.frozen.id);
  } finally {
    await f.owner.registrationSubmission.deleteMany({
      where: { organizationId: f.org },
    });
    await f.owner.registrationEvent.deleteMany({
      where: { organizationId: f.org },
    });
    await f.cleanup();
  }
});

test('previously frozen historical manifests are not revalidated or rewritten', async () => {
  const f = await juryAccessFixture({ processImages: false });
  try {
    const snapshot = () =>
      f.owner.juryRelease.findUnique({
        where: { id: f.frozen.id },
        include: { works: { include: { photos: true } } },
      });
    const before = await snapshot();
    const reg = await f.owner.registration.findUniqueOrThrow({
      where: { id: f.registration.id },
    });
    await f.owner.registration.update({
      where: { id: reg.id },
      data: {
        configurationSnapshot: {
          ...(reg.configurationSnapshot as object),
          submissionPolicy: { id: 'free-submission-v1' },
        },
      },
    });
    assert.deepEqual(
      await juryPreparationCandidates(f.admin, f.org, f.edition.id, 1),
      [],
    );
    const { prepareJuryImages } =
      await import('../../apps/web/src/server/jury/images');
    await prepareJuryImages(f.admin, f.org, f.edition.id, {
      editionVersion: 1,
    });
    assert.deepEqual(await snapshot(), before);
  } finally {
    await f.cleanup();
  }
});
