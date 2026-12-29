# KICKOFF — fix-removals-plan-changes-and-roles-2026-12-29-sbdp

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Iteration     | `fix-removals-plan-changes-and-roles-2026-12-29-sbdp`                                                                                       |
| Mode          | initial — from scratch                                                                                                                      |
| Baseline      | `none`                                                                                                                                      |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                                                                |
| Intake hash   | `32771d1d0864` (gate passed 2026-12-29)                                                                                                     |
| Schema-routes | — (brief from scratch)                                                                                                                      |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's plan                                                                                |
| Date          | 2026-12-29                                                                                                                                  |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                                                                 |
| Sibling       | clinozy-be, same iteration — it owns the contract: `plans/routes-final.md` (Route review final, 2026-12-29), `route-changes.md` RC-1 – RC-6 |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): RW1–RW12.

## 3. Foundation

No token, shell, icon or route change.

## 4. Unit map

| Unit                                                                  | Change                                                          | Bugs       |
| --------------------------------------------------------------------- | --------------------------------------------------------------- | ---------- |
| `src/shared/notify/`, `src/shared/hooks/useDeferredRowRemoval/`       | a removal is sent when its page goes; noted until answered      | 31         |
| `src/shared/tenancy/`, `src/shared/auth/`                             | a switch and a sign-out wait for it; a lost clinic is forgotten | 31, 33     |
| `…/users/components/`, Settings › Members and Roles                   | "Removing …" until it is true; the badge of an invited person   | 31, 39     |
| `AccountMenu`, `PersonChip`, `TeamCard`, `AvatarStack`, `RolesAccess` | the photo; Settings over the page as it is                      | 32, 36     |
| `CommandPalette`                                                      | Settings over the page as it is                                 | 36         |
| `use-role-access-writes.ts`, `useRoles`, `organization-api.ts`        | one tick, one change                                            | 35         |
| Settings › Billing, `useSubscription`, `billing-api.ts`               | received payments, the added card, the unpaid plan              | 37, 38, 40 |

## 5. State management map

Every record stays in TanStack Query. A removal not yet answered is noted on the device by ids only ([RW4](plans/decisions.md)).

## 6. Build notes

- New words in eleven languages, through `fe-i18n-constants`.
- An older server has no one-permission route and no `payment_received`: this website is released after clinozy-be.

## 7. Deviations

None from the brief.

## 8. Verification

`BRIEF.md` A-1 – A-15: unit tests for each, and their steps in the browser against the running server at 1440px and 375px;
the static gates and the tests the change reaches. The limit list is in clinozy-be's `KICKOFF.md` › 10. Payments run against
a local stand-in for Stripe (clinozy-be RP10).

## 9. The route — the ordered ledger

| #   | Work item                                                                         | Kind       | Depends on       | Skill/driver                                                     | Acceptance             | Assignee | Status |
| --- | --------------------------------------------------------------------------------- | ---------- | ---------------- | ---------------------------------------------------------------- | ---------------------- | -------- | ------ |
| L-1 | A removal is always sent, and says so only then (bug 31)                          | structural | —                | fe-resilient-interactions, fe-i18n-constants, fe-test-generation | A-1 – A-5              | Claude   | done   |
| L-2 | The photo everywhere; Settings keeps the page's address (bugs 32, 36)             | structural | —                | fe-test-generation                                               | A-6, A-10              | Claude   | done   |
| L-3 | "Go home" leaves a lost clinic (bug 33)                                           | structural | —                | fe-routing-tenancy, fe-test-generation                           | A-7                    | Claude   | done   |
| L-4 | The badge of an invited person (bug 39)                                           | structural | —                | fe-test-generation                                               | A-13                   | Claude   | done   |
| L-5 | One tick, one permission (bug 35)                                                 | structural | clinozy-be row 1 | fe-http-forms-errors, fe-test-generation                         | A-8, A-9               | Claude   | done   |
| L-6 | Billing keeps up with the payment, the card and the unpaid plan (bugs 37, 38, 40) | structural | clinozy-be row 2 | fe-http-forms-errors, fe-i18n-constants, fe-test-generation      | A-11, A-12, A-14, A-15 | Claude   | done   |
| L-7 | Live replay, reviews, docs, gates, close                                          | gate       | L-1 – L-6        | fe-before-commit-guard, fe-kickoff-iteration                     | A-1 – A-15             | Claude   | done   |
