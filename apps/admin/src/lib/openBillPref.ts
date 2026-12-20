/** After posting a purchase bill, open its bill view to check it (owner, 20 Dec). On by default; a tap
 * on the tick box under Post is remembered on this device. */
const KEY = 'dsb:open-bill-after-post';

export function openBillAfterPost(): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function rememberOpenBillAfterPost(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the default still applies */
  }
}
