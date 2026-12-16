import { describe,it,expect } from 'vitest';
import { computeScenarioFigures, computeRealBreakEven, ownerDrawKonti, computeVersionedPL, dueDatesForYear, splitTax, hasBothApprovals, isBudgetLocked, revisionIdentity, guideStartState, openingForYear, readOpeningOverrides, scenarioBudgetRows, vatPayments, BUSINESS_BREAK_EVEN, BUSINESS_THRESHOLD, type RuleSnapshot, type FinancialContext, type BudgetVersion } from './budget-comparison';
import { computeBudgetMomsPerMonth } from './budget-utils';
import { DEFAULT_BUDGET_SETTINGS, salaryType, type GuideEntry } from './budget-guide';
import { type PLRow, type BskatRate, INIT_LIQUIDITY_CONFIG, type Transaction } from '@/data/budget-constants';
const plRows:PLRow[]=[{t:'acct',nr:1010,moms:'U25'},{t:'total',id:'oms',sum:'range:1000-1099'},{t:'acct',nr:1310,moms:'I25'},{t:'acct',nr:2217,grp:'loen'},{t:'res',id:'res',sum:'range:1000-4999'},{t:'bal',nr:5820}];
const rules:RuleSnapshot={costRules:[],salaries:[{year:2027,person:'Charlotte',konto:2217,monthly_amount:1000,from_month:1,to_month:12}],drivers:[],knownJobs:[]};
const context:FinancialContext={opening:150000,skatPct:45,previousVat:[0,0,0,0],bufferKr:50000};
const rates:BskatRate[]=[1,3,5,7,9,11].map((m,i)=>({id:i,forfald:`20-${String(m).padStart(2,'0')}-2026`,belob:0,betalt:0,betaltDato:''}));
const entries:GuideEntry[]=Array.from({length:12},(_,m)=>[{konto:1010,month_index:m,amount:10000,source:'driver' as const,overridden:false},{konto:1310,month_index:m,amount:-2000,source:'regel' as const,overridden:false},{konto:2217,month_index:m,amount:-1000,source:'loen' as const,overridden:false}]).flat();
const figures=(extra:Partial<Parameters<typeof computeScenarioFigures>[0]>={})=>computeScenarioFigures({year:2027,scenario:'forventet',rules,settings:DEFAULT_BUDGET_SETTINGS,plRows,txns:[],entries,rates,context,...extra});
describe('Phase 5 scenario figures',()=>{
 it('compares original and revised revenue even when imported total IDs differ',()=>{const rows=plRows.map(r=>r.id==='oms' ? {...r,id:'t1099'} : r.id==='res' ? {...r,id:'t4990'} : r);const original=computeVersionedPL({}, {1010:Array(12).fill(10000),1310:Array(12).fill(-2000)},rows);const revised=computeVersionedPL({}, {1010:Array(12).fill(12000),1310:Array(12).fill(-2000)},rows);expect(original.oms.b[0]).toBe(10000);expect(revised.oms.b[0]).toBe(12000);expect(original.res.b[0]).toBe(8000);expect(revised.res.b[0]).toBe(10000);});
 it('estimates tax at 45% after deducting Finns gross salary and splits it over six inherited due dates',()=>{const f=figures();expect(f.result).toEqual(Array(12).fill(7000));expect(f.tax).toBe(37800);expect(f.afterTax).toBe(46200);expect(f.proposedRates.map(r=>r.belob)).toEqual(Array(6).fill(6300));expect(f.proposedRates[0].forfald).toBe('20-01-2027');});
 it('never estimates negative tax',()=>{const f=figures({entries:[{konto:1310,month_index:0,amount:-5000,source:'regel',overridden:false}]});expect(f.tax).toBe(0);expect(f.afterTax).toBe(-5000);});
 it('uses existing dates in the target year instead of the fallback',()=>{expect(dueDatesForYear([...rates,{...rates[0],forfald:'20-03-2027'}],2027,2026)).toEqual(['20-03-2027']);});
 it('preserves cents when tax does not divide evenly',()=>{const r=splitTax(100,['20-01-2027','20-03-2027','20-05-2027']);expect(r.map(r=>r.belob)).toEqual([33.33,33.33,33.34]);expect(r.reduce((s,r)=>s+r.belob,0)).toBe(100);});
 it('computes real monthly break-even after B-skat and counts revenue months strictly above it',()=>{const f=figures();expect(f.breakEven).toBe(3000);expect(f.above).toEqual([0,1,2,3,4,5,6,7,8,9,10,11]);const sparse=figures({entries:entries.filter(e=>e.konto!==1010 || e.month_index<3)});expect(sparse.above).toEqual([0,1,2]);});
 it('includes B-skat on Charlotte\'s withdrawals in real break-even',()=>{const r={...rules,salaries:[{...rules.salaries[0],konto:2216}]};const rows=plRows.map(x=>x.nr===2217?{...x,nr:2216}:x);const f=figures({rules:r,plRows:rows,entries:entries.map(e=>e.konto===2217?{...e,konto:2216}:e)});expect(f.breakEven).toBe(3819);});
 it('recalculates Jonathan\'s revenue-share fee at the break-even revenue',()=>{const jr={year:2027,person:'Jonathan',konto:1310,monthly_amount:0,from_month:1,to_month:12,method:'pct_over' as const,pct:50,threshold:60000};const f=figures({rules:{...rules,salaries:[...rules.salaries,jr]},entries:entries.map(e=>e.konto===1310?{...e,amount:-60000}:e)});expect(f.breakEven).toBe(62000);});
 it('respects the subcontractor\'s active months when solving real break-even',()=>{const jr={year:2027,person:'Jonathan',konto:1310,monthly_amount:0,from_month:1,to_month:6,method:'pct_over' as const,pct:50,threshold:60000};const breakEven=computeRealBreakEven({currentRevenue:[0],costs:[191521],fixedSalaries:[450000],ownerDraw:300000,skatPct:50,costRules:[],salaryRules:[jr]});expect(breakEven).toBe(84614);const honorar=6*(breakEven-60000)*0.5;const result=breakEven*12-191521-450000-honorar;const tax=(result+300000)*0.5;expect(result-tax).toBeGreaterThanOrEqual(0);expect(result-tax).toBeLessThan(5);});
 it('uses the business-plan references of 47,800 and 60,000',()=>{expect(BUSINESS_BREAK_EVEN).toBe(47800);expect(BUSINESS_THRESHOLD).toBe(60000);});
 it('projects bank with 2027 VAT payments in June, September and December',()=>{const f=figures();expect(f.bank[0]).toBe(152700);expect(f.bank[1]).toBe(161700);expect(f.bank[5]).toBe(179100);expect(f.bank[8]).toBe(187500);expect(f.bank[11]).toBe(202200);});
 it('includes last-year Q3/Q4 VAT in January and April',()=>{const f=figures({context:{...context,previousVat:[0,0,4000,3000]}});expect(f.bank[0]).toBe(148700);expect(f.bank[3]).toBe(166400);});
 it('keeps non-VAT revenue and costs net in cashflow, and ignores balance rows',()=>{const f=figures({plRows:plRows.map(r=>({...r,moms:null})),entries:[...entries,{konto:5820,month_index:0,amount:999999,source:'manuel',overridden:true}]});expect(f.bank[0]).toBe(150700);expect(f.tax).toBe(37800);});
 it('reports lowest month and months below the 50,000 buffer',()=>{const f=figures({context:{...context,opening:40000}});expect(f.lowest).toBe(42700);expect(f.lowestMonth).toBe(0);expect(f.belowBuffer).toEqual([0]);});
 it('distributes new engagement starts by seasonal weights and scenario factor',()=>{const driver={year:2027,type:'indgang' as const,count:12,price:10000,invoicing:'start' as const,duration_months:1,konto:1010};const f=figures({scenario:'forsigtig',rules:{...rules,drivers:[driver]},settings:{...DEFAULT_BUDGET_SETTINGS,seasonWeights:Array(12).fill(1)}});f.starts.forEach(v=>expect(v).toBeCloseTo(0.7,10));});
 it('carries the previous year hybrid bank balance into next year opening',()=>{const b={id:'prev',year:2026,is_active:true} as BudgetVersion;const txns=[{dato:'2026-01-01',konto:5820,belob:5000,moms:null,source:'economic'}] as Transaction[];const r=openingForYear({year:2027,budgets:[b],entries:{prev:[]},txns,plRows,config:{...INIT_LIQUIDITY_CONFIG,primoSaldo:150000,driftskontoKonti:[5820]},rates:[],momsBetalt:[],nReal:9,andenGeld:0});expect(r.opening).toBe(155000);});
 it('lets a manual 1 January balance replace the carried one, and carries it into the following year',()=>{const b={id:'prev',year:2026,is_active:true} as BudgetVersion;const txns=[{dato:'2026-01-01',konto:5820,belob:5000,moms:null,source:'economic'}] as Transaction[];const base={budgets:[b],entries:{prev:[]},txns,plRows,config:{...INIT_LIQUIDITY_CONFIG,primoSaldo:150000,driftskontoKonti:[5820]},rates:[],momsBetalt:[],nReal:9,andenGeld:0};
  const r=openingForYear({...base,year:2027,openingOverrides:{2027:-120000}});expect(r.opening).toBe(-120000);expect(r.computed).toBe(155000);
  expect(openingForYear({...base,year:2027,openingOverrides:{}}).opening).toBe(155000);
  const next=openingForYear({...base,year:2028,openingOverrides:{2027:-120000}});const auto=openingForYear({...base,year:2028});expect(next.opening-auto.opening).toBe(-275000);});
 it('reads manual opening balances only from numeric primo_override settings after 2026',()=>{expect(readOpeningOverrides({primo_override_2027:-120000,primo_override_2028:'auto',primo_override_2026:5,primo_override_x:1,anden_geld_2027:9})).toEqual({2027:-120000});});
});
describe('approval and revision rules',()=>{
 it('requires both distinct designated approvers, not two approvals from the same person',()=>{const a={user_id:'Finn',at:'2026-11-27'};expect(hasBothApprovals(['Finn','Charlotte'],[a])).toBe(false);expect(hasBothApprovals(['Finn','Charlotte'],[a,a])).toBe(false);expect(hasBothApprovals(['Finn','Charlotte'],[a,{...a,user_id:'Charlotte'}])).toBe(true);expect(hasBothApprovals(['Finn','Finn'],[a,a])).toBe(false);});
 it('locks approved, replaced, selected and reference budgets but not ordinary drafts',()=>{expect(isBudgetLocked({status:'godkendt',frozen:false,is_reference:false})).toBe(true);expect(isBudgetLocked({status:'erstattet',frozen:false,is_reference:false})).toBe(true);expect(isBudgetLocked({status:'kladde',frozen:true,is_reference:false})).toBe(true);expect(isBudgetLocked({status:'kladde',frozen:false,is_reference:true})).toBe(true);expect(isBudgetLocked({status:'kladde',frozen:false,is_reference:false})).toBe(false);});
 it('starts a new draft version with a parent and no inherited approvals',()=>{expect(revisionIdentity({id:'approved',version:1})).toEqual({parent_id:'approved',version:2,status:'kladde',is_active:false,approvals:[]});});
 it('opens a separate 2026 sandbox beside the approved active budget',()=>{expect(guideStartState(2026,[{status:'godkendt',frozen:true,is_reference:false,version:1}])).toEqual({canStart:true,hasEditableDraft:false,nextVersion:2});});
 it('opens existing editable drafts instead of creating another version',()=>{expect(guideStartState(2026,[{status:'kladde',frozen:false,is_reference:false,version:2}])).toEqual({canStart:true,hasEditableDraft:true,nextVersion:3});});
 it('does not restart a year with a draft awaiting approval',()=>{expect(guideStartState(2026,[{status:'kladde',frozen:true,is_reference:false,version:2}]).canStart).toBe(false);});
 it('keeps years before 2026 and approved future years without drafts closed',()=>{expect(guideStartState(2025,[]).canStart).toBe(false);expect(guideStartState(2027,[{status:'godkendt',frozen:true,is_reference:false,version:1}]).canStart).toBe(false);});
});
describe('VAT payments per accounting year',()=>{
 it('uses only the carried year\'s own VAT payments for the opening balance',()=>{const b={id:'prev',year:2026,is_active:true} as BudgetVersion;const base={year:2027,budgets:[b],entries:{prev:[]},txns:[] as Transaction[],plRows,config:{...INIT_LIQUIDITY_CONFIG,primoSaldo:100000,driftskontoKonti:[5820]},rates:[],momsBetalt:[0,0,0,0],nReal:12,andenGeld:0};const none=openingForYear({...base,momsByYear:{2027:[9000,9000,0,0]}});const paid=openingForYear({...base,momsByYear:{2026:[0,0,0,0],2027:[9000,9000,0,0]}});expect(none.opening).toBe(paid.opening);});
 it('pays 2027 Q1-Q3 in June, September and December, never Q4 in 2027',()=>{
  expect(vatPayments([1000,2000,3000,4000],[0,0,4000,3000],2027)).toEqual([4000,0,0,3000,0,1000,0,0,2000,0,0,3000]);
 });
 it('pays 2027 Q4 once in March 2028 without repeating Q3',()=>{
  expect(vatPayments([0,0,0,0],[1000,2000,3000,4000],2028)).toEqual([0,0,4000,0,0,0,0,0,0,0,0,0]);
 });
});

