# KICKOFF — fix-lane-ten-edge-cases-2026-12-29-ysop

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------- |
| Iteration     | `fix-lane-ten-edge-cases-2026-12-29-ysop`                                                   |
| Mode          | initial — from scratch                                                                      |
| Baseline      | `none`                                                                                      |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                |
| Intake hash   | `4725642a3023` (gate passed 2026-12-29)                                                     |
| Schema-routes | — (brief from scratch)                                                                      |
| Sources       | `intake-files/BRIEF.md`; the current code; the server's contract                            |
| Date          | 2026-12-29                                                                                  |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                 |
| Sibling       | clinozy-be `iterations/fix-lane-ten-edge-cases-2026-12-29-ysop/` — it owns the API contract |

Bugs 13, 14 and 15 are the server's alone; nothing of them is planned here.

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): LT1–LT14.

## 3. Foundation

No token, shell or icon change. New shared pieces: one reading of the preference rows as the category × channel grid
(`src/shared/api/notification-contracts.ts`), the browser's permission as a live value (`useDesktopPermission`), one hook
that raises desktop messages (`useDesktopNotifications`), and an inline error that brings itself into view (`FormError`).

## 4. Unit map

| Unit                                                                                                              | Change                                                                                         | Bugs    |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------- |
| `src/shared/api/notification-contracts.ts`, `notifications-api.ts`, `notification-query-keys.ts`                  | the full matrix, what is saved and locked, only choices are written; keyed by the organization | 41      |
| `SettingsModal/account/AccountNotificationsPanel.tsx`                                                             | real state, locked switches with their reason, Desktop per browser                             | 41, 42  |
| `src/shared/notifications/desktop.ts`, `useDesktopPermission/`, `useDesktopNotifications/`, `NotificationCenter/` | a new notice shows a desktop message and opens from it                                         | 42      |
| `src/shared/forms/FormError/`, `DrawerField/`                                                                     | an error is shown where the person is looking                                                  | 100     |
| `SettingsModal/organization/ApiKeyCreateDialog.tsx`, `WebhookFormDialog.tsx`                                      | the reason beside its field, again on every press                                              | 16, 100 |
| `src/shared/api/billing-api.ts`, `useSubscription/`, `AccountBillingPanel.tsx`, `BillingPlanComparison/`          | a plan that may not be read is not "Free"                                                      | 98      |

## 5. State management map

Preferences, notices and the subscription stay in TanStack Query. The browser's permission is read from the browser.
No store, URL or route change.

## 6. Build notes

- The two repositories deploy separately: a server without the new fields still reads right.
- New words in eleven languages, through `fe-i18n-constants`.
- Tests stub the API at the contract.

## 7. Deviations

None planned.

## 8. Verification

`BRIEF.md` A-6 – A-12: tests for each; the static gates and the tests the change reaches; the bugs' own steps in the
browser at 1280 and 390 wide against the running server.

## 9. The route — the ordered ledger

| #   | Work item                                                          | Kind       | Depends on | Skill/driver                                  | Acceptance      | Assignee | Status |
| --- | ------------------------------------------------------------------ | ---------- | ---------- | --------------------------------------------- | --------------- | -------- | ------ |
| L-1 | The API key and webhook forms say what is wrong, in view (16, 100) | structural | —          | fe-http-forms-errors, fe-i18n-constants       | A-6, A-12       | Claude   | open   |
| L-2 | The plan staff may not read (98)                                   | structural | —          | fe-i18n-constants                             | A-11            | Claude   | open   |
| L-3 | The switches show what is really sent (41)                         | structural | —          | fe-i18n-constants, fe-resilient-interactions  | A-7, A-8, A-10  | Claude   | open   |
| L-4 | Desktop messages arrive (42)                                       | structural | L-3        | fe-resilient-interactions, fe-test-generation | A-9, A-10       | Claude   | open   |
| L-5 | Live replay, reviews, docs, gates, close                           | gate       | L-1 – L-4  | fe-before-commit-guard, fe-kickoff-iteration  | every criterion | Claude   | open   |
