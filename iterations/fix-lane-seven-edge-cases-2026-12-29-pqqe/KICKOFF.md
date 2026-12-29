# KICKOFF — fix-lane-seven-edge-cases-2026-12-29-pqqe

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------- |
| Iteration     | `fix-lane-seven-edge-cases-2026-12-29-pqqe`                                                  |
| Mode          | initial — from scratch                                                                       |
| Baseline      | `none`                                                                                       |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                 |
| Intake hash   | `dddb629ce397` (gate passed 2026-12-29)                                                      |
| Schema-routes | — (brief from scratch)                                                                       |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's `plans/routes-final.md`              |
| Date          | 2026-12-29                                                                                   |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                  |
| Sibling       | clinozy-be `iterations/fix-lane-seven-edge-cases-2026-12-29-pqqe/` — the contract (LS1–LS15) |

### Coverage and reconciliation

| Bug | Brief says                               | Code today                                                                      | Verdict                                 |
| --- | ---------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------- |
| 29  | a closed branch empties the lists        | ten lists send `preferences.branchFilter` as saved; `BranchPicker.tsx` hides it | real, seen live                         |
| 30  | a branch closes silently over its visits | no check on either side; staff lose the visits                                  | real, seen live: 5 visits became 3      |
| 35  | a refused save changes the team          | `use-branch-save.ts` writes the team, then the branch                           | real                                    |
| 75  | a failed list reads as empty             | `useListLoadError` only toasts; 8 rooms draw their empty text                   | real                                    |
| 83  | a failed record loads for ever           | `useRoomDialogRoute` and the payments, pending and other hooks drop `isError`   | real; a cut link is already "not found" |
| 89  | a typed holiday is lost                  | `usePlaceDrafts` only feeds the discard question                                | real                                    |
| 93  | phone and address backwards in Arabic    | `BranchCells.tsx` sets no direction                                             | real                                    |
| 97  | no access reads as "connection dropped"  | `useListLoadError` words every failure the same                                 | real                                    |

## 2. Locked decisions

See [`plans/decisions.md`](plans/decisions.md) D1–D11.

## 3. Foundation

No token, shell, store or icon change.

## 4. Route / island map

n/a — no route changes.

## 5. State management map

Server state stays in TanStack Query. `useBranchFilter` derives the open choice from two reads; the branch drawer's row drafts
hand the drawer their own save.

## 6. Per-screen build notes

- **Every list room** (fe-http-forms-errors, fe-i18n-constants): nothing to show and a failed read → `RetryError` in the table's place; a refusal → the permission sentence, no button.
- **Every record drawer** (fe-http-forms-errors): a failed load → the shared error inside the drawer, its Save hidden.
- **Branch drawer** (fe-http-forms-errors): one save for the branch, its team and the rows typed under Places & days.
- **Branches table** (fe-rtl-logical-css): each line in its own direction.

## 7. Deviations

None from a design; the behaviour changes are the brief's.

## 8. Verification

The brief's acceptance criteria on the running app at 375 and 1440 px, colocated tests per unit, and the static gates.

## 9. The route — the ordered ledger

| #   | Work item                                    | Kind       | Depends on      | Skill/driver                            | Acceptance                   | Assignee | Status  |
| --- | -------------------------------------------- | ---------- | --------------- | --------------------------------------- | ---------------------------- | -------- | ------- |
| 1   | Bug 29: every list reads the open choice     | structural | clinozy-be 4    | fe-code-structure, fe-test-generation   | A-1                          | Claude   | pending |
| 2   | Bugs 75 and 97: a failed list says so, truly | structural | —               | fe-http-forms-errors, fe-i18n-constants | A-7, A-11                    | Claude   | pending |
| 3   | Bug 83: a record that cannot be opened       | structural | —               | fe-http-forms-errors                    | A-8                          | Claude   | pending |
| 4   | Bug 35: one save for a branch and its team   | structural | clinozy-be 1    | fe-http-forms-errors                    | A-6                          | Claude   | pending |
| 5   | Bug 30: the refusal at Status                | structural | clinozy-be 2, 4 | fe-http-forms-errors, fe-i18n-constants | A-3                          | Claude   | pending |
| 6   | Bug 89: Save branch keeps typed rows         | structural | 4               | fe-http-forms-errors                    | A-9                          | Claude   | pending |
| 7   | Bug 93: phones and addresses in Arabic       | structural | —               | fe-rtl-logical-css                      | A-10                         | Claude   | pending |
| 8   | Replay every criterion on the running app    | verify     | 1–7             | fe-playwright-e2e                       | all criteria                 | Claude   | pending |
| 9   | Review agents and the Close gates            | gate       | 8               | fe-pre-pr-sweep                         | gates green, no open finding | Claude   | pending |
