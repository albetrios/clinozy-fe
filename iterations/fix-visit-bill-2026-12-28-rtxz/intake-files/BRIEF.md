# Brief — the visit bills everything done at it, once

Iteration 1 of "Clinozy QA · Bug hunt" (28 December 2026), bugs 1 to 5, in the list's order.

## What changes

- **Bug 1 — A second treatment in a paid visit is never billed: "Nothing due".** After the first bill, a second treatment in the same visit is not offered for billing. The screen shows all steps done and "Nothing due". Fix: If a treatment of this visit has no bill yet, show "1 item ready" and the bill button, also when an earlier bill exists.
- **Bug 2 — A single treatment paid before the visit is billed a second time.** A patient pays for one treatment first and gets it later. The page has no way to use the paid treatment, and then asks to bill it again. Fix: Show every purchase that still has a session left, also a single one. When the treatment matches it, use it.
- **Bug 3 — A treatment the doctor has to type is never offered for the bill.** The New treatment form lets the doctor tap only the first 4 treatments of the price list. All others must be typed, and a typed treatment is never offered for the bill, even when the visit was booked for it. Fix: Let the doctor search and pick from the whole price list (treatments and laser treatments). When a typed name is the same as a name on the price list, link it. When a treatment has no link, say so at Checkout: “Skin tightening is not on the price list – add it to the bill”.
- **Bug 4 — The consultation fee is not added at checkout, though the form says so.** The booking form says "Consultation fee is added to the invoice at checkout". At checkout the screen says "Nothing to bill". Fix: Put the booked consultation on the bill of the visit. If that is not wanted, remove the promise and say "Add the consultation by hand".
- **Bug 5 — After a package is renewed, “Repeat” does not use the new package.** The first package is used up and the patient bought a new one. “Repeat” records the session outside the new package and asks to bill a whole package again. Fix: If the old package is empty or ended, use another active package of the same treatment. The one that ends first goes first.

## Why

- **Bug 1:** The server knows that the second treatment has no bill. The screen has this answer too, but shows the first bill instead.
- **Bug 2:** The page only asks the server for purchases with more than one session. A single paid treatment is never in that list.
- **Bug 3:** The form takes the price list, sorts it A to Z and shows only the first four. As soon as something is typed, the form forgets the link to the price list, even when the typed name is exactly the same. The bill step only looks at treatments with that link.
- **Bug 4:** The bill of a visit is built only from treatments. The booked consultation is not looked at.
- **Bug 5:** The page looks for the package of the last session. That one is empty, so it uses none. It does not look for a newer one of the same kind.

## Affected screens, entities and routes

- Screens: the patient file's visit steps, New treatment, Treatments, the Invoice drawer, the appointment form
- Entities: patient treatment, patient offering, invoice, appointment, offering
- Routes: none change; read `/app/patients/{patient_id}/treatments`, `/app/patients/{patient_id}/offerings`, `/app/invoices`, `/app/appointments`, `/app/offerings`

## Rules

- Bug 1: A treatment is never billed twice.
- Bug 1: A treatment from a package is not offered for billing.
- Bug 1: A visit with one paid bill and no new treatment still says "Nothing due".
- Bug 2: Packages still show and are used as today.
- Bug 2: A treatment done before the bill can still be billed from the visit.
- Bug 2: A used, ended or removed purchase must not show.
- Bug 3: A free typed name must still be allowed.
- Bug 3: The chip “From package” must still use a session of the package.
- Bug 3: A treatment paid by a package must not be billed again.
- Bug 4: A consultation is billed only once.
- Bug 4: A free follow-up stays free.
- Bug 4: Treatments are still put on the bill.
- Bug 5: With sessions left on the old package, that one is used first.
- Bug 5: Another kind of package must not be used.
- Bug 5: With no package left, the session is still recorded and can be billed.

## Acceptance criteria

- [ ] Bug 1: Second treatment after a paid bill: "1 item ready" and the button are shown.
- [ ] Bug 1: The new bill has only the second treatment.
- [ ] Bug 1: "Nothing due" shows only when every treatment has a bill and all is paid.
- [ ] Bug 2: One paid peel shows in New treatment.
- [ ] Bug 2: Saving it uses the paid peel (1 of 1 used).
- [ ] Bug 2: The visit says nothing is left to bill.
- [ ] Bug 2: Two peels on one bill still work.
- [ ] Bug 3: With 5 or more treatments, each one can be picked in New treatment.
- [ ] Bug 3: A visit booked for Skin tightening opens New treatment with Skin tightening filled in.
- [ ] Bug 3: A name typed exactly like the price list is linked.
- [ ] Bug 3: The visit shows “1 item ready” for that treatment, with its price.
- [ ] Bug 3: A really free name gives a clear note at Checkout.
- [ ] Bug 4: Consultation at checkout: the fee is ready to bill.
- [ ] Bug 4: After billing, the screen shows the bill and what is due.
- [ ] Bug 4: The text in the booking form is true.
- [ ] Bug 5: Repeat after a renewal: new package 1 of 4 used.
- [ ] Bug 5: The visit says “Covered by package”.
- [ ] Bug 5: “Copy as next session” and “Next session of …” do the same.

## Out of scope

- Every other bug of the list
- Any clinozy-be change
- Bills already made twice, or treatments already saved without their price-list link
