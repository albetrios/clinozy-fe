# KICKOFF — fix-lane-five-edge-cases-2026-12-29-epgf

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field       | Value                                                                   |
| ----------- | ----------------------------------------------------------------------- |
| Iteration   | `fix-lane-five-edge-cases-2026-12-29-epgf`                              |
| Mode        | initial — from scratch, Baseline `none`                                 |
| Intake mode | brief — `BRIEF.md` alone (gate passed 2026-12-29)                       |
| Sources     | `intake-files/BRIEF.md`, the current code                               |
| Date        | 2026-12-29                                                              |
| Skills      | planned with `fe-iteration-planning`, built with `fe-kickoff-iteration` |

## 2. Locked decisions

D1–D10 in [plans/decisions.md](plans/decisions.md). The limit list: [plans/limits.md](plans/limits.md).

## 3. Foundation

No token, preset, shell or store is added. One height variant for low screens in `src/index.css`; one question,
"is there unfinished work?", in `src/lib/`.

## 4. Unit map

| Unit                                                                                | Change                                              | Bug |
| ----------------------------------------------------------------------------------- | --------------------------------------------------- | --- |
| `src/core/version/check.ts`, `stale-chunk-recovery.ts`                              | ask for unfinished work before a reload             | 21  |
| `src/lib/`, `useUnsavedChangesGuard`, `guard-unsent-work.ts`, `kept-drafts.ts`      | say that work is unfinished                         | 21  |
| `src/shared/components/ChatColumn/`, its four hosts                                 | the channel follows the person's details            | 22  |
| `src/shared/store/useDevicePrefsStore/`, `useLocaleStore`                           | the newest copy before a write; hear the other tabs | 23  |
| `…/appointments/components/AppointmentsMonth`, `AppointmentsToolbar`, `RoomToolbar` | the button beside the tabs in Month on a phone      | 24  |
| `src/shared/components/RecordDrawer/`, `InvoiceDrawer`, `ChatColumn`                | one scrolling middle on a low screen                | 25  |

## 5. State management map

Server state stays in TanStack Query. The composer's channel is component state; the saved choices stay in their store.

## 6. Build notes

- The two waits of the update check keep their numbers: 60 000 ms idle, 10 000 ms between looks.
- The month's button is 36px high like the tabs beside it; "New" on a narrow phone, the full words where they fit.
- Low means the window's height, never its width: at most 30rem high.

## 7. Deviations

"New appointment" is a floating pill on a phone in every room; in Month it sits in the toolbar (D7).

## 8. Verification

The `BRIEF.md` acceptance criteria in the running app at 375px, 1440px and the sizes they name; a test per bug that fails
before and passes after; each limit's test; the static gates and the tests the change reaches.

## 9. The route — the ordered ledger

| #   | Work item                                  | Kind       | Depends on | Skill/driver                                  | Acceptance  | Assignee | Status |
| --- | ------------------------------------------ | ---------- | ---------- | --------------------------------------------- | ----------- | -------- | ------ |
| L-1 | An update waits for unfinished work        | global     | —          | fe-resilient-interactions, fe-test-generation | A-1 – A-7   | Claude   | done   |
| L-2 | The chat opens on a channel the person has | structural | —          | fe-resilient-interactions, fe-test-generation | A-8 – A-11  | Claude   | done   |
| L-3 | Tabs share the saved choices               | global     | —          | fe-test-generation                            | A-12, A-13  | Claude   | done   |
| L-4 | The month's button beside the tabs         | screen     | —          | fe-design-ditto, fe-i18n-constants            | A-14, A-15  | Claude   | done   |
| L-5 | Low screens: the drawer                    | structural | —          | fe-design-ditto                               | A-16 – A-18 | Claude   | done   |
| L-6 | Low screens: the chat                      | structural | L-2, L-5   | fe-design-ditto                               | A-17, A-18  | Claude   | done   |
| L-7 | Limit tests, reviews, docs, gates, close   | verify     | L-1 – L-6  | fe-kickoff-iteration                          | all         | Claude   | done   |
