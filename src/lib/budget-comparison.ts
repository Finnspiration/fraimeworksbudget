import type { BskatRate, LiquidityConfig, PLRow, Transaction } from '@/data/budget-constants';
import { computePL, computeRealized, computeLiquiditySection, computeBudgetMomsPerMonth, computeRealMomsPerMonth, getRevenueAccounts, sumArr } from '@/lib/budget-utils';
import { computeRevenuePlan, computeGuideEntries, computeSalaryMonths, salaryType, DEFAULT_BUDGET_SETTINGS, type BudgetScenario, type BudgetGuideSettings, type GuideEntry, type CostRule, type SalaryRule, type BudgetDriver, type KnownJob } from './budget-guide';
import { activeRepaymentPlan, repaymentTotals, type RepaymentPlan } from './repayment-plan';
import { computeCashBridge } from './cash-bridge';
import { vatQuarters } from './vat-schedule';

export interface RuleSnapshot { costRules: CostRule[]; salaries: SalaryRule[]; drivers: BudgetDriver[]; knownJobs: KnownJob[] }
export interface Approval { user_id: string; at: string }
export interface BudgetVersion {
  id: string; year: number; scenario: string; status: string; version: number; parent_id: string | null;
  name: string; is_active: boolean; frozen: boolean; is_reference: boolean; selected_for_approval: boolean;
  settings: unknown; approvals: unknown; rule_snapshot: unknown; financial_context: unknown;
}
export interface FinancialContext { opening: number; skatPct: number; previousVat: number[]; bufferKr: number; repaymentPlan?: RepaymentPlan }
export const SCENARIOS: BudgetScenario[] = ['forsigtig', 'forventet', 'ambitiøs'];
export const SCENARIO_LABELS = { forsigtig: 'Forsigtig', forventet: 'Forventet', ambitiøs: 'Ambitiøs' };
export const BUSINESS_BREAK_EVEN = 47800;
export const BUSINESS_THRESHOLD = 60000;
/** Charlotte and Finn's withdrawals are private draws: shown separately but added back to the B-skat basis. */
// Charlotte's withdrawal (2216) is a private draw. Finn's 2217 is gross salary via Danløn and deductible.
export const OWNER_DRAW_KONTI = [2216];
/** Accounts whose postings are private draws: those of salary rows typed 'netto', plus the default account while no salary row covers it. */
export function ownerDrawKonti(salaries: Pick<SalaryRule, 'method' | 'konto'>[] | null | undefined): number[] {
  const fixed = (salaries ?? []).filter(s => s.method !== 'pct_over');
  const covered = new Set(fixed.map(s => Number(s.konto)));
  return [...new Set([...fixed.filter(s => salaryType(s) === 'netto').map(s => Number(s.konto)), ...OWNER_DRAW_KONTI.filter(k => !covered.has(k))])];
}
const months = () => new Array<number>(12).fill(0);

