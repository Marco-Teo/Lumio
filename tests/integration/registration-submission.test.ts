import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { createDatabase } from '@lumio/database';
import { readMedia } from '@lumio/media/storage';
import { processPhotoEvent } from '../../apps/worker/src/photos';
import {
  reviewedWorks,
  decideWork,
  participantWorkStates,
} from '../../apps/web/src/server/admissions';
import { database } from '../../apps/web/src/server/database';
import { juryAccessFixture, requestHeaders } from '../fixtures/jury-access';
import { authentication } from '../../apps/web/src/server/auth';
import {
  saveEdition,
  transitionEdition,
} from '../../apps/web/src/server/competitions';
import { emptyEdition } from '../../apps/web/src/lib/competitions';
import { emptyProfile } from '../../apps/web/src/lib/participants';
import { freeSubmissionPolicyId } from '../../apps/web/src/lib/registration-submission';
import {
  startRegistration,
  saveRegistrationProfile,
  saveParticipantProfile,
  participantProfile,
  registrationDetail,
  ownRegistration,
} from '../../apps/web/src/server/participants';
import {
  createEntry,
  updateEntry,
  uploadPhoto,
  renamePhoto,
  removePhoto,
} from '../../apps/web/src/server/entries';
import { registrationReadiness } from '../../apps/web/src/server/participants/readiness';
import {
  submitRegistration,
  submissionReceipt,
} from '../../apps/web/src/server/participants/submission';
import {
  GET,
  POST,
} from '../../apps/web/src/app/api/registrations/[registrationId]/submission/route';

