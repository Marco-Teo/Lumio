import { randomUUID } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import {
  fetchVote,
  receiptIsCurrent,
  sameDecision,
  votePath,
} from './jury-vote-client';

const current = {
  code: randomUUID(),
  rulesId: randomUUID(),
  contract: 'score-1-5-v1' as const,
  grantToken: 'a'.repeat(64),
  state: 'scored' as const,
  score: 3,
  version: 1,
  updatedAt: '2026-12-20T10:00:00Z',
};
const receipt = {
  code: current.code,
  rulesId: current.rulesId,
  contract: current.contract,
  state: current.state,
  score: 3,
  version: 1,
  updatedAt: current.updatedAt,
  commandId: randomUUID(),
  changed: true,
};
afterEach(() => vi.unstubAllGlobals());
it('distinguishes states and historical receipts from a current evaluation', () => {
  expect(sameDecision({ state: 'unrated' }, { state: 'abstained' })).toBe(
    false,
  );
  expect(receiptIsCurrent(receipt, current)).toBe(true);
  expect(receiptIsCurrent(receipt, { ...current, version: 2 })).toBe(false);
  expect(receiptIsCurrent(receipt, { ...current, score: 4 })).toBe(false);
  expect(receiptIsCurrent(receipt, { ...current, rulesId: randomUUID() })).toBe(
    false,
  );
});
it('uses a private no-store request and strict output validation', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(Response.json({ kind: 'current', evaluation: current }));
  vi.stubGlobal('fetch', fetch);
  const path = votePath(randomUUID(), 'A/B', current.code);
  expect(path).toContain('/sections/A%2FB/works/');
  await expect(
    fetchVote(path, new AbortController().signal),
  ).resolves.toMatchObject({ kind: 'current' });
  expect(fetch.mock.calls[0][1]).toMatchObject({
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
  });
  fetch.mockResolvedValueOnce(
    Response.json({
      kind: 'current',
      evaluation: { ...current, author: 'private' },
    }),
  );
  await expect(
    fetchVote(path, new AbortController().signal),
  ).rejects.toMatchObject({ code: 'TEMPORARY_ERROR' });
});
it('preserves the exact command on retry and treats lost responses as unconfirmed', async () => {
  const command = {
    rulesId: current.rulesId,
    grantToken: current.grantToken,
    expectedVersion: 0,
    commandId: receipt.commandId,
    decision: { state: 'scored' as const, score: 3 },
  };
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(
      new DOMException('private network details', 'TimeoutError'),
    )
    .mockResolvedValueOnce(Response.json({ kind: 'receipt', receipt }));
  vi.stubGlobal('fetch', fetch);
  const signal = new AbortController().signal;
  await expect(fetchVote('/private', signal, command)).rejects.toMatchObject({
    code: 'SAVE_UNCONFIRMED',
  });
  await expect(fetchVote('/private', signal, command)).resolves.toMatchObject({
    kind: 'receipt',
  });
  expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[1][1].body);
});
it('accepts only typed error codes, never an arbitrary server message', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      Response.json(
        {
          code: 'VERSION_CONFLICT',
          message: 'private SQL',
          requestId: randomUUID(),
          outcome: 'not-applied',
        },
        { status: 409 },
      ),
    ),
  );
  await expect(
    fetchVote('/private', new AbortController().signal),
  ).rejects.toMatchObject({
    code: 'VERSION_CONFLICT',
    status: 409,
    message: 'Valutazione non disponibile',
  });
});