describe('Scenario budget rows shown in Skat & Moms',()=>{
 const row=(o:Partial<BudgetVersion>&{id:string;year:number;scenario:string;version:number})=>({status:'kladde',is_active:false,frozen:false,is_reference:false,parent_id:null,name:'',settings:null,approvals:null,rule_snapshot:null,financial_context:null,...o}) as BudgetVersion;
 it('uses the newest non-reference version, not the approved budget beside it',()=>{
  const budgets=[row({id:'a',year:2026,scenario:'forventet',version:1,status:'godkendt',is_active:true}),row({id:'b',year:2026,scenario:'forsigtig',version:2}),row({id:'c',year:2026,scenario:'forventet',version:2}),row({id:'d',year:2026,scenario:'ambitiøs',version:2})];
  expect(scenarioBudgetRows(budgets,2026).map(b=>[b.scenario,b.version])).toEqual([['forsigtig',2],['forventet',2],['ambitiøs',2]]);
 });
 it('returns nothing for a year without budget rows',()=>{expect(scenarioBudgetRows([row({id:'a',year:2027,scenario:'forventet',version:1})],2026)).toEqual([]);});
 it('fills a scenario the newest version lacks from its reference row',()=>{
  const budgets=[row({id:'a',year:2027,scenario:'forventet',version:2}),row({id:'r',year:2027,scenario:'forsigtig',version:1,is_reference:true})];
  expect(scenarioBudgetRows(budgets,2027).map(b=>[b.id,b.is_reference])).toEqual([['r',true],['a',false]]);
 });
 it('estimates different VAT for two scenarios because each has its own budget entries',()=>{
  const low=computeVersionedPL({},{1010:Array(12).fill(10000),1310:Array(12).fill(-2000)},plRows);
  const high=computeVersionedPL({},{1010:Array(12).fill(20000),1310:Array(12).fill(-4000)},plRows);
  expect(computeBudgetMomsPerMonth(low,plRows).salgs[0]).toBe(2500);
  expect(computeBudgetMomsPerMonth(high,plRows).salgs[0]).toBe(5000);
 });
});
describe('Subcontractor fee kept apart from salary and costs',()=>{
 it('keeps fixed salary identical across scenarios and does not shrink costs',()=>{
  const jr={year:2027,person:'Jonathan',konto:1310,monthly_amount:0,from_month:1,to_month:12,method:'pct_over' as const,pct:50,threshold:60000};
  const r={...rules,salaries:[...rules.salaries,jr]};
  const fee=(rev:number)=>Array.from({length:12},(_,m)=>[{konto:1010,month_index:m,amount:rev,source:'driver' as const,overridden:false},{konto:1310,month_index:m,amount:-2000-Math.max(0,rev-60000)/2,source:'loen' as const,overridden:false},{konto:2217,month_index:m,amount:-1000,source:'loen' as const,overridden:false}]).flat();
  const low=figures({rules:r,entries:fee(70000)}), high=figures({rules:r,entries:fee(100000)});
  expect(low.salaries).toEqual(high.salaries);expect(low.salaries[0]).toBe(1000);
  expect(low.costs[0]).toBe(2000);expect(high.costs[0]).toBe(2000);
  expect(low.honorar[0]).toBe(5000);expect(high.honorar[0]).toBe(20000);
 });
});
describe('Per-person salary lines',()=>{ it('lists each fixed salary and fee separately',()=>{const r={...rules,salaries:[...rules.salaries,{year:2027,person:'Jonathan',konto:1310,monthly_amount:0,from_month:1,to_month:12,method:'pct_over' as const,pct:50,threshold:5000}]};const f=figures({rules:r});expect(f.people).toEqual([{person:'Charlotte',kind:'loen',total:12000},{person:'Jonathan',kind:'honorar',total:30000}]);});});
describe('Owner draw added back to tax basis',()=>{ it('taxes result before Charlotte\'s 2216 withdrawals',()=>{const r={...rules,salaries:[{...rules.salaries[0],konto:2216}]};const rows=plRows.map(x=>x.nr===2217?{...x,nr:2216}:x);const f=figures({rules:r,plRows:rows,entries:entries.map(e=>e.konto===2217?{...e,konto:2216}:e)});expect(f.taxBasis).toBe(96000);expect(f.tax).toBe(43200);});});
describe('Finns gross salary (Danløn) is deductible, Charlottes withdrawal is not',()=>{
 it('adds back only Charlottes withdrawal and deducts Finns gross salary, including manual entry amounts',()=>{
  const rows:PLRow[]=[...plRows,{t:'acct',nr:2216,grp:'loen'}];
  const ownEntries:GuideEntry[]=[{konto:1010,month_index:0,amount:100000,source:'driver',overridden:false},{konto:1310,month_index:0,amount:-10000,source:'regel',overridden:false},{konto:2216,month_index:0,amount:-25000,source:'loen',overridden:false},{konto:2217,month_index:0,amount:-12500,source:'manuel',overridden:true}];
  const f=figures({plRows:rows,entries:ownEntries});
  expect(f.result[0]).toBe(52500);
  expect(f.taxBasis).toBe(77500);
  expect(f.tax).toBe(34875);
 });
 it('taxes the same amount on 2217 as salary less than on 2216 as private draw',()=>{
  const finn=figures();
  const charlotte=figures({plRows:plRows.map(r=>r.nr===2217?{...r,nr:2216}:r),entries:entries.map(e=>e.konto===2217?{...e,konto:2216}:e)});
  expect(finn.taxBasis).toBe(84000);
  expect(finn.tax).toBe(37800);
  expect(charlotte.taxBasis).toBe(96000);
  expect(charlotte.tax).toBe(43200);
  expect(finn.breakEven).toBeLessThan(charlotte.breakEven);
 });
 it('matches per-date transfer amounts with an uneven tax split',()=>{
  const dates=dueDatesForYear([{...rates[0],forfald:'10-11-2096'},{...rates[0],forfald:'20-01-2096'},{...rates[0],forfald:'01-03-2096'}],2096);
  expect(splitTax(77501*0.22,dates).map(r=>[r.forfald,r.belob])).toEqual([['20-01-2096',5683.41],['01-03-2096',5683.41],['10-11-2096',5683.4]]);
 });
});