export function isBudgetLocked(b: Pick<BudgetVersion, 'status' | 'frozen' | 'is_reference'>) {
  return b.status !== 'kladde' || b.frozen || b.is_reference;
}
export function hasBothApprovals(approvers: string[], approvals: Approval[]) {
  return approvers.length === 2 && new Set(approvers).size === 2 && approvers.every(id => approvals.some(a => a.user_id === id));
}
export function revisionIdentity(b: Pick<BudgetVersion,'id'|'version'>) {
  return { parent_id: b.id, version: b.version + 1, status: 'kladde', is_active: false, approvals: [] };
}
/** 2026 may open a separate three-scenario sandbox without touching its active approved budget. */
export function guideStartState(year: number, budgets: Pick<BudgetVersion,'status'|'frozen'|'is_reference'|'version'>[]) {
  const hasDraftVersion = budgets.some(b => b.status === 'kladde' && !b.is_reference);
  const hasEditableDraft = budgets.some(b => b.status === 'kladde' && !b.is_reference && !b.frozen);
  const canStart = year >= 2026 && (hasEditableDraft || (!hasDraftVersion && (budgets.length === 0 || year === 2026)));
  return { canStart, hasEditableDraft, nextVersion: Math.max(0, ...budgets.map(b => b.version)) + 1 };
}
/** One budget row per scenario for the year: the newest non-reference version, plus reference rows for scenarios it lacks. */
export function scenarioBudgetRows(budgets: BudgetVersion[], year: number): BudgetVersion[] {
  const own = budgets.filter(b => b.year === year && !b.is_reference);
  const version = Math.max(0, ...own.map(b => b.version));
  const rows = version ? own.filter(b => b.version === version) : [];
  const seen = new Set(rows.map(b => b.scenario));
  for (const b of budgets.filter(b => b.year === year && b.is_reference && !seen.has(b.scenario))) {
    rows.push(b);
    seen.add(b.scenario);
  }
  return SCENARIOS.map(s => rows.find(r => r.scenario === s)).filter((b): b is BudgetVersion => Boolean(b));
}
export function budgetMap(entries: GuideEntry[]) {
  const result: Record<number,number[]> = {};
  for (const e of entries) { if (!result[e.konto]) result[e.konto] = months(); result[e.konto][e.month_index] = Number(e.amount); }
  return result;
}
/** Stable reporting aliases for imported kontoplans whose total IDs are not 'oms'/'res'. */
export function computeVersionedPL(realized: Record<string,number>, budget: Record<number,number[]>, plRows:PLRow[]) {
  const pl=computePL(realized,budget,plRows);
  const accts=plRows.filter(r=>r.t==='acct' && r.nr!=null);
  const revenue=getRevenueAccounts(plRows);
  const sum=(rows:PLRow[], field:'r'|'b')=>months().map((_,m)=>rows.reduce((s,r)=>s+(pl[r.nr ?? 0]?.[field][m] ?? 0),0));
  const revenueRows=accts.filter(r=>revenue.has(r.nr ?? 0));
  pl.oms={r:sum(revenueRows,'r'),b:sum(revenueRows,'b')};
  pl.res={r:sum(accts,'r'),b:sum(accts,'b')};
  return pl;
}

export function dueDatesForYear(rates: BskatRate[], year: number, currentYear = new Date().getFullYear()) {
  const valid = rates.map(r => r.forfald).filter(d => /^\d{2}-\d{2}-\d{4}$/.test(d));
  const own = valid.filter(d => Number(d.slice(-4)) === year);
  return [...new Set(own.length ? own : valid.filter(d => Number(d.slice(-4)) === currentYear).map(d => `${d.slice(0,6)}${year}`))]
    .sort((a,b) => Number(a.slice(3,5))-Number(b.slice(3,5)) || Number(a.slice(0,2))-Number(b.slice(0,2)));
}
/** Year result plus non-deductible private draws: realised months first, budget for the rest. */
export function projectedTaxBasis(pl: Record<string|number,{r:number[];b:number[]}|undefined>, nReal: number, drawKonti: readonly number[]) {
  const at=(k:string|number,i:number)=>{ const v=pl[k]; return v ? (i<nReal ? v.r[i] : v.b[i]) : 0; };
  return months().reduce((s,_,i)=>s+at('res',i)-drawKonti.reduce((d,k)=>d+at(k,i),0),0);
}
/** A future year with no B-skat entered yet uses the estimated tax on its due dates, so cash forecasts match the scenario cards. */
export function ratesOrEstimate(rates: BskatRate[], year: number, estimate: number): {rates:BskatRate[]; estimated:boolean} {
  const own=rates.filter(r=>Number((r.forfald || '').slice(-4))===year);
  if(year<=2026 || estimate<=0 || own.some(r=>Number(r.belob)>0 || Number(r.betalt)>0)) return {rates:own,estimated:false};
  return {rates:splitTax(estimate,dueDatesForYear(rates,year)),estimated:true};
}
export function splitTax(estimate: number, dates: string[]): BskatRate[] {
  if (!dates.length) return [];
  const total = Math.round(Math.max(0,estimate)*100);
  const part = Math.round(total/dates.length);
  return dates.map((forfald,i) => ({ id: -(i+1), forfald, belob: (i === dates.length-1 ? total-part*(dates.length-1) : part)/100, betalt: 0, betaltDato: '' }));
}

