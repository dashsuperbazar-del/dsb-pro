import { parseRupeesToPaise, titleCaseName } from '@dsb-pro/core';
import { rememberCostMode } from '../lib/costModePref';
import { errorText } from '../lib/friendlyError';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  listItemPurchasePrices,
  type Item,
  type ItemChanges,
  type ItemEdit,
  type ItemPurchasePrice,
  type Party,
} from '@dsb-pro/adapters';
import {
  asksUnit,
  dropItem,
  emptyCard,
  evaluateCard,
  linePieces,
  hasSizes,
  isBlankCard,
  isUntouchedCard,
  moreBadges,
  packOf,
  pickUnit,
  readInUnit,
  ownFigures,
  saidOnRead,
  sizedItem,
  pickPack,
  lineUnitName,
  settledPack,
  waitsForAnswer,
  withCorrectedItem,
  withCreatedItem,
  withItem,
  withPack,
  switchCostMode,
  unitChoices,
  unitName,
  unitNameAt,
  type BillCard,
  type ProposedUnits,
} from '../lib/billCards';
import { boundedItemOptions } from '../lib/itemOptions';
import { deriveUnitCostFromTotal } from '../lib/purchaseCost';
import { readPurchaseVoice, type PurchaseVoice } from '../lib/purchaseVoice';
import { dayText } from '../lib/itemView';
import type { UsualItem } from '../lib/usualItems';
import { paiseToDecimal, rupees } from '../lib/money';
import {
  ITEM_FIELD_LABELS,
  ITEM_UNITS_HINT,
  describeItemUnits,
  exactItemMatch,
  mappedItemMessage,
  newItemInput,
  newItemProblem,
  sameUnits,
  type NewItemFields,
} from '../lib/newItem';
import { similarItems } from '../lib/similarItems';
import { learnedUnits } from '../lib/unitLearning';
import { gstHint, percentText } from '../lib/billExtras';
import {
  cardSaleResult,
  conversionLines,
  saleFields,
  salePack,
  type CardSale,
  type PriceLoad,
  costChangeSuggestion,
  currentPricePaise,
  autoBigPrice,
  smallPer,
} from '../lib/billSalePrices';
import { CameraScanner } from './CameraScanner';
import { learnedPresets } from '../lib/unitExample';
import { UnitFields } from './UnitFields';
import { ItemFixForm } from './ItemFixForm';
import { ItemGroupBox } from './ItemGroupBox';
import { ShelfCountBox } from './ShelfCountBox';
import { VoiceEntryButton } from './VoiceEntryButton';
import { CostDerivation } from './CostDerivation';
import { BillReadLine } from './BillReadLine';
import { packName } from '../lib/paperPacks';
import { CartonSizeChips } from './CartonSizeChips';
import { suggestedPrice, type CartonSizes } from '../lib/cartonSizes';
import { boughtPer } from '../lib/priceHistory';
import { PriceHistory } from './PriceHistory';
import { stepIndex } from '../lib/shortcuts';
import { SearchBox } from './SearchBox';

const MATCH_LIMIT = 8;
const UNIT_LIST_ID = 'bill-card-units';
const OFFLINE_NOT_CREATED =
  "You're offline. The item was not created. Try again when you're online.";

// "+ Create" form of one card. clientId is kept for the life of the form, so a retry after a lost answer
// is refused by the database (unique client_id) instead of creating the item twice.
// After a create was sent and failed, it may still have been saved: the fields are locked (read-only) so a
// retry can only resend the same item; Cancel discards the form, and a new form gets a new clientId.
type NewItemForm = Required<Omit<NewItemFields, 'sku'>> & {
  clientId: string;
  error: string;
  busy: boolean;
  attempted: boolean;
  /** Read by the AI and complete: shown as one line to check, opened only to change something. */
  folded?: boolean;
};
const blankForm = (card: BillCard): NewItemForm => ({
  clientId: crypto.randomUUID(),
  name: card.search.trim(),
  unit1: '',
  unit2: '',
  conv1: '',
  unit3: '',
  conv2: '',
  error: '',
  busy: false,
  attempted: false,
});
const unitFields = (p: ProposedUnits): NonNullable<ProposedUnits['typed']> =>
  p.typed ?? {
    unit1: p.unit1,
    unit2: p.unit2 ?? '',
    conv1: p.conv1 ?? '',
    unit3: p.unit3 ?? '',
    conv2: p.conv2 ?? '',
  };
const LOCKED_NOTE =
  ' The details are locked so a retry cannot save a different item; Cancel to change them.';
// The Add item form's labels and constraint attributes (required name and big unit, conversions are
// numbers of zero or more), then the shared plain unit rules (lib/newItem) before anything is sent.
const NEW_ITEM_FIELDS: {
  key: keyof Omit<NewItemFields, 'sku'>;
  /** aria-label after "Item n " */
  aria: string;
  required?: true;
  number?: true;
  units?: true;
}[] = [
  { key: 'name', aria: 'new item name', required: true },
  { key: 'unit1', aria: 'big unit', required: true, units: true },
  { key: 'unit2', aria: 'small unit', units: true },
  { key: 'conv1', aria: 'small units per big', number: true },
  { key: 'unit3', aria: 'piece unit', units: true },
  { key: 'conv2', aria: 'pieces per small', number: true },
];

