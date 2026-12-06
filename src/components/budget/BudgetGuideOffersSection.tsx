import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RefreshCw, Loader2 } from 'lucide-react';
import { MONTHS } from '@/data/budget-constants';
import { fmt, sumArr } from '@/lib/budget-utils';
import { knownJobProbability, type BudgetGuideSettings, type KnownJob } from '@/lib/budget-guide';
import { computeOfferSchedule, type TilbudOffer } from '@/lib/tilbud-utils';

interface Props {
  year: number;
  jobs: KnownJob[];
  offers: TilbudOffer[];
  settings: BudgetGuideSettings;
  fetching: boolean;
  error: Error | null;
  lastFetchedAt: Date | null;
  onRefresh: () => void;
  onUpdate: (job: KnownJob) => void;
}

export default function BudgetGuideOffersSection({ year, jobs, offers, settings, fetching, error, lastFetchedAt, onRefresh, onUpdate }: Props) {
  const isCounted = (job: KnownJob) => job.included && !job.missing_from_feed;
  const includedJobs = jobs.filter(isCounted);

  return (
    <Card>
      <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3 pb-3">
        <div>
          <CardTitle className="text-base">Tilbud fra Fraimeworkstilbud</CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            {lastFetchedAt ? `Sidst hentet: ${lastFetchedAt.toLocaleString('da-DK', { timeZone: 'Europe/Copenhagen' })}` : 'Endnu ikke hentet'} · Netto ekskl. moms
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={onRefresh} disabled={fetching} className="gap-1.5">
          {fetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Hent tilbud igen
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 text-destructive text-sm p-3">FraimeWorks: {error.message}</div>}
        {fetching && <p role="status" className="text-xs text-muted-foreground">FraimeWorks: Henter tilbud…</p>}
        {!fetching && !error && jobs.length === 0 && <p className="text-sm text-muted-foreground py-4">Ingen afsendte eller accepterede tilbud.</p>}
        {jobs.length > 0 && <p className="text-xs text-muted-foreground">{includedJobs.length} tilbud medtages i budgettet</p>}
        {!fetching && !error && jobs.length > 0 && includedJobs.length === 0 && (
          <p className="rounded-lg border border-dashed py-6 text-center text-sm text-muted-foreground">Alle tilbud er fravalgt og medregnes ikke.</p>
        )}
        {includedJobs.map(job => {
          const offer = offers.find(o => o.id === job.source_id);
          const manualMonth = offer ? computeOfferSchedule(offer, year).needsMonth : job.needs_month;
          const probability = knownJobProbability(job, 'forventet', settings);
          const yearAmount = job.needs_month || job.missing_from_feed ? 0 : job.amount * sumArr(job.months.map(m => m.share));
          return (
            <div key={job.source_id} className={`rounded-lg border p-3 space-y-3 ${!isCounted(job) ? 'opacity-60' : ''}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Checkbox aria-label={`Medtag tilbud ${job.title}`} checked={isCounted(job)} disabled={job.missing_from_feed}
                    onCheckedChange={checked => onUpdate({ ...job, included: checked === true })} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium break-words">{job.title}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{job.customer_name || 'Ingen kunde'} · {job.offer_scope || 'Intet scope'}</p>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      <Badge variant={job.offer_status === 'accepteret' ? 'secondary' : 'outline'}>{job.offer_status === 'accepteret' ? 'Accepteret' : 'Sendt'}</Badge>
                      {job.missing_from_feed && <Badge variant="outline">Ikke længere i tilbuds-appen</Badge>}
                      {job.needs_month && !job.missing_from_feed && <Badge variant="destructive">Mangler måned</Badge>}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-right tabular-nums">
                  <div><p className="text-muted-foreground">Tilbud i alt</p><p className="font-semibold">{fmt(offer?.latest_version?.total_dkk ?? job.amount)} kr.</p></div>
                  <div><p className="text-muted-foreground">I {year}</p><p className="font-semibold">{fmt(yearAmount)} kr.</p></div>
                  <div><p className="text-muted-foreground">Forventet værdi</p><p className="font-semibold">{fmt(job.included ? yearAmount * probability / 100 : 0)} kr.</p></div>
                </div>
              </div>
              {!job.missing_from_feed && (
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {job.offer_status === 'sendt' ? <>
                    <label className="text-muted-foreground">Sandsynlighed</label>
                    <Select value={job.probability == null ? 'scenario' : 'override'} onValueChange={v => onUpdate({ ...job, probability: v === 'scenario' ? null : probability })}>
                      <SelectTrigger className="w-48 h-8 text-xs" aria-label={`${job.title} sandsynlighedsregel`}><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="scenario">Scenarie: 30 / 50 / 70 %</SelectItem><SelectItem value="override">Egen sandsynlighed</SelectItem></SelectContent>
                    </Select>
                    {job.probability != null && <Input type="number" min="0" max="100" className="w-20 h-8 text-xs" aria-label={`${job.title} sandsynlighed %`}
                      value={job.probability} onChange={e => onUpdate({ ...job, probability: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />}
                  </> : <span className="text-muted-foreground">Accepteret: 100 % i alle scenarier</span>}
                  {manualMonth && <Select value={job.months[0] ? String(job.months[0].m) : ''} onValueChange={v => onUpdate({ ...job, months: [{ m: Number(v), share: 1 }], needs_month: false })}>
                    <SelectTrigger className="w-40 h-8 text-xs" aria-label={`${job.title} vælg måned`}><SelectValue placeholder="Vælg måned" /></SelectTrigger>
                    <SelectContent>{MONTHS.map((m, i) => <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent>
                  </Select>}
                  {!job.needs_month && <span className="text-muted-foreground">{job.months.map(m => `${MONTHS[m.m - 1]}: ${fmt(job.amount * m.share)} kr.`).join(' · ') || `Ingen beløb i ${year}`}</span>}
                </div>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}