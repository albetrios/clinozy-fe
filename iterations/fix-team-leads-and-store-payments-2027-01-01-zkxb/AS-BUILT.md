# fix-team-leads-and-store-payments-2027-01-01-zkxb — as built

What was actually built, ledger row by ledger row, against the approved plan in
[`KICKOFF.md`](KICKOFF.md). Started 2027-01-01.

## Rows

| #   | Ledger row | Planned                                                                                                   | Actually built                                                                                                                                                                                                               | Difference                                                                                                                                                                    | Why                                  | Decision             | Commit                 | Reviewed                                      |
| --- | ---------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | -------------------- | ---------------------- | --------------------------------------------- |
| #1  | B          | Bugs 111, 174, 205: branches kept; only what may be given offered; invited email locked; no empty "Saved" | `user-form.ts` keeps branches that are not open; `useRoleReach` (`canGiveRole`, `canManageMember`) fails closed; role chips disabled with the reason; the email locked for every existing person; `unchanged` closes quietly | `DrawerChips` takes a per-option `disabled`; the member's codes are read from their membership when the viewer lacks `role:read`; the branch set is read as the drawer opened | a reviewer found each                | TL4, TL5, TL16, TL17 | `78a39a1`              | 2027-01-01 · Claude (standing go) · `78a39a1` |
| #2  | C          | Bug 206: Leave clinic in Settings › Account                                                               | `LeaveClinicConfirm` in `src/shared`, Users keeps an adapter; Settings › Account offers it to every non-owner of a team clinic                                                                                               | A leave outlives its screen; the membership is read fresh                                                                                                                     | the reviews                          | TL6, TL14, TL15      | `1a3524d`              | 2027-01-01 · Claude (standing go) · `1a3524d` |
| #3  | D          | Bug 120: Age counts as a filter                                                                           | `SEARCH_KEY_ROLE` names every search key                                                                                                                                                                                     | An exhaustive map, not a derivation                                                                                                                                           | the review: it fails at compile time | TL12                 | `e115537`              | 2027-01-01 · Claude (standing go) · `e115537` |
| #4  | E          | Bug 166: the calendar shows the other desk's work                                                         | 60 s refresh of the Agenda, day counts and calendar range while the tab is in view                                                                                                                                           | `useCursorList` gains opt-in `pollLoadedPages`, `pollPageLimit`, `pausePolling`                                                                                               | the reviews                          | TL8, TL13            | `3020e93`              | 2027-01-01 · Claude (standing go) · `3020e93` |
| #5  | F          | Limit tests, reviews, gates, the running app                                                              | below; the New Year clock fix                                                                                                                                                                                                | `useAppClock` reads the year from the same today                                                                                                                              | six tests failed on 1 January        | TL18                 | `eef158a`, this commit | 2027-01-01 · Claude (standing go)             |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** the `useAppClock` year fix (TL18) — main carried the same fix meanwhile, and the merge of main keeps main's, with one test's clock pin; a per-option `disabled` on `DrawerChips`.
- **Follow-ups for the next iteration:** the Agenda re-reads five pages a tick; a row crossing the fifth page's end shows at the desk's next write or view (TL13).

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
| —    | none        | —        | —               | —        |
