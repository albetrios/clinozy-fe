# KICKOFF — fix-lane-fifteen-edge-cases-2027-01-01-sfbz

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                       |
| ------------- | ----------------------------------------------------------- |
| Iteration     | `fix-lane-fifteen-edge-cases-2027-01-01-sfbz`               |
| Mode          | initial — from scratch                                      |
| Baseline      | `none`                                                      |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                |
| Intake hash   | `e550c6e12796` (gate passed 2027-01-01)                     |
| Schema-routes | — (brief from scratch)                                      |
| Sources       | `intake-files/BRIEF.md`; the current code (main `0192d92`)  |
| Date          | 2027-01-01                                                  |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration` |
| Sibling       | none — no server change (decision L2)                       |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): L1–L6, and any added while building.

## 3. Foundation

No token, shell, store, route or icon change. A layout fix uses the existing tokens and offsets (`--floating-bottom-offset`, `--floating-fab-height`).

## 4. Unit map

| Unit                                                                                                  | Change                                                                          | Bugs               |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------ |
| `src/shared/components/DataTable/` (`data-table-fold.ts`, `data-table-layout.ts`, `DataTableRow.tsx`) | a folded row keeps a readable first column; a row's keyboard focus ring         | 136, 122           |
| `tasks/components/TaskList/`, `src/shared/hooks/useLoadMoreSentinel/`                                 | the end-of-list line keeps its pixel; room for the floating button              | RT-116, 129        |
| `today/` (`TodayPage`, `TodayGreeting`, `LanePanel`, `WorkQueue`), `src/shared/layouts/AppLayout/`    | greeting by permission; long names wrap; the page's end clears the tab bar      | RT-139, 119, 137   |
| `QuickFillRow`, `OrgListControls`, `PatientFileBar`, `src/index.css` (feedback trigger)               | chips inside the screen; search box height; tabs keep room; trigger steps aside | 116, 124, 138, 139 |

## 5. State management map

No change: server data stays in TanStack Query; no new store, URL or route.

## 6. Build notes

- Each row sweeps for the same cause elsewhere and fixes it in the same row (L4).
- Tests: colocated unit tests for every changed unit; layout proved in the running app at 390, 768, 1024 and 1280.
- Words in every locale through `fe-i18n-constants` if any are added.

## 7. Ledger

| #   | Row                                         | Skill(s)                              | Depends on | Status                                    |
| --- | ------------------------------------------- | ------------------------------------- | ---------- | ----------------------------------------- |
| 1   | A · DataTable: 136, 122                     | fe-code-structure, fe-test-generation | —          | done (136 blocked, revised → AS-BUILT #9) |
| 2   | B · Tasks list: RT-116, 129                 | fe-code-structure, fe-test-generation | —          | done                                      |
| 3   | C · Today: RT-139, 119, 137                 | fe-code-structure, fe-test-generation | —          | done                                      |
| 4   | D · Phone/tablet layout: 116, 124, 138, 139 | fe-code-structure, fe-test-generation | —          | done (116 blocked, revised → AS-BUILT #9) |
| 5   | Merge, reviews, independent test, gates     | fe-pre-pr-sweep, fe-lint-guard        | 1–4        | done                                      |

## 8. Deviations

None at approval.
