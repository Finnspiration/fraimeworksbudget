import { describe, it, expect } from 'vitest';
import { PL, INIT_TXN, INIT_BUDGET, INIT_BSKAT, INIT_LIQUIDITY_CONFIG } from '@/data/budget-constants';
import {
  computeRealized,
  computePL,
  computeLiquiditySection,
  computeRealMomsPerMonth,
  computeBudgetMomsPerMonth,
  computeEconomicMomsSkyldig,
  sumArr,
} from '@/lib/budget-utils';

const round2 = (arr: number[]) => arr.map(n => Number(n.toFixed(2)));

describe('2026 baseline regression (recorded before Phase 1 changes)', () => {
  const bskat2026 = INIT_BSKAT.map((r, i) =>
    i === 0 ? { ...r, belob: 10000, betalt: 10000, betaltDato: '2026-01-20' } : r
  );
  const config2026 = { ...INIT_LIQUIDITY_CONFIG, primoSaldo: 150000, driftskontoKonti: [5820] };
  const momsBetalt2026 = [5000, 3000, 0, 0];

  it('keeps 2026 P&L per line per month identical', () => {
    const realized = computeRealized(INIT_TXN, 2026, PL);
    const pl = computePL(realized, INIT_BUDGET, PL);

    expect(Object.keys(pl).length).toBe(69);
    expect(round2(pl['res'].r)).toEqual([-6160.76, -10245.76, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(round2(pl['res'].b)).toEqual([10667, 10667, 10667, 10667, 12667, 12667, 12667, 12667, 12667, 12667, 12667, 12667]);
    expect(round2(pl['oms'].r)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(round2(pl['oms'].b)).toEqual([50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000]);
    // Spot-check individual accounts per month
    expect(round2(pl[3604].r.slice(0, 2))).toEqual([-760.3, -2423.93]);
    expect(round2(pl[3150].r.slice(0, 2))).toEqual([-690.36, -275.44]);
  });

  it('keeps 2026 Overblik totals identical', () => {
    const realized = computeRealized(INIT_TXN, 2026, PL);
    const pl = computePL(realized, INIT_BUDGET, PL);
    const nReal = 2;
    const resRow = pl['res'];
    const omsRow = pl['oms'];

    expect(Number(sumArr(resRow.r, 0, nReal - 1).toFixed(2))).toBe(-16406.52);
    expect(Number(sumArr(resRow.b, 0, nReal - 1).toFixed(2))).toBe(21334);
    expect(Number(sumArr(omsRow.r, 0, nReal - 1).toFixed(2))).toBe(0);
    expect(Number(sumArr(omsRow.b, 0, nReal - 1).toFixed(2))).toBe(100000);
    expect(Number((sumArr(resRow.r, 0, nReal - 1) + sumArr(resRow.b, nReal, 11)).toFixed(2))).toBe(106263.48);
    expect(Number(sumArr(resRow.b).toFixed(2))).toBe(144004);

    const realMoms = computeRealMomsPerMonth(INIT_TXN, PL);
    const budgetMoms = computeBudgetMomsPerMonth(pl, PL);
    expect(Number(sumArr(realMoms.salgs).toFixed(2))).toBe(0);
    expect(Number(sumArr(realMoms.kob).toFixed(2))).toBe(3243.99);
    expect(Number(sumArr(budgetMoms.salgs).toFixed(2))).toBe(150000);
  });

  it('keeps 2026 liquidity per month identical', () => {
    const realized = computeRealized(INIT_TXN, 2026, PL);
    const pl = computePL(realized, INIT_BUDGET, PL);
    const liq = computeLiquiditySection({
      pl,
      plRows: PL,
      txns: INIT_TXN,
      momsBetalt: momsBetalt2026,
      bskat: bskat2026,
      andenGeld: 2500,
      config: config2026,
      nReal: 2,
    });

    const drift = liq.find(l => l.id === 'liq_drift')!;
    expect(round2(drift.r)).toEqual([
      132760.9, 120349.49, 120349.49, 120349.49, 120349.49, 120349.49,
      115349.49, 115349.49, 115349.49, 112349.49, 112349.49, 112349.49,
    ]);
    expect(round2(drift.b)).toEqual([
      162268.25, 184536.5, 206804.75, 229073, 253341.25, 277609.5,
      296877.75, 321146, 345414.25, 366682.5, 390950.75, 412719,
    ]);
    expect(round2(drift.proj!)).toEqual([
      132760.9, 120349.49, 142617.74, 164885.99, 189154.24, 213422.49,
      232690.74, 256958.99, 281227.24, 302495.49, 326763.74, 348531.99,
    ]);
  });

  it('keeps 2026 e-conomic moms skyldig identical', () => {
    const ecoTxns = [
      { dato: '2026-01-15', konto: 6902, belob: -25000, source: 'economic' },
      { dato: '2026-01-15', konto: 6903, belob: 5000, source: 'economic' },
      { dato: '2027-01-15', konto: 6902, belob: -99999, source: 'economic' },
    ];
    expect(computeEconomicMomsSkyldig(ecoTxns, 2026)).toBe(20000);
  });
});