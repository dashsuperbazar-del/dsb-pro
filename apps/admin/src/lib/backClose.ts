import { useEffect, useRef } from 'preact/hooks';

// The phone's Back closes a popup instead of leaving the page: one history entry while it is open. Closing it with
// × drops that entry again. A close still travelling back is waited for, so the next popup never loses its entry.
let backing: Promise<void> | null = null;
let ids = 0;

export function useBackClose(onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const id = ++ids;
    let live = true;
    let pushed = false;
    let popped = false;
    const onPop = () => {
      popped = true;
      close.current();
    };
    const open = () => {
      if (!live) return;
      history.pushState({ dsbSheet: id }, '');
      pushed = true;
      window.addEventListener('popstate', onPop);
    };
    if (backing) void backing.then(open);
    else open();
    return () => {
      live = false;
      window.removeEventListener('popstate', onPop);
      // Left through a link: the entry on top is another page's, so nothing is taken back.
      if (!pushed || popped || (history.state as { dsbSheet?: number } | null)?.dsbSheet !== id)
        return;
      backing = new Promise((done) => {
        const page = window;
        const end = () => {
          clearTimeout(late);
          page.removeEventListener('popstate', end);
          backing = null;
          done();
        };
        page.addEventListener('popstate', end);
        const late = setTimeout(end, 500);
      });
      history.back();
    };
  }, []);
}

/** The same, for a popup that is part of a bigger page: put it inside the popup. */
export function BackClose({ onClose }: { onClose: () => void }) {
  useBackClose(onClose);
  return null;
}

/** Reads `name` from the address once and takes it out, so Back or a reload never applies it a second time. */
export function takeParam(name: string): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  const value = url.searchParams.get(name) ?? '';
  if (value) {
    url.searchParams.delete(name);
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }
  return value;
}
