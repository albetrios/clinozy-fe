# Brief — Lane eleven (Numbers and whole app): nine edge-case bugs

## What changes

Nine bugs from "Clinozy QA · Round 1 · Edge Case Bugs (28 Dec 2026)", by their number there.

- **5 — A money box keeps every digit.** ₹1,00,000.55 typed in Day close's count stays 100000.55, and a price of 11016.95 is saved as 11016.95. A figure that is really too long is refused in words, never cut.
- **31 — Day and Week show every visit.** The hours start at the branch's opening hour or the first visit, whichever is earlier than 9 AM, and end at the closing hour or the last visit when that is after 10 PM.
- **71 — Search answers for the clinic you are in.** After a change of clinic the search asks again.
- **82 — An amount pasted with "Rs." is read right.** "Rs. 1,500", "Rs.500", "INR 1,500" and "1,500/-" are 1500, 500, 1500 and 1500.
- **84 — Day close says which branch it closes**, and lets the member pick another when the clinic has more than one.
- **85 — The chosen language is kept.** When its words load slowly the app starts in English, and changes to the chosen language as soon as the words are there; the choice is never overwritten.
- **88 — Numbers in an exported file are numbers.** Money out is -75, not '-75; text that could run as a formula is still made safe.
- **91 — A typed point is never dropped.** 12.5 in a sale's overall discount is 12.5%; a box of whole numbers says "Enter a whole number" and holds the save.
- **96 — The bug button never covers the selection bar.**

## Why

Bills, prices and cash counts are saved with a number nobody typed; visits, the branch being closed and the right clinic's people are not on the screen.

## Affected screens, entities and routes

- Screens: every form with a number box (Payments, Day close, Offerings, Offers, Medical, Clinic stock, Users, Setup, Prescription), Appointments › Day and Week, the search (⌘K), Payments › Day close, every table with Export or a selection bar, the whole app at start
- Entities: none changes
- Routes: none changes; the server already takes two decimals in a percent and ten digits of rupees

## Rules

- What a box holds is what was typed, or the box says why not. No character that changes the value is dropped in silence.
- A form with a refused number is not saved.
- Every key of clinic data carries the clinic's id.
- A fallback never overwrites a person's saved choice.

## Acceptance criteria

- [ ] A-1 Day close: 100000.55 in the count and in the recount stays, and matches an expected ₹1,00,000.55 with no reason asked. An offering, an offer and a quick-created offering keep 11016.95 and are saved with it. A figure over ten digits of rupees is refused in words and not saved.
- [ ] A-2 A 7:30 AM and an 8:30 AM visit are drawn in full in Day and Week and can be scrolled to; so is one at 10:30 PM; a day without them still shows 9 AM to 10 PM, wider when the branch opens earlier or closes later; a press on an empty spot books the time it shows.
- [ ] A-3 The same name searched in a second clinic within five minutes asks the server again and shows only that clinic's people.
- [ ] A-4 "Rs. 1,500", "Rs.500", "INR 1,500.50", "₹1,500" and "1,500/-", pasted or typed, are 1500, 500, 1500.50, 1500 and 1500 in every money box.
- [ ] A-5 With two branches Day close names its branch and changes to the other; its entries, cash and URL follow. With one branch nothing is added.
- [ ] A-6 With Hindi chosen and its words 2.5 seconds late, the app starts in English, becomes Hindi when they arrive, and is Hindi after a reload; the same when the words fail to load once.
- [ ] A-7 Exported payments hold 500, -75 and -250 as numbers; a name starting with =, +, - or @ is still made safe.
- [ ] A-8 A ₹900 sale with 2.5 typed is billed ₹877.50 and with 12.5 ₹787.50. An offer of 7.5% and any other whole-number box say "Enter a whole number" and are not saved. A commission of 7.5% is saved as 7.5%.
- [ ] A-9 With rows ticked, the ✕ of the bar can be pressed at 800, 1024, 1280, 1440 and 1920 wide and on a phone; the bug button is still there.

## Out of scope

- Every other bug of the list (the other lanes), new permissions, new screens, any server change.
- Repairing records saved with a wrong number: nothing on a record shows what was typed.
