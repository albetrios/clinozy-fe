# KICKOFF — fix-leads-tasks-and-search-2027-01-01-fjry

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Iteration     | `fix-leads-tasks-and-search-2027-01-01-fjry`                                                                                                 |
| Mode          | initial — from scratch                                                                                                                       |
| Baseline      | `none`                                                                                                                                       |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                                                                 |
| Intake hash   | `273c0c051bf7` (gate passed 2027-01-01)                                                                                                      |
| Schema-routes | — (brief from scratch)                                                                                                                       |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's plan                                                                                 |
| Date          | 2027-01-01                                                                                                                                   |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                                                                  |
| Sibling       | clinozy-be, same iteration — it owns the contract: `plans/routes-final.md` (Route review final, 2027-01-01), `route-changes.md` RC-1 – RC-15 |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): LW1–LW14.

## 3. Foundation

No token, shell, icon or route change. The API types (`openapi-types.d.ts`) gain the two lead-team routes, `is_openable` and
the error body's `details`.

## 4. Unit map

| Unit                                                                                                                        | Change                                                                                             | Bugs          |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------- |
| `src/shared/api/app/tasks-api.ts`                                                                                           | `record_saved` for every answer whose record step wrote                                            | 137           |
| `src/locales/*/tasks.json`                                                                                                  | the New task form says "once done"                                                                 | 143           |
| `src/shared/api/app/command-search-api.ts`, `command-search-contracts.ts`                                                   | ask for the people the role may open; read `has_more`                                              | 170           |
| `src/shared/hooks/useCommandSearch/`                                                                                        | the key under the contacts keys; read again on open                                                | 172           |
| `src/shared/components/CommandPalette/` (`app-command-groups.ts`, `command-palette.constants.ts`), `src/locales/*/app.json` | patients only for Write prescription and roles without Leads; "more matches"                       | 170           |
| `src/shared/hooks/useLeads/`, `usePatients/`, `usePayments/`                                                                | every lead, contact and booking write drops the kept search; Undo on a Booked lead sends Follow-up | 172, 167      |
| `src/shared/api/app/leads-api.ts`, `src/shared/hooks/useLeads/`                                                             | add or remove one person; the claim's refusal                                                      | 123, 175      |
| `src/shared/hooks/useAppMutation/`                                                                                          | read again after `lead_held`, `lead_closed`, `lead_open_exists`                                    | 175           |
| `src/shared/errors/HttpError.ts`, `map-frontend-error.ts`, `src/locales/*/errors.json`                                      | read `details`; the holder and the clinic's time; the lead's number                                | 175           |
| `…/leads/LeadsPage.tsx`, `NewLeadDrawer/`, `LeadNextStep/`, `src/locales/*/leads.json`                                      | the team's + and ×; Reopen's "open #48"                                                            | 123, 175      |
| `…/tasks/hooks/useTaskActions/`                                                                                             | "Claim it" shows the refusal and keeps the task                                                    | 168           |
| `src/core/http/openapi-types.d.ts`                                                                                          | the server's new fields and routes                                                                 | 123, 170, 175 |

## 5. State management map

Every record stays in TanStack Query. The command search's key moves under the contacts keys, so a lead, contact or booking
write drops it; it reads again each time the search opens. No new store.

## 6. Build notes

- New words in eleven languages, through `fe-i18n-constants`; times through `useLocaleFormat` in the clinic's clock.
- W3 builds on clinozy-be's S5 (`is_openable`), W4 on S2 (the team routes and `details`); W1 and W2 need no server change.
- Rows run in parallel lanes where the plan allows — W1 and W2 at once, W3 once clinozy-be S5 is done, W4 after W3 and S2 — each built by a sub-agent on its own
  files and reviewed by review sub-agents that did not build it, under the user's go.

## 7. Deviations

None from the brief.

## 8. Verification

`BRIEF.md` A-1, A-3 – A-7, A-9, A-10: unit tests for each, and their steps in the browser against the running server at
1440px and 375px; the static gates and the tests the change reaches. A-2 and A-8 are clinozy-be's.

## 9. The route — the ordered ledger

| #   | Work item                                                                        | Kind       | Depends on         | Skill/driver                                                  | Acceptance                | Assignee | Status  |
| --- | -------------------------------------------------------------------------------- | ---------- | ------------------ | ------------------------------------------------------------- | ------------------------- | -------- | ------- |
| L-1 | W1 — "Retry send" and every answer with a record step keep the person's answer   | structural | —                  | fe-resilient-interactions, fe-test-generation                 | A-3                       | Claude   | planned |
| L-2 | W2 — the New task form's words are true                                          | structural | —                  | fe-i18n-constants                                             | A-4                       | Claude   | planned |
| L-3 | W3 — search finds every person the role may open, at once; Undo on a Booked lead | structural | clinozy-be S5      | fe-resilient-interactions, fe-i18n-constants                  | A-5, A-7, A-9             | Claude   | planned |
| L-4 | W4 — one person on a lead's team; refusals that speak plainly; "Claim it"        | structural | L-3, clinozy-be S2 | fe-http-forms-errors, fe-locale-formatting, fe-i18n-constants | A-1, A-6, A-10            | Claude   | planned |
| L-5 | Live replay, reviews, gates, close                                               | gate       | L-1 – L-4          | fe-before-commit-guard, fe-kickoff-iteration                  | A-1, A-3 – A-7, A-9, A-10 | Claude   | planned |
