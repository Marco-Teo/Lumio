import { expect, it } from 'vitest';
import { emptyEdition } from '../../lib/competitions';
import { canProposeDraftInvitation } from '../../lib/jury-draft-invitations';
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

it('versions general regulations across all invited sections without reviving an old consent', () => {
  const original = { ...configuration, regulations: 'Regola A' };
  const scope = {
    organizationId: 'org',
    editionId: 'edition',
    sections: sectionMandates,
  };
  const unchanged = nextMandates(
    { ...original, regulations: '  Regola A\n' },
    keys,
    { configuration: original, sectionMandates },
  );
  expect(unchanged).toEqual(sectionMandates);
  const corrected = { ...original, regulations: 'Regola A.' };
  const changed = nextMandates(corrected, keys, {
    configuration: original,
    sectionMandates,
  })!;
  expect(changed).toEqual(keys.map((key) => ({ key, revision: 2 })));
  const saved = { configuration: corrected, sectionMandates: changed };
  expect(nextMandates(corrected, keys, saved)).toEqual(changed);
  const restored = nextMandates(original, keys, saved)!;
  expect(restored).toEqual(keys.map((key) => ({ key, revision: 3 })));
  for (const sections of [changed, restored]) {
    expect(
      canProposeDraftInvitation('accepted', scope, { ...scope, sections }),
    ).toBe(false);
  }
});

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
