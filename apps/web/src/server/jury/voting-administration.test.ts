import { beforeEach, it, expect, vi } from 'vitest';
import { changeVoting } from './voting-administration';
const mock = vi.hoisted(() => ({
  manage: vi.fn(),
  query: vi.fn(),
  execute: vi.fn(),
  audit: vi.fn(),
}));
vi.mock('../competitions', async (original) => ({
  ...(await original<object>()),
  manage: mock.manage,
}));
const actor = {
  id: 'admin',
  emailVerified: true,
  twoFactorEnabled: true,
  sessionId: 'session',
};
const before = {
  editionVersion: 1,
  editionStatus: 'published',
  configuredMethod: '1-5',
  manifestMethod: '1-5',
  compatible: true,
  manifestFrozen: true,
  released: true,
  rulesId: null,
  contract: null,
  confirmedAt: null,
  activatedAt: null,
  calendarState: 'open',
  startsAt: '2026-12-20T00:00:00Z',
  endsAt: '2026-12-22T00:00:00Z',
  timeZone: 'UTC',
  observedAt: '2026-12-21T00:00:00Z',
  canConfirm: true,
  canActivate: false,
};
const after = {
  ...before,
  rulesId: '01234567-1234-4234-8234-012345678901',
  contract: 'score-1-5-v1',
  confirmedAt: '2026-12-21T00:00:00Z',
  canActivate: true,
};
const tx = {
  $queryRaw: mock.query,
  $executeRaw: mock.execute,
  auditEvent: { create: mock.audit },
};
const input = { editionVersion: 1, contract: 'score-1-5-v1' };
beforeEach(() => {
  vi.clearAllMocks();
  mock.query
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ value: before }])
    .mockResolvedValueOnce([{ id: after.rulesId }])
    .mockResolvedValueOnce([{ value: after }]);
  mock.audit.mockResolvedValue({});
  mock.manage.mockImplementation(async (_actor, _org, action) =>
    action(tx, 'membership'),
  );
});
it('confirms only after commit and writes the audit through the same tenant transaction', async () => {
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const inside = new Promise<void>((resolve) => {
    entered = resolve;
  });
  mock.manage.mockImplementationOnce(async (_actor, _org, action) => {
    const result = await action(tx, 'membership');
    entered();
    await gate;
    return result;
  });
  let settled = false;
  const operation = changeVoting(
    actor,
    'org',
    'edition',
    'confirmVoting',
    input,
  ).finally(() => {
    settled = true;
  });
  await inside;
  expect(settled).toBe(false);
  expect(mock.audit).toHaveBeenCalledOnce();
  expect(mock.audit.mock.calls[0][0].data).toMatchObject({
    organizationId: 'org',
    actorUserId: actor.id,
    actorMembershipId: 'membership',
    action: 'jury.voting.confirmed',
  });
  release();
  expect(await operation).toEqual(after);
});
it('audit failure rejects the tenant transaction and never acknowledges confirmation', async () => {
  mock.audit.mockRejectedValueOnce(new Error('synthetic audit failure'));
  await expect(
    changeVoting(actor, 'org', 'edition', 'confirmVoting', input),
  ).rejects.toThrow('synthetic audit failure');
});
it('an already confirmed idempotent request does not append another audit', async () => {
  mock.query
    .mockReset()
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ value: after }])
    .mockResolvedValueOnce([{ id: after.rulesId }])
    .mockResolvedValueOnce([{ value: after }]);
  expect(
    await changeVoting(actor, 'org', 'edition', 'confirmVoting', input),
  ).toEqual(after);
  expect(mock.audit).not.toHaveBeenCalled();
});
