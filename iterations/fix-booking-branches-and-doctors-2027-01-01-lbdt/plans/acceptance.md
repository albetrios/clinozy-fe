# fix-booking-branches-and-doctors-2027-01-01-lbdt — acceptance

The A-ids are the same as in `BRIEF.md` and clinozy-be's
[`plans/acceptance.md`](../../../../clinozy-be/iterations/fix-booking-branches-and-doctors-2027-01-01-lbdt/plans/acceptance.md).
The server-side proof is there. Test titles are written as `file › title`, and file paths are as in
[AS-BUILT](../AS-BUILT.md).

What "Result" means here:

- **pass (tests):** a website test in the working tree proves the item. The changed and new test files were run on
  2027-01-01: 939 of 940 passed. The one failure, `AppointmentDetails.test.tsx:296`, passed when its file was run alone.
- **pass (server):** the proof is clinozy-be's.
- **open:** nothing shows this yet. This includes every browser check of the bugs' steps at 1280 and 390 wide, which
  KICKOFF §8 asks for and which has no recorded result.

## Items

### A-1 · #105 · `BRIEF.md:57` · pass (tests); browser check open

**Item:** With the clinic's Hydrafacial at 90 minutes, the list shows "Hydrafacial 90 min" once. The visit is 90 minutes
long and linked to the offering. A clinic without offerings still books the four common treatments. Search finds both
kinds.

**Evidence:**

- `AppointmentDetails.test.tsx` › books its own Hydrafacial for 90 minutes, linked — the name shown once
- `AppointmentDetails.test.tsx` › offers the four built-ins to a new clinic with no offerings
- `appointment-form-model.test.ts` › the common treatments the clinic does not sell itself
- `AppointmentDetails.test.tsx` › finds both kinds in one search: the clinic’s own and a built-in it does not sell

### A-2 · #107 · `BRIEF.md:58` · pass (tests); browser check open

**Item:** With the clinic set to Dubai, the first free time shown can be booked, the red line shows Dubai time, and no
passed start can be tapped. India clinics work as before, also on a laptop in another zone.

**Evidence:**

- `useClinicTimeZone.test.tsx`, all tests
- `app-time.test.ts` › reads now, today and passed times in the clinic zone once it is set
- `app-time.test.ts` › keeps clinic time whatever zone the laptop is in
- `app-time.test.ts` › reads India time when no clinic zone is known
- `useAppClock.test.ts` › in a clinic whose Timezone is Dubai
- `OrganizationLayout.test.tsx` › runs every room on the clinic's own Timezone setting
- `AppointmentsDay.test.tsx` › draws the red line at the clinic’s Dubai time — not India’s, not the laptop’s (bug 107)

### A-3 · #114 · `BRIEF.md:59` · pass (tests); browser check open, including the phone

**Item:** A click on 1:15 PM on Day shows "Book Wed, Jan 27, 1:15 PM". Closing it and clicking another spot shows the new
time, also on a phone. A link with a time opens with that time. Copy still says "Pick a time".

**Evidence:**

- `AppointmentForm.test.tsx` › fills in the clicked time once it arrives — the last spot clicked wins
- `AppointmentForm.test.tsx` › never replaces a time the desk already picked

### A-4 · #118 · `BRIEF.md:60` · pass (tests) + pass (server)

**Item:** A 30-minute visit at 6:30 PM made 60 minutes with the doctor ending at 7 PM, or at 11:30 AM with the next
visit at noon, says "Pick a time". At 2:00 PM, with free time after, the time is kept. No message shows a code word. A
real day off still says the doctor is off.

**Evidence:**

- `AppointmentForm.test.tsx` › clears a time the longer visit no longer fits: "Pick a time"
- `AppointmentForm.test.tsx` › keeps a time the longer visit still fits
- `AppointmentForm.test.tsx` › judges only the new length's starts
- `appointment-form-model.test.ts` › why a picked time was cleared (bug 118)
- The server's plain sentences and the day off: clinozy-be A-4

