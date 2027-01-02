import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { draftInvitationResponse } from './draft-invitations-http';

const mock = vi.hoisted(() => ({
  getSession: vi.fn(),
  reply: vi.fn(),
  read: vi.fn(),
}));
vi.mock('../auth', () => ({
  authentication: () => ({ api: { getSession: mock.getSession } }),
}));
vi.mock('./draft-invitations', () => ({
  replyToDraftInvitation: mock.reply,
  ownDraftInvitations: mock.read,
}));
const origin = 'http://127.0.0.1:3100';
const reply = { invitationId: randomUUID(), version: 1, decision: 'declined' };
const call = (body?: string, method = body === undefined ? 'GET' : 'POST') =>
  draftInvitationResponse(
    new Request(origin + '/api/jury/draft-invitations', {
      method,
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body,
    }),
    { kind: 'own' },
  );
beforeEach(() => {
  vi.stubEnv('APP_URL', origin);
  mock.getSession.mockResolvedValue({
    user: { id: 'verified', emailVerified: true, twoFactorEnabled: true },
    session: { id: 'current' },
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it('treats a lost acknowledgement as unknown and does not replay the decision', async () => {
  mock.reply.mockRejectedValue(new Error('internal SQL detail'));
  const response = await call(JSON.stringify(reply));
  expect(response.status).toBe(503);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  expect(await response.json()).toEqual({
    code: 'OUTCOME_UNKNOWN',
    message: 'Esito non confermato. Ricarica gli inviti prima di riprovare.',
    requestId: expect.any(String),
  });
  expect(mock.reply).toHaveBeenCalledExactlyOnceWith(
    {
      id: 'verified',
      sessionId: 'current',
      emailVerified: true,
      twoFactorEnabled: true,
    },
    reply,
  );
});
it('returns private errors for unavailable reads including HEAD', async () => {
  mock.read.mockRejectedValue(new Error('internal SQL detail'));
  for (const method of ['GET', 'HEAD']) {
    const response = await call(undefined, method);
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toContain(
      'private, no-store',
    );
    if (method === 'HEAD') expect(await response.text()).toBe('');
    else
      expect(await response.json()).toMatchObject({
        code: 'TEMPORARILY_UNAVAILABLE',
      });
  }
});
it('rejects invalid input before dispatch', async () => {
  for (const data of [
    '{',
    ' '.repeat(8192) + JSON.stringify(reply),
    JSON.stringify({ ...reply, sessionId: 'other' }),
    JSON.stringify({ ...reply, version: 2147483648 }),
  ]) {
    expect((await call(data)).status).toBe(400);
  }
  expect(mock.reply).not.toHaveBeenCalled();
});
