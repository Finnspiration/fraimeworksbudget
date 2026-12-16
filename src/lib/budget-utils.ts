import { PL, type PLRow, YEAR, type BskatRate, type LiquidityConfig } from '@/data/budget-constants';
import { activeRepaymentPlan, gaeldMonthsOf, type RepaymentPlan } from './repayment-plan';
import { previousYearVatPaymentMonths, vatQuarters } from './vat-schedule';

export interface PLValues {
  r: number[];
  b: number[];
}

export function isEconomicSource(source?: string | null): boolean {
  return source === 'economic' || source === 'economic_draft';
}

function netBelob(belob: number, moms: string | null, source?: string | null): number {
  if (isEconomicSource(source)) return Number(belob);
  return moms === 'I25' || moms === 'U25' ? belob / 1.25 : Number(belob);
}

/**
 * Build the set of revenue accounts from the PL structure:
 * all 'acct' rows appearing before the first 'total' row (the Omsætning section)
 * plus explicit "other income" accounts (renteindtægter, ekstraordinære indtægter).
 */
export function getRevenueAccounts(plRows: PLRow[]): Set<number> {
  const set = new Set<number>([4310, 4360, 4610]);
  for (const row of plRows) {
    if (row.t === 'total') break;
    if (row.t === 'acct' && typeof row.nr === 'number') set.add(row.nr);
  }
  return set;
}

/**
 * Resolve effective moms code for a transaction.
 * Priority: 1) tx.moms  2) account PLRow.moms  3) infer from account label
 */
export function resolveEffectiveMoms(
  txMoms: string | null | undefined,
  konto: number,
  plRows: PLRow[]
): string | null {
  if (txMoms) return txMoms;
  const acct = plRows.find(r => (r.t === 'acct' || r.t === 'bal') && r.nr === konto);
  if (acct?.moms) return acct.moms;
  if (acct?.lbl) {
    const lbl = acct.lbl.toLowerCase();
    if (lbl.includes('u/moms') || lbl.includes('u.moms') || lbl.includes('uden moms')) {
      return null;
    }
    if (lbl.includes('m/moms') || lbl.includes('m. moms')) {
      // Revenue accounts use U25 (salgsmoms), all other accounts use I25 (købsmoms).
      // Revenue is identified positionally from the PL structure, not by account number range.
      return getRevenueAccounts(plRows).has(konto) ? 'U25' : 'I25';
    }
  }
  return null;
}

export function computeRealized(
  txns: { dato: string; konto: number; belob: number; moms: string | null; source?: string | null }[],
  year: number = YEAR,
  plRows: PLRow[] = PL
): Record<string, number> {
  const r: Record<string, number> = {};
  txns.forEach(tx => {
    if (!tx.dato) return;
    const d = new Date(tx.dato);
    if (isNaN(d.getTime()) || d.getFullYear() !== year) return;
    const m = d.getMonth() + 1;
    const effectiveMoms = resolveEffectiveMoms(tx.moms, tx.konto, plRows);
    const net = netBelob(tx.belob, effectiveMoms, tx.source);
    const key = `${tx.konto}-${m}`;
    r[key] = (r[key] || 0) - net;
  });
  return r;
}

export function computePL(realized: Record<string, number>, budget: Record<number, number[]>, plRows: PLRow[] = PL): Record<string | number, PLValues> {
  const vals: Record<string | number, PLValues> = {};
  plRows.filter(x => x.t === 'acct' || x.t === 'bal').forEach(x => {
    vals[x.nr!] = {
      r: Array.from({ length: 12 }, (_, i) => realized[`${x.nr}-${i + 1}`] || 0),
      b: Array.from({ length: 12 }, (_, i) => (budget[x.nr!] ? budget[x.nr!][i] : 0) || 0),
    };
  });
  plRows.filter(x => ['total', 'res', 'final'].includes(x.t)).forEach(x => {
    const r = new Array(12).fill(0);
    const b = new Array(12).fill(0);
    x.sum!.split('+').forEach(p => {
      p = p.trim();
      if (p.startsWith('range:')) {
        const [start, end] = p.slice(6).split('-').map(Number);
        plRows.filter(a => a.t === 'acct' && a.nr! >= start && a.nr! <= end).forEach(a => {
          vals[a.nr!]?.r.forEach((v, i) => r[i] += v);
          vals[a.nr!]?.b.forEach((v, i) => b[i] += v);
        });
      } else if (p.startsWith('grp:')) {
        const g = p.slice(4);
        plRows.filter(a => a.t === 'acct' && a.grp === g).forEach(a => {
          vals[a.nr!]?.r.forEach((v, i) => r[i] += v);
          vals[a.nr!]?.b.forEach((v, i) => b[i] += v);
        });
      } else if (p.startsWith('id:')) {
        const id = p.slice(3);
        if (vals[id]) {
          vals[id].r.forEach((v, i) => r[i] += v);
          vals[id].b.forEach((v, i) => b[i] += v);
        }
      }
    });
    vals[x.id!] = { r, b };
  });
  return vals;
}

