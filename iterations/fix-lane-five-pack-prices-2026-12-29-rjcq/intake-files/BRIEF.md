# Brief — New sale bills each pack at its own MRP

## What changes

Bug 66 of "Clinozy QA · Round 1 · Edge Case Bugs (28 Dec 2026)", added to lane five by the user on 2026-12-29.

- **66 — The bill on screen is the bill saved.** New sale works out its bill from the packs the sale draws, each at the MRP printed on it, and says how many packs go at which price.

## Why

A medicine has 2 packs at ₹100 and newer ones at ₹120. New sale of 3 shows ₹300 and the sale is saved at ₹320. "Paid now" filled with the bill on screen then leaves ₹20 due — or is refused, when the first pack is the dearer one.

## Affected screens, entities and routes

- Screens: New sale (Medical), also when it opens from a prescription
- Entities: medicine, medicine batch, medical sale
- Routes: none change; `POST /app/medical-sales` already bills each pack at its own MRP

## Rules

- A sale draws the unexpired packs, the earliest expiry first; each batch is a line of the bill at its MRP, else the medicine's, over the units in a pack, rounded down.
- Each batch's discount is rounded to the paisa, then the overall discount comes off.
- A medicine is sent once, with one discount.

## Acceptance criteria

- [ ] A-1 Three packs, two at ₹100 and one at ₹120, show ₹320 and are saved at ₹320; the full amount leaves nothing due.
- [ ] A-2 The Rate cell reads "2 × ₹100" and "1 × ₹120"; one price reads as before.
- [ ] A-3 A row's Final, a typed Final, line discounts and the overall percent are worked out on the packs drawn, to the paisa the server bills.
- [ ] A-4 Two rows of one medicine take its packs one after the other; loose units take each pack's MRP over its units; expired packs are never priced.
- [ ] A-5 Readable at 375 and 1440 px.

## Out of scope

- The server.
- A stock change by someone else while the drawer is open: the list is read again when the window is looked at, and the server has the last word.
