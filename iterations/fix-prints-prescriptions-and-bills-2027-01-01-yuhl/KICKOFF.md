# KICKOFF — fix-prints-prescriptions-and-bills-2027-01-01-yuhl

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Iteration     | `fix-prints-prescriptions-and-bills-2027-01-01-yuhl`                                                                                        |
| Mode          | initial — from scratch                                                                                                                      |
| Baseline      | `none`                                                                                                                                      |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                                                                |
| Intake hash   | `e8187bee01ea` (gate passed 2027-01-01)                                                                                                     |
| Schema-routes | — (brief from scratch)                                                                                                                      |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's plan                                                                                |
| Date          | 2027-01-01                                                                                                                                  |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                                                                 |
| Sibling       | clinozy-be, same iteration — it owns the contract: `plans/routes-final.md` (Route review final, 2027-01-01), `route-changes.md` RC-1 – RC-4 |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): SF1 – SF6, and clinozy-be's SB1 – SB10.

## 3. Foundation

No token, shell, icon or route change.

## 4. Unit map

| Unit                                                                                                 | Change                                                          | Bugs          |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------- |
| `src/shared/components/PrintTemplate/`, `src/index.css` print block                                  | room on every page, whole boxes, the running line and `n/total` | 160           |
| `…/prescriptions/components/PrescriptionDrawer/`, `usePrescriptionRowActions`                        | removed medicines shown Outside; the Pad asked about            | 97, 158       |
| `…/PrescriptionDrawer/rx-form.ts`, `rx-steps.tsx`, `prescriptions-contracts.ts`, `PrescriptionPrint` | the follow-up date                                              | 190           |
| `…/invoices/hooks/useInvoicesTable/`, `bento-billing.tsx`, `InvoicePrint`                            | Refunded; the folded paid and due                               | 197, 200      |
| `…/medical/purchases/`, `PurchaseOrderPrint`, `app-money.ts`                                         | Did not arrive; readable Short; the note printed                | 212, 214, 215 |

## 5. State management map

Every record stays in TanStack Query. The Pad's text moves from the Pad into the drawer's state, so Save and Cancel see it.

## 6. Build notes

- New words in eleven languages, through `fe-i18n-constants`.
- The server's change (bug 97) is additive: this website works against the old and the new server.

## 7. Deviations

None from the brief.

## 8. Verification

`BRIEF.md` acceptance: A-2 bug 158, A-3 bug 160, A-4 bug 190, A-5 bug 197, A-6 bug 200, A-8 bug 212, A-9 bug 214, A-10 bug 215 and A-1's
screen half — unit tests for each, the prints as real PDFs, and the steps in the browser against the running server at
1440px and 375px; the static gates and the tests the change reaches. The limit list is in clinozy-be's `KICKOFF.md` › 10.

## 9. The route — the ordered ledger

| #   | Work item                                                       | Kind       | Depends on                                    | Skill/driver                                 | Acceptance | Assignee | Status |
| --- | --------------------------------------------------------------- | ---------- | --------------------------------------------- | -------------------------------------------- | ---------- | -------- | ------ |
| L-1 | Bug 160: every printed page names its paper                     | structural | —                                             | frontend-design, fe-test-generation          | A-3        | Claude   | done   |
| L-2 | Bugs 97 and 158: removed medicines Outside; the Pad asked about | structural | —                                             | fe-resilient-interactions, fe-i18n-constants | A-1, A-2   | Claude   | done   |
| L-3 | Bugs 197 and 200: Refunded; the folded due                      | structural | L-1 (`InvoicePrint`, `print.json`)            | fe-i18n-constants, fe-locale-formatting      | A-5, A-6   | Claude   | done   |
| L-4 | Bugs 212, 214 and 215: the order page and print                 | structural | L-1 (`PurchaseOrderPrint`)                    | fe-theme-axis-audit, fe-i18n-constants       | A-8 – A-10 | Claude   | done   |
| L-5 | Bug 190: the follow-up date                                     | structural | L-1 (`PrescriptionPrint`), L-2 (`rx-form.ts`) | fe-i18n-constants, fe-test-generation        | A-4        | Claude   | done   |
| L-6 | Live replay, reviews, docs, gates, close                        | gate       | L-1 – L-5                                     | fe-before-commit-guard, fe-kickoff-iteration | all        | Claude   | done   |

L-1 and L-2 start at once; L-3 and L-4 start when L-1 is done, L-5 when L-1 and L-2 are; each row changes only its own files.