export function computeDynamicBudget(realized: Record<string, number>, nReal: number, plRows: PLRow[] = PL): Record<number, number[]> {
  const dynBudget: Record<number, number[]> = {};
  plRows.filter(x => x.t === 'acct' || x.t === 'bal').forEach(x => {
    const nr = x.nr!;
    const rArr = Array.from({ length: 12 }, (_, i) => realized[`${nr}-${i + 1}`] || 0);
    const avg = nReal > 0 ? rArr.slice(0, nReal).reduce((a, b) => a + b, 0) / nReal : 0;
    dynBudget[nr] = Array.from({ length: 12 }, (_, i) => i < nReal ? rArr[i] : avg);
  });
  return dynBudget;
}

export function fmt(n: number | null | undefined): string {
  if (n === 0 || n == null || isNaN(n)) return '–';
  return new Intl.NumberFormat('da-DK', { maximumFractionDigits: 0 }).format(Math.round(n));
}

/**
 * Shared helper: compute netto, moms, and brutto for a transaction.
 * For imported txns (belob is brutto when moms applies): returns netto = belob/1.25
 * For manual pipeline jobs (belob is already netto): use getJobAmounts instead
 */
export function getTxnAmounts(
  belob: number,
  txMoms: string | null | undefined,
  konto: number,
  plRows: PLRow[],
  source?: string | null
): { netto: number; momsBeloeb: number; brutto: number; momsCode: string | null } {
  const isPLAcct = plRows.some(r => r.t === 'acct' && r.nr === konto);
  const momsCode = isEconomicSource(source) && !isPLAcct ? null : resolveEffectiveMoms(txMoms?.trim(), konto, plRows);
  const hasMoms = momsCode === 'U25' || momsCode === 'I25';
  const absBelob = Math.abs(belob);
  if (isEconomicSource(source)) {
    const netto = absBelob;
    const momsBeloeb = hasMoms ? netto * 0.25 : 0;
    return { netto, momsBeloeb, brutto: netto + momsBeloeb, momsCode };
  }
  const netto = hasMoms ? absBelob / 1.25 : absBelob;
  const momsBeloeb = hasMoms ? absBelob - netto : 0;
  return { netto, momsBeloeb, brutto: absBelob, momsCode };
}

/**
 * For manual pipeline jobs where amount is already ekskl. moms
 */
export function getJobAmounts(
  amount: number,
  konto: number,
  plRows: PLRow[]
): { netto: number; momsBeloeb: number; brutto: number; momsCode: string | null } {
  const momsCode = resolveEffectiveMoms(null, konto, plRows);
  const hasMoms = momsCode === 'U25' || momsCode === 'I25';
  const netto = Math.abs(amount);
  const momsBeloeb = hasMoms ? netto * 0.25 : 0;
  const brutto = netto + momsBeloeb;
  return { netto, momsBeloeb, brutto, momsCode };
}

