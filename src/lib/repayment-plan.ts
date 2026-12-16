import { previousYearVatPaymentMonths } from './vat-schedule';

export interface RepaymentPlan {
  year: number;
  sourceYear: number;
  enabled: boolean;
  bskatArrears: number;
  bskatQ4: number | null;
  vatQ3: number;
  vatQ4: number;
  expectedBskatPaymentBeforeYear: number;
  bskatMonths: number[];
  vatMonths: number[];
  /** Debt handed over to Gældsstyrelsen; optional so plans frozen before the field existed stay valid. */
  gaeld?: number;
  gaeldMonths?: number[];
}

const zeros = () => Array<number>(12).fill(0);
const amount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
export const repaymentKey = (year: number) => `repayment_plan_${year}`;

export const gaeldMonthsOf = (plan: RepaymentPlan) => plan.gaeldMonths ?? zeros();

export function defaultRepaymentPlan(year: number, fallbackGaeld = 0): RepaymentPlan {
  return { year, sourceYear: year - 1, enabled: false,
    bskatArrears: year === 2027 ? 65000 : 0, bskatQ4: year === 2027 ? 65000 : null,
    vatQ3: year === 2027 ? 20000 : 0, vatQ4: year === 2027 ? 32000 : 0,
    expectedBskatPaymentBeforeYear: year === 2027 ? 20000 : 0,
    bskatMonths: zeros(), vatMonths: zeros(), gaeld: amount(fallbackGaeld), gaeldMonths: zeros() };
}

/** fallbackGaeld is the year's former "Anden gæld" amount, used until the plan stores its own. */
export function readRepaymentPlan(value: unknown, year: number, fallbackGaeld = 0): RepaymentPlan {
  if (!value || typeof value !== 'object') return defaultRepaymentPlan(year, fallbackGaeld);
  const v = value as Partial<RepaymentPlan>;
  const series = (values: unknown) => Array.from({length: 12}, (_, m) => amount(Array.isArray(values) ? values[m] : 0));
  return { year, sourceYear: year - 1, enabled: v.enabled === true,
    bskatArrears: amount(v.bskatArrears), bskatQ4: v.bskatQ4 == null ? null : amount(v.bskatQ4),
    vatQ3: amount(v.vatQ3), vatQ4: amount(v.vatQ4),
    expectedBskatPaymentBeforeYear: amount(v.expectedBskatPaymentBeforeYear),
    bskatMonths: series(v.bskatMonths), vatMonths: series(v.vatMonths),
    gaeld: v.gaeld == null ? amount(fallbackGaeld) : amount(v.gaeld), gaeldMonths: series(v.gaeldMonths) };
}

export function repaymentTotals(plan: RepaymentPlan) {
  const money = (v: number) => Math.round(v * 100) / 100;
  const bskat = money(Math.max(0, plan.bskatArrears + (plan.bskatQ4 ?? 0) - plan.expectedBskatPaymentBeforeYear));
  const vat = money(plan.vatQ3 + plan.vatQ4);
  const gaeld = money(plan.gaeld ?? 0);
  const sum = (values: number[]) => values.reduce((s, v) => s + Math.round(v * 100), 0) / 100;
  const scheduledBskat = sum(plan.bskatMonths), scheduledVat = sum(plan.vatMonths), scheduledGaeld = sum(gaeldMonthsOf(plan));
  return { bskat, vat, gaeld, total: money(bskat + vat + gaeld), scheduledBskat, scheduledVat, scheduledGaeld,
    scheduled: money(scheduledBskat + scheduledVat + scheduledGaeld), remaining: money(bskat + vat + gaeld - scheduledBskat - scheduledVat - scheduledGaeld) };
}

export function repaymentError(plan: RepaymentPlan): string | null {
  const values = [plan.bskatArrears, plan.bskatQ4 ?? 0, plan.vatQ3, plan.vatQ4, plan.expectedBskatPaymentBeforeYear, plan.gaeld ?? 0, ...plan.bskatMonths, ...plan.vatMonths, ...gaeldMonthsOf(plan)];
  if (plan.bskatMonths.length !== 12 || plan.vatMonths.length !== 12 || gaeldMonthsOf(plan).length !== 12 || values.some(v=>!Number.isFinite(v) || v<0)) return 'Beløb skal være positive tal eller 0 kr. med én værdi pr. måned.';
  if (plan.enabled && plan.bskatQ4 == null) return 'Angiv B-skat for Q4, også hvis beløbet er 0 kr.';
  if (plan.expectedBskatPaymentBeforeYear > plan.bskatArrears + (plan.bskatQ4 ?? 0)) return 'Betalingen før årsskiftet overstiger B-skatgælden.';
  const totals = repaymentTotals(plan);
  if (totals.scheduledBskat > totals.bskat + 0.005) return 'B-skatafdragene overstiger B-skatgælden.';
  if (totals.scheduledVat > totals.vat + 0.005) return 'Momsafdragene overstiger momsgælden.';
  if (totals.scheduledGaeld > totals.gaeld + 0.005) return 'Afdragene til Gældsstyrelsen overstiger gælden hos Gældsstyrelsen.';
  return null;
}

export function activeRepaymentPlan(plan: RepaymentPlan | undefined, year: number) {
  return year > 2026 && plan?.enabled && plan.year === year && !repaymentError(plan) ? plan : undefined;
}

/** Only replace prior-year Q3/Q4 carry-over VAT; the current year's own VAT remains unchanged. */
export function repaymentVatPayments(payments: number[], plan: RepaymentPlan | undefined, year: number) {
  if (!activeRepaymentPlan(plan, year)) return payments;
  const replaced = new Set(previousYearVatPaymentMonths(year));
  return payments.map((v, m) => replaced.has(m) ? 0 : v);
}

export function spreadRepayment(total: number, firstMonth: number, lastMonth: number): number[] {
  const result = zeros();
  if (firstMonth < 0 || lastMonth > 11 || firstMonth > lastMonth) return result;
  const cents = Math.round(amount(total) * 100), count = lastMonth - firstMonth + 1;
  const part = Math.floor(cents / count);
  for (let m = firstMonth; m <= lastMonth; m++) result[m] = (part + (m === lastMonth ? cents - part * count : 0)) / 100;
  return result;
}