import { useState, useMemo, useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import {
  INIT_TXN, INIT_BUDGET, INIT_BSKAT, INIT_BSKAT_SELSKAB, PL,
  INIT_LIQUIDITY_CONFIG,
  type Transaction, type BskatRate, type PLRow, type LiquidityConfig, YEAR,
} from '@/data/budget-constants';
import { openingForYear, readOpeningOverrides, computeVersionedPL, quarterlyVat, vatPayments, type BudgetVersion } from '@/lib/budget-comparison';
import type { GuideEntry } from '@/lib/budget-guide';
import { computeRealized, computePL, computeDynamicBudget } from '@/lib/budget-utils';
import { readRepaymentPlan, repaymentKey, repaymentError, type RepaymentPlan } from '@/lib/repayment-plan';

// ─── helpers ───────────────────────────────────────────────────────
function plRowToDb(row: PLRow, i: number) {
  return {
    sort_order: i,
    row_type: row.t,
    label: row.lbl ?? null,
    nr: row.nr ?? null,
    grp: row.grp ?? null,
    row_id: row.id ?? null,
    sum_formula: row.sum ?? null,
    moms: row.moms ?? null,
  };
}

function dbToPlRow(r: any): PLRow {
  const row: PLRow = { t: r.row_type };
  if (r.label) row.lbl = r.label;
  if (r.nr != null) row.nr = r.nr;
  if (r.grp) row.grp = r.grp;
  if (r.row_id) row.id = r.row_id;
  if (r.sum_formula) row.sum = r.sum_formula;
  if (r.moms) row.moms = r.moms;
  return row;
}

function budgetToEntries(budget: Record<number, number[]>) {
  const entries: { konto: number; month_index: number; amount: number }[] = [];
  for (const [k, arr] of Object.entries(budget)) {
    arr.forEach((v, i) => {
      if (v !== 0) entries.push({ konto: Number(k), month_index: i, amount: v });
    });
  }
  return entries;
}

function entriesToBudget(entries: { konto: number; month_index: number; amount: number }[]): Record<number, number[]> {
  const b: Record<number, number[]> = {};
  for (const e of entries) {
    if (!b[e.konto]) b[e.konto] = new Array(12).fill(0);
    b[e.konto][e.month_index] = Number(e.amount);
  }
  return b;
}

async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const { data } = await supabase.from('settings').select('value').eq('key', key).maybeSingle();
  return data ? (data.value as T) : fallback;
}

async function setSetting(key: string, value: any) {
  await supabase.from('settings').upsert({ key, value }, { onConflict: 'key' });
}

