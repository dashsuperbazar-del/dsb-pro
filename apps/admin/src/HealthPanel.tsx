import { useEffect, useState } from 'preact/hooks';
import {
  checkInvariants,
  getDefaultShopId,
  getLatestBackupHealth,
  getShopSettings,
  getSpaceUsage,
  listItems,
  listBelowZeroStock,
  type BackupHealth,
} from '@dsb-pro/adapters';
import { appRoute } from './lib/paths';
import { invariantLabel, invariantRows } from './lib/invariants';

// D4a: every invariant check is listed by name; a failed check is UNKNOWN, never a stale green.

// The nightly job is started by GitHub, often hours late: good nights finished up to 30 hours apart (Dec 2026),
// so 24 hours cried wolf. A missed night shows during the next day.
const BACKUP_MAX_AGE_MS = 36 * 60 * 60 * 1000;
// Supabase's free plan includes 500 MB of database (daily average over the month, all projects of the account
// together). Above it, after a notice, every request can be refused: say so well before.
const DATABASE_WARN_BYTES = 400 * 1024 * 1024;
const megabytes = (n: number) => `${Math.max(1, Math.round(n / (1024 * 1024)))} MB`;

type Integrity = { ok: boolean; rows: { code: string; count: number }[]; checkedAt: Date };

