import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@lumio/database';
import { database } from '../../apps/web/src/server/database';
import { registrationReadiness } from '../../apps/web/src/server/participants/readiness';
import { snapshotProfile } from '../../apps/web/src/lib/participants';
import { GET } from '../../apps/web/src/app/api/registrations/[registrationId]/readiness/route';
import { juryAccessFixture, requestHeaders } from '../fixtures/jury-access';
import {
  reviewedWorks,
  decideWork,
} from '../../apps/web/src/server/admissions';

test('owner readiness reuses technical eligibility without granting submission or jury privileges', async (t) => {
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
      const registration = await owner.registration.findUniqueOrThrow({
        where: { id: registrationId },
      });
      const { email } = snapshotProfile(registration.profileSnapshot);
      assert.match(email, /@example\.invalid$/);
      const actor = {
        id: participantId,
        email,
        emailVerified: true,
      };
      const read = () => registrationReadiness(actor, registrationId);
      const context = { params: Promise.resolve({ registrationId }) };
      const request = (cookie = participantCookie) =>
        new Request(
          `http://127.0.0.1:3100/api/registrations/${registrationId}/readiness`,
          { headers: requestHeaders(cookie ?? '') },
        );
      const configuration =
        registration.configurationSnapshot as Prisma.InputJsonObject;
      const entries = await owner.entry.findMany({
        where: { registrationId },
        orderBy: { id: 'asc' },
        include: {
          photos: { include: { revisions: { include: { processing: true } } } },
        },
      });
      const entry = entries[0],
        photo = entry.photos[0],
        revision = photo.revisions[0];
      const setWindow = (closesAt: string) =>
        owner.registration.update({
          where: { id: registrationId },
          data: { configurationSnapshot: { ...configuration, closesAt } },
        });
      await setWindow(new Date(Date.now() + 3600000).toISOString());

      await t.test(
        'verified owner receives a minimal no-store HTTP observation; unauthenticated, invalid, expired and other sessions are denied',
        async () => {
          const response = await GET(request(), context);
          assert.equal(response.status, 200);
          assert.equal(response.headers.get('cache-control'), 'no-store');
          const body = await response.text();
          for (const forbidden of [
            'storageKey',
            'previewKey',
            'anonymousCode',
            'profileSnapshot',
          ])
            assert.equal(body.includes(forbidden), false);
          assert.equal(
            body.includes(email),
            false,
            'Readiness must not expose the actual registration email',
          );
          assert.equal((await GET(request(''), context)).status, 401);
          assert.equal(
            (await GET(request('better-auth.session_token=invalid'), context))
              .status,
            401,
          );
          assert.equal((await GET(request(admin.cookie), context)).status, 404);
          const sessions = await owner.session.findMany({
            where: { userId: participantId },
          });
          for (const session of sessions)
            await owner.session.update({
              where: { id: session.id },
              data: { expiresAt: new Date(0) },
            });
          assert.equal((await GET(request(), context)).status, 401);
          for (const session of sessions)
            await owner.session.upsert({
              where: { id: session.id },
              create: session,
              update: { expiresAt: session.expiresAt },
            });
          await owner.user.update({
            where: { id: participantId },
            data: { emailVerified: false },
          });
          assert.equal((await GET(request(), context)).status, 403);
          await owner.user.update({
            where: { id: participantId },
            data: { emailVerified: true },
          });
        },
      );

      await t.test(
        'SQL ownership, tenant context, owner, volatility and least privileges',
        async () => {
          const [rights] = await owner.$queryRaw<
            {
              owner: string;
              stable: string;
              definer: boolean;
              config: string[];
              app: boolean;
              worker: boolean;
              publicExecute: boolean;
              internal: boolean;
            }[]
          >`SELECT pg_get_userbyid(p.proowner) AS owner,p.provolatile::text AS stable,p.prosecdef AS definer,p.proconfig AS config,
        has_function_privilege('lumio_app',p.oid,'EXECUTE') AS app,has_function_privilege('lumio_worker',p.oid,'EXECUTE') AS worker,
        EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS "publicExecute",
        has_function_privilege('lumio_app','public.jury_technical_candidate(text,text,text)','EXECUTE') AS internal
        FROM pg_proc p WHERE p.oid='public.registration_readiness(text)'::regprocedure`;
          assert.deepEqual(rights, {
            owner: 'lumio_migrator',
            stable: 's',
            definer: true,
            config: ['search_path=pg_catalog, public'],
            app: true,
            worker: false,
            publicExecute: false,
            internal: false,
          });
          for (const [user, tenant] of [
            [participantId, randomUUID()],
            [admin.id, org],
            ['', org],
            [participantId, ''],
          ]) {
            const result = await database().$transaction(async (tx) => {
              await tx.$executeRaw`SELECT set_config('app.user_id',${user},true),set_config('app.organization_id',${tenant},true)`;
              return tx.$queryRaw<
                { data: unknown }[]
              >`SELECT public.registration_readiness(${registrationId}) AS data`;
            });
            assert.equal(result[0].data, null);
          }
          await assert.rejects(
            database()
              .$queryRaw`SELECT public.jury_technical_candidate(${org},${editionId},${entry.id})`,
          );
          await assert.rejects(
            registrationReadiness({ ...actor, id: admin.id }, registrationId),
            { status: 404 },
          );
          // The capability executes even in a read-only transaction.
          await database().$transaction(async (tx) => {
            await tx.$executeRaw`SET TRANSACTION READ ONLY`;
            await tx.$executeRaw`SELECT set_config('app.user_id',${participantId},true),set_config('app.organization_id',${org},true)`;
            const [row] = await tx.$queryRaw<
              { data: unknown }[]
            >`SELECT public.registration_readiness(${registrationId}) AS data`;
            assert.ok(row.data);
          });
        },
      );

      await t.test(
        'technical states use the current revision; profile and active works are required',
        async () => {
          const ready = await read();
          assert.equal(ready.technicalComplete, true);
          assert.equal(ready.readyAtObservation, true);
          assert.equal(ready.submission.available, false);
          assert.equal((await read()).contentToken, ready.contentToken);
          for (const status of ['pending', 'failed', 'rejected'] as const) {
            await owner.photoProcessing.update({
              where: { revisionId: revision.id },
              data: { status, previewKey: null },
            });
            const data = await read();
            assert.equal(data.technicalComplete, false);
            assert.ok(data.problems.some((p) => p.code === `photo_${status}`));
            assert.notEqual(data.contentToken, ready.contentToken);
            const [canonical] = await owner.$queryRaw<
              { ready: boolean }[]
            >`SELECT public.jury_technical_candidate(${org},${editionId},${entry.id}) IS NOT NULL AS ready`;
            assert.equal(
              data.works.find((w) => w.id === entry.id)!.technicalReady,
              canonical.ready,
            );
          }
          await owner.photoProcessing.update({
            where: { revisionId: revision.id },
            data: {
              status: 'ready',
              previewKey: revision.processing!.previewKey,
            },
          });
          const beforeProfileChange = await read();
          const workContents = () =>
            owner.entry.findMany({
              where: { registrationId },
              orderBy: { id: 'asc' },
              include: {
                photos: {
                  orderBy: { position: 'asc' },
                  include: {
                    revisions: {
                      orderBy: { number: 'asc' },
                      include: { processing: true },
                    },
                  },
                },
              },
            });
          const worksBeforeProfileChange = await workContents();
          await owner.registration.update({
            where: { id: registrationId },
            data: {
              profileSnapshot: {
                ...(registration.profileSnapshot as Record<string, string>),
                firstName: '',
              },
            },
          });
          const afterProfileChange = await read();
          assert.notEqual(
            afterProfileChange.contentToken,
            beforeProfileChange.contentToken,
          );
          assert.deepEqual(
            await workContents(),
            worksBeforeProfileChange,
            'A profile-only change must leave works, photographs and revisions unchanged',
          );
          assert.equal(
            (
              await owner.registration.findUniqueOrThrow({
                where: { id: registrationId },
              })
            ).version,
            registration.version,
          );
          assert.ok(
            afterProfileChange.problems.some(
              (p) => p.code === 'profile_incomplete',
            ),
          );
          await owner.registration.update({
            where: { id: registrationId },
            data: {
              profileSnapshot:
                registration.profileSnapshot as Prisma.InputJsonObject,
            },
          });
          await owner.entry.updateMany({
            where: { registrationId },
            data: { active: false },
          });
          assert.ok(
            (await read()).problems.some((p) => p.code === 'no_active_work'),
          );
          await owner.entry.updateMany({
            where: { registrationId },
            data: { active: true },
          });
          await owner.photo.update({
            where: { id: photo.id },
            data: { active: false },
          });
          const missing = await read();
          assert.ok(
            missing.problems.some(
              (p) => p.code === 'work_incomplete' && p.entryId === entry.id,
            ),
          );
          assert.equal(
            missing.works.find((w) => w.id === entry.id)!.photos.length,
            0,
          );
          await owner.entry.update({
            where: { id: entry.id },
            data: { active: false },
          });
          assert.equal((await read()).technicalComplete, true); // no work required in the removed section
          await owner.entry.update({
            where: { id: entry.id },
            data: { active: true },
          });
          await owner.photo.update({
            where: { id: photo.id },
            data: { active: true },
          });
          const beforeRevision = (await read()).contentToken;
          const second = await owner.photoRevision.create({
            data: {
              id: randomUUID(),
              organizationId: org,
              registrationId,
              photoId: photo.id,
              number: 2,
              storageKey: `${org}/original/${randomUUID()}`,
              sha256: revision.sha256,
              bytes: revision.bytes,
              rules: revision.rules as Prisma.InputJsonObject,
            },
          });
          await owner.photo.update({
            where: { id: photo.id },
            data: { currentRevision: 2 },
          });
          assert.ok(
            (await read()).problems.some(
              (p) => p.code === 'photo_missing_processing',
            ),
          );
          await owner.photoProcessing.create({
            data: {
              organizationId: org,
              registrationId,
              revisionId: second.id,
              status: 'failed',
            },
          });
          assert.ok(
            (await read()).problems.some((p) => p.code === 'photo_failed'),
          );
          assert.notEqual((await read()).contentToken, beforeRevision);
          await owner.photo.update({
            where: { id: photo.id },
            data: { currentRevision: 1 },
          });
          await owner.photo.update({
            where: { id: photo.id },
            data: { currentRevision: 0 },
          });
          assert.ok(
            (await read()).problems.some(
              (p) => p.code === 'photo_missing_revision',
            ),
          );
          await owner.photo.update({
            where: { id: photo.id },
            data: { currentRevision: 1 },
          });
          const beforeWork = (await read()).contentToken;
          const empty = await owner.entry.create({
            data: {
              organizationId: org,
              registrationId,
              sectionCode: 'S',
              title: 'Opera da completare',
            },
          });
          const withWork = await read();
          assert.equal(withWork.technicalComplete, false);
          assert.notEqual(withWork.contentToken, beforeWork);
          await owner.entry.update({
            where: { id: empty.id },
            data: { active: false },
          });
          const withoutWork = await read();
          assert.equal(withoutWork.technicalComplete, true);
          assert.notEqual(withoutWork.contentToken, withWork.contentToken);
        },
      );

      await t.test(
        'admission never changes technical readiness; tokens track content, not administrative decisions',
        async () => {
          const initial = await read();
          const work = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === entry.id)!;
          await decideWork(admin, org, editionId, {
            entryId: work.id,
            token: work.token,
            decisionVersion: work.decisionVersion,
            state: 'rejected',
            reason: 'Motivazione sintetica',
          });
          const rejected = await read();
          assert.equal(rejected.technicalComplete, true);
          assert.equal(
            rejected.works.find((w) => w.id === entry.id)!.admission!.state,
            'rejected',
          );
          assert.equal(rejected.contentToken, initial.contentToken);
          await owner.entry.update({
            where: { id: entry.id },
            data: { title: 'Nuovo titolo' },
          });
          assert.notEqual((await read()).contentToken, initial.contentToken);
          await owner.entry.update({
            where: { id: entry.id },
            data: { title: entry.title },
          });
          assert.notEqual((await read()).contentToken, initial.contentToken);
          const token = (await read()).contentToken;
          await owner.photo.update({
            where: { id: photo.id },
            data: { title: 'Titolo fotografia' },
          });
          assert.notEqual((await read()).contentToken, token);
        },
      );

      await t.test(
        'closed, suspended and archived remain readable but unavailable; no transitions are performed',
        async () => {
          await owner.organization.update({
            where: { id: org },
            data: { status: 'suspended' },
          });
          assert.ok(
            (await read()).problems.some(
              (p) => p.code === 'organization_suspended',
            ),
          );
          await owner.organization.update({
            where: { id: org },
            data: { status: 'active' },
          });
          await owner.edition.update({
            where: { id: editionId },
            data: { status: 'archived' },
          });
          assert.ok(
            (await read()).problems.some(
              (p) => p.code === 'edition_unavailable',
            ),
          );
          await owner.edition.update({
            where: { id: editionId },
            data: { status: 'published' },
          });
          await owner.registration.update({
            where: { id: registrationId },
            data: { configurationSnapshot: configuration },
          });
          assert.ok(
            (await read()).problems.some(
              (p) => p.code === 'registration_closed',
            ),
          );
          assert.equal(
            (
              await owner.registration.findUniqueOrThrow({
                where: { id: registrationId },
              })
            ).status,
            registration.status,
          );
        },
      );
    },
  });
  const other = await juryAccessFixture({ processImages: false });
  try {
    const person = await fixture.owner.person.findUniqueOrThrow({
      where: { id: fixture.registration.personId },
    });
    assert.ok(person.userId);
    await assert.rejects(
      registrationReadiness(
        {
          id: person.userId,
          email: 'other@example.invalid',
          emailVerified: true,
        },
        other.registration.id,
      ),
      { status: 404 },
    );
    await assert.rejects(
      registrationReadiness(
        {
          id: fixture.admin.id,
          email: fixture.admin.email,
          emailVerified: true,
        },
        other.registration.id,
      ),
      { status: 404 },
    );
  } finally {
    await other.cleanup();
    await fixture.cleanup();
  }
});
