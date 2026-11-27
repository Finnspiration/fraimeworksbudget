import type { KnownJob, KnownJobMonth } from '@/lib/budget-guide';

export type OfferStatus = 'sendt' | 'accepteret';
export type OfferScope = 'indgang' | 'intensiv' | 'program';

export interface PlannedInvoice {
  milestone?: string | null;
  amount_dkk: number;
  due_date?: string | null;
  invoiced: boolean;
}

export interface TilbudOffer {
  id: string;
  title: string;
  status: OfferStatus;
  updated_at: string;
  customer_name?: string | null;
  engagement?: { id: string; title: string; current_step?: string | number | null } | null;
  latest_version?: {
    version_no: number;
    scope: OfferScope;
    months?: number | null;
    start_date?: string | null;
    total_dkk: number;
  } | null;
  invoices_planned: PlannedInvoice[];
}

export interface ScopeAverage {
  scope: OfferScope;
  count: number;
  average_total_dkk: number;
}

export interface TilbudFeed {
  currency: string;
  amounts_exclude_vat: true;
  offers: TilbudOffer[];
  scope_averages: ScopeAverage[];
}

export interface OfferSchedule {
  months: KnownJobMonth[];
  monthlyAmounts: number[];
  totalInYear: number;
  baseAmount: number;
  needsMonth: boolean;
  method: 'fakturaer' | 'spredning' | 'mangler';
}

function yearMonth(date?: string | null): { year: number; month: number } | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  if (month < 1 || month > 12) return null;
  return { year, month };
}

function scheduleResult(monthlyAmounts: number[], baseAmount: number, needsMonth: boolean, method: OfferSchedule['method']): OfferSchedule {
  const totalInYear = monthlyAmounts.reduce((sum, value) => sum + value, 0);
  const months = totalInYear > 0
    ? monthlyAmounts.flatMap((amount, index) => amount !== 0 ? [{ m: index + 1, share: amount / totalInYear }] : [])
    : [];
  return { months, monthlyAmounts, totalInYear, baseAmount, needsMonth, method };
}

/** Allocate an offer to the selected budget year using the feed's documented priority. */
export function computeOfferSchedule(offer: TilbudOffer, year: number): OfferSchedule {
  const monthlyAmounts = new Array<number>(12).fill(0);
  const planned = (offer.invoices_planned || []).filter(invoice => {
    const due = yearMonth(invoice.due_date);
    return !invoice.invoiced && due?.year === year;
  });
  const plannedTotal = planned.reduce((sum, invoice) => sum + Math.max(0, Number(invoice.amount_dkk) || 0), 0);
  const fallbackTotal = Math.max(0, Number(offer.latest_version?.total_dkk) || 0)
    || (offer.invoices_planned || []).filter(i => !i.invoiced).reduce((sum, i) => sum + Math.max(0, Number(i.amount_dkk) || 0), 0);

  if (planned.length > 0) {
    for (const invoice of planned) {
      const due = yearMonth(invoice.due_date);
      if (!due) continue;
      monthlyAmounts[due.month - 1] += Math.max(0, Number(invoice.amount_dkk) || 0);
    }
    return scheduleResult(monthlyAmounts, plannedTotal, false, 'fakturaer');
  }

  const version = offer.latest_version;
  const start = yearMonth(version?.start_date);
  const duration = Math.max(0, Math.round(Number(version?.months) || 0));
  if (start && duration > 0 && version) {
    const instalment = Math.max(0, Number(version.total_dkk) || 0) / duration;
    const absoluteStart = start.year * 12 + start.month - 1;
    const budgetStart = year * 12;
    for (let offset = 0; offset < duration; offset++) {
      const absoluteMonth = absoluteStart + offset;
      if (absoluteMonth >= budgetStart && absoluteMonth < budgetStart + 12) {
        monthlyAmounts[absoluteMonth - budgetStart] += instalment;
      }
    }
    return scheduleResult(monthlyAmounts, Math.max(0, Number(version.total_dkk) || 0), false, 'spredning');
  }

  return scheduleResult(monthlyAmounts, fallbackTotal, true, 'mangler');
}

/** Merge live offer values with only the user's stored selections and overrides. */
export function offerToKnownJob(offer: TilbudOffer, year: number, stored?: KnownJob): KnownJob {
  const schedule = computeOfferSchedule(offer, year);
  const useStoredMonth = schedule.needsMonth && !!stored?.months.length;
  return {
    id: stored?.id,
    year,
    budget_id: stored?.budget_id ?? null,
    source: 'tilbud',
    source_id: offer.id,
    title: offer.title,
    amount: schedule.needsMonth ? schedule.baseAmount : schedule.totalInYear,
    probability: stored?.probability ?? null,
    months: useStoredMonth ? (stored?.months || []) : schedule.months,
    included: stored?.included ?? true,
    konto: 1010,
    customer_name: offer.customer_name ?? null,
    linked_offer_id: stored?.linked_offer_id ?? null,
    offer_status: offer.status,
    offer_scope: offer.latest_version?.scope ?? null,
    missing_from_feed: false,
    needs_month: schedule.needsMonth && !useStoredMonth,
  };
}

export function suggestOfferForPipeline(customerName: string | null | undefined, offers: TilbudOffer[]): TilbudOffer | null {
  const normalize = (value?: string | null) => (value || '').trim().toLocaleLowerCase('da-DK').replace(/\s+/g, ' ');
  const customer = normalize(customerName);
  if (!customer) return null;
  return offers.find(offer => normalize(offer.customer_name) === customer) || null;
}
