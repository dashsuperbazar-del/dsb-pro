import { useState } from 'preact/hooks';
import { errorText } from '../lib/friendlyError';
import { Sheet } from './Kit';

// Suppliers with nothing yet: say so, and offer the one thing to do. The form creates the supplier through
// the same createParty path as "Add a supplier" in purchase entry; it records no money.
export function SupplierEmptyState(props: {
  canAdd: boolean;
  /** Left out below a list that already has suppliers: then only the button shows. */
  title?: string;
  onCreate: (v: { name: string; phone: string; gstin: string }) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(ev: Event) {
    ev.preventDefault();
    if (busy) return;
    const form = ev.currentTarget as HTMLFormElement;
    const f = new FormData(form);
    const name = String(f.get('name') ?? '').trim();
    if (!name) {
      setError('Enter the supplier name.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await props.onCreate({
        name,
        phone: String(f.get('phone') ?? '').trim(),
        gstin: String(f.get('gstin') ?? '').trim(),
      });
      form.reset();
      setOpen(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      class={props.title ? 'empty-state' : undefined}
      data-testid={props.title ? 'suppliers-empty' : 'supplier-add'}
    >
      {props.title && (
        <>
          <h3>{props.title}</h3>
          <p class="muted">
            Add the people you buy from. Then each purchase bill shows what you owe them.
          </p>
        </>
      )}
      {props.canAdd ? (
        <>
          <button
            type="button"
            class={props.title ? 'primary' : 'kit-btn wide'}
            onClick={() => setOpen(true)}
          >
            Add a supplier
          </button>
          {/* Closed while it was being saved, and then refused. */}
          {error && !open && (
            <p role="alert" class="alert">
              {error}
            </p>
          )}
          <Sheet open={open} title="Add a supplier" onClose={() => setOpen(false)}>
            <form class="form2" onSubmit={submit} aria-label="Add a supplier">
              <label>
                Supplier name
                <input name="name" autoComplete="off" required />
              </label>
              <label class="half">
                Phone
                <input name="phone" type="tel" placeholder="Optional" />
              </label>
              <label class="half">
                GSTIN
                <input name="gstin" placeholder="Optional" />
              </label>
              {error && (
                <p role="alert" class="alert">
                  {error}
                </p>
              )}
              <button class="primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save supplier'}
              </button>
            </form>
          </Sheet>
        </>
      ) : (
        <p class="muted">Ask the owner or a manager to add a supplier.</p>
      )}
    </div>
  );
}
