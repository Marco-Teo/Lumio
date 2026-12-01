import { describe, expect, it } from 'vitest';
import {
  readinessObservationSchema,
  readinessProblems,
  type ReadinessObservation,
} from './registration-readiness';

const observation = (): ReadinessObservation => ({
  observedAt: '2026-12-01T10:00:00Z',
  contentToken: 'a'.repeat(64),
  organizationActive: true,
  editionPublished: true,
  editionVersionMatches: true,
  window: 'open',
  works: [
    {
      id: 'work',
      sectionCode: 'S',
      title: 'Titolo',
      technicalReady: true,
      photos: [{ position: 1, status: 'ready' }],
    },
  ],
});
describe('readiness explanations', () => {
  it('uses the authoritative technical result without requiring every section or an admission', () => {
    expect(readinessProblems(observation(), true, true)).toEqual([]);
    const data = observation();
    data.works[0].technicalReady = false;
    expect(readinessProblems(data, true, true).map((p) => p.code)).toEqual([
      'work_incomplete',
    ]);
  });
  it.each([
    'pending',
    'failed',
    'rejected',
    'missing_revision',
    'missing_processing',
  ] as const)('explains %s photographs independently', (status) => {
    const data = observation();
    data.works[0].technicalReady = false;
    data.works[0].photos[0].status = status;
    expect(readinessProblems(data, true, true)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: `photo_${status}`,
          entryId: 'work',
          position: 1,
        }),
      ]),
    );
  });
  it('distinguishes content completeness from availability and free-only scope', () => {
    const data = observation();
    data.works = [];
    data.window = 'closed';
    data.organizationActive =
      data.editionPublished =
      data.editionVersionMatches =
        false;
    expect(readinessProblems(data, false, false).map((p) => p.code)).toEqual([
      'profile_incomplete',
      'no_active_work',
      'unsupported_payment_mode',
      'organization_suspended',
      'edition_unavailable',
      'edition_version_changed',
      'registration_closed',
    ]);
  });
  it('rejects unexpected storage fields in the private SQL projection', () => {
    expect(
      readinessObservationSchema.safeParse({
        ...observation(),
        storageKey: 'private',
      }).success,
    ).toBe(false);
  });
});
