# fix-lane-five-edge-cases-2026-12-29-yrxc — kickoff

## 1. Header

- **Iteration:** fix-lane-five-edge-cases-2026-12-29-yrxc · **Mode:** initial (from scratch) · **Baseline:** none · **Date:** 2026-12-29
- **Sources:** [`intake-files/BRIEF.md`](intake-files/BRIEF.md) (Intake mode brief, hash `dd8ce4b3d9cf`), the current code, clinozy-be's `plans/routes-final.md` of the same iteration
- **Skills:** planned by fe-iteration-planning, built by fe-kickoff-iteration

### Coverage and reconciliation

| Bug | Brief says                                                    | Code today (file)                                                                                                                                    | Verdict                   |
| --- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| 51  | fresh packs take the old packs' discount; no way to remove it | `invoice-lines.ts` fills the medicine's percent on any line; `MedicinesPage.tsx` offers the remove only near expiry                                  | real                      |
| 52  | one medicine empties the list                                 | `medicines-contracts.ts` fails the whole list on a maker without a tone                                                                              | real                      |
| 54  | expired packs count as stock                                  | `use-invoice-catalog.ts`, `useMedicineColumns.tsx`, `prescriptions-contracts.ts`, `purchase-order-form.ts`, `MedicineStockPanel.tsx` read every pack | real                      |
| 64  | the form takes more than can be saved                         | `medicine-form.ts` 200 and 40, `ReceiveGoodsDrawer.tsx` 30                                                                                           | real                      |
| 7   | a closed day is blamed on the role                            | `DrawerFooter.tsx` has one read-only line                                                                                                            | real, in five drawers     |
| 86  | the quantity box is squeezed                                  | `InvoiceItemsField.tsx` puts the pack note beside the stepper                                                                                        | real                      |
| 90  | a comma makes a new item                                      | `quick-line-terms.ts` reads digits and a point only                                                                                                  | real, on the quantity too |
| 92  | a new item before the list loads                              | `InvoiceItemsField.tsx` and three more quick lines search an empty list                                                                              | real                      |

## 2. Locked decisions

See [`plans/decisions.md`](plans/decisions.md) D1–D11.

## 3. Foundation

No token, shell, store or icon change.

## 4. Route / island map

n/a — no route changes.

## 5. State management map

Server state stays in TanStack Query. A sale line remembers the discount it was filled with (`autoDiscountPct`) in the form.

## 6. Per-screen build notes

- **Medicines** (fe-http-forms-errors, fe-i18n-constants): the stock cell, the chip and the row menu.
- **New sale** (shadcn, web-design-guidelines): the pack note under the stepper; stock words; the discount follows the quantity.
- **Quick lines** (shadcn): loading and failed states in the matches panel, spoken politely.
- **Drawer footer** (fe-i18n-constants): the read-only line takes its reason.

## 7. Deviations

The launch design shows one read-only line and hides the remove action past 90 days; both change (D3, D6).

## 8. Verification

The brief's criteria on the running app at 375 and 1440 px, colocated tests per unit, and the static gates.

## 9. The route — the ordered ledger

| #   | Work item                                                   | Kind       | Depends on      | Skill/driver                            | Acceptance                   | Assignee | Status |
| --- | ----------------------------------------------------------- | ---------- | --------------- | --------------------------------------- | ---------------------------- | -------- | ------ |
| 1   | Bugs 51, 52, 54: what can be sold, and at which discount    | structural | clinozy-be 1, 2 | fe-http-forms-errors, fe-i18n-constants | A-2 – A-4, A-6               | Claude   | done   |
| 2   | Bugs 90, 92: the quick lines                                | structural | —               | fe-code-structure, fe-i18n-constants    | A-15, A-16                   | Claude   | done   |
| 3   | Bugs 86, 64, 7: the sale table, the limits, the locked line | screen     | —               | shadcn, web-design-guidelines           | A-12 – A-14                  | Claude   | done   |
| 4   | Replay every criterion on the running app                   | verify     | 1, 2, 3         | fe-playwright-e2e                       | all criteria                 | Claude   | open   |
| 5   | Review agents and the Close gates                           | gate       | 4               | fe-pre-pr-sweep                         | gates green, no open finding | Claude   | open   |
