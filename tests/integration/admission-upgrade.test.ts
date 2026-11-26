import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { emptyEdition } from '../../apps/web/src/lib/competitions';
import { workReviewsSchema } from '../../apps/web/src/lib/admissions';

test('migration 22 preserves a populated manifest and gates new freezes on prewarmed connections', async () => {
  const admin = new Client({
    connectionString: process.env.ADMIN_DATABASE_URL,
  });
  await admin.connect();
  const name = `lumio_verify_${randomBytes(8).toString('hex')}`;
  assert.match(name, /^lumio_verify_[a-f0-9]{16}$/);
  await admin.query(`CREATE DATABASE ${name}`);
  const rootUrl = new URL(process.env.ADMIN_DATABASE_URL!);
  rootUrl.pathname = `/${name}`;
  const root = new Client({ connectionString: rootUrl.toString() });
  const migrationUrl = new URL(process.env.MIGRATION_DATABASE_URL!);
  migrationUrl.pathname = `/${name}`;
  const db = new Client({ connectionString: migrationUrl.toString() });
  try {
    await root.connect();
    await root.query('ALTER SCHEMA public OWNER TO lumio_migrator');
    await db.connect();
    const folder = resolve('packages/database/prisma/migrations');
    const migrations = (await readdir(folder))
      .filter((n) => /^\d/.test(n))
      .sort();
    for (const migration of migrations.filter(
      (n) => n < '202611250022_work_admission',
    ))
      await db.query(
        await readFile(resolve(folder, migration, 'migration.sql'), 'utf8'),
      );
    const user = randomUUID(),
      org = randomUUID(),
      contest = randomUUID();
    await db.query(
      'INSERT INTO "user"(id,name,email,"emailVerified","twoFactorEnabled","updatedAt") VALUES($1,$2,$3,true,true,CURRENT_TIMESTAMP)',
      [user, 'Synthetic upgrade', `${user}@example.invalid`],
    );
    let person = (
      await db.query('SELECT id FROM person WHERE "userId"=$1', [user])
    ).rows[0]?.id as string | undefined;
    if (!person) {
      person = randomUUID();
      await db.query('INSERT INTO person(id,"userId") VALUES($1,$2)', [
        person,
        user,
      ]);
    }
    await db.query(
      'INSERT INTO organization(id,name,slug,"contactEmail") VALUES($1,$2,$3,$4)',
      [org, 'Synthetic upgrade', `upgrade-${org}`, 'upgrade@example.invalid'],
    );
    await db.query(
      'INSERT INTO organization_membership(id,"organizationId","userId",role) VALUES($1,$2,$3,$4)',
      [randomUUID(), org, user, 'admin'],
    );
    await db.query(
      'INSERT INTO contest(id,"organizationId",name,slug) VALUES($1,$2,$3,$4)',
      [contest, org, 'Synthetic contest', 'upgrade'],
    );
    await db.query(
      "SELECT set_config('app.user_id',$1,false),set_config('app.organization_id',$2,false)",
      [user, org],
    );
    async function seed(slug: string) {
      const edition = randomUUID(),
        registration = randomUUID(),
        entry = randomUUID(),
        photo = randomUUID(),
        revision = randomUUID();
      const config = {
        ...emptyEdition('Synthetic upgrade', slug, '2026'),
        closesAt: new Date(Date.now() - 86400000).toISOString(),
        sections: [
          {
            code: 'S',
            name: 'Single',
            type: 'single',
            minImages: 1,
            maxImages: 1,
            feeCents: 0,
            description: '',
            theme: '',
            specificRules: '',
          },
        ],
      };
      await db.query(
        'INSERT INTO edition(id,"organizationId","contestId",name,slug,identifier,status,"publishedAt") VALUES($1,$2,$3,$4,$5,$6,$7,CURRENT_TIMESTAMP)',
        [edition, org, contest, config.name, slug, '2026', 'published'],
      );
      await db.query(
        'INSERT INTO section(id,"organizationId","editionId",name,code,description,theme,type,"minImages","maxImages","feeCents","specificRules",position) VALUES($1,$2,$3,$4,$5,$6,$6,$7,1,1,0,$6,0)',
        [randomUUID(), org, edition, 'Single', 'S', '', 'single'],
      );
      await db.query(
        'INSERT INTO edition_revision(id,"organizationId","editionId",version,configuration,"actorUserId") VALUES($1,$2,$3,1,$4::jsonb,$5)',
        [randomUUID(), org, edition, JSON.stringify(config), user],
      );
      await db.query(
        'INSERT INTO registration(id,"organizationId","editionId","editionVersion","personId","profileSnapshot","configurationSnapshot",status,"organizationName","contestName","contactEmail") VALUES($1,$2,$3,1,$4,$5::jsonb,$6::jsonb,$7,$8,$8,$9)',
        [
          registration,
          org,
          edition,
          person,
          '{}',
          JSON.stringify(config),
          'entries_incomplete',
          'Synthetic',
          'upgrade@example.invalid',
        ],
      );
      await db.query(
        'INSERT INTO entry(id,"organizationId","registrationId","sectionCode",title,"anonymousCode") VALUES($1,$2,$3,$4,$5,$6)',
        [
          entry,
          org,
          registration,
          'S',
          'Synthetic historical work',
          randomUUID(),
        ],
      );
      await db.query(
        'INSERT INTO photo(id,"organizationId","registrationId","entryId",position,"currentRevision") VALUES($1,$2,$3,$4,1,1)',
        [photo, org, registration, entry],
      );
      await db.query(
        'INSERT INTO photo_revision(id,"organizationId","registrationId","photoId",number,"storageKey",sha256,bytes,rules) VALUES($1,$2,$3,$4,1,$5,$6,100,$7::jsonb)',
        [
          revision,
          org,
          registration,
          photo,
          `${org}/original/${revision}`,
          'a'.repeat(64),
          JSON.stringify(config.imageRules),
        ],
      );
      await db.query(
        'INSERT INTO photo_processing("revisionId","organizationId","registrationId",status,"previewKey",width,height,format) VALUES($1,$2,$3,$4,$5,100,100,$6)',
        [
          revision,
          org,
          registration,
          'ready',
          `${org}/preview/${revision}`,
          'jpeg',
        ],
      );
      return { edition, registration, entry, revision };
    }
    const historical = await seed('historical'),
      future = await seed('future');
    const selected = (
      await db.query('SELECT jury_preparation_candidates($1,$2,1) AS items', [
        org,
        historical.edition,
      ])
    ).rows[0].items;
    const selection = (items: typeof selected) =>
      items.map(
        ({
          entryId,
          entryVersion,
          photos,
        }: {
          entryId: string;
          entryVersion: number;
          photos: unknown;
        }) => ({ entryId, entryVersion, photos }),
      );
    await db.query('SELECT jury_freeze_selection($1,$2,1,$3::jsonb)', [
      org,
      historical.edition,
      JSON.stringify(selection(selected)),
    ]);
    const futureSelection = (
      await db.query('SELECT jury_preparation_candidates($1,$2,1) AS items', [
        org,
        future.edition,
      ])
    ).rows[0].items;
    const ping = randomUUID();
    await db.query(
      'INSERT INTO outbox_event(id,type,payload) VALUES($1,$2,$3::jsonb)',
      [ping, 'system.ping', '{}'],
    );
    const tables = [
      'jury_release',
      'jury_release_work',
      'jury_release_photo',
      'photo_revision',
      'edition_revision',
      'registration',
    ];
    const before = [];
    for (const table of tables)
      before.push(
        await db.query(
          `SELECT to_jsonb(t) AS item FROM ${table} t ORDER BY to_jsonb(t)::text`,
        ),
      );
    await db.query(
      await readFile(
        resolve(folder, '202611250022_work_admission', 'migration.sql'),
        'utf8',
      ),
    );
    for (const [i, table] of tables.entries())
      assert.deepEqual(
        (
          await db.query(
            `SELECT to_jsonb(t) AS item FROM ${table} t ORDER BY to_jsonb(t)::text`,
          )
        ).rows,
        before[i].rows,
        table,
      );
    assert.equal(
      (await db.query('SELECT count(*)::integer AS n FROM work_decision'))
        .rows[0].n,
      0,
    );
    const historicalReview = workReviewsSchema.parse(
      (
        await db.query('SELECT admission_works($1,$2,0,$3,NULL) AS items', [
          org,
          historical.edition,
          'pending',
        ])
      ).rows[0].items,
    );
    assert.equal(historicalReview.counts.pending, 0);
    assert.equal(historicalReview.counts.historicalFrozen, 1);
    assert.deepEqual(historicalReview.items, []);
    assert.equal(
      (
        await db.query('SELECT jury_prepare_images($1,$2,1,false) AS n', [
          org,
          historical.edition,
        ])
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await db.query(
          'SELECT status,"availableAt" IS NOT NULL AS available FROM outbox_event WHERE id=$1',
          [ping],
        )
      ).rows[0].available,
      true,
    );
    assert.deepEqual(
      (
        await db.query('SELECT jury_preparation_candidates($1,$2,1) AS items', [
          org,
          future.edition,
        ])
      ).rows[0].items,
      [],
    );
    await assert.rejects(
      db.query('SELECT jury_freeze_selection($1,$2,1,$3::jsonb)', [
        org,
        future.edition,
        JSON.stringify(selection(futureSelection)),
      ]),
      /JURY_SELECTION_CHANGED/,
    );
    // Migration 23 changes read projections only, even on populated pre-22 history.
    const tableNames = (
      await db.query(
        "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
      )
    ).rows.map((r: { tablename: string }) => r.tablename);
    const contents = [];
    for (const table of tableNames)
      contents.push(
        (
          await db.query(
            `SELECT to_jsonb(t)::text AS row FROM "${table}" t ORDER BY to_jsonb(t)::text`,
          )
        ).rows,
      );
    const columns = (
      await db.query(
        "SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position",
      )
    ).rows;
    await db.query(
      await readFile(
        resolve(
          folder,
          '202611260023_admission_notification_projection',
          'migration.sql',
        ),
        'utf8',
      ),
    );
    assert.deepEqual(
      (
        await db.query(
          "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
        )
      ).rows.map((r: { tablename: string }) => r.tablename),
      tableNames,
    );
    assert.deepEqual(
      (
        await db.query(
          "SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position",
        )
      ).rows,
      columns,
    );
    for (const [i, table] of tableNames.entries())
      assert.deepEqual(
        (
          await db.query(
            `SELECT to_jsonb(t)::text AS row FROM "${table}" t ORDER BY to_jsonb(t)::text`,
          )
        ).rows,
        contents[i],
        table,
      );
    const projected = (
      await db.query('SELECT admission_current_notifications(NULL,0) AS feed')
    ).rows[0].feed;
    assert.equal(projected.total, 0);
    assert.equal(projected.unread, 0);
  } finally {
    await db.end();
    await root.end();
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.end();
  }
});
