import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDatabase } from '@lumio/database';
import { sendEmail } from '@lumio/jobs/mail';
import { startRuntime } from '../../apps/worker/src/runtime';
import { z } from 'zod';
import { readMedia, writeImmutable, mediaKey } from '@lumio/media/storage';
import { juryAccessFixture, requestHeaders } from '../fixtures/jury-access';
import {
  reviewedWorks,
  decideWork,
  participantNotices,
  notificationSettings,
  participantWorkStates,
  editionRegistrations,
} from '../../apps/web/src/server/admissions';
import {
  juryPreparationCandidates,
  freezeJurySelection,
} from '../../apps/web/src/server/jury/preparation';
import { deliverAdmissionDigest } from '../../apps/worker/src/admissions';
import { POST } from '../../apps/web/src/app/api/v1/organizations/[organizationId]/admissions/[editionId]/route';

test('admission is revision-bound, isolated, audited and atomically required for new freezes', async (t) => {
  const fixture = await juryAccessFixture({
    processImages: false,
    beforeFreeze: async ({
      owner,
      org,
      editionId,
      registrationId,
      participantId,
      admin,
    }) => {
      const participant = { id: participantId, emailVerified: true };
      let data = await reviewedWorks(admin, org, editionId, 0, 'all');
      await t.test(
        'new tables force RLS and internal capabilities are not public',
        async () => {
          const [{ secure }] = await owner.$queryRaw<
            { secure: boolean }[]
          >`SELECT bool_and(relrowsecurity AND relforcerowsecurity) AS secure FROM pg_class WHERE relname IN ('work_decision','work_review_generation','admission_notification','admission_email_batch','admission_email_preference')`;
          assert.equal(secure, true);
          const [{ allowed }] = await owner.$queryRaw<
            { allowed: boolean }[]
          >`SELECT has_function_privilege('public','admission_content(text)','EXECUTE') OR has_function_privilege('public','admission_decide(text,text,text,text,integer,text,text)','EXECUTE') AS allowed`;
          assert.equal(allowed, false);
        },
      );
      // The fixture requires S even when the race freezes only the second work.
      const bySection = (code: 'S' | 'T') => {
        const work = data.items.find((item) => item.sectionCode === code);
        assert.ok(work);
        return work;
      };
      let first = bySection('T');
      const second = bySection('S');
      const input = (
        work: typeof first,
        state = 'admitted',
        reason?: string,
      ) => ({
        entryId: work.id,
        token: work.token,
        decisionVersion: work.decisionVersion,
        state,
        ...(reason ? { reason } : {}),
      });
      await t.test(
        'technical completeness is not administrative admission',
        async () => {
          assert.equal(data.counts.pending, 2);
          assert.equal(
            (await juryPreparationCandidates(admin, org, editionId, 1)).length,
            0,
          );
          await assert.rejects(
            decideWork(admin, org, editionId, input(first, 'rejected', '  ')),
          );
          await owner.photo.updateMany({
            where: { entryId: first.id },
            data: { active: false },
          });
          const incomplete = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === first.id)!;
          await assert.rejects(
            decideWork(admin, org, editionId, input(incomplete)),
            /fotografie/,
          );
          await owner.photo.updateMany({
            where: { entryId: first.id },
            data: { active: true },
          });
          first = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === first.id)!;
          await assert.rejects(
            owner.$transaction(async (tx) => {
              await tx.$executeRaw`SELECT set_config('app.user_id',${admin.id},true)`;
              await tx.$executeRaw`SELECT set_config('app.organization_id',${org},true)`;
              await tx.$queryRaw`SELECT admission_decide(${org},${editionId},${first.id},${first.token},${first.decisionVersion},'rejected',${'\n\t'})`;
            }),
            /ADMISSION_REASON/,
          );
          await owner.entry.update({
            where: { id: first.id },
            data: { active: false },
          });
          await assert.rejects(
            decideWork(admin, org, editionId, input(first)),
            /cambiata/,
          );
          await owner.entry.update({
            where: { id: first.id },
            data: { active: true },
          });
          first = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === first.id)!;
        },
      );
      await t.test(
        'HTTP rejects additional properties, wrong Origin and missing sessions',
        async () => {
          const context = {
            params: Promise.resolve({ organizationId: org, editionId }),
          };
          const send = (headers: Headers, body: unknown) =>
            POST(
              new Request(
                `http://127.0.0.1:3100/api/v1/organizations/${org}/admissions/${editionId}`,
                { method: 'POST', headers, body: JSON.stringify(body) },
              ),
              context,
            );
          assert.equal(
            (
              await send(requestHeaders(admin.cookie), {
                ...input(first),
                actorId: admin.id,
              })
            ).status,
            400,
          );
          assert.equal(
            (
              await send(
                new Headers({ Origin: 'http://foreign.invalid' }),
                input(first),
              )
            ).status,
            403,
          );
          assert.equal(
            (await send(requestHeaders(''), input(first))).status,
            401,
          );
        },
      );
      await t.test(
        'authorization, MFA and tenant boundaries remain mandatory',
        async () => {
          await assert.rejects(
            decideWork(
              { ...admin, twoFactorEnabled: false },
              org,
              editionId,
              input(first),
            ),
            /fattori/,
          );
          await assert.rejects(
            reviewedWorks(
              { ...admin, id: participantId },
              org,
              editionId,
              0,
              'all',
            ),
          );
          await assert.rejects(
            reviewedWorks(admin, randomUUID(), editionId, 0, 'all'),
          );
        },
      );
      await t.test(
        'competing decisions allow one winner and retries do not duplicate notifications',
        async () => {
          const result = await Promise.allSettled([
            decideWork(admin, org, editionId, input(first)),
            decideWork(admin, org, editionId, input(first)),
          ]);
          assert.equal(
            result.filter((r) => r.status === 'fulfilled').length,
            1,
          );
          assert.equal((await participantNotices(participant)).length, 1);
          await assert.rejects(
            decideWork(admin, org, editionId, input(first)),
            /cambiata/,
          );
          assert.equal((await participantNotices(participant)).length, 1);
        },
      );
      await t.test(
        'titles and active photo content invalidate prior admission',
        async () => {
          await owner.photo.updateMany({
            where: { entryId: first.id },
            data: { title: 'New reviewed title' },
          });
          data = await reviewedWorks(admin, org, editionId, 0, 'all');
          const changed = data.items.find((w) => w.id === first.id)!;
          assert.equal(changed.state, 'pending');
          assert.equal(changed.needsReview, true);
          assert.equal(
            (await participantNotices(participant))[0].superseded,
            true,
          );
          await assert.rejects(
            decideWork(admin, org, editionId, {
              ...input(first),
              decisionVersion: 1,
            }),
            /cambiata/,
          );
          await decideWork(
            admin,
            org,
            editionId,
            input(changed, 'rejected', 'Fuori tema'),
          );
          await decideWork(admin, org, editionId, input(second));
        },
      );
      await t.test(
        'owner-only notifications, read state and preferences',
        async () => {
          const notices = await participantNotices(participant, registrationId);
          assert.equal(notices.length, 3);
          assert.equal(notices.filter((n) => !n.superseded).length, 2);
          assert.equal(
            notices.find((n) => n.state === 'rejected')?.reason,
            'Fuori tema',
          );
          assert.equal((await participantNotices(admin)).length, 0);
          assert.equal(
            (await participantWorkStates(admin, registrationId)).length,
            0,
          );
          assert.equal(
            (await participantWorkStates(participant, registrationId)).length,
            2,
          );
          await notificationSettings(admin, { readId: notices[0].id });
          assert.equal(
            (await participantNotices(participant)).find(
              (n) => n.id === notices[0].id,
            )?.readAt,
            null,
          );
          await notificationSettings(participant, { readId: notices[0].id });
          assert.ok(
            (await participantNotices(participant)).find(
              (n) => n.id === notices[0].id,
            )?.readAt,
          );
          await notificationSettings(participant, { enabled: false });
          assert.equal(
            (await notificationSettings(participant)).enabled,
            false,
          );
          await notificationSettings(participant, { enabled: true });
        },
      );
      await t.test(
        'one five-minute batch aggregates latest valid outcomes, worker cannot read audit or arbitrary decisions',
        async () => {
          const batches = await owner.$queryRaw<
            { id: string; dueAt: Date }[]
          >`SELECT id,"dueAt" FROM admission_email_batch WHERE "registrationId"=${registrationId}`;
          const [{ windows }] = await owner.$queryRaw<
            { windows: number }[]
          >`SELECT count(DISTINCT admission_batch_deadline("createdAt"))::integer AS windows FROM work_decision WHERE "registrationId"=${registrationId}`;
          assert.equal(batches.length, windows);
          assert.ok(batches.length > 0);
          // Move just this synthetic batch and decisions into a past fixed bucket.
          const due = new Date(Date.now() - 1000);
          await owner.$executeRaw`UPDATE admission_email_batch SET "dueAt"=${due} WHERE id=${batches[0].id}`;
          await owner.$executeRaw`UPDATE work_decision SET "createdAt"=${new Date(due.getTime() - 1000)} WHERE "registrationId"=${registrationId}`;
          const event = await owner.outboxEvent.findFirstOrThrow({
            where: { admissionBatchId: batches[0].id },
          });
          const foreign = await owner.organization.create({
            data: {
              slug: `fk-${randomUUID()}`,
              name: 'Synthetic FK',
              contactEmail: 'fk@example.invalid',
            },
          });
          const batchTemplate =
            await owner.admissionEmailBatch.findUniqueOrThrow({
              where: { id: batches[0].id },
            });
          const fkBatch = await owner.admissionEmailBatch.create({
            data: {
              ...batchTemplate,
              id: randomUUID(),
              dueAt: new Date(batchTemplate.dueAt.getTime() + 123456789),
            },
          });
          try {
            await assert.rejects(
              owner.outboxEvent.create({
                data: {
                  organizationId: foreign.id,
                  type: 'admission.digest',
                  admissionBatchId: fkBatch.id,
                  payload: {},
                },
              }),
              /outbox_admission_tenant_fk/,
            );
          } finally {
            await owner.admissionEmailBatch.delete({
              where: { id: fkBatch.id },
            });
            await owner.organization.delete({ where: { id: foreign.id } });
          }
          const worker = createDatabase(process.env.WORKER_DATABASE_URL!);
          const delivered: { to: string; text: string }[] = [];
          try {
            let unlock = () => {};
            let locked = () => {};
            const held = new Promise<void>((resolve) => {
              locked = resolve;
            });
            const release = new Promise<void>((resolve) => {
              unlock = resolve;
            });
            const writer = owner.$transaction(async (tx) => {
              await tx.$queryRaw`SELECT id FROM registration WHERE id=${registrationId} FOR UPDATE`;
              locked();
              await release;
            });
            await held;
            let backend = 0;
            const reader = worker.$transaction(async (tx) => {
              backend = (
                await tx.$queryRaw<
                  { pid: number }[]
                >`SELECT pg_backend_pid() AS pid`
              )[0].pid;
              await tx.$queryRaw`SELECT admission_delivery_lock(${event.id})::text`;
            });
            try {
              let waiting = false;
              for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
                waiting = (
                  await owner.$queryRaw<
                    { waiting: boolean }[]
                  >`SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=${backend} AND NOT granted) AS waiting`
                )[0].waiting;
                if (!waiting)
                  await new Promise((resolve) => setTimeout(resolve, 10));
              }
              assert.equal(
                waiting,
                true,
                'delivery must wait for an in-flight decision before reading the batch',
              );
            } finally {
              unlock();
              await writer;
              await reader;
            }
            await assert.rejects(worker.$queryRaw`SELECT * FROM work_decision`);
            await worker.$transaction(async (tx) => {
              assert.equal(
                (
                  await tx.$queryRaw<
                    { d: unknown }[]
                  >`SELECT admission_digest(${batches[0].id}) AS d`
                )[0].d,
                null,
              );
            });
            await notificationSettings(participant, { enabled: false });
            await worker.$transaction((tx) =>
              deliverAdmissionDigest(
                tx,
                event,
                process.env.APP_URL!,
                async (mail) => {
                  delivered.push(mail);
                },
              ),
            );
            assert.equal(
              delivered.length,
              0,
              'opt-out affects only email delivery',
            );
            assert.equal((await participantNotices(participant)).length, 3);
            await notificationSettings(participant, { enabled: true });
            await worker.$transaction((tx) =>
              deliverAdmissionDigest(
                tx,
                event,
                process.env.APP_URL!,
                async (mail) => {
                  delivered.push(mail);
                },
              ),
            );
            assert.equal(delivered.length, 1);
            assert.equal(delivered[0].to, `${participantId}@example.invalid`);
            assert.match(delivered[0].text, /Fuori tema/);
            assert.match(delivered[0].text, /ammessa/);
            assert.doesNotMatch(
              delivered[0].text,
              /storageKey|sha256|photo_revision/,
            );
            await worker.outboxEvent.update({
              where: { id: event.id },
              data: { status: 'completed' },
            });
            await worker.$transaction((tx) =>
              deliverAdmissionDigest(
                tx,
                event,
                process.env.APP_URL!,
                async (mail) => {
                  delivered.push(mail);
                },
              ),
            );
            assert.equal(
              delivered.length,
              1,
              'completed events never send again',
            );
            await worker.outboxEvent.update({
              where: { id: event.id },
              data: { status: 'pending' },
            });
            await assert.rejects(
              worker.$transaction((tx) =>
                deliverAdmissionDigest(
                  tx,
                  event,
                  process.env.APP_URL!,
                  async () => {
                    throw new Error('SMTP unavailable');
                  },
                ),
              ),
              /SMTP unavailable/,
            );
            assert.equal(
              (
                await worker.outboxEvent.findUniqueOrThrow({
                  where: { id: event.id },
                })
              ).status,
              'pending',
            );
            await owner.outboxEvent.update({
              where: { id: event.id },
              data: { availableAt: new Date(0) },
            });
            let realDeliveries = 0;
            const service = startRuntime({
              databaseUrl: process.env.WORKER_DATABASE_URL!,
              redisUrl: process.env.REDIS_URL!,
              encryptionKey: process.env.JOB_PAYLOAD_KEY!,
              appUrl: process.env.APP_URL!,
              queue: `admission-${randomUUID()}`,
              pollMilliseconds: 20,
              sendEmail: async (mail) => {
                await sendEmail(mail, {
                  transport: 'smtp',
                  host: '127.0.0.1',
                  port: 1026,
                  from: process.env.EMAIL_FROM!,
                  region: 'eu-central-1',
                });
                if (mail.to === `${participantId}@example.invalid`)
                  realDeliveries++;
              },
            });
            try {
              const deadline = Date.now() + 10000;
              while (
                (
                  await owner.outboxEvent.findUniqueOrThrow({
                    where: { id: event.id },
                  })
                ).status !== 'completed'
              ) {
                if (Date.now() > deadline)
                  throw new Error('Digest delivery not confirmed');
                await new Promise((resolve) => setTimeout(resolve, 30));
              }
              const duplicate = await service.queue.add(
                'admission.digest',
                { outboxId: event.id },
                { jobId: `duplicate-${event.id}`, removeOnComplete: false },
              );
              while ((await duplicate.getState()) !== 'completed') {
                if (Date.now() > deadline)
                  throw new Error('Digest replay not completed');
                await new Promise((resolve) => setTimeout(resolve, 30));
              }
              assert.equal(realDeliveries, 1);
              const search = new URL(
                '/api/v1/search',
                process.env.MAILPIT_URL!,
              );
              search.searchParams.set(
                'query',
                `to:${participantId}@example.invalid`,
              );
              const response = await fetch(search);
              assert.equal(response.status, 200);
              const inbox = z
                .object({ messages: z.array(z.object({ ID: z.string() })) })
                .parse(await response.json());
              assert.equal(
                inbox.messages.length,
                1,
                'one real email reaches only isolated Mailpit',
              );
            } finally {
              await service.close();
            }
          } finally {
            await worker.$disconnect();
          }
        },
      );
      await t.test(
        'pagination does not hide work beyond the first page',
        async () => {
          const generated = await owner.entry.createManyAndReturn({
            data: Array.from({ length: 23 }, (_, i) => ({
              organizationId: org,
              registrationId,
              sectionCode: 'S',
              title: `Synthetic ${i}`,
            })),
          });
          const a = await reviewedWorks(admin, org, editionId, 0, 'all'),
            b = await reviewedWorks(admin, org, editionId, 1, 'all');
          assert.equal(a.total, 25);
          assert.equal(a.items.length, 20);
          assert.equal(b.items.length, 5);
          assert.equal(
            new Set([...a.items, ...b.items].map((w) => w.id)).size,
            25,
          );
          assert.equal(
            (await editionRegistrations(admin, org, editionId, 0)).total,
            1,
          );
          assert.equal(
            (await editionRegistrations(admin, org, editionId, 1)).items.length,
            0,
          );
          assert.equal(
            (await reviewedWorks(admin, org, editionId, 0, 'all', randomUUID()))
              .total,
            0,
          );
          await owner.entry.deleteMany({
            where: { id: { in: generated.map((w) => w.id) } },
          });
          const users = Array.from({ length: 21 }, () => randomUUID()),
            registrations: string[] = [];
          try {
            const template = await owner.registration.findUniqueOrThrow({
              where: { id: registrationId },
            });
            for (const userId of users) {
              await owner.user.create({
                data: {
                  id: userId,
                  name: 'Synthetic pagination',
                  email: `${userId}@example.invalid`,
                  emailVerified: true,
                },
              });
              const person = await owner.person.findUniqueOrThrow({
                where: { userId },
              });
              const { id: unused, ...base } = template;
              void unused;
              registrations.push(
                (
                  await owner.registration.create({
                    data: {
                      ...base,
                      personId: person.id,
                      profileSnapshot: base.profileSnapshot!,
                      configurationSnapshot: base.configurationSnapshot!,
                    },
                  })
                ).id,
              );
            }
            const first = await editionRegistrations(admin, org, editionId, 0),
              next = await editionRegistrations(admin, org, editionId, 1);
            assert.equal(first.total, 22);
            assert.equal(first.items.length, 20);
            assert.equal(next.items.length, 2);
            assert.equal(
              new Set([...first.items, ...next.items].map((r) => r.id)).size,
              22,
            );
          } finally {
            await owner.registration.deleteMany({
              where: { id: { in: registrations } },
            });
            await owner.person.deleteMany({ where: { userId: { in: users } } });
            await owner.user.deleteMany({ where: { id: { in: users } } });
          }
        },
      );
      await t.test(
        'restoring a previous title never restores its old admission',
        async () => {
          const current = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === second.id)!;
          const photo = await owner.photo.findFirstOrThrow({
            where: { entryId: second.id },
          });
          await owner.photo.update({
            where: { id: photo.id },
            data: { title: 'Temporary' },
          });
          await owner.photo.update({
            where: { id: photo.id },
            data: { title: photo.title },
          });
          const restored = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === second.id)!;
          assert.equal(restored.state, 'pending');
          assert.notEqual(restored.token, current.token);
          await assert.rejects(
            decideWork(admin, org, editionId, input(current)),
            /cambiata/,
          );
        },
      );
      await t.test(
        'a replacement revision requires a new review even when the bytes are identical',
        async () => {
          const photo = await owner.photo.findFirstOrThrow({
            where: { entryId: second.id },
          });
          const old = await owner.photoRevision.findFirstOrThrow({
            where: { photoId: photo.id, number: 1 },
          });
          const revision = randomUUID();
          await owner.photo.update({
            where: { id: photo.id },
            data: { currentRevision: 2 },
          });
          await owner.photoRevision.create({
            data: {
              id: revision,
              organizationId: org,
              registrationId,
              photoId: photo.id,
              number: 2,
              storageKey: mediaKey(org, revision, 'original'),
              sha256: old.sha256,
              bytes: old.bytes,
              rules: old.rules!,
            },
          });
          await writeImmutable(
            mediaKey(org, revision, 'original'),
            await readMedia(old.storageKey),
          );
          await writeImmutable(
            mediaKey(org, revision, 'preview'),
            await readMedia(mediaKey(org, old.id, 'preview')),
          );
          await owner.photoProcessing.create({
            data: {
              revisionId: revision,
              organizationId: org,
              registrationId,
              status: 'ready',
              previewKey: mediaKey(org, revision, 'preview'),
              width: 32,
              height: 24,
              format: 'png',
            },
          });
          const changed = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === second.id)!;
          assert.equal(changed.state, 'pending');
          assert.equal(changed.technicalReady, true);
        },
      );
      await t.test(
        'review racing freeze is serialized and nonselected works remain reviewable',
        async () => {
          const before = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === second.id)!;
          await Promise.allSettled([
            owner.photo.updateMany({
              where: { entryId: second.id },
              data: { title: 'Concurrent edit' },
            }),
            decideWork(admin, org, editionId, input(before)),
          ]);
          assert.equal(
            (await reviewedWorks(admin, org, editionId, 0, 'all')).items.find(
              (w) => w.id === second.id,
            )!.state,
            'pending',
            'a concurrent content edit must never leave the stale admission valid',
          );
          let work = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === second.id)!;
          await decideWork(admin, org, editionId, input(work));
          work = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === second.id)!;
          const candidate = (
            await juryPreparationCandidates(admin, org, editionId, 1)
          ).find((w) => w.entryId === work.id)!;
          const snapshot = (
            await owner.registration.findUniqueOrThrow({
              where: { id: registrationId },
            })
          ).configurationSnapshot;
          const results = await Promise.allSettled([
            decideWork(
              admin,
              org,
              editionId,
              input(work, 'rejected', 'Changed before freeze'),
            ),
            freezeJurySelection(admin, org, editionId, {
              editionVersion: 1,
              selection: [
                {
                  entryId: candidate.entryId,
                  entryVersion: candidate.entryVersion,
                  photos: candidate.photos,
                },
              ],
            }),
          ]);
          assert.equal(
            results.filter((r) => r.status === 'fulfilled').length,
            1,
          );
          assert.deepEqual(
            (
              await owner.registration.findUniqueOrThrow({
                where: { id: registrationId },
              })
            ).configurationSnapshot,
            snapshot,
          );
          if (results[1].status === 'fulfilled') {
            const unselected = (
              await reviewedWorks(admin, org, editionId, 0, 'all')
            ).items.find((w) => w.id === first.id)!;
            assert.equal(unselected.frozen, false);
            await decideWork(admin, org, editionId, input(unselected));
          }
        },
      );
      // The default fixture reuses a raced manifest or freezes the current choices.
    },
  });
  try {
    await t.test(
      'frozen decisions cannot change and old manifest sources stay intact',
      async () => {
        const data = await reviewedWorks(
          fixture.admin,
          fixture.org,
          fixture.edition.id,
          0,
          'all',
        );
        const work = data.items.find((w) => w.sectionCode === 'S')!;
        assert.ok(work.frozen);
        await assert.rejects(
          decideWork(fixture.admin, fixture.org, fixture.edition.id, {
            entryId: work.id,
            token: work.token,
            decisionVersion: work.decisionVersion,
            state: 'rejected',
            reason: 'Too late',
          }),
          /congelata/,
        );
        await assert.rejects(
          freezeJurySelection(fixture.admin, fixture.org, fixture.edition.id, {
            editionVersion: 1,
            selection: [],
          }),
        );
      },
    );
  } finally {
    await fixture.cleanup();
  }
});
