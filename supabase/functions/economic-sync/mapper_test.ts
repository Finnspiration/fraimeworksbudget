import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { mapEconomicEntries, mapEconomicJournalEntries, isCopenhagenTwoAM } from './mapper.ts';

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

Deno.test('mapEconomicJournalEntries splits I25 expense into net, 6903 VAT, and negative bank side', () => {
  const rows = mapEconomicJournalEntries(1, [
    {
      journalEntryNumber: 42,
      date: '2026-10-15',
      entryType: 'financeVoucher',
      voucherNumber: 301,
      text: 'Kontorartikler',
      amount: 1250,
      account: { accountNumber: 3600 },
      contraAccount: { accountNumber: 5820 },
      vatAccount: { vatCode: 'I25' },
    },
  ]);

  assertEquals(rows.length, 3);
  assertEquals(rows[0], {
    entry_id: -1000000421,
    dato: '2026-10-15',
    type: 'Ikke bogført · Finansbilag',
    bilag: '301',
    tekst: 'Kontorartikler',
    belob: 1000,
    konto: 3600,
    moms: 'I25',
    modkonto: 5820,
    faktura: null,
  });
  assertEquals(rows[1].konto, 6903);
  assertEquals(rows[1].belob, 250);
  assertEquals(rows[1].moms, null);
  assertEquals(rows[2].konto, 5820);
  assertEquals(rows[2].belob, -1250);
  assertEquals(rows[2].modkonto, 3600);
});

Deno.test('mapEconomicJournalEntries splits U25 revenue into net, 6902 VAT, and positive bank side', () => {
  const rows = mapEconomicJournalEntries(2, [
    {
      journalEntryNumber: 7,
      date: '2026-10-18',
      entryType: 'customerPayment',
      voucherNumber: 302,
      text: 'Faktura betaling',
      amountDefaultCurrency: -12500,
      account: { accountNumber: 1010 },
      contraAccount: { accountNumber: 5820 },
      vatAccount: { vatCode: 'U25' },
    },
  ]);

  assertEquals(rows.length, 3);
  assertEquals(rows[0].konto, 1010);
  assertEquals(rows[0].belob, -10000);
  assertEquals(rows[0].moms, 'U25');
  assertEquals(rows[1].konto, 6902);
  assertEquals(rows[1].belob, -2500);
  assertEquals(rows[2].konto, 5820);
  assertEquals(rows[2].belob, 12500);
});

Deno.test('mapEconomicJournalEntries maps line without moms to account and contra account only', () => {
  const rows = mapEconomicJournalEntries(1, [
    {
      journalEntryNumber: 9,
      date: '2026-10-20',
      entryType: 'financeVoucher',
      text: 'Bankgebyr',
      amount: 50,
      account: { accountNumber: 4410 },
      contraAccount: { accountNumber: 5820 },
    },
  ]);

  assertEquals(rows.length, 2);
  assertEquals(rows[0].konto, 4410);
  assertEquals(rows[0].belob, 50);
  assertEquals(rows[0].moms, null);
  assertEquals(rows[1].konto, 5820);
  assertEquals(rows[1].belob, -50);
});