
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'excel';
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS economic_entry_id bigint;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS synced_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS transactions_economic_entry_id_key ON public.transactions(economic_entry_id);

CREATE TABLE public.economic_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL,
  status text NOT NULL DEFAULT 'running',
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  applied_at timestamptz,
  undone_at timestamptz,
  fetched integer NOT NULL DEFAULT 0,
  added integer NOT NULL DEFAULT 0,
  updated integer NOT NULL DEFAULT 0,
  deleted integer NOT NULL DEFAULT 0,
  prev_primo numeric,
  new_primo numeric,
  comparison jsonb,
  links jsonb,
  error text
);
GRANT SELECT ON public.economic_sync_runs TO authenticated;
GRANT ALL ON public.economic_sync_runs TO service_role;
ALTER TABLE public.economic_sync_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved users read sync runs" ON public.economic_sync_runs FOR SELECT TO authenticated USING ((select public.is_approved((select auth.uid()))));
CREATE INDEX economic_sync_runs_started_idx ON public.economic_sync_runs(started_at DESC);

CREATE TABLE public.economic_staging (
  run_id uuid NOT NULL REFERENCES public.economic_sync_runs(id) ON DELETE CASCADE,
  entry_id bigint NOT NULL,
  dato date, type text, bilag text, tekst text,
  belob numeric NOT NULL DEFAULT 0, konto integer NOT NULL,
  moms text, modkonto integer, faktura text,
  PRIMARY KEY (run_id, entry_id)
);
GRANT ALL ON public.economic_staging TO service_role;
ALTER TABLE public.economic_staging ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.transactions_backup_excel (
  id integer PRIMARY KEY,
  dato date, type text, bilag text, tekst text,
  belob numeric NOT NULL DEFAULT 0, konto integer NOT NULL,
  moms text, modkonto integer, faktura text, customer_id uuid,
  run_id uuid, backed_up_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.transactions_backup_excel TO authenticated;
GRANT ALL ON public.transactions_backup_excel TO service_role;
ALTER TABLE public.transactions_backup_excel ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved users read backup" ON public.transactions_backup_excel FOR SELECT TO authenticated USING ((select public.is_approved((select auth.uid()))));

CREATE TABLE public.future_expenses_backup (
  id uuid PRIMARY KEY,
  matched boolean NOT NULL,
  matched_txn_id integer,
  run_id uuid
);
GRANT ALL ON public.future_expenses_backup TO service_role;
ALTER TABLE public.future_expenses_backup ENABLE ROW LEVEL SECURITY;

-- Link candidates: old excel row -> staged entry (unique match only)
CREATE OR REPLACE FUNCTION public.economic_link_map(_run uuid)
RETURNS TABLE(old_id integer, entry_id bigint, method text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH old AS (
    SELECT t.* FROM transactions t
    WHERE t.source = 'excel' AND t.dato >= '2026-01-01'
      AND (t.customer_id IS NOT NULL OR t.id IN (SELECT matched_txn_id FROM future_expenses WHERE matched_txn_id IS NOT NULL))
  ),
  a AS (
    SELECT o.id, s.entry_id, count(*) OVER (PARTITION BY o.id) n
    FROM old o JOIN economic_staging s ON s.run_id = _run
     AND s.dato = o.dato AND s.konto = o.konto AND abs(s.belob - o.belob) < 0.01
     AND coalesce(s.bilag,'') = coalesce(o.bilag,'')
  ),
  b AS (
    SELECT o.id, s.entry_id, count(*) OVER (PARTITION BY o.id) n
    FROM old o JOIN economic_staging s ON s.run_id = _run
     AND s.dato = o.dato AND s.konto = o.konto AND abs(s.belob - o.belob) < 0.01
    WHERE o.id NOT IN (SELECT id FROM a WHERE n = 1)
  )
  SELECT id, entry_id, 'bilag+dato+konto+beløb' FROM a WHERE n = 1
  UNION ALL
  SELECT id, entry_id, 'dato+konto+beløb' FROM b WHERE n = 1;
$$;

CREATE OR REPLACE FUNCTION public.economic_links_report(_run uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH old AS (
    SELECT t.id, t.dato, t.bilag, t.konto, t.belob, t.tekst, t.customer_id,
      EXISTS (SELECT 1 FROM future_expenses f WHERE f.matched_txn_id = t.id) AS fe
    FROM transactions t
    WHERE t.source = 'excel' AND t.dato >= '2026-01-01'
      AND (t.customer_id IS NOT NULL OR t.id IN (SELECT matched_txn_id FROM future_expenses WHERE matched_txn_id IS NOT NULL))
  ), m AS (SELECT * FROM economic_link_map(_run))
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM old),
    'matched', (SELECT count(*) FROM old WHERE id IN (SELECT old_id FROM m)),
    'unmatched', coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'dato',dato,'bilag',bilag,'konto',konto,'belob',belob,'tekst',tekst,'kunde',customer_id IS NOT NULL,'fremtidig',fe)) FROM old WHERE id NOT IN (SELECT old_id FROM m)), '[]'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION public.economic_compare(_run uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH e AS (
    SELECT konto, extract(month FROM dato)::int AS m, sum(belob) s, count(*) n
    FROM transactions WHERE source = 'excel' AND dato >= '2026-01-01' AND dato < '2027-01-01' GROUP BY 1,2
  ), a AS (
    SELECT konto, extract(month FROM dato)::int AS m, sum(belob) s, count(*) n
    FROM economic_staging WHERE run_id = _run AND dato >= '2026-01-01' AND dato < '2027-01-01' GROUP BY 1,2
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'konto', coalesce(e.konto,a.konto), 'm', coalesce(e.m,a.m),
    'excelSum', coalesce(e.s,0), 'apiSum', coalesce(a.s,0),
    'excelN', coalesce(e.n,0), 'apiN', coalesce(a.n,0))
    ORDER BY coalesce(e.konto,a.konto), coalesce(e.m,a.m)), '[]'::jsonb)
  FROM e FULL OUTER JOIN a ON a.konto = e.konto AND a.m = e.m;