// ─── seed logic ────────────────────────────────────────────────────
async function seedIfEmpty() {
  // Check transactions
  const { count: txnCount } = await supabase.from('transactions').select('*', { count: 'exact', head: true });
  if (txnCount === 0) {
    // Try migrate from localStorage first
    const lsTxns = localStorage.getItem('vs_txns');
    const txnsToInsert = lsTxns ? JSON.parse(lsTxns) : INIT_TXN;
    const rows = txnsToInsert.map((t: Transaction) => ({
      dato: t.dato || null,
      type: t.type,
      bilag: String(t.bilag),
      tekst: t.tekst,
      belob: t.belob,
      konto: t.konto,
      moms: t.moms,
      modkonto: t.modkonto ?? null,
      faktura: t.faktura ?? null,
    }));
    // Insert in batches of 50
    for (let i = 0; i < rows.length; i += 50) {
      await supabase.from('transactions').insert(rows.slice(i, i + 50));
    }
  }

  // Check budget
  const { count: budgetCount } = await supabase.from('budget_entries').select('*', { count: 'exact', head: true });
  if (budgetCount === 0) {
    const { data: active2026 } = await supabase
      .from('budgets')
      .select('id')
      .eq('year', YEAR)
      .eq('is_active', true)
      .maybeSingle();
    if (active2026?.id) {
      const lsBudget = localStorage.getItem('vs_budget');
      const budgetData = lsBudget ? JSON.parse(lsBudget) : INIT_BUDGET;
      const entries = budgetToEntries(budgetData).map(e => ({ ...e, budget_id: active2026.id }));
      for (let i = 0; i < entries.length; i += 50) {
        await supabase.from('budget_entries').insert(entries.slice(i, i + 50));
      }
    }
  }

  // Check chart of accounts
  const { count: coaCount } = await supabase.from('chart_of_accounts').select('*', { count: 'exact', head: true });
  if (coaCount === 0) {
    const lsPL = localStorage.getItem('vs_custompl');
    const plData = lsPL ? JSON.parse(lsPL) : null;
    if (plData) {
      const rows = plData.map((r: PLRow, i: number) => plRowToDb(r, i));
      for (let i = 0; i < rows.length; i += 50) {
        await supabase.from('chart_of_accounts').insert(rows.slice(i, i + 50));
      }
    }
    // If no custom PL was in localStorage, we don't seed — we use the hardcoded PL as fallback
  }

  // Check settings
  const { count: settingsCount } = await supabase.from('settings').select('*', { count: 'exact', head: true });
  if (settingsCount === 0) {
    const settings = [
      { key: 'n_real', value: JSON.parse(localStorage.getItem('vs_nreal') || '2') },
      { key: 'skat_pct', value: JSON.parse(localStorage.getItem('vs_skatpct') || '22') },
      { key: 'budget_mode', value: JSON.parse(localStorage.getItem('vs_budgetmode') || '"fixed"') },
      { key: 'virksomhedstype', value: JSON.parse(localStorage.getItem('vs_vtype') || '"personlig"') },
      { key: 'anden_geld', value: JSON.parse(localStorage.getItem('vs_andengeld') || '0') },
    ];
    await supabase.from('settings').insert(settings);
  }

  // Check bskat
  const { count: bskatCount } = await supabase.from('bskat_rates').select('*', { count: 'exact', head: true });
  if (bskatCount === 0) {
    const lsBskat = localStorage.getItem('vs_bskat');
    const bskatData: BskatRate[] = lsBskat ? JSON.parse(lsBskat) : INIT_BSKAT;
    await supabase.from('bskat_rates').insert(
      bskatData.map(r => ({ id: r.id, belob: r.belob, forfald: r.forfald, betalt: r.betalt, betalt_dato: r.betaltDato || '' }))
    );
  }

  // Check moms
  const { count: momsCount } = await supabase.from('moms_betalt').select('*', { count: 'exact', head: true });
  if (momsCount === 0) {
    const lsMoms = localStorage.getItem('vs_moms');
    const momsData: number[] = lsMoms ? JSON.parse(lsMoms) : [0, 0, 0, 0];
    await supabase.from('moms_betalt').insert(
      momsData.map((v, i) => ({ year: 2026, quarter: i + 1, amount: v }))
    );
  }
}

