# fix-visit-bill-2026-12-28-rtxz — as built

What was actually built, ledger row by ledger row, against the approved plan in
[`KICKOFF.md`](KICKOFF.md). Started 2026-12-28.

## Rows

| #   | Ledger row                                                                 | Planned                                                     | Actually built                                                                                                                                                                             | Difference                                                                                                               | Why                                                 | Decision                     | Commit           | Reviewed                      |
| --- | -------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- | ---------------------------- | ---------------- | ----------------------------- |
| #1  | 1 — Bugs 2 and 5: every purchase read, one spending rule, the new words    | One read of every bought offering, one rule                 | `purchaseToSpend`, `usePatientBoughtOfferings`; later `useCreateNextTreatment`, which reads the purchases as it saves. 11 tests, then 4                                                    | The save asks again                                                                                                      | A purchase at another desk was missed for 5 minutes | D5, D15                      | 2ec281e, 5723bd0 | Claude · 2026-12-28 · 5723bd0 |
| #2  | 2 — Bug 1: the visit's bill counts what is left                            | What is left first, every invoice of the visit, dues summed | As planned. 47 tests                                                                                                                                                                       | A failed invoice read says so                                                                                            | Review                                              | D6                           | 66e3be5, 5723bd0 | Claude · 2026-12-28 · 5723bd0 |
| #3  | 3 — Bug 4: the consultation's fee, its rule, the bill and the booking form | The fee, once, on the visit's bill                          | `consultationToBill`, the drawer's prefill and save check, the form's line. 200 tests                                                                                                      | A bill goes to the visit open when it was made; none asked where none is listed; the visit's branch                      | Review                                              | D2, D3, D10 to D13, D23, D24 | 8aee9b5, 5723bd0 | Claude · 2026-12-28 · 5723bd0 |
| #4  | 4 — Bugs 2, 3 and 5: New treatment, Quick fill and Copy                    | Booked start, whole list, exact names, matching purchase    | As planned. 120 tests                                                                                                                                                                      | Whole words added to what the form was filled with keep its purchase; the number follows the treatment; a loading drawer | Review                                              | D7, D8, D15, D19, D20        | fdbae9a, 5723bd0 | Claude · 2026-12-28 · 5723bd0 |
| #5  | 5 — Bugs 2, 3, 4 and 5: the visit steps                                    | The whole bill in the steps                                 | As planned. 46 tests                                                                                                                                                                       | A bill made by hand since then that sells a single treatment has a free name                                             | Review                                              | D14                          | 5a81dac, 5723bd0 | Claude · 2026-12-28 · 5723bd0 |
| #6  | 6 — Replay every criterion on the running app                              | Every criterion at 375 and 1440 px                          | 10 replays on clinozy-be a64491d, 375 and 1440 px, green; before and after pictures kept                                                                                                   | —                                                                                                                        | —                                                   | —                            | —                | Claude · 2026-12-28 · 5723bd0 |
| #7  | 7 — Review agents and the Close gates                                      | Gates green, no open finding                                | Three independent reviews and the pre-merge pass; every critical, major and minor finding fixed or listed in D4, D11 or D16. The static gates and the visual baseline set (11 of 11) green | —                                                                                                                        | —                                                   | D11 to D24                   | 3d0281c          | Claude · 2026-12-28 · 5723bd0 |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |

## Summary

- **Planned, not built** (deferred, user OK): none
- **Built, not planned:** the fresh reads before a save, the visit's branch on its bill, the session number following the treatment — all from the reviews
- **Follow-ups for the next iteration:** a booking id on invoices in clinozy-be would replace the matching of D3 and D11, and guard two saves in the same instant (D4)

## Standing deviations

| Item                      | Design says                     | Built as                                             | Since iteration                | Decision |
| ------------------------- | ------------------------------- | ---------------------------------------------------- | ------------------------------ | -------- |
| New treatment's name      | four chips under a text box     | a searchable list of the whole price list joins them | fix-visit-bill-2026-12-28-rtxz | D7       |
| Create and Custom invoice | until the visit has its invoice | until everything of the visit is billed              | fix-visit-bill-2026-12-28-rtxz | D6       |
