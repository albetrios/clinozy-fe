# fix-bill-save-and-contact-form-2026-12-29-fdxv — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row                                                                     | Planned                                                           | Actually built                                                                                                                                                                                                                  | Difference                                                                                                                                                      | Why                                                                                       | Decision | Commit  |
| --- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------- | ------- |
| #1  | L-1 — Bug 11: an incomplete number stops Done; a saved number is never dropped | The check in the shared editor; a saved landline kept             | `contactProblemsOf` marks every bad row and opens its step; `contactNumberOf` keeps a saved number while untouched; `contactFieldsOf` leaves nothing out; the booking form's name edit. 545 tests                               | Done asks for the first name and the main number in New lead too; a name edit in the booking form keeps a main number a colleague changed                       | "Create lead" needs both anyway; the old number would have gone back over theirs          | D3, D4   | 7d25825 |
| #2  | L-2 — Bug 14: save, then close; keep the typing; join a colleague's change     | `useSaveAttempt`, the contact held, a three-way join              | `use-contact-save.ts`, `joinContactEdits` (13 tests), nine save tests in `LeadDrawer.test.tsx`. 642 tests                                                                                                                       | A lost save that had landed is told from a colleague's; the band's buttons ask before typing is lost and wait for the save; the fields hold still while it runs | Its own number would have come back as the colleague's; those buttons left without asking | D5, D6   | 8833770 |
| #3  | L-3 — Bug 15: a preference is kept whole or refused                            | English letters, numbers and spaces, 2 to 40; a refused one stays | `withCustomPreference` keeps the words whole or says why; the box is held by the editor, so folding, leaving and Done all find it; new words in eleven languages. 1757 tests; replayed at 375 and 1440 px on the running server | A thirteenth ready-made choice is refused too; "after 6 pm" selects the ready-made one in every language                                                        | It was cut without a word; its tag spells the number                                      | D2, D7   | c4040df |
| #4  | L-2 — the words of a colleague's save                                          | The shared words                                                  | Edit contact's own words in eleven languages, through `conflictWords` on `useSaveAttempt`: someone else's save, the same after a failed try, an earlier save that had gone through. 625 tests                                   | Not the shared text                                                                                                                                             | It asks to make the changes again; here Reload keeps them                                 | D6       | 4008af1 |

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
