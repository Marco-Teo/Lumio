import { test, expect } from '@playwright/test';
import { juryAccessFixture, requestHeaders } from '../fixtures/jury-access';
import { revokeJuryAssignment } from '../../apps/web/src/server/jury/preparation';

test('real jury HTTP routes require release and session MFA, deliver privately and honor revocation', async ({
  request,
}) => {
  const f = await juryAccessFixture();
  const list = `/api/jury/editions/${f.edition.id}/sections/S/works`;
  const image = `/api/jury/editions/${f.edition.id}/sections/S/images/${f.image.id}`;
  const headers = Object.fromEntries(requestHeaders(f.verifiedCookie));
  try {
    expect((await request.get(list)).status()).toBe(401);
    expect((await request.get(list, { headers })).status()).toBe(404);
    const release = () =>
      request.post(`/api/v1/organizations/${f.org}/jury/${f.edition.id}`, {
        headers: Object.fromEntries(requestHeaders(f.admin.cookie)),
        data: { operation: 'releaseImages', data: { editionVersion: 1 } },
      });
    expect((await release()).status()).toBe(200);
    expect((await release()).status()).toBe(200);
    expect(
      (
        await request.get(list, {
          headers: Object.fromEntries(requestHeaders(f.legacyCookie)),
        })
      ).status(),
    ).toBe(403);
    const listing = await request.get(list, { headers });
    expect(listing.status()).toBe(200);
    expect((await request.head(list, { headers })).status()).toBe(200);
    const body = await listing.json();
    expect(body.items).toHaveLength(1);
    expect(Object.keys(body.items[0]).sort()).toEqual(['code', 'photos']);
    expect(JSON.stringify(body)).not.toContain(f.image.revisionId);
    const photo = await request.get(image, { headers });
    expect(photo.status()).toBe(200);
    expect(photo.headers()['cache-control']).toContain('no-store');
    expect(photo.headers()['content-type']).toBe('image/png');
    expect(photo.headers()['location']).toBeUndefined();
    expect((await photo.body()).subarray(0, 4)).toEqual(
      Buffer.from([137, 80, 78, 71]),
    );
    expect((await request.head(image, { headers })).status()).toBe(200);
    const conditional = await request.get(image, {
      headers: { ...headers, 'If-None-Match': '*', Range: 'bytes=0-0' },
    });
    expect(conditional.status()).toBe(200);
    expect((await conditional.body()).length).toBe((await photo.body()).length);
    await revokeJuryAssignment(f.admin, f.org, f.edition.id, {
      editionVersion: 1,
      assignmentId: f.assignment.id,
      version: 1,
    });
    const denied = await request.get(image, {
      headers: { ...headers, 'If-None-Match': '*', Range: 'bytes=0-0' },
    });
    expect(denied.status()).toBe(404);
    expect((await request.head(image, { headers })).status()).toBe(404);
    expect((await request.head(list, { headers })).status()).toBe(404);
    expect(denied.headers()['cache-control']).toContain('no-store');
    expect(
      await f.owner.auditEvent.count({
        where: { organizationId: f.org, action: 'jury.released' },
      }),
    ).toBe(1);
  } finally {
    await f.cleanup();
  }
});
