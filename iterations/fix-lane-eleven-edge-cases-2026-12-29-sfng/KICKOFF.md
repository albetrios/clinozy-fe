# KICKOFF — fix-lane-eleven-edge-cases-2026-12-29-sfng

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                            |
| ------------- | ---------------------------------------------------------------- |
| Iteration     | `fix-lane-eleven-edge-cases-2026-12-29-sfng`                     |
| Mode          | initial — from scratch                                           |
| Baseline      | `none`                                                           |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                     |
| Intake hash   | `baef130defb7` (gate passed 2026-12-29)                          |
| Schema-routes | — (brief from scratch)                                           |
| Sources       | `intake-files/BRIEF.md`; the current code; the server's contract |
| Date          | 2026-12-29                                                       |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`      |
| Sibling       | none — the server needs no change ([D1](plans/decisions.md))     |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): D1–D15.

## 3. Foundation

No token, shell, store or icon change. One new shared piece: a number box's refusal (what was typed, why it was
refused) read by every number control, and held by the record drawer's save.

## 4. Unit map

| Unit                                                                                            | Change                                                                                 | Bugs      |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------- |
| `src/lib/number-text.ts`                                                                        | currency words, a point after a letter, a refused figure (a part of a whole, too long) | 5, 82, 91 |
| `src/shared/components/DrawerField/drawer-number-controls.tsx`                                  | the number box and the stepper refuse in words; the stepper takes decimals where asked | 5, 82, 91 |
| `src/shared/forms/ItemsField/items-field-cells.tsx`                                             | the number cell the same                                                               | 5, 82, 91 |
| `src/shared/components/RecordDrawer/`                                                           | Save and the next step stop at a refused box                                           | 91        |
| every host with a length limit; `SetupStarterList`, `StockCheckDrawer`, the prescription's days | the shared controls and limits                                                         | 5, 91     |
| `appointments.calendar.ts`, `CalendarGrid/`, `AppointmentsDay/`, `AppointmentsWeek/`            | the hours the board draws                                                              | 31        |
| `command-search-api.ts`, `useCommandSearch/`, `messages-api.ts`, `useThread/`                   | the clinic's id in the key                                                             | 71        |
| `DayCloseDrawer/`, `PaymentsDrawers/`, `PaymentsPage.tsx`                                       | the branch, named and picked                                                           | 84        |
| `useLocaleStore/`                                                                               | the start in English keeps the choice and catches up                                   | 85        |
| `src/lib/csv.ts`                                                                                | numbers stay numbers                                                                   | 88        |
| `src/index.css`, `DataTableBulkBar/`                                                            | the button moves up for the bar                                                        | 96        |

## 5. State management map

No store or route is added. The locale store keeps its shape. Day close's branch is in the URL (`?branch=`), as its
search schema already reads.

## 6. Build notes

- A refused box is found by one attribute, so any number control in a drawer holds its save without new wiring.
- New words in eleven languages, through `fe-i18n-constants`.
- The calendar's hours are worked out once per board and passed down; its geometry stays pure.

## 7. Deviations

The money boxes' old lengths ([D3](plans/decisions.md)); the calendar's fixed 9 AM to 10 PM ([D7](plans/decisions.md)).

## 8. Verification

`BRIEF.md` A-1 – A-9: a failing test first for each; the static gates and the tests the change reaches; the bugs' own
steps in the browser against the running server, on a phone and a desktop.

## 9. The route — the ordered ledger

| #   | Work item                                       | Kind       | Depends on | Skill/driver                                 | Acceptance      | Assignee | Status |
| --- | ----------------------------------------------- | ---------- | ---------- | -------------------------------------------- | --------------- | -------- | ------ |
| L-1 | Number and money boxes (5, 82, 91)              | structural | —          | fe-http-forms-errors, fe-i18n-constants      | A-1, A-4, A-8   | Claude   | open   |
| L-2 | The calendar's hours (31)                       | structural | —          | fe-test-generation                           | A-2             | Claude   | open   |
| L-3 | The clinic's id in the search and the chat (71) | structural | —          | fe-routing-tenancy                           | A-3             | Claude   | open   |
| L-4 | Day close's branch (84)                         | structural | —          | shadcn, fe-i18n-constants                    | A-5             | Claude   | open   |
| L-5 | The chosen language is kept (85)                | structural | —          | fe-locale-preferences                        | A-6             | Claude   | open   |
| L-6 | Numbers in exported files (88)                  | structural | —          | fe-test-generation                           | A-7             | Claude   | open   |
| L-7 | The bug button and the selection bar (96)       | styling    | —          | web-design-guidelines                        | A-9             | Claude   | open   |
| L-8 | Live replay, reviews, docs, gates, close        | gate       | L-1 – L-7  | fe-before-commit-guard, fe-kickoff-iteration | every criterion | Claude   | open   |
