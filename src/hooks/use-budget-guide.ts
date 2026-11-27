import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { PLRow, Transaction } from '@/data/budget-constants';
import {
  DEFAULT_BUDGET_SETTINGS,
  proposeCostRules,
  proposeSalaries,
  computeGuideEntries,
  type BudgetScenario,
  type CostRule,
  type SalaryRule,
  type FutureExpenseLite,
  type GuideEntry,
  type BudgetGuideSettings,
} from '@/lib/budget-guide';

const SCENARIOS: { key: BudgetScenario; label: string }[] = [
  { key: 'forsigtig', label: 'Forsigtig' },
  { key: 'forventet', label: 'Forventet' },
  { key: 'ambitiøs', label: 'Ambitiøs' },
];

export function useBudgetGuide(
  year: number,
  plRows: PLRow[],
  allTxns: Transaction[],
  futureExpenses: FutureExpenseLite[]
) {
  const qc = useQueryClient();

  const { data: drafts = [], isLoading: loadingDrafts } = useQuery({
    queryKey: ['guide_drafts', year],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('budgets')
        .select('*')
        .eq('year', year)
        .eq('status', 'kladde')
        .order('scenario');
      if (error) throw error;
      return data || [];
    },
  });

  const { data: costRules = [], isLoading: loadingCosts } = useQuery({
    queryKey: ['guide_cost_rules', year],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('budget_cost_rules')
        .select('*')
        .eq('year', year)
        .is('budget_id', null)
        .order('konto');
      if (error) throw error;
      return (data || []).map(r => ({
        id: r.id,
        year: r.year,
        budget_id: r.budget_id,
        konto: r.konto,
        method: r.method as CostRule['method'],
        params: (r.params || {}) as CostRule['params'],
        excluded_entry_ids: r.excluded_entry_ids || [],
        note: r.note,
      })) as CostRule[];
    },
  });

  const { data: salaries = [], isLoading: loadingSalaries } = useQuery({
    queryKey: ['guide_salaries', year],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('budget_salaries')
        .select('*')
        .eq('year', year)
        .is('budget_id', null)
        .order('created_at');
      if (error) throw error;
      return (data || []).map(r => ({
        id: r.id,
        year: r.year,
        budget_id: r.budget_id,
        person: r.person,
        konto: r.konto,
        monthly_amount: Number(r.monthly_amount),
        from_month: r.from_month,
        to_month: r.to_month,
      })) as SalaryRule[];
    },
  });

  const { data: budget2026 = {} as Record<number, number[]> } = useQuery({
    queryKey: ['guide_budget_2026'],
    queryFn: async () => {
      const { data: b2026 } = await supabase
        .from('budgets')
        .select('id')
        .eq('year', 2026)
        .eq('is_active', true)
        .maybeSingle();
      if (!b2026?.id) return {};
      const { data } = await supabase
        .from('budget_entries')
        .select('konto, month_index, amount')
        .eq('budget_id', b2026.id);
      const map: Record<number, number[]> = {};
      for (const e of data || []) {
        if (!map[e.konto]) map[e.konto] = new Array(12).fill(0);
        map[e.konto][e.month_index] = Number(e.amount);
      }
      return map;
    },
  });

  const settings: BudgetGuideSettings = {
    ...DEFAULT_BUDGET_SETTINGS,
    ...((drafts[0]?.settings as Partial<BudgetGuideSettings>) || {}),
  };

  /** Regenerate budget_entries for all 3 draft budgets, preserving overridden=true entries. */
  const syncDraftEntries = useCallback(async (
    targetDrafts: { id: string }[],
    nextCostRules: CostRule[],
    nextSalaries: SalaryRule[],
    priceIncreasePct: number
  ) => {
    for (const draft of targetDrafts) {
      const { data: existing } = await supabase
        .from('budget_entries')
        .select('konto, month_index, amount, source, overridden')
        .eq('budget_id', draft.id);

      const existingEntries: GuideEntry[] = (existing || []).map(e => ({
        konto: e.konto,
        month_index: e.month_index,
        amount: Number(e.amount),
        source: e.source as GuideEntry['source'],
        overridden: Boolean(e.overridden),
      }));

      const computed = computeGuideEntries({
        costRules: nextCostRules,
        salaries: nextSalaries,
        txns: allTxns,
        priceIncreasePct,
        existingEntries,
      });

      // Delete only non-overridden entries, then upsert non-overridden computed entries
      await supabase
        .from('budget_entries')
        .delete()
        .eq('budget_id', draft.id)
        .eq('overridden', false);

      const toInsert = computed
        .filter(e => !e.overridden)
        .map(e => ({
          budget_id: draft.id,
          konto: e.konto,
          month_index: e.month_index,
          amount: e.amount,
          source: e.source,
          overridden: false,
        }));

      for (let i = 0; i < toInsert.length; i += 50) {
        await supabase
          .from('budget_entries')
          .upsert(toInsert.slice(i, i + 50), { onConflict: 'budget_id,konto,month_index' });
      }
    }
    qc.invalidateQueries({ queryKey: ['db_budget'] });
    qc.invalidateQueries({ queryKey: ['db_budgets'] });
  }, [allTxns, qc]);

  const startOrOpenDrafts = useCallback(async () => {
    let currentDrafts = drafts;
    if (currentDrafts.length === 0) {
      const toCreate = SCENARIOS.map(s => ({
        year,
        scenario: s.key,
        name: `Budget ${year} (${s.label})`,
        status: 'kladde',
        is_active: false,
        version: 1,
        settings: DEFAULT_BUDGET_SETTINGS as unknown as Record<string, never>,
      }));
      const { data, error } = await supabase.from('budgets').insert(toCreate).select('*');
      if (error) throw error;
      currentDrafts = data || [];
    }

    let currentCostRules = costRules;
    if (currentCostRules.length === 0) {
      const proposed = proposeCostRules({
        year,
        plRows,
        txns: allTxns,
        budget2026,
        futureExpenses,
      });
      if (proposed.length > 0) {
        const { data, error } = await supabase
          .from('budget_cost_rules')
          .insert(
            proposed.map(r => ({
              year: r.year,
              budget_id: null,
              konto: r.konto,
              method: r.method,
              params: r.params as unknown as Record<string, never>,
              excluded_entry_ids: r.excluded_entry_ids,
            }))
          )
          .select('*');
        if (error) throw error;
        currentCostRules = (data || []).map(r => ({
          id: r.id,
          year: r.year,
          budget_id: r.budget_id,
          konto: r.konto,
          method: r.method as CostRule['method'],
          params: (r.params || {}) as CostRule['params'],
          excluded_entry_ids: r.excluded_entry_ids || [],
          note: r.note,
        }));
      }
    }

    let currentSalaries = salaries;
    if (currentSalaries.length === 0) {
      const proposed = proposeSalaries(year, allTxns);
      const { data, error } = await supabase
        .from('budget_salaries')
        .insert(
          proposed.map(s => ({
            year: s.year,
            budget_id: null,
            person: s.person,
            konto: s.konto,
            monthly_amount: s.monthly_amount,
            from_month: s.from_month,
            to_month: s.to_month,
          }))
        )
        .select('*');
      if (error) throw error;
      currentSalaries = (data || []).map(r => ({
        id: r.id,
        year: r.year,
        budget_id: r.budget_id,
        person: r.person,
        konto: r.konto,
        monthly_amount: Number(r.monthly_amount),
        from_month: r.from_month,
        to_month: r.to_month,
      }));
    }

    await syncDraftEntries(currentDrafts, currentCostRules, currentSalaries, settings.priceIncreasePct);
    qc.invalidateQueries({ queryKey: ['guide_drafts', year] });
    qc.invalidateQueries({ queryKey: ['guide_cost_rules', year] });
    qc.invalidateQueries({ queryKey: ['guide_salaries', year] });
  }, [drafts, costRules, salaries, year, plRows, allTxns, budget2026, futureExpenses, settings.priceIncreasePct, syncDraftEntries, qc]);

  const updatePriceIncreasePct = useCallback(async (pct: number) => {
    const nextSettings = { ...settings, priceIncreasePct: pct };
    for (const d of drafts) {
      await supabase
        .from('budgets')
        .update({ settings: nextSettings as unknown as Record<string, never>, updated_at: new Date().toISOString() })
        .eq('id', d.id);
    }
    qc.invalidateQueries({ queryKey: ['guide_drafts', year] });
    await syncDraftEntries(drafts, costRules, salaries, pct);
  }, [drafts, costRules, salaries, settings, year, syncDraftEntries, qc]);

  const updateCostRule = useCallback(async (rule: CostRule) => {
    if (!rule.id) return;
    await supabase
      .from('budget_cost_rules')
      .update({
        method: rule.method,
        params: rule.params as unknown as Record<string, never>,
        excluded_entry_ids: rule.excluded_entry_ids,
        note: rule.note ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', rule.id);
    const nextRules = costRules.map(r => (r.id === rule.id ? rule : r));
    qc.setQueryData(['guide_cost_rules', year], nextRules);
    await syncDraftEntries(drafts, nextRules, salaries, settings.priceIncreasePct);
  }, [costRules, drafts, salaries, settings.priceIncreasePct, year, syncDraftEntries, qc]);

  const addSalary = useCallback(async () => {
    const { data, error } = await supabase
      .from('budget_salaries')
      .insert({
        year,
        budget_id: null,
        person: 'Ny medarbejder',
        konto: 2210,
        monthly_amount: 0,
        from_month: 1,
        to_month: 12,
      })
      .select('*')
      .single();
    if (error) throw error;
    const added: SalaryRule = {
      id: data.id,
      year: data.year,
      budget_id: data.budget_id,
      person: data.person,
      konto: data.konto,
      monthly_amount: Number(data.monthly_amount),
      from_month: data.from_month,
      to_month: data.to_month,
    };
    const nextSalaries = [...salaries, added];
    qc.setQueryData(['guide_salaries', year], nextSalaries);
    await syncDraftEntries(drafts, costRules, nextSalaries, settings.priceIncreasePct);
  }, [year, salaries, drafts, costRules, settings.priceIncreasePct, syncDraftEntries, qc]);

  const updateSalary = useCallback(async (row: SalaryRule) => {
    if (!row.id) return;
    await supabase
      .from('budget_salaries')
      .update({
        person: row.person,
        konto: row.konto,
        monthly_amount: row.monthly_amount,
        from_month: row.from_month,
        to_month: row.to_month,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id);
    const nextSalaries = salaries.map(s => (s.id === row.id ? row : s));
    qc.setQueryData(['guide_salaries', year], nextSalaries);
    await syncDraftEntries(drafts, costRules, nextSalaries, settings.priceIncreasePct);
  }, [salaries, drafts, costRules, settings.priceIncreasePct, year, syncDraftEntries, qc]);

  const deleteSalary = useCallback(async (id: string) => {
    await supabase.from('budget_salaries').delete().eq('id', id);
    const nextSalaries = salaries.filter(s => s.id !== id);
    qc.setQueryData(['guide_salaries', year], nextSalaries);
    await syncDraftEntries(drafts, costRules, nextSalaries, settings.priceIncreasePct);
  }, [salaries, drafts, costRules, settings.priceIncreasePct, year, syncDraftEntries, qc]);

  return {
    drafts,
    costRules,
    salaries,
    budget2026,
    settings,
    isLoading: loadingDrafts || loadingCosts || loadingSalaries,
    startOrOpenDrafts,
    updatePriceIncreasePct,
    updateCostRule,
    addSalary,
    updateSalary,
    deleteSalary,
  };
}