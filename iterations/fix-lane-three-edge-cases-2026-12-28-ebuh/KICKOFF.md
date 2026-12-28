# KICKOFF — fix-lane-three-edge-cases-2026-12-28-ebuh

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                        |
| ------------- | ------------------------------------------------------------ |
| Iteration     | `fix-lane-three-edge-cases-2026-12-28-ebuh`                  |
| Mode          | initial — from scratch                                       |
| Baseline      | `none`                                                       |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                 |
| Intake hash   | `a8ac107d723c` (gate passed 2026-12-28)                      |
| Schema-routes | — (brief from scratch)                                       |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's DTOs |
| Date          | 2026-12-28                                                   |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`  |
| Sibling       | none — no server change (D1)                                 |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): D1–D14.

## 3. Foundation

No token, shell or icon change. One in-memory unit moves: the chat's drafts become `src/shared/hooks/useKeptDraft/`,
which the chat, the notes, the smart note and the chip cards share.

## 4. Unit map

| Unit                                                   | Change                                                     | Bugs       |
| ------------------------------------------------------ | ---------------------------------------------------------- | ---------- |
| `src/shared/hooks/useKeptDraft/`                       | a box's unsent text, kept per key while screens change     | 81, 74     |
| `src/shared/hooks/useThread/`                          | an outbox entry holds the tab; notes join the notes' reads | 67, 74     |
| `src/shared/hooks/useContactActivities/`               | the note composer on the outbox                            | 67, 74, 81 |
| `patients/$patientId/notes/`, `timeline/`, `overview/` | unsent notes shown; refused words given back               | 67, 74, 81 |
| `src/shared/api/app/patients-*.ts`, `usePatients`      | known person's details; the edit's own half save           | 17, 26     |
| `src/shared/components/PatientDrawer/`                 | who the file is for, and which detail to keep              | 17         |
| `…/PrescriptionDrawer/rx-quick-line.ts`, `rx-pad.ts`   | a quantity only as `x8`                                    | 19         |
| `…/PrescriptionDrawer/rx-allergy.ts`                   | a family named by any member                               | 21         |
| `useDialogRouteRecord`, `PatientFileLayout.tsx`        | a mistyped id is "not found"                               | 77         |
| `components/PatientFileBar/`                           | the visit label's own row                                  | 79         |

## 5. State management map

Drafts and the outbox are client state in memory (never stored, never across a reload); every record stays in
TanStack Query; the drawer's answers are component state. No store, URL or route change.

## 6. Build notes

- A note leaves the outbox only once it is in the notes' reads, so no frame is without it.
- The client id of a note is its idempotency key, so a Retry from any screen saves it once.
- New words in eleven languages, through `fe-i18n-constants`.

## 7. Deviations

"epriva 8" no longer means eight (D10). A refused note stays in the list instead of going back into the box (D2).

## 8. Verification

`BRIEF.md` A-1 – A-12: unit tests for each; every bug's own steps and its edge cases in the browser against the
running server, at 1440px and 375px; the static gates and the tests the change reaches.

## 9. The route — the ordered ledger

| #   | Work item                                     | Kind       | Depends on | Skill/driver                                 | Acceptance      | Assignee | Status |
| --- | --------------------------------------------- | ---------- | ---------- | -------------------------------------------- | --------------- | -------- | ------ |
| L-1 | Notes that get lost (67, 74, 81)              | structural | —          | fe-code-structure, fe-test-generation        | A-1 – A-4       | Claude   | done   |
| L-2 | Saving the patient form (17, 26)              | structural | —          | fe-http-forms-errors, fe-i18n-constants      | A-5 – A-8       | Claude   | done   |
| L-3 | Writing a prescription (19, 21)               | structural | —          | fe-test-generation                           | A-9, A-10       | Claude   | done   |
| L-4 | Opening the file, its bar on a phone (77, 79) | structural | —          | fe-routing-tenancy, fe-rtl-logical-css       | A-11, A-12      | Claude   | done   |
| L-5 | Live replay, reviews, docs, gates, close      | gate       | L-1 – L-4  | fe-before-commit-guard, fe-kickoff-iteration | every criterion | Claude   | open   |
