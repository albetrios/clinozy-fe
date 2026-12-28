# fix-lane-one-edge-cases-2026-12-28-vyuz — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-28.

## Rows

| #   | Ledger row | Planned                   | Actually built                                                                                                                                                                                                                                                                             | Difference                           | Why                                                                  | Decision                         | Commit                  | Reviewed                                    |
| --- | ---------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ | -------------------------------------------------------------------- | -------------------------------- | ----------------------- | ------------------------------------------- |
| #1  | L-1        | The lock and its words    | `ledgerEntryLock` locks an open day's undone entry; `ledger.undoneEntry` in eleven languages. In the browser at 1440px and 375px against the running server: no Edit or Delete, a click and the edit address both say "PAY-80 was already undone · delete its reversal first to change it" | a closed day keeps "Day closed"      | the day is reopened first                                            | [D2, D3, D7](plans/decisions.md) | `de4a91e`, review fixes | 2026-12-28 · review agent · standing answer |
| #2  | L-2        | The refused delete        | `already_reversed` in `PaymentDeleteConfirm`, in the same words; a delete drops the other entries' closed reads                                                                                                                                                                            | the second half was a review finding | a cached read kept refusing the entry after its reversal was deleted | [D4, D8](plans/decisions.md)     | `de4a91e`, review fixes | 2026-12-28 · review agent · standing answer |
| #3  | L-3        | Tests, docs, gates, close | tests for the lock, the row's actions, the refused delete and the dropped reads; three overviews; the static gates and the full unit suite                                                                                                                                                 | —                                    | —                                                                    | —                                | the closing commits     | 2026-12-28 · standing answer                |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** the dropped reads (D8)
- **Follow-ups for the next iteration:** —

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
| —    | —           | —        | —               | —        |
