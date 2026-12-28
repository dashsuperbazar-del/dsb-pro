import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { TurnedPhoto, usePhotoTurn } from './TurnedPhoto';

// Owner, 21 Dec (old DSB `renderBillImagePeek`): while entering a bill its photos float over the form —
// drag by the grip bar, resize from the corner, − shrinks it to a tab, ‹ › switch photos. + and − on the photo (or
// two fingers) zoom it, ↺ turns it; a zoomed photo is moved with one finger (owner, 26 Dec). The buttons leave the
// photo after 3 seconds and come back with a tap on it, so the bill can be read (owner, 28 Dec). Place, size and
// shrunk state are remembered on this device (convenience only; blocked storage = default).
const KEY = 'dsb-bill-float-geom';
type Geom = { x: number; y: number; w: number; h: number; min?: boolean };
function readGeom(): Geom | null {
  try {
    const g = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Geom | null;
    return g && [g.x, g.y, g.w, g.h].every((v) => Number.isFinite(v)) ? g : null;
  } catch {
    return null;
  }
}
function saveGeom(g: Geom) {
  try {
    localStorage.setItem(KEY, JSON.stringify(g));
  } catch {
    // ignore
  }
}

const MAX_ZOOM = 6;
const BUTTONS_MS = 3000;

export function BillPhotoFloat({ images }: { images: Blob[] }) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const u = images.map((b) => URL.createObjectURL(b));
    setUrls(u);
    return () => u.forEach((x) => URL.revokeObjectURL(x));
  }, [images]);
  const vw = () => window.visualViewport?.width ?? innerWidth;
  const vh = () => window.visualViewport?.height ?? innerHeight;
  const [g, setG] = useState<Geom>(
    () =>
      readGeom() ?? {
        x: Math.max(8, vw() - 300),
        y: Math.round(vh() * 0.45),
        w: Math.min(280, vw() - 16),
        h: Math.min(360, Math.round(vh() * 0.4)),
      },
  );
  const [i, setI] = useState(0);
  // Counts up with every use, so the 3 seconds start again; 0 = away.
  const [buttons, setButtons] = useState(1);
  const showButtons = () => setButtons((n) => n + 1);
  const shrunk = !!g.min;
  useEffect(showButtons, [images.length, shrunk]);
  useEffect(() => {
    if (!buttons || shrunk) return;
    const t = setTimeout(() => setButtons(0), BUTTONS_MS);
    return () => clearTimeout(t);
  }, [buttons, shrunk]);
  // Kept inside the screen as it is now: a place remembered before the phone was turned could be out of reach.
  const [, turned] = useState(0);
  useEffect(() => {
    const on = () => turned((n) => n + 1);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  // 1 = as wide as the window. Kept while photos are switched and while the window is shrunk to its tab.
  const [zoom, setZoom] = useState(1);
  const [turn, addTurn] = usePhotoTurn(images[i]);
  const view = useRef<HTMLDivElement>(null);
  // The point that stays where it is while the photo grows or shrinks, as a share of the photo; `at` = where on screen.
  const hold = useRef<{ x: number; y: number; atX: number; atY: number } | null>(null);
  const pinch = useRef<{ apart: number; zoom: number } | null>(null);
  const holdAt = (atX?: number, atY?: number) => {
    const el = view.current;
    if (!el) return;
    const x = atX ?? el.clientWidth / 2;
    const y = atY ?? el.clientHeight / 2;
    hold.current = {
      x: (el.scrollLeft + x) / (el.scrollWidth || 1),
      y: (el.scrollTop + y) / (el.scrollHeight || 1),
      atX: x,
      atY: y,
    };
  };
  const zoomTo = (to: number, atX?: number, atY?: number) => {
    holdAt(atX, atY);
    setZoom(Math.max(1, Math.min(MAX_ZOOM, to)));
  };
  // What was in the middle stays there: a quarter turn left takes the top of the photo to its left side.
  const rotate = () => {
    holdAt();
    const h = hold.current;
    if (h) hold.current = { ...h, x: h.y, y: 1 - h.x };
    addTurn();
  };
  useLayoutEffect(() => {
    const el = view.current;
    const h = hold.current;
    hold.current = null;
    if (!el || !h) return;
    el.scrollLeft = h.x * el.scrollWidth - h.atX;
    el.scrollTop = h.y * el.scrollHeight - h.atY;
  }, [zoom, turn]);
  const apart = (e: TouchEvent) => {
    const [a, b] = [e.touches[0]!, e.touches[1]!];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  };
  const onTouch = (e: TouchEvent) => {
    if (e.touches.length !== 2) {
      pinch.current = null;
      return;
    }
    if (!pinch.current) {
      pinch.current = { apart: apart(e) || 1, zoom };
      return;
    }
    const box = view.current!.getBoundingClientRect();
    zoomTo(
      (pinch.current.zoom * apart(e)) / pinch.current.apart,
      (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2 - box.left,
      (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2 - box.top,
    );
  };
  const act = useRef<{ kind: 'move' | 'size'; x: number; y: number; g: Geom } | null>(null);
  useEffect(() => saveGeom(g), [g]);
  useEffect(() => {
    if (i >= urls.length) setI(0);
  }, [urls.length, i]);
  if (!urls.length) return null;
  const clamp = (n: Geom, sw = vw(), sh = vh()): Geom => {
    const w = Math.max(140, Math.min(n.w, sw - 8));
    const h = Math.max(140, Math.min(n.h, sh - 8));
    return {
      ...n,
      w,
      h,
      x: Math.max(0, Math.min(n.x, sw - (n.min ? 60 : w))),
      y: Math.max(0, Math.min(n.y, sh - (n.min ? 44 : h))),
    };
  };
  // The full height, not the part above the keyboard: typing never moves the photo.
  const at = clamp(g, innerWidth, innerHeight);
  const start = (kind: 'move' | 'size') => (e: PointerEvent) => {
    if (kind === 'move' && (e.target as HTMLElement).closest('button')) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    act.current = { kind, x: e.clientX, y: e.clientY, g: at };
  };
  const onMove = (e: PointerEvent) => {
    const a = act.current;
    if (!a) return;
    const dx = e.clientX - a.x;
    const dy = e.clientY - a.y;
    setG(
      clamp(
        a.kind === 'move'
          ? { ...a.g, x: a.g.x + dx, y: a.g.y + dy }
          : { ...a.g, w: a.g.w + dx, h: a.g.h + dy },
      ),
    );
  };
  const end = () => {
    act.current = null;
  };
  if (g.min)
    return (
      <button
        type="button"
        class="bill-float-tab"
        aria-label="Show bill photo"
        style={{ left: `${at.x}px`, top: `${at.y}px` }}
        onClick={() => setG(clamp({ ...g, min: false }))}
      >
        🧾 {urls.length}
      </button>
    );
  return (
    <div
      class="bill-float"
      role="dialog"
      aria-label="Bill photo"
      style={{ left: `${at.x}px`, top: `${at.y}px`, width: `${at.w}px`, height: `${at.h}px` }}
    >
      <div
        class="bill-float-bar"
        aria-label="Move bill photo"
        onPointerDown={start('move')}
        onPointerMove={onMove}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <span aria-hidden="true">⠿ ⠿ ⠿</span>
        <button
          type="button"
          aria-label="Hide bill photo"
          onClick={() => setG({ ...g, min: true })}
        >
          −
        </button>
      </div>
      <div class="bill-float-body">
        <div
          class="bill-float-img"
          ref={view}
          onTouchStart={onTouch}
          onTouchMove={onTouch}
          onTouchEnd={onTouch}
          onTouchCancel={onTouch}
          onClick={() => setButtons((n) => (n ? 0 : 1))}
        >
          <TurnedPhoto
            src={urls[i]!}
            alt={`Bill photo ${i + 1}`}
            turn={turn}
            width={`${zoom * 100}%`}
          />
        </div>
        {urls.length > 1 && (
          <span class="bill-float-count">
            {i + 1}/{urls.length}
          </span>
        )}
        <div
          class={`bill-float-nav${buttons ? '' : ' quiet'}`}
          onClick={showButtons}
          onFocusIn={showButtons}
        >
          {urls.length > 1 && (
            <button
              type="button"
              aria-label="Previous bill photo"
              onClick={() => setI((i - 1 + urls.length) % urls.length)}
            >
              ‹
            </button>
          )}
          <button
            type="button"
            aria-label="Zoom out"
            disabled={zoom <= 1}
            onClick={() => zoomTo(zoom / 1.5)}
          >
            −
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => zoomTo(zoom * 1.5)}
          >
            +
          </button>
          <button type="button" aria-label="Turn bill photo" onClick={rotate}>
            ↺
          </button>
          {urls.length > 1 && (
            <button
              type="button"
              aria-label="Next bill photo"
              onClick={() => setI((i + 1) % urls.length)}
            >
              ›
            </button>
          )}
        </div>
      </div>
      <span
        class="bill-float-resize"
        aria-label="Resize bill photo"
        onPointerDown={start('size')}
        onPointerMove={onMove}
        onPointerUp={end}
        onPointerCancel={end}
      />
    </div>
  );
}
