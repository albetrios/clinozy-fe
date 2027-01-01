# fix-visits-checkout-and-patient-file-2027-01-01-olok — kickoff

## 1. Header

| Field                 | Value                                                                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Iteration             | `fix-visits-checkout-and-patient-file-2027-01-01-olok` (type `fix`, topic `visits-checkout-and-patient-file`)                                               |
| Mode                  | initial — Baseline `none` ([VC1](plans/decisions.md))                                                                                                       |
| Sources               | `intake-files/BRIEF.md` (brief from scratch, Intake hash `ee7d02572f4c`) · the QA report "Clinozy QA · Bug hunt", iteration 14                              |
| Date                  | 2027-01-01                                                                                                                                                  |
| Evidence notation     | `file:line` on `main` at `0192d92`                                                                                                                          |
| Contract              | clinozy-be `iterations/fix-visits-checkout-and-patient-file-2027-01-01-olok/plans/` (routes-final: 0 routes added; the website uses the routes as they are) |
| Planned by / built by | `fe-iteration-planning` / `fe-kickoff-iteration`, rows run in parallel lanes under the user's go                                                            |

## 2. Locked decisions

VC1 – VC20 in [plans/decisions.md](plans/decisions.md). High-impact: VC4 (old bills untouched), VC8 (server delete rule stays strict), VC10 (the paid visit moves from the website; no server completion from a payment).

## 3. Foundation

n/a — no theme, shell, store or icon change. New words go through VC20.

## 4. Unit map

No new route or page. Files each bug changes (one row owns each file; no file is in two rows):

