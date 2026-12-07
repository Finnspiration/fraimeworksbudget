-- Test data and B-skat changes are rolled back together; no real year is changed.
DO $$
DECLARE b uuid; approvers jsonb; first_user uuid; second_user uuid; next_id integer;
BEGIN
 SELECT value INTO approvers FROM public.settings WHERE key='budgetApprovers';
 first_user:=(approvers->>0)::uuid; second_user:=(approvers->>1)::uuid;
 IF first_user IS NULL OR second_user IS NULL THEN RAISE EXCEPTION 'Two approvers required for test'; END IF;
 IF EXISTS(SELECT 1 FROM public.budgets WHERE year=2096) OR EXISTS(SELECT 1 FROM public.bskat_rates WHERE year=2096) THEN RAISE EXCEPTION 'Test year already in use'; END IF;
 BEGIN
  INSERT INTO public.budgets(year,scenario,name) VALUES(2096,'forventet','FraimeWorks private draw rollback test') RETURNING id INTO b;
  INSERT INTO public.budget_entries(budget_id,konto,month_index,amount,source,overridden) VALUES
   (b,1010,0,100000,'manuel',true),(b,1310,0,-9999,'regel',false),
   (b,2216,0,-25000,'loen',false),(b,2217,0,-12500,'loen',false);
  SELECT coalesce(max(id),0)+1 INTO next_id FROM public.bskat_rates;
  INSERT INTO public.bskat_rates(id,year,forfald,belob,betalt,betalt_dato) VALUES
   (next_id,2096,'20-01-2096',0,100,'2096-01-20'),
   (next_id+1,2096,'01-03-2096',0,0,''),
   (next_id+2,2096,'10-11-2096',0,0,'');
  PERFORM set_config('request.jwt.claim.sub',first_user::text,true);
  PERFORM public.budget_lifecycle(b,'select','{"opening":150000,"skatPct":22,"previousVat":[0,0,0,0],"bufferKr":50000}');
  PERFORM public.budget_lifecycle(b,'approve');
  PERFORM set_config('request.jwt.claim.sub',second_user::text,true);
  PERFORM public.budget_lifecycle(b,'approve');
  -- Types swapped: gross on 2216 is deductible, net on 2217 is added back.
  INSERT INTO public.budget_salaries(year,person,konto,monthly_amount,from_month,to_month,method) VALUES(2096,'A',2216,25000,1,1,'brutto'),(2096,'B',2217,12500,1,1,'netto');
  PERFORM public.budget_transfer_tax(b);
  IF (SELECT sum(belob) FROM public.bskat_rates WHERE year=2096)<>14300.22 THEN RAISE EXCEPTION 'Salary type must decide the tax basis, got %',(SELECT sum(belob) FROM public.bskat_rates WHERE year=2096); END IF;
  DELETE FROM public.budget_salaries WHERE year=2096;
  PERFORM public.budget_transfer_tax(b);
  IF (SELECT sum(belob) FROM public.bskat_rates WHERE year=2096)<>17050.22 THEN RAISE EXCEPTION 'Tax basis must add back 2216 only and deduct Finns gross salary'; END IF;
  IF (SELECT belob FROM public.bskat_rates WHERE year=2096 AND forfald='20-01-2096')<>5683.41 THEN RAISE EXCEPTION 'January split differs from preview'; END IF;
  IF (SELECT belob FROM public.bskat_rates WHERE year=2096 AND forfald='01-03-2096')<>5683.41 THEN RAISE EXCEPTION 'March split differs from preview'; END IF;
  IF (SELECT belob FROM public.bskat_rates WHERE year=2096 AND forfald='10-11-2096')<>5683.40 THEN RAISE EXCEPTION 'November rounding differs from preview'; END IF;
  IF (SELECT betalt FROM public.bskat_rates WHERE year=2096 AND forfald='20-01-2096')<>100 THEN RAISE EXCEPTION 'Existing payment changed'; END IF;
  RAISE EXCEPTION USING ERRCODE='ZX001',MESSAGE='rollback';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN RAISE NOTICE 'PASS: only Charlottes draw added back, Finns gross salary deducted; per-date tax split agrees with preview; payment preserved; all test writes rolled back';
 END;
END $$;