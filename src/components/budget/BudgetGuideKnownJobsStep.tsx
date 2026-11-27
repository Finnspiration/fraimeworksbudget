import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { BriefcaseBusiness } from 'lucide-react';
import { MONTHS } from '@/data/budget-constants';
import { fmt } from '@/lib/budget-utils';
import type { KnownJob } from '@/lib/budget-guide';

interface Props {
  year: number;
  knownJobs: KnownJob[];
  onUpdate: (job: KnownJob) => void;
}

export default function BudgetGuideKnownJobsStep({ year, knownJobs, onUpdate }: Props) {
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
          {knownJobs.length === 0 && (
            <div className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              Der er ingen pipelineopgaver med forventet betaling i {year}.
            </div>
          )}
          {knownJobs.map(job => {
            const shareTotal = job.months.reduce((sum, m) => sum + Math.max(0, Number(m.share) || 0), 0);
            const expected = job.amount * job.probability / 100;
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
                      <div className="text-xs font-semibold tabular-nums">{fmt(job.included ? expected : 0)} kr.</div>
                    </div>
                  </div>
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

      <Card className="border-dashed bg-muted/20">
        <CardContent className="py-5 flex items-center gap-3">
          <BriefcaseBusiness className="h-5 w-5 text-muted-foreground" />
          <div>
            <p className="text-sm font-medium">Tilbud fra Fraimeworkstilbud</p>
            <p className="text-xs text-muted-foreground">Kommer i næste fase. Accepterede og afsendte tilbud kobles på her.</p>
          </div>
          <Badge variant="secondary" className="ml-auto">Næste fase</Badge>
        </CardContent>
      </Card>
    </div>
  );
}
