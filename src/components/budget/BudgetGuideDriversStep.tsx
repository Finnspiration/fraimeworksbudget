import { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Target } from 'lucide-react';
import { fmt, sumArr } from '@/lib/budget-utils';
import {
  computeRevenuePlan,
  type BudgetDriver,
  type BudgetGuideSettings,
  type DriverType,
  type InvoicingPattern,
  type KnownJob,
} from '@/lib/budget-guide';
import type { PLRow } from '@/data/budget-constants';
import type { ScopeAverage } from '@/lib/tilbud-utils';

interface Props {
  year: number;
  drivers: BudgetDriver[];
  knownJobs: KnownJob[];
  settings: BudgetGuideSettings;
  plRows: PLRow[];
  onUpdateDriver: (driver: BudgetDriver) => void;
  onUpdateSettings: (patch: Partial<BudgetGuideSettings>) => void;
  scopeAverages: ScopeAverage[];
}

const TYPE_LABELS: Record<DriverType, string> = {
  indgang: 'Indgang',
  intensiv: 'Intensiv',
  program: 'Program',
  coaching: 'Coaching',
};

const INVOICING_LABELS: Record<InvoicingPattern, string> = {
  start: 'Ved start',
  start_slut: '50 % start / 50 % slut',
  maanedlig: 'Månedlig over varighed',
};

