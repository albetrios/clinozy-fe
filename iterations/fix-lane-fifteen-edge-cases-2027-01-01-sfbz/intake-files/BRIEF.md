# Brief — Lane 15: tablet and phone layout, keyboard focus, the Tasks list and Today's greeting

## What changes

Eleven bugs from "Clinozy QA · Round 2 · Full Test Bugs (30 Dec 2026)", by their number there. Every one is a website bug; the server does not change.

- **136 — A folded table row always shows which record it is.** On an upright tablet with the patient chat open, the patient's Invoices (and Prescriptions, Treatments) rows show the name, number, amount and status, not only six buttons. The first column keeps a readable width; the buttons give way (wrap to their own line or move behind a More button).
- **122 — The table row the keyboard is on has a clear ring.** Tab onto a row in any table (Offerings, Payments, Branches, Users, …): the row gets the same clear focus ring as a button, at least 3:1.
- **RT-116 — The Tasks list loads past 50.** Scrolling to the end loads the next 50, in To do, Snoozed and Done, at every window size. Any other list with the same end-of-list line is fixed too.
- **129 — The last task clears the floating New task button on a phone.** The list ends with free space as tall as the floating button, so the last row's owner button can be tapped.
- **RT-139 — Today's greeting line shows the floor counts only to who may see the floor.** Without the right to read the floor (Accountant, Marketing) the line shows the day and the time, never "0 in clinic · 0 waiting · 0 arriving".
- **137 — The end of Today clears the bottom tab bar on a phone.** The last Work queue task's Done, No answer and Booked a visit can be tapped. Any other page that scrolls inside a flush room and ends under the bar is fixed too.
- **138 — The patient file's tabs keep room on a tablet.** With a long patient name and "Visit in progress", the name truncates first and the tabs keep a smallest width where they can be scrolled and tapped.
- **139 — The Report a bug button never lies on Send WhatsApp.** On a tablet, with the patient chat open, the button steps aside as it does on a phone; nor does it cover "Show all" under a table.
- **116 — A Quick fill chip stays inside the screen.** A long package name ends with dots inside the chip, and the count ("0 of 8 used") stays readable, in New treatment, Edit bill and every other form with Quick fill.
- **119 — A long one-word name on a Today card breaks in its own space.** The visit time stays clear. Every other card or row that puts a name beside a fixed time or amount is checked too.
- **124 — The "Search API keys" box has its normal height on a phone.** The same box in every settings list that uses these controls.

## Why

Staff on tablets and phones cannot read which bill they pay or delete, cannot tap the last task or the file tabs, and tap the wrong button; keyboard users cannot see where they are; the Tasks list hides work past 50; an accountant is told the clinic is empty.

## Affected screens, entities and routes

- Screens: patient file (Invoices, Prescriptions, Treatments, chat, tab bar), every DataTable room, Tasks, Today (cards, greeting, Work queue), New treatment / Edit bill (Quick fill), Settings › Integrations and the other settings lists, the Report a bug trigger
- Entities: none (no data changes)
- Routes: none (no API changes; `GET /app/tasks` is already paged with a cursor)

## Rules

- No permission changes. The greeting hides only what the role may not read; every role that may read the floor keeps the three numbers.
- No layout change on a laptop beyond the focus ring; phone and tablet changes stay inside the design tokens, the theme axes (radius, density) and right-to-left.
- The list never loads every page at once; group titles stay sticky.
- Semantic tokens only; new words in every language through the i18n constants.

## Acceptance criteria

- [ ] 136: at 768×1024 with the chat open, each Invoices row shows the bill's name, number, amount and status, and its actions still work.
- [ ] 122: Tab to a table row in Offerings, Payments, Branches and Users: a visible ring of at least 3:1.
- [ ] RT-116: 60 open tasks at 1280×800 and 1366×768 and on a phone: all 60 reachable by scrolling; same for Snoozed and Done.
- [ ] 129: 10 tasks at 390×844: the last row's owner button is not under New task.
- [ ] RT-139: Accountant and Marketing read the day and time only; the owner still reads the counts.
- [ ] 137: 6 tasks at 390×844 and 360×740: the last task's three buttons can be tapped.
- [ ] 138: long name, checked in, 768×1024: 4 of 4 tabs can be tapped.
- [ ] 139: 768×1024 and 1024×768, chat open: nothing lies on Send WhatsApp.
- [ ] 116: long package name at 390×844: the chip ends inside the screen with dots; the count stays readable.
- [ ] 119: a 28-letter first name on a Today card at 1280×800: the time is not covered.
- [ ] 124: Settings › Integrations at 390×844: the search box is at least 36px high.

## Out of scope

Every other bug of the QA list (other lanes). The server.
