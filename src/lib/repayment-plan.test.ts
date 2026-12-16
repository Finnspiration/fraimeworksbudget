import { describe, expect, it } from 'vitest';
import { defaultRepaymentPlan, readRepaymentPlan, repaymentTotals, repaymentError, repaymentVatPayments, spreadRepayment } from './repayment-plan';
import { computeScenarioFigures, openingForYear, type BudgetVersion } from './budget-comparison';
import { computeLiquiditySection } from './budget-utils';
import { DEFAULT_BUDGET_SETTINGS } from './budget-guide';
import { INIT_LIQUIDITY_CONFIG, type PLRow, type Transaction } from '@/data/budget-constants';

describe('Afdragsplan fra 2026 til 2027', () => {
  it('starts with 65,000 B-skat arrears and 20,000 + 32,000 VAT', () => {
    const plan = defaultRepaymentPlan(2027);
    expect(plan.bskatArrears).toBe(65000);
    expect([plan.vatQ3, plan.vatQ4]).toEqual([20000, 32000]);
    expect(plan.bskatQ4).toBe(65000);
    expect(repaymentTotals(plan).total).toBe(162000);
    expect(plan.enabled).toBe(false);
  });
  it('deducts the expected 20,000 payment from B-skat only', () => {
    const totals = repaymentTotals({...defaultRepaymentPlan(2027), bskatQ4: 10000});
    expect(totals.bskat).toBe(55000);
    expect(totals.vat).toBe(52000);
    expect(totals.total).toBe(107000);
  });
  it('cannot activate while Q4 B-skat is unknown', () => {
    expect(repaymentError({...defaultRepaymentPlan(2027), bskatQ4: null, enabled: true})).not.toBeNull();
    expect(repaymentError({...defaultRepaymentPlan(2027), bskatQ4: 0, enabled: true})).toBeNull();
  });
  it('supports individually configured months and carries the unpaid remainder', () => {
    const plan = {...defaultRepaymentPlan(2027), bskatQ4: 0};
    plan.bskatMonths[1] = 10000; plan.bskatMonths[5] = 15000; plan.vatMonths[8] = 12000;
    expect(repaymentTotals(plan).scheduled).toBe(37000);
    expect(repaymentTotals(plan).remaining).toBe(60000);
  });
  it('replaces previous VAT due dates instead of paying those amounts twice', () => {
    const plan = {...defaultRepaymentPlan(2027), enabled: true, bskatQ4: 0};
    const payments = [20000,0,0,32000,0,0,1000,0,0,2000,0,0];
    expect(repaymentVatPayments(payments,plan,2027)).toEqual([0,0,0,0,0,0,1000,0,0,2000,0,0]);
    expect(repaymentVatPayments(payments,plan,2026)).toEqual(payments);
    expect(repaymentVatPayments(payments,{...plan,enabled:false},2027)).toEqual(payments);
    const plan2028 = {...plan, year:2028, sourceYear:2027};
    expect(repaymentVatPayments([1,2,3,4,5,6,7,8,9,10,11,12],plan2028,2028)).toEqual([1,2,0,4,5,6,7,8,9,10,11,12]);
  });
  it('distributes a chosen total only over the selected months without losing cents', () => {
    expect(spreadRepayment(100,1,3)).toEqual([0,33.33,33.33,33.34,0,0,0,0,0,0,0,0]);
  });
  it('rejects negative installments and installments above the available debt', () => {
    const plan=defaultRepaymentPlan(2027);
    plan.bskatMonths[0]=-1;
    expect(repaymentError(plan)).not.toBeNull();
    plan.bskatMonths[0]=110001;
    expect(repaymentError(plan)).not.toBeNull();
    plan.bskatMonths[0]=110000;
    expect(repaymentError(plan)).toBeNull();
  });
});

