# KICKOFF — fix-invoice-row-due-first-2027-01-02-ltez

The plan for the brief in [`intake-files/BRIEF.md`](intake-files/BRIEF.md): the folded invoice row leads with what is still due. Evidence notation: `file:line` in the current code.

## 1. Header

| Field         | Value                                                       |
| ------------- | ----------------------------------------------------------- |
| Iteration     | `fix-invoice-row-due-first-2027-01-02-ltez`                 |
| Mode          | initial — from scratch                                      |
| Baseline      | `none`                                                      |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                |
| Intake hash   | `f1ae3c07ec33` (gate passed 2027-01-02)                     |
| Schema-routes | — (brief from scratch; no server change)                    |
| Sources       | `intake-files/BRIEF.md`; the current code                   |
| Date          | 2027-01-02                                                  |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration` |
| Sibling       | none — frontend only                                        |

## 2. Locked decisions

1. 2027-01-02 — `paidDue` and `paidRefundedDue` lead with the due, in all 11 locales, only reordered ([D1](plans/decisions.md)).
2. 2027-01-02 — the fold and the CSV's Paid / due cell are the keys' only readers; both read right due-first ([D2](plans/decisions.md)).
3. 2027-01-02 — every other Paid / due text, the captions, the footer and the print stay as they are ([D3](plans/decisions.md)).

## 3. Foundation

n/a — no preset, shell, store or icon changes.

## 4. Unit map

| Unit                                                                                        | Change                                                         |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `src/locales/<11 locales>/patient-file.json` › `tables.invoices.paidDue`, `paidRefundedDue` | segments reordered, due first                                  |
| `…/patients/$patientId/invoices/invoices.constants.ts`                                      | the two keys' doc examples say the new order                   |
| `…/invoices/hooks/useInvoicesTable/useInvoicesTable.tsx`                                    | the doc comment's examples say the new order (no logic change) |
| `…/invoices/hooks/useInvoicesTable/useInvoicesTable.test.tsx`                               | the folded texts assert due first                              |

No route, page, manifest or registration changes.

## 5. State management map

n/a — a text order change on data already loaded (`useInvoiceList`); no server, client, URL or form state changes.

## 6. Build notes

- `paidDue()` (`useInvoicesTable.tsx:72–89`) keeps its branches; only the two translation strings change. Example, English: `"{{due}} due · {{paid}} paid"`, `"{{due}} due · {{paid}} paid · {{refunded}} refunded"`. Each other locale keeps its own words and placement of the amount inside a segment (ja "未払い {{due}} · 支払済み {{paid}}").
- The fold cuts the line at its end (the shared fold's truncate), so the first segment is the one always seen — the due.
- The CSV's Paid / due cell is the same text and reads due-first too.
- Skills: fe-i18n-constants (the locales), fe-test-generation (the test).

## 7. Deviations

n/a — no design source; brief from scratch. No Standing deviations carried.

## 8. Verification

- A-1: the unit test asserting a partly paid bill folds to "₹100 due · ₹400 paid" and a partly refunded one still owing to "₹2,000 due · ₹2,000 paid · ₹1,000 refunded" fails before the change and passes after.
- A-2: `pnpm validate:i18n`, `pnpm sync:check`, `pnpm type-check`, `pnpm lint` green; the invoices tests (`useInvoicesTable`, `PatientInvoicesPage`, `useInvoiceRowActions`) green.
- A-3: a picture at deviceScaleFactor 2, 1280px wide with the Activity panel open, of the folded list showing "₹15,500 due · ₹1,000 paid" fully readable.
- A-4: the nothing-due, nothing-paid and refunded-only texts, the unfolded captions, the footer and the print unchanged — their existing tests pass.
- Close: `AS-BUILT.md` with Summary and Standing deviations, `pnpm iteration:status … done`, then `frozen`.

## 9. The route — the ordered ledger

| #   | Work item                                                                      | Kind | Depends on | Skill/driver                          | Acceptance | Assignee | Status |
| --- | ------------------------------------------------------------------------------ | ---- | ---------- | ------------------------------------- | ---------- | -------- | ------ |
| L-1 | The folded Paid / due leads with the due (11 locales, test, docs), proved live | copy | —          | fe-i18n-constants, fe-test-generation | A-1 – A-4  | Claude   | done   |
