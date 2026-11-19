import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { juryWorkSchema } from './access';
it('keeps jury responses strict and deeply readonly, with only anonymous asset references', () => {
  const work = {
    code: randomUUID(),
    photos: [{ position: 1, assetId: randomUUID() }],
  };
  const value = juryWorkSchema.parse(work);
  expect(Object.isFrozen(value)).toBe(true);
  expect(Object.isFrozen(value.photos)).toBe(true);
  expect(Object.isFrozen(value.photos[0])).toBe(true);
  for (const extra of [
    { name: 'Identity' },
    { revisionId: randomUUID() },
    { sourceKey: 'private/path' },
    { title: 'Private title' },
  ]) {
    expect(juryWorkSchema.safeParse({ ...work, ...extra }).success).toBe(false);
    expect(
      juryWorkSchema.safeParse({
        ...work,
        photos: [{ ...work.photos[0], ...extra }],
      }).success,
    ).toBe(false);
  }
});
