import { describe, expect, it } from 'vitest';
import { previousYearVatPaymentMonths, vatQuarters } from './vat-schedule';

describe('VAT settlement dates', () => {
  it('uses the confirmed 2027 deadlines, including Q4 in March 2028', () => {
    expect(vatQuarters(2027).map(q => [q.label, q.forfald, q.paymentYear, q.paymentMonth])).toEqual([
      ['Q1 Jan-Mar', '01-06-2027', 2027, 5],
      ['Q2 Apr-Jun', '01-09-2027', 2027, 8],
      ['Q3 Jul-Sep', '01-12-2027', 2027, 11],
      ['Q4 Okt-Dec', '01-03-2028', 2028, 2],
    ]);
  });

  it('keeps the original 2026 reporting schedule unchanged', () => {
    expect(vatQuarters(2026).map(q => q.forfald)).toEqual(['01-07-2026', '01-10-2026', '01-01-2027', '01-04-2027']);
  });

  it('replaces only prior-year VAT carried into the repayment year', () => {
    expect(previousYearVatPaymentMonths(2027)).toEqual([0, 3]);
    expect(previousYearVatPaymentMonths(2028)).toEqual([2]);
  });
});
