# `pages/organization/$organizationSlug/users` — Users

Route: `/organization/$organizationSlug/users` — the Users room (KICKOFF §6.12), the
single members surface (D17; the spec is the intake's users.md). The bare URL is its first tab, the Team: clinozy-be's memberships
(every page read up front), each carrying the member's clinic details — mobile, colour, branches,
days, hours and commission — searched, filtered and sorted in place. Its children are URL-driven dialogs over the Team (D24): New user
(`create/`, an invitation — never an admin-set password) and the member drawer
(`$userId/edit/`, keyed by membership id) — and the other tab, Roles & access (`roles/`),
registered beside the Team in the route tree. Branches, once the third tab, is its own room
(`../branches/`, change-branches-in-navbar). A member opened from a role page
(`?from=roles`) keeps Roles & access behind the drawer, and closing it returns to that role.

Gated on `membership:read` and the `app-users` module, after `requireOrgStatus`. In-room, the
Users section follows the member's clinozy-be codes (D17): "New user" needs `membership:create`
and `role:read` (its role picker); edit, status and "Resend invitation" need `membership:update`;
removing a member and cancelling an invitation need `membership:delete`; Export needs only
`membership:read`. Each tab shows with its own code — Team `membership:read`, Roles & access
`role:read` — and the tab you are on always shows. View-as narrows it all
to the previewed role's codes. Never a
Delete on your own row or the owner's: your own row and drawer offer **Leave clinic** instead
— any member but the owner. The leave itself is the shared `LeaveClinicConfirm`
(`src/shared/components/LeaveClinicConfirm/`, its copy in `settings.leaveClinic.*`), which
Settings › Account raises too; `components/UserLeaveConfirm/` is only this page's adapter, feeding
it your row's membership. It goes through clinozy-be's self-service
`POST /organization/leave`; the row leaves at once, the membership after the 10s Undo, then the
session moves on and you land on your clinics (`/organization`). A delete, a leave and a deleted
role are sent when the Undo ends or the page goes, whichever is first (`useDeferredRowRemoval`).

On top of the codes, clinozy-be's role ordering (`hooks/useRoleReach/`): you give a role only when
you hold every code it grants, and you edit or delete a person only when you hold every code of
their roles; the owner's row is nobody else's to change. So a role beyond your access is named
dimmed under the drawer's Roles chips, named in a line ("… you can only give access you have
yourself") (Quick fill leaves the role as it is); a person beyond it opens view only, with no
Delete on the row or in the drawer. With `role:read` the roles' codes decide; without it, a
person's own codes (`GET …/memberships/:id/permissions`, `membership:read`) — read for the opened
drawer, and for a row's Delete on the click ("<name> has access you don't have · ask an admin"),
never one request per row. While codes load nothing is offered; a code this build does not know
counts as beyond you. The server keeps the rule: a screen left open after someone's role
grew is refused, and a refused delete puts the row back with the reason — "removed" shows only once
clinozy-be has answered yes.

The drawer's Email is the sign-in id, locked for every existing member — an invitation too, with
"Wrong address? Delete this invitation and invite again" — or, to someone who may not delete it,
"… Ask someone who can remove people to invite again" (clinozy-be's edit takes no email). A
Save with nothing to send sends nothing and closes without a "saved" toast. With one open branch
the Branches picker is hidden: a new user is invited on that branch, an edit sends no branches (a
second branch may only be closed for a while), except a member on no branch at all, who is put on
the open one. With two or more, a branch closed for a while is no chip but stays on the person.
The branch set is the one the drawer opened with: a branch closing meanwhile never drops an edit.

A Team that cannot be read says why inside the table, with "Try again" (`RetryError`; over rows
already on screen, the list toast); Roles & access says it across its card when the roles or the
Team cannot be read, and the drawer when the member or the roles cannot.

It is the single members surface (D17): where the room is open to the member, Settings › Members
and Settings › Roles render a link here (`shared/components/SettingsModal/organization/UsersRoomLink.tsx`) instead
of their panels. Each Settings capability has its place: invite → "New user"; resend / cancel an
invitation → the drawer's invitation line / Delete; change role, suspend → the drawer's Roles and
Status; remove → Delete; leave the clinic yourself → Leave clinic; create, rename, describe, set
the permissions of and delete a role → Roles & access. Where the room is off or shut to the member, Settings keeps its panels.

The toolbar (h1, the tab links, search, Filters, Columns, "New user" — the floating pill on a
phone) is family-shared in `shared/components/UsersToolbar/`, with Roles & access itself
(`shared/components/RolesAccess/`) and "New role" (`shared/hooks/useNewRole/`). The role
directory (each role's name and tone) is root shared since the Branches room reads it too
(`src/shared/hooks/useRoleDirectory/`), and so are the words for days and hours, which the clinic
setup reads (`src/shared/hooks/useHoursFormat/`).

## Files

| File                              | Responsibility                                                                                                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users.route.tsx`                 | Route marker — exports `Component` rendering `UsersPage`.                                                                                                                                                                                                     |
| `users.manifest.ts`               | Manifest — `kind: 'layout'`, children `create`, `$userId`, `roles`; `membership:read`, module `app-users`, nav `users`.                                                                                                                                       |
| `users.search.ts`                 | `validateUsersSearch` (`q`, `role` — a role id, `branch`, `status`, `created`, `sort`), `validateRolesSearch` (`role`, a role id).                                                                                                                            |
| `users.dialog-search.ts`          | `validateUserEditSearch` (`from`) — the member drawer's own param, parsed by the Team; loads with the room.                                                                                                                                                   |
| `users.constants.ts`              | `USERS_NS` / `USERS_KEYS` (the `users` namespace), `TEAM_TABLE_ID`, `USER_DRAWER_TEST_ID`.                                                                                                                                                                    |
| `UsersPage.tsx`                   | The Team (or Roles & access, `from=roles`): toolbar, table, row actions, bulk Export, the user drawers and the delete confirm. Owns `users-page`.                                                                                                             |
| `components/TeamCells/`           | The Team's cells (ID, User, Roles with "Main role" / "Also", Branches, Status with the invitation).                                                                                                                                                           |
| `components/UserDrawer/`          | The user drawer: form, read-outs, the two steps' fields and the save (invite or edit, D47).                                                                                                                                                                   |
| `components/UserDeleteConfirm/`   | "Delete this user?" — the row leaves at once, the membership after the 10s Undo (or the invitation is cancelled): "Removing …" until clinozy-be has answered. Mounted by the page for the row and the drawer alike, so the window outlives the drawer (L-64). |
| `hooks/useRoleReach/`             | The role ordering: which roles you may give and which people you may edit or delete — each role's codes held against yours; fails closed.                                                                                                                     |
| `hooks/useTeamTable/`             | The Team's columns and table instance (Roles is the phone key column; no Branches column with one open branch).                                                                                                                                               |
| `hooks/useUsersDialogRoute/`      | Which drawer the URL opens; refusal and "User not found" back to the Team (or to the role it was opened from) — a Team that could not be read is the drawer's failure, never "not found".                                                                     |
| `roles/`                          | Roles & access (`/users/roles`) — renders `RolesAccess` for the URL's `role`.                                                                                                                                                                                 |
| `shared/components/UsersToolbar/` | The room toolbar for every tab.                                                                                                                                                                                                                               |
| `shared/components/RolesAccess/`  | Roles & access: the role list, the role page, the matrix, the special permissions; instant writes with rollback.                                                                                                                                              |
| `shared/hooks/useNewRole/`        | "New role": the next "New role" name, `organization:read` only, the next custom tone; selects it.                                                                                                                                                             |
| `__tests__/integration/`          | The test router (the family's routes over a mocked clinozy-be) and the drawer / removal flows.                                                                                                                                                                |

## Test ids

`users-page`, `users-team-table`, `user-drawer`, `users-roles-panel` — and the shared toolbar and
table ids with the prefix `users-team`, the tabs `users-tabs` / `users-tab-<tab>`; the drawer's and
Roles & access's parts are listed in `docs/reference/e2e-testids-inventory.md` › User drawer and
› Roles & access.
