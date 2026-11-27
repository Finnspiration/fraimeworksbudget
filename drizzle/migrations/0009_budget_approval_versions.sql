ALTER TABLE public.budgets ADD COLUMN selected_for_approval boolean NOT NULL DEFAULT false, ADD COLUMN is_reference boolean NOT NULL DEFAULT false, ADD COLUMN frozen boolean NOT NULL DEFAULT false, ADD COLUMN rule_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb, ADD COLUMN financial_context jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.bskat_rates ADD COLUMN year integer NOT NULL DEFAULT 2026;
UPDATE public.bskat_rates SET year = substring(forfald from '[0-9]{4}$')::integer WHERE forfald ~ '[0-9]{4}$';
CREATE INDEX bskat_rates_year_idx ON public.bskat_rates(year);
CREATE OR REPLACE FUNCTION public.budget_rules_snapshot(_year integer, _budget uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT jsonb_build_object('costRules',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.budget_cost_rules t WHERE year=_year AND (budget_id=_budget OR (_budget IS NULL AND budget_id IS NULL))),'[]'::jsonb),'salaries',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.budget_salaries t WHERE year=_year AND (budget_id=_budget OR (_budget IS NULL AND budget_id IS NULL))),'[]'::jsonb),'drivers',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.budget_drivers t WHERE year=_year AND (budget_id=_budget OR (_budget IS NULL AND budget_id IS NULL))),'[]'::jsonb),'knownJobs',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM public.budget_known_jobs t WHERE year=_year AND (budget_id=_budget OR (_budget IS NULL AND budget_id IS NULL))),'[]'::jsonb)); $$;
REVOKE ALL ON FUNCTION public.budget_rules_snapshot(integer,uuid) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.budget_lock_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE v_budget uuid; v_year integer; v_locked boolean;
BEGIN
 IF current_user IN ('postgres','supabase_admin') THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 IF TG_TABLE_NAME='settings' THEN
  IF (CASE WHEN TG_OP='DELETE' THEN OLD.key ELSE NEW.key END)='budgetApprovers' THEN RAISE EXCEPTION 'FraimeWorks: Brug godkenderindstillingerne til at ændre godkendere'; END IF;
 ELSIF TG_TABLE_NAME='budgets' THEN
  IF TG_OP='INSERT' THEN
   IF NEW.status <> 'kladde' OR NEW.is_active OR NEW.frozen OR NEW.is_reference OR NEW.selected_for_approval OR NEW.approvals <> '[]'::jsonb OR NEW.rule_snapshot <> '{}'::jsonb OR NEW.parent_id IS NOT NULL OR NEW.version <> 1 THEN RAISE EXCEPTION 'FraimeWorks: Budgetstatus kan kun ændres gennem godkendelse'; END IF;
  ELSE
   IF OLD.status <> 'kladde' OR OLD.frozen THEN RAISE EXCEPTION 'FraimeWorks: Budgettet er låst'; END IF;
   IF TG_OP='UPDATE' AND (NEW.status <> OLD.status OR NEW.is_active <> OLD.is_active OR NEW.frozen <> OLD.frozen OR NEW.is_reference <> OLD.is_reference OR NEW.selected_for_approval <> OLD.selected_for_approval OR NEW.approvals <> OLD.approvals OR NEW.rule_snapshot <> OLD.rule_snapshot OR NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.version <> OLD.version OR NEW.year <> OLD.year OR NEW.scenario <> OLD.scenario) THEN RAISE EXCEPTION 'FraimeWorks: Brug godkendelsesflowet'; END IF;
  END IF;
 ELSE
  IF TG_OP='UPDATE' AND NEW.budget_id IS DISTINCT FROM OLD.budget_id THEN RAISE EXCEPTION 'FraimeWorks: Budgettilknytning kan ikke flyttes'; END IF;
  IF TG_OP='UPDATE' AND TG_TABLE_NAME <> 'budget_entries' AND NEW.year <> OLD.year THEN RAISE EXCEPTION 'FraimeWorks: Budgetåret kan ikke flyttes'; END IF;
  v_budget := CASE WHEN TG_OP='DELETE' THEN OLD.budget_id ELSE NEW.budget_id END;
  IF v_budget IS NOT NULL THEN
   SELECT status <> 'kladde' OR frozen INTO v_locked FROM public.budgets WHERE id=v_budget FOR SHARE;
   IF coalesce(v_locked,true) THEN RAISE EXCEPTION 'FraimeWorks: Budgettet er låst'; END IF;
  ELSE
   v_year := CASE WHEN TG_OP='DELETE' THEN OLD.year ELSE NEW.year END;
   IF EXISTS(SELECT 1 FROM public.budgets WHERE year=v_year AND (status <> 'kladde' OR frozen)) THEN RAISE EXCEPTION 'FraimeWorks: Fælles regler er låst; lav en revision'; END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
