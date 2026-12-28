# Brief — saving never doubles, hangs, loses or misblames; the booking form keeps what the desk chose

Lane 2 of the Round 1 edge-case bug list (28 December 2026), bugs 68, 4, 70, 76, 73, 32, 72, 69, 36 and 78.

## What changes

1. **Bug 68** — once a save works, the older "Couldn’t save · Retry" message goes away, and a Retry can never run beside another save or after the form has closed.
2. **Bug 4** — a save whose answer was lost says "Not sure it was saved", never "Not saved". Saving again, with the same or corrected values, never makes a second record: when the first one got through, the form says so.
3. **Bug 70** — saving with no internet fails at once with "Not saved · your changes are kept" and "Retry save"; the form can be left, and closing the tab asks first.
4. **Bug 76** — while a form says "Saving…", the browser's Back and Forward are held like × and Cancel, and reloading or closing the tab asks first.
5. **Bug 73** — a retry after a half-saved booking sends only the part that is missing.
6. **Bug 32** — Confirmed picked again after moving a confirmed visit is saved.
7. **Bug 72** — a save refused because someone else saved first offers Reload everywhere, reads the record again, and opening the record again never shows the old copy.
8. **Bug 69** — New appointment asks "Discard changes?" once something was typed or picked.
9. **Bug 36** — Cancel visit shows only while the server would accept it (Scheduled, Confirmed).
10. **Bug 78** — the four visit steps can be read in full on a phone, in every language.

## Why

Staff on weak clinic internet write money and prescriptions twice, lose typed notes, or are blamed for a change nobody else made.

## Affected screens, entities and routes

- Screens: every side drawer that saves; the appointment form; the lead drawer; the Medical supplier, medicine, manufacturer, MR and purchase order drawers; the user drawer
- Entities: none
- Routes: none — clinozy-be already refuses a reused idempotency key with other values (`422 idempotency_key_reuse`)

## Rules

- One opening of a create form makes one record, whatever its values, until one save succeeds.
- "Not saved" is said only when the request never left or the server refused or failed it.
- The visit status moves are the one transition table (`APPOINTMENT_FLOW`).

## Acceptance criteria

- [ ] 68: fail a save once, save with the footer button: one record, no Retry message left — drawer and appointment form
- [ ] 4: drop the answer of a ₹1,000 receipt, change it to ₹1,200, retry: one receipt, and the form says the first save went through
- [ ] 4: the same when the first request never arrived: one receipt of ₹1,200
- [ ] 70: go offline, save: "Not saved · your changes are kept" and "Retry save" within two seconds; × works; back online, Retry saves once
- [ ] 76: Back during "Saving…" keeps the form and its text; a finished save still closes the form
- [ ] 73: the reason saves, Confirm fails once, Retry: Confirmed, one message, nobody blamed
- [ ] 32: a confirmed visit moved and confirmed again is saved Confirmed at the new time
- [ ] 72: a lead, an appointment and each Medical record changed by a colleague offers Reload, then saves; opening again shows the new data
- [ ] 69: × on a New appointment with a typed reason asks; an untouched one closes at once
- [ ] 36: no Cancel visit on a checked-in visit; still there on Scheduled and Confirmed
- [ ] 78: Scheduled, Confirmed, Checked in, Completed read in full at 320, 375 and 390 px, in all eleven languages

## Out of scope

Changes to clinozy-be; an "undo check-in" on the appointment form.
