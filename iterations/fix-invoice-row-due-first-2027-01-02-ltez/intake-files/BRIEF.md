# Brief — The folded invoice row says what is still due first

A follow-up to iteration 18 (`fix-prints-prescriptions-and-bills-2027-01-01-yuhl`, bug 200 of "Clinozy QA · Bug hunt"), found on merged main while proving bug 200.

## What changes

1. **The folded Paid / due of a bill that still owes leads with the due.** On a patient's Invoices list, when the row folds (a phone, or a 1280px laptop with the Activity panel open), a partly paid bill reads "₹15,500 due · ₹1,000 paid" instead of "₹1,000 paid · ₹15,500 due", and a partly refunded bill that still owes reads "₹2,000 due · ₹2,000 paid · ₹1,000 refunded" instead of "₹2,000 paid · ₹1,000 refunded · ₹2,000 due". The same order in all 11 languages: each language's own words, only the segments reordered, the " · " separator kept.

## Why

The folded line is cut with "…" when the row is narrow. Today the amount still owed is the last segment, so it is the part that gets cut ("₹1,000 paid · ₹1…") — the one figure the front desk needs to collect. What is still owed must never be the part that gets cut.

## Affected screens, entities and routes

- Screens: the patient file's Invoices section (`/organization/:organizationSlug/patients/:patientId/invoices`), its folded rows and its CSV export's Paid / due cell (the same text)
- Entities: none (the invoice's `paid_amount`, `refunded_amount`, `due_amount` as the server sends them)
- Routes: none

## Rules

- Only the two texts with a due amount change: `tables.invoices.paidDue` and `tables.invoices.paidRefundedDue`.
- Texts with nothing due ("₹4,800 paid · nothing due", "₹700 paid · ₹300 refunded · nothing due"), nothing paid ("₹4,130 due") and refunded only ("₹300 refunded · ₹200 due") keep their wording and order.
- The unfolded columns' captions (Due / Refunded), the footer total and the printed bill do not change.
- The shared table's fold component does not change.

## Acceptance criteria

- [ ] A partly paid bill folds to "<due> due · <paid> paid" — a unit test fails before the change and passes after.
- [ ] A partly refunded bill that still owes folds to "<due> due · <paid> paid · <refunded> refunded" — the same test.
- [ ] All 11 locales reorder the two texts; `pnpm validate:i18n` passes.
- [ ] At 1280px with the Activity panel open, the folded row shows "₹15,500 due · ₹1,000 paid" with the due fully readable (a picture at deviceScaleFactor 2).
- [ ] The nothing-due, nothing-paid and refunded-only texts, the unfolded captions, the footer and the print are unchanged (their tests still pass).

## Out of scope

The shared table fold component (`PatientSectionTable` / `DataTable` fold), column widths, any other key, the server.
