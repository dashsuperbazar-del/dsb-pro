import { useEffect, useState } from 'preact/hooks';
import { shortCommit } from '../lib/buildVersion';
import { RUNNING_COMMIT } from './BuildVersion';

const EVERY_MS = 30 * 60_000;
const FIRST_MS = 10_000;

/**
 * A phone app left open for days keeps running the version it was opened with (owner, 24 Dec: boxes that were already
 * live were missing on the phone). It looks when the app comes back on screen and every half hour, and only offers:
 * the owner taps when nothing is half typed. An entry that would be lost asks first (lib/dirtyGuard).
 */
export function UpdateNotice(props: { running?: string; reload?: () => void }) {
  const running = props.running ?? RUNNING_COMMIT;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (shortCommit(running) === 'unknown') return;
    let live = true;
    const look = async () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
        const { commit } = (await res.json()) as { commit?: unknown };
        if (live && typeof commit === 'string' && shortCommit(commit) !== 'unknown')
          setReady(commit !== running);
      } catch {
        // No signal, or a page in place of the file: the next look tries again.
      }
    };
    const run = () => void look();
    const first = setTimeout(run, FIRST_MS);
    const timer = setInterval(run, EVERY_MS);
    document.addEventListener('visibilitychange', run);
    return () => {
      live = false;
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [running]);
  if (!ready) return null;
  return (
    <p class="banner app-update no-print" role="status">
      <span>A new version of the app is ready.</span>
      <button
        type="button"
        class="primary"
        onClick={() => (props.reload ? props.reload() : location.reload())}
      >
        Update now
      </button>
    </p>
  );
}
