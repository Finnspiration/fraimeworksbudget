import { useEffect, useState } from 'react';
import { LineChart, Line, ReferenceLine, ResponsiveContainer, CartesianGrid, XAxis, YAxis, Tooltip, Legend } from 'recharts';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Check, Lock, GitBranch, Loader2 } from 'lucide-react';
import { MONTHS } from '@/data/budget-constants';
import { fmt, sumArr } from '@/lib/budget-utils';
import { BUSINESS_BREAK_EVEN, BUSINESS_THRESHOLD, SCENARIO_LABELS, type Approval } from '@/lib/budget-comparison';
import type { BudgetScenario } from '@/lib/budget-guide';
import type { useBudgetComparison } from '@/hooks/use-budget-comparison';

type Props = { comparison:ReturnType<typeof useBudgetComparison>; year:number };
const strokes=['hsl(var(--muted-foreground))','hsl(var(--primary))','hsl(var(--budget-positive))'];
export default function BudgetGuideApprovalStep({comparison:c,year}:Props) {
  const [approvers,setApprovers]=useState<string[]>(c.approvers);
  const [confirmTax,setConfirmTax]=useState<string|null>(null);
  useEffect(()=>setApprovers(c.approvers),[c.approvers.join(',')]);
  if(c.loading) return <div className="flex items-center gap-2 py-12"><Loader2 className="animate-spin h-4 w-4"/>Indlæser scenarier…</div>;
  if(c.error) return <p className="text-destructive">FraimeWorks: Sammenligningen kunne ikke hentes. Prøv igen.</p>;
  const selected=c.comparisons.find(x=>x.budget.selected_for_approval);
  const charts=MONTHS.map((name,m)=>({name,...Object.fromEntries(c.comparisons.flatMap(x=>[[`${x.budget.scenario}_result`,x.figures.result[m]],[`${x.budget.scenario}_bank`,x.figures.bank[m]],[`${x.budget.scenario}_revenue`,x.figures.revenue[m]]]))}));
  const chart=(field:'result'|'bank'|'revenue',title:string)=> <section className="space-y-3 min-w-0" key={field}>
    <h3 className="text-sm font-semibold">{title}</h3>
    <ResponsiveContainer width="100%" height={280}><LineChart data={charts} margin={{top:12,right:20,bottom:10,left:8}}>
      <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3"/><XAxis dataKey="name" tick={{fontSize:11}}/><YAxis tickFormatter={v=>`${Math.round(v/1000)}t`} tick={{fontSize:11}}/>
      <Tooltip formatter={(v:number)=>`${fmt(v)} kr.`}/><Legend/>
      {field==='bank' && <ReferenceLine y={c.context.bufferKr} stroke="hsl(var(--destructive))" strokeDasharray="4 4" label={{value:`Buffer ${fmt(c.context.bufferKr)}`,fontSize:10,fill:'hsl(var(--destructive))'}}/>}
      {field==='result' && <ReferenceLine y={0} stroke="hsl(var(--border))"/>}
      {field==='revenue' && <><ReferenceLine ifOverflow="extendDomain" y={BUSINESS_BREAK_EVEN} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" label={{value:'Plan: 47.800',fontSize:10}}/><ReferenceLine ifOverflow="extendDomain" y={BUSINESS_THRESHOLD} stroke="hsl(var(--primary))" strokeDasharray="4 4" label={{value:'Plan: 60.000',fontSize:10}}/>{c.comparisons.map((x,i)=><ReferenceLine key={x.budget.id} y={x.figures.breakEven} stroke={strokes[i]} strokeDasharray="2 6"/>)}</>}
      {c.comparisons.map((x,i)=><Line key={x.budget.id} name={SCENARIO_LABELS[x.budget.scenario as BudgetScenario]} dataKey={`${x.budget.scenario}_${field}`} stroke={strokes[i]} strokeWidth={2} dot={false} isAnimationActive={false}/>)}
    </LineChart></ResponsiveContainer>
  </section>;
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">7. Sammenlign og godkend · {year}</h2><span className="text-xs text-muted-foreground">Driftskonto primo: {fmt(c.context.opening)} kr.</span></div>
    <section className="border-y py-4 space-y-3">
      <h3 className="text-sm font-semibold">Godkendere</h3>
      {c.isAdmin ? <div className="flex flex-wrap items-center gap-3">{[0,1].map(i=><Select key={i} value={approvers[i] ?? ''} onValueChange={id=>setApprovers(prev=>[i===0 ? id : prev[0] ?? '',i===1 ? id : prev[1] ?? ''])} disabled={c.busy || !!selected}>
        <SelectTrigger className="w-56 max-w-full" aria-label={`Godkender ${i+1}`}><SelectValue placeholder={`Godkender ${i+1}`}/></SelectTrigger><SelectContent>{c.profiles.map(p=><SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
      </Select>)}<Button variant="outline" disabled={c.busy || !!selected || approvers.length!==2 || !approvers[0] || !approvers[1] || approvers[0]===approvers[1]} onClick={()=>void c.setApprovers(approvers)}>Gem godkendere</Button></div> : <p className="text-sm">{c.approvers.map(id=>c.profiles.find(p=>p.id===id)?.name ?? 'Ukendt').join(' · ') || 'Godkendere mangler'}</p>}
    </section>
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {c.comparisons.map(({budget:b,figures:f})=> {
        const approvals=(Array.isArray(b.approvals) ? b.approvals : []) as Approval[];
        const approvedByMe=approvals.some(a=>a.user_id===c.user?.id);
        const canApprove=b.selected_for_approval && !!c.user && c.approvers.includes(c.user.id) && !approvedByMe;
        const label=SCENARIO_LABELS[b.scenario as BudgetScenario];
        const metrics=[['Kendte opgaver',sumArr(f.known)],['Nye forløb',sumArr(f.fresh)],['Omsætning',sumArr(f.revenue)],['Omkostninger',-sumArr(f.costs)],...f.people.map(p=>[`${p.kind==='honorar'?'Honorar':'Løn'} ${p.person}`,-p.total]),['Resultat',sumArr(f.result)],['Skat (est.)',-f.tax],['Resultat efter skat',f.afterTax],['Reelt break-even / måned',f.breakEven]] as [string,number][];
        return <article key={b.id} className="border rounded-lg p-4 space-y-4 bg-card min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{label}</h3><Badge variant={b.is_active ? 'default':'secondary'}>{b.is_reference ? 'Reference' : b.status==='godkendt' ? 'Godkendt' : b.selected_for_approval ? 'Afventer godkendelse' : 'Kladde'} · v{b.version}</Badge></div>
          <dl className="space-y-2 text-sm">{metrics.map(([name,value])=><div key={name} className={`flex justify-between gap-3 ${name==='Resultat' || name==='Omsætning' ? 'border-t pt-2 font-semibold':''}`}><dt>{name}</dt><dd className={`tabular-nums whitespace-nowrap ${value<0 ? 'text-destructive':''}`}>{fmt(value)} kr.</dd></div>)}</dl>
          <p className="text-xs text-muted-foreground">Reelt break-even er den månedlige omsætning, hvor årets resultat efter B-skat er 0 kr.</p>
          {f.priorDebt && <div className="border-t pt-3 text-xs space-y-1"><p className="font-medium">Afdrag på tidligere års gæld: {fmt(f.priorDebt.scheduled)} kr.</p><p className="text-muted-foreground">Medregnet i driftskontoen, ikke i resultatet eller årets skat.</p>{f.priorDebt.remaining>0 && <p className="text-destructive">{fmt(f.priorDebt.remaining)} kr. er endnu ikke fordelt på måneder.</p>}</div>}
          <div className="text-xs space-y-2"><p>{f.above.length} {f.above.length===1 ? 'måned' : 'måneder'} over reelt break-even</p><p className={f.lowest<c.context.bufferKr ? 'text-destructive':''}>Laveste saldo: {fmt(f.lowest)} kr. · {MONTHS[f.lowestMonth]}</p><p className={f.belowBuffer.length ? 'text-destructive':''}>{f.belowBuffer.length} måneder under buffer</p></div>
          <details><summary className="cursor-pointer text-xs font-medium">B-skatforslag · {fmt(f.tax)} kr.</summary><ul className="mt-2 space-y-1 text-xs">{f.proposedRates.map(r=><li key={r.forfald} className="flex justify-between"><span>{r.forfald}</span><span>{fmt(r.belob)} kr.</span></li>)}</ul>{f.proposedRates.length===0 && <p className="text-xs text-destructive mt-2">Ingen forfaldsdatoer for året eller indeværende år.</p>}</details>
          {b.status==='kladde' && !b.frozen && !b.is_reference && <Button className="w-full" disabled={c.busy || !!selected || c.approvers.length!==2} onClick={()=>void c.act(b.id,'select')}>Vælg som budget</Button>}
          {b.frozen && <p className="flex gap-1.5 items-center text-xs text-muted-foreground"><Lock className="h-3 w-3"/>Låst</p>}
          {b.selected_for_approval && <div className="space-y-2">{c.approvers.map(id=>{const a=approvals.find(a=>a.user_id===id);return <p key={id} className="text-xs flex items-center gap-1.5">{a && <Check className="h-3 w-3 text-primary"/>}{c.profiles.find(p=>p.id===id)?.name} · {a ? `Godkendt ${new Date(a.at).toLocaleString('da-DK')}` : 'Afventer'}</p>;})}<Button className="w-full" disabled={c.busy || !canApprove} onClick={()=>void c.act(b.id,'approve')}><Check className="h-4 w-4 mr-2"/>{approvedByMe ? 'Du har godkendt' : 'Godkend'}</Button><Button variant="ghost" size="sm" disabled={c.busy} onClick={()=>void c.act(b.id,'cancel')}>Afbryd godkendelse</Button></div>}
          {b.is_active && b.status==='godkendt' && <div className="space-y-2"><Button className="w-full" variant="outline" disabled={c.busy} onClick={()=>void c.act(b.id,'revision')}><GitBranch className="h-4 w-4 mr-2"/>Lav revision</Button><Button className="w-full h-auto whitespace-normal" variant="outline" disabled={c.busy || !f.proposedRates.length} onClick={()=>setConfirmTax(b.id)}>Overfør B-skatforslag til Skat-fanen</Button></div>}
          {confirmTax===b.id && <div className="border-t pt-3 space-y-3"><p className="text-sm font-semibold">FraimeWorks · Overfør B-skatforslag?</p><p className="text-xs text-muted-foreground">Planlagte rater for {year} ændres til i alt {fmt(f.tax)} kr. Registrerede betalinger bevares.</p><div className="flex gap-2"><Button size="sm" disabled={c.busy} onClick={async()=>{await c.transferTax(b.id);setConfirmTax(null);}}>Overfør</Button><Button size="sm" variant="ghost" onClick={()=>setConfirmTax(null)}>Annuller</Button></div></div>}
        </article>;
      })}
    </div>
    <section className="border-y py-4 space-y-3"><h3 className="text-sm font-semibold">Versioner</h3><div className="flex flex-wrap gap-3">{c.versions.map(b => <div key={b.id} className="text-xs border rounded-md px-3 py-2 space-y-1"><p className="font-medium">{SCENARIO_LABELS[b.scenario as BudgetScenario]} · v{b.version}</p><p className="text-muted-foreground">{b.is_reference ? 'Reference' : b.status === 'erstattet' ? 'Erstattet' : b.is_active ? 'Aktivt godkendt budget' : b.selected_for_approval ? 'Afventer godkendelse' : 'Kladde'}</p>{b.is_active && b.status === 'godkendt' && !c.comparisons.some(x=>x.budget.id===b.id) && <Button size="sm" variant="outline" disabled={c.busy} onClick={()=>void c.act(b.id,'revision')}>Åbn revision</Button>}</div>)}</div></section>
    {chart('revenue','Månedlig omsætning og reelt break-even')}
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">{chart('result','Månedligt resultat')}{chart('bank','Driftskonto · saldo ultimo')}</div>
    <section className="overflow-auto border-t pt-4"><h3 className="text-sm font-semibold mb-3">Månedlige nøgletal</h3><table className="w-full text-xs min-w-[950px]"><thead><tr className="border-b"><th className="text-left py-2">Scenarie / nøgletal</th>{MONTHS.map(m=><th key={m} className="text-right p-2">{m}</th>)}</tr></thead><tbody>{c.comparisons.flatMap(({budget:b,figures:f})=>[
      <tr key={`${b.id}-starts`} className="border-b"><th className="text-left py-2 font-medium">{SCENARIO_LABELS[b.scenario as BudgetScenario]} · nye forløb</th>{f.starts.map((v,m)=><td key={m} className="text-right p-2 tabular-nums">{v.toLocaleString('da-DK',{maximumFractionDigits:2})}</td>)}</tr>,
      <tr key={`${b.id}-bank`} className="border-b"><th className="text-left py-2 font-medium">Saldo ultimo</th>{f.bank.map((v,m)=><td key={m} className={`text-right p-2 tabular-nums ${v<c.context.bufferKr ? 'text-destructive font-semibold':''}`}>{fmt(v)}</td>)}</tr>,
      <tr key={`${b.id}-be`} className="border-b"><th className="text-left py-2 font-medium">Over reelt break-even</th>{f.revenue.map((v,m)=><td key={m} className="text-right p-2">{v>f.breakEven ? '✓' : '–'}</td>)}</tr>,
    ])}</tbody></table></section>
  </div>;
}
