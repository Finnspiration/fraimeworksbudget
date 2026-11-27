export interface EconomicEntry {
  entryNumber: number;
  date: string;
  entryType?: string;
  voucherNumber?: number;
  invoiceNumber?: number;
  supplierInvoiceNumber?: string;
  text?: string;
  amountInBaseCurrency?: number;
  amount?: number;
  account?: { accountNumber: number };
  vatAccount?: { vatCode?: string };
}

export interface EconomicJournalEntry {
  journalEntryNumber?: number;
  entryNumber?: number;
  date?: string;
  entryType?: string;
  voucherNumber?: number;
  invoiceNumber?: number;
  supplierInvoiceNumber?: string;
  text?: string;
  amountDefaultCurrency?: number;
  amountInBaseCurrency?: number;
  amount?: number;
  account?: { accountNumber?: number };
  contraAccount?: { accountNumber?: number };
  vatAccount?: { vatCode?: string };
}

export interface MappedRow {
  entry_id: number;
  dato: string;
  type: string;
  bilag: string | null;
  tekst: string | null;
  belob: number;
  konto: number;
  moms: string | null;
  modkonto: number | null;
  faktura: string | null;
}

const TYPE_MAP: Record<string, string> = {
  financeVoucher: 'Finansbilag',
  customerPayment: 'Kundeindbetaling',
  customerInvoice: 'Kundefaktura',
  supplierInvoice: 'Leverandørfaktura',
  supplierPayment: 'Leverandørbetaling',
};

export function mapEconomicEntries(entries: EconomicEntry[]): MappedRow[] {
  // Pair 2-line vouchers so modkonto is populated when unambiguous
  const byVoucher = new Map<string, EconomicEntry[]>();
  for (const e of entries) {
    if (e.voucherNumber != null && e.date) {
      const k = `${e.date.slice(0, 4)}:${e.voucherNumber}`;
      const list = byVoucher.get(k);
      if (list) list.push(e);
      else byVoucher.set(k, [e]);
    }
  }

  const out: MappedRow[] = [];
  for (const e of entries) {
    const konto = e.account?.accountNumber;
    if (konto == null || !e.date || e.entryNumber == null) continue;
    const raw = Number(e.amountInBaseCurrency ?? e.amount ?? 0);
    // Keep e-conomic's exact debit(+) / credit(-) sign — same as our Excel kassekladde
    const belob = Math.round(raw * 100) / 100;
    const type = e.entryType ? (TYPE_MAP[e.entryType] ?? e.entryType) : '';
    const bilag = e.voucherNumber != null ? String(e.voucherNumber) : null;
    const faktura = e.invoiceNumber != null
      ? String(e.invoiceNumber)
      : (e.supplierInvoiceNumber ? String(e.supplierInvoiceNumber) : null);

    let modkonto: number | null = null;
    if (e.voucherNumber != null) {
      const siblings = byVoucher.get(`${e.date.slice(0, 4)}:${e.voucherNumber}`);
      if (siblings && siblings.length === 2) {
        const other = siblings.find(s => s.entryNumber !== e.entryNumber);
        if (other?.account?.accountNumber != null) modkonto = other.account.accountNumber;
      }
    }

    out.push({
      entry_id: e.entryNumber,
      dato: e.date.slice(0, 10),
      type,
      bilag,
      tekst: e.text ?? null,
      belob,
      konto,
      moms: e.vatAccount?.vatCode?.trim() || null,
      modkonto,
      faktura,
    });
  }
  return out;
}

/**
 * Map unbooked e-conomic kassekladde (journal) lines into the same shape as booked entries:
 * - Account side: net amount (if I25/U25, divided by 1.25; otherwise full amount)
 * - VAT side (when vatCode is I25 -> 6903 or U25 -> 6902): 25% VAT amount
 * - Contra account side (if contraAccount is present): negated gross amount (e.g. bank 5820)
 * Uses deterministic negative entry_id keys so drafts never collide with booked entryNumbers.
 */
export function mapEconomicJournalEntries(
  journalNumber: number,
  entries: EconomicJournalEntry[],
): MappedRow[] {
  const out: MappedRow[] = [];
  entries.forEach((e, idx) => {
    const konto = e.account?.accountNumber;
    if (konto == null || !e.date) return;
    const raw = Number(e.amountDefaultCurrency ?? e.amountInBaseCurrency ?? e.amount ?? 0);
    const gross = Math.round(raw * 100) / 100;
    const baseType = e.entryType ? (TYPE_MAP[e.entryType] ?? e.entryType) : '';
    const type = baseType ? `Ikke bogført · ${baseType}` : 'Ikke bogført';
    const bilag = e.voucherNumber != null ? String(e.voucherNumber) : null;
    const faktura = e.invoiceNumber != null
      ? String(e.invoiceNumber)
      : (e.supplierInvoiceNumber ? String(e.supplierInvoiceNumber) : null);
    const dato = e.date.slice(0, 10);
    const tekst = e.text ?? null;
    const vatCode = e.vatAccount?.vatCode?.trim() || null;
    const contra = e.contraAccount?.accountNumber ?? null;

    const entryKey = e.journalEntryNumber ?? e.entryNumber ?? (idx + 1);
    const makeId = (side: 1 | 2 | 3) => -((journalNumber * 1_000_000_000) + (entryKey * 10) + side);

    if (vatCode === 'I25' || vatCode === 'U25') {
      const net = Math.round((gross / 1.25) * 100) / 100;
      const vat = Math.round((gross - net) * 100) / 100;
      const vatKonto = vatCode === 'I25' ? 6903 : 6902;

      out.push({
        entry_id: makeId(1),
        dato,
        type,
        bilag,
        tekst,
        belob: net,
        konto,
        moms: vatCode,
        modkonto: contra,
        faktura,
      });
      out.push({
        entry_id: makeId(2),
        dato,
        type,
        bilag,
        tekst,
        belob: vat,
        konto: vatKonto,
        moms: null,
        modkonto: null,
        faktura,
      });
    } else {
      out.push({
        entry_id: makeId(1),
        dato,
        type,
        bilag,
        tekst,
        belob: gross,
        konto,
        moms: vatCode,
        modkonto: contra,
        faktura,
      });
    }

    if (contra != null) {
      out.push({
        entry_id: makeId(3),
        dato,
        type,
        bilag,
        tekst,
        belob: Math.round(-gross * 100) / 100,
        konto: contra,
        moms: null,
        modkonto: konto,
        faktura,
      });
    }
  });
  return out;
}

export function isCopenhagenTwoAM(now: Date): boolean {
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Copenhagen',
    hour: '2-digit',
    hour12: false,
  }).format(now);
  return hour === '02';
}