export function fmtDec(n: number | null | undefined): string {
  if (n == null || isNaN(n)) return '–';
  return new Intl.NumberFormat('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

export function sumArr(arr: number[], from = 0, to = 11): number {
  return arr.slice(from, to + 1).reduce((a, b) => a + b, 0);
}

/**
 * Tokenize a string into lowercase words for comparison.
 */
function tokenize(s: string): string[] {
  return (s || '').toLowerCase().replace(/[^a-zæøå0-9]/gi, ' ').split(/\s+/).filter(t => t.length > 1);
}

/**
 * Compute token overlap ratio (0–1) between two strings.
 */
export function tokenOverlap(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = new Set(tokenize(b));
  if (ta.length === 0 || tb.size === 0) return 0;
  const matches = ta.filter(t => tb.has(t)).length;
  return matches / Math.max(ta.length, tb.size);
}

/**
 * Compute a match score between a future expense and a transaction.
 * Returns 0 if konto doesn't match (hard requirement).
 */
export function computeMatchScore(
  expense: { konto: number; belob: number; dato: string; tekst: string },
  txn: { konto: number; belob: number; dato: string; tekst: string }
): number {
  // Hard requirement: same account
  if (expense.konto !== txn.konto) return 0;

  let score = 0;

  // Amount scoring (compare absolute values)
  const expAbs = Math.abs(expense.belob);
  const txnAbs = Math.abs(txn.belob);
  const maxAbs = Math.max(expAbs, txnAbs, 1);
  const pctDiff = Math.abs(expAbs - txnAbs) / maxAbs;
  if (pctDiff <= 0.005 || Math.abs(expAbs - txnAbs) <= 1) score += 50;
  else if (pctDiff <= 0.05) score += 30;
  else if (pctDiff <= 0.15) score += 10;

  // Date proximity scoring
  if (expense.dato && txn.dato) {
    const expDate = new Date(expense.dato);
    const txnDate = new Date(txn.dato);
    const diffDays = Math.abs(expDate.getTime() - txnDate.getTime()) / (1000 * 60 * 60 * 24);
    if (diffDays <= 0.5) score += 30;
    else if (diffDays <= 7) score += 20;
    else if (diffDays <= 30) score += 10;
    else score += 5;
  }

  // Text similarity bonus (up to 20 points)
  const overlap = tokenOverlap(expense.tekst, txn.tekst);
  score += Math.round(overlap * 20);

  return score;
}

// ─── Moms per month helpers (shared by SkatTab + ResultatTab) ──────

export function computeBudgetMomsPerMonth(
  pl: Record<string | number, PLValues>,
  plRows: PLRow[]
): { salgs: number[]; kob: number[] } {
  const salgs = new Array(12).fill(0);
  const kob = new Array(12).fill(0);
  plRows.forEach(r => {
    if (r.t !== 'acct' || r.nr == null) return;
    const eff = resolveEffectiveMoms(null, r.nr, plRows);
    if (eff !== 'U25' && eff !== 'I25') return;
    const row = pl[r.nr] as PLValues | undefined;
    if (!row) return;
    for (let i = 0; i < 12; i++) {
      const m = Math.abs(row.b[i]) * 0.25;
      if (eff === 'U25') salgs[i] += m;
      else kob[i] += m;
    }
  });
  return { salgs, kob };
}

export function computeRealMomsPerMonth(
  txns: { dato: string; konto: number; belob: number; moms: string | null; source?: string | null }[],
  plRows: PLRow[],
  year: number = YEAR
): { salgs: number[]; kob: number[] } {
  const salgs = new Array(12).fill(0);
  const kob = new Array(12).fill(0);
  const plAcctSet = new Set(plRows.filter(r => r.t === 'acct' && r.nr != null).map(r => r.nr!));
  txns.forEach(tx => {
    if (!tx.dato) return;
    const d = new Date(tx.dato);
    if (isNaN(d.getTime()) || d.getFullYear() !== year) return;
    if (isEconomicSource(tx.source) && !plAcctSet.has(tx.konto)) return;
    const eff = resolveEffectiveMoms(tx.moms, tx.konto, plRows);
    if (eff !== 'U25' && eff !== 'I25') return;
    const m = d.getMonth();
    const val = isEconomicSource(tx.source)
      ? Math.abs(Number(tx.belob)) * 0.25
      : Math.abs(Number(tx.belob)) / 5;
    if (eff === 'U25') salgs[m] += val;
    else kob[m] += val;
  });
  return { salgs, kob };
}

export const MOMS_BALANCE_ACCOUNTS = new Set([6902, 6903, 6906, 6907, 6917]);

/**
 * Compute realized "moms skyldig" directly from the balance of the e-conomic VAT accounts
 * (6902, 6903, 6906, 6907, 6917) when present. Credit (negative) = owed to Skat, so we negate.
 */
export function computeEconomicMomsSkyldig(
  txns: { dato: string; konto: number; belob: number; source?: string | null }[],
  year: number = YEAR,
  /** Only months before this index count, so budgeted VAT for later months is not added on top. */
  monthsBefore: number = 12
): number | null {
  let found = false;
  let sum = 0;
  for (const tx of txns) {
    if (!isEconomicSource(tx.source) || !MOMS_BALANCE_ACCOUNTS.has(tx.konto)) continue;
    if (!tx.dato) continue;
    const d = new Date(tx.dato);
    if (isNaN(d.getTime()) || d.getFullYear() !== year || d.getMonth() >= monthsBefore) continue;
    sum += Number(tx.belob);
    found = true;
  }
  return found ? -sum : null;
}

/**
 * Compute the liquidity & debt section rows (moms, B-skat, Gældsstyrelsen, driftskonto).
 * Returns rows with the same shape as PLValues rows.
 */
export interface LiquidityRow {
  id: string;
  label: string;
  r: number[];
  b: number[];
  /** Hybrid projected series (only set for saldo rows like liq_drift):
   *  realized cashflows for i < nReal, budget cashflows for i >= nReal, accumulated. */
  proj?: number[];
  /** Monthly cash movements behind `proj` (only on liq_drift); together they sum to proj[11] - primo. */
  parts?: CashParts;
  /** true = high value is bad (debt/outflow); false = balance/asset */
  invertColor?: boolean;
}

/** Bank movement per month split by cause. Months before nReal sit in `realized`; the rest in the forecast parts. */
export interface CashParts {
  realized: number[]; result: number[]; vat: number[]; tax: number[]; debt: number[];
  /** `debt` split by creditor (each negative); they sum to `debt`. */
  debtVat?: number[]; debtBskat?: number[]; debtGaeld?: number[];
}

export function computeLiquiditySection(params: {
  pl: Record<string | number, PLValues>;
  plRows: PLRow[];
  txns: { dato: string; konto: number; belob: number; moms: string | null; source?: string }[];
  momsBetalt: number[];
  bskat: BskatRate[];
  andenGeld: number;
  config: LiquidityConfig;
  nReal: number;
  budgetMomsPayments?: number[];
  projectedMomsPayments?: number[];
  repaymentPlan?: RepaymentPlan;
  year?: number;
}): LiquidityRow[] {
  const { pl, plRows, txns, momsBetalt, bskat, andenGeld, config, nReal, year = YEAR } = params;
  const repayment = activeRepaymentPlan(params.repaymentPlan, year);
  const priorBskat = repayment?.bskatMonths ?? Array<number>(12).fill(0);
  const priorVat = repayment?.vatMonths ?? Array<number>(12).fill(0);
  const priorGaeld = repayment ? gaeldMonthsOf(repayment) : Array<number>(12).fill(0);

  const budgetMoms = computeBudgetMomsPerMonth(pl, plRows);
  const realMoms = computeRealMomsPerMonth(txns, plRows, year);

  // Moms betalt — budget: place each quarter in its actual due month; Q4 can fall next year.
  const momsBetaltBudget = new Array(12).fill(0);
  vatQuarters(year).forEach(q => {
    if (q.paymentYear === year) momsBetaltBudget[q.paymentMonth] = Number(momsBetalt[q.id - 1] || 0);
  });
  if (params.budgetMomsPayments) params.budgetMomsPayments.forEach((v,m) => { momsBetaltBudget[m] = v; });
  const repaymentVatMonths = previousYearVatPaymentMonths(year);
  if (repayment) repaymentVatMonths.forEach(m => { momsBetaltBudget[m] = 0; });

  // Moms betalt — realized: transactions on momsAfregningKonti, with fallback to
  // the quarterly amounts in their due months. Fallback is only used in months without
  // transactions on momsAfregningKonti, to avoid double-counting the same payment.
  // e-conomic books a payment as a debit (positive) on the liability account; the settlement
  // posting that moves the owed amount onto it is a credit and is not a payment.
  const paidAmount = (tx: { belob: number; source?: string }) => isEconomicSource(tx.source) ? Math.max(0, Number(tx.belob)) : Math.abs(Number(tx.belob));
  const momsBetaltReal = new Array(12).fill(0);
  const momsHasTx = new Array(12).fill(false);
  const momsSet = new Set(config.momsAfregningKonti || []);
  if (momsSet.size) {
    txns.forEach(tx => {
      if (!tx.dato || !momsSet.has(tx.konto)) return;
      const d = new Date(tx.dato);
      if (isNaN(d.getTime()) || d.getFullYear() !== year) return;
      const m = d.getMonth();
      const val = paidAmount(tx);
      if (!val) return;
      momsBetaltReal[m] += val;
      momsHasTx[m] = true;
    });
  }
  // Fallback pr. kvartal; quarters due next year are excluded from this year's payments.
  const momsBetaltFallback: Array<[number, number]> = vatQuarters(year)
    .filter(q => q.paymentYear === year)
    .map(q => [q.paymentMonth, Number(momsBetalt[q.id - 1] || 0)]);
  momsBetaltFallback.forEach(([m, val]) => {
    if (val > 0 && !momsHasTx[m]) momsBetaltReal[m] += val;
  });

  // B-skat — budget: place belob at forfald month (parse DD-MM-YYYY, only current YEAR)
  const bskatBudget = new Array(12).fill(0);
  bskat.forEach(r => {
    const parts = (r.forfald || '').split('-');
    if (parts.length !== 3) return;
    const [dd, mm, yy] = parts.map(Number);
    if (yy !== year || !mm) return;
    bskatBudget[mm - 1] += Number(r.belob || 0);
  });

  // B-skat — realized: combine transactions on bskatKonti AND rates marked as betalt
  // (via betaltDato/betalt). Skip a rate in a month if a transaction in the same month
  // already matches the rate's betalt-beløb within 1 kr (avoids double-counting).
  const bskatReal = new Array(12).fill(0);
  const bskatSet = new Set(config.bskatKonti || []);
  const bskatTxByMonth: number[][] = Array.from({ length: 12 }, () => []);
  if (bskatSet.size) {
    txns.forEach(tx => {
      if (!tx.dato || !bskatSet.has(tx.konto)) return;
      const d = new Date(tx.dato);
      if (isNaN(d.getTime()) || d.getFullYear() !== year) return;
      const m = d.getMonth();
      const val = paidAmount(tx);
      if (!val) return;
      bskatReal[m] += val;
      bskatTxByMonth[m].push(val);
    });
  }
  bskat.forEach(r => {
    if (!r.betaltDato) return;
    const d = new Date(r.betaltDato);
    if (isNaN(d.getTime()) || d.getFullYear() !== year) return;
    const val = Number(r.betalt || 0);
    if (!val) return;
    const m = d.getMonth();
    const matchIdx = bskatTxByMonth[m].findIndex(t => Math.abs(t - val) <= 1);
    if (matchIdx >= 0) {
      bskatTxByMonth[m].splice(matchIdx, 1);
      return;
    }
    bskatReal[m] += val;
  });

  // Gældsstyrelsen — budget: an active repayment plan spreads the debt over its months;
  // without one the total falls in December as a single lump-sum surrogate.
  const andenGeldBudget = new Array(12).fill(0);
  if (!repayment) andenGeldBudget[11] = Number(andenGeld || 0);

  // Gældsstyrelsen — realized: transactions on andenGeldKonti
  const andenGeldReal = new Array(12).fill(0);
  const andenGeldSet = new Set(config.andenGeldKonti || []);
  if (andenGeldSet.size) {
    txns.forEach(tx => {
      if (!tx.dato || !andenGeldSet.has(tx.konto)) return;
      const d = new Date(tx.dato);
      if (isNaN(d.getTime()) || d.getFullYear() !== year) return;
      andenGeldReal[d.getMonth()] += Math.abs(Number(tx.belob));
    });
  }

  // Netto moms (skyldig)
  const nettoMomsR = realMoms.salgs.map((s, i) => s - realMoms.kob[i]);
  const nettoMomsB = budgetMoms.salgs.map((s, i) => s - budgetMoms.kob[i]);

  // Driftskonto saldo (ultimo) — cashflow formula for both r and b.
  // Realized saldo runs over all months with any realized activity (not gated by nReal),
  // so real transactions after nReal still count.
  // When e-conomic bank postings exist on driftskontoKonti, use actual cash movements
  // on those bank accounts (payment dates, no double counting) instead of accrual P&L.
  const driftSet = new Set(config.driftskontoKonti ?? []);
  const useActualBankPostings = driftSet.size > 0 && txns.some(tx => isEconomicSource(tx.source) && driftSet.has(tx.konto));
  const bankFlowReal = new Array(12).fill(0);
  if (useActualBankPostings) {
    txns.forEach(tx => {
      if (!tx.dato || !driftSet.has(tx.konto)) return;
      const d = new Date(tx.dato);
      if (isNaN(d.getTime()) || d.getFullYear() !== year) return;
      bankFlowReal[d.getMonth()] += Number(tx.belob);
    });
  }

  const resRow = pl['res'] as PLValues | undefined;
  const driftR = new Array(12).fill(0);
  const driftB = new Array(12).fill(0);
  const driftProj = new Array(12).fill(0);
  const zeros = () => new Array<number>(12).fill(0);
  const parts: CashParts = { realized: zeros(), result: zeros(), vat: zeros(), tax: zeros(), debt: zeros(), debtVat: zeros(), debtBskat: zeros(), debtGaeld: zeros() };
  let accR = Number(config.primoSaldo || 0);
  let accB = Number(config.primoSaldo || 0);
  let accP = Number(config.primoSaldo || 0);
  for (let i = 0; i < 12; i++) {
    const cfR = useActualBankPostings
      ? bankFlowReal[i]
      : (resRow?.r[i] || 0) + realMoms.salgs[i] - realMoms.kob[i]
        - momsBetaltReal[i] - bskatReal[i] - andenGeldReal[i];
    const cfB = (resRow?.b[i] || 0) + budgetMoms.salgs[i] - budgetMoms.kob[i]
      - momsBetaltBudget[i] - bskatBudget[i] - andenGeldBudget[i] - priorBskat[i] - priorVat[i] - priorGaeld[i];
    accR += cfR;
    accB += cfB;
    const cfP = params.projectedMomsPayments ? cfB + momsBetaltBudget[i] - (repayment && repaymentVatMonths.includes(i) ? 0 : (params.projectedMomsPayments[i] || 0)) : cfB;
    accP += i < nReal ? cfR : cfP;
    if (i < nReal) parts.realized[i] = cfR;
    else {
      parts.result[i] = resRow?.b[i] || 0;
      parts.tax[i] = -bskatBudget[i];
      parts.debtVat[i] = -priorVat[i];
      parts.debtBskat[i] = -priorBskat[i];
      parts.debtGaeld[i] = -(andenGeldBudget[i] + priorGaeld[i]);
      parts.debt[i] = parts.debtVat[i] + parts.debtBskat[i] + parts.debtGaeld[i];
      // VAT collected minus VAT paid: the remainder of the forecast movement, so the parts always add up.
      parts.vat[i] = cfP - parts.result[i] - parts.tax[i] - parts.debt[i];
    }
    driftR[i] = accR;
    driftB[i] = accB;
    driftProj[i] = accP;
  }

  return [
    { id: 'liq_salgsmoms', label: 'Salgsmoms', r: realMoms.salgs, b: budgetMoms.salgs, invertColor: true },
    { id: 'liq_kobsmoms', label: 'Købsmoms', r: realMoms.kob, b: budgetMoms.kob, invertColor: true },
    { id: 'liq_nettomoms', label: 'Netto moms (skyldig)', r: nettoMomsR, b: nettoMomsB, invertColor: true },
    { id: 'liq_moms_betalt', label: 'Moms betalt til Skat', r: momsBetaltReal, b: momsBetaltBudget, invertColor: true },
    { id: 'liq_bskat', label: 'B-skat / Aconto skat', r: bskatReal, b: bskatBudget, invertColor: true },
    { id: 'liq_andengeld', label: 'Gældsstyrelsen', r: andenGeldReal, b: andenGeldBudget, invertColor: true },
    ...(repayment ? [
      {id:'liq_prior_bskat', label:`Afdrag B-skat fra ${repayment.sourceYear} (plan)`, r:Array<number>(12).fill(0), b:priorBskat, invertColor:true},
      {id:'liq_prior_vat', label:`Afdrag moms fra ${repayment.sourceYear} (plan)`, r:Array<number>(12).fill(0), b:priorVat, invertColor:true},
      {id:'liq_prior_gaeld', label:'Afdrag Gældsstyrelsen (plan)', r:Array<number>(12).fill(0), b:priorGaeld, invertColor:true},
    ] : []),
    { id: 'liq_drift', label: 'Driftskonto (saldo ultimo)', r: driftR, b: driftB, proj: driftProj, parts, invertColor: false },
  ];
}
