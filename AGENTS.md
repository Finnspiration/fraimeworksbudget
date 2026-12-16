# Architecture rules

- Offer feed credentials and outbound feed requests stay inside `tilbud-feed`; the browser receives validated offer data only, preventing credential exposure.
- Offer allocation and scenario probabilities are pure functions in the budget calculation modules; persisted known-job rows keep selection/link state so reloading cannot resurrect removed offers.
- Guide mutations share the existing serialized regeneration queue and target draft budgets only, preserving manual overrides and approved historical budgets.- Budget lifecycle transitions, 2026 sandbox creation and approver changes use authenticated, approved-user RPCs; database triggers enforce locks and distinct approvers so browser controls are not the security boundary.
- Draft regeneration atomically replaces non-overridden entries under a per-year lock; immutable version snapshots retain rules and financial context while revisions use budget-scoped copied rules.
- Future-year scenario and follow-up liquidity reuse the shared VAT/cashflow calculation with explicit settlement schedules and prior-year projected opening balances; the 2026 default calculation path remains unchanged.
- Quarterly VAT dates and payment months come from `vat-schedule.ts`; 2027+ pays Q1 in June, Q2 in September, Q3 in December and Q4 next March, while repayment plans suppress only the prior-year carry-over months.
- Resolve e-conomic activation with a dedicated applied/non-undone query, never the limited recent-run history; loading or failed status must not enable initial replacement.
- Salary rows carry a payment type (netto = private draw, brutto = payroll salary, pct_over = subcontractor fee); private-draw accounts come from `ownerDrawKonti` (netto rows, plus `OWNER_DRAW_KONTI` while no row covers it) in comparison and SkatTab and from the same rule in `budget_transfer_tax`, so preview, break-even and transfer share one non-deductible draw basis.
- Prior-year repayment plans use year-scoped settings and pure repayment helpers; enabled plans replace carried Q3/Q4 VAT and the December Gældsstyrelsen lump (plan amount mirrored to `anden_geld_<year>`) and affect forecast bank cash only, while frozen comparisons retain their captured plan and actual bank movements remain untouched.
- A manual 1 January bank balance per year lives in settings `primo_override_<year>` (number; `'auto'` clears it, since settings.value is NOT NULL) and is applied only inside `openingForYear`, so liquidity, scenarios and later years share one opening.
- Money fields use `AmountInput`/`parseDkAmount` (dot = thousands, comma = decimals), never `type="number"`, because users type "57.629" for 57,629 kr.
- Realised VAT/B-skat payments count only debit postings on the configured liability accounts for e-conomic sources; credits there are settlement postings, not payments.
- Overblik debt comes from `computeDebtOverview`: booked VAT balance for months before nReal plus `computeBudgetMomsPerMonth` after, and tax from `projectedTaxBasis`, so a month is never counted from two sources and Overblik matches Skat & Moms.
- A year after 2026 with no B-skat entered feeds `ratesOrEstimate` rates into Resultat's liquidity, so its bank forecast includes estimated tax like the scenario cards.
- `openingForYear` subtracts the next year's active plan `expectedBskatPaymentBeforeYear` when December of the prior year is not realised.
- The cash bridge (`computeCashBridge`) reads only the `parts` that `computeLiquiditySection` attaches to `liq_drift`, so the bridge always sums to the displayed closing balance and never re-derives cash flows.
- B-skat rates are numbered by due date in the UI and edited by row id, never by array index or stored id, because ids are global across years.
- Skat & Moms sections (Overblik, Moms, B-skat, Afdragsplan, Indstillinger) are tabs held in the `afsnit` URL parameter; new cards go into the matching section.
