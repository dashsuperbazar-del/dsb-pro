import { errorSays } from '../lib/friendlyError';
import type { Item, ItemChanges, ItemEdit } from '@dsb-pro/adapters';
import { useRef, useState } from 'preact/hooks';
import {
  ITEM_FIELD_LABELS,
  itemChanges,
  itemFields,
  newItemProblem,
  packName,
  renamedUnits,
  type NewItemFields,
} from '../lib/newItem';
import { hasSizes } from '../lib/billCards';
import type { UnitPreset } from '../lib/unitExample';
import { UnitFields } from './UnitFields';

/**
 * Corrects an item that was added wrongly: its name, a unit's name or its pack size (0106). The pack of an item never
 * changes: the corrected item takes the place of the wrong one, which is archived. Once the item has stock or bills
 * the right one is saved as a second item and the old one keeps its stock. A new unit name on an item already in use
 * converts nothing, so it is asked first.
 */
export function ItemFixForm(props: {
  item: Item;
  /** The shop's items: a name already in use is refused before anything is sent. */
  items: readonly Item[];
  /** Before every field's label ("Item 2 "). */
  aria: string;
  id: string;
  learned?: UnitPreset[];
  disabled?: boolean;
  onSave: (item: Item, changes: ItemChanges, newId: string, relabel: boolean) => Promise<ItemEdit>;
  /** Saves the corrected item as a new one; absent = not offered. */
  onCreate?: (fields: NewItemFields, clientId: string) => Promise<Item>;
  /** new: a second item beside the old one. replaced: the old one is archived, `pricesLeft` sale prices with it. */
  onDone: (saved: Item, how: 'changed' | 'replaced' | 'new', pricesLeft: number) => void;
  onCancel?: () => void;
}) {
  const { item, aria } = props;
  const [f, setF] = useState(() => itemFields(item));
  const [ask, setAsk] = useState<'' | 'relabel' | 'new'>('');
  const [why, setWhy] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // A save with no clear answer may still have been made: its fields stay as sent, so a retry is the same item.
  const [sent, setSent] = useState(false);
  const clientId = useRef(crypto.randomUUID());
  const newId = useRef(crypto.randomUUID());
  const set = (key: keyof typeof f, value: string) => {
    setF((v) => ({ ...v, [key]: value }));
    if (ask !== 'new') setAsk('');
    setError('');
  };
  const taken = (name: string, but?: string) =>
    props.items.find(
      (i) => i.id !== but && i.name.trim().toLowerCase() === name.trim().toLowerCase(),
    );

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      const code = (e as { code?: unknown } | null)?.code;
      const text = errorSays(e);
      // Only the server's own refusal opens the fields again. Any other error (offline, signed out) says nothing about
      // an earlier try, and the same id with other figures would be another edit.
      if (code === 'unknown') setSent(true);
      else if (typeof code === 'string' && ask !== 'new') setSent(false);
      if (code === 'relabel') setAsk('relabel');
      else if (code === 'in_use' && props.onCreate) offerNew(text);
      else setError(text);
    }
    setBusy(false);
  }
  function offerNew(reason: string) {
    setWhy(reason);
    setAsk('new');
    // The old item keeps its name, so the new one needs its own ("Vim Bar 5/- · ctn 144").
    if (taken(f.name)) setF((v) => ({ ...v, name: packName(v) }));
  }
  const save = (relabel: boolean) =>
    run(async () => {
      const problem = newItemProblem(f);
      if (problem) return setError(problem);
      const changes = itemChanges(item, f);
      if (!Object.keys(changes).length) {
        if (props.onCancel) props.onCancel();
        else setError('Nothing was changed.');
        return;
      }
      const other = 'name' in changes && !sent ? taken(f.name, item.id) : undefined;
      if (other) return setError(`“${other.name}” already exists. Give this item another name.`);
      const saved = await props.onSave(item, changes, newId.current, relabel);
      props.onDone(saved.item, saved.replaced ? 'replaced' : 'changed', saved.pricesLeft);
    });
  const create = () =>
    run(async () => {
      const problem = newItemProblem(f);
      if (problem) return setError(problem);
      const other = sent ? undefined : taken(f.name);
      if (other) return setError(`“${other.name}” already exists. Give the new item another name.`);
      setSent(true);
      props.onDone(await props.onCreate!(f, clientId.current), 'new', 0);
    });

  const off = props.disabled || busy;
  return (
    <div class="bill-card-new item-fix" role="group" aria-label={`${aria}edit item`}>
      <small class="muted">
        {ask === 'new'
          ? 'The corrected item is saved as a new one.'
          : `Corrects this item everywhere in the app. Posted bills stay as they are.${
              hasSizes(item)
                ? ` ${item.unit1} in a new size? Leave this and tap “+ other” on the bill line: old and new stay one item.`
                : ''
            }`}
      </small>
      <label class="bill-card-new-name">
        {ITEM_FIELD_LABELS.name}
        <input
          aria-label={`${aria}correct name`}
          autocomplete="off"
          maxLength={120}
          value={f.name}
          readOnly={sent}
          disabled={off}
          onInput={(e) => set('name', e.currentTarget.value)}
        />
      </label>
      <UnitFields
        learned={props.learned}
        controlled={{
          values: f,
          onField: set,
          ariaPrefix: `${aria}correct `,
          pieceId: `fix-piece-${props.id}`,
          listId: 'bill-card-units',
          readOnly: sent,
          disabled: off,
        }}
      />
      {ask === 'relabel' && (
        <p role="alert" class="bill-card-new-error">
          This item already has stock, bills or a price, and nothing is converted:{' '}
          {renamedUnits(item, f)}. Say yes only if the unit&apos;s name was wrong from the start.
        </p>
      )}
      {ask === 'new' && (
        <p role="alert" class="bill-card-new-error">
          {why} Save the right one as a new item; the stock on “{item.name}” stays there.
        </p>
      )}
      {error && (
        <p role="alert" class="bill-card-new-error">
          {error}
        </p>
      )}
      <div class="bill-card-new-actions">
        {ask === 'new' ? (
          <button type="button" class="primary" disabled={off} onClick={() => void create()}>
            {busy ? 'Saving…' : 'Save as a new item'}
          </button>
        ) : ask === 'relabel' ? (
          <>
            <button type="button" class="primary" disabled={off} onClick={() => void save(true)}>
              {busy ? 'Saving…' : 'Yes, rename the unit'}
            </button>
            {props.onCreate && !sent && (
              <button
                type="button"
                disabled={off}
                onClick={() => offerNew('The old item keeps its units.')}
              >
                No, make a new item
              </button>
            )}
          </>
        ) : (
          <button type="button" class="primary" disabled={off} onClick={() => void save(false)}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        )}
        {props.onCancel && (
          <button type="button" disabled={off} onClick={props.onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
