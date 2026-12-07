import type { PLRow, Transaction } from '@/data/budget-constants';
import { isEconomicSource } from '@/lib/budget-utils';

export type CostMethod = 'abonnement' | 'som2026' | 'fast' | 'pct_omsaetning' | 'fravalgt';
export type BudgetScenario = 'forsigtig' | 'forventet' | 'ambitiøs';
export type EntrySource = 'manuel' | 'driver' | 'opgave' | 'abonnement' | 'loen' | 'regel';
export type DriverType = 'indgang' | 'intensiv' | 'program' | 'coaching';
export type InvoicingPattern = 'start' | 'start_slut' | 'maanedlig';
export type KnownJobSource = 'pipeline' | 'tilbud';

export interface BudgetGuideSettings {
  newCountPct: Record<BudgetScenario, number>;
  sentOfferProb: Record<BudgetScenario, number>;
  bufferKr: number;
  priceIncreasePct: number;
  seasonWeights: number[];
  revenueTarget: number;
}

export const DEFAULT_BUDGET_SETTINGS: BudgetGuideSettings = {
  newCountPct: { forsigtig: 70, forventet: 100, ambitiøs: 130 },
  sentOfferProb: { forsigtig: 30, forventet: 50, ambitiøs: 70 },
  bufferKr: 50000,
  priceIncreasePct: 0,
  seasonWeights: [1, 1, 1, 1, 1, 1, 0.3, 1, 1, 1, 1, 0.5],
  revenueTarget: 0,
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
  /** 'netto' = fixed monthly private draw (not deductible); 'brutto' = fixed gross salary via payroll (deductible);
   *  'pct_over' = pct % of the month's net revenue above threshold (a subcontractor invoicing with VAT). 'fast' is legacy. */
  method?: SalaryMethod;
  pct?: number;
  threshold?: number;
}

export type SalaryMethod = 'fast' | 'netto' | 'brutto' | 'pct_over';
export type SalaryType = 'netto' | 'brutto' | 'pct_over';

/** The row's payment type; legacy 'fast' rows read as a private draw on 2216 and as gross salary elsewhere. */
export function salaryType(s: Pick<SalaryRule, 'method' | 'konto'>): SalaryType {
  if (s.method === 'pct_over' || s.method === 'netto' || s.method === 'brutto') return s.method;
  return s.konto === 2216 ? 'netto' : 'brutto';
}

/** Monthly cost (positive, net of VAT) for one salary row given the scenario's monthly revenue. */
export function computeSalaryMonths(s: SalaryRule, revenueByMonth: number[] = []): number[] {
  const out = new Array(12).fill(0);
  const from = Math.max(1, Math.min(12, s.from_month));
  const to = Math.max(1, Math.min(12, s.to_month));
  for (let monthNum = from; monthNum <= to; monthNum++) {
    const m = monthNum - 1;
    out[m] = s.method === 'pct_over'
      ? Math.max(0, Number(revenueByMonth[m] || 0) - Number(s.threshold || 0)) * Number(s.pct || 0) / 100
      : Math.abs(Number(s.monthly_amount || 0));
  }
  return out;
}

export interface BudgetDriver {
  id?: string;
  year: number;
  budget_id?: string | null;
  type: DriverType;
  count: number;
  price: number;
  invoicing: InvoicingPattern;
  duration_months: number;
  konto: number;
  note?: string | null;
}

export interface KnownJobMonth {
  m: number;
  share: number;
}

export interface KnownJob {
  id?: string;
  year: number;
  budget_id?: string | null;
  source: KnownJobSource;
  source_id: string;
  title: string;
  amount: number;
  probability: number | null;
  months: KnownJobMonth[];
  included: boolean;
  konto: number;
  customer_name?: string | null;
  linked_offer_id?: string | null;
  offer_status?: 'sendt' | 'accepteret' | null;
  offer_scope?: 'indgang' | 'intensiv' | 'program' | null;
  missing_from_feed?: boolean;
  needs_month?: boolean;
}

export interface DriverRevenueResult {
  monthly: number[];
  carryOver: number;
  fullAmount: number;
  adjustedCount: number;
}

export interface RevenuePlan {
  totalByMonth: number[];
  driverByKonto: Record<number, number[]>;
  knownByKonto: Record<number, number[]>;
  driverResults: Map<string, DriverRevenueResult>;
  knownJobsTotal: number;
  newEngagementsTotal: number;
  carryOver: number;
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

const emptyMonths = () => new Array<number>(12).fill(0);
const round2 = (value: number) => Number(value.toFixed(2));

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

