import { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Sparkles } from 'lucide-react';
import { fmt, sumArr } from '@/lib/budget-utils';
import { computeCostRuleMonths, computeSalaryMonths } from '@/lib/budget-guide';
import { useBudgetGuide } from '@/hooks/use-budget-guide';
import BudgetGuideKnownJobsStep from '@/components/budget/BudgetGuideKnownJobsStep';
import BudgetGuideDriversStep from '@/components/budget/BudgetGuideDriversStep';
import BudgetGuideSeasonStep from '@/components/budget/BudgetGuideSeasonStep';
import BudgetGuideCostsStep from '@/components/budget/BudgetGuideCostsStep';
import BudgetGuideSalariesStep from '@/components/budget/BudgetGuideSalariesStep';
import BudgetGuideApprovalStep from '@/components/budget/BudgetGuideApprovalStep';
import { useBudgetComparison } from '@/hooks/use-budget-comparison';
import { guideStartState } from '@/lib/budget-comparison';
import type { BskatRate, LiquidityConfig, PLRow, Transaction } from '@/data/budget-constants';
import type { FutureExpense } from '@/hooks/use-future-expenses';
import type { PipelineJobWithCustomer } from '@/hooks/use-pipeline';
import { toast } from 'sonner';
import type { RepaymentPlan } from '@/lib/repayment-plan';

interface Props {
  year: number;
  availableYears: number[];
  onSelectYear: (y: number) => void;
  plRows: PLRow[];
  allTxns: Transaction[];
  futureExpenses: FutureExpense[];
  pipelineJobs: PipelineJobWithCustomer[];
  liquidityConfig: LiquidityConfig; bskat: BskatRate[]; momsBetalt: number[]; skatPct: number; nReal: number; andenGeld: number;
  momsByYear?: Record<number,number[]>; andenGeldByYear?:Record<number,number>; repaymentPlans?:Record<number,RepaymentPlan>;
}

const STEPS = [
  { id: 1, label: '1. Start' },
  { id: 2, label: '2. Kendte opgaver' },
  { id: 3, label: '3. Nye forløb' },
  { id: 4, label: '4. Sæson' },
  { id: 5, label: '5. Omkostninger' },
  { id: 6, label: '6. Løn' },
  { id: 7, label: '7. Sammenlign og godkend' },
];

