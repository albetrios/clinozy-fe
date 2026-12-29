# fix-unsaved-forms-print-clock-2026-12-29-eija — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                                 | Actually built                                                                                                                                                                                                       | Difference                                                                                                                                                                         | Why                                    | Decision                                     | Commit                          | Reviewed                                    |
| --- | ---------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------- | ------------------------------- | ------------------------------------------- |
| #1  | 3          | Bugs 28, 29: the picked clock and the clinic's timezone | `clockTimeOptions` and `clockHourOptions` shape every clock time; `localeFormatPrefs` names the clinic's zone when none is picked; Appearance says "Clinic timezone"                                                 | the booking form's hour rows, times set in forms and messages to patients too; the zone sits in the store's prefs, one step below the hook, so the Appearance preview reads it too | the review; one place for every caller | [D8 – D11, D17 – D19](plans/decisions.md)    | `a0c6c56`, `f85d742`, `5fa6f56` | 2026-12-29 · review agent · standing answer |
| #2  | 2          | Bugs 27, 30: the printed bill and order                 | The Discount cell prints the line's amount on a bill with an overall discount, "incl." names a price that holds its GST; `planPrintColumns` widens a column only when its figures need it, on the bill and the order | the prescription's dosage column had the same overflow                                                                                                                             | same cause                             | [D4 – D7, D13](plans/decisions.md)           | `1fb6a39`                       | 2026-12-29 · review agent · standing answer |
| #3  | 1          | Bug 26: the screen goes when the session ends           | The guard asks only while this tab holds a session, read when the browser asks; an end nobody clicked hides the page at once, a clicked one after a second                                                           | the hand-over starts once, comes back after a cancelled load and refreshes no token                                                                                                | the review                             | [D2, D3, D14 – D16, D20](plans/decisions.md) | `e1d7590`, `b57a283`, `7d4ed29` | 2026-12-29 · review agent · standing answer |
| #4  | 4          | Replay every criterion on the running app               | Done on the dev server and on a production build, 1440 and 375 px, in New York, Tokyo and India, on screen and as PDF                                                                                                | —                                                                                                                                                                                  | —                                      | —                                            | —                               | 2026-12-29 · review agent · standing answer |
| #5  | 5          | An adversarial review of each row and the Close gates   | Two review agents, two rounds each, and a verifier over every gate                                                                                                                                                   | —                                                                                                                                                                                  | —                                      | —                                            | the closing commits             | 2026-12-29 · review agent · standing answer |

## Verification

| Criterion  | Evidence                                                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C-1, C-3   | `tests/e2e/sign-out-unsaved-form.e2e.test.ts`: signed out in another tab, two half-filled tabs, a held `/login`, Back and Stop while it loads            |
| C-2        | A real 6 min 40 s without a touch on a production build: `/login`, no question, no patient name                                                          |
| C-4        | The same spec's reload case; `sign-out` and `session-timeout` specs                                                                                      |
| C-5, C-6   | `InvoicePrint.test.tsx`; ₹3,500.00 − ₹747.86 + 18% = ₹3,247.53 on the running app, totals unchanged, small bill as before                                |
| C-7        | `intl-config`, `useAppointments`, `CalendarGrid`, `AppointmentForm`, `TimePicker` tests; `tests/e2e/clock-and-timezone.e2e.test.ts`                      |
| C-8 – C-10 | The same e2e spec in New York; page and file agree in New York, Tokyo and India; a credit of 20 December 2 AM reads Dec 20 in all three                  |
| C-11, C-13 | `print-columns`, `print-gap` tests; at least 13 px between the figures at ₹1,77,000, ₹9,99,999 and a sale of ₹1.78 lakh, en-IN and en-US, screen and PDF |
| C-12       | `PurchaseOrderPrint.test.tsx`; batches of 15 and 20 letters on the running app                                                                           |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Review

First round: a cancelled load of the sign-in page left a blank tab (major), the booking form showed two clocks (major),
the times set in forms ignored the clock and a late clinic switch put a token back (minor). Second round: a chat message
offered a slot in the member's picked zone (medium), the branch drawer's hours, a refresh while leaving (minor). All fixed
with a test that failed first. Kept: bug 107 (D18).

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** D13, D15 – D17, D19, D20
- **Follow-ups for the next iteration:** bug 107, the clinic's own Timezone setting: one constant now (`app-time-zone.ts`)

## Standing deviations

| Item                          | Design says       | Built as                                | Since iteration                               | Decision |
| ----------------------------- | ----------------- | --------------------------------------- | --------------------------------------------- | -------- |
| Printed bill's columns        | fixed widths      | they widen when a figure needs the room | fix-unsaved-forms-print-clock-2026-12-29-eija | D6       |
| Appearance's default timezone | "Device timezone" | "Clinic timezone"                       | fix-unsaved-forms-print-clock-2026-12-29-eija | D10      |