  const revenue2026 = txns
    .filter(t => isEconomicSource(t.source) && getYear(t.dato) === 2026 && t.konto >= 1001 && t.konto <= 1099)
    .reduce((s, t) => s - Number(t.belob), 0);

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
    if ((nr >= 1001 && nr <= 1099) || (nr >= 2210 && nr <= 2299)) continue;

    const postings = get2026EconomicPostings(txns, nr);
    const actual2026 = postings.reduce((s, t) => s + Number(t.belob), 0);
    const budArr = budget2026[nr] || [];
    const hasBudget2026 = budArr.some(v => v !== 0);

    if (postings.length === 0 && !hasBudget2026) continue;

    const oneOffs = detectOneOffs(postings);
    const excluded_entry_ids = oneOffs.map(o => o.id);
    const feItems = feByKonto.get(nr) || [];

    if (feItems.length >= 2) {
      const monthly = emptyMonths();
      for (const item of feItems) {
        const m = getMonthIndex(item.dato);
        if (m == null) continue;
        const net = item.moms === 'I25' ? Math.abs(Number(item.belob)) / 1.25 : Math.abs(Number(item.belob));
        monthly[m] = round2(monthly[m] + net);
      }
      rules.push({ year, budget_id: null, konto: nr, method: 'abonnement', params: { monthly }, excluded_entry_ids });
      continue;
    }

    if (nr >= 1300 && nr <= 1399) {
      const pct = revenue2026 > 0 ? round2((Math.max(0, actual2026) / revenue2026) * 100) : 0;
      rules.push({ year, budget_id: null, konto: nr, method: 'pct_omsaetning', params: { pct }, excluded_entry_ids });
      continue;
    }

    rules.push({ year, budget_id: null, konto: nr, method: 'som2026', params: {}, excluded_entry_ids });
  }

  return rules;
}

/** Propose initial salary rows for Charlotte (2216) and Finn (2217) from 2026 booked months. */
export function proposeSalaries(year: number, txns: Transaction[]): SalaryRule[] {
  const defaults: Array<{ person: string; konto: number; method: SalaryMethod }> = [
    { person: 'Charlotte', konto: 2216, method: 'netto' },
    { person: 'Finn', konto: 2217, method: 'brutto' },
  ];
  return defaults.map(({ person, konto, method }) => {
    const postings = get2026EconomicPostings(txns, konto);
    const avg = compute2026MonthlyAverage(postings, []);
    return {
      year,
      budget_id: null,
      person,
      konto,
      method,
      monthly_amount: Math.round(avg),
      from_month: 1,
      to_month: 12,
    };
  });
}

/** The four shared engagement drivers used when a budget year is opened. */
export function proposeDrivers(year: number): BudgetDriver[] {
  const defaults: Array<Pick<BudgetDriver, 'type' | 'invoicing' | 'konto'>> = [
    { type: 'indgang', invoicing: 'start', konto: 1010 },
    { type: 'intensiv', invoicing: 'start_slut', konto: 1010 },
    { type: 'program', invoicing: 'maanedlig', konto: 1010 },
    { type: 'coaching', invoicing: 'maanedlig', konto: 1050 },
  ];
  return defaults.map(d => ({
    ...d,
    year,
    budget_id: null,
    count: 0,
    price: 0,
    duration_months: 1,
  }));
}

/** Compute the 12-month positive cost amounts for a single cost rule. */
export function computeCostRuleMonths(
  rule: CostRule,
  txns: Transaction[],
  priceIncreasePct: number,
  revenueByMonth: number[] = emptyMonths()
): number[] {
  if (rule.method === 'fravalgt') return emptyMonths();
  if (rule.method === 'abonnement' || rule.method === 'fast') {
    const arr = rule.params?.monthly || [];
    return Array.from({ length: 12 }, (_, i) => Math.abs(Number(arr[i] || 0)));
  }
  if (rule.method === 'pct_omsaetning') {
    const pct = Number(rule.params?.pct || 0) / 100;
    return Array.from({ length: 12 }, (_, i) => Math.abs((revenueByMonth[i] || 0) * pct));
  }
  const postings = get2026EconomicPostings(txns, rule.konto);
  const avg = compute2026MonthlyAverage(postings, rule.excluded_entry_ids || []);
  const monthly = round2(avg * (1 + priceIncreasePct / 100));
  return new Array(12).fill(monthly);
}

