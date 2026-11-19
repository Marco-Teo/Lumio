import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import {
  open,
  readFile,
  rename,
  writeFile,
  type FileHandle,
} from 'node:fs/promises';
import { resolve } from 'node:path';
import { Transform } from 'node:stream';
import { mediaRoot } from '@lumio/media/storage';
import {
  juryAccessFixture,
  requestHeaders,
  responseCookies,
} from '../fixtures/jury-access';
import { authentication } from '../../apps/web/src/server/auth';
import { database } from '../../apps/web/src/server/database';
import { totp } from '../e2e/helpers';
import { releaseJuryImages } from '../../apps/web/src/server/jury/access';
import {
  saveJuryCalendar,
  createJuryInvitation,
  acceptJuryInvitation,
} from '../../apps/web/src/server/jury/administration';
import { revokeJuryAssignment } from '../../apps/web/src/server/jury/preparation';
import { GET as worksGet } from '../../apps/web/src/app/api/jury/editions/[editionId]/sections/[sectionCode]/works/route';
import {
  GET as imageGet,
  HEAD as imageHead,
} from '../../apps/web/src/app/api/jury/editions/[editionId]/sections/[sectionCode]/images/[assetId]/route';
import { POST as adminPost } from '../../apps/web/src/app/api/v1/organizations/[organizationId]/jury/[editionId]/route';

