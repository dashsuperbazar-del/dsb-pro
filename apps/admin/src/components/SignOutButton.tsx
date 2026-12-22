import { useState } from 'preact/hooks';
import { signOut } from '@dsb-pro/adapters';
import { countUnsentWork } from '../lib/offlineSync';

/** Signs out this phone only. Unsent work stays on the phone and goes only when the same person signs in
 * here again, so it is said first. */
export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function leave() {
    setBusy(true);
    setError('');
    try {
      const work = await countUnsentWork(4000).catch(() => null);
      const n = work ? work.pending + work.conflicts : 0;
      const warning = !work
        ? 'This phone could not check whether saved entries are still waiting to be sent. If there are any, they ' +
          'stay on this phone and are sent only after you sign in here again. Sign out anyway?'
        : n > 0
          ? `${n} saved ${n === 1 ? 'entry has' : 'entries have'} not reached the server yet. ` +
            `${n === 1 ? 'It stays' : 'They stay'} on this phone and can be sent only after you sign in here again. Sign out anyway?`
          : '';
      if (warning && !window.confirm(warning)) return;
      await signOut('local');
    } catch {
      setError('Could not sign out. Check the internet and try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" disabled={busy} onClick={() => void leave()}>
        {busy ? 'Signing out…' : 'Sign out'}
      </button>
      {error && (
        <p role="alert" class="alert">
          {error}
        </p>
      )}
    </>
  );
}
