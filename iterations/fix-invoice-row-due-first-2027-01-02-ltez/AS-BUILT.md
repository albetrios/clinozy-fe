# fix-invoice-row-due-first-2027-01-02-ltez — as built

What was actually built, ledger row by ledger row, against the approved plan in
[`KICKOFF.md`](KICKOFF.md). Started 2027-01-02.

## Rows

| #   | Ledger row | Planned                                                                                                                                                | Actually built                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Difference | Why | Decision                                                                     | Commit                             | Reviewed                                                  |
| --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | --- | ---------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------- |
| #1  | L-1        | `paidDue` / `paidRefundedDue` lead with the due in all 11 locales; a test that fails before and passes after; proved live at 1280px with Activity open | The two keys reordered in `src/locales/{ar,de,en,es,fr,hi,it,ja,ko,pt,zh}/patient-file.json` (each language's words kept, " · " kept); the doc examples in `invoices.constants.ts` and `useInvoicesTable.tsx` say the new order; `useInvoicesTable.test.tsx` gains "leads the folded Paid / due with what is still due, so a cut line never hides it" and the two older folded assertions say due first. Before the locale change 3 tests failed (the new one and the two updated); after: `vitest run …/invoices` 3 files, 28 tests passed; `exported-dates.test.tsx` 22 passed. `validate:i18n`, `sync:check`, `type-check` green; `lint` 0 errors (14 warnings, none in changed files). Live (`:5175`, this branch): 1280×800, Activity open, the folded #79 row reads "₹15,500 due · ₹…" — the due whole (`/home/user/it18/after/after-200-followup.png`). The CSV's Paid / due cell reads due first too (same text) | none       | —   | [D1](plans/decisions.md), [D2](plans/decisions.md), [D3](plans/decisions.md) | uncommitted (main session commits) | 2027-01-02 · Claude (brief, approved by the main session) |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** —
- **Follow-ups for the next iteration:** —

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
