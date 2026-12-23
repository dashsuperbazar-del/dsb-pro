type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((e: {
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>;
      }) => void)
    | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
export function speechRecognitionCtor(): (new () => Recognition) | null {
  const g = globalThis as unknown as {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return g.SpeechRecognition ?? g.webkitSpeechRecognition ?? null;
}

// K9: spoken text → Quick add text. Devanagari digits become 0-9; "aur"/"और"/"and" separate items.
export function voiceToEntry(text: string): string {
  return text
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/\s+(?:and|aur|और)\s+/gi, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Continuous listening: every final result is one phrase the recogniser closed after a pause,
 * so phrases join with ", " (one item each). Some Android builds repeat the earlier words inside
 * the next final result; a phrase that repeats the previous one (whole words) replaces it.
 * Accepted trade-off: the same item said twice in a row counts once (visible in "Heard:").
 */
export function joinPhrases(
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>,
): { final: string; interim: string } {
  const finals: string[] = [];
  let interim = '';
  for (let i = 0; i < results.length; i++) {
    const r = results[i]!;
    const t = (r[0]?.transcript ?? '').trim();
    if (!t) continue;
    if (!r.isFinal) {
      interim = `${interim} ${t}`.trim();
      continue;
    }
    const prev = finals[finals.length - 1];
    // whole words only: "dal 1" then "dal 10" are two items; an exact repeat counts once
    const tl = t.toLowerCase();
    const pl = prev?.toLowerCase();
    if (pl && (tl === pl || tl.startsWith(`${pl} `))) finals[finals.length - 1] = t;
    else finals.push(t);
  }
  return { final: finals.join(', '), interim };
}
