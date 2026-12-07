import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { useAuth } from '@/contexts/AuthContext';
import type { useBudgetGuide } from './use-budget-guide';
import type { BskatRate, LiquidityConfig, PLRow, Transaction } from '@/data/budget-constants';
import { computeScenarioFigures, openingForYear, readOpeningOverrides, guideSettings, type BudgetVersion, type FinancialContext, type RuleSnapshot } from '@/lib/budget-comparison';
import type { GuideEntry, BudgetScenario } from '@/lib/budget-guide';
import { toast } from 'sonner';
import { readRepaymentPlan, repaymentKey, type RepaymentPlan } from '@/lib/repayment-plan';

type Guide = ReturnType<typeof useBudgetGuide>;
export function useBudgetComparison(guide: Guide, input: {year:number; plRows:PLRow[]; txns:Transaction[]; config:LiquidityConfig; rates:BskatRate[]; momsBetalt:number[]; momsByYear?:Record<number,number[]>; andenGeldByYear?:Record<number,number>; repaymentPlans?:Record<number,RepaymentPlan>; nReal:number; skatPct:number; andenGeld:number}) {
  const qc=useQueryClient();
  const {user,isAdmin}=useAuth();
  const [busy,setBusy]=useState(false);
  const settingsQuery=useQuery({queryKey:['db_settings'],queryFn:async()=>{
    const {data,error}=await supabase.from('settings').select('*'); if(error) throw error;
    return Object.fromEntries((data ?? []).map(r=>[r.key,r.value]));
  }});
  const profilesQuery=useQuery({queryKey:['budget_approver_profiles'],queryFn:async()=>{
    const {data,error}=await supabase.from('profiles').select('id,name,approved').eq('approved',true).order('name');
    if(error) throw error; return data ?? [];
  }});
  const budgetsQuery=useQuery({queryKey:['db_budgets'],queryFn:async()=>{
    const {data,error}=await supabase.from('budgets').select('*').order('year').order('version');
    if(error) throw error; return data ?? [];
  }});
  const entryQuery=useQuery({queryKey:['comparison_entries',input.year,guide.versions.map(b=>`${b.id}:${b.status}:${b.frozen}`).join(',')],queryFn:async()=>{
    const rows: (GuideEntry & {budget_id:string})[]=[];
    for(let start=0;;start+=1000) {
      const {data,error}=await supabase.from('budget_entries').select('*').order('id').range(start,start+999);
      if(error) throw error;
      rows.push(...(data ?? []).map(r=>({...r,amount:Number(r.amount),source:r.source as GuideEntry['source']})));
      if((data?.length ?? 0)<1000) break;
    }
    const result:Record<string,GuideEntry[]>={};
    rows.forEach(r=>{(result[r.budget_id] ??= []).push(r);}); return result;
  }});
  const context=useMemo(()=>({
    ...openingForYear({...input,openingOverrides:readOpeningOverrides(settingsQuery.data),budgets:(budgetsQuery.data ?? []) as BudgetVersion[],entries:entryQuery.data ?? {}}),
    skatPct:input.skatPct, bufferKr:Number(settingsQuery.data?.bufferKr ?? guide.settings.bufferKr ?? 50000),
    repaymentPlan: readRepaymentPlan(settingsQuery.data?.[repaymentKey(input.year)],input.year,Number(settingsQuery.data?.[`anden_geld_${input.year}`] ?? 0)),
  }),[input,guide.settings.bufferKr,budgetsQuery.data,entryQuery.data,settingsQuery.data]);
  const rules:RuleSnapshot={costRules:guide.costRules,salaries:guide.salaries,drivers:guide.drivers,knownJobs:guide.knownJobs};
  const comparisons=guide.versions.filter(b=>b.version===Math.max(...guide.versions.map(b=>b.version))).map(b=>{
    const snap=b.rule_snapshot as Partial<RuleSnapshot>;
    const ownRules=snap?.costRules ? snap as RuleSnapshot : rules;
    const frozenContext=b.financial_context as Partial<FinancialContext>;
    const ctx=b.frozen && frozenContext.opening!=null ? {...context,...frozenContext,repaymentPlan:frozenContext.repaymentPlan} : context;
    return {budget:b,figures:computeScenarioFigures({ ...input, scenario:b.scenario as BudgetScenario,
      rules:ownRules,settings:guideSettings(b.settings),entries:entryQuery.data ? entryQuery.data[b.id] ?? [] : undefined,context:ctx })};
  });
  // During a revision, keep the other original scenarios visible as immutable references.
  for(const b of guide.versions.filter(b=>b.is_reference && !comparisons.some(c=>c.budget.scenario===b.scenario))) {
    const snap=b.rule_snapshot as RuleSnapshot;
    comparisons.push({budget:b,figures:computeScenarioFigures({...input,scenario:b.scenario as BudgetScenario,rules:snap.costRules ? snap : rules,
      settings:guideSettings(b.settings),entries:entryQuery.data?.[b.id],context:{...context,...b.financial_context as Partial<FinancialContext>,repaymentPlan:(b.financial_context as Partial<FinancialContext>)?.repaymentPlan}})});
  }
  comparisons.sort((a,b)=>['forsigtig','forventet','ambitiøs'].indexOf(a.budget.scenario)-['forsigtig','forventet','ambitiøs'].indexOf(b.budget.scenario));
  const refresh=async()=>{
    await Promise.all(['guide_drafts','guide_cost_rules','guide_salaries','guide_drivers','guide_known_jobs','db_budgets','db_budget','year_liquidity_entries','comparison_entries','db_bskat','db_settings'].map(key=>qc.invalidateQueries({queryKey:[key]})));
  };
  const act=async(id:string,action:string)=>{
    setBusy(true);
    try {
      await guide.flush();
      const {error}=await supabase.rpc('budget_lifecycle',{_id:id,_action:action,_context:context as unknown as Json});
      if(error) throw error;
      await refresh();
      toast.success(`FraimeWorks: ${action==='approve' ? 'Godkendelse gemt' : action==='revision' ? 'Revision oprettet' : action==='cancel' ? 'Godkendelse afbrudt' : 'Scenarie valgt til godkendelse'}`);
    } catch(e) {toast.error(`FraimeWorks: ${e instanceof Error ? e.message : (e as {message?:string})?.message ?? 'Handlingen mislykkedes'}`);} finally {setBusy(false);}
  };
  const setApprovers=async(ids:string[])=>{
    setBusy(true); try {const {error}=await supabase.rpc('budget_set_approvers',{_users:ids});if(error) throw error;await refresh();toast.success('FraimeWorks: Godkendere gemt');}
    catch(e){toast.error(`FraimeWorks: ${(e as {message?:string})?.message ?? 'Kunne ikke gemme godkendere'}`);} finally{setBusy(false);}
  };
  const transferTax=async(id:string)=>{
    setBusy(true);try{const {error}=await supabase.rpc('budget_transfer_tax',{_id:id});if(error) throw error;await refresh();toast.success('FraimeWorks: B-skatforslag overført til Skat-fanen');}
    catch(e){toast.error(`FraimeWorks: ${(e as {message?:string})?.message ?? 'Overførslen mislykkedes'}`);}finally{setBusy(false);}
  };
  return {comparisons,versions: guide.versions,context,profiles:profilesQuery.data ?? [],approvers:(settingsQuery.data?.budgetApprovers ?? []) as string[],user,isAdmin,busy,act,setApprovers,transferTax,
    loading:entryQuery.isLoading || budgetsQuery.isLoading || settingsQuery.isLoading,error:entryQuery.error ?? budgetsQuery.error ?? profilesQuery.error};
}
