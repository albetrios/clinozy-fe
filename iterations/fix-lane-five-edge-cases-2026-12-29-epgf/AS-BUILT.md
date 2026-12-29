# fix-lane-five-edge-cases-2026-12-29-epgf — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                    | Actually built                                                                                                                                                                                                                                                                                           | Difference                                      | Why                                   | Decision         | Commit               | Reviewed                                              |
| --- | ---------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------- | ---------------- | -------------------- | ----------------------------------------------------- |
| #1  | L-1        | An update waits for unfinished work        | `lib/unfinished-work.ts` answers for both reloads: a focused field, an open surface with a form control, or a hold. Holds: guarded edits, every write on its way, unsent text, the sign-in email and code, set-up, bug report, cancel note, stock use, a photo not stored yet, a delete in its Undo time | More holds than planned                         | The review showed what was still lost | D1–D4, D11, D12  | `f5dfead`, `0fba460` | 2026-12-29 · review agent · `4384572`, findings fixed |
| #2  | L-2        | The chat opens on a channel the person has | `useComposerChannel` chooses once more when the details arrive; WhatsApp is held until then. All four chats read the person through `useChatContact`                                                                                                                                                     | The Next card, Retry and the review request too | They sent to the same number          | D5, D6, D13, D14 | `2016e21`, `9e6f052` | 2026-12-29 · review agent · `4384572`, findings fixed |
| #3  | L-3        | Tabs share the saved choices               | `persistAcrossTabs` reads the newest entry before a write and takes another tab's change; device choices and the locale store use it                                                                                                                                                                     | The locale store too                            | The same loss                         | D15              | `d7733f0`            | 2026-12-29 · review agent · `4384572`, holds          |
| #4  | L-4        | The month's button beside the tabs         | `RoomToolbar` layout `primary`: "+ New" at 36px, the full words from 480px; "+12" whole with a 24px tap area; the bug bubble stays away                                                                                                                                                                  | Readable rows on a sideways phone               | The month had no height there         | D7, D16          | `4384572`, `ef6f86f` | 2026-12-29 · review agent · `4384572`, findings fixed |
| #5  | L-5        | Low screens: the drawer                    | The `low:` variant (height up to 30rem) and one scrolling region between title and buttons, by CSS; confirm panels, settings and the task drawer follow. The place survives a turn                                                                                                                       | —                                               | —                                     | D8               | `fb21350`, `c9b0061` | 2026-12-29 · review agent · `4384572`, findings fixed |
| #6  | L-6        | Low screens: the chat                      | The column stands at its full height and its host scrolls it                                                                                                                                                                                                                                             | —                                               | —                                     | D8               | `2016e21`            | 2026-12-29 · review agent · `4384572`, holds          |
| #7  | L-7        | Limit tests, reviews, docs, gates, close   | Every limit proven ([`plans/limits.md`](plans/limits.md)); two adversarial reviews, every finding but one nit fixed with a test                                                                                                                                                                          | —                                               | —                                     | —                | this commit          | —                                                     |

## Verification

The bugs were repeated on a build of `main` and of this branch with the same script, against clinozy-be:

| Bug | Before                           | After                                                      |
| --- | -------------------------------- | ---------------------------------------------------------- |
| 21  | Reloaded, text gone, 2 of 2      | Not reloaded, text kept, update offered, 2 of 2            |
| 22  | First open "Send WhatsApp"       | "Log call"                                                 |
| 23  | 1 view saved, 0 after a reload   | 1 after the reload                                         |
| 24  | 30 and 31 covered at 390 and 360 | None covered at 390, 360 and 320                           |
| 25  | Invoice form 34 of 375px         | 217 of 375px; 202 of 360; 167 of 325 with the button whole |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** the holds of D12, WhatsApp outside the composer (D13), the locale store (D15)
- **Follow-ups for the next iteration:** the task drawer's footer with a very long assignee name; in Month on a phone "New" is
  the toolbar's last Tab stop, as the search and Filters already are out of their visual order

## Standing deviations

| Item                                  | Design says                   | Built as                         | Since iteration | Decision |
| ------------------------------------- | ----------------------------- | -------------------------------- | --------------- | -------- |
| "New appointment" in Month on a phone | A floating pill in every room | In the toolbar, beside the views | this one        | D7       |
