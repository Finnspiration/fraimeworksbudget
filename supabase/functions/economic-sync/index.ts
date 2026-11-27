import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { authenticateCronRequest } from '../_shared/cron-auth.ts';
import { mapEconomicEntries, mapEconomicJournalEntries, isCopenhagenTwoAM, type EconomicEntry, type EconomicJournalEntry } from './mapper.ts';

const API = 'https://restapi.e-conomic.com';
const BodySchema = z.object({
  mode: z.enum(['dry_run', 'apply', 'sync', 'undo', 'accounts']),
  run_id: z.string().uuid().optional(),
  cron: z.boolean().optional(),
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

async function ecoFetch(url: string, headers: Record<string, string>, attempt = 0): Promise<any> {
  const res = await fetch(url, { headers });
  if ((res.status === 429 || res.status >= 500) && attempt < 5) {
    const ra = Number(res.headers.get('Retry-After') || 0);
    const wait = ra > 0 ? ra * 1000 : Math.min(16000, 500 * 2 ** attempt);
    await new Promise(r => setTimeout(r, wait));
    return ecoFetch(url, headers, attempt + 1);
  }
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`e-conomic ${res.status}: ${txt.slice(0, 200)}`);
  }
  return res.json();
}

async function ecoPaginate<T>(path: string, headers: Record<string, string>): Promise<T[]> {
  const items: T[] = [];
  let url: string | null = `${API}${path}${path.includes('?') ? '&' : '?'}pagesize=1000`;
  while (url) {
    const page = await ecoFetch(url, headers);
    if (Array.isArray(page.collection)) items.push(...page.collection);
    url = page.pagination?.nextPage ?? null;
  }
  return items;
}

async function fetchYearsFrom2026(headers: Record<string, string>) {
  const years = await ecoPaginate<{ year: string; fromDate: string }>('/accounting-years', headers);
  return years.filter(y => (y.fromDate || y.year) >= '2026').map(y => y.year).sort();
}

async function fetchPrimoFromEconomic(
  headers: Record<string, string>,
  bankAccounts: number[],
  mapped: { konto: number; belob: number }[],
): Promise<number | null> {
  if (!bankAccounts.length) return null;
  let total = 0;
  let found = false;
  for (const nr of bankAccounts) {
    try {
      const acct = await ecoFetch(`${API}/accounts/${nr}`, headers);
      const currentBalance = Number(acct?.balance);
      if (Number.isFinite(currentBalance)) {
        const sum2026Plus = mapped
          .filter(r => r.konto === nr)
          .reduce((s, r) => s + r.belob, 0);
        total += currentBalance - sum2026Plus;
        found = true;
      }
    } catch (e) {
      console.error(`fetchPrimoFromEconomic failed for account ${nr}:`, e);
    }
  }
  return found ? Math.round(total * 100) / 100 : null;
}

