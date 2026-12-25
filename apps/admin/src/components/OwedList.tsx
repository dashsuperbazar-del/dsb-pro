import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { rupees } from '../lib/money';

export type OwedRow = {
  id: string;
  name: string;
  /** Integer paise as text: above zero is owed, below zero is an advance or credit. */
  balance: string;
  /** Days the oldest unpaid bill is waiting. */
  age?: number;
  /** Days since the newest unpaid bill. */
  newest?: number;
  meta?: string;
  /** Searched as well as the name. */
  phone?: string | null;
  /** A warning on the row. A row that has one is never folded away. */
  extra?: ComponentChildren;
};

const SORTS = {
  high: '₹ Highest first',
  oldest: '🕒 Oldest bill first',
  newest: '🆕 Newest bill first',
  name: '🔤 Name A–Z',
};

/** Old-DSB Outstanding Summary: who is owed most first, then advances and warnings; nothing due is folded below. */
export function OwedList({
  title,
  label,
  rows,
  owing,
  credit,
  action,
  onAction,
  onOpen,
  currentId,
}: {
  title: string;
  /** Name of the search box. */
  label: string;
  rows: OwedRow[];
  /** What to call a balance below zero. */
  credit: string;
  /** Said when nobody owes anything. */
  owing: string;
  action?: string;
  onAction: (id: string) => void;
  onOpen: (id: string) => void;
  currentId: string;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<keyof typeof SORTS>('high');
  const q = query.trim().toLowerCase();
  const amount = (r: OwedRow) => BigInt(r.balance);
  const sorted = [...rows].sort((a, b) => {
    // Someone without an unpaid bill comes after those with one.
    const first =
      sort === 'oldest'
        ? (b.age ?? -1) - (a.age ?? -1)
        : sort === 'newest'
          ? (a.newest ?? 1e9) - (b.newest ?? 1e9)
          : sort === 'name'
            ? a.name.localeCompare(b.name)
            : 0;
    const x = amount(a);
    const y = amount(b);
    return first || (y > x ? 1 : y < x ? -1 : a.name.localeCompare(b.name));
  });
  const digits = /^[\d\s+()-]+$/.test(q) ? q.replace(/\D/g, '') : '';
  const found = q
    ? sorted.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          (digits && r.phone?.replace(/\D/g, '').includes(digits)),
      )
    : [];
  const nothing = (r: OwedRow) => amount(r) === 0n && !r.extra;
  const open = sorted.filter((r) => !nothing(r));
  const rest = sorted.filter(nothing).sort((a, b) => a.name.localeCompare(b.name));
  const row = (r: OwedRow) => {
    const net = amount(r);
    return (
      <li key={r.id} class={r.id === currentId ? 'current' : undefined} data-testid="owed-row">
        <button type="button" class="owed-main" onClick={() => onOpen(r.id)}>
          <strong>{r.name}</strong>
          <small>
            {r.meta}
            {sort === 'newest' && net > 0n && r.newest !== undefined && r.newest !== r.age && (
              <span class="kit-badge void">
                New bill {r.newest > 0 ? `${r.newest}d ago` : 'today'}
              </span>
            )}
            {net > 0n && r.age !== undefined && r.age > 0 && (
              <span
                class={`kit-badge ${r.age > 120 ? 'credit' : r.age > 60 ? 'partial' : 'void'}`}
                data-testid="unpaid-age"
              >
                {r.age}d unpaid
              </span>
            )}
          </small>
          {r.extra}
        </button>
        <span class="owed-side">
          <strong class={`num ${net > 0n ? 'money-negative' : 'ledger-in'}`}>
            {rupees((net < 0n ? -net : net).toString())}
          </strong>
          {net < 0n && <small>{credit}</small>}
          {net > 0n && action && (
            <button
              type="button"
              class="kit-btn small primary"
              aria-label={`${action} ${r.name}`}
              onClick={() => onAction(r.id)}
            >
              {action}
            </button>
          )}
        </span>
      </li>
    );
  };
  return (
    <section class="owed-list" aria-label={title}>
      <div class="owed-head">
        <h2>{title}</h2>
        <select
          aria-label="Sort by"
          value={sort}
          onChange={(e) => setSort(e.currentTarget.value as keyof typeof SORTS)}
        >
          {(Object.keys(SORTS) as (keyof typeof SORTS)[])
            // Bill dates are known for suppliers only.
            .filter((k) => k === 'high' || k === 'name' || rows.some((r) => r.age !== undefined))
            .map((k) => (
              <option key={k} value={k}>
                {SORTS[k]}
              </option>
            ))}
        </select>
      </div>
      <div class="items-search owed-search">
        <input
          type="search"
          aria-label={label}
          placeholder={`${label}…`}
          value={query}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
      </div>
      {q ? (
        <ul class="owed-rows">
          {found.map(row)}
          {!found.length && <li class="muted">No match for “{query.trim()}”.</li>}
        </ul>
      ) : (
        <>
          <ul class="owed-rows">
            {!open.some((r) => amount(r) > 0n) && <li class="muted">{owing}</li>}
            {open.map(row)}
          </ul>
          {rest.length > 0 && (
            <details class="owed-rest">
              <summary>Nothing due ({rest.length})</summary>
              <ul class="owed-rows">{rest.map(row)}</ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
