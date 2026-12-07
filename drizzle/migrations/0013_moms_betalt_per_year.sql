ALTER TABLE public.moms_betalt ADD COLUMN IF NOT EXISTS year integer NOT NULL DEFAULT 2026;
ALTER TABLE public.moms_betalt DROP CONSTRAINT IF EXISTS moms_betalt_pkey;
ALTER TABLE public.moms_betalt ADD CONSTRAINT moms_betalt_pkey PRIMARY KEY (year, quarter);