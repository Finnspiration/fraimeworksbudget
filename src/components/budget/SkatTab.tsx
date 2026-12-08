import AmountInput from './AmountInput';
import { formatDkAmount, parseDkAmount } from '@/lib/dk-amount';
import { OWNER_DRAW_KONTI, projectedTaxBasis } from '@/lib/budget-comparison';
import { repaymentTotals } from '@/lib/repayment-plan';

import { MONTHS, type LiquidityConfig } from '@/data/budget-constants';
import { fmt, sumArr, resolveEffectiveMoms, computeBudgetMomsPerMonth, computeRealMomsPerMonth, type PLValues } from '@/lib/budget-utils';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { ChevronsUpDown } from 'lucide-react';
import type { Transaction, BskatRate, PLRow } from '@/data/budget-constants';
import type { ScenarioBudgetOption } from '@/hooks/use-scenario-budgets';
import RepaymentPlanSection from './RepaymentPlanSection';
import type { RepaymentPlan } from '@/lib/repayment-plan';

interface Props {
  pl: Record<string | number, PLValues>;
  txns: Transaction[];
  nReal: number;
  activePL: PLRow[];
  momsBetalt: number[];
  setMomsBetalt: React.Dispatch<React.SetStateAction<number[]>>;
  bskat: BskatRate[];
  setBskat: React.Dispatch<React.SetStateAction<BskatRate[]>>;
  andenGeld: number;
  setAndenGeld: (v: number) => void;
  skatPct: number;
  setSkatPct: (v: number) => void;
  virksomhedstype: 'personlig' | 'selskab';
  setVirksomhedstype: (v: 'personlig' | 'selskab') => void;
  budgetMode: 'fixed' | 'dynamic';
  setBudgetMode: (v: 'fixed' | 'dynamic') => void;
  liquidityConfig: LiquidityConfig;
  setLiquidityConfig: (v: LiquidityConfig) => void;
  year: number;
  /** Accounts treated as private draws (salary rows typed netto). */
  ownerDrawKonti?: number[];
  scenarios?: ScenarioBudgetOption[];
  scenario?: string | null;
  onScenarioChange?: (v: string | null) => void;
  repaymentPlan: RepaymentPlan;
  onSaveRepaymentPlan: (plan: RepaymentPlan) => Promise<void>;
  /** Manual 1 January bank balance for a year after 2026; null uses the balance carried from the year before. */
  primoOverride?: number | null;
  computedPrimo?: number | null;
  onPrimoOverrideChange?: (v: number | null) => void;
}

