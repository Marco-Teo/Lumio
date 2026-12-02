import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { juryAccessFixture } from '../fixtures/jury-access';

test('outbox identity is immutable independently of platform permissions', async (t) => {
  const f = await juryAccessFixture({ processImages: false });
  const app = new Client({ connectionString: process.env.DATABASE_URL });
  const worker = new Client({
    connectionString: process.env.WORKER_DATABASE_URL,
  });
  const id = randomUUID();
  const linkedId = randomUUID();
  try {
    await app.connect();
    await worker.connect();
    await f.owner.platformRole.create({
      data: { userId: f.admin.id, role: 'super_admin' },
    });
    await f.owner.outboxEvent.create({
      data: { id, type: 'system.ping', payload: {}, status: 'cancelled' },
    });
    const original = await f.owner.outboxEvent.findUniqueOrThrow({
      where: { id },
    });
    await f.owner.outboxEvent.create({
      data: {
        id: linkedId,
        type: 'registration.submission-confirmed',
        organizationId: f.org,
        registrationId: f.registration.id,
        payload: { encryptedReceipt: 'synthetic' },
        status: 'cancelled',
      },
    });
    const linkedOriginal = await f.owner.outboxEvent.findUniqueOrThrow({
      where: { id: linkedId },
    });
    const transaction = async (
      client: Client,
      action: () => Promise<unknown>,
    ) => {
      await client.query('BEGIN');
      try {
        if (client === app) {
          await client.query(
            "SELECT set_config('app.user_id',$1,true),set_config('app.organization_id',$2,true)",
            [f.admin.id, f.org],
          );
          assert.equal(
            (
              await client.query(
                'SELECT public.is_platform_admin() AS permitted',
              )
            ).rows[0].permitted,
            true,
          );
        }
        return await action();
      } finally {
        await client.query('ROLLBACK');
      }
    };
    const immutable = (error: unknown) => {
      const e = error as { code?: string; message?: string };
      return (
        e.code === '23514' && e.message === 'OUTBOX_EVENT_IDENTITY_IMMUTABLE'
      );
    };
    await t.test(
      'platform UPDATE cannot convert ping into confirmation without a receipt',
      async () => {
        assert.equal(
          await f.owner.registrationSubmission.count({
            where: { registrationId: f.registration.id },
          }),
          0,
        );
        await assert.rejects(
          transaction(app, () =>
            app.query(
              'UPDATE public.outbox_event SET type=$1,"organizationId"=$2,"registrationId"=$3,payload=$4 WHERE id=$5',
              [
                'registration.submission-confirmed',
                f.org,
                f.registration.id,
                { encryptedReceipt: 'synthetic' },
                id,
              ],
            ),
          ),
          immutable,
        );
      },
    );
    for (const column of [
      'id',
      'type',
      'organizationId',
      'registrationId',
      'invitationId',
      'photoRevisionId',
      'admissionBatchId',
      'payload',
      'createdAt',
    ] as const) {
      await t.test(
        `${column} changes are rejected for app and worker before unrelated constraints`,
        async () => {
          const value =
            column === 'payload'
              ? { changed: true }
              : column === 'createdAt'
                ? new Date(0)
                : column === 'type'
                  ? 'registration.submission-confirmed'
                  : randomUUID();
          for (const client of [app, worker])
            await assert.rejects(
              transaction(client, () =>
                client.query(
                  `UPDATE public.outbox_event SET "${column}"=$1 WHERE id=$2`,
                  [value, id],
                ),
              ),
              immutable,
            );
        },
      );
    }
    await t.test(
      'delivery metadata and no-op identity assignments remain writable',
      async () => {
        for (const client of [app, worker])
          await transaction(client, async () => {
            for (const status of [
              'pending',
              'queued',
              'completed',
              'failed',
              'cancelled',
            ]) {
              const result = await client.query(
                'UPDATE public.outbox_event SET status=$1,attempts=attempts+1,"lastErrorCode"=$2,"updatedAt"=CURRENT_TIMESTAMP,"availableAt"=CURRENT_TIMESTAMP,id=id,payload=payload WHERE id=$3 RETURNING status,attempts',
                [status, status === 'failed' ? 'DELIVERY_FAILED' : null, id],
              );
              assert.equal(result.rowCount, 1);
              assert.equal(result.rows[0].status, status);
            }
          });
      },
    );
    await t.test(
      'non-null associations cannot be cleared and existing confirmations keep operational updates',
      async () => {
        for (const column of ['organizationId', 'registrationId'] as const)
          await assert.rejects(
            transaction(app, () =>
              app.query(
                `UPDATE public.outbox_event SET "${column}"=NULL WHERE id=$1`,
                [linkedId],
              ),
            ),
            immutable,
          );
        await transaction(worker, async () => {
          for (const status of [
            'pending',
            'queued',
            'failed',
            'pending',
            'completed',
          ]) {
            const result = await worker.query(
              'UPDATE public.outbox_event SET status=$1,attempts=attempts+1 WHERE id=$2 RETURNING status',
              [status, linkedId],
            );
            assert.equal(result.rows[0].status, status);
          }
        });
        const [properties] = await f.owner.$queryRaw<
          { checked: number }[]
        >`SELECT count(*)::int AS checked FROM pg_proc p WHERE p.oid='public.guard_outbox_event_identity()'::regprocedure AND NOT p.prosecdef AND pg_get_userbyid(p.proowner)='lumio_migrator' AND NOT has_function_privilege('lumio_app',p.oid,'EXECUTE') AND NOT has_function_privilege('lumio_worker',p.oid,'EXECUTE')`;
        assert.equal(properties.checked, 1);
      },
    );
    assert.deepEqual(
      await f.owner.outboxEvent.findUniqueOrThrow({ where: { id } }),
      original,
    );
    assert.deepEqual(
      await f.owner.outboxEvent.findUniqueOrThrow({ where: { id: linkedId } }),
      linkedOriginal,
    );
  } finally {
    await app.end();
    await worker.end();
    await f.owner.outboxEvent.deleteMany({
      where: { id: { in: [id, linkedId] } },
    });
    await f.owner.platformRole.deleteMany({ where: { userId: f.admin.id } });
    await f.cleanup();
  }
});
