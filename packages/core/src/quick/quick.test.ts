import { describe, expect, it } from 'vitest';
import { quantityTimesPaise } from '../fixedPoint';
import { qtyForAmount, unitStepPlaces } from './amountQty';
import {
  evaluate,
  initialCalc,
  pressCalc,
  tapePush,
  tapeTotal,
  tapeUndo,
  type CalcKey,
  type CalcState,
} from './calcEngine';
import { createPressGuard, pressKeypad } from './keypad';
import { parseQuickEntry } from './quickEntry';
import { formatRational, parseRational, rat, toPaise } from './rational';
import { isBelowCost, marginBp, markupBp, paiseForTier } from './unitCost';

const items = [
  { id: 'i1', name: 'Basmati rice', uses: 0 },
  { id: 'i2', name: 'Oil', uses: 0 },
  { id: 'i3', name: 'Sugar', uses: 0 },
];

describe('quick add parser (Calculator cases, paise)', () => {
  it('rupees become an amount entry', () => {
    expect(parseQuickEntry('rice 20rs', items)).toMatchObject({
      kind: 'amount',
      name: 'Basmati rice',
      amountPaise: 2000,
    });
    expect(parseQuickEntry('sugar ₹45', items)).toMatchObject({
      kind: 'amount',
      amountPaise: 4500,
      item: { id: 'i3' },
    });
    expect(parseQuickEntry('rs 50 oil', items)).toMatchObject({
      kind: 'amount',
      amountPaise: 5000,
      item: { id: 'i2' },
    });
    expect(parseQuickEntry('sugar 90 rupees', items)).toMatchObject({ amountPaise: 9000 });
    expect(parseQuickEntry('rs.12.50 sugar', items)).toMatchObject({ amountPaise: 1250 });
  });
  it('unknown item with rupees keeps the typed name and no item', () => {
    expect(parseQuickEntry('soap 20rs', items)).toMatchObject({
      kind: 'amount',
      name: 'soap',
      item: null,
      amountPaise: 2000,
    });
  });
  it('quantities and unit words', () => {
    expect(parseQuickEntry('sugar 2kg', items)).toMatchObject({
      kind: 'qty',
      qty: '2',
      unitWord: 'kg',
      item: { id: 'i3' },
    });
    expect(parseQuickEntry('sugar 500g', items)).toMatchObject({ qty: '500', unitWord: 'g' });
    expect(parseQuickEntry('2 kg rice', items)).toMatchObject({
      qty: '2',
      unitWord: 'kg',
      name: 'Basmati rice',
    });
    expect(parseQuickEntry('kurkure 2', items)).toMatchObject({
      kind: 'qty',
      name: 'kurkure',
      qty: '2',
      unitWord: null,
      item: null,
    });
    expect(parseQuickEntry('oil', items)).toMatchObject({ qty: '1', item: { id: 'i2' } });
    expect(parseQuickEntry('10 marie', items)).toMatchObject({ name: 'marie', qty: '10' });
  });
  it('rejects empty, bare numbers and bare amounts', () => {
    expect(parseQuickEntry('', items)).toBeNull();
    expect(parseQuickEntry('20rs', items)).toBeNull();
    expect(parseQuickEntry('12 5', items)).toBeNull();
    expect(parseQuickEntry('sugar 0', items)).toBeNull();
  });
});

describe('₹X of an item never charges more than ₹X', () => {
  it('rice ₹20 at ₹120/kg', () => {
    expect(qtyForAmount(2000, 12000, 'kg')).toEqual({ qty: '0.166', linePaise: 1992 });
  });
  it('whole units round down', () => {
    expect(qtyForAmount(5000, 1200, 'pc')).toEqual({ qty: '4', linePaise: 4800 });
    expect(qtyForAmount(500, 1200, 'pc')).toBeNull();
    expect(unitStepPlaces('Kg')).toBe(3);
    expect(unitStepPlaces('g')).toBe(0);
  });
  it('property: rates ₹1–2000/kg × amounts ₹5–500', () => {
    for (let rate = 100; rate <= 200000; rate += 1373) {
      for (let amt = 500; amt <= 50000; amt += 997) {
        const r = qtyForAmount(amt, rate, 'kg');
        if (!r) continue;
        expect(r.linePaise).toBeLessThanOrEqual(amt);
        expect(r.linePaise).toBe(quantityTimesPaise(r.qty, rate));
        // one more gram would exceed or reach beyond the amount
        const next = ((Math.round(Number(r.qty) * 1000) + 1) / 1000).toFixed(3);
        expect(quantityTimesPaise(next, rate)).toBeGreaterThanOrEqual(amt); // one more gram reaches/passes ₹X
      }
    }
  });
});

const run = (keys: CalcKey[], s: CalcState = initialCalc()) => keys.reduce(pressCalc, s);
const d = (t: string): CalcKey[] =>
  [...t].map((c) =>
    c === '.'
      ? { k: 'dot' }
      : c === '+' || c === '-' || c === '×' || c === '÷'
        ? { k: 'op', op: c }
        : c === '='
          ? { k: 'equals' }
          : c === '%'
            ? { k: 'percent' }
            : { k: 'digit', d: c },
  );
const shown = (s: CalcState) => formatRational(s.result ?? rat(0n), 8, 'none');

