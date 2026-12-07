import { describe, expect, it } from 'vitest';
import { PL } from '@/data/budget-constants';
import { computeLiquiditySection, type PLValues } from './budget-utils';
import { computeDebtOverview } from './debt-overview';
import { openingForYear, projectedTaxBasis, ratesOrEstimate } from './budget-comparison';
import { defaultRepaymentPlan } from './repayment-plan';

const z = () => new Array<number>(12).fill(0);
const plRows = PL;
const config = { primoSaldo: 0, driftskontoKonti: [5820], momsAfregningKonti: [6917], bskatKonti: [6138], andenGeldKonti: [] };

describe('realised VAT and B-skat payments', () => {
  const run = (txns: { dato: string; konto: number; belob: number; moms: null; source: string }[]) =>
    computeLiquiditySection({ pl: {}, plRows, txns, momsBetalt: [0, 0, 0, 0], bskat: [], andenGeld: 0, config, nReal: 12, year: 2026 });
  it('counts the payment but not the settlement counter-posting', () => {
    const rows = run([
      { dato: '2026-06-10', konto: 6917, belob: 22544, moms: null, source: 'economic' },
      { dato: '2026-06-30', konto: 6917, belob: -23653, moms: null, source: 'economic' },
    ]);
    expect(rows.find(r => r.id === 'liq_moms_betalt')!.r[5]).toBe(22544);
  });
  it('applies the same rule to the B-skat account', () => {
    const rows = run([
      { dato: '2026-09-10', konto: 6138, belob: 10000, moms: null, source: 'economic' },
      { dato: '2026-09-30', konto: 6138, belob: -4000, moms: null, source: 'economic' },
    ]);
    expect(rows.find(r => r.id === 'liq_bskat')!.r[8]).toBe(10000);
  });
});

describe('computeDebtOverview', () => {
  const sales = z().map(() => 100000);
  const pl = { 1010: { r: z(), b: sales }, 2216: { r: z(), b: z().map(() => -10000) }, res: { r: z(), b: z().map(() => 90000) } } as Record<string | number, PLValues>;
  const base = { pl, plRows, year: 2026, momsBetalt: [0, 0, 0, 0], bskat: [], skatPct: 50, andenGeld: 5000, ownerDrawKonti: [2216] };
  it('does not add budget VAT for months whose VAT is already booked', () => {
    // VAT booked for October sits on the VAT account; nReal 9 means Oct-Dec come from the budget.
    const txns = [
      { dato: '2026-03-31', konto: 6902, belob: -1000, moms: null, source: 'economic' },
      { dato: '2026-10-31', konto: 6902, belob: -25000, moms: null, source: 'economic' },
    ];
    const d = computeDebtOverview({ ...base, txns, nReal: 9 });
    expect(d.moms).toBe(1000 + 3 * 25000);
  });
  it('adds private draws back to the tax basis and includes prior-year debt in the total', () => {
    const d = computeDebtOverview({ ...base, txns: [], nReal: 0, priorDebt: 40000 });
    expect(projectedTaxBasis(pl, 0, [2216])).toBe(12 * 100000);
    expect(d.skat).toBe(600000);
    expect(d.total).toBe(d.moms + d.skat + 5000 + 40000);
  });
});

describe('ratesOrEstimate', () => {
  const rates = ['20-03-2027', '20-11-2027'].map((forfald, i) => ({ id: i + 7, forfald, belob: 0, betalt: 0, betaltDato: '' }));
  it('spreads the estimate over the due dates when no B-skat is entered', () => {
    const r = ratesOrEstimate(rates, 2027, 60000);
    expect(r.estimated).toBe(true);
    expect(r.rates.map(x => [x.forfald, x.belob])).toEqual([['20-03-2027', 30000], ['20-11-2027', 30000]]);
  });
  it('keeps entered rates', () => {
    const entered = [{ ...rates[0], belob: 5000 }, rates[1]];
    expect(ratesOrEstimate(entered, 2027, 60000)).toEqual({ rates: entered, estimated: false });
  });
});

describe('openingForYear', () => {
  it('subtracts the B-skat payment expected before New Year from the next opening balance', () => {
    const input = { year: 2027, budgets: [], entries: {}, txns: [], plRows, config: { ...config, primoSaldo: 1000 }, rates: [], momsBetalt: [0, 0, 0, 0], nReal: 9, andenGeld: 0, currentYear: 2026 };
    const plan = { ...defaultRepaymentPlan(2027), enabled: true, bskatMonths: z().map(() => 1000) };
    const without = openingForYear(input).computed;
    const withPlan = openingForYear({ ...input, repaymentPlans: { 2027: plan } }).computed;
    expect(without - withPlan).toBe(20000);
  });
});
