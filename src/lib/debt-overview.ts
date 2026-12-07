import type { BskatRate, PLRow } from '@/data/budget-constants';
import { computeBudgetMomsPerMonth, computeEconomicMomsSkyldig, computeRealMomsPerMonth, type PLValues } from './budget-utils';
import { projectedTaxBasis } from './budget-comparison';

type Txn = { dato: string; konto: number; belob: number; moms: string | null; source?: string | null };

/**
 * Owed VAT, tax and other debt for Overblik. Realised VAT covers months before nReal and budgeted
 * VAT the rest, so a month is never counted from both sources.
 */
export function computeDebtOverview(input: {
  pl: Record<string | number, PLValues>; plRows: PLRow[]; txns: Txn[]; year: number; nReal: number;
  momsBetalt: number[]; bskat: BskatRate[]; skatPct: number; andenGeld: number;
  ownerDrawKonti: readonly number[]; priorDebt?: number;
}) {
  const { pl, plRows, txns, year, nReal } = input;
  const bud = computeBudgetMomsPerMonth(pl, plRows);
  const budgetNet = bud.salgs.reduce((s, v, m) => s + (m >= nReal ? v - bud.kob[m] : 0), 0);
  const booked = computeEconomicMomsSkyldig(txns, year, nReal);
  let moms: number;
  if (booked !== null) moms = booked + budgetNet;
  else {
    const real = computeRealMomsPerMonth(txns, plRows, year);
    const realNet = real.salgs.reduce((s, v, m) => s + (m < nReal ? v - real.kob[m] : 0), 0);
    moms = realNet + budgetNet - input.momsBetalt.reduce((s, v) => s + Number(v || 0), 0);
  }
  const paid = input.bskat.reduce((s, r) => s + Number(r.betalt || 0), 0);
  const skat = Math.max(0, projectedTaxBasis(pl, nReal, input.ownerDrawKonti)) * input.skatPct / 100 - paid;
  const priorDebt = input.priorDebt ?? 0;
  return { moms: Math.round(moms), skat: Math.round(skat), andenGeld: Math.round(input.andenGeld), priorDebt: Math.round(priorDebt),
    total: Math.round(moms + skat + input.andenGeld + priorDebt) };
}
