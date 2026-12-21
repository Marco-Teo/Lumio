import '../../scripts/testing/preflight';
import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createDatabase } from '@lumio/database';
import type { PrismaClient } from '@lumio/database';
import type { CompetitionActor } from '../../apps/web/src/server/competitions';
import { mediaKey, mediaRoot, writeImmutable } from '@lumio/media/storage';
import { processPhoto } from '@lumio/media/processing';
import { authentication } from '../../apps/web/src/server/auth';
import { emptyEdition } from '../../apps/web/src/lib/competitions';
import { emptyProfile } from '../../apps/web/src/lib/participants';
import {
  saveContest,
  saveEdition,
  transitionEdition,
} from '../../apps/web/src/server/competitions';
import {
  juryPreparationCandidates,
  freezeJurySelection,
} from '../../apps/web/src/server/jury/preparation';
import {
  saveJuryCalendar,
  createJuryInvitation,
  acceptJuryInvitation,
} from '../../apps/web/src/server/jury/administration';
import { prepareJuryImages } from '../../apps/web/src/server/jury/images';
import { processJuryImage } from '../../apps/worker/src/jury';
import { totp } from '../e2e/helpers';

export function responseCookies(response: Response, previous = '') {
  const values = new Map(
    previous
      .split('; ')
      .filter(Boolean)
      .map((part) => {
        const at = part.indexOf('=');
        return [part.slice(0, at), part.slice(at + 1)] as const;
      }),
  );
  for (const line of response.headers.getSetCookie()) {
    const part = line.split(';')[0],
      at = part.indexOf('=');
    values.set(part.slice(0, at), part.slice(at + 1));
  }
  return [...values].map(([key, value]) => `${key}=${value}`).join('; ');
}
export const requestHeaders = (cookie: string) =>
  new Headers({ cookie, Origin: 'http://127.0.0.1:3100' });