CREATE TRIGGER budgets_lock BEFORE INSERT OR UPDATE OR DELETE ON public.budgets FOR EACH ROW EXECUTE FUNCTION public.budget_lock_guard();
CREATE TRIGGER entries_lock BEFORE INSERT OR UPDATE OR DELETE ON public.budget_entries FOR EACH ROW EXECUTE FUNCTION public.budget_lock_guard();
CREATE TRIGGER costs_lock BEFORE INSERT OR UPDATE OR DELETE ON public.budget_cost_rules FOR EACH ROW EXECUTE FUNCTION public.budget_lock_guard();
CREATE TRIGGER salaries_lock BEFORE INSERT OR UPDATE OR DELETE ON public.budget_salaries FOR EACH ROW EXECUTE FUNCTION public.budget_lock_guard();
CREATE TRIGGER drivers_lock BEFORE INSERT OR UPDATE OR DELETE ON public.budget_drivers FOR EACH ROW EXECUTE FUNCTION public.budget_lock_guard();
CREATE TRIGGER jobs_lock BEFORE INSERT OR UPDATE OR DELETE ON public.budget_known_jobs FOR EACH ROW EXECUTE FUNCTION public.budget_lock_guard();
CREATE TRIGGER approvers_guard BEFORE INSERT OR UPDATE OR DELETE ON public.settings FOR EACH ROW EXECUTE FUNCTION public.budget_lock_guard();
CREATE OR REPLACE FUNCTION public.budget_set_approvers(_users uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF NOT public.has_role(auth.uid(),'admin') OR NOT public.is_approved(auth.uid()) THEN RAISE EXCEPTION 'FraimeWorks: Kun administratorer kan ændre godkendere'; END IF;
 IF cardinality(_users) <> 2 OR _users[1]=_users[2] OR (SELECT count(*) FROM public.profiles WHERE approved AND id=ANY(_users)) <> 2 THEN RAISE EXCEPTION 'FraimeWorks: Vælg to forskellige godkendte brugere'; END IF;
 IF EXISTS(SELECT 1 FROM public.budgets WHERE selected_for_approval AND status='kladde') THEN RAISE EXCEPTION 'FraimeWorks: Afbryd først den igangværende godkendelse'; END IF;
 INSERT INTO public.settings(key,value) VALUES('budgetApprovers',to_jsonb(_users)) ON CONFLICT(key) DO UPDATE SET value=excluded.value;
END $$;
CREATE OR REPLACE FUNCTION public.budget_lifecycle(_id uuid, _action text, _context jsonb DEFAULT '{}'::jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.budgets; v_users jsonb; v_snapshot jsonb; v_new uuid; v_user uuid:=auth.uid(); v_scope uuid; v_version integer; v_item jsonb;
BEGIN
 IF NOT public.is_approved(v_user) THEN RAISE EXCEPTION 'FraimeWorks: Log ind som godkendt bruger'; END IF;
 SELECT * INTO b FROM public.budgets WHERE id=_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'FraimeWorks: Budgettet findes ikke'; END IF;
 PERFORM pg_advisory_xact_lock(5750,b.year);
 SELECT * INTO b FROM public.budgets WHERE id=_id FOR UPDATE;
 IF _action='select' THEN
  IF b.status <> 'kladde' OR b.frozen THEN RAISE EXCEPTION 'FraimeWorks: Budgettet er låst'; END IF;
  SELECT value INTO v_users FROM public.settings WHERE key='budgetApprovers';
  IF jsonb_array_length(coalesce(v_users,'[]'::jsonb)) <> 2 OR (SELECT count(DISTINCT p.id) FROM public.profiles p WHERE p.approved AND to_jsonb(p.id)=ANY(ARRAY(SELECT value FROM jsonb_array_elements(v_users)))) <> 2 THEN RAISE EXCEPTION 'FraimeWorks: Vælg først to godkendere'; END IF;
  IF EXISTS(SELECT 1 FROM public.budgets WHERE year=b.year AND selected_for_approval AND status='kladde') THEN RAISE EXCEPTION 'FraimeWorks: Et scenarie er allerede valgt'; END IF;
  v_scope:= CASE WHEN b.parent_id IS NOT NULL THEN b.id ELSE NULL END;
  v_snapshot:=public.budget_rules_snapshot(b.year,v_scope);
  UPDATE public.budgets SET frozen=true, rule_snapshot=v_snapshot, financial_context=_context, updated_at=now() WHERE year=b.year AND version=b.version AND status='kladde';
  UPDATE public.budgets SET selected_for_approval=true,approvals='[]'::jsonb WHERE id=b.id;
 ELSIF _action='cancel' THEN
  IF b.status <> 'kladde' OR NOT b.selected_for_approval THEN RAISE EXCEPTION 'FraimeWorks: Ingen igangværende godkendelse'; END IF;
  UPDATE public.budgets SET frozen=false, selected_for_approval=false,approvals='[]'::jsonb WHERE year=b.year AND version=b.version AND status='kladde';
 ELSIF _action='approve' THEN
  IF b.status <> 'kladde' OR NOT b.selected_for_approval THEN RAISE EXCEPTION 'FraimeWorks: Vælg først et scenarie'; END IF;
  SELECT value INTO v_users FROM public.settings WHERE key='budgetApprovers';
  IF NOT coalesce(v_users @> jsonb_build_array(v_user),false) OR (SELECT count(DISTINCT p.id) FROM public.profiles p WHERE approved AND to_jsonb(p.id)=ANY(ARRAY(SELECT value FROM jsonb_array_elements(v_users)))) <> 2 THEN RAISE EXCEPTION 'FraimeWorks: Kun de to godkendere kan godkende'; END IF;
  IF NOT b.approvals @> jsonb_build_array(jsonb_build_object('user_id',v_user)) THEN b.approvals:=b.approvals || jsonb_build_array(jsonb_build_object('user_id',v_user,'at',now())); END IF;
  UPDATE public.budgets SET approvals=b.approvals, updated_at=now() WHERE id=b.id;
  IF (SELECT count(DISTINCT a->>'user_id') FROM jsonb_array_elements(b.approvals) a WHERE v_users @> jsonb_build_array(a->>'user_id'))=2 THEN
   UPDATE public.budgets SET status='erstattet',is_active=false WHERE year=b.year AND is_active;
   UPDATE public.budgets SET status='godkendt',is_active=true,selected_for_approval=false,frozen=true WHERE id=b.id;
   UPDATE public.budgets SET is_reference=true,frozen=true WHERE year=b.year AND version=b.version AND id<>b.id AND status='kladde';
  END IF;
 ELSIF _action='revision' THEN
  IF b.status <> 'godkendt' OR NOT b.is_active THEN RAISE EXCEPTION 'FraimeWorks: Kun det aktive godkendte budget kan revideres'; END IF;
  IF EXISTS(SELECT 1 FROM public.budgets WHERE parent_id=b.id AND status='kladde' AND NOT is_reference) THEN SELECT id INTO v_new FROM public.budgets WHERE parent_id=b.id AND status='kladde' AND NOT is_reference LIMIT 1; RETURN v_new; END IF;
  v_snapshot:= CASE WHEN b.rule_snapshot='{}'::jsonb THEN public.budget_rules_snapshot(b.year,NULL) ELSE b.rule_snapshot END;
  SELECT coalesce(max(version),b.version)+1 INTO v_version FROM public.budgets WHERE year=b.year;
  INSERT INTO public.budgets(year,scenario,name,status,version,parent_id,settings,financial_context) VALUES(b.year,b.scenario,'Budget '||b.year||' · revision '||v_version,'kladde',v_version,b.id,b.settings,b.financial_context) RETURNING id INTO v_new;
  INSERT INTO public.budget_entries(budget_id,konto,month_index,amount,source,overridden) SELECT v_new,konto,month_index,amount,source,overridden FROM public.budget_entries WHERE budget_id=b.id;
  FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(v_snapshot->'costRules','[]')) LOOP INSERT INTO public.budget_cost_rules(year,budget_id,konto,method,params,excluded_entry_ids,note) VALUES(b.year,v_new,(v_item->>'konto')::integer,v_item->>'method',v_item->'params',ARRAY(SELECT jsonb_array_elements_text(v_item->'excluded_entry_ids')::integer),v_item->>'note'); END LOOP;
  FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(v_snapshot->'salaries','[]')) LOOP INSERT INTO public.budget_salaries(year,budget_id,person,konto,monthly_amount,from_month,to_month) VALUES(b.year,v_new,v_item->>'person',(v_item->>'konto')::integer,(v_item->>'monthly_amount')::numeric,(v_item->>'from_month')::integer,(v_item->>'to_month')::integer); END LOOP;
  FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(v_snapshot->'drivers','[]')) LOOP INSERT INTO public.budget_drivers(year,budget_id,type,count,price,invoicing,duration_months,konto,note) VALUES(b.year,v_new,v_item->>'type',(v_item->>'count')::numeric,(v_item->>'price')::numeric,v_item->>'invoicing',(v_item->>'duration_months')::integer,(v_item->>'konto')::integer,v_item->>'note'); END LOOP;
  FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(v_snapshot->'knownJobs','[]')) LOOP INSERT INTO public.budget_known_jobs(year,budget_id,source,source_id,title,amount,probability,months,included,konto,customer_name,linked_offer_id,offer_status,offer_scope,missing_from_feed,needs_month) VALUES(b.year,v_new,v_item->>'source',v_item->>'source_id',v_item->>'title',(v_item->>'amount')::numeric,(v_item->>'probability')::integer,v_item->'months',(v_item->>'included')::boolean,(v_item->>'konto')::integer,v_item->>'customer_name',v_item->>'linked_offer_id',v_item->>'offer_status',v_item->>'offer_scope',coalesce((v_item->>'missing_from_feed')::boolean,false),coalesce((v_item->>'needs_month')::boolean,false)); END LOOP;
  RETURN v_new;
 ELSE RAISE EXCEPTION 'FraimeWorks: Ukendt budgethandling'; END IF;
 RETURN b.id;
