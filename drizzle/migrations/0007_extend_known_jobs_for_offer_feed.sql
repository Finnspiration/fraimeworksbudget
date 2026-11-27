ALTER TABLE public.budget_known_jobs
  ALTER COLUMN probability DROP NOT NULL,
  ALTER COLUMN probability DROP DEFAULT,
  ADD COLUMN customer_name text NULL,
  ADD COLUMN linked_offer_id text NULL,
  ADD COLUMN offer_status text NULL CHECK (offer_status IN ('sendt', 'accepteret'));

CREATE INDEX budget_known_jobs_linked_offer_idx
  ON public.budget_known_jobs (linked_offer_id) WHERE linked_offer_id IS NOT NULL;