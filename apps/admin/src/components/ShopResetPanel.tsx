import { useEffect, useState } from 'preact/hooks';
import {
  confirmOwnerPassword,
  exportTenant,
  getDefaultShopId,
  getResetPreflight,
  getShopBusinessDate,
  listResetPoints,
  resetShop,
  restoreResetPoint,
  setResetEraseBackups,
  type ResetCounts,
  type ResetPoint,
  type ResetPreflight,
} from '@dsb-pro/adapters';
import { buildBusinessExportArchive } from '@dsb-pro/core';
import { clearCachedOfflineMembership } from '@dsb-pro/sync';
import { getSupabaseClient } from '@dsb-pro/adapters';
import { countUnsentWork } from '../lib/offlineSync';
import { appRoute } from '../lib/paths';

/** Owner only (Settings). Reset everything, and the 30-day restore points. Every rule is checked again by
 * the server (owner, CONFIRM, fresh password, no open online orders); this screen adds the phone's own
 * check (nothing unsent here) and the caution + optional backup. */

const COUNT_LABELS: [keyof ResetCounts, string][] = [
  ['purchaseBills', 'purchase bills'],
  ['sales', 'sales'],
  ['payments', 'payments'],
  ['items', 'items'],
  ['suppliers', 'suppliers'],
  ['customers', 'customers'],
  ['expenses', 'expenses'],
  ['photos', 'bill/item photos'],
];
const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'never';

function download(name: string, bytes: Uint8Array) {
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/zip' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Confirm({
  label,
  busy,
  onGo,
}: {
  label: string;
  busy: boolean;
  onGo: (word: string, password: string) => void;
}) {
  const [word, setWord] = useState('');
  const [password, setPassword] = useState('');
  return (
    <div class="reset-confirm">
      <label>
        Type CONFIRM
        <input
          value={word}
          autocomplete="off"
          autocapitalize="characters"
          onInput={(e) => setWord(e.currentTarget.value)}
        />
      </label>
      <label>
        Your password
        <input
          type="password"
          value={password}
          autocomplete="current-password"
          onInput={(e) => setPassword(e.currentTarget.value)}
        />
      </label>
      <button
        type="button"
        class="danger"
        disabled={busy || word !== 'CONFIRM' || !password}
        onClick={() => onGo(word, password)}
      >
        {busy ? 'Working…' : label}
      </button>
    </div>
  );
}