END $$;
CREATE OR REPLACE FUNCTION public.budget_transfer_tax(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.budgets; v_tax numeric; v_dates text[]; v_n integer; v_idx integer:=0; v_next integer; v_date text; v_year integer:=extract(year from current_date); v_existing integer;
BEGIN
 IF NOT public.is_approved(auth.uid()) THEN RAISE EXCEPTION 'FraimeWorks: Log ind som godkendt bruger'; END IF;
 SELECT * INTO b FROM public.budgets WHERE id=_id AND status='godkendt' AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'FraimeWorks: Kun det aktive godkendte budget kan overføre B-skat'; END IF;
 PERFORM pg_advisory_xact_lock(5751,0);
 SELECT greatest(coalesce(sum(e.amount),0),0)*coalesce((b.financial_context->>'skatPct')::numeric,(SELECT (value#>>'{}')::numeric FROM public.settings WHERE key='skat_pct'),45)/100 INTO v_tax FROM public.budget_entries e WHERE e.budget_id=b.id AND EXISTS(SELECT 1 FROM public.chart_of_accounts a WHERE a.nr=e.konto AND a.row_type='acct');
 SELECT array_agg(DISTINCT forfald ORDER BY forfald) INTO v_dates FROM public.bskat_rates WHERE year=b.year AND forfald ~ '^[0-9]{2}-[0-9]{2}-[0-9]{4}$';
 IF v_dates IS NULL THEN SELECT array_agg(DISTINCT left(forfald,6)||b.year ORDER BY left(forfald,6)||b.year) INTO v_dates FROM public.bskat_rates WHERE year=v_year AND forfald ~ '^[0-9]{2}-[0-9]{2}-[0-9]{4}$'; END IF;
 IF v_dates IS NULL THEN RAISE EXCEPTION 'FraimeWorks: Ingen B-skat-forfaldsdatoer at kopiere'; END IF;
 v_n:=cardinality(v_dates); SELECT coalesce(max(id),0) INTO v_next FROM public.bskat_rates;
 FOREACH v_date IN ARRAY v_dates LOOP
  v_idx:=v_idx+1; SELECT id INTO v_existing FROM public.bskat_rates WHERE year=b.year AND forfald=v_date ORDER BY id LIMIT 1;
  IF v_existing IS NULL THEN v_next:=v_next+1; INSERT INTO public.bskat_rates(id,year,belob,forfald,betalt,betalt_dato) VALUES(v_next,b.year,CASE WHEN v_idx=v_n THEN v_tax-round(v_tax/v_n,2)*(v_n-1) ELSE round(v_tax/v_n,2) END,v_date,0,'');
  ELSE UPDATE public.bskat_rates SET belob=CASE WHEN v_idx=v_n THEN v_tax-round(v_tax/v_n,2)*(v_n-1) ELSE round(v_tax/v_n,2) END WHERE id=v_existing; END IF;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.budget_lifecycle(uuid,text,jsonb), public.budget_set_approvers(uuid[]), public.budget_transfer_tax(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.budget_lifecycle(uuid,text,jsonb), public.budget_set_approvers(uuid[]), public.budget_transfer_tax(uuid) TO authenticated;
INSERT INTO public.settings(key,value) SELECT 'budgetApprovers',jsonb_agg(id ORDER BY name) FROM public.profiles WHERE approved AND (name ILIKE '%Finn%' OR name ILIKE '%Charlotte%') HAVING count(*)=2 ON CONFLICT(key) DO NOTHING;