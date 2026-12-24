import { useEffect, useRef, useState } from 'preact/hooks';
import {
  listBillScans,
  removeBillScan,
  sendBillScan,
  setBillScanAbout,
  type BillScan,
  type Party,
} from '@dsb-pro/adapters';
import { prepareBillDocument } from '../lib/prepareBillDocument';
import { blobBase64 } from '../lib/aiDraftPhoto';
import { BillAbout, NO_ABOUT, type About } from './BillAbout';

type Page = { blob: Blob; url: string };
const MAX_PAGES = 6;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

const toSend = (a: About) => ({
  supplierId: a.supplierId,
  supplierName: a.supplier,
  note: a.note,
});
/** What was said about a waiting bill. A supplier this list does not have (added on another phone) stays chosen: saving
 * the names must not drop it. */
function aboutOf(s: BillScan, suppliers: Party[]): About {
  const p = s.scan_supplier_id ? suppliers.find((x) => x.id === s.scan_supplier_id) : undefined;
  return {
    supplier:
      p?.name ?? (s.scan_supplier_id ? 'Supplier chosen earlier' : (s.scan_supplier_name ?? '')),
    supplierId: s.scan_supplier_id ?? '',
    note: s.scan_note ?? '',
  };
}

/**
 * 0104 (owner, 22 Dec: "scan bill at ₹0"): photograph a bill and leave it to be read. The photo waits on the server until a
 * Claude session on the owner's own plan reads it; then it becomes an ordinary AI draft. Nothing here posts anything.
 */
