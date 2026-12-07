ALTER TABLE public.budget_salaries DROP CONSTRAINT budget_salaries_method_check;
ALTER TABLE public.budget_salaries ADD CONSTRAINT budget_salaries_method_check CHECK (method IN ('fast','netto','brutto','pct_over'));
COMMENT ON COLUMN public.budget_salaries.method IS 'netto = private draw (added back to tax basis), brutto = gross salary via payroll (deductible), pct_over = subcontractor revenue share. fast is DEPRECATED: read as netto on konto 2216, otherwise brutto.';
UPDATE public.budget_salaries SET method = CASE WHEN konto = 2216 THEN 'netto' ELSE 'brutto' END WHERE method = 'fast';

CREATE OR REPLACE FUNCTION public.budget_transfer_tax(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b public.budgets; v_tax numeric; v_dates text[]; v_n integer; v_idx integer:=0; v_next integer; v_date text; v_year integer:=extract(year from current_date); v_existing integer; v_sal jsonb; v_draw integer[];
BEGIN
 IF NOT public.is_approved(auth.uid()) THEN RAISE EXCEPTION 'FraimeWorks: Log ind som godkendt bruger'; END IF;
 SELECT * INTO b FROM public.budgets WHERE id=_id AND status='godkendt' AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'FraimeWorks: Kun det aktive godkendte budget kan overføre B-skat'; END IF;
 PERFORM pg_advisory_xact_lock(5750,b.year);
 PERFORM pg_advisory_xact_lock(5751,0);
 -- Private draws are the accounts of salary rows typed 'netto' (legacy 'fast' on 2216 counts as netto); gross salaries are deductible.
 IF jsonb_typeof(b.rule_snapshot->'salaries')='array' AND jsonb_array_length(b.rule_snapshot->'salaries')>0 THEN v_sal:=b.rule_snapshot->'salaries';
 ELSE SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) INTO v_sal FROM public.budget_salaries t WHERE t.year=b.year AND (t.budget_id=b.id OR t.budget_id IS NULL); END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_sal) s WHERE coalesce(s->>'method','fast')<>'pct_over') THEN v_draw:=ARRAY[2216];
 ELSE SELECT coalesce(array_agg(DISTINCT (s->>'konto')::integer),'{}') INTO v_draw FROM jsonb_array_elements(v_sal) s WHERE s->>'method'='netto' OR (coalesce(s->>'method','fast')='fast' AND (s->>'konto')::integer=2216); END IF;
 SELECT round(greatest(coalesce(sum(e.amount),0),0)*coalesce((b.financial_context->>'skatPct')::numeric,(SELECT (value#>>'{}')::numeric FROM public.settings WHERE key='skat_pct'),45)/100,2) INTO v_tax FROM public.budget_entries e WHERE e.budget_id=b.id AND EXISTS(SELECT 1 FROM public.chart_of_accounts a WHERE a.nr=e.konto AND a.row_type='acct') AND NOT (e.konto = ANY(v_draw));
 SELECT array_agg(d.forfald ORDER BY substring(d.forfald,4,2)::integer,substring(d.forfald,1,2)::integer) INTO v_dates FROM (SELECT DISTINCT forfald FROM public.bskat_rates WHERE year=b.year AND forfald ~ '^[0-9]{2}-[0-9]{2}-[0-9]{4}$') d;
 IF v_dates IS NULL THEN SELECT array_agg(d.forfald ORDER BY substring(d.forfald,4,2)::integer,substring(d.forfald,1,2)::integer) INTO v_dates FROM (SELECT DISTINCT left(forfald,6)||b.year AS forfald FROM public.bskat_rates WHERE year=v_year AND forfald ~ '^[0-9]{2}-[0-9]{2}-[0-9]{4}$') d; END IF;
 IF v_dates IS NULL THEN RAISE EXCEPTION 'FraimeWorks: Ingen B-skat-forfaldsdatoer at kopiere'; END IF;
 v_n:=cardinality(v_dates); SELECT coalesce(max(id),0) INTO v_next FROM public.bskat_rates;
 FOREACH v_date IN ARRAY v_dates LOOP
  v_idx:=v_idx+1; SELECT id INTO v_existing FROM public.bskat_rates WHERE year=b.year AND forfald=v_date ORDER BY id LIMIT 1;
  IF v_existing IS NULL THEN v_next:=v_next+1; INSERT INTO public.bskat_rates(id,year,belob,forfald,betalt,betalt_dato) VALUES(v_next,b.year,CASE WHEN v_idx=v_n THEN v_tax-round(v_tax/v_n,2)*(v_n-1) ELSE round(v_tax/v_n,2) END,v_date,0,'');
  ELSE UPDATE public.bskat_rates SET belob=CASE WHEN v_idx=v_n THEN v_tax-round(v_tax/v_n,2)*(v_n-1) ELSE round(v_tax/v_n,2) END WHERE id=v_existing; END IF;
 END LOOP;
END $function$;