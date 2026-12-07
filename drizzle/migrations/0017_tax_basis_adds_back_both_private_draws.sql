CREATE OR REPLACE FUNCTION public.budget_transfer_tax(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.budgets; v_tax numeric; v_dates text[]; v_n integer; v_idx integer:=0; v_next integer; v_date text; v_year integer:=extract(year from current_date); v_existing integer;
BEGIN
 IF NOT public.is_approved(auth.uid()) THEN RAISE EXCEPTION 'FraimeWorks: Log ind som godkendt bruger'; END IF;
 SELECT * INTO b FROM public.budgets WHERE id=_id AND status='godkendt' AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'FraimeWorks: Kun det aktive godkendte budget kan overføre B-skat'; END IF;
 PERFORM pg_advisory_xact_lock(5750,b.year);
 PERFORM pg_advisory_xact_lock(5751,0);
 SELECT round(greatest(coalesce(sum(e.amount),0),0)*coalesce((b.financial_context->>'skatPct')::numeric,(SELECT (value#>>'{}')::numeric FROM public.settings WHERE key='skat_pct'),45)/100,2) INTO v_tax FROM public.budget_entries e WHERE e.budget_id=b.id AND EXISTS(SELECT 1 FROM public.chart_of_accounts a WHERE a.nr=e.konto AND a.row_type='acct') AND e.konto NOT IN (2216,2217);
 SELECT array_agg(d.forfald ORDER BY substring(d.forfald,4,2)::integer,substring(d.forfald,1,2)::integer) INTO v_dates FROM (SELECT DISTINCT forfald FROM public.bskat_rates WHERE year=b.year AND forfald ~ '^[0-9]{2}-[0-9]{2}-[0-9]{4}$') d;
 IF v_dates IS NULL THEN SELECT array_agg(d.forfald ORDER BY substring(d.forfald,4,2)::integer,substring(d.forfald,1,2)::integer) INTO v_dates FROM (SELECT DISTINCT left(forfald,6)||b.year AS forfald FROM public.bskat_rates WHERE year=v_year AND forfald ~ '^[0-9]{2}-[0-9]{2}-[0-9]{4}$') d; END IF;
 IF v_dates IS NULL THEN RAISE EXCEPTION 'FraimeWorks: Ingen B-skat-forfaldsdatoer at kopiere'; END IF;
 v_n:=cardinality(v_dates); SELECT coalesce(max(id),0) INTO v_next FROM public.bskat_rates;
 FOREACH v_date IN ARRAY v_dates LOOP
  v_idx:=v_idx+1; SELECT id INTO v_existing FROM public.bskat_rates WHERE year=b.year AND forfald=v_date ORDER BY id LIMIT 1;
  IF v_existing IS NULL THEN v_next:=v_next+1; INSERT INTO public.bskat_rates(id,year,belob,forfald,betalt,betalt_dato) VALUES(v_next,b.year,CASE WHEN v_idx=v_n THEN v_tax-round(v_tax/v_n,2)*(v_n-1) ELSE round(v_tax/v_n,2) END,v_date,0,'');
  ELSE UPDATE public.bskat_rates SET belob=CASE WHEN v_idx=v_n THEN v_tax-round(v_tax/v_n,2)*(v_n-1) ELSE round(v_tax/v_n,2) END WHERE id=v_existing; END IF;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.budget_transfer_tax(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.budget_transfer_tax(uuid) TO authenticated;