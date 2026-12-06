import type { DerivedCost } from '../lib/purchaseCost';
import { rupees } from '../lib/money';

// Shows what the entered line total becomes once stored as a whole-paise unit cost. An inexact result is a
// visible choice (use the suggested cost, with its exact difference) and never added silently.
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
  return (
    <div role="group" aria-label="Cost cannot be stored exactly" data-testid="cost-derivation">
      <p class="alert">
        That total cannot be stored exactly. {rupees(derived.unitPaise)} per {unit} makes the line{' '}
        {rupees(derived.lineTotalPaise)}, {rupees(diff)} {derived.diffPaise < 0 ? 'less' : 'more'}{' '}
        than you entered.
      </p>
      <button type="button" onClick={() => onUse(derived.unitPaise)}>
        Use {rupees(derived.unitPaise)} per {unit}
      </button>
    </div>
  );
}
