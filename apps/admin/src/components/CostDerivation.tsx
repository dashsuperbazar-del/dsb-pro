import { closeEnough, type DerivedCost } from '../lib/purchaseCost';
import { rupees } from '../lib/money';

// Shows what the entered line total becomes once stored as a whole-paise unit cost. The typed total stands
// (owner, 23 Dec): the paise that no whole-paise cost can make are named here and go to the bill's rounding.
// Only a total far from any whole-paise cost still needs a choice.
export function CostDerivation({
  derived,
  onUse,
  unit = 'unit',
  small,
}: {
  derived: DerivedCost;
  /** Name of the unit the cost is entered in, e.g. "pack". */
  unit?: string;
  /** Smallest unit and how many of it one entered unit holds (shown when more than 1). */
  small?: { name: string; per: number };
  onUse: (unitPaise: number) => void;
}) {
  if (!derived.ok)
    return (
      <p class="muted" data-testid="cost-derivation">
        {derived.message}
      </p>
    );
  if (derived.exact)
    return (
      <p class="muted" data-testid="cost-derivation">
        = {rupees(derived.unitPaise)} per {unit}
        {small && small.per > 1
          ? ` · ${derived.unitPaise % small.per ? '≈' : ''}${rupees(Math.round(derived.unitPaise / small.per))} per ${small.name}`
          : ''}{' '}
        · item total {rupees(derived.lineTotalPaise)}
      </p>
    );
  const diff = Math.abs(derived.diffPaise);
  if (closeEnough(derived))
    return (
      <p class="muted" data-testid="cost-derivation">
        ≈ {rupees(derived.unitPaise)} per {unit}
        {small && small.per > 1
          ? ` · ≈${rupees(Math.round(derived.unitPaise / small.per))} per ${small.name}`
          : ''}{' '}
        · {rupees(diff)} goes to rounding
      </p>
    );
  return (
    <div role="group" aria-label="Cost cannot be stored exactly" data-testid="cost-derivation">
      <p class="alert">
        That total cannot be stored exactly. {rupees(derived.unitPaise)} per {unit} makes the line{' '}
        {rupees(derived.lineTotalPaise)}, {rupees(diff)} {derived.diffPaise < 0 ? 'less' : 'more'}{' '}
        than you entered.
      </p>
      {/* Never offers a cost of ₹0.00 for something that was paid for. */}
      {derived.unitPaise > 0 && (
        <button type="button" onClick={() => onUse(derived.unitPaise)}>
          Use {rupees(derived.unitPaise)} per {unit}
        </button>
      )}
    </div>
  );
}
