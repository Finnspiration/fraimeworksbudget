import AmountInput from './AmountInput';
import { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { fmt, sumArr } from '@/lib/budget-utils';
import {
  computeCostRuleMonths,
  computeSalaryMonths,
  type SalaryRule,
  detectOneOffs,
  get2026EconomicPostings,
  type CostMethod,
  type CostRule,
} from '@/lib/budget-guide';
import type { PLRow, Transaction } from '@/data/budget-constants';

interface Props {
  year: number;
  costRules: CostRule[];
  plRows: PLRow[];
  allTxns: Transaction[];
  budget2026: Record<number, number[]>;
  priceIncreasePct: number;
  revenueByMonth: number[];
  onPriceIncreaseChange: (pct: number) => void;
  onUpdateRule: (rule: CostRule) => void;
  salaries?: SalaryRule[];
}

const METHOD_LABELS: Record<CostMethod, string> = {
  abonnement: 'Abonnement',
  som2026: 'Som 2026 + %',
  fast: 'Fast beløb',
  pct_omsaetning: '% af omsætning',
  fravalgt: 'Fravalgt',
};

export default function BudgetGuideCostsStep({
  year, costRules, plRows, allTxns, budget2026, priceIncreasePct, revenueByMonth, onPriceIncreaseChange, onUpdateRule, salaries = [],
}: Props) {
  const honorarRows = salaries.filter(s => s.method === 'pct_over').map(s => ({ s, total: sumArr(computeSalaryMonths(s, revenueByMonth)) }));
  const acctMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of plRows) if (r.t === 'acct' && r.nr != null) m.set(r.nr, r.lbl || '');
    return m;
  }, [plRows]);

  const handleMethodChange = (rule: CostRule, method: CostMethod) => {
    let params = { ...rule.params };
    if (method === 'fast' && (!params.monthly || params.monthly.length !== 12)) {
      const current = computeCostRuleMonths(rule, allTxns, priceIncreasePct, revenueByMonth);
      params = { monthly: current };
    } else if (method === 'pct_omsaetning' && params.pct == null) {
      params = { pct: 0 };
    }
    onUpdateRule({ ...rule, method, params });
  };

  const handleAnnualFastChange = (rule: CostRule, annual: number) => {
    const monthlyVal = Number((Math.max(0, annual) / 12).toFixed(2));
    onUpdateRule({ ...rule, params: { ...rule.params, monthly: new Array(12).fill(monthlyVal) } });
  };

  const toggleOneOff = (rule: CostRule, entryId: number, include: boolean) => {
    const set = new Set(rule.excluded_entry_ids || []);
    if (include) set.delete(entryId);
    else set.add(entryId);
    onUpdateRule({ ...rule, excluded_entry_ids: Array.from(set) });
  };

  return (
    <Card>
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3">
        <div>
          <CardTitle className="text-base">5. Omkostninger ({year})</CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5">
            Gælder for alle tre scenarier. Engangsudgifter (&ge; 2.000 kr. og &ge; 50 % af kontoens 2026-total) er udeladt som standard.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="price-inc" className="text-xs font-medium text-muted-foreground whitespace-nowrap">Prisstigning %</label>
          <Input
            id="price-inc"
            type="number"
            step="0.5"
            className="h-8 w-20 text-right text-xs"
            value={priceIncreasePct}
            onChange={e => onPriceIncreaseChange(Number(e.target.value) || 0)}
          />
        </div>
      </CardHeader>
      {honorarRows.length > 0 && (
        <div className="mx-6 mb-3 rounded-md border border-dashed bg-muted/30 p-3 text-sm space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Underleverandør-honorar (beregnes under 6. Løn, forventet scenarie)</p>
          {honorarRows.map(({ s, total }) => (
            <div key={s.id ?? s.person} className="flex justify-between gap-3">
              <span>{s.person || 'Unavngivet'} · konto {s.konto} · {s.pct ?? 0} % over {fmt(s.threshold ?? 0)} kr./md.</span>
              <span className="tabular-nums text-destructive whitespace-nowrap">-{fmt(total)} kr.</span>
            </div>
          ))}
        </div>
      )}
      <CardContent className="p-0 overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-y bg-muted/40 text-muted-foreground">
              <th className="text-left px-3 py-2 font-medium">Konto</th>
              <th className="text-right px-3 py-2 font-medium">2026 real.</th>
              <th className="text-right px-3 py-2 font-medium">2026 budget</th>
              <th className="text-left px-3 py-2 font-medium">Metode</th>
              <th className="text-right px-3 py-2 font-medium">Forslag {year} (forventet)</th>
            </tr>
          </thead>
          <tbody>
            {costRules.map(rule => {
              const postings = get2026EconomicPostings(allTxns, rule.konto);
              const actual2026 = postings.reduce((s, t) => s + Number(t.belob), 0);
              const bud2026 = Math.abs(sumArr(budget2026[rule.konto] || []));
              const oneOffs = detectOneOffs(postings);
              const months = computeCostRuleMonths(rule, allTxns, priceIncreasePct, revenueByMonth);
              const annual = sumArr(months);

              return (
                <tr key={rule.id || rule.konto} className="border-b hover:bg-muted/20 align-top">
                  <td className="px-3 py-2">
                    <div className="font-medium">
                      <span className="font-mono text-muted-foreground mr-1.5">{rule.konto}</span>
                      {acctMap.get(rule.konto) || 'Ukendt konto'}
                    </div>
                    {oneOffs.length > 0 && (
                      <div className="mt-1.5 space-y-1">
                        {oneOffs.map(o => {
                          const isExcluded = (rule.excluded_entry_ids || []).includes(o.id);
                          return (
                            <div key={o.id} className="flex items-center gap-2 text-[11px] text-muted-foreground">
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0">Engangsudgift</Badge>
                              <span className="truncate max-w-[200px]" title={o.tekst}>{o.tekst} ({fmt(o.belob)} kr.)</span>
                              <label className="flex items-center gap-1 cursor-pointer">
                                <Switch
                                  checked={!isExcluded}
                                  onCheckedChange={checked => toggleOneOff(rule, o.id, checked)}
                                  className="scale-75"
                                />
                                <span>{isExcluded ? 'Udeladt' : 'Medtaget'}</span>
                              </label>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{fmt(actual2026)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{fmt(bud2026)}</td>
                  <td className="px-3 py-2">
                    <Select value={rule.method} onValueChange={v => handleMethodChange(rule, v as CostMethod)}>
                      <SelectTrigger className="h-7 w-[145px] text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(Object.keys(METHOD_LABELS) as CostMethod[]).map(m => (
                          <SelectItem key={m} value={m} className="text-xs">{METHOD_LABELS[m]}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {rule.method === 'fast' || rule.method === 'abonnement' ? (
                      <AmountInput styled
                        aria-label="Årsbeløb"
                        className="h-7 w-28 ml-auto text-right text-xs tabular-nums"
                        value={Math.round(annual)}
                        onValue={v => handleAnnualFastChange(rule, v ?? 0)}
                      />
                    ) : rule.method === 'pct_omsaetning' ? (
                      <div className="flex items-center justify-end gap-1.5">
                        <Input
                          type="number"
                          step="0.1"
                          className="h-7 w-16 text-right text-xs tabular-nums"
                          value={rule.params.pct ?? 0}
                          onChange={e => onUpdateRule({ ...rule, params: { ...rule.params, pct: Number(e.target.value) || 0 } })}
                        />
                        <span className="text-muted-foreground">% = {fmt(annual)} kr.</span>
                      </div>
                    ) : (
                      <span className="font-medium">{fmt(annual)} kr.</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {costRules.length === 0 && (
              <tr><td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">Ingen omkostningskonti fundet for 2026.</td></tr>
            )}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}