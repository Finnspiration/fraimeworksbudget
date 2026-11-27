CREATE TABLE public.budget_cost_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year integer NOT NULL,
  budget_id uuid NULL REFERENCES public.budgets(id) ON DELETE CASCADE,
  konto integer NOT NULL,
  method text NOT NULL CHECK (method IN ('abonnement', 'som2026', 'fast', 'pct_omsaetning', 'fravalgt')),
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  excluded_entry_ids integer[] NOT NULL DEFAULT '{}'::integer[],
  note text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX budget_cost_rules_year_konto_shared_uidx
  ON public.budget_cost_rules (year, konto) WHERE budget_id IS NULL;
CREATE UNIQUE INDEX budget_cost_rules_budget_konto_uidx
  ON public.budget_cost_rules (budget_id, konto) WHERE budget_id IS NOT NULL;
CREATE INDEX budget_cost_rules_year_idx ON public.budget_cost_rules (year);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_cost_rules TO authenticated;
GRANT ALL ON public.budget_cost_rules TO service_role;

ALTER TABLE public.budget_cost_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Approved users full access"
ON public.budget_cost_rules
FOR ALL
TO authenticated
USING ((SELECT public.is_approved((SELECT auth.uid()))))
WITH CHECK ((SELECT public.is_approved((SELECT auth.uid()))));

CREATE TABLE public.budget_salaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year integer NOT NULL,
  budget_id uuid NULL REFERENCES public.budgets(id) ON DELETE CASCADE,
  person text NOT NULL,
  konto integer NOT NULL,
  monthly_amount numeric NOT NULL DEFAULT 0,
  from_month integer NOT NULL DEFAULT 1 CHECK (from_month >= 1 AND from_month <= 12),
  to_month integer NOT NULL DEFAULT 12 CHECK (to_month >= 1 AND to_month <= 12),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX budget_salaries_year_idx ON public.budget_salaries (year);
CREATE INDEX budget_salaries_budget_id_idx ON public.budget_salaries (budget_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_salaries TO authenticated;
GRANT ALL ON public.budget_salaries TO service_role;

ALTER TABLE public.budget_salaries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Approved users full access"
ON public.budget_salaries
FOR ALL
TO authenticated
USING ((SELECT public.is_approved((SELECT auth.uid()))))
WITH CHECK ((SELECT public.is_approved((SELECT auth.uid()))));