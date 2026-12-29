# KICKOFF — fix-uploads-search-and-task-answers-2026-12-29-qmvp

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Iteration     | `fix-uploads-search-and-task-answers-2026-12-29-qmvp`                                                                                      |
| Mode          | initial — from scratch                                                                                                                     |
| Baseline      | `none`                                                                                                                                     |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                                                               |
| Intake hash   | `69a438b0dacd` (gate passed 2026-12-29)                                                                                                    |
| Schema-routes | — (brief from scratch)                                                                                                                     |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's plan                                                                               |
| Date          | 2026-12-29                                                                                                                                 |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                                                                |
| Sibling       | clinozy-be, same iteration — it owns the contract: `plans/routes-final.md` (Route review final, 2026-12-29), `route-changes.md` RC-1, RC-2 |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): UW1–UW10.

## 3. Foundation

No token, shell, icon or route change. The booking, check-in and review addresses take two optional search params: the task and its answer.

## 4. Unit map

| Unit                                                                        | Change                                   | Bugs   |
| --------------------------------------------------------------------------- | ---------------------------------------- | ------ |
| `src/shared/hooks/` (new: Enter kept for an answer)                         | one rule for the three searches          | 17     |
| `src/shared/components/ContactQuickPick/`, `Picker/`, `CommandPalette/`     | use it                                   | 17     |
| `src/shared/api/app/` (new: attach in the picked order)                     | reports, reviews, bills                  | 20, 16 |
| `src/shared/store/useUploadQueueStore/`, `src/shared/hooks/useUploadQueue/` | a file's place; how a batch ended        | 16, 20 |
| `…/reports/components/ReportDrawer/`                                        | what it says                             | 16     |
| `src/shared/api/app/tasks-contracts.ts`, `src/shared/app/task-targets.ts`   | which answers wait for a form            | 18, 19 |
| `src/shared/hooks/` (new: close a task after its form)                      | the close after the save                 | 18     |
| `…/tasks/hooks/useTaskActions/`, `…/today/hooks/useWorkQueue/`              | open the form first; a visit that exists | 18, 19 |
| `AppointmentDialog`, `TodayBooking`, `NewCheckInPage`, `NewReviewPage`      | tell the task when they save             | 18     |

## 5. State management map

Every record stays in TanStack Query. The task and its answer live in the form's address; the note typed with the answer in memory, for this tab.

## 6. Build notes

- New words in eleven languages, through `fe-i18n-constants`.
- An older server still refuses the uploads of bug 16; the website then says what is missing.

## 7. Deviations

None from the brief.

## 8. Verification

`BRIEF.md` A-5 – A-11: unit tests for each, and their steps in the browser against the running server at
1440px and 375px; the static gates and the tests the change reaches. The other criteria are clinozy-be's.

## 9. The route — the ordered ledger

| #   | Work item                                                     | Kind       | Depends on | Skill/driver                                  | Acceptance | Assignee | Status |
| --- | ------------------------------------------------------------- | ---------- | ---------- | --------------------------------------------- | ---------- | -------- | ------ |
| L-1 | Files in the picked order, and an honest message              | structural | —          | fe-http-forms-errors, fe-i18n-constants       | A-5, A-11  | Claude   | open   |
| L-2 | Enter waits for the answer                                    | structural | —          | fe-resilient-interactions, fe-test-generation | A-6, A-7   | Claude   | open   |
| L-3 | A task closes with its form, or at once when the visit exists | structural | —          | fe-resilient-interactions, fe-i18n-constants  | A-8 – A-10 | Claude   | open   |
| L-4 | Live replay, reviews, docs, gates, close                      | gate       | L-1 – L-3  | fe-before-commit-guard, fe-kickoff-iteration  | A-5 – A-11 | Claude   | open   |