export default function BudgetGuideTab({
  year, availableYears, onSelectYear, plRows, allTxns, futureExpenses, pipelineJobs, liquidityConfig, bskat, momsBetalt, skatPct, nReal, andenGeld, momsByYear, andenGeldByYear, repaymentPlans,
}: Props) {
  const [step, setStep] = useState(1);
  const [starting, setStarting] = useState(false);

  const guide = useBudgetGuide(year, plRows, allTxns, futureExpenses, pipelineJobs, step === 2);
  const hasDrafts = guide.versions.length > 0;
  const startState = guideStartState(year, guide.versions);
  const comparison = useBudgetComparison(guide, {year,plRows,txns:allTxns,config:liquidityConfig,rates:bskat,momsBetalt,skatPct,nReal,andenGeld,momsByYear,andenGeldByYear,repaymentPlans});

  const totals = useMemo(() => {
    const figures = comparison.comparisons.find(c => c.budget.id === guide.viewBudget?.id)?.figures;
    if (figures && !comparison.loading) return {omsaetning: sumArr(figures.revenue),omkostninger:sumArr(figures.costs)+sumArr(figures.honorar),loen:sumArr(figures.salaries),resultat:sumArr(figures.result)};
    const omsaetning = sumArr(guide.revenuePlan.totalByMonth);
    const omkostninger = guide.costRules.reduce(
      (sum, r) => sum + sumArr(computeCostRuleMonths(r, allTxns, guide.settings.priceIncreasePct, guide.revenuePlan.totalByMonth)),
      0
    );
    // Subcontractor fees count as costs, as in the scenario figures above.
    const salarySum = (fee: boolean) => guide.salaries.filter(s => (s.method === 'pct_over') === fee).reduce(
      (sum, s) => sum + sumArr(computeSalaryMonths(s, guide.revenuePlan.totalByMonth)),
      0
    );
    const loen = salarySum(false);
    const honorar = salarySum(true);
    const resultat = omsaetning - omkostninger - honorar - loen;
    return { omsaetning, omkostninger: omkostninger + honorar, loen, resultat };
  }, [guide.costRules, guide.salaries, guide.settings.priceIncreasePct, guide.revenuePlan, allTxns, comparison.comparisons, comparison.loading, guide.viewBudget?.id]);

  const handleStart = async () => {
    setStarting(true);
    try {
      await guide.startOrOpenDrafts();
      toast.success(year === 2026 ? 'FraimeWorks: Sandkassen for 2026 er klar' : `FraimeWorks: Budgetkladder for ${year} er klar`);
      setStep(2);
    } catch (err: any) {
      toast.error(`FraimeWorks: Kunne ikke oprette kladder (${err?.message || 'ukendt fejl'})`);
    } finally {
      setStarting(false);
    }
  };

  const yearOptions = useMemo(() => {
    const set = new Set<number>([...availableYears, 2027, 2028]);
    return Array.from(set).sort((a, b) => a - b);
  }, [availableYears]);

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-20 bg-card/95 backdrop-blur border rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">Budgetguide {year}</span>
          {year === 2026 && startState.hasEditableDraft && <Badge variant="outline" className="text-xs">Sandkasse</Badge>}
          {hasDrafts && <Badge variant="secondary" className="text-xs">{guide.viewBudget?.scenario} · {guide.readOnly ? 'Låst' : 'Kladde'} · v{guide.viewBudget?.version}</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <div>
            <span className="text-muted-foreground mr-1.5">Omsætning:</span>
            <span className="font-semibold tabular-nums">{fmt(totals.omsaetning)} kr.</span>
          </div>
          <div>
            <span className="text-muted-foreground mr-1.5">Omkostninger i alt:</span>
            <span className="font-semibold tabular-nums">{fmt(totals.omkostninger)} kr.</span>
          </div>
          <div>
            <span className="text-muted-foreground mr-1.5">Løn i alt:</span>
            <span className="font-semibold tabular-nums">{fmt(totals.loen)} kr.</span>
          </div>
          <div>
            <span className="text-muted-foreground mr-1.5">Resultat:</span>
            <span className={`font-semibold tabular-nums ${totals.resultat < 0 ? 'text-destructive' : 'text-[hsl(var(--budget-positive))]'}`}>
              {fmt(totals.resultat)} kr.
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {STEPS.map(s => {
          const active = step === s.id;
          const disabled = s.id > 1 && !hasDrafts;
          return (
            <Button
              key={s.id}
              size="sm"
              variant={active ? 'default' : 'outline'}
              disabled={disabled}
              onClick={() => setStep(s.id)}
              className="text-xs h-8"
            >
              {s.label}
            </Button>
          );
        })}
      </div>

      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Start budget for {year}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Vælg regnskabsår. Guiden opretter tre budgetkladder (Forsigtig, Forventet og Ambitiøs) med fælles opgaver, omkostninger og løn. Nye forløb følger scenariets faktor og sæsonprofil.
            </p>
            {year === 2026 && (
              <div className="rounded-md border border-primary/20 bg-primary/5 p-3 space-y-1">
                <p className="text-sm font-medium">Sandkasse for 2026</p>
                <p className="text-xs text-muted-foreground">
                  De tre kladder ligger ved siden af det aktive, godkendte 2026-budget. Oprettelse og redigering ændrer ikke tallene i Resultatopgørelse eller Overblik. Det aktive budget skiftes først, hvis et scenarie vælges og godkendes af begge godkendere.
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Select value={String(year)} onValueChange={v => onSelectYear(Number(v))}>
                <SelectTrigger className="w-[120px] h-9 text-sm" aria-label="Vælg budgetår i guiden"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {yearOptions.map(y => (
                    <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button onClick={handleStart} disabled={starting || guide.isLoading || !startState.canStart}>
                {starting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                {startState.hasEditableDraft ? `Åbn budgetkladder for ${year}` : year === 2026 && hasDrafts ? 'Opret sandkasse for 2026' : `Opret budgetkladder for ${year}`}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {guide.readOnly && hasDrafts && <div className="border-y py-3 flex items-center justify-between gap-3 text-sm"><span>Budgettet er låst. {guide.viewBudget?.status === 'godkendt' ? 'Lav en revision for at ændre budgettet.' : 'Afslut eller afbryd godkendelsen i trin 7.'}</span><Button variant="outline" size="sm" onClick={() => setStep(7)}>Sammenlign og godkend</Button></div>}
      <fieldset disabled={guide.readOnly} className="min-w-0">
      {step === 2 && (
        <BudgetGuideKnownJobsStep year={year} knownJobs={guide.knownJobs} onUpdate={guide.updateKnownJob}
          offers={guide.tilbudFeed.offers} settings={guide.settings} fetching={guide.tilbudFeed.isFetching}
          error={guide.tilbudFeed.error} lastFetchedAt={guide.tilbudFeed.lastFetchedAt}
          onRefresh={() => { void guide.tilbudFeed.refetch(); }} />
      )}

      {step === 3 && (
        <BudgetGuideDriversStep
          year={year}
          drivers={guide.drivers}
          knownJobs={guide.knownJobs}
          settings={guide.settings}
          plRows={plRows}
          onUpdateDriver={guide.updateDriver}
          onUpdateSettings={guide.updateSettings}
          scopeAverages={guide.tilbudFeed.scopeAverages}
        />
      )}

      {step === 4 && (
        <BudgetGuideSeasonStep settings={guide.settings} allTxns={allTxns} onUpdateSettings={guide.updateSettings} />
      )}

      {step === 5 && (
        <BudgetGuideCostsStep
          year={year}
          costRules={guide.costRules}
          plRows={plRows}
          allTxns={allTxns}
          budget2026={guide.budget2026}
          priceIncreasePct={guide.settings.priceIncreasePct}
          revenueByMonth={guide.revenuePlan.totalByMonth}
          onPriceIncreaseChange={guide.updatePriceIncreasePct}
          onUpdateRule={guide.updateCostRule}
          salaries={guide.salaries}
        />
      )}

      {step === 6 && (
        <BudgetGuideSalariesStep
          year={year}
          salaries={guide.salaries}
          revenueByMonth={guide.revenuePlan.totalByMonth}
          plRows={plRows}
          allTxns={allTxns}
          onAdd={guide.addSalary}
          onUpdate={guide.updateSalary}
          onDelete={guide.deleteSalary}
        />
      )}

      </fieldset>
      {step === 7 && <BudgetGuideApprovalStep comparison={comparison} year={year} />}
    </div>
  );
}
