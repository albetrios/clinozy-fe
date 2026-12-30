# KICKOFF — fix-stock-checks-and-typed-numbers-2026-12-30-tmic

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Iteration     | `fix-stock-checks-and-typed-numbers-2026-12-30-tmic`                                                                                        |
| Mode          | initial — from scratch                                                                                                                      |
| Baseline      | `none`                                                                                                                                      |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                                                                |
| Intake hash   | `4eca1f3fa7fe` (gate passed 2026-12-30)                                                                                                     |
| Schema-routes | — (brief from scratch)                                                                                                                      |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's plan                                                                                |
| Date          | 2026-12-30                                                                                                                                  |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                                                                 |
| Sibling       | clinozy-be, same iteration — it owns the contract: `plans/routes-final.md` (Route review final, 2026-12-30), `route-changes.md` RC-1 – RC-7 |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): SW1 – SW6, and clinozy-be's SN1 – SN12.

## 3. Foundation

No token, shell, icon or route change.

## 4. Unit map

| Unit                                                                     | Change                                                     | Bugs       |
| ------------------------------------------------------------------------ | ---------------------------------------------------------- | ---------- |
| `src/lib/number-text.ts`, `amount-expression.ts`                         | one reader of separators and digits, by number format      | 53, 59, 61 |
| `useTypedNumber`, `DrawerField`, `ItemsField`, the mobile and date boxes | use it                                                     | 53, 59, 61 |
| `src/shared/components/QuickLine/`                                       | the name first, then the quantity                          | 52         |
| `…/stock/shared/components/StockCheckDrawer/`                            | the figure seen, the mark, the minute's read, the refusals | 51, 57, 60 |
| `…/StockMovementDrawer/`, `…/StockItemDrawer/`                           | the figure seen                                            | 51         |
| `…/StockPurchaseDrawer/`, `StockPickers/`, `…/purchases/`                | the server's names; Reorder adds                           | 54, 55     |

## 5. State management map

Every record stays in TanStack Query. A count keeps, in the form, the figure it was typed against.

## 6. Build notes

- New words in eleven languages, through `fe-i18n-constants`.
- Against an older server the new fields are refused: the server is released first.

## 7. Deviations

None from the brief.

## 8. Verification

`BRIEF.md` A-1 – A-14: unit tests for each, and their steps in the browser against the running server at
1440px and 375px; the static gates and the tests the change reaches. The limit list is in clinozy-be's `KICKOFF.md` › 10.

## 9. The route — the ordered ledger

| #   | Work item                                                 | Kind       | Depends on       | Skill/driver                                 | Acceptance            | Assignee | Status |
| --- | --------------------------------------------------------- | ---------- | ---------------- | -------------------------------------------- | --------------------- | -------- | ------ |
| L-1 | Numbers read as the format writes them; other digits      | structural | —                | fe-locale-formatting, fe-test-generation     | A-6, A-12, A-14       | Claude   | todo   |
| L-2 | The quick line's quantity                                 | structural | L-1              | fe-test-generation                           | A-5                   | Claude   | todo   |
| L-3 | Stock check, Adjust and Edit item against the figure seen | structural | clinozy-be row 1 | fe-resilient-interactions, fe-i18n-constants | A-1 – A-4, A-10, A-13 | Claude   | todo   |
| L-4 | A purchase's names; Reorder adds                          | structural | clinozy-be row 2 | fe-resilient-interactions                    | A-7, A-8              | Claude   | todo   |
| L-5 | Live replay, reviews, docs, gates, close                  | gate       | L-1 – L-4        | fe-before-commit-guard, fe-kickoff-iteration | A-1 – A-14            | Claude   | todo   |
