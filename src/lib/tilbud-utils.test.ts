import { describe, expect, it } from 'vitest';
import { computeOfferSchedule, offerToKnownJob, suggestOfferForPipeline, type TilbudOffer } from './tilbud-utils';
import { computeRevenuePlan, DEFAULT_BUDGET_SETTINGS, type KnownJob } from './budget-guide';

const offer = (changes: Partial<TilbudOffer> = {}): TilbudOffer => ({
  id: 'offer-1', title: 'Program', status: 'sendt', updated_at: '2026-11-27', customer_name: 'Example A/S',
  latest_version: { version_no: 1, scope: 'program', months: 4, start_date: '2027-11-01', total_dkk: 40000 },
  invoices_planned: [], ...changes,
});
const revenue = (jobs: KnownJob[], scenario: 'forsigtig' | 'forventet' | 'ambitiøs' = 'forventet') =>
  computeRevenuePlan({ drivers: [], knownJobs: jobs, settings: DEFAULT_BUDGET_SETTINGS, scenario }).knownJobsTotal;

describe('offer budget allocation', () => {
  it('uses only un-invoiced planned amounts due in the budget year', () => {
    const schedule = computeOfferSchedule(offer({ invoices_planned: [
      { amount_dkk: 15000, due_date: '2027-02-01', invoiced: false },
      { amount_dkk: 10000, due_date: '2027-05-01', invoiced: false },
      { amount_dkk: 5000, due_date: '2027-06-01', invoiced: true },
      { amount_dkk: 10000, due_date: '2028-01-01', invoiced: false },
    ] }), 2027);
    expect(schedule.totalInYear).toBe(25000);
    expect(schedule.monthlyAmounts[1]).toBe(15000);
    expect(schedule.monthlyAmounts[4]).toBe(10000);
    expect(schedule.monthlyAmounts[5]).toBe(0);
    expect(schedule.method).toBe('fakturaer');
  });
  it('spreads total evenly across years without pulling later months into this year', () => {
    const current = computeOfferSchedule(offer(), 2027);
    const next = computeOfferSchedule(offer(), 2028);
    expect(current.totalInYear).toBe(20000);
    expect(next.totalInYear).toBe(20000);
    expect(current.monthlyAmounts.slice(10)).toEqual([10000, 10000]);
    expect(next.monthlyAmounts.slice(0, 2)).toEqual([10000, 10000]);
  });
  it('does not count an undated offer until the user picks a month', () => {
    const undated = offer({ latest_version: { version_no: 1, scope: 'indgang', total_dkk: 20000, months: null, start_date: null } });
    const job = offerToKnownJob(undated, 2027);
    expect(job.needs_month).toBe(true);
    expect(revenue([job])).toBe(0);
    const selected = offerToKnownJob(undated, 2027, { ...job, months: [{ m: 3, share: 1 }], needs_month: false });
    expect(selected.needs_month).toBe(false);
    expect(revenue([selected])).toBe(10000);
  });
  it.each([['forsigtig', 6000], ['forventet', 10000], ['ambitiøs', 14000]] as const)(
    'uses the %s scenario probability for sent offers with no override', (scenario, amount) => {
      expect(revenue([offerToKnownJob(offer(), 2027)], scenario)).toBe(amount);
    });
  it('accepted offers count 100% regardless of scenario or previous override', () => {
    const accepted = offerToKnownJob(offer({ status: 'accepteret' }), 2027);
    expect(revenue([{ ...accepted, probability: 20 }], 'forsigtig')).toBe(20000);
  });
  it('an explicit sent-offer override, including 0%, replaces the scenario probability', () => {
    const job = offerToKnownJob(offer(), 2027);
    expect(revenue([{ ...job, probability: 80 }], 'forsigtig')).toBe(16000);
    expect(revenue([{ ...job, probability: 0 }], 'ambitiøs')).toBe(0);
  });
  it('linked pipeline jobs do not double count an offer', () => {
    const job = offerToKnownJob(offer(), 2027);
    const pipeline: KnownJob = { year: 2027, source: 'pipeline', source_id: 'pipe-1', title: 'Same job',
      amount: 20000, probability: 100, months: [{ m: 11, share: 1 }], included: true, konto: 1010, linked_offer_id: job.source_id };
    expect(revenue([job, pipeline])).toBe(10000);
    expect(revenue([job, { ...pipeline, linked_offer_id: null }])).toBe(30000);
  });
  it('disappeared offers stop counting but retain saved selections', () => {
    const job = offerToKnownJob(offer(), 2027);
    expect(revenue([{ ...job, missing_from_feed: true }])).toBe(0);
  });
  it('an offer the user deselects contributes exactly 0 to the budget', () => {
    const job = offerToKnownJob(offer(), 2027);
    expect(revenue([{ ...job, included: false }])).toBe(0);
  });
  it('suggests a pipeline link only when customer names match', () => {
    expect(suggestOfferForPipeline('  EXAMPLE A/S ', [offer()])?.id).toBe('offer-1');
    expect(suggestOfferForPipeline('Different customer', [offer()])).toBeNull();
    expect(suggestOfferForPipeline('', [offer()])).toBeNull();
  });
});