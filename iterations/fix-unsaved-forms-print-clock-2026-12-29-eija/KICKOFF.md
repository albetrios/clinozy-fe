# fix-unsaved-forms-print-clock-2026-12-29-eija — kickoff

## 1. Header

- **Iteration:** fix-unsaved-forms-print-clock-2026-12-29-eija · **Mode:** initial (from scratch) · **Baseline:** none · **Date:** 2026-12-29
- **Sources:** [`intake-files/BRIEF.md`](intake-files/BRIEF.md) (Intake mode brief, hash `f36d97cc1662`), the current code
- **Skills:** planned by fe-iteration-planning, built by fe-kickoff-iteration

### Coverage and reconciliation

| Bug | Brief says                             | Code today (file)                                                                                                                          | Verdict                                                                    |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| 26  | the page stays after the session ended | `useUnsavedChangesGuard.tsx` arms `enableBeforeUnload` from the form alone; `service.ts` `leaveForLogin` keeps the screen until `pagehide` | real, seen twice: signed out in another tab, and left alone for 6 min 40 s |
| 27  | a line's discount reads 0.00%          | `InvoicePrint.tsx` prints `discountPct`; `discountAmount` is never shown                                                                   | real                                                                       |
| 28  | Appointments ignores the clock         | `useAppointments.ts` `useAppointmentSlotLabel` and `CalendarGrid.tsx` `HourRail` format without the choice; so does the sign-in tour       | real                                                                       |
| 29  | the export uses the computer's zone    | `useLocaleFormat.ts` leaves "auto" to the device; only `useAppClock` adds the clinic's zone                                                | real, in every instant that is not a clock's                               |
| 30  | GST and total touch                    | `InvoicePrint.tsx` fixed columns, GST at 15.9 mm                                                                                           | real                                                                       |

### Limit check — what can still go wrong after the fix

| Bug | Situation                                                                                | Answer                                                                                                      |
| --- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 26  | two tabs, each with a half-filled form                                                   | both leave without a question (tested)                                                                      |
| 26  | the sign-in page is slow, or the network is gone                                         | the screen is hidden at once, not when the page goes (tested with a held `/login`)                          |
| 26  | a save or an upload on its way                                                           | the upload guard has the rule; a held save asks only while signed in (tested)                               |
| 26  | "Stay signed in", reload, close                                                          | the session is there, so the browser asks as today (tested)                                                 |
| 26  | Back after the sign-out                                                                  | the page loads again and lands on sign-in (existing test)                                                   |
| 26  | the browser's own question was already open when the session ended                       | no page code runs while it is open: the page goes as soon as it is answered. A small limit of every browser |
| 27  | own and overall discount on one line, a GST-inclusive line, a free line, a pharmacy bill | the amount holds both discounts; "incl." names the inclusive line (tested)                                  |
| 27  | bills made before                                                                        | the server has kept each line's amount with its share from the first bill on                                |
| 28  | another language, midnight, a clinic opened from another country                         | one helper; h23 reads 00:05; booked times have no zone (tested)                                             |
| 29  | a picked zone, near midnight, a new caller                                               | the picked zone wins; the rule is in one place (tested in New York, Tokyo and India)                        |
| 30  | crores, a currency written as a code, every number style, a pharmacy bill with its HSN   | widths follow the figures, then the figures shrink (tested up to the largest bill the server takes)         |

Nothing here writes to the server, so two saves at the same time cannot meet; the two-at-once case is two tabs of one session.

## 2. Locked decisions

See [`plans/decisions.md`](plans/decisions.md) D1–D12.

## 3. Foundation

No token, shell, store or icon change.

## 4. Route / island map

n/a — no route changes.

## 5. State management map

No state added. The guard reads the session's token when the browser asks; formats read the locale store as today.

## 6. Per-screen build notes

- **Forms with a guard** (fe-resilient-interactions): `useUnsavedChangesGuard`, `shared/auth/service.ts`.
- **Printed bill and order** (fe-i18n-constants): `PrintTemplate/`.
- **Clock and zone** (fe-locale-formatting, fe-i18n-constants): `lib/i18n`, `useLocaleFormat`, `useAppClock`, the slot label, the hour rail, the cards and the tour; Appearance's label.

## 7. Deviations

The launch design's fixed print columns hold for small amounts only (D6). "Device timezone" becomes "Clinic timezone" (D10).

## 8. Verification

The brief's criteria on the running app at 375 and 1440 px, colocated tests per unit, one e2e spec, and the static gates.

## 9. The route — the ordered ledger

| #   | Work item                                               | Kind       | Depends on | Skill/driver              | Acceptance                   | Assignee | Status |
| --- | ------------------------------------------------------- | ---------- | ---------- | ------------------------- | ---------------------------- | -------- | ------ |
| 1   | Bug 26: the screen goes when the session ends           | structural | —          | fe-resilient-interactions | C-1 – C-4                    | Claude   | done   |
| 2   | Bugs 27, 30: the printed bill and order                 | structural | —          | fe-i18n-constants         | C-5, C-6, C-11 – C-13        | Claude   | done   |
| 3   | Bugs 28, 29: the picked clock and the clinic's timezone | structural | —          | fe-locale-formatting      | C-7 – C-10                   | Claude   | done   |
| 4   | Replay every criterion on the running app               | verify     | 1, 2, 3    | fe-playwright-e2e         | all criteria                 | Claude   | done   |
| 5   | An adversarial review of each row and the Close gates   | gate       | 4          | fe-pre-pr-sweep           | gates green, no open finding | Claude   | done   |
