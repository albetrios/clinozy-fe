# `pages/organization/$organizationSlug` — Org-scoped shell

Route: `/organization/$organizationSlug` (layout — no UI of its own at the bare path; children
render inside the shared AppLayout). **The URL is the single source of truth for
organization context**: the routeTree `beforeLoad` chain validates the param, confirms
membership, syncs the derived `useOrganizationStore`, and refetches per-organization
permissions on change. Spec: `docs/reference/routing-and-tenancy.md`.

## Files

| File                            | Responsibility                                                                                                                                                                                                                    |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `organization-slug.route.tsx`   | Route marker — exports `Component` rendering `OrganizationLayout`.                                                                                                                                                                |
| `organization-slug.manifest.ts` | Manifest — `kind: 'layout'`, children `suspended` and the eleven clinic rooms.                                                                                                                                                    |
| `OrganizationLayout.tsx`        | Thin wrapper mounting the shared AppLayout (the section bar header + `Outlet`) and the clinic setup drawer's host `SetupDrawerLazy` (`#setup/…` over any room — feat-clinic-setup; `docs/reference/routing-and-tenancy.md` §7.1). |
| `hooks/useRoomLanding/`         | Takes the member off a clinic room the access in force can't view (Q-U11, below).                                                                                                                                                 |
| `hooks/useUnfinishedRemovals/`  | On entering a clinic, finishes the removals this person confirmed here that never got an answer (`shared/hooks/useDeferredRowRemoval/resume-removals.ts`, loaded only when the device has one noted).                             |
| `components/AppHomeEmpty/`      | The org home when no clinic room is open to the member (L-63, below). Owns `app-home-empty`.                                                                                                                                      |

## Guard chain (routeTree `beforeLoad`)

Shell: preload bail-out → `requireAuth` → `requireTeamDeployment` →
`requireProvisionedWorkspace` → `resolveActiveOrg` (URL → store context sync;
malformed/unknown/non-member → 404). Leaves then run `requireOrgStatus` (suspended → `suspended/`)
followed by `gatewayFromManifest(manifest)` (session → module → permission);
the `suspended` leaf runs the gateway but intentionally skips `requireOrgStatus`, so the
blocked state renders without a redirect loop. See `app/guards/GUARDS.OVERVIEW.md`.

## Children (direct nesting — no sub-pages bucket)

| Segment     | URL                                         | Island     |
| ----------- | ------------------------------------------- | ---------- |
| `suspended` | `/organization/$organizationSlug/suspended` | suspended/ |

## Clinic rooms (iteration launch-2026-09-30-jxmr)

The eleven clinic rooms nest here as islands — `today/`, `leads/`, `appointments/`,
`patients/`, `medical/` (layout; `/medical` → `medical/sales`), `stock/` (layout;
`/stock` → `stock/items`), `payments/`, `tasks/`, `offerings/`, `users/` and
`branches/` (its own room since change-branches-in-navbar; `/users/branches…`
redirects there). Each
gates on membership and its `clinic-*` module and carries its manifest as
`staticData` for the nav (`useAppNav`). The org index (`/organization/<slug>`)
redirects to the member's role home (D25, `shared/app/app-home.ts`), and
an unknown in-org path redirects there with a "Page not found" toast (S:115).

**No room open (L-63).** When no clinic room is open to the member — every
`clinic-*` module off for the deployment (D8: production until each room's API
lands) or an access that views none — the home does not redirect: after the org
status guard it renders `AppHomeEmpty` in a room's place ("Nothing is switched
on here yet"), inside the shell, so ⌘K and the account menu stay. An unknown
in-org path lands there too. Nothing redirects back, so nothing can loop.

**Room landing (View-as, Q-U11).** The nav, ⌘K and the rooms follow
`useAppAccess` — the member's own access, or the role View-as previews
(`useUIStore.previewRole`, a contract role or a custom role's id, never
persisted). When the room in the URL isn't viewable under it, `useRoomLanding`
replaces the URL with the first viewable room in nav order after Today (a Doctor
previewed from Users › Roles & access lands on Leads), skipping a room whose
module is off. The same rule places "Exit preview": it stays on a room the
member's own access views, else moves on. Non-room paths (the home,
`suspended`) and an unresolved access never move, and the Settings hash rides
along. Someone who came by a link is told why ("This page isn’t open to your
role"); a preview, or its Exit, moves them without a word.
