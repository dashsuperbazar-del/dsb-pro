import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentType } from 'preact';
import { appRoute } from '../lib/paths';

type Results = ComponentType<{ query: string }>;
let loaded: Results | null = null;
const load = () =>
  import('./SearchResults').then((m) => (loaded = m.SearchResults as unknown as Results));

/**
 * Home's search box: results replace the overview while you type, on this page (old DSB), from the copy on the
 * device. The words are kept in the address, so Back from a result returns to the same results.
 */
export function HomeSearch(props: { onActive: (active: boolean) => void }) {
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [Results, setResults] = useState<Results | null>(() => loaded);
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const active = q.trim() !== '';
  const get = () => {
    if (loaded) setResults(() => loaded);
    else
      load().then(
        (c) => setResults(() => c),
        () => setFailed(true),
      );
  };
  useEffect(() => {
    if (active && !Results) get();
  }, [active]);
  useEffect(() => props.onActive(active), [active]);
  const saveWords = () => {
    const url = new URL(window.location.href);
    if ((url.searchParams.get('q') ?? '') === q.trim()) return;
    if (q.trim()) url.searchParams.set('q', q.trim());
    else url.searchParams.delete('q');
    history.replaceState(history.state, '', url);
  };
  useEffect(() => {
    const t = setTimeout(saveWords, 300);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <>
      <form
        class="home-search search-box"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          input.current?.blur(); // the phone keyboard closes; the results are already below
        }}
      >
        <input
          ref={input}
          name="q"
          type="search"
          autoComplete="off"
          aria-label="Search everything"
          placeholder="Search everything — bills, parties, items…"
          value={q}
          onFocus={get}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
        {active && (
          <button
            type="button"
            class="search-clear"
            aria-label="Clear search"
            onClick={() => {
              setQ('');
              input.current?.focus();
            }}
          >
            ×
          </button>
        )}
      </form>
      {active &&
        (Results ? (
          // The words are saved before a result opens, so its own history entry comes after them.
          <div
            class="home-results"
            aria-label="Search results"
            role="region"
            onClickCapture={saveWords}
          >
            <Results query={q} />
          </div>
        ) : failed ? (
          <p role="alert" class="alert">
            Search could not open here.{' '}
            <a href={`${appRoute.search}?q=${encodeURIComponent(q)}`}>Open the Search page</a>
          </p>
        ) : (
          <p class="muted">Loading…</p>
        ))}
    </>
  );
}
