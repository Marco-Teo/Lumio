import '../../scripts/testing/preflight';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  saveContestCover,
  administrativeCover,
  visibleCover,
} from '../../apps/web/src/server/competitions/cover';
import { createDatabase } from '@lumio/database';
import { database } from '../../apps/web/src/server/database';
import { withOrganization } from '../../apps/web/src/server/tenancy';
import {
  saveContest,
  saveEdition,
  transitionEdition,
  listCompetitions,
  organizationMemberships,
} from '../../apps/web/src/server/competitions';
import { emptyEdition } from '../../apps/web/src/lib/competitions';
import { canProposeDraftInvitation } from '../../apps/web/src/lib/jury-draft-invitations';
import { mandates } from '../../apps/web/src/server/competitions/section-mandates';
import { freeSubmissionPolicyId } from '../../apps/web/src/lib/registration-submission';
import { fiafPhotoPolicyId } from '../../apps/web/src/lib/fiaf-photo-policy';
import { regulatoryCatalog } from '../../apps/web/src/lib/regulatory-profiles';

if (!process.env.MIGRATION_DATABASE_URL || !process.env.WORKER_DATABASE_URL)
  throw new Error('Competition database environment required');
const owner = createDatabase(process.env.MIGRATION_DATABASE_URL);
const runtime = database();
const worker = createDatabase(process.env.WORKER_DATABASE_URL);
const suffix = randomBytes(8).toString('hex');
const actor = {
  id: `contest-admin-${suffix}`,
  emailVerified: true,
  twoFactorEnabled: true,
};
const orgA = `contest-a-${suffix}`,
  orgB = `contest-b-${suffix}`;
after(async () => {
  const where = { organizationId: { in: [orgA, orgB] } };
  await owner.auditEvent.deleteMany({ where });
  await owner.section.deleteMany({ where });
  await owner.editionRevision.deleteMany({ where });
  await owner.edition.deleteMany({ where });
  await owner.contest.deleteMany({ where });
  await owner.organizationMembership.deleteMany({ where });
  await owner.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
  await owner.person.deleteMany({ where: { userId: actor.id } });
  await owner.user.deleteMany({ where: { id: actor.id } });
  await Promise.all([
    owner.$disconnect(),
    runtime.$disconnect(),
    worker.$disconnect(),
  ]);
});