/**
 * Distribute fractional engagement starts proportionally to season weights. Fractional starts
 * preserve the exact annual count for all scenario factors, including 70% and 130%.
 */
export function computeDriverRevenue(
  driver: BudgetDriver,
  scenarioPct: number,
  seasonWeights: number[]
): DriverRevenueResult {
  const monthly = emptyMonths();
  const count = Math.max(0, Number(driver.count) || 0);
  const price = Math.max(0, Number(driver.price) || 0);
  const adjustedCount = count * Math.max(0, Number(scenarioPct) || 0) / 100;
  const fullAmount = adjustedCount * price;
  const duration = Math.max(1, Math.round(Number(driver.duration_months) || 1));
  const weights = Array.from({ length: 12 }, (_, i) => Math.max(0, Number(seasonWeights[i]) || 0));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const normalized = weightSum > 0 ? weights : new Array<number>(12).fill(1);
  const normalizer = weightSum > 0 ? weightSum : 12;
  let carryOver = 0;

  const addAmount = (monthIndex: number, amount: number) => {
    if (monthIndex >= 0 && monthIndex < 12) monthly[monthIndex] += amount;
    else if (monthIndex >= 12) carryOver += amount;
  };

  for (let start = 0; start < 12; start++) {
    const engagements = adjustedCount * normalized[start] / normalizer;
    const engagementValue = engagements * price;
    if (driver.invoicing === 'start') {
      addAmount(start, engagementValue);
    } else if (driver.invoicing === 'start_slut') {
      addAmount(start, engagementValue / 2);
      addAmount(start + duration - 1, engagementValue / 2);
    } else {
      const instalment = engagementValue / duration;
      for (let offset = 0; offset < duration; offset++) addAmount(start + offset, instalment);
    }
  }

  return { monthly, carryOver, fullAmount, adjustedCount };
}

/** Actual net revenue on 1001–1099, with e-conomic credit postings negated to positive amounts. */
export function computeActualRevenueByMonth(txns: Transaction[], year = 2026): number[] {
  const monthly = emptyMonths();
  for (const t of txns) {
    if (!isEconomicSource(t.source) || t.konto < 1001 || t.konto > 1099 || getYear(t.dato) !== year) continue;
    const m = getMonthIndex(t.dato);
    if (m != null) monthly[m] -= Number(t.belob);
  }
  return monthly;
}

/** Convert an actual monthly revenue distribution to average=1 seasonal weights. */
export function seasonWeightsFromActual(actualByMonth: number[]): number[] {
  const total = actualByMonth.reduce((s, v) => s + Math.max(0, v), 0);
  if (total <= 0) return [...DEFAULT_BUDGET_SETTINGS.seasonWeights];
  const average = total / 12;
  return Array.from({ length: 12 }, (_, i) => Number((Math.max(0, actualByMonth[i] || 0) / average).toFixed(4)));
}

export function knownJobProbability(job: KnownJob, scenario: BudgetScenario, settings: BudgetGuideSettings): number {
  if (job.source === 'tilbud' && job.offer_status === 'accepteret') return 100;
  if (job.probability != null) return Math.max(0, Math.min(100, job.probability));
  return job.source === 'tilbud' ? settings.sentOfferProb[scenario] : 0;
}

