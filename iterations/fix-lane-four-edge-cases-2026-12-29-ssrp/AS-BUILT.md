# fix-lane-four-edge-cases-2026-12-29-ssrp — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                                       | Actually built                                                                                                                                                                                                                                                                                                                                                                                                    | Difference                                                                            | Why                                             | Decision                                              | Commit               | Reviewed                                                             |
| --- | ---------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------- | -------------------- | -------------------------------------------------------------------- |
| #1  | L-1        | The delete says what is not used yet; what a delete refreshes | The reason confirm takes a `warning` line, read out when it arrives; the patient's delete counts the sessions left on every active bought offering (every page) and says when it could not check. A delete, a create and a restore refresh the people, the number checks, leads, bookings and the medicine store                                                                                                  | —                                                                                     | —                                               | [WF2–WF4, WF9](plans/decisions.md)                    | `2b4576a`            | 2026-12-29 · review agent, then Claude on the diff · standing answer |
| #2  | L-2        | New patient offers the deleted file                           | "… had patient file #2, which was deleted" under the mobile, with "Reopen file" for who may delete patients, in New patient, and as a question in the patient field's quick add (Receive payment, Invoice) with "New file" beside it; anyone else reads who can. A refused reopen keeps the form and reads the person again. API types regenerated from clinozy-be; a server without the two fields reads as none | With details typed, the drawer asks "Discard changes?" before the reopened file opens | as "Open file" does; nothing typed goes unasked | [WF5–WF7, WF12, WF13, WF15, WF16](plans/decisions.md) | `a6e50da`, `2657c08` | 2026-12-29 · review agent, then Claude on the diff · standing answer |
| #3  | L-3        | The next session's number                                     | `treatment-sessions.ts` (shared): one above the highest of the last series and of the sessions on no package. "Copy as next session" and the visit's Repeat count it as they save, from the sessions read then; the drawer's start and "Next session of …" use it too                                                                                                                                             | The visit's Repeat and the drawer had the same flaw and are fixed with it             | same cause: the last session's number + 1       | [WF8, WF14](plans/decisions.md)                       | `d7aa2a3`, `2657c08` | 2026-12-29 · review agent, then Claude on the diff · standing answer |
| #4  | L-4        | Live replay, reviews, docs, gates, close                      | the delete, the notice, a new file holding "0 of 4 used", Reopen, the quick add and the copied session in the browser against clinozy-be; one adversarial review, every finding fixed with a test; `pnpm health` and SonarQube green                                                                                                                                                                              | —                                                                                     | —                                               | —                                                     | the closing commits  | 2026-12-29 · review agent, then Claude on the diff · standing answer |

The review found that row 2 first covered the wrong quick add: `PatientDrawer mode="quick"` is opened by no screen, only by
its tests ([WF13](plans/decisions.md)). It keeps the notice it had; the real one is the patient field's.

Checked, unchanged: a plan line without its `reason` (bug 18) reads without it in the plan card (`use-plan-card.ts` leaves
an empty part out — section 6 of the plan said it is shown nowhere; it is shown to who may read it); a session on a package
never shows a number before the server gives it.

## Verification

- Unit tests beside each change; the running app on 2026-12-29 at 1440px and 375px against clinozy-be's branch: the
  warning ("4 sessions they bought are not used yet"), the notice for an Admin and for the Front desk, the reopened file
  with its 4 sessions, and "Copy as next session" on session 1 of 3 recording session 4.
- After the review, the patient field's quick add in Receive payment at both widths: the Front desk reads who can reopen
  the file and "New file" gives the person one with the 4 sessions; the Owner's "Reopen file" picks the old file, sessions
  and all. The build as CI makes it stays inside its size budgets.

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Review

One adversarial review of `8a2e34e`: no critical finding; two majors (the pickers' real quick add never offered the deleted
file; a copied session repeated a number once its treatment left the list) and five minors, all fixed with tests in
`2657c08` ([WF12–WF16](plans/decisions.md)).

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** the visit's Repeat and the drawer's next session (row 3); the quick add's question (row 2)
- **Follow-ups for the next iteration:** —

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
| —    | —           | —        | —               | —        |
