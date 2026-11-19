import { expect, it } from 'vitest';
import { jurySelectionSchema } from './preparation';

const work = {
  entryId: 'private-work-id',
  entryVersion: 1,
  photos: [{ position: 1, revisionId: 'private-revision-id' }],
};
it('accepts only revision expectations, never client-selected identity, code or storage fields', () => {
  expect(jurySelectionSchema.parse(work)).toEqual(work);
  for (const key of [
    'anonymousCode',
    'author',
    'organizationId',
    'storageKey',
    'ready',
  ])
    expect(
      jurySelectionSchema.safeParse({ ...work, [key]: 'forged' }).success,
    ).toBe(false);
  expect(
    jurySelectionSchema.safeParse({
      ...work,
      photos: [{ ...work.photos[0], original: true }],
    }).success,
  ).toBe(false);
});
it('rejects empty, fractional and out-of-range photo expectations', () => {
  expect(jurySelectionSchema.safeParse({ ...work, photos: [] }).success).toBe(
    false,
  );
  for (const position of [0, 1.5, 101])
    expect(
      jurySelectionSchema.safeParse({
        ...work,
        photos: [{ ...work.photos[0], position }],
      }).success,
    ).toBe(false);
});