$$;

-- Upsert staged rows into transactions; returns counts
CREATE OR REPLACE FUNCTION public.economic_upsert_from_staging(_run uuid, _years_from date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_added int; v_updated int; v_deleted int;
BEGIN
  SELECT count(*) INTO v_added FROM economic_staging s WHERE s.run_id = _run
    AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.economic_entry_id = s.entry_id);
  SELECT count(*) INTO v_updated FROM economic_staging s JOIN transactions t ON t.economic_entry_id = s.entry_id
    WHERE s.run_id = _run AND (t.dato IS DISTINCT FROM s.dato OR t.tekst IS DISTINCT FROM s.tekst OR t.belob <> s.belob
      OR t.konto <> s.konto OR t.moms IS DISTINCT FROM s.moms OR t.type IS DISTINCT FROM s.type
      OR t.bilag IS DISTINCT FROM s.bilag OR t.modkonto IS DISTINCT FROM s.modkonto OR t.faktura IS DISTINCT FROM s.faktura);

  INSERT INTO transactions (dato, type, bilag, tekst, belob, konto, moms, modkonto, faktura, source, economic_entry_id, synced_at)
  SELECT dato, type, bilag, tekst, belob, konto, moms, modkonto, faktura, 'economic', entry_id, now()
  FROM economic_staging WHERE run_id = _run
  ON CONFLICT (economic_entry_id) DO UPDATE SET
    dato = EXCLUDED.dato, type = EXCLUDED.type, bilag = EXCLUDED.bilag, tekst = EXCLUDED.tekst,
    belob = EXCLUDED.belob, konto = EXCLUDED.konto, moms = EXCLUDED.moms, modkonto = EXCLUDED.modkonto,
    faktura = EXCLUDED.faktura, synced_at = now()
  WHERE transactions.dato IS DISTINCT FROM EXCLUDED.dato OR transactions.tekst IS DISTINCT FROM EXCLUDED.tekst
    OR transactions.belob <> EXCLUDED.belob OR transactions.konto <> EXCLUDED.konto OR transactions.moms IS DISTINCT FROM EXCLUDED.moms
    OR transactions.type IS DISTINCT FROM EXCLUDED.type OR transactions.bilag IS DISTINCT FROM EXCLUDED.bilag
    OR transactions.modkonto IS DISTINCT FROM EXCLUDED.modkonto OR transactions.faktura IS DISTINCT FROM EXCLUDED.faktura;

  WITH d AS (
    DELETE FROM transactions t WHERE t.source = 'economic' AND t.dato >= _years_from
      AND NOT EXISTS (SELECT 1 FROM economic_staging s WHERE s.run_id = _run AND s.entry_id = t.economic_entry_id)
    RETURNING 1)
  SELECT count(*) INTO v_deleted FROM d;

  RETURN jsonb_build_object('added', v_added, 'updated', v_updated, 'deleted', v_deleted);
