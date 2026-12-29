# fix-lane-five-pack-prices-2026-12-29-rjcq — kickoff

## 1. Header

- **Iteration:** fix-lane-five-pack-prices-2026-12-29-rjcq · **Mode:** initial (from scratch) · **Baseline:** none · **Date:** 2026-12-29
- **Sources:** [`intake-files/BRIEF.md`](intake-files/BRIEF.md) (Intake mode brief, hash `fd39d6d5747a`), the current code, clinozy-be's `invoices.amounts.ts` and `medicines.stock.ts`
- **Skills:** planned by fe-iteration-planning, built by fe-kickoff-iteration

### Coverage and reconciliation

| Bug | Brief says               | Code today (file)                                                                                                    | Verdict                                            |
| --- | ------------------------ | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 66  | one price for every pack | `medicines-contracts.ts` `saleUnitPaise` gives the first batch's price, `sale-form.ts` multiplies it by the quantity | real; "Paid now" is filled with the wrong bill too |

## 2. Locked decisions

See [`plans/decisions.md`](plans/decisions.md) D1–D7.

## 3. Foundation

No token, shell, store or icon change.

## 4. Route / island map

n/a — no route changes.

## 5. State management map

Nothing new in the form: the packs are derived from the catalogue (TanStack Query) and the rows.

## 6. Per-screen build notes

- **New sale** (shadcn, web-design-guidelines): the Rate cell stacks the prices when there is more than one; the figures come from `sale-bill.ts`.

## 7. Deviations

The launch design shows one rate per line; a line with two prices shows both (D3).

## 8. Verification

The brief's criteria on the running app at 375 and 1440 px, each sale paid in full; colocated tests; the website's sums against the server's function on random sales.

## 9. The route — the ordered ledger

| #   | Work item                                  | Kind       | Depends on | Skill/driver                  | Acceptance    | Assignee | Status |
| --- | ------------------------------------------ | ---------- | ---------- | ----------------------------- | ------------- | -------- | ------ |
| 1   | The sale's figures from the packs it draws | structural | —          | fe-code-structure             | A-1, A-3, A-4 | Claude   | done   |
| 2   | The Rate cell with more than one price     | screen     | 1          | shadcn, web-design-guidelines | A-2, A-5      | Claude   | done   |
| 3   | Replay, review and the Close gates         | gate       | 1, 2       | fe-pre-pr-sweep               | all criteria  | Claude   | done   |
