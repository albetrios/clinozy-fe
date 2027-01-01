# KICKOFF — fix-team-leads-and-store-payments-2027-01-01-zkxb

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                                                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Iteration     | `fix-team-leads-and-store-payments-2027-01-01-zkxb`                                                                                                                                                                                       |
| Mode          | initial — from scratch                                                                                                                                                                                                                    |
| Baseline      | `none`                                                                                                                                                                                                                                    |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                                                                                                                                                              |
| Intake hash   | `bb0506cfcb89` (gate passed 2027-01-01)                                                                                                                                                                                                   |
| Schema-routes | — (brief from scratch)                                                                                                                                                                                                                    |
| Sources       | `intake-files/BRIEF.md`; the current code; the server's contract                                                                                                                                                                          |
| Date          | 2027-01-01                                                                                                                                                                                                                                |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                                                                                                                                                               |
| Sibling       | clinozy-be `iterations/fix-team-leads-and-store-payments-2027-01-01-zkxb/` — it owns the API contract ([`plans/routes-final.md`](../../../clinozy-be/iterations/fix-team-leads-and-store-payments-2027-01-01-zkxb/plans/routes-final.md)) |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): TL1–TL11. The one server change is bug 192 (server row A, a read filter on `GET /app/medical-payments` and its exports); it needs nothing from this website. Bugs 119 and 204 are skipped (TL9).

## 3. Foundation

No token, shell, store or icon change.

## 4. Unit map

| Unit                                                                                                                                                                                        | Change                                                                                    | Bugs          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------- |
| `users/components/UserDrawer/` (`user-form.ts`, `UserDrawer.tsx`, `UserDrawerFields.tsx`, `use-user-save.ts`), `UsersPage.tsx`, new `users/hooks/useRoleReach/`, `src/locales/*/users.json` | branches sent only when chosen; what may be given; invited email locked; no empty "Saved" | 111, 174, 205 |
| `src/shared/components/LeaveClinicConfirm/` (moved from `users/components/UserLeaveConfirm/`), `SettingsModal/account/AccountPanel.tsx`, `src/locales/*/settings.json`                      | Leave clinic in Settings › Account                                                        | 206           |
| `leads/hooks/useLeadsList/useLeadsList.ts`                                                                                                                                                  | the filter keys from the search schema                                                    | 120           |
| `src/shared/api/app/appointments-contracts.ts`, `src/shared/hooks/useAppointments/useAppointments.ts`                                                                                       | the calendar polls every 60 000 ms                                                        | 166           |

Paths under `users/` and `leads/` are in `src/pages/organization/$organizationSlug/`.

## 5. State management map

Server data stays in TanStack Query (the role codes from `orgQueryKeys.rolePermissions`, the appointment lists with `refetchInterval`), forms in react-hook-form, the Leads filters in the URL (`leads.search.ts`). No new store, URL or route.

## 6. Build notes

- **Row B — 111, 174, 205** (`fe-http-forms-errors`, `fe-i18n-constants`). 111: `profileChange` sends no `branchIds` when the branch picker is hidden; a new invite in a one-open-branch clinic still gets that branch; a member with an empty `branchIds` is repaired to `[singleBranchId]`. 174: `useRoleReach` gives `canGiveRole(roleId)` and `canManageMember(member)` from the role's codes against the viewer's, failing closed, reusing the `canGive` logic of `users/shared/components/RolesAccess/use-role-access-writes.ts`; a role not givable is dimmed with one line why; a person above the viewer opens read-only with no Delete; a refused delete shows the refusal, never "removed". 205: `emailLocked` for every existing member, invited too, with the hint "Wrong address? Delete this invitation and invite again"; a save with no change ends `'unchanged'` and shows no "Saved". The server rule (`assertCallerCanGrantPermissionCodes`, `assertCallerHoldsMemberPermissionCodes`) stays.
- **Row C — 206** (`fe-component-promotion`, `fe-i18n-constants`). `UserLeaveConfirm` moves to `src/shared/components/LeaveClinicConfirm/` and takes `{ membershipId, … }`; `users/components/UserLeaveConfirm/index.ts` re-exports it, so `UsersPage.tsx` (row B's) is untouched. `AccountPanel.tsx` adds a Leave clinic row in a team clinic for a viewer who is not the owner, with the `membershipId` of `useMeContext`; the same question and 10-second Undo. `POST /tenancy/organization/leave` already refuses the owner.
- **Row D — 120** (`fe-code-structure`). The filter keys are `validateLeadsSearch({})` minus `view` and `sort`, so Age counts; a guard test fails when a search key is not a filter.
- **Row E — 166** (`fe-code-structure`). `APPOINTMENTS_REFETCH_MS = 60_000` beside `TODAY_REFETCH_MS` / `TASKS_REFETCH_MS`; `refetchInterval` on `useAppointmentList` (`useCursorList`), `useAppointmentDayCounts` and `useAppointmentRange`; no background polling (a hidden tab reads nothing) and no window-focus refetch (TL8).
- New words in eleven languages, through `fe-i18n-constants`. Tests stub the API at the contract.
- The rows share no file and none depends on another: they can start at once.

## 7. Deviations

None planned.

## 8. Verification

`BRIEF.md` A-1 – A-8 and every line of `BRIEF.md` › Limits, one small real test each; the static gates and the tests the change
reaches; the bugs' own steps in the browser against the running server, at 1280 and 390 wide; bugs 119 and 204 checked again on the
running app (A-8).

## 9. The route — the ordered ledger

| #   | Work item                                                                                                                                                                                                                                                                                                                                   | Kind       | Depends on | Skill/driver                                  | Acceptance    | Assignee | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ---------- | --------------------------------------------- | ------------- | -------- | ------ |
| B   | Bugs 111, 174, 205: branches kept; only what may be given is offered; invited email locked; no empty "Saved" — files: `users/components/UserDrawer/user-form.ts` (+test), `UserDrawer.tsx`, `UserDrawerFields.tsx`, `use-user-save.ts` (+tests), `users/UsersPage.tsx` (+test), new `users/hooks/useRoleReach/`, `src/locales/*/users.json` | structural | —          | `fe-http-forms-errors`, `fe-i18n-constants`   | A-1, A-4, A-6 | Claude   | done   |
| C   | Bug 206: Leave clinic in Settings › Account — files: `src/shared/components/LeaveClinicConfirm/` (moved), `users/components/UserLeaveConfirm/index.ts` (re-export), `src/shared/components/SettingsModal/account/AccountPanel.tsx` (+test), `src/locales/*/settings.json`                                                                   | structural | —          | `fe-component-promotion`, `fe-i18n-constants` | A-7           | Claude   | done   |
| D   | Bug 120: Age counts as a filter — files: `leads/hooks/useLeadsList/useLeadsList.ts` (+test)                                                                                                                                                                                                                                                 | structural | —          | `fe-code-structure`                           | A-2           | Claude   | done   |
| E   | Bug 166: the calendar shows the other desk's work — files: `src/shared/api/app/appointments-contracts.ts`, `src/shared/hooks/useAppointments/useAppointments.ts` (+test)                                                                                                                                                                    | structural | —          | `fe-code-structure`                           | A-3           | Claude   | done   |
| F   | Limit tests, reviews, gates, acceptance on the running app, bugs 119 and 204 checked again                                                                                                                                                                                                                                                  | verify     | B, C, D, E | `fe-kickoff-iteration` › Close                | A-1 – A-8     | Claude   | done   |
