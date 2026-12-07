import { useEffect, useState } from 'react';
import { Save, Equal, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MONTHS_FULL } from '@/data/budget-constants';
import { fmt } from '@/lib/budget-utils';
import { gaeldMonthsOf, repaymentError, repaymentTotals, spreadRepayment, type RepaymentPlan } from '@/lib/repayment-plan';
import { toast } from 'sonner';

interface Props { plan: RepaymentPlan; onSave: (plan: RepaymentPlan) => Promise<void> }
export default function RepaymentPlanSection({plan, onSave}: Props) {
  const [draft, setDraft] = useState(plan);
  const [busy, setBusy] = useState(false);
  const [first, setFirst] = useState(0);
  const [last, setLast] = useState(11);
  useEffect(() => setDraft(plan), [plan]);
  const totals = repaymentTotals(draft), error = repaymentError(draft);
  const dirty = JSON.stringify(plan) !== JSON.stringify(draft);
  const update = (key: keyof RepaymentPlan, value: number | null) => setDraft(p => ({...p, [key]: value}));
  const months = {bskatMonths: draft.bskatMonths, vatMonths: draft.vatMonths, gaeldMonths: gaeldMonthsOf(draft)};
  const columns = [['bskatMonths','B-skat'],['vatMonths','Moms'],['gaeldMonths','Gældsstyrelsen']] as const;
  const money = (key: 'bskatArrears'|'bskatQ4'|'vatQ3'|'vatQ4'|'expectedBskatPaymentBeforeYear'|'gaeld', label: string) =>
    <div className="space-y-1.5" key={key}><Label htmlFor={`repayment-${key}`} className="text-xs">{label}</Label>
      <Input id={`repayment-${key}`} type="number" min="0" step="0.01" value={draft[key] ?? ''}
        onChange={e => update(key, e.target.value === '' && key === 'bskatQ4' ? null : Number(e.target.value))}
        className="h-9 tabular-nums" /></div>;
  const save = async () => {
    setBusy(true);
    try { await onSave(draft); toast.success('FraimeWorks: Afdragsplanen er gemt'); }
    catch (e) { toast.error(`FraimeWorks: ${e instanceof Error ? e.message : 'Afdragsplanen kunne ikke gemmes'}`); }
    finally { setBusy(false); }
  };
  return <section aria-labelledby="repayment-heading" className="border-y py-5 space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 id="repayment-heading" className="text-base font-semibold">Afdragsplan · gæld fra {draft.sourceYear}</h2>
        <p className="text-sm text-muted-foreground mt-1">B-skat, moms og Gældsstyrelsen fra {draft.sourceYear} · adskilt fra skat og drift i {draft.year}.</p></div>
      <div className="flex items-center gap-2"><Switch id="repayment-enabled" checked={draft.enabled} onCheckedChange={enabled => setDraft(p=>({...p, enabled}))}/>
        <Label htmlFor="repayment-enabled" className="text-sm">Medregn i {draft.year}</Label></div>
    </div>
    <fieldset disabled={busy} className="space-y-5 min-w-0">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {money('bskatArrears','B-skat, tidligere restance (kr.)')}{money('bskatQ4',`B-skat Q4 ${draft.sourceYear} (kr.)`)}
        {money('vatQ3',`Restmoms Q3 ${draft.sourceYear} (kr.)`)}{money('vatQ4',`Moms Q4 ${draft.sourceYear}, ca. (kr.)`)}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>{money('expectedBskatPaymentBeforeYear',`Forventet B-skatbetaling inden 31/12/${draft.sourceYear} (kr.)`)}
          <p className="text-xs text-muted-foreground mt-2">Fratrukket B-skatrestgælden. Beløbet er en forventning, ikke en registreret betaling. Driftskonto primo følger fortsat saldoen fra {draft.sourceYear}.</p></div>
        <div>{money('gaeld','Gældsstyrelsen (kr.)')}
          <p className="text-xs text-muted-foreground mt-2">Poster, der er sendt videre til Gældsstyrelsen.</p></div>
      </div>
      <dl className="grid grid-cols-2 lg:grid-cols-5 gap-4 border-y py-4">
        {([['B-skat til afdrag',totals.bskat],['Moms til afdrag',totals.vat],['Gældsstyrelsen til afdrag',totals.gaeld],['Gæld til '+draft.year,totals.total],['Ikke fordelt på måneder',totals.remaining]] as [string,number][]).map(([name,value])=>
          <div key={name}><dt className="text-xs text-muted-foreground">{name}</dt><dd className="mt-1 font-semibold tabular-nums">{fmt(value)} kr.</dd></div>)}
      </dl>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5"><Label className="text-xs">Fra måned</Label><Select value={String(first)} onValueChange={v=>setFirst(Number(v))}>
          <SelectTrigger className="w-36 h-9" aria-label="Afdrag fra måned"><SelectValue/></SelectTrigger><SelectContent>{MONTHS_FULL.map((m,i)=><SelectItem key={m} value={String(i)}>{m}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label className="text-xs">Til måned</Label><Select value={String(last)} onValueChange={v=>setLast(Number(v))}>
          <SelectTrigger className="w-36 h-9" aria-label="Afdrag til måned"><SelectValue/></SelectTrigger><SelectContent>{MONTHS_FULL.map((m,i)=><SelectItem key={m} value={String(i)}>{m}</SelectItem>)}</SelectContent></Select></div>
        <Button variant="outline" disabled={first>last} onClick={()=>setDraft(p=>({...p,bskatMonths:spreadRepayment(totals.bskat,first,last),vatMonths:spreadRepayment(totals.vat,first,last),gaeldMonths:spreadRepayment(totals.gaeld,first,last)}))}><Equal className="h-4 w-4 mr-2"/>Fordel gælden ligeligt</Button>
      </div>
      <div className="overflow-auto">
        <table className="w-full text-sm min-w-[620px]"><thead><tr className="border-b text-xs text-muted-foreground"><th className="text-left py-2">Måned {draft.year}</th><th className="text-right px-2">B-skat (kr.)</th><th className="text-right px-2">Moms (kr.)</th><th className="text-right px-2">Gældsstyrelsen (kr.)</th><th className="text-right px-2">I alt</th><th className="text-right pl-2">Restgæld</th></tr></thead>
          <tbody>{MONTHS_FULL.map((month,m)=>{
            const remaining=Math.round((totals.total-columns.reduce((s,[key])=>s+months[key].slice(0,m+1).reduce((a,v)=>a+v,0),0))*100)/100;
            return <tr key={month} className="border-b border-border/50"><th className="text-left font-normal py-2">{month}</th>
              {columns.map(([key,name])=><td className="p-1.5" key={key}><Input aria-label={`${name} afdrag ${month}`} type="number" min="0" step="0.01" value={months[key][m] || ''}
                onChange={e=>setDraft(p=>({...p,[key]:(key==='gaeldMonths' ? gaeldMonthsOf(p) : p[key]).map((v,i)=>i===m?Number(e.target.value):v)}))} className="h-8 min-w-24 text-right tabular-nums" placeholder="0"/></td>)}
              <td className="px-2 text-right tabular-nums">{fmt(months.bskatMonths[m]+months.vatMonths[m]+months.gaeldMonths[m])}</td><td className="pl-2 text-right tabular-nums">{fmt(remaining)}</td></tr>;
          })}</tbody><tfoot><tr className="font-semibold border-t"><th className="text-left py-3">Planlagte afdrag</th><td className="text-right px-2">{fmt(totals.scheduledBskat)}</td><td className="text-right px-2">{fmt(totals.scheduledVat)}</td><td className="text-right px-2">{fmt(totals.scheduledGaeld)}</td><td className="text-right px-2">{fmt(totals.scheduled)}</td><td className="text-right pl-2">{fmt(totals.remaining)}</td></tr></tfoot>
        </table>
      </div>
    </fieldset>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="text-xs text-muted-foreground space-y-1">
        <p>{plan.enabled ? 'Gemt plan er medregnet i driftskontoprognosen.' : 'Afdragsplanen er endnu ikke medregnet.'}{dirty && ' Ændringer er ikke gemt.'}</p>
        <p>Afdrag til Gældsstyrelsen erstatter det samlede beløb, der ellers lægges i december.</p>
        <p>Momsafdrag erstatter den automatiske overførsel af Q3/Q4-moms fra {draft.sourceYear}; årets egen moms er uændret.</p>
        <p>Planen ændrer ikke bogføringen. Faktiske betalinger og driftskontobevægelser hentes fortsat fra e-conomic.</p>
        {totals.remaining>0 && <p className="text-destructive">{fmt(totals.remaining)} kr. mangler en betalingsmåned og trækkes endnu ikke fra prognosen.</p>}
        {error && <p role="alert" className="text-destructive">FraimeWorks: {error}</p>}
      </div>
      <Button onClick={()=>void save()} disabled={busy || !!error || !dirty}>{busy?<Loader2 className="h-4 w-4 mr-2 animate-spin"/>:<Save className="h-4 w-4 mr-2"/>}Gem afdragsplan</Button>
    </div>
  </section>;
}