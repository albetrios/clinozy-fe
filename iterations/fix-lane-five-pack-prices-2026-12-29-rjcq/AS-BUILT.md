# fix-lane-five-pack-prices-2026-12-29-rjcq — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                    | Actually built                                                                                                                                                      | Difference               | Why                                         | Decision                              | Commit               | Reviewed                                    |
| --- | ---------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------- | ------------------------------------- | -------------------- | ------------------------------------------- |
| #1  | 1          | The sale's figures from the packs it draws | `sale-bill.ts`: each batch at its MRP, its discount to the paisa, one line per medicine; the save reads the medicines again and sends nothing when the bill changed | the read before the save | the review: another till may sell the packs | [D2, D4 – D6, D8](plans/decisions.md) | `e0b2312`, `41f1829` | 2026-12-29 · review agent · standing answer |
| #2  | 2          | The Rate cell with more than one price     | "2 × ₹100" over "1 × ₹120"; one price as before                                                                                                                     | —                        | —                                           | [D3](plans/decisions.md)              | `e0b2312`            | 2026-12-29 · review agent · standing answer |
| #3  | 3          | Replay, review and the Close gates         | Below                                                                                                                                                               | —                        | —                                           | —                                     | the closing commits  | 2026-12-29 · standing answer                |

## Verification

| Item                         | Result | Evidence                                                                                                                |
| ---------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------- |
| A-1                          | pass   | `sale-bill.test.ts`; live: ₹320 shown, saved and paid, nothing due                                                      |
| A-2                          | pass   | `InvoiceDrawer.test.tsx` › bug 66; live                                                                                 |
| A-3                          | pass   | `sale-bill.test.ts`, `invoice-form.test.ts`; 40,000 random sales give the total of clinozy-be's `computeInvoiceAmounts` |
| A-4                          | pass   | `sale-bill.test.ts`; live with two rows, loose tablets and an expiring pack                                             |
| A-5                          | pass   | live at 375 and 1440 px                                                                                                 |
| Another till sells the packs | pass   | `use-invoice-save.test.tsx`; live: ₹320 becomes ₹360, nothing saved until it is seen                                    |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Review

One adversarial review of `e0b2312`: no critical finding; one major (stock up to minutes old) and three minors (tests,
three unused money functions, a comment), all fixed in `41f1829`.

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** D8
- **Follow-ups for the next iteration:** —

## Standing deviations

| Item                  | Design says | Built as                                               | Since iteration | Decision                 |
| --------------------- | ----------- | ------------------------------------------------------ | --------------- | ------------------------ |
| Rate of a sale's line | one rate    | each price with its packs, when there is more than one | this one        | [D3](plans/decisions.md) |