// Fast bill entry: one compact row per item (name with scan/speak icons | qty | rate | item total), all
// editable at once. Unit chips show only for items with more than one unit; discount, GST, sale prices,
// past prices and the conversion sit behind one "More" toggle per row, with a badge naming any value
// there, and open by themselves when one of them has a problem. Cards only hold what was typed; the
// screen derives the posted lines from them (lib/billCards), so this component never decides money.
export function PurchaseBillCards(props: {
  cards: BillCard[];
  items: Item[];
  /** The shop's billing groups (0110); none of them can be bought. */
  groups?: readonly Item[];
  /** An item was put in a group or taken out: the list is read again. Absent = not offered. */
  onGroupChanged?: (note: string) => Promise<void>;
  /** Offer "left on the shelf" on items of a group (a new bill, not a correction). */
  countShelf?: boolean;
  onChange: (next: BillCard[]) => void;
  disabled?: boolean;
  shopId: string;
  parties: Party[];
  canSeePrices: boolean;
  onMessage: (message: string) => void;
  /** Barcode lookup for the card's camera scan; null when no item has that barcode. */
  findBarcode?: (code: string) => Promise<{ item: Item; unitLevel: 1 | 2 | 3 } | null>;
  /** false: the screen shows its own "+ Add item" (sticky bill bar), so the list does not. */
  showAdd?: boolean;
  /** "cardKey|field": focus that field of a card the screen just added (field: name, qty …). */
  focusCard?: string;
  /** The item's last line from the bill's supplier (only while its unit is unchanged): the unit is used
   * when the item is chosen, the rate is offered as one tap. */
  lastLine?: (item: Item) => UsualItem | undefined;
  /** What this supplier usually sells: offered for a line whose name could not be read. */
  usualRows?: readonly UsualItem[];
  /** Where this bill's photos are kept on this device (to show the handwriting of such a line). */
  photoScope?: string;
  /** Creates an item with the Add item adapter and refreshes the item list; absent = no "+ Create". */
  onCreateItem?: (fields: NewItemFields, clientId: string) => Promise<Item & { mapped?: boolean }>;
  /** Corrects an item's name, units or pack size; absent = no "Edit item" on the lines. */
  onEditItem?: (
    item: Item,
    changes: ItemChanges,
    newId: string,
    relabel: boolean,
  ) => Promise<ItemEdit>;
  /** onCreateItem also works offline (saves the item on this device; it syncs before the bill). */
  createsOffline?: boolean;
  /** Current sale prices per item id. Absent = the user's role cannot set prices: no sale price box. */
  saleLoads?: Record<string, PriceLoad>;
  /** Items bought in more than one carton size (0108); null while not known. */
  cartons?: CartonSizes | null;
}) {
  const learnedUnitPresets = useMemo(() => learnedPresets(props.items), [props.items]);
  const { cards, items, disabled } = props;
  const latest = useRef(props);
  latest.current = props;
  const host = useRef<HTMLDivElement>(null);
  const [focusKey, setFocusKey] = useState('');
  const [pricesOpen, setPricesOpen] = useState<string[]>([]);
  // Old DSB shows GST, discount and sale prices in every row: rows start open; a tap folds one. A finished
  // line folds by itself when the next line is started (owner, 23 Dec), unless it was opened by hand.
  const [moreClosed, setMoreClosed] = useState<string[]>([]);
  const keptOpen = useRef(new Set<string>());
  // Lines whose cost change asks for a new sale price: never folded by themselves, and named when folded.
  const [costPrompts, setCostPrompts] = useState<Record<string, CostPrompt>>({});
  const [lastCosts, setLastCosts] = useState<Record<string, ItemPurchasePrice>>({});
  // Old DSB rows are item · qty · rate: discount and GST stay behind one tap until used.
  const [figuresOpen, setFiguresOpen] = useState<string[]>([]);
  useEffect(() => {
    if (!props.focusCard) return;
    setFocusKey(props.focusCard);
    foldFinished();
  }, [props.focusCard]);
  const [newForms, setNewForms] = useState<Record<string, NewItemForm>>({});
  const formsRef = useRef(newForms);
  formsRef.current = newForms;
  // The line whose item is being corrected.
  const [fixing, setFixing] = useState('');
  const [savingAll, setSavingAll] = useState(false);
  const savingAllRef = useRef(false);
  // Cards whose create just succeeded (read by Save all, whose view of the forms can lag a render).
  const createdKeys = useRef(new Set<string>());
  const creating = useRef(new Set<string>());
  // Names (trimmed, lower case) whose create is running in any card: a second card cannot race it.
  const creatingNames = useRef(new Set<string>());
  const unitSuggestions = useMemo(() => learnedUnits(items), [items]);
  useEffect(() => {
    if (!focusKey) return;
    const [key, field] = focusKey.split('|');
    const box = host.current?.querySelector<HTMLInputElement>(
      `[data-card="${key}"] ${field ? `[data-field="${field}"]` : 'input'}`,
    );
    // The quantity box of a line from a photo is hidden while it waits for its unit: the unit chips are next.
    if (box?.closest('[hidden]')) focusUnits(key!);
    else box?.focus();
    setFocusKey('');
  }, [focusKey, cards]);
  // A create form belongs to a card that still has no item; it goes away once the card gets one (a tap,
  // scan or voice result) or the card is removed, unless its create is still running.
  useEffect(() => {
    setNewForms((forms) => {
      const keep = Object.entries(forms).filter(
        ([key, f]) => f.busy || cards.some((c) => c.key === key && !c.item),
      );
      return keep.length === Object.keys(forms).length ? forms : Object.fromEntries(keep);
    });
  }, [cards]);

  // A line nobody chose a carton size on gets one: see settledPack. The pressed chip shows it, and a size already on
  // the line is never changed: not by the list arriving late, nor by another supplier.
  useEffect(() => {
    if (disabled) return;
    const start = (c: BillCard) =>
      c.item
        ? settledPack(c, props.cartons?.get(c.item.id), latest.current.lastLine?.(c.item))
        : undefined;
    if (!cards.some((c) => start(c) !== undefined)) return;
    change(
      latest.current.cards.map((c) => {
        const pack = start(c);
        return pack === undefined ? c : withPack(c, pack);
      }),
    );
  }, [cards, props.cartons, props.usualRows, disabled]);

  // A new item the AI read opens its form by itself, filled in and folded to one line; one the owner had
  // already corrected opens as it was left.
  useEffect(() => {
    if (!props.onCreateItem) return;
    const fresh = cards.filter((c) => c.proposed && !c.item && !formsRef.current[c.key]);
    if (fresh.length)
      setNewForms((forms) => ({
        ...Object.fromEntries(
          fresh.map((c) => [
            c.key,
            { ...blankForm(c), ...unitFields(c.proposed!), folded: !c.proposed!.typed },
          ]),
        ),
        ...forms,
      }));
  }, [cards]);

  function updateForm(key: string, change: Partial<NewItemForm>) {
    setNewForms((forms) =>
      forms[key] ? { ...forms, [key]: { ...forms[key]!, ...change } } : forms,
    );
  }
  // An AI item has one name (the row's name box and the form show the same) and keeps the owner's corrections
  // in the saved bill: a reopened bill must never go back to the AI's pack count.
  function editName(card: BillCard, name: string) {
    updateForm(card.key, { name, error: '' });
    if (card.proposed) patch(card.key, (c) => ({ ...c, search: name }));
  }
  function editUnits(card: BillCard, field: keyof ReturnType<typeof unitFields>, value: string) {
    updateForm(card.key, { [field]: value });
    if (card.proposed)
      patch(card.key, (c) =>
        c.proposed
          ? {
              ...c,
              proposed: { ...c.proposed, typed: { ...unitFields(c.proposed), [field]: value } },
            }
          : c,
      );
  }
  function closeForm(key: string) {
    setNewForms((forms) => {
      const rest = { ...forms };
      delete rest[key];
      return rest;
    });
  }
  // Cancel also drops the AI's units, or the form would open again; the quantity and rate were in them.
  function cancelForm(key: string) {
    closeForm(key);
    if (latest.current.cards.find((c) => c.key === key)?.proposed)
      patch(key, (c) => ({
        ...c,
        proposed: undefined,
        unitLevel: 1,
        qty: '',
        price: '',
        sale: undefined,
      }));
  }
  function openForm(card: BillCard) {
    // The paper names the pack, and may say what it holds: "10 pkt" of 50 kg.
    const { pack, text, typed } = card.read ?? {};
    const units =
      text && !typed
        ? { unit1: packName(text), ...(pack ? { unit2: pack.unit, conv1: String(pack.size) } : {}) }
        : {};
    setNewForms((forms) => ({
      ...forms,
      [card.key]: { ...blankForm(card), ...units },
    }));
    setFocusKey(`${card.key}|unit1`);
  }
  // The browser's own checks on the same attributes as the Add item form (numbers of zero or more), then
  // the shared plain unit rules. Returns the first problem, and focuses a number field it concerns.
  function formProblem(key: string, fields: NewItemFields): string {
    for (const f of NEW_ITEM_FIELDS) {
      if (!f.number) continue;
      const el = host.current?.querySelector<HTMLInputElement>(
        `[data-new-item="${key}"] [data-field="${f.key}"]`,
      );
      if (!el || el.checkValidity()) continue;
      el.focus();
      return `${ITEM_FIELD_LABELS[f.key]} must be a number, zero or more.`;
    }
    return newItemProblem(fields);
  }
  async function saveNew(key: string, keepFigures = false) {
    const form = formsRef.current[key];
    const create = latest.current.onCreateItem;
    if (!form || !create || creating.current.has(key)) return;
    const fields: NewItemFields = {
      name: form.name.trim(),
      unit1: form.unit1.trim(),
      unit2: form.unit2.trim(),
      conv1: form.conv1.trim(),
      unit3: form.unit3.trim(),
      conv2: form.conv2.trim(),
    };
    const keep = form.attempted ? LOCKED_NOTE : '';
    const problem = formProblem(key, fields);
    if (problem) return updateForm(key, { error: problem + keep });
    const nameKey = fields.name.toLowerCase();
    if (creatingNames.current.has(nameKey))
      return updateForm(key, {
        error: `“${fields.name}” is already being created in another item card. Wait for it, then choose it from the matches.`,
      });
    // A retry of a create that may have been saved is not refused by name: its clientId settles it.
    const existing = form.attempted ? undefined : exactItemMatch(latest.current.items, fields.name);
    if (existing)
      return updateForm(key, {
        error: `“${existing.name}” already exists. Choose it from the matches.`,
      });
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline && !latest.current.createsOffline)
      return updateForm(key, { error: OFFLINE_NOT_CREATED + keep });
    creating.current.add(key);
    creatingNames.current.add(nameKey);
    updateForm(key, { busy: true, error: '' });
    try {
      const item = await create(fields, form.clientId);
      createdKeys.current.add(key);
      closeForm(key);
      // mapped: the server already had this name with these units — that item is used, nothing new made.
      const made = item.mapped ? mappedItemMessage(item.name) : `Created ${item.name}.`;
      const now = latest.current.cards;
      const index = now.findIndex((c) => c.key === key);
      if (latest.current.disabled)
        latest.current.onMessage(`${made} It was not put on the bill because the bill is locked.`);
      else if (index >= 0 && !now[index]!.item) {
        // Selected with nothing carried over: the quantity and cost are entered for this item.
        // "Save all new items" keeps the quantity and cost already typed on the row, and figures the AI
        // read stay while their unit does.
        const placed = withCreatedItem(now[index]!, item, keepFigures);
        patch(key, (c) => withCreatedItem(c, item, keepFigures));
        if (!keepFigures && !placed.qty && !asksUnit(placed)) setFocusKey(`${key}|qty`);
        latest.current.onMessage(
          placed.qty
            ? item.mapped
              ? `${made} It is on item ${index + 1}. Check its quantity and cost.`
              : `Created ${item.name} for item ${index + 1}. Check its quantity and cost.`
            : `${made} ${
                asksUnit(placed)
                  ? `Tap the unit item ${index + 1} was bought in.`
                  : `Enter the quantity and cost for item ${index + 1}.`
              }`,
        );
      } else
        latest.current.onMessage(
          `${made} It was not put on the bill because ${
            index < 0 ? 'that item card was removed' : `item ${index + 1} already has an item`
          }.`,
        );
    } catch (e) {
      updateForm(key, {
        busy: false,
        attempted: true,
        error:
          (offline && !latest.current.createsOffline
            ? OFFLINE_NOT_CREATED
            : e instanceof Error
              ? e.message
              : errorText(e)) + LOCKED_NOTE,
      });
    } finally {
      creating.current.delete(key);
      creatingNames.current.delete(nameKey);
    }
  }

  // "Save all new items": every row still in the new-item state goes through the same saveNew (same
  // validation and adapter), one after another. A row whose name now matches an existing item uses that
  // item instead of creating it; a row that fails stays open with its error. Never posts anything, and a
  // second press only sees the rows still open, so nothing is created twice.
  async function saveAll() {
    if (savingAllRef.current) return;
    savingAllRef.current = true;
    setSavingAll(true);
    let saved = 0;
    let stayed = 0;
    try {
      const keys = latest.current.cards
        .filter((c) => !c.item && formsRef.current[c.key])
        .map((c) => c.key);
      for (const key of keys) {
        const form = formsRef.current[key];
        const card = latest.current.cards.find((c) => c.key === key);
        if (!form || !card || card.item || form.busy) continue;
        const existing = form.attempted
          ? undefined
          : exactItemMatch(latest.current.items, form.name);
        if (existing && sameUnits(existing, form)) {
          // The same item (name and units): use it; the typed quantity and cost stay on the row.
          closeForm(key);
          patch(key, (c) => withCreatedItem(c, existing, true));
          saved++;
        } else if (existing) {
          // Same name, other units: never guess which one was meant.
          updateForm(key, {
            error: `“${existing.name}” already exists with other units. Choose it from the matches, or change the name.`,
          });
          stayed++;
        } else if (card.proposed && !form.attempted && likeListed(form.name)[0]) {
          // A second copy of an item splits its stock: the owner decides this one.
          updateForm(key, {
            error: `This looks like “${likeListed(form.name)[0]!.name}”. Choose it, or tap Save item if it is really new.`,
          });
          stayed++;
        } else {
          createdKeys.current.delete(key);
          await saveNew(key, true);
          if (createdKeys.current.delete(key)) saved++;
          else stayed++;
        }
        // Let the new item reach the list and the card before the next row is looked at.
        for (let i = 0; i < 50; i++) {
          await new Promise((r) => setTimeout(r, 10));
          const now = latest.current.cards.find((c) => c.key === key);
          if (!now || now.item || formsRef.current[key]) break;
        }
      }
      latest.current.onMessage(
        `${saved} new item${saved === 1 ? '' : 's'} saved${stayed ? `; ${stayed} need${stayed === 1 ? 's' : ''} a look (see the red notes)` : ''}.`,
      );
    } finally {
      savingAllRef.current = false;
      setSavingAll(false);
    }
  }
  const likeListed = (name: string) => similarItems(latest.current.items, name);
  const pendingNew = cards.filter((c) => !c.item && newForms[c.key]).length;

  // Always applies to the newest card list, so a slow scan or voice result cannot undo later typing.
  // The new list is remembered at once: several changes from one tap (a unit quick setup fills three fields)
  // run before the next render, and each must build on the one before it.
  function change(next: BillCard[]) {
    latest.current = { ...latest.current, cards: next };
    latest.current.onChange(next);
  }
  function patch(key: string, edit: (c: BillCard) => BillCard) {
    change(
      latest.current.cards.map((c) => {
        if (c.key !== key) return c;
        const next = edit(c);
        // Anything entered on a line settles the carton size shown on it: the size bought last, arriving late, must
        // not change what the figures stand for. A line still waiting for its unit shows no size yet.
        const seen =
          c.packOpen && c.item && next.item?.id === c.item.id && next.unitLevel === c.unitLevel;
        return seen && next !== c && !asksUnit(c) ? { ...next, packOpen: undefined } : next;
      }),
    );
  }
  /** Every line with a corrected item shows it as it is now; a new item goes only on the line it was made for. */
  function fixed(
    key: string,
    old: Item,
    saved: Item,
    how: 'changed' | 'replaced' | 'new',
    pricesLeft: number,
  ) {
    setFixing('');
    const has = (c: BillCard) => (how === 'new' ? c.key === key : c.item?.id === old.id);
    if (latest.current.disabled)
      return latest.current.onMessage(`${saved.name} is saved, but the bill is locked.`);
    const was = latest.current.cards.filter(has);
    const now = was.map((c) => withCorrectedItem(c, saved));
    // Its unit is gone: the figures are not carried into another one, so what they were is said once.
    const cleared = was.filter((c, i) => c.qty.trim() && !now[i]!.qty.trim());
    change(latest.current.cards.map((c) => now[was.indexOf(c)] ?? c));
    latest.current.onMessage(
      [
        `Saved ${saved.name}${how === 'new' ? ' as a new item and put it on this line' : ''}.`,
        cleared.length
          ? `Enter the quantity and rate again (was ${cleared
              .map((c) => `${c.qty.trim()} ${unitName(old, c.unitLevel)}`)
              .join(', ')}).`
          : 'Check the quantity and rate.',
        pricesLeft || was.some((c, i) => c.sale && !now[i]!.sale)
          ? 'Its sale prices were for the old units: enter them again.'
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }
  /** The item cannot be sold yet: no retail price is saved or typed (known only once prices have loaded). */
  function noSalePrice(c: BillCard): boolean {
    const load = c.item ? latest.current.saleLoads?.[c.item.id] : undefined;
    return load?.state === 'ok' && !saleFields(c, load, latest.current.shopId).retail.trim();
  }
  /** Item, quantity and cost are in, and nothing on the line asks for a look. */
  function isFinished(c: BillCard): boolean {
    const r = evaluateCard(c);
    const loads = latest.current.saleLoads;
    return (
      r.kind === 'ok' &&
      r.line.unitPricePaise > 0 &&
      !costPrompts[c.key] &&
      !noSalePrice(c) &&
      loads?.[r.line.item.id]?.state !== 'loading' &&
      !(loads && cardSaleResult(c, loads[r.line.item.id], latest.current.shopId).problem)
    );
  }
  function foldFinished(all = false) {
    const keys = latest.current.cards
      .filter((c) => (all || !keptOpen.current.has(c.key)) && isFinished(c))
      .map((c) => c.key);
    setMoreClosed((o) => [...new Set([...o, ...keys])]);
  }
  function addCard() {
    foldFinished();
    const card = emptyCard();
    props.onChange([...cards, card]);
    setFocusKey(card.key);
  }
  function remove(card: BillCard, n: number) {
    if (
      !isBlankCard(card) &&
      !confirm(`Remove item ${n}${card.item ? ` (${card.item.name})` : ''} from this bill?`)
    )
      return;
    props.onChange(cards.filter((c) => c.key !== card.key));
  }
  const usualLevel = (item: Item) => {
    const last = latest.current.lastLine?.(item)?.unitLevel;
    return last && unitChoices(item).some((u) => u.level === last) ? last : 1;
  };
  // The last rate paid, offered while the cost is empty and never filled by itself: this supplier's last line,
  // else the last plain rate from anyone (with the name). Only for the same unit, still holding the same count.
  function lastRate(item: Item, level: 1 | 2 | 3, pack: number | undefined) {
    if (!props.canSeePrices) return null;
    const own = props.lastLine?.(item);
    // The rate of a carton of 120 is no rate for one of 144.
    if (own)
      return own.unitLevel === level &&
        own.unitPricePaise > 0 &&
        (level !== 1 || !hasSizes(item) || own.conv1 === packOf(item, pack))
        ? { paise: own.unitPricePaise, date: own.lastDate, from: '', line: own }
        : null;
    const any = lastCosts[`${props.shopId}:${item.id}`];
    if (
      !any ||
      any.unitLevel !== level ||
      any.unitName !== unitName(item, level) ||
      Math.abs(any.baseQty / any.qty - smallOf(sizedItem(item, pack), level).per) > 1e-6
    )
      return null;
    const from = props.parties.find((p) => p.id === any.partyId)?.name ?? '';
    return { paise: any.unitPricePaise, date: any.businessDate, from, line: null };
  }
  // A chosen item starts in the unit it was last bought in from this supplier (shown as a pressed chip);
  // then the quantity is typed.
  function choose(key: string, item: Item) {
    const from = latest.current.cards.find((c) => c.key === key);
    const next = from && withItem(from, item, usualLevel(item));
    patch(key, (c) => withItem(c, item, usualLevel(item)));
    // A line read from a photo brings its own figures: no keyboard over the unit chips or the next line.
    if (!next?.read || (!asksUnit(next) && !next.qty)) setFocusKey(`${key}|qty`);
  }
  // Scan and voice results: fill the card they were started from while nothing is chosen or entered on it,
  // otherwise open a new card, so a result never overwrites an item already on the bill. Returns the
  // 1-based item number used, or null when that card was removed meanwhile (nothing is changed then).
  function place(key: string, fill: (c: BillCard) => BillCard): number | null {
    const now = latest.current.cards;
    const index = now.findIndex((c) => c.key === key);
    if (index < 0) return null;
    // A line of a photo waiting for its unit is still that line: a second one would put it on the bill twice.
    if (isUntouchedCard(now[index]!) || waitsForAnswer(now[index]!)) {
      change(now.map((c, i) => (i === index ? fill(c) : c)));
      return index + 1;
    }
    foldFinished();
    const card = fill(emptyCard());
    change([...now, card]);
    setFocusKey(card.key);
    return now.length + 1;
  }

  function focusUnits(key: string) {
    host.current
      ?.querySelector<HTMLButtonElement>(`[data-card="${key}"] .bill-card-units button`)
      ?.focus();
  }
  // Enter in the item name picks the item when the typed name settles it (an exact name, or the only
  // match), then goes to the quantity; otherwise it goes to the first match to tap. Never posts.
  function nameEnter(card: BillCard) {
    const { items: list } = latest.current;
    // Waiting for its unit, the quantity box is not there yet: the unit chips are next.
    if (asksUnit(card)) return focusUnits(card.key);
    if (card.item) return setFocusKey(`${card.key}|qty`);
    const search = card.search.trim();
    if (!search) return;
    // Only an unambiguous name is picked: exactly one item with that name, or (no item with that
    // name) exactly one match. Two items sharing a name are chosen by tapping the right one.
    const key = search.toLowerCase();
    const exact = list.filter((i) => i.name.trim().toLowerCase() === key);
    const picker = boundedItemOptions(list, card.search, '', MATCH_LIMIT);
    // The only match is not picked when a number in the name differs: "Atta 5 kg" is a new item beside
    // "Atta 50kg", never that item.
    const only = !exact.length && picker.matches === 1 ? picker.options[0] : undefined;
    const numbers = (s: string) => (s.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
    const has = only ? numbers(`${only.name} ${only.sku ?? ''}`) : [];
    const hit =
      exact.length === 1
        ? exact[0]
        : numbers(search).every((x) => has.includes(x))
          ? only
          : undefined;
    if (hit) {
      choose(card.key, hit);
      return;
    }
    host.current
      ?.querySelector<HTMLButtonElement>(`[data-card="${card.key}"] .bill-card-matches button`)
      ?.focus();
  }
  // Enter in the rate goes to the next item's name; after the last item a new row is added (only when
  // this one is started), so a bill is typed name, qty, rate, Enter… and posted only by the Post button.
  function rateEnter(card: BillCard) {
    const now = latest.current.cards;
    const index = now.findIndex((c) => c.key === card.key);
    const next = now[index + 1];
    foldFinished();
    // A next row that already has its item (added from the usual items) waits for its quantity.
    if (next) return setFocusKey(`${next.key}|${next.item ? 'qty' : 'name'}`);
    if (isBlankCard(card)) return;
    const added = emptyCard();
    change([...now, added]);
    setFocusKey(`${added.key}|name`);
  }
  // Arrow keys walk the match list; Esc returns to the name box. Enter on a match uses the button's own click.
  function matchKeys(ev: KeyboardEvent, key: string) {
    if (ev.isComposing) return;
    const group = ev.currentTarget as HTMLElement;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      host.current
        ?.querySelector<HTMLInputElement>(`[data-card="${key}"] [data-field="name"]`)
        ?.focus();
      return;
    }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    const buttons = [...group.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    ev.preventDefault();
    if (ev.key === 'ArrowUp' && at <= 0) {
      host.current
        ?.querySelector<HTMLInputElement>(`[data-card="${key}"] [data-field="name"]`)
        ?.focus();
      return;
    }
    buttons[stepIndex(at, buttons.length, ev.key)]?.focus();
  }
  const enterKey = (ev: KeyboardEvent, then: () => void) => {
    if (ev.key !== 'Enter' || ev.isComposing) return;
    ev.preventDefault();
    ev.stopPropagation();
    then();
  };

  const onBill = new Set(cards.flatMap((c) => (c.item ? [c.item.id] : [])));
  const canFold = cards.some((c) => !moreClosed.includes(c.key) && isFinished(c));
  return (
    <div class="bill-items" ref={host}>
      {cards.length === 0 && <p class="muted">No items yet. Press “+ Add item”.</p>}
      {cards.filter((c) => c.item).length >= 3 && (
        <button
          type="button"
          class="link bill-fold-all"
          onClick={() => {
            keptOpen.current.clear();
            if (canFold) foldFinished(true);
            else {
              for (const c of cards) keptOpen.current.add(c.key);
              setMoreClosed([]);
            }
          }}
        >
          {canFold ? 'Fold finished items' : 'Open all items'}
        </button>
      )}
      {cards.map((card, i) => {
        const n = i + 1;
        const item = card.item;
        const result = evaluateCard(card);
        const searching = card.search.trim() && !item;
        // Its figures are shown with the paper's line until the item (and unit) is named: no empty boxes to fill.
        const waits = waitsForAnswer(card);
        const picker = searching ? boundedItemOptions(items, card.search, '', MATCH_LIMIT) : null;
        const typedTotal = card.costMode === 'total' && card.qty.trim() && card.price.trim();
        const priceLabel = card.costMode === 'total' ? 'total ₹' : 'rate ₹';
        const newForm = newForms[card.key];
        const similar = newForm && card.proposed && !item ? similarItems(items, newForm.name) : [];
        // The unit the quantity and rate are in, also before the new item is saved.
        const figureUnit = asksUnit(card)
          ? ''
          : item
            ? unitName(item, card.unitLevel)
            : card.proposed
              ? unitNameAt(card.proposed, card.proposed.level)
              : '';
        const likeRow = similar.length > 0 && newForm && (
          <div class="bill-card-like" role="group" aria-label={`Similar items for item ${n}`}>
            <small>Already in your list?</small>
            {similar.map((s) => (
              <button
                type="button"
                key={s.id}
                disabled={disabled || newForm.busy || newForm.attempted}
                onClick={() => choose(card.key, s)}
              >
                {s.name}
              </button>
            ))}
          </div>
        );
        // One line to check, not a search: other matches show only when the name box finds any.
        const options = picker?.options.filter((m) => !similar.includes(m)) ?? [];
        const canCreate = !!props.onCreateItem && !newForm && !exactItemMatch(items, card.search);
        const units = item ? unitChoices(item) : [];
        const badges = [
          ...moreBadges(card),
          // Only while folded: open, the sale price box itself shows it.
          ...(moreClosed.includes(card.key)
            ? [
                ...(costPrompts[card.key] === 'ask' ? ['cost changed'] : []),
                ...(noSalePrice(card) ? ['no sale price'] : []),
              ]
            : []),
        ];
        const sale = item && props.saleLoads ? props.saleLoads[item.id] : undefined;
        const saleProblem =
          !!item && !!props.saleLoads && !!cardSaleResult(card, sale, props.shopId).problem;
        // A problem in the collapsed part (discount, GST, a sale price) opens it: nothing is hidden.
        const forced =
          saleProblem ||
          (result.kind === 'problem' && /discount|GST/.test(result.message)) ||
          (card.costMode === 'total' && !!card.gst?.trim());
        const open = forced || !moreClosed.includes(card.key);
        const figuresShown =
          forced ||
          figuresOpen.includes(card.key) ||
          !!card.gst?.trim() ||
          !!(card.discount?.trim() && Number(card.discount) !== 0);
        // The size buttons already say what one big unit holds.
        const sizeAsked =
          !!item && card.unitLevel === 1 && !asksUnit(card) && hasSizes(item) && units.length > 1;
        const conv = item
          ? conversionLines(sizedItem(item, card.pack)).slice(sizeAsked ? 1 : 0)
          : [];
        const group = item?.group_id
          ? props.groups?.find((g) => g.id === item.group_id)
          : undefined;
        const editItem = item && props.onEditItem && (
          <button
            type="button"
            class="bill-row-edit"
            aria-expanded={fixing === card.key}
            aria-label={`Edit the item on item ${n}`}
            disabled={disabled}
            onClick={() => setFixing(fixing === card.key ? '' : card.key)}
          >
            ✎ {units.length > 2 ? 'Edit' : 'Edit item'}
          </button>
        );
        const hasMore = !!item || badges.length > 0;
        const offer =
          item && !card.price.trim() && !asksUnit(card)
            ? lastRate(item, card.unitLevel, card.pack)
            : null;
        const suggested =
          card.suggested && card.price === card.suggested.price && card.costMode === 'unit'
            ? card.suggested
            : null;
        return (
          <section
            class={`bill-card bill-row${newForm && !item ? ' bill-card-pending' : ''}`}
            key={card.key}
            data-card={card.key}
            aria-label={`Item ${n}`}
          >
            <div class="bill-card-find">
              <span class="bill-row-no" aria-hidden="true">
                {isBlankCard(card) && !newForm ? '—' : n}
              </span>
              <SearchBox
                type="text"
                aria-label={`Item ${n} name`}
                placeholder="Search item"
                enterKeyHint="next"
                data-field="name"
                value={card.search}
                disabled={disabled || !!newForm?.busy}
                // A chosen item goes with its quantity and cost, and a new item with its form: no one-tap way for those.
                keep={!!card.item || !!newForm}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && !e.isComposing) {
                    const first = host.current?.querySelector<HTMLButtonElement>(
                      `[data-card="${card.key}"] .bill-card-matches button:not(:disabled)`,
                    );
                    if (first) {
                      e.preventDefault();
                      first.focus();
                      return;
                    }
                  }
                  enterKey(e, () => nameEnter(card));
                }}
                onText={(search) => {
                  if (newForm && card.proposed && !newForm.attempted)
                    updateForm(card.key, { name: search, error: '' });
                  // Typing over a chosen item drops it, with the quantity and cost entered for it.
                  patch(card.key, (c) =>
                    c.item && search !== c.item.name ? dropItem(c, search) : { ...c, search },
                  );
                }}
              />
              <CameraScanner
                compact
                disabled={disabled || !props.findBarcode}
                onCode={(code) => {
                  void (async () => {
                    try {
                      const hit = await latest.current.findBarcode?.(code);
                      if (!hit) {
                        props.onMessage(`Barcode ${code} is not linked to any item.`);
                        return;
                      }
                      let put = card;
                      const at = place(
                        card.key,
                        (c) => (put = withItem(c, hit.item, hit.unitLevel)),
                      );
                      if (at === null) return;
                      props.onMessage(
                        `Scanned ${hit.item.name} into item ${at}. ${
                          asksUnit(put)
                            ? 'Tap the unit it was bought in.'
                            : put.qty
                              ? 'Check its quantity and cost.'
                              : 'Enter the quantity and cost.'
                        }`,
                      );
                    } catch (e) {
                      props.onMessage(`Barcode lookup failed: ${errorText(e)}`);
                    }
                  })();
                }}
              />
              <VoiceEntryButton
                compact
                name={`Speak item ${n}`}
                disabled={disabled}
                onText={(text) => {
                  // The figures are on the paper: an item's whole name ("toy 80") is that item, not 80 toys.
                  const plain = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');
                  const named = card.read
                    ? latest.current.items.filter((i) => plain(i.name) === plain(text))
                    : [];
                  const v: PurchaseVoice =
                    named.length === 1
                      ? {
                          kind: 'line',
                          item: named[0]!,
                          level: null,
                          qty: '',
                          price: '',
                          costMode: null,
                        }
                      : readPurchaseVoice(text, latest.current.items);
                  if (v.kind === 'nothing') {
                    props.onMessage(
                      `Did not understand “${text}”. Say the item name, then the quantity.`,
                    );
                    return;
                  }
                  if (v.kind !== 'line') {
                    // Another item was said: the units and sale price read for the first one go with its name.
                    const said = latest.current.cards.find((c) => c.key === card.key);
                    if (said?.proposed && isUntouchedCard(said)) closeForm(card.key);
                    // U2 (owner, 5 Dec): a spoken name is shown (and created) in Title Case.
                    const search = titleCaseName(v.name);
                    const at = place(card.key, (c) => ({
                      ...(c.item ? dropItem(c, search) : c),
                      item: null,
                      proposed: undefined,
                      sale: undefined,
                      search,
                      unitLevel: 1,
                      // Other figures than the paper's were said: its own must not go on the item tapped next.
                      ...(c.read && v.figures ? { read: ownFigures(c.read) } : {}),
                    }));
                    if (at === null) return;
                    const { matches } = boundedItemOptions(latest.current.items, search, '', 1);
                    props.onMessage(
                      !matches
                        ? `Heard “${text}”: no item matches “${v.name}”.`
                        : v.kind === 'unsure' && v.why !== 'item'
                          ? `Heard “${text}”: not sure of the ${v.why === 'unit' ? 'unit' : 'quantity'}. Tap the item in item ${at}, then type the quantity and rate.`
                          : `Heard “${text}”: ${matches} item${matches === 1 ? '' : 's'} match. Tap the right one in item ${at}${v.figures ? ', then type the quantity and rate' : ''}.`,
                    );
                    return;
                  }
                  let put = card;
                  const at = place(card.key, (c) => {
                    if (c.read) return (put = saidOnRead(c, v, usualLevel(v.item)));
                    return {
                      ...withItem(c, v.item, v.level ?? usualLevel(v.item)),
                      ...(v.costMode ? { costMode: v.costMode } : {}),
                      unitHint: undefined,
                      qty: v.qty,
                      price: v.price,
                    };
                  });
                  if (at === null) return;
                  props.onMessage(
                    `Heard “${text}”. ${
                      asksUnit(put) ? `Item ${at}: tap the unit of` : `Check item ${at}:`
                    } ${v.item.name}${asksUnit(put) ? '.' : ', the unit, quantity and rate.'}`,
                  );
                }}
              />
              <button
                type="button"
                class="bill-card-remove"
                aria-label={`Remove item ${n}`}
                title={`Remove item ${n}`}
                disabled={disabled}
                onClick={() => remove(card, n)}
              >
                ×
              </button>
            </div>
            {card.read && (
              <BillReadLine
                n={n}
                card={card}
                scope={props.photoScope ?? ''}
                items={items}
                usualRows={props.usualRows ?? []}
                onBill={onBill}
                disabled={disabled}
                onPick={(m) =>
                  // Picked by its last rate: the rate on the paper is that unit's rate too.
                  patch(card.key, (c) => {
                    const chosen = withItem(c, m.item, m.row?.unitLevel ?? 1);
                    return m.row && asksUnit(chosen) ? readInUnit(chosen, m.row.unitLevel) : chosen;
                  })
                }
                onName={(name) => patch(card.key, (c) => ({ ...c, search: name }))}
              />
            )}
            {newForm && !item && (
              <p class="bill-card-pending-badge" data-testid="not-added-badge">
                Not added yet — tap Save item
              </p>
            )}
            {picker && (!(newForm && card.proposed) || options.length > 0) && (
              <div
                class="bill-card-matches"
                role="group"
                aria-label={`Matches for item ${n}`}
                onKeyDown={(e) => matchKeys(e, card.key)}
              >
                {options.map((m) => (
                  <button
                    type="button"
                    key={m.id}
                    disabled={disabled}
                    onClick={() => choose(card.key, m)}
                  >
                    {m.name}
                  </button>
                ))}
                {picker.matches === 0 && <small class="muted">No item matches.</small>}
                {picker.truncated && (
                  <small class="muted">
                    {picker.matches - picker.options.length} more, keep typing.
                  </small>
                )}
                {canCreate && (
                  <button
                    type="button"
                    class="bill-card-create"
                    disabled={disabled}
                    onClick={() => openForm(card)}
                  >
                    + Create “{card.search.trim()}”
                  </button>
                )}
              </div>
            )}
            {newForm?.folded && !item && (
              <div
                class="bill-card-new"
                role="group"
                aria-label={`New item for item ${n}`}
                data-new-item={card.key}
              >
                <p class="bill-card-new-name">
                  <strong>{newForm.name}</strong>
                  <small class="muted">
                    New item · {describeItemUnits(newItemInput(newForm) as Item)}
                  </small>
                </p>
                {likeRow}
                {newForm.error && (
                  <p role="alert" class="bill-card-new-error">
                    {newForm.error}
                  </p>
                )}
                <div class="bill-card-new-actions">
                  <button
                    type="button"
                    class="primary"
                    disabled={disabled || newForm.busy}
                    onClick={() => void saveNew(card.key)}
                  >
                    {newForm.busy ? 'Saving…' : 'Save item'}
                  </button>
                  <button
                    type="button"
                    disabled={disabled || newForm.busy}
                    onClick={() => updateForm(card.key, { folded: false })}
                  >
                    Change
                  </button>
                </div>
              </div>
            )}
            {newForm && !newForm.folded && !item && (
              <div
                class="bill-card-new"
                role="group"
                aria-label={`New item for item ${n}`}
                data-new-item={card.key}
              >
                <small class="muted">New item, saved to your items list. {ITEM_UNITS_HINT}</small>
                <label class="bill-card-new-name">
                  {ITEM_FIELD_LABELS.name}
                  <input
                    aria-label={`Item ${n} new item name`}
                    data-field="name"
                    autocomplete="off"
                    required
                    placeholder={ITEM_FIELD_LABELS.name}
                    value={newForm.name}
                    readOnly={newForm.attempted}
                    disabled={disabled || newForm.busy}
                    onInput={(e) => editName(card, e.currentTarget.value)}
                  />
                </label>
                <UnitFields
                  learned={learnedUnitPresets}
                  controlled={{
                    values: newForm,
                    onField: (key, value) => editUnits(card, key, value),
                    ariaPrefix: `Item ${n} `,
                    pieceId: `piece-${card.key}`,
                    listId: UNIT_LIST_ID,
                    readOnly: newForm.attempted,
                    disabled: disabled || newForm.busy,
                  }}
                />
                {likeRow}
                {newForm.error && (
                  <p role="alert" class="bill-card-new-error">
                    {newForm.error}
                  </p>
                )}
                <div class="bill-card-new-actions">
                  <button
                    type="button"
                    class="primary"
                    disabled={disabled || newForm.busy}
                    onClick={() => void saveNew(card.key)}
                  >
                    {newForm.busy ? 'Saving…' : 'Save item'}
                  </button>
                  <button
                    type="button"
                    disabled={disabled || newForm.busy}
                    onClick={() => cancelForm(card.key)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {item && units.length > 1 && (
              <div class="bill-card-unit-row">
                <div class="bill-card-units" role="group" aria-label={`Item ${n} purchased in`}>
                  {units.map((u) => (
                    <button
                      type="button"
                      key={u.level}
                      aria-pressed={card.unitLevel === u.level && !asksUnit(card)}
                      disabled={disabled}
                      onClick={() => patch(card.key, (c) => pickUnit(c, u.level))}
                    >
                      {u.name}
                    </button>
                  ))}
                </div>
                {editItem}
              </div>
            )}
            {item && sizeAsked && (
              <CartonSizeChips
                key={item.id}
                n={n}
                item={item}
                pack={card.pack}
                sizes={props.cartons?.get(item.id)}
                qty={card.qty}
                disabled={disabled}
                onPick={(pack) => patch(card.key, (c) => pickPack(c, pack))}
              />
            )}
            <div class="bill-row-figs" hidden={waits}>
              <label>
                <small>Qty{figureUnit ? ` · ${figureUnit}` : ''}</small>
                <input
                  aria-label={`Item ${n} quantity`}
                  data-field="qty"
                  type="number"
                  inputMode="decimal"
                  enterKeyHint="next"
                  min="0.000001"
                  step="any"
                  placeholder="Qty"
                  value={card.qty}
                  disabled={disabled}
                  onInput={(e) => {
                    const qty = e.currentTarget.value;
                    patch(card.key, (c) => ({ ...c, qty }));
                  }}
                />
              </label>
              <label>
                <small>
                  {card.costMode === 'total'
                    ? 'Total before discount/GST ₹'
                    : `Rate ₹${!item && figureUnit ? ` per ${figureUnit}` : ''}`}
                </small>
                <input
                  aria-label={`Item ${n} ${priceLabel}`}
                  data-field="price"
                  type="number"
                  inputMode="decimal"
                  enterKeyHint="next"
                  min="0"
                  step="0.01"
                  placeholder={card.costMode === 'total' ? 'Total ₹' : 'Rate ₹'}
                  value={card.price}
                  disabled={disabled}
                  onKeyDown={(e) => enterKey(e, () => rateEnter(card))}
                  onInput={(e) => {
                    const price = e.currentTarget.value;
                    patch(card.key, (c) => ({ ...c, price }));
                  }}
                />
              </label>
              <p class="bill-card-amount" aria-live="polite" data-testid={`item-${n}-amount`}>
                {result.kind === 'ok' ? (
                  result.amountPaise === result.grossPaise &&
                  !result.line.discountBp &&
                  !result.line.gstBp ? (
                    <strong>
                      <small>Amount</small> {rupees(result.amountPaise)}
                    </strong>
                  ) : (
                    <>
                      <span class="muted">
                        {rupees(result.grossPaise)}
                        {result.line.discountBp ? ` − ${card.discount?.trim()}% discount` : ''}
                        {result.line.gstBp ? ` + ${card.gst?.trim()}% GST` : ''}
                      </span>{' '}
                      <strong>
                        <small>Item total</small> {rupees(result.amountPaise)}
                      </strong>
                    </>
                  )
                ) : result.kind === 'problem' && !typedTotal ? (
                  <span class="muted">{result.message}</span>
                ) : null}
              </p>
            </div>
            <div class="bill-row-tools" hidden={waits}>
              <div class="bill-card-mode" role="group" aria-label={`Item ${n} cost entered as`}>
                <button
                  type="button"
                  aria-pressed={card.costMode === 'unit'}
                  disabled={disabled}
                  onClick={() => {
                    rememberCostMode('unit');
                    patch(card.key, (c) => switchCostMode(c, 'unit'));
                  }}
                >
                  Per unit
                </button>
                <button
                  type="button"
                  aria-pressed={card.costMode === 'total'}
                  disabled={disabled}
                  onClick={() => {
                    rememberCostMode('total');
                    patch(card.key, (c) => switchCostMode(c, 'total'));
                  }}
                >
                  Total
                </button>
              </div>
              {suggested && (
                <small class="bill-row-suggested" data-testid={`item-${n}-suggested`}>
                  Last rate ({suggested.date}) · check
                </small>
              )}
              {offer && (
                <button
                  type="button"
                  class="bill-row-last"
                  aria-label={`Use the last rate for item ${n}`}
                  disabled={disabled}
                  onClick={() => {
                    const price = paiseToDecimal(offer.paise);
                    patch(card.key, (c) => ({
                      ...c,
                      costMode: 'unit',
                      price,
                      unitHint: undefined,
                      suggested: { date: offer.date, price },
                      ...(offer.line?.discountBp
                        ? { discount: percentText(offer.line.discountBp) }
                        : {}),
                      ...(offer.line && offer.line.gstBp !== null
                        ? { gst: percentText(offer.line.gstBp) }
                        : {}),
                    }));
                  }}
                >
                  Last {rupees(offer.paise)}
                  {offer.line?.discountBp ? ` −${percentText(offer.line.discountBp)}%` : ''}
                  {offer.line?.gstBp ? ` +${percentText(offer.line.gstBp)}% GST` : ''}
                  <small>
                    {' '}
                    {dayText(offer.date)}
                    {offer.from ? ` · ${offer.from}` : ''}
                  </small>
                </button>
              )}
              {units.length < 2 && editItem}
              {hasMore && (
                <button
                  type="button"
                  class="bill-row-more"
                  aria-expanded={open}
                  aria-label={`More for item ${n}`}
                  onClick={() => {
                    if (open) keptOpen.current.delete(card.key);
                    else keptOpen.current.add(card.key);
                    setMoreClosed((o) =>
                      o.includes(card.key) ? o.filter((k) => k !== card.key) : [...o, card.key],
                    );
                  }}
                >
                  {open ? 'Less' : 'More'}{' '}
                  {badges.length > 0 && (
                    <span class="bill-row-badge" data-testid={`item-${n}-badge`}>
                      {badges.join(' ')}
                    </span>
                  )}
                </button>
              )}
            </div>
            {item && fixing === card.key && props.onGroupChanged && (
              <ItemGroupBox
                item={item}
                items={[...items, ...(props.groups ?? [])]}
                shopId={props.shopId}
                aria={`Item ${n} `}
                disabled={disabled}
                onChanged={props.onGroupChanged}
              />
            )}
            {item && fixing === card.key && props.onEditItem && (
              <ItemFixForm
                key={item.id}
                item={item}
                items={items}
                aria={`Item ${n} `}
                id={card.key}
                learned={learnedUnitPresets}
                disabled={disabled}
                onSave={props.onEditItem}
                onCreate={props.onCreateItem}
                onCancel={() => setFixing('')}
                onDone={(saved, how, left) => fixed(card.key, item, saved, how, left)}
              />
            )}
            {typedTotal && (
              <CostDerivation
                derived={deriveUnitCostFromTotal(card.qty, card.price)}
                unit={item ? unitName(item, card.unitLevel) : undefined}
                small={item ? smallOf(sizedItem(item, card.pack), card.unitLevel) : undefined}
                onUse={(unitPaise) =>
                  patch(card.key, (c) => ({
                    ...c,
                    costMode: 'unit',
                    price: paiseToDecimal(unitPaise),
                  }))
                }
              />
            )}
            <div class="bill-row-extra" hidden={!open || waits} data-testid={`item-${n}-more`}>
              {conv.length > 0 && (
                <small class="bill-card-conv" data-testid={`item-${n}-conversion`}>
                  {conv.join(' · ')}
                </small>
              )}
              {!figuresShown && (
                <button
                  type="button"
                  class="link bill-figures-add"
                  disabled={disabled}
                  onClick={() => setFiguresOpen((o) => [...o, card.key])}
                >
                  + Discount / GST
                </button>
              )}
              <div class="bill-card-figures-wrap" hidden={!figuresShown}>
                <div class="bill-card-figures">
                  <label>
                    <small>Discount %</small>
                    <input
                      aria-label={`Item ${n} discount %`}
                      data-field="discount"
                      type="text"
                      inputMode="decimal"
                      autocomplete="off"
                      placeholder="0"
                      value={card.discount ?? ''}
                      disabled={disabled}
                      onInput={(e) => {
                        const discount = e.currentTarget.value;
                        patch(card.key, (c) => ({ ...c, discount }));
                      }}
                    />
                  </label>
                  <label>
                    <small>GST %</small>
                    <input
                      aria-label={`Item ${n} GST %`}
                      data-field="gst"
                      type="text"
                      inputMode="decimal"
                      autocomplete="off"
                      placeholder="Included"
                      value={card.gst ?? ''}
                      disabled={disabled}
                      onInput={(e) => {
                        const gst = e.currentTarget.value;
                        patch(card.key, (c) => ({ ...c, gst }));
                      }}
                    />
                  </label>
                </div>
                <small class="muted bill-card-gst-hint" data-testid={`item-${n}-gst-hint`}>
                  {gstHint(card.gst ?? '')}
                </small>
              </div>
              {card.costMode === 'total' && !!card.gst?.trim() && (
                <small
                  class="bill-card-total-warning"
                  role="note"
                  data-testid={`item-${n}-total-gst`}
                >
                  Total mode: the total typed is before discount and GST. If the paper bill's total
                  already includes GST, leave GST blank, or the GST is added twice.
                </small>
              )}
              {item?.group_id && props.countShelf && (
                <ShelfCountBox
                  n={n}
                  item={item}
                  group={group}
                  left={card.left}
                  brings={result.kind === 'ok' ? linePieces(result.line) : null}
                  disabled={disabled}
                  onChange={(left) => patch(card.key, (c) => ({ ...c, left }))}
                />
              )}
              {item?.group_id && props.saleLoads && (
                <small class="muted">
                  Billed as {group?.name ?? 'part of a group'}. Another sale price here takes it out
                  of the group; to change all of them, change the group&apos;s price.
                </small>
              )}
              {item && props.saleLoads && (
                <SalePriceBox
                  n={n}
                  card={card}
                  item={item}
                  load={sale}
                  shopId={props.shopId}
                  disabled={disabled}
                  onSale={(edit) => patch(card.key, (c) => ({ ...c, sale: edit(c.sale) }))}
                  onLastCost={(row) =>
                    setLastCosts((o) => ({ ...o, [`${props.shopId}:${item.id}`]: row }))
                  }
                  onPrompt={(state) => setCostPrompts((o) => ({ ...o, [card.key]: state }))}
                />
              )}
              {item && props.canSeePrices && (
                <div>
                  <button
                    type="button"
                    class="link"
                    aria-expanded={pricesOpen.includes(card.key)}
                    onClick={() =>
                      setPricesOpen((o) =>
                        o.includes(card.key) ? o.filter((k) => k !== card.key) : [...o, card.key],
                      )
                    }
                  >
                    Past prices for {item.name}
                  </button>
                  {pricesOpen.includes(card.key) && (
                    <PriceHistory
                      key={item.id}
                      shopId={props.shopId}
                      itemId={item.id}
                      baseUnit={item.unit3 || item.unit2 || item.unit1}
                      parties={props.parties}
                    />
                  )}
                </div>
              )}
            </div>
          </section>
        );
      })}
      {props.onCreateItem && (
        <datalist id={UNIT_LIST_ID}>
          {unitSuggestions.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
      )}
      {pendingNew >= 2 && (
        <div class="bill-save-all">
          <button
            type="button"
            class="primary"
            disabled={disabled || savingAll}
            onClick={() => void saveAll()}
          >
            {savingAll ? 'Saving…' : `Save all new items (${pendingNew})`}
          </button>
          <small class="hint field">
            Saves each new item to your items list. Nothing is posted.
          </small>
        </div>
      )}
      {props.showAdd !== false && (
        <button type="button" class="bill-add-bottom" disabled={disabled} onClick={addCard}>
          + Add item
        </button>
      )}
    </div>
  );
}

// Old DSB "Sale prices (optional — updates item)": prices for one unit of the item, shown from its current
// prices. Typing pins the unit; switching the unit drops what was typed (it was for the other unit).
/** U5: a purchase line whose total is exactly qty × rate (no discount or GST), so its rate is the real cost. */
function plainLine(x: { qty: number; unitPricePaise: number; lineTotalPaise: number }) {
  return Math.abs(Math.round(x.qty * x.unitPricePaise) - x.lineTotalPaise) <= 1;
}

type CostPrompt = 'ask' | 'wait' | null;
function SalePriceBox(props: {
  n: number;
  card: BillCard;
  item: Item;
  load: PriceLoad | undefined;
  shopId: string;
  disabled?: boolean;
  /** From the line as it is now: two boxes can be filled before the page is drawn again. */
  onSale: (edit: (sale: CardSale | undefined) => CardSale) => void;
  onLastCost: (row: ItemPurchasePrice) => void;
  /** 'ask': the cost changed and a new sale price is suggested; 'wait': the last cost is not known yet. */
  onPrompt: (state: CostPrompt) => void;
}) {
  const { n, card, load } = props;
  // A line of cartons of 144: here a CTN is one of 144, with a price of its own (0109).
  const pack = salePack(card);
  const item = sizedItem(props.item, pack);
  const f = saleFields(card, load, props.shopId);
  const named = unitChoices(item).map((u) => ({
    ...u,
    name: lineUnitName(props.item, u.level, pack),
  }));
  const unit = lineUnitName(props.item, f.level, pack);
  const result = cardSaleResult(card, load, props.shopId);
  const others = named.filter((u) => u.level !== f.level);
  const nowAt = (kind: 'retail' | 'wholesale', level: 1 | 2 | 3) =>
    load?.state === 'ok'
      ? currentPricePaise(load.prices, props.shopId, kind, level, pack)
      : undefined;
  /** Said in an empty box: a carton of a new size at the rate of the item's own carton. */
  const hint = (kind: 'retail' | 'wholesale', level: 1 | 2 | 3, none: string) => {
    if (level !== 1 || pack === undefined || load?.state !== 'ok') return none;
    const rate = suggestedPrice(props.item, load.prices, props.shopId, kind, pack);
    return rate === null ? none : `Same rate: ${paiseToDecimal(rate)}`;
  };
  // #2: typing a main price fills each BIGGER unit that has no price yet (price × units, shown in its box,
  // editable). An existing price there, or a box the owner typed in, is never overwritten.
  const fill = (next: CardSale, field: 'retail' | 'wsQty' | 'wsPrice', late = false): CardSale => {
    const value = next[field] ?? '';
    const more = { ...(next.more ?? {}) };
    const qty = Number((field === 'wsQty' ? value : (next.wsQty ?? '')).trim() || '1');
    const mainPaise = (kind: 'retail' | 'wholesale') => {
      const text = (kind === 'retail' ? next.retail : next.wsPrice)?.trim() ?? '';
      if (!/^\d{1,9}(\.\d{0,2})?$/.test(text)) return null;
      const p = Math.round(Number(text) * 100);
      return kind === 'wholesale'
        ? Number.isInteger(qty) && qty >= 1 && p % qty === 0
          ? p / qty
          : null
        : p;
    };
    for (const u of others) {
      for (const kind of ['retail', 'wholesale'] as const) {
        if (kind === 'retail' ? field !== 'retail' : field === 'retail') continue;
        const row = { ...(more[u.level] ?? {}) };
        const key = kind === 'retail' ? 'retail' : 'wsPrice';
        const auto = kind === 'retail' ? 'autoRetail' : 'autoWs';
        if (nowAt(kind, u.level) !== null || (row[key]?.trim() && !row[auto])) continue;
        if (late && row[auto] !== undefined) continue; // Already filled, or changed by the owner.
        // Only a NEW main price fills: retyping the current price writes nothing, as before.
        const m0 = mainPaise(kind);
        const m = m0 !== null && m0 !== nowAt(kind, f.level) ? m0 : null;
        const big = m === null ? null : autoBigPrice(item, m, f.level, u.level);
        row[key] = big === null ? '' : paiseToDecimal(big);
        row[auto] = big !== null;
        more[u.level] = row;
      }
    }
    return Object.keys(more).length ? { ...next, more } : next;
  };
  const type = (field: 'retail' | 'wsQty' | 'wsPrice', value: string) =>
    props.onSale((sale) => fill({ ...sale, level: f.level, [field]: value }, field));
  // A price typed before the item's prices were read fills the bigger units once they are here.
  const ready = load?.state === 'ok';
  const wasReady = useRef(ready);
  useEffect(() => {
    const typed = card.sale;
    if (ready && !wasReady.current && typed && (typed.retail?.trim() || typed.wsPrice?.trim())) {
      const late = (s: CardSale | undefined) =>
        fill(fill({ ...s, level: f.level }, 'retail', true), 'wsPrice', true);
      if (JSON.stringify(late(typed)) !== JSON.stringify({ ...typed, level: f.level }))
        props.onSale(late);
    }
    wasReady.current = ready;
  }, [ready]);
  const typeMore = (level: 1 | 2 | 3, key: 'retail' | 'wsPrice', value: string) =>
    props.onSale((sale) => moreWith(sale, level, key, value));
  const moreWith = (
    sale: CardSale | undefined,
    level: 1 | 2 | 3,
    key: 'retail' | 'wsPrice',
    value: string,
  ): CardSale => {
    const row = { ...(sale?.more?.[level] ?? {}), [key]: value };
    if (key === 'retail') row.autoRetail = false;
    else row.autoWs = false;
    const more = { ...(sale?.more ?? {}), [level]: row };
    // A price typed for one unit also fills each BIGGER unit that has no price yet (same rule as the main
    // price): wholesale ₹110 per Pkt fills the ctn box with ₹660 when a ctn holds 6 Pkt.
    const kind = key === 'retail' ? 'retail' : 'wholesale';
    const auto = key === 'retail' ? 'autoRetail' : 'autoWs';
    const text = value.trim();
    const typed = /^\d{1,9}(\.\d{0,2})?$/.test(text) ? Math.round(Number(text) * 100) : null;
    for (const u of others) {
      if (u.level >= level) continue;
      const other = { ...(more[u.level] ?? {}) };
      if (nowAt(kind, u.level) !== null || (other[key]?.trim() && !other[auto])) continue;
      const big = typed === null ? null : autoBigPrice(item, typed, level, u.level);
      other[key] = big === null ? '' : paiseToDecimal(big);
      other[auto] = big !== null;
      more[u.level] = other;
    }
    return { ...sale, level: f.level, more };
  };
  // U5: the last posted buy cost of this item, to prompt a sale price when the cost changed.
  // undefined: not answered yet (a weak signal); null: none, or it cannot be read.
  const [lastCost, setLastCost] = useState<{ paise: number; per: number } | null>();
  useEffect(() => {
    let live = true;
    setLastCost(undefined);
    Promise.resolve()
      .then(() => listItemPurchasePrices(props.shopId, item.id, 5))
      .then((r) => {
        // Paid lines only, at the plain rate (no discount/GST in the line total).
        const b = r.find((x) => x.unitPricePaise > 0 && plainLine(x));
        if (!live) return;
        if (!b) return setLastCost(null);
        setLastCost({
          paise: b.unitPricePaise,
          per: boughtPer(b) ?? smallPer(item, b.unitLevel as 1 | 2 | 3),
        });
        props.onLastCost(b);
      })
      .catch(() => live && setLastCost(null)); // offline or no history: no prompt
    return () => {
      live = false;
    };
  }, [props.shopId, item.id]);
  const change = (() => {
    if (!lastCost || !card.price.trim() || card.discount?.trim() || card.gst?.trim()) return null;
    try {
      const r = card.costMode === 'total' ? evaluateCard(card) : null;
      if (r && r.kind !== 'ok') return null;
      const typed = r ? r.line.unitPricePaise : parseRupeesToPaise(card.price.trim());
      if ((item.unit2 && !item.conv1) || (item.unit3 && !item.conv2)) return null; // no pack size, no comparison
      // Both costs for the unit the sale price is for, whatever carton each was bought in: a bigger carton at a
      // higher price is no dearer piece.
      const at = (paise: number, per: number) =>
        Math.round((paise * smallPer(item, f.level)) / per);
      const oldC = at(lastCost.paise, lastCost.per);
      const newC = at(typed, smallPer(sizedItem(item, card.pack), card.unitLevel));
      const nowSale = currentPricePaise(
        load?.state === 'ok' ? load.prices : [],
        props.shopId,
        'retail',
        f.level,
        pack,
      );
      const s = costChangeSuggestion(oldC, newC, nowSale);
      return s && { ...s, oldC, newC, nowSale: nowSale! };
    } catch {
      return null;
    }
  })();
  // Asks for a look until a sale price is typed; not when the suggestion is the price it already has.
  const prompt = !!change && change.suggestPaise !== change.nowSale && !card.sale?.retail?.trim();
  const state = prompt ? 'ask' : lastCost === undefined ? 'wait' : null;
  useEffect(() => props.onPrompt(state), [state]);
  return (
    <div class="bill-card-sale" role="group" aria-label={`Item ${n} sale prices`}>
      <strong class="bill-card-sale-title">
        Sale prices <span>(optional, updates item)</span>
        <small class="hint field">Saved to the item only after the bill is posted.</small>
      </strong>
      <div class="bill-card-units" role="group" aria-label={`Item ${n} prices entered per`}>
        <small class="muted">Prices entered per</small>
        {named.map((u) => (
          <button
            type="button"
            key={u.level}
            aria-pressed={f.level === u.level}
            disabled={props.disabled}
            onClick={() => f.level !== u.level && props.onSale(() => ({ level: u.level }))}
          >
            {u.name}
          </button>
        ))}
      </div>
      {change && (
        <p
          class={change.deltaPaise > 0 ? 'bill-card-costchange warn' : 'bill-card-costchange'}
          role="status"
        >
          Cost {rupees(change.oldC)} → {rupees(change.newC)} per {unit} (
          {change.deltaPaise > 0 ? '+' : '−'}
          {rupees(Math.abs(change.deltaPaise))}). Sale {rupees(change.nowSale)} → keep margin{' '}
          <button
            type="button"
            disabled={props.disabled}
            onClick={() => type('retail', paiseToDecimal(change.suggestPaise))}
          >
            Use {rupees(change.suggestPaise)}
          </button>
        </p>
      )}
      <label>
        Retail ₹ per {unit}
        <input
          aria-label={`Item ${n} retail ₹`}
          data-field="sale-retail"
          type="text"
          inputMode="decimal"
          autocomplete="off"
          placeholder={hint('retail', f.level, 'Sale price')}
          value={f.retail}
          disabled={props.disabled}
          onInput={(e) => type('retail', e.currentTarget.value)}
        />
      </label>
      <div class="bill-card-figures">
        <label>
          Wholesale qty ({unit})
          <input
            aria-label={`Item ${n} wholesale qty`}
            data-field="sale-wsqty"
            type="text"
            inputMode="numeric"
            autocomplete="off"
            placeholder="1"
            value={f.wsQty}
            disabled={props.disabled}
            onInput={(e) => type('wsQty', e.currentTarget.value)}
          />
        </label>
        <label>
          Wholesale price ₹
          <input
            aria-label={`Item ${n} wholesale price ₹`}
            data-field="sale-wsprice"
            type="text"
            inputMode="decimal"
            autocomplete="off"
            placeholder={
              f.wsNowPaise === null
                ? hint('wholesale', f.level, 'Wholesale ₹')
                : paiseToDecimal(f.wsNowPaise)
            }
            value={f.wsPrice}
            disabled={props.disabled}
            onInput={(e) => type('wsPrice', e.currentTarget.value)}
          />
        </label>
      </div>
      {others.map((u) => {
        const row = card.sale?.more?.[u.level] ?? {};
        const r = nowAt('retail', u.level);
        const w = nowAt('wholesale', u.level);
        return (
          <div
            key={u.level}
            class="bill-card-figures"
            role="group"
            aria-label={`Item ${n} prices per ${u.name}`}
          >
            <label>
              Retail ₹ per {u.name}
              {row.autoRetail && <small class="muted"> auto</small>}
              <input
                aria-label={`Item ${n} retail ₹ per ${u.name}`}
                type="text"
                inputMode="decimal"
                autocomplete="off"
                placeholder={r == null ? hint('retail', u.level, 'Sale price') : paiseToDecimal(r)}
                value={row.retail ?? ''}
                disabled={props.disabled}
                onInput={(e) => typeMore(u.level, 'retail', e.currentTarget.value)}
              />
            </label>
            <label>
              Wholesale ₹ per {u.name}
              {row.autoWs && <small class="muted"> auto</small>}
              <input
                aria-label={`Item ${n} wholesale ₹ per ${u.name}`}
                type="text"
                inputMode="decimal"
                autocomplete="off"
                placeholder={
                  w == null ? hint('wholesale', u.level, 'Wholesale ₹') : paiseToDecimal(w)
                }
                value={row.wsPrice ?? ''}
                disabled={props.disabled}
                onInput={(e) => typeMore(u.level, 'wsPrice', e.currentTarget.value)}
              />
            </label>
          </div>
        );
      })}
      {f.wsNowPaise !== null && (
        <small class="muted">
          Current wholesale {rupees(f.wsNowPaise)} per {unit}
        </small>
      )}
      {result.wsPerUnitPaise !== undefined && (
        <small class="muted">
          Wholesale {rupees(result.wsPerUnitPaise)} per {unit}
        </small>
      )}
      {result.problem ? (
        <p class="bill-card-sale-problem" data-testid={`item-${n}-sale-problem`}>
          {result.problem}
        </p>
      ) : load?.state === 'loading' ? (
        <small class="muted">Loading current prices…</small>
      ) : load?.state === 'failed' ? (
        <small class="muted">
          Current prices could not be loaded. A price typed here replaces the current one.
        </small>
      ) : null}
    </div>
  );
}

// Smallest unit of an item and how many of it one unit at `level` holds (1 pack = 90 pcs → {pcs, 90}).
function smallOf(item: Item, level: 1 | 2 | 3) {
  const c1 = item.conv1 ?? 1;
  const c2 = item.unit3 ? (item.conv2 ?? 1) : 1;
  const per = level === 1 ? c1 * c2 : level === 2 ? c2 : 1;
  return { name: item.unit3 || item.unit2 || item.unit1, per };
}
