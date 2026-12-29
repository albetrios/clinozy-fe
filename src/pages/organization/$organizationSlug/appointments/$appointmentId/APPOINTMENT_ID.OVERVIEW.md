# `pages/organization/$organizationSlug/appointments/$appointmentId` — Appointment

Route: `/organization/$organizationSlug/appointments/$appointmentId` (`S:28`). A URL-driven dialog
over the Appointments page (KICKOFF §4, D24): show is edit (`@/shared/forms/AppointmentForm/`
with its status tiles and chat column, L-38). The route renders nothing; the page reads the id
(`useAppointmentsDialogRoute`), resolves the booking with `useDialogRouteRecord` and opens the
drawer over itself — its skeleton at once, the booking filling the same drawer once read. An unknown or deleted id opens nothing: the URL goes back to `/appointments`
in place, the page's filters kept, with "Appointment not found · it may have been deleted"
(`S:115`). A booking that cannot be read says why in the drawer, with "Try again".

Params: the plan's `mode=reschedule` ("Move to another time", "Reschedule": the form opens as
"Reschedule #<seq>") and `from` (the room it was opened from — allow-listed, the drawer closes
back to it), `task` and `outcome` (the task a move to another slot closes, and its answer), parsed by `validateAppointmentSearch` in `../appointments.dialog-search.ts`.
`/appointments/$appointmentId/edit` is a `@/app/routes/routeTree.tsx` redirect to this URL, search kept
(`S:29`). The drawer is read-only without Edit (Therapists, Q-A16).

A booking moves to another branch here (Branch, in step 1), until it is checked in, when there is another open one: the pick
clears the time and reads the new branch's free slots, and the room and the machine it held stay
behind. A booking at a branch that has closed says so there. Branches refuses to close a branch while
visits are coming to it, so this is how the desk empties one.

## Files

| File                         | Responsibility                                                               |
| ---------------------------- | ---------------------------------------------------------------------------- |
| `appointment-id.route.tsx`   | Route marker — exports `Component` rendering `AppointmentPage` (nothing).    |
| `appointment-id.manifest.ts` | Manifest — `kind: 'leaf'`, test id `appointment-drawer` (the form's drawer). |
| `AppointmentPage.tsx`        | Renders `null` — the dialog opens on the parent page.                        |
