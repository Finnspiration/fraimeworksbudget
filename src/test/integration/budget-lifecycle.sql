-- Run against the application database using an administrative test connection.
-- All writes are rolled back inside the exception block; no real year is changed.
DO $$
DECLARE b uuid; r uuid; finn uuid; charlotte uuid; denied boolean;
BEGIN
 SELECT id INTO finn FROM public.profiles WHERE approved AND name ILIKE '%Finn%' LIMIT 1;
 SELECT id INTO charlotte FROM public.profiles WHERE approved AND name ILIKE '%Charlotte%' LIMIT 1;
 BEGIN
  INSERT INTO public.budgets(year,scenario,name) VALUES(2097,'forventet','FraimeWorks rollback test') RETURNING id INTO b;
  INSERT INTO public.budget_entries(budget_id,konto,month_index,amount,source,overridden) VALUES(b,1010,0,100000,'manuel',true),(b,1310,0,-1000,'regel',false);
  INSERT INTO public.budget_cost_rules(year,konto,method,params) VALUES(2097,1310,'fast','{"monthly":[1000]}');
  PERFORM set_config('request.jwt.claim.sub',finn::text,true);
  PERFORM public.budget_lifecycle(b,'select','{"opening":150000,"skatPct":45,"previousVat":[0,0,0,0],"bufferKr":50000}');
  PERFORM public.budget_lifecycle(b,'approve');
  PERFORM public.budget_lifecycle(b,'approve');
  IF (SELECT status FROM public.budgets WHERE id=b)<>'kladde' OR (SELECT jsonb_array_length(approvals) FROM public.budgets WHERE id=b)<>1 THEN RAISE EXCEPTION 'One approver activated the budget'; END IF;
  denied:=false;
  BEGIN PERFORM public.budget_replace_entries(b,'[]'); EXCEPTION WHEN OTHERS THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Locked entries changed'; END IF;
  PERFORM set_config('request.jwt.claim.sub',charlotte::text,true);
  PERFORM public.budget_lifecycle(b,'approve');
  IF NOT EXISTS(SELECT 1 FROM public.budgets WHERE id=b AND status='godkendt' AND is_active) THEN RAISE EXCEPTION 'Both approvals failed to activate'; END IF;
  r:=public.budget_lifecycle(b,'revision');
  IF NOT EXISTS(SELECT 1 FROM public.budgets WHERE id=r AND parent_id=b AND version=2 AND approvals='[]' AND status='kladde') THEN RAISE EXCEPTION 'Revision identity incorrect'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.budget_cost_rules WHERE budget_id=r AND konto=1310) THEN RAISE EXCEPTION 'Rules not copied'; END IF;
  PERFORM public.budget_replace_entries(r,'[{"konto":1010,"month_index":0,"amount":1,"source":"driver"},{"konto":1310,"month_index":0,"amount":-2000,"source":"regel"}]');
  IF (SELECT amount FROM public.budget_entries WHERE budget_id=r AND konto=1010)<>100000 THEN RAISE EXCEPTION 'Override lost'; END IF;
  PERFORM public.budget_lifecycle(r,'select','{"opening":150000,"skatPct":45,"previousVat":[0,0,0,0],"bufferKr":50000}');
  PERFORM public.budget_lifecycle(r,'approve');
  PERFORM set_config('request.jwt.claim.sub',finn::text,true);
  PERFORM public.budget_lifecycle(r,'approve');
  IF NOT EXISTS(SELECT 1 FROM public.budgets WHERE id=b AND status='erstattet' AND NOT is_active) OR NOT EXISTS(SELECT 1 FROM public.budgets WHERE id=r AND status='godkendt' AND is_active) THEN RAISE EXCEPTION 'Replacement failed'; END IF;
  PERFORM public.budget_transfer_tax(r);
  IF (SELECT sum(belob) FROM public.bskat_rates WHERE year=2097)<>44100 THEN RAISE EXCEPTION 'Tax split incorrect'; END IF;
  RAISE EXCEPTION USING ERRCODE='ZX001', MESSAGE='rollback';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN RAISE NOTICE 'PASS: budget approval and revision lifecycle';
 END;
END $$;