/** Compute known jobs and new engagements for one scenario before costs are applied. */
export function computeRevenuePlan(params: {
  drivers: BudgetDriver[];
  knownJobs: KnownJob[];
  scenario: BudgetScenario;
  settings: BudgetGuideSettings;
}): RevenuePlan {
  const { drivers, knownJobs, scenario, settings } = params;
  const totalByMonth = emptyMonths();
  const driverByKonto: Record<number, number[]> = {};
  const knownByKonto: Record<number, number[]> = {};
  const driverResults = new Map<string, DriverRevenueResult>();
  const scenarioPct = settings.newCountPct[scenario] ?? 100;
  let carryOver = 0;

  for (const driver of drivers) {
    const result = computeDriverRevenue(driver, scenarioPct, settings.seasonWeights);
    driverResults.set(driver.type, result);
    carryOver += result.carryOver;
    if (!driverByKonto[driver.konto]) driverByKonto[driver.konto] = emptyMonths();
    result.monthly.forEach((value, m) => {
      driverByKonto[driver.konto][m] += value;
      totalByMonth[m] += value;
    });
  }

  for (const job of knownJobs) {
    if (!job.included || job.missing_from_feed || job.needs_month) continue;
    if (job.source === 'pipeline' && job.linked_offer_id) continue;
    const expected = Math.max(0, Number(job.amount) || 0) * knownJobProbability(job, scenario, settings) / 100;
    if (!knownByKonto[job.konto]) knownByKonto[job.konto] = emptyMonths();
    for (const month of job.months) {
      const m = Math.round(Number(month.m)) - 1;
      const share = Math.max(0, Number(month.share) || 0);
      if (m < 0 || m > 11) continue;
      const value = expected * share;
      knownByKonto[job.konto][m] += value;
      totalByMonth[m] += value;
    }
  }

  const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);
  return {
    totalByMonth,
    driverByKonto,
    knownByKonto,
    driverResults,
    knownJobsTotal: Object.values(knownByKonto).reduce((s, arr) => s + sum(arr), 0),
    newEngagementsTotal: Object.values(driverByKonto).reduce((s, arr) => s + sum(arr), 0),
    carryOver,
  };
}

/**
 * Pure calculation: generate budget_entries from revenue, cost rules and salaries.
 * Revenue is positive, costs/salaries negative, and overridden cells are never replaced.
 */
export function computeGuideEntries(params: {
  costRules: CostRule[];
  salaries: SalaryRule[];
  txns: Transaction[];
  priceIncreasePct: number;
  revenueByMonth?: number[];
  revenuePlan?: RevenuePlan;
  existingEntries?: GuideEntry[];
}): GuideEntry[] {
  const {
    costRules,
    salaries,
    txns,
    priceIncreasePct,
    revenuePlan,
    existingEntries = [],
  } = params;
  const revenueByMonth = params.revenueByMonth ?? revenuePlan?.totalByMonth ?? emptyMonths();

  const overriddenMap = new Map<string, GuideEntry>();
  for (const e of existingEntries) {
    if (e.overridden) overriddenMap.set(`${e.konto}:${e.month_index}`, e);
  }

  const resultMap = new Map<string, GuideEntry>();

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
          amount: -Math.abs(round2(val)),
          source,
          overridden: false,
        });
      }
    });
  }

  const salaryTotals = new Map<string, { konto: number; m: number; sum: number }>();
  for (const s of salaries) {
    computeSalaryMonths(s, revenueByMonth).forEach((val, m) => {
      if (!val) return;
      const key = `${s.konto}:${m}`;
      const prev = salaryTotals.get(key) || { konto: s.konto, m, sum: 0 };
      prev.sum += val;
      salaryTotals.set(key, prev);
    });
  }
  for (const [key, { konto, m, sum }] of salaryTotals) {
    if (overriddenMap.has(key)) continue;
    if (sum !== 0) {
      // A revenue-share row can share an account with a cost rule (e.g. 1310): add, never overwrite.
      const existing = resultMap.get(key);
      resultMap.set(key, existing
        ? { ...existing, amount: round2(existing.amount - Math.abs(sum)) }
        : { konto, month_index: m, amount: -Math.abs(round2(sum)), source: 'loen', overridden: false });
    }
  }

  if (revenuePlan) {
    const accounts = new Set([
      ...Object.keys(revenuePlan.driverByKonto).map(Number),
      ...Object.keys(revenuePlan.knownByKonto).map(Number),
    ]);
    for (const konto of accounts) {
      for (let m = 0; m < 12; m++) {
        const key = `${konto}:${m}`;
        if (overriddenMap.has(key)) continue;
        const driverAmount = revenuePlan.driverByKonto[konto]?.[m] || 0;
        const jobAmount = revenuePlan.knownByKonto[konto]?.[m] || 0;
        const amount = round2(driverAmount + jobAmount);
        if (amount !== 0) {
          resultMap.set(key, {
            konto,
            month_index: m,
            amount: Math.abs(amount),
            source: driverAmount !== 0 ? 'driver' : 'opgave',
            overridden: false,
          });
        }
      }
    }
  }

  for (const [key, entry] of overriddenMap) resultMap.set(key, entry);
  return Array.from(resultMap.values());
}
