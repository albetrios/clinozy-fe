# Brief — Lane three (Patient file): nine edge-case bugs in notes, the patient form, prescriptions and the file's opening

## What changes

Nine bugs from "Clinozy QA · Round 1 · Edge Case Bugs (28 Dec 2026)", by their number there.

- **67 — A note on its way says so.** A team note shows "Sending…" until the server has it, also without internet; closing the tab asks first while a note is not saved.
- **74 — A failed note stays.** A note the server did not take stays in the list with "Not sent" and Retry, whatever is typed meanwhile. The Overview's smart note gives refused words back.
- **81 — A half-typed note is kept** while the member looks at another section and comes back: Team notes, the Overview's Team notes card and its smart note.
- **17 — A known number keeps the typed details.** A new patient on a person the clinic knows saves the typed gender, birth, address, second mobile, referral and marketing consent on that person. A typed detail that differs from the saved one is asked about; a different name asks whether the file is for the known person or for someone else on the same number.
- **26 — Your own half-saved edit is not someone else's.** After a save was cut in the middle, the next save goes through, changed or not. A real change by a colleague is still refused.
- **19 — A strength is not a quantity.** In the prescription's quick line and pad a quantity is read only when written `x8`; a bare number stays in the medicine's name.
- **21 — An allergy to one cephalosporin warns on every cephalosporin**, as the other families do.
- **77 — A cut or mistyped link says "not found"** and goes to its list: a patient link, and every record link that opens a drawer.
- **79 — The patient's name keeps its place on a phone** while a visit is open.

## Why

Medical words and personal details are lost without a message, a prescription can carry 500 tablets, an allergy goes unwarned, and a member is told a colleague saved when nobody did.

## Affected screens, entities and routes

- Screens: the patient file (layout, bar, Overview, Team notes, Activity), New patient and Edit patient, New prescription; every room whose record opens from the URL
- Entities: contact activity (note), contact, patient, clinical note, prescription item
- Routes: none change. Used: `POST /app/contacts/{contact_id}/activities/add-note`, `PATCH /app/contacts/{contact_id}`, `POST` and `PATCH /app/patients`

## Rules

- Nothing typed is dropped without the member seeing it.
- A saved detail is never overwritten by a typed one unless the member chose it.
- A number is shared only inside one household (server rule CT3).
- Permissions, routes and server answers do not change.

## Acceptance criteria

- [ ] A-1 Offline, an added note reads "Sending…"; closing the tab asks; back online it is saved once.
- [ ] A-2 A note that fails while the next one is typed stays with "Not sent" and Retry; the box keeps the next one; Retry saves it once.
- [ ] A-3 Smart-note words the server refused come back into the box beside what was typed since; closing the tab asks while words are being saved.
- [ ] A-4 A half-typed note (Team notes, Overview card) and smart note are still there after another section was opened; each patient has their own.
- [ ] A-5 New patient on a lead's number, and from `?fromLead=`: typed gender, age or birth date, address, second mobile, referral and marketing consent are on the file.
- [ ] A-6 A typed detail that differs from the saved one is asked about before the save; the answer is what is saved.
- [ ] A-7 A different name on a known number asks who the file is for; "someone else" opens the file on a new person with that number.
- [ ] A-8 An edit cut between its two calls, or after the server saved but before the answer, saves on the next try with changed values; a colleague's change is still refused.
- [ ] A-9 "Azithral 500 1-0-0 af 3d" outside the store list is "Azithral 500", 3 days, quantity 3; `x8` still sets 8, in the quick line and the pad.
- [ ] A-10 Allergy "Cefixime" warns on Cephalexin and Cefuroxime, and the other way round; penicillins, sulfa, tetracyclines and painkillers as before.
- [ ] A-11 A cut patient link toasts "Patient not found" and opens the list, with no request; a cut appointment, lead, payment or patient-record link likewise returns to its page.
- [ ] A-12 At 375px with a visit open the name starts beside the back button and "Riya Shah-Trivedi" shows in full.

## Out of scope

- Every other bug of the list; any server change; repairing a prescription or a patient saved wrong before this fix (the records do not say what was typed).