### A-5 · #156 · `BRIEF.md:61` · pass (tests) + pass (server)

**Item:** On a checked-in visit, Type, Treatment, Doctor and Length cannot be tapped and the screen says why. A doctor
pick never wipes the locked time. Notes save. Before check-in every field can change. No message shows `checked_in`.

**Evidence:**

- `AppointmentDetails.test.tsx` › locks type, treatment, doctor and length after check-in and says why — reason and notes
  stay open
- `AppointmentDetails.test.tsx` › leaves every field open before check-in (bug 156)
- `AppointmentForm.test.tsx` › fixes type, doctor and length with the reason on screen — a note still saves
- `appointment-form-model.test.ts` › a visit whose time is locked (bug 156)
- The server: clinozy-be A-5

**Note:** the branch field locks too (a Standing deviation).

### A-6 · #162 · `BRIEF.md:62` · pass (tests); browser check open

**Item:** North staff start a visit for a Main patient, and it is at North and on the North board. With North picked at
the top, it is at North. Nobody starts one at a branch they do not work at. No message shows `branch_id`.

**Evidence:**

- `useVisits.test.tsx` › a member of North only starts a Main patient's walk-in at North
- `useVisits.test.tsx` › a member of both with North picked in the header starts it at North
- `useVisits.test.tsx` › starts nothing, and says why, for a member with no open branch
- `useVisits.test.tsx` › shows the server's own words when it refuses, never a field name
- `start-visit-branch.integration.test.tsx`

**Note:** the North board is not tested. When the branch is unclear, Start visit asks (a Standing deviation).

### A-7 · #198 · `BRIEF.md:63` · pass (tests) + pass (server)

**Item:** At Main, the list and the New treatment form have no Pico laser toning; at North they do. The server refuses it
at Main and refuses a switched-off one. A visit whose offering changed can still be moved. An offering without a branch
is sold everywhere.

**Evidence:**

- `AppointmentForm.test.tsx` › lists a treatment only where it is sold, and clears it when the branch changes
- `AppointmentForm.test.tsx` › keeps an old visit's treatment that is not sold at its branch
- `TreatmentDrawer.test.tsx` › New treatment — only what the branch sells (bug 198)
- `treatment-names.test.ts`
- `offerings-contracts.test.ts` › sells one without branches everywhere, one with branches only there
- The refusals and the move: clinozy-be A-7

### A-8 · #199 · `BRIEF.md:64` · pass (tests) + pass (server)

**Item:** With a default doctor set, New appointment starts with that doctor, and with another branch picked at the top,
with that branch's default doctor. Without one it never starts with an accountant or a marketing person. The doctor can
still be changed. A copied or moved visit keeps its doctor. A doctor clicked on Day wins.

**Evidence:**

- `AppointmentForm.test.tsx` › starts with the branch's default doctor (bug 199)
- `AppointmentForm.test.tsx` › never starts with the accountant or the front desk, even as the default
- `AppointmentForm.test.tsx` › keeps the doctor clicked on the Day calendar over the default
- `AppointmentForm.test.tsx` › shows the branch on a New visit, the header's first pick, and uses its default doctor
- `appointment-form-branch.test.ts` › the doctor a New visit starts with (bug 199)
- `branches-api.test.ts` › reads the branch's default doctor…
- `AppointmentForm.test.tsx` › starts a Copy with its visit’s own doctor, never the branch’s default (bug 199)
- `AppointmentForm.test.tsx` › keeps a moved visit’s doctor when its time changes, never the branch’s default (bug 199)
- The server: clinozy-be A-8

### A-9 · #201 · `BRIEF.md:65` · pass (tests); browser check open

**Item:** The form shows the branch, and it can be changed. With North and South picked, the visit goes to one of them,
shows on the page, and "Booked" names the branch. With one open branch, no branch is shown.