export function ShopResetPanel() {
  const [pre, setPre] = useState<ResetPreflight | null>(null);
  const [points, setPoints] = useState<ResetPoint[]>([]);
  const [unsent, setUnsent] = useState<number | 'unknown' | null>(null);
  const [step, setStep] = useState<'idle' | 'caution'>('idle');
  const [backup, setBackup] = useState<'' | 'saved' | 'skip'>('');
  // After 30 days: also erase the old cloud backups (gone forever) or keep them (restorable from backups).
  const [afterDay30, setAfterDay30] = useState<'' | 'erase' | 'keep'>('');
  const [restoring, setRestoring] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = async () => {
    setError('');
    try {
      const [p, list] = await Promise.all([getResetPreflight(), listResetPoints()]);
      setPre(p);
      setPoints(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    try {
      // Entries still on this phone would be lost by a reset, so "not known" blocks it like a real count.
      const s = await countUnsentWork();
      setUnsent(s ? s.pending + s.conflicts : 'unknown');
    } catch {
      setUnsent('unknown');
    }
  };
  useEffect(() => {
    void load();
  }, []);

  async function saveBackup() {
    setNote('');
    try {
      const shop = await getDefaultShopId();
      const date = await getShopBusinessDate(shop);
      download(
        `dsb-pro-backup-before-reset-${date}.zip`,
        buildBusinessExportArchive(await exportTenant(shop)),
      );
      setBackup('saved');
      setNote('Backup saved to this phone (ZIP: all records as JSON + CSV, invoices as PDF).');
    } catch (e) {
      setError(`Backup failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      // The shop changed on the server: forget the remembered shop, then start the app again on the new one
      // (its own local data on this phone).
      const client = getSupabaseClient();
      const { data } = await client.auth.getSession();
      if (data.session) clearCachedOfflineMembership(data.session.user.id);
      // A fresh login token names the new shop (the server ignores an old one anyway).
      await client.auth.refreshSession().catch(() => undefined);
      window.location.href = appRoute.home;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const c = pre?.counts;
  const blocked = (c?.openOrders ?? 0) > 0 || unsent !== 0;
  return (
    <section class="shop-reset" aria-label="Reset everything">
      <h2>Recover old data</h2>
      {points.length === 0 ? (
        <p class="muted">No earlier data to recover.</p>
      ) : (
        <ul class="reset-points">
          {points.map((p) => (
            <li key={p.id}>
              <div>
                <strong>
                  {p.kind === 'reset' ? 'Data before the reset of' : 'Data before the restore of'}{' '}
                  {fmtDate(p.resetAt)}
                </strong>
                <small class="muted">
                  {COUNT_LABELS.filter(([k]) => (p.counts[k] ?? 0) > 0)
                    .map(([k, l]) => `${p.counts[k]} ${l}`)
                    .join(' · ') || 'No records'}
                </small>
                <small class={p.daysLeft <= 3 ? 'reset-days danger' : 'reset-days'}>
                  {p.daysLeft} day{p.daysLeft === 1 ? '' : 's'} left, then erased from the app
                </small>
                <label class="reset-erase-choice">
                  <input
                    type="checkbox"
                    checked={p.eraseBackups}
                    onChange={(e) => {
                      const erase = e.currentTarget.checked;
                      void setResetEraseBackups(p.id, erase)
                        .then(() =>
                          setPoints((v) =>
                            v.map((x) => (x.id === p.id ? { ...x, eraseBackups: erase } : x)),
                          ),
                        )
                        .catch((err: unknown) =>
                          setError(err instanceof Error ? err.message : String(err)),
                        );
                    }}
                  />{' '}
                  {p.eraseBackups
                    ? 'Also erase all older cloud backups, this shop’s too (gone forever; one new backup is made first)'
                    : 'Old cloud backups are kept (can be restored from backups later)'}
                </label>
              </div>
              {restoring === p.id ? (
                <>
                  <p class="alert">
                    All or nothing: this data comes back exactly as it was. What is in the app now
                    is kept as its own restore point for 30 days.
                  </p>
                  <Confirm
                    label="Restore this data"
                    busy={busy}
                    onGo={(word, pw) =>
                      void run(async () => {
                        await confirmOwnerPassword(pw);
                        await restoreResetPoint(p.id, word, crypto.randomUUID());
                      })
                    }
                  />
                </>
              ) : (
                <button type="button" onClick={() => setRestoring(p.id)}>
                  Restore…
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <h2>Reset everything</h2>
      {step === 'idle' ? (
        <button type="button" class="danger" onClick={() => setStep('caution')}>
          Reset everything…
        </button>
      ) : (
        <div class="reset-caution">
          <p class="alert">
            <strong>Caution.</strong> The app will start empty, like new. For 30 days you can bring
            everything back from “Recover old data”. After 30 days it is erased from this app, every
            phone, the cloud database and the photos.
          </p>
          {c && (
            <p>
              Will be hidden now: {COUNT_LABELS.map(([k, l]) => `${c[k]} ${l}`).join(' · ')}. Kept:
              your login, shop name and staff logins.
            </p>
          )}
          {(c?.openOrders ?? 0) > 0 && (
            <p class="alert" role="alert">
              {c!.openOrders} online order(s) are still open. Deliver or cancel them first.
            </p>
          )}
          {unsent === null ? (
            <p class="alert">Checking this phone for unsent entries…</p>
          ) : unsent === 'unknown' ? (
            <p class="alert" data-testid="reset-unsent-unknown">
              This phone could not be checked for unsent entries. Close the app, open it again and
              come back here.
            </p>
          ) : unsent > 0 ? (
            <p class="alert" role="alert">
              This phone has {unsent} entr{unsent === 1 ? 'y' : 'ies'} not yet sent. Go online and
              open <a href={appRoute.sync}>Sync</a> until it shows nothing waiting.
            </p>
          ) : (
            <p class="success">This phone has nothing waiting to sync.</p>
          )}
          {pre && pre.devices.length > 0 && (
            <div>
              <p>
                Other phones: make sure each has synced. Anything unsent on them stays with the old
                data.
              </p>
              <ul>
                {pre.devices.map((d, i) => (
                  <li key={i}>
                    {d.label || 'Phone'} · last sync {fmtDate(d.lastSync ?? d.lastSeen)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <fieldset class="reset-backup">
            <legend>Backup before reset</legend>
            <button type="button" onClick={() => void saveBackup()}>
              Download backup now
            </button>
            <label>
              <input
                type="radio"
                name="reset-backup"
                checked={backup === 'skip'}
                onChange={() => setBackup('skip')}
              />{' '}
              I don’t need a backup
            </label>
            {note && <p class="success">{note}</p>}
          </fieldset>
          <fieldset class="reset-backup">
            <legend>After 30 days, the old cloud backups</legend>
            <label>
              <input
                type="radio"
                name="reset-after"
                checked={afterDay30 === 'erase'}
                onChange={() => setAfterDay30('erase')}
              />{' '}
              Erase them too, also those of the new shop up to that day: gone forever, nothing can
              bring them back. One new backup is made first
            </label>
            <label>
              <input
                type="radio"
                name="reset-after"
                checked={afterDay30 === 'keep'}
                onChange={() => setAfterDay30('keep')}
              />{' '}
              Keep them: the data can still be restored from a backup later
            </label>
            <small class="muted">You can change this from “Recover old data” until day 30.</small>
          </fieldset>
          {!blocked && backup && afterDay30 && (
            <Confirm
              label="Reset everything"
              busy={busy}
              onGo={(word, pw) =>
                void run(async () => {
                  await confirmOwnerPassword(pw);
                  const done = await resetShop(word, crypto.randomUUID());
                  // Default is keep: if this choice is not saved, nothing extra is ever deleted.
                  if (afterDay30 === 'erase')
                    await setResetEraseBackups(done.resetId, true).catch(() => undefined);
                })
              }
            />
          )}
          <button type="button" onClick={() => setStep('idle')} disabled={busy}>
            Cancel
          </button>
        </div>
      )}
      {error && (
        <p class="alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
