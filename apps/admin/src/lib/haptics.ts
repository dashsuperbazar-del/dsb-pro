// Tap feedback (owner decision 4 Dec 2026): keypads, item add, sale done, errors, scans. Never on every click.
// Android Chrome only; iPhone Safari has no web vibration, so this silently does nothing there.
function buzz(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // no vibration on this device
  }
}
export const haptic = {
  tap: () => buzz(15), // 15 ms: 10 was not felt on the owner's phone (Calculator 0.0.111)
  success: () => buzz([20, 40, 60]),
  error: () => buzz([40, 60, 40]),
};
