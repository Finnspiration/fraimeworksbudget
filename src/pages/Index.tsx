import { useState, useMemo } from 'react';
import logo from '@/assets/logo.png';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useDbState } from '@/hooks/use-db-state';
import { computeVersionedPL, projectedTaxBasis, ratesOrEstimate, type BudgetVersion } from '@/lib/budget-comparison';
import { repaymentTotals } from '@/lib/repayment-plan';
import { MONTHS_FULL } from '@/data/budget-constants';
import { computePL, getRevenueAccounts } from '@/lib/budget-utils';
import { useScenarioBudgets } from '@/hooks/use-scenario-budgets';
import { useOwnerDrawKonti } from '@/hooks/use-owner-draw-konti';
import OverblikTab from '@/components/budget/OverblikTab';
import ResultatTab from '@/components/budget/ResultatTab';
import SkatTab from '@/components/budget/SkatTab';
import ImportTab from '@/components/budget/ImportTab';
import PipelineTab from '@/components/budget/PipelineTab';
import { usePipelineJobs } from '@/hooks/use-pipeline';
import { useFutureExpenses } from '@/hooks/use-future-expenses';
import FutureExpensesTab from '@/components/budget/FutureExpensesTab';
import BudgetGuideTab from '@/components/budget/BudgetGuideTab';
import { BarChart3, Table, Receipt, FileSpreadsheet, Target, CalendarClock, Loader2, MessageCircle, CheckSquare, Shield, LogOut, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useUnreadCounts } from '@/hooks/use-unread-counts';

