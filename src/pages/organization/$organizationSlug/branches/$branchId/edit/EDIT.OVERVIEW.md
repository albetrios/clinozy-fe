# `pages/organization/$organizationSlug/branches/$branchId/edit` — Edit branch

Route: `/organization/$organizationSlug/branches/$branchId/edit` — the branch drawer, a
URL-driven dialog over the Branches room (KICKOFF §4, §6.12, D24; `S:110`). The route renders
nothing: the Branches page reads the URL and opens the drawer; an id the list doesn't have — a
stale link — leaves the drawer with "Branch not found · it may have been deleted" (`S:115`); a
list that could not be read shows why in the drawer, with "Try again". The `$branchId` folder has no page of its own: the schema has no
`/branches/$branchId` route.

Edit saves the branch and its team in one request (`saveBranch`: `PATCH` with `membership_ids`
when the Team field changed — the whole set, invited and paused people kept; clinozy-be clears a
default who no longer works there), against the read's `updated_at`: someone else's save first is a
stale save with Reload. Refused for any reason, it changes nothing. A unique name; Main is
read-only. There is no Delete: a branch is closed with Status "Closed" — refused at Status, with
their number, while visits are still to come there (`409 branch_has_coming_visits`). Gated like Branches; without `branch:update` the drawer is view only.

Only here does the drawer have its fourth step, "Places & days" (clinic-setup KICKOFF §6.6, D23):
the branch's rooms, machines and holidays, each row saved on its own by its `branch:*` code —
add `branch:create`, rename and switch off `branch:update`, remove `branch:delete`. The drawer's
Save takes along a row that is typed and not added yet (`../../BRANCHES.OVERVIEW.md`).

## Files

| File                 | Responsibility                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| `edit.route.tsx`     | Route marker — exports `Component` rendering `EditBranchPage`.                                   |
| `edit.manifest.ts`   | Manifest — `kind: 'leaf'`, permission `branch:read`, module `app-branches`, title "Edit branch". |
| `EditBranchPage.tsx` | Renders nothing — the dialog route's own UI. The drawer mounts on the Branches page.             |

## Test ids

`branch-drawer` — the drawer the Branches page opens for this URL; its parts are listed in
`docs/reference/e2e-testids-inventory.md` › Branch drawer. The route renders no element of its
own (`tooling/validate/test-ids-allowlist.txt`).
