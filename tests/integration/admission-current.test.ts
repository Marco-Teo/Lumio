import '../../scripts/testing/preflight';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { juryAccessFixture, requestHeaders } from '../fixtures/jury-access';
import { database } from '../../apps/web/src/server/database';
import {
  notificationFeed,
  notificationSummary,
  notificationSettings,
  participantNotices,
  reviewedWorks,
  decideWork,
} from '../../apps/web/src/server/admissions';
import { listEntries } from '../../apps/web/src/server/entries';
import {
  GET,
  HEAD,
} from '../../apps/web/src/app/api/account/notifications/[noticeId]/thumbnail/route';
import { GET as feedGet } from '../../apps/web/src/app/api/account/notifications/route';
import { mediaKey, readMedia, writeImmutable } from '@lumio/media/storage';
after(async () => {
  await database().$disconnect();
});

test('current notification projection preserves history, ordering, owner privacy, invalidation and exact counts', async (t) => {
  const fixture = await juryAccessFixture({
    processImages: false,
    participantSession: true,
    beforeFreeze: async ({
      owner,
      org,
      editionId,
      registrationId,
      participantId,
      participantCookie,
      admin,
    }) => {
      const participantUser = await owner.user.findUniqueOrThrow({
        where: { id: participantId },
      });
      const actor = {
        id: participantId,
        emailVerified: true,
        email: participantUser.email,
      };
      const works = (await reviewedWorks(admin, org, editionId, 0, 'all'))
        .items;
      const first = works[0],
        second = works[1];
      const feed = () => notificationFeed(actor, registrationId, 0);
      const decide = async (id: string, state: 'admitted' | 'rejected') => {
        let work: (typeof works)[number] | undefined;
        for (let page = 0; ; page++) {
          const list = await reviewedWorks(admin, org, editionId, page, 'all');
          work = list.items.find((w) => w.id === id);
          if (work) break;
          assert.ok((page + 1) * 20 < list.total);
        }
        return decideWork(admin, org, editionId, {
          entryId: id,
          token: work.token,
          decisionVersion: work.decisionVersion,
          state,
          reason: state === 'rejected' ? 'Synthetic reason' : undefined,
        });
      };
      const thumbnail = (
        id: string,
        method = 'GET',
        cookie = participantCookie!,
      ) =>
        new Request(
          `http://127.0.0.1:3100/api/account/notifications/${id}/thumbnail?original=1`,
          { method, headers: requestHeaders(cookie) },
        );
      await t.test(
        'new decisions replace a visible notification and become unread without deleting history',
        async () => {
          const initial = await decide(first.id, 'rejected');
          await notificationSettings(actor, { readId: initial.id });
          assert.equal((await feed()).unread, 0);
          await decide(first.id, 'admitted');
          const last = await decide(first.id, 'rejected');
          const current = await feed();
          assert.equal(current.total, 1);
          assert.equal(current.unread, 1);
          assert.deepEqual(
            current.items.map((n) => n.id),
            [last.id],
          );
          assert.equal(
            (await participantNotices(actor, registrationId)).length,
            3,
          );
          assert.equal(
            await owner.workDecision.count({ where: { entryId: first.id } }),
            3,
          );
          assert.equal(
            await owner.auditEvent.count({
              where: { organizationId: org, action: 'entry.admission' },
            }),
            3,
          );
          await notificationSettings(actor, { readId: initial.id });
          assert.equal(
            (await feed()).unread,
            1,
            'reading an obsolete event must not read its successor',
          );
          await decide(second.id, 'admitted');
          assert.equal((await feed()).items[0].entryId, second.id);
          await decide(first.id, 'admitted');
          assert.equal((await feed()).items[0].entryId, first.id);
        },
      );
      await t.test(
        'ties have a deterministic order and SQL rejects invalid page numbers',
        async () => {
          const notices = (await feed()).items;
          await owner.workDecision.updateMany({
            where: { id: { in: notices.map((n) => n.id) } },
            data: { createdAt: new Date('2026-01-01T00:00:00Z') },
          });
          const tied = await feed();
          assert.deepEqual(
            tied.items.map((n) => n.id),
            notices
              .map((n) => n.id)
              .sort()
              .reverse(),
          );
          assert.deepEqual(
            (await feed()).items.map((n) => n.id),
            tied.items.map((n) => n.id),
          );
          await assert.rejects(notificationFeed(actor, null, -1));
          await assert.rejects(
            owner.$transaction(async (tx) => {
              await tx.$executeRaw`SELECT set_config('app.user_id',${participantId},true)`;
              await tx.$queryRaw`SELECT admission_current_notifications(NULL,-1)`;
            }),
            /ADMISSION_INVALID/,
          );
        },
      );
      await t.test(
        'GET and HEAD serve only the owner private preview, never an original or a foreign asset',
        async () => {
          const notice = (await feed()).items.find(
            (n) => n.entryId === first.id,
          )!;
          const context = { params: Promise.resolve({ noticeId: notice.id }) };
          const response = await GET(thumbnail(notice.id), context);
          assert.equal(response.status, 200);
          assert.equal(response.headers.get('content-type'), 'image/webp');
          assert.match(response.headers.get('cache-control')!, /no-store/);
          const bytes = Buffer.from(await response.arrayBuffer());
          const photo = await owner.photo.findFirstOrThrow({
            where: { entryId: first.id },
            include: { revisions: true },
          });
          const processing = await owner.photoProcessing.findUniqueOrThrow({
            where: { revisionId: photo.revisions[0].id },
          });
          assert.deepEqual(bytes, await readMedia(processing.previewKey!));
          assert.notDeepEqual(
            bytes,
            await readMedia(photo.revisions[0].storageKey),
          );
          assert.equal(
            (await HEAD(thumbnail(notice.id, 'HEAD'), context)).status,
            200,
          );
          assert.equal(
            (
              await (
                await HEAD(thumbnail(notice.id, 'HEAD'), context)
              ).arrayBuffer()
            ).byteLength,
            0,
          );
          assert.equal(
            (await GET(thumbnail(notice.id, 'GET', admin.cookie), context))
              .status,
            404,
          );
          assert.equal(
            (await HEAD(thumbnail(notice.id, 'HEAD', admin.cookie), context))
              .status,
            404,
          );
          assert.equal(
            (await GET(new Request(thumbnail(notice.id).url), context)).status,
            401,
          );
          assert.equal(
            (await notificationFeed(admin, registrationId, 0)).total,
            0,
          );
          assert.equal((await notificationSummary(admin)).unread, 0);
          assert.equal(
            (await notificationFeed(actor, randomUUID(), 0)).items.length,
            0,
          );
          const text = JSON.stringify(await feed());
          assert.ok(
            !text.includes('storageKey') &&
              !text.includes('previewKey') &&
              !text.includes('@example.invalid'),
          );
          await owner.photoProcessing.update({
            where: { revisionId: processing.revisionId },
            data: { previewKey: photo.revisions[0].storageKey },
          });
          try {
            assert.equal(
              (await GET(thumbnail(notice.id), context)).status,
              404,
            );
          } finally {
            await owner.photoProcessing.update({
              where: { revisionId: processing.revisionId },
              data: { previewKey: processing.previewKey },
            });
          }
        },
      );
      await t.test(
        'invalidation is not a new decision and replaced or deleted photographs use a placeholder',
        async () => {
          let current = (await feed()).items.find(
            (n) => n.entryId === first.id,
          )!;
          const beforeCount = await owner.workDecision.count({
            where: { entryId: first.id },
          });
          const photo = await owner.photo.findFirstOrThrow({
            where: { entryId: first.id },
            include: { revisions: { orderBy: { number: 'desc' } } },
          });
          await notificationSettings(actor, { readId: current.id });
          await owner.photo.update({
            where: { id: photo.id },
            data: { title: 'Changed synthetic title' },
          });
          const changed = (await feed()).items.find(
            (n) => n.entryId === first.id,
          )!;
          assert.equal(changed.id, current.id);
          assert.equal(changed.createdAt, current.createdAt);
          assert.equal(changed.currentState, 'pending');
          assert.equal(changed.needsReview, true);
          assert.equal(changed.state, 'admitted');
          assert.ok(changed.readAt);
          const entry = (await listEntries(actor, registrationId)).find(
            (e) => e.id === first.id,
          )!;
          assert.equal(entry.admission?.needsReview, true);
          assert.equal(entry.admission?.state, 'pending');
          assert.equal(
            await owner.workDecision.count({ where: { entryId: first.id } }),
            beforeCount,
          );
          const revision = photo.revisions[0],
            newId = randomUUID();
          await writeImmutable(
            mediaKey(org, newId, 'original'),
            await readMedia(revision.storageKey),
          );
          const pp = await owner.photoProcessing.findUniqueOrThrow({
            where: { revisionId: revision.id },
          });
          await writeImmutable(
            mediaKey(org, newId, 'preview'),
            await readMedia(pp.previewKey!),
          );
          await owner.photoRevision.create({
            data: {
              id: newId,
              organizationId: org,
              registrationId,
              photoId: photo.id,
              number: 2,
              storageKey: mediaKey(org, newId, 'original'),
              sha256: revision.sha256,
              bytes: revision.bytes,
              rules: revision.rules!,
            },
          });
          await owner.photoProcessing.create({
            data: {
              revisionId: newId,
              organizationId: org,
              registrationId,
              status: 'ready',
              previewKey: mediaKey(org, newId, 'preview'),
              width: 32,
              height: 24,
              format: 'png',
            },
          });
          await owner.photo.update({
            where: { id: photo.id },
            data: { currentRevision: 2 },
          });
          assert.equal(
            (await feed()).items.find((n) => n.entryId === first.id)!
              .thumbnailAvailable,
            false,
          );
          assert.equal(
            (
              await GET(thumbnail(current.id), {
                params: Promise.resolve({ noticeId: current.id }),
              })
            ).status,
            404,
          );
          await decide(first.id, 'rejected');
          current = (await feed()).items.find((n) => n.entryId === first.id)!;
          assert.equal(current.currentState, 'rejected');
          assert.equal(current.needsReview, false);
          assert.equal(current.thumbnailAvailable, true);
          assert.equal(current.readAt, null);
          await owner.photo.update({
            where: { id: photo.id },
            data: { active: false },
          });
          assert.equal(
            (await feed()).items.find((n) => n.entryId === first.id)!
              .thumbnailAvailable,
            false,
          );
          await owner.photo.update({
            where: { id: photo.id },
            data: { active: true },
          });
        },
      );
      await t.test(
        'deduplication precedes pagination; totals, bell and unread count use the same current events',
        async () => {
          const added = await owner.entry.createManyAndReturn({
            data: Array.from({ length: 21 }, (_, i) => ({
              organizationId: org,
              registrationId,
              sectionCode: 'S',
              title: `Synthetic page ${i}`,
            })),
          });
          for (const work of added) await decide(work.id, 'rejected');
          const a = await notificationFeed(actor, null, 0),
            b = await notificationFeed(actor, null, 1);
          assert.equal(a.total, 23);
          assert.equal(a.items.length, 20);
          assert.equal(b.items.length, 3);
          assert.equal(
            new Set([...a.items, ...b.items].map((n) => n.entryId)).size,
            23,
          );
          assert.equal(
            a.unread,
            [...a.items, ...b.items].filter((n) => !n.readAt).length,
          );
          assert.equal((await notificationSummary(actor)).unread, a.unread);
          const response = await feedGet(
            new Request(
              'http://127.0.0.1:3100/api/account/notifications?summary=1',
              { headers: requestHeaders(participantCookie!) },
            ),
          );
          assert.equal(response.status, 200);
          assert.deepEqual(await response.json(), { unread: a.unread });
          const combined = [...a.items, ...b.items];
          assert.deepEqual(
            combined.map((n) => n.id),
            [...combined]
              .sort(
                (x, y) =>
                  new Date(y.createdAt).getTime() -
                    new Date(x.createdAt).getTime() || y.id.localeCompare(x.id),
              )
              .map((n) => n.id),
          );
          const unreadOnSecondPage = b.items.find((n) => !n.readAt);
          assert.ok(unreadOnSecondPage);
          await notificationSettings(actor, { readId: unreadOnSecondPage.id });
          const samePage = await notificationFeed(actor, null, 1, b.revision);
          assert.equal(
            samePage.page,
            1,
            'reading a notification must not unnecessarily reset pagination',
          );
          assert.equal(samePage.unread, a.unread - 1);
          const foreign = await notificationFeed(admin, null, 1, b.revision);
          assert.equal(foreign.total, 0);
          assert.equal(foreign.unread, 0);
          await assert.rejects(notificationFeed(actor, null, 1, 'forged'));
        },
      );
      await t.test(
        'concurrent writes have one winner and cannot revive an older visible decision',
        async () => {
          const previousPage = await notificationFeed(actor, null, 1);
          const work = (await reviewedWorks(admin, org, editionId, 0, 'all'))
            .items[0];
          const input = {
            entryId: work.id,
            token: work.token,
            decisionVersion: work.decisionVersion,
            state: 'rejected',
            reason: 'Concurrent synthetic reason',
          };
          const outcomes = await Promise.allSettled([
            decideWork(admin, org, editionId, input),
            decideWork(admin, org, editionId, input),
          ]);
          assert.equal(
            outcomes.filter((r) => r.status === 'fulfilled').length,
            1,
          );
          const current = await feed();
          assert.equal(current.items[0].entryId, work.id);
          assert.equal(
            current.items.filter((n) => n.entryId === work.id).length,
            1,
          );
          assert.equal(current.items[0].readAt, null);
          const reset = await notificationFeed(
            actor,
            null,
            1,
            previousPage.revision,
          );
          assert.equal(
            reset.page,
            0,
            'a changed feed must not mix different pagination snapshots',
          );
          assert.equal(reset.items[0].entryId, work.id);
          assert.equal(reset.total, current.total);
          assert.equal(reset.unread, current.unread);
        },
      );
      await t.test(
        'new SQL capabilities are read-only, owner scoped and not executable by worker or PUBLIC',
        async () => {
          const capabilities = await owner.$queryRaw<
            {
              name: string;
              stable: boolean;
              fixed: boolean;
              worker: boolean;
              public: boolean;
            }[]
          >`SELECT p.proname AS name,p.provolatile='s' AS stable,p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog, public'] AS fixed,has_function_privilege('lumio_worker',p.oid,'EXECUTE') AS worker,EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public FROM pg_proc p WHERE p.proname IN ('admission_current_notifications','admission_notice_thumbnail')`;
          assert.equal(capabilities.length, 2);
          assert.ok(
            capabilities.every(
              (c) => c.stable && c.fixed && !c.worker && !c.public,
            ),
          );
          const [{ allowed }] = await owner.$queryRaw<
            { allowed: boolean }[]
          >`SELECT has_table_privilege('lumio_app','work_decision','SELECT') AS allowed`;
          assert.equal(allowed, false);
        },
      );
    },
  });
  await fixture.cleanup();
});
