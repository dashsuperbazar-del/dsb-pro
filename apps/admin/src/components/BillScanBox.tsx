import { useEffect, useRef, useState } from 'preact/hooks';
import { listBillScans, removeBillScan, sendBillScan, type BillScan } from '@dsb-pro/adapters';
import { prepareBillDocument } from '../lib/prepareBillDocument';
import { blobBase64 } from '../lib/aiDraftPhoto';

type Page = { blob: Blob; url: string };
const MAX_PAGES = 6;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

/**
 * 0104 (owner, 22 Dec: "scan bill at ₹0"): photograph a bill and leave it to be read. The photo waits on the server until a
 * Claude session on the owner's own plan reads it; then it becomes an ordinary AI draft. Nothing here posts anything.
 */
export function BillScanBox(props: { shopId: string; disabled: boolean; onRead: () => void }) {
  const [pages, setPages] = useState<Page[]>([]);
  const [waiting, setWaiting] = useState<BillScan[]>([]);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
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
      let sent = await sendBillScan(props.shopId, clientId.current, body);
      // The first try had arrived after all, and was removed since: this is a new send.
      if (sent.match === 'send' && sent.status === 'rejected') {
        clientId.current = crypto.randomUUID();
        sent = await sendBillScan(props.shopId, clientId.current, body);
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
        setMessage('Sent. Tell Claude “read bills”; the bill then appears below, ready to check.');
      }
      setTick((t) => t + 1);
    } catch (e) {
      setError(`Not sent: ${(e as Error).message}. Your photos are still here; try again.`);
    } finally {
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
        {pages.length > 0 && (
          <>
            <button type="button" class="primary" disabled={off} onClick={() => void send()}>
              {busy === 'send'
                ? 'Sending…'
                : `Send this bill (${pages.length} page${pages.length === 1 ? '' : 's'})`}
            </button>
            <button type="button" disabled={off} onClick={clear}>
              Cancel
            </button>
          </>
        )}
      </div>
      {!pages.length && (
        <p class="hint">
          One bill at a time, all its pages together. Claude reads it on your own plan, no extra
          cost.
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {waiting.map((s) => (
        <div class="context-actions" key={s.id}>
          <span>
            {s.scan_problem ? `Could not be read: ${s.scan_problem}` : 'Waiting to be read'} · sent{' '}
            {when(s.created_at)}
          </span>
          <button type="button" disabled={off} onClick={() => void remove(s)}>
            Remove
          </button>
        </div>
      ))}
    </section>
  );
}
