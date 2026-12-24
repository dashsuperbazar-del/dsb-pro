import { useEffect, useState } from 'preact/hooks';
import { shortCommit } from '../lib/buildVersion';
import { hasDirty } from '../lib/dirtyGuard';
import { RUNNING_COMMIT } from './BuildVersion';

const EVERY_MS = 30 * 60_000;
const FIRST_MS = 10_000;
const RETRY_MS = 30_000;

/**
 * A phone app left open for days keeps running the version it was opened with (owner, 24 Dec: boxes that were already
 * live were missing on the phone). It looks when the app comes back on screen and every half hour, and only offers:
 * updating asks first, because a cart, a payment or an expense being typed is not saved anywhere.
 */
export function UpdateNotice(props: { running?: string; reload?: () => void }) {
  const running = props.running ?? RUNNING_COMMIT;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (shortCommit(running) === 'unknown') return;
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const look = async (again = true) => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
        const { commit } = (await res.json()) as { commit?: unknown };
        if (live && typeof commit === 'string' && shortCommit(commit) !== 'unknown')
          setReady(commit !== running);
      } catch {
        // No signal yet, as just after the phone wakes up: once more soon, then at the next look.
        clearTimeout(retry);
        if (live && again) retry = setTimeout(() => void look(false), RETRY_MS);
      }
    };
    const run = () => void look();
    const first = setTimeout(run, FIRST_MS);
    const timer = setInterval(run, EVERY_MS);
    document.addEventListener('visibilitychange', run);
    return () => {
      live = false;
      clearTimeout(first);
      clearTimeout(retry);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [running]);
  if (!ready) return null;
  function update() {
    // An entry that guards itself makes the browser ask when the page reloads: never two questions.
    if (!hasDirty() && !confirm('Update now? Anything typed here and not saved is lost.')) return;
    if (props.reload) props.reload();
    else location.reload();
  }
  return (
    <p class="banner app-update no-print" role="status">
      <span>A new version of the app is ready.</span>
      <button type="button" class="primary" onClick={update}>
        Update now
      </button>
    </p>
  );
}