export function HealthPanel(props: { canAdjustStock?: boolean; quiet?: boolean } = {}) {
  const [expanded, setExpanded] = useState(false);
  // D7: offline is a normal state for a shop. A check that could not run BECAUSE the phone is offline is a calm
  // note, not a red alert; a real FAILED financial check is still red and still opens the panel by itself.
  const [offline, setOffline] = useState(
    typeof navigator !== 'undefined' && navigator.onLine === false,
  );
  useEffect(() => {
    const goOnline = () => setOffline(false);
    const goOffline = () => setOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);
  const [backup, setBackup] = useState<BackupHealth | null | undefined>(undefined);
  const [integrity, setIntegrity] = useState<Integrity | null | undefined>(undefined);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [integrityError, setIntegrityError] = useState<string | null>(null);
  const [space, setSpace] = useState<{ databaseBytes: number; fileBytes: number } | null>(null);
  // N1: items below zero that the shop's policy allows are not invariant failures, but still need a
  // recount; list them as a warning (invariants already flag below-zero stock when not allowed).
  const [belowZero, setBelowZero] = useState<string[] | 'error' | null>(null);
  // Perf: the health checks are monitoring, not part of the first screen. They start when the browser is
  // idle (at most ~1.5 s later) so the Home figures and the boot sync are not queued behind them.
  const idle = (
    typeof window !== 'undefined'
      ? (window as unknown as {
          requestIdleCallback?: (cb: () => void, o: { timeout: number }) => number;
        })
      : {}
  ).requestIdleCallback;
  const [checksReady, setChecksReady] = useState(!idle); // no idle API (old browsers, tests): start at once
  useEffect(() => {
    if (!idle) return;
    const handle = idle(() => setChecksReady(true), { timeout: 1500 });
    return () =>
      (window as unknown as { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback?.(
        handle,
      );
  }, []);
  useEffect(() => {
    if (!checksReady) return;
    void (async () => {
      const shop = await getDefaultShopId();
      const settings = await getShopSettings(shop);
      if (!settings.allowNegativeStock) return setBelowZero([]);
      const [stock, items] = await Promise.all([listBelowZeroStock(shop), listItems()]);
      const names = new Map(items.map((i) => [i.id, i.name]));
      setBelowZero(stock.map((r) => names.get(r.item_id) ?? r.item_id).sort());
    })().catch(() => setBelowZero('error'));
  }, [checksReady]);
  useEffect(() => {
    // Owner and manager only (the server refuses others); a gauge that cannot be read is simply not shown.
    if (checksReady && props.canAdjustStock && !props.quiet)
      void getSpaceUsage()
        .then(setSpace)
        .catch(() => setSpace(null));
  }, [checksReady, props.canAdjustStock, props.quiet]);
  useEffect(() => {
    if (!checksReady) return;
    void getLatestBackupHealth()
      .then(setBackup)
      .catch((e: unknown) => {
        setBackup(null);
        setBackupError(e instanceof Error ? e.message : String(e));
      });
    void checkInvariants()
      .then((raw) => {
        const rows = invariantRows(raw);
        // PASS only if the server says ok AND it returned checks AND every count is zero.
        const ok =
          (raw as { ok?: unknown }).ok === true &&
          rows.length > 0 &&
          rows.every((r) => r.count === 0);
        setIntegrity({ ok, rows, checkedAt: new Date() });
      })
      .catch((e: unknown) => {
        setIntegrity(null);
        setIntegrityError(e instanceof Error ? e.message : String(e));
      });
  }, [checksReady]);
  const backupAgeMs = backup?.finished_at
    ? Date.now() - Date.parse(backup.finished_at)
    : Number.POSITIVE_INFINITY;
  const backupOk =
    backup?.status === 'success' &&
    backupAgeMs >= 0 &&
    backupAgeMs <= BACKUP_MAX_AGE_MS &&
    backup.destinations.length >= 2 &&
    backup.destinations.every((d) => d.verified);
  // A new problem reveals its warning. A later healthy response must not erase
  // the user's explicit expansion while they are inspecting the checks.
  // D1 (owner): the panel starts collapsed so money figures come first; its title chip shows the state.
  // A failed financial invariant check ("Stop financial posting") still opens it by itself.
  const integrityFailed = integrity !== undefined && !integrity?.ok;
  // A check that only could not run while offline is calm (D7); a FAIL is never calm.
  const integrityRealFail = integrity !== undefined && integrity !== null && !integrity.ok;
  const offlineCalm = offline && !integrityRealFail;
  const spaceLow = !!space && space.databaseBytes >= DATABASE_WARN_BYTES;
  useEffect(() => {
    if (integrityFailed && !offlineCalm) setExpanded(true);
  }, [integrityFailed, offlineCalm]);
  // D4: on the counter screens (POS, purchase entry) the panel stays out of the way; the checks still run.
  // Only a financial invariant that FAILED (not one that could not run) is shown, as a clear banner.
  if (props.quiet) {
    if (!integrity || integrity.ok) return null;
    return (
      <p role="alert" class="banner danger health-banner" data-testid="health-banner">
        <strong>Financial check FAILED.</strong> Stop financial posting and investigate.{' '}
        <a href={appRoute.home}>Open System health</a>
      </p>
    );
  }
  return (
    <section class="card" aria-label="System health">
      <details
        class="health-summary"
        open={expanded}
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary>
          <span class="health-title">System health</span>{' '}
          {backup === undefined || integrity === undefined || belowZero === null ? (
            <span class="badge">Checking…</span>
          ) : backupOk &&
            integrity?.ok &&
            !spaceLow &&
            Array.isArray(belowZero) &&
            !belowZero.length ? (
            <span class="badge success">All clear</span>
          ) : offlineCalm ? (
            <span class="badge" data-testid="health-offline-badge">
              Offline
            </span>
          ) : (
            <span class={`badge ${integrityFailed ? 'danger' : 'warning'}`}>Needs attention</span>
          )}
        </summary>
        {offlineCalm && (
          <p class="health-offline-note" data-testid="health-offline">
            Health checks need a connection. You are offline: sales and purchases are saved on this
            device and sync when you are back online.
          </p>
        )}
        {belowZero === 'error' && <p class="alert">Below-zero stock check unavailable.</p>}
        {Array.isArray(belowZero) && belowZero.length > 0 && (
          <p class="alert" data-testid="below-zero-warning">
            <strong>Below-zero stock (allowed by shop policy):</strong> {belowZero.length} item
            {belowZero.length === 1 ? '' : 's'} — {belowZero.slice(0, 5).join(', ')}
            {belowZero.length > 5 ? ', …' : ''}.{' '}
            {props.canAdjustStock ? (
              <>
                Count them on <a href={appRoute.stockAdjust}>Stock adjust</a>.
              </>
            ) : (
              'Ask the owner or manager to count them.'
            )}
          </p>
        )}
        {backupError && !offlineCalm && (
          <p role="alert" class="alert">
            Backup status unavailable: {backupError}
          </p>
        )}
        {integrityError && !offlineCalm && (
          <p role="alert" class="alert">
            Invariant check unavailable: {integrityError}
          </p>
        )}
        {backup === undefined ? (
          <p>Loading backup health…</p>
        ) : backup === null ? (
          backupError ? null : (
            <p class="alert">No verified backup has run yet.</p>
          )
        ) : (
          <>
            <p class={backupOk ? 'success' : 'alert'}>
              <strong>Backup:</strong> {backupOk ? 'PASS' : 'ATTENTION'} · {backup.status} ·{' '}
              {backup.finished_at ?? 'never'}
              {backupAgeMs > BACKUP_MAX_AGE_MS ? ' · last night was missed' : ''}
            </p>
            <p>
              Destinations:{' '}
              {backup.destinations.length
                ? backup.destinations
                    .map((d) => `${d.name} (${d.verified ? 'verified' : 'unverified'})`)
                    .join(', ')
                : 'none'}
            </p>
          </>
        )}
        {space && (
          <p class={spaceLow ? 'alert' : undefined} data-testid="space-used">
            <strong>Space used:</strong> database {megabytes(space.databaseBytes)}, photos{' '}
            {megabytes(space.fileBytes)}
            {spaceLow &&
              '. Supabase’s free plan includes 500 MB. Above that it can block the app: upgrade the plan or free space before then.'}
          </p>
        )}
        {integrity === undefined ? (
          <p>Loading invariant health…</p>
        ) : integrity === null ? (
          offlineCalm ? null : (
            <p class="alert" data-testid="invariants-status">
              <strong>Financial invariants:</strong> UNKNOWN — the check could not run.
            </p>
          )
        ) : (
          <>
            <p class={integrity.ok ? 'success' : 'alert'} data-testid="invariants-status">
              <strong>Financial invariants:</strong> {integrity.ok ? 'PASS' : 'FAIL'} · checked{' '}
              {integrity.checkedAt.toLocaleTimeString()} · {integrity.rows.length} checks
            </p>
            <details class="health-details">
              <summary>View financial checks</summary>
              <ul aria-label="Invariant checks">
                {integrity.rows.map((r) => (
                  <li key={r.code} class={r.count > 0 ? 'alert' : undefined}>
                    {invariantLabel(r.code)}: {r.count}
                    {r.count > 0 ? ' — FAIL' : ''}
                  </li>
                ))}
              </ul>
            </details>
            {!integrity.ok && (
              <p class="alert">
                <strong>Stop financial posting and investigate before continuing.</strong>
              </p>
            )}
          </>
        )}
      </details>
    </section>
  );
}
