import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import type { PLRow, Transaction } from '@/data/budget-constants';
import type { PipelineJobWithCustomer } from '@/hooks/use-pipeline';
import { useTilbudFeed } from '@/hooks/use-tilbud-feed';
import { offerToKnownJob } from '@/lib/tilbud-utils';
import { toast } from 'sonner';
import { guideStartState, isBudgetLocked, type BudgetVersion, type RuleSnapshot } from '@/lib/budget-comparison';
import {
  DEFAULT_BUDGET_SETTINGS,
  proposeCostRules,
  proposeSalaries,
  proposeDrivers,
  computeGuideEntries,
  computeRevenuePlan,
  type BudgetScenario,
  type CostRule,
  salaryType,
  type SalaryRule,
  type FutureExpenseLite,
  type GuideEntry,
  type BudgetGuideSettings,
  type BudgetDriver,
  type KnownJob,
  type DriverType,
} from '@/lib/budget-guide';

const SCENARIOS: { key: BudgetScenario; label: string }[] = [
  { key: 'forsigtig', label: 'Forsigtig' },
  { key: 'forventet', label: 'Forventet' },
  { key: 'ambitiøs', label: 'Ambitiøs' },
];

type GuideDraft = BudgetVersion;

interface SyncInput {
  targetDrafts: GuideDraft[];
  costRules: CostRule[];
  salaries: SalaryRule[];
  drivers: BudgetDriver[];
  knownJobs: KnownJob[];
  settings: BudgetGuideSettings;
}

function mapDriver(r: any): BudgetDriver {
  return {
    id: r.id,
    year: r.year,
    budget_id: r.budget_id,
    type: r.type as DriverType,
    count: Number(r.count),
    price: Number(r.price),
    invoicing: r.invoicing,
    duration_months: r.duration_months,
    konto: r.konto,
    note: r.note,
  };
}

function mapKnownJob(r: any): KnownJob {
  return {
    id: r.id,
    year: r.year,
    budget_id: r.budget_id,
    source: r.source,
    source_id: r.source_id,
    title: r.title,
    amount: Number(r.amount),
    probability: r.probability,
    months: Array.isArray(r.months)
      ? r.months.map((m: any) => ({ m: Number(m.m), share: Number(m.share) }))
      : [],
    included: Boolean(r.included),
    konto: r.konto,
    customer_name: r.customer_name,
    linked_offer_id: r.linked_offer_id,
    offer_status: r.offer_status,
    offer_scope: r.offer_scope,
    missing_from_feed: Boolean(r.missing_from_feed),
    needs_month: Boolean(r.needs_month),
  };
}

function pipelineJobToKnownJob(job: PipelineJobWithCustomer, year: number): KnownJob {
  const d = new Date(job.expected_payment_date);
  return {
    year,
    budget_id: null,
    source: 'pipeline',
    source_id: job.id,
    title: job.description,
    amount: Number(job.amount),
    probability: job.probability,
    months: [{ m: d.getMonth() + 1, share: 1 }],
    included: true,
    konto: job.konto,
    customer_name: job.customers?.name ?? null,
  };
}

