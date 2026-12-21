import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { juryVoteResponse } from './voting-http';

const mock = vi.hoisted(() => ({
  session: vi.fn(),
  read: vi.fn(),
  write: vi.fn(),
}));
vi.mock('./access', () => ({ jurySession: mock.session }));
vi.mock('./voting', async (original) => ({
  ...(await original<typeof import('./voting')>()),
  readJuryVote: mock.read,
  writeJuryVote: mock.write,
}));
const target = {
  editionId: randomUUID(),
  sectionCode: 'S',
  workCode: randomUUID(),
};
const current = {
  code: target.workCode,
  rulesId: randomUUID(),
  contract: 'score-1-5-v1',
  grantToken: 'a'.repeat(64),
  state: 'unrated',
  score: null,
  version: 0,
  updatedAt: null,
};
const request = (body: string, signal?: AbortSignal) =>
  new Request('http://127.0.0.1:3100/vote', {
    method: 'POST',
    headers: {
      Origin: 'http://127.0.0.1:3100',
      'Content-Type': 'application/json',
    },
    body,
    signal,
  });
beforeEach(() => {
  vi.stubEnv('APP_URL', 'http://127.0.0.1:3100');
  mock.session.mockResolvedValue({ id: 'actor', sessionId: 'session' });
  mock.read.mockResolvedValue(current);
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
it('uses explicit current/receipt envelopes and no-store headers on GET and HEAD', async () => {
  const get = await juryVoteResponse(
    new Request('http://127.0.0.1:3100/vote'),
    target,
  );
  expect(await get.json()).toEqual({ kind: 'current', evaluation: current });
  const head = await juryVoteResponse(
    new Request('http://127.0.0.1:3100/vote', { method: 'HEAD' }),
    target,
    true,
  );
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  for (const r of [get, head]) {
    expect(r.headers.get('Cache-Control')).toContain('private, no-store');
    expect(r.headers.get('Vary')).toBe('Cookie');
    expect(r.headers.has('ETag')).toBe(false);
  }
});
it('rejects wrong Origin, oversized or malformed JSON and query parameters without writing', async () => {
  const foreign = request('{}');
  foreign.headers.set('Origin', 'https://other.invalid');
  expect((await juryVoteResponse(foreign, target)).status).toBe(403);
  for (const payload of ['{', ' '.repeat(4097)]) {
    const r = await juryVoteResponse(request(payload), target);
    expect(r.status).toBe(400);
    expect(r.headers.get('Cache-Control')).toContain('no-store');
  }
  expect(
    (
      await juryVoteResponse(
        new Request('http://127.0.0.1:3100/vote?userId=other'),
        target,
      )
    ).status,
  ).toBe(400);
  expect(mock.write).not.toHaveBeenCalled();
});
it('bounds body reception and releases the operation slot after timeout', async () => {
  vi.useFakeTimers();
  const stream = new ReadableStream<Uint8Array>({ start() {} });
  const r = new Request('http://127.0.0.1:3100/vote', {
    method: 'POST',
    headers: {
      Origin: 'http://127.0.0.1:3100',
      'Content-Type': 'application/json',
    },
    body: stream,
    duplex: 'half',
  } as RequestInit);
  const response = juryVoteResponse(r, target);
  await vi.advanceTimersByTimeAsync(5001);
  expect((await response).status).toBe(408);
  expect(
    (await juryVoteResponse(new Request('http://127.0.0.1:3100/vote'), target))
      .status,
  ).toBe(200);
});
it('bounds concurrent work per account and releases all slots', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  mock.read.mockImplementation(async () => {
    await gate;
    return current;
  });
  const a = juryVoteResponse(new Request('http://127.0.0.1:3100/vote'), target);
  const b = juryVoteResponse(new Request('http://127.0.0.1:3100/vote'), target);
  await vi.waitFor(() => expect(mock.read).toHaveBeenCalledTimes(2));
  const busy = await juryVoteResponse(
    new Request('http://127.0.0.1:3100/vote'),
    target,
  );
  expect(busy.status).toBe(429);
  expect(busy.headers.get('Retry-After')).toBe('1');
  release();
  await Promise.all([a, b]);
});
it('never returns arbitrary error details to the client', async () => {
  mock.read.mockRejectedValueOnce(
    new Error('private database query and storage path'),
  );
  const response = await juryVoteResponse(
    new Request('http://127.0.0.1:3100/vote'),
    target,
  );
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain('private database');
});
