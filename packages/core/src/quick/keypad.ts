// Keypad text entry + tap guard (pure). Keys act on pointerdown; the guard drops the echo of the same press.
export type KeypadKey =
  '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '00' | '.' | 'back' | 'clear';

export function pressKeypad(text: string, key: KeypadKey, maxDecimals = 3, maxLength = 12): string {
  if (key === 'clear') return '';
  if (key === 'back') return text.slice(0, -1);
  if (key === '.') {
    if (maxDecimals === 0 || text.includes('.')) return text;
    return (text || '0') + '.';
  }
  const dot = text.indexOf('.');
  if (dot >= 0 && text.length - dot - 1 + key.length > maxDecimals) return text;
  if (text.replace('.', '').length + key.length > maxLength) return text;
  const next = (text === '0' ? '' : text) + key;
  return /^0+$/.test(next) ? '0' : next;
}

/** Drops a second press of the same key inside `windowMs` (pointerdown + synthetic click / bounce). */
export function createPressGuard(windowMs = 40) {
  let lastKey = '';
  let lastAt = -Infinity;
  return (key: string, at: number): boolean => {
    if (key === lastKey && at - lastAt < windowMs) return false;
    lastKey = key;
    lastAt = at;
    return true;
  };
}
