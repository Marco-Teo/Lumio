import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from '../../apps/web/node_modules/sharp/dist/index.mjs';
import { createDatabase } from '@lumio/database';
import {
  mediaRoot,
  writeImmutable,
  mediaKey,
  readMedia,
} from '@lumio/media/storage';
import { database } from '../../apps/web/src/server/database';
import { emptyEdition } from '../../apps/web/src/lib/competitions';
import {
  saveContest,
  saveEdition,
  transitionEdition,
} from '../../apps/web/src/server/competitions';
import {
  juryPreparationCandidates,
  freezeJurySelection,
} from '../../apps/web/src/server/jury/preparation';
import { prepareJuryImages } from '../../apps/web/src/server/jury/images';
import { juryOverview } from '../../apps/web/src/server/jury/administration';
import { processJuryImage, startJuryRuntime } from '../../apps/worker/src/jury';
import { juryTask } from '../../apps/worker/src/jury-contract';
import { renderJuryTask } from '../../apps/worker/src/jury-render';

test('private jury preparation is frozen, durable, fenced and never grants jury access', async (t) => {
  const owner = createDatabase(process.env.MIGRATION_DATABASE_URL!);
  const worker = createDatabase(process.env.WORKER_DATABASE_URL!);
  const org = randomUUID(),
    otherOrg = randomUUID(),
    userId = randomUUID(),
    participant = randomUUID();
  const actor = {
    id: userId,
    email: `${userId}@example.invalid`,
    emailVerified: true,
    twoFactorEnabled: true,
  };
  const at = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
  const configuration = {
    ...emptyEdition('Private jury', 'private-jury', '2026'),
    description: 'Synthetic',
    opensAt: at(-3),
    closesAt: at(-1),
    juryAt: at(1),
    awardsAt: at(2),
    regulations: 'Rules',
    privacy: 'Privacy',
    sections: [
      {
        code: 'S',
        name: 'Single',
        type: 'single' as const,
        minImages: 1,
        maxImages: 1,
        feeCents: 0,
        description: '',
        theme: '',
        specificRules: '',
      },
    ],
  };
  const source = await sharp({
    create: { width: 120, height: 90, channels: 3, background: '#7491ab' },
  })
    .withExif({
      IFD0: { Artist: 'Private author', Copyright: 'Private identity' },
    })
    .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/">private-author</x:xmpmeta>')
    .withIccProfile('srgb')
    .png()
    .toBuffer();
  let runtime: ReturnType<typeof startJuryRuntime> | undefined;
  try {
    for (const id of [userId, participant])
      await owner.user.create({
        data: {
          id,
          name: 'Private person',
          email: `${id}@example.invalid`,
          emailVerified: true,
          twoFactorEnabled: true,
        },
      });
    await owner.organization.create({
      data: {
        id: org,
        slug: `jury-images-${org}`,
        name: 'Synthetic',
        contactEmail: actor.email,
      },
    });
    await owner.organizationMembership.create({
      data: { organizationId: org, userId },
    });
    await owner.organization.create({
      data: {
        id: otherOrg,
        slug: `jury-images-${otherOrg}`,
        name: 'Other tenant',
        contactEmail: actor.email,
      },
    });
    await owner.organizationMembership.create({
      data: { organizationId: otherOrg, userId: participant },
    });
    const contest = await saveContest(actor, org, {
      name: 'Synthetic',
      slug: 'synthetic',
      description: '',
    });
    const edition = await saveEdition(actor, org, contest.id, {
      configuration,
    });
    await transitionEdition(actor, org, contest.id, edition.id, {
      version: 1,
      status: 'published',
    });
    const sectionCode = configuration.sections[0].code;
    const person = await owner.person.findUniqueOrThrow({
      where: { userId: participant },
    });
    const registration = await owner.registration.create({
      data: {
        organizationId: org,
        editionId: edition.id,
        editionVersion: 1,
        personId: person.id,
        organizationName: 'Synthetic',
        contestName: 'Synthetic',
        contactEmail: actor.email,
        profileSnapshot: { name: 'Private' },
        configurationSnapshot: configuration,
        status: 'entries_incomplete',
      },
    });
    const revisions: string[] = [];
    for (let index = 0; index < 5; index++) {
      const entry = await owner.entry.create({
        data: {
          organizationId: org,
          registrationId: registration.id,
          sectionCode,
          title: 'Private title',
        },
      });
      const photo = await owner.photo.create({
        data: {
          organizationId: org,
          registrationId: registration.id,
          entryId: entry.id,
          position: 1,
          currentRevision: 1,
        },
      });
      const id = randomUUID();
      revisions.push(id);
      await owner.photoRevision.create({
        data: {
          id,
          organizationId: org,
          registrationId: registration.id,
          photoId: photo.id,
          number: 1,
          rules: configuration.imageRules,
          storageKey: mediaKey(org, id, 'original'),
          bytes: source.length,
          sha256: createHash('sha256').update(source).digest('hex'),
        },
      });
      await owner.photoProcessing.create({
        data: {
          organizationId: org,
          registrationId: registration.id,
          revisionId: id,
          status: 'ready',
          previewKey: mediaKey(org, id, 'preview'),
          width: 120,
          height: 90,
          format: 'png',
        },
      });
      await writeImmutable(mediaKey(org, id, 'original'), source);
    }
    const beforeRevisions = await owner.photoRevision.findMany({
      where: { organizationId: org },
      orderBy: { id: 'asc' },
    });
    const beforeRegistration = await owner.registration.findUniqueOrThrow({
      where: { id: registration.id },
    });
    await t.test(
      'explicit administrator command is mandatory and requires frozen manifest and MFA',
      async () => {
        assert.equal(
          await owner.juryImage.count({ where: { organizationId: org } }),
          0,
        );
        await assert.rejects(
          prepareJuryImages(actor, org, edition.id, { editionVersion: 1 }),
          /Congela/,
        );
        await assert.rejects(
          prepareJuryImages(
            { ...actor, twoFactorEnabled: false },
            org,
            edition.id,
            { editionVersion: 1 },
          ),
        );
        await assert.rejects(
          prepareJuryImages({ ...actor, id: participant }, org, edition.id, {
            editionVersion: 1,
          }),
        );
        await assert.rejects(
          prepareJuryImages(actor, randomUUID(), edition.id, {
            editionVersion: 1,
          }),
        );
        await assert.rejects(
          prepareJuryImages(actor, org, edition.id, {
            editionVersion: 1,
            recipe: 'client-chosen',
          }),
        );
      },
    );
    await (
      await import('../fixtures/admit-ready')
    ).admitReady(actor, org, edition.id);
    const candidates = await juryPreparationCandidates(
      actor,
      org,
      edition.id,
      1,
    );
    const frozen = await freezeJurySelection(actor, org, edition.id, {
      editionVersion: 1,
      selection: candidates.map(({ entryId, entryVersion, photos }) => ({
        entryId,
        entryVersion,
        photos,
      })),
    });
    await t.test(
      'freeze does not enqueue; repeated and concurrent requests produce one task per frozen photo',
      async () => {
        assert.equal(
          await owner.juryImage.count({ where: { organizationId: org } }),
          0,
        );
        assert.equal(
          (await juryOverview(actor, org, edition.id)).preparation.complete,
          false,
        );
        await Promise.all([
          prepareJuryImages(actor, org, edition.id, { editionVersion: 1 }),
          prepareJuryImages(actor, org, edition.id, { editionVersion: 1 }),
        ]);
        assert.equal(
          await owner.juryImage.count({ where: { organizationId: org } }),
          5,
        );
      },
    );
    const tasks = await owner.juryImage.findMany({
      where: { organizationId: org },
      orderBy: { revisionId: 'asc' },
    });
    const [first, missing, altered, crash, last] = tasks;
    await t.test(
      'uses frozen revision rather than a later current revision; strips metadata and preserves originals',
      async () => {
        const revision = await owner.photoRevision.findUniqueOrThrow({
          where: { id: first.revisionId },
        });
        // A later pointer cannot redirect preparation away from the manifest.
        await owner.photo.update({
          where: { id: revision.photoId },
          data: { currentRevision: 2 },
        });
        await processJuryImage(worker, { id: first.id, generation: 1 });
        const done = await owner.juryImage.findUniqueOrThrow({
          where: { id: first.id },
        });
        assert.equal(done.status, 'ready');
        const image = await readFile(
          resolve(mediaRoot(), org, 'jury', first.id),
        );
        assert.equal(
          createHash('sha256').update(image).digest('hex'),
          done.sha256,
        );
        const metadata = await sharp(image).metadata();
        assert.equal(metadata.width, 120);
        assert.equal(metadata.height, 90);
        for (const key of ['exif', 'iptc', 'xmp', 'icc'] as const)
          assert.equal(metadata[key], undefined);
        assert.deepEqual(await readMedia(revision.storageKey), source);
        await Promise.all([
          processJuryImage(worker, { id: first.id, generation: 1 }),
          processJuryImage(worker, { id: first.id, generation: 1 }),
        ]);
        assert.deepEqual(
          await owner.juryImage.findUniqueOrThrow({ where: { id: first.id } }),
          done,
        );
        await assert.rejects(readMedia(`${org}/jury/${first.id}`));
      },
    );
    await t.test(
      'missing and altered originals cannot become ready; failures persist through bounded retries',
      async () => {
        await rm(resolve(mediaRoot(), org, 'original', missing.revisionId));
        await writeFile(
          resolve(mediaRoot(), org, 'original', altered.revisionId),
          Buffer.alloc(source.length, 0),
        );
        for (const task of [missing, altered]) {
          for (let attempt = 0; attempt < 5; attempt++) {
            await owner.juryImage.update({
              where: { id: task.id },
              data: { nextAttemptAt: new Date(0) },
            });
            await processJuryImage(worker, { id: task.id, generation: 1 });
          }
          const failed = await owner.juryImage.findUniqueOrThrow({
            where: { id: task.id },
          });
          assert.equal(failed.status, 'failed');
          assert.equal(failed.attempts, 5);
          assert.equal(
            failed.errorCode,
            task.id === missing.id ? 'SOURCE_UNAVAILABLE' : 'SOURCE_INTEGRITY',
          );
        }
        const overview = await juryOverview(actor, org, edition.id);
        assert.equal(overview.preparation.failed, 2);
        assert.equal(overview.preparation.complete, false);
      },
    );
    await t.test(
      'claims are globally serialized and expired claim tokens cannot publish completion',
      async () => {
        const claims = await Promise.all(
          [crash, last].map(
            (task) =>
              worker.$queryRaw<
                { context: unknown }[]
              >`SELECT public.jury_image_claim(${task.id},1) AS context`,
          ),
        );
        assert.equal(
          claims.filter((rows) => rows[0].context !== null).length,
          1,
        );
        const context = juryTask.parse(
          claims.flat().find((r) => r.context)?.context,
        );
        const output = await renderJuryTask(context); // Simulate death after file publication, before DB acknowledgement.
        assert.equal(
          (
            await owner.juryImage.findUniqueOrThrow({
              where: { id: context.id },
            })
          ).status,
          'processing',
        );
        await owner.juryImage.update({
          where: { id: context.id },
          data: { leaseUntil: new Date(0) },
        });
        await processJuryImage(worker, { id: context.id, generation: 1 });
        const [stale] = await worker.$queryRaw<
          { applied: boolean }[]
        >`SELECT public.jury_image_finish(${context.id},${context.token},${JSON.stringify(output)}::jsonb,NULL::text) AS applied`;
        assert.equal(stale.applied, false);
        assert.equal(
          (
            await owner.juryImage.findUniqueOrThrow({
              where: { id: context.id },
            })
          ).status,
          'ready',
        );
      },
    );
    await t.test(
      'explicit retry does not reactivate old jobs; Redis worker restart resumes durable pending tasks',
      async () => {
        for (const task of [missing, altered])
          await writeFile(
            resolve(mediaRoot(), org, 'original', task.revisionId),
            source,
          );
        await prepareJuryImages(actor, org, edition.id, {
          editionVersion: 1,
          retryFailed: true,
        });
        const reset = await owner.juryImage.findUniqueOrThrow({
          where: { id: missing.id },
        });
        assert.equal(reset.generation, 2);
        assert.equal(reset.status, 'pending');
        await processJuryImage(worker, { id: missing.id, generation: 1 });
        assert.equal(
          (
            await owner.juryImage.findUniqueOrThrow({
              where: { id: missing.id },
            })
          ).attempts,
          0,
        );
        const options = {
          databaseUrl: process.env.WORKER_DATABASE_URL!,
          redisUrl: process.env.REDIS_URL!,
          queue: `jury-test-${randomUUID()}`,
          pollMilliseconds: 100,
        };
        runtime = startJuryRuntime(options);
        await runtime.ready();
        await runtime.close();
        runtime = undefined;
        runtime = startJuryRuntime(options);
        for (let n = 0; n < 200; n++) {
          if (
            (await owner.juryImage.count({
              where: { organizationId: org, status: 'ready' },
            })) === 5
          )
            break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.equal(
          await owner.juryImage.count({
            where: { organizationId: org, status: 'ready' },
          }),
          5,
        );
        await runtime.close();
        runtime = undefined;
        const overview = await juryOverview(actor, org, edition.id);
        assert.deepEqual(overview.preparation, {
          frozen: true,
          required: 5,
          ready: 5,
          processing: 0,
          failed: 0,
          pending: 0,
          complete: true,
          released: false,
        });
      },
    );
    await t.test(
      'worker has no table or personal-data grants; arbitrary claims and finalizations fail closed',
      async () => {
        await assert.rejects(
          prepareJuryImages(actor, org, edition.id, { editionVersion: 2 }),
        );
        await assert.rejects(
          prepareJuryImages(
            { ...actor, id: participant },
            otherOrg,
            edition.id,
            { editionVersion: 1 },
          ),
        );
        await database().$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.user_id',${participant},true)`;
          await tx.$executeRaw`SELECT set_config('app.organization_id',${otherOrg},true)`;
          assert.deepEqual(await tx.juryImage.findMany(), []);
        });
        await assert.rejects(
          owner.juryImage.create({
            data: {
              organizationId: otherOrg,
              releaseId: frozen.id,
              revisionId: first.revisionId,
              recipe: 'jury-png-srgb-v1',
            },
          }),
        );
        await assert.rejects(worker.$queryRaw`SELECT * FROM jury_image`);
        await assert.rejects(
          worker.$queryRaw`SELECT * FROM jury_release_photo`,
        );
        await assert.rejects(worker.$queryRaw`SELECT * FROM registration`);
        assert.equal(
          (
            await worker.$queryRaw<
              { context: unknown }[]
            >`SELECT public.jury_image_claim(${randomUUID()},1) AS context`
          )[0].context,
          null,
        );
        assert.equal(
          (
            await worker.$queryRaw<
              { applied: boolean }[]
            >`SELECT public.jury_image_finish(${first.id},${randomUUID()},NULL::jsonb,'PREPARATION_FAILED') AS applied`
          )[0].applied,
          false,
        );
        const current = await owner.juryRelease.findUniqueOrThrow({
          where: { id: frozen.id },
        });
        assert.equal(current.state, 'frozen');
        assert.deepEqual(
          await owner.photoRevision.findMany({
            where: { organizationId: org },
            orderBy: { id: 'asc' },
          }),
          beforeRevisions,
        );
        assert.deepEqual(
          await owner.registration.findUniqueOrThrow({
            where: { id: registration.id },
          }),
          beforeRegistration,
        );
      },
    );
  } finally {
    await (
      await import('../fixtures/admit-ready')
    ).cleanupAdmissions(owner, org);
    await runtime?.close();
    for (const table of [
      'jury_image',
      'jury_release_photo',
      'jury_release_work',
      'jury_release',
      'photo_processing',
      'photo_revision',
      'photo',
      'entry',
      'outbox_event',
      'registration',
      'audit_event',
      'section',
      'edition_revision',
      'edition',
      'contest',
      'organization_membership',
    ]) {
      await owner.$executeRawUnsafe(
        `DELETE FROM ${table} WHERE "organizationId"=$1`,
        org,
      );
    }
    await owner.organization.delete({ where: { id: org } }).catch(() => {});
    await owner.organizationMembership.deleteMany({
      where: { organizationId: otherOrg },
    });
    await owner.organization.deleteMany({ where: { id: otherOrg } });
    await owner.person.deleteMany({
      where: { userId: { in: [userId, participant] } },
    });
    await owner.user.deleteMany({
      where: { id: { in: [userId, participant] } },
    });
    await rm(resolve(mediaRoot(), org), { recursive: true, force: true });
    await Promise.all([
      owner.$disconnect(),
      worker.$disconnect(),
      database().$disconnect(),
    ]);
  }
});
