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

const TYPE_ORDER: DriverType[] = ['indgang', 'intensiv', 'program', 'coaching'];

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
  const goalPct = goal > 0 ? Math.min(100, Math.round((total / goal) * 100)) : 0;
  const orderedDrivers = useMemo(
    () => [...drivers].sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type)),
    [drivers],
  );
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
          {goal > 0 && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Fremgang mod mål</span>
                <span className="font-medium text-foreground tabular-nums">{goalPct} %</span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div className="h-full bg-primary transition-all" style={{ width: `${goalPct}%` }} />
              </div>
            </div>
          )}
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
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <CardTitle className="text-base">3. Nye forløb ({year})</CardTitle>
            <span className="text-sm font-semibold tabular-nums">I alt i {year}: {fmt(plan.newEngagementsTotal)} kr.</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Angiv forventet antal og nettopris ekskl. moms. Forsigtig regner automatisk med 70 % og Ambitiøs med 130 %.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {orderedDrivers.map(driver => {
            const result = plan.driverResults.get(driver.type);
            const yearTotal = sumArr(result?.monthly || []);
            const average = scopeAverages.find(a => a.scope === driver.type && a.count > 0);
            const label = TYPE_LABELS[driver.type];
            return (
              <div key={driver.id || driver.type} className="rounded-lg border bg-card p-4 space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <h3 className="text-sm font-semibold">{label}</h3>
                    {driver.count > 0 && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        Forsigtig: {(driver.count * 0.7).toLocaleString('da-DK', { maximumFractionDigits: 1 })} · Ambitiøs: {(driver.count * 1.3).toLocaleString('da-DK', { maximumFractionDigits: 1 })}
                      </span>
                    )}
                  </div>
                  <div className="text-right tabular-nums">
                    <span className="text-sm font-semibold">{fmt(yearTotal)} kr.</span>
                    <span className="text-xs text-muted-foreground ml-1">i {year}</span>
                    {!!result?.carryOver && (
                      <div className="text-xs text-muted-foreground">+ {fmt(result.carryOver)} kr. overføres til {year + 1}</div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">Antal forløb i {year} (Forventet)</label>
                    <Input
                      aria-label={`${label} antal per år`}
                      type="number"
                      min="0"
                      step="0.5"
                      className="h-9 text-right tabular-nums"
                      value={driver.count}
                      onChange={e => onUpdateDriver({ ...driver, count: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">Pris pr. forløb (netto kr.)</label>
                    <Input
                      aria-label={`${label} pris netto`}
                      type="number"
                      min="0"
                      step="1000"
                      className="h-9 text-right tabular-nums"
                      value={driver.price}
                      onChange={e => onUpdateDriver({ ...driver, price: Math.max(0, Number(e.target.value) || 0) })}
                    />
                    {average && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-muted-foreground">
                        <span>Gennemsnit af {average.count} tilbud: {fmt(average.average_total_dkk)} kr.</span>
                        {driver.price !== average.average_total_dkk && (
                          <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => onUpdateDriver({ ...driver, price: average.average_total_dkk })}>
                            Brug gennemsnit fra tilbud
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-dashed">
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Fakturering</label>
                    <Select value={driver.invoicing} onValueChange={v => onUpdateDriver({ ...driver, invoicing: v as InvoicingPattern })}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(Object.keys(INVOICING_LABELS) as InvoicingPattern[]).map(pattern => (
                          <SelectItem key={pattern} value={pattern} className="text-xs">{INVOICING_LABELS[pattern]}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Varighed (måneder)</label>
                    {driver.invoicing === 'start' ? (
                      <div className="h-8 flex items-center text-xs text-muted-foreground">Faktureres samlet ved start</div>
                    ) : (
                      <Input
                        aria-label={`${label} varighed i måneder`}
                        type="number"
                        min="1"
                        max="120"
                        className="h-8 text-right text-xs tabular-nums"
                        value={driver.duration_months}
                        onChange={e => onUpdateDriver({ ...driver, duration_months: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                      />
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Bogføringskonto</label>
                    <Select value={String(driver.konto)} onValueChange={v => onUpdateDriver({ ...driver, konto: Number(v) })}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {revenueAccounts.map(a => <SelectItem key={a.nr} value={String(a.nr)} className="text-xs">{a.nr} {a.lbl}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            );
          })}
          <div className="pt-1 space-y-1">
            <p className="text-xs text-muted-foreground">Prisforslag er gennemsnit fra Fraimeworkstilbud. Coaching har intet tilbudsgennemsnit.</p>
            {plan.carryOver > 0 && <p className="text-xs font-medium">Overføres til næste år: {fmt(plan.carryOver)} kr.</p>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
