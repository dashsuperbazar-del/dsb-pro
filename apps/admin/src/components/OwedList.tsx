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
  meta?: string;
  /** Searched as well as the name. */
  phone?: string | null;
  /** A warning on the row. A row that has one is never folded away. */
  extra?: ComponentChildren;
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
  const [oldest, setOldest] = useState(false);
  const q = query.trim().toLowerCase();
  const amount = (r: OwedRow) => BigInt(r.balance);
  const sorted = [...rows].sort((a, b) => {
    const byAge = oldest ? (b.age ?? -1) - (a.age ?? -1) : 0;
    const x = amount(a);
    const y = amount(b);
    return byAge || (y > x ? 1 : y < x ? -1 : a.name.localeCompare(b.name));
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
        {rows.some((r) => r.age !== undefined) && (
          <button type="button" aria-pressed={oldest} onClick={() => setOldest((v) => !v)}>
            {oldest ? '🕒 Oldest first' : '₹ Highest first'}
          </button>
        )}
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