export default function Index() {
  const { profile, isAdmin, signOut } = useAuth();
  const { unreadChat, unreadTasks } = useUnreadCounts();
  const state = useDbState();
  const [tab, setTab] = useState('overblik');
  const { data: pipelineJobs = [] } = usePipelineJobs();
  const { activeExpenses, matchAgainstTransactions } = useFutureExpenses();
  const [skatScenario, setSkatScenario] = useState<string | null>(null);
  const scenarioBudgets = useScenarioBudgets(
    state.selectedYear,
    state.activePL,
    state.realized,
    state.budgets as unknown as BudgetVersion[]
  );

  const ownerDrawKonti = useOwnerDrawKonti(state.selectedYear, state.budgets as unknown as BudgetVersion[]);

  // Build future expenses budget map (konto → 12-month array of sums)
  const futureExpensesBudget = useMemo(() => {
    const map: Record<number, number[]> = {};
    const revenueAccounts = getRevenueAccounts(state.activePL);
    activeExpenses.forEach(exp => {
      const d = new Date(exp.dato);
      if (isNaN(d.getTime()) || d.getFullYear() !== state.selectedYear) return;
      const month = d.getMonth();
      if (!map[exp.konto]) map[exp.konto] = new Array(12).fill(0);
      // Revenue accounts keep positive sign; all others stored as negative (expense convention)
      const signed = revenueAccounts.has(exp.konto) ? Math.abs(exp.belob) : -Math.abs(exp.belob);
      map[exp.konto][month] += signed;
    });
    return map;
  }, [activeExpenses, state.activePL, state.selectedYear]);

  // Merge weighted pipeline into budget for PL calculation
  const mergedBudget = useMemo(() => {
    const base = { ...state.activeBudget };
    for (const k of Object.keys(base)) {
      base[Number(k)] = [...base[Number(k)]];
    }

    if (state.usesVersionedBudget) return base;
    if (state.budgetMode === 'dynamic') {
      // Rolling forecast: only add pipeline (no future expenses)
      pipelineJobs.forEach(job => {
        if (job.status === 'tabt') return;
        const d = new Date(job.expected_payment_date);
        if (isNaN(d.getTime()) || d.getFullYear() !== state.selectedYear) return;
        const month = d.getMonth();
        const weighted = Number(job.amount) * job.probability / 100;
        const konto = job.konto;
        if (!base[konto]) base[konto] = new Array(12).fill(0);
        base[konto][month] += weighted;
      });
    } else {
      // Fixed budget: overlay future expenses (priority over manual entries)
      for (const [konto, months] of Object.entries(futureExpensesBudget)) {
        const k = Number(konto);
        if (!base[k]) base[k] = new Array(12).fill(0);
        months.forEach((val, i) => {
          if (val !== 0) {
            base[k][i] = val; // already correctly signed
          }
        });
      }
    }

    return base;
  }, [state.activeBudget, state.budgetMode, pipelineJobs, futureExpensesBudget, state.selectedYear, state.usesVersionedBudget]);

  // Recompute PL with merged budget
  const mergedPL = useMemo(() => {
    return state.usesVersionedBudget ? computeVersionedPL(state.realized, mergedBudget, state.activePL) : computePL(state.realized, mergedBudget, state.activePL);
  }, [state.realized, mergedBudget, state.activePL, state.usesVersionedBudget]);

  // Debt carried in the repayment plan (B-skat and VAT); Gældsstyrelsen is shown on its own line.
  const priorDebt = useMemo(() => {
    if (state.selectedYear <= 2026) return 0;
    const t = repaymentTotals(state.repaymentPlan);
    return t.bskat + t.vat;
  }, [state.selectedYear, state.repaymentPlan]);
  // A future year without entered B-skat uses the estimate in the cash forecast, like the scenario cards.
  const liqRates = useMemo(() => {
    if (state.selectedYear <= 2026) return { rates: state.bskat, estimated: false };
    const estimate = Math.max(0, projectedTaxBasis(mergedPL, state.nReal, ownerDrawKonti)) * state.skatPct / 100;
    return ratesOrEstimate(state.allBskat, state.selectedYear, estimate);
  }, [state.selectedYear, state.bskat, state.allBskat, mergedPL, state.nReal, ownerDrawKonti, state.skatPct]);
  // Months that have postings but still count as budget because "realiserede måneder" is lower.
  const lastPostedMonth = useMemo(() => state.yearTxns.reduce((max, t) => {
    const d = new Date(t.dato);
    return isNaN(d.getTime()) || d.getFullYear() !== state.selectedYear ? max : Math.max(max, d.getMonth() + 1);
  }, 0), [state.yearTxns, state.selectedYear]);
  const realizedNotice = lastPostedMonth > state.nReal ? (
    <div role="status" className="mb-4 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-primary">
      FraimeWorks: Der er posteringer til og med {MONTHS_FULL[lastPostedMonth - 1].toLowerCase()}, men kun {state.nReal} måneder regnes som realiserede. Senere måneder vises som budget, indtil I hæver antallet af realiserede måneder i resultatopgørelsen.
    </div>
  ) : null;

  if (state.isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Indlæser data…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card px-4 sm:px-6 py-4">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a href="#" onClick={(e) => { e.preventDefault(); setTab('overblik'); }} className="cursor-pointer"><img src={logo} alt="FraimeWorks" className="h-8" /></a>
            <p className="text-xs text-muted-foreground hidden sm:inline">Budget & regnskab</p>
            <Select value={String(state.selectedYear)} onValueChange={(v) => state.setSelectedYear(Number(v))}>
              <SelectTrigger className="h-8 w-[90px] text-xs font-medium" aria-label="Vælg regnskabsår">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {state.availableYears.map(y => (
                  <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/chat"><Button variant="ghost" size="sm" className="gap-1.5 relative"><MessageCircle className="h-3.5 w-3.5" />Chat{unreadChat > 0 && <Badge variant="destructive" className="absolute -top-1.5 -right-1.5 h-4 min-w-4 px-1 text-[10px] flex items-center justify-center">{unreadChat > 99 ? '99+' : unreadChat}</Badge>}</Button></Link>
            <Link to="/todo"><Button variant="ghost" size="sm" className="gap-1.5 relative"><CheckSquare className="h-3.5 w-3.5" />Opgaver{unreadTasks > 0 && <Badge variant="destructive" className="absolute -top-1.5 -right-1.5 h-4 min-w-4 px-1 text-[10px] flex items-center justify-center">{unreadTasks > 99 ? '99+' : unreadTasks}</Badge>}</Button></Link>
            {isAdmin && <Link to="/admin"><Button variant="ghost" size="sm" className="gap-1.5"><Shield className="h-3.5 w-3.5" />Admin</Button></Link>}
            <span className="text-xs text-muted-foreground hidden sm:inline">{profile?.name}</span>
            <span className="text-xs text-muted-foreground hidden sm:inline">·</span>
            <span className="hidden sm:inline text-xs text-muted-foreground">{state.yearTxns.length} posteringer</span>
            <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--budget-positive))]" />
            <span className="hidden sm:inline text-xs text-muted-foreground">{state.nReal} mdr.</span>
            <Button variant="ghost" size="sm" onClick={signOut} className="gap-1.5"><LogOut className="h-3.5 w-3.5" /></Button>
          </div>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-6 flex h-auto flex-wrap justify-start">
            <TabsTrigger value="overblik" className="gap-1.5"><BarChart3 className="h-3.5 w-3.5" />Overblik</TabsTrigger>
            <TabsTrigger value="resultat" className="gap-1.5"><Table className="h-3.5 w-3.5" />Resultatopgørelse</TabsTrigger>
            <TabsTrigger value="guide" className="gap-1.5"><Sparkles className="h-3.5 w-3.5" />Budget {state.selectedYear}</TabsTrigger>
            <TabsTrigger value="pipeline" className="gap-1.5"><Target className="h-3.5 w-3.5" />Pipeline</TabsTrigger>
            <TabsTrigger value="udgifter" className="gap-1.5"><CalendarClock className="h-3.5 w-3.5" />Fremtidige udgifter</TabsTrigger>
            <TabsTrigger value="skat" className="gap-1.5"><Receipt className="h-3.5 w-3.5" />Skat & Moms</TabsTrigger>
            <TabsTrigger value="import" className="gap-1.5"><FileSpreadsheet className="h-3.5 w-3.5" />Posteringer</TabsTrigger>
          </TabsList>

          <TabsContent value="overblik">
            <OverblikTab pl={mergedPL} nReal={state.nReal} txns={state.yearTxns} activePL={state.activePL} pipelineJobs={pipelineJobs}
              budgetMode={state.budgetMode} setBudgetMode={state.setBudgetMode}
              momsBetalt={state.momsBetalt} bskat={state.bskat}
              andenGeld={state.andenGeld} skatPct={state.skatPct} ownerDrawKonti={ownerDrawKonti} priorDebt={priorDebt}
              virksomhedstype={state.virksomhedstype}
              originalPL={state.originalPL} revisedPL={state.revisedPL} year={state.selectedYear} hasBudget={state.hasBudget} isDraft={state.isDraftBudget} onOpenGuide={() => setTab('guide')} />
          </TabsContent>
          <TabsContent value="resultat">
            {realizedNotice}
            <ResultatTab pl={mergedPL} nReal={state.nReal} setNReal={state.setNReal} budget={mergedBudget} setBudget={state.setBudget} budgetMode={state.budgetMode} setBudgetMode={state.setBudgetMode} activePL={state.activePL}
              txns={state.yearTxns} pipelineJobs={pipelineJobs} futureExpenses={activeExpenses} futureExpensesBudget={state.usesVersionedBudget ? {} : futureExpensesBudget} locked={state.activeBudgetRow?.status !== 'kladde' || state.activeBudgetRow?.frozen || state.activeBudgetRow?.is_reference}
              momsBetalt={state.momsBetalt} bskat={liqRates.rates} bskatEstimated={liqRates.estimated} andenGeld={state.andenGeld} liquidityConfig={state.yearLiquidityConfig} budgetMomsPayments={state.budgetMomsPayments} projectedMomsPayments={state.projectedMomsPayments} repaymentPlan={state.repaymentPlan}
              originalPL={state.originalPL} revisedPL={state.revisedPL} year={state.selectedYear} hasBudget={state.hasBudget} isDraft={state.isDraftBudget} onOpenGuide={() => setTab('guide')} />
          </TabsContent>
          <TabsContent value="guide">
            <BudgetGuideTab
              year={state.selectedYear}
              availableYears={state.availableYears}
              onSelectYear={state.setSelectedYear}
              plRows={state.activePL}
              allTxns={state.txns}
              futureExpenses={activeExpenses}
              pipelineJobs={pipelineJobs}
              liquidityConfig={state.liquidityConfig} bskat={state.allBskat} momsBetalt={state.momsBetalt} skatPct={state.skatPct} nReal={state.nReal} andenGeld={state.andenGeld}
              momsByYear={state.momsByYear} andenGeldByYear={state.andenGeldByYear} repaymentPlans={state.repaymentPlans}
            />
          </TabsContent>
          <TabsContent value="pipeline">
            <PipelineTab activePL={state.activePL} year={state.selectedYear} />
          </TabsContent>
          <TabsContent value="skat">
            {realizedNotice}
            <SkatTab pl={mergedPL} txns={state.yearTxns} nReal={state.nReal} activePL={state.activePL} ownerDrawKonti={ownerDrawKonti}
              momsBetalt={state.momsBetalt} setMomsBetalt={state.setMomsBetalt}
              bskat={state.bskat} setBskat={state.setBskat}
              andenGeld={state.andenGeld} setAndenGeld={state.setAndenGeld}
              skatPct={state.skatPct} setSkatPct={state.setSkatPct}
              virksomhedstype={state.virksomhedstype} setVirksomhedstype={state.setVirksomhedstype}
              budgetMode={state.budgetMode} setBudgetMode={state.setBudgetMode}
              liquidityConfig={state.liquidityConfig} setLiquidityConfig={state.setLiquidityConfig}
              scenarios={scenarioBudgets.scenarios} scenario={skatScenario} onScenarioChange={setSkatScenario}
              repaymentPlan={state.repaymentPlan} onSaveRepaymentPlan={state.saveRepaymentPlan}
              primoOverride={state.primoOverride} computedPrimo={state.computedPrimo} onPrimoOverrideChange={state.setPrimoOverride}
              year={state.selectedYear} />
          </TabsContent>
          <TabsContent value="udgifter">
            <FutureExpensesTab activePL={state.activePL} txns={state.yearTxns} matchAgainstTransactions={matchAgainstTransactions} year={state.selectedYear} />
          </TabsContent>
          <TabsContent value="import">
            <ImportTab txns={state.yearTxns} setTxns={state.setTxns} customPL={state.customPL}
              liquidityConfig={state.liquidityConfig} setLiquidityConfig={state.setLiquidityConfig} />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
