# fix-lane-seven-edge-cases-2026-12-29-pqqe — as built

What was actually built, ledger row by ledger row, against the approved plan in
[`KICKOFF.md`](KICKOFF.md). Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                           | Actually built                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ---------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1  | 1          | Bug 29                            | `useBranchFilter` is the one reader of the header's choice for a list: only open branches, and none asked before they are known. Every room reads it; `branch-filter.policy.test.ts` holds them to it (D13, D26). Commits 0ba4536, the review fixes                                                                                                                                                                                                        |
| #2  | 2          | Bugs 75 and 97                    | One `LoadFailure` for every read with nothing to show, drawn by `RetryError` in the rows' place; a refusal says "This page isn’t open to your role" and offers no retry. Every room, every section of the patient file, the pickers (D17). The query layer repeats nothing the fetch client answered: a failure is said in ~7 s, not ~27 s (D21, D27). A link to a room the member may not open says so where they land. Commits 0ba4536, the review fixes |
| #3  | 3          | Bug 83                            | `useDialogRouteRecord` answers `failure`, and every record drawer draws it, with "Try again" and Save hidden; a payment's and a pending's link open a drawer too. The reason, its button and the focus stay while it is read again (D23). Commits 0ba4536, the review fixes                                                                                                                                                                                |
| #4  | 4          | Bug 35                            | The branch and its team go in one `PATCH` (`membership_ids`); a refused save changes nothing. Commit 0ba4536                                                                                                                                                                                                                                                                                                                                               |
| #5  | 5          | Bug 30                            | "Adajan has 2 coming visits. Move or cancel them first." at Status. Built beyond the plan: the appointment form's Branch field, without which no screen could move a visit (D12). Commits 0ba4536, the review fixes                                                                                                                                                                                                                                        |
| #6  | 6          | Bug 89                            | Save branch takes along the rows typed under Places & days; a half-filled one holds it back, from the footer and from the toast's Retry (D14, D25). Commits 0ba4536, the review fixes                                                                                                                                                                                                                                                                      |
| #7  | 7          | Bug 93                            | The Branches list in its own direction, and the cause behind it: Chromium's name for `match-parent`, folded phone rows, typed fields, "#12" and bill numbers in Arabic, and exported files without the marks (D18 – D20). Commit 0ba4536                                                                                                                                                                                                                   |
| #8  | 8          | Replay on the running app         | Both apps up locally; Playwright scripts at 1440 and 375 px. Results below                                                                                                                                                                                                                                                                                                                                                                                 |
| #9  | 9          | Review agents and the Close gates | Four read-only reviews: correctness, accessibility with words and conventions, security, docs. Two major findings (the prescription drawer closed on "Try again"; the toast's Retry passed a half-typed row), both fixed at the cause with tests, and every minor one (D23 – D29). Close gates on the branch with the latest `main` merged: `pnpm health` (24 checks, the full test suite among them) and `pnpm sonar:scan` (0 issues)                     |

## Acceptance

| Criterion | Result | Evidence                                                                                                                                                                                                            |
| --------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-1       | pass   | live: Agenda, Day, Week (1440, 375), Month, Medical payments; Payments, Tasks, Today with a branch closed before the fix; two of three picked, one closed                                                           |
| A-2       | pass   | clinozy-be's integration suite; live                                                                                                                                                                                |
| A-3       | pass   | live: the sentence at Status, the draft kept; closes once the visits are moved or cancelled                                                                                                                         |
| A-4       | pass   | clinozy-be's integration suite                                                                                                                                                                                      |
| A-5       | pass   | live: front desk and doctor of a branch closed before the fix; a visit moved off it from its form (1440, 375)                                                                                                       |
| A-6       | pass   | live: a taken name leaves team and fields; a good save writes both                                                                                                                                                  |
| A-7       | pass   | live: 12 floor lists and 15 back-office lists with a failed first read, then "Try again"; the patient file's sections by test                                                                                       |
| A-8       | pass   | live: the appointment, lead, user, task, patient file, medical, stock and payment drawers, and cut links; the offering, offer, invoice, review, check-in, prescription, treatment, report and photo drawers by test |
| A-9       | pass   | live: a holiday typed and saved with the branch, a half-filled one held back; a refused row and the toast's Retry by test                                                                                           |
| A-10      | pass   | live: 47 screens in Arabic at 1440 and 375, and the branch form's fields                                                                                                                                            |
| A-11      | pass   | live: a front desk member on Medicines, a doctor on Clinic stock                                                                                                                                                    |

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** the appointment form's Branch field (D12); the pickers' failure (D17); one
  retry budget (D21).
- **Follow-ups for the next iteration:** none.

## Standing deviations

From scratch there is no Baseline list to carry. Where the build differs from the design:

| Item                                         | Design says                  | Built as                                                         | Since          | Decision |
| -------------------------------------------- | ---------------------------- | ---------------------------------------------------------------- | -------------- | -------- |
| A closed branch's label in the branch drawer | "Closed · hidden everywhere" | "Closed · not in pickers"                                        | this iteration | D16      |
| Step 1 of the appointment form               | no Branch                    | Branch on a saved booking, or its copy, with another open branch | this iteration | D12      |
