# KICKOFF — fix-lane-eight-edge-cases-2026-12-29-hljl

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                         |
| ------------- | --------------------------------------------------------------------------------------------- |
| Iteration     | `fix-lane-eight-edge-cases-2026-12-29-hljl`                                                   |
| Mode          | initial — from scratch                                                                        |
| Baseline      | `none`                                                                                        |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                  |
| Intake hash   | `80a755a61329` (gate passed 2026-12-29)                                                       |
| Schema-routes | — (brief from scratch)                                                                        |
| Sources       | `intake-files/BRIEF.md`; the current code; the server's contract                              |
| Date          | 2026-12-29                                                                                    |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                   |
| Sibling       | clinozy-be `iterations/fix-lane-eight-edge-cases-2026-12-29-hljl/` — it owns the API contract |

Bugs 59 and 63 are the server's alone; nothing of them is planned here.

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): D1–D17.

## 3. Foundation

No token, shell or icon change. New shared pieces: one reader of a typed expiry month beside the wire's own
conversion (`src/shared/api/app/medicines-contracts.ts`), a question a drawer's save may ask before it sends
(`useDrawerSave` `ask`), and one lock for a hand-written "write, then say it" flow (`useSingleFlight`).

## 4. Unit map

| Unit                                                                        | Change                                                                | Bugs   |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------ |
| `stock/shared/stock-units.ts`, `stock-movement.ts`, `stock-contracts.ts`    | a balance keeps its nine decimals; an amount stays in what it counts  | 60     |
| `StockUsePopover/`, `StockMovementDrawer/`, `StockItemDrawer/`              | the amount sent as typed, compared and previewed in the same measure  | 60, 95 |
| `StockCheckDrawer/`                                                         | the shown figure matches; asks before it closes                       | 60, 61 |
| `ReceiveGoodsDrawer/`                                                       | asks before it closes; the expiry; free packs alone; the packs' limit | 61, 87 |
| `SaleReturnDrawer/`                                                         | the refund up to and with these packs; nothing to refund              | 53, 65 |
| `MedicineDrawer/`                                                           | the expiry; a batch of 9999 packs                                     | 87, 58 |
| `PurchaseOrderDrawer/`                                                      | the GST box; a line's 9999 packs, free ones included                  | 94, 58 |
| `src/shared/api/app/medicines-contracts.ts`                                 | the typed expiry, the batch limit                                     | 87, 58 |
| `src/shared/hooks/useDrawerSave/`, `useSingleFlight/`                       | the question before a save; one press, one message                    | 87, 95 |
| every other form drawer that never said it holds unsaved work (AS-BUILT #1) | asks before it closes                                                 | 61     |
| every other hand-written "write, then toast" outside a drawer (AS-BUILT #2) | one press, one message                                                | 95     |

## 5. State management map

Every record stays in TanStack Query and every draft in its form. No store, URL or route change.

## 6. Build notes

- `measure_quantity` goes only where the member typed in the measure; the two amounts are never sent together.
- A preview never rounds twice: it works in what was typed and turns into units last.
- New words in eleven languages, through `fe-i18n-constants`.
- The server's changes land beside this: tests stub the API at the contract.

## 7. Deviations

New lead and Settings' own forms ask before they close, where launch D142 and `leads.md:90` let them close at once (D3).

## 8. Verification

`BRIEF.md` A-1 – A-3, A-5, A-6, A-8 – A-11: a failing test first for each; the static gates and the tests the change
reaches; the bugs' own steps in the browser against the running server once the server half is up.

## 9. The route — the ordered ledger

| #   | Work item                                         | Kind       | Depends on | Skill/driver                                 | Acceptance      | Assignee | Status |
| --- | ------------------------------------------------- | ---------- | ---------- | -------------------------------------------- | --------------- | -------- | ------ |
| L-1 | Forms that close without asking (61)              | structural | —          | fe-http-forms-errors, fe-test-generation     | A-6             | Claude   | todo   |
| L-2 | Stock used in its measure, said once (60, 95)     | structural | —          | fe-resilient-interactions                    | A-5, A-11       | Claude   | todo   |
| L-3 | The expiry with its full year (87)                | structural | L-1        | fe-http-forms-errors, fe-i18n-constants      | A-9             | Claude   | todo   |
| L-4 | A sale's returns, to the paisa and at ₹0 (53, 65) | structural | L-1        | fe-i18n-constants                            | A-1, A-8        | Claude   | todo   |
| L-5 | Orders and batches (57, 58, 94)                   | structural | L-3        | fe-i18n-constants                            | A-2, A-3, A-10  | Claude   | todo   |
| L-6 | Live replay, reviews, docs, gates, close          | gate       | L-1 – L-5  | fe-before-commit-guard, fe-kickoff-iteration | every criterion | Claude   | todo   |
