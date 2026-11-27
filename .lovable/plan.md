# e-conomic sync for transactions (2026 onwards)

## Goal
e-conomic becomes the only source of 2026+ bookkeeping data. It syncs every night and when you press "Hent fra e-conomic nu" in the Import tab. The 471 rows from the Excel imports are replaced only after you approve a dry-run comparison, and a backup is kept.

## Steps

1. **Secrets**: ask you, through the secure form, for `ECONOMIC_APP_SECRET_TOKEN` and `ECONOMIC_AGREEMENT_GRANT_TOKEN`. Only the backend function reads them.
2. **Database changes** (additive only):
   - `transactions`: new nullable columns `source` ('excel' | 'economic', with existing rows set to 'excel'), `economic_entry_id` (unique when set), `economic_voucher` and `synced_at`.
   - `transactions_backup_excel`: a full copy of the current 471 rows, including id, customer_id and the future_expenses links, plus `backed_up_at`.
   - `economic_sync_runs`: started/finished, mode (dry_run/apply/nightly), counts for added/updated/unchanged/deleted, error, and a jsonb comparison summary.
   - Grants and RLS for approved users only, matching the existing tables.
3. **Backend function `economic-sync`** (modes: `dry_run`, `apply`, `sync`):
   - Fetches `/accounting-years/2026/entries` (with `2027`, etc. once those years exist) and `/accounts`, plus `/vat-accounts` for VAT codes.
   - Pagination: `pagesize=1000` and follow `pagination.nextPage`. Rate limits: sequential requests, retry on 429/5xx with exponential backoff honoring `Retry-After` (max 5 tries).
   - Checks the caller's sign-in and approval for button calls. The nightly run authenticates with the scheduler's shared secret.
   - Maps the entries (see the mapping section) and upserts on `economic_entry_id`. It updates a row only when tekst/moms/belob/dato/konto changed. Rows with a `economic_entry_id` that no longer comes back from the API for a synced year are deleted, and the count is reported.
4. **Dry run and approval** (Import tab, new "e-conomic" card):
   - "Kør prøvekørsel" fetches and maps 2026 without writing anything to `transactions`, then shows a table per konto per month: Excel sum, API sum, difference, Excel rows, API rows. Differences are highlighted and there is a filter for "only differences".
   - It also shows the link-transfer report (see the links section).
   - "Godkend og erstat" makes one call that: backs up → inserts the API rows → transfers customer_id and future_expenses matches → deletes the `source='excel'` rows dated 2026+. If any step fails, the whole thing is undone.
   - "Fortryd" restores the backup and deletes the economic rows (available until you remove the backup).
5. **Ongoing sync**: the "Hent fra e-conomic nu" button and the status line "Sidst synkroniseret: <time> · X nye, Y opdateret". Both read the latest `economic_sync_runs` row. The nightly job runs at 02:30 Danish time: two UTC schedules (00:30 and 01:30), and the function skips the run if it is not 02:xx in Europe/Copenhagen. Costs: 2 runs per day.
6. **Manual Excel import stays**: rows are tagged `source='excel'`. You get a warning if an imported row overlaps a month that has e-conomic data, to avoid double counting.
7. **Chart of accounts**: a read-only "Sammenlign kontoplan med e-conomic" view that shows missing or renamed accounts and VAT codes. The kontoplan is not changed without your explicit OK (a separate button, to be decided later).
8. **Tests**: mapping function (U/I VAT, sign, modkonto collapse, type), idempotency (same input twice = 0 changes), and the link-matching rules.

## Mapping

e-conomic gives one entry per account side. Our rows are journal lines with konto + modkonto. The plan is to **store one row per P&L/balance side as a single-sided row** (`modkonto` = the counter account when the voucher has exactly 2 lines, otherwise null). That way every view that sums per konto gets the same totals as a correctly posted journal.

| Our field | e-conomic entry field | Rule |
|---|---|---|
| dato | `date` | as is |
| type | `entryType` | financeVoucher→"Finansbilag", customerPayment→"Kundeindbetaling", customerInvoice→"Kundefaktura", supplierInvoice→"Leverandørfaktura", supplierPayment→"Leverandørbetaling", others→raw value |
| bilag | `voucherNumber` | string |
| faktura | `invoiceNumber` / `supplierInvoiceNumber` | if present |
| tekst | `text` | as is |
| belob | `amountInBaseCurrency` | sign kept as in e-conomic (credit = negative). Converted to the app's convention: revenue negative in e-conomic → positive in our revenue accounts, the same flip the Excel import does today (checked in the dry run) |
| konto | `account.accountNumber` | as is |
| moms | `vatAccount.vatCode` | e.g. U25/I25. Missing = existing fallback logic |
| modkonto | other line in the same voucher | only for 2-line vouchers |
| economic_entry_id | `entryNumber` | unique key |

**Important: Excel posted each line once with konto+modkonto. If I import both sides, bank/debtor accounts also get rows.** Balance accounts are hidden in the P&L, so the P&L is unaffected. The liquidity section's driftskonto rows sum the configured bank accounts, and the dry run will show whether they match.

### Views that may change meaning
- **Revenue on invoice date instead of payment date**: today revenue (1010…) comes from "Kundeindbetaling" lines on the payment date. With customerInvoice entries, revenue is booked on the invoice date, and the payment then only moves debtor→bank. **P&L, Overblik and moms will show revenue earlier** (accrual basis). This is also how e-conomic's VAT return works, so the moms numbers will match Skat better than today.
- **Supplier invoices**: expenses fall on the invoice date, not the payment date. Same effect.
- If you want to keep the cash basis instead, see open question 1.

## Links (customer_id and future_expenses)
- Match old→new by: `bilag` + `dato` + `konto` + `belob` (±0.01). If there is no hit: `dato` + `konto` + `belob`. If several candidates match, nothing is linked automatically.
- customer_id (11 rows) and future_expenses.matched_txn_id are moved to the new row id.
- For customerInvoice rows, customer_id can also be set automatically from the e-conomic customer number when a customer with the same name exists (only suggested, not written).
- The dry run lists every link that cannot be matched, with the old row's data, so you can link it manually afterwards.

## Open questions
1. Accrual basis (invoice date, the e-conomic default) or cash basis (revenue/expenses only on payment)? Cash basis is possible, but it requires filtering away customer/supplier invoice entries and reconstructing them from the payment entries, which is less precise.
2. Sign: the Excel import had revenue as positive. Should I confirm the direction in the dry run (yes, by default), or do you know your export's convention?
3. Should 2025 entries also be fetched (only for comparison/opening balance), or strictly from 2026-01-01?
4. Should e-conomic's opening balance for the bank account replace the "Driftskonto primo" setting automatically?
5. Is 02:30 Danish time OK for the nightly run?

## Secrets I will ask for
- `ECONOMIC_APP_SECRET_TOKEN` (X-AppSecretToken)
- `ECONOMIC_AGREEMENT_GRANT_TOKEN` (X-AgreementGrantToken)

Both go through the secure form only and are never written in the code. A shared secret for the nightly job is generated automatically.

## Technical details
- Edge function `supabase/functions/economic-sync/index.ts`, Zod-validated body `{mode}`, CORS, JWT + `is_approved` check, or the cron secret header.
- The approve/replace step runs as a SECURITY DEFINER SQL function `economic_apply_replace(run_id)` inside one transaction.
- The client reads `economic_sync_runs` via React Query and invalidates `db_transactions` after a sync.
