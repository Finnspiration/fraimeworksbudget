CREATE TABLE public.budget_drivers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year integer NOT NULL,
  budget_id uuid NULL REFERENCES public.budgets(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('indgang', 'intensiv', 'program', 'coaching')),
  count numeric NOT NULL DEFAULT 0 CHECK (count >= 0),
  price numeric NOT NULL DEFAULT 0 CHECK (price >= 0),
  invoicing text NOT NULL CHECK (invoicing IN ('start', 'start_slut', 'maanedlig')),
  duration_months integer NOT NULL DEFAULT 1 CHECK (duration_months >= 1 AND duration_months <= 120),
  konto integer NOT NULL DEFAULT 1010,
  note text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX budget_drivers_year_type_shared_uidx
  ON public.budget_drivers (year, type) WHERE budget_id IS NULL;
CREATE UNIQUE INDEX budget_drivers_budget_type_uidx
  ON public.budget_drivers (budget_id, type) WHERE budget_id IS NOT NULL;
CREATE INDEX budget_drivers_year_idx ON public.budget_drivers (year);
CREATE INDEX budget_drivers_budget_id_idx ON public.budget_drivers (budget_id);
CREATE INDEX budget_drivers_konto_idx ON public.budget_drivers (konto);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_drivers TO authenticated;
GRANT ALL ON public.budget_drivers TO service_role;

ALTER TABLE public.budget_drivers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Approved users full access"
ON public.budget_drivers
FOR ALL
TO authenticated
USING ((SELECT public.is_approved((SELECT auth.uid()))))
WITH CHECK ((SELECT public.is_approved((SELECT auth.uid()))));

CREATE TABLE public.budget_known_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year integer NOT NULL,
  budget_id uuid NULL REFERENCES public.budgets(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('pipeline', 'tilbud')),
  source_id text NOT NULL,
  title text NOT NULL,
  amount numeric NOT NULL DEFAULT 0,
  probability integer NOT NULL DEFAULT 100 CHECK (probability >= 0 AND probability <= 100),
  months jsonb NOT NULL DEFAULT '[]'::jsonb,
  included boolean NOT NULL DEFAULT true,
  konto integer NOT NULL DEFAULT 1010,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX budget_known_jobs_year_source_shared_uidx
  ON public.budget_known_jobs (year, source, source_id) WHERE budget_id IS NULL;
CREATE UNIQUE INDEX budget_known_jobs_budget_source_uidx
  ON public.budget_known_jobs (budget_id, source, source_id) WHERE budget_id IS NOT NULL;
CREATE INDEX budget_known_jobs_year_idx ON public.budget_known_jobs (year);
CREATE INDEX budget_known_jobs_budget_id_idx ON public.budget_known_jobs (budget_id);
CREATE INDEX budget_known_jobs_konto_idx ON public.budget_known_jobs (konto);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_known_jobs TO authenticated;
GRANT ALL ON public.budget_known_jobs TO service_role;

ALTER TABLE public.budget_known_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Approved users full access"
ON public.budget_known_jobs
FOR ALL
TO authenticated
USING ((SELECT public.is_approved((SELECT auth.uid()))))
WITH CHECK ((SELECT public.is_approved((SELECT auth.uid()))));

WITH years AS (
  SELECT 2027 AS year
  UNION
  SELECT DISTINCT year FROM public.budgets WHERE status = 'kladde'
), defaults AS (
  SELECT * FROM (VALUES
    ('indgang', 'start', 1, 1010),
    ('intensiv', 'start_slut', 2, 1010),
    ('program', 'maanedlig', 12, 1010),
    ('coaching', 'maanedlig', 1, 1050)
  ) AS d(type, invoicing, duration_months, konto)
)
INSERT INTO public.budget_drivers (year, budget_id, type, count, price, invoicing, duration_months, konto)
SELECT y.year, NULL, d.type, 0, 0, d.invoicing, d.duration_months, d.konto
FROM years y CROSS JOIN defaults d
ON CONFLICT DO NOTHING;

UPDATE public.budgets
SET settings = jsonb_set(settings, '{seasonWeights}', '[1,1,1,1,1,1,0.3,1,1,1,1,0.5]'::jsonb, false)
WHERE status = 'kladde'
  AND settings->'seasonWeights' = '[1,1,1,1,1,1,0.5,1,1,1,1,0.5]'::jsonb;