// ─── main hook ─────────────────────────────────────────────────────
export function useDbState() {
  const qc = useQueryClient();
  const [seeded, setSeeded] = useState(false);

  // Seed on mount
  useEffect(() => {
    seedIfEmpty().then(() => setSeeded(true));
  }, []);

  // ── Transactions ──
  const { data: txns = [] } = useQuery({
    queryKey: ['db_transactions'],
    queryFn: async () => {
      const pageSize = 1000;
      const allRows: any[] = [];
      for (let from = 0; ; from += pageSize) {
        const { data, error } = await supabase
          .from('transactions')
          .select('*')
          .order('id')
          .range(from, from + pageSize - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...data);
        if (data.length < pageSize) break;
      }
      return allRows.map(r => ({
        id: r.id,
        dato: r.dato || '',
        type: r.type || '',
        bilag: r.bilag || '',
        tekst: r.tekst || '',
        belob: Number(r.belob),
        konto: r.konto,
        moms: r.moms,
        modkonto: r.modkonto ?? undefined,
        faktura: r.faktura ?? undefined,
        customer_id: r.customer_id ?? null,
        source: r.source ?? 'excel',
      })) as Transaction[];
    },
    enabled: seeded,
  });

  const setTxns: React.Dispatch<React.SetStateAction<Transaction[]>> = useCallback((action) => {
    const prev = (qc.getQueryData(['db_transactions']) as Transaction[]) || [];
    const newTxns = typeof action === 'function' ? action(prev) : action;
    qc.setQueryData(['db_transactions'], newTxns);
    (async () => {
      const toDbRow = (t: Transaction) => ({
        dato: t.dato || null,
        type: t.type,
        bilag: String(t.bilag),
        tekst: t.tekst,
        belob: t.belob,
        konto: t.konto,
        moms: t.moms,
        modkonto: t.modkonto ?? null,
        faktura: t.faktura ?? null,
        customer_id: t.customer_id ?? null,
      });
      const prevById = new Map<any, Transaction>();
      for (const t of prev) if (t.id != null) prevById.set(t.id, t);
      const newIds = new Set<any>();
      const toInsert: Transaction[] = [];
      const toUpdate: Transaction[] = [];
      for (const t of newTxns) {
        if (t.id == null) { toInsert.push(t); continue; }
        newIds.add(t.id);
        const p = prevById.get(t.id);
        if (!p) { toInsert.push(t); continue; }
        // shallow compare relevant fields
        if (
          p.dato !== t.dato || p.type !== t.type || String(p.bilag) !== String(t.bilag) ||
          p.tekst !== t.tekst || Number(p.belob) !== Number(t.belob) || p.konto !== t.konto ||
          p.moms !== t.moms || (p.modkonto ?? null) !== (t.modkonto ?? null) ||
          (p.faktura ?? null) !== (t.faktura ?? null) ||
          ((p as any).customer_id ?? null) !== ((t as any).customer_id ?? null)
        ) {
          toUpdate.push(t);
        }
      }
      const toDeleteIds: any[] = [];
      for (const t of prev) if (t.id != null && !newIds.has(t.id)) toDeleteIds.push(t.id);

      try {
        // Deletes
        if (toDeleteIds.length) {
          await supabase.from('transactions').delete().in('id', toDeleteIds);
        }
        // Updates
        for (const t of toUpdate) {
          await supabase.from('transactions').update(toDbRow(t)).eq('id', t.id);
        }
        // Inserts (batched, capture generated ids)
        if (toInsert.length) {
          const rows = toInsert.map(toDbRow);
          for (let i = 0; i < rows.length; i += 50) {
            await supabase.from('transactions').insert(rows.slice(i, i + 50));
          }
        }
      } finally {
        qc.invalidateQueries({ queryKey: ['db_transactions'] });
      }
    })();
  }, [qc]);

  // ── Budgets ──
  const { data: budgets = [] } = useQuery({
    queryKey: ['db_budgets'],
    queryFn: async () => {
      const { data, error } = await supabase.from('budgets').select('*').order('year').order('version');
      if (error) throw error;
      return data || [];
    },
    enabled: seeded,
  });

  // ── Settings ──
  const { data: settings } = useQuery({
    queryKey: ['db_settings'],
    queryFn: async () => {
      const { data, error } = await supabase.from('settings').select('*');
      if (error) throw error;
      const map: Record<string, any> = {};
      for (const r of data || []) map[r.key] = r.value;
      return map;
    },
    enabled: seeded,
  });

  const selectedYear = Number(settings?.selected_year ?? YEAR);
  const repaymentPlan = useMemo(() => readRepaymentPlan(settings?.[repaymentKey(selectedYear)], selectedYear, Number(settings?.[`anden_geld_${selectedYear}`] ?? 0)), [settings, selectedYear]);
  const repaymentPlans = useMemo(() => Object.fromEntries(Object.entries(settings ?? {}).filter(([key])=>key.startsWith('repayment_plan_')).map(([key,value])=>{const y=Number(key.slice('repayment_plan_'.length));return [y,readRepaymentPlan(value,y,Number(settings?.[`anden_geld_${y}`] ?? 0))];})), [settings]);
  const saveRepaymentPlan = useCallback(async (plan: RepaymentPlan) => {
    const validation = repaymentError(plan);
    if (validation) throw new Error(validation);
    const key = repaymentKey(plan.year);
    // The year's Gældsstyrelsen amount is kept in step so Overblik and Skat & Moms show the plan's figure.
    const {error} = await supabase.from('settings').upsert([{key, value: JSON.parse(JSON.stringify(plan))}, {key:`anden_geld_${plan.year}`, value: plan.gaeld ?? 0}], {onConflict:'key'});
    if (error) throw new Error(error.message);
    await qc.invalidateQueries({queryKey:['db_settings']});
  }, [qc]);
  const activeBudgetRow = useMemo(
    () =>
      budgets.find(b => b.year === selectedYear && b.is_active) ??
      budgets.find(b => b.year === selectedYear && b.scenario === 'forventet' && b.status === 'kladde') ??
      null,
    [budgets, selectedYear]
  );
  const hasBudget = activeBudgetRow !== null;
  const isDraftBudget = activeBudgetRow !== null && activeBudgetRow.status === 'kladde' && !activeBudgetRow.is_active;

  const availableYears = useMemo(() => {
    const years = new Set<number>([2026, 2027]);
    for (const b of budgets) years.add(b.year);
    for (const t of txns) {
      if (!t.dato) continue;
      const y = new Date(t.dato).getFullYear();
      if (!isNaN(y) && y >= 2000 && y <= 2100) years.add(y);
    }
    return Array.from(years).sort((a, b) => a - b);
  }, [budgets, txns]);

  const yearTxns = useMemo(
    () => txns.filter(t => t.dato && new Date(t.dato).getFullYear() === selectedYear),
    [txns, selectedYear]
  );

  // ── Budget entries for active budget of selected year ──
  const { data: budget = {} as Record<number, number[]> } = useQuery({
    queryKey: ['db_budget', activeBudgetRow?.id ?? null],
    queryFn: async () => {
      if (!activeBudgetRow) return {};
      const { data, error } = await supabase
        .from('budget_entries')
        .select('*')
        .eq('budget_id', activeBudgetRow.id);
      if (error) throw error;
      return entriesToBudget(data as any[]);
    },
    enabled: seeded,
  });

  const setBudget: React.Dispatch<React.SetStateAction<Record<number, number[]>>> = useCallback((action) => {
    if (!activeBudgetRow || activeBudgetRow.status !== 'kladde' || activeBudgetRow.frozen || activeBudgetRow.is_reference) return;
    const budgetId = activeBudgetRow.id;
    const markOverridden = activeBudgetRow.status === 'kladde';
    const qKey = ['db_budget', budgetId];
    const prev = qc.getQueryData(qKey) as Record<number, number[]> || {};
    const newBudget = typeof action === 'function' ? action(prev) : action;
    qc.setQueryData(qKey, newBudget);
    (async () => {
      const prevMap = new Map<string, number>();
      for (const [k, arr] of Object.entries(prev)) {
        arr.forEach((v, i) => { if (v !== 0) prevMap.set(`${k}:${i}`, v); });
      }
      const nextMap = new Map<string, number>();
      for (const [k, arr] of Object.entries(newBudget)) {
        arr.forEach((v, i) => { if (v !== 0 || markOverridden && (prev[k]?.[i] ?? 0) !== v) nextMap.set(`${k}:${i}`, v); });
      }
      const toUpsert: { budget_id: string; konto: number; month_index: number; amount: number; source?: string; overridden?: boolean }[] = [];
      for (const [key, v] of nextMap) {
        if (prevMap.get(key) !== v) {
          const [k, i] = key.split(':').map(Number);
          toUpsert.push(
            markOverridden
              ? { budget_id: budgetId, konto: k, month_index: i, amount: v, source: 'manuel', overridden: true }
              : { budget_id: budgetId, konto: k, month_index: i, amount: v }
          );
        }
      }
      const toDelete: { konto: number; month_index: number }[] = [];
      for (const key of prevMap.keys()) {
        if (!nextMap.has(key)) {
          const [k, i] = key.split(':').map(Number);
          toDelete.push({ konto: k, month_index: i });
        }
      }
      try {
        for (const d of toDelete) {
          await supabase.from('budget_entries').delete()
            .eq('budget_id', budgetId)
            .eq('konto', d.konto)
            .eq('month_index', d.month_index);
        }
        for (let i = 0; i < toUpsert.length; i += 50) {
          const batch = toUpsert.slice(i, i + 50);
          await supabase.from('budget_entries').upsert(batch, { onConflict: 'budget_id,konto,month_index' });
        }
      } finally {
        qc.invalidateQueries({ queryKey: qKey });
      }
    })();
  }, [qc, activeBudgetRow]);

  // ── Chart of accounts (custom PL) ──
  const { data: customPL = null } = useQuery({
    queryKey: ['db_chart_of_accounts'],
    queryFn: async () => {
      const { data, error } = await supabase.from('chart_of_accounts').select('*').order('sort_order');
      if (error) throw error;
      if (!data || data.length === 0) return null;
      return data.map(dbToPlRow) as PLRow[];
    },
    enabled: seeded,
  });

  const setCustomPL: React.Dispatch<React.SetStateAction<PLRow[] | null>> = useCallback((action) => {
    const prev = qc.getQueryData(['db_chart_of_accounts']) as PLRow[] | null;
    const newPL = typeof action === 'function' ? action(prev) : action;
    qc.setQueryData(['db_chart_of_accounts'], newPL);
    (async () => {
      // Delete all rows
      await supabase.from('chart_of_accounts').delete().gte('sort_order', 0);
      if (newPL) {
        const rows = newPL.map((r, i) => plRowToDb(r, i));
        for (let i = 0; i < rows.length; i += 50) {
          await supabase.from('chart_of_accounts').insert(rows.slice(i, i + 50));
        }
      }
    })();
  }, [qc]);

  const currentYear = new Date().getFullYear();
  const nReal = selectedYear === 2026 || selectedYear === currentYear ? Number(settings?.n_real ?? 2) : selectedYear > currentYear ? 0 : 12;
  const skatPct = (settings?.skat_pct ?? 22) as number;
  const budgetMode = (settings?.budget_mode ?? 'fixed') as 'fixed' | 'dynamic';
  const virksomhedstype = (settings?.virksomhedstype ?? 'personlig') as 'personlig' | 'selskab';
  const andenGeldFor = (y: number) => Number(settings?.[`anden_geld_${y}`] ?? (y === 2026 ? settings?.anden_geld ?? 0 : 0));
  const andenGeld = andenGeldFor(selectedYear);
  const andenGeldByYear: Record<number, number> = {};
  for (let y = 2026; y <= selectedYear; y++) andenGeldByYear[y] = andenGeldFor(y);
  const liquidityConfig = (settings?.liquidity_config ?? INIT_LIQUIDITY_CONFIG) as LiquidityConfig;

  const updateSetting = useCallback((key: string, value: any) => {
    qc.setQueryData(['db_settings'], (prev: Record<string, any> | undefined) => ({ ...(prev || {}), [key]: value }));
    setSetting(key, value);
  }, [qc]);

  const setNReal = useCallback((v: number) => updateSetting('n_real', v), [updateSetting]);
  const setSelectedYear = useCallback((v: number) => updateSetting('selected_year', v), [updateSetting]);
  const setSkatPct = useCallback((v: number) => updateSetting('skat_pct', v), [updateSetting]);
  const setBudgetMode = useCallback((v: 'fixed' | 'dynamic') => updateSetting('budget_mode', v), [updateSetting]);
  const setAndenGeld = useCallback((v: number) => updateSetting(`anden_geld_${selectedYear}`, v), [updateSetting, selectedYear]);
  const setLiquidityConfig = useCallback((v: LiquidityConfig) => updateSetting('liquidity_config', v), [updateSetting]);

  // ── B-skat ──
  const { data: allBskat = INIT_BSKAT } = useQuery({
    queryKey: ['db_bskat'],
    queryFn: async () => {
      const { data, error } = await supabase.from('bskat_rates').select('*').order('id');
      if (error) throw error;
      if (!data || data.length === 0) return INIT_BSKAT;
      return data.map(r => ({
        id: r.id,
        belob: Number(r.belob),
        forfald: r.forfald || '',
        betalt: Number(r.betalt),
        betaltDato: r.betalt_dato || '',
      })) as BskatRate[];
    },
    enabled: seeded,
  });

  const bskat = allBskat.filter(r => Number(r.forfald.slice(-4)) === selectedYear);

  const setBskat: React.Dispatch<React.SetStateAction<BskatRate[]>> = useCallback((action) => {
    const prev = bskat;
    const newBskat = typeof action === 'function' ? action(prev) : action;
    qc.setQueryData(['db_bskat'], [...allBskat.filter(r => Number(r.forfald.slice(-4)) !== selectedYear), ...newBskat]);
    (async () => {
      for (const r of newBskat) {
        await supabase.from('bskat_rates').upsert({
          id: r.id, year: Number(r.forfald.slice(-4)) || selectedYear, belob: r.belob, forfald: r.forfald, betalt: r.betalt, betalt_dato: r.betaltDato,
        }, { onConflict: 'id' });
      }
    })();
  }, [qc, bskat, allBskat, selectedYear]);

  // ── Moms ──
  const { data: momsByYear = {} as Record<number, number[]> } = useQuery({
    queryKey: ['db_moms'],
    queryFn: async () => {
      const { data, error } = await supabase.from('moms_betalt').select('*').order('quarter');
      if (error) throw error;
      const byYear: Record<number, number[]> = {};
      for (const r of data ?? []) { (byYear[r.year] ??= [0, 0, 0, 0])[r.quarter - 1] = Number(r.amount); }
      return byYear;
    },
    enabled: seeded,
  });
  const momsBetalt = useMemo(() => momsByYear[selectedYear] ?? [0, 0, 0, 0], [momsByYear, selectedYear]);

  const setMomsBetalt: React.Dispatch<React.SetStateAction<number[]>> = useCallback((action) => {
    const all = (qc.getQueryData(['db_moms']) as Record<number, number[]>) || {};
    const prev = all[selectedYear] ?? [0, 0, 0, 0];
    const newMoms = typeof action === 'function' ? action(prev) : action;
    qc.setQueryData(['db_moms'], { ...all, [selectedYear]: newMoms });
    (async () => {
      await supabase.from('moms_betalt').upsert(
        [0, 1, 2, 3].map(i => ({ year: selectedYear, quarter: i + 1, amount: newMoms[i] || 0 })),
        { onConflict: 'year,quarter' });
    })();
  }, [qc, selectedYear]);

  // ── Virksomhedstype change handler ──
  const handleVirksomhedstypeChange = useCallback((type: 'personlig' | 'selskab') => {
    updateSetting('virksomhedstype', type);
    if (selectedYear === 2026) {
      const prev = allBskat.filter(r=>Number(r.forfald.slice(-4))<=2027 && r.id<=10);
      const newBskat = type === 'selskab' ? INIT_BSKAT_SELSKAB : INIT_BSKAT;
      qc.setQueryData(['db_bskat'], [...allBskat.filter(r=>r.id>10), ...newBskat]);
      void (async () => {
        const ids=new Set(newBskat.map(r=>r.id));
        const removed=prev.filter(r=>!ids.has(r.id)).map(r=>r.id);
        try {
          if(removed.length) await supabase.from('bskat_rates').delete().in('id',removed);
          for(const r of newBskat) await supabase.from('bskat_rates').upsert({id:r.id,year:Number(r.forfald.slice(-4)),belob:r.belob,forfald:r.forfald,betalt:r.betalt,betalt_dato:r.betaltDato},{onConflict:'id'});
        } finally {qc.invalidateQueries({queryKey:['db_bskat']});}
      })();
    }
    if (type === 'selskab') updateSetting('skat_pct', 22);
  }, [qc, updateSetting, selectedYear, allBskat]);

  // ── Computed values ──
  const activePL = customPL ?? PL;
  const realized = useMemo(() => computeRealized(yearTxns, selectedYear, activePL), [yearTxns, selectedYear, activePL]);
  const dynamicBudget = useMemo(() => computeDynamicBudget(realized, nReal, activePL), [realized, nReal, activePL]);
  const usesVersionedBudget = selectedYear > 2026 && hasBudget;
  const activeBudget = budgetMode === 'dynamic'
    ? usesVersionedBudget ? Object.fromEntries(activePL.filter(r=>r.nr!=null && (r.t==='acct' || r.t==='bal')).map(r=>{ const k=r.nr ?? 0; return [k,Array.from({length:12},(_,i)=>i<nReal ? (realized[`${k}-${i+1}`] || 0) : (budget[k]?.[i] || 0))]; })) : dynamicBudget
    : budget;
  const pl = useMemo(() => computePL(realized, activeBudget, activePL), [realized, activeBudget, activePL]);

  const originalBudgetRow = activeBudgetRow?.parent_id ? budgets.filter(b => b.year === selectedYear && ['godkendt','erstattet'].includes(b.status) && !b.is_reference).sort((a,b)=>a.version-b.version)[0] : null;
  const { data: originalBudget = null } = useQuery({
    queryKey: ['db_original_budget', originalBudgetRow?.id],
    enabled: !!originalBudgetRow,
    queryFn: async () => { if (!originalBudgetRow) return null; const {data,error} = await supabase.from('budget_entries').select('konto,month_index,amount').eq('budget_id',originalBudgetRow.id); if(error) throw error; return entriesToBudget(data ?? []); },
  });
  const originalPL = originalBudget ? computeVersionedPL({}, originalBudget, activePL) : undefined;
  const revisedPL = originalBudget ? computeVersionedPL({}, budget, activePL) : undefined;

  const { data: allBudgetEntries = {} } = useQuery({
    queryKey: ['year_liquidity_entries', budgets.map(b=>b.id).join(',')], enabled: seeded && selectedYear>2026,
    queryFn: async () => {
      const result:Record<string,GuideEntry[]>={};
      for(let start=0;;start+=1000) {
        const {data,error}=await supabase.from('budget_entries').select('*').order('id').range(start,start+999);
        if(error) throw error;
        for(const r of data ?? []) (result[r.budget_id] ??= []).push({...r,amount:Number(r.amount),source:r.source as GuideEntry['source']});
        if((data?.length ?? 0)<1000) break;
      }
      return result;
    },
  });
  const openingOverrides = useMemo(() => readOpeningOverrides(settings), [settings]);
  const primoOverride = openingOverrides[selectedYear] ?? null;
  const setPrimoOverride = useCallback((v: number | null) => updateSetting(`primo_override_${selectedYear}`, v ?? 'auto'), [updateSetting, selectedYear]); // settings.value is NOT NULL, so 'auto' clears the override
  const priorLiquidity = selectedYear>2026 ? openingForYear({year:selectedYear,budgets:budgets as BudgetVersion[],entries:allBudgetEntries,txns,plRows:activePL,config:liquidityConfig,rates:allBskat,momsBetalt,momsByYear,andenGeldByYear,repaymentPlans,openingOverrides,nReal:Number(settings?.n_real ?? 2),andenGeld}) : null;
  const yearLiquidityConfig = priorLiquidity ? {...liquidityConfig,primoSaldo:priorLiquidity.opening} : liquidityConfig;
  const budgetMomsPayments = priorLiquidity ? vatPayments(quarterlyVat(pl,activePL,[],selectedYear,0),priorLiquidity.previousVat,selectedYear) : undefined;
  const projectedMomsPayments = priorLiquidity ? vatPayments(quarterlyVat(pl,activePL,yearTxns,selectedYear,nReal),priorLiquidity.previousVat,selectedYear) : undefined;

  const resetAll = useCallback(() => {
    setTxns(INIT_TXN);
    setBudget(INIT_BUDGET);
    setNReal(2);
    setMomsBetalt([0, 0, 0, 0]);
    setBskat(INIT_BSKAT);
    setAndenGeld(0);
    setSkatPct(22);
  }, [setTxns, setBudget, setNReal, setMomsBetalt, setBskat, setAndenGeld, setSkatPct]);

  return {
    txns, yearTxns, setTxns,
    budget, setBudget, activeBudget,
    budgets, activeBudgetRow, hasBudget, isDraftBudget, originalPL, revisedPL, usesVersionedBudget,
    selectedYear, setSelectedYear, availableYears,
    repaymentPlan, repaymentPlans, saveRepaymentPlan, momsByYear, andenGeldByYear,
    primoOverride, setPrimoOverride, computedPrimo: priorLiquidity?.computed ?? null,
    nReal, setNReal,
    momsBetalt, setMomsBetalt,
    bskat, allBskat, setBskat,
    andenGeld, setAndenGeld,
    skatPct, setSkatPct,
    budgetMode, setBudgetMode,
    customPL, setCustomPL, activePL,
    virksomhedstype, setVirksomhedstype: handleVirksomhedstypeChange,
    liquidityConfig, yearLiquidityConfig, budgetMomsPayments, projectedMomsPayments, setLiquidityConfig,
    pl, realized,
    resetAll,
    isLoading: !seeded,
  };
}
