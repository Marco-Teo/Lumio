import { expect, it } from 'vitest';
import { emptyEdition } from '../../lib/competitions';
import { nextMandates } from './section-mandates';

const section = {
  name: 'Viaggi',
  code: 'V',
  theme: 'Viaggi',
  description: '',
  specificRules: '',
  minImages: 2,
  maxImages: 5,
  type: 'portfolio' as const,
  feeCents: 0,
};
const configuration = {
  ...emptyEdition('Foto', 'foto', '26'),
  sections: [section, { ...section, code: 'B' }],
};
const sectionMandates = nextMandates(configuration, undefined, null)!;
const keys = sectionMandates.map((m) => m.key);
const previous = { configuration, sectionMandates };

it.each([
  { theme: 'Asia' },
  { specificRules: 'Solo notturne' },
  { minImages: 3 },
  { maxImages: 6 },
  { type: 'single' as const, minImages: 1, maxImages: 1 },
])('increments only the changed mandate %o', (change) => {
  expect(
    nextMandates(
      {
        ...configuration,
        sections: [{ ...section, ...change }, configuration.sections[1]],
      },
      keys,
      previous,
    ),
  ).toEqual([{ key: keys[0], revision: 2 }, sectionMandates[1]]);
});
it('preserves editorial fields, but applies common conditions to every section', () => {
  expect(
    nextMandates(
      {
        ...configuration,
        paymentMode: 'manual',
        sections: [
          {
            ...section,
            feeCents: 100,
            name: 'Foto',
            description: 'Testo',
            code: 'X',
          },
          configuration.sections[1],
        ],
      },
      keys,
      previous,
    ),
  ).toEqual(sectionMandates);
  for (const change of [
    { votingMethod: '1-10' as const },
    { juryAt: '2027-05-01T10:00:00Z' },
  ]) {
    expect(
      nextMandates({ ...configuration, ...change }, keys, previous),
    ).toEqual(keys.map((key) => ({ key, revision: 2 })));
  }
});
it('requires explicit continuity for tracked drafts and ignores no unknown keys', () => {
  for (const proposed of [undefined, [], [keys[0]], [keys[1], keys[1]]])
    expect(nextMandates(configuration, proposed, previous)).toBeNull();
  expect(nextMandates(configuration, keys, null)).toBeNull();
});
