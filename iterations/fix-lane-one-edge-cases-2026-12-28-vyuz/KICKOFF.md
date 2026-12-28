# KICKOFF — fix-lane-one-edge-cases-2026-12-28-vyuz

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------ |
| Iteration     | `fix-lane-one-edge-cases-2026-12-28-vyuz`                                                  |
| Mode          | initial — from scratch                                                                     |
| Baseline      | `none`                                                                                     |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                               |
| Intake hash   | `610379151a97` (gate passed 2026-12-28)                                                    |
| Schema-routes | — (brief from scratch)                                                                     |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's `plans/routes-final.md`            |
| Date          | 2026-12-28                                                                                 |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                |
| Sibling       | clinozy-be `iterations/fix-lane-one-edge-cases-2026-12-28-vyuz/` — the contract (LO1–LO19) |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): D1 scope · D2 one lock · D3 its words
(AMBER) · D4 a refused delete (AMBER) · D5 push policy · D6 approved.

## 3. Foundation

No token, shell, store or icon change.

## 4. Unit map

| Unit                                          | Change                                                   |
| --------------------------------------------- | -------------------------------------------------------- |
| `src/shared/components/LedgerCells/`          | `ledgerEntryLock` locks an undone entry; its message key |
| `src/shared/components/PaymentDeleteConfirm/` | `already_reversed` in the room's words                   |
| `src/locales/*/payments.json`                 | the one new message, eleven languages                    |

## 5. State management map

No store, query or URL change; the row already carries `reversedByPaymentId`.

## 6. Build notes

- On an open day an undone entry's row offers no action; a row click and the edit address say why.
- A closed day's entry keeps its rules: Reverse once, never after it was undone.

## 7. Deviations

None.

## 8. Verification

By `BRIEF.md` › A-12: unit tests for the lock, the row's actions and the refused delete; the page in the browser at
375px and 1440px against the running server; the static gates and the tests the change reaches.

## 9. The route — the ordered ledger

| #   | Work item                 | Kind       | Depends on   | Skill/driver                               | Acceptance                   | Assignee | Status |
| --- | ------------------------- | ---------- | ------------ | ------------------------------------------ | ---------------------------- | -------- | ------ |
| L-1 | The lock and its words    | structural | clinozy-be 1 | fe-code-structure, fe-i18n-constants       | A-12                         | Claude   | done   |
| L-2 | The refused delete        | structural | L-1          | fe-http-forms-errors                       | A-12                         | Claude   | done   |
| L-3 | Tests, docs, gates, close | gate       | L-1, L-2     | fe-test-generation, fe-before-commit-guard | static gates, selected tests | Claude   | done   |
