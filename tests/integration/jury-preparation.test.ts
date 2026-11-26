import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDatabase } from '@lumio/database';
import { database } from '../../apps/web/src/server/database';
import { emptyEdition } from '../../apps/web/src/lib/competitions';
import {
  saveContest,
  saveEdition,
  transitionEdition,
} from '../../apps/web/src/server/competitions';
import {
  revokeJuryAssignment,
  juryPreparationCandidates,
  freezeJurySelection,
} from '../../apps/web/src/server/jury/preparation';
import { photoFile } from '../../apps/web/src/server/entries';
import {
  createJuryInvitation,
  acceptJuryInvitation,
  ownJuryInvitations,
  revokeJuryInvitation,
  saveJuryCalendar,
  juryOverview,
} from '../../apps/web/src/server/jury/administration';

// Exercise the original preparation guarantees through explicit invitation and
// acceptance, never the removed direct activation capability.
async function assignJurySection(
  actor: Parameters<typeof createJuryInvitation>[0],
  org: string,
  edition: string,
  input: {
    editionVersion: number;
    sectionCode: string;
    jurorUserId: string;
    role?: string;
  },
) {
  const invited = await createJuryInvitation(actor, org, edition, {
    editionVersion: input.editionVersion,
    sections: [input.sectionCode],
    email: `${input.jurorUserId}@example.invalid`,
    ...(input.role ? { role: input.role } : {}),
  });
  const rows = await acceptJuryInvitation(
    { id: input.jurorUserId, emailVerified: true, twoFactorEnabled: true },
    { invitationId: invited.id, version: invited.version },
  );
  return rows[0];
}

