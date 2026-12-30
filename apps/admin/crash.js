/* global window, document, localStorage, location, navigator, crypto, URL, Event, addEventListener, dispatchEvent */
// 0115 (owner, 30 Dec: "build the crash reports"). Notes on this phone what breaks, at once: the app may be gone a moment
// later. A script of its own, loaded before the app: a fault in any of its files, or a file that does not come, is seen too.
// Nothing is sent from here. src/lib/crashSend.ts sends on what holds no name, amount or word of a bill.
(() => {
  const KEY = 'dsb-crashes';
  const READING = 'dsb-reading';
  const HOUR = 3600_000;
  const script = document.currentScript;
  // It lies in assets/.
  const base = new URL('..', script.src).pathname;
  const build = script.dataset.version;
  // No signal is no fault: the app asks again by itself. Chrome, Firefox and iPhone word it differently. Not by the name
  // AbortError: the store on the phone uses it for its own faults.
  const LOST =
    /failed to fetch|load failed|network ?error|network connection|internet connection|timed out|signal is aborted|user aborted|operation was aborted|fetch is aborted|imported module|module script|preload css|^error: download$/i;
  // The first part of the address only: what follows can be a key (/join/…).
  const page = () => location.pathname.slice(base.length).split('/')[0];
  // One error passes several places on its way: shown twice, or shown and thrown on.
  const told = new WeakSet();
  const noted = new Map();
  let since = 0;

  /** `was`: the page, version and time it happened, when that was before this start. */
  const crash = (window.dsbCrash = (kind, e, was) => {
    try {
      const text = `${e?.name ?? ''}: ${e?.message ?? ''}`.slice(0, 500);
      if (LOST.test(text) && (!navigator.onLine || !/^(load|reader)$/.test(kind))) return;
      if (e instanceof Object) {
        if (told.has(e)) return;
        told.add(e);
      }
      const now = Date.now();
      if (now - since > HOUR) {
        since = now;
        noted.clear();
      }
      const stack = `${e?.stack ?? ''}`.slice(0, 3000);
      const code = `${e?.code ?? ''}`;
      const c = { kind, text, code, stack, page: page(), version: build, at: now, ...was };
      // One that comes back all the time must not keep the phone busy, nor hide the others.
      const key = [kind, text, code, stack, c.page].join();
      const n = (noted.get(key) ?? 0) + 1;
      if (n > 40 || (n === 1 && noted.size >= 40)) return;
      noted.set(key, n);
      let all = [];
      try {
        all = JSON.parse(localStorage.getItem(KEY));
      } catch {
        // Not ours, or broken: started anew.
      }
      all = Array.isArray(all) ? all.filter(Boolean) : [];
      // The same one within a day is one report with a count.
      const same = all.find(
        (o) =>
          now - o.at < 24 * HOUR &&
          ['kind', 'text', 'code', 'stack', 'page', 'version'].every((k) => o[k] === c[k]),
      );
      if (same) same.times++;
      else {
        if (all.length >= 10) {
          // The first ones say more than what broke because of them: only room made by a sent one is used.
          const sent = all.findIndex((o) => o.sent);
          if (sent < 0) return;
          all.splice(sent, 1);
        }
        all.push({ ...c, id: crypto.randomUUID(), times: 1 });
      }
      localStorage.setItem(KEY, JSON.stringify(all));
      dispatchEvent(new Event(KEY));
    } catch {
      // No room, or no storage: then it is not noted.
    }
  });

  addEventListener(
    'error',
    (e) => {
      // Without an error object it is a remark of the browser, or a file that did not come.
      if (e.error) crash('page', e.error);
      else if (e.target?.tagName === 'SCRIPT' && navigator.onLine)
        crash('load', { stack: `${e.target.src}:1:1` });
    },
    true,
  );
  addEventListener('unhandledrejection', (e) => crash('background', e.reason));

  // main.tsx listens and sends: at each start, soon after a new one, and when the signal is back.
  const tell = () => {
    if (KEY in localStorage) dispatchEvent(new Event(KEY));
  };
  addEventListener('load', tell);
  addEventListener('online', tell);

  // The phone closes an app that needs too much memory without a word. A mark left standing says it was reading a bill
  // then; the owner may also have closed it. The lock says whether another window is reading now.
  let reading = 0; // bills wait for each other, and all of them are begun at once
  let done;
  crash.reading = (on) => {
    try {
      reading += on ? 1 : -1;
      if (on)
        localStorage.setItem(
          READING,
          JSON.stringify({ page: page(), version: build, at: Date.now() }),
        );
      else if (!reading) {
        localStorage.removeItem(READING);
        done?.();
      }
      if (on && reading === 1) {
        // Made before the lock is given: the reading can end first.
        const end = new Promise((r) => (done = r));
        navigator.locks?.request(READING, { mode: 'shared' }, () => end).catch(() => undefined);
      }
    } catch {
      // Then only this one hint is missing.
    }
  };
  // Reloaded, updated or left for another page: not closed by the phone.
  addEventListener('pagehide', () => {
    if (reading) localStorage.removeItem(READING);
  });
  const look = async () => {
    const left = JSON.parse(localStorage.getItem(READING));
    if (!left || (await navigator.locks.query()).held.some((l) => l.name === READING)) return;
    localStorage.removeItem(READING);
    crash('closed', null, left);
  };
  look().catch(() => undefined);
})();
