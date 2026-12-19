// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { VoiceEntryButton } from './VoiceEntryButton';

const host = document.createElement('div');
let last: { onresult: (e: unknown) => void; onend: () => void; onerror: (e: unknown) => void };
beforeEach(() => document.body.append(host));
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
  vi.unstubAllGlobals();
});

test('hidden without speech recognition', async () => {
  await act(async () => render(<VoiceEntryButton onText={() => {}} />, host));
  expect(host.querySelector('button')).toBeNull();
});

test('reports the heard text once and resets after the recogniser ends', async () => {
  vi.stubGlobal(
    'webkitSpeechRecognition',
    class {
      start = vi.fn();
      stop = vi.fn();
      constructor() {
        last = this as never;
      }
    },
  );
  const onText = vi.fn();
  await act(async () => render(<VoiceEntryButton onText={onText} />, host));
  await act(async () => host.querySelector('button')!.click());
  expect(host.textContent).toContain('Stop listening');
  await act(async () => {
    last.onresult({ results: [[{ transcript: 'oil 2' }]] });
    last.onend();
  });
  expect(onText).toHaveBeenCalledWith('oil 2');
  expect(host.textContent).toContain('Speak');
  await act(async () => host.querySelector('button')!.click());
  await act(async () => {
    last.onerror({ error: 'not-allowed' });
    last.onend();
  });
  expect(host.textContent).toContain('Microphone permission was denied');
});

test('continuous: pauses become commas, words show while listening, text arrives once at the end', async () => {
  let made: { continuous?: boolean; interimResults?: boolean } = {};
  vi.stubGlobal(
    'webkitSpeechRecognition',
    class {
      start = vi.fn();
      stop = vi.fn();
      constructor() {
        last = this as never;
        made = this as never;
      }
    },
  );
  const onText = vi.fn();
  await act(async () => render(<VoiceEntryButton continuous onText={onText} />, host));
  await act(async () => host.querySelector('button')!.click());
  expect(made.continuous).toBe(true);
  expect(made.interimResults).toBe(true);
  const fin = (t: string) => Object.assign([{ transcript: t }], { isFinal: true });
  const mid = (t: string) => Object.assign([{ transcript: t }], { isFinal: false });
  await act(async () => last.onresult({ results: [fin('cheeni 4 kilo'), mid('atta')] }));
  expect(host.textContent).toContain('Heard: cheeni 4 kilo, atta');
  expect(onText).not.toHaveBeenCalled();
  await act(async () => {
    last.onresult({ results: [fin('cheeni 4 kilo'), fin(' atta 5 kilo ')] });
    last.onend();
  });
  expect(onText).toHaveBeenCalledTimes(1);
  expect(onText).toHaveBeenCalledWith('cheeni 4 kilo, atta 5 kilo');
  expect(host.textContent).not.toContain('Heard:');
});

test('continuous: the phone stopping on its own still delivers the words and says not to repeat them', async () => {
  vi.stubGlobal(
    'webkitSpeechRecognition',
    class {
      start = vi.fn();
      stop = vi.fn();
      constructor() {
        last = this as never;
      }
    },
  );
  const onText = vi.fn();
  await act(async () => render(<VoiceEntryButton continuous onText={onText} />, host));
  await act(async () => host.querySelector('button')!.click());
  await act(async () => {
    last.onresult({ results: [Object.assign([{ transcript: 'sugar 2 kg' }], { isFinal: true })] });
    last.onerror({ error: 'network' });
    last.onend();
  });
  expect(onText).toHaveBeenCalledWith('sugar 2 kg');
  expect(host.textContent).toContain('Stopped listening. Check the box before Add.');
});
