// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest';
import { clearMisses, listMisses, missesAsText, recordMiss, recordPick } from './missedPhrases';

beforeEach(() => localStorage.clear());

test('counts the same phrase once (case/space-insensitive), most frequent first', () => {
  recordMiss('s1', 'atta 1 kilo 5 maggi', 'asked', 1);
  recordMiss('s1', 'basmti', 'not in items', 2);
  recordMiss('s1', '  Basmti ', 'not in items', 3);
  const l = listMisses('s1');
  expect(l.map((m) => [m.text, m.n])).toEqual([
    ['basmti', 2],
    ['atta 1 kilo 5 maggi', 1],
  ]);
  expect(listMisses('other-shop')).toEqual([]);
});

test('a pick is kept with its phrase and shows in the copy text; clear empties it', () => {
  recordMiss('s1', 'basmti 2', 'not in items', 1);
  recordPick('s1', 'Basmti 2', 'Basmati rice 1kg', 2);
  recordPick('s1', 'never missed', 'x', 3);
  expect(missesAsText(listMisses('s1'))).toBe(
    '1× "basmti 2" — not in items → picked Basmati rice 1kg',
  );
  clearMisses('s1');
  expect(listMisses('s1')).toEqual([]);
});

test('keeps the newest 100; one-letter input and broken storage are ignored', () => {
  for (let i = 0; i < 105; i++) recordMiss('s1', `word${i}`, 'not understood', i);
  const l = listMisses('s1');
  expect(l).toHaveLength(100);
  expect(l.some((m) => m.text === 'word0')).toBe(false);
  recordMiss('s1', 'x', 'not understood');
  expect(listMisses('s1')).toHaveLength(100);
  localStorage.setItem('dsb-qb-misses:s2', '{bad json');
  expect(listMisses('s2')).toEqual([]);
});