export async function juryAccessFixture({
  processImages = true,
  participantSession = false,
  photosPerWork = 1,
  votingMethod,
  beforeFreeze,
}: {
  processImages?: boolean;
  participantSession?: boolean;
  photosPerWork?: number;
  votingMethod?: '1-5' | '1-10';
  beforeFreeze?: (context: {
    owner: PrismaClient;
    org: string;
    editionId: string;
    registrationId: string;
    participantId: string;
    participantCookie?: string;
    admin: CompetitionActor & { cookie: string };
  }) => Promise<void>;
} = {}) {
  const owner = createDatabase(process.env.MIGRATION_DATABASE_URL!);
  const worker = createDatabase(process.env.WORKER_DATABASE_URL!);
  const org = randomUUID(),
    ids: string[] = [];
  const cleanup = async () => {
    await (await import('./admit-ready')).cleanupAdmissions(owner, org);
    for (const table of [
      'jury_release_access',
      'jury_image',
      'jury_release_photo',
      'jury_release_work',
      'jury_release',
      'jury_assignment',
      'jury_invitation_event',
      'jury_invitation',
      'jury_calendar',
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
    ])
      await owner.$executeRawUnsafe(
        `DELETE FROM ${table} WHERE "organizationId"=$1`,
        org,
      );
    await owner.organization.deleteMany({ where: { id: org } });
    await owner.person.deleteMany({ where: { userId: { in: ids } } });
    for (const id of ids)
      await owner.$executeRaw`DELETE FROM admission_email_preference WHERE "userId"=${id}`;
    await owner.user.deleteMany({ where: { id: { in: ids } } });
    await rm(resolve(mediaRoot(), org), { recursive: true, force: true });
    await Promise.all([owner.$disconnect(), worker.$disconnect()]);
  };
  try {
    async function account() {
      const password = randomUUID() + randomUUID(),
        email = `jury-access-${randomUUID()}@example.invalid`;
      const { user } = await authentication().api.signUpEmail({
        body: { name: 'Synthetic private identity', email, password },
      });
      ids.push(user.id);
      await owner.user.update({
        where: { id: user.id },
        data: { emailVerified: true },
      });
      const login = await authentication().api.signInEmail({
        body: { email, password },
        asResponse: true,
      });
      if (login.status !== 200) throw new Error('Synthetic login failed');
      const active = await authentication().api.getSession({
        headers: requestHeaders(responseCookies(login)),
      });
      if (!active) throw new Error('Synthetic session missing');
      return {
        sessionId: active.session.id,
        id: user.id,
        email,
        password,
        cookie: responseCookies(login),
        emailVerified: true,
        twoFactorEnabled: true,
      };
    }
    const admin = await account(),
      juror = await account();
    await owner.user.update({
      where: { id: admin.id },
      data: { twoFactorEnabled: true },
    });
    const otherLogin = await authentication().api.signInEmail({
      body: { email: juror.email, password: juror.password },
      asResponse: true,
    });
    const legacyCookie = responseCookies(otherLogin);
    const enrolled = await authentication().api.enableTwoFactor({
      headers: requestHeaders(juror.cookie),
      body: { password: juror.password },
      asResponse: true,
    });
    if (enrolled.status !== 200) throw new Error('Synthetic enrollment failed');
    const enrollment = (await enrolled.json()) as {
      totpURI: string;
      backupCodes: string[];
    };
    const verified = await authentication().api.verifyTOTP({
      headers: requestHeaders(juror.cookie),
      body: { code: totp(enrollment.totpURI) },
      asResponse: true,
    });
    if (verified.status !== 200) throw new Error('Synthetic MFA failed');
    const verifiedCookie = responseCookies(verified, juror.cookie);
    const session = await authentication().api.getSession({
      headers: requestHeaders(verifiedCookie),
    });
    if (!session) throw new Error('Synthetic MFA session missing');
    if (
      (await owner.jurySessionMfa.count({
        where: { sessionId: session.session.id },
      })) !== 1
    )
      throw new Error('Synthetic session MFA attestation missing');
    const juryActor = { id: juror.id, sessionId: session.session.id };
    const participantAccount = participantSession ? await account() : null;
    const participant = participantAccount?.id ?? randomUUID();
    if (!participantAccount) {
      ids.push(participant);
      await owner.user.create({
        data: {
          id: participant,
          name: 'Private photographer',
          email: `${participant}@example.invalid`,
          emailVerified: true,
        },
      });
    }
    await owner.organization.create({
      data: {
        id: org,
        slug: `access-${org}`,
        name: 'Synthetic jury',
        contactEmail: admin.email,
      },
    });
    await owner.organizationMembership.create({
      data: { organizationId: org, userId: admin.id },
    });
    const at = (days: number) =>
      new Date(Date.now() + days * 86400000).toISOString();
    const foundation = emptyEdition('Jury access', 'access', '2026');
    const config = {
      ...foundation,
      votingMethod: votingMethod ?? foundation.votingMethod,
      imageRules: { ...foundation.imageRules, formats: ['png' as const] },
      description: 'Synthetic',
      opensAt: at(-3),
      closesAt: at(-2),
      juryAt: at(1),
      awardsAt: at(2),
      regulations: 'Rules',
      privacy: 'Privacy',
      sections: ['S', 'T'].map((code) => ({
        code,
        name: `Section ${code}`,
        type: photosPerWork > 1 ? ('portfolio' as const) : ('single' as const),
        minImages: 1,
        maxImages: photosPerWork,
        feeCents: 0,
        description: '',
        theme: '',
        specificRules: '',
      })),
    };
    const contest = await saveContest(admin, org, {
      name: 'Synthetic',
      slug: 'synthetic',
      description: '',
    });
    const edition = await saveEdition(admin, org, contest.id, {
      configuration: config,
    });
    await transitionEdition(admin, org, contest.id, edition.id, {
      version: 1,
      status: 'published',
    });
    const calendar = await saveJuryCalendar(admin, org, edition.id, {
      editionVersion: 1,
      version: 0,
      startsAt: at(-1),
      endsAt: at(1),
      timeZone: 'Europe/Rome',
      operation: 'save',
    });
    const invitation = await createJuryInvitation(admin, org, edition.id, {
      editionVersion: 1,
      email: juror.email,
      sections: ['S'],
    });
    const [assignment] = await acceptJuryInvitation(juror, {
      invitationId: invitation.id,
      version: 1,
    });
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
        contactEmail: admin.email,
        profileSnapshot: participantAccount
          ? {
              ...emptyProfile,
              firstName: 'Synthetic',
              lastName: 'Photographer',
              country: 'IT',
              email: participantAccount.email,
            }
          : { private: 'Must never be exposed' },
        configurationSnapshot: config,
        status: 'entries_incomplete',
      },
    });
    const original = await readFile('tests/fixtures/contest-cover.png');
    for (const code of ['S', 'T']) {
      const entry = await owner.entry.create({
        data: {
          organizationId: org,
          registrationId: registration.id,
          sectionCode: code,
          title: 'Identifying private title',
        },
      });
      for (let position = 1; position <= photosPerWork; position++) {
        const photo = await owner.photo.create({
          data: {
            organizationId: org,
            registrationId: registration.id,
            entryId: entry.id,
            position,
            currentRevision: 1,
          },
        });
        const id = randomUUID();
        await owner.photoRevision.create({
          data: {
            id,
            organizationId: org,
            registrationId: registration.id,
            photoId: photo.id,
            number: 1,
            rules: config.imageRules,
            storageKey: mediaKey(org, id, 'original'),
            bytes: original.length,
            sha256: createHash('sha256').update(original).digest('hex'),
          },
        });
        await owner.photoProcessing.create({
          data: {
            revisionId: id,
            organizationId: org,
            registrationId: registration.id,
            status: 'ready',
            previewKey: mediaKey(org, id, 'preview'),
            width: 32,
            height: 24,
            format: 'png',
          },
        });
        await writeImmutable(mediaKey(org, id, 'original'), original);
        await writeImmutable(
          mediaKey(org, id, 'preview'),
          (await processPhoto(original, config.imageRules)).preview,
        );
      }
    }
    await beforeFreeze?.({
      owner,
      org,
      editionId: edition.id,
      registrationId: registration.id,
      participantId: participant,
      participantCookie: participantAccount?.cookie,
      admin,
    });
    await (await import('./admit-ready')).admitReady(admin, org, edition.id);
    const candidates = await juryPreparationCandidates(
      admin,
      org,
      edition.id,
      1,
    );
    const frozen =
      (await owner.juryRelease.findFirst({
        where: { organizationId: org, editionId: edition.id },
      })) ??
      (await freezeJurySelection(admin, org, edition.id, {
        editionVersion: 1,
        selection: candidates.map(({ entryId, entryVersion, photos }) => ({
          entryId,
          entryVersion,
          photos,
        })),
      }));
    await prepareJuryImages(admin, org, edition.id, { editionVersion: 1 });
    const images = await owner.juryImage.findMany({
      where: { organizationId: org },
      orderBy: { id: 'asc' },
    });
    const processCopies = async () => {
      for (const image of images)
        await processJuryImage(worker, { id: image.id, generation: 1 });
    };
    if (processImages) {
      await processCopies();
      // A real E2E worker can own the render claim: processJuryImage then
      // returns without doing that render itself. Observe durable completion
      // before returning a fixture that promises usable private images.
      const deadline = Date.now() + 10000;
      while (true) {
        const unfinished = await owner.juryImage.findMany({
          where: { organizationId: org, status: { not: 'ready' } },
          select: { status: true },
        });
        if (!unfinished.length) break;
        if (
          unfinished.some((image) => image.status === 'failed') ||
          Date.now() >= deadline
        )
          throw new Error(
            `Jury fixture images not ready: ${unfinished.map((image) => image.status).join(',')}`,
          );
        await delay(20);
      }
    }
    const sectionWork = await owner.juryReleaseWork.findFirstOrThrow({
      where: { releaseId: frozen.id, sectionCode: 'S' },
      include: { photos: true },
    });
    const image = await owner.juryImage.findFirstOrThrow({
      where: {
        releaseId: frozen.id,
        revisionId: sectionWork.photos[0].revisionId,
      },
    });
    return {
      owner,
      org,
      admin,
      juror,
      juryActor,
      legacyCookie,
      verifiedCookie,
      enrollment,
      edition,
      calendar,
      invitation,
      assignment,
      frozen,
      image,
      registration,
      at,
      cleanup,
      processCopies,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
