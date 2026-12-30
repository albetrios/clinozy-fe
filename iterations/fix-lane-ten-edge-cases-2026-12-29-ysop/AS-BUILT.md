# fix-lane-ten-edge-cases-2026-12-29-ysop — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                                  | Actually built                                                                                                                                                                                                                             | Difference                                                        | Why                                                                     | Decision                | Commit               | Reviewed                        |
| --- | ---------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------- | -------------------- | ------------------------------- |
| #1  | L-1        | The API key and webhook forms say what is wrong, in view | `useFormProblem` (the reason beside its field, the focus there on every press), `DrawerFieldError` above a long list, `FormError` brings itself into view for every form that uses it; the name's 255 characters; no toast over the reason | the webhook form's messages are translated; one place per refusal | they moved beside their fields                                          | LT11, LT12, LT17, LT18  | `07ce676`, `694c089` | 2026-12-29 · Claude · `bc9785c` |
| #2  | L-2        | The plan staff may not read                              | three readings: the plan, Free in a personal workspace, "Only people with billing access…"; a refused read is thrown on; nothing until the permissions are known                                                                           | a plan change no longer starts from a refused read                | it took a refusal for "no subscription"                                 | LT13, LT16              | `e57ab92`            | 2026-12-29 · Claude · `e57ab92` |
| #3  | L-3        | The switches show what is really sent                    | the server's answer per clinic, only choices saved, held switches with their reason under the grid, Desktop per browser and only with In-app                                                                                               | a locked row is never sent                                        | its state is not the person's choice                                    | LT3–LT5, LT8–LT10, LT15 | `80a1cf8`, `694c089` | 2026-12-29 · Claude · `8269bbf` |
| #4  | L-4        | Desktop messages arrive                                  | `useDesktopNotifications` in the bell: the newest notices every half minute, in the background too; one message per new unread notice; a click opens it; a Web Lock tells the other tabs that one is looked at                             | —                                                                 | —                                                                       | LT6, LT7                | `3e493e3`            | 2026-12-29 · Claude · `8269bbf` |
| #5  | L-5        | Live replay, reviews, docs, gates, close                 | every bug's steps in the browser at 1280 and 390 wide; one independent review: one major, four minor and one nit, all fixed with a test that failed first, and replayed; the gates below                                                   | the review's fixes touch core/http and the preferences save       | a save and an older read could cross; one session is shared by all tabs | LT19–LT23               | `8269bbf`            | 2026-12-29 · Claude · `8269bbf` |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Verification

- **Live replay** (2026-12-29, website :5173 against the server half on :3000, a new clinic per run) at 1280 and 390 wide:
  all 85 permissions saved in one key; every refused press of the API key and webhook forms leaves its reason on
  screen; a front desk in a paying clinic reads the billing line and no "Current plan"; a new clinic's owner sees Email
  and In-app on and Desktop off; one desktop message for a new notice while another window is used, none while looking,
  none for the older notice, and its click opens Settings › Members; Team activity off adds nothing to the bell.
- **Two tabs:** no message while either is looked at, one when neither is.
- **The review's cases again:** a read that lands after a save changes nothing; two clinics in two tabs make one quiet
  401 in 130 seconds and no refresh or switch; two background tabs of one clinic show a notice once; a person who leaves
  from inside a frame gets the message.
- **Gates** on `ab3406c` (the latest `main` merged in): the full suite (13,325 tests), lint, types, the static gates and SonarQube (0 issues) green.
- **Budgets,** built as CI builds: entry 249.88 kB of 250, CSS 36.17 kB of 36.2 (with the latest `main`).

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** —
- **Follow-ups for the next iteration:** messages while the app is closed or signed out need a push service (LT22)

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
