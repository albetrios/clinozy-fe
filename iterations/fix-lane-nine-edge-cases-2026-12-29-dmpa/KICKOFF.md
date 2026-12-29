# fix-lane-nine-edge-cases-2026-12-29-dmpa — kickoff

## 1. Header

- **Iteration:** fix-lane-nine-edge-cases-2026-12-29-dmpa · **Mode:** initial (from scratch) · **Baseline:** none · **Date:** 2026-12-29
- **Sources:** [`intake-files/BRIEF.md`](intake-files/BRIEF.md) (Intake mode brief, hash `d1ccb864b017`), the current code, clinozy-be's `plans/routes-final.md` of the same iteration
- **Skills:** planned by fe-iteration-planning, built by fe-kickoff-iteration

### Coverage and reconciliation

| Bug | Brief says                                          | Code today (file)                                                      | Verdict                               |
| --- | --------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------- |
| 40  | a wrong code asks for another that can never work   | `MfaForm.tsx` keeps the form on a spent ticket                         | real, for every answer that spends it |
| 43  | the only sight of the codes closes on Esc           | `AccountSecurityPanel.tsx` gives the drawer an unguarded close         | real, browser Back too                |
| 44  | the button spins for two minutes, then says nothing | `InvisibleTurnstile.tsx` swallows the load failure                     | real, and three more ways to it       |
| 45  | spaces pass as a name                               | `ProfileForm/contracts.ts` has no trim                                 | real                                  |
| 46  | computer text for a long name                       | `WorkspaceStep.tsx` has no limit; the mapper prints a validation error | real                                  |
| 47  | the browser's own words                             | `map-frontend-error.ts` prints any error's message                     | real, in both mappers                 |
| 48  | two tabs make two clinics                           | `OnboardingPage.tsx` decides from the list this tab loaded             | real                                  |
| 49  | English in a Hindi page                             | `auth-api.ts` sends no language; the reason was missing                | real                                  |
| 99  | Save says nothing                                   | `ProfileForm.tsx` never gets the field's error                         | real                                  |

## 2. Locked decisions

See [`plans/decisions.md`](plans/decisions.md) D1–D14.

## 3. Foundation

No token, shell, store or icon change.

## 4. Route / island map

n/a — no route changes.

## 5. State management map

Unchanged. The safety check's failure joins its token in the same small holder.

## 6. Per-screen build notes

- **Errors** (fe-http-forms-errors, fe-i18n-constants): one place turns "no answer" and foreign words into the app's.
- **Sign in, two-step** (fe-http-forms-errors, web-design-guidelines): messages in the red box, focus back in the field.
- **Welcome screens, Profile** (fe-http-forms-errors): the message at the box it is about.
- **Security** (shadcn, web-design-guidelines): the held screen says why, politely to a screen reader.

## 7. Deviations

Launch D142 lets the set-up window close at once; the recovery codes no longer do (D5).

## 8. Verification

The brief's criteria on the running app at 375 and 1440 px, colocated tests per unit, and the static gates.

## 9. The route — the ordered ledger

| #   | Work item                                            | Kind       | Depends on   | Skill/driver                            | Acceptance                   | Assignee | Status      |
| --- | ---------------------------------------------------- | ---------- | ------------ | --------------------------------------- | ---------------------------- | -------- | ----------- |
| 1   | Bugs 47, 49: plain words, in the chosen language     | structural | clinozy-be 2 | fe-http-forms-errors, fe-i18n-constants | A-11, A-12, A-14             | Claude   | not started |
| 2   | Bug 44: a safety check that cannot load              | structural | 1            | fe-resilient-interactions               | A-7, A-8                     | Claude   | not started |
| 3   | Bugs 40, 43: two-step sign-in and the recovery codes | screen     | 1, 2         | web-design-guidelines                   | A-4 – A-6                    | Claude   | not started |
| 4   | Bugs 46, 48: the welcome screens                     | screen     | 1            | fe-http-forms-errors                    | A-10, A-13                   | Claude   | not started |
| 5   | Bugs 45, 99: the profile form                        | screen     | —            | fe-http-forms-errors                    | A-9, A-15                    | Claude   | not started |
| 6   | Replay every criterion on the running app            | verify     | 1 – 5        | fe-playwright-e2e                       | all criteria                 | Claude   | not started |
| 7   | Review agents and the Close gates                    | gate       | 6            | fe-pre-pr-sweep                         | gates green, no open finding | Claude   | not started |
