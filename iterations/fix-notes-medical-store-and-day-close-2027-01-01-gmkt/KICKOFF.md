# KICKOFF — fix-notes-medical-store-and-day-close-2027-01-01-gmkt

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Iteration     | `fix-notes-medical-store-and-day-close-2027-01-01-gmkt`                                                                                     |
| Mode          | initial — from scratch                                                                                                                      |
| Baseline      | `none`                                                                                                                                      |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                                                                |
| Intake hash   | `00f64620b777` (gate passed 2027-01-01)                                                                                                     |
| Schema-routes | — (brief from scratch)                                                                                                                      |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's plan                                                                                |
| Date          | 2027-01-01                                                                                                                                  |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                                                                 |
| Sibling       | clinozy-be, same iteration — it owns the contract: `plans/routes-final.md` (Route review final, 2027-01-01), `route-changes.md` RC-1 – RC-3 |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): SW1 – SW10, and clinozy-be's SN1 – SN11.

## 3. Foundation

No token, shell, icon or route change.

## 4. Unit map

| Unit (under `src/pages/organization/$organizationSlug/`)                                                                                                                                                                                                             | Change                                                                        | Bugs         | Depends on                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------ | ---------------------------------------------- |
| `patients/$patientId/timeline/components/OverviewBento/smart-note.ts`, `smart-note-words/*.ts`, `smart-note.test.ts`                                                                                                                                                 | negations, distinctive medicine words, Arabic prefixes, what stays in the box | 93, 100, 103 | —                                              |
| `…/OverviewBento/use-smart-note.ts`, `OverviewBento.test.tsx`, `patients/$patientId/shared/hooks/useClinicalLists/*`                                                                                                                                                 | "added" after the answer; refused words back; one Add at a time               | 102          | L-1 (parse result)                             |
| `payments/components/DayCloseDrawer/DayCloseStrip.tsx`, `DayCloseWorking.tsx`, `DayCloseReport.tsx` (+ test)                                                                                                                                                         | the sub line wraps on a phone                                                 | 108          | —                                              |
| `medical/purchases/components/PurchaseOrderDrawer/purchase-order-form.ts`, `PurchaseOrderDrawer.tsx` (+ tests)                                                                                                                                                       | Reorder adds                                                                  | 117          | —                                              |
| `medical/shared/medical-api.ts`, `medical-contracts.ts`, `medical-drawers.constants.ts`, `shared/hooks/useMedicalLists/*`, `shared/components/SupplierDrawer/*`, `sales/sales.params.ts`, `sales/SalesPage.tsx`, `src/locales/*/medical.json`                        | Sales by branch; the credit's state                                           | 208, 216     | —                                              |
| `medical/shared/medical-api.ts`, `medical-contracts.ts`, `medical.constants.ts`, `shared/hooks/useMedicalFlows/*`, `sales/components/PrescriptionsToFill/*`, `sales/components/PaymentReminders/*`, `src/core/http/openapi-types.d.ts`, `src/locales/*/medical.json` | prescriptions to fill paged, searched, counted; true reminder totals          | 211          | L-5 (same files), clinozy-be rows 1 – 2 merged |

## 5. State management map

Every record stays in TanStack Query; the picked branch is part of every Sales query key. The smart note's text stays in its kept draft.

## 6. Build notes

- New words in eleven languages, through `fe-i18n-constants` (medical.json only).
- Against an older server the new fields are absent: the website falls back (SW8); the server is released first.

## 7. Deviations

None from the brief.

## 8. Verification

`BRIEF.md` A-1 – A-10: unit tests for each (failing before, passing after), and their steps in the browser against the running server at 1440px and 375px; the static gates and the tests the change reaches. The limit list is in clinozy-be's `KICKOFF.md` › 10.

## 9. The route — the ordered ledger

| #   | Work item                                                                           | Kind       | Depends on                 | Skill/driver                                  | Acceptance    | Assignee | Status  |
| --- | ----------------------------------------------------------------------------------- | ---------- | -------------------------- | --------------------------------------------- | ------------- | -------- | ------- |
| L-1 | Smart note reads "no", a medicine's own name and Arabic joined words (93, 100, 103) | structural | —                          | fe-test-generation                            | A-1, A-2, A-4 | Claude   | planned |
| L-2 | A failed note stays in the box (102)                                                | structural | L-1                        | fe-resilient-interactions, fe-test-generation | A-3, A-4      | Claude   | planned |
| L-3 | Day close figure in full on a phone (108)                                           | structural | —                          | fe-rtl-logical-css                            | A-5           | Claude   | planned |
| L-4 | Reorder low stock adds (117)                                                        | structural | —                          | fe-resilient-interactions                     | A-6           | Claude   | planned |
| L-5 | Sales by branch; a credit's real state (208, 216)                                   | structural | —                          | fe-i18n-constants, fe-test-generation         | A-7, A-10     | Claude   | planned |
| L-6 | Every prescription to fill; true reminder totals (211)                              | structural | L-5, clinozy-be rows 1 – 2 | fe-i18n-constants, fe-resilient-interactions  | A-8, A-9      | Claude   | planned |
| L-7 | Live replay, reviews, docs, gates, close                                            | gate       | L-1 – L-6                  | fe-before-commit-guard, fe-kickoff-iteration  | A-1 – A-10    | Claude   | planned |

L-1, L-3, L-4 and L-5 touch separate files and run at the same time; L-2 starts when L-1 is done, L-6 when L-5 is done and the server is merged.
