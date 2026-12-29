# Brief — the screen goes when the session ends, bills print right, and times follow the picked clock and the clinic's timezone

## What changes

- **Bug 26 — sign-out with a half-filled form.** Once the session has ended, here or in another tab, the browser never asks "Leave site?", and what the clinic page shows is hidden until the sign-in screen is up.
- **Bug 27 — the printed bill with an overall discount.** Each line prints its discount as an amount, its share of the overall discount included, so the line explains its own net. A line whose price already holds the GST says so.
- **Bug 28 — the clock choice.** Every booking time and the calendar's hours follow Appearance › Clock format, as Today does.
- **Bug 29 — the timezone.** Every instant is read in the clinic's time unless the member picked a zone in Appearance: the payments export, Pending, the person cards, the leads' Updated tooltip, feedback, invitations and the account's dates.
- **Bug 30 — large amounts on paper.** The amounts of a printed invoice, sale and purchase order always keep a gap, in every number style; a long batch number never touches the expiry.

## Why

A patient's record stayed readable on an unattended desk after the session ended. A patient could not check a discounted bill, or read the total of a large one. The same visit showed two clocks, and an export for the accountant carried the wrong hour, or the wrong day.

## Affected screens, entities and routes

- Screens: every form with the unsaved-changes guard, the invoice and sale print, the purchase order print, Appointments, the booking form, Payments, Pending, Leads, the person cards, Appearance
- Entities: none
- Routes: none

## Rules

- While signed in, reload and closing the tab still ask when a form has typed text; "Stay signed in" keeps the form and its text.
- A bill without an overall discount prints as before; totals never change.
- A zone the member picked still wins on the pages. A booked time never moves. On a computer in India nothing changes.
- The default clock of each language stays.
- Small bills keep their column widths; the table keeps the page's width.

## Acceptance criteria

- [ ] C-1: A half-filled form, signed out in another tab: this tab shows the sign-in page, no question
- [ ] C-2: A half-filled form left alone for 6½ minutes: the sign-in page shows
- [ ] C-3: No patient name can be read after the session has ended, also while the sign-in page is slow to load
- [ ] C-4: Signed in, reload with typed text: the browser still asks; "Stay signed in" keeps the text; a sign-out without a form works as before
- [ ] C-5: On a bill with an overall discount, amount − discount + GST = net on every line, or the line says its price includes the GST
- [ ] C-6: Totals unchanged; a bill without an overall discount prints as before; pharmacy bills too
- [ ] C-7: 24-hour picked: Agenda, Day and Week read 23:00, 09:00, 13:00; 12-hour picked in German reads 11:00 PM; nothing picked reads as before
- [ ] C-8: On a computer in New York or Tokyo the payments export shows the page's time
- [ ] C-9: A credit of 20 December 2 AM reads Dec 20, and a contact's "Since" is the same, on every computer
- [ ] C-10: A picked zone is kept on the pages; booked times never move
- [ ] C-11: Bills of ₹1,77,000 and ₹9,99,999 and a sale of ₹1.78 lakh show a clear gap in the Indian and the international style
- [ ] C-12: A 15-letter batch number does not touch the expiry on a printed order
- [ ] C-13: Small bills print the same; the table keeps the page's width; the HSN column still fits

## Out of scope

- The clinic's own Timezone setting (bug 107), the date format choice (bug 49), other faults of exports (bug 42)
