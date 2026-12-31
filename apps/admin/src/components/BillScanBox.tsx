import { errorSays } from '../lib/friendlyError';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  listBillScans,
  removeBillScan,
  sendBillScan,
  setBillScanAbout,
  startBillReading,
  type BillScan,
  type BillScanAbout,
  type Party,
} from '@dsb-pro/adapters';
import { prepareBillDocument } from '../lib/prepareBillDocument';
import { blobBase64 } from '../lib/aiDraftPhoto';
import { useDirtyGuard } from '../lib/dirtyGuard';
import { readingSays } from '../lib/billReading';
import {
  canRead,
  readItHere,
  giveToClaude,
  leftForClaude,
  readScan,
  readsItself,
  useReading,
  type ReaderShop,
} from '../lib/ownReader';
import { appRoute } from '../lib/paths';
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

const supplierOf = (a: About) => ({ supplierId: a.supplierId, supplierName: a.supplier.trim() });
/** What was said about a waiting bill. A supplier this list does not have (added on another phone) is left out here. */
function aboutOf(s: BillScan, suppliers: Party[]): About {
  const p = suppliers.find((x) => x.id === s.scan_supplier_id);
  return {
    supplier: p?.name ?? s.scan_supplier_name ?? '',
    supplierId: p?.id ?? '',
    note: s.scan_note ?? '',
  };
}
type Note = { ids: string[]; text: string; failed?: boolean; setup?: boolean };
const waits = (s: BillScan) => !s.scan_problem;
/** What is typed for a waiting bill, and what was there when it was opened. */
type Typed = { now: About; was: About };
/** Only what was changed: what another phone saved meanwhile is not put back or wiped. */
function changed({ now, was }: Typed): BillScanAbout {
  const same = now.supplierId === was.supplierId && now.supplier.trim() === was.supplier.trim();
  return {
    ...(same ? {} : supplierOf(now)),
    ...(now.note.trim() === was.note.trim() ? {} : { note: now.note.trim() }),
  };
}
const inWords = (t: Typed) => {
  const c = changed(t);
  return [c.supplierName, c.note].filter(Boolean).join(' · ');
};

/**
 * 0104 (owner, 22 Dec: "scan bill at ₹0"): photograph a bill and leave it to be read. The photo waits on the server; since
 * 0113 this phone reads it at once with the app's own reader. What it cannot read waits for a Claude session on the owner's
 * own plan. Either way it becomes an ordinary AI draft. Nothing here posts anything.
 */
