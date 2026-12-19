import { describe, expect, it } from 'vitest';
import { matchItems, parseVoiceEntry, unitLevelFor } from './voiceEntry';

const item = (id: string, name: string, unit1 = 'carton', unit2: string | null = 'pkt') =>
  ({ id, name, unit1, unit2, unit3: null }) as never;

describe('parseVoiceEntry', () => {
  it('reads name, quantity, unit and rate', () => {
    expect(parseVoiceEntry('Choco Pie 5 carton 2550')).toEqual({
      name: 'choco pie',
      qty: '5',
      unitWord: 'carton',
      rate: '2550',
    });
    expect(parseVoiceEntry('oil 2')).toEqual({ name: 'oil', qty: '2', unitWord: null, rate: null });
    expect(parseVoiceEntry('sugar')).toEqual({
      name: 'sugar',
      qty: null,
      unitWord: null,
      rate: null,
    });
    expect(parseVoiceEntry('5 10')).toBeNull();
    expect(parseVoiceEntry('   ')).toBeNull();
  });
});

describe('matchItems', () => {
  const items = [item('a', 'Sugar 1kg'), item('b', 'Sugar 5kg'), item('c', 'Oil')];
  it('an exact name wins; otherwise every containing name is returned (never a guess)', () => {
    expect(matchItems(items, 'oil').map((i) => i.id)).toEqual(['c']);
    expect(matchItems(items, 'sugar').map((i) => i.id)).toEqual(['a', 'b']);
    expect(matchItems(items, 'rice')).toEqual([]);
  });
});

describe('unitLevelFor', () => {
  it('matches unit names, allowing a plural', () => {
    expect(unitLevelFor(item('a', 'x'), 'cartons')).toBe(1);
    expect(unitLevelFor(item('a', 'x'), 'PKT')).toBe(2);
    expect(unitLevelFor(item('a', 'x'), 'box')).toBeNull();
    expect(unitLevelFor(item('a', 'x'), null)).toBeNull();
  });
});

import { voiceToEntry as v2e } from './voiceEntry';
describe('voiceToEntry (K9)', () => {
  it('converts Devanagari digits and splits on aur/और/and', () => {
    expect(v2e('चीनी २ kg और दाल १')).toBe('चीनी 2 kg, दाल 1');
    expect(v2e('sugar 2 kg aur  maggi 5')).toBe('sugar 2 kg, maggi 5');
    expect(v2e('kurkure 12 and lays 3')).toBe('kurkure 12, lays 3');
  });
});
import { joinPhrases } from './voiceEntry';

describe('joinPhrases (continuous mic)', () => {
  const fin = (t: string) => Object.assign([{ transcript: t }], { isFinal: true });
  const mid = (t: string) => Object.assign([{ transcript: t }], { isFinal: false });
  it('one phrase per pause, interim kept apart, blanks skipped', () => {
    expect(joinPhrases([fin('sugar 2 kg'), fin(' '), fin('dal 1 kg'), mid('ma')])).toEqual({
      final: 'sugar 2 kg, dal 1 kg',
      interim: 'ma',
    });
  });
  it('Android repeats: a phrase that starts with the previous one replaces it', () => {
    expect(joinPhrases([fin('cheeni'), fin('cheeni 4 kilo'), fin('atta 5 kilo')]).final).toBe(
      'cheeni 4 kilo, atta 5 kilo',
    );
    expect(joinPhrases([fin('चीनी 4 किलो'), fin('आटा 5 किलो')]).final).toBe(
      'चीनी 4 किलो, आटा 5 किलो',
    );
    expect(joinPhrases([fin('dal 1'), fin('dal 10')]).final).toBe('dal 1, dal 10');
    expect(joinPhrases([fin('Atta 1 kg'), fin('atta 1 kg')]).final).toBe('atta 1 kg');
  });
});