async function syncCustomersFromEconomic(
  admin: ReturnType<typeof createClient>,
  ecoHeaders: Record<string, string>,
): Promise<number> {
  try {
    const [ecoCustomers, bookedInvoices] = await Promise.all([
      ecoPaginate<{ customerNumber: number; name?: string; email?: string }>('/customers', ecoHeaders),
      ecoPaginate<{ bookedInvoiceNumber: number; date?: string; customer?: { customerNumber?: number }; recipient?: { name?: string } }>('/invoices/booked', ecoHeaders),
    ]);

    const ecoCustByNr = new Map<number, { name: string; email: string | null }>();
    for (const c of ecoCustomers) {
      if (c.customerNumber != null && c.name?.trim()) {
        ecoCustByNr.set(c.customerNumber, { name: c.name.trim(), email: c.email?.trim() || null });
      }
    }

    // Build invoiceNumber -> { name, email } for 2026+ invoices
    const invToCust = new Map<string, { name: string; email: string | null }>();
    for (const inv of bookedInvoices) {
      if (inv.date && inv.date < '2026-01-01') continue;
      if (inv.bookedInvoiceNumber == null) continue;
      const fromCust = inv.customer?.customerNumber != null ? ecoCustByNr.get(inv.customer.customerNumber) : undefined;
      const name = fromCust?.name || inv.recipient?.name?.trim();
      if (name) {
        invToCust.set(String(inv.bookedInvoiceNumber), { name, email: fromCust?.email ?? null });
      }
    }
    if (invToCust.size === 0) return 0;

    // Match existing customers by case-insensitive name, insert missing ones
    const { data: existing } = await admin.from('customers').select('id, name');
    const byLowerName = new Map<string, string>();
    for (const c of existing || []) {
      if (c.name) byLowerName.set(c.name.trim().toLowerCase(), c.id);
    }

    const needed = new Map<string, { name: string; contact_email: string | null }>();
    for (const info of invToCust.values()) {
      const key = info.name.toLowerCase();
      if (!byLowerName.has(key) && !needed.has(key)) {
        needed.set(key, { name: info.name, contact_email: info.email });
      }
    }
    if (needed.size > 0) {
      const { data: inserted } = await admin
        .from('customers')
        .insert(Array.from(needed.values()))
        .select('id, name');
      for (const c of inserted || []) {
        if (c.name) byLowerName.set(c.name.trim().toLowerCase(), c.id);
      }
    }

    // Link unlinked e-conomic transactions that have a matching faktura number
    const { data: unlinked } = await admin
      .from('transactions')
      .select('id, faktura')
      .eq('source', 'economic')
      .is('customer_id', null)
      .not('faktura', 'is', null);

    let linked = 0;
    const idsByCustomer = new Map<string, number[]>();
    for (const t of unlinked || []) {
      if (!t.faktura) continue;
      const info = invToCust.get(String(t.faktura));
      if (!info) continue;
      const cid = byLowerName.get(info.name.toLowerCase());
      if (!cid) continue;
      const arr = idsByCustomer.get(cid);
      if (arr) arr.push(t.id);
      else idsByCustomer.set(cid, [t.id]);
    }
    for (const [cid, ids] of idsByCustomer.entries()) {
      const { error } = await admin.from('transactions').update({ customer_id: cid }).in('id', ids);
      if (!error) linked += ids.length;
    }
    return linked;
  } catch (e) {
    console.error('syncCustomersFromEconomic failed:', e);
    return 0;
  }
}