export default function SkatTab({ pl, txns, nReal, activePL, momsBetalt, setMomsBetalt, bskat, setBskat, andenGeld, setAndenGeld, skatPct, setSkatPct, virksomhedstype, setVirksomhedstype, budgetMode, setBudgetMode, liquidityConfig, setLiquidityConfig, year, ownerDrawKonti = OWNER_DRAW_KONTI, scenarios = [], scenario = null, onScenarioChange, repaymentPlan, onSaveRepaymentPlan, primoOverride = null, computedPrimo = null, onPrimoOverrideChange }: Props) {
  const quarters = useMemo(() => [
    { id: 1, label: 'Q1 Jan-Mar', months: [0, 1, 2], forfald: `01-07-${year}` },
    { id: 2, label: 'Q2 Apr-Jun', months: [3, 4, 5], forfald: `01-10-${year}` },
    { id: 3, label: 'Q3 Jul-Sep', months: [6, 7, 8], forfald: `01-01-${year + 1}` },
    { id: 4, label: 'Q4 Okt-Dec', months: [9, 10, 11], forfald: `01-04-${year + 1}` },
  ], [year]);
  const isDynamic = budgetMode === 'dynamic';
  const updateBskat = (id: number, field: keyof BskatRate, val: string | number) =>
    setBskat(prev => prev.map(r => r.id === id ? { ...r, [field]: val } : r));
  // Rates are numbered by due date, not by their stored id.
  const dueKey = (d: string) => Number(d.slice(3, 5)) * 100 + Number(d.slice(0, 2));
  const sortedBskat = useMemo(() => [...bskat].sort((a, b) => dueKey(a.forfald) - dueKey(b.forfald) || a.id - b.id), [bskat]);
  const sections = [
    { value: 'overblik', label: 'Overblik' },
    { value: 'moms', label: 'Moms' },
    { value: 'bskat', label: virksomhedstype === 'selskab' ? 'Aconto skat' : 'B-skat' },
    ...(year > 2026 ? [{ value: 'afdrag', label: 'Afdragsplan' }] : []),
    { value: 'indstillinger', label: 'Indstillinger' },
  ];
  const [params, setParams] = useSearchParams();
  const section = sections.some(s => s.value === params.get('afsnit')) ? params.get('afsnit')! : 'overblik';
  const setSection = (v: string) => setParams(prev => { const n = new URLSearchParams(prev); if (v === 'overblik') n.delete('afsnit'); else n.set('afsnit', v); return n; }, { replace: true });

  // Budget-moms + realiseret moms via shared helpers (samme kilde som ResultatTab)
  const selectedScenario = scenarios.find(s => s.scenario === scenario) ?? null;
  const calcPL = selectedScenario ? selectedScenario.pl : pl;
  const scenarioBadge = selectedScenario && (
    <Badge variant="outline" className="ml-2 align-middle text-xs font-normal">
      {selectedScenario.label} · v{selectedScenario.version}{selectedScenario.isReference ? ' · reference' : ''}
    </Badge>
  );
  const { salgs: budgetSalgsMomsPerMonth, kob: budgetKobsMomsPerMonth } = useMemo(
    () => computeBudgetMomsPerMonth(calcPL, activePL), [calcPL, activePL]
  );
  const { salgs: realSalgsMomsPerMonth, kob: realKobsMomsPerMonth } = useMemo(
    () => computeRealMomsPerMonth(txns, activePL, year), [txns, activePL, year]
  );

  // Kombineret moms: realiseret for i < nReal, budget for i >= nReal
  const combinedSalgsMoms = (months: number[]) =>
    months.reduce((s, m) => s + (m < nReal ? realSalgsMomsPerMonth[m] : budgetSalgsMomsPerMonth[m]), 0);
  const combinedKobsMoms = (months: number[]) =>
    months.reduce((s, m) => s + (m < nReal ? realKobsMomsPerMonth[m] : budgetKobsMomsPerMonth[m]), 0);

  const omsRow = calcPL['oms'] as PLValues | undefined;

  const totalBskatSkyldigt = bskat.reduce((s, r) => s + Number(r.belob || 0), 0);
  const totalBskatBetalt = bskat.reduce((s, r) => s + Number(r.betalt || 0), 0);
  const resRow = calcPL['res'] as PLValues | undefined;
  // Net monthly draws (e.g. Charlotte) are private and not deductible; gross salaries via payroll (e.g. Finn) are deductible.
  const drawAt = (i: number) => ownerDrawKonti.reduce((s, k) => { const v = calcPL[k] as PLValues | undefined; return s + (v ? -(i < nReal ? v.r[i] : v.b[i]) : 0); }, 0);
  const resAt = (i: number) => (resRow ? (i < nReal ? resRow.r[i] : resRow.b[i]) : 0) + drawAt(i);
  const projRes = projectedTaxBasis(calcPL, nReal, ownerDrawKonti);
  // B-skat and VAT from the previous year sit in the repayment plan; Gældsstyrelsen is already in andenGeld.
  const priorTotals = year > 2026 && repaymentPlan ? repaymentTotals(repaymentPlan) : null;
  const priorDebt = priorTotals ? priorTotals.bskat + priorTotals.vat : 0;
  const estimSkat = Math.max(0, projRes * (skatPct / 100));
  const restskat = estimSkat - totalBskatBetalt;

  const skatLabel = virksomhedstype === 'selskab' ? 'Aconto skat' : 'B-skat';

  return (
    <Tabs value={section} onValueChange={setSection} className="space-y-6">
      <TabsList aria-label="Afsnit i Skat & Moms" className="h-auto w-full justify-start gap-1 overflow-x-auto">
        {sections.map(s => (
          <TabsTrigger key={s.value} value={s.value} className="min-h-11 touch-manipulation px-4">{s.label}</TabsTrigger>
        ))}
      </TabsList>
      {/* Valg af hvilket budget estimaterne beregnes på */}
      {scenarios.length > 0 && section !== 'afdrag' && section !== 'indstillinger' && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">📊 Budgetgrundlag for estimater</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <ToggleGroup
              type="single"
              value={selectedScenario ? selectedScenario.scenario : 'active'}
              onValueChange={v => { if (!v) return; onScenarioChange?.(v === 'active' ? null : v); }}
            >
              <ToggleGroupItem value="active" className="text-xs">Aktivt budget</ToggleGroupItem>
              {scenarios.map(s => (
                <ToggleGroupItem key={s.scenario} value={s.scenario} className="text-xs">{s.label}</ToggleGroupItem>
              ))}
            </ToggleGroup>
            <p className="text-xs text-muted-foreground">
              {selectedScenario
                ? `FraimeWorks: Moms og skat beregnes på "${selectedScenario.label}" (v${selectedScenario.version}${selectedScenario.isReference ? ', reference' : ''}). Bogførte måneder forbliver bogførte.`
                : 'FraimeWorks: Moms og skat beregnes på det aktive budget. Vælg et scenarie for at se estimaterne for det budget.'}
            </p>
          </CardContent>
        </Card>
      )}
        <TabsContent value="overblik" className="mt-0 space-y-6">
          <p className="text-sm text-muted-foreground">Hvad I skylder i moms og skat lige nu, og hvad årets skat ventes at blive.</p>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">📊 Beregnet årets skat{scenarioBadge}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Skattesats (%):</span>
              <input type="number" value={skatPct} onChange={e => setSkatPct(Number(e.target.value))}
                className="w-20 text-right border border-border rounded px-2 py-1 text-primary bg-secondary font-bold tabular-nums" />
            </div>
            <p className="text-sm">Skattegrundlag (resultat før netto-udbetalinger; bruttoløn er trukket fra): <span className="font-semibold tabular-nums">{fmt(projRes)} kr</span></p>
            <p className="text-sm">Estimeret skat: <span className="font-semibold tabular-nums">{fmt(estimSkat)} kr</span></p>
            <p className="text-sm">Betalt aconto: <span className="font-semibold tabular-nums">{fmt(totalBskatBetalt)} kr</span></p>
            <p className={`text-sm font-bold ${restskat > 0 ? 'text-destructive' : 'text-[hsl(var(--budget-positive))]'}`}>
              {restskat > 0 ? 'Restskat' : 'Overskydende skat'}: {fmt(Math.abs(restskat))} kr
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">🏦 Samlet skyldig oversigt</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {quarters.map((q, i) => {
              const netto = combinedSalgsMoms(q.months) - combinedKobsMoms(q.months);
              const udest = netto - Number(momsBetalt[i] || 0);
              return (
                <p key={q.id} className="flex justify-between text-sm">
                  <span>Moms {q.label}:</span>
                  <span className={`font-medium tabular-nums ${udest > 0 ? 'text-destructive' : 'text-[hsl(var(--budget-positive))]'}`}>{Math.abs(udest) >= 0.5 ? fmt(udest) : '✓'}</span>
                </p>
              );
            })}
            <p className="flex justify-between text-sm">
              <span>{skatLabel} udestående:</span>
              <span className="font-medium tabular-nums">{fmt(totalBskatSkyldigt - totalBskatBetalt)}</span>
            </p>
            <p className="flex justify-between text-sm items-center">
              <span>Gældsstyrelsen:{year > 2026 && <span className="block text-xs text-muted-foreground">Rettes i afdragsplanen</span>}</span>
              {year > 2026
                ? <span className="font-medium tabular-nums">{fmt(andenGeld)}</span>
                : <AmountInput blankZero aria-label="Gældsstyrelsen" value={andenGeld} onValue={v => setAndenGeld(v ?? 0)}
                    className="w-28 text-right border border-border rounded px-2 py-0.5 text-primary bg-secondary text-xs tabular-nums" placeholder="0" />}
            </p>
            {priorDebt > 0 && (
              <p className="flex justify-between text-sm">
                <span>B-skat og moms fra {year - 1}:<span className="block text-xs text-muted-foreground">Rettes i afdragsplanen</span></span>
                <span className="font-medium tabular-nums">{fmt(priorDebt)}</span>
              </p>
            )}
            <div className="border-t pt-2 mt-2">
              <p className="flex justify-between text-sm font-bold">
                <span>Samlet udestående:</span>
                <span className="tabular-nums">
                  {fmt(
                    quarters.reduce((s, q, i) => s + Math.max(0, combinedSalgsMoms(q.months) - combinedKobsMoms(q.months) - Number(momsBetalt[i] || 0)), 0) +
                    Math.max(0, totalBskatSkyldigt - totalBskatBetalt) + Number(andenGeld || 0) + priorDebt
                  )} kr
                </span>
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
        </TabsContent>
        <TabsContent value="moms" className="mt-0 space-y-6">
          <p className="text-sm text-muted-foreground">Moms pr. kvartal: skriv det betalte beløb, når et kvartal er afregnet.</p>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">📋 Momsafregning {year}{scenarioBadge}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="text-left px-3 py-2">Kvartal</th>
                  <th className="text-right px-3 py-2">Salgsmoms</th>
                  <th className="text-right px-3 py-2">Købsmoms</th>
                  <th className="text-right px-3 py-2">Netto skyldig</th>
                  <th className="text-center px-3 py-2">Forfald</th>
                  <th className="text-right px-3 py-2">Betalt (kr)</th>
                  <th className="text-right px-3 py-2">Udestående</th>
                </tr>
              </thead>
              <tbody>
                {quarters.map((q, qi) => {
                  const salgsmoms = combinedSalgsMoms(q.months);
                  const kobsmoms = combinedKobsMoms(q.months);
                  const hasEstimate = q.months.some(m => m >= nReal);
                  const netto = salgsmoms - kobsmoms;
                  const betalt = Number(momsBetalt[qi] || 0);
                  const udest = netto - betalt;
                  return (
                    <tr key={q.id} className={`border-b border-border/30 ${hasEstimate ? 'italic' : ''}`}>
                      <td className="px-3 py-2 font-medium">{q.label} {hasEstimate && <span className="text-xs text-muted-foreground not-italic">(est.)</span>}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt(salgsmoms)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt(kobsmoms)}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium">{fmt(netto)}</td>
                      <td className="px-3 py-2 text-center text-muted-foreground">{q.forfald}</td>
                      <td className="px-3 py-2 text-right">
                        <AmountInput blankZero aria-label={`Betalt moms ${q.label}`} value={momsBetalt[qi]} onValue={v => setMomsBetalt(prev => { const n = [...prev]; n[qi] = v ?? 0; return n; })}
                          className="w-28 text-right border border-border rounded px-2 py-0.5 text-primary bg-secondary text-sm tabular-nums" placeholder="0" />
                      </td>
                      <td className={`px-3 py-2 text-right tabular-nums font-medium ${udest > 0 ? 'text-destructive' : udest < 0 ? 'text-[hsl(var(--budget-positive))]' : 'text-muted-foreground'}`}>
                        {Math.abs(udest) >= 0.5 ? fmt(udest) : '✓'}
                      </td>
                    </tr>
                  );
                })}
                <tr className="font-semibold bg-secondary/50">
                  <td className="px-3 py-2">Moms i alt</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(quarters.reduce((s, q) => s + combinedSalgsMoms(q.months), 0))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(quarters.reduce((s, q) => s + combinedKobsMoms(q.months), 0))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(quarters.reduce((s, q) => s + combinedSalgsMoms(q.months) - combinedKobsMoms(q.months), 0))}</td>
                  <td />
                  <td />
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(quarters.reduce((s, q, i) => s + combinedSalgsMoms(q.months) - combinedKobsMoms(q.months) - Number(momsBetalt[i] || 0), 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {!txns.some(tx => resolveEffectiveMoms(tx.moms, tx.konto, activePL) === 'U25') && nReal > 0 && <p className="text-xs text-primary mt-3">⚠ Salgsmoms vises som 0 for realiserede måneder — tilføj momskode U25 på salgsfakturaer i kassekladden.</p>}
        </CardContent>
      </Card>
      {/* Estimeret moms pr. måned */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">📅 Estimeret moms pr. måned{scenarioBadge}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="text-left px-3 py-2">Måned</th>
                  <th className="text-right px-3 py-2">Salgsmoms</th>
                  <th className="text-right px-3 py-2">Købsmoms</th>
                  <th className="text-right px-3 py-2">Netto moms</th>
                  <th className="text-right px-3 py-2">Akkumuleret</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  let accMoms = 0;
                  return MONTHS.map((m, i) => {
                    const isReal = i < nReal;
                    const salg = isReal ? realSalgsMomsPerMonth[i] : budgetSalgsMomsPerMonth[i];
                    const kob = isReal ? realKobsMomsPerMonth[i] : budgetKobsMomsPerMonth[i];
                    const netto = salg - kob;
                    accMoms += netto;
                    return (
                      <tr key={m} className={`border-b border-border/30 ${!isReal ? 'text-muted-foreground italic' : ''}`}>
                        <td className={`px-3 py-2 ${isReal ? 'font-medium' : ''}`}>{m}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmt(salg)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmt(kob)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmt(netto)}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-medium">{fmt(accMoms)}</td>
                      </tr>
                    );
                  });
                })()}
                <tr className="font-semibold bg-secondary/50">
                  <td className="px-3 py-2">Årsestimat</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(MONTHS.reduce((s, _, i) => s + (i < nReal ? realSalgsMomsPerMonth[i] : budgetSalgsMomsPerMonth[i]), 0))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(MONTHS.reduce((s, _, i) => s + (i < nReal ? realKobsMomsPerMonth[i] : budgetKobsMomsPerMonth[i]), 0))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(MONTHS.reduce((s, _, i) => {
                    const salg = i < nReal ? realSalgsMomsPerMonth[i] : budgetSalgsMomsPerMonth[i];
                    const kob = i < nReal ? realKobsMomsPerMonth[i] : budgetKobsMomsPerMonth[i];
                    return s + salg - kob;
                  }, 0))}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          {nReal === 0 && <p className="text-xs text-muted-foreground mt-2">Ingen realiserede data endnu — alle måneder er estimater.</p>}
        </CardContent>
      </Card>
        </TabsContent>
        <TabsContent value="bskat" className="mt-0 space-y-6">
          <p className="text-sm text-muted-foreground">Rater fra Skat: skriv beløb og betaling pr. rate. Nederst ses den anslåede skat pr. måned.</p>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">💳 {skatLabel} {year} · {sortedBskat.length} rater</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="text-left px-3 py-2">Rate</th>
                  <th className="text-right px-3 py-2">Beløb (kr)</th>
                  <th className="text-center px-3 py-2">Forfald</th>
                  <th className="text-right px-3 py-2">Betalt (kr)</th>
                  <th className="text-center px-3 py-2">Dato</th>
                  <th className="text-center px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {sortedBskat.map((r, i) => {
                  const paid = Number(r.betalt || 0) >= Number(r.belob || 0) && Number(r.belob || 0) > 0;
                  return (
                    <tr key={r.id} className="border-b border-border/30">
                      <td className="px-3 py-2 font-medium">Rate {i + 1}</td>
                      <td className="px-3 py-2 text-right">
                        <AmountInput blankZero aria-label={`Rate ${i + 1} beløb`} value={Number(r.belob) || 0} onValue={v => updateBskat(r.id, 'belob', v ?? 0)}
                          className="w-28 text-right border border-border rounded px-2 py-0.5 text-primary bg-secondary tabular-nums" placeholder="0" />
                      </td>
                      <td className="px-3 py-2 text-center text-muted-foreground text-xs">{r.forfald}</td>
                      <td className="px-3 py-2 text-right">
                        <AmountInput blankZero aria-label={`Rate ${i + 1} betalt`} value={Number(r.betalt) || 0} onValue={v => updateBskat(r.id, 'betalt', v ?? 0)}
                          className="w-28 text-right border border-border rounded px-2 py-0.5 text-primary bg-secondary tabular-nums" placeholder="0" />
                      </td>
                      <td className="px-3 py-2 text-center">
                        <input type="date" aria-label={`Rate ${i + 1} betalingsdato`} value={r.betaltDato} onChange={e => updateBskat(r.id, 'betaltDato', e.target.value)}
                          className="border border-border rounded px-2 py-0.5 text-xs text-muted-foreground bg-card" />
                      </td>
                      <td className={`px-3 py-2 text-center text-xs font-medium ${paid ? 'text-[hsl(var(--budget-positive))]' : 'text-muted-foreground'}`}>
                        {paid ? '✓ Betalt' : Number(r.belob) > 0 ? '⏳ Afventer' : '–'}
                      </td>
                    </tr>
                  );
                })}
                <tr className="font-semibold bg-secondary/50">
                  <td className="px-3 py-2">I alt</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(totalBskatSkyldigt)}</td>
                  <td />
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(totalBskatBetalt)}</td>
                  <td />
                  <td className={`px-3 py-2 text-center text-xs ${totalBskatSkyldigt - totalBskatBetalt > 0 ? 'text-destructive' : 'text-[hsl(var(--budget-positive))]'}`}>
                    {fmt(totalBskatSkyldigt - totalBskatBetalt)} udestående
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">📅 Estimeret skat pr. måned{scenarioBadge}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="text-left px-3 py-2">Måned</th>
                  <th className="text-right px-3 py-2">Skattegrundlag</th>
                  <th className="text-right px-3 py-2">Estimeret skat</th>
                  <th className="text-right px-3 py-2">Akkumuleret</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  let accRes = 0;
                  let accTax = 0;
                  return MONTHS.map((m, i) => {
                    const isReal = i < nReal;
                    const monthRes = resAt(i);
                    accRes += monthRes;
                    const monthTax = Math.max(0, accRes * (skatPct / 100)) - accTax;
                    accTax += monthTax;
                    return (
                      <tr key={m} className={`border-b border-border/30 ${!isReal ? 'text-muted-foreground italic' : ''}`}>
                        <td className={`px-3 py-2 ${isReal ? 'font-medium' : ''}`}>{m}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmt(monthRes)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmt(monthTax)}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-medium">{fmt(accTax)}</td>
                      </tr>
                    );
                  });
                })()}
                <tr className="font-semibold bg-secondary/50">
                  <td className="px-3 py-2">Årsestimat</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(projRes)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(estimSkat)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          {nReal === 0 && <p className="text-xs text-muted-foreground mt-2">Ingen realiserede data endnu — alle måneder er estimater.</p>}
        </CardContent>
      </Card>
        </TabsContent>
      {year > 2026 && (
        <TabsContent value="afdrag" className="mt-0 space-y-6">
      {year > 2026 && <RepaymentPlanSection key={year} plan={repaymentPlan} onSave={onSaveRepaymentPlan}/>}
        </TabsContent>
      )}
        <TabsContent value="indstillinger" className="mt-0 space-y-6">
          <p className="text-sm text-muted-foreground">Virksomhedstype, budgettype, startsaldo og de konti, betalingerne læses fra.</p>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">🏢 Virksomhedstype</CardTitle>
        </CardHeader>
        <CardContent>
          <ToggleGroup type="single" value={virksomhedstype} onValueChange={(v) => v && setVirksomhedstype(v as 'personlig' | 'selskab')}>
            <ToggleGroupItem value="personlig" className="text-xs">Personlig virksomhed</ToggleGroupItem>
            <ToggleGroupItem value="selskab" className="text-xs">Selskab (ApS/AS)</ToggleGroupItem>
          </ToggleGroup>
        </CardContent>
      </Card>
      {/* Budget toggle */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">{isDynamic ? 'Dynamisk' : 'Fast'} budget</span>
          <Switch checked={isDynamic} onCheckedChange={c => setBudgetMode(c ? 'dynamic' : 'fixed')} />
        </div>
        {isDynamic && <Badge variant="secondary" className="text-xs">Rolling forecast</Badge>}
      </div>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">⚙️ Konti & saldi (til likviditets-oversigt)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Vælg hvilke konti i kassekladden der bruges til moms-, B-skat- og gældsbetalinger. Bruges i "Likviditet & gæld"-sektionen nederst i Resultatopgørelsen.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {year > 2026 ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="primo-override" className="text-sm text-muted-foreground">Primo saldo driftskonto (1/1/{year}):</label>
                  <input id="primo-override" type="text" inputMode="decimal" key={`${year}:${primoOverride ?? 'auto'}`}
                    defaultValue={primoOverride != null ? formatDkAmount(primoOverride) : ''}
                    placeholder={computedPrimo != null ? formatDkAmount(Math.round(computedPrimo)) : '0'}
                    onBlur={e => {
                      const next = parseDkAmount(e.target.value);
                      if (next !== primoOverride) onPrimoOverrideChange?.(next);
                    }}
                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                    className="w-32 text-right border border-border rounded px-2 py-1 text-primary bg-secondary text-xs tabular-nums" />
                </div>
                <p className="text-xs text-muted-foreground">
                  {primoOverride != null ? 'Indtastet manuelt. ' : 'Beregnes automatisk. '}
                  Beregnet ud fra {year - 1}: <span className="tabular-nums">{computedPrimo != null ? `${fmt(computedPrimo)} kr.` : '–'}</span>
                  {primoOverride != null && (
                    <button type="button" onClick={() => onPrimoOverrideChange?.(null)} className="ml-2 underline text-primary">Brug beregnet saldo</button>
                  )}
                </p>
              </div>
            ) : (
            <div className="flex items-center justify-between gap-3">
              <label className="text-sm text-muted-foreground">Primo saldo driftskonto (1/1):</label>
              <AmountInput blankZero aria-label="Primo saldo driftskonto" value={liquidityConfig.primoSaldo}
                onValue={v => setLiquidityConfig({ ...liquidityConfig, primoSaldo: v ?? 0 })}
                className="w-32 text-right border border-border rounded px-2 py-1 text-primary bg-secondary text-xs tabular-nums" placeholder="0" />
            </div>
            )}
            <MultiKontoSelect
              label="Moms-afregningskonti"
              acctList={activePL.filter(r => r.t === 'acct' || r.t === 'bal') as { nr: number; lbl: string }[]}
              value={liquidityConfig.momsAfregningKonti}
              onChange={v => setLiquidityConfig({ ...liquidityConfig, momsAfregningKonti: v })}
            />
            <MultiKontoSelect
              label="B-skat / Aconto-skat konti"
              acctList={activePL.filter(r => r.t === 'acct' || r.t === 'bal') as { nr: number; lbl: string }[]}
              value={liquidityConfig.bskatKonti}
              onChange={v => setLiquidityConfig({ ...liquidityConfig, bskatKonti: v })}
            />
            <MultiKontoSelect
              label="Gældsstyrelsen konti"
              acctList={activePL.filter(r => r.t === 'acct' || r.t === 'bal') as { nr: number; lbl: string }[]}
              value={liquidityConfig.andenGeldKonti}
              onChange={v => setLiquidityConfig({ ...liquidityConfig, andenGeldKonti: v })}
            />
          </div>
        </CardContent>
      </Card>
        </TabsContent>
    </Tabs>
  );
}