export function BillScanBox(props: {
  shopId: string;
  disabled: boolean;
  /** The most used first. */
  suppliers: Party[];
  /** What the app's own reader works with. */
  reader: ReaderShop;
  /** Without a signal: reads the photos here and keeps the draft on this phone. Gives what opens it in New Bill. */
  onUnsent: (
    photos: Blob[],
    said: { supplierId: string | null; supplierName: string | null; note: string | null },
    say: (says: string) => void,
  ) => Promise<() => void>;
  /** Changes when the list below gave a bill back to wait. */
  again: number;
  onRead: () => void;
}) {
  const [pages, setPages] = useState<Page[]>([]);
  const [waiting, setWaiting] = useState<BillScan[]>([]);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [listening, setListening] = useState(false);
  // Said about bills that wait to be read. It goes when none of them waits any more.
  const [note, setNote] = useState<Note | null>(null);
  const [about, setAbout] = useState<About>(NO_ABOUT);
  // The waiting bill whose supplier and names are being filled in, and what is typed for each: opening another one
  // does not drop it.
  const [open, setOpen] = useState('');
  const [typed, setTyped] = useState<Record<string, Typed>>({});
  const typedNow = useRef(typed);
  typedNow.current = typed;
  // One id per set of pages: a retry after a lost answer is the same scan, a changed set is a new one.
  const clientId = useRef('');
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const seen = useRef<string[]>([]);
  const onRead = useRef(props.onRead);
  onRead.current = props.onRead;
  const reader = useRef(props.reader);
  reader.current = props.reader;
  const doing = useReading();
  const own = canRead();
  const [noSignal, setNoSignal] = useState(false);
  // A send without an answer may have arrived: read here as well, the bill would be there twice.
  const unsure = useRef(false);
  const [step, setStep] = useState('');
  const shown = useRef<Page[]>([]);
  shown.current = pages;
  useEffect(() => () => shown.current.forEach((p) => URL.revokeObjectURL(p.url)), []);
  // Photos not sent yet exist nowhere else: leaving the page, or updating the app, asks first.
  useDirtyGuard(pages.length > 0 || Object.values(typed).some((t) => !!inWords(t)));

  useEffect(() => {
    // A bill that leaves the list closes its form, and the names being said with it: the next look waits.
    if (listening) return;
    let live = true;
    const read = async () => {
      try {
        const list = await listBillScans(props.shopId);
        if (!live) return;
        const ids = list.map((s) => s.id);
        // One that was waiting is gone from the list: it has been read, so the drafts below are read again.
        const read = seen.current.filter((id) => !ids.includes(id));
        if (read.length) onRead.current();
        // Names typed for it and not saved came too late: they are shown, to be used on the draft.
        const late = read
          .map((id) => typedNow.current[id] && inWords(typedNow.current[id]))
          .filter(Boolean);
        if (late.length)
          setMessage(
            `This bill has just been read; it is under AI drafts now. You had typed: ${late.join('; ')}`,
          );
        setTyped((now) =>
          Object.fromEntries(Object.entries(now).filter(([k]) => !read.includes(k))),
        );
        seen.current = ids;
        setWaiting(list);
        setNote((n) => (n && list.some((s) => waits(s) && n.ids.includes(s.id)) ? n : null));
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
  }, [props.shopId, props.again, tick, listening]);

  // One that starts or ends, also from before this page was opened: the lists are read again.
  const readingHere = Object.keys(doing)
    .filter((id) => doing[id]!.busy)
    .join();
  const wasReading = useRef(readingHere);
  useEffect(() => {
    if (wasReading.current !== readingHere) setTick((t) => t + 1);
    wasReading.current = readingHere;
  }, [readingHere]);
  // The bills this phone sent, or answered, are read here at once; any other on a tap.
  useEffect(() => {
    if (props.disabled) return;
    for (const s of waiting)
      if (readsItself(s)) void readScan(reader.current, s);
      else if (leftForClaude(s)) giveToClaude(props.shopId, s.id, Date.parse(s.created_at));
  }, [waiting, props.disabled]);

  function clear() {
    pages.forEach((p) => URL.revokeObjectURL(p.url));
    setPages([]);
    setListening(false);
    setAbout(NO_ABOUT);
    setError('');
    clientId.current = '';
    unsure.current = false;
    setNoSignal(false);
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
      setError(errorSays(e));
    } finally {
      setBusy('');
    }
  }

  async function send() {
    if (navigator.onLine === false && !unsure.current) {
      setNoSignal(true);
      setError('Not sent: you are offline. Your photos are still here; try again.');
      return;
    }
    setBusy('send');
    setError('');
    setNoSignal(false);
    try {
      const body = [];
      for (const p of pages) body.push({ mime: p.blob.type, data: await blobBase64(p.blob) });
      const says = { ...supplierOf(about), note: about.note };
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
        if (sent.status === 'scan')
          readItHere(
            sent.id,
            pages.map((p) => p.blob),
          );
        clear();
        if (sent.status === 'scan' && own) setNote(null);
        else if (sent.status === 'scan')
          setNote({
            ids: [sent.id],
            text: 'Sent. Tap Ask Claude when all your bills are sent. Without it, they are read at the next check (every 4 hours).',
          });
        else setMessage('This bill had arrived before, and has been read already.');
      }
      setTick((t) => t + 1);
    } catch (e) {
      const says = errorSays(e);
      unsure.current ||= /offline|No answer/.test(says);
      setError(
        unsure.current
          ? `${says}: the bill may have arrived or not. Your photos are still here; tap Send again when there is signal. It is never stored twice.`
          : `Not sent: ${says}. Your photos are still here; try again.`,
      );
    } finally {
      setBusy('');
    }
  }

  async function readUnsent() {
    setBusy('here');
    setError('');
    try {
      const said = supplierOf(about);
      const show = await props.onUnsent(
        pages.map((p) => p.blob),
        {
          supplierId: said.supplierId || null,
          supplierName: said.supplierId ? null : said.supplierName || null,
          note: about.note.trim() || null,
        },
        setStep,
      );
      clear();
      show();
    } catch (e) {
      setError(`Not read here: ${errorSays(e)}. Your photos are still here.`);
    } finally {
      setStep('');
      setBusy('');
    }
  }

  function close(id: string) {
    setOpen((now) => (now === id ? '' : now));
    setTyped((now) => Object.fromEntries(Object.entries(now).filter(([k]) => k !== id)));
  }

  async function answer() {
    const id = open;
    const says = typed[id];
    if (!says) return;
    setBusy(id);
    setError('');
    setMessage('');
    try {
      await setBillScanAbout(id, changed(says));
      close(id);
      readItHere(id);
      setNote({
        ids: [id],
        text: own
          ? 'Saved. It is read again here, no new photo is needed.'
          : 'Saved. Tap Ask Claude, or it is read at the next check. No new photo is needed.',
      });
    } catch (e) {
      setError(`Not saved: ${errorSays(e)}`);
    } finally {
      setTick((t) => t + 1);
      setBusy('');
    }
  }

  // 0112: starts Claude on the bills that wait, instead of leaving them to the next check.
  async function readNow() {
    setBusy('read');
    setError('');
    setMessage('');
    setNote(null);
    const ids = forClaude.map((s) => s.id);
    try {
      const answer = await startBillReading(props.shopId);
      if (answer.state === 'none') setMessage(readingSays(answer).text);
      else setNote({ ids, ...readingSays(answer) });
    } catch (e) {
      const why = errorSays(e);
      setNote({ ids, text: `Not started: ${why}`, failed: true, setup: /not set up/.test(why) });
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
      close(scan.id);
      setTick((t) => t + 1);
    } catch (e) {
      setError(`Not removed: ${errorSays(e)}`);
      setTick((t) => t + 1);
    } finally {
      setBusy('');
    }
  }

  // Not while the app is reading it here itself.
  const forClaude = waiting.filter((s) => waits(s) && !doing[s.id]?.busy && !readsItself(s));
  const off = props.disabled || !!busy;
  // What is being said arrives when listening ends: nothing is sent, closed or opened before that.
  const hold = off || listening;
  const full = pages.length >= MAX_PAGES;
  const choose = (e: { currentTarget: HTMLInputElement }) => {
    const files = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = '';
    void add(files);
  };
  return (
    <section
      class="card drafts-space bill-scan"
      aria-label="Scan bill"
      // It stands inside the New Bill form, which counts any typing as a bill begun: opening the draft just read would
      // then ask about leaving a bill that was never started.
      onInput={(e) => e.stopPropagation()}
      onChange={(e) => e.stopPropagation()}
    >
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
      {!pages.length && (
        <p class="hint">
          One bill at a time, all its pages together.{' '}
          {own
            ? 'The app reads it on this phone, free. A bill it cannot read goes to Claude by itself, at the latest at the next check (every 4 hours).'
            : 'Claude reads it on your own plan, no extra cost. Ask Claude starts it at once; without it, bills are read every 4 hours.'}
        </p>
      )}
      {pages.length > 0 && (
        <div class="bill-scan-pages">
          {pages.map((p, i) => (
            <img key={p.url} src={p.url} alt={`Page ${i + 1}`} />
          ))}
        </div>
      )}
      <div class="context-actions scan-row">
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
        {!pages.length && forClaude.length > 0 && (
          <button type="button" class="read-now" disabled={hold} onClick={() => void readNow()}>
            {busy === 'read' ? 'Starting…' : '⚡ Ask Claude'}
          </button>
        )}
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
            <button type="button" class="primary" disabled={hold} onClick={() => void send()}>
              {busy === 'send'
                ? 'Sending…'
                : `Send this bill (${pages.length} page${pages.length === 1 ? '' : 's'})`}
            </button>
            <button type="button" disabled={hold} onClick={clear}>
              Cancel
            </button>
          </div>
          {own && (noSignal || busy === 'here') && (
            <div class="context-actions">
              <button type="button" disabled={hold} onClick={() => void readUnsent()}>
                {busy === 'here' ? step || 'Reading here…' : 'No signal? Read it here now'}
              </button>
            </div>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      {note && (
        <p role={note.failed ? 'alert' : 'status'}>
          {note.setup ? (
            <>
              Ask Claude needs one setup, once, by the owner:{' '}
              <a href={`${appRoute.settings}#read-now`}>open Settings</a>.
            </>
          ) : (
            note.text
          )}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {waiting.map((s) => {
        const said = aboutOf(s, props.suppliers);
        const mine = typed[s.id];
        const answering = open === s.id ? mine : undefined;
        const here = doing[s.id];
        const elsewhere =
          !!s.scan_supplier_id && !props.suppliers.some((p) => p.id === s.scan_supplier_id);
        return (
          <div class="bill-scan-waiting" key={s.id}>
            <div class="context-actions">
              <span>
                {(said.supplier || elsewhere) && (
                  <strong>{said.supplier || 'Supplier chosen earlier'} · </strong>
                )}
                <span role={here ? 'status' : undefined}>
                  {here?.says ??
                    (s.scan_problem
                      ? `Could not be read: ${s.scan_problem}`
                      : 'Waiting to be read')}
                </span>{' '}
                · sent {when(s.created_at)}
                {said.note && <small class="muted"> · Names: {said.note}</small>}
                {mine && !answering && inWords(mine) && (
                  <small class="muted"> · Not saved yet: {inWords(mine)}</small>
                )}
              </span>
              {own && !answering && !here?.busy && (
                <button
                  type="button"
                  disabled={hold}
                  onClick={() => void readScan(props.reader, s, true)}
                >
                  Read here
                </button>
              )}
              {!answering && !here?.busy && (
                <button
                  type="button"
                  class={s.scan_problem ? 'primary' : ''}
                  disabled={hold}
                  onClick={() => {
                    setTyped((now) => ({ ...now, [s.id]: now[s.id] ?? { now: said, was: said } }));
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
                  value={answering.now}
                  chosenEarlier={elsewhere}
                  onChange={(next) =>
                    setTyped((now) => ({ ...now, [s.id]: { ...answering, now: next } }))
                  }
                  onListening={setListening}
                  disabled={off}
                />
                <div class="context-actions">
                  <button
                    type="button"
                    class="primary"
                    disabled={hold}
                    onClick={() => void answer()}
                  >
                    {busy === s.id ? 'Saving…' : s.scan_problem ? 'Save, read again' : 'Save'}
                  </button>
                  <button type="button" disabled={hold} onClick={() => close(s.id)}>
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
