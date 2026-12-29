# fix-lane-five-edge-cases-2026-12-29-yrxc — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                                     | Actually built                                                                                                                                                                                                               | Difference                                                                                   | Why                       | Decision                                | Commit               |
| --- | ---------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------- | -------------------- |
| #1  | 1          | Bugs 51, 52, 54: what can be sold, and at which discount    | `medicineStockParts` is the one count of sellable, expired and near-expiry units; every list, picker, drawer and quick line reads it. A sale's lines follow the packs until a discount is typed; an unreadable maker is none | every line of one medicine takes one answer; the list sorts by what it shows                 | the review                | [D2, D5, D12, D16](plans/decisions.md)  | `69863d4`, `7df6847` |
| #2  | 2          | Bugs 90, 92: the quick lines                                | Figures take commas in all four quick lines, "@…" is never part of a new name, and Enter waits for the list                                                                                                                  | a strength with commas ("60,000") stays in the name; a waiting Enter adds only a clear match | the review                | [D8, D9, D13 – D15](plans/decisions.md) | `69863d4`, `7df6847` |
| #3  | 3          | Bugs 86, 64, 7: the sale table, the limits, the locked line | The pack note sits under the stepper; 160 and 20 letters; the footer names a closed day or a locked record in six drawers                                                                                                    | one drawer more than counted: treatments                                                     | the audit of every caller | [D6, D7](plans/decisions.md)            | `69863d4`            |
| #4  | 4          | Replay every criterion on the running app                   | Done at 1440 and 375 px, the quantity at eight widths, with a slow list, a failed one and a closed day                                                                                                                       | —                                                                                            | —                         | —                                       | —                    |
| #5  | 5          | Review agents and the Close gates                           | One adversarial review; `pnpm health` and SonarQube green                                                                                                                                                                    | —                                                                                            | —                         | —                                       | the closing commits  |

## Verification

The evidence of each criterion is in clinozy-be's `plans/acceptance.md` of the same iteration (A-1 – A-16).

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Review

One adversarial review of `69863d4`: no critical finding; four majors (a typed discount overwritten, two lines of one
medicine billed by paise off, "60,000" in a name read as a quantity, expired packs unnamed in prescriptions and orders)
and ten minors, fixed with tests in `7df6847` or decided in [D12 – D16](plans/decisions.md).

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** D12 – D16
- **Follow-ups for the next iteration:** bug 66 (packs of one medicine with different MRPs), kept out by the user's word

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
| —    | —           | —        | —               | —        |
