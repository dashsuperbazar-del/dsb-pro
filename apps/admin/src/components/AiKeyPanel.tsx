import { errorSays } from '../lib/friendlyError';
import { useEffect, useState } from 'preact/hooks';
import { createAiKey, listAiKeys, revokeAiKey, type AiKey } from '@dsb-pro/adapters';

/**
 * Owner only: the shop's AI key (0097). The key is shown ONCE after creation; only its hash is stored.
 * It can only read item/supplier names and last costs and write drafts. Making a new key revokes the old one.
 */
export function AiKeyPanel({ shopId }: { shopId: string }) {
  const [keys, setKeys] = useState<AiKey[]>([]);
  const [fresh, setFresh] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    listAiKeys(shopId)
      .then(setKeys)
      .catch((e: Error) => setError(e.message));
  }, [shopId, tick]);
  const active = keys.find((k) => !k.revoked_at && Date.parse(k.expires_at) > Date.now());
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      setTick((t) => t + 1);
    } catch (e) {
      setError(errorSays(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="AI entries key">
      <h2>AI entries key</h2>
      <p class="hint">
        Lets the AI read bill photos into drafts for you to check. It cannot post bills, pay, or see
        stock.
      </p>
      {error && <p role="alert">{error}</p>}
      {active ? (
        <p>
          Active key, expires {active.expires_at.slice(0, 10)}
          {active.last_used_at
            ? `, last used ${active.last_used_at.slice(0, 10)}`
            : ', not used yet'}
          .
        </p>
      ) : (
        <p>No active key.</p>
      )}
      {fresh && (
        <p role="status">
          Copy this key now, it is not shown again: <code class="ai-key">{fresh}</code>{' '}
          <button type="button" onClick={() => setFresh('')}>
            Done
          </button>
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (active && !confirm('Make a new key? The current key stops working.')) return;
          void run(async () => setFresh((await createAiKey(shopId)).key));
        }}
      >
        {active ? 'Replace key' : 'Create key'}
      </button>{' '}
      {active && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (!confirm('Turn off the AI key? The AI stops at once.')) return;
            void run(async () => {
              await revokeAiKey(active.id);
              setFresh('');
            });
          }}
        >
          Turn off key
        </button>
      )}
    </section>
  );
}
