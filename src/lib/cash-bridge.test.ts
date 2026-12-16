import { describe, it, expect } from 'vitest';
import { computeCashBridge } from './cash-bridge';
import { computeLiquiditySection } from './budget-utils';
import { defaultRepaymentPlan } from './repayment-plan';
import type { PLRow } from '@/data/budget-constants';

const plRows: PLRow[] = [{ nr: 1010, navn: 'Salg', t: 'acct' } as PLRow];
const config = { primoSaldo: 0, driftskontoKonti: [], momsAfregningKonti: [], bskatKonti: [], andenGeldKonti: [] };
const even = (total: number) => Array<number>(12).fill(total / 12);

function drift(opts: { result: number; tax: number; debt: number; primo?: number }) {
  const plan = { ...defaultRepaymentPlan(2027, 0), enabled: true, bskatQ4: opts.debt, bskatMonths: even(opts.debt) };
  return computeLiquiditySection({
    pl: { res: { r: Array(12).fill(0), b: even(opts.result) } } as never, plRows, txns: [], momsBetalt: [0, 0, 0, 0],
    bskat: [{ forfald: '20-11-2027', belob: opts.tax } as never], andenGeld: 0, config: { ...config, primoSaldo: opts.primo ?? 0 },
    repaymentPlan: plan, nReal: 0, year: 2027,
  }).find(r => r.id === 'liq_drift')!;
}

describe('Kassebevægelse: fra resultat til saldo på driftskontoen', () => {
  it('trækker afdrag på gammel gæld og B-skat fra driftens overskud', () => {
    const b = computeCashBridge(drift({ result: 110134, tax: 140407, debt: 141815 }), 0)!;
    expect(Math.round(b.result)).toBe(110134);
    expect(Math.round(b.debt)).toBe(-141815);
    expect(Math.round(b.tax)).toBe(-140407);
    expect(Math.round(b.closing)).toBe(110134 - 141815 - 140407);
  });

  it('delene summer altid til saldoen ultimo december', () => {
    const row = drift({ result: 240000, tax: 30000, debt: 60000, primo: 12000 });
    const b = computeCashBridge(row, 12000)!;
    expect(b.opening + b.realized + b.result + b.debt + b.tax + b.vat).toBeCloseTo(row.proj![11], 6);
    expect(b.closing).toBeCloseTo(row.proj![11], 6);
  });

  it('uden kassekredit: melder første måned i minus og det største manglende beløb', () => {
    const b = computeCashBridge(drift({ result: 120000, tax: 0, debt: 240000 }), 0)!;
    expect(b.firstNegativeMonth).toBe(0);
    expect(Math.round(b.shortfall)).toBe(120000);
    expect(b.lowestMonth).toBe(11);
  });

  it('advarer kun om måneder, der ikke er bogført endnu', () => {
    const row = { b: [], proj: [-500, -200, 100, 300, 400, 500, 600, 700, 800, 900, 1000, 1100], parts: { realized: [], result: [], vat: [], tax: [], debt: [] } };
    expect(computeCashBridge(row, 0, 2)!.firstNegativeMonth).toBe(-1);
    expect(computeCashBridge(row, 0, 2)!.shortfall).toBe(0);
    expect(computeCashBridge(row, 0, 1)!.firstNegativeMonth).toBe(1);
    expect(computeCashBridge(row, 0, 1)!.shortfall).toBe(200);
  });

  it('melder intet underskud, når kontoen holder sig over 0 kr.', () => {
    const b = computeCashBridge(drift({ result: 240000, tax: 0, debt: 60000 }), 0)!;
    expect(b.firstNegativeMonth).toBe(-1);
    expect(b.shortfall).toBe(0);
  });
});

describe('Afdrag på gæld fra tidligere år delt op', () => {
  it('viser moms, B-skat og Gældsstyrelsen hver for sig, og de summer til det samlede afdrag', () => {
    const plan = { ...defaultRepaymentPlan(2027, 0), enabled: true,
      bskatQ4: 27293, bskatMonths: even(27293), vatQ4: 93196, vatMonths: even(93196), gaeld: 64803, gaeldMonths: even(64803) };
    const row = computeLiquiditySection({
      pl: { res: { r: Array(12).fill(0), b: even(300000) } } as never, plRows, txns: [], momsBetalt: [0, 0, 0, 0],
      bskat: [], andenGeld: 0, config, repaymentPlan: plan, nReal: 0, year: 2027,
    }).find(r => r.id === 'liq_drift')!;
    const b = computeCashBridge(row, 0)!;
    expect(Math.round(b.debtVat)).toBe(-93196);
    expect(Math.round(b.debtBskat)).toBe(-27293);
    expect(Math.round(b.debtGaeld)).toBe(-64803);
    expect(Math.round(b.debt)).toBe(-185292);
  });
});
