import type { PLRow, Transaction } from '@/data/budget-constants';
import { isEconomicSource } from '@/lib/budget-utils';

export type CostMethod = 'abonnement' | 'som2026' | 'fast' | 'pct_omsaetning' | 'fravalgt';
export type BudgetScenario = 'forsigtig' | 'forventet' | 'ambitiøs';
export type EntrySource = 'manuel' | 'driver' | 'opgave' | 'abonnement' | 'loen' | 'regel';

export interface BudgetGuideSettings {
  newCountPct: Record<BudgetScenario, number>;
  sentOfferProb: Record<BudgetScenario, number>;
  bufferKr: number;
  priceIncreasePct: number;
  seasonWeights: number[];
}

export const DEFAULT_BUDGET_SETTINGS: BudgetGuideSettings = {
  newCountPct: { forsigtig: 70, forventet: 100, ambitiøs: 130 },
  sentOfferProb: { forsigtig: 30, forventet: 50, ambitiøs: 70 },
  bufferKr: 50000,
  priceIncreasePct: 0,
  seasonWeights: [1, 1, 1, 1, 1, 1, 0.5, 1, 1, 1, 1, 0.5],
};

export interface CostRule {
  id?: string;
  year: number;
  budget_id?: string | null;
  konto: number;
  method: CostMethod;
  params: { monthly?: number[]; pct?: number };
  excluded_entry_ids: number[];
  note?: string | null;
}

export interface SalaryRule {
  id?: string;
  year: number;
  budget_id?: string | null;
  person: string;
  konto: number;
  monthly_amount: number;
  from_month: number;
  to_month: number;
}

export interface GuideEntry {
  konto: number;
  month_index: number;
  amount: number;
  source: EntrySource;
  overridden: boolean;
}

export interface FutureExpenseLite {
  konto: number;
  dato: string;
  belob: number;
  moms: string | null;
}

export interface OneOffCandidate {
  id: number;
  dato: string;
  tekst: string;
  belob: number;
}

function getYear(dato?: string | null): number | null {
  if (!dato) return null;
  const d = new Date(dato);
  return isNaN(d.getTime()) ? null : d.getFullYear();
}

function getMonthIndex(dato?: string | null): number | null {
  if (!dato) return null;
  const d = new Date(dato);
  return isNaN(d.getTime()) ? null : d.getMonth();
}

/** Return 2026 e-conomic postings (booked + draft) for a specific account. */
export function get2026EconomicPostings(txns: Transaction[], konto: number): Transaction[] {
  return txns.filter(
    t => t.konto === konto && isEconomicSource(t.source) && getYear(t.dato) === 2026
  );
}

/** Detect one-off postings on an account: >= 2,000 kr and >= 50% of the account's 2026 total. */
export function detectOneOffs(postings: Transaction[]): OneOffCandidate[] {
  const total = postings.reduce((s, t) => s + Math.abs(Number(t.belob)), 0);
  if (total <= 0) return [];
  return postings
    .filter(t => {
      const abs = Math.abs(Number(t.belob));
      return abs >= 2000 && abs >= 0.5 * total;
    })
    .map(t => ({ id: t.id, dato: t.dato, tekst: t.tekst, belob: Math.abs(Number(t.belob)) }));
}

/** Compute 2026 average per month over months that have data, excluding excludedIds. */
export function compute2026MonthlyAverage(postings: Transaction[], excludedIds: number[]): number {
  const excluded = new Set(excludedIds);
  const byMonth = new Map<number, number>();
  for (const t of postings) {
    if (excluded.has(t.id)) continue;
    const m = getMonthIndex(t.dato);
    if (m == null) continue;
    byMonth.set(m, (byMonth.get(m) || 0) + Number(t.belob));
  }
  if (byMonth.size === 0) return 0;
  let sum = 0;
  for (const v of byMonth.values()) sum += v;
  return Math.max(0, sum / byMonth.size);
}

/** Propose initial cost rules for a target year based on 2026 actuals, 2026 budget, and future_expenses. */
export function proposeCostRules(params: {
  year: number;
  plRows: PLRow[];
  txns: Transaction[];
  budget2026: Record<number, number[]>;
  futureExpenses: FutureExpenseLite[];
}): CostRule[] {
  const { year, plRows, txns, budget2026, futureExpenses } = params;

  // 2026 actual revenue (accounts 1001–1099, e-conomic net credit is negative so negate)
  const revenue2026 = txns
    .filter(t => isEconomicSource(t.source) && getYear(t.dato) === 2026 && t.konto >= 1001 && t.konto <= 1099)
    .reduce((s, t) => s - Number(t.belob), 0);

  // Group future_expenses by konto
  const feByKonto = new Map<number, FutureExpenseLite[]>();
  for (const fe of futureExpenses) {
    const list = feByKonto.get(fe.konto) || [];
    list.push(fe);
    feByKonto.set(fe.konto, list);
  }

  const rules: CostRule[] = [];
  for (const row of plRows) {
    if (row.t !== 'acct' || row.nr == null) continue;
    const nr = row.nr;
    // Exclude revenue 1001–1099 and salary 2210–2299
    if ((nr >= 1001 && nr <= 1099) || (nr >= 2210 && nr <= 2299)) continue;

    const postings = get2026EconomicPostings(txns, nr);
    const actual2026 = postings.reduce((s, t) => s + Number(t.belob), 0);
    const budArr = budget2026[nr] || [];
    const hasBudget2026 = budArr.some(v => v !== 0);

    if (postings.length === 0 && !hasBudget2026) continue;

    const oneOffs = detectOneOffs(postings);
    const excluded_entry_ids = oneOffs.map(o => o.id);
    const feItems = feByKonto.get(nr) || [];

    // 1) Abonnement if recurring items (>=2) exist in future_expenses
    if (feItems.length >= 2) {
      const monthly = new Array(12).fill(0);
      for (const item of feItems) {
        const m = getMonthIndex(item.dato);
        if (m == null) continue;
        const net = item.moms === 'I25' ? Math.abs(Number(item.belob)) / 1.25 : Math.abs(Number(item.belob));
        monthly[m] = Number((monthly[m] + net).toFixed(2));
      }
      rules.push({ year, budget_id: null, konto: nr, method: 'abonnement', params: { monthly }, excluded_entry_ids });
      continue;
    }

    // 2) pct_omsaetning for direct costs 1300–1399
    if (nr >= 1300 && nr <= 1399) {
      const pct = revenue2026 > 0 ? Number(((Math.max(0, actual2026) / revenue2026) * 100).toFixed(2)) : 0;
      rules.push({ year, budget_id: null, konto: nr, method: 'pct_omsaetning', params: { pct }, excluded_entry_ids });
      continue;
    }

    // 3) som2026 for everything else
    rules.push({ year, budget_id: null, konto: nr, method: 'som2026', params: {}, excluded_entry_ids });
  }

  return rules;
}

