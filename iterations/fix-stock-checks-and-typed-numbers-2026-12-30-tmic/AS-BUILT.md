# fix-stock-checks-and-typed-numbers-2026-12-30-tmic — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-30.

## Rows

| #   | Ledger row | Planned                                                   | Actually built                                                                                                                                                    | Difference                                                                              | Why                              | Decision                        | Commit               | Reviewed                                     |
| --- | ---------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------- | -------------------- | -------------------------------------------- |
| #1  | L-1        | Numbers read as the format writes them; other digits      | `number-marks.ts` reads every typed figure by the person's number format; every box, sum and quick line uses it; any script's digits, folded where they are typed | also the mobile, PIN, age and sign-in code boxes; lakh in Hindi, crore refused          | the same fault there; the review | SW3, SW4, SW8, SW9              | `52abd74`            | 2026-12-30 · review agents · standing answer |
| #2  | L-2        | The quick line's quantity                                 | One rule for bills, orders and purchases: the name first, then the quantity                                                                                       | French prices with a space                                                              | the review                       | SW5, SW7, SW11                  | `52abd74`, `34708f7` | 2026-12-30 · review agents · standing answer |
| #3  | L-3        | Stock check, Adjust and Edit item against the figure seen | "Count again", what it was, and "Still 9 piece" (`StockStillCounted`) in all three; read on opening and every minute; the first row to count again is shown       | the item's `qtyVersion` in place of the figure; the save stays held until counted again | the reviews                      | SW1, SW2, SW10; clinozy-be SN13 | `52abd74`, `34708f7` | 2026-12-30 · review agents · standing answer |
| #4  | L-4        | A purchase's names; Reorder adds                          | The bill's own names in the list, the drawer, the pickers and the file; low items come below the typed rows                                                       | —                                                                                       | —                                | SW6; clinozy-be SN8             | `52abd74`            | 2026-12-30 · review agents · standing answer |
| #5  | L-5        | Live replay, reviews, docs, gates, close                  | Every card's steps before and after; two reviews                                                                                                                  | —                                                                                       | —                                | —                               | `34708f7`            | 2026-12-30 · review agents · standing answer |

## Verification

- Unit tests beside each change. Every new one was seen to fail on the old code, or tests something new.
- The running app on 2026-12-30 against clinozy-be's branch, before and after, for all eleven cards; Stock check at 390px; Save pressed
  twice, six times and with held keys in Adjust and Edit item.
- A stored figure shown and read back in fifteen number formats, 1.2 million times: none changed its meaning.

## Review

One reviewer who built nothing, twice. Majors: a second press of Save, then a chip tapped after the refusal, counted as the
person's answer (SW10). Nine smaller points. All fixed with tests.

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** SW7 – SW11
- **Follow-ups for the next iteration:** —

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
| —    | —           | —        | —               | —        |
