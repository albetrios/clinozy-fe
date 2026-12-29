# fix-medicine-stock-returns-2026-12-29-kqul — as built

What was actually built, ledger row by ledger row, against the approved plan in
[`KICKOFF.md`](KICKOFF.md). Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                                         | Actually built                                                                                                                             | Difference                                      | Why               | Decision                      | Commit    | Reviewed                                                 |
| --- | ---------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- | ----------------- | ----------------------------- | --------- | -------------------------------------------------------- |
| #1  | L-1        | Bug 7: a suggested rate follows the GST switch                  | `SuggestedRate`, `switchedLines`, `lineAtGst`: a filled-in rate keeps its cost when the switch or the GST percent moves; a typed one stays | the percent too                                 | a review finding  | [D3](plans/decisions.md)      | `4706af1` | 2026-12-29 · two rounds of review agents · the user's go |
| #2  | L-2        | Bug 10: packs and loose units in Credits and the medicine lists | `useMedicineUnits` in the Packs column, its fold and export, the medicine lists and the low stock chips                                    | —                                               | —                 | [D8](plans/decisions.md)      | `4f87415` | 2026-12-29 · two rounds of review agents · the user's go |
| #3  | L-3        | Bug 8: GST of an extra item                                     | A GST picker, "18% extra"; the total and the request count it                                                                              | a short line is totalled as the server bills it | a review finding  | [D4](plans/decisions.md)      | `51b4792` | 2026-12-29 · two rounds of review agents · the user's go |
| #4  | L-4        | Bug 9: Reload on Receive goods                                  | `useReceiveForm`, `reloadedForm`; any refusal refreshes the order                                                                          | —                                               | —                 | [D5](plans/decisions.md)      | `662778c` | 2026-12-29 · two rounds of review agents · the user's go |
| #5  | L-5        | Bug 6: the return form prices, asks and reloads                 | As planned; the units' share of the pack's price, rounded once; a failed supplier list says so with Retry                                  | exact in tablets                                | the user's answer | [D6, D7](plans/decisions.md)  | `5bc0116` | 2026-12-29 · two rounds of review agents · the user's go |
| #6  | L-6        | Tests, docs, reviews, gates, close                              | Two rounds of review; the live run at 1440px and 375px; the minimum version set to the next release                                        | the must-have update                            | clinozy-be MS20   | [D2, D10](plans/decisions.md) | `6c22ec4` | 2026-12-29 · two rounds of review agents · the user's go |

Every website test passes (12,641), and the 11 room pictures match; the new tests of the return form (17 of 22) and of Receive goods (19) fail on the
code before.

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** the must-have update (D10)
- **Follow-ups for the next iteration:** —

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
| —    | —           | —        | —               | —        |
