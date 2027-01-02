# `pages/organization/$organizationSlug/patients/$patientId/overview` — Clinical notes

Route: `/organization/$organizationSlug/patients/$patientId/overview` — a section of the
patient file (KICKOFF §6.6, D26; H:780–826; `patient-file.md:48–57`). It renders in the file
layout's content column through the family's section frame
(`../shared/components/PatientSection/`) — its title, and no "New …" (the section has none).

The section (L-43) is a 12-column grid that measures its own width (`@container`, F8): the
four chip cards — Complaints blush, Diagnosis lav, Treatment suggestions sage, Future
suggestions sky — span it, then half from 620px, then a quarter from 980px; under them the
shared Offering suggestions card (`variant="file"`, prices hidden) and the Feedback card, both
collapsed at first and brought into view as they open (`@/lib/reveal-in-scroller.ts`).

- **Chip cards** read and write the patient's clinical notes on clinozy-be
  (`GET` / `POST` / `DELETE /app/patients/:patient_id/clinical-notes`, `POST …/restore`;
  api-integration §5.4): one note per chip, never edited — Complaints `complaint`, Diagnosis
  `diagnosis`, Treatment suggestions `treatment_suggestion`, Future suggestions
  `future_suggestion` (`../shared/patient-clinical.ts`). Enter adds a chip (one `POST`), ×
  (Patients delete, below) removes one (a delete with reason `not_needed`, Q24) and its toast "<chip> removed" offers
  Undo (`restore`); either shows at once (a chip still saving is faded, and closing the tab asks first) and comes back if
  refused (its error toasts), a refused chip's words into the card's input. A half-typed chip is kept while
  another section is open. The
  API's findings and safety checks have no card in the design, so none shows. The Diagnosis
  card is free text, as drawn — no pick from the `/app/patient-diagnoses` catalogue. A note
  carries no "added since the last visit" marker, so the chips added during this visit to the
  file stand in for it (the ring and the "1 new" pill). Bars while the notes load; a failed
  read says why in the four cards' place, with "Try again".
- **Feedback** (`../shared/components/PatientFeedback/`, shared with the Overview section,
  which shows it to a member who may not open Clinical notes — `feedbackSectionOf` in
  `../shared/patient-feedback.ts`) reads every check-in and review of the patient on clinozy-be, newest first
  (`listPatientFeedback`: `GET …/check-ins` and `GET …/reviews`, every page; `@/shared/hooks/useFeedback/`),
  once the card opens — "Loading…", or why the read failed, with "Try again": the type chips, the carousel
  (three cards per view, two below 760px of card width), "Load more" by six, Edit (the card's
  drawer route, `?from=overview`), Remove with its reason and Undo (`DELETE`, `…/restore`), and
  "Log action ⌄" on a card that needs action (`…/actions`; `needs_action` is the server's).
- **Log feedback ⌄** opens the stacked picker; its chips open the check-in and review drawer
  routes (`../check-ins/`, `../reviews/`), which show this section behind them.

Patients edit (`patient:update`) adds notes and logs check-ins; removing a note or a check-in
(and its Undo) takes Patients delete (`patient:delete`) too, as the server asks (VC8) — without
it the chips show no ×. Reviews take their own codes (`useReviewAccess`). Without Patients edit
the cards read.
Gated by the file layout (membership, the `app-patients` module, the org status, and
`patient:clinical_record:read` — the notes' read code); in-room access is `useAppAccess`.
Registered in `src/app/routes/routeTree.tsx` through the file's one lazy module
(`../patient-id.sections.ts`).

## Files

| File                           | Responsibility                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------- |
| `overview.route.tsx`           | Route marker — exports `Component` rendering `PatientOverviewPage`.                           |
| `overview.manifest.ts`         | Manifest — `kind: 'leaf'`, permission `organization:read`, module `app-patients`.             |
| `overview.constants.ts`        | The chip cards' tones and copy keys (`CLINICAL_KEYS`), their test ids.                        |
| `PatientOverviewPage.tsx`      | The section: the grid, a chip's removal and Undo, the plan card, `PatientFeedback`.           |
| `components/ClinicalChipCard/` | One chip card: dot, title, "1 new", chips with × (`canRemove`), the dashed input (`canEdit`). |

The Feedback card, its picker and their wiring live in the family's shared layer, since the
Overview section renders them too: `../shared/components/FeedbackCard/` (header, type chips,
carousel, cards, Remove and Log action; copy keys and test id in `../shared/components/FeedbackCard/feedback-card.constants.ts`),
`../shared/components/LogFeedbackPicker/` (Check-in, Treatment feedback, Review) and
`../shared/components/PatientFeedback/` (the card, the picker and a card's Edit over the section
it sits on, `?from=`; `useFeedbackAccess`).

The chip cards read and write the notes through `../shared/hooks/useClinicalLists/` — the
family's, since the Overview's Clinical card and smart note write them too (L-46) — on the
shared `@/shared/hooks/useClinicalNotes/` (`@/shared/api/app/clinical-notes-api.ts`).

## Test ids

`patient-section-overview` — the section's root; `clinical-card-<field>` (`-chip`, `-new`,
`-input`), `retry-error` (the notes' or the feedback's failed read), `feedback-card` (`-toggle`, `-log`,
`-loading`, `-type-<type>`, `-item` and its `-edit`, `-remove`, `-log-action`,
`-action-<kind>`, `-action`; `-previous`, `-next`, `-load-more`, `-empty`), `log-feedback-picker` (`-check-in-visit`, `-treatment-<id>`, `-review-<source>`)
(`docs/reference/e2e-testids-inventory.md` › Patient file feedback).
