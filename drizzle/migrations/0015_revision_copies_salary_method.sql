CREATE OR REPLACE FUNCTION public.budget_lifecycle(_id uuid, _action text, _context jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(v_snapshot->'salaries','[]')) LOOP INSERT INTO public.budget_salaries(year,budget_id,person,konto,monthly_amount,from_month,to_month,method,pct,threshold) VALUES(b.year,v_new,v_item->>'person',(v_item->>'konto')::integer,(v_item->>'monthly_amount')::numeric,(v_item->>'from_month')::integer,(v_item->>'to_month')::integer,coalesce(v_item->>'method','fast'),coalesce((v_item->>'pct')::numeric,0),coalesce((v_item->>'threshold')::numeric,0)); END LOOP;
  FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(v_snapshot->'drivers','[]')) LOOP INSERT INTO public.budget_drivers(year,budget_id,type,count,price,invoicing,duration_months,konto,note) VALUES(b.year,v_new,v_item->>'type',(v_item->>'count')::numeric,(v_item->>'price')::numeric,v_item->>'invoicing',(v_item->>'duration_months')::integer,(v_item->>'konto')::integer,v_item->>'note'); END LOOP;
  FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(v_snapshot->'knownJobs','[]')) LOOP INSERT INTO public.budget_known_jobs(year,budget_id,source,source_id,title,amount,probability,months,included,konto,customer_name,linked_offer_id,offer_status,offer_scope,missing_from_feed,needs_month) VALUES(b.year,v_new,v_item->>'source',v_item->>'source_id',v_item->>'title',(v_item->>'amount')::numeric,(v_item->>'probability')::integer,v_item->'months',(v_item->>'included')::boolean,(v_item->>'konto')::integer,v_item->>'customer_name',v_item->>'linked_offer_id',v_item->>'offer_status',v_item->>'offer_scope',coalesce((v_item->>'missing_from_feed')::boolean,false),coalesce((v_item->>'needs_month')::boolean,false)); END LOOP;
  RETURN v_new;
 ELSE RAISE EXCEPTION 'FraimeWorks: Ukendt budgethandling'; END IF;
 RETURN b.id;
END $function$;