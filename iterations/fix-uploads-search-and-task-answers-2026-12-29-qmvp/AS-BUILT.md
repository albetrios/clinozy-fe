# fix-uploads-search-and-task-answers-2026-12-29-qmvp — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                                       | Actually built                                                                                                                                                                                                                         | Difference                                                 | Why                                                       | Decision                        | Commit    | Reviewed                                     |
| --- | ---------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------- | ------------------------------- | --------- | -------------------------------------------- |
| #1  | L-1        | Files in the picked order, and an honest message              | One helper adds a file to a report, a review and a payment at its picked place, reads again when somebody else changed the record, and names each write by the version it changes. The report says saved, uploaded, or what is missing | upload fields a member may not file from are left out      | each led to a 403 or dropped the photos                   | UW7–UW9, UW15                   | `8e7afb8` | 2026-12-29 · review agents · standing answer |
| #2  | L-2        | Enter waits for the answer                                    | `useSearchedList` in the contact picker, the searched Picker and Ctrl+K                                                                                                                                                                | a row moved to with the arrow keys is a choice             | the review found the first version lost it with real keys | UW1, UW2, UW12                  | `506fc68` | 2026-12-29 · review agents · standing answer |
| #3  | L-3        | A task closes with its form, or at once when the visit exists | `useTaskFormStart` and `useCloseTaskAfterForm`; the form's address names the task and its answer                                                                                                                                       | the answer completes a close the server's rules made first | the live run                                              | UW3–UW6, UW11, UW13, UW14, UW16 | `47158db` | 2026-12-29 · review agents · standing answer |
| #4  | L-4        | Live replay, reviews, docs, gates, close                      | Every card's steps before and after in the browser; one review; a browser test of the promises only real keys prove                                                                                                                    | —                                                          | —                                                         | UW10                            | `47158db` | 2026-12-29 · review agents · standing answer |

## Verification

- Unit tests beside each change; `tests/e2e/person-search-and-task-answers.e2e.test.ts` in a real browser, seen to fail with the arrow-key fault put back.
- The running app on 2026-12-29 against clinozy-be's branch, before and after: a Therapist's photo and report, the fast Enter typed and pasted, a rebooking closed and saved, "Booked a visit" with and without a visit, five pages with two slowed, and two people adding files to one report at the same moment.

## Review

A later review of clinozy-be's `record_saved` changed one reading here: a task the server closed and a member answered
shows the member's answer (clinozy-be UA17), and "Booked a visit" for a visit booked before says its record is saved.

One adversarial review: one major (UW12) and three minors (UW13, UW14, a kept note Today erased), all fixed with tests.

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** UW11, UW15
- **Follow-ups for the next iteration:** photos of one day show newest first, not as picked: each is its own record and the order is the server's

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
| —    | —           | —        | —               | —        |
