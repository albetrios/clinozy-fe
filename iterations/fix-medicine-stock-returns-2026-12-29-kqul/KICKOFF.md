# KICKOFF — fix-medicine-stock-returns-2026-12-29-kqul

> The plan and the ordered ledger for an iteration from a written brief, from scratch (`intake-files/BRIEF.md`).
> Frozen at approval: afterwards only the ledger's Status column and `revised → AS-BUILT #n` markers change.

## 1. Header

| Field         | Value                                                                                                      |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| Iteration     | `fix-medicine-stock-returns-2026-12-29-kqul`                                                               |
| Mode          | initial — from scratch                                                                                     |
| Baseline      | `none`                                                                                                     |
| Intake mode   | brief — `BRIEF.md` alone, the whole snapshot                                                               |
| Intake hash   | `5c139cd64a4d` (gate passed 2026-12-29)                                                                    |
| Schema-routes | — (brief from scratch)                                                                                     |
| Sources       | `intake-files/BRIEF.md`; the current code; clinozy-be's `plans/routes-final.md` and `plans/limit-check.md` |
| Date          | 2026-12-29                                                                                                 |
| Plans with    | `fe-iteration-planning`; builds with `fe-kickoff-iteration`                                                |
| Sibling       | clinozy-be `iterations/fix-medicine-stock-returns-2026-12-29-kqul/` — the contract (MS1–MS17)              |

## 2. Locked decisions

Every decision is a row in [plans/decisions.md](plans/decisions.md): D1 scope · D2 push and stops · D3–D8 the screens (AMBER) · D9 approved.

## 3. Foundation

No token, shell, store or icon change.

## 4. Unit map

All under `src/pages/organization/$organizationSlug/medical/`:

| Unit                                                              | Change                                                                  |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `purchases/components/PurchaseOrderDrawer/`                       | suggested rates by the GST switch; stock as packs and loose             |
| `purchases/components/ReceiveGoodsDrawer/`                        | GST of an extra item; Reload                                            |
| `medicines/components/ExpiringReturnDrawer/`, `MedicinesPage.tsx` | the pack price; the amount shown is sent; Reload                        |
| `credits/hooks/useSupplierCreditColumns/`                         | packs and loose units                                                   |
| `shared/` contracts and API                                       | `units_per_pack`, `pack_rate`, `expected_amount`, `expected_updated_at` |
| `src/locales/*/medical.json`                                      | the new texts, eleven languages                                         |

## 5. State management map

No store or URL change. Reload reads the order (or the medicine) again through its query; the forms stay react-hook-form.

## 6. Build notes

- The money shown is the server's rule: rate × (1 + GST ÷ 100) to the paisa; one unit's rate to the paisa.
- The refusal is the shared `record_changed` toast with Reload (`useDrawerSave` `onStale`).

## 7. Deviations

None.

## 8. Verification

By `BRIEF.md` › A-1 – A-16: unit tests per rule, the screens in the browser at 375px and 1440px against the running
server, the static gates and the tests the change reaches.

## 9. The route — the ordered ledger

| #   | Work item                                                       | Kind       | Depends on        | Skill/driver                               | Acceptance                   | Assignee | Status |
| --- | --------------------------------------------------------------- | ---------- | ----------------- | ------------------------------------------ | ---------------------------- | -------- | ------ |
| L-1 | Bug 7: a suggested rate follows the GST switch                  | structural | clinozy-be 1      | fe-code-structure                          | A-6, A-7                     | Claude   | done   |
| L-2 | Bug 10: packs and loose units in Credits and the medicine lists | structural | clinozy-be 5      | fe-code-structure, fe-i18n-constants       | A-15, A-16                   | Claude   | done   |
| L-3 | Bug 8: GST of an extra item                                     | structural | clinozy-be 3, L-1 | fe-http-forms-errors, fe-i18n-constants    | A-10, A-11                   | Claude   | done   |
| L-4 | Bug 9: Reload on Receive goods                                  | structural | clinozy-be 4, L-3 | fe-http-forms-errors                       | A-12 – A-14                  | Claude   | done   |
| L-5 | Bug 6: the return form prices, asks and reloads                 | structural | clinozy-be 6      | fe-http-forms-errors, fe-i18n-constants    | A-1 – A-4                    | Claude   | done   |
| L-6 | Tests, docs, reviews, gates, close                              | gate       | L-1 – L-5         | fe-test-generation, fe-before-commit-guard | static gates, selected tests | Claude   | done   |