describe('Salary type decides the tax treatment',()=>{
 const base=rules.salaries[0];
 it('adds a net monthly draw back to the tax basis whatever account it is on',()=>{
  const f=figures({rules:{...rules,salaries:[{...base,method:'netto'}]}});
  expect(f.result).toEqual(Array(12).fill(7000));
  expect(f.taxBasis).toBe(96000);
  expect(f.tax).toBe(43200);
 });
 it('deducts a gross salary via payroll, also on account 2216',()=>{
  const rows=plRows.map(x=>x.nr===2217?{...x,nr:2216}:x);
  const f=figures({rules:{...rules,salaries:[{...base,konto:2216,method:'brutto'}]},plRows:rows,entries:entries.map(e=>e.konto===2217?{...e,konto:2216}:e)});
  expect(f.taxBasis).toBe(84000);
  expect(f.tax).toBe(37800);
 });
 it('never adds a subcontractor fee back',()=>{
  expect(ownerDrawKonti([{konto:1310,method:'pct_over'},{konto:2217,method:'brutto'},{konto:2216,method:'netto'}])).toEqual([2216]);
 });
 it('reads rows saved before the types existed as net on 2216 and gross elsewhere',()=>{
  expect(salaryType({konto:2216,method:'fast'})).toBe('netto');
  expect(salaryType({konto:2217})).toBe('brutto');
  expect(ownerDrawKonti([])).toEqual([2216]);
 });
});
