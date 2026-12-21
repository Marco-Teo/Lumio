import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  juryVoteInputSchema,
  juryVoteCurrentSchema,
  juryVoteReceiptSchema,
} from './jury-voting';

const input = () => ({
  rulesId: randomUUID(),
  grantToken: 'a'.repeat(64),
  expectedVersion: 0,
  commandId: randomUUID(),
  decision: { state: 'scored', score: 3 },
});
it('validates the exact score-1-5-v1 command without coercion or actor parameters', () => {
  for (const score of [1, 2, 3, 4, 5])
    expect(
      juryVoteInputSchema.parse({
        ...input(),
        decision: { state: 'scored', score },
      }).decision,
    ).toEqual({ state: 'scored', score });
  for (const score of [0, 6, 1.5, '3', null])
    expect(
      juryVoteInputSchema.safeParse({
        ...input(),
        decision: { state: 'scored', score },
      }).success,
    ).toBe(false);
  for (const state of ['unrated', 'abstained']) {
    expect(
      juryVoteInputSchema.safeParse({ ...input(), decision: { state } })
        .success,
    ).toBe(true);
    expect(
      juryVoteInputSchema.safeParse({
        ...input(),
        decision: { state, score: null },
      }).success,
    ).toBe(false);
  }
  for (const extra of [
    { userId: randomUUID() },
    { organizationId: randomUUID() },
    { releaseId: randomUUID() },
    { photoId: randomUUID() },
  ])
    expect(
      juryVoteInputSchema.safeParse({ ...input(), ...extra }).success,
    ).toBe(false);
  for (const expectedVersion of [-1, 0.5, 2147483648])
    expect(
      juryVoteInputSchema.safeParse({ ...input(), expectedVersion }).success,
    ).toBe(false);
});
it('keeps strict, readonly current-state and receipt contracts, with coherent nulls and versions', () => {
  const current = {
    code: randomUUID(),
    rulesId: randomUUID(),
    grantToken: 'a'.repeat(64),
    contract: 'score-1-5-v1',
    state: 'unrated',
    score: null,
    version: 0,
    updatedAt: null,
  };
  expect(Object.isFrozen(juryVoteCurrentSchema.parse(current))).toBe(true);
  for (const change of [
    { state: 'scored' },
    { score: 1 },
    { version: 1 },
    { organizationId: randomUUID() },
    { storageKey: 'private' },
  ])
    expect(
      juryVoteCurrentSchema.safeParse({ ...current, ...change }).success,
    ).toBe(false);
  const { grantToken: _grant, ...base } = current;
  expect(_grant).toMatch(/^[a-f0-9]{64}$/);
  const receipt = { ...base, commandId: randomUUID(), changed: false };
  expect(juryVoteReceiptSchema.safeParse(receipt).success).toBe(true);
  expect(
    juryVoteReceiptSchema.safeParse({ ...receipt, changed: true }).success,
  ).toBe(false);
});
