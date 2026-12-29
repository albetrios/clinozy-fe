# fix-lane-six-edge-cases-2026-12-29-ddez — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                       | Actually built                                                                                                                                                          | Difference                                                        | Why                            |
| --- | ---------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------ |
| #1  | L-1        | The task's note is asked about before it goes | Every exit, link and snooze asks; an outcome saves the note; an outcome that only snoozes asks too; the note is read-only while a write runs                            | the snoozing outcomes, the read-only note                         | the review (D10, D11)          |
| #2  | L-2        | A hidden reason says so                       | "Hidden for your role" in the list, the drawer, Today's queue and the patient's Feedback                                                                                | a check-in whose words are hidden could not be opened at all      | found by the live replay (D13) |
| #3  | L-3        | An inactive doctor in the appointment form    | The doctor is named as not active, no times are offered, a new time, day or length asks for another                                                                     | the length; the message is tied to the button for a screen reader | the review (D12)               |
| #4  | L-4        | The undo's status and the link's date         | As planned                                                                                                                                                              | —                                                                 | —                              |
| #5  | L-5        | Live replay, reviews, docs, gates, close      | Every bug's steps in the browser against the running server, the note's at 375px and 1440px; one adversarial review: one major finding, four minor and a nit, all fixed | —                                                                 | —                              |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Review

Every row reviewed 2026-12-29 by the review agent, on the standing answer: `c041b63`; the review's fixes in `0387feb`, the live
replay's in `3d16ce8`.

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** D10–D13
- **Follow-ups for the next iteration:** —

## Standing deviations

| Item                | Design says                | Built as                 | Since iteration | Decision |
| ------------------- | -------------------------- | ------------------------ | --------------- | -------- |
| Task drawer's exits | close at once (`tasks.md`) | ask once a note is typed | this one        | D2, D4   |
