import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { MONTHS, MONTHS_FULL } from '@/data/budget-constants';
import { fmt } from '@/lib/budget-utils';
import type { CashBridge } from '@/lib/cash-bridge';

type Props = { bridge: CashBridge; year: number; nReal?: number; className?: string };

/** Shows how the operating result turns into the bank balance once debt repayments, tax and VAT are paid. */
export default function CashBridgeBox({ bridge: b, year, nReal = 0, className = '' }: Props) {
  const forecast = nReal > 0 && nReal < 12 ? ` (${MONTHS[nReal].toLowerCase()}–dec)` : '';
  const prev = year - 1;
  const debtSplit: [string, number][] = [
    [`Moms fra ${prev}`, b.debtVat],
    [`B-skat fra ${prev}`, b.debtBskat],
    ['Gældsstyrelsen', b.debtGaeld],
  ];
  const lines: [string, number, boolean?][] = [
    ...(nReal > 0 ? [[`Bogførte bankbevægelser (jan–${MONTHS[Math.min(nReal, 12) - 1].toLowerCase()})`, b.realized] as [string, number]] : []),
    [`Driftsresultat${forecast}`, b.result],
    ['Afdrag på gæld fra tidligere år', b.debt],
    ...(Math.abs(b.debt) >= 0.5 ? debtSplit.filter(([, v]) => Math.abs(v) >= 0.5).map(([n, v]) => [n, v, true] as [string, number, boolean]) : []),
    [`B-skat ${year}${forecast}`, b.tax],
    [`Moms: opkrævet minus betalt${forecast}`, b.vat],
  ];
  const money = (v: number) => <dd className={`tabular-nums whitespace-nowrap ${v < -0.5 ? 'text-destructive' : ''}`}>{Math.abs(v) < 0.5 ? '0' : fmt(v)} kr.</dd>;
  return (
    <section className={`space-y-3 text-sm min-w-0 ${className}`} aria-label={`Kassen i ${year}`}>
      <div>
        <h4 className="font-semibold">Kassen i {year}</h4>
        <p className="text-xs text-muted-foreground">Fra overskud til saldo på driftskontoen, når gæld, skat og moms er betalt.</p>
      </div>
      <dl className="space-y-1.5">
        <div className="flex justify-between gap-3"><dt>Driftskonto 1/1/{year}</dt>{money(b.opening)}</div>
        {lines.map(([name, value, sub]) => (
          <div key={name} className={`flex justify-between gap-3 ${sub ? 'pl-4 text-xs' : ''}`}>
            <dt className="text-muted-foreground">{sub ? `– ${name}` : name}</dt>{money(value)}
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t pt-2 font-semibold"><dt>Driftskonto 31/12/{year}</dt>{money(b.closing)}</div>
      </dl>
      {b.shortfall > 0 ? (
        <div role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs">
          <AlertTriangle className="h-4 w-4 shrink-0 text-destructive mt-0.5" aria-hidden />
          <p><span className="font-semibold">FraimeWorks · Der mangler penge.</span> Kontoen går i minus fra {MONTHS_FULL[b.firstNegativeMonth].toLowerCase()}, og I har ingen kassekredit. Der mangler op til <span className="font-semibold whitespace-nowrap">{fmt(b.shortfall)} kr.</span> ({MONTHS_FULL[b.lowestMonth].toLowerCase()}).</p>
        </div>
      ) : (
        <p className="flex gap-2 text-xs text-muted-foreground"><CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden />Kontoen holder sig over 0 kr. hele året. Laveste saldo: {fmt(b.lowest)} kr. i {MONTHS_FULL[b.lowestMonth].toLowerCase()}.</p>
      )}
    </section>
  );
}
