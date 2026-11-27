ALTER TABLE public.budget_known_jobs
  ADD COLUMN offer_scope text NULL CHECK (offer_scope IN ('indgang', 'intensiv', 'program')),
  ADD COLUMN missing_from_feed boolean NOT NULL DEFAULT false,
  ADD COLUMN needs_month boolean NOT NULL DEFAULT false;