export function useBudgetGuide(
  year: number,
  plRows: PLRow[],
  allTxns: Transaction[],
  futureExpenses: FutureExpenseLite[],
  pipelineJobs: PipelineJobWithCustomer[],
  fetchOffers: boolean
) {
  const qc = useQueryClient();
  const tilbudFeed = useTilbudFeed(fetchOffers);

  const { data: versions = [], isLoading: loadingDrafts } = useQuery({
    queryKey: ['guide_drafts', year],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('budgets')
        .select('*')
        .eq('year', year)
        .order('version', { ascending: false }).order('scenario');
      if (error) throw error;
      return (data || []) as BudgetVersion[];
    },
  });

  const editable = versions.filter(b => b.status === 'kladde' && !b.is_reference);
  const viewBudget = editable.find(b => b.parent_id) ?? editable.find(b => b.scenario === 'forventet') ?? editable[0] ?? versions.find(b => b.is_active) ?? versions[0];
  const drafts = editable.filter(b => b.version === viewBudget?.version);
  const readOnly = !viewBudget || isBudgetLocked(viewBudget);
  const scopeId = viewBudget?.parent_id ? viewBudget.id : null;
  const snapshot = viewBudget?.rule_snapshot as Partial<RuleSnapshot> | undefined;

  const { data: costRules = [], isLoading: loadingCosts } = useQuery({
    queryKey: ['guide_cost_rules', year, scopeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('budget_cost_rules')
        .select('*')
        .eq('year', year)
        .filter('budget_id', scopeId ? 'eq' : 'is', scopeId ?? 'null')
        .order('konto');
      if (error) throw error;
      return (readOnly && snapshot?.costRules ? snapshot.costRules : data || []).map(r => ({
        id: r.id,
        year: r.year,
        budget_id: r.budget_id,
        konto: r.konto,
        method: r.method as CostRule['method'],
        params: (r.params || {}) as CostRule['params'],
        excluded_entry_ids: r.excluded_entry_ids || [],
        note: r.note,
      })) as CostRule[];
    },
  });

  const { data: salaries = [], isLoading: loadingSalaries } = useQuery({
    queryKey: ['guide_salaries', year, scopeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('budget_salaries')
        .select('*')
        .eq('year', year)
        .filter('budget_id', scopeId ? 'eq' : 'is', scopeId ?? 'null')
        .order('created_at');
      if (error) throw error;
      return (readOnly && snapshot?.salaries ? snapshot.salaries : data || []).map(r => ({
        id: r.id,
        year: r.year,
        budget_id: r.budget_id,
        person: r.person,
        konto: r.konto,
        monthly_amount: Number(r.monthly_amount),
        from_month: r.from_month,
        to_month: r.to_month,
        method: (r.method ?? 'fast') as SalaryRule['method'],
        pct: Number(r.pct ?? 0),
        threshold: Number(r.threshold ?? 0),
      })) as SalaryRule[];
    },
  });

  const { data: drivers = [], isLoading: loadingDrivers } = useQuery({
    queryKey: ['guide_drivers', year, scopeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('budget_drivers')
        .select('*')
        .eq('year', year)
        .filter('budget_id', scopeId ? 'eq' : 'is', scopeId ?? 'null')
        .order('type');
      if (error) throw error;
      return (readOnly && snapshot?.drivers ? snapshot.drivers : data || []).map(mapDriver);
    },
  });

  const { data: storedKnownJobs = [], isLoading: loadingKnownJobs } = useQuery({
    queryKey: ['guide_known_jobs', year, scopeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('budget_known_jobs')
        .select('*')
        .eq('year', year)
        .filter('budget_id', scopeId ? 'eq' : 'is', scopeId ?? 'null')
        .order('created_at');
      if (error) throw error;
      return (readOnly && snapshot?.knownJobs ? snapshot.knownJobs : data || []).map(mapKnownJob);
    },
  });

  const { data: budget2026 = {} as Record<number, number[]> } = useQuery({
    queryKey: ['guide_budget_2026'],
    queryFn: async () => {
      const { data: b2026 } = await supabase
        .from('budgets')
        .select('id')
        .eq('year', 2026)
        .eq('is_active', true)
        .maybeSingle();
      if (!b2026?.id) return {};
      const { data } = await supabase
        .from('budget_entries')
        .select('konto, month_index, amount')
        .eq('budget_id', b2026.id);
      const map: Record<number, number[]> = {};
      for (const e of data || []) {
        if (!map[e.konto]) map[e.konto] = new Array(12).fill(0);
        map[e.konto][e.month_index] = Number(e.amount);
      }
      return map;
    },
  });

  const yearPipelineJobs = useMemo(() => pipelineJobs.filter(job => {
    const d = new Date(job.expected_payment_date);
    return !isNaN(d.getTime()) && d.getFullYear() === year;
  }), [pipelineJobs, year]);

  const knownJobs = useMemo(() => {
    const result = storedKnownJobs.map(job => job.source === 'pipeline' ? {
      ...job,
      customer_name: job.customer_name || yearPipelineJobs.find(p => p.id === job.source_id)?.customers?.name || null,
    } : job);
    const existing = new Set(storedKnownJobs.filter(j => j.source === 'pipeline').map(j => j.source_id));
    for (const job of readOnly ? [] : yearPipelineJobs) {
      if (!existing.has(job.id)) result.push(pipelineJobToKnownJob(job, year));
    }
    return result;
  }, [storedKnownJobs, yearPipelineJobs, year, readOnly]);

  const settings: BudgetGuideSettings = useMemo(() => ({
    ...DEFAULT_BUDGET_SETTINGS,
    ...((viewBudget?.settings as Partial<BudgetGuideSettings>) || {}),
    newCountPct: {
      ...DEFAULT_BUDGET_SETTINGS.newCountPct,
      ...(((viewBudget?.settings as Partial<BudgetGuideSettings>) || {}).newCountPct || {}),
    },
    sentOfferProb: {
      ...DEFAULT_BUDGET_SETTINGS.sentOfferProb,
      ...(((viewBudget?.settings as Partial<BudgetGuideSettings>) || {}).sentOfferProb || {}),
    },
    seasonWeights: ((viewBudget?.settings as Partial<BudgetGuideSettings>) || {}).seasonWeights
      || [...DEFAULT_BUDGET_SETTINGS.seasonWeights],
  }), [viewBudget]);

  const revenuePlan = useMemo(() => computeRevenuePlan({
    drivers,
    knownJobs,
    scenario: 'forventet',
    settings,
  }), [drivers, knownJobs, settings]);

  // Keep edits synchronous in the UI and serialize database regeneration. This prevents
  // rapid edits to two fields from writing stale snapshots over one another.
  const latestRef = useRef({ drafts, costRules, salaries, drivers, knownJobs, settings });
  useEffect(() => {
    latestRef.current = { drafts, costRules, salaries, drivers, knownJobs, settings };
  }, [drafts, costRules, salaries, drivers, knownJobs, settings]);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const enqueue = useCallback(<T,>(operation: () => Promise<T>): Promise<T> => {
    const result = queueRef.current.then(operation, operation);
    queueRef.current = result.then(() => undefined, () => undefined);
    return result;
  }, []);

  /** Regenerate every scenario while leaving manual overridden cells untouched. */
  const syncDraftEntries = useCallback(async (input: SyncInput) => {
    const { targetDrafts, costRules: nextCostRules, salaries: nextSalaries, drivers: nextDrivers, knownJobs: nextKnownJobs, settings: nextSettings } = input;
    for (const draft of targetDrafts) {
      const { data: currentBudget } = await supabase.from('budgets').select('status, frozen, is_reference').eq('id', draft.id).single();
      if (!currentBudget || isBudgetLocked(currentBudget)) continue;
      const { data: existing, error: existingError } = await supabase
        .from('budget_entries')
        .select('konto, month_index, amount, source, overridden')
        .eq('budget_id', draft.id);
      if (existingError) throw existingError;

      const existingEntries: GuideEntry[] = (existing || []).map(e => ({
        konto: e.konto,
        month_index: e.month_index,
        amount: Number(e.amount),
        source: e.source as GuideEntry['source'],
        overridden: Boolean(e.overridden),
      }));

      const scenarioRevenue = computeRevenuePlan({
        drivers: nextDrivers,
        knownJobs: nextKnownJobs,
        scenario: draft.scenario as BudgetScenario,
        settings: nextSettings,
      });
      const computed = computeGuideEntries({
        costRules: nextCostRules,
        salaries: nextSalaries,
        txns: allTxns,
        priceIncreasePct: nextSettings.priceIncreasePct,
        revenueByMonth: scenarioRevenue.totalByMonth,
        revenuePlan: scenarioRevenue,
        existingEntries,
      });

      const { error } = await supabase.rpc('budget_replace_entries', {
        _id: draft.id,
        _entries: computed.filter(e => !e.overridden) as unknown as Json,
      });
      if (error) throw error;
    }
    qc.invalidateQueries({ queryKey: ['db_budget'] });
    qc.invalidateQueries({ queryKey: ['db_budgets'] });
    qc.invalidateQueries({ queryKey: ['comparison_entries'] });
    qc.invalidateQueries({ queryKey: ['year_liquidity_entries'] });
  }, [allTxns, qc]);

  const appliedFeedRef = useRef('');
  useEffect(() => {
    if (readOnly || !tilbudFeed.data || loadingKnownJobs || loadingDrivers || loadingDrafts || loadingCosts || loadingSalaries || drafts.length === 0) return;
    const revision = `${year}:${tilbudFeed.dataUpdatedAt}`;
    if (appliedFeedRef.current === revision) return;
    appliedFeedRef.current = revision;
    const feed = tilbudFeed.data;
    void enqueue(async () => {
      const current = latestRef.current;
      const offerIds = new Set(feed.offers.map(o => o.id));
      const pipeline = current.knownJobs.filter(j => j.source === 'pipeline');
      const offers = feed.offers.map(offer => offerToKnownJob(offer, year,
        current.knownJobs.find(j => j.source === 'tilbud' && j.source_id === offer.id)));
      const missing = current.knownJobs.filter(j => j.source === 'tilbud' && !offerIds.has(j.source_id))
        .map(j => ({ ...j, missing_from_feed: true }));
      const nextKnownJobs = [...pipeline, ...offers, ...missing].map(j => ({ ...j, budget_id: scopeId, id: j.id || crypto.randomUUID() }));
      const nextDrivers = current.drivers.map(driver => {
        const avg = feed.scope_averages.find(a => a.scope === driver.type && a.count > 0);
        return driver.price === 0 && avg ? { ...driver, price: avg.average_total_dkk } : driver;
      });
      for (const job of nextKnownJobs) {
        const { error } = await supabase.from('budget_known_jobs').upsert({ ...job, months: job.months as unknown as Json }, { onConflict: 'id' });
        if (error) throw error;
      }
      for (const driver of nextDrivers) {
        if (!driver.id || driver.price === current.drivers.find(d => d.id === driver.id)?.price) continue;
        const { error } = await supabase.from('budget_drivers').update({ price: driver.price }).eq('id', driver.id);
        if (error) throw error;
      }
      latestRef.current = { ...current, knownJobs: nextKnownJobs, drivers: nextDrivers };
      qc.setQueryData(['guide_known_jobs', year, scopeId], nextKnownJobs);
      qc.setQueryData(['guide_drivers', year, scopeId], nextDrivers);
      await syncDraftEntries({ targetDrafts: current.drafts, costRules: current.costRules, salaries: current.salaries,
        drivers: nextDrivers, knownJobs: nextKnownJobs, settings: current.settings });
    }).catch(() => {
      appliedFeedRef.current = '';
      toast.error('FraimeWorks: Tilbuddene blev hentet, men budgettet kunne ikke opdateres. Prøv Hent tilbud igen.');
    });
  }, [tilbudFeed.data, tilbudFeed.dataUpdatedAt, year, loadingKnownJobs, loadingDrivers, loadingDrafts, loadingCosts, loadingSalaries, drafts.length, enqueue, qc, syncDraftEntries, readOnly, scopeId]);

  const startOrOpenDrafts = useCallback(async () => {
    const startState = guideStartState(year, versions);
    if (!startState.canStart || scopeId) return;
    let currentDrafts = drafts;
    if (currentDrafts.length === 0) {
      if (year === 2026) {
        const { data, error } = await supabase.rpc('budget_start_sandbox', { _year: year });
        if (error) throw error;
        currentDrafts = (data || []) as GuideDraft[];
      } else {
        const toCreate = SCENARIOS.map(s => ({
          year,
          scenario: s.key,
          name: `Budget ${year} (${s.label})`,
          status: 'kladde',
          is_active: false,
          version: startState.nextVersion,
          settings: DEFAULT_BUDGET_SETTINGS as unknown as Json,
        }));
        const { data, error } = await supabase.from('budgets').insert(toCreate).select('*');
        if (error) throw error;
        currentDrafts = (data || []) as GuideDraft[];
      }
    }

    let currentCostRules = costRules;
    if (currentCostRules.length === 0) {
      const proposed = proposeCostRules({ year, plRows, txns: allTxns, budget2026, futureExpenses });
      if (proposed.length > 0) {
        const { data, error } = await supabase
          .from('budget_cost_rules')
          .insert(proposed.map(r => ({
            year: r.year,
            budget_id: null,
            konto: r.konto,
            method: r.method,
            params: r.params as unknown as Json,
            excluded_entry_ids: r.excluded_entry_ids,
          })))
          .select('*');
        if (error) throw error;
        currentCostRules = (data || []).map(r => ({
          id: r.id,
          year: r.year,
          budget_id: r.budget_id,
          konto: r.konto,
          method: r.method as CostRule['method'],
          params: (r.params || {}) as CostRule['params'],
          excluded_entry_ids: r.excluded_entry_ids || [],
          note: r.note,
        }));
      }
    }

    let currentSalaries = salaries;
    if (currentSalaries.length === 0) {
      const proposed = proposeSalaries(year, allTxns);
      const { data, error } = await supabase
        .from('budget_salaries')
        .insert(proposed.map(s => ({
          year: s.year,
          budget_id: null,
          person: s.person,
          konto: s.konto,
          monthly_amount: s.monthly_amount,
          from_month: s.from_month,
          to_month: s.to_month,
        })))
        .select('*');
      if (error) throw error;
      currentSalaries = (data || []).map(r => ({
        id: r.id,
        year: r.year,
        budget_id: r.budget_id,
        person: r.person,
        konto: r.konto,
        monthly_amount: Number(r.monthly_amount),
        from_month: r.from_month,
        to_month: r.to_month,
      }));
    }

    let currentDrivers = drivers;
    const missingDrivers = proposeDrivers(year).filter(d => !drivers.some(existing => existing.type === d.type));
    if (missingDrivers.length > 0) {
      const { data, error } = await supabase
        .from('budget_drivers')
        .insert(missingDrivers)
        .select('*');
      if (error) throw error;
      currentDrivers = [...drivers, ...(data || []).map(mapDriver)];
    }

    const missingKnownJobs = yearPipelineJobs
      .filter(job => !storedKnownJobs.some(j => j.source === 'pipeline' && j.source_id === job.id))
      .map(job => pipelineJobToKnownJob(job, year));
    if (missingKnownJobs.length > 0) {
      const { error } = await supabase
        .from('budget_known_jobs')
        .insert(missingKnownJobs.map(j => ({ ...j, months: j.months as unknown as Json })));
      if (error) throw error;
    }

    await syncDraftEntries({
      targetDrafts: currentDrafts,
      costRules: currentCostRules,
      salaries: currentSalaries,
      drivers: currentDrivers,
      knownJobs,
      settings: currentDrafts.length > 0 && drafts.length === 0 ? DEFAULT_BUDGET_SETTINGS : settings,
    });
    qc.invalidateQueries({ queryKey: ['guide_drafts', year] });
    qc.invalidateQueries({ queryKey: ['guide_cost_rules', year, scopeId] });
    qc.invalidateQueries({ queryKey: ['guide_salaries', year, scopeId] });
    qc.invalidateQueries({ queryKey: ['guide_drivers', year, scopeId] });
    qc.invalidateQueries({ queryKey: ['guide_known_jobs', year, scopeId] });
  }, [drafts, costRules, salaries, drivers, storedKnownJobs, knownJobs, yearPipelineJobs, year, plRows, allTxns, budget2026, futureExpenses, settings, syncDraftEntries, qc, readOnly, scopeId, versions]);

  const updateSettings = useCallback((patch: Partial<BudgetGuideSettings>) => {
    if (readOnly) return Promise.resolve();
    const current = latestRef.current;
    const nextSettings = { ...current.settings, ...patch };
    const nextDrafts = current.drafts.map(d => ({ ...d, settings: nextSettings as unknown as Json }));
    latestRef.current = { ...current, settings: nextSettings, drafts: nextDrafts };
    qc.setQueryData(['guide_drafts', year], (prev: BudgetVersion[] | undefined) => (prev ?? []).map(b => nextDrafts.find(d => d.id === b.id) ?? b));
    return enqueue(async () => {
      for (const d of nextDrafts) {
        const { error } = await supabase
          .from('budgets')
          .update({ settings: nextSettings as unknown as Json, updated_at: new Date().toISOString() })
          .eq('id', d.id);
        if (error) throw error;
      }
      await syncDraftEntries({
        targetDrafts: nextDrafts,
        costRules: current.costRules,
        salaries: current.salaries,
        drivers: current.drivers,
        knownJobs: current.knownJobs,
        settings: nextSettings,
      });
    });
  }, [year, syncDraftEntries, qc, enqueue, readOnly, scopeId]);

  const updatePriceIncreasePct = useCallback(
    (priceIncreasePct: number) => updateSettings({ priceIncreasePct }),
    [updateSettings]
  );

  const updateCostRule = useCallback((rule: CostRule) => {
    if (readOnly) return Promise.resolve();
    const ruleId = rule.id;
    if (!ruleId) return Promise.resolve();
    const current = latestRef.current;
    const nextRules = current.costRules.map(r => (r.id === rule.id ? rule : r));
    latestRef.current = { ...current, costRules: nextRules };
    qc.setQueryData(['guide_cost_rules', year, scopeId], nextRules);
    return enqueue(async () => {
      const { error } = await supabase
        .from('budget_cost_rules')
        .update({
          method: rule.method,
          params: rule.params as unknown as Json,
          excluded_entry_ids: rule.excluded_entry_ids,
          note: rule.note ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', ruleId);
      if (error) throw error;
      await syncDraftEntries({
        targetDrafts: current.drafts,
        costRules: nextRules,
        salaries: current.salaries,
        drivers: current.drivers,
        knownJobs: current.knownJobs,
        settings: current.settings,
      });
    });
  }, [year, syncDraftEntries, qc, enqueue, readOnly, scopeId]);

  const updateDriver = useCallback((driver: BudgetDriver) => {
    if (readOnly) return Promise.resolve();
    const driverId = driver.id;
    if (!driverId) return Promise.resolve();
    const current = latestRef.current;
    const nextDrivers = current.drivers.map(d => d.id === driver.id ? driver : d);
    latestRef.current = { ...current, drivers: nextDrivers };
    qc.setQueryData(['guide_drivers', year, scopeId], nextDrivers);
    return enqueue(async () => {
      const { error } = await supabase
        .from('budget_drivers')
        .update({
          count: driver.count,
          price: driver.price,
          invoicing: driver.invoicing,
          duration_months: driver.duration_months,
          konto: driver.konto,
          note: driver.note ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', driverId);
      if (error) throw error;
      await syncDraftEntries({
        targetDrafts: current.drafts,
        costRules: current.costRules,
        salaries: current.salaries,
        drivers: nextDrivers,
        knownJobs: current.knownJobs,
        settings: current.settings,
      });
    });
  }, [year, syncDraftEntries, qc, enqueue, readOnly, scopeId]);

  const updateKnownJob = useCallback((job: KnownJob) => {
    if (readOnly) return Promise.resolve();
    const isNew = !job.id;
    const jobToSave = { ...job, budget_id: scopeId, id: job.id || crypto.randomUUID() };
    const current = latestRef.current;
    const matches = (j: KnownJob) => j.source === jobToSave.source && j.source_id === jobToSave.source_id;
    const nextKnownJobs = current.knownJobs.some(matches)
      ? current.knownJobs.map(j => matches(j) ? jobToSave : j)
      : [...current.knownJobs, jobToSave];
    const nextStored = storedKnownJobs.some(matches)
      ? storedKnownJobs.map(j => matches(j) ? jobToSave : j)
      : [...storedKnownJobs, jobToSave];
    latestRef.current = { ...current, knownJobs: nextKnownJobs };
    qc.setQueryData(['guide_known_jobs', year, scopeId], nextStored);
    return enqueue(async () => {
      if (isNew) {
        const { error } = await supabase
          .from('budget_known_jobs')
          .insert({ ...jobToSave, months: jobToSave.months as unknown as Json });
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('budget_known_jobs')
          .update({
            title: jobToSave.title,
            amount: jobToSave.amount,
            probability: jobToSave.probability,
            months: jobToSave.months as unknown as Json,
            included: jobToSave.included,
            konto: jobToSave.konto,
            customer_name: jobToSave.customer_name ?? null,
            linked_offer_id: jobToSave.linked_offer_id ?? null,
            offer_status: jobToSave.offer_status ?? null,
            offer_scope: jobToSave.offer_scope ?? null,
            missing_from_feed: jobToSave.missing_from_feed ?? false,
            needs_month: jobToSave.needs_month ?? false,
            updated_at: new Date().toISOString(),
          })
          .eq('id', jobToSave.id);
        if (error) throw error;
      }
      await syncDraftEntries({
        targetDrafts: current.drafts,
        costRules: current.costRules,
        salaries: current.salaries,
        drivers: current.drivers,
        knownJobs: nextKnownJobs,
        settings: current.settings,
      });
    });
  }, [storedKnownJobs, year, syncDraftEntries, qc, enqueue, readOnly, scopeId]);

  const addSalary = useCallback(() => {
    if (readOnly) return Promise.resolve();
    const current = latestRef.current;
    const added: SalaryRule = {
      id: crypto.randomUUID(),
      year,
      budget_id: scopeId,
      person: 'Ny medarbejder',
      konto: 2210,
      method: 'brutto',
      monthly_amount: 0,
      from_month: 1,
      to_month: 12,
    };
    const nextSalaries = [...current.salaries, added];
    latestRef.current = { ...current, salaries: nextSalaries };
    qc.setQueryData(['guide_salaries', year, scopeId], nextSalaries);
    return enqueue(async () => {
      const { error } = await supabase.from('budget_salaries').insert(added);
      if (error) throw error;
      await syncDraftEntries({
        targetDrafts: current.drafts,
        costRules: current.costRules,
        salaries: nextSalaries,
        drivers: current.drivers,
        knownJobs: current.knownJobs,
        settings: current.settings,
      });
    });
  }, [year, syncDraftEntries, qc, enqueue, readOnly, scopeId]);

  const updateSalary = useCallback((row: SalaryRule) => {
    if (readOnly) return Promise.resolve();
    const salaryId = row.id;
    if (!salaryId) return Promise.resolve();
    const current = latestRef.current;
    const nextSalaries = current.salaries.map(s => (s.id === row.id ? row : s));
    latestRef.current = { ...current, salaries: nextSalaries };
    qc.setQueryData(['guide_salaries', year, scopeId], nextSalaries);
    return enqueue(async () => {
      const { error } = await supabase
        .from('budget_salaries')
        .update({
          person: row.person,
          konto: row.konto,
          monthly_amount: row.monthly_amount,
          from_month: row.from_month,
          to_month: row.to_month,
          method: salaryType(row),
          pct: row.pct ?? 0,
          threshold: row.threshold ?? 0,
          updated_at: new Date().toISOString(),
        })
        .eq('id', salaryId);
      if (error) throw error;
      await syncDraftEntries({
        targetDrafts: current.drafts,
        costRules: current.costRules,
        salaries: nextSalaries,
        drivers: current.drivers,
        knownJobs: current.knownJobs,
        settings: current.settings,
      });
    });
  }, [year, syncDraftEntries, qc, enqueue, readOnly, scopeId]);

  const deleteSalary = useCallback((id: string) => {
    if (readOnly) return Promise.resolve();
    const current = latestRef.current;
    const nextSalaries = current.salaries.filter(s => s.id !== id);
    latestRef.current = { ...current, salaries: nextSalaries };
    qc.setQueryData(['guide_salaries', year, scopeId], nextSalaries);
    return enqueue(async () => {
      const { error } = await supabase.from('budget_salaries').delete().eq('id', id);
      if (error) throw error;
      await syncDraftEntries({
        targetDrafts: current.drafts,
        costRules: current.costRules,
        salaries: nextSalaries,
        drivers: current.drivers,
        knownJobs: current.knownJobs,
        settings: current.settings,
      });
    });
  }, [year, syncDraftEntries, qc, enqueue, readOnly, scopeId]);

  return {
    drafts, versions, viewBudget, readOnly, scopeId, flush: () => queueRef.current,
    costRules,
    salaries,
    drivers,
    knownJobs,
    tilbudFeed,
    budget2026,
    settings,
    revenuePlan,
    isLoading: loadingDrafts || loadingCosts || loadingSalaries || loadingDrivers || loadingKnownJobs,
    startOrOpenDrafts,
    updateSettings,
    updatePriceIncreasePct,
    updateCostRule,
    updateDriver,
    updateKnownJob,
    addSalary,
    updateSalary,
    deleteSalary,
  };
}
