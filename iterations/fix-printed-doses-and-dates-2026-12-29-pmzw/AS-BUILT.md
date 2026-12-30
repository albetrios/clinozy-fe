# fix-printed-doses-and-dates-2026-12-29-pmzw — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                   | Actually built                                                                                                                                                                                  | Difference                                                                              | Why        | Decision                     |
| --- | ---------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------- | ---------------------------- |
| #1  | P-1        | Papers, region, date format (41, 47, 49)  | One paper style in `print-format.ts`; English starts in India and an untouched American start moves once (`useLocaleStore` version 8); `formatDateValue` writes every date in the chosen format | a day and month alone follows it too; equal formats offered once                        | the review | D2 – D4, D12, D15, D19 – D21 |
| #2  | P-2        | A lost right keeps the form (45)          | What is on screen is read again in place (`rereadOrganizationQueries`); an open form stays, view only or with a message                                                                         | every room's create form, by one shared rule                                            | the review | D9, D16                      |
| #3  | P-3        | Dates in exported files (42)              | `exportedMoment` and an `exportValue` for every date column                                                                                                                                     | —                                                                                       | —          | D5                           |
| #4  | P-4        | Prescription lines (43, 48, 50)           | `days` beside the note; older notes read by `rx-days.ts`; `rxNewQuantity` makes one tube of thirty; a refused part is named at its line                                                         | instructions stay whole; a changed medicine recounts; a sale from an older prescription | the review | D6, D7, D11, D13, D17, D18   |
| #5  | P-5        | The footer and the lead's notice (44, 46) | The branch's contact for every member; the bar no longer claims "notified"                                                                                                                      | —                                                                                       | —          | D8, D10                      |
| #6  | P-6        | Live replay, reviews, docs, gates, close  | Replayed on a production build; one review agent for the website, one for the server                                                                                                            | —                                                                                       | —          | —                            |

## Verification

| Criterion | Evidence                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-1 (41)  | `PrescriptionPrint.test.tsx`; the same prescription printed from an Arabic, an English and a Hindi screen: 1-0-2, 2-1-0, 15, 29/12/2026                       |
| A-2 (42)  | `exported-dates.test.tsx`; the Patients file on the running app holds `2026-12-29 18:30`, a blank stays blank                                                 |
| A-3 (43)  | `rx-form`, `prescriptions-contracts`, `medicines-contracts` tests; on the running app a gel and a cream stay at 1 and 2, a tablet counts 10                   |
| A-4 (44)  | `PrintTemplate.test.tsx`; doctor, therapist and owner print one footer                                                                                        |
| A-5 (45)  | `PatientPrescriptionsAccess.test.tsx` (6 of 8 fail before), `useCreateRefusal.test.ts`; on the running app both medicines stay 75 s after the role lost a box |
| A-6 (46)  | The new owner's notice opens the lead; `LeadDrawer` tests                                                                                                     |
| A-7 (47)  | `useLocaleStore` tests; ₹ and day-first dates on a fresh device, `5/1/2027` typed is 5 January                                                                |
| A-8 (48)  | `rx-days.test.ts` in eleven languages; 7 Hindi days repeated in English light "7", then save as 10 with no note                                               |
| A-9 (49)  | `format`, `DateTimePrefsCard` tests; Purchases reads 2026-12-27 with ISO                                                                                      |
| A-10 (50) | `use-rx-save.test.tsx`; a 200-letter note with 30 days saves                                                                                                  |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Review

Three major findings: a row's cream kept a tablet's count, "3 days a week" was read as a course of three days, and a tab from before
this change erased a draft's days (fixed on the server). Seven minor ones. All fixed, each with a test.

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** D15 – D21
- **Follow-ups for the next iteration:** —

## Standing deviations

| Item                           | Design says  | Built as                        | Since iteration                             | Decision |
| ------------------------------ | ------------ | ------------------------------- | ------------------------------------------- | -------- |
| Quantity of a skin medicine    | days × doses | one, unless a number is written | fix-printed-doses-and-dates-2026-12-29-pmzw | D6       |
| Words after giving a lead away | "… notified" | "… assigned"                    | fix-printed-doses-and-dates-2026-12-29-pmzw | D10      |