/** Propose initial salary rows for Charlotte (2216) and Finn (2217) from 2026 booked months. */
export function proposeSalaries(year: number, txns: Transaction[]): SalaryRule[] {
  const defaults: Array<{ person: string; konto: number }> = [
    { person: 'Charlotte', konto: 2216 },
    { person: 'Finn', konto: 2217 },
  ];
  return defaults.map(({ person, konto }) => {
    const postings = get2026EconomicPostings(txns, konto);
    const avg = compute2026MonthlyAverage(postings, []);
    return {
      year,
      budget_id: null,
      person,
      konto,
      monthly_amount: Math.round(avg),
      from_month: 1,
      to_month: 12,
    };
  });
}

/** Compute the 12-month positive cost amounts for a single cost rule. */
export function computeCostRuleMonths(
  rule: CostRule,
  txns: Transaction[],
  priceIncreasePct: number,
  revenueByMonth: number[] = new Array(12).fill(0)
): number[] {
  if (rule.method === 'fravalgt') return new Array(12).fill(0);
  if (rule.method === 'abonnement' || rule.method === 'fast') {
    const arr = rule.params?.monthly || [];
    return Array.from({ length: 12 }, (_, i) => Math.abs(Number(arr[i] || 0)));
  }
  if (rule.method === 'pct_omsaetning') {
    const pct = Number(rule.params?.pct || 0) / 100;
    return Array.from({ length: 12 }, (_, i) => Math.abs((revenueByMonth[i] || 0) * pct));
  }
  // som2026
  const postings = get2026EconomicPostings(txns, rule.konto);
  const avg = compute2026MonthlyAverage(postings, rule.excluded_entry_ids || []);
  const monthly = Number((avg * (1 + priceIncreasePct / 100)).toFixed(2));
  return new Array(12).fill(monthly);
}

/**
 * Pure calculation: generate budget_entries from cost rules + salaries,
 * using negative sign convention for costs/salaries and preserving any overridden entries.
 */
export function computeGuideEntries(params: {
  costRules: CostRule[];
  salaries: SalaryRule[];
  txns: Transaction[];
  priceIncreasePct: number;
  revenueByMonth?: number[];
  existingEntries?: GuideEntry[];
}): GuideEntry[] {
  const {
    costRules,
    salaries,
    txns,
    priceIncreasePct,
    revenueByMonth = new Array(12).fill(0),
    existingEntries = [],
  } = params;

  const overriddenMap = new Map<string, GuideEntry>();
  for (const e of existingEntries) {
    if (e.overridden) overriddenMap.set(`${e.konto}:${e.month_index}`, e);
  }

  const resultMap = new Map<string, GuideEntry>();

  // 1) Cost rules
  for (const rule of costRules) {
    const months = computeCostRuleMonths(rule, txns, priceIncreasePct, revenueByMonth);
    const source: EntrySource = rule.method === 'abonnement' ? 'abonnement' : 'regel';
    months.forEach((val, m) => {
      const key = `${rule.konto}:${m}`;
      if (overriddenMap.has(key)) return;
      if (val !== 0) {
        resultMap.set(key, {
          konto: rule.konto,
          month_index: m,
          amount: -Math.abs(Number(val.toFixed(2))),
          source,
          overridden: false,
        });
      }
    });
  }

  // 2) Salaries (aggregate per konto + month)
  const salaryTotals = new Map<string, { konto: number; m: number; sum: number }>();
  for (const s of salaries) {
    const from = Math.max(1, Math.min(12, s.from_month));
    const to = Math.max(1, Math.min(12, s.to_month));
    for (let monthNum = from; monthNum <= to; monthNum++) {
      const m = monthNum - 1;
      const key = `${s.konto}:${m}`;
      const prev = salaryTotals.get(key) || { konto: s.konto, m, sum: 0 };
      prev.sum += Math.abs(Number(s.monthly_amount || 0));
      salaryTotals.set(key, prev);
    }
  }
  for (const [key, { konto, m, sum }] of salaryTotals) {
    if (overriddenMap.has(key)) continue;
    if (sum !== 0) {
      resultMap.set(key, {
        konto,
        month_index: m,
        amount: -Math.abs(Number(sum.toFixed(2))),
        source: 'loen',
        overridden: false,
      });
    }
  }

  // 3) Re-attach all overridden entries untouched
  for (const [key, entry] of overriddenMap) {
    resultMap.set(key, entry);
  }

  return Array.from(resultMap.values());
}