| Bug           | Files (`P` = `src/pages/organization/$organizationSlug/patients/$patientId`)                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Depends on                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 187           | `P/patient-id.search.ts`, `src/shared/app/visit-redirect.ts`, `src/shared/app/app-referrer.ts`, `src/shared/api/app/visits-api.ts`, `src/shared/hooks/useVisits/useVisits.ts`, `src/pages/organization/$organizationSlug/today/hooks/useFloorActions/useFloorActions.ts`, `P/shared/hooks/useVisitFlowReturn/useVisitFlowReturn.ts`, `P/hooks/usePatientFileNavigation/usePatientFileNavigation.ts`, `P/timeline/PatientTimelinePage.tsx`, their colocated tests, `P/__tests__/integration/patient-switch.integration.test.tsx` | —                                         |
| 159, 163, 189 | `P/timeline/components/VisitFlow/use-visit-flow.ts`, `…/VisitFlow/visit-flow.ts`, `…/VisitFlow/flow-steps.tsx`, `src/shared/api/app/visits-contracts.ts`, `src/shared/hooks/useTreatments/useTreatments.ts`, `src/shared/hooks/useInvoices/useInvoices.ts`, their colocated tests (`VisitFlow.test.tsx`, `visit-flow.test.ts`, …)                                                                                                                                                                                               | — (share `use-visit-flow.ts`, so one row) |
| 95            | `P/images/shared/hooks/usePhotoAccess/usePhotoAccess.ts`, `P/images/PatientImagesPage.tsx`, `P/images/$imageId/PatientPhotoViewerPage.tsx`, `P/reports/PatientReportsPage.tsx`, `P/overview/components/ClinicalChipCard/ClinicalChipCard.tsx`, `P/overview/PatientOverviewPage.tsx`, `P/overview/components/FeedbackCard/feedback-access.ts`, their tests, the photos/reports test routers                                                                                                                                      | —                                         |
| 165           | `P/overview/components/FeedbackCard/*` and `P/overview/components/LogFeedbackPicker/*` promoted to `P/shared/components/`, `P/overview/PatientOverviewPage.tsx`, `P/timeline/PatientTimelinePage.tsx` or `P/timeline/components/OverviewBento/OverviewBento.tsx`, `P/hooks/usePatientFileNavigation/usePatientFileNavigation.ts`, the rail if needed, their tests                                                                                                                                                               | 187 (same files), 95 (same files)         |
| 193           | `src/shared/components/InvoiceDrawer/use-invoice-save.ts`, `…/InvoiceDrawer.tsx`, `…/invoice-paid-now.ts`, `…/use-invoice-drawer.ts`, their tests                                                                                                                                                                                                                                                                                                                                                                               | —                                         |
| 209           | `src/shared/hooks/usePayments/usePayments.ts`, its test                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | —                                         |
| 73            | server only (clinozy-be row 1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | —                                         |

## 5. State management map

- 187: the visit named in the URL (`appointment` search param, `patient-id.search.ts`); one visit read by id (TanStack Query, under the visits key).
- 159: treatments and bills of the visit polled each minute (Today's `TODAY_REFETCH_MS`) and read on mount; a fresh read before "nothing to bill".
- 189: no new state — a pure rule over the visit's stage, its bill and its prescriptions, run by the flow.
- 193: the saved bill's due carried in the save outcome.
- 209: money writes invalidate the `['app','messages']` reads.
- 95, 165, 163: derived from permissions and data already read.

## 6. Build notes

- **187** (`fe-routing-tenancy`): a card, Resume and `/visits/<id>` pass the visit id; the flow reads that visit, only while it is open and of this patient; with no id, the first open visit as today ([VC12](plans/decisions.md)).
- **159/163/189** (`react-best-practices`, `fe-http-forms-errors`): VC13, VC14, VC10, VC11; a `409` on the stage means it already moved.
- **95** (`fe-code-structure`): `access.can('patients','delete')` gates every Delete, Remove and Undo that the server guards with it (VC8).
- **165** (`fe-component-promotion`): the Feedback card on the Overview for review holders who cannot open Clinical notes (VC9); appointment reads only with `appointment:read`.
- **193** (`fe-http-forms-errors`): VC15; Ctrl+Enter still saves in one press.
- **209** (`react-best-practices`): VC16.

## 7. Deviations

n/a — Baseline `none`; no design source.

## 8. Verification

The `BRIEF.md` acceptance criteria (A-1 – A-11, clinozy-be `plans/acceptance.md`) and its Limits, each limit once by one small real test; a test per bug that fails before and passes after; the static gates (`pnpm validate:tokens && pnpm validate:theme-axis && pnpm validate:structure && pnpm validate:testids && pnpm type-check && pnpm lint`) and `pnpm health`; the bugs' steps on the running app with pictures; `AS-BUILT.md`, `done`, `frozen` in the last commit.

## 9. The route — the ordered ledger

| #   | Work item                                                                            | Kind       | Depends on              | Skill/driver                                   | Acceptance        | Assignee | Status |
| --- | ------------------------------------------------------------------------------------ | ---------- | ----------------------- | ---------------------------------------------- | ----------------- | -------- | ------ |
| 1   | Bug 187: each card opens its own visit                                               | structural | —                       | `fe-routing-tenancy`                           | A-1, A-2          | Claude   | done   |
| 2   | Bugs 159, 163, 189: the visit page reads again, package words, a paid visit moves on | structural | —                       | `react-best-practices`, `fe-http-forms-errors` | A-6, A-7, A-10    | Claude   | done   |
| 3   | Bug 95: Delete only with the right                                                   | structural | —                       | `fe-code-structure`                            | A-5               | Claude   | done   |
| 4   | Bug 165: reviews for Marketing and front desk                                        | structural | 1, 3                    | `fe-component-promotion`                       | A-8               | Claude   | done   |
| 5   | Bug 193: the saved bill's due                                                        | structural | —                       | `fe-http-forms-errors`                         | A-11              | Claude   | done   |
| 6   | Bug 209: the Activity column after money                                             | structural | —                       | `react-best-practices`                         | A-9               | Claude   | done   |
| 7   | New words in every locale (VC20)                                                     | copy       | 1–6 as they report keys | `fe-i18n-constants`                            | `pnpm sync:check` | Claude   | done   |
| 8   | Limit tests, reviews, gates, the running app                                         | verify     | 1–7, server 1           | `fe-kickoff-iteration` › Close                 | A-1 – A-11        | Claude   | done   |
