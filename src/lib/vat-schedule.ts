export interface VatQuarter {
  id: number;
  label: string;
  months: number[];
  forfald: string;
  paymentMonth: number;
  paymentYear: number;
}

const quarterLabels = ['Q1 Jan-Mar', 'Q2 Apr-Jun', 'Q3 Jul-Sep', 'Q4 Okt-Dec'];
const pad = (value: number) => String(value).padStart(2, '0');

/** Quarterly VAT deadlines. The 2026 reporting path keeps its original schedule. */
export function vatQuarters(year: number): VatQuarter[] {
  const deadlines = year > 2026
    ? [[6, year], [9, year], [12, year], [3, year + 1]]
    : [[7, year], [10, year], [1, year + 1], [4, year + 1]];
  return deadlines.map(([month, paymentYear], index) => ({
    id: index + 1,
    label: quarterLabels[index],
    months: [index * 3, index * 3 + 1, index * 3 + 2],
    forfald: `01-${pad(month)}-${paymentYear}`,
    paymentMonth: month - 1,
    paymentYear,
  }));
}

/** Automatic prior-year VAT payments replaced by an active repayment plan. */
export function previousYearVatPaymentMonths(year: number): number[] {
  return vatQuarters(year - 1)
    .filter(q => q.id >= 3 && q.paymentYear === year)
    .map(q => q.paymentMonth);
}
