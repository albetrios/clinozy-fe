# fix-visit-bill-2026-12-28-rtxz — kickoff

## 1. Header

- **Iteration:** fix-visit-bill-2026-12-28-rtxz · **Mode:** initial (from scratch) · **Baseline:** none · **Date:** 2026-12-28
- **Sources:** [`intake-files/BRIEF.md`](intake-files/BRIEF.md) (Intake mode brief) and the current code
- **Skills:** planned by fe-iteration-planning, built by fe-kickoff-iteration

### Coverage and reconciliation

`BRIEF.md` is the only intake file, read in full; every criterion is owned by a ledger row below. Each bug was seen in the running app on main (`6b06a6c`) before planning.

| Bug | Brief says                                       | Code today (file:line)                                                                                                                                                                   | Verdict                        |
| --- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1   | a second treatment after a bill is never offered | `VisitFlow.tsx:117` and `use-visit-flow.ts:430` read the first invoice before what is left to bill; `visit-flow.ts:71` keeps one invoice only                                            | real                           |
| 2   | a single paid treatment cannot be used           | `patient-packages-api.ts:48` always asks `is_package=true`, the only source of "From package"                                                                                            | real                           |
| 3   | a typed treatment loses its price-list link      | `treatment-step-fields.tsx:182` clears the link on every key; `PatientTreatmentsPage.tsx:53` offers four; `appointments-contracts.ts:363` drops laser; the visit's booking is never read | real                           |
| 4   | the consultation fee is not on the bill          | `visit-flow.ts:62` builds the bill from sessions only; the booking form saves no offering (`appointment-form-model.ts:337`)                                                              | real, and wider than the brief |
| 5   | Repeat ignores a renewed package                 | `visit-flow.ts:97`, `treatment-form.ts:277`, `useTreatmentRowActions.ts:82` match the last session's purchase only                                                                       | real                           |

## 2. Locked decisions

See [`plans/decisions.md`](plans/decisions.md) D1–D9.

## 3. Foundation

- Theme preset, shell, stores, icons: n/a — a fix.
- **One spending rule** beside the purchases' contract, and one read of every purchase of a patient; the Packages section keeps its own.

## 4. Route / island map

n/a — no route changes. The Invoice drawer keeps `?appointment=`.

## 5. State management map

Server state stays in TanStack Query. The purchases' key sits under the patient's, so every write that refreshes packages refreshes it. The consultation rule is a pure function over reads.

## 6. Per-screen build notes

- **Visit steps** (fe-design-ditto, fe-i18n-constants): Invoice says what is left first, then the bill, then why there is none; Collect sums what the visit's bills owe; a free name has its own line.
- **New treatment** (shadcn, fe-http-forms-errors): opens on the booked treatment, links an exact name, picks the purchase that matches.
- **Invoice drawer** (fe-http-forms-errors): the visit's sessions and its consultation, once.
- **Appointment form** (fe-i18n-constants): its line promises only what checkout does.

## 7. Deviations

The launch design shows four treatment chips; a searchable list joins them (D7).

## 8. Verification

The brief's acceptance criteria on the running app at 375 and 1440 px, colocated tests per unit, the static gates and the full visual baseline set.

## 9. The route — the ordered ledger

| #   | Work item                                                              | Kind       | Depends on    | Skill/driver                          | Acceptance                   | Assignee | Status |
| --- | ---------------------------------------------------------------------- | ---------- | ------------- | ------------------------------------- | ---------------------------- | -------- | ------ |
| 1   | Bugs 2 and 5: every purchase read, one spending rule, the new words    | foundation | —             | fe-test-generation, fe-i18n-constants | unit tests                   | Claude   | done   |
| 2   | Bug 1: the visit's bill counts what is left                            | structural | —             | fe-design-ditto                       | brief 1                      | Claude   | done   |
| 3   | Bug 4: the consultation's fee, its rule, the bill and the booking form | structural | 1             | fe-http-forms-errors                  | brief 4                      | Claude   | done   |
| 4   | Bugs 2, 3 and 5: New treatment, Quick fill and Copy                    | structural | 1             | shadcn, fe-http-forms-errors          | brief 2, 3, 5                | Claude   | done   |
| 5   | Bugs 2, 3, 4 and 5: the visit steps                                    | structural | 1, 2, 3       | fe-design-ditto                       | brief 2, 3, 4, 5             | Claude   | done   |
| 6   | Replay every criterion on the running app                              | verify     | 1, 2, 3, 4, 5 | fe-playwright-e2e                     | all criteria                 | Claude   | done   |
| 7   | Review agents and the Close gates                                      | gate       | 6             | fe-pre-pr-sweep                       | gates green, no open finding | Claude   | done   |
