import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { ownerDrawKonti, type BudgetVersion } from '@/lib/budget-comparison';
import type { SalaryRule } from '@/lib/budget-guide';

/**
 * Accounts treated as private draws in the year's tax basis. Mirrors budget_transfer_tax:
 * the active budget's frozen salary rules when it has them, otherwise the year's shared rows.
 */
export function useOwnerDrawKonti(year: number, budgets: BudgetVersion[]) {
  const active = useMemo(() => budgets.find(b => b.year === year && b.is_active), [budgets, year]);
  const frozen = (active?.rule_snapshot as { salaries?: SalaryRule[] } | null | undefined)?.salaries;
  const { data } = useQuery({
    queryKey: ['owner_draw_salaries', year, active?.id ?? null],
    queryFn: async () => {
      let q = supabase.from('budget_salaries').select('konto, method, budget_id').eq('year', year);
      q = active?.id ? q.or(`budget_id.is.null,budget_id.eq.${active.id}`) : q.is('budget_id', null);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Pick<SalaryRule, 'konto' | 'method'>[];
    },
  });
  return useMemo(() => ownerDrawKonti(frozen?.length ? frozen : data), [frozen, data]);
}
