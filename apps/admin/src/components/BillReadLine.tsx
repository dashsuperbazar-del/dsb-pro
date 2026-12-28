import { useEffect, useState } from 'preact/hooks';
import type { Item } from '@dsb-pro/adapters';
import { readLocalDocument } from '../lib/billDocumentStore';
import { asksUnit, unitChoices, unitName, waitsForAnswer, type BillCard } from '../lib/billCards';
import { readMatches, type BillRead, type ReadMatch } from '../lib/billRead';
import { cutOut, type CutOut } from '../lib/cutOut';
import { sizedUnit } from '../lib/packs';
import type { UsualItem } from '../lib/usualItems';
import { paiseToDecimal, rupees } from '../lib/money';

/** The line as it is written, cut out of the bill photo kept on this device. Nothing when the photo is gone. */
function PaperStrip({ strip, scope }: { strip: NonNullable<BillRead['strip']>; scope: string }) {
  const [cut, setCut] = useState<CutOut | null>(null);
  const { page, top, bottom, left, right, turn } = strip;
  useEffect(() => {
    let made = '';
    let live = true;
    if (strip.doc && scope)
      readLocalDocument(scope, strip.doc)
        .then(async (blob) => {
          if (!live || !blob?.type.startsWith('image/')) return;
          const found = await cutOut(blob, { page, top, bottom, left, right, turn });
          made = found.url;
          if (live) setCut(found);
          else URL.revokeObjectURL(made);
        })
        .catch(() => undefined);
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [strip.doc, scope, page, top, bottom, left, right, turn]);
  if (!cut) return null;
  return (
    <img
      class="bill-read-strip"
      src={cut.url}
      alt="This line on the bill"
      style={{ aspectRatio: String(cut.wide / cut.tall) }}
    />
  );
}

/**
 * 0105: a line of a photographed bill whose name (or unit) could not be read. Shows the handwriting and the figures
 * beside the box where the item is named. Once answered it stays as one line to compare with.
 */
export function BillReadLine(props: {
  n: number;
  card: BillCard;
  scope: string;
  items: Item[];
  usualRows: readonly UsualItem[];
  onBill: ReadonlySet<string>;
  disabled?: boolean;
  onPick: (match: ReadMatch) => void;
  /** Puts the name as read into the name box: the items like it, and "+ Create". */
  onName: (name: string) => void;
}) {
  const { card, n } = props;
  const read = card.read!;
  const says =
    [
      read.billed
        ? `billed ${read.billed}, received ${read.qty}`
        : read.qty || 'quantity not clear',
      read.price && `₹${read.price}`,
    ]
      .filter(Boolean)
      .join(' × ') + (read.totalPaise !== null ? ` = ${rupees(read.totalPaise)}` : '');
  const offers =
    card.item || card.search.trim()
      ? []
      : readMatches(read, props.usualRows, props.items, props.onBill);
  return (
    <div class="bill-read" role="group" aria-label={`Item ${n} on the bill`}>
      {read.strip && <PaperStrip strip={read.strip} scope={props.scope} />}
      <p class="bill-read-says">
        <strong>{says}</strong>
        <small class="muted">
          {read.typed ? 'You had typed' : 'On the bill'}: “{read.text}”
          {read.pack && !read.typed ? ` · ${read.pack.size} ${read.pack.unit} in each` : ''}
          {read.workedOut ? ' · quantity worked out from the amount' : ''}
        </small>
      </p>
      {!card.item && (read.changed || !card.search.trim()) && (
        <p class="bill-read-ask">
          {read.changed
            ? 'This item was changed or archived since. Which item is it now?'
            : 'Name not clear. Which item is this?'}
        </p>
      )}
      {offers.length > 0 && (
        <div class="bill-card-like" role="group" aria-label={`Likely items for item ${n}`}>
          {offers.map((m) => (
            <button
              type="button"
              key={m.item.id}
              disabled={props.disabled}
              onClick={() => props.onPick(m)}
            >
              {m.item.name}
              {m.row && (
                <small>
                  {' '}
                  last ₹{paiseToDecimal(m.row.unitPricePaise)} /{' '}
                  {sizedUnit(unitName(m.item, m.row.unitLevel), m.row.unitLevel, m.row.conv1)}
                </small>
              )}
            </button>
          ))}
        </div>
      )}
      {!card.item && !card.search.trim() && read.name && (
        <div class="bill-card-like">
          <button type="button" disabled={props.disabled} onClick={() => props.onName(read.name!)}>
            Find or add “{read.name}”
          </button>
        </div>
      )}
      {asksUnit(card) && (
        <p class="bill-read-ask">
          {(read.said ?? read).qty
            ? `${(read.said ?? read).qty} of what?`
            : 'Bought in which unit?'}{' '}
          Tap the unit below.
        </p>
      )}
      {card.item && !waitsForAnswer(card) && !card.qty.trim() && (
        <p class="bill-read-ask">
          {read.state === 'own'
            ? 'You said other figures: enter the quantity and rate below.'
            : !read.qty
              ? 'Quantity not clear: enter it below.'
              : read.otherUnit && unitChoices(card.item).length === 1
                ? 'The bill may count in another unit (dozen, carton): enter the quantity and rate below.'
                : 'Enter the quantity below.'}
        </p>
      )}
    </div>
  );
}
