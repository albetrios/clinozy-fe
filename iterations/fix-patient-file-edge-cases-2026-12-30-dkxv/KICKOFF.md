# KICKOFF — fix-patient-file-edge-cases-2026-12-30-dkxv

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------- |
| Iteration     | `fix-patient-file-edge-cases-2026-12-30-dkxv`                                                   |
| Mode          | initial — from scratch                                                                          |
| Baseline      | `none`                                                                                          |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                    |
| Intake hash   | `e2c55f32c3bb` (gate passed 2026-12-30)                                                         |
| Schema-routes | — (brief from scratch)                                                                          |
| Sources       | `intake-files/BRIEF.md`; the current code; the server's contract                                |
| Date          | 2026-12-30                                                                                      |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                     |
| Sibling       | clinozy-be `iterations/fix-patient-file-edge-cases-2026-12-30-dkxv/` — it owns the API contract |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): PF1–PF19.

## 3. Foundation

No token, shell, store or icon change.

## 4. Unit map

| Unit                                                                                              | Change                                                                 | Bugs       |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------- |
| `patients/$patientId/PatientFileLayout.tsx`, `shared/patient-file-nav.ts`, `usePatientFileDialog` | one body per patient; the page behind a form is one the person may see | 62, 68     |
| `src/shared/components/PatientDrawer/`, `src/shared/api/app/patients-contracts.ts`                | the birth chips; the Allergies field                                   | 63, 69     |
| `prescriptions/components/PrescriptionDrawer/`                                                    | Repeat and kits add; spellings; allergies in Rx check                  | 64, 66, 69 |
| `useUploadQueueStore`, `UploadTray`, `CheckInDrawer`                                              | the reason and when to retry; what the plan held                       | 67, 65     |
| `usePrescriptionRowActions`, `RxPrintPreview`, `PrescriptionPrint`                                | drafts                                                                 | 70         |
| `components/PatientRail/`, the billing cards                                                      | by role and by branch; allergies                                       | 71, 72, 69 |

## 5. State management map

Server data stays in TanStack Query, forms in react-hook-form, the upload queue in its store. No new store, URL or route.

## 6. Build notes

- The two repositories deploy separately: a server without the new fields still reads right.
- New words in eleven languages, through `fe-i18n-constants`.
- Tests stub the API at the contract.

## 7. Deviations

None planned.

## 8. Verification

`BRIEF.md` A-1 – A-14 and every line of `BRIEF.md` › Limits, one small real test each; the static gates and the tests the change
reaches; the bugs' own steps in the browser against the running server, at 1280 and 390 wide.

## 9. The route — the ordered ledger

| #   | Work item                                                                             | Kind       | Depends on           | Skill/driver                     | Acceptance    | Assignee | Status |
| --- | ------------------------------------------------------------------------------------- | ---------- | -------------------- | -------------------------------- | ------------- | -------- | ------ |
| 1   | Bugs 62, 68: a new file body per patient; a form opens over a page its person may see | structural | —                    | `fe-routing-tenancy`             | A-1, A-2, A-9 | Claude   | done   |
| 2   | Bug 63: the birth chips keep the birth                                                | structural | —                    | `fe-http-forms-errors`           | A-3, A-4      | Claude   | done   |
| 3   | Bugs 64, 66: Repeat and kits add; allergy spellings                                   | structural | —                    | `fe-code-structure`              | A-5, A-7      | Claude   | done   |
| 4   | Bugs 65, 67: what was held is said; a refused file says why                           | structural | server 1, 2          | `fe-http-forms-errors`           | A-6, A-8      | Claude   | done   |
| 5   | Bug 70: a draft is not printed                                                        | structural | 3                    | `fe-code-structure`              | A-12          | Claude   | done   |
| 6   | Bug 71: the side panel by role                                                        | structural | 1                    | `fe-routing-tenancy`             | A-13          | Claude   | done   |
| 7   | Bug 69: allergies written, shown, removed                                             | structural | 2, 3, 5, 6, server 3 | `shadcn`, `fe-http-forms-errors` | A-10, A-11    | Claude   | done   |
| 8   | Bug 72: dues of one branch                                                            | structural | 6, server 4          | `fe-i18n-constants`              | A-14          | Claude   | done   |
| 9   | Limit tests, reviews, gates, the running app                                          | verify     | 1–8                  | `fe-kickoff-iteration` › Close   | A-1 – A-14    | Claude   | done   |
