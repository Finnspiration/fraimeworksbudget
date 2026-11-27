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

export function isCopenhagenTwoAM(now: Date): boolean {
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Copenhagen',
    hour: '2-digit',
    hour12: false,
  }).format(now);
  return hour === '02';
}