function MultiKontoSelect({ label, acctList, value, onChange }: {
  label: string;
  acctList: { nr: number; lbl: string }[];
  value: number[];
  onChange: (v: number[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = new Set(value);
  const toggle = (nr: number) => {
    const next = new Set(selected);
    next.has(nr) ? next.delete(nr) : next.add(nr);
    onChange(Array.from(next).sort((a, b) => a - b));
  };
  return (
    <div className="flex items-center justify-between gap-3">
      <label className="text-sm text-muted-foreground shrink-0">{label}:</label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 min-w-0 max-w-[220px] justify-between px-2 text-xs font-normal">
            <span className="truncate">
              {value.length === 0 ? 'Vælg konti' : value.length === 1 ? `${value[0]}` : `${value.length} valgt`}
            </span>
            <ChevronsUpDown className="ml-1 h-3 w-3 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[320px] p-0 max-h-[320px] overflow-auto" align="end">
          <div className="p-1">
            {acctList.map(a => (
              <label key={a.nr} className="flex items-center gap-2 px-2 py-1.5 text-xs hover:bg-secondary rounded cursor-pointer">
                <Checkbox checked={selected.has(a.nr)} onCheckedChange={() => toggle(a.nr)} />
                <span className="font-mono w-12">{a.nr}</span>
                <span className="truncate">{a.lbl}</span>
              </label>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
