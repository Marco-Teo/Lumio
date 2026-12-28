import { expect, it } from 'vitest';
import { regulatoryCatalog } from './regulatory-profiles';
import {
  emptyEdition,
  editionSchema,
  editionWriteSchema,
} from './competitions';
import {
  freeSubmissionPolicyId,
  submissionInputSchema,
  supportsSubmission,
} from './registration-submission';

it('requires explicit exact free policy without reinterpreting historical editions', () => {
  const config = emptyEdition('Test', 'test', '2026');
  expect(supportsSubmission(config)).toBe(false);
  expect(editionSchema.parse(config).submissionPolicy).toBeUndefined();
  const enabled = {
    ...config,
    submissionPolicy: { id: freeSubmissionPolicyId },
  };
  expect(supportsSubmission(editionWriteSchema.parse(enabled))).toBe(true);
  for (const profile of regulatoryCatalog.profiles) {
    const guided = { ...config, regulatoryProfile: { id: profile.id } };
    expect(editionWriteSchema.parse(guided)).toEqual(guided);
    expect(
      editionWriteSchema.safeParse({
        ...guided,
        submissionPolicy: enabled.submissionPolicy,
      }).success,
    ).toBe(false);
  }
  expect(
    editionWriteSchema.safeParse({ ...enabled, paymentMode: 'manual' }).success,
  ).toBe(false);
  expect(
    editionWriteSchema.safeParse({
      ...enabled,
      submissionPolicy: { id: 'unknown' },
    }).success,
  ).toBe(false);
});
it('accepts only the versioned content proof, never client-owned receipt fields', () => {
  const input = { schemaVersion: 1, contentToken: 'a'.repeat(64) };
  expect(submissionInputSchema.safeParse(input).success).toBe(true);
  for (const extra of [
    { submittedAt: '2026-01-01' },
    { registrationId: 'other' },
    { userId: 'other' },
  ])
    expect(
      submissionInputSchema.safeParse({ ...input, ...extra }).success,
    ).toBe(false);
  expect(
    submissionInputSchema.safeParse({ ...input, schemaVersion: 2 }).success,
  ).toBe(false);
});