test('competition lifecycle, tenant isolation and immutable revisions', async (t) => {
  await owner.user.create({
    data: {
      ...actor,
      email: `${actor.id}@example.invalid`,
      name: 'Synthetic organizer',
    },
  });
  for (const id of [orgA, orgB])
    await owner.organization.create({
      data: {
        id,
        name: id,
        slug: id,
        contactEmail: 'organizer@example.invalid',
      },
    });
  await owner.organizationMembership.create({
    data: { organizationId: orgA, userId: actor.id },
  });
  await owner.contest.create({
    data: {
      organizationId: orgB,
      name: 'Concorso di un altro tenant',
      slug: 'concorso',
      description: '',
    },
  });
  let contestId = '',
    editionId = '';
  const draft = emptyEdition('Edizione 2027', 'edizione-2027', '2027');
  await t.test(
    'discovery exposes only own memberships and MFA is required',
    async () => {
      assert.deepEqual(
        (await organizationMemberships(actor.id)).map((org) => org.id),
        [orgA],
      );
      await assert.rejects(
        listCompetitions({ ...actor, twoFactorEnabled: false }, orgA),
        /due fattori/,
      );
      await assert.rejects(
        listCompetitions({ ...actor, emailVerified: false }, orgA),
      );
      await assert.rejects(listCompetitions(actor, orgB));
      assert.equal(await runtime.contest.count(), 0);
    },
  );
  await t.test(
    'legacy photo rules remain readable but cannot be saved or published',
    async () => {
      const contest = await saveContest(actor, orgA, {
        name: 'Legacy contest',
        slug: 'legacy',
        description: '',
      });
      const legacy = {
        ...draft,
        imageRules: { ...draft.imageRules, maxBytes: 100_000_000 },
      };
      const edition = await owner.edition.create({
        data: {
          organizationId: orgA,
          contestId: contest.id,
          name: draft.name,
          slug: 'legacy',
          identifier: 'legacy',
        },
      });
      await owner.editionRevision.create({
        data: {
          organizationId: orgA,
          editionId: edition.id,
          version: edition.version,
          configuration: legacy,
          actorUserId: actor.id,
        },
      });
      const rows = await listCompetitions(actor, orgA);
      assert.ok(rows.contests.some((row) => row.id === contest.id));
      await assert.rejects(
        saveEdition(actor, orgA, contest.id, { configuration: legacy }),
        /25 MiB/,
      );
      await assert.rejects(
        saveEdition(
          actor,
          orgA,
          contest.id,
          { version: edition.version, configuration: legacy },
          edition.id,
        ),
        /25 MiB/,
      );
      await assert.rejects(
        transitionEdition(actor, orgA, contest.id, edition.id, {
          version: edition.version,
          status: 'published',
        }),
        /25 MiB/,
      );
      assert.deepEqual(
        (
          await owner.editionRevision.findFirstOrThrow({
            where: { editionId: edition.id },
          })
        ).configuration,
        legacy,
      );
      assert.equal(
        (await owner.edition.findUniqueOrThrow({ where: { id: edition.id } }))
          .status,
        'draft',
      );
      await owner.auditEvent.deleteMany({
        where: { organizationId: orgA, entityId: contest.id },
      });
      await owner.editionRevision.deleteMany({
        where: { editionId: edition.id },
      });
      await owner.edition.delete({ where: { id: edition.id } });
      await owner.contest.delete({ where: { id: contest.id } });
    },
  );
  await t.test(
    'creates multiple editions and scopes slugs to their parent',
    async () => {
      const contest = await saveContest(actor, orgA, {
        name: 'Concorso permanente',
        slug: 'concorso',
        description: '',
      });
      contestId = contest.id;
      const edition = await saveEdition(actor, orgA, contestId, {
        configuration: draft,
      });
      editionId = edition.id;
      await saveEdition(actor, orgA, contestId, {
        configuration: {
          ...draft,
          name: 'Edizione 2028',
          slug: 'edizione-2028',
          identifier: '2028',
        },
      });
      await assert.rejects(
        saveContest(actor, orgA, {
          name: 'Duplicato',
          slug: 'concorso',
          description: '',
        }),
      );
      await assert.rejects(
        saveEdition(actor, orgB, contestId, { configuration: draft }),
      );
      // Even a trusted migrator cannot form a cross-tenant parent relationship.
      await assert.rejects(
        owner.edition.create({
          data: {
            organizationId: orgB,
            contestId,
            name: 'Invalid',
            slug: 'invalid',
            identifier: '2027',
          },
        }),
      );
    },
  );
  await t.test(
    'cover is optional, protected in draft and never embedded in list responses',
    async () => {
      await assert.rejects(visibleCover(contestId));
      const bytes = readFileSync(
        new URL('../fixtures/contest-cover.png', import.meta.url),
      );
      await assert.rejects(
        saveContestCover(
          { ...actor, twoFactorEnabled: false },
          orgA,
          contestId,
          bytes,
        ),
      );
      await assert.rejects(saveContestCover(actor, orgB, contestId, bytes));
      const result = await saveContestCover(actor, orgA, contestId, bytes);
      assert.match(result.coverVersion ?? '', /^[a-f0-9]{64}$/);
      const cover = await administrativeCover(actor, orgA, contestId);
      assert.equal(Buffer.from(cover.data).subarray(0, 4).toString(), 'RIFF');
      await assert.rejects(visibleCover(contestId));
      const list = await listCompetitions(actor, orgA);
      assert.equal('coverData' in list.contests[0], false);
    },
  );
  await t.test(
    'rejects incomplete publication without changing status or audit',
    async () => {
      const count = await owner.auditEvent.count({
        where: { organizationId: orgA },
      });
      await assert.rejects(
        transitionEdition(actor, orgA, contestId, editionId, {
          version: 1,
          status: 'published',
        }),
        /regolamento/,
      );
      assert.equal(
        (await owner.edition.findUniqueOrThrow({ where: { id: editionId } }))
          .status,
        'draft',
      );
      assert.equal(
        await owner.auditEvent.count({ where: { organizationId: orgA } }),
        count,
      );
    },
  );
  const complete = {
    ...draft,
    description: 'Edizione di prova',
    opensAt: '2027-01-01T10:00:00.000Z',
    closesAt: '2027-02-01T10:00:00.000Z',
    juryAt: '2027-03-01T10:00:00.000Z',
    awardsAt: '2027-04-01T10:00:00.000Z',
    regulations: 'Regolamento versione 2',
    privacy: 'Informativa versione 2',
    sections: [
      {
        name: 'Portfolio',
        code: 'P',
        description: 'Racconto fotografico',
        theme: 'Libero',
        type: 'portfolio' as const,
        minImages: 3,
        maxImages: 8,
        feeCents: 0,
        specificRules: '',
      },
    ],
  };
  await t.test(
    'concurrent saves preserve one winner and all prior snapshots',
    async () => {
      const results = await Promise.allSettled([
        saveEdition(
          actor,
          orgA,
          contestId,
          { version: 1, configuration: complete },
          editionId,
        ),
        saveEdition(
          actor,
          orgA,
          contestId,
          { version: 1, configuration: complete },
          editionId,
        ),
      ]);
      assert.equal(
        results.filter((result) => result.status === 'fulfilled').length,
        1,
      );
      const revisions = await owner.editionRevision.findMany({
        where: { editionId },
        orderBy: { version: 'asc' },
      });
      assert.equal(revisions.length, 2);
      assert.deepEqual(revisions[0].configuration, draft);
      assert.deepEqual(revisions[1].configuration, complete);
      const sections = await owner.section.findMany({ where: { editionId } });
      assert.equal(sections[0].type, 'portfolio');
      assert.equal(sections[0].position, 0);
    },
  );
  await t.test(
    'database isolates rows and refuses forged revision authors',
    async () => {
      await withOrganization(actor.id, orgA, async (tx) => {
        assert.equal((await tx.contest.findMany()).length, 1);
        assert.equal(await tx.edition.count(), 2);
        await assert.rejects(
          tx.editionRevision.updateMany({ data: { version: 100 } }),
        );
      });
      await assert.rejects(
        withOrganization(actor.id, orgA, (tx) =>
          tx.editionRevision.create({
            data: {
              organizationId: orgA,
              editionId,
              version: 99,
              configuration: draft,
              actorUserId: 'demo-user-b',
            },
          }),
        ),
      );
      await assert.rejects(worker.contest.findMany());
      await assert.rejects(
        owner.section.create({
          data: {
            ...complete.sections[0],
            organizationId: orgB,
            editionId,
            position: 0,
          },
        }),
      );
      await runtime.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
        await tx.$executeRaw`SELECT set_config('app.organization_id',${orgB},true)`;
        assert.equal(await tx.contest.count(), 0);
      });
    },
  );
  await t.test(
    'publication freezes configuration and permits only archival',
    async () => {
      await transitionEdition(actor, orgA, contestId, editionId, {
        version: 2,
        status: 'published',
      });
      assert.ok((await visibleCover(contestId)).data.length > 0);
      const withSubmission = {
        ...complete,
        submissionPolicy: { id: freeSubmissionPolicyId },
      };
      await assert.rejects(
        saveEdition(
          actor,
          orgA,
          contestId,
          { version: 2, configuration: withSubmission },
          editionId,
        ),
        { status: 409 },
      );
      const saved = await owner.editionRevision.findFirstOrThrow({
        where: { editionId, version: 2 },
      });
      assert.equal(
        Object.hasOwn(saved.configuration as object, 'submissionPolicy'),
        false,
      );
      for (const incompatible of [
        { paymentMode: 'manual' },
        { regulatoryProfile: { id: regulatoryCatalog.profiles[0].id } },
      ]) {
        await assert.rejects(
          saveEdition(actor, orgA, contestId, {
            configuration: { ...withSubmission, ...incompatible },
          }),
          { name: 'ZodError', message: /submissionPolicy/ },
        );
      }
      await assert.rejects(
        saveEdition(
          actor,
          orgA,
          contestId,
          { version: 2, configuration: complete },
          editionId,
        ),
        /modificabile/,
      );
      await assert.rejects(
        withOrganization(actor.id, orgA, (tx) =>
          tx.section.deleteMany({ where: { editionId } }),
        ),
      );
      await assert.rejects(
        withOrganization(actor.id, orgA, (tx) =>
          tx.edition.update({
            where: { id: editionId },
            data: { name: 'Changed' },
          }),
        ),
      );
      await transitionEdition(actor, orgA, contestId, editionId, {
        version: 2,
        status: 'archived',
      });
      await assert.rejects(
        transitionEdition(actor, orgA, contestId, editionId, {
          version: 2,
          status: 'published',
        }),
      );
      assert.ok(
        await owner.auditEvent.count({
          where: { organizationId: orgA, action: 'edition.published' },
        }),
      );
    },
  );
  await t.test(
    'save racing publication cannot publish an obsolete version',
    async () => {
      const parallel = await saveEdition(actor, orgA, contestId, {
        configuration: { ...complete, slug: 'concurrent-edition' },
      });
      const parallelKeys = mandates
        .parse(
          (
            await owner.editionRevision.findFirstOrThrow({
              where: { editionId: parallel.id },
            })
          ).sectionMandates,
        )
        .map((m) => m.key);
      const results = await Promise.allSettled([
        saveEdition(
          actor,
          orgA,
          contestId,
          {
            version: 1,
            sectionKeys: parallelKeys,
            configuration: {
              ...complete,
              slug: 'concurrent-edition',
              regulations: 'Updated before publication',
            },
          },
          parallel.id,
        ),
        transitionEdition(actor, orgA, contestId, parallel.id, {
          version: 1,
          status: 'published',
        }),
      ]);
      assert.equal(
        results.filter((result) => result.status === 'fulfilled').length,
        1,
      );
      const saved = await owner.edition.findUniqueOrThrow({
        where: { id: parallel.id },
      });
      assert.ok(
        (saved.status === 'draft' && saved.version === 2) ||
          (saved.status === 'published' && saved.version === 1),
      );
    },
  );
  await t.test(
    'profile associations use existing revisions, permissions and publication guards',
    async () => {
      for (const profile of regulatoryCatalog.profiles) {
        const configuration = {
          ...complete,
          slug: `profile-${profile.target}`,
          regulatoryProfile: { id: profile.id },
          regulatorySections: {
            profileId: profile.id,
            sections: [
              {
                sectionCode: 'P',
                sectionType: 'PORTFOLIO',
                themeCode: 'PA',
                category: 'TRAD',
              },
            ],
          },
        };
        const edition = await saveEdition(actor, orgA, contestId, {
          configuration,
        });
        const read = async () =>
          (
            await owner.editionRevision.findMany({
              where: { editionId: edition.id },
              orderBy: { version: 'asc' },
            })
          ).map((row) => row.configuration);
        assert.deepEqual(await read(), [configuration]);
        assert.equal(
          (
            await owner.editionRevision.findFirstOrThrow({
              where: { editionId: edition.id, version: 1 },
            })
          ).sectionMandates,
          null,
        );
        await assert.rejects(
          saveEdition(
            actor,
            orgB,
            contestId,
            { version: 1, configuration },
            edition.id,
          ),
        );
        await assert.rejects(
          saveEdition(
            { ...actor, twoFactorEnabled: false },
            orgA,
            contestId,
            { version: 1, configuration },
            edition.id,
          ),
        );
        await assert.rejects(
          saveEdition(
            actor,
            orgA,
            contestId,
            { version: 9, configuration },
            edition.id,
          ),
          /cambiata/,
        );
        await assert.rejects(
          saveEdition(
            actor,
            orgA,
            contestId,
            {
              version: 1,
              configuration: {
                ...configuration,
                regulatoryProfile: { id: 'invented' },
              },
            },
            edition.id,
          ),
          /profilo normativo/,
        );
        const { regulatoryProfile, regulatorySections, ...independent } =
          configuration;
        assert.equal(regulatoryProfile.id, profile.id);
        assert.equal(regulatorySections.sections[0].sectionCode, 'P');
        for (const invalid of [
          {
            ...configuration,
            regulatorySections: {
              ...regulatorySections,
              profileId: 'invented',
            },
          },
          {
            ...configuration,
            regulatorySections: {
              ...regulatorySections,
              sections: [
                { ...regulatorySections.sections[0], sectionType: 'invented' },
              ],
            },
          },
          { ...configuration, sections: [] },
          {
            ...configuration,
            sections: [{ ...configuration.sections[0], code: 'RENAMED' }],
          },
          { ...configuration, regulatoryProfile: undefined },
        ])
          await assert.rejects(
            saveEdition(
              actor,
              orgA,
              contestId,
              { version: 1, configuration: invalid },
              edition.id,
            ),
          );
        await saveEdition(
          actor,
          orgA,
          contestId,
          { version: 1, configuration: independent },
          edition.id,
        );
        const alternative = {
          ...configuration,
          regulatorySections: {
            ...regulatorySections,
            sections: [{ ...regulatorySections.sections[0], themeCode: 'LB' }],
          },
        };
        const candidates = [configuration, alternative];
        const concurrent = await Promise.allSettled(
          candidates.map((candidate) =>
            saveEdition(
              actor,
              orgA,
              contestId,
              { version: 2, configuration: candidate },
              edition.id,
            ),
          ),
        );
        assert.equal(
          concurrent.filter((result) => result.status === 'fulfilled').length,
          1,
        );
        const rejected = concurrent.find(
          (result) => result.status === 'rejected',
        );
        assert.ok(
          rejected?.status === 'rejected' && rejected.reason.status === 409,
        );
        const winningConfiguration =
          candidates[
            concurrent.findIndex((result) => result.status === 'fulfilled')
          ];
        const before = await read();
        assert.deepEqual(before, [
          configuration,
          independent,
          winningConfiguration,
        ]);
        // Existing incomplete drafts still save, but cannot publish until corrected.
        const auditCount = await owner.auditEvent.count({
          where: { entityId: edition.id },
        });
        await assert.rejects(
          transitionEdition(actor, orgA, contestId, edition.id, {
            version: 3,
            status: 'published',
          }),
          /Portfolio/,
        );
        const blocked = await owner.edition.findUniqueOrThrow({
          where: { id: edition.id },
        });
        assert.equal(blocked.status, 'draft');
        assert.equal(blocked.version, 3);
        assert.equal(blocked.publishedAt, null);
        assert.equal(
          await owner.auditEvent.count({ where: { entityId: edition.id } }),
          auditCount,
        );
        assert.deepEqual(await read(), before);
        const corrected = {
          ...winningConfiguration,
          regulatoryPhotoPolicy: {
            id: fiafPhotoPolicyId,
            profileId: profile.id,
          },
          sections: winningConfiguration.sections.map((section) => ({
            ...section,
            minImages: 8,
            maxImages: 12,
          })),
        };
        await saveEdition(
          actor,
          orgA,
          contestId,
          { version: 3, configuration: corrected },
          edition.id,
        );
        await transitionEdition(actor, orgA, contestId, edition.id, {
          version: 4,
          status: 'published',
        });
        await assert.rejects(
          saveEdition(
            actor,
            orgA,
            contestId,
            { version: 3, configuration: independent },
            edition.id,
          ),
          /modificabile/,
        );
        assert.deepEqual(await read(), [...before, corrected]);
        const listed = await listCompetitions(actor, orgA);
        assert.deepEqual(
          listed.contests
            .find((contest) => contest.id === contestId)
            ?.editions.find((row) => row.id === edition.id)?.revisions[0]
            .configuration,
          corrected,
        );
      }
    },
  );
  await t.test(
    'draft mandates follow explicit lineage across immutable revisions',
    async () => {
      const config = {
        ...complete,
        slug: 'mandates',
        identifier: 'mandates',
        sections: [
          complete.sections[0],
          { ...complete.sections[0], code: 'Q' },
        ],
      };
      const legacy = await owner.edition.create({
        data: {
          organizationId: orgA,
          contestId,
          name: config.name,
          slug: config.slug,
          identifier: config.identifier,
        },
      });
      const id = legacy.id;
      await owner.editionRevision.create({
        data: {
          organizationId: orgA,
          editionId: id,
          version: 1,
          configuration: config,
          actorUserId: actor.id,
        },
      });
      const read = async (version: number) =>
        owner.editionRevision.findFirstOrThrow({
          where: { editionId: id, version },
        });
      const save = (
        version: number,
        configuration: typeof config,
        sectionKeys?: (string | null)[],
      ) =>
        saveEdition(
          actor,
          orgA,
          contestId,
          { version, configuration, sectionKeys },
          id,
        );
      await save(1, config);
      const original = mandates.parse((await read(2)).sectionMandates);
      const [a, b] = original.map((m) => m.key);
      assert.notEqual(a, b);
      await save(2, config, [a, b]);
      assert.deepEqual((await read(3)).sectionMandates, original);
      const reordered = {
        ...config,
        sections: [
          config.sections[1],
          {
            ...config.sections[0],
            name: 'Nuovo nome',
            code: 'Z',
            description: 'Illustrazione',
          },
        ],
      };
      await save(3, reordered, [b, a]);
      const scope = { organizationId: orgA, editionId: id, sections: original };
      // Contract only: no invitation response is written by these saves.
      const matches = async (version: number) =>
        canProposeDraftInvitation('accepted', scope, {
          ...scope,
          sections: mandates.parse((await read(version)).sectionMandates),
        });
      assert.equal(await matches(4), true);
      await save(
        4,
        {
          ...config,
          sections: [
            { ...config.sections[0], theme: 'Altro' },
            config.sections[1],
          ],
        },
        [a, b],
      );
      assert.equal(await matches(5), false);
      await save(5, config, [a, b]);
      assert.equal(await matches(6), false);
      assert.deepEqual((await read(6)).sectionMandates, [
        { key: a, revision: 3 },
        original[1],
      ]);
      await save(6, config, [null, b]);
      const current = mandates.parse((await read(7)).sectionMandates);
      assert.notEqual(current[0].key, a);
      assert.equal(current[0].revision, 1);
      assert.deepEqual(current[1], original[1]);
      const other = await saveEdition(actor, orgA, contestId, {
        configuration: {
          ...config,
          slug: 'different',
          identifier: 'different',
        },
      });
      const foreign = mandates.parse(
        (
          await owner.editionRevision.findFirstOrThrow({
            where: { editionId: other.id },
          })
        ).sectionMandates,
      )[0].key;
      for (const keys of [
        [b, b],
        [a, b],
        [foreign, b],
      ])
        await assert.rejects(save(7, config, keys), /Riferimenti/);
      await assert.rejects(save(6, config, [null, b]), /modificabile/);
      await assert.rejects(
        saveEdition(
          actor,
          orgB,
          contestId,
          { version: 7, configuration: config, sectionKeys: [null, b] },
          id,
        ),
        { status: 404 },
      );
      const valid = current.map((m) => m.key);
      await assert.rejects(
        saveEdition(
          actor,
          orgA,
          contestId,
          {
            version: 7,
            configuration: config,
            sectionKeys: valid,
            sectionMandates: original,
          },
          id,
        ),
        { name: 'ZodError' },
      );
      // Duplicate slug fails after validation. The transaction must leave version 7 intact.
      await assert.rejects(save(7, { ...config, slug: 'different' }, valid), {
        code: 'P2002',
      });
      assert.equal(
        await owner.editionRevision.count({ where: { editionId: id } }),
        7,
      );
      assert.equal((await read(1)).sectionMandates, null);
      assert.deepEqual((await read(2)).sectionMandates, original);
      assert.deepEqual((await read(7)).configuration, config);
      await transitionEdition(actor, orgA, contestId, id, {
        version: 7,
        status: 'published',
      });
      await assert.rejects(save(7, config, valid), /modificabile/);
      assert.deepEqual((await read(7)).sectionMandates, current);
    },
  );
  await t.test(
    'suspension blocks competition access at service and database level',
    async () => {
      await owner.organization.update({
        where: { id: orgA },
        data: { status: 'suspended' },
      });
      await assert.rejects(listCompetitions(actor, orgA));
      await runtime.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
        await tx.$executeRaw`SELECT set_config('app.organization_id',${orgA},true)`;
        assert.equal(await tx.contest.count(), 0);
      });
    },
  );
});