describe('calculator engine', () => {
  it('exact decimals and precedence', () => {
    expect(shown(run(d('0.1+0.2=')))).toBe('0.3');
    expect(shown(run(d('100+500×60+30=')))).toBe('30130');
    expect(shown(run(d('10-4÷2=')))).toBe('8');
    expect(shown(run(d('1÷3×3=')))).toBe('1');
  });
  it('percent: 200+10% = 220, 50×10% = 5', () => {
    expect(shown(run(d('200+10%=')))).toBe('220');
    expect(shown(run(d('50×10%=')))).toBe('5');
    expect(shown(run(d('200-25%=')))).toBe('150');
  });
  it('divide by zero shows an error and recovers', () => {
    const s = run(d('5÷0='));
    expect(s.error).toBe('Cannot divide by 0');
    expect(shown(run(d('2+2='), s))).toBe('4');
  });
  it('operator replace, continue from result, history', () => {
    expect(shown(run(d('5+×3=')))).toBe('15');
    const s = run(d('2+3=+4='));
    expect(shown(s)).toBe('9');
    expect(s.history.map((h) => h.expr)).toEqual(['5+4', '2+3']);
  });
  it('GST add/remove and memory', () => {
    let s = run([...d('100'), { k: 'gst', rateBp: 1800, mode: 'add' }]);
    expect(shown(s)).toBe('118');
    s = pressCalc(s, { k: 'gst', rateBp: 1800, mode: 'remove' });
    expect(shown(s)).toBe('100');
    s = run([
      ...d('40'),
      { k: 'mplus' },
      { k: 'clear' },
      ...d('15'),
      { k: 'mminus' },
      { k: 'clear' },
      { k: 'mr' },
      { k: 'equals' },
    ]);
    expect(shown(s)).toBe('25');
  });
  it('digits: 00, leading zeros, one dot, back, max length', () => {
    expect(run(d('00')).entry).toBe('0');
    expect(run(d('1.2.3')).entry).toBe('1.23');
    expect(run([...d('123'), { k: 'back' }]).entry).toBe('12');
    expect(run(d('1234567890123456789')).entry).toHaveLength(15);
  });
  it('evaluate and paise rounding', () => {
    expect(toPaise(evaluate([parseRational('10'), '÷', parseRational('3')]))).toBe(333);
    expect(toPaise(parseRational('2.345'))).toBe(235);
    expect(formatRational(parseRational('1234567.5'))).toBe('12,34,567.5');
    expect(formatRational(parseRational('1234567'), 8, 'intl')).toBe('1,234,567');
  });
  it('tape add/sub/undo', () => {
    let t = tapePush([], 1, parseRational('40'));
    t = tapePush(t, 1, parseRational('50'));
    t = tapePush(t, -1, parseRational('10'));
    expect(formatRational(tapeTotal(t))).toBe('80');
    expect(formatRational(tapeTotal(tapeUndo(t)))).toBe('90');
  });
});

describe('review fixes', () => {
  it('names starting with digits', () => {
    expect(parseQuickEntry('7up 2', items)).toMatchObject({ name: '7up', qty: '2' });
    expect(parseQuickEntry('5 star 2', items)).toMatchObject({ name: '5 star', qty: '2' });
    expect(parseQuickEntry('7up', items)).toMatchObject({ name: '7up', qty: '1' });
    expect(parseQuickEntry('10 parle G', items)).toMatchObject({ name: 'parle G', qty: '10' });
    expect(parseQuickEntry('rice 2kg', items)).toMatchObject({ qty: '2', unitWord: 'kg' });
  });
  it('MR and % stay exact and the next digit starts fresh', () => {
    expect(shown(run([...d('1÷3='), { k: 'mplus' }, { k: 'mr' }, ...d('×3=')]))).toBe('1');
    expect(run([...d('5'), { k: 'mplus' }, { k: 'clear' }, { k: 'mr' }, ...d('3')]).entry).toBe(
      '3',
    );
    expect(run(d('20%5')).entry).toBe('5');
    expect(shown(run(d('200=%=')))).toBe('2');
  });
  it('back after a negative recall does not error', () => {
    const s = run([
      ...d('5'),
      { k: 'mminus' },
      { k: 'clear' },
      { k: 'mr' },
      { k: 'back' },
      ...d('2+2='),
    ]);
    expect(s.error).toBeNull();
    expect(shown(s)).toBe('4');
  });
  it('all unit spellings', () => {
    for (const u of ['kilos', 'litres', 'liters', 'ltrs', 'KG'])
      expect(qtyForAmount(2000, 4000, u)?.qty).toBe('0.5');
  });
});

describe('keypad', () => {
  it('entry rules', () => {
    expect(['1', '.', '2', '3', '4', '5'].reduce((t, k) => pressKeypad(t, k as never), '')).toBe(
      '1.234',
    );
    expect(pressKeypad('', '.')).toBe('0.');
    expect(pressKeypad('5', '.', 0)).toBe('5');
    expect(pressKeypad('0', '00')).toBe('0');
    expect(pressKeypad('12', 'back')).toBe('1');
    expect(pressKeypad('12', 'clear')).toBe('');
  });
  it('guard drops the echo but keeps fast repeated taps', () => {
    const g = createPressGuard(40);
    expect(g('1', 0)).toBe(true);
    expect(g('1', 10)).toBe(false);
    expect(g('1', 90)).toBe(true);
    expect(g('2', 95)).toBe(true);
  });
});

describe('cost per unit level and margins', () => {
  const box = { unit1: 'box', unit2: 'pc', conv1: 12 };
  it('converts between levels', () => {
    expect(paiseForTier(box, 12000, '1', '2')).toBe(1000);
    expect(paiseForTier(box, 1000, '2', '1')).toBe(12000);
    expect(paiseForTier(box, 1000, '2', '2')).toBe(1000);
  });
  it('margin vs markup', () => {
    expect(marginBp(12500, 10000)).toBe(2000);
    expect(markupBp(12500, 10000)).toBe(2500);
    expect(marginBp(0, 100)).toBeNull();
    expect(markupBp(100, 0)).toBeNull();
    expect(isBelowCost(900, 1000)).toBe(true);
    expect(isBelowCost(900, null)).toBe(false);
  });
});
