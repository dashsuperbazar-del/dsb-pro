import { useEffect, useRef, useState } from 'preact/hooks';
import { SearchResults } from '../components/SearchResults';
import { appRoute } from '../lib/paths';
import { shopContext } from '../lib/shopContext';

// The Search page: the box, recent searches, and the shared results (components/SearchResults).
const RECENT_MAX = 5;
const recentKey = (userId: string) => `dsb-pro:recent-searches:${userId || 'anon'}`;
function readRecent(userId: string): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(recentKey(userId)) ?? '[]');
    return Array.isArray(v)
      ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}
function writeRecent(userId: string, list: string[]) {
  try {
    localStorage.setItem(recentKey(userId), JSON.stringify(list));
  } catch {
    /* recent searches are a convenience only */
  }
}
export function SearchScreen() {
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [role, setRole] = useState('');
  const [userId, setUserId] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    shopContext.get().then(
      ({ membership, session }) => {
        if (!live) return;
        setRole(membership.role);
        setUserId(session.user.id);
        setRecent(readRecent(session.user.id));
      },
      () => undefined, // the results say what could not load
    );
    return () => {
      live = false;
    };
  }, []);
  function remember(text: string) {
    const t = text.trim();
    if (t.length < 2) return;
    const next = [t, ...recent.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(
      0,
      RECENT_MAX,
    );
    setRecent(next);
    writeRecent(userId, next);
  }
  return (
    <main class="page wide search-page">
      <p>
        <a class="back-home" href={appRoute.home}>
          ← Home
        </a>
      </p>
      <h1>Search</h1>
      <form
        class="search-box"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          remember(q);
        }}
      >
        <label>
          <span class="sr-only">
            Search items, customers{role === 'cashier' ? '' : ', suppliers'}, bills and invoices
          </span>
          <input
            ref={inputRef}
            type="search"
            autoFocus
            autoComplete="off"
            placeholder="Name, SKU, phone, bill no. or amount"
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
          />
        </label>
        {q && (
          <button
            type="button"
            class="search-clear"
            aria-label="Clear search"
            onClick={() => {
              setQ('');
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        )}
      </form>
      <p class="muted search-hint">Bill codes work too, e.g. K7M2-QX9P.</p>
      {!q && recent.length > 0 && (
        <div class="shortcut-chips" role="group" aria-label="Recent searches">
          {recent.map((x) => (
            <button type="button" key={x} onClick={() => setQ(x)}>
              {x}
            </button>
          ))}
          <button
            type="button"
            class="ghost"
            onClick={() => {
              setRecent([]);
              writeRecent(userId, []);
            }}
          >
            Clear recent
          </button>
        </div>
      )}
      <SearchResults query={q} onOpenResult={() => remember(q)} />
    </main>
  );
}