test('free submission is atomic, session-bound, immutable and opt-in without changing historical manifests', async (t) => {
  let participantCookie = '';
  const base = await juryAccessFixture({
    processImages: false,
    participantSession: true,
    beforeFreeze: async (ctx) => {
      participantCookie = ctx.participantCookie!;
    },
  });
  const owner = base.owner,
    org = base.org;
  const observer = new Client({
    connectionString: process.env.ADMIN_DATABASE_URL,
  });
  try {
    await observer.connect();
    // Test-only administrative observation; runtime roles keep their existing privileges.
    const waitForSubmissionLocks = async (
      blockerPid: number,
      count = 1,
      query = '%public.registration_submit(%',
    ) => {
      for (let n = 0; n < 100; n++) {
        const { rows } = await observer.query<{ waiting: number }>(
          `WITH RECURSIVE blocked(pid) AS (
             SELECT $1::integer
             UNION
             SELECT activity.pid FROM pg_stat_activity activity
             JOIN blocked ON blocked.pid = ANY(pg_blocking_pids(activity.pid))
             WHERE activity.datname=current_database()
           )
           SELECT count(*)::int AS waiting FROM pg_stat_activity
           WHERE datname=current_database() AND usename='lumio_app'
             AND wait_event_type='Lock' AND pid IN (SELECT pid FROM blocked)
             AND query LIKE $2`,
          [blockerPid, query],
        );
        if (rows[0].waiting === count) return;
        await delay(20);
      }
      assert.fail(
        `Expected ${count} submissions blocked by the content writer`,
      );
    };
    const active = await authentication().api.getSession({
      headers: requestHeaders(participantCookie),
    });
    assert.ok(active);
    const actor = { ...active.user, sessionId: active.session.id };
    const profile = {
      ...emptyProfile,
      firstName: 'Synthetic',
      lastName: 'Participant',
      country: 'IT',
    };
    const history = await owner.juryRelease.findUnique({
      where: { id: base.frozen.id },
      include: { works: { include: { photos: true } } },
    });
    const source = await owner.photoRevision.findFirstOrThrow({
      where: { registrationId: base.registration.id },
    });
    const setup = async ({
      enabled = true,
      complete = true,
      profileComplete = true,
      closesAt = new Date(Date.now() + 86400000).toISOString(),
    } = {}) => {
      const key = randomUUID();
      const config = {
        ...emptyEdition('Submission test', `sub-${key}`, key),
        ...(enabled
          ? { submissionPolicy: { id: freeSubmissionPolicyId } }
          : {}),
        imageRules: {
          ...emptyEdition('', '', '').imageRules,
          formats: ['png' as const],
        },
        description: 'Synthetic test',
        regulations: 'Rules',
        privacy: 'Privacy',
        opensAt: new Date(Date.now() - 86400000).toISOString(),
        closesAt,
        juryAt: new Date(Date.now() + 172800000).toISOString(),
        awardsAt: new Date(Date.now() + 259200000).toISOString(),
        sections: [
          {
            code: 'S',
            name: 'Section',
            description: '',
            theme: '',
            type: 'single' as const,
            minImages: 1,
            maxImages: 1,
            feeCents: 0,
            specificRules: '',
          },
        ],
      };
      const edition = await saveEdition(
        base.admin,
        org,
        base.edition.contestId,
        { configuration: config },
      );
      await transitionEdition(
        base.admin,
        org,
        base.edition.contestId,
        edition.id,
        { version: 1, status: 'published' },
      );
      const registration = await startRegistration(actor, edition.id, {
        editionVersion: 1,
        acceptRegulations: true,
        acknowledgePrivacy: true,
      });
      await saveRegistrationProfile(actor, registration.id, {
        version: registration.version,
        profile: profileComplete ? profile : { ...profile, firstName: '' },
      });
      const created = await createEntry(actor, registration.id, {
        title: 'Synthetic work',
        sectionCode: 'S',
      });
      const entry = await owner.entry.findUniqueOrThrow({
        where: { id: created.id },
      });
      let photoId: string | null = null,
        revisionId: string | null = null;
      if (complete) {
        const photo = await owner.photo.create({
          data: {
            organizationId: org,
            registrationId: registration.id,
            entryId: entry.id,
            position: 1,
            currentRevision: 1,
          },
        });
        photoId = photo.id;
        revisionId = randomUUID();
        await owner.photoRevision.create({
          data: {
            id: revisionId,
            organizationId: org,
            registrationId: registration.id,
            photoId: photo.id,
            number: 1,
            sha256: source.sha256,
            bytes: source.bytes,
            rules: config.imageRules,
            storageKey: `${org}/original/${revisionId}`,
          },
        });
        await owner.photoProcessing.create({
          data: {
            organizationId: org,
            registrationId: registration.id,
            revisionId,
            status: 'ready',
            previewKey: `${org}/preview/${revisionId}`,
            width: 32,
            height: 24,
            format: 'png',
          },
        });
      }
      const input = async () => ({
        schemaVersion: 1,
        contentToken: (await registrationReadiness(actor, registration.id))
          .contentToken,
      });
      return { registration, edition, entry, photoId, revisionId, input };
    };
    type Case = Awaited<ReturnType<typeof setup>>;
    const direct = async (
      action: (client: Client) => Promise<unknown>,
      tenant: string = org,
    ) => {
      const client = new Client({ connectionString: process.env.DATABASE_URL });
      await client.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          "SELECT set_config('app.user_id',$1,true),set_config('app.organization_id',$2,true)",
          [actor.id, tenant],
        );
        return await action(client);
      } finally {
        await client.query('ROLLBACK');
        await client.end();
      }
    };
    const persistent = (item: Case) =>
      owner.registration.findUniqueOrThrow({
        where: { id: item.registration.id },
        include: {
          submission: true,
          entries: {
            orderBy: { id: 'asc' },
            include: {
              photos: {
                orderBy: { id: 'asc' },
                include: { revisions: { orderBy: { number: 'asc' } } },
              },
            },
          },
        },
      });
    const replacement = async (client: Client, item: Case) => {
      const id = randomUUID();
      await client.query('UPDATE photo SET "currentRevision"=2 WHERE id=$1', [
        item.photoId,
      ]);
      await client.query(
        'INSERT INTO photo_revision(id,"organizationId","registrationId","photoId",number,sha256,bytes,rules,"storageKey") VALUES($1,$2,$3,$4,2,$5,$6,$7,$8)',
        [
          id,
          org,
          item.registration.id,
          item.photoId,
          source.sha256,
          source.bytes,
          (
            await owner.photoRevision.findUniqueOrThrow({
              where: { id: item.revisionId! },
            })
          ).rules,
          org + '/original/' + id,
        ],
      );
    };
    const send = async (item: Case) =>
      submitRegistration(actor, item.registration.id, await item.input());
    const http = (
      item: Case,
      body: unknown,
      cookie = participantCookie,
      origin = 'http://127.0.0.1:3100',
    ) => {
      const headers = requestHeaders(cookie);
      headers.set('Content-Type', 'application/json');
      headers.set('Origin', origin);
      return POST(
        new Request(
          `http://127.0.0.1:3100/api/registrations/${item.registration.id}/submission`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
          },
        ),
        { params: Promise.resolve({ registrationId: item.registration.id }) },
      );
    };

    await t.test(
      'capabilities have minimal grants; the new table has forced RLS and no direct runtime access',
      async () => {
        const [table] = await owner.$queryRaw<
          { rls: boolean; forced: boolean; app: boolean; worker: boolean }[]
        >`SELECT relrowsecurity AS rls,relforcerowsecurity AS forced,has_table_privilege('lumio_app',oid,'SELECT,INSERT,UPDATE,DELETE') AS app,has_table_privilege('lumio_worker',oid,'SELECT,INSERT,UPDATE,DELETE') AS worker FROM pg_class WHERE oid='public.registration_submission'::regclass`;
        assert.deepEqual(table, {
          rls: true,
          forced: true,
          app: false,
          worker: false,
        });
        const funcs = await owner.$queryRaw<
          {
            name: string;
            owner: string;
            config: string[];
            app: boolean;
            worker: boolean;
            publicExecute: boolean;
          }[]
        >`SELECT proname AS name,pg_get_userbyid(proowner) AS owner,proconfig AS config,has_function_privilege('lumio_app',oid,'EXECUTE') AS app,has_function_privilege('lumio_worker',oid,'EXECUTE') AS worker,EXISTS(SELECT 1 FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS "publicExecute" FROM pg_proc WHERE oid IN ('public.registration_submit(text,text,text)'::regprocedure,'public.registration_submission_receipt(text)'::regprocedure,'public.guard_submitted_registration()'::regprocedure)`;
        assert.equal(funcs.length, 3);
        for (const fn of funcs) {
          assert.equal(fn.owner, 'lumio_migrator');
          assert.deepEqual(fn.config, ['search_path=pg_catalog, public']);
          assert.equal(fn.worker, false);
          assert.equal(fn.publicExecute, false);
          assert.equal(fn.app, fn.name !== 'guard_submitted_registration');
        }
        await assert.rejects(
          direct((client) =>
            client.query('SELECT * FROM registration_submission'),
          ),
          { code: '42501' },
        );
      },
    );
    await t.test(
      'incomplete profile, empty work, pending/failed/rejected current revisions and stale proofs are refused',
      async () => {
        for (const options of [
          { complete: false },
          { profileComplete: false },
        ]) {
          const item = await setup(options);
          await assert.rejects(send(item), { status: 409 });
          assert.equal(
            await owner.registrationSubmission.count({
              where: { registrationId: item.registration.id },
            }),
            0,
          );
        }
        const item = await setup();
        for (const status of ['pending', 'failed', 'rejected'] as const) {
          await owner.photoProcessing.update({
            where: { revisionId: item.revisionId! },
            data: { status, previewKey: null },
          });
          await assert.rejects(send(item), { status: 409 });
        }
        await owner.photoProcessing.update({
          where: { revisionId: item.revisionId! },
          data: {
            status: 'ready',
            previewKey: `${org}/preview/${item.revisionId}`,
          },
        });
        const stale = await item.input();
        await updateEntry(actor, item.registration.id, item.entry.id, {
          version: item.entry.version,
          title: 'Updated',
          active: true,
        });
        await assert.rejects(
          submitRegistration(actor, item.registration.id, stale),
          /riepilogo/,
        );
        assert.equal(
          await owner.registrationSubmission.count({
            where: { registrationId: item.registration.id },
          }),
          0,
        );
      },
    );
    await t.test(
      'a coherent replacement passes earlier guards before submission and is rolled back',
      async () => {
        const item = await setup();
        const before = await persistent(item);
        await direct(async (client) => {
          await replacement(client, item);
          const { rows } = await client.query(
            'SELECT number FROM photo_revision WHERE "photoId"=$1 ORDER BY number',
            [item.photoId],
          );
          assert.deepEqual(
            rows.map((row) => row.number),
            [1, 2],
          );
        });
        assert.deepEqual(await persistent(item), before);
      },
    );
    await t.test(
      'legacy policy, suspension, archival, other owners, invalid sessions and forged input do not submit',
      async () => {
        const legacy = await setup({ enabled: false });
        await assert.rejects(send(legacy), /supporta/);
        const item = await setup();
        const body = await item.input();
        assert.equal((await http(item, body, '')).status, 401);
        assert.equal((await http(item, body, base.admin.cookie)).status, 404);
        assert.equal(
          (
            await http(
              item,
              body,
              participantCookie,
              'https://other.example.invalid',
            )
          ).status,
          403,
        );
        assert.equal(
          (await http(item, { ...body, submittedAt: new Date().toISOString() }))
            .status,
          400,
        );
        await assert.rejects(
          submitRegistration(
            { ...actor, sessionId: base.admin.sessionId },
            item.registration.id,
            body,
          ),
          { status: 401 },
        );
        await owner.organization.update({
          where: { id: org },
          data: { status: 'suspended' },
        });
        await assert.rejects(send(item), { status: 409 });
        await owner.organization.update({
          where: { id: org },
          data: { status: 'active' },
        });
        await transitionEdition(
          base.admin,
          org,
          base.edition.contestId,
          item.edition.id,
          { version: 1, status: 'archived' },
        );
        await assert.rejects(send(item), { status: 409 });
        // The old frozen manifest and its registration are not opted in or backfilled.
        await assert.rejects(
          submitRegistration(actor, base.registration.id, {
            schemaVersion: 1,
            contentToken: (
              await registrationReadiness(actor, base.registration.id)
            ).contentToken,
          }),
          /supporta/,
        );
      },
    );
    await t.test(
      'concurrent HTTP submissions yield one immutable record and event; lost responses can be read/retried',
      async () => {
        const item = await setup();
        const body = await item.input();
        const beforeOutbox = await owner.outboxEvent.count({
          where: { registrationId: item.registration.id },
        });
        let release!: () => void, entered!: (pid: number) => void;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const locked = new Promise<number>((resolve) => {
          entered = resolve;
        });
        const writer = owner.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM registration WHERE id=${item.registration.id} FOR UPDATE`;
            const [row] = await tx.$queryRaw<
              { pid: number }[]
            >`SELECT pg_backend_pid() AS pid`;
            entered(row.pid);
            await gate;
          },
          { timeout: 10000 },
        );
        const blockerPid = await locked;
        const pending = Promise.all([http(item, body), http(item, body)]);
        try {
          // Both live HTTP requests must overlap at the same registration lock.
          await waitForSubmissionLocks(blockerPid, 2);
        } finally {
          release();
          await writer;
        }
        const responses = await pending;
        assert.deepEqual(
          responses.map((r) => r.status),
          [200, 200],
        );
        const receipts = await Promise.all(responses.map((r) => r.json()));
        assert.deepEqual(receipts[0], receipts[1]);
        assert.equal(
          await owner.registrationSubmission.count({
            where: { registrationId: item.registration.id },
          }),
          1,
        );
        assert.equal(
          await owner.registrationEvent.count({
            where: {
              registrationId: item.registration.id,
              action: 'registration.submitted',
            },
          }),
          1,
        );
        assert.equal(
          await owner.outboxEvent.count({
            where: { registrationId: item.registration.id },
          }),
          beforeOutbox,
        );
        assert.deepEqual(
          await submissionReceipt(actor, item.registration.id),
          receipts[0],
        );
        assert.deepEqual(
          await submitRegistration(actor, item.registration.id, {
            schemaVersion: 1,
            contentToken: '0'.repeat(64),
          }),
          receipts[0],
        );
        assert.equal(
          (await registrationDetail(actor, item.registration.id)).editable,
          false,
        );
        const row = await owner.registrationSubmission.findUniqueOrThrow({
          where: { registrationId: item.registration.id },
        });
        assert.equal(row.contentToken, body.contentToken);
        assert.ok(JSON.stringify(row.snapshot).includes(item.revisionId!));
        for (const forbidden of ['storageKey', 'previewKey'])
          assert.equal(JSON.stringify(receipts[0]).includes(forbidden), false);
        const global = await participantProfile(actor);
        await saveParticipantProfile(actor, {
          version: global.version,
          profile,
        });
        // Every normal mutation path is denied before another original is written.
        const actions = [
          () =>
            saveRegistrationProfile(actor, item.registration.id, {
              version: 2,
              profile,
            }),
          () =>
            createEntry(actor, item.registration.id, {
              title: 'Another',
              sectionCode: 'S',
            }),
          () =>
            updateEntry(actor, item.registration.id, item.entry.id, {
              version: item.entry.version,
              title: 'Change',
              active: true,
            }),
          () =>
            updateEntry(actor, item.registration.id, item.entry.id, {
              version: item.entry.version,
              title: 'Change',
              active: false,
            }),
          () =>
            renamePhoto(actor, item.registration.id, item.entry.id, 1, {
              title: 'Change',
            }),
          () => removePhoto(actor, item.registration.id, item.entry.id, 1),
          () =>
            uploadPhoto(
              actor,
              item.registration.id,
              item.entry.id,
              1,
              randomUUID(),
              new Uint8Array([1]),
            ),
        ];
        for (const action of actions)
          await assert.rejects(action(), { status: 409 });
        // Direct SQL uses valid versions/parents: guards, not UI state, reject it.
        const before = await persistent(item);
        for (const action of [
          (client: Client) =>
            client.query(
              'UPDATE registration SET "profileSnapshot"=$2,version=version+1 WHERE id=$1',
              [item.registration.id, { ...profile, email: actor.email }],
            ),
          (client: Client) =>
            client.query(
              'UPDATE entry SET title=$2,version=version+1 WHERE id=$1',
              [item.entry.id, 'SQL'],
            ),
          (client: Client) =>
            client.query('UPDATE photo SET title=$2 WHERE id=$1', [
              item.photoId,
              'SQL',
            ]),
          (client: Client) => replacement(client, item),
        ]) {
          await assert.rejects(direct(action), {
            code: 'P0001',
            message: 'REGISTRATION_SUBMITTED',
          });
          assert.deepEqual(await persistent(item), before);
        }
        for (const statement of [
          'DELETE FROM registration_submission WHERE "registrationId"=$1',
          `UPDATE registration_submission SET "contentToken"=repeat('0',64) WHERE "registrationId"=$1`,
        ]) {
          await assert.rejects(
            direct((client) => client.query(statement, [item.registration.id])),
            { code: '42501' },
          );
          assert.deepEqual(await persistent(item), before);
        }
        await assert.rejects(
          submissionReceipt(
            { ...actor, id: base.admin.id },
            item.registration.id,
          ),
          { status: 404 },
        );
      },
    );
    await t.test(
      'submission waiting for a content writer rereads after locks; late admission uses clock_timestamp',
      async () => {
        for (const scenario of ['content', 'deadline'] as const) {
          const closesAt = new Date(
            Date.now() + (scenario === 'deadline' ? 1500 : 86400000),
          ).toISOString();
          const item = await setup({ closesAt });
          const body = await item.input();
          let release!: () => void, entered!: (pid: number) => void;
          const gate = new Promise<void>((resolve) => {
            release = resolve;
          });
          const locked = new Promise<number>((resolve) => {
            entered = resolve;
          });
          const writer = owner.$transaction(
            async (tx) => {
              await tx.$queryRaw`SELECT id FROM registration WHERE id=${item.registration.id} FOR UPDATE`;
              const [row] = await tx.$queryRaw<
                { pid: number }[]
              >`SELECT pg_backend_pid() AS pid`;
              entered(row.pid);
              await gate;
              if (scenario === 'content')
                await tx.entry.update({
                  where: { id: item.entry.id },
                  data: { title: 'Concurrent title' },
                });
            },
            { timeout: 10000 },
          );
          const blockerPid = await locked;
          const pending = submitRegistration(
            actor,
            item.registration.id,
            body,
          ).then(
            (value) => ({ value, error: null }),
            (error) => ({ value: null, error }),
          );
          try {
            await waitForSubmissionLocks(blockerPid);
            if (scenario === 'deadline')
              await delay(Math.max(0, Date.parse(closesAt) - Date.now() + 50));
          } finally {
            release();
            await writer;
          }
          const outcome = await pending;
          assert.equal(outcome.value, null);
          assert.equal(outcome.error.status, 409);
          assert.match(
            outcome.error.message,
            scenario === 'content' ? /riepilogo/ : /scadenza/,
          );
          assert.equal(
            await owner.registrationSubmission.count({
              where: { registrationId: item.registration.id },
            }),
            0,
          );
        }
      },
    );
    await t.test(
      'wrong tenant and a registration in another organization cannot submit',
      async () => {
        const item = await setup();
        const body = await item.input();
        const other = await juryAccessFixture({ processImages: false });
        try {
          for (const [tenant, target] of [
            [other.org, item.registration.id],
            [org, other.registration.id],
            [other.org, other.registration.id],
          ]) {
            await assert.rejects(
              direct(
                (client) =>
                  client.query('SELECT public.registration_submit($1,$2,$3)', [
                    target,
                    body.contentToken,
                    actor.sessionId,
                  ]),
                tenant,
              ),
              { code: 'P0001', message: 'SUBMISSION_UNAVAILABLE' },
            );
          }
          assert.equal(
            await owner.registrationSubmission.count({
              where: {
                registrationId: {
                  in: [item.registration.id, other.registration.id],
                },
              },
            }),
            0,
          );
        } finally {
          await other.cleanup();
        }
      },
    );
    await t.test(
      'expired or revoked sessions while waiting cannot admit a submission',
      async () => {
        for (const scenario of ['expired', 'revoked'] as const) {
          const item = await setup();
          const body = await item.input();
          const session = await owner.session.create({
            data: {
              id: randomUUID(),
              token: randomUUID(),
              userId: actor.id,
              expiresAt: new Date(Date.now() + 3600000),
            },
          });
          let release!: () => void, entered!: (pid: number) => void;
          const gate = new Promise<void>((resolve) => {
            release = resolve;
          });
          const locked = new Promise<number>((resolve) => {
            entered = resolve;
          });
          const writer = owner.$transaction(
            async (tx) => {
              await tx.$queryRaw`SELECT id FROM registration WHERE id=${item.registration.id} FOR UPDATE`;
              const [row] = await tx.$queryRaw<
                { pid: number }[]
              >`SELECT pg_backend_pid() AS pid`;
              entered(row.pid);
              await gate;
            },
            { timeout: 10000 },
          );
          const pid = await locked;
          const pending = submitRegistration(
            { ...actor, sessionId: session.id },
            item.registration.id,
            body,
          ).then(
            (value) => ({ value, error: null }),
            (error) => ({ value: null, error }),
          );
          try {
            await waitForSubmissionLocks(pid);
            if (scenario === 'revoked')
              await owner.session.delete({ where: { id: session.id } });
            else
              await owner.session.update({
                where: { id: session.id },
                data: { expiresAt: new Date(Date.now() - 1000) },
              });
          } finally {
            release();
            await writer;
          }
          const result = await pending;
          assert.equal(result.value, null);
          assert.equal(result.error.status, 401);
          assert.equal(
            await owner.registrationSubmission.count({
              where: { registrationId: item.registration.id },
            }),
            0,
          );
          assert.equal(
            await owner.registrationEvent.count({
              where: {
                registrationId: item.registration.id,
                action: 'registration.submitted',
              },
            }),
            0,
          );
        }
      },
    );
    await t.test(
      'a participant mutation queued behind submission fails after commit',
      async () => {
        const item = await setup();
        const body = await item.input();
        let release!: () => void, entered!: (pid: number) => void;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const locked = new Promise<number>((resolve) => {
          entered = resolve;
        });
        const submission = database().$transaction(
          async (tx) => {
            await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
            await ownRegistration(tx, item.registration.id);
            const result =
              await tx.$queryRaw`SELECT public.registration_submit(${item.registration.id},${body.contentToken},${actor.sessionId})`;
            const [row] = await tx.$queryRaw<
              { pid: number }[]
            >`SELECT pg_backend_pid() AS pid`;
            entered(row.pid);
            await gate;
            return result;
          },
          { timeout: 10000 },
        );
        const pid = await locked;
        const pending = updateEntry(
          actor,
          item.registration.id,
          item.entry.id,
          { version: item.entry.version, title: 'Queued title', active: true },
        ).then(
          (value) => ({ value, error: null }),
          (error) => ({ value: null, error }),
        );
        try {
          await waitForSubmissionLocks(
            pid,
            1,
            '%FROM registration%FOR UPDATE%',
          );
        } finally {
          release();
          await submission;
        }
        const result = await pending;
        assert.equal(result.value, null);
        assert.equal(result.error.status, 409);
        assert.match(result.error.message, /stata inviata/);
        assert.equal(
          (
            await owner.entry.findUniqueOrThrow({
              where: { id: item.entry.id },
            })
          ).title,
          item.entry.title,
        );
        assert.equal(
          await owner.registrationSubmission.count({
            where: { registrationId: item.registration.id },
          }),
          1,
        );
      },
    );
    await t.test(
      'a previously queued inactive photograph can finish processing after submission',
      async () => {
        const item = await setup();
        const extra = await createEntry(actor, item.registration.id, {
          title: 'Inactive work',
          sectionCode: 'S',
        });
        const revisionId = randomUUID();
        await uploadPhoto(
          actor,
          item.registration.id,
          extra.id,
          1,
          revisionId,
          await readMedia(source.storageKey),
        );
        const entry = await owner.entry.findUniqueOrThrow({
          where: { id: extra.id },
        });
        await updateEntry(actor, item.registration.id, extra.id, {
          version: entry.version,
          title: entry.title,
          active: false,
        });
        assert.equal(
          (
            await owner.photoProcessing.findUniqueOrThrow({
              where: { revisionId },
            })
          ).status,
          'pending',
        );
        await send(item);
        const before = await persistent(item);
        const worker = createDatabase(process.env.WORKER_DATABASE_URL!);
        try {
          await worker.$transaction(
            (tx) => processPhotoEvent(tx, org, revisionId),
            { timeout: 25000 },
          );
        } finally {
          await worker.$disconnect();
        }
        assert.equal(
          (
            await owner.photoProcessing.findUniqueOrThrow({
              where: { revisionId },
            })
          ).status,
          'ready',
        );
        assert.deepEqual(await persistent(item), before);
      },
    );
    await t.test(
      'administrative decisions stay readable and independent of submission',
      async () => {
        const item = await setup();
        const review = async () => {
          const data = await reviewedWorks(
            base.admin,
            org,
            item.edition.id,
            0,
            'all',
            item.registration.id,
          );
          assert.equal(data.total, 1);
          return data.items[0];
        };
        let work = await review();
        await decideWork(base.admin, org, item.edition.id, {
          entryId: work.id,
          token: work.token,
          decisionVersion: work.decisionVersion,
          state: 'admitted',
        });
        const before = await participantWorkStates(actor, item.registration.id);
        await send(item);
        const snapshot = await persistent(item);
        assert.deepEqual(
          await participantWorkStates(actor, item.registration.id),
          before,
        );
        work = await review();
        assert.equal(work.state, 'admitted');
        await decideWork(base.admin, org, item.edition.id, {
          entryId: work.id,
          token: work.token,
          decisionVersion: work.decisionVersion,
          state: 'rejected',
          reason: 'Synthetic administrative reason',
        });
        const states = await participantWorkStates(actor, item.registration.id);
        assert.equal(states[0].state, 'rejected');
        assert.equal(states[0].reason, 'Synthetic administrative reason');
        assert.equal(
          (await registrationReadiness(actor, item.registration.id))
            .technicalComplete,
          true,
        );
        assert.deepEqual(await persistent(item), snapshot);
      },
    );
    await t.test(
      'readiness distinguishes supported policy, readiness, window and receipt',
      async () => {
        const legacy = await setup({ enabled: false });
        let r = await registrationReadiness(actor, legacy.registration.id);
        assert.equal(r.submission.policySupported, false);
        assert.equal(r.submission.canSubmitNow, false);
        const closesAt = new Date(Date.now() + 1500).toISOString();
        const timed = await setup({ closesAt });
        r = await registrationReadiness(actor, timed.registration.id);
        assert.equal(r.submission.canSubmitNow, true);
        await delay(Math.max(0, Date.parse(closesAt) - Date.now() + 50));
        r = await registrationReadiness(actor, timed.registration.id);
        assert.equal(r.availability.window, 'closed');
        assert.equal(r.technicalComplete, true);
        assert.equal(r.submission.policySupported, true);
        assert.equal(r.submission.available, true);
        assert.equal(r.submission.canSubmitNow, false);
        const item = await setup({ complete: false });
        r = await registrationReadiness(actor, item.registration.id);
        assert.equal(r.submission.policySupported, true);
        assert.equal(r.submission.available, true);
        assert.equal(r.technicalComplete, false);
        assert.equal(r.submission.canSubmitNow, false);
        const ready = await setup();
        r = await registrationReadiness(actor, ready.registration.id);
        assert.equal(r.submission.canSubmitNow, true);
        assert.equal(r.submission.alreadySubmitted, false);
        await send(ready);
        r = await registrationReadiness(actor, ready.registration.id);
        assert.equal(r.submission.alreadySubmitted, true);
        assert.equal(r.submission.canSubmitNow, false);
        assert.equal(r.submission.available, false);
        const closed = await setup();
        await transitionEdition(
          base.admin,
          org,
          base.edition.contestId,
          closed.edition.id,
          { version: 1, status: 'archived' },
        );
        r = await registrationReadiness(actor, closed.registration.id);
        assert.equal(r.submission.policySupported, true);
        assert.equal(r.submission.canSubmitNow, false);
      },
    );
    await t.test(
      'receipt remains idempotent after deadline, archival and suspension without reopening anything',
      async () => {
        const closesAt = new Date(Date.now() + 1200).toISOString();
        const item = await setup({ closesAt });
        const body = await item.input();
        const receipt = await submitRegistration(
          actor,
          item.registration.id,
          body,
        );
        await delay(Math.max(0, Date.parse(closesAt) - Date.now() + 50));
        await transitionEdition(
          base.admin,
          org,
          base.edition.contestId,
          item.edition.id,
          { version: 1, status: 'archived' },
        );
        await owner.organization.update({
          where: { id: org },
          data: { status: 'suspended' },
        });
        assert.deepEqual(
          await submitRegistration(actor, item.registration.id, body),
          receipt,
        );
        assert.equal(
          (
            await GET(
              new Request('http://127.0.0.1:3100/', {
                headers: requestHeaders(participantCookie),
              }),
              {
                params: Promise.resolve({
                  registrationId: item.registration.id,
                }),
              },
            )
          ).status,
          200,
        );
        await owner.organization.update({
          where: { id: org },
          data: { status: 'active' },
        });
      },
    );
    assert.deepEqual(
      await owner.juryRelease.findUnique({
        where: { id: base.frozen.id },
        include: { works: { include: { photos: true } } },
      }),
      history,
    );
    assert.equal(
      await owner.registrationSubmission.count({
        where: { registrationId: base.registration.id },
      }),
      0,
    );
  } finally {
    await observer.end();
    // This suite enqueues an actual photo job; remove its FK before media cleanup.
    await owner.outboxEvent.deleteMany({
      where: { organizationId: org, type: 'photo.process' },
    });
    await owner.registrationSubmission.deleteMany({
      where: { organizationId: org },
    });
    await owner.registrationEvent.deleteMany({
      where: { organizationId: org },
    });
    await base.cleanup();
  }
});
