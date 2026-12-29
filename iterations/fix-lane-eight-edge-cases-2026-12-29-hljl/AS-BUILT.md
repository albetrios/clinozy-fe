# fix-lane-eight-edge-cases-2026-12-29-hljl — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                  | Actually built                                                                                                                                                                                                                                                                                                                                                 | Difference                                                                                                             | Why                                                                              |
| --- | ---------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| #1  | L-1        | Forms that close without asking          | Stock check, Receive goods, the sale return, the expiring return, New lead (a person half-typed in its quick add too), Day close (its recount too), a role, an invite, an API key, a webhook and a new organization ask on every exit; prefills are no edit; a discarded form that stays mounted starts empty                                                  | Day close's days share its page, so the guard gained "only when leaving the page"                                      | a move to another day keeps each day's count                                     |
| #2  | L-2        | Stock used in its measure, said once     | `measure_quantity` as typed, balances with nine decimals, the shown figure is the whole balance, 0 is always a change; `useSaveAttempt` in the Use popover; `useSingleFlight` in the other hand-written flows (task outcomes, the queue, the floor, Collect, near-expiry discount, Day close, copies, plan ideas, credit on bill, a new role, the setup guide) | the popover now says "may already be saved" with Retry when no answer came; Today's queue could write an outcome twice | the same lock carries the same words; its time stamp made two presses two writes |
| #3  | L-3        | The expiry with its full year            | `readExpiryMonth`, `ExpiryCell`, `usePastExpiryQuestion`; `useDrawerSave` `ask`                                                                                                                                                                                                                                                                                | —                                                                                                                      | —                                                                                |
| #4  | L-4        | A sale's returns, to the paisa and at ₹0 | `lineRefunds` over the whole sale; "Nothing to refund"; the Sale view reads Returned                                                                                                                                                                                                                                                                           | the excess of older returns comes off the other lines (D18)                                                            | the server's rule after its review                                               |
| #5  | L-5        | Orders and batches                       | at most 9999 packs of a medicine over all its lines, a batch of 9999 × its pack, free packs alone received, the GST box without its dot at 88px                                                                                                                                                                                                                | the limit is per medicine, not per line (D19)                                                                          | the server's rule after its review                                               |
| #6  | L-6        | Live replay, reviews, docs, gates, close | every bug's steps in the browser at 375px and 1440px, English and Arabic, against the running server; one adversarial review: no critical or major finding, five minor and two nits, all fixed but the task note (bug 80, another lane); full Vitest, lint, build and size budgets green                                                                       | —                                                                                                                      | —                                                                                |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Review

Every row reviewed 2026-12-29 by the review agent and on screen, on the standing answer: `a252d07`, `9fc925f`, `9a8b8b1`; the
review's fixes in `b8f2ffd` and `2acc422`.

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** the Retry of a lost use (row 2)
- **Follow-ups for the next iteration:** the call note typed in an open task is still lost on close — bug 80, another
  lane's row, so left to it

## Standing deviations

| Item                        | Design says                    | Built as                 | Since iteration | Decision |
| --------------------------- | ------------------------------ | ------------------------ | --------------- | -------- |
| New lead's exits            | close at once (`leads.md:90`)  | ask once something is in | this one        | D3       |
| Settings' own forms         | no discard guard (launch D142) | ask once something is in | this one        | D3       |
| GST box in a purchase order | a tone dot before the rate     | the rate alone           | this one        | D15      |