END $$;

-- Approve: backup, insert, move links, delete old excel rows (one transaction)
CREATE OR REPLACE FUNCTION public.economic_apply_replace(_run uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb; links jsonb; v_old int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM economic_sync_runs WHERE id = _run AND mode = 'dry_run' AND status = 'ok' AND applied_at IS NULL) THEN
    RAISE EXCEPTION 'Prøvekørslen findes ikke eller er allerede godkendt';
  END IF;
  IF EXISTS (SELECT 1 FROM economic_sync_runs WHERE applied_at IS NOT NULL AND undone_at IS NULL) THEN
    RAISE EXCEPTION 'e-conomic-data er allerede aktiveret';
  END IF;

  links := economic_links_report(_run);
  CREATE TEMP TABLE _lm ON COMMIT DROP AS SELECT * FROM economic_link_map(_run);

  DELETE FROM transactions_backup_excel;
  DELETE FROM future_expenses_backup;
  INSERT INTO transactions_backup_excel (id, dato, type, bilag, tekst, belob, konto, moms, modkonto, faktura, customer_id, run_id)
  SELECT id, dato, type, bilag, tekst, belob, konto, moms, modkonto, faktura, customer_id, _run
  FROM transactions WHERE source = 'excel' AND dato >= '2026-01-01';
  GET DIAGNOSTICS v_old = ROW_COUNT;
  INSERT INTO future_expenses_backup (id, matched, matched_txn_id, run_id)
  SELECT id, matched, matched_txn_id, _run FROM future_expenses WHERE matched_txn_id IS NOT NULL;

  r := economic_upsert_from_staging(_run, '2026-01-01');

  UPDATE transactions n SET customer_id = o.customer_id
  FROM _lm JOIN transactions o ON o.id = _lm.old_id
  WHERE n.economic_entry_id = _lm.entry_id AND o.customer_id IS NOT NULL;

  UPDATE future_expenses f SET matched_txn_id = n.id
  FROM _lm JOIN transactions n ON n.economic_entry_id = _lm.entry_id
  WHERE f.matched_txn_id = _lm.old_id;

  UPDATE future_expenses SET matched = false, matched_txn_id = NULL
  WHERE matched_txn_id IN (SELECT id FROM transactions_backup_excel) AND matched_txn_id NOT IN (SELECT old_id FROM _lm);

  DELETE FROM transactions WHERE source = 'excel' AND dato >= '2026-01-01';

  UPDATE economic_sync_runs SET applied_at = now(), links = links,
    added = (r->>'added')::int, updated = (r->>'updated')::int, deleted = v_old
  WHERE id = _run;
  RETURN r || jsonb_build_object('removedExcel', v_old, 'links', links);
END $$;

CREATE OR REPLACE FUNCTION public.economic_undo()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_run uuid; v_n int;
BEGIN
  SELECT id INTO v_run FROM economic_sync_runs WHERE applied_at IS NOT NULL AND undone_at IS NULL ORDER BY applied_at DESC LIMIT 1;
  IF v_run IS NULL THEN RAISE EXCEPTION 'Der er intet at fortryde'; END IF;
  DELETE FROM transactions WHERE source = 'economic';
  INSERT INTO transactions (id, dato, type, bilag, tekst, belob, konto, moms, modkonto, faktura, customer_id, source)
  SELECT id, dato, type, bilag, tekst, belob, konto, moms, modkonto, faktura, customer_id, 'excel' FROM transactions_backup_excel
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  UPDATE future_expenses f SET matched = b.matched, matched_txn_id = b.matched_txn_id
  FROM future_expenses_backup b WHERE b.id = f.id;
  UPDATE economic_sync_runs SET undone_at = now() WHERE id = v_run;
  RETURN jsonb_build_object('restored', v_n, 'run', v_run);
END $$;

REVOKE EXECUTE ON FUNCTION public.economic_link_map(uuid), public.economic_links_report(uuid), public.economic_compare(uuid),
  public.economic_upsert_from_staging(uuid, date), public.economic_apply_replace(uuid), public.economic_undo() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.economic_link_map(uuid), public.economic_links_report(uuid), public.economic_compare(uuid),
  public.economic_upsert_from_staging(uuid, date), public.economic_apply_replace(uuid), public.economic_undo() TO service_role;
