import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

test('migrations apply from empty database with separate runtime role', async () => {
  if (
    !process.env.ADMIN_DATABASE_URL ||
    !process.env.MIGRATION_DATABASE_URL ||
    !process.env.DATABASE_URL
  )
    throw new Error('Migration verification environment required');
  const admin = new Client({
    connectionString: process.env.ADMIN_DATABASE_URL,
  });
  await admin.connect();
  const name = `lumio_verify_${randomBytes(8).toString('hex')}`;
  assert.match(name, /^lumio_verify_[a-f0-9]{16}$/);
  await admin.query(`CREATE DATABASE ${name}`);
  const migrationUrl = new URL(process.env.MIGRATION_DATABASE_URL);
  migrationUrl.pathname = `/${name}`;
  const adminUrl = new URL(process.env.ADMIN_DATABASE_URL);
  adminUrl.pathname = `/${name}`;
  const schemaOwner = new Client({ connectionString: adminUrl.toString() });
  try {
    await schemaOwner.connect();
    await schemaOwner.query('ALTER SCHEMA public OWNER TO lumio_migrator');
    const result = spawnSync(
      process.execPath,
      [
        resolve('node_modules/prisma/build/index.js'),
        'migrate',
        'deploy',
        '--config',
        resolve('packages/database/prisma.config.ts'),
      ],
      {
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: migrationUrl.toString(),
        },
        encoding: 'utf8',
      },
    );
    assert.equal(result.status, 0, 'Migration failed on fresh database');
    const capability = await schemaOwner.query(`
      SELECT pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.provolatile, p.proconfig,
        has_function_privilege('lumio_worker',p.oid,'EXECUTE') AS worker_execute,
        has_function_privilege('lumio_app',p.oid,'EXECUTE') AS app_execute,
        EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
          WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE') AS public_execute
      FROM pg_proc p WHERE p.oid='public.photo_policy_context(text)'::regprocedure
    `);
    assert.deepEqual(capability.rows, [
      {
        owner: 'lumio_migrator',
        prosecdef: true,
        provolatile: 's',
        proconfig: ['search_path=pg_catalog, public'],
        worker_execute: true,
        app_execute: false,
        public_execute: false,
      },
    ]);
    const privileges = await schemaOwner.query(`SELECT
      has_table_privilege('lumio_worker','public.registration','SELECT') AS registration,
      has_table_privilege('lumio_worker','public.entry','SELECT') AS entry,
      has_table_privilege('lumio_worker','public.person','SELECT') AS person,
      has_schema_privilege('lumio_worker','public','CREATE') AS schema_create
    `);
    assert.deepEqual(privileges.rows, [
      {
        registration: false,
        entry: false,
        person: false,
        schema_create: false,
      },
    ]);
    const juryFunctions = await schemaOwner.query(`SELECT p.proname,
      pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.proconfig,
      has_function_privilege('lumio_app',p.oid,'EXECUTE') AS app_execute,
      has_function_privilege('lumio_worker',p.oid,'EXECUTE') AS worker_execute,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
        WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE') AS public_execute
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname IN ('jury_preparation_lock','jury_work_candidate',
        'jury_assign_section','jury_revoke_assignment','jury_preparation_candidates','jury_freeze_selection','guard_jury_role_conflict',
        'jury_calendar_lock','jury_calendar_save','jury_calendar_current','jury_invite_create','jury_invite_accept','jury_invite_revoke','own_jury_invitations')`);
    assert.equal(juryFunctions.rows.length, 14);
    for (const row of juryFunctions.rows) {
      assert.equal(row.owner, 'lumio_migrator');
      assert.equal(row.prosecdef, true);
      assert.deepEqual(row.proconfig, ['search_path=pg_catalog, public']);
      assert.equal(row.worker_execute, false);
      assert.equal(row.public_execute, false);
      assert.equal(
        row.app_execute,
        ![
          'jury_preparation_lock',
          'jury_work_candidate',
          'guard_jury_role_conflict',
          'jury_assign_section',
          'jury_calendar_lock',
          'jury_calendar_current',
        ].includes(row.proname),
      );
    }
    const juryTables =
      await schemaOwner.query(`SELECT relname,relrowsecurity,relforcerowsecurity,
      has_table_privilege('lumio_app',c.oid,'INSERT,UPDATE,DELETE') AS app_write,
      has_table_privilege('lumio_worker',c.oid,'SELECT') AS worker_read
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND relname IN ('jury_assignment','jury_release','jury_release_work','jury_release_photo','jury_invitation','jury_invitation_event','jury_calendar')`);
    assert.equal(juryTables.rows.length, 7);
    for (const row of juryTables.rows) {
      assert.equal(row.relrowsecurity, true);
      assert.equal(row.relforcerowsecurity, true);
      assert.equal(row.app_write, false);
      assert.equal(row.worker_read, false);
    }
    const runtimeUrl = new URL(process.env.DATABASE_URL);
    const imageFunctions =
      await schemaOwner.query(`SELECT p.proname, pg_get_userbyid(p.proowner) AS owner,
      p.prosecdef,p.proconfig,has_function_privilege('lumio_app',p.oid,'EXECUTE') AS app_execute,
      has_function_privilege('lumio_worker',p.oid,'EXECUTE') AS worker_execute,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE') AS public_execute
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
      AND p.proname IN ('jury_prepare_images','jury_image_jobs','jury_image_claim','jury_image_finish')`);
    assert.equal(imageFunctions.rows.length, 4);
    for (const row of imageFunctions.rows) {
      assert.equal(row.owner, 'lumio_migrator');
      assert.equal(row.prosecdef, true);
      assert.deepEqual(row.proconfig, ['search_path=pg_catalog, public']);
      assert.equal(row.public_execute, false);
      assert.equal(row.app_execute, row.proname === 'jury_prepare_images');
      assert.equal(row.worker_execute, row.proname !== 'jury_prepare_images');
    }
    const imagePrivileges =
      await schemaOwner.query(`SELECT c.relrowsecurity,c.relforcerowsecurity,
      has_table_privilege('lumio_worker',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS worker_access,
      has_table_privilege('lumio_app',c.oid,'INSERT,UPDATE,DELETE') AS app_write
      FROM pg_class c WHERE c.oid='public.jury_image'::regclass`);
    assert.deepEqual(imagePrivileges.rows, [
      {
        relrowsecurity: true,
        relforcerowsecurity: true,
        worker_access: false,
        app_write: false,
      },
    ]);
    runtimeUrl.pathname = `/${name}`;
    const accessFunctions =
      await schemaOwner.query(`SELECT p.proname,p.pronargs,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proconfig,
      has_function_privilege('lumio_app',p.oid,'EXECUTE') AS app_execute,
      has_function_privilege('lumio_worker',p.oid,'EXECUTE') AS worker_execute,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
      AND p.proname IN ('jury_record_session_mfa','jury_release_images','jury_release_plan','jury_release_confirm','jury_release_confirm_authenticated','jury_access_lock','jury_works','jury_image_context','jury_assignments')`);
    assert.equal(accessFunctions.rows.length, 10);
    for (const row of accessFunctions.rows) {
      assert.equal(row.owner, 'lumio_migrator');
      assert.equal(row.prosecdef, true);
      assert.deepEqual(row.proconfig, ['search_path=pg_catalog, public']);
      assert.equal(row.worker_execute, false);
      assert.equal(row.public_execute, false);
      assert.equal(
        row.app_execute,
        row.proname === 'jury_record_session_mfa'
          ? row.pronargs === 4
          : ![
              'jury_release_images',
              'jury_access_lock',
              'jury_release_confirm',
            ].includes(row.proname),
      );
    }
    const accessTables =
      await schemaOwner.query(`SELECT relname,relrowsecurity,relforcerowsecurity,
      has_table_privilege('lumio_app',c.oid,'INSERT,UPDATE,DELETE') AS app_write,
      has_table_privilege('lumio_worker',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS worker_access
      FROM pg_class c WHERE c.oid IN ('public.jury_session_mfa'::regclass,'public.jury_release_access'::regclass)`);
    assert.equal(accessTables.rows.length, 2);
    for (const row of accessTables.rows) {
      assert.equal(row.relrowsecurity, true);
      assert.equal(row.relforcerowsecurity, true);
      assert.equal(row.app_write, false);
      assert.equal(row.worker_access, false);
    }
    const votingFunctions =
      await schemaOwner.query(`SELECT p.proname,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proconfig,
      has_function_privilege('lumio_app',p.oid,'EXECUTE') AS app,
      has_function_privilege('lumio_worker',p.oid,'EXECUTE') AS worker,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
      AND p.proname IN ('jury_voting_admin_lock','jury_voting_confirm','jury_voting_activate','jury_vote_context','jury_vote_read','jury_vote_write')`);
    assert.equal(votingFunctions.rows.length, 6);
    for (const row of votingFunctions.rows) {
      assert.equal(row.owner, 'lumio_migrator');
      assert.equal(row.prosecdef, true);
      assert.deepEqual(row.proconfig, [
        'search_path=pg_catalog, public, pg_temp',
      ]);
      assert.equal(
        row.app,
        !['jury_voting_admin_lock', 'jury_vote_context'].includes(row.proname),
      );
      assert.equal(row.worker, false);
      assert.equal(row.public, false);
    }
    const votingTables =
      await schemaOwner.query(`SELECT c.relrowsecurity,c.relforcerowsecurity,
      has_table_privilege('lumio_app',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS app,
      has_table_privilege('lumio_worker',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS worker
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
      AND c.relname IN ('jury_voting_rules','jury_vote','jury_vote_command','jury_vote_event')`);
    assert.equal(votingTables.rows.length, 4);
    for (const row of votingTables.rows) {
      assert.equal(row.relrowsecurity, true);
      assert.equal(row.relforcerowsecurity, true);
      assert.equal(row.app, false);
      assert.equal(row.worker, false);
    }
    assert.equal(
      (
        await schemaOwner.query(
          'SELECT count(*)::int AS n FROM jury_voting_rules',
        )
      ).rows[0].n,
      0,
    );
    const history = await schemaOwner.query(
      'SELECT migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations',
    );
    const migrationRoot = resolve('packages/database/prisma/migrations');
    const migrationNames = readdirSync(migrationRoot).filter((n) =>
      /^\d{12}_/.test(n),
    );
    assert.equal(history.rows.length, migrationNames.length);
    for (const name of migrationNames) {
      const applied = history.rows.find((r) => r.migration_name === name);
      assert.ok(applied?.finished_at);
      assert.equal(applied.rolled_back_at, null);
      assert.equal(
        applied.checksum,
        createHash('sha256')
          .update(readFileSync(resolve(migrationRoot, name, 'migration.sql')))
          .digest('hex'),
      );
    }
    const runtime = new Client({ connectionString: runtimeUrl.toString() });
    await runtime.connect();
    try {
      assert.equal(
        (await runtime.query('SELECT count(*)::int AS n FROM organization'))
          .rows[0].n,
        0,
      );
      const tables = await runtime.query(
        "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'",
      );
      assert.ok(tables.rows[0].n >= 10);
    } finally {
      await runtime.end();
    }
  } finally {
    await schemaOwner.end();
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.end();
  }
});
