# Architecture rules

- Offer feed credentials and outbound feed requests stay inside `tilbud-feed`; the browser receives validated offer data only, preventing credential exposure.
- Offer allocation and scenario probabilities are pure functions in the budget calculation modules; persisted known-job rows keep selection/link state so reloading cannot resurrect removed offers.
- Guide mutations share the existing serialized regeneration queue and target draft budgets only, preserving manual overrides and approved historical budgets.- Budget lifecycle transitions, 2026 sandbox creation and approver changes use authenticated, approved-user RPCs; database triggers enforce locks and distinct approvers so browser controls are not the security boundary.
- Draft regeneration atomically replaces non-overridden entries under a per-year lock; immutable version snapshots retain rules and financial context while revisions use budget-scoped copied rules.
- Future-year scenario and follow-up liquidity reuse the shared VAT/cashflow calculation with explicit settlement schedules and prior-year projected opening balances; the 2026 default calculation path remains unchanged.
- Resolve e-conomic activation with a dedicated applied/non-undone query, never the limited recent-run history; loading or failed status must not enable initial replacement.
- Salary rows carry a payment type (netto = private draw, brutto = payroll salary, pct_over = subcontractor fee); private-draw accounts come from `ownerDrawKonti` (netto rows, plus `OWNER_DRAW_KONTI` while no row covers it) in comparison and SkatTab and from the same rule in `budget_transfer_tax`, so preview, break-even and transfer share one non-deductible draw basis.
- Prior-year repayment plans use year-scoped settings and pure repayment helpers; enabled plans replace carried Q3/Q4 VAT and affect forecast bank cash only, while frozen comparisons retain their captured plan and actual bank movements remain untouched.
