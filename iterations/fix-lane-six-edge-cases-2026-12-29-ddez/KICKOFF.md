# KICKOFF — fix-lane-six-edge-cases-2026-12-29-ddez

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------- |
| Iteration     | `fix-lane-six-edge-cases-2026-12-29-ddez`                                                   |
| Mode          | initial — from scratch                                                                      |
| Baseline      | `none`                                                                                      |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                |
| Intake hash   | `70cc70cb1635` (gate passed 2026-12-29)                                                     |
| Schema-routes | — (brief from scratch)                                                                      |
| Sources       | `intake-files/BRIEF.md`; the current code; the server's contract                            |
| Date          | 2026-12-29                                                                                  |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                 |
| Sibling       | clinozy-be `iterations/fix-lane-six-edge-cases-2026-12-29-ddez/` — it owns the API contract |

Bugs 28, 37 and 50 are the server's alone; nothing of them is planned here.

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): D1–D9.

## 3. Foundation

No token, shell or icon change. One reader of a calendar day from a link (`src/shared/api/app/app-list-filters.ts`)
replaces the bare pattern the rooms shared.

## 4. Unit map

| Unit                                                                                            | Change                                                         | Bugs |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---- |
| `tasks/components/TaskDrawer/`, `tasks/hooks/useTaskActions/`                                   | a typed note is guarded on every exit; an outcome spends it    | 80   |
| `src/shared/api/app/tasks-contracts.ts`, `TaskRow/`, `TaskDrawer/`, `today/…/WorkQueue/`        | a hidden reason says so                                        | 12   |
| `src/shared/forms/AppointmentForm/`, `src/shared/api/app/appointments-contracts.ts`             | the inactive doctor is named; no times until another is picked | 33   |
| `src/shared/hooks/useAppointments/`                                                             | no status is shown for an undo before the server says it       | 34   |
| `src/shared/api/app/app-list-filters.ts`, `appointments.search.ts`, `payments.dialog-search.ts` | a day the server refuses is dropped from the link              | 38   |

## 5. State management map

Every record stays in TanStack Query and every draft in its form. No store, URL or route change.

## 6. Build notes

- The note's guard is `RecordDrawer`'s own (`dirty`, `leaveRef`); nothing new asks.
- New words in eleven languages, through `fe-i18n-constants`.
- The server's changes land beside this: tests stub the API at the contract.

## 7. Deviations

The task drawer asks before it drops a note, where `tasks.md` let it close at once (D2).

## 8. Verification

`BRIEF.md` A-1, A-4, A-5, A-7, A-8: a failing test first for each; the static gates and the tests the change
reaches; the bugs' own steps in the browser at 375px and 1440px against the running server.

## 9. The route — the ordered ledger

| #   | Work item                                          | Kind       | Depends on | Skill/driver                                 | Acceptance      | Assignee | Status |
| --- | -------------------------------------------------- | ---------- | ---------- | -------------------------------------------- | --------------- | -------- | ------ |
| L-1 | The task's note is asked about before it goes (80) | structural | —          | fe-http-forms-errors, fe-test-generation     | A-8             | Claude   | todo   |
| L-2 | A hidden reason says so (12)                       | structural | —          | fe-i18n-constants                            | A-1             | Claude   | todo   |
| L-3 | An inactive doctor in the appointment form (33)    | structural | —          | fe-http-forms-errors, fe-i18n-constants      | A-4             | Claude   | todo   |
| L-4 | The undo's status and the link's date (34, 38)     | structural | —          | fe-test-generation                           | A-5, A-7        | Claude   | todo   |
| L-5 | Live replay, reviews, docs, gates, close           | gate       | L-1 – L-4  | fe-before-commit-guard, fe-kickoff-iteration | every criterion | Claude   | todo   |
