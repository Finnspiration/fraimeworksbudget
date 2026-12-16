import type { LiquidityRow } from './budget-utils';

/**
 * From 1 January balance to 31 December balance on the operating account, split by cause.
 * The company has no overdraft facility, so any month below zero is a shortfall.
 */
export interface CashBridge {
  opening: number;
  /** Booked bank movements in realised months (0 when no month is realised). */
  realized: number;
  /** Operating result in the forecast months. */
  result: number;
  /** Repayments on debt from earlier years, negative. */
  debt: number;
  /** `debt` split: VAT, B-skat and Gældsstyrelsen from earlier years (each negative). */
  debtVat: number;
  debtBskat: number;
  debtGaeld: number;
  /** B-skat for the year, negative. */
  tax: number;
  /** VAT collected minus VAT paid in the forecast months. */
  vat: number;
  change: number;
  closing: number;
  lowest: number;
  lowestMonth: number;
  /** First month not yet booked where the balance is below zero, -1 when it never is. */
  firstNegativeMonth: number;
  /** Largest amount missing during the year, 0 when the balance never goes below zero. */
  shortfall: number;
}

const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);

export function computeCashBridge(row: Pick<LiquidityRow, 'b' | 'proj' | 'parts'> | undefined, opening: number, nReal = 0): CashBridge | null {
  if (!row?.parts) return null;
  const all = row.proj ?? row.b;
  // Warn about the months still ahead; booked months are history. A fully booked year is judged as a whole.
  const from = nReal >= 12 ? 0 : Math.max(0, nReal);
  const series = all.slice(from);
  const p = row.parts;
  const realized = sum(p.realized), result = sum(p.result), debt = sum(p.debt), tax = sum(p.tax), vat = sum(p.vat);
  const debtVat = sum(p.debtVat ?? []), debtBskat = sum(p.debtBskat ?? []);
  const debtGaeld = debt - debtVat - debtBskat;
  const change = realized + result + debt + tax + vat;
  const lowest = Math.min(...series);
  return {
    opening, realized, result, debt, debtVat, debtBskat, debtGaeld, tax, vat, change, closing: opening + change,
    lowest, lowestMonth: from + series.indexOf(lowest),
    firstNegativeMonth: series.some(v => v < -0.5) ? from + series.findIndex(v => v < -0.5) : -1,
    shortfall: lowest < -0.5 ? -lowest : 0,
  };
}
