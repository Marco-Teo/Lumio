import { randomUUID } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { Prisma } from '@lumio/database';
import { JuryVoteError, readJuryVote, writeJuryVote } from './voting';

const mock = vi.hoisted(() => ({
  query: vi.fn(),
  execute: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock('../database', () => ({
  database: () => ({ $transaction: mock.transaction }),
}));
const actor = { id: randomUUID(), sessionId: randomUUID() };
const target = {
  editionId: randomUUID(),
  sectionCode: 'S',
  workCode: randomUUID(),
};
const input = {
  rulesId: randomUUID(),
  grantToken: 'a'.repeat(64),
  expectedVersion: 0,
  commandId: randomUUID(),
  decision: { state: 'scored', score: 3 },
};
const receipt = {
  code: target.workCode,
  rulesId: input.rulesId,
  contract: 'score-1-5-v1',
  state: 'scored',
  score: 3,
  version: 1,
  updatedAt: '2026-12-19T10:00:00Z',
  commandId: input.commandId,
  changed: true,
};
function sql(message: string, code = 'P0001') {
  return new Prisma.PrismaClientKnownRequestError('private database details', {
    code: 'P2010',
    clientVersion: '7.10.1',
    meta: {
      driverAdapterError: {
        cause: { originalCode: code, originalMessage: message },
      },
    },
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  mock.execute.mockResolvedValue(0);
  mock.query.mockResolvedValue([{ value: receipt }]);
  mock.transaction.mockImplementation(async (action) =>
    action({ $executeRaw: mock.execute, $queryRaw: mock.query }),
  );
});
it('returns a receipt only after the transaction commit completes', async () => {
  let commit!: () => void, entered!: () => void;
  const gate = new Promise<void>((r) => {
    commit = r;
  });
  const inside = new Promise<void>((r) => {
    entered = r;
  });
  mock.transaction.mockImplementationOnce(async (action) => {
    const result = await action({
      $executeRaw: mock.execute,
      $queryRaw: mock.query,
    });
    entered();
    await gate;
    return result;
  });
  let settled = false;
  const result = writeJuryVote(actor, target, input).finally(() => {
    settled = true;
  });
  await inside;
  expect(settled).toBe(false);
  commit();
  expect(await result).toEqual(receipt);
  expect(mock.transaction.mock.calls[0][1]).toEqual({
    isolationLevel: 'ReadCommitted',
    maxWait: 2000,
    timeout: 8000,
  });
  expect(mock.execute.mock.calls[0][0].join('')).toContain('statement_timeout');
});
it('maps only whitelisted SQL errors, never internal messages', async () => {
  for (const [message, status, code] of [
    ['JURY_SESSION_INVALID', 401, 'SESSION_INVALID'],
    ['JURY_MFA_REQUIRED', 403, 'MFA_REQUIRED'],
    ['JURY_VOTE_STALE', 409, 'VERSION_CONFLICT'],
    ['JURY_VOTE_CONTEXT_STALE', 409, 'CONTEXT_STALE'],
    ['JURY_VOTE_COMMAND_CONFLICT', 409, 'COMMAND_CONFLICT'],
    ['JURY_VOTING_UNAVAILABLE', 404, 'VOTING_UNAVAILABLE'],
  ] as const) {
    mock.query.mockRejectedValueOnce(sql(message));
    await expect(writeJuryVote(actor, target, input)).rejects.toMatchObject({
      status,
      code,
      outcome: 'not-applied',
    });
  }
  mock.query.mockRejectedValueOnce(sql('private path and SQL query'));
  await expect(writeJuryVote(actor, target, input)).rejects.toMatchObject({
    status: 503,
    code: 'SAVE_UNCONFIRMED',
    outcome: 'unknown',
  });
});
it('classifies a closed window only from the authorized SQL discovery, never guessed IDs', async () => {
  mock.query
    .mockRejectedValueOnce(sql('JURY_UNAVAILABLE'))
    .mockResolvedValueOnce([
      {
        items: [
          {
            editionId: target.editionId,
            editionName: 'Synthetic',
            sectionCode: 'S',
            sectionName: 'Section',
            status: 'closed',
            startsAt: null,
            endsAt: null,
            timeZone: null,
          },
        ],
      },
    ]);
  await expect(readJuryVote(actor, target)).rejects.toMatchObject({
    status: 409,
    code: 'VOTING_CLOSED',
  });
  mock.query
    .mockRejectedValueOnce(sql('JURY_UNAVAILABLE'))
    .mockResolvedValueOnce([{ items: [] }]);
  await expect(readJuryVote(actor, target)).rejects.toMatchObject({
    status: 404,
    code: 'ACCESS_UNAVAILABLE',
  });
});
it('distinguishes known rolled-back SQL timeouts from ambiguous transaction or connection failures', async () => {
  for (const code of ['55P03', '57014', '40P01', '40001']) {
    mock.query.mockRejectedValueOnce(sql('private details', code));
    await expect(writeJuryVote(actor, target, input)).rejects.toMatchObject({
      status: 503,
      code: 'TEMPORARY_ERROR',
      outcome: 'not-applied',
    });
  }
  mock.transaction.mockRejectedValueOnce(
    new Prisma.PrismaClientKnownRequestError('private', {
      code: 'P2028',
      clientVersion: '7.10.1',
    }),
  );
  await expect(writeJuryVote(actor, target, input)).rejects.toMatchObject({
    code: 'SAVE_UNCONFIRMED',
    outcome: 'unknown',
  });
});
it('rejects invalid SQL outputs as service errors and observes cancellation before commit', async () => {
  mock.query.mockResolvedValueOnce([
    { value: { ...receipt, author: 'private' } },
  ]);
  await expect(writeJuryVote(actor, target, input)).rejects.toBeInstanceOf(
    JuryVoteError,
  );
  const controller = new AbortController();
  controller.abort();
  const calls = mock.transaction.mock.calls.length;
  await expect(
    writeJuryVote(actor, target, input, controller.signal),
  ).rejects.toMatchObject({ status: 499, outcome: 'not-applied' });
  expect(mock.transaction.mock.calls.length).toBe(calls);
});
it('distinguishes cancellation before commit from a response lost after commit', async () => {
  const before = new AbortController();
  mock.query.mockImplementationOnce(async () => {
    before.abort();
    return [{ value: receipt }];
  });
  await expect(
    writeJuryVote(actor, target, input, before.signal),
  ).rejects.toMatchObject({ status: 499, outcome: 'not-applied' });
  const after = new AbortController();
  mock.transaction.mockImplementationOnce(async (action) => {
    const result = await action({
      $executeRaw: mock.execute,
      $queryRaw: mock.query,
    });
    after.abort(); // Simulate cancellation after the transaction callback committed.
    return result;
  });
  await expect(
    writeJuryVote(actor, target, input, after.signal),
  ).rejects.toMatchObject({
    status: 503,
    code: 'SAVE_UNCONFIRMED',
    outcome: 'unknown',
  });
});
