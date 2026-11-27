CREATE TABLE public.budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year integer NOT NULL,
  scenario text NOT NULL CHECK (scenario IN ('forsigtig', 'forventet', 'ambitiøs')),
  name text NOT NULL,
  status text NOT NULL DEFAULT 'kladde' CHECK (status IN ('kladde', 'godkendt', 'erstattet')),
  is_active boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  parent_id uuid NULL REFERENCES public.budgets(id) ON DELETE SET NULL,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  approvals jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX budgets_one_active_per_year ON public.budgets (year) WHERE is_active = true;
CREATE INDEX budgets_year_idx ON public.budgets (year);
CREATE INDEX budgets_parent_id_idx ON public.budgets (parent_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.budgets TO authenticated;
GRANT ALL ON public.budgets TO service_role;

ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Approved users full access"
ON public.budgets
FOR ALL
TO authenticated
USING ((SELECT public.is_approved((SELECT auth.uid()))))
WITH CHECK ((SELECT public.is_approved((SELECT auth.uid()))));

ALTER TABLE public.budget_entries
  ADD COLUMN budget_id uuid REFERENCES public.budgets(id) ON DELETE CASCADE,
  ADD COLUMN source text NOT NULL DEFAULT 'manuel' CHECK (source IN ('manuel', 'driver', 'opgave', 'abonnement', 'loen', 'regel')),
  ADD COLUMN overridden boolean NOT NULL DEFAULT false;

INSERT INTO public.budgets (year, scenario, name, status, is_active, version)
VALUES (2026, 'forventet', 'Budget 2026', 'godkendt', true, 1);

UPDATE public.budget_entries
SET budget_id = (
  SELECT id FROM public.budgets WHERE year = 2026 AND is_active = true LIMIT 1
)
WHERE budget_id IS NULL;

ALTER TABLE public.budget_entries
  ALTER COLUMN budget_id SET NOT NULL;

ALTER TABLE public.budget_entries
  DROP CONSTRAINT IF EXISTS budget_entries_konto_month_index_key;

ALTER TABLE public.budget_entries
  ADD CONSTRAINT budget_entries_budget_id_konto_month_index_key UNIQUE (budget_id, konto, month_index);