test('jury release and HTTP access require verified sessions, exact grants, current windows and intact private copies', async (t) => {
  const f = await juryAccessFixture();
  const { owner, org, admin, juror, edition, image } = f;
  const photoPath = resolve(mediaRoot(), org, 'jury', image.id);
  const imageBytes = await readFile(photoPath);
  const sessionHeaders = requestHeaders(f.verifiedCookie);
  const works = (
    headers = sessionHeaders,
    sectionCode = 'S',
    editionId = edition.id,
  ) =>
    worksGet(
      new Request(
        `http://127.0.0.1:3100/api/jury/editions/${editionId}/sections/${sectionCode}/works`,
        { headers },
      ),
      { params: Promise.resolve({ editionId, sectionCode }) },
    );
  const photo = (
    headers = sessionHeaders,
    assetId = image.id,
    sectionCode = 'S',
  ) =>
    imageGet(
      new Request(
        `http://127.0.0.1:3100/api/jury/editions/${edition.id}/sections/${sectionCode}/images/${assetId}`,
        { headers },
      ),
      {
        params: Promise.resolve({
          editionId: edition.id,
          sectionCode,
          assetId,
        }),
      },
    );
  const originalSnapshots = await owner.registration.findUniqueOrThrow({
    where: { id: f.registration.id },
  });
  const originalManifest = await owner.juryReleasePhoto.findMany({
    where: { releaseId: f.frozen.id },
    orderBy: { revisionId: 'asc' },
  });
  try {
    await t.test(
      'successful enrollment attests only its new session; old and anonymous sessions remain denied',
      async () => {
        assert.equal(
          await owner.jurySessionMfa.count({
            where: { sessionId: f.juryActor.sessionId },
          }),
          1,
        );
        assert.equal((await works()).status, 404); // prepared is not released
        assert.equal((await works(new Headers())).status, 401);
        assert.equal((await works(requestHeaders(f.legacyCookie))).status, 403);
        const validCode = totp(f.enrollment.totpURI);
        const failed = await authentication().api.verifyTOTP({
          headers: requestHeaders(f.legacyCookie),
          body: { code: validCode === '000000' ? '111111' : '000000' },
          asResponse: true,
        });
        assert.ok(failed.status >= 400);
        const legacy = await authentication().api.getSession({
          headers: requestHeaders(f.legacyCookie),
        });
        assert.ok(legacy);
        assert.equal(
          await owner.jurySessionMfa.count({
            where: { sessionId: legacy.session.id },
          }),
          0,
        );
        assert.equal((await photo(requestHeaders(admin.cookie))).status, 403); // no jury MFA proof
      },
    );
    await t.test(
      'a factor version changed after observation cannot mint proof for a pre-MFA session',
      async () => {
        const legacy = await authentication().api.getSession({
          headers: requestHeaders(f.legacyCookie),
        });
        assert.ok(legacy);
        const factor = await owner.twoFactor.findFirstOrThrow({
          where: { userId: juror.id },
        });
        const digest = createHash('sha256').update(factor.secret).digest('hex');
        await owner.twoFactor.update({
          where: { id: factor.id },
          data: { secret: 'changed-after-successful-verification' },
        });
        try {
          await database().$transaction(async (tx) => {
            await tx.$executeRaw`SELECT set_config('app.user_id',${juror.id},true)`;
            await tx.$queryRaw`SELECT public.jury_record_session_mfa(${legacy.session.id},'totp',${factor.id},${digest})::text`;
          });
          assert.equal(
            await owner.jurySessionMfa.count({
              where: { sessionId: legacy.session.id },
            }),
            0,
          );
          assert.equal((await works()).status, 403); // old proof is also tied to the factor digest
        } finally {
          await owner.twoFactor.update({
            where: { id: factor.id },
            data: { secret: factor.secret },
          });
        }
      },
    );
    await t.test(
      'release fails on missing/altered copies or incomplete tasks and rejects unauthorized input',
      async () => {
        await rename(photoPath, `${photoPath}.test-held`);
        try {
          await assert.rejects(
            releaseJuryImages(admin, org, edition.id, { editionVersion: 1 }),
            /copia/,
          );
        } finally {
          await rename(`${photoPath}.test-held`, photoPath);
        }
        await writeFile(photoPath, Buffer.alloc(imageBytes.length, 0));
        try {
          await assert.rejects(
            releaseJuryImages(admin, org, edition.id, { editionVersion: 1 }),
            /copia/,
          );
        } finally {
          await writeFile(photoPath, imageBytes);
        }
        const other = await owner.juryImage.findFirstOrThrow({
          where: { organizationId: org, id: { not: image.id } },
        });
        await owner.juryImage.delete({ where: { id: other.id } });
        try {
          await assert.rejects(
            releaseJuryImages(admin, org, edition.id, { editionVersion: 1 }),
            /copie/,
          );
        } finally {
          await owner.juryImage.create({ data: other });
        }
        await assert.rejects(
          releaseJuryImages(juror, org, edition.id, { editionVersion: 1 }),
        );
        await assert.rejects(
          releaseJuryImages(admin, org, edition.id, { editionVersion: 2 }),
        );
        const response = await adminPost(
          new Request(
            `http://127.0.0.1:3100/api/v1/organizations/${org}/jury/${edition.id}`,
            {
              method: 'POST',
              headers: requestHeaders(admin.cookie),
              body: JSON.stringify({
                operation: 'releaseImages',
                data: { editionVersion: 1, fingerprint: 'client-controlled' },
              }),
            },
          ),
          {
            params: Promise.resolve({
              organizationId: org,
              editionId: edition.id,
            }),
          },
        );
        assert.equal(response.status, 400);
        assert.equal(
          await owner.juryReleaseAccess.count({
            where: { organizationId: org },
          }),
          0,
        );
      },
    );
    await t.test(
      'administrative session expiry during hashing prevents the first release confirmation',
      async () => {
        const sample = await open(photoPath, 'r');
        const prototype = Object.getPrototypeOf(sample) as {
          createReadStream: FileHandle['createReadStream'];
        };
        const original = prototype.createReadStream;
        await sample.close();
        let started!: () => void, resume!: () => void;
        const entered = new Promise<void>((r) => (started = r)),
          gate = new Promise<void>((r) => (resume = r));
        const mocked = t.mock.method(
          prototype,
          'createReadStream',
          function (
            this: FileHandle,
            ...args: Parameters<FileHandle['createReadStream']>
          ) {
            const stream = original.apply(this, args);
            return stream.pipe(
              new Transform({
                transform(chunk, encoding, callback) {
                  void encoding;
                  started();
                  void gate.then(() => callback(null, chunk));
                },
              }),
            ) as unknown as ReturnType<FileHandle['createReadStream']>;
          },
        );
        const saved = await owner.session.findUniqueOrThrow({
          where: { id: admin.sessionId },
        });
        try {
          const pending = releaseJuryImages(admin, org, edition.id, {
            editionVersion: 1,
          });
          const rejected = assert.rejects(
            pending,
            (error: unknown) =>
              error instanceof Error &&
              'status' in error &&
              error.status === 401,
          );
          await entered;
          await owner.session.update({
            where: { id: admin.sessionId },
            data: { expiresAt: new Date(0) },
          });
          resume();
          await rejected;
          assert.equal(
            await owner.juryReleaseAccess.count({
              where: { organizationId: org },
            }),
            0,
          );
          assert.equal(
            await owner.auditEvent.count({
              where: { organizationId: org, action: 'jury.released' },
            }),
            0,
          );
        } finally {
          resume();
          mocked.mock.restore();
          await owner.session.update({
            where: { id: admin.sessionId },
            data: { expiresAt: saved.expiresAt },
          });
        }
      },
    );
    await t.test(
      'concurrent releases are idempotent and auditable, without changing the frozen manifest',
      async () => {
        await Promise.all([
          releaseJuryImages(admin, org, edition.id, { editionVersion: 1 }),
          releaseJuryImages(admin, org, edition.id, { editionVersion: 1 }),
        ]);
        assert.equal(
          await owner.juryReleaseAccess.count({
            where: { organizationId: org },
          }),
          1,
        );
        assert.equal(
          await owner.auditEvent.count({
            where: { organizationId: org, action: 'jury.released' },
          }),
          1,
        );
        assert.deepEqual(
          await owner.juryReleasePhoto.findMany({
            where: { releaseId: f.frozen.id },
            orderBy: { revisionId: 'asc' },
          }),
          originalManifest,
        );
        assert.deepEqual(
          await owner.registration.findUniqueOrThrow({
            where: { id: f.registration.id },
          }),
          originalSnapshots,
        );
      },
    );
    await t.test(
      'the HTTP contract exposes only anonymous work and asset codes, never identities or paths',
      async () => {
        const response = await works();
        assert.equal(response.status, 200);
        const data = (await response.json()) as {
          items: {
            code: string;
            photos: { position: number; assetId: string }[];
          }[];
          next: null;
        };
        assert.deepEqual(Object.keys(data).sort(), ['items', 'next']);
        assert.equal(data.items.length, 1);
        assert.deepEqual(Object.keys(data.items[0]).sort(), ['code', 'photos']);
        assert.deepEqual(Object.keys(data.items[0].photos[0]).sort(), [
          'assetId',
          'position',
        ]);
        const text = JSON.stringify(data);
        for (const privateValue of [
          f.registration.id,
          juror.email,
          image.revisionId,
          org,
          'original/',
          'Identifying private title',
        ])
          assert.equal(text.includes(privateValue), false);
        const delivered = await photo();
        assert.equal(delivered.status, 200);
        assert.deepEqual(
          Buffer.from(await delivered.arrayBuffer()),
          imageBytes,
        );
        const simultaneous = await Promise.all([photo(), photo()]);
        for (const response of simultaneous) {
          assert.equal(response.status, 200);
          assert.deepEqual(
            Buffer.from(await response.arrayBuffer()),
            imageBytes,
          );
        }
        for (const res of [response, delivered]) {
          assert.match(res.headers.get('cache-control')!, /private.*no-store/);
          assert.equal(res.headers.get('vary'), 'Cookie');
          assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
          assert.equal(res.headers.get('etag'), null);
          assert.equal(res.headers.get('location'), null);
        }
        assert.equal(
          delivered.headers.get('content-disposition'),
          'inline; filename="jury.png"',
        );
        assert.equal(
          (await photo(sessionHeaders, image.revisionId)).status,
          404,
        );
        assert.equal((await works(sessionHeaders, 'T')).status, 404);
        const otherImage = await owner.juryImage.findFirstOrThrow({
          where: { organizationId: org, id: { not: image.id } },
        });
        assert.equal(
          (await photo(sessionHeaders, otherImage.id, 'S')).status,
          404,
        );
        const knownDenied = await photo(sessionHeaders, otherImage.id, 'S'),
          unknownDenied = await photo(sessionHeaders, randomUUID(), 'S');
        assert.equal(knownDenied.status, unknownDenied.status);
        assert.equal(
          (await knownDenied.json()).message,
          (await unknownDenied.json()).message,
        );
        assert.equal(
          (await works(sessionHeaders, 'S', randomUUID())).status,
          404,
        );
        const head = await imageHead(
          new Request('http://127.0.0.1:3100/ignored', {
            headers: sessionHeaders,
          }),
          {
            params: Promise.resolve({
              editionId: edition.id,
              sectionCode: 'S',
              assetId: image.id,
            }),
          },
        );
        assert.equal(head.status, 200);
        assert.equal((await head.arrayBuffer()).byteLength, 0);
      },
    );
    await t.test(
      'missing or corrupted ready files deny delivery with no fallback and no cache',
      async () => {
        await rename(photoPath, `${photoPath}.test-held`);
        try {
          const res = await photo();
          assert.equal(res.status, 404);
          assert.match(res.headers.get('cache-control')!, /no-store/);
        } finally {
          await rename(`${photoPath}.test-held`, photoPath);
        }
        await writeFile(photoPath, Buffer.alloc(imageBytes.length, 0));
        try {
          assert.equal((await photo()).status, 404);
        } finally {
          await writeFile(photoPath, imageBytes);
        }
      },
    );
    await t.test(
      'email, MFA and unforeseen participant conflicts are rechecked on every request',
      async () => {
        for (const field of ['emailVerified', 'twoFactorEnabled'] as const) {
          await owner.user.update({
            where: { id: juror.id },
            data: { [field]: false },
          });
          try {
            assert.equal((await works()).status, 403);
          } finally {
            await owner.user.update({
              where: { id: juror.id },
              data: { [field]: true },
            });
          }
        }
        await owner.organization.update({
          where: { id: org },
          data: { status: 'suspended' },
        });
        try {
          assert.equal((await works()).status, 404);
        } finally {
          await owner.organization.update({
            where: { id: org },
            data: { status: 'active' },
          });
        }
        for (const field of ['concludedAt', 'finalizedAt'] as const) {
          await owner.juryCalendar.update({
            where: { editionId: edition.id },
            data: { [field]: new Date() },
          });
          try {
            assert.equal((await works()).status, 404);
          } finally {
            await owner.juryCalendar.update({
              where: { editionId: edition.id },
              data: { [field]: null },
            });
          }
        }
        const jurorPerson = await owner.person.findUniqueOrThrow({
          where: { userId: juror.id },
        });
        const participant = await owner.person.findUniqueOrThrow({
          where: { id: f.registration.personId },
        });
        await owner.person.update({
          where: { id: jurorPerson.id },
          data: { userId: null },
        });
        await owner.person.update({
          where: { id: participant.id },
          data: { userId: juror.id },
        });
        try {
          assert.equal((await works()).status, 404);
        } finally {
          await owner.person.update({
            where: { id: participant.id },
            data: { userId: participant.userId },
          });
          await owner.person.update({
            where: { id: jurorPerson.id },
            data: { userId: juror.id },
          });
        }
      },
    );
    await t.test(
      'accepted invitation expiry does not undo acceptance; pending/expired/revoked invitations never authorize',
      async () => {
        await owner.juryInvitation.update({
          where: { id: f.invitation.id },
          data: { expiresAt: new Date(0) },
        });
        assert.equal((await works()).status, 200);
        for (const status of ['pending', 'revoked'] as const) {
          await owner.juryInvitation.update({
            where: { id: f.invitation.id },
            data: {
              status,
              acceptedAt: status === 'pending' ? null : new Date(),
              revokedAt: status === 'revoked' ? new Date() : null,
            },
          });
          assert.equal((await works()).status, 404);
        }
        await owner.juryInvitation.update({
          where: { id: f.invitation.id },
          data: { status: 'accepted', acceptedAt: new Date(), revokedAt: null },
        });
      },
    );
    await t.test(
      'time bounds are authoritative and a closed window requires explicit reopening',
      async () => {
        await owner.juryCalendar.update({
          where: { editionId: edition.id },
          data: { startsAt: new Date(Date.now() + 30000) },
        });
        assert.equal((await works()).status, 404);
        await owner.juryCalendar.update({
          where: { editionId: edition.id },
          data: {
            startsAt: new Date(f.at(-1)),
            endsAt: new Date(Date.now() - 1),
          },
        });
        assert.equal((await photo()).status, 404);
        const input = {
          editionVersion: 1,
          version: 1,
          startsAt: f.at(-1),
          endsAt: f.at(1),
          timeZone: 'Europe/Rome',
        };
        await assert.rejects(
          saveJuryCalendar(admin, org, edition.id, {
            ...input,
            operation: 'save',
          }),
          /riapertura/,
        );
        await saveJuryCalendar(admin, org, edition.id, {
          ...input,
          operation: 'reopen',
        });
        await saveJuryCalendar(admin, org, edition.id, {
          ...input,
          version: 2,
          endsAt: f.at(2),
          operation: 'save',
        });
        assert.equal((await works()).status, 200);
      },
    );
    await t.test(
      'calendar changes made while access waits for the edition lock are enforced',
      async () => {
        let pending: Promise<Response> | undefined;
        try {
          await owner.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM edition WHERE id=${edition.id} FOR UPDATE`;
            pending = works();
            let blocked = false;
            for (let i = 0; i < 100; i++) {
              const [row] = await tx.$queryRaw<
                { waiting: boolean }[]
              >`SELECT EXISTS(SELECT 1 FROM pg_locks WHERE NOT granted AND transactionid::text=pg_current_xact_id()::text) AS waiting`;
              if (row.waiting) {
                blocked = true;
                break;
              }
              await new Promise((resolve) => setTimeout(resolve, 10));
            }
            assert.equal(blocked, true);
            await tx.juryCalendar.update({
              where: { editionId: edition.id },
              data: { startsAt: new Date(Date.now() + 30000) },
            });
          });
          assert.ok(pending);
          assert.equal((await pending).status, 404);
        } finally {
          await owner.juryCalendar.update({
            where: { editionId: edition.id },
            data: { startsAt: new Date(f.at(-1)) },
          });
        }
      },
    );
    await t.test(
      'revocation and time/session expiry during integrity verification win before admission',
      async () => {
        for (const change of ['window', 'session', 'revocation'] as const) {
          const sample = await open(photoPath, 'r');
          const prototype = Object.getPrototypeOf(sample) as {
            createReadStream: FileHandle['createReadStream'];
          };
          const original = prototype.createReadStream;
          await sample.close();
          let started!: () => void, resume!: () => void;
          const entered = new Promise<void>((r) => (started = r)),
            gate = new Promise<void>((r) => (resume = r));
          const mocked = t.mock.method(
            prototype,
            'createReadStream',
            function (
              this: FileHandle,
              ...args: Parameters<FileHandle['createReadStream']>
            ) {
              const stream = original.apply(this, args);
              if (args[0]?.autoClose === false)
                return stream.pipe(
                  new Transform({
                    transform(chunk, encoding, callback) {
                      void encoding;
                      started();
                      void gate.then(() => callback(null, chunk));
                    },
                  }),
                ) as unknown as ReturnType<FileHandle['createReadStream']>;
              return stream;
            },
          );
          try {
            const pending = photo();
            await entered;
            const savedSession = await owner.session.findUniqueOrThrow({
              where: { id: f.juryActor.sessionId },
            });
            if (change === 'window')
              await owner.juryCalendar.update({
                where: { editionId: edition.id },
                data: { endsAt: new Date(Date.now() - 1) },
              });
            else if (change === 'session')
              await owner.session.update({
                where: { id: f.juryActor.sessionId },
                data: { expiresAt: new Date(0) },
              });
            else
              await revokeJuryAssignment(admin, org, edition.id, {
                editionVersion: 1,
                assignmentId: f.assignment.id,
                version: 1,
              });
            resume();
            assert.equal(
              (await pending).status,
              change === 'session' ? 401 : 404,
            );
            if (change === 'session')
              await owner.session.update({
                where: { id: f.juryActor.sessionId },
                data: { expiresAt: savedSession.expiresAt },
              });
            if (change === 'window')
              await saveJuryCalendar(admin, org, edition.id, {
                editionVersion: 1,
                version: 3,
                startsAt: f.at(-1),
                endsAt: f.at(2),
                timeZone: 'Europe/Rome',
                operation: 'reopen',
              });
          } finally {
            resume();
            mocked.mock.restore();
          }
        }
        await saveJuryCalendar(admin, org, edition.id, {
          editionVersion: 1,
          version: 4,
          startsAt: f.at(-1),
          endsAt: f.at(3),
          timeZone: 'Europe/Rome',
          operation: 'save',
        });
        assert.equal((await works()).status, 404); // neither extension nor a release retry revives it
      },
    );
    await t.test(
      'an admitted download may complete after revocation, but every later request is denied',
      async () => {
        const invite = await createJuryInvitation(admin, org, edition.id, {
          editionVersion: 1,
          email: juror.email,
          sections: ['T'],
        });
        const [assigned] = await acceptJuryInvitation(juror, {
          invitationId: invite.id,
          version: 1,
        });
        const result = await works(sessionHeaders, 'T');
        const data = (await result.json()) as {
          items: { photos: { assetId: string }[] }[];
        };
        const admitted = await photo(
          sessionHeaders,
          data.items[0].photos[0].assetId,
          'T',
        );
        assert.equal(admitted.status, 200);
        await revokeJuryAssignment(admin, org, edition.id, {
          editionVersion: 1,
          assignmentId: assigned.id,
          version: 1,
        });
        assert.ok((await admitted.arrayBuffer()).byteLength > 0);
        assert.equal(
          (await photo(sessionHeaders, data.items[0].photos[0].assetId, 'T'))
            .status,
          404,
        );
      },
    );
    await t.test(
      'backup login attests its new session; failed verification, disabled sessions and expired sessions do not authorize',
      async () => {
        const challenge = await authentication().api.signInEmail({
          body: { email: juror.email, password: juror.password },
          asResponse: true,
        });
        const cookie = responseCookies(challenge);
        const wrong = await authentication().api.verifyBackupCode({
          headers: requestHeaders(cookie),
          body: { code: 'invalid' },
          asResponse: true,
        });
        assert.ok(wrong.status >= 400);
        const accepted = await authentication().api.verifyBackupCode({
          headers: requestHeaders(cookie),
          body: { code: f.enrollment.backupCodes[0] },
          asResponse: true,
        });
        assert.equal(accepted.status, 200);
        const headers = requestHeaders(responseCookies(accepted, cookie));
        const active = await authentication().api.getSession({ headers });
        assert.ok(active);
        assert.equal(
          await owner.jurySessionMfa.count({
            where: { sessionId: active.session.id },
          }),
          1,
        );
        await owner.session.update({
          where: { id: active.session.id },
          data: { expiresAt: new Date(0) },
        });
        assert.equal((await works(headers)).status, 401);
        const disabled = await authentication().api.verifyBackupCode({
          headers: requestHeaders(f.legacyCookie),
          body: { code: f.enrollment.backupCodes[2], disableSession: true },
          asResponse: true,
        });
        assert.equal(disabled.status, 200);
        const legacy = await authentication().api.getSession({
          headers: requestHeaders(f.legacyCookie),
        });
        assert.ok(legacy);
        assert.equal(
          await owner.jurySessionMfa.count({
            where: { sessionId: legacy.session.id },
          }),
          0,
        );
        assert.equal((await works(requestHeaders(f.legacyCookie))).status, 403);
      },
    );
    await t.test(
      'remembered-device sign-in does not create a session MFA proof for jury access',
      async () => {
        const challenge = await authentication().api.signInEmail({
          body: { email: juror.email, password: juror.password },
          asResponse: true,
        });
        const cookie = responseCookies(challenge);
        const verified = await authentication().api.verifyBackupCode({
          headers: requestHeaders(cookie),
          body: { code: f.enrollment.backupCodes[1], trustDevice: true },
          asResponse: true,
        });
        assert.equal(verified.status, 200);
        const trusted = responseCookies(verified, cookie);
        const login = await authentication().api.signInEmail({
          headers: requestHeaders(trusted),
          body: { email: juror.email, password: juror.password },
          asResponse: true,
        });
        assert.equal(login.status, 200);
        const remembered = requestHeaders(responseCookies(login, trusted));
        const active = await authentication().api.getSession({
          headers: remembered,
        });
        assert.ok(active);
        assert.equal(
          await owner.jurySessionMfa.count({
            where: { sessionId: active.session.id },
          }),
          0,
        );
        assert.equal((await works(remembered)).status, 403);
      },
    );
    await t.test(
      'runtime SQL cannot mutate publications, attest arbitrary sessions or read jury tables directly',
      async () => {
        await assert.rejects(
          database().juryReleaseAccess.deleteMany({
            where: { organizationId: org },
          }),
        );
        await assert.rejects(database().jurySessionMfa.findMany());
        const legacy = await authentication().api.getSession({
          headers: requestHeaders(f.legacyCookie),
        });
        assert.ok(legacy);
        await assert.rejects(
          database()
            .$queryRaw`SELECT public.jury_record_session_mfa(${legacy.session.id},'totp')::text`,
        );
        await assert.rejects(
          database()
            .$queryRaw`SELECT public.jury_release_confirm(${org},${edition.id},1,${f.frozen.id},'invalid')`,
        );
        assert.equal(
          await owner.jurySessionMfa.count({
            where: { sessionId: legacy.session.id },
          }),
          0,
        );
        assert.equal(
          (
            await owner.juryRelease.findUniqueOrThrow({
              where: { id: f.frozen.id },
            })
          ).state,
          'frozen',
        );
        const signedOut = await authentication().api.signOut({
          headers: sessionHeaders,
          asResponse: true,
        });
        assert.equal(signedOut.status, 200);
        assert.equal((await works()).status, 401);
        assert.equal(
          await owner.jurySessionMfa.count({
            where: { sessionId: f.juryActor.sessionId },
          }),
          0,
        );
      },
    );
  } finally {
    await f.cleanup();
  }
});