export function vatPayments(quarterVat: number[], previousYearVat: number[], year = 2026) {
  const payments = months();
  for (const q of vatQuarters(year - 1)) {
    if (q.paymentYear === year) payments[q.paymentMonth] += previousYearVat[q.id - 1] ?? 0;
  }
  for (const q of vatQuarters(year)) {
    if (q.paymentYear === year) payments[q.paymentMonth] += quarterVat[q.id - 1] ?? 0;
  }
  return payments;
}
export function quarterlyVat(pl: Parameters<typeof computeBudgetMomsPerMonth>[0], plRows:PLRow[], txns:Transaction[], year:number, nReal:number) {
  const bud=computeBudgetMomsPerMonth(pl,plRows), real=computeRealMomsPerMonth(txns,plRows,year);
  const net=months().map((_,m)=>m<nReal ? real.salgs[m]-real.kob[m] : bud.salgs[m]-bud.kob[m]);
  return [0,1,2,3].map(q=>sumArr(net,q*3,q*3+2));
}

/**
 * Uniform monthly net revenue where annual result after B-skat is zero.
 * Revenue-dependent cost rules and subcontractor fees are recalculated at each candidate,
 * while manually overridden differences remain in the fixed-cost baseline.
 */
export function computeRealBreakEven(input: {
  currentRevenue: number[];
  costs: number[];
  fixedSalaries: number[];
  ownerDraw: number;
  skatPct: number;
  costRules: CostRule[];
  salaryRules: SalaryRule[];
}) {
  const variableCostRate = input.costRules
    .filter(rule => rule.method === 'pct_omsaetning')
    .reduce((sum, rule) => sum + Math.max(0, Number(rule.params?.pct ?? 0)), 0) / 100;
  const fixedCosts = sumArr(input.costs) - sumArr(input.currentRevenue) * variableCostRate;
  const fixedSalaries = sumArr(input.fixedSalaries);
  const ownerDraw = Math.max(0, input.ownerDraw);
  const taxRate = Math.max(0, input.skatPct) / 100;
  const feeRules = input.salaryRules.filter(rule => rule.method === 'pct_over');
  const afterTax = (candidate: number) => {
    const monthlyRevenue = Math.max(0, candidate);
    const annualRevenue = monthlyRevenue * 12;
    const honorar = feeRules.reduce((sum, rule) => sum + sumArr(computeSalaryMonths(rule, Array(12).fill(monthlyRevenue))), 0);
    const result = annualRevenue - fixedCosts - annualRevenue * variableCostRate - fixedSalaries - honorar;
    const tax = Math.max(0, result + ownerDraw) * taxRate;
    return result - tax;
  };
  if (afterTax(0) >= 0) return 0;
  let low = 0;
  let high = Math.max(1, (fixedCosts + fixedSalaries) / 12);
  for (let i = 0; i < 60 && afterTax(high) < 0; i++) high *= 2;
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (afterTax(middle) < 0) low = middle;
    else high = middle;
  }
  const rounded = Math.round(high);
  return afterTax(rounded) < 0 ? rounded + 1 : rounded;
}

