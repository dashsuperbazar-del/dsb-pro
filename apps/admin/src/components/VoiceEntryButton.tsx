import { useEffect, useRef, useState } from 'preact/hooks';
import { joinPhrases, speechRecognitionCtor } from '../lib/voiceEntry';
import { Icon } from './Icon';

// One-shot speech-to-text button. Hidden where the browser has no speech recognition.
export function VoiceEntryButton({
  onText,
  disabled,
  name,
  compact,
  lang = 'en-IN',
  continuous = false,
  onListening,
}: {
  /** What is being said reaches onText only when listening ends: nothing may be sent before that. */
  onListening?: (listening: boolean) => void;
  /** Keep listening until Stop: each pause becomes ", " (one item per phrase); text arrives at the end. */
  continuous?: boolean;
  /** Recognition language, e.g. 'hi-IN' for Hindi. */
  lang?: string;
  /** An icon button (bill item rows); the accessible name is `name` (or "Speak"). */
  compact?: boolean;
  onText: (text: string) => void;
  disabled?: boolean;
  /** Accessible name when several Speak buttons share a screen, e.g. "Speak item 2". */
  name?: string;
}) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [heard, setHeard] = useState('');
  const rec = useRef<{ stop: () => void } | null>(null);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false; // a late onend after leaving the screen must not fill anything
      rec.current?.stop();
    },
    [],
  );
  const Ctor = speechRecognitionCtor();
  if (!Ctor) return null;
  function toggle() {
    if (rec.current) {
      rec.current.stop();
      return;
    }
    setError('');
    setHeard('');
    const r = new Ctor!();
    r.lang = lang;
    r.continuous = continuous;
    r.interimResults = continuous;
    let final = '';
    r.onresult = (e) => {
      if (!continuous) {
        const text = e.results[0]?.[0]?.transcript ?? '';
        if (text) onText(text);
        return;
      }
      const j = joinPhrases(e.results);
      final = j.final;
      setHeard([j.final, j.interim].filter(Boolean).join(', '));
    };
    r.onerror = (e) =>
      setError(
        e.error === 'not-allowed'
          ? 'Microphone permission was denied. Type it instead.'
          : final
            ? 'Stopped listening. Check the box before Add.' // heard words still go in: do not repeat them
            : 'Could not hear that. Try again or type it.',
      );
    r.onend = () => {
      if (!alive.current) return;
      rec.current = null;
      setListening(false);
      onListening?.(false);
      setHeard('');
      if (continuous && final) onText(final); // once, after Stop or when the phone stops listening
    };
    rec.current = r;
    setListening(true);
    onListening?.(true);
    r.start();
  }
  return (
    <span class="voice-entry">
      <button
        type="button"
        disabled={disabled}
        aria-pressed={listening}
        aria-label={listening ? undefined : (name ?? (compact ? 'Speak' : undefined))}
        title={compact && !listening ? (name ?? 'Speak') : undefined}
        class={compact ? 'icon-button' : undefined}
        onClick={toggle}
      >
        {listening ? 'Stop listening' : compact ? <Icon name="mic" /> : 'Speak'}
      </button>
      {listening && (
        <span class="muted voice-status" role="status">
          {' '}
          {heard
            ? `Heard: ${heard}`
            : continuous
              ? 'Say items, pause between them; tap Stop when done'
              : 'Say: item name, quantity, unit, rate'}
        </span>
      )}
      {error && (
        <span class="alert voice-status" role="alert">
          {' '}
          {error}
        </span>
      )}
    </span>
  );
}
