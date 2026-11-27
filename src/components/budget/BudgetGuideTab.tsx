import { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Sparkles } from 'lucide-react';
import { fmt, sumArr } from '@/lib/budget-utils';
import { computeCostRuleMonths } from '@/lib/budget-guide';
import { useBudgetGuide } from '@/hooks/use-budget-guide';
import BudgetGuideCostsStep from '@/components/budget/BudgetGuideCostsStep';
import BudgetGuideSalariesStep from '@/components/budget/BudgetGuideSalariesStep';
import type { PLRow, Transaction } from '@/data/budget-constants';
import type { FutureExpense } from '@/hooks/use-future-expenses';
import { toast } from 'sonner';

interface Props {
  year: number;
  availableYears: number[];
  onSelectYear: (y: number) => void;
  plRows: PLRow[];
  allTxns: Transaction[];
  futureExpenses: FutureExpense[];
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
  year, availableYears, onSelectYear, plRows, allTxns, futureExpenses,
}: Props) {
  const [step, setStep] = useState(1);
  const [starting, setStarting] = useState(false);

  const guide = useBudgetGuide(year, plRows, allTxns, futureExpenses);
  const hasDrafts = guide.drafts.length > 0;

  const totals = useMemo(() => {
    const omkostninger = guide.costRules.reduce(
      (sum, r) => sum + sumArr(computeCostRuleMonths(r, allTxns, guide.settings.priceIncreasePct)),
      0
    );
    const loen = guide.salaries.reduce(
      (sum, s) => sum + Math.max(0, s.to_month - s.from_month + 1) * Math.abs(Number(s.monthly_amount || 0)),
      0
    );
    const omsaetning = 0; // Phase 3
    const resultat = omsaetning - omkostninger - loen;
    return { omkostninger, loen, resultat };
  }, [guide.costRules, guide.salaries, guide.settings.priceIncreasePct, allTxns]);

  const handleStart = async () => {
    setStarting(true);
    try {
      await guide.startOrOpenDrafts();
      toast.success(`FraimeWorks: Budgetkladder for ${year} er klar`);
      setStep(5);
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
      {/* Sticky summary bar */}
      <div className="sticky top-0 z-20 bg-card/95 backdrop-blur border rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">Budgetguide {year}</span>
          {hasDrafts && <Badge variant="secondary" className="text-xs">Kladde</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-6 text-xs">
          <div>
            <span className="text-muted-foreground mr-1.5">Omkostninger i alt:</span>
            <span className="font-semibold tabular-nums">{fmt(totals.omkostninger)} kr.</span>
          </div>
          <div>
            <span className="text-muted-foreground mr-1.5">Løn i alt:</span>
            <span className="font-semibold tabular-nums">{fmt(totals.loen)} kr.</span>
          </div>
          <div>
            <span className="text-muted-foreground mr-1.5">Resultat (oms. 0 kr.):</span>
            <span className={`font-semibold tabular-nums ${totals.resultat < 0 ? 'text-destructive' : 'text-[hsl(var(--budget-positive))]'}`}>
              {fmt(totals.resultat)} kr.
            </span>
          </div>
        </div>
      </div>

      {/* 7-step stepper */}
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

      {/* Step content */}
      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Start budget for {year}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Vælg regnskabsår. Guiden opretter tre budgetkladder (Forsigtig, Forventet og Ambitiøs) med fælles omkostninger og løn, og foreslår beløb ud fra 2026-tallene.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Select value={String(year)} onValueChange={v => onSelectYear(Number(v))}>
                <SelectTrigger className="w-[120px] h-9 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {yearOptions.map(y => (
                    <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button onClick={handleStart} disabled={starting || guide.isLoading}>
                {starting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                {hasDrafts ? `Åbn budgetkladder for ${year}` : `Opret budgetkladder for ${year}`}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {(step === 2 || step === 3 || step === 4 || step === 7) && (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <p className="text-base font-medium">{STEPS.find(s => s.id === step)?.label}</p>
            <p className="text-sm text-muted-foreground">Kommer i næste fase</p>
          </CardContent>
        </Card>
      )}

      {step === 5 && (
        <BudgetGuideCostsStep
          year={year}
          costRules={guide.costRules}
          plRows={plRows}
          allTxns={allTxns}
          budget2026={guide.budget2026}
          priceIncreasePct={guide.settings.priceIncreasePct}
          onPriceIncreaseChange={guide.updatePriceIncreasePct}
          onUpdateRule={guide.updateCostRule}
        />
      )}

      {step === 6 && (
        <BudgetGuideSalariesStep
          year={year}
          salaries={guide.salaries}
          plRows={plRows}
          allTxns={allTxns}
          onAdd={guide.addSalary}
          onUpdate={guide.updateSalary}
          onDelete={guide.deleteSalary}
        />
      )}
    </div>
  );
}