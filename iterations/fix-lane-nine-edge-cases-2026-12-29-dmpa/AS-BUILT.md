# fix-lane-nine-edge-cases-2026-12-29-dmpa — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                              | Actually built                                                                                                                                                                                                                                          | Difference                                                             | Why                                 | Decision                           | Commit                            | Reviewed                                    |
| --- | ---------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------- | ---------------------------------- | --------------------------------- | ------------------------------------------- |
| #1  | 1          | Bugs 47, 49: plain words, in the chosen language     | `resolveForeignError` is the one place that keeps a browser's or a library's words off the screen, read by both error mappers; `authFetch` reports no answer as status 0 and a gateway's page as its status; sign-in requests carry the page's language | the body of an answer has the deadline too                             | half an answer hung the button      | [D9, D11](plans/decisions.md)      | `6c9e316`, `ddd7645b`, `f0eae1c3` | 2026-12-29 · review agent · standing answer |
| #2  | 2          | Bug 44: a safety check that cannot load              | The token holder also holds the failure; the pressed button says it and tries again                                                                                                                                                                     | the email bar and the two-step screen too                              | the same cause                      | [D6, D7](plans/decisions.md)       | `6c9e316`, `ddd7645b`             | 2026-12-29 · review agent · standing answer |
| #3  | 3          | Bugs 40, 43: two-step sign-in and the recovery codes | A spent ticket goes back to `/login` with its line, handed over in memory; the codes hold Esc, ×, the backdrop and Back, and leaving the page asks                                                                                                      | "Session expired" no longer flashes on the way out                     | seen while building                 | [D2 – D5](plans/decisions.md)      | `6c9e316`, `ddd7645b`             | 2026-12-29 · review agent · standing answer |
| #4  | 4          | Bugs 46, 48: the welcome screens                     | The name and the address say what is wrong at their box; the finish reads the clinics afresh and takes turns between tabs                                                                                                                               | the whole finish takes turns, and `auth-api.ts` renews a retired token | the live replay of two tabs at once | [D8, D10, D15](plans/decisions.md) | `6c9e316`, `5f2cf7c`, `ddd7645b`  | 2026-12-29 · review agent · standing answer |
| #5  | 5          | Bugs 45, 99: the profile form                        | As planned                                                                                                                                                                                                                                              | —                                                                      | —                                   | [D12](plans/decisions.md)          | `6c9e316`, `ddd7645b`             | 2026-12-29 · review agent · standing answer |
| #6  | 6          | Replay every criterion on the running app            | Done at 1440 px, and on a phone's 375 px for bugs 40, 43 and 46                                                                                                                                                                                         | —                                                                      | —                                   | —                                  | —                                 | 2026-12-29 · review agent · standing answer |
| #7  | 7          | Review agents and the Close gates                    | One adversarial review; `pnpm health` and SonarQube green                                                                                                                                                                                               | —                                                                      | —                                   | —                                  | the closing commits               | 2026-12-29 · review agent · standing answer |

## Verification

The evidence of each criterion is in clinozy-be's `plans/acceptance.md` of the same iteration (A-1 – A-15).

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Review

Two adversarial reviews. The first: no critical finding, one major (the email bar's button, D16) and seven minors (D17 – D19). The second: three minors and a nit (D20). All fixed with tests.

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** D15 – D20
- **Follow-ups for the next iteration:** —

## Standing deviations

| Item                                      | Design says                  | Built as                   | Since iteration | Decision |
| ----------------------------------------- | ---------------------------- | -------------------------- | --------------- | -------- |
| The recovery codes of the two-step set-up | closes at once (launch D142) | held until ticked as saved | this one        | D5       |
