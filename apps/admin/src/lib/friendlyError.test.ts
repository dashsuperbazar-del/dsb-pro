import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorSays, errorText, friendlyError } from './friendlyError';

describe('friendlyError', () => {
  it('maps a known server code to plain wording and keeps the code for support', () => {
    const out = friendlyError(
      new Error('DSB_TOTAL_MISMATCH: server total 12000 differs from 11900'),
    );
    expect(out.code).toBe('DSB_TOTAL_MISMATCH');
    expect(out.text).toMatch(/total changed/i);
    expect(out.text).not.toMatch(/DSB_|12000/);
  });
  it('strips repeated Error: prefixes and keeps the sentence of an unlisted code', () => {
    const out = friendlyError('Error: Error: DSB_SOMETHING_NEW: that did not work');
    expect(out).toEqual({ text: 'that did not work', code: 'DSB_SOMETHING_NEW' });
  });
  it('adds the next step to the known server sentences', () => {
    expect(friendlyError('Walk-in sale must be fully paid.').text).toMatch(
      /^Walk-in sale must be fully paid\. Enter the full amount/,
    );
    expect(friendlyError('Payments exceed sale total.').text).toMatch(
      /^Payments exceed sale total\. Lower the amount/,
    );
    expect(friendlyError('Payments exceed sale total.').code).toBeNull();
  });
  it('leaves any other message as it is and never returns an empty text', () => {
    expect(friendlyError('Barcode not found.').text).toBe('Barcode not found.');
    expect(friendlyError({ message: 'Barcode item is unavailable.' }).text).toBe(
      'Barcode item is unavailable.',
    );
    expect(friendlyError('').text).not.toBe('');
  });
  it('never prints "[object Object]" for a bare object, and errorText is the sentence only', () => {
    expect(errorText({})).not.toMatch(/object Object/);
    expect(errorText({ code: '23505' })).not.toMatch(/object Object/);
    expect(errorText({ details: 'Key (name) already exists.' })).toBe('Key (name) already exists.');
    expect(errorText(new Error('DSB_FUTURE_DATE: x'))).toMatch(/future/);
    expect(errorText(new Error('boom'))).toBe('boom');
    expect(errorText({})).toBe('Something went wrong. Please try again.');
  });
});

describe('0115: a fault that is only shown is reported', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('a mistake of the app or of a server function, not a refusal and not a sentence', () => {
    const crash = vi.fn();
    vi.stubGlobal('dsbCrash', crash);
    const faults = [
      new TypeError('x is undefined'),
      new RangeError('Invalid time value'),
      new ReferenceError('x is not defined'),
      new SyntaxError('Unexpected token'),
      { message: 'column "x" does not exist', code: '42703' },
      { message: 'invalid input syntax', code: '22P02' },
      { message: 'canceling statement due to statement timeout', code: '57014' },
      { message: 'Could not find the function', code: 'PGRST202' },
    ];
    for (const f of faults) for (const say of [friendlyError, errorText, errorSays]) say(f);
    expect(crash.mock.calls.map((c) => c[1])).toEqual(faults.flatMap((f) => [f, f, f]));
    expect(crash.mock.calls.every((c) => c[0] === 'shown')).toBe(true);
    crash.mockClear();
    for (const e of [
      new Error('DSB_CREDIT_LIMIT_EXCEEDED: over'),
      { message: 'not permitted', code: 'P0001' },
      { message: 'permission denied', code: '42501' },
      { message: 'no row', code: 'PGRST116' },
      'TypeError: kept from an earlier start',
      null,
      undefined,
    ])
      for (const say of [friendlyError, errorText, errorSays]) say(e);
    expect(crash).not.toHaveBeenCalled();
  });
  it('says the same as before, and works without crash.js', () => {
    expect(errorSays(new Error('a'))).toBe('a');
    expect(errorSays({ message: 'b' })).toBe('b');
    expect(errorSays('c')).toBe('c');
    expect(errorSays(null)).toBe('null');
    expect(errorSays(new TypeError('d'))).toBe('d');
  });
});
