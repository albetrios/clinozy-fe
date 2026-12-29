# KICKOFF — fix-lane-four-edge-cases-2026-12-29-ssrp

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Iteration     | `fix-lane-four-edge-cases-2026-12-29-ssrp`                                                                                                   |
| Mode          | initial — from scratch                                                                                                                       |
| Baseline      | `none`                                                                                                                                       |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                                                                 |
| Intake hash   | `b16ce30f0aab` (gate passed 2026-12-29)                                                                                                      |
| Schema-routes | — (brief from scratch)                                                                                                                       |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's plan                                                                                 |
| Date          | 2026-12-29                                                                                                                                   |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                                                                  |
| Sibling       | clinozy-be, same iteration — it owns the contract: `plans/routes-final.md` (Route review final, 2026-12-29), `route-changes.md` RC-1 – RC-12 |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): WF1–WF11.

## 3. Foundation

No token, shell, icon or route change. The reason confirm takes one optional warning line.

## 4. Unit map

| Unit                                                          | Change                                                           | Bugs   |
| ------------------------------------------------------------- | ---------------------------------------------------------------- | ------ |
| `src/shared/components/ConfirmDialog/`                        | a warning under the effect line                                  | 20     |
| `src/shared/components/PatientDeleteConfirm/`                 | the sessions not used yet                                        | 20     |
| `src/shared/api/app/contacts-contracts.ts`                    | a person's deleted file                                          | 20     |
| `src/shared/components/PatientDrawer/`                        | the deleted file and "Reopen file"                               | 20     |
| `src/shared/hooks/usePatients/`                               | what a delete, a create and a restore refresh                    | 20, 23 |
| `src/shared/api/app/treatments-contracts.ts`, `useTreatments` | the next session's number, counted as it saves                   | 24     |
| `…/treatments/`, `…/timeline/components/VisitFlow/`           | the same number in the row's Copy, the drawer and the visit flow | 24     |

## 5. State management map

Every record stays in TanStack Query; no store, URL or route change.

## 6. Build notes

- Bugs 18, 22, 23 and 25 are the server's: a plan line's `reason` is already read as nullable and shown nowhere.
- An older server leaves the contact's two new fields out: they read as none.
- New words in eleven languages, through `fe-i18n-constants`.

## 7. Deviations

None from the brief.

## 8. Verification

`BRIEF.md` A-9, A-11 and A-14: unit tests for each, and their steps in the browser against the running server at
1440px and 375px; the static gates and the tests the change reaches. The other criteria are clinozy-be's.

## 9. The route — the ordered ledger

| #   | Work item                                                     | Kind       | Depends on | Skill/driver                                 | Acceptance      | Assignee | Status |
| --- | ------------------------------------------------------------- | ---------- | ---------- | -------------------------------------------- | --------------- | -------- | ------ |
| L-1 | The delete says what is not used yet; what a delete refreshes | structural | —          | fe-i18n-constants, fe-test-generation        | A-11            | Claude   | done   |
| L-2 | New patient offers the deleted file                           | structural | L-1        | fe-http-forms-errors, fe-i18n-constants      | A-14            | Claude   | done   |
| L-3 | The next session's number                                     | structural | —          | fe-test-generation                           | A-9             | Claude   | done   |
| L-4 | Live replay, reviews, docs, gates, close                      | gate       | L-1 – L-3  | fe-before-commit-guard, fe-kickoff-iteration | A-9, A-11, A-14 | Claude   | done   |
