import { describe, expect, it } from 'vitest';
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
