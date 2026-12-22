import { useState } from 'preact/hooks';
import { signOut } from '@dsb-pro/adapters';
import { getLocalSyncSummary } from '../lib/offlineSync';

/** Signs out this phone only. Unsent work stays on the phone and goes only when the same person signs in
 * here again, so it is said first. */
export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function leave() {
    setBusy(true);
    setError('');
    try {
      const { pending } = await getLocalSyncSummary();
      if (
        pending > 0 &&
        !window.confirm(
          `${pending} saved ${pending === 1 ? 'entry has' : 'entries have'} not reached the server yet. ` +
            'They stay on this phone and are sent only after you sign in here again. Sign out anyway?',
        )
      )
        return;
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
        Sign out
      </button>
      {error && (
        <p role="alert" class="alert">
          {error}
        </p>
      )}
    </>
  );
}