const plRows: PLRow[]=[{t:'acct',nr:1010,moms:'U25'},{t:'total',id:'oms',sum:'range:1000-1099'},{t:'acct',nr:1310,moms:'I25'},{t:'res',id:'res',sum:'range:1000-4999'},{t:'bal',nr:5820}];
const plan = {...defaultRepaymentPlan(2027), enabled:true, bskatMonths:spreadRepayment(110000,0,11), vatMonths:spreadRepayment(52000,0,11)};
describe('Afdrag i budget og driftskonto',()=>{
  const base={year:2027,scenario:'forventet' as const,rules:{costRules:[],salaries:[],drivers:[],knownJobs:[]},settings:DEFAULT_BUDGET_SETTINGS,plRows,txns:[],rates:[],entries:[{konto:1010,month_index:0,amount:10000,source:'driver' as const,overridden:false}],context:{opening:200000,skatPct:45,previousVat:[0,0,20000,32000],bufferKr:50000}};
  it('subtracts the full 162,000 plan instead of the old 52,000 VAT, without changing result or tax',()=>{
    const before=computeScenarioFigures(base), after=computeScenarioFigures({...base,context:{...base.context,repaymentPlan:plan}});
    expect(after.bank[11]-before.bank[11]).toBeCloseTo(-110000,2);
    expect(after.priorDebt?.scheduled).toBe(162000);
    expect(after.priorDebt?.remaining).toBe(0);
    expect(after.result).toEqual(before.result);
    expect(after.tax).toBe(before.tax);
    expect(after.breakEven).toBe(before.breakEven);
  });
  it('uses identical debt installments for all three scenarios',()=>{
    const figures=['forsigtig','forventet','ambitiøs'].map(scenario=>computeScenarioFigures({...base,scenario:scenario as 'forsigtig'|'forventet'|'ambitiøs',context:{...base.context,repaymentPlan:plan}}));
    expect(figures.map(f=>f.priorDebt?.scheduled)).toEqual([162000,162000,162000]);
  });
  it('keeps real bank movements untouched, and subtracts only future installments in the hybrid forecast',()=>{
    const pl={res:{r:Array(12).fill(0),b:Array(12).fill(0)}};
    const rows=computeLiquiditySection({pl,plRows,txns:[{dato:'2027-01-15',konto:5820,belob:-10000,moms:null,source:'economic'}],momsBetalt:[],bskat:[],andenGeld:0,config:{...INIT_LIQUIDITY_CONFIG,primoSaldo:200000,driftskontoKonti:[5820]},nReal:1,year:2027,repaymentPlan:plan});
    const bank=rows.find(r=>r.id==='liq_drift');
    expect(bank?.r[0]).toBe(190000);
    expect(bank?.b[11]).toBeCloseTo(38000,2);
    expect(bank?.proj?.[11]).toBeCloseTo(190000-(162000-plan.bskatMonths[0]-plan.vatMonths[0]),2);
  });
  it('carries the configured 2027 debt payments into the 2028 opening balance',()=>{
    const prior={id:'budget2027',year:2027,is_active:true} as BudgetVersion;
    const input={year:2028,budgets:[prior],entries:{budget2027:[]},txns:[] as Transaction[],plRows,config:{...INIT_LIQUIDITY_CONFIG,primoSaldo:200000},rates:[],momsBetalt:[],nReal:0,andenGeld:0,currentYear:2026};
    const before=openingForYear(input),after=openingForYear({...input,repaymentPlans:{2027:plan}});
    // 162.000 kr. in 2027 instalments plus the 20.000 kr. B-skat payment expected before New Year 2026.
    expect(after.opening-before.opening).toBeCloseTo(-182000,2);
  });
});
describe('Gældsstyrelsen in the repayment plan', () => {
  const config = { primoSaldo: 0, driftskontoKonti: [], momsAfregningKonti: [], bskatKonti: [], andenGeldKonti: [] };
  const liquidity = (plan: ReturnType<typeof readRepaymentPlan> | undefined) => computeLiquiditySection({
    pl: {}, plRows: [], txns: [], momsBetalt: [0, 0, 0, 0], bskat: [], andenGeld: 64803, config, nReal: 0, year: 2027, repaymentPlan: plan });
  const row = (rows: ReturnType<typeof liquidity>, id: string) => rows.find(r => r.id === id);

  it('takes the amount from the former "Anden gæld" until the plan stores its own', () => {
    expect(repaymentTotals(readRepaymentPlan(undefined, 2027, 64803)).gaeld).toBe(64803);
    expect(repaymentTotals(readRepaymentPlan({ gaeld: 50000 }, 2027, 64803)).gaeld).toBe(50000);
    expect(repaymentTotals(readRepaymentPlan(undefined, 2027, 64803)).total).toBe(162000 + 64803);
  });

  it('spreads the debt over the chosen months instead of one December amount', () => {
    const plan = { ...readRepaymentPlan(undefined, 2027, 64803), enabled: true, gaeldMonths: spreadRepayment(64803, 0, 11) };
    const rows = liquidity(plan);
    expect(row(rows, 'liq_andengeld')!.b[11]).toBe(0);
    expect(row(rows, 'liq_prior_gaeld')!.b[0]).toBe(5400.25);
    expect(row(rows, 'liq_prior_gaeld')!.b.reduce((s, v) => s + v, 0)).toBeCloseTo(64803, 2);
    expect(row(rows, 'liq_drift')!.b[0]).toBeCloseTo(-5400.25, 2);
    expect(row(rows, 'liq_drift')!.b[11]).toBeCloseTo(-64803, 2);
  });

  it('keeps the December amount while no plan is active', () => {
    const rows = liquidity(readRepaymentPlan(undefined, 2027, 64803));
    expect(row(rows, 'liq_andengeld')!.b[11]).toBe(64803);
    expect(row(rows, 'liq_prior_gaeld')).toBeUndefined();
  });

  it('rejects instalments above the debt and accepts plans saved before the field existed', () => {
    const plan = { ...readRepaymentPlan(undefined, 2027, 1000), gaeldMonths: spreadRepayment(1200, 0, 11) };
    expect(repaymentError(plan)).toBe('Afdragene til Gældsstyrelsen overstiger gælden hos Gældsstyrelsen.');
    const { gaeld, gaeldMonths, ...legacy } = readRepaymentPlan(undefined, 2027);
    expect(repaymentError(legacy)).toBeNull();
    expect(repaymentTotals(legacy).total).toBe(162000);
  });
});
