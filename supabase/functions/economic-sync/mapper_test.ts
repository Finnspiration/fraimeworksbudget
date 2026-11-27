import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { mapEconomicEntries, isCopenhagenTwoAM } from './mapper.ts';

Deno.test('maps entry fields, types, VAT and pairs 2-line voucher modkonto', () => {
  const rows = mapEconomicEntries([
    {
      entryNumber: 101,
      date: '2026-03-15',
      entryType: 'customerInvoice',
      voucherNumber: 42,
      invoiceNumber: 1007,
      text: 'Konsulentydelse',
      amountInBaseCurrency: -12500,
      account: { accountNumber: 1010 },
      vatAccount: { vatCode: 'U25' },
    },
    {
      entryNumber: 102,
      date: '2026-03-15',
      entryType: 'customerInvoice',
      voucherNumber: 42,
      invoiceNumber: 1007,
      text: 'Konsulentydelse',
      amountInBaseCurrency: 12500,
      account: { accountNumber: 5600 },
    },
  ]);

  assertEquals(rows.length, 2);
  assertEquals(rows[0], {
    entry_id: 101,
    dato: '2026-03-15',
    type: 'Kundefaktura',
    bilag: '42',
    tekst: 'Konsulentydelse',
    belob: -12500,
    konto: 1010,
    moms: 'U25',
    modkonto: 5600,
    faktura: '1007',
  });
  assertEquals(rows[1].modkonto, 1010);
});

Deno.test('leaves modkonto null for multi-line vouchers (>2 lines)', () => {
  const rows = mapEconomicEntries([
    { entryNumber: 1, date: '2026-04-01', voucherNumber: 7, amountInBaseCurrency: 100, account: { accountNumber: 3600 } },
    { entryNumber: 2, date: '2026-04-01', voucherNumber: 7, amountInBaseCurrency: 25, account: { accountNumber: 6917 } },
    { entryNumber: 3, date: '2026-04-01', voucherNumber: 7, amountInBaseCurrency: -125, account: { accountNumber: 5820 } },
  ]);
  assertEquals(rows.map(r => r.modkonto), [null, null, null]);
});

Deno.test('maps supplierInvoiceNumber and keeps unknown entryType', () => {
  const rows = mapEconomicEntries([
    {
      entryNumber: 55,
      date: '2026-05-02',
      entryType: 'supplierInvoice',
      supplierInvoiceNumber: 'INV-99',
      amountInBaseCurrency: 450.5,
      account: { accountNumber: 3604 },
      vatAccount: { vatCode: 'I25' },
    },
    {
      entryNumber: 56,
      date: '2026-05-02',
      entryType: 'manualEntry',
      amountInBaseCurrency: 10,
      account: { accountNumber: 3600 },
    },
  ]);
  assertEquals(rows[0].type, 'Leverandørfaktura');
  assertEquals(rows[0].faktura, 'INV-99');
  assertEquals(rows[0].moms, 'I25');
  assertEquals(rows[1].type, 'manualEntry');
});

Deno.test('isCopenhagenTwoAM respects winter (CET) and summer (CEST)', () => {
  // Winter: 01:30 UTC = 02:30 CET
  assertEquals(isCopenhagenTwoAM(new Date('2026-01-15T01:30:00Z')), true);
  assertEquals(isCopenhagenTwoAM(new Date('2026-01-15T00:30:00Z')), false);
  // Summer: 00:30 UTC = 02:30 CEST
  assertEquals(isCopenhagenTwoAM(new Date('2026-07-15T00:30:00Z')), true);
  assertEquals(isCopenhagenTwoAM(new Date('2026-07-15T01:30:00Z')), false);
});