export function computeScenarioFigures(input: {
  year: number; scenario: BudgetScenario; rules: RuleSnapshot; settings: BudgetGuideSettings;
  plRows: PLRow[]; txns: Transaction[]; entries?: GuideEntry[]; rates: BskatRate[]; context: FinancialContext;
}) {
  const {year,scenario,rules,settings,plRows,txns,context} = input;
  const plan = computeRevenuePlan({ ...rules,scenario,settings });
  const entries = input.entries ?? computeGuideEntries({ ...rules,txns,priceIncreasePct:settings.priceIncreasePct,revenuePlan:plan });
  const revenueSet = getRevenueAccounts(plRows);
  const salarySet = new Set([...rules.salaries.filter(s=>s.method!=='pct_over').map(s=>s.konto), ...plRows.filter(r=>r.grp==='loen').map(r=>r.nr)]);
  const acctSet = new Set(plRows.filter(r=>r.t==='acct').map(r=>r.nr));
  const revenue = months(), costs = months(), salaries = months(), known = months(), fresh = months();
  for (const e of entries) {
    if (!acctSet.has(e.konto)) continue;
    const m=e.month_index, v=Number(e.amount);
    if (revenueSet.has(e.konto)) {
      revenue[m]+=v;
      const plannedKnown=plan.knownByKonto[e.konto]?.[m] ?? 0;
      const plannedNew=plan.driverByKonto[e.konto]?.[m] ?? 0;
      const share=plannedKnown+plannedNew ? plannedKnown/(plannedKnown+plannedNew) : e.source==='opgave' ? 1 : 0;
      known[m]+=v*share; fresh[m]+=v*(1-share);
    } else if (salarySet.has(e.konto)) salaries[m]-=v;
    else costs[m]-=v;
  }
  // Revenue-share subcontractor fees (e.g. Jonathan) sit on a cost account; show them as their own line.
  const honorar = months();
  for (const sr of rules.salaries.filter(x=>x.method==='pct_over')) computeSalaryMonths(sr, revenue).forEach((v,m)=>{ honorar[m]+=v; });
  honorar.forEach((v,m)=>{ costs[m]-=v; });
  const people: {person:string; kind:'loen'|'honorar'; total:number}[] = [];
  for (const sr of rules.salaries) {
    const kind = sr.method==='pct_over' ? 'honorar' : 'loen';
    const total = sumArr(computeSalaryMonths(sr, revenue));
    const hit = people.find(p=>p.person===sr.person && p.kind===kind);
    if (hit) hit.total+=total; else people.push({person:sr.person,kind,total});
  }
  const result=revenue.map((v,m)=>v-costs[m]-salaries[m]-honorar[m]);
  const drawKonti=ownerDrawKonti(rules.salaries);
  const ownerDraw=entries.filter(e=>acctSet.has(e.konto) && drawKonti.includes(e.konto)).reduce((s,e)=>s-Number(e.amount),0);
  const taxBasis=sumArr(result)+ownerDraw;
  const tax=Math.max(taxBasis,0)*context.skatPct/100;
  const proposedRates=splitTax(tax,dueDatesForYear(input.rates,year));
  const breakEven=computeRealBreakEven({currentRevenue:revenue,costs,fixedSalaries:salaries,ownerDraw,skatPct:context.skatPct,costRules:rules.costRules,salaryRules:rules.salaries});
  const above=revenue.map((v,m)=>v>breakEven ? m : -1).filter(m=>m>=0);
  const pl=computePL({},budgetMap(entries),plRows);
  pl.res={r:months(),b:result};
  const vat=computeBudgetMomsPerMonth(pl,plRows);
  const netVat=vat.salgs.map((v,m)=>v-vat.kob[m]);
  const settlements=[sumArr(netVat,0,2),sumArr(netVat,3,5),sumArr(netVat,6,8),sumArr(netVat,9,11)];
  const liq=computeLiquiditySection({pl,plRows,txns:[],momsBetalt:settlements,bskat:proposedRates,andenGeld:0,
    config:{primoSaldo:context.opening,driftskontoKonti:[],momsAfregningKonti:[],bskatKonti:[],andenGeldKonti:[]},budgetMomsPayments:vatPayments(settlements,context.previousVat,year),repaymentPlan:context.repaymentPlan,nReal:0,year}).find(r=>r.id==='liq_drift');
  const bank=liq?.b ?? months();
  const cash=computeCashBridge(liq,context.opening);

  const lowest=Math.min(...bank), lowestMonth=bank.indexOf(lowest);
  const weights=settings.seasonWeights.map(w=>Math.max(0,w));
  const weightSum=sumArr(weights);
  const count=rules.drivers.reduce((s,d)=>s+Math.max(0,d.count),0)*(settings.newCountPct[scenario]/100);
  const starts=weights.map(w=>count*(weightSum ? w/weightSum : 1/12));
  const repayment = activeRepaymentPlan(context.repaymentPlan, year);
  const priorDebt = repayment ? repaymentTotals(repayment) : null;
  return { cash,priorDebt,taxBasis,people,entries,revenue,costs,salaries,honorar,known,fresh,result,tax,afterTax:sumArr(result)-tax,proposedRates,breakEven,above,bank,lowest,lowestMonth,starts,settlements,belowBuffer:bank.map((v,m)=>v<context.bufferKr ? m : -1).filter(m=>m>=0) };
}

