import { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MONTHS } from '@/data/budget-constants';
import type { Transaction } from '@/data/budget-constants';
import { fmt, sumArr } from '@/lib/budget-utils';
import {
  DEFAULT_BUDGET_SETTINGS,
  computeActualRevenueByMonth,
  seasonWeightsFromActual,
  type BudgetGuideSettings,
} from '@/lib/budget-guide';

interface Props {
  settings: BudgetGuideSettings;
  allTxns: Transaction[];
  onUpdateSettings: (patch: Partial<BudgetGuideSettings>) => void;
}

export default function BudgetGuideSeasonStep({ settings, allTxns, onUpdateSettings }: Props) {
  const actual = useMemo(() => computeActualRevenueByMonth(allTxns, 2026), [allTxns]);
  const actualWeights = useMemo(() => seasonWeightsFromActual(actual), [actual]);
  const maxBar = Math.max(0.1, ...settings.seasonWeights, ...actualWeights);

  const setWeight = (index: number, value: number) => {
    const next = [...settings.seasonWeights];
    next[index] = Math.max(0, value);
    onUpdateSettings({ seasonWeights: next });
  };

  return (
    <Card>
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3">
        <div>
          <CardTitle className="text-base">4. Sæson</CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5">
            Nye forløb startes i forhold til vægtene. De normaliseres automatisk, så kun fordelingen betyder noget.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" onClick={() => onUpdateSettings({ seasonWeights: [...DEFAULT_BUDGET_SETTINGS.seasonWeights] })}>Standard</Button>
          <Button size="sm" variant="outline" onClick={() => onUpdateSettings({ seasonWeights: seasonWeightsFromActual(actual) })}>Som 2026</Button>
          <Button size="sm" variant="outline" onClick={() => onUpdateSettings({ seasonWeights: new Array(12).fill(1) })}>Jævnt</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-primary/70" />Budgetvægt</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-muted-foreground/35" />2026 realiseret</span>
          <span className="ml-auto">2026 omsætning: {fmt(sumArr(actual))} kr.</span>
        </div>
        <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-2">
          {MONTHS.map((month, i) => (
            <div key={month} className="rounded-md border bg-muted/20 p-2 text-center">
              <div className="text-xs font-medium mb-2">{month}</div>
              <div className="h-28 flex items-end justify-center gap-1.5 border-b mb-2">
                <div
                  className="w-4 rounded-t bg-primary/70 min-h-[2px]"
                  style={{ height: `${Math.max(2, (settings.seasonWeights[i] || 0) / maxBar * 100)}%` }}
                  title={`Budgetvægt ${settings.seasonWeights[i] || 0}`}
                />
                <div
                  className="w-4 rounded-t bg-muted-foreground/35 min-h-[2px]"
                  style={{ height: `${Math.max(2, (actualWeights[i] || 0) / maxBar * 100)}%` }}
                  title={`2026: ${fmt(actual[i])} kr.`}
                />
              </div>
              <Input
                aria-label={`${month} sæsonvægt`}
                type="number"
                min="0"
                step="0.1"
                className="h-7 px-1 text-center text-xs tabular-nums"
                value={settings.seasonWeights[i] ?? 0}
                onChange={e => setWeight(i, Number(e.target.value) || 0)}
              />
              <div className="text-[10px] text-muted-foreground tabular-nums mt-1.5" title="Realiseret omsætning i 2026">
                {fmt(actual[i])} kr.
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
