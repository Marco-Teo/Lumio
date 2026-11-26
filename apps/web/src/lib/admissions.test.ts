import { describe, it, expect } from 'vitest';
import { admissionDecisionSchema, admissionStateLabel } from './admissions';
describe('administrative decisions', () => {
  it('never presents an invalidated decision as a current admission', () => {
    expect(admissionStateLabel({ state: 'admitted', needsReview: false })).toBe(
      'Ammessa',
    );
    expect(admissionStateLabel({ state: 'rejected', needsReview: false })).toBe(
      'Rifiutata',
    );
    expect(admissionStateLabel({ state: 'pending', needsReview: false })).toBe(
      'Da esaminare',
    );
    expect(admissionStateLabel({ state: 'admitted', needsReview: true })).toBe(
      'Da riesaminare',
    );
    expect(admissionStateLabel({ state: 'rejected', needsReview: true })).toBe(
      'Da riesaminare',
    );
    expect(
      admissionStateLabel({
        state: 'pending',
        needsReview: false,
        historicalFrozen: true,
      }),
    ).toContain('ammissione retroattiva non richiesta');
  });
  const base = { entryId: 'work', token: 'a'.repeat(64), decisionVersion: 0 };
  it('requires a nonempty rejection reason and rejects unexpected fields', () => {
    expect(
      admissionDecisionSchema.safeParse({
        ...base,
        state: 'rejected',
        reason: '  ',
      }).success,
    ).toBe(false);
    expect(
      admissionDecisionSchema.safeParse({
        ...base,
        state: 'rejected',
        reason: 'Non pertinente al tema',
      }).success,
    ).toBe(true);
    expect(
      admissionDecisionSchema.safeParse({
        ...base,
        state: 'admitted',
        organizationId: 'forged',
      }).success,
    ).toBe(false);
  });
  it('validates the reviewed content token and decision version', () => {
    expect(
      admissionDecisionSchema.safeParse({ ...base, state: 'admitted' }).success,
    ).toBe(true);
    expect(
      admissionDecisionSchema.safeParse({
        ...base,
        state: 'admitted',
        decisionVersion: -1,
      }).success,
    ).toBe(false);
    expect(
      admissionDecisionSchema.safeParse({
        ...base,
        state: 'admitted',
        token: 'old',
      }).success,
    ).toBe(false);
  });
});
