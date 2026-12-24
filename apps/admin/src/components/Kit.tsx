import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { appRoute } from '../lib/paths';

const BACK_TO = { home: 'Home', more: 'Shop tools', inventory: 'Items' };
/** The top of every page that is not a tab: back arrow, title and the page's own control in one row (old DSB). */
export function PageHead({
  title,
  sub,
  back = 'home',
  children,
}: {
  title: string;
  sub?: string;
  back?: keyof typeof BACK_TO;
  children?: ComponentChildren;
}) {
  return (
    <header class="db-head">
      <a href={appRoute[back]} class="back-home" aria-label={`Back to ${BACK_TO[back]}`}>
        ←
      </a>
      <div class="db-title">
        <h1>{title}</h1>
        {sub && <small class="muted">{sub}</small>}
      </div>
      {children}
    </header>
  );
}

/** Old-DSB layout kit (L1): slide-up sheet, stat tiles, document cards, underline tabs, section titles. */

export function Sheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ComponentChildren;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  // Keyboard and screen-reader users land in the popup, and back where they were. A text box is not focused
  // again: on a phone that would pop the keyboard up.
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    if (!box.current?.contains(before)) box.current?.focus({ preventScroll: true });
    return () => {
      if (before?.isConnected && !before.matches('input, textarea, select, body'))
        before.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  return (
    <div class="kit-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section
        class="kit-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={box}
        tabIndex={-1}
      >
        <div class="kit-handle" aria-hidden="true" />
        <button type="button" class="kit-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <h2 class="kit-sheet-title">{title}</h2>
        {children}
      </section>
    </div>
  );
}

export function StatGrid({ children }: { children: ComponentChildren }) {
  return <div class="kit-stats">{children}</div>;
}

export function StatTile({
  label,
  value,
  tone,
  testId,
}: {
  label: string;
  value: ComponentChildren;
  tone?: 'danger' | 'success' | 'brand';
  testId?: string;
}) {
  return (
    <div class="kit-stat" data-testid={testId}>
      <div class="kit-stat-label">{label}</div>
      <div class={`kit-stat-value num${tone ? ` ${tone}` : ''}`}>{value}</div>
    </div>
  );
}

export type DocStatus = 'credit' | 'partial' | 'paid' | 'cash' | 'pending' | 'void';
export const STATUS_TEXT: Record<DocStatus, string> = {
  credit: 'Credit',
  partial: 'Partial',
  paid: 'Paid',
  cash: 'Cash',
  pending: 'Items pending',
  void: 'Void',
};

export function PaidBar({ paid }: { paid: number }) {
  return (
    <span class="kit-doc-bar" aria-hidden="true">
      <span style={{ width: `${paid}%` }} />
    </span>
  );
}

export function DocCard({
  party,
  docNo,
  date,
  amount,
  status,
  extra,
  paid,
  onOpen,
  statusId,
  word,
  ...button
}: Omit<JSX.IntrinsicElements['button'], 'extra' | 'paid' | 'status'> & {
  party: string;
  docNo: string;
  date: string;
  amount: string;
  status?: DocStatus;
  extra?: ComponentChildren;
  /** Part-paid only: how much is paid, 0-100. The words beside it say the amount. */
  paid?: number;
  onOpen?: () => void;
  /** Said instead of the status's usual word, in its colour (an order's own steps). */
  word?: string;
  /** Test id of the status word. */
  statusId?: string;
}) {
  return (
    <button
      {...button}
      type="button"
      class={`kit-doc${status ? ` is-${status}` : ''}`}
      onClick={onOpen}
    >
      <span class="kit-doc-main">
        <span class="kit-doc-party">{party}</span>
        <span class="kit-doc-meta">
          {docNo} · {date}
        </span>
        {extra && <span class="kit-doc-extra">{extra}</span>}
      </span>
      <span class="kit-doc-side">
        <span class="kit-doc-amount num">{amount}</span>
        {status && (
          <span class={`kit-badge ${status}`} data-testid={statusId}>
            {word ?? STATUS_TEXT[status]}
          </span>
        )}
      </span>
      {paid !== undefined && <PaidBar paid={paid} />}
    </button>
  );
}

export function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div class="kit-tabs" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          class={`kit-tab${o.value === value ? ' active' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SectionTitle({ children }: { children: ComponentChildren }) {
  return <h3 class="kit-section">{children}</h3>;
}
