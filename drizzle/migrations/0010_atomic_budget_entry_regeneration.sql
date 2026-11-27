CREATE OR REPLACE FUNCTION public.budget_lock_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE v_budget uuid; v_year integer; v_locked boolean; j_new jsonb:=to_jsonb(NEW); j_old jsonb:=to_jsonb(OLD); j jsonb;
BEGIN
 IF current_user IN ('postgres','supabase_admin') THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 j:=CASE WHEN TG_OP='DELETE' THEN j_old ELSE j_new END;
 IF TG_TABLE_NAME='settings' THEN
  IF j->>'key'='budgetApprovers' THEN RAISE EXCEPTION 'FraimeWorks: Brug godkenderindstillingerne til at ændre godkendere'; END IF;
 ELSIF TG_TABLE_NAME='budgets' THEN
  PERFORM pg_advisory_xact_lock(5750,(j->>'year')::integer);
  IF TG_OP='INSERT' THEN
   IF NEW.status <> 'kladde' OR NEW.is_active OR NEW.frozen OR NEW.is_reference OR NEW.selected_for_approval OR NEW.approvals <> '[]'::jsonb OR NEW.rule_snapshot <> '{}'::jsonb OR NEW.parent_id IS NOT NULL OR NEW.version <> 1 OR EXISTS(SELECT 1 FROM public.budgets WHERE year=NEW.year AND status IN ('godkendt','erstattet')) THEN RAISE EXCEPTION 'FraimeWorks: Brug revisionsflowet for et godkendt år'; END IF;
  ELSE
   IF OLD.status <> 'kladde' OR OLD.frozen THEN RAISE EXCEPTION 'FraimeWorks: Budgettet er låst'; END IF;
   IF TG_OP='UPDATE' AND (NEW.status <> OLD.status OR NEW.is_active <> OLD.is_active OR NEW.frozen <> OLD.frozen OR NEW.is_reference <> OLD.is_reference OR NEW.selected_for_approval <> OLD.selected_for_approval OR NEW.approvals <> OLD.approvals OR NEW.rule_snapshot <> OLD.rule_snapshot OR NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.version <> OLD.version OR NEW.year <> OLD.year OR NEW.scenario <> OLD.scenario) THEN RAISE EXCEPTION 'FraimeWorks: Brug godkendelsesflowet'; END IF;
  END IF;
 ELSE
  IF TG_OP='UPDATE' AND (j_new->'budget_id' IS DISTINCT FROM j_old->'budget_id' OR j_new->'year' IS DISTINCT FROM j_old->'year') THEN RAISE EXCEPTION 'FraimeWorks: Budgettilknytning kan ikke flyttes'; END IF;
  v_budget:=(j->>'budget_id')::uuid;
  IF v_budget IS NOT NULL THEN
   SELECT year INTO v_year FROM public.budgets WHERE id=v_budget;
   PERFORM pg_advisory_xact_lock(5750,v_year);
   SELECT status <> 'kladde' OR frozen INTO v_locked FROM public.budgets WHERE id=v_budget;
   IF coalesce(v_locked,true) THEN RAISE EXCEPTION 'FraimeWorks: Budgettet er låst'; END IF;
  ELSE
   v_year:=(j->>'year')::integer;
   PERFORM pg_advisory_xact_lock(5750,v_year);
   IF EXISTS(SELECT 1 FROM public.budgets WHERE year=v_year AND (status <> 'kladde' OR frozen)) THEN RAISE EXCEPTION 'FraimeWorks: Fælles regler er låst; lav en revision'; END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.budget_replace_entries(_id uuid, _entries jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.budgets;
BEGIN
 IF NOT public.is_approved(auth.uid()) THEN RAISE EXCEPTION 'FraimeWorks: Log ind som godkendt bruger'; END IF;
 SELECT * INTO b FROM public.budgets WHERE id=_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'FraimeWorks: Budgettet findes ikke'; END IF;
 PERFORM pg_advisory_xact_lock(5750,b.year);
 SELECT * INTO b FROM public.budgets WHERE id=_id FOR UPDATE;
 IF b.status <> 'kladde' OR b.frozen OR b.is_reference THEN RAISE EXCEPTION 'FraimeWorks: Budgettet er låst'; END IF;
 DELETE FROM public.budget_entries WHERE budget_id=b.id AND NOT overridden;
 INSERT INTO public.budget_entries(budget_id,konto,month_index,amount,source,overridden)
 SELECT b.id,x.konto,x.month_index,x.amount,x.source,false FROM jsonb_to_recordset(_entries) x(konto integer,month_index integer,amount numeric,source text)
 WHERE x.month_index BETWEEN 0 AND 11 AND NOT EXISTS(SELECT 1 FROM public.budget_entries e WHERE e.budget_id=b.id AND e.konto=x.konto AND e.month_index=x.month_index AND e.overridden);
END $$;
REVOKE ALL ON FUNCTION public.budget_replace_entries(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.budget_replace_entries(uuid,jsonb) TO authenticated;