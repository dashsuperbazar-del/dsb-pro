import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { route } from 'preact-router';

const ASK = 'Discard what you typed on this page?';

/**
 * Owner decision 4 Dec 2026: new screens open full screen with a ← at the top. The phone's back button does the
 * same as ← (both are a normal history step back). When `dirty` is set, both ask "Discard?" first.
 */
export function FullScreenPage(props: {
  title: string;
  fallback: string;
  dirty?: boolean;
  actions?: ComponentChildren;
  children: ComponentChildren;
  class?: string;
}) {
  const { dirty, fallback } = props;
  const leaving = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    // A guard entry on top: the phone's back pops it, we ask, and either stay (push it again) or really go back.
    history.pushState({ dsbGuard: true }, '');
    const onPop = () => {
      if (leaving.current || window.confirm(ASK)) {
        leaving.current = true;
        window.removeEventListener('popstate', onPop);
        history.back();
      } else history.pushState({ dsbGuard: true }, '');
    };
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('popstate', onPop);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('beforeunload', onUnload);
      // Saved (no longer dirty) while staying: drop our guard entry quietly.
      if (!leaving.current && history.state?.dsbGuard) history.back();
    };
  }, [dirty]);
  const goBack = () => {
    if (dirty) {
      if (!window.confirm(ASK)) return;
      leaving.current = true; // the guard's popstate now passes straight through
      history.back();
      return;
    }
    if (history.length > 1) history.back();
    else route(fallback);
  };
  return (
    <main class={`page full-page ${props.class ?? ''}`}>
      <header class="full-page-bar">
        <button type="button" class="full-page-back" aria-label="Back" onClick={goBack}>
          ←
        </button>
        <h1>{props.title}</h1>
        {props.actions && <div class="full-page-actions">{props.actions}</div>}
      </header>
      {props.children}
    </main>
  );
}
