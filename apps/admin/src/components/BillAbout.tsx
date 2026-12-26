import { useEffect, useRef } from 'preact/hooks';
import type { Party } from '@dsb-pro/adapters';
import { normalizePartyName, partyNamed } from '../lib/partyNames';
import { VoiceEntryButton } from './VoiceEntryButton';
import { SearchBox } from './SearchBox';

export type About = { supplier: string; supplierId: string; note: string };
export const NO_ABOUT: About = { supplier: '', supplierId: '', note: '' };
const CHIPS = 8;
const NOTE_MAX = 1000;

/** The suppliers to tap: the most used first, or the ones holding what is typed. */
export function supplierChips(suppliers: Party[], about: About): Party[] {
  const typed = about.supplierId ? '' : normalizePartyName(about.supplier);
  return suppliers
    .filter((p) => !typed || normalizePartyName(p.name).includes(typed))
    .slice(0, CHIPS);
}

/**
 * 0105 (owner, 24 Dec): the two things a photo of a handwritten bill often does not say. Both can be left empty, so
 * a bill never waits for them. The figures are read from the photo: only names are asked for here.
 */
export function BillAbout(props: {
  suppliers: Party[];
  value: About;
  onChange: (next: About) => void;
  disabled?: boolean;
  onListening?: (listening: boolean) => void;
  /** A supplier this phone's list does not have was chosen before (on another phone). It stays until one is tapped. */
  chosenEarlier?: boolean;
}) {
  const { value, disabled, onChange } = props;
  // Speech ends long after it began: it is added to what is in the box by then.
  const now = useRef(props);
  now.current = props;
  // Closed while listening: the microphone is gone, so Send must not stay off. Another form's microphone goes on.
  const mine = useRef(false);
  useEffect(() => () => void (mine.current && now.current.onListening?.(false)), []);
  const name = value.supplier.trim();
  return (
    <div class="bill-about">
      <label>
        Who is this bill from?
        <SearchBox
          type="text"
          name="scanSupplier"
          aria-label="Who is this bill from?"
          placeholder="Tap below or type a name"
          maxLength={120}
          value={value.supplier}
          disabled={disabled}
          onText={(supplier) =>
            // A name typed in full is that supplier; anything else goes along as a new name.
            onChange({
              ...value,
              supplier,
              supplierId: partyNamed(supplier, props.suppliers)?.id ?? '',
            })
          }
        />
      </label>
      <div class="shortcut-chips" role="group" aria-label="Suppliers">
        {supplierChips(props.suppliers, value).map((p) => (
          <button
            type="button"
            key={p.id}
            aria-pressed={value.supplierId === p.id}
            disabled={disabled}
            onClick={() =>
              onChange(
                value.supplierId === p.id
                  ? { ...value, supplier: '', supplierId: '' }
                  : { ...value, supplier: p.name, supplierId: p.id },
              )
            }
          >
            {p.name}
          </button>
        ))}
      </div>
      {props.chosenEarlier && !name && (
        <small class="muted">Supplier chosen earlier. Tap another one to change it.</small>
      )}
      {name && !value.supplierId && (
        <small class="muted">“{name}” is not in your list: it goes along as a new name.</small>
      )}
      <label>
        Hard to read? Say the item names (optional)
        <textarea
          name="scanNote"
          rows={2}
          maxLength={NOTE_MAX}
          placeholder="Only the names, top to bottom: toy 20, teddy 80"
          value={value.note}
          disabled={disabled}
          onInput={(e) => onChange({ ...value, note: e.currentTarget.value })}
        />
      </label>
      <VoiceEntryButton
        name="Say the item names"
        continuous
        disabled={disabled}
        onListening={(on) => {
          mine.current = on;
          props.onListening?.(on);
        }}
        onText={(text) => {
          const { value: v, onChange: change } = now.current;
          change({
            ...v,
            note: [v.note.trim(), text].filter(Boolean).join(', ').slice(0, NOTE_MAX),
          });
        }}
      />
    </div>
  );
}
