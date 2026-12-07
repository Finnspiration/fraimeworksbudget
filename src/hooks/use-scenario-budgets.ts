import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { PLRow } from '@/data/budget-constants';
import { computeVersionedPL, scenarioBudgetRows, SCENARIO_LABELS, type BudgetVersion } from '@/lib/budget-comparison';
import type { PLValues } from '@/lib/budget-utils';
import type { BudgetScenario } from '@/lib/budget-guide';

export interface ScenarioBudgetOption {
  scenario: BudgetScenario;
  label: string;
  version: number;
  status: string;
  isReference: boolean;
  pl: Record<string | number, PLValues>;
}

/**
 * Budget entries for every scenario of the selected year, so Skat & Moms can estimate
 * VAT and tax on the Forsigtig / Forventet / Ambitiøs budget instead of only the active one.
 */
export function useScenarioBudgets(
  year: number,
  plRows: PLRow[],
  realized: Record<string, number>,
  budgets: BudgetVersion[]
) {
  const rows = useMemo(() => scenarioBudgetRows(budgets, year), [budgets, year]);
  const ids = useMemo(() => rows.map(r => r.id), [rows]);

  const entriesQuery = useQuery({
    queryKey: ['scenario_budget_entries', year, ids.join(',')],
    enabled: ids.length > 0,
    queryFn: async () => {
      const result: Record<string, Record<number, number[]>> = {};
      for (let start = 0; ; start += 1000) {
        const { data, error } = await supabase
          .from('budget_entries')
          .select('budget_id, konto, month_index, amount')
          .in('budget_id', ids)
          .order('id')
          .range(start, start + 999);
        if (error) throw error;
        for (const r of data ?? []) {
          const map = (result[r.budget_id] ??= {});
          (map[r.konto] ??= new Array(12).fill(0))[r.month_index] += Number(r.amount);
        }
        if ((data?.length ?? 0) < 1000) break;
      }
      return result;
    },
  });

  const scenarios = useMemo<ScenarioBudgetOption[]>(
    () => rows.map(r => ({
      scenario: r.scenario as BudgetScenario,
      label: SCENARIO_LABELS[r.scenario as BudgetScenario] ?? r.scenario,
      version: r.version,
      status: r.status,
      isReference: Boolean(r.is_reference),
      pl: computeVersionedPL(realized, entriesQuery.data?.[r.id] ?? {}, plRows),
    })),
    [rows, entriesQuery.data, realized, plRows]
  );

  return { scenarios, isLoading: ids.length > 0 && entriesQuery.isLoading };
}