/** Carry each prior year's existing hybrid liquidity calculation forward, never reuse 2026 primo for 2027. */
export function openingForYear(input: { year:number; budgets:BudgetVersion[]; entries:Record<string,GuideEntry[]>; txns:Transaction[]; plRows:PLRow[]; config:LiquidityConfig; rates:BskatRate[]; momsBetalt:number[]; momsByYear?:Record<number,number[]>; andenGeldByYear?:Record<number,number>; repaymentPlans?:Record<number,RepaymentPlan>; openingOverrides?:Record<number,number>; nReal:number; andenGeld:number; currentYear?:number }) {
  let opening=input.config.primoSaldo, previousVat=months().slice(0,4);
  const manual=(y:number)=>{const v=input.openingOverrides?.[y]; return typeof v==='number' && Number.isFinite(v) ? v : null;};
  const currentYear=input.currentYear ?? new Date().getFullYear();
  for(let y=2026; y<input.year; y++) {
    const b=input.budgets.find(b=>b.year===y && b.is_active) ?? input.budgets.filter(b=>b.year===y && b.scenario==='forventet' && b.status==='kladde' && !b.is_reference).sort((a,b)=>b.version-a.version)[0];
    const entries=b ? input.entries[b.id] ?? [] : [];
    // A manual 1 January balance replaces the carried one for that year and every later year.
    if(y>2026) opening=manual(y) ?? opening;
    const txns=input.txns.filter(t=>Number(t.dato.slice(0,4))===y);
    const nReal=y<currentYear ? 12 : y===currentYear ? input.nReal : 0;
    const pl=computePL(computeRealized(txns,y,input.plRows),budgetMap(entries),input.plRows);
    // Imported kontoplan IDs can differ; liquidity always needs the sum of P&L accounts.
    const acct=input.plRows.filter(r=>r.t==='acct' && r.nr!=null);
    pl.res={ r:months().map((_,m)=>acct.reduce((s,r)=>s+(pl[r.nr ?? 0]?.r[m] ?? 0),0)), b:months().map((_,m)=>acct.reduce((s,r)=>s+(pl[r.nr ?? 0]?.b[m] ?? 0),0)) };
    const quarterBudget=quarterlyVat(pl,input.plRows,[],y,0);
    const quarterProjected=quarterlyVat(pl,input.plRows,txns,y,nReal);
    const rows=computeLiquiditySection({pl,plRows:input.plRows,txns,momsBetalt:input.momsByYear ? (input.momsByYear[y] ?? [0,0,0,0]) : input.momsBetalt,bskat:input.rates,andenGeld:input.andenGeldByYear ? (input.andenGeldByYear[y] ?? 0) : input.andenGeld,config:{...input.config,primoSaldo:opening},nReal,year:y,repaymentPlan:input.repaymentPlans?.[y],
      ...(y>2026 ? {budgetMomsPayments:vatPayments(quarterBudget,previousVat,y),projectedMomsPayments:vatPayments(quarterProjected,previousVat,y)} : {})});
    opening=rows.find(r=>r.id==='liq_drift')?.proj?.[11] ?? opening;
    // A payment the next year's repayment plan expects before New Year leaves the bank in December.
    const nextPlan=activeRepaymentPlan(input.repaymentPlans?.[y+1],y+1);
    if(nextPlan && nReal<12) opening-=nextPlan.expectedBskatPaymentBeforeYear;
    previousVat=quarterProjected;
  }
  const computed=opening;
  return {opening:manual(input.year) ?? computed,computed,previousVat};
}
/** Manual 1 January bank balances per year, stored in settings as primo_override_<year>; null or missing means "use the carried balance". */
export function readOpeningOverrides(settings: Record<string, unknown> | undefined | null): Record<number,number> {
  const out:Record<number,number>={};
  for(const [key,value] of Object.entries(settings ?? {})) {
    if(!key.startsWith('primo_override_') || typeof value!=='number' || !Number.isFinite(value)) continue;
    const y=Number(key.slice('primo_override_'.length));
    if(Number.isInteger(y) && y>2026) out[y]=value;
  }
  return out;
}
export function guideSettings(value: unknown): BudgetGuideSettings {
  const v=(value ?? {}) as Partial<BudgetGuideSettings>;
  return {...DEFAULT_BUDGET_SETTINGS,...v,newCountPct:{...DEFAULT_BUDGET_SETTINGS.newCountPct,...v.newCountPct},sentOfferProb:{...DEFAULT_BUDGET_SETTINGS.sentOfferProb,...v.sentOfferProb}};
}
