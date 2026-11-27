import { describe, it, expect } from 'vitest';
import { PL, type Transaction } from '@/data/budget-constants';
import {
  proposeCostRules,
  proposeSalaries,
  computeGuideEntries,
  computeCostRuleMonths,
  detectOneOffs,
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