import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import BudgetGuideOffersSection from '@/components/budget/BudgetGuideOffersSection';
import { suggestOfferForPipeline, type TilbudOffer } from '@/lib/tilbud-utils';
import { MONTHS } from '@/data/budget-constants';
import { fmt } from '@/lib/budget-utils';
import type { KnownJob, BudgetGuideSettings } from '@/lib/budget-guide';

interface Props {
  year: number;
  knownJobs: KnownJob[];
  onUpdate: (job: KnownJob) => void;
  offers: TilbudOffer[];
  settings: BudgetGuideSettings;
  fetching: boolean;
  error: Error | null;
  lastFetchedAt: Date | null;
  onRefresh: () => void;
}

export default function BudgetGuideKnownJobsStep({ year, knownJobs, onUpdate, offers, settings, fetching, error, lastFetchedAt, onRefresh }: Props) {
  const pipelineJobs = knownJobs.filter(j => j.source === 'pipeline');
  const updateShare = (job: KnownJob, month: number, pct: number) => {
    const byMonth = new Map(job.months.map(m => [m.m, m.share]));
    byMonth.set(month, Math.max(0, pct) / 100);
    onUpdate({
      ...job,
      months: Array.from({ length: 12 }, (_, i) => ({ m: i + 1, share: byMonth.get(i + 1) || 0 })),
    });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">2. Kendte opgaver ({year})</CardTitle>
          <p className="text-xs text-muted-foreground">
            Opgaverne hentes fra Pipeline. Sandsynlighed, fordeling og fravalg gælder kun for budgettet og ændrer ikke Pipeline.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {pipelineJobs.length === 0 && (
            <div className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              Der er ingen pipelineopgaver med forventet betaling i {year}.
            </div>
          )}
          {pipelineJobs.map(job => {
            const shareTotal = job.months.reduce((sum, m) => sum + Math.max(0, Number(m.share) || 0), 0);
            const expected = job.amount * (job.probability || 0) / 100;
            const suggestion = suggestOfferForPipeline(job.customer_name, offers);
            const shareByMonth = new Map(job.months.map(m => [m.m, m.share]));
            return (
              <div key={job.id || `${job.source}-${job.source_id}`} className={`rounded-lg border p-3 space-y-3 ${!job.included ? 'opacity-60' : ''}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Checkbox
                      id={`job-${job.source}-${job.source_id}`}
                      checked={job.included}
                      onCheckedChange={checked => onUpdate({ ...job, included: checked === true })}
                      className="mt-0.5"
                    />
                    <div>
                      <label htmlFor={`job-${job.source}-${job.source_id}`} className="text-sm font-medium cursor-pointer">
                        {job.title}
                      </label>
                      <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-muted-foreground">
                        <Badge variant="outline" className="text-[10px]">Pipeline</Badge>
                        <span>Konto {job.konto}</span>
                        <span>Netto {fmt(job.amount)} kr.</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-muted-foreground" htmlFor={`prob-${job.source_id}`}>Sandsynlighed %</label>
                    <Input
                      id={`prob-${job.source_id}`}
                      type="number"
                      min="0"
                      max="100"
                      className="h-8 w-20 text-right text-xs"
                      value={job.probability}
                      onChange={e => onUpdate({ ...job, probability: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
                    />
                    <div className="text-right min-w-24">
                      <div className="text-[10px] text-muted-foreground">Forventet værdi</div>
                      <div className="text-xs font-semibold tabular-nums">{fmt(job.included && !job.linked_offer_id ? expected : 0)} kr.</div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-muted-foreground">Samme opgave som tilbud</span>
                  <Select value={job.linked_offer_id || 'none'} onValueChange={v => onUpdate({ ...job, linked_offer_id: v === 'none' ? null : v })}>
                    <SelectTrigger className="h-8 w-full sm:w-72 text-xs" aria-label={`${job.title} link til tilbud`}><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="none">Ikke knyttet til et tilbud</SelectItem>
                      {offers.map(o => <SelectItem key={o.id} value={o.id}>{o.customer_name}: {o.title}</SelectItem>)}
                      {job.linked_offer_id && !offers.some(o => o.id === job.linked_offer_id) && <SelectItem value={job.linked_offer_id}>Ikke længere i tilbuds-appen</SelectItem>}
                    </SelectContent>
                  </Select>
                  {job.linked_offer_id && <Badge variant="secondary">Tælles kun via tilbuddet</Badge>}
                  {!job.linked_offer_id && suggestion && <Button size="sm" variant="outline" onClick={() => onUpdate({ ...job, linked_offer_id: suggestion.id })}>Forslag: {suggestion.title}</Button>}
                </div>

                <div className="rounded-md bg-muted/30 p-2.5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-medium">Fordeling pr. måned (% af opgavens forventede værdi)</span>
                    <span className={`text-[11px] tabular-nums ${Math.abs(shareTotal - 1) > 0.001 ? 'text-destructive' : 'text-muted-foreground'}`}>
                      I alt {Math.round(shareTotal * 1000) / 10} %
                    </span>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-1.5">
                    {MONTHS.map((label, i) => (
                      <label key={label} className="text-center text-[10px] text-muted-foreground">
                        {label}
                        <Input
                          type="number"
                          min="0"
                          step="5"
                          aria-label={`${job.title}: ${label} andel i procent`}
                          className="h-7 mt-1 px-1 text-center text-[11px] tabular-nums"
                          value={Math.round((shareByMonth.get(i + 1) || 0) * 1000) / 10}
                          onChange={e => updateShare(job, i + 1, Number(e.target.value) || 0)}
                        />
                      </label>
                    ))}
                  </div>
                  {Math.abs(shareTotal - 1) > 0.001 && (
                    <p className="text-[11px] text-destructive mt-2">Fordelingen bør være 100 %, hvis hele opgaven skal med.</p>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <BudgetGuideOffersSection year={year} jobs={knownJobs.filter(j => j.source === 'tilbud')} offers={offers}
        settings={settings} fetching={fetching} error={error} lastFetchedAt={lastFetchedAt} onRefresh={onRefresh} onUpdate={onUpdate} />
    </div>
  );
}
