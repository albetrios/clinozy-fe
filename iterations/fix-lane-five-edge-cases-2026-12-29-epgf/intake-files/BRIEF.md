# Brief — Lane five (Whole app, Leads): app updates, saved views, small screens

Iteration 5 of "Clinozy QA · Bug hunt" (28 Dec 2026), bugs 21 to 25, by their number there. Website only.

## What changes

1. **Bug 21 — An update never empties a form.** While a form is open, text is typed and not sent, or something is still being saved, a new version waits. "Update available · Refresh now" stays, and the page updates once the work is saved or closed.
2. **Bug 22 — The chat opens on a channel the person has.** When the person's details arrive after their messages, the composer chooses again, unless somebody picked a channel or typed. WhatsApp cannot be sent to a person known not to be on WhatsApp, in every place that shows the chat.
3. **Bug 23 — Open tabs share the saved choices.** Saved views, hidden columns, photo size and chat width are read fresh before each write, and the other tabs hear of a change.
4. **Bug 24 — The phone's month is free.** In Month, "New appointment" leaves the corner for the empty space beside Agenda · Day · Month. Nothing lies on a day.
5. **Bug 25 — A low screen gives its room to the form.** On a phone held sideways or a page zoomed to 200%, only the title and the buttons stay fixed; the badges, quick buttons and totals scroll with the form.

## Why

A half-made booking is lost by itself; a message waits for a number that never gets it; saved views vanish; the busiest days of the month cannot be tapped; a bill cannot be made on a sideways phone or by someone who zooms.

## Affected screens, entities and routes

- Screens: every drawer, Appointments › Month (phone), the chat of a lead, a task, a patient and an appointment, every list with saved views or columns
- Entities: none changed
- Routes: none changed

## Rules

- "Refresh now" works at once; a critical update still reloads after its countdown.
- A channel the user picked is not changed and typed text is kept.
- Views stay per person on a shared computer; the search text is never saved in a view.
- The month fits an upright phone without scrolling; the button stays floating on Agenda and Day; a laptop looks the same.
- An upright phone and a laptop show every drawer as before.

## Acceptance criteria

- [ ] A-1 New version, New appointment half filled, 60 seconds untouched: the form is still there
- [ ] A-2 The same after coming back from another tab
- [ ] A-3 The same in Stock check and Receive goods
- [ ] A-4 With no form open, and after the form is saved or closed, the page updates by itself
- [ ] A-5 "Refresh now" reloads at once; a critical update reloads after its countdown, also over a form
- [ ] A-6 A drawer whose code file the update removed still recovers by the one reload
- [ ] A-7 Text typed outside a drawer (chat, patient note, sign-in code) and a save on its way hold the update too
- [ ] A-8 Not on WhatsApp: the chat opens on Log call the first time, the details arriving late
- [ ] A-9 Default channel Call or Instagram is used the first time; a person on WhatsApp opens on WhatsApp
- [ ] A-10 A picked channel and half-typed text stay when the details arrive; a channel the person does not have is left
- [ ] A-11 Send WhatsApp is never active for a person known not to be on WhatsApp, nor before that is known: lead, task, patient, appointment
- [ ] A-12 View saved in tab one, column changed in tab two, reload: the view is there; one view saved in each tab: both are there
- [ ] A-13 Removing a view in one tab removes only that view; photo size and chat width behave the same
- [ ] A-14 At 390, 360 and 320 wide, with 4, 5 and 6 rows and at 390 × 664, every day and every "+… more" can be tapped
- [ ] A-15 The new button fits its row in every language and in right-to-left; nothing else moves into the freed corner
- [ ] A-16 At 667 × 375 and 640 × 360 at least half of the screen is the form in New invoice, Edit invoice, New sale
- [ ] A-17 1366 × 768 at 200%: "Save changes" is whole on the screen; Send in a lead's chat can be reached
- [ ] A-18 Upright phone and laptop: the drawers look the same as before

## Out of scope

- Every other bug of the list; the server; bug 45 (the page after a role change).
