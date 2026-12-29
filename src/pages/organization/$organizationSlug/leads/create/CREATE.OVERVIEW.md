# `pages/organization/$organizationSlug/leads/create` — New lead

Route: `/organization/$organizationSlug/leads/create` — a URL-driven dialog over the
Leads list (KICKOFF §4, D24; `S:23`). The route renders nothing: the Leads page reads
the URL and opens the New lead drawer over the list, so a refresh or a shared link
reopens it. `?name=&phone=` prefill the drawer (⌘K "New lead", the contact card's
"+ Lead") — parsed by `validateLeadCreateSearch` in the parent's `../leads.dialog-search.ts`
(an invalid mobile is dropped; a valid one arrives E.164), and scrubbed from
telemetry (`SENSITIVE_QUERY_PARAMS`). Gated like the room — membership
(`organization:read`) and the `app-leads` module, after `requireOrgStatus`; in-room
Create is `useAppAccess`. The drawer is `NewLeadDrawer`
(`../components/NewLeadDrawer/`, L-35): a 640px record drawer — Contact (the shared `ContactQuickPick`:
Recent, the person search `GET /app/contacts?q=` with ↑ ↓ ↵, Quick start, and the quick add — Name and
Mobile from the search, "More details" → the shared `ContactEditor`, whose Done stops on an incomplete
number and otherwise only goes back to the form) and Lead details,
locked until there is a person; with a prefill or a picked person, the person's strip with "Change"
and Lead details alone. Someone with an open lead opens it instead ("Open lead", one open lead each).
"Create lead" checks a new person's first name and 10-digit mobile, then sends `POST /app/leads` with
the picked `contact_id` or the new `contact`; a 409 toasts the server's words ("Open" for
`lead_open_exists`). The new lead is picked out in the list; the drawer closes to `/leads` without
the prefill.

## Files

| File                 | Responsibility                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| `create.route.tsx`   | Route marker — exports `Component` rendering `NewLeadPage`.                                      |
| `create.manifest.ts` | Manifest — `kind: 'leaf'`, permission `organization:read`, module `app-leads`, title "New lead". |
| `NewLeadPage.tsx`    | Renders nothing — the dialog route's own UI. The drawer mounts on the Leads page.                |

## Test ids

`new-lead-drawer` — the drawer the Leads page opens for this URL (L-35); the route renders
no element of its own (`tooling/validate/test-ids-allowlist.txt`). Its parts: the record drawer's
(`new-lead-drawer-save` …) and `new-lead-search`, `new-lead-preset-<id>`, `new-lead-hit-<contact number>`,
`new-lead-no-match`, `new-lead-new-contact` (the add row), `new-lead-change`, and the picker's own
`new-lead-contact-…` ids — `-recent`, `-loading`, `-progress`, `-status`, `-quick-add-name` · `-mobile` ·
`-submit` · `-more` · `-back` (`../leads.constants.ts`, `CONTACT_QUICK_PICK_TEST_IDS`).
