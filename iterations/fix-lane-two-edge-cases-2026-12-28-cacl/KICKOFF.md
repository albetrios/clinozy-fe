# fix-lane-two-edge-cases-2026-12-28-cacl — kickoff

## 1. Header

- **Iteration:** fix-lane-two-edge-cases-2026-12-28-cacl · **Mode:** initial (from scratch) · **Baseline:** none · **Date:** 2026-12-28
- **Sources:** [`intake-files/BRIEF.md`](intake-files/BRIEF.md) (Intake mode brief) and the current code
- **Skills:** planned by fe-iteration-planning, built by fe-kickoff-iteration

### Coverage and reconciliation

| Bug | Brief says                                    | Code today (file:line)                                                                                                                                      | Verdict |
| --- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| 68  | an old Retry saves again                      | `useDrawerSave.ts:145` raises a toast with its own Retry; success never dismisses it. `use-appointment-save.ts:164` does the same and retries the old draft | real    |
| 4   | a corrected retry makes a second record       | `useAppMutation.ts:247` keys the action by its values                                                                                                       | real    |
| 70  | saving offline hangs                          | `queryClient.ts:99` sets no `networkMode`, so writes pause                                                                                                  | real    |
| 76  | Back loses the form while saving              | `RecordDrawer.tsx:429` turns the guard off while saving                                                                                                     | real    |
| 73  | own half-saved booking blamed on someone else | `use-appointment-save.ts:202` restarts from the first read                                                                                                  | real    |
| 32  | Confirmed lost after a move                   | `appointment-form-model.ts:710` compares with the status before the move                                                                                    | real    |
| 72  | no Reload, old copy stays                     | `useLeadDraft.ts:139`, `use-appointment-save.ts:151`, `SupplierDrawer.tsx:488`                                                                              | real    |
| 69  | New appointment closes at once                | `AppointmentForm.tsx:299` passes `dirty` in Edit only                                                                                                       | real    |
| 36  | Cancel visit after check-in                   | `AppointmentFormBlocks.tsx:172` lists statuses by hand                                                                                                      | real    |
| 78  | steps cut on a phone                          | `VisitStatusSection.tsx:291` always four columns, words truncated                                                                                           | real    |

## 2. Locked decisions

See [`plans/decisions.md`](plans/decisions.md) D1–D8.

## 3. Foundation

- Theme preset, shell, stores, icons: n/a — a fix.

## 4. Route / island map

n/a — no route changes.

## 5. State management map

Server state stays in TanStack Query. The save state gains `unsure` and `landed`; the kept idempotency key lives in the mutation hook's ref.

## 6. Per-screen build notes

- **Every drawer** (fe-http-forms-errors): one save at a time; the failure toast is dismissed when a save starts, succeeds or the drawer closes; the footer note reads "Not saved", "Not sure it was saved" or "Already saved".
- **Appointment form** (fe-http-forms-errors, fe-i18n-constants): the edit keeps what already landed and retries the rest, with one message.
- **Visit steps** (shadcn, web-design-guidelines): container-width columns, 44 px targets on a phone.

## 7. Deviations

The launch design draws four steps in one row; on a narrow form they are two rows (D7).

## 8. Verification

The brief's acceptance criteria on the running app at 375 and 1440 px, colocated tests per unit, and the static gates.

## 9. The route — the ordered ledger

| #   | Work item                                                          | Kind       | Depends on    | Skill/driver                            | Acceptance                   | Assignee | Status |
| --- | ------------------------------------------------------------------ | ---------- | ------------- | --------------------------------------- | ---------------------------- | -------- | ------ |
| 1   | Bugs 68 and 4: one record per opening, no stale Retry              | structural | —             | fe-http-forms-errors, fe-i18n-constants | brief 68, 4                  | Claude   | open   |
| 2   | Bugs 70 and 76: offline saves fail at once; Back held while saving | structural | 1             | fe-http-forms-errors                    | brief 70, 76                 | Claude   | open   |
| 3   | Bug 72: Reload after someone else's save, everywhere               | structural | 1             | fe-http-forms-errors                    | brief 72                     | Claude   | open   |
| 4   | Bugs 73 and 32: a booking saved in two parts                       | structural | 1             | fe-http-forms-errors                    | brief 73, 32                 | Claude   | open   |
| 5   | Bugs 69, 36 and 78: the appointment form screen                    | screen     | —             | shadcn, web-design-guidelines           | brief 69, 36, 78             | Claude   | open   |
| 6   | Replay every criterion on the running app                          | verify     | 1, 2, 3, 4, 5 | fe-playwright-e2e                       | all criteria                 | Claude   | open   |
| 7   | Review agents and the Close gates                                  | gate       | 6             | fe-pre-pr-sweep                         | gates green, no open finding | Claude   | open   |