test('jury preparation freezes explicit revisions but opens no jury access', async (t) => {
  const owner = createDatabase(process.env.MIGRATION_DATABASE_URL!);
  const worker = createDatabase(process.env.WORKER_DATABASE_URL!);
  const app = database();
  const orgA = randomUUID(),
    orgB = randomUUID();
  const users = Array.from({ length: 7 }, () => ({
    id: randomUUID(),
    emailVerified: true,
    twoFactorEnabled: true,
  }));
  const [
    admin,
    juror,
    participant,
    foreignAdmin,
    raceAdmin,
    raceParticipant,
    noMfa,
  ] = users;
  const actor = { ...admin, email: `${admin.id}@example.invalid` };
  const at = (days: number) =>
    new Date(Date.now() + days * 86400000).toISOString();
  const config = {
    ...emptyEdition('Jury preparation', 'jury', '2026'),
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
      {
        code: 'P',
        name: 'Portfolio',
        type: 'portfolio' as const,
        minImages: 2,
        maxImages: 3,
        feeCents: 0,
        description: '',
        theme: '',
        specificRules: '',
      },
    ],
  };
  try {
    for (const user of users)
      await owner.user.create({
        data: {
          ...user,
          email: `${user.id}@example.invalid`,
          name: 'Private synthetic identity',
        },
      });
    await owner.user.update({
      where: { id: noMfa.id },
      data: { twoFactorEnabled: false },
    });
    for (const [id, userId] of [
      [orgA, admin.id],
      [orgB, foreignAdmin.id],
    ]) {
      await owner.organization.create({
        data: {
          id,
          name: 'Synthetic jury tenant',
          slug: `jury-${id}`,
          contactEmail: actor.email,
        },
      });
      await owner.organizationMembership.create({
        data: { organizationId: id, userId },
      });
    }
    const contest = await saveContest(actor, orgA, {
      name: 'Jury contest',
      slug: 'jury',
      description: '',
    });
    const edition = await saveEdition(actor, orgA, contest.id, {
      configuration: config,
    });
    await transitionEdition(actor, orgA, contest.id, edition.id, {
      version: 1,
      status: 'published',
    });
    const openEdition = await saveEdition(actor, orgA, contest.id, {
      configuration: {
        ...config,
        slug: 'open',
        closesAt: at(1),
        juryAt: at(2),
        awardsAt: at(3),
      },
    });
    await transitionEdition(actor, orgA, contest.id, openEdition.id, {
      version: 1,
      status: 'published',
    });
    const register = async (userId: string, editionId = edition.id) => {
      const person = await owner.person.findUniqueOrThrow({
        where: { userId },
      });
      return owner.registration.create({
        data: {
          organizationId: orgA,
          editionId,
          editionVersion: 1,
          personId: person.id,
          organizationName: 'Synthetic',
          contestName: 'Synthetic',
          contactEmail: actor.email,
          profileSnapshot: { private: 'Identity must not enter manifests' },
          configurationSnapshot: config,
          status: 'entries_incomplete',
        },
      });
    };
    const registration = await register(participant.id);
    const work = async (
      sectionCode: string,
      statuses: Array<'ready' | 'pending' | 'rejected' | null>,
    ) => {
      const entry = await owner.entry.create({
        data: {
          organizationId: orgA,
          registrationId: registration.id,
          sectionCode,
          title: 'Private title',
        },
      });
      for (const [index, status] of statuses.entries()) {
        const photo = await owner.photo.create({
          data: {
            organizationId: orgA,
            registrationId: registration.id,
            entryId: entry.id,
            position: index + 1,
            currentRevision: 1,
          },
        });
        const revisionId = randomUUID();
        await owner.photoRevision.create({
          data: {
            id: revisionId,
            organizationId: orgA,
            registrationId: registration.id,
            photoId: photo.id,
            number: 1,
            storageKey: `${orgA}/original/${revisionId}`,
            sha256: 'a'.repeat(64),
            bytes: 100,
            rules: config.imageRules,
          },
        });
        if (status)
          await owner.photoProcessing.create({
            data: {
              revisionId,
              organizationId: orgA,
              registrationId: registration.id,
              status,
              ...(status === 'ready'
                ? {
                    previewKey: `${orgA}/preview/${revisionId}`,
                    width: 100,
                    height: 100,
                    format: 'png',
                  }
                : {}),
            },
          });
      }
      return entry;
    };
    const single = await work('S', ['ready']);
    const portfolio = await work('P', ['ready', 'ready']);
    await work('P', ['ready']);
    await work('S', ['pending']);
    await work('S', ['rejected']);
    await work('P', ['ready', null]);
    const removed = await work('S', ['ready']);
    await owner.entry.update({
      where: { id: removed.id },
      data: { active: false },
    });

    await t.test(
      'only verified MFA administrators can prepare their own tenant',
      async () => {
        await assert.rejects(
          assignJurySection(
            { ...actor, twoFactorEnabled: false },
            orgA,
            edition.id,
            { editionVersion: 1, sectionCode: 'S', jurorUserId: juror.id },
          ),
        );
        await assert.rejects(
          assignJurySection(
            { ...actor, emailVerified: false },
            orgA,
            edition.id,
            { editionVersion: 1, sectionCode: 'S', jurorUserId: juror.id },
          ),
        );
        await assert.rejects(
          assignJurySection(actor, orgB, edition.id, {
            editionVersion: 1,
            sectionCode: 'S',
            jurorUserId: juror.id,
          }),
        );
        await assert.rejects(
          assignJurySection(actor, orgA, randomUUID(), {
            editionVersion: 1,
            sectionCode: 'S',
            jurorUserId: juror.id,
          }),
        );
        await assert.rejects(
          assignJurySection(actor, orgA, edition.id, {
            editionVersion: 99,
            sectionCode: 'S',
            jurorUserId: juror.id,
          }),
          /versione/,
        );
        for (const jurorUserId of [
          admin.id,
          participant.id,
          noMfa.id,
          randomUUID(),
        ])
          await assert.rejects(
            assignJurySection(actor, orgA, edition.id, {
              editionVersion: 1,
              sectionCode: 'P',
              jurorUserId,
            }),
            /giurato|account/,
          );
        await assert.rejects(
          assignJurySection(actor, orgA, edition.id, {
            editionVersion: 1,
            sectionCode: 'missing',
            jurorUserId: juror.id,
          }),
        );
        await assert.rejects(
          assignJurySection(actor, orgA, edition.id, {
            editionVersion: 1,
            sectionCode: 'S',
            jurorUserId: juror.id,
            role: 'admin',
          }),
        );
        // Forged actor flags do not override the authoritative database state.
        await owner.user.update({
          where: { id: admin.id },
          data: { twoFactorEnabled: false },
        });
        try {
          await assert.rejects(
            assignJurySection(actor, orgA, edition.id, {
              editionVersion: 1,
              sectionCode: 'S',
              jurorUserId: juror.id,
            }),
          );
        } finally {
          await owner.user.update({
            where: { id: admin.id },
            data: { twoFactorEnabled: true },
          });
        }
        await assert.rejects(
          app.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT set_config('app.user_id',${admin.id},true)`;
            await tx.$executeRaw`SELECT set_config('app.organization_id',${orgA},true)`;
            await tx.$queryRaw`SELECT jury_invite_create(${orgB},${edition.id},1,${`${juror.id}@example.invalid`},${JSON.stringify(['S'])}::jsonb)`;
          }),
          /JURY_UNAVAILABLE/,
        );
      },
    );
    const assignment = await assignJurySection(actor, orgA, edition.id, {
      editionVersion: 1,
      sectionCode: 'S',
      jurorUserId: juror.id,
    });
    await t.test(
      'assignments are section-specific, duplicate-safe and revocable with version checks',
      async () => {
        await assert.rejects(
          assignJurySection(actor, orgA, edition.id, {
            editionVersion: 1,
            sectionCode: 'S',
            jurorUserId: juror.id,
          }),
          /già assegnato/,
        );
        const second = await assignJurySection(actor, orgA, edition.id, {
          editionVersion: 1,
          sectionCode: 'P',
          jurorUserId: juror.id,
        });
        await assert.rejects(
          revokeJuryAssignment(actor, orgA, edition.id, {
            editionVersion: 1,
            assignmentId: second.id,
            version: 2,
          }),
          /versione/,
        );
        const results = await Promise.allSettled(
          [1, 2].map(() =>
            revokeJuryAssignment(actor, orgA, edition.id, {
              editionVersion: 1,
              assignmentId: second.id,
              version: 1,
            }),
          ),
        );
        assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
        assert.equal(
          (
            await owner.juryAssignment.findUniqueOrThrow({
              where: { id: assignment.id },
            })
          ).sectionCode,
          'S',
        );
      },
    );
    await t.test(
      'inverse role changes and registration in another section are blocked',
      async () => {
        await assert.rejects(
          owner.organizationMembership.create({
            data: { organizationId: orgA, userId: juror.id },
          }),
          /JURY_ROLE_CONFLICT/,
        );
        await assert.rejects(register(juror.id), /JURY_ROLE_CONFLICT/);
        const invitation = await owner.organizationInvitation.create({
          data: {
            organizationId: orgA,
            email: `${juror.id}@example.invalid`,
            tokenHash: randomUUID(),
            expiresAt: new Date(Date.now() + 86400000),
          },
        });
        await assert.rejects(
          app.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT set_config('app.user_id',${juror.id},true)`;
            await tx.$queryRaw`SELECT accept_organization_invitation(${invitation.tokenHash})`;
          }),
          /JURY_ROLE_CONFLICT/,
        );
        assert.equal(
          (
            await owner.organizationInvitation.findUniqueOrThrow({
              where: { id: invitation.id },
            })
          ).status,
          'pending',
        );
        // Another edition is independent: participation there is not a conflict.
        await register(juror.id, openEdition.id);
      },
    );
    await t.test(
      'racing administration or participation cannot coexist with assignment',
      async () => {
        const membershipRace = await Promise.allSettled([
          assignJurySection(actor, orgA, edition.id, {
            editionVersion: 1,
            sectionCode: 'S',
            jurorUserId: raceAdmin.id,
          }),
          owner.organizationMembership.create({
            data: { organizationId: orgA, userId: raceAdmin.id },
          }),
        ]);
        assert.equal(
          membershipRace.filter((r) => r.status === 'fulfilled').length,
          1,
        );
        const participantRace = await Promise.allSettled([
          assignJurySection(actor, orgA, edition.id, {
            editionVersion: 1,
            sectionCode: 'S',
            jurorUserId: raceParticipant.id,
          }),
          register(raceParticipant.id),
        ]);
        assert.equal(
          participantRace.filter((r) => r.status === 'fulfilled').length,
          1,
        );
        assert.equal(
          (await owner.organizationMembership.count({
            where: { organizationId: orgA, userId: raceAdmin.id },
          })) +
            (await owner.juryAssignment.count({
              where: {
                editionId: edition.id,
                jurorUserId: raceAdmin.id,
                revokedAt: null,
              },
            })),
          1,
        );
        const person = await owner.person.findUniqueOrThrow({
          where: { userId: raceParticipant.id },
        });
        assert.equal(
          (await owner.registration.count({
            where: { editionId: edition.id, personId: person.id },
          })) +
            (await owner.juryAssignment.count({
              where: {
                editionId: edition.id,
                jurorUserId: raceParticipant.id,
                revokedAt: null,
              },
            })),
          1,
        );
      },
    );
    await t.test(
      'candidate discovery requires the deadline and excludes every incomplete work',
      async () => {
        await assert.rejects(
          juryPreparationCandidates(actor, orgA, openEdition.id, 1),
          /scadenza/,
        );
        await (
          await import('../fixtures/admit-ready')
        ).admitReady(actor, orgA, edition.id);
        const candidates = await juryPreparationCandidates(
          actor,
          orgA,
          edition.id,
          1,
        );
        assert.deepEqual(
          new Set(candidates.map((c) => c.entryId)),
          new Set([single.id, portfolio.id]),
        );
        const json = JSON.stringify(candidates);
        for (const forbidden of [
          'Private title',
          participant.id,
          'email',
          'storageKey',
          'profileSnapshot',
          'sha256',
        ])
          assert.equal(json.includes(forbidden), false);
      },
    );
    const candidates = await juryPreparationCandidates(
      actor,
      orgA,
      edition.id,
      1,
    );
    const selected = candidates.find((c) => c.entryId === single.id)!;
    const selection = [
      {
        entryId: selected.entryId,
        entryVersion: selected.entryVersion,
        photos: selected.photos,
      },
    ];
    await t.test(
      'invalid and stale selections roll back the entire manifest and audit',
      async () => {
        await assert.rejects(
          freezeJurySelection(actor, orgA, edition.id, {
            editionVersion: 1,
            selection: [],
          }),
        );
        await assert.rejects(
          freezeJurySelection(actor, orgA, edition.id, {
            editionVersion: 1,
            selection: [selection[0], selection[0]],
          }),
        );
        await assert.rejects(
          freezeJurySelection(actor, orgA, edition.id, {
            editionVersion: 1,
            selection: [{ ...selection[0], entryVersion: 99 }],
          }),
          /cambiata/,
        );
        await assert.rejects(
          freezeJurySelection(actor, orgA, edition.id, {
            editionVersion: 1,
            selection: [{ ...selection[0], anonymousCode: randomUUID() }],
          }),
        );
        await assert.rejects(
          freezeJurySelection(actor, orgA, edition.id, {
            editionVersion: 1,
            selection: [
              {
                ...selection[0],
                photos: [{ position: 1, revisionId: randomUUID() }],
              },
            ],
          }),
        );
        assert.equal(
          await owner.juryRelease.count({ where: { editionId: edition.id } }),
          0,
        );
        assert.equal(
          await owner.auditEvent.count({
            where: { organizationId: orgA, action: 'jury.frozen' },
          }),
          0,
        );
        await assert.rejects(
          app.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT set_config('app.user_id',${admin.id},true)`;
            await tx.$executeRaw`SELECT set_config('app.organization_id',${orgA},true)`;
            const forged = JSON.stringify([
              { ...selection[0], anonymousCode: randomUUID() },
            ]);
            await tx.$queryRaw`SELECT jury_freeze_selection(${orgA},${edition.id},1,${forged}::jsonb)`;
          }),
          /JURY_SELECTION_CHANGED/,
        );
      },
    );
    const snapshot = await owner.registration.findUniqueOrThrow({
      where: { id: registration.id },
    });
    const freezes = await Promise.allSettled(
      [1, 2].map(() =>
        freezeJurySelection(actor, orgA, edition.id, {
          editionVersion: 1,
          selection,
        }),
      ),
    );
    assert.equal(freezes.filter((r) => r.status === 'fulfilled').length, 1);
    const result = freezes.find((r) => r.status === 'fulfilled')!.value;
    await t.test(
      'only explicitly selected revisions freeze, without changing snapshots or granting access',
      async () => {
        assert.equal(result.state, 'frozen');
        const frozen = await owner.juryRelease.findUniqueOrThrow({
          where: { id: result.id },
          include: { works: { include: { photos: true } } },
        });
        assert.equal(frozen.works.length, 1);
        assert.equal(frozen.works[0].anonymousCode, single.anonymousCode);
        assert.equal(
          frozen.works[0].photos[0].revisionId,
          selected.photos[0].revisionId,
        );
        assert.deepEqual(
          await owner.registration.findUniqueOrThrow({
            where: { id: registration.id },
          }),
          snapshot,
        );
        await assert.rejects(
          freezeJurySelection(actor, orgA, edition.id, {
            editionVersion: 1,
            selection,
          }),
          /già congelata/,
        );
        await assert.rejects(
          photoFile(
            { ...juror, email: `${juror.id}@example.invalid` },
            registration.id,
            selected.photos[0].revisionId,
            true,
          ),
        );
      },
    );
    await t.test(
      'RLS and grants deny jurors, unrelated tenants, worker and direct manifest writes',
      async () => {
        await app.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.user_id',${juror.id},true)`;
          await tx.$executeRaw`SELECT set_config('app.organization_id',${orgA},true)`;
          assert.equal(await tx.juryAssignment.count(), 0);
          assert.equal(await tx.juryRelease.count(), 0);
          assert.equal(await tx.juryReleaseWork.count(), 0);
          assert.equal(await tx.juryReleasePhoto.count(), 0);
          assert.equal(await tx.entry.count(), 0);
        });
        await app.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.user_id',${foreignAdmin.id},true)`;
          await tx.$executeRaw`SELECT set_config('app.organization_id',${orgA},true)`;
          assert.equal(await tx.juryRelease.count(), 0);
        });
        await assert.rejects(
          app.$executeRaw`UPDATE jury_release SET state='released' WHERE id=${result.id}`,
        );
        await assert.rejects(
          app.$executeRaw`DELETE FROM jury_release_photo WHERE "releaseId"=${result.id}`,
        );
        await assert.rejects(worker.$queryRaw`SELECT * FROM jury_release`);
        await assert.rejects(
          worker.$queryRaw`SELECT jury_preparation_candidates(${orgA},${edition.id},1)`,
        );
        await assert.rejects(
          app.$queryRaw`SELECT jury_work_candidate(${orgA},${edition.id},${single.id})`,
        );
        const [flags] = await owner.$queryRaw<
          { flags: boolean }[]
        >`SELECT bool_and(relrowsecurity AND relforcerowsecurity) AS flags FROM pg_class WHERE relname IN ('jury_assignment','jury_release','jury_release_work','jury_release_photo')`;
        assert.equal(flags.flags, true);
      },
    );
    await t.test(
      'a later maintenance change to the current photo cannot move the frozen revision',
      async () => {
        const old = await owner.photoRevision.findUniqueOrThrow({
          where: { id: selected.photos[0].revisionId },
        });
        const replacement = randomUUID();
        await owner.photo.update({
          where: { id: old.photoId },
          data: { currentRevision: 2 },
        });
        await owner.photoRevision.create({
          data: {
            id: replacement,
            organizationId: orgA,
            registrationId: registration.id,
            photoId: old.photoId,
            number: 2,
            storageKey: `${orgA}/original/${replacement}`,
            sha256: old.sha256,
            bytes: old.bytes,
            rules: config.imageRules,
          },
        });
        assert.equal(
          (
            await owner.juryReleasePhoto.findMany({
              where: { releaseId: result.id },
            })
          )[0].revisionId,
          old.id,
        );
        assert.deepEqual(
          await owner.photoRevision.findUniqueOrThrow({
            where: { id: old.id },
          }),
          old,
        );
      },
    );
    let invitationId = '',
      invitationVersion = 0;
    let acceptedAssignments: Awaited<ReturnType<typeof acceptJuryInvitation>> =
      [];
    await t.test(
      'pending invitations have exact sections, no grants, recipient-only inbox and explicit acceptance',
      async () => {
        const invited = await createJuryInvitation(actor, orgA, edition.id, {
          editionVersion: 1,
          email: `${foreignAdmin.id}@example.invalid`,
          sections: ['S', 'P'],
        });
        invitationId = invited.id;
        assert.equal(
          await owner.juryAssignment.count({ where: { invitationId } }),
          0,
        );
        assert.equal(
          (await ownJuryInvitations(actor)).some((i) => i.id === invitationId),
          false,
        );
        const inbox = await ownJuryInvitations(foreignAdmin);
        assert.deepEqual(inbox.find((i) => i.id === invitationId)?.sections, [
          'S',
          'P',
        ]);
        assert.equal(JSON.stringify(inbox).includes('profileSnapshot'), false);
        await assert.rejects(
          acceptJuryInvitation(juror, { invitationId, version: 1 }),
        );
        await assert.rejects(
          acceptJuryInvitation(
            { ...foreignAdmin, twoFactorEnabled: false },
            { invitationId, version: 1 },
          ),
        );
        const attempts = await Promise.allSettled(
          [1, 2].map(() =>
            acceptJuryInvitation(foreignAdmin, { invitationId, version: 1 }),
          ),
        );
        assert.equal(
          attempts.filter((r) => r.status === 'fulfilled').length,
          1,
        );
        acceptedAssignments = attempts.find(
          (r) => r.status === 'fulfilled',
        )!.value;
        assert.deepEqual(
          acceptedAssignments.map((a) => a.sectionCode),
          ['P', 'S'],
        );
        const accepted = await owner.juryInvitation.findUniqueOrThrow({
          where: { id: invitationId },
        });
        invitationVersion = accepted.version;
        assert.equal(accepted.status, 'accepted');
        assert.equal(
          (
            await owner.juryInvitationEvent.findFirstOrThrow({
              where: { invitationId },
            })
          ).actorUserId,
          foreignAdmin.id,
        );
        await assert.rejects(
          app.$queryRaw`SELECT jury_assign_section(${orgA},${edition.id},1,'S',${noMfa.id})`,
          /permission denied/,
        );
      },
    );
    await t.test(
      'calendar is separate, versioned, coherent and auditable, without inferring juryAt',
      async () => {
        assert.equal(
          await owner.juryCalendar.count({ where: { editionId: edition.id } }),
          0,
        );
        const input = {
          editionVersion: 1,
          version: 0,
          startsAt: at(-0.5),
          endsAt: at(1),
          timeZone: 'Europe/Rome',
          operation: 'save',
        };
        await assert.rejects(
          saveJuryCalendar(actor, orgA, edition.id, {
            ...input,
            startsAt: at(-2),
          }),
          /chiusura/,
        );
        await assert.rejects(saveJuryCalendar(actor, orgB, edition.id, input));
        const saved = await saveJuryCalendar(actor, orgA, edition.id, input);
        assert.equal(saved.version, 1);
        await assert.rejects(
          saveJuryCalendar(actor, orgA, edition.id, input),
          /versione/,
        );
        const changes = await Promise.allSettled(
          [1, 2].map(() =>
            saveJuryCalendar(actor, orgA, edition.id, {
              ...input,
              version: 1,
              endsAt: at(2),
            }),
          ),
        );
        assert.equal(changes.filter((r) => r.status === 'fulfilled').length, 1);
        assert.equal(
          await owner.auditEvent.count({
            where: {
              organizationId: orgA,
              entityId: edition.id,
              action: 'jury.calendar_saved',
            },
          }),
          2,
        );
        assert.deepEqual(
          (
            await owner.registration.findUniqueOrThrow({
              where: { id: registration.id },
            })
          ).configurationSnapshot,
          snapshot.configurationSnapshot,
        );
        assert.equal(
          (await owner.edition.findUniqueOrThrow({ where: { id: edition.id } }))
            .status,
          'published',
        );
        assert.equal(
          (
            await owner.$queryRaw<
              { current: boolean }[]
            >`SELECT jury_calendar_current(${orgA},${edition.id}) AS current`
          )[0].current,
          true,
        );
        await assert.rejects(
          app.$queryRaw`SELECT jury_calendar_current(${orgA},${edition.id})`,
          /permission denied/,
        );
      },
    );
    await t.test(
      'late requests use time after lock, require explicit reopen and never revive revoked assignments',
      async () => {
        const singleAssignment = acceptedAssignments.find(
          (a) => a.sectionCode === 'S',
        )!;
        await revokeJuryAssignment(actor, orgA, edition.id, {
          editionVersion: 1,
          assignmentId: singleAssignment.id,
          version: 1,
        });
        const calendar = await owner.juryCalendar.findUniqueOrThrow({
          where: { editionId: edition.id },
        });
        await owner.juryCalendar.update({
          where: { editionId: edition.id },
          data: { endsAt: new Date(Date.now() + 200) },
        });
        let delayed: Promise<string> = Promise.resolve('not started');
        await owner.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM edition WHERE id=${edition.id} FOR UPDATE`;
          delayed = saveJuryCalendar(actor, orgA, edition.id, {
            editionVersion: 1,
            version: calendar.version,
            startsAt: at(-0.5),
            endsAt: at(2),
            timeZone: 'UTC',
            operation: 'save',
          }).then(
            () => 'unexpected success',
            (error: unknown) =>
              error instanceof Error ? error.message : 'unknown',
          );
          await new Promise((resolve) => setTimeout(resolve, 450));
        });
        assert.match(await delayed, /riapertura esplicita/);
        assert.equal(
          (
            await owner.$queryRaw<
              { current: boolean }[]
            >`SELECT jury_calendar_current(${orgA},${edition.id}) AS current`
          )[0].current,
          false,
        );
        await saveJuryCalendar(actor, orgA, edition.id, {
          editionVersion: 1,
          version: calendar.version,
          startsAt: at(-0.5),
          endsAt: at(2),
          timeZone: 'UTC',
          operation: 'reopen',
        });
        assert.notEqual(
          (
            await owner.juryAssignment.findUniqueOrThrow({
              where: { id: singleAssignment.id },
            })
          ).revokedAt,
          null,
        );
        assert.equal(
          await owner.juryInvitation.count({
            where: { id: invitationId, status: 'accepted' },
          }),
          1,
        );
        assert.equal(
          await owner.auditEvent.count({
            where: { organizationId: orgA, action: 'jury.calendar_reopened' },
          }),
          1,
        );
        const current = await owner.juryCalendar.findUniqueOrThrow({
          where: { editionId: edition.id },
        });
        await owner.juryCalendar.update({
          where: { editionId: edition.id },
          data: { finalizedAt: new Date() },
        });
        await assert.rejects(
          saveJuryCalendar(actor, orgA, edition.id, {
            editionVersion: 1,
            version: current.version,
            startsAt: at(-0.5),
            endsAt: at(2),
            timeZone: 'UTC',
            operation: 'reopen',
          }),
          /finalizzati/,
        );
        await owner.juryCalendar.update({
          where: { editionId: edition.id },
          data: { finalizedAt: null },
        });
      },
    );
    await t.test(
      'revoking an accepted invitation revokes its assignments without affecting new editions',
      async () => {
        await revokeJuryInvitation(actor, orgA, edition.id, {
          editionVersion: 1,
          invitationId,
          version: invitationVersion,
        });
        assert.equal(
          await owner.juryAssignment.count({
            where: { invitationId, revokedAt: null },
          }),
          0,
        );
        assert.equal(
          await owner.juryAssignment.count({
            where: { editionId: openEdition.id, jurorUserId: foreignAdmin.id },
          }),
          0,
        );
        const future = await createJuryInvitation(actor, orgA, openEdition.id, {
          editionVersion: 1,
          email: `${foreignAdmin.id}@example.invalid`,
          sections: ['S'],
        });
        assert.equal(
          await owner.juryAssignment.count({
            where: { editionId: openEdition.id, jurorUserId: foreignAdmin.id },
          }),
          0,
        );
        await acceptJuryInvitation(foreignAdmin, {
          invitationId: future.id,
          version: 1,
        });
        assert.equal(
          await owner.juryAssignment.count({
            where: {
              editionId: openEdition.id,
              jurorUserId: foreignAdmin.id,
              revokedAt: null,
            },
          }),
          1,
        );
        assert.equal(
          await owner.juryAssignment.count({
            where: { invitationId, revokedAt: null },
          }),
          0,
        );
        const pending = await createJuryInvitation(
          actor,
          orgA,
          openEdition.id,
          {
            editionVersion: 1,
            email: `${noMfa.id}@example.invalid`,
            sections: ['S'],
          },
        );
        await revokeJuryInvitation(actor, orgA, openEdition.id, {
          editionVersion: 1,
          invitationId: pending.id,
          version: 1,
        });
        await owner.user.update({
          where: { id: noMfa.id },
          data: { twoFactorEnabled: true },
        });
        await assert.rejects(
          acceptJuryInvitation(noMfa, { invitationId: pending.id, version: 1 }),
        );
        assert.equal(
          await owner.juryAssignment.count({
            where: { invitationId: pending.id },
          }),
          0,
        );
        const expired = await createJuryInvitation(
          actor,
          orgA,
          openEdition.id,
          {
            editionVersion: 1,
            email: `${noMfa.id}@example.invalid`,
            sections: ['S'],
          },
        );
        const expiresAt = new Date(Date.now() + 250);
        await owner.juryInvitation.update({
          where: { id: expired.id },
          data: {
            createdAt: new Date(expiresAt.getTime() - 72 * 3600000),
            expiresAt,
          },
        });
        let delayedOverview: ReturnType<typeof juryOverview> | undefined;
        await owner.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM organization WHERE id=${orgA} FOR UPDATE`;
          delayedOverview = juryOverview(actor, orgA, openEdition.id);
          await new Promise((resolve) => setTimeout(resolve, 500));
        });
        assert.ok(delayedOverview);
        assert.equal(
          (await delayedOverview).invitations.find((i) => i.id === expired.id)
            ?.status,
          'expired',
        );
        const history = await owner.juryInvitation.findUniqueOrThrow({
          where: { id: expired.id },
        });
        assert.equal(
          (await juryOverview(actor, orgA, openEdition.id)).invitations.find(
            (i) => i.id === expired.id,
          )?.status,
          'expired',
        );
        assert.equal(
          (await ownJuryInvitations({ ...noMfa, twoFactorEnabled: true })).find(
            (i) => i.id === expired.id,
          )?.status,
          'expired',
        );
        assert.equal(
          (await juryOverview(actor, orgA, openEdition.id)).invitations.find(
            (i) => i.id === expired.id,
          )?.expiresAt,
          history.expiresAt.toISOString(),
        );
        await assert.rejects(
          acceptJuryInvitation(
            { ...noMfa, twoFactorEnabled: true },
            { invitationId: expired.id, version: 1 },
          ),
          /scaduto/,
        );
        const fresh = await createJuryInvitation(actor, orgA, openEdition.id, {
          editionVersion: 1,
          email: `${noMfa.id}@example.invalid`,
          sections: ['S'],
        });
        assert.notEqual(fresh.id, expired.id);
        assert.equal(
          await owner.juryAssignment.count({
            where: { invitationId: fresh.id },
          }),
          0,
        );
        await acceptJuryInvitation(
          { ...noMfa, twoFactorEnabled: true },
          { invitationId: fresh.id, version: 1 },
        );
        await assert.rejects(
          acceptJuryInvitation(
            { ...noMfa, twoFactorEnabled: true },
            { invitationId: expired.id, version: 1 },
          ),
          /scaduto/,
        );
        assert.equal(
          await owner.juryAssignment.count({
            where: { invitationId: expired.id },
          }),
          0,
        );
        assert.equal(
          await owner.juryAssignment.count({
            where: { invitationId: fresh.id, revokedAt: null },
          }),
          1,
        );
        assert.deepEqual(
          await owner.juryInvitation.findUniqueOrThrow({
            where: { id: expired.id },
          }),
          history,
        );
        assert.equal(
          (
            await owner.juryInvitation.findUniqueOrThrow({
              where: { id: pending.id },
            })
          ).status,
          'revoked',
        );
      },
    );
    await t.test(
      'acceptance racing revocation cannot restore a revoked invitation',
      async () => {
        const pending = await createJuryInvitation(
          actor,
          orgA,
          openEdition.id,
          {
            editionVersion: 1,
            email: `${noMfa.id}@example.invalid`,
            sections: ['P'],
          },
        );
        const results = await Promise.allSettled([
          acceptJuryInvitation(
            { ...noMfa, twoFactorEnabled: true },
            { invitationId: pending.id, version: 1 },
          ),
          revokeJuryInvitation(actor, orgA, openEdition.id, {
            editionVersion: 1,
            invitationId: pending.id,
            version: 1,
          }),
        ]);
        assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
        const current = await owner.juryInvitation.findUniqueOrThrow({
          where: { id: pending.id },
        });
        if (current.status === 'accepted')
          await revokeJuryInvitation(actor, orgA, openEdition.id, {
            editionVersion: 1,
            invitationId: current.id,
            version: current.version,
          });
        await assert.rejects(
          acceptJuryInvitation(
            { ...noMfa, twoFactorEnabled: true },
            { invitationId: pending.id, version: 1 },
          ),
        );
        assert.equal(
          await owner.juryAssignment.count({
            where: { invitationId: pending.id, revokedAt: null },
          }),
          0,
        );
      },
    );
    await t.test(
      'individual and legacy assignments remain revocable after archival, with tenant/version/audit guards',
      async () => {
        const invited = await createJuryInvitation(actor, orgA, edition.id, {
          editionVersion: 1,
          email: `${noMfa.id}@example.invalid`,
          sections: ['S'],
        });
        const [accepted] = await acceptJuryInvitation(
          { ...noMfa, twoFactorEnabled: true },
          { invitationId: invited.id, version: 1 },
        );
        const legacy = await owner.juryAssignment.create({
          data: {
            organizationId: orgA,
            editionId: edition.id,
            sectionCode: 'P',
            jurorUserId: juror.id,
            createdByUserId: actor.id,
          },
        });
        assert.equal(legacy.invitationId, null);
        const unaccepted = await owner.juryInvitation.findFirstOrThrow({
          where: {
            editionId: edition.id,
            recipientUserId: noMfa.id,
            status: 'pending',
          },
        });
        await transitionEdition(actor, orgA, contest.id, edition.id, {
          version: 1,
          status: 'archived',
        });
        const before = {
          edition: await owner.edition.findUniqueOrThrow({
            where: { id: edition.id },
          }),
          configuration: await owner.editionRevision.findMany({
            where: { editionId: edition.id },
            orderBy: { version: 'asc' },
          }),
          registration: await owner.registration.findUniqueOrThrow({
            where: { id: registration.id },
          }),
          calendar: await owner.juryCalendar.findUniqueOrThrow({
            where: { editionId: edition.id },
          }),
          manifest: await owner.juryRelease.findMany({
            where: { editionId: edition.id },
            include: { works: { include: { photos: true } } },
          }),
          photos: await owner.photoRevision.findMany({
            where: { organizationId: orgA },
            orderBy: { id: 'asc' },
          }),
        };
        const input = {
          editionVersion: 1,
          assignmentId: accepted.id,
          version: 1,
        };
        await assert.rejects(
          app.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT set_config('app.user_id',${foreignAdmin.id},true)`;
            await tx.$executeRaw`SELECT set_config('app.organization_id',${orgA},true)`;
            await tx.$queryRaw`SELECT jury_revoke_assignment(${orgA},${edition.id},1,${accepted.id},1)::text`;
          }),
          /JURY_UNAVAILABLE/,
        );
        await assert.rejects(
          revokeJuryAssignment(foreignAdmin, orgA, edition.id, input),
        );
        await assert.rejects(
          revokeJuryAssignment(actor, orgB, edition.id, input),
        );
        await assert.rejects(
          revokeJuryAssignment(
            { ...actor, twoFactorEnabled: false },
            orgA,
            edition.id,
            input,
          ),
        );
        await assert.rejects(
          revokeJuryAssignment(actor, orgA, edition.id, {
            ...input,
            version: 99,
          }),
          /versione/,
        );
        const outcomes = await Promise.allSettled(
          [1, 2].map(() =>
            revokeJuryAssignment(actor, orgA, edition.id, input),
          ),
        );
        assert.equal(
          outcomes.filter((r) => r.status === 'fulfilled').length,
          1,
        );
        const revoked = await owner.juryAssignment.findUniqueOrThrow({
          where: { id: accepted.id },
        });
        assert.equal(revoked.version, 2);
        assert.notEqual(revoked.revokedAt, null);
        await assert.rejects(
          revokeJuryAssignment(actor, orgA, edition.id, {
            ...input,
            version: 2,
          }),
          /versione/,
        );
        await revokeJuryAssignment(actor, orgA, edition.id, {
          editionVersion: 1,
          assignmentId: legacy.id,
          version: 1,
        });
        const revokedLegacy = await owner.juryAssignment.findUniqueOrThrow({
          where: { id: legacy.id },
        });
        assert.equal(revokedLegacy.version, 2);
        assert.equal(revokedLegacy.invitationId, null);
        assert.notEqual(revokedLegacy.revokedAt, null);
        for (const entityId of [legacy.id, accepted.id])
          assert.equal(
            await owner.auditEvent.count({
              where: { organizationId: orgA, entityId, action: 'jury.revoked' },
            }),
            1,
          );
        const count = await owner.juryAssignment.count({
          where: { editionId: edition.id },
        });
        await assert.rejects(
          createJuryInvitation(actor, orgA, edition.id, {
            editionVersion: 1,
            email: `${noMfa.id}@example.invalid`,
            sections: ['S'],
          }),
        );
        await assert.rejects(
          acceptJuryInvitation(
            { ...noMfa, twoFactorEnabled: true },
            { invitationId: unaccepted.id, version: unaccepted.version },
          ),
        );
        await assert.rejects(
          saveJuryCalendar(actor, orgA, edition.id, {
            editionVersion: 1,
            version: before.calendar.version,
            startsAt: at(-0.5),
            endsAt: at(2),
            timeZone: 'UTC',
            operation: 'reopen',
          }),
        );
        assert.equal(
          await owner.juryAssignment.count({
            where: { editionId: edition.id },
          }),
          count,
        );
        assert.deepEqual(
          await owner.edition.findUniqueOrThrow({ where: { id: edition.id } }),
          before.edition,
        );
        assert.deepEqual(
          await owner.editionRevision.findMany({
            where: { editionId: edition.id },
            orderBy: { version: 'asc' },
          }),
          before.configuration,
        );
        assert.deepEqual(
          await owner.registration.findUniqueOrThrow({
            where: { id: registration.id },
          }),
          before.registration,
        );
        assert.deepEqual(
          await owner.juryCalendar.findUniqueOrThrow({
            where: { editionId: edition.id },
          }),
          before.calendar,
        );
        assert.deepEqual(
          await owner.juryRelease.findMany({
            where: { editionId: edition.id },
            include: { works: { include: { photos: true } } },
          }),
          before.manifest,
        );
        assert.deepEqual(
          await owner.photoRevision.findMany({
            where: { organizationId: orgA },
            orderBy: { id: 'asc' },
          }),
          before.photos,
        );
        assert.equal(
          (
            await owner.juryAssignment.findUniqueOrThrow({
              where: { id: accepted.id },
            })
          ).version,
          2,
        );
      },
    );
  } finally {
    const where = { organizationId: { in: [orgA, orgB] } };
    await (
      await import('../fixtures/admit-ready')
    ).cleanupAdmissions(owner, orgA);
    await (
      await import('../fixtures/admit-ready')
    ).cleanupAdmissions(owner, orgB);
    await owner.juryReleasePhoto.deleteMany({ where });
    await owner.juryReleaseWork.deleteMany({ where });
    await owner.juryRelease.deleteMany({ where });
    await owner.juryAssignment.deleteMany({ where });
    await owner.juryInvitationEvent.deleteMany({ where });
    await owner.juryInvitation.deleteMany({ where });
    await owner.juryCalendar.deleteMany({ where });
    await owner.photoProcessing.deleteMany({ where });
    await owner.photoRevision.deleteMany({ where });
    await owner.photo.deleteMany({ where });
    await owner.entry.deleteMany({ where });
    await owner.registration.deleteMany({ where });
    await owner.auditEvent.deleteMany({ where });
    await owner.section.deleteMany({ where });
    await owner.editionRevision.deleteMany({ where });
    await owner.edition.deleteMany({ where });
    await owner.contest.deleteMany({ where });
    await owner.organizationInvitation.deleteMany({ where });
    await owner.organizationMembership.deleteMany({ where });
    await owner.organization.deleteMany({
      where: { id: { in: [orgA, orgB] } },
    });
    await owner.person.deleteMany({
      where: { userId: { in: users.map((u) => u.id) } },
    });
    await owner.user.deleteMany({
      where: { id: { in: users.map((u) => u.id) } },
    });
    await Promise.all([
      owner.$disconnect(),
      worker.$disconnect(),
      app.$disconnect(),
    ]);
  }
});
