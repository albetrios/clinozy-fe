# fix-booking-branches-and-doctors-2027-01-01-lbdt — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md). Started
2027-01-01. Baseline: none, so no Standing deviations were carried in.

The website side of all eleven bugs (105, 107, 114, 118, 156, 162, 198, 199, 201, 202, 203). The server side of 118, 156,
198, 199 and 202, and the API contract, is in clinozy-be's sibling iteration of the same name
([its AS-BUILT](../../../clinozy-be/iterations/fix-booking-branches-and-doctors-2027-01-01-lbdt/AS-BUILT.md)). The website
reads every new server field as optional, so it also works with a server that does not send it yet (KICKOFF §6).

Paths below are short forms:

- `AppointmentForm/` is `src/shared/forms/AppointmentForm/`
- `patients/` is `src/pages/organization/$organizationSlug/patients/$patientId/`
- `branches/` is `src/pages/organization/$organizationSlug/branches/`
- `users/` is `src/pages/organization/$organizationSlug/users/`

Tests are named as `file › test title`.

## Rows

| #   | Ledger row | Planned                                                                                                                                                                               | Actually built                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Difference                                                                                                                                                                                                 | Why                                                                                                                                                                       | Decision                                                                                                    | Commit  | Reviewed                                                                         |
| --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------- |
| 1   | 1 — W1     | Bug 107: the clinic's time zone from the clinic profile                                                                                                                               | `useClinicTimeZone` (mounted once in `OrganizationLayout.tsx`) puts the profile's `timezone` in force. `app-time-zone.ts` holds the zone (`getAppTimeZone` / `setAppTimeZone` / `subscribeAppTimeZone`), and `app-time.ts` reads it at each call. `useAppClock`, `localeFormatPrefs` (auto zone) and the new `useAppToday` follow it. Drawers and pages that kept a one-time `appToday()` now use `useAppToday`, so their "today" moves with the zone. An unknown zone is ignored and reported once. Each clinic's zone is remembered on the device, so the first paint and a clinic switch run on it. Leaving the clinic area sets India again. See Bug 107 below.                                                                                                                                                                                                                                                                                                                                  | Remembered per clinic on the device (a new `clinic-time-zone` storage key in `tooling/identity/identity.mjs`). Also covers every drawer that holds a "today".                                              | With no remembered zone, the first paint of a Dubai clinic would run on India time until the profile loads.                                                               | [BB9](plans/decisions.md)                                                                                   | e065e92 | 2027-01-01 · independent reviewer agent, 2 rounds; every finding fixed · e065e92 |
| 2   | 2 — W2     | Bug 162 (+ the walk-in's doctor for 156): branch from the header → the home branch → the member's default; doctor from the usual doctor → the branch's default → the signed-in member | `useVisits.ts` `walkInBranches` picks the branch only from the member's open branches. One branch picked in the header, the member's only open branch or the clinic's only open branch is used as is. Otherwise the new `BranchChoiceDialog` asks, with the patient's home branch marked; it is mounted per patient file by `PatientFileLayout.tsx`. A dismissed choice books nothing. `walkInDoctor` takes the first who may be the doctor at that branch (`doctorAtBranch`): the usual doctor, then the branch's default doctor, then the signed-in member, then the first such team member. When nobody may, nothing starts and the form says why. Today's booking is checked in without reading the branch or the team. A refused doctor reads the team and the branches again. `visits-api.ts` asks for the walk-in's branch and doctor only when a walk-in is needed, and keys the write to that branch and doctor. `branches-api.ts` reads `default_doctor_membership_id`. See Bug 162 below. | An unclear branch is asked, not chosen by rule. Every doctor candidate must be allowed at the walk-in's branch.                                                                                            | A walk-in at a branch chosen by a fallback could be the wrong one. The server refuses a doctor who does not work at the branch (BB4).                                     | [BB10](plans/decisions.md), [BB4](plans/decisions.md)                                                       | e065e92 | 2027-01-01 · independent reviewer agent, 3 rounds; every finding fixed · e065e92 |
| 3   | 3 — W3     | Bugs 114, 118, 156, 105, 203: the booking form keeps what is true                                                                                                                     | `AppointmentForm/`: a Day-view time that arrives late fills the form, and the last click wins (114). A picked time is checked against the free times for the new length and cleared with a reason (118). After check-in the form locks type, treatment, doctor, length and branch, with a reason (156). The clinic's own treatment hides its built-in twin (105). A saved treatment that is no longer sold shows by its saved name (203). Built in `appointment-form-model.ts`, `use-appointment-form-state.ts`, `AppointmentForm.tsx`, `AppointmentDetails.tsx`, `AppointmentFormBlocks.tsx`, `DateTimeStep.tsx`, `use-appointment-save.ts` and `appointment-form.constants.ts`, with new words in every `src/locales/*/app.json`. See each bug below.                                                                                                                                                                                                                                              | The branch field also locks after check-in.                                                                                                                                                                | A review of bug 156: the server refuses a branch change after check-in too.                                                                                               | [BB3](plans/decisions.md), [BB7](plans/decisions.md), [BB11](plans/decisions.md)                            | e065e92 | 2027-01-01 · independent reviewer agent, 2 rounds; every finding fixed · e065e92 |
| 4   | 4 — W4     | Bugs 199, 201, 202, 198: default doctor, branch picker, doctors and treatments by branch                                                                                              | The new `AppointmentForm/appointment-form-branch.ts` has `bookingBranchId`, `branchReach`, `bookableAt`, `staffAtBranch` and `startingDoctorAt`. The new `src/shared/api/app/doctor-roles.ts` has `doctorCapability` and `doctorAtBranch`. `soldAtBranch` in `offerings-contracts.ts` and `treatmentsSoldAt` in `appointments-contracts.ts` decide what a branch sells. In `useAppointments.ts`, "Booked" names the branch when the clinic has two or more open branches. New treatment offers only what the session's branch sells (`treatments/components/TreatmentDrawer/treatment-names.ts`, `PatientTreatmentsPage.tsx`). The patient file's prescription and treatment forms start with a doctor only (`PatientStaffPicker/use-default-staff.ts`). The branch-form hints tell only what is true (`BranchDrawerFields.tsx`). See the bugs below.                                                                                                                                                | See Standing deviations: clinic-made roles, Owner and Admin, the fallback without roles, the branch-form hints. The patient file's staff picker and the branch-form hints were not in the row's file list. | The Doctor field offers whoever the server will book (BB4). The default-staff bug (156/199) lived in the patient file's picker too. Bug 199 asks that every hint be true. | [BB4](plans/decisions.md), [BB5](plans/decisions.md), [BB8](plans/decisions.md), [BB12](plans/decisions.md) | e065e92 | 2027-01-01 · independent reviewer agent, 3 rounds; every finding fixed · e065e92 |
| 5   | 5 — W5     | Bug 202: taking a doctor off a branch says how many of their visits are still to come                                                                                                 | `branches-manage-api.ts` reads `meta.removed_members`. `BranchDrawer.tsx` and `use-branch-save.ts` say "‹name› still has ‹n› coming visits at ‹branch›", with a link to that doctor's visits; a therapist gets no link. `organization-api.ts` reads `meta.removed_branches` on a member edit and an invite, and `UserDrawer.tsx` and `use-user-save.ts` say the same. After an edit or an invite, the team directory is read again. The message is in every `branches.json` and `users.json`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | The member form (edit and invite) says it too, not only Settings › Branches › People.                                                                                                                      | The server answers the count on those paths too (its RC-7, RC-8). A member's branches change there as well.                                                               | [BB6](plans/decisions.md)                                                                                   | e065e92 | 2027-01-01 · independent reviewer agent; finding fixed · e065e92                 |
| 6   | 6 — verify | Limit tests, reviews, gates, the running app                                                                                                                                          | Tests cover each limit (Limit list below). `pnpm health` on 2027-01-01 (the tree committed as e065e92): every phase PASS — format, lint (0 errors), biome, docs lint, type-check, the full unit suite (`pnpm test`), build, size, tsdoc, knip, validate:tokens, logical, no-bare-intl, theme-axis, theme-catalog, testids, identity, structure and the agent-os checks. The `AppointmentDetails.test.tsx` test that failed once in an earlier combined run passed in the full suite. The browser checks on the running app (both widths) are recorded in the iteration's proof after the merge.                                                                                                                                                                                                                                                                                                                                                                                                      | The browser checks run on the test site after the merge.                                                                                                                                                   | The test site gets the merged server first.                                                                                                                               | —                                                                                                           | e065e92 | 2027-01-01 · main session · e065e92                                              |

## Per bug — what was built, where, and the proof

### Bug 105: the clinic's own Hydrafacial

- **Built:**
  - `offeredCommonTreatments` (`appointment-form-model.ts`) offers a built-in common treatment only when the clinic has no
    treatment of that name. The match ignores spacing and case, and counts clinic treatments at any branch and in any
    state. It offers none while the clinic's list is loading.
  - The Treatment type chip books the clinic's own "Treatment", with its length and offering (`treatmentTypePick`).
  - A product or a consultation with the name does not hide the built-in one.
  - An old built-in visit keeps its own name and length.
- **Tests:**
  - `AppointmentDetails.test.tsx` › the clinic's own treatment of a common name (bug 105): books its own Hydrafacial for
    90 minutes, linked — the name shown once; never offers the built-in twin of one switched off or sold at another
    branch; offers no built-in while the clinic's list loads; offers the four built-ins to a new clinic with no offerings.
  - `AppointmentDetails.test.tsx` › the Treatment type chip (bug 105), all three tests.
  - `AppointmentDetails.test.tsx` › shows an old built-in visit by its own name and length.
  - `appointment-form-model.test.ts` › the common treatments the clinic does not sell itself; what the Treatment type chip
    books.
  - `AppointmentForm.test.tsx` › never offers the built-in twin of a treatment the clinic switched off.

### Bug 107: the clinic's time zone

- **Built:** row 1.
- **Tests:**
  - `useClinicTimeZone.test.tsx`, all 13 tests: the profile's zone in force; India unchanged; an unknown zone reported once;
    the first paint on the remembered zone; remembered per clinic; a clinic switch never falls back to India; lists read
    again only on a real change and only for this clinic; a StrictMode remount; a zone changed in Settings without a
    reload; back to the default on leaving.
  - `app-time.test.ts` › the clinic's own timezone: India time by default; now, today and passed times in the clinic zone;
    an unknown zone ignored; keeps clinic time whatever zone the laptop is in.
  - `useAppClock.test.ts` › in a clinic whose Timezone is Dubai.
  - `useLocaleFormat.test.ts` › with no zone picked, the clinic's own Timezone.
  - `OrganizationLayout.test.tsx` › runs every room on the clinic's own Timezone setting.
  - The surfaces that follow the zone: `AppointmentCard.test.tsx` (Check in on the clinic's visit day), `DayCloseDrawer`,
    `useDayLabel`, `useTodayFloorView`, `AppSplashSlot`, `DateTimePrefsCard` and `DatePicker` tests.
  - `AppointmentForm.test.tsx` › today is the clinic's, once its zone is known; rechecks a kept time when the clinic's zone
    moves today past it.
- **Side fix:** `useAppClock` and `useTaskDueLabel` now write the year of a date relative to the `now` they read at, not
  the real date. Tests: `useAppClock.test.ts` › read at a `now` passed in…; `useTaskDueLabel.test.ts` › read at `now`….

### Bug 114: the clicked Day spot

- **Built:**
  - `use-appointment-form-state.ts` follows the New form's prefill (the day, time and doctor it was made from).
  - A clicked time that arrives late fills the form.
  - When two spots are clicked, the last one is used.
  - A time the desk already picked is never replaced.
- **Tests:**
  - `AppointmentForm.test.tsx` › a clicked Day spot whose time arrives late (bug 114): fills in the clicked time once it
    arrives — the last spot clicked wins; never replaces a time the desk already picked.
  - `AppointmentForm.test.tsx` › checks a clicked time that arrives after the length changed (bugs 114 and 118).

### Bug 118: a longer visit

- **Built:**
  - When the length changes under a picked time, `timeNeedsCheck`, `freeTimeCheck` and `clearedTimeReason` check that time
    against the new length's free times only, never against old free times still on screen. A time that no longer fits is
    cleared with "‹time› no longer fits a ‹n›-minute visit · pick a time", or "‹time› has passed · pick a time".
  - A time off the grid (an old 10:10 visit) is kept, and the save leaves it to the server.
  - The free times say "This doctor does not work at this branch" for the new `doctor_not_at_branch` reason.
- **Tests:**
  - `AppointmentForm.test.tsx` › a longer visit than its picked time holds (bug 118), all five tests.
  - `appointment-form-model.test.ts` › a picked time after a new length (bug 118); why a picked time was cleared.

### Bug 156: after check-in

- **Built:**
  - Once the visit's time is locked, the form keeps type, treatment, length, doctor, branch and time unchanged and says
    why: "This visit has started · type, treatment, doctor and length can no longer change". Reason and notes stay open.
  - The walk-in's doctor is chosen by Start visit, never the first of the team (row 2).
  - The patient file's doctor picker never starts with a member who is not a doctor.
- **Tests:**
  - `AppointmentDetails.test.tsx` › locks type, treatment, doctor and length after check-in and says why — reason and notes
    stay open; fixes the branch of a checked-in visit and says why; leaves every field open before check-in.
  - `AppointmentForm.test.tsx` › a checked-in visit (bug 156): fixes type, doctor and length with the reason on screen — a
    note still saves.
  - `appointment-form-model.test.ts` › a visit whose time is locked (bug 156).
  - `usePatientFileNavigation.test.tsx` › leaves the walk-in's doctor to Start visit.
  - `PatientStaffPicker.test.tsx`: the new doctor-default tests.

### Bug 162: a walk-in at another branch

- **Built:** row 2.
- **Tests:**
  - `useVisits.test.tsx` › the walk-in's branch (bug 162), all five tests.
  - `useVisits.test.tsx` › only a doctor who works at the walk-in's branch (review of bug 162), all nine tests, including a
    click before the header has loaded, the write's key, a double click starting one visit, and the server's own words
    shown, never a field name.
  - `useVisits.test.tsx` › useStartVisit — a booking of today…, a branch that is not clear is asked…, a doctor the server
    refuses….
  - `BranchChoiceDialog.test.tsx`, all six tests.
  - `start-visit-branch.integration.test.tsx` › asks which branch, and books the walk-in at the branch picked: North; Esc
    sends nothing and says nothing.
  - `visits-api.test.ts` › checks in today's booking without asking where or with whom; books nothing when the branch
    choice is dismissed.

### Bug 198: treatments by branch

- **Built:**
  - `soldAtBranch`: an offering with no branches is sold everywhere. The rule is shared by bill lines, the appointment form
    and New treatment.
  - The form lists only the treatments the branch sells, and clears a treatment that is not sold at the new branch.
  - An old visit's treatment that is not sold at its branch is kept and marked "(not sold at this branch)".
  - New treatment offers only what the session's branch sells, and keeps every treatment on an edit.
- **Tests:**
  - `offerings-contracts.test.ts` › where an offering is sold (bug 198).
  - `appointments-api.test.ts` › keeps where each is sold, and lists at a branch only what it sells.
  - `AppointmentForm.test.tsx` › treatments sold at the branch (bug 198), both tests; says an old visit's treatment sold at
    another branch is "not sold at this branch", and keeps it.
  - `TreatmentDrawer.test.tsx` › New treatment — only what the branch sells (bug 198).
  - `treatment-names.test.ts`, both tests.

### Bug 199: the default doctor

- **Built:**
  - `startingDoctorAt` starts with the branch's default doctor, if they may be the doctor there. Otherwise it takes the
    signed-in member if they may, then the first team member who may, else nobody.
  - Only Doctor and Owner count as doctors (`DOCTOR_PRESETS`).
  - A doctor handed over from the Day view wins.
  - When the branch changes, a Doctor field the person has not touched takes the new branch's default doctor.
  - The branch-form hints tell only what is true (a Standing deviation).
- **Tests:**
  - `AppointmentForm.test.tsx` › the branch and who can be booked there: starts with the branch's default doctor; never
    starts with the accountant or the front desk, even as the default; skips a default doctor who left; starts with nobody
    when nobody can be the doctor; keeps the doctor clicked on the Day calendar; picks the new branch's doctor for an
    untouched field.
  - `appointment-form-branch.test.ts` › the doctor a New visit starts with (bug 199), all five tests.
  - `branches-api.test.ts` › reads the branch's default doctor, and none from a server that does not send it.
  - `doctor-roles.test.ts`, all seven tests.
  - `BranchDrawer.test.tsx` › promises only what the defaults do.

### Bug 201: the branch in the form

- **Built:**
  - `bookingBranchId` picks the branch a New booking starts at. It takes the header's pick; with several picked, the first
    in branch order. Otherwise it takes the main branch, else the first. Only open branches count.
  - A New form shows the branch picker when the person has two or more open branches. A saved visit shows it when another
    open branch exists.
  - "Booked … at ‹branch›" is shown when the clinic has two or more open branches.
- **Tests:**
  - `appointment-form-branch.test.ts` › the branch a New booking starts at (bug 201), all four tests.
  - `AppointmentForm.test.tsx` › shows the branch on a New visit, the header's first pick, and uses its default doctor;
    books at the branch picked in the form, and says it; shows no branch with one open branch; never shows an old
    branch's times after the branch changed; books once on a double click.

### Bug 202: doctors by branch

- **Built:**
  - `bookableAt` and `staffAtBranch` decide who the Doctor field offers at a branch (Standing deviations).
  - An old visit's doctor who no longer works at its branch is kept and marked "(not at this branch)".
  - A hand-picked doctor who does not work at a newly picked branch is cleared with a notice.
  - Row 5 covers taking a doctor off a branch.
- **Tests:**
  - `AppointmentForm.test.tsx` › offers only the doctors who work at the branch, and the owner; offers an admin who is no
    doctor at every branch…; offers who works at the branch when the roles cannot be read…; offers a member of the
    clinic's own role where they work, never preselected; keeps an old visit's doctor who no longer works at its branch,
    marked; says plainly when the doctor does not work at the branch.
  - `appointment-form-branch.test.ts` › who may be the doctor at a branch (bug 202); the Doctor field when the roles are
    not known, and the clinic's own roles.
  - `BranchDrawer.test.tsx` › taking someone off the branch who still has visits to come there (#202), all seven tests.
  - `UserDrawer.test.tsx` › taking a doctor off branches where they still have visits to come (#202), all six tests.
  - `branches-manage-api.test.ts` and `organization-api.test.ts`: the `removed_members` and `removed_branches` reads,
    including an older server that does not send them.
  - `use-user-save.test.tsx` › refreshes the team directory the booking forms' doctor lists read.

### Bug 203: a switched-off treatment

- **Built:**
  - A saved visit's treatment that is no longer on the list is kept as `SavedTreatment` and shown as "‹name› (not sold any
    more)". Saving a note keeps it.
  - A new visit, or a Copy, asks for a treatment again rather than offer it.
  - When the clinic switches off a treatment that was just picked, the form says so.
- **Tests:**
  - `AppointmentDetails.test.tsx` › shows a booked treatment that is no longer sold by its saved name; keeps a new visit's
    pick empty rather than offer a treatment no longer sold.
  - `AppointmentForm.test.tsx` › shows a visit's switched-off treatment by name and keeps it when a note is saved; asks
    for the treatment again in a Copy of a visit whose treatment is switched off; says so when the clinic switches off the
    treatment just picked.
  - `use-appointment-save.test.tsx` › saveProblem — a treatment still to pick.

## Limit list — proof

| Bug | Limit (`BRIEF.md` › Limits)                                                            | Test                                                                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 105 | old visits keep their saved name and length                                            | `AppointmentDetails.test.tsx` › shows an old built-in visit by its own name and length — never the clinic's                                                                                                |
| 105 | the built-in twin is never picked while the list loads                                 | `AppointmentDetails.test.tsx` › offers no built-in while the clinic's list loads; `appointment-form-model.test.ts` › offers none while the clinic's list loads                                             |
| 105 | a clinic item of the name at another branch, or switched off, still hides the built-in | `AppointmentDetails.test.tsx` › never offers the built-in twin of one switched off or sold at another branch                                                                                               |
| 107 | every member sees clinic time, whatever the laptop's zone                              | `app-time.test.ts` › keeps clinic time whatever zone the laptop is in; `useClinicTimeZone.test.tsx` › puts the clinic's zone in force once the profile loads, for every member                             |
| 107 | a zone changed in Settings applies without a reload                                    | `useClinicTimeZone.test.tsx` › follows a zone changed in Settings without a reload, and re-renders its readers                                                                                             |
| 114 | two quick clicks: the last spot wins; a picked time is never replaced                  | `AppointmentForm.test.tsx` › fills in the clicked time once it arrives — the last spot clicked wins; never replaces a time the desk already picked                                                         |
| 118 | the time is cleared only from the new length's free times                              | `AppointmentForm.test.tsx` › judges only the new length's starts — never the old ones still on screen                                                                                                      |
| 118 | someone takes the time meanwhile: a plain sentence                                     | server: clinozy-be A-14                                                                                                                                                                                    |
| 156 | a form opened before check-in, saved after; locked after a reload                      | refusal: clinozy-be A-15; the locked fields: `AppointmentForm.test.tsx` › fixes type, doctor and length with the reason on screen — a note still saves                                                     |
| 162 | a North-only member starts at North; both with North picked, at North                  | `useVisits.test.tsx` › a member of North only starts a Main patient's walk-in at North; a member of both with North picked in the header starts it at North                                                |
| 162 | "All branches"                                                                         | the branch is asked (Standing deviations): `useVisits.test.tsx` › asks between the branches the member works at when the header shows them all; `start-visit-branch.integration.test.tsx`                  |
| 162 | a double click starts one visit                                                        | `useVisits.test.tsx` › a double click starts one visit; a double click asks once and starts one visit                                                                                                      |
| 198 | two people at once; a stale list                                                       | server: clinozy-be A-16                                                                                                                                                                                    |
| 198 | a visit whose offering changed can still be moved                                      | `AppointmentForm.test.tsx` › keeps an old visit's treatment that is not sold at its branch; server: clinozy-be A-16                                                                                        |
| 199 | the header's branch decides the default                                                | `AppointmentForm.test.tsx` › shows the branch on a New visit, the header's first pick, and uses its default doctor; `appointment-form-branch.test.ts` › follows the branch: another branch, another doctor |
| 199 | a default doctor who left or is not active is skipped                                  | `AppointmentForm.test.tsx` › skips a default doctor who left, then starts with the signed-in doctor; server: clinozy-be A-17                                                                               |
| 201 | two or more branches: a picker, filled with a picked branch                            | `AppointmentForm.test.tsx` › shows the branch on a New visit, the header's first pick…; `appointment-form-branch.test.ts` › takes the one branch picked in the header                                      |
| 201 | a branch closed meanwhile                                                              | `appointment-form-branch.test.ts` › ignores a branch closed since it was picked; the server refuses (existing rule)                                                                                        |
| 202 | two people at once; Owner and Admin anywhere                                           | server: clinozy-be A-18; the picker: `AppointmentForm.test.tsx` › offers only the doctors who work at the branch, and the owner                                                                            |
| 202 | a removed doctor's visits stay readable                                                | server: clinozy-be A-18; `AppointmentForm.test.tsx` › keeps an old visit's doctor who no longer works at its branch, marked                                                                                |
| 203 | a deleted or switched-off offering shows its saved name; a saved note keeps it         | `AppointmentForm.test.tsx` › shows a visit's switched-off treatment by name and keeps it when a note is saved                                                                                              |

## Revisions to upcoming rows

None. No row was added, removed or reordered.

## Summary

- **Planned, not built:** none.
- **Built, not planned:**
  - Start visit's branch question (`BranchChoiceDialog`, `BranchChoiceSlot`).
  - The clinic zone remembered per clinic on the device, and `useAppToday` in the drawers and pages that hold a "today".
  - The branch field locked after check-in.
  - The patient file's doctor picker (`use-default-staff.ts`) starts with a doctor only.
  - The branch-form hints.
  - The coming-visits message on the member form (edit and invite).
  - A `tests/ci/branch-filter.policy.test.ts` owner entry for `useVisits.ts`.
  - The year written against `now` in `useAppClock` and `useTaskDueLabel`.
- **Open at Close:**
  - The static design gates, the visual baseline set and the browser checks of the bugs' steps at 1280 and 390 wide:
    none has a recorded result.
  - Every row's `Reviewed` cell is open.
  - The one flaky result above: `AppointmentDetails.test.tsx:296` failed in the combined run and passed alone.
  - The ledger Status column and the README status were not changed by this write-up.
- **Follow-ups for the next iteration:** out of scope by `BRIEF.md`: the same silent branch default in Receive payment
  (bug 194) and the bill (bug 149).

## Standing deviations

| Item                                    | Design says                                                                                                                | Built as                                                                                                                                                                                                                                                                                        | Since iteration | Decision                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ---------------------------------------------------- |
| Clinic-made roles in the Doctor field   | BB8: start with the default doctor, then the signed-in member if a doctor there, then the first member who can be a doctor | A member holding one of the clinic's own roles (no preset) is **offered** as doctor at a branch they work at, but **never preselected**. Only Doctor and Owner start a visit. The website cannot read which permissions a clinic-made role carries. (`bookableAt`, `startingDoctorAt`)          | this iteration  | [BB8](plans/decisions.md)                            |
| Owner and Admin at every branch         | BB4: only who works at the branch; a member whose role reads every branch (`branch:read`) is bookable anywhere             | Every Owner and Admin is **offered** at every branch. An Admin who is not a doctor is never preselected and never a walk-in's doctor. A clinic-made role with `branch:read` counts only at its own branches. (`bookableAt`, `EVERY_BRANCH_PRESETS`)                                             | this iteration  | [BB4](plans/decisions.md)                            |
| Branch-form default hints               | Bug 199: "the therapist and front desk hints are true, or the hint is removed"                                             | The doctor says "preselected in forms here". The front desk says "gets the visit confirmation tasks here". The therapist and the pharmacist have **no hint**, because no form reads them. (`BranchDrawerFields.tsx` `defaultHint`)                                                              | this iteration  | bug 199                                              |
| The walk-in's branch when it is unclear | BB10: the single branch picked at the top → the patient's home branch if the member works there → the member's default     | When the header shows every branch, or several the member works at, Start visit **asks** which branch (`BranchChoiceDialog`). The patient's home branch is preselected and marked when it is one of the choices. Cancel books nothing. It decides without asking only when one branch is clear. | this iteration  | [BB10](plans/decisions.md)                           |
| The clinic time zone on the device      | BB9: the website reads the zone from the clinic profile                                                                    | Read from the profile, and also **remembered per clinic on the device** (`localStorage`, key `‹namespace›:clinic-time-zone:‹organization›`). It is used for the first paint and a clinic switch until the profile loads. It is only a hint; the profile's zone replaces it.                     | this iteration  | [BB9](plans/decisions.md)                            |
| The Doctor field without roles          | BB4 / BB8: doctors who work at the branch                                                                                  | When the roles (`GET /app/roles`) cannot be read or are still loading, the field **offers every member of the branch**, so the list is never empty. A New visit starts only on the branch's default doctor, else on nobody. (`bookableAt`, `startingDoctorAt`)                                  | this iteration  | [BB4](plans/decisions.md), [BB8](plans/decisions.md) |
| The branch field after check-in         | BB3: type, treatment, doctor and length are locked; reason and notes stay open                                             | The **branch** also locks, with the same reason shown                                                                                                                                                                                                                                           | this iteration  | [BB3](plans/decisions.md)                            |
