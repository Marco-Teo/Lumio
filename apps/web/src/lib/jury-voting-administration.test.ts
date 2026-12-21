import { describe, it, expect } from 'vitest';
import {
  confirmVotingInput,
  activateVotingInput,
  votingMethodLabel,
  votingOverviewSchema,
} from './jury-voting-administration';

describe('administrative voting contracts', () => {
  it('only confirms score-1-5-v1 and rejects client identity, version and rules manipulation', () => {
    expect(
      confirmVotingInput.parse({ editionVersion: 1, contract: 'score-1-5-v1' }),
    ).toEqual({ editionVersion: 1, contract: 'score-1-5-v1' });
    for (const contract of ['1-5', 'score-1-10-v1', '', null])
      expect(
        confirmVotingInput.safeParse({ editionVersion: 1, contract }).success,
      ).toBe(false);
    expect(
      confirmVotingInput.safeParse({
        editionVersion: 1,
        contract: 'score-1-5-v1',
        actorId: 'other',
      }).success,
    ).toBe(false);
    expect(
      activateVotingInput.safeParse({ editionVersion: 0, rulesId: 'unknown' })
        .success,
    ).toBe(false);
  });
  it('preserves labels for all configured modes without converting unsupported ones', () => {
    for (const mode of [
      '1-5',
      '1-10',
      'yes-no',
      'admission',
      'shortlist',
      'ranking',
    ])
      expect(votingMethodLabel(mode)).not.toBe('Metodo non supportato');
    expect(votingMethodLabel('future')).toBe('Metodo non supportato');
    expect(votingMethodLabel(null)).toBe('Non configurato');
  });
  it('strict observation contract excludes individual or aggregate scores', () => {
    expect(
      votingOverviewSchema.safeParse({ scores: [5], average: 5 }).success,
    ).toBe(false);
  });
});
