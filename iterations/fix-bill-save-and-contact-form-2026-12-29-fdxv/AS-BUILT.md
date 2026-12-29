# fix-bill-save-and-contact-form-2026-12-29-fdxv — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row                                                                     | Planned                                               | Actually built                                                                                                                                                                                    | Difference                                                                                                                                | Why                                                                              | Decision | Commit  |
| --- | ------------------------------------------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------- | ------- |
| #1  | L-1 — Bug 11: an incomplete number stops Done; a saved number is never dropped | The check in the shared editor; a saved landline kept | `contactProblemsOf` marks every bad row and opens its step; `contactNumberOf` keeps a saved number while untouched; `contactFieldsOf` leaves nothing out; the booking form's name edit. 545 tests | Done asks for the first name and the main number in New lead too; a name edit in the booking form keeps a main number a colleague changed | "Create lead" needs both anyway; the old number would have gone back over theirs | D3, D4   | 7d25825 |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** —
- **Follow-ups for the next iteration:** —

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
| —    | —           | —        | —               | —        |
