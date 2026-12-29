# KICKOFF — fix-printed-doses-and-dates-2026-12-29-pmzw

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------- |
| Iteration     | `fix-printed-doses-and-dates-2026-12-29-pmzw`                                                   |
| Mode          | initial — from scratch                                                                          |
| Baseline      | `none`                                                                                          |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                    |
| Intake hash   | `e78a3d0f9a8d` (gate passed 2026-12-29)                                                         |
| Schema-routes | — (brief from scratch)                                                                          |
| Sources       | `intake-files/BRIEF.md`; the current code; the server's contract                                |
| Date          | 2026-12-29                                                                                      |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                     |
| Sibling       | clinozy-be `iterations/fix-printed-doses-and-dates-2026-12-29-pmzw/` — it owns the API contract |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): D1–D14.

## 3. Foundation

No token, shell or icon change. The region English starts with, the paper's one style and the date format are shared pieces
every room reads; an older note's days get one reader (`src/shared/api/app/rx-days.ts`).

## 4. Unit map

| Unit                                                                  | Change                                                    | Bugs           |
| --------------------------------------------------------------------- | --------------------------------------------------------- | -------------- |
| `src/shared/components/PrintTemplate/`                                | one style for every paper; the dose, the days, the footer | 41, 44, 47, 48 |
| `src/lib/i18n/`, `useLocaleStore`, `useAppClock`, `DateTimePrefsCard` | India first; the format reaches every full date           | 47, 49         |
| `DataTable` export and every exported table's columns                 | full dates                                                | 42             |
| `prescriptions/components/PrescriptionDrawer/`                        | days as a number; tubes; refused parts in words           | 43, 48, 50     |
| `src/shared/api/app/prescriptions-*.ts`, `rx-days.ts`                 | the contract; older notes                                 | 44, 48, 50     |
| `src/shared/tenancy/`, `PatientPrescriptionsPage.tsx`                 | a lost right re-reads in place                            | 45             |
| `src/shared/hooks/useLeads/`, `notification-contracts.ts`             | true words; the new notice's kind                         | 46             |

## 5. State management map

Every record stays in TanStack Query and every draft in its form. The saved language and formats move to their next version.

## 6. Build notes

- New words in eleven languages, through `fe-i18n-constants`.
- The server's half merges first; an old tab of the website keeps working against it.

## 7. Deviations

"Days are the first part of the note" (change-prescription-writing D3) and the "· notified" of the first design's lead bar end here.

## 8. Verification

`BRIEF.md` A-1 – A-10: a failing test first for each; one test for each situation of the brief's Rules; the static gates and
the tests the change reaches; the bugs' own steps in the browser against the running server.

## 9. The route — the ordered ledger

| #   | Work item                                 | Kind       | Depends on          | Skill/driver                                 | Acceptance      | Assignee | Status |
| --- | ----------------------------------------- | ---------- | ------------------- | -------------------------------------------- | --------------- | -------- | ------ |
| P-1 | Papers, region, date format (41, 47, 49)  | structural | —                   | fe-locale-formatting, fe-locale-preferences  | A-1, A-7, A-9   | Claude   | done   |
| P-2 | A lost right keeps the form (45)          | structural | —                   | fe-resilient-interactions                    | A-5             | Claude   | done   |
| P-3 | Dates in exported files (42)              | structural | P-2                 | fe-test-generation                           | A-2             | Claude   | done   |
| P-4 | Prescription lines (43, 48, 50)           | structural | the server's days   | fe-http-forms-errors, fe-i18n-constants      | A-3, A-8, A-10  | Claude   | done   |
| P-5 | The footer and the lead's notice (44, 46) | structural | the server's routes | fe-i18n-constants                            | A-4, A-6        | Claude   | done   |
| P-6 | Live replay, reviews, docs, gates, close  | gate       | P-1 – P-5           | fe-before-commit-guard, fe-kickoff-iteration | every criterion | Claude   | done   |
