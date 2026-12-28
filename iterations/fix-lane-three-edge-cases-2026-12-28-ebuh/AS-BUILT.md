# fix-lane-three-edge-cases-2026-12-28-ebuh — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-28.

## Rows

| #   | Ledger row | Planned                              | Actually built                                                                                                                                                                                                                                                                                      | Difference                                                                               | Why                                                                  | Decision                                 | Commit              | Reviewed                                     |
| --- | ---------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------- | ------------------- | -------------------------------------------- |
| #1  | L-1        | Notes that get lost                  | Team notes and the Overview's card write through the chat's outbox: "Sending…", "Not sent" + Retry, one key per note for life; the tab is held while the outbox has anything, the chat's too; drafts of notes, smart note and chip cards kept (`useKeptDraft`); refused chips give their words back | the chat gained the same offline guard; "3 items added" is said once they are saved      | same cause: the guard sat inside a request that never starts offline | [D2–D5, D19, D21](plans/decisions.md)    | the closing commits | 2026-12-28 · review agents · standing answer |
| #2  | L-2        | Saving the patient form              | `patient-person.ts` (fill, ask, choose), `use-patient-person.ts` + `PatientPersonNotice.tsx` (who it is for, what to keep), everyone on a number read, a household member created; `editBaselines` for a cut edit                                                                                   | a missing last name is filled; "Riya" is read as "Riya Mehta" when she is the only match | fewer questions for the common case                                  | [D6–D9, D15, D16](plans/decisions.md)    | the closing commits | 2026-12-28 · review agents · standing answer |
| #3  | L-3        | Writing a prescription               | a quantity only as `x8` (or "x 8"), quick line and pad, or a count after a listed name with its strength; a typed number finds only that strength; "3 days" is read; a family is named by any member                                                                                                | —                                                                                        | —                                                                    | [D10, D17, D18, D20](plans/decisions.md) | the closing commits | 2026-12-28 · review agents · standing answer |
| #4  | L-4        | Opening the file, its bar on a phone | the public-id check is the record hook's default, and is in the file's layout and the photo routes; the visit label spans its own row                                                                                                                                                               | the photo viewer and Photo details, found in the live replay                             | they read their id on their own                                      | [D11, D12](plans/decisions.md)           | the closing commits | 2026-12-28 · review agents · standing answer |
| #5  | L-5        | Live replay, reviews, docs, gates    | every bug's steps and its edge cases in the browser against the running server, at 1440px and 375px, again on the code merged with lane two; three reviews, every finding fixed with a test; overviews and the test-id inventory; the static gates and the selected tests                           | —                                                                                        | —                                                                    | [D13](plans/decisions.md)                | the closing commits | 2026-12-28 · standing answer                 |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** the photo links (row 4); the chat's offline guard, Discard on a refused note or message, and the wait for the internet kept beside lane two's "fail at once" (row 1); the strength match (row 3)
- **Follow-ups for the next iteration:** —

## Standing deviations

| Item                   | Design says                                           | Built as                                    | Since iteration | Decision |
| ---------------------- | ----------------------------------------------------- | ------------------------------------------- | --------------- | -------- |
| Rx quick line          | a bare number after the name is the quantity (H:3864) | only `x8` is; a bare number is the strength | this one        | D10      |
| Visit label on a phone | in the back button's column                           | on its own row, across the bar              | this one        | D12      |