export default function BudgetGuideDriversStep({
  year, drivers, knownJobs, settings, plRows, onUpdateDriver, onUpdateSettings, scopeAverages,
}: Props) {
  const plan = useMemo(() => computeRevenuePlan({ drivers, knownJobs, scenario: 'forventet', settings }), [drivers, knownJobs, settings]);
  const total = sumArr(plan.totalByMonth);
  const goal = Math.max(0, settings.revenueTarget || 0);
  const gap = Math.max(0, goal - total);
  const revenueAccounts = useMemo(() => {
    const accounts = plRows.filter(r => r.t === 'acct' && r.nr != null && r.nr >= 1001 && r.nr <= 1099);
    for (const fallback of [{ nr: 1010, lbl: 'Salg af varer/ydelser' }, { nr: 1050, lbl: 'Coaching' }]) {
      if (!accounts.some(a => a.nr === fallback.nr)) accounts.push({ t: 'acct', ...fallback });
    }
    return accounts;
  }, [plRows]);

  return (
    <div className="space-y-4">
      <Card className="border-primary/30 bg-primary/5">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2"><Target className="h-4 w-4 text-primary" />Årets mål for omsætning</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Input
              aria-label="Årets mål for omsætning"
              type="number"
              min="0"
              step="10000"
              className="w-44 text-right tabular-nums bg-card"
              value={settings.revenueTarget}
              onChange={e => onUpdateSettings({ revenueTarget: Math.max(0, Number(e.target.value) || 0) })}
            />
            <span className="text-sm text-muted-foreground">kr.</span>
            <Button variant="outline" size="sm" onClick={() => onUpdateSettings({ revenueTarget: 907500 })}>
              Brug forretningsplanen
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Forretningsplanen: 27,5 forløb × 33.000 kr. = 907.500 kr.</p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-md bg-card border p-3">
              <div className="text-xs text-muted-foreground">Kendte opgaver (forventet værdi)</div>
              <div className="text-lg font-semibold tabular-nums mt-1">{fmt(plan.knownJobsTotal)} kr.</div>
            </div>
            <div className="rounded-md bg-card border p-3">
              <div className="text-xs text-muted-foreground">Nye forløb (forventet)</div>
              <div className="text-lg font-semibold tabular-nums mt-1">{fmt(plan.newEngagementsTotal)} kr.</div>
            </div>
            <div className="rounded-md bg-card border p-3">
              <div className="text-xs text-muted-foreground">Samlet omsætning vs. mål</div>
              <div className="text-lg font-semibold tabular-nums mt-1">{fmt(total)} / {fmt(goal)} kr.</div>
            </div>
            <div className="rounded-md bg-card border p-3">
              <div className="text-xs text-muted-foreground">Mangel til mål</div>
              <div className={`text-lg font-semibold tabular-nums mt-1 ${gap > 0 ? 'text-destructive' : 'text-[hsl(var(--budget-positive))]'}`}>{fmt(gap)} kr.</div>
            </div>
          </div>
          {gap > 0 && drivers.some(d => d.price > 0) && (
            <div className="text-xs text-muted-foreground space-y-1">
              {drivers.filter(d => d.price > 0).map(d => (
                <p key={d.type}>Det svarer til <strong className="text-foreground">{(gap / d.price).toLocaleString('da-DK', { maximumFractionDigits: 1 })} ekstra forløb</strong> à {fmt(d.price)} kr. ({TYPE_LABELS[d.type].toLowerCase()}).</p>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">3. Nye forløb ({year})</CardTitle>
          <p className="text-xs text-muted-foreground">
            Antal er for Forventet. Forsigtig bruger 70 % og Ambitiøs 130 %. Beløb er netto ekskl. moms.
          </p>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[980px]">
            <thead>
              <tr className="border-y bg-muted/40 text-muted-foreground">
                <th className="text-left px-3 py-2 font-medium">Type</th>
                <th className="text-right px-3 py-2 font-medium">Antal/år</th>
                <th className="text-right px-3 py-2 font-medium">Pris netto</th>
                <th className="text-left px-3 py-2 font-medium">Fakturering</th>
                <th className="text-right px-3 py-2 font-medium">Varighed (mdr.)</th>
                <th className="text-left px-3 py-2 font-medium">Konto</th>
                <th className="text-right px-3 py-2 font-medium">I {year}</th>
              </tr>
            </thead>
            <tbody>
              {drivers.map(driver => {
                const result = plan.driverResults.get(driver.type);
                const average = scopeAverages.find(a => a.scope === driver.type && a.count > 0);
                return (
                  <tr key={driver.id || driver.type} className="border-b hover:bg-muted/20 align-top">
                    <td className="px-3 py-2 font-medium">{TYPE_LABELS[driver.type]}</td>
                    <td className="px-3 py-2">
                      <Input
                        aria-label={`${TYPE_LABELS[driver.type]} antal per år`}
                        type="number"
                        min="0"
                        step="0.5"
                        className="h-8 w-24 ml-auto text-right text-xs tabular-nums"
                        value={driver.count}
                        onChange={e => onUpdateDriver({ ...driver, count: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        aria-label={`${TYPE_LABELS[driver.type]} pris netto`}
                        type="number"
                        min="0"
                        step="1000"
                        className="h-8 w-28 ml-auto text-right text-xs tabular-nums"
                        value={driver.price}
                        onChange={e => onUpdateDriver({ ...driver, price: Math.max(0, Number(e.target.value) || 0) })}
                      />
                      {average && <div className="mt-1 max-w-36 ml-auto text-right text-[10px] text-muted-foreground space-y-1">
                        <p>Gennemsnit af {average.count} tilbud: {fmt(average.average_total_dkk)} kr.</p>
                        <Button variant="outline" size="sm" className="h-auto py-1 text-[10px] whitespace-normal" onClick={() => onUpdateDriver({ ...driver, price: average.average_total_dkk })}>Brug gennemsnit fra tilbud</Button>
                      </div>}
                    </td>
                    <td className="px-3 py-2">
                      <Select value={driver.invoicing} onValueChange={v => onUpdateDriver({ ...driver, invoicing: v as InvoicingPattern })}>
                        <SelectTrigger className="h-8 w-48 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {(Object.keys(INVOICING_LABELS) as InvoicingPattern[]).map(pattern => (
                            <SelectItem key={pattern} value={pattern} className="text-xs">{INVOICING_LABELS[pattern]}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        aria-label={`${TYPE_LABELS[driver.type]} varighed i måneder`}
                        type="number"
                        min="1"
                        max="120"
                        className="h-8 w-20 ml-auto text-right text-xs"
                        value={driver.duration_months}
                        onChange={e => onUpdateDriver({ ...driver, duration_months: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Select value={String(driver.konto)} onValueChange={v => onUpdateDriver({ ...driver, konto: Number(v) })}>
                        <SelectTrigger className="h-8 w-52 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {revenueAccounts.map(a => <SelectItem key={a.nr} value={String(a.nr)} className="text-xs">{a.nr} {a.lbl}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold">
                      {fmt(sumArr(result?.monthly || []))} kr.
                      {!!result?.carryOver && <div className="text-[10px] font-normal text-muted-foreground mt-0.5">+ {fmt(result.carryOver)} næste år</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="px-4 py-3 space-y-1.5 border-t">
            <p className="text-xs text-muted-foreground">Prisforslag er gennemsnit fra Fraimeworkstilbud. Coaching har intet tilbudsgennemsnit.</p>
            {plan.carryOver > 0 && <p className="text-xs font-medium">Overføres til næste år: {fmt(plan.carryOver)} kr.</p>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
