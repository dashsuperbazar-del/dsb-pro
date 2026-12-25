import { describe, expect, it } from 'vitest';
import { findSimilarParty, unpaidDays, partyNamed, partyOffer } from './partyNames';

const parties = [{ name: 'M.b lal Hindustan' }, { name: 'Tinku H.pada' }, { name: 'Shyam' }];

describe('findSimilarParty', () => {
  it('catches spacing, dots, case and small typos', () => {
    expect(findSimilarParty('M. B lal Hindustan', parties)?.name).toBe('M.b lal Hindustan');
    expect(findSimilarParty('tinku hpada', parties)?.name).toBe('Tinku H.pada');
    expect(findSimilarParty('Tinku H.padaa', parties)?.name).toBe('Tinku H.pada');
    expect(findSimilarParty('shyam', parties)?.name).toBe('Shyam');
  });
  it('does not flag different short names or blanks', () => {
    expect(findSimilarParty('Ram', parties)).toBeNull();
    expect(findSimilarParty('Goenka', parties)).toBeNull();
    expect(findSimilarParty('  ', parties)).toBeNull();
  });
});

describe('partyNamed', () => {
  it('Hindi and Odia names that differ only in vowel signs are different parties', () => {
    expect(partyNamed('राम ट्रेडर्स', [{ name: 'रमा ट्रेडर्स' }])).toBeNull();
    expect(partyNamed('ସୀତା', [{ name: 'ସୁତା' }])).toBeNull();
    expect(partyNamed('राम  ट्रेडर्स', [{ name: 'राम ट्रेडर्स' }])?.name).toBe('राम ट्रेडर्स');
  });
});

describe('partyOffer', () => {
  const list = [{ name: 'Jai Traders' }, { name: 'Raj Traders' }];
  it('offers the exact party, never a near one listed before it', () => {
    expect(partyOffer('raj traders', list)).toEqual({
      party: list[1],
      exact: true,
      canAdd: false,
    });
  });
  it('offers a one-letter typo as a question and still allows adding', () => {
    expect(partyOffer('Raj Trader', list)).toEqual({ party: list[1], exact: false, canAdd: true });
    expect(partyOffer('Vij Traders', list)).toEqual({ party: null, exact: false, canAdd: true });
  });
  it('two parties with the same name: neither is offered, and no third is made', () => {
    const twins = [{ name: 'Raj Traders' }, { name: 'RAJ TRADERS' }];
    expect(partyOffer('Raj Traders', twins)).toEqual({ party: null, exact: false, canAdd: false });
  });
});

describe('unpaidDays', () => {
  it('takes the oldest and the newest bill with money still due', () => {
    expect(
      unpaidDays([
        { ageDays: 150, clampedDuePaise: '0' },
        { ageDays: 96, clampedDuePaise: '500' },
        { ageDays: 10, clampedDuePaise: '100' },
      ]),
    ).toEqual({ oldest: 96, newest: 10 });
    expect(unpaidDays([])).toBeNull();
  });
});
