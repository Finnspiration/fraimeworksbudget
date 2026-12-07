import { describe, it, expect } from 'vitest';
import { PL, type Transaction } from '@/data/budget-constants';
import {
  proposeCostRules,
  proposeSalaries,
  computeGuideEntries,
  computeCostRuleMonths,
  computeSalaryMonths,
  computeDriverRevenue,
  computeRevenuePlan,
  detectOneOffs,
  proposeDrivers,
  DEFAULT_BUDGET_SETTINGS,
  type BudgetDriver,
  type KnownJob,
} from '@/lib/budget-guide';

const mkTxn = (overrides: Partial<Transaction>): Transaction => ({
  id: 1,
  dato: '2026-01-15',
  type: 'Finansbilag',
  bilag: '1',
  tekst: 'Test',
  belob: 1000,
  konto: 3604,
  moms: 'I25',
  source: 'economic',
  ...overrides,
});

describe('budget-guide proposals and calculation', () => {
  it('proposes abonnement with net amounts (I25 divided by 1.25) placed in recurring months', () => {
    const txns = [mkTxn({ id: 10, konto: 3604, belob: 1000 })];
    const futureExpenses = [
      { konto: 3604, dato: '2026-01-01', belob: 1250, moms: 'I25' },
      { konto: 3604, dato: '2026-04-01', belob: 1250, moms: 'I25' },
    ];
    const rules = proposeCostRules({ year: 2027, plRows: PL, txns, budget2026: {}, futureExpenses });
    const rule = rules.find(r => r.konto === 3604);
    expect(rule?.method).toBe('abonnement');
    expect(rule?.params.monthly?.[0]).toBe(1000);
    expect(rule?.params.monthly?.[3]).toBe(1000);
    expect(rule?.params.monthly?.[1]).toBe(0);
  });

  it('flags and excludes one-off postings (>= 2,000 kr and >= 50% of account total) in som2026', () => {
    const txns = [
      mkTxn({ id: 1, dato: '2026-01-10', konto: 3600, belob: 500, tekst: 'Normal jan' }),
      mkTxn({ id: 2, dato: '2026-02-10', konto: 3600, belob: 500, tekst: 'Normal feb' }),
      mkTxn({ id: 3, dato: '2026-03-10', konto: 3600, belob: 5000, tekst: 'Engangskøb' }),
    ];
    const oneOffs = detectOneOffs(txns);
    expect(oneOffs.map(o => o.id)).toEqual([3]);

    const rules = proposeCostRules({ year: 2027, plRows: PL, txns, budget2026: {}, futureExpenses: [] });
    const rule = rules.find(r => r.konto === 3600)!;
    expect(rule.method).toBe('som2026');
    expect(rule.excluded_entry_ids).toEqual([3]);

    // With one-off excluded: average of Jan (500) and Feb (500) = 500/mo, +10% = 550/mo
    const monthsExcluded = computeCostRuleMonths(rule, txns, 10);
    expect(monthsExcluded[0]).toBe(550);

    // When toggled to include one-off: average of 500, 500, 5000 = 2000/mo
    const monthsIncluded = computeCostRuleMonths({ ...rule, excluded_entry_ids: [] }, txns, 0);
    expect(monthsIncluded[0]).toBe(2000);
  });

  it('proposes pct_omsaetning for 1300-1399 accounts and yields 0 kr until revenue exists', () => {
    const txns = [
      mkTxn({ id: 1, dato: '2026-01-10', konto: 1010, belob: -100000, moms: 'U25' }),
      mkTxn({ id: 2, dato: '2026-01-15', konto: 1310, belob: 15000, moms: 'I25' }),
    ];
    const rules = proposeCostRules({ year: 2027, plRows: PL, txns, budget2026: {}, futureExpenses: [] });
    const rule = rules.find(r => r.konto === 1310)!;
    expect(rule.method).toBe('pct_omsaetning');
    expect(rule.params.pct).toBe(15);
    // With 0 revenue in Phase 2 -> 0 kr
    expect(computeCostRuleMonths(rule, txns, 0)).toEqual(new Array(12).fill(0));
    // With 20,000 revenue in Jan -> 3,000 kr
    const withRev = computeCostRuleMonths(rule, txns, 0, [20000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(withRev[0]).toBe(3000);
  });

  it('proposes Charlotte (2216) and Finn (2217) salaries from 2026 average per booked month', () => {
    const txns = [
      mkTxn({ id: 1, dato: '2026-01-25', konto: 2216, belob: 30000, moms: null }),
      mkTxn({ id: 2, dato: '2026-02-25', konto: 2216, belob: 32000, moms: null }),
      mkTxn({ id: 3, dato: '2026-01-25', konto: 2217, belob: 40000, moms: null }),
    ];
    const salaries = proposeSalaries(2027, txns);
    expect(salaries).toHaveLength(2);
    expect(salaries[0]).toMatchObject({ person: 'Charlotte', konto: 2216, monthly_amount: 31000, from_month: 1, to_month: 12 });
    expect(salaries[1]).toMatchObject({ person: 'Finn', konto: 2217, monthly_amount: 40000, from_month: 1, to_month: 12 });
  });

  it('preserves overridden entries and stores generated costs/salaries as negative', () => {
    const txns = [mkTxn({ id: 1, dato: '2026-01-10', konto: 3600, belob: 1000 })];
    const costRules = [{ year: 2027, budget_id: null, konto: 3600, method: 'som2026' as const, params: {}, excluded_entry_ids: [] }];
    const salaries = [{ year: 2027, budget_id: null, person: 'Charlotte', konto: 2216, monthly_amount: 25000, from_month: 1, to_month: 6 }];
    const existingEntries = [
      { konto: 3600, month_index: 0, amount: -9999, source: 'manuel' as const, overridden: true },
    ];

    const entries = computeGuideEntries({ costRules, salaries, txns, priceIncreasePct: 0, existingEntries });
    const jan3600 = entries.find(e => e.konto === 3600 && e.month_index === 0);
    const feb3600 = entries.find(e => e.konto === 3600 && e.month_index === 1);
    const jan2216 = entries.find(e => e.konto === 2216 && e.month_index === 0);
    const jul2216 = entries.find(e => e.konto === 2216 && e.month_index === 6);

    expect(jan3600).toEqual({ konto: 3600, month_index: 0, amount: -9999, source: 'manuel', overridden: true });
    expect(feb3600).toEqual({ konto: 3600, month_index: 1, amount: -1000, source: 'regel', overridden: false });
    expect(jan2216).toEqual({ konto: 2216, month_index: 0, amount: -25000, source: 'loen', overridden: false });
    expect(jul2216).toBeUndefined();
  });
});

describe('budget-guide revenue calculation', () => {
  const makeDriver = (overrides: Partial<BudgetDriver> = {}): BudgetDriver => ({
    year: 2027,
    budget_id: null,
    type: 'indgang',
    count: 10,
    price: 1000,
    invoicing: 'start',
    duration_months: 1,
    konto: 1010,
    ...overrides,
  });
  const evenSettings = {
    ...DEFAULT_BUDGET_SETTINGS,
    seasonWeights: new Array(12).fill(1),
  };

  it('seeds four engagement types with zero count/price and the requested invoicing patterns', () => {
    const drivers = proposeDrivers(2027);
    expect(drivers.map(d => d.type)).toEqual(['indgang', 'intensiv', 'program', 'coaching']);
    expect(drivers.map(d => d.invoicing)).toEqual(['start', 'start_slut', 'maanedlig', 'maanedlig']);
    expect(drivers.every(d => d.count === 0 && d.price === 0 && d.duration_months === 1)).toBe(true);
    expect(drivers.find(d => d.type === 'coaching')?.konto).toBe(1050);
    expect(DEFAULT_BUDGET_SETTINGS.seasonWeights).toEqual([1, 1, 1, 1, 1, 1, 0.3, 1, 1, 1, 1, 0.5]);
  });

  it('distributes starts by season and preserves count × price', () => {
    const result = computeDriverRevenue(
      makeDriver({ count: 27.5, price: 33000 }),
      100,
      [1, 2, 1, 1, 1, 1, 0.3, 1, 1, 1, 1, 0.5]
    );
    expect(result.adjustedCount).toBe(27.5);
    expect(result.monthly.reduce((s, v) => s + v, 0)).toBeCloseTo(27.5 * 33000, 6);
    expect(result.carryOver).toBe(0);
  });

  it('invoices start_slut half at start and carries the final half past December', () => {
    const weights = new Array(12).fill(0);
    weights[11] = 1;
    const result = computeDriverRevenue(
      makeDriver({ count: 2, price: 10000, invoicing: 'start_slut', duration_months: 3 }),
      100,
      weights
    );
    expect(result.monthly[11]).toBeCloseTo(10000, 6);
    expect(result.carryOver).toBeCloseTo(10000, 6);
    expect(result.monthly.reduce((s, v) => s + v, 0) + result.carryOver).toBeCloseTo(20000, 6);
  });

  it('invoices monthly over duration and carries instalments after December', () => {
    const weights = new Array(12).fill(0);
    weights[10] = 1;
    const result = computeDriverRevenue(
      makeDriver({ count: 1, price: 1200, invoicing: 'maanedlig', duration_months: 12 }),
      100,
      weights
    );
    expect(result.monthly[10]).toBeCloseTo(100, 6);
    expect(result.monthly[11]).toBeCloseTo(100, 6);
    expect(result.carryOver).toBeCloseTo(1000, 6);
    expect(result.monthly.reduce((s, v) => s + v, 0) + result.carryOver).toBeCloseTo(1200, 6);
  });

  it.each([
    ['forsigtig', 7000],
    ['forventet', 10000],
    ['ambitiøs', 13000],
  ] as const)('applies the %s scenario factor to new engagements', (scenario, expected) => {
    const plan = computeRevenuePlan({
      drivers: [makeDriver()],
      knownJobs: [],
      scenario,
      settings: evenSettings,
    });
    expect(plan.newEngagementsTotal).toBeCloseTo(expected, 6);
  });

  it('uses known-job expected value and its monthly shares without scenario scaling', () => {
    const job: KnownJob = {
      year: 2027,
      source: 'pipeline',
      source_id: 'job-1',
      title: 'Kendt opgave',
      amount: 10000,
      probability: 40,
      months: [{ m: 1, share: 0.25 }, { m: 2, share: 0.75 }],
      included: true,
      konto: 1010,
    };
    const plan = computeRevenuePlan({ drivers: [], knownJobs: [job], scenario: 'forsigtig', settings: evenSettings });
    expect(plan.totalByMonth[0]).toBeCloseTo(1000, 6);
    expect(plan.totalByMonth[1]).toBeCloseTo(3000, 6);
    expect(plan.knownJobsTotal).toBeCloseTo(4000, 6);

    const entries = computeGuideEntries({ costRules: [], salaries: [], txns: [], priceIncreasePct: 0, revenuePlan: plan });
    expect(entries.find(e => e.konto === 1010 && e.month_index === 0)).toMatchObject({ amount: 1000, source: 'opgave' });
  });

  it('makes pct_omsaetning costs follow the scenario revenue month by month', () => {
    const weights = new Array(12).fill(0);
    weights[0] = 1;
    const plan = computeRevenuePlan({
      drivers: [makeDriver({ count: 1, price: 10000 })],
      knownJobs: [],
      scenario: 'forventet',
      settings: { ...evenSettings, seasonWeights: weights },
    });
    const entries = computeGuideEntries({
      costRules: [{ year: 2027, konto: 1310, method: 'pct_omsaetning', params: { pct: 10 }, excluded_entry_ids: [] }],
      salaries: [],
      txns: [],
      priceIncreasePct: 0,
      revenueByMonth: plan.totalByMonth,
      revenuePlan: plan,
    });
    expect(entries.find(e => e.konto === 1010 && e.month_index === 0)).toMatchObject({ amount: 10000, source: 'driver' });
    expect(entries.find(e => e.konto === 1310 && e.month_index === 0)).toMatchObject({ amount: -1000, source: 'regel' });
    expect(entries.find(e => e.konto === 1310 && e.month_index === 1)).toBeUndefined();
  });
});
describe('revenue-share subcontractor (Jonathan)', () => {
  const jonathan = { year: 2027, person: 'Jonathan', konto: 1310, monthly_amount: 0, from_month: 1, to_month: 12, method: 'pct_over' as const, pct: 50, threshold: 60000 };

  it('costs 50 % of monthly net revenue above 60.000 kr. and 0 below', () => {
    const rev = [100000, 60000, 40000, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const months = computeSalaryMonths(jonathan, rev);
    expect(months[0]).toBe(20000);
    expect(months[1]).toBe(0);
    expect(months[2]).toBe(0);
  });

  it('adds to an existing cost rule on the same account instead of overwriting it', () => {
    const rev = [100000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const entries = computeGuideEntries({
      costRules: [{ year: 2027, konto: 1310, method: 'fast', params: { monthly: [1000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, excluded_entry_ids: [] }],
      salaries: [jonathan], txns: [], priceIncreasePct: 0, revenueByMonth: rev,
    });
    expect(entries.find(e => e.konto === 1310 && e.month_index === 0)?.amount).toBe(-21000);
  });
});
