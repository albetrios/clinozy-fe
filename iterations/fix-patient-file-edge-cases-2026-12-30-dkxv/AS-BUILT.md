# fix-patient-file-edge-cases-2026-12-30-dkxv — as built

What was actually built, ledger row by ledger row, against the approved plan in [`KICKOFF.md`](KICKOFF.md).
Started 2026-12-30.

## Rows

| #   | Ledger row | Planned                                                                         | Actually built                                                                                                                                                                                                                                                      | Difference                                                                                                                                        | Why                                      | Decision               | Commit                                                                                            | Reviewed                          |
| --- | ---------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------- |
| #1  | 1          | Bugs 62, 68: a new file body per patient; a form over a page its person may see | `key` on the whole file body; `useIsStillAt`, `form-left` and `useIsUncovered` in the shared save path: a late answer saves and speaks, never moves, closes or empties a page opened since; `sectionBehindForm`; Edit patient opens over the list it was asked from | The same carry-over fixed in the bill, receive, pay, credit, sale and task forms; late medicines of a smart note go back into that patient's note | found by the sweep and the reviews       | PF3, PF10              | `e9d1681`, `d923ffd`, `491c5c3`, `117ef36`, `e07610d`, `25c6545`                                  | 2026-12-30 · Claude (standing go) |
| #2  | 2          | Bug 63: the birth chips keep the birth                                          | the form holds the date, the age and the age worked out from the date; an untouched box changes nothing                                                                                                                                                             | A retry across a birthday no longer sends the old age                                                                                             | found while testing the day change       | PF4, PF5               | `61839a4`                                                                                         | 2026-12-30 · Claude (standing go) |
| #3  | 3          | Bugs 64, 66: Repeat and kits add; allergy spellings                             | `useRxAddLines` for every way to add; `rx-allergy.ts` reads generic spellings, dashed names, class names and product names                                                                                                                                          | 30 medicines at most, said in words; ordinary words are no allergens                                                                              | found by the reviews                     | PF6, PF8, PF25         | `29635e6`, `a93173d`, `e612f8d`, `c58f23d`, `6c4700c`, `4ad5d1a`, `94b0a41`                       | 2026-12-30 · Claude (standing go) |
| #4  | 4          | Bugs 65, 67: what was held is said; a refused file says why                     | `held_offering_ids` in the toast; `upload-failure.ts` decides Retry and the words, in the app's language                                                                                                                                                            | Retry stays when a colleague changed the record meanwhile                                                                                         | trying again reads it anew               | PF9                    | `f523560`, `5046757`, `abd1b0c`, `c669bd3`                                                        | 2026-12-30 · Claude (standing go) |
| #5  | 5          | Bug 70: a draft is not printed                                                  | no Print on a draft; its sheet says DRAFT, light, dark and right to left                                                                                                                                                                                            | —                                                                                                                                                 | —                                        | PF13                   | `67ef7a2`                                                                                         | 2026-12-30 · Claude (standing go) |
| #6  | 6          | Bug 71: the side panel by role                                                  | `hasShortPatientPanel`; each part by its own permission                                                                                                                                                                                                             | How a patient feels only for who may see medical details; "No activity you can see"                                                               | Marketing reads the name and the contact | PF14, PF26             | `efe8516`, `7b65b41`, `4229566`                                                                   | 2026-12-30 · Claude (standing go) |
| #7  | 7          | Bug 69: allergies written, shown, removed                                       | `AllergiesInput`, `patientAllergiesOf`, one guard in `holdBack` for every save of a prescription, read again at each save                                                                                                                                           | A visit's one-tap kit and a copied prescription are checked too                                                                                   | both were written without the drawer     | PF11, PF12, PF22, PF24 | `2f4d047`, `ea5162e`, `4a5c6db`, `ad98b85`, `989ebcf`, `cec7348`, `5c91e1a`, `cd9d8c4`, `6ffaaaa` | 2026-12-30 · Claude (standing go) |
| #8  | 8          | Bug 72: dues of one branch                                                      | `covers_every_branch` false → "at your branch" for dues, bills, payments, visits and the next visit                                                                                                                                                                 | Payments and visits as well as bills                                                                                                              | the same trap                            | PF15, PF16, PF20       | `70ef8e3`, `06a9ad6`                                                                              | 2026-12-30 · Claude (standing go) |
| #9  | 9          | Limit tests, reviews, gates, the running app                                    | below                                                                                                                                                                                                                                                               | Joined with clinozy-fe#331, merged meanwhile: 34 files by hand, a test for each place where the two could break                                   | both changed the same forms              | —                      | this commit                                                                                       | 2026-12-30 · Claude (standing go) |

## Revisions to upcoming rows

| #   | Ledger row | Revised row | Decision |
| --- | ---------- | ----------- | -------- |
| —   | —          | —           | —        |

## Verification

- **Every bug's own steps in the browser** against the merged server on `:3000`, with real members of each role:
  120 checks before the join with clinozy-fe#331 and 120 after it, all right.
- **A photo stored for real** (a small S3 server on the same machine): a `.jfif` photo is saved and opens again after a
  reload, with the older one; a text file named `.jpg` is refused with its reason; Retry after a lost connection saves once.
- **Limits:** every line of `BRIEF.md` › Limits, and every situation found on the way, has a test. "Two people at once" is
  proven on the server: `patient-allergies`, `contacts-age` and `app-patient-edge-cases` in clinozy-be.
- **Reviews:** one separate reviewer per group of bugs, up to four rounds where something was found, and one for the
  join with #331. Seven major findings (four in 69, one each in 66, 62 and 68), all fixed with a test that failed first and checked again by the same reviewer.
- **Gates:** `pnpm health` (15 phases) and `pnpm sonar:scan` (0 issues) on the final code, joined with clinozy-fe#331 and #333.
- **Not checked:** the test site's signed-in screens (its sign-in asks for a CAPTCHA), a real phone keyboard, a real
  screen reader, Safari and Firefox for `.jfif`.

## Summary

- **Planned, not built** (deferred, user OK): —
- **Built, not planned:** allergies checked on a visit's one-tap kit and a copied prescription; carry-over in six other forms.
- **Follow-ups for the next iteration:**
  - Finishing a visit while a bill is open over it leaves that page (older).
  - Staff of one branch read another branch's bill amount in the Activity column (older; the server does not limit it).
  - "Log a review" offers videos, which the server does not take (older).
  - The browser's own Print of a preview cuts a few millimetres at the right edge (older).

## Standing deviations

| Item | Design says | Built as | Since iteration | Decision |
| ---- | ----------- | -------- | --------------- | -------- |
| —    | —           | —        | —               | —        |