async function syncDraftJournalsFromEconomic(
  admin: ReturnType<typeof createClient>,
  ecoHeaders: Record<string, string>,
): Promise<{ draftCount: number; draftLatestDate: string | null }> {
  try {
    const journals = await ecoPaginate<{ journalNumber: number }>('/journals', ecoHeaders);
    const draftRows = [];
    for (const j of journals) {
      if (j.journalNumber == null) continue;
      const entries = await ecoPaginate<EconomicJournalEntry>(
        `/journals/${encodeURIComponent(String(j.journalNumber))}/entries`,
        ecoHeaders,
      );
      const mapped = mapEconomicJournalEntries(j.journalNumber, entries).filter(r => r.dato >= '2026-01-01');
      draftRows.push(...mapped);
    }

    const { error: delErr } = await admin.from('transactions').delete().eq('source', 'economic_draft');
    if (delErr) throw delErr;

    const nowIso = new Date().toISOString();
    for (let i = 0; i < draftRows.length; i += 200) {
      const batch = draftRows.slice(i, i + 200).map(r => ({
        dato: r.dato,
        type: r.type,
        bilag: r.bilag,
        tekst: r.tekst,
        belob: r.belob,
        konto: r.konto,
        moms: r.moms,
        modkonto: r.modkonto,
        faktura: r.faktura,
        source: 'economic_draft',
        economic_entry_id: r.entry_id,
        synced_at: nowIso,
      }));
      const { error: insErr } = await admin.from('transactions').insert(batch);
      if (insErr) throw insErr;
    }

    let latest: string | null = null;
    for (const r of draftRows) {
      if (!latest || r.dato > latest) latest = r.dato;
    }
    return { draftCount: draftRows.length, draftLatestDate: latest };
  } catch (e) {
    console.error('syncDraftJournalsFromEconomic failed:', e);
    return { draftCount: 0, draftLatestDate: null };
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
  const { mode, run_id, cron } = parsed.data;

  const supaUrl = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const admin = createClient(supaUrl, serviceKey);

  // Auth: cron secret for nightly sync, otherwise JWT + is_approved
  if (cron) {
    const denied = authenticateCronRequest(req);
    if (denied) return new Response(denied.body, { status: denied.status, headers: corsHeaders });
    if (!isCopenhagenTwoAM(new Date())) return json({ skipped: true, reason: 'Not 02:xx Copenhagen time' });
  } else {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401);
    const userClient = createClient(supaUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data, error } = await userClient.auth.getClaims(authHeader.replace('Bearer ', ''));
    const uid = data?.claims?.sub;
    if (error || !uid) return json({ error: 'Unauthorized' }, 401);
    const { data: ok } = await admin.rpc('is_approved', { _user_id: uid });
    if (!ok) return json({ error: 'Forbidden' }, 403);
  }

  try {
    if (mode === 'undo') {
      const { data: lastRun } = await admin.from('economic_sync_runs')
        .select('id, prev_primo').not('applied_at', 'is', null).is('undone_at', null)
        .order('applied_at', { ascending: false }).limit(1).maybeSingle();
      const { data, error } = await admin.rpc('economic_undo');
      if (error) return json({ error: error.message }, 400);
      if (lastRun?.prev_primo != null) {
        const { data: cfgRow } = await admin.from('settings').select('value').eq('key', 'liquidity_config').maybeSingle();
        const cfg = (cfgRow?.value as Record<string, unknown>) || {};
        await admin.from('settings').upsert({ key: 'liquidity_config', value: { ...cfg, primoSaldo: Number(lastRun.prev_primo) } }, { onConflict: 'key' });
      }
      return json({ ok: true, ...data, restoredPrimo: lastRun?.prev_primo ?? null });
    }

    if (mode === 'apply') {
      if (!run_id) return json({ error: 'run_id required' }, 400);
      const { data: runRow } = await admin.from('economic_sync_runs').select('new_primo').eq('id', run_id).maybeSingle();
      const { data, error } = await admin.rpc('economic_apply_replace', { _run: run_id });
      if (error) return json({ error: error.message }, 400);
      if (runRow?.new_primo != null) {
        const { data: cfgRow } = await admin.from('settings').select('value').eq('key', 'liquidity_config').maybeSingle();
        const cfg = (cfgRow?.value as Record<string, unknown>) || {};
        await admin.from('settings').upsert({ key: 'liquidity_config', value: { ...cfg, primoSaldo: Number(runRow.new_primo) } }, { onConflict: 'key' });
      }
      const appSecretA = Deno.env.get('ECONOMIC_APP_SECRET_TOKEN');
      const grantTokenA = Deno.env.get('ECONOMIC_AGREEMENT_GRANT_TOKEN');
      if (appSecretA && grantTokenA) {
        const applyHeaders = {
          'X-AppSecretToken': appSecretA,
          'X-AgreementGrantToken': grantTokenA,
          'Content-Type': 'application/json',
        };
        await syncCustomersFromEconomic(admin, applyHeaders);
        await syncDraftJournalsFromEconomic(admin, applyHeaders);
      }
      return json({ ok: true, ...data });
    }

    const appSecret = Deno.env.get('ECONOMIC_APP_SECRET_TOKEN');
    const grantToken = Deno.env.get('ECONOMIC_AGREEMENT_GRANT_TOKEN');
    if (!appSecret || !grantToken) {
      return json({ error: 'e-conomic tokens mangler i Project Settings → Secrets (ECONOMIC_APP_SECRET_TOKEN og ECONOMIC_AGREEMENT_GRANT_TOKEN).' }, 400);
    }
    const ecoHeaders = {
      'X-AppSecretToken': appSecret,
      'X-AgreementGrantToken': grantToken,
      'Content-Type': 'application/json',
    };

    if (mode === 'accounts') {
      const accounts = await ecoPaginate<{ accountNumber: number; name: string; accountType?: string; vatAccount?: { vatCode?: string } }>('/accounts', ecoHeaders);
      return json({
        accounts: accounts.map(a => ({
          nr: a.accountNumber, name: a.name, type: a.accountType ?? '', moms: a.vatAccount?.vatCode ?? '',
        })),
      });
    }

    // dry_run or sync
    const { data: run, error: runErr } = await admin.from('economic_sync_runs')
      .insert({ mode: cron ? 'nightly' : mode, status: 'running' }).select('id').single();
    if (runErr) throw runErr;
    const runId = run.id as string;

    try {
      const years = await fetchYearsFrom2026(ecoHeaders);
      const allEntries: EconomicEntry[] = [];
      for (const y of years) {
        const list = await ecoPaginate<EconomicEntry>(`/accounting-years/${encodeURIComponent(y)}/entries`, ecoHeaders);
        allEntries.push(...list);
      }
      const mapped = mapEconomicEntries(allEntries).filter(r => r.dato >= '2026-01-01');

      for (let i = 0; i < mapped.length; i += 200) {
        const batch = mapped.slice(i, i + 200).map(r => ({ run_id: runId, ...r }));
        const { error } = await admin.from('economic_staging').insert(batch);
        if (error) throw error;
      }

      // Opening balance for configured bank/driftskonto accounts (if any)
      const { data: cfgRow } = await admin.from('settings').select('value').eq('key', 'liquidity_config').maybeSingle();
      const cfg = (cfgRow?.value as Record<string, any>) || {};
      const prevPrimo = Number(cfg.primoSaldo ?? 0);
      const bankAccounts: number[] = Array.isArray(cfg.driftskontoKonti) && cfg.driftskontoKonti.length > 0
        ? cfg.driftskontoKonti.map(Number).filter(Number.isFinite)
        : [5820];
      const newPrimo = await fetchPrimoFromEconomic(ecoHeaders, bankAccounts, mapped);

      if (mode === 'dry_run') {
        const [{ data: comparison }, { data: links }] = await Promise.all([
          admin.rpc('economic_compare', { _run: runId }),
          admin.rpc('economic_links_report', { _run: runId }),
        ]);
        // Compute monthly ultimo balance on bankAccounts from staged e-conomic postings
        const bankSet = new Set(bankAccounts);
        const monthlyFlow = new Array(12).fill(0);
        for (const r of mapped) {
          if (!bankSet.has(r.konto) || !r.dato.startsWith('2026-')) continue;
          const m = Number(r.dato.slice(5, 7)) - 1;
          if (m >= 0 && m < 12) monthlyFlow[m] += r.belob;
        }
        let acc = newPrimo ?? prevPrimo;
        const bankBalance = monthlyFlow.map((flow, idx) => {
          acc = Math.round((acc + flow) * 100) / 100;
          return { m: idx + 1, flow: Math.round(flow * 100) / 100, apiBalance: acc, computedBalance: acc };
        });
        const compPayload = { rows: comparison ?? [], bankAccounts, bankBalance };
        await admin.from('economic_sync_runs').update({
          status: 'ok', finished_at: new Date().toISOString(),
          fetched: mapped.length, prev_primo: prevPrimo, new_primo: newPrimo,
          comparison: compPayload, links,
        }).eq('id', runId);
        return json({ run_id: runId, fetched: mapped.length, prevPrimo, newPrimo, comparison: compPayload, links });
      }

      // Live sync (button or nightly) — refuse if Excel rows have not been replaced yet
      const { count: excelCount } = await admin.from('transactions')
        .select('*', { count: 'exact', head: true }).eq('source', 'excel').gte('dato', '2026-01-01');
      if ((excelCount ?? 0) > 0) {
        await admin.from('economic_sync_runs').update({
          status: 'skipped', finished_at: new Date().toISOString(),
          error: 'Kør og godkend prøvekørslen først, før løbende synkronisering tager over.',
        }).eq('id', runId);
        return json({ error: 'Kør og godkend prøvekørslen først, før løbende synkronisering tager over.' }, 409);
      }

      const { data: res, error: upErr } = await admin.rpc('economic_upsert_from_staging', { _run: runId, _years_from: '2026-01-01' });
      if (upErr) throw upErr;
      const linkedCustomers = await syncCustomersFromEconomic(admin, ecoHeaders);
      const { draftCount, draftLatestDate } = await syncDraftJournalsFromEconomic(admin, ecoHeaders);
      if (newPrimo != null) {
        await admin.from('settings').upsert({ key: 'liquidity_config', value: { ...cfg, primoSaldo: newPrimo } }, { onConflict: 'key' });
      }
      await admin.from('economic_sync_runs').update({
        status: 'ok', finished_at: new Date().toISOString(), fetched: mapped.length,
        added: res.added, updated: res.updated, deleted: res.deleted,
        prev_primo: prevPrimo, new_primo: newPrimo,
      }).eq('id', runId);
      return json({ run_id: runId, fetched: mapped.length, ...res, linkedCustomers, draftCount, draftLatestDate, prevPrimo, newPrimo });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await admin.from('economic_sync_runs').update({ status: 'error', finished_at: new Date().toISOString(), error: msg }).eq('id', runId);
      return json({ error: msg }, 500);
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});