CREATE OR REPLACE FUNCTION public.budget_lock_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
   IF EXISTS(SELECT 1 FROM public.budgets WHERE year=v_year AND (status <> 'kladde' OR frozen))
      AND NOT EXISTS(SELECT 1 FROM public.budgets WHERE year=v_year AND status='kladde' AND NOT frozen AND NOT is_reference AND parent_id IS NULL) THEN
    RAISE EXCEPTION 'FraimeWorks: Fælles regler er låst; lav en revision';
   END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.budget_start_sandbox(_year integer)
RETURNS SETOF public.budgets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_user uuid:=auth.uid(); v_version integer;
BEGIN
 IF NOT public.is_approved(v_user) THEN RAISE EXCEPTION 'FraimeWorks: Log ind som godkendt bruger'; END IF;
 IF _year <> 2026 THEN RAISE EXCEPTION 'FraimeWorks: Sandkassen er kun tilgængelig for 2026'; END IF;
 PERFORM pg_advisory_xact_lock(5750,_year);
 IF NOT EXISTS(SELECT 1 FROM public.budgets WHERE year=_year AND status='godkendt' AND is_active) THEN
  RAISE EXCEPTION 'FraimeWorks: Der findes intet aktivt godkendt budget for 2026';
 END IF;
 IF EXISTS(SELECT 1 FROM public.budgets WHERE year=_year AND status='kladde' AND NOT is_reference AND parent_id IS NULL AND NOT frozen) THEN
  RETURN QUERY SELECT * FROM public.budgets b WHERE b.year=_year AND b.status='kladde' AND NOT b.is_reference AND b.parent_id IS NULL AND NOT b.frozen ORDER BY b.scenario;
  RETURN;
 END IF;
 IF EXISTS(SELECT 1 FROM public.budgets WHERE year=_year AND status='kladde' AND NOT is_reference) THEN
  RAISE EXCEPTION 'FraimeWorks: Åbn den eksisterende kladde eller afslut dens godkendelse først';
 END IF;
 SELECT coalesce(max(version),0)+1 INTO v_version FROM public.budgets WHERE year=_year;
 RETURN QUERY
 WITH inserted AS (
  INSERT INTO public.budgets(year,scenario,name,status,is_active,version,settings)
  SELECT _year,s.scenario,'Sandkasse 2026 ('||s.label||')','kladde',false,v_version,
   '{"newCountPct":{"forsigtig":70,"forventet":100,"ambitiøs":130},"sentOfferProb":{"forsigtig":30,"forventet":50,"ambitiøs":70},"bufferKr":50000,"priceIncreasePct":0,"seasonWeights":[1,1,1,1,1,1,0.3,1,1,1,1,0.5],"revenueTarget":0}'::jsonb
  FROM (VALUES('forsigtig','Forsigtig'),('forventet','Forventet'),('ambitiøs','Ambitiøs')) AS s(scenario,label)
  RETURNING *
 ) SELECT * FROM inserted ORDER BY scenario;
END $function$;

REVOKE ALL ON FUNCTION public.budget_start_sandbox(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.budget_start_sandbox(integer) TO authenticated, service_role;