CREATE OR REPLACE FUNCTION public.economic_apply_replace(_run uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r jsonb; v_links jsonb; v_old int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM economic_sync_runs WHERE id = _run AND mode = 'dry_run' AND status = 'ok' AND applied_at IS NULL) THEN
    RAISE EXCEPTION 'Prøvekørslen findes ikke eller er allerede godkendt';
  END IF;
  IF EXISTS (SELECT 1 FROM economic_sync_runs WHERE applied_at IS NOT NULL AND undone_at IS NULL) THEN
    RAISE EXCEPTION 'e-conomic-data er allerede aktiveret';
  END IF;

  v_links := economic_links_report(_run);
  CREATE TEMP TABLE _lm ON COMMIT DROP AS SELECT * FROM economic_link_map(_run);

  DELETE FROM transactions_backup_excel WHERE true;
  DELETE FROM future_expenses_backup WHERE true;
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

  UPDATE economic_sync_runs SET applied_at = now(), links = v_links,
    added = (r->>'added')::int, updated = (r->>'updated')::int, deleted = v_old
  WHERE id = _run;
  RETURN r || jsonb_build_object('removedExcel', v_old, 'links', v_links);
END $function$;