# `pages/organization/$organizationSlug/leads/$leadId` — Lead drawer

Route: `/organization/$organizationSlug/leads/$leadId` — a URL-driven dialog over the
Leads list (KICKOFF §4, D24; `S:24`). Show **is** edit: the drawer holds a draft and
saves it. The route renders nothing: the Leads page reads the id, resolves the lead
through `useDialogRouteRecord` (`GET /app/leads/:lead_id`) and opens the lead drawer over
the list, so a refresh or a shared link reopens it. An unknown id or a removed lead leaves
the list in place, without a drawer, and toasts "Lead not found · it may have been
deleted" (`S:115`); a lead that cannot be read says why in the drawer, with "Try again". A save sends the read's `updated_at` (`409 record_changed` when someone
saved it meanwhile). `/leads/$leadId/edit` is a redirect to this route,
registered in `app/routes/routeTree.tsx` with no island (`S:25`). Gated like the room —
membership (`organization:read`) and the `app-leads` module, after
`requireOrgStatus`. The drawer is `pages/organization/$organizationSlug/leads/components/LeadDrawer/` (L-34b), mounted by the Leads
page over the list. The person's contact card offers "Edit contact" (`contact:update`): the
shared `ContactEditor` (L-35) over the drawer on the person read from
`GET /app/contacts/:contact_id`. A copy known to be old is read again first, a skeleton
meanwhile (`useContactOpening`). Its "Done" saves the person
(`PATCH /app/contacts/:contact_id` with the `updated_at` of the contact it opened on) and closes
once that went through — "Contact updated · applies everywhere"; a refused or failed save keeps
the form open with the typing (`useContactSave`). After `409 record_changed`, "Reload" joins the
colleague's changes into the typing: a field changed here stays, every other takes theirs, and the
numbers, handles and preferences keep both sides' additions and removals. A field both
changed keeps the typing, and what the colleague saved stands under it. Done stops on a missing first name, a number that is not a full mobile and a list past
its most, marking each; a saved number the field cannot type (a landline) stays as saved until its
row is edited, and a saved number or Instagram handle whose row was emptied stops Done until it is typed again or
removed with its ×. The editor stands beside the drawer's panes (`LeadContactEditor`), so turning the
device keeps the typing. "+ Custom" keeps a preference whole — English letters, numbers and spaces, 2 to 40
characters — or refuses it with the reason, the words still in the box. The chat beside it is the person's stream.

## Files

| File                  | Responsibility                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `lead-id.route.tsx`   | Route marker — exports `Component` rendering `LeadPage`.                                     |
| `lead-id.manifest.ts` | Manifest — `kind: 'leaf'`, permission `organization:read`, module `app-leads`, title "Lead". |
| `LeadPage.tsx`        | Renders nothing — the dialog route's own UI. The drawer mounts on the Leads page.            |

## Test ids

`lead-drawer` — the drawer the Leads page opens for this URL (L-34b); the route renders no
element of its own (`tooling/validate/test-ids-allowlist.txt`).
