# KICKOFF — fix-booking-branches-and-doctors-2027-01-01-lbdt

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| Iteration     | `fix-booking-branches-and-doctors-2027-01-01-lbdt`                                                   |
| Mode          | initial — from scratch                                                                               |
| Baseline      | `none`                                                                                               |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                         |
| Intake hash   | `553e2da00b1f` (gate passed 2027-01-01)                                                              |
| Schema-routes | — (brief from scratch)                                                                               |
| Sources       | `intake-files/BRIEF.md`; the current code; the server's contract                                     |
| Date          | 2027-01-01                                                                                           |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                          |
| Sibling       | clinozy-be `iterations/fix-booking-branches-and-doctors-2027-01-01-lbdt/` — it owns the API contract |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): BB1–BB14.

## 3. Foundation

No token, shell, store or icon change.

## 4. Unit map

| Unit                                                                                                                                            | Change                                                                                                                      | Bugs                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `src/shared/api/app/app-time-zone.ts`, `app-time.ts`, `useAppClock`, new `useClinicTimeZone`, the organization layout                           | the clinic's time zone, read from the clinic profile                                                                        | 107                     |
| `src/shared/hooks/useVisits/`, `src/shared/api/app/branches-api.ts`                                                                             | the walk-in's branch and doctor; the branch's default doctor read                                                           | 162, 156                |
| `src/shared/forms/AppointmentForm/`                                                                                                             | the clicked time; a time that no longer fits; locked after check-in; the clinic's own treatment; the saved treatment's name | 114, 118, 156, 105, 203 |
| `src/shared/forms/AppointmentForm/`, `appointments-contracts.ts`, `offerings-contracts.ts`, `useAppointments`, the patient file's New treatment | default doctor; the branch picker; doctors and treatments by branch                                                         | 199, 201, 202, 198      |
| Settings › Branches › People and its api module                                                                                                 | the upcoming visits of a doctor taken off                                                                                   | 202                     |

## 5. State management map

Server data stays in TanStack Query, forms in react-hook-form. No new store, URL or route.

## 6. Build notes

- The two repositories deploy separately: the website reads the new fields as optional, so it works with the server of today.
- New words in every language of the app, through `fe-i18n-constants`.
- Tests stub the API at the contract.

## 7. Deviations

None planned.

## 8. Verification

`BRIEF.md` A-1 – A-13 and every line of `BRIEF.md` › Limits, one small real test each; the static gates and the tests the
change reaches; the bugs' own steps in the browser against the running server, at 1280 and 390 wide.

## 9. The route — the ordered ledger

| #   | Work item                                                                                     | Kind       | Depends on        | Skill/driver                     | Acceptance               | Assignee | Status      |
| --- | --------------------------------------------------------------------------------------------- | ---------- | ----------------- | -------------------------------- | ------------------------ | -------- | ----------- |
| 1   | W1 — Bug 107: the clinic's time zone                                                          | structural | —                 | `fe-locale-formatting`           | A-2                      | Claude   | in progress |
| 2   | W2 — Bug 162 (+ the walk-in's doctor for 156): the walk-in's branch and doctor                | structural | —                 | `fe-code-structure`              | A-6                      | Claude   | in progress |
| 3   | W3 — Bugs 114, 118, 156, 105, 203: the booking form keeps what is true                        | structural | —                 | `fe-http-forms-errors`           | A-1, A-3, A-4, A-5, A-12 | Claude   | in progress |
| 4   | W4 — Bugs 199, 201, 202, 198: default doctor, branch picker, doctors and treatments by branch | structural | 2, 3, server 1, 2 | `shadcn`, `fe-http-forms-errors` | A-7, A-8, A-9, A-10      | Claude   | in progress |
| 5   | W5 — Bug 202: taking a doctor off a branch says their upcoming visits                         | structural | server 3          | `fe-i18n-constants`              | A-11                     | Claude   | in progress |
| 6   | Limit tests, reviews, gates, the running app                                                  | verify     | 1–5               | `fe-kickoff-iteration` › Close   | A-1 – A-13               | Claude   | in progress |
