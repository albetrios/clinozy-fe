# KICKOFF — fix-bill-save-and-contact-form-2026-12-29-fdxv

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------- |
| Iteration     | `fix-bill-save-and-contact-form-2026-12-29-fdxv`                                                  |
| Mode          | initial — from scratch                                                                            |
| Baseline      | `none`                                                                                            |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                      |
| Intake hash   | `d961f60ec272` (gate passed 2026-12-29)                                                           |
| Schema-routes | — (brief from scratch)                                                                            |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's `plans/routes-final.md`                   |
| Date          | 2026-12-29                                                                                        |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                       |
| Sibling       | clinozy-be `iterations/fix-bill-save-and-contact-form-2026-12-29-fdxv/` — the contract (BF1–BF13) |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): D1 scope · D2 allowed words · D3 one check ·
D4 saved numbers · D5 how a save fails · D6 a colleague's change · D7 words in the box · D8 push policy · D9 approved.

## 3. Foundation

No token, shell, store or icon change.

## 4. Route / island map

| Unit                                | Change                                                                              |
| ----------------------------------- | ----------------------------------------------------------------------------------- |
| `src/shared/forms/ContactEditor/`   | the check, its messages, the save state, the preference rule, the join of two edits |
| `leads/components/LeadDrawer/`      | Edit contact saves, then closes                                                     |
| `leads/components/NewLeadDrawer/`   | the same check; Done still only goes back                                           |
| `src/shared/forms/AppointmentForm/` | a saved landline survives a name edit                                               |
| `src/locales/*/`                    | the new messages, eleven languages                                                  |

## 5. State management map

The editor's draft stays local state; the contact it opened on is held with it. No store, query or URL change.

## 6. Per-screen build notes

- Done order: words in the preference box → the first name → every number → the save. The first problem opens its step.
- While saving, every way out waits, as in the other record drawers.
- The error sits under its number, linked to the field; correcting the number clears it.

## 7. Deviations

None.

## 8. Verification

By `BRIEF.md`: unit tests for each rule and each failure, then every bug's steps in the browser at 375px and 1440px
against the running server, two people saving at once included; the static gates and the tests the change reaches.

## 9. The route — the ordered ledger

| #   | Work item                                                                | Kind       | Depends on                | Skill/driver                                    | Acceptance | Assignee | Status |
| --- | ------------------------------------------------------------------------ | ---------- | ------------------------- | ----------------------------------------------- | ---------- | -------- | ------ |
| L-1 | Bug 11: an incomplete number stops Done; a saved number is never dropped | structural | —                         | fe-http-forms-errors, fe-i18n-constants         | A-8, A-9   | Claude   | done   |
| L-2 | Bug 14: save, then close; keep the typing; join a colleague's change     | structural | L-1                       | fe-http-forms-errors, fe-resilient-interactions | A-10, A-11 | Claude   | done   |
| L-3 | Bug 15: a preference is kept whole or refused                            | structural | L-1, clinozy-be 3         | fe-i18n-constants                               | A-12, A-13 | Claude   | done   |
| L-4 | Bugs 12, 13 on the screens; review, docs, gates, close                   | verify     | L-1 – L-3, clinozy-be 1–4 | fe-test-generation, fe-before-commit-guard      | A-1 – A-13 | Claude   | done   |
