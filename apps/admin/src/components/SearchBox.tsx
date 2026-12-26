import type { JSX, RefObject } from 'preact';
import { useRef } from 'preact/hooks';

/** Every search and find box (owner, 26 Dec): one tap on × empties it and leaves the cursor in it. */
export function SearchBox({
  value,
  onText,
  boxRef,
  keep,
  ...input
}: Omit<JSX.IntrinsicElements['input'], 'value' | 'onInput' | 'ref'> & {
  value: string;
  onText: (text: string) => void;
  boxRef?: RefObject<HTMLInputElement>;
  /** No ×: emptying the box now would take away more than the words in it. */
  keep?: boolean;
}) {
  const own = useRef<HTMLInputElement>(null);
  const ref = boxRef ?? own;
  return (
    <span class="find-box">
      <input
        type="search"
        autocomplete="off"
        {...input}
        ref={ref}
        value={value}
        onInput={(e) => onText(e.currentTarget.value)}
      />
      {value && !keep && !input.disabled && (
        <button
          type="button"
          class="search-clear"
          aria-label="Clear search"
          onClick={() => {
            onText('');
            ref.current?.focus();
          }}
        >
          ×
        </button>
      )}
    </span>
  );
}
