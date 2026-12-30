# fix-removals-plan-changes-and-roles-2026-12-29-sbdp — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-29.

## Rows

| #   | Ledger row | Planned                                                                           | Actually built                                                                                                                                                                                                                                                                     | Difference                                                                  | Decision                                   | Reviewed                                     |
| --- | ---------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------- |
| #1  | L-1        | A removal is always sent, and says so only then (bug 31)                          | The removal lives beside the cache, not in the screen: sent when the screen, the clinic or the session goes, on `pagehide` with `keepalive`; "Removing …" until the server answered; a note on the device (ids only) until then, finished or told at the next start in that clinic | a person brought back meanwhile is left alone; busy answers are asked again | [RW2–RW4, RW13, RW14](plans/decisions.md)  | 2026-12-29 · review agents · standing answer |
| #2  | L-2        | The photo everywhere; Settings keeps the page's address (bugs 32, 36)             | `avatar_url` of the team directory reaches every staff avatar drawn from it; the menu rows, Ctrl+K and "Choose a plan" keep the search                                                                                                                                             | the photo keeps its loaded link; Stripe gets no search                      | [RW5, RW16, RW17](plans/decisions.md)      | 2026-12-29 · review agents · standing answer |
| #3  | L-3        | "Go home" leaves a lost clinic (bug 33)                                           | A clinic in the session but no longer in the person's own list is lost: the session is renewed and the next clinic, or the list, opens with a message                                                                                                                              | a clinic refused by the once-a-minute read is noticed too                   | [RW6](plans/decisions.md)                  | 2026-12-29 · review agents · standing answer |
| #4  | L-4        | The badge of an invited person (bug 39)                                           | The list and the form share one status; a new user has none                                                                                                                                                                                                                        | —                                                                           | —                                          | 2026-12-29 · review agents · standing answer |
| #5  | L-5        | One tick, one permission (bug 35)                                                 | A tick sends what the box means; a role's ticks go one after the other, over the server's last list                                                                                                                                                                                | one line of ticks per role across visits                                    | [RW7, RW15](plans/decisions.md)            | 2026-12-29 · review agents · standing answer |
| #6  | L-6        | Billing keeps up with the payment, the card and the unpaid plan (bugs 37, 38, 40) | One reader decides where the first payment stands, from clinozy-be and Stripe, and looks again until the plan is on; the added card pays an overdue plan; an unpaid plan is changed or dropped                                                                                     | a confirm closes when its plan changes; "Drop this plan"                    | [RW8–RW10, RW18, RW19](plans/decisions.md) | 2026-12-29 · review agents · standing answer |
| #7  | L-7        | Live replay, reviews, docs, gates, close                                          | All nine bugs replayed in the browser against clinozy-be's branch; four reviews by agents that built nothing                                                                                                                                                                       | payments against a local stand-in for Stripe                                | clinozy-be RP10                            | 2026-12-29 · review agents · standing answer |

## Limit list — proof

| Bug | Situation                                                                                  | Test                                                                                                             |
| --- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| 31  | page closed, reloaded, another tab, clinic switched, sign-out                              | `deferred-removal.e2e.test.ts`, in a real browser                                                                |
| 31  | browser died, no internet, session timed out, busy server                                  | `resume-removals.test.ts`, `pending-removals.integration.test.tsx`                                               |
| 31  | double click; someone else removed the person first; the person brought back               | `useDeferredRowRemoval.test.tsx`, `resume-removals.test.ts`                                                      |
| 32  | the link expired; the photo cannot load                                                    | `PersonAvatar.test.tsx`                                                                                          |
| 33  | no internet; pressed twice; the only clinic lost                                           | `NotFoundPage.test.tsx`, `lost-organization.test.ts`, `settings-photo-home.e2e.test.ts`                          |
| 35  | a colleague's other box; fast ticks; a refusal in the middle; two visits                   | `RolesAccess.test.tsx`, `useRolePermissionWrites.test.tsx`; two people at the same moment in clinozy-be          |
| 36  | none                                                                                       | —                                                                                                                |
| 37  | 20 seconds late; reloaded before; a second person's old form                               | `AccountBillingPanel.payment.test.tsx`                                                                           |
| 38  | double click; page closed after the card was saved; paid meanwhile                         | `BillingPaymentMethods.actions.test.tsx`, `BillingSubscriptionNotice.test.tsx`; two people at once in clinozy-be |
| 39  | the person accepts while the form is open                                                  | `UserDrawer.test.tsx`                                                                                            |
| 40  | the payment just before the click; a failure half-way; an old form elsewhere; double click | `AccountBillingPanel.test.tsx`, `AccountBillingPanel.payment.test.tsx`; the server's half in clinozy-be          |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Review

Two reviewers who built nothing. Removals, roles, home, photo, badge: four majors, six minors and a nit, each proven, all fixed
with tests that fail without the fix; a second look found one major (a photo beside another name while the next one loads) and
three minors, fixed too; a third and fourth look, at the sign-out and the last ticks, found two majors and four minors, fixed as
well — one behaviour is kept and recorded in RW20. Billing page: three majors, three minors and a nit, all fixed; a second look found one minor
and a nit in the fixes, fixed too.

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** rows' Difference column
- **Follow-ups for the next iteration:** —

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
| —    | —           | —        | —               | —        |