export function BillScanBox(props: {
  shopId: string;
  disabled: boolean;
  /** The most used first. */
  suppliers: Party[];
  onRead: () => void;
}) {
  const [pages, setPages] = useState<Page[]>([]);
  const [waiting, setWaiting] = useState<BillScan[]>([]);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [listening, setListening] = useState(false);
  const [about, setAbout] = useState<About>(NO_ABOUT);
  // The waiting bill whose supplier and names are being filled in, and what is typed for each: opening another one
  // does not drop it.
  const [open, setOpen] = useState('');
  const [typed, setTyped] = useState<Record<string, About>>({});
  // One id per set of pages: a retry after a lost answer is the same scan, a changed set is a new one.
  const clientId = useRef('');
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const seen = useRef<string[]>([]);
  const onRead = useRef(props.onRead);
  onRead.current = props.onRead;
  const shown = useRef<Page[]>([]);
  shown.current = pages;
  useEffect(() => () => shown.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  useEffect(() => {
    let live = true;
    const read = async () => {
      try {
        const list = await listBillScans(props.shopId);
        if (!live) return;
        const ids = list.map((s) => s.id);
        // One that was waiting is gone from the list: it has been read, so the drafts below are read again.
        if (seen.current.some((id) => !ids.includes(id))) onRead.current();
        seen.current = ids;
        setWaiting(list);
      } catch {
        // Offline: the last list stays; the next look tries again.
      }
    };
    void read();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && seen.current.length) void read();
    }, 30_000);
    const back = () => {
      if (document.visibilityState === 'visible') void read();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [props.shopId, tick]);

  function clear() {
    pages.forEach((p) => URL.revokeObjectURL(p.url));
    setPages([]);
    setListening(false);
    setAbout(NO_ABOUT);
    setError('');
    clientId.current = '';
  }

  async function add(files: File[]) {
    if (!files.length) return;
    setBusy('add');
    setError('');
    setMessage('');
    try {
      if (pages.length + files.length > MAX_PAGES)
        throw new Error(
          `One bill can have up to ${MAX_PAGES} photos. Send other bills separately.`,
        );
      const added: Page[] = [];
      for (const f of files) {
        if (!f.type.startsWith('image/')) throw new Error('Choose photos (JPEG, PNG or WebP).');
        const blob = await prepareBillDocument(f);
        added.push({ blob, url: URL.createObjectURL(blob) });
      }
      clientId.current = crypto.randomUUID();
      setPages((now) => [...now, ...added]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  async function send() {
    setBusy('send');
    setError('');
    try {
      const body = [];
      for (const p of pages) body.push({ mime: p.blob.type, data: await blobBase64(p.blob) });
      const says = toSend(about);
      let sent = await sendBillScan(props.shopId, clientId.current, body, says);
      // The first try had arrived after all, and was removed since: this is a new send.
      if (sent.match === 'send' && sent.status === 'rejected') {
        clientId.current = crypto.randomUUID();
        sent = await sendBillScan(props.shopId, clientId.current, body, says);
      }
      if (sent.match === 'photo') {
        // Nothing was stored, so the photos stay here: one of them may exist nowhere else.
        setError(
          sent.status === 'posted'
            ? 'Not sent: a photo here belongs to a bill that is already posted. Tap Cancel if this is that bill.'
            : 'Not sent: a photo here belongs to a bill sent earlier. Tap Cancel if this is that bill. To add a page to it, remove the earlier one first, then send all pages together.',
        );
      } else {
        clear();
        setMessage(
          'Sent. It is read at the next check (every 4 hours), then appears below, ready to check. In a hurry: tell Claude “read bills”.',
        );
      }
      setTick((t) => t + 1);
    } catch (e) {
      setError(`Not sent: ${(e as Error).message}. Your photos are still here; try again.`);
    } finally {
      setBusy('');
    }
  }

  function close(id: string) {
    setOpen('');
    setTyped((now) => Object.fromEntries(Object.entries(now).filter(([k]) => k !== id)));
  }

  async function answer() {
    const id = open;
    if (!typed[id]) return;
    setBusy(id);
    setError('');
    setMessage('');
    try {
      await setBillScanAbout(id, toSend(typed[id]));
      close(id);
      setMessage('Saved. The bill is read again at the next check, without a new photo.');
    } catch (e) {
      setError(`Not saved: ${(e as Error).message}`);
    } finally {
      setTick((t) => t + 1);
      setBusy('');
    }
  }

  async function remove(scan: BillScan) {
    if (!confirm('Remove this bill photo? It will not be read.')) return;
    setBusy(scan.id);
    setError('');
    try {
      await removeBillScan(scan.id);
      seen.current = seen.current.filter((id) => id !== scan.id);
      setTick((t) => t + 1);
    } catch (e) {
      setError(`Not removed: ${(e as Error).message}`);
      setTick((t) => t + 1);
    } finally {
      setBusy('');
    }
  }

  const off = props.disabled || !!busy;
  const full = pages.length >= MAX_PAGES;
  const choose = (e: { currentTarget: HTMLInputElement }) => {
    const files = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = '';
    void add(files);
  };
  return (
    <section class="card drafts-space bill-scan" aria-label="Scan bill">
      <input
        hidden
        ref={camera}
        type="file"
        aria-label="Photograph a bill page"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        onChange={choose}
      />
      <input
        hidden
        ref={gallery}
        type="file"
        aria-label="Bill photos"
        accept="image/jpeg,image/png,image/webp"
        multiple
        onChange={choose}
      />
      {pages.length > 0 && (
        <div class="bill-scan-pages">
          {pages.map((p, i) => (
            <img key={p.url} src={p.url} alt={`Page ${i + 1}`} />
          ))}
        </div>
      )}
      <div class="context-actions">
        <button
          type="button"
          class={pages.length ? '' : 'primary'}
          disabled={off || full}
          onClick={() => camera.current?.click()}
        >
          {busy === 'add' ? 'Preparing…' : pages.length ? '📷 Add page' : '📷 Scan bill'}
        </button>
        <button type="button" disabled={off || full} onClick={() => gallery.current?.click()}>
          Gallery
        </button>
      </div>
      {pages.length > 0 && (
        <>
          <BillAbout
            suppliers={props.suppliers}
            value={about}
            onChange={setAbout}
            onListening={setListening}
            disabled={off}
          />
          <div class="context-actions">
            <button
              type="button"
              class="primary"
              disabled={off || listening}
              onClick={() => void send()}
            >
              {busy === 'send'
                ? 'Sending…'
                : `Send this bill (${pages.length} page${pages.length === 1 ? '' : 's'})`}
            </button>
            <button type="button" disabled={off} onClick={clear}>
              Cancel
            </button>
          </div>
        </>
      )}
      {!pages.length && (
        <p class="hint">
          One bill at a time, all its pages together. Claude reads it on your own plan, no extra
          cost.
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {waiting.map((s) => {
        const said = aboutOf(s, props.suppliers);
        const answering = open === s.id ? typed[s.id] : undefined;
        return (
          <div class="bill-scan-waiting" key={s.id}>
            <div class="context-actions">
              <span>
                {said.supplier && <strong>{said.supplier} · </strong>}
                {s.scan_problem ? `Could not be read: ${s.scan_problem}` : 'Waiting to be read'} ·
                sent {when(s.created_at)}
                {said.note && <small class="muted"> · Names: {said.note}</small>}
              </span>
              {!answering && (
                <button
                  type="button"
                  class={s.scan_problem ? 'primary' : ''}
                  disabled={off}
                  onClick={() => {
                    setTyped((now) => ({ ...now, [s.id]: now[s.id] ?? said }));
                    setOpen(s.id);
                  }}
                >
                  {s.scan_problem ? 'Answer, read again' : 'Add names'}
                </button>
              )}
              <button type="button" disabled={off} onClick={() => void remove(s)}>
                Remove
              </button>
            </div>
            {answering && (
              <>
                <BillAbout
                  suppliers={props.suppliers}
                  key={s.id}
                  value={answering}
                  onChange={(next) => setTyped((now) => ({ ...now, [s.id]: next }))}
                  onListening={setListening}
                  disabled={off}
                />
                <div class="context-actions">
                  <button
                    type="button"
                    class="primary"
                    disabled={off || listening}
                    onClick={() => void answer()}
                  >
                    {busy === s.id ? 'Saving…' : s.scan_problem ? 'Save, read again' : 'Save'}
                  </button>
                  <button type="button" disabled={off} onClick={() => close(s.id)}>
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