**Evidence:**

- `AppointmentForm.test.tsx` › books at the branch picked in the form, and says it
- `AppointmentForm.test.tsx` › shows no branch with one open branch
- `appointment-form-branch.test.ts` › takes the first picked in branch order when several are
- `useAppointments.test.tsx` › shows the visit on the board after booking it at a branch picked in the form (bug 201)

### A-10 · #202 · `BRIEF.md:66` · pass (tests) + pass (server)

**Item:** At Main a North-only doctor is not offered, a direct call is refused in plain words, and the free times say
the doctor does not work there. Owner and Admin are bookable anywhere. Every booked doctor sees the visit.

**Evidence:**

- `AppointmentForm.test.tsx` › offers only the doctors who work at the branch, and the owner
- `AppointmentForm.test.tsx` › offers an admin who is no doctor at every branch…
- `AppointmentForm.test.tsx` › says plainly when the doctor does not work at the branch
- `appointment-form-branch.test.ts` › who may be the doctor at a branch (bug 202)
- The refusal and the free times' reason: clinozy-be A-10
- "Every booked doctor sees the visit" is the server's: a doctor is booked only at a branch they work at, so the visit
  is in that branch's list. The website has no behaviour of its own here — the lists read the header's branches as
  they are (`appointments.params.ts`). clinozy-be `appointments-branch-rules.integration.test.ts` › a Vesu-only doctor:
  refused at Adajan (create, walk-in, move); the slots say why; › owner and admin are booked at any branch; a doctor of
  both branches at both
- clinozy-be `appointments-branch-rules.integration.test.ts` › every booked doctor sees the visit: an Adajan-only
  doctor finds it in their day list, a Vesu-only doctor does not

### A-11 · #202 · `BRIEF.md:67` · pass (tests) + pass (server)

**Item:** Taking a doctor off a branch says how many coming visits they still have there. Nothing is blocked and no visit
changes. The desk still reads the old visits.

**Evidence:**

- `BranchDrawer.test.tsx` › taking someone off the branch who still has visits to come there (#202)
- `UserDrawer.test.tsx` › taking a doctor off branches where they still have visits to come (#202)
- `branches-manage-api.test.ts` › says who an edit took off the branch…
- `organization-api.test.ts` › updateMember says which branches the change took them off…
- Unchanged visits: clinozy-be A-11

### A-12 · #203 · `BRIEF.md:68` · pass (tests)

**Item:** A visit of a switched-off or deleted treatment shows "Milk facial (not sold any more)". New visits do not offer
it. Saving a note keeps the treatment.

**Evidence:**

- `AppointmentDetails.test.tsx` › shows a booked treatment that is no longer sold by its saved name (bug 203)
- `AppointmentDetails.test.tsx` › keeps a new visit's pick empty rather than offer a treatment no longer sold
- `AppointmentForm.test.tsx` › shows a visit's switched-off treatment by name and keeps it when a note is saved

### A-13 · all bugs · `BRIEF.md:69` · pass (tests) + pass (server)

**Item:** Every limit above is proven by one small real test, and "two people at once" by two real saves sent together
to the server.

**Evidence:**

- The website's limits: [AS-BUILT › Limit list — proof](../AS-BUILT.md)
- Two saves at once: clinozy-be A-13, A-16 and A-18

### A-19 · #105, #107, #114, #162, #201, #203 · `BRIEF.md:43`–`BRIEF.md:53` · pass (tests)

**Item:** The website limits of these bugs are each proven by one small real test.

**Evidence:** [AS-BUILT › Limit list — proof](../AS-BUILT.md), their rows.

## Not covered here

The server-only items, A-14 to A-18, are proven in clinozy-be. The website's side of A-15 (the fields locked after a
reload) is A-5. The website's side of A-17 (a default doctor who left is skipped) is in A-8, through
`AppointmentForm.test.tsx` › skips a default doctor who left, then starts with the signed-in doctor.
