# fix-lane-two-edge-cases-2026-12-28-cacl — as built

What was actually built, ledger row by ledger row, against the approved plan in
[`KICKOFF.md`](KICKOFF.md). Started 2026-12-28.

## Rows

| #   | Ledger row | Planned                           | Actually built                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --- | ---------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1  | 1          | Bugs 68 and 4                     | New `useSaveAttempt` holds one save of one form: its state, its failure toast and what a second failure may say. `useDrawerSave`, the appointment form and the lead drawers share it, so an old Retry goes with the next save, a success or the form. `useAppMutation` takes `oneRecord`: a failed attempt's idempotency key is kept for the next attempt of that form whatever the values, and `422 idempotency_key_reuse` reads "Already saved". About 30 create forms opted in. Commits 03f2a06, f718473, 03de1d6, 19f6d75, f95ce2e |
| #2  | 2          | Bugs 70 and 76                    | Mutations run with `networkMode: 'always'`, and a request that never left is named (`REQUEST_NOT_SENT`), so an offline save fails at once. The drawer holds Back and Forward while a save runs and asks before the tab closes; the command palette stays shut meanwhile. A write's deadline covers its body too. The fetch client stops retrying while offline, and a read a save waits on goes through `readNow`, so nothing waits on a paused read (D14). Commits 03f2a06, f718473                                                   |
| #3  | 3          | Bug 72                            | `409 record_changed` marks the cached record old and offers Reload, in `useAppMutation` and in every drawer that holds a form (`useEditingRecord`). Branches read their branch and team again before the team is written, find out whether a lost team write landed, and keep invited and paused people (D11, D15, D18). Commits 03f2a06, f718473                                                                                                                                                                                      |
| #4  | 4          | Bugs 73 and 32                    | `use-appointment-save` remembers the part that landed and retries only the rest. A moved Confirmed visit offers Confirmed again, and only a picked Confirmed is sent. Commits 03f2a06, f718473                                                                                                                                                                                                                                                                                                                                         |
| #5  | 5          | Bugs 69, 36 and 78                | New appointment tells the drawer it is dirty, a person half typed in the quick add included; the Connected lead and patient file chips ask first. Cancel visit shows only where the server allows it. The visit steps wrap two by two in a narrow form and never cut a word. Commits 03f2a06, f718473                                                                                                                                                                                                                                  |
| #6  | 6          | Replay on the running app         | clinozy-be, the website and the demo clinic up locally; Playwright scripts with dropped, slowed, refused and offline requests. All ten bugs replayed on their brief steps and variants, and again after the review fixes. The visit steps measured from 320 to 1440 px in 11 languages: no word cut                                                                                                                                                                                                                                    |
| #7  | 7          | Review agents and the Close gates | Five read-only reviews over the commits; every critical, major and minor finding fixed at its cause, each behaviour with a test (D9 – D18). Close gates: running, recorded when the iteration closes                                                                                                                                                                                                                                                                                                                                   |

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** a branch's team write keeps invited and paused people (D15); a receipt
  waits for a patient's open invoices (D17); `notify` shows a dismissed toast id again (D13). Each
  came up in review, in code this fix changes.
- **Follow-ups for the next iteration:** editing a role's permissions still has no stale check (the
  last save wins; clinozy-be takes no version there). A branch's team write takes no version
  either, so two people saving the same branch's team in the same instant can still cross.

## Standing deviations

From scratch there is no Baseline list to carry. Where the build differs from the design:

| Item                                       | Design says     | Built as                                                                  | Since          | Decision |
| ------------------------------------------ | --------------- | ------------------------------------------------------------------------- | -------------- | -------- |
| Visit status steps in the appointment form | four in one row | two rows of two while the form is narrower than 32rem, then four in a row | this iteration | D7       |
