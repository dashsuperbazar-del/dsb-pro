import { render } from 'preact';
import { App } from './App';
import './tokens.css';
import './style.css';
import './components/kit.css';
import './d3.css';
import './pickList.css';
import './d3-screens.css';

// The offline precache (every chunk, ~270 KiB gz) must never compete with the first screen for the
// phone's bandwidth: register the worker only once the page has loaded AND the browser is idle.
// Offline readiness is unchanged, only a few seconds later; the install itself stays all-or-nothing.
function registerServiceWorker() {
  void navigator.serviceWorker
    .register(
      import.meta.env.BASE_URL +
        'sw.js?v=' +
        encodeURIComponent(import.meta.env.VITE_APP_VERSION ?? 'dev'),
      { scope: import.meta.env.BASE_URL },
    )
    .then(() => navigator.serviceWorker.ready)
    // A page still loading at the moment the first worker takes over is missed by it for good: it asks again.
    .then((r) => {
      if (!navigator.serviceWorker.controller) r.active?.postMessage('claim');
    })
    .catch((error) => console.warn('service worker registration failed', error));
}
if ('serviceWorker' in navigator) {
  const whenIdle = () => {
    const ric = (
      window as unknown as {
        requestIdleCallback?: (cb: () => void, opts: { timeout: number }) => void;
      }
    ).requestIdleCallback;
    if (ric) ric(registerServiceWorker, { timeout: 1500 });
    else window.setTimeout(registerServiceWorker, 500);
  };
  // A hung asset must not delay offline readiness: wait for `load` at most 1.5 s (worst case ~3 s), then go idle anyway.
  if (document.readyState === 'complete') whenIdle();
  else {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      whenIdle();
    };
    window.addEventListener('load', go);
    window.setTimeout(go, 1500);
  }
}

// 0115: what crash.js noted is sent from here, not by a page: also when the first page is what broke.
let soon: ReturnType<typeof setTimeout>;
addEventListener('dsb-crashes', () => {
  clearTimeout(soon);
  soon = setTimeout(
    () => void import('./rareScreens').then((m) => m.sendCrashes()).catch(() => undefined),
    3000,
  );
});

render(<App />, document.getElementById('app')!);
// Drop the static first-paint shell (index.html) now that the real header is on screen.
requestAnimationFrame(() => document.getElementById('boot-shell')?.remove());
