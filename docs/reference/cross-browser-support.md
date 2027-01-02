# Cross-browser support

Status of **Chrome**, **Firefox**, and **Safari** (WebKit) for recent platform work:
version-update notification, toast dismiss, PWA manifest, and local production preview.

**Automated gate (static preview):** `pnpm test:cross-browser` (Chromium + Firefox + WebKit against `pnpm preview`).  
**CI:** `.github/workflows/cross-browser.yml` — weekly + `workflow_dispatch`.

**Live integration (clinozy-be + DATABASE_URL):** `pnpm test:e2e:integration:cross-browser` runs `routes-integration` + `org-switching` on all three engines.  
**CI:** not run on CI — clinozy-be is never booted on CI runners, so this integration lane is local-only.

---

## Correction plan status

| #     | Item                                           | Status                                                                |
| ----- | ---------------------------------------------- | --------------------------------------------------------------------- |
| P0-1  | Verify HTTPS deploy (Netlify)                  | Manual — meta CSP fix unblocks local Safari; prod uses `_headers` CSP |
| P0-2  | Omit `upgrade-insecure-requests` from meta CSP | ✅ Done — Safari local preview works                                  |
| P0-3  | Document Safari / local preview                | ✅ `local-production-perf.md`                                         |
| P1-4  | Update toast + Refresh now                     | ✅ Chrome, Firefox, Safari                                            |
| P1-5  | Safari retest after CSP fix                    | ✅ 15/15 cross-browser tests                                          |
| P1-6  | Faster initial version poll (2s)               | ✅ `VERSION_CHECK_INITIAL_DELAY_MS`                                   |
| P1-7  | Snooze on dismiss (15 min)                     | ✅ `version-update-snooze.ts`                                         |
| P1-8  | Cross-browser CI                               | ✅ `cross-browser.yml`                                                |
| P2-9  | Toast dismiss cross-browser test               | ✅ in `version-update.cross-browser.test.ts`                          |
| P2-10 | iOS touch / Sonner swipe                       | Documented below — manual spot-check on device                        |

---

## Test matrix (automated)

| Feature                     | Chrome | Firefox | Safari (WebKit) |
| --------------------------- | ------ | ------- | --------------- |
| Login shell (prod build)    | ✅     | ✅      | ✅              |
| PWA manifest + icons        | ✅     | ✅      | ✅              |
| Update available toast      | ✅     | ✅      | ✅              |
| Refresh now                 | ✅     | ✅      | ✅              |
| Dismiss snoozes (no reload) | ✅     | ✅      | ✅              |
| Live routes integration     | ✅     | ✅      | ✅              |
| Org switcher dual-URL       | ✅     | ✅      | ✅              |

Run locally (static preview smoke — the config builds its own bundle with `VITE_VERSION_CHECK=true`
and serves it on `:4173`, so nothing may already hold that port):

```bash
pnpm test:cross-browser
```

The update specs advertise the new build only **after the boot splash has left**. The app's first
version check fires 2s after bootstrap and the splash never leaves before 2,050ms; a new build seen
while the splash is up reloads the tab at once, with no toast (`check.ts` → `safeToReload`). The spec
then re-checks the way the app does when a tab comes back into view (`visibilitychange`).

Live integration (requires clinozy-be on `:3000` and `DATABASE_URL`):

```bash
pnpm build
DATABASE_URL=postgresql://clinozy:clinozy@localhost:5432/clinozy pnpm test:e2e:integration:cross-browser
```

Optional HTTPS local QA (closer to Netlify):

```bash
pnpm preview:https --port 4173 --strictPort
```

(Self-signed cert — accept browser warning once.)

---

## Safari / WebKit notes

### Meta CSP vs header CSP

- **`index.html` meta CSP** — no `upgrade-insecure-requests` (breaks `http://localhost` preview).
- **`dist/_headers`** — full policy including `upgrade-insecure-requests` on HTTPS deploys.

### Sonner toasts on iOS

- Dismiss / action buttons use `onPointerDown` + `stopPropagation` so Sonner swipe handlers do not steal taps.
- `touch-auto` on dismiss control for reliable touch targets.
- **Manual check:** on iPhone/iPad Safari, verify update toast **Refresh now** and **×** after a deploy.

### PWA on Safari

- Add to Home Screen supported; Web Push and background sync are limited vs Chrome.
- Service worker eviction is aggressive — offline page is best-effort.

### sessionStorage

- Version reload guard and snooze use `sessionStorage`; private browsing fails open (no loop, snooze may not persist).

---

## Known platform limits (not bugs)

| Area                           | Chrome / Firefox | Safari                          |
| ------------------------------ | ---------------- | ------------------------------- |
| PWA install prompt             | Full             | iOS: Share → Add to Home Screen |
| Silent reload on hidden tab    | ✅               | ✅                              |
| `navigator.locks` auth refresh | ✅               | ✅ 15.4+ (fallback exists)      |
| OKLCH theme tokens             | ✅               | ✅ modern Safari                |

### Printing (prescriptions, bills, purchase orders)

A sheet (`PrintSheet`, `src/shared/components/PrintTemplate/PrintTemplate.tsx`) prints with its own
named `@page` rules (160). Page 1 has **no top and no bottom margin**: its letterhead space is a
space before the sheet's content (`::before`), and every page's 12mm bottom room is the sheet's
bottom padding, repeated on each page (`box-decoration-break: clone`). **No page has a left
margin**: the inline start is the sheet's own padding, as before 160. Every page after the first
has the letterhead space plus an 8mm band as its top margin, with the running line
(name · number · date) in that band — the name shortened to 48 units of width (a CJK, Hangul or
full-width letter, an emoji or a flag counts as two), because Chromium ignores `overflow` in a
margin box. Every page prints `n/total` at its bottom right — a side box (`@right-bottom`), so page
1 has it too. The box is right-aligned against the paper's right edge, so the number ends at the
same place under every Margins choice: a one-digit `1/2` at 198.1–202.1mm on a prescription and
193.8–197.8mm on a bill or an order, a wider `10/13` reaching further left. The sheet and the
body print without a background, because Chromium paints a page's content over its margin boxes:
a white one hid the part of the number left of the right margin. One print is one sheet
(`printDocument`): the page rules and the page count assume it.

Why page 1 has no top/bottom margin: with the print dialog's **Margins: Default**, Chrome offers
**Headers and footers** (date, title, address, its own page number — **on by default**) whenever
the first page's CSS top or bottom margin is more than 0, and prints them in that margin, over the
clinic's printed letterhead. With both at 0 the option is not offered for the whole print (checked
in Chrome 159 and Chromium 161's real print dialog: unavailable for the Rx, bill and order sheets;
available when page 1 is given a top margin). Side margins do not count.

**The Margins choice.** Chrome's Margins choice is remembered across sites. With anything but
Default, Chrome ignores **every** CSS page margin and uses its own — the sheet's page rules then
lose their margins:

| Margins | Page 1                                                                     | Pages 2+                                                                                                                   | Headers and footers                               |
| ------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Default | As designed (Rx content at 19.0 / 44.9mm, bill and order at 23.3 / 40.7mm) | Letterhead space + band, running line, `n/total`                                                                           | Not offered                                       |
| None    | The same as Default — page 1 is laid out by the sheet alone                | Start at the paper's top edge; no running line, no `n/total` (no margin to draw them in)                                   | Not offered (no margin to print them in)          |
| Minimum | The same, moved in by the printer's edge (about 4.2mm right and down)      | Start just below that edge; the running line in that edge; `n/total` where Default prints it, on one line and on the paper | Offered — the user's choice, printed in that edge |
| Custom  | Chrome's custom margins instead of the sheet's                             | As Minimum, with the chosen margins                                                                                        | Offered — the user's choice                       |

The page layouts above were measured in headless Chromium with the page margins overridden the
way each choice sets them (None 0, Minimum 4.23mm); the Headers and footers column follows
Chromium's print-preview rules and was checked in a real dialog for Default only.

**Paper and scale.** The sheet asks for A4. On Letter paper Chrome shrinks the A4 page to fit and
centres it (page 1 content at 27.1 / 42.3mm), but it draws the margin boxes at their own size: on
page 2 the running line starts at 19mm, left of the shrunk content, and `n/total` sits at the
Letter page's edge — cosmetic, nothing is cut. A print **Scale** other than 100% scales the page's
content, page 1's letterhead space included (at 90% the Rx starts 40.5mm down, not 44.9mm), but
not the page margins: page 2's letterhead space, band and margin boxes stay at full size.

| Browser       | Letterhead space                                                        | Bottom room                                                  | Running line, `n/total`            | Headers and footers                                       |
| ------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------- | --------------------------------------------------------- |
| Chrome / Edge | ✅ every page (page 1: the sheet's space; 2+: named `@page` margin)     | ✅ every page                                                | ✅ (`@page` margin boxes)          | Not offered with Margins: Default (see above)             |
| Firefox       | ✅ every page (same rules) — not checked in a real Firefox print        | ✅ if it clones the padding per page (expected, not checked) | ❌ no margin boxes — not drawn     | Its own option, which this does not control — not checked |
| Safari        | Page 1 only (the sheet's screen padding); page 2+ start at the top edge | None (the sheet has no bottom padding there)                 | ❌ no named pages, no margin boxes | Its own option, which this does not control — not checked |

Safari has no CSS `page` property, so the sheet changes its paper layout only under
`@supports (page: a)` — where it is missing, the sheet keeps the padding it always had and page 1
still leaves the letterhead space and the inline start.

The DRAFT mark is `position: fixed` on paper, so when a sheet prints through `printDocument`
(Chromium, Firefox) every page repeats it inside its own content area — never in page 2's band or
any page's bottom room; whether WebKit repeats it is not checked. A draft never prints through
`printDocument`: the preview offers Print only for an approved prescription
(`RxPrintPreview`, `printable={approved}`), the row actions leave Print out for a draft, and the
drawer prints only an approved one. A draft reaches paper only through the browser's own Print of
the preview page, which prints the one viewport page it shows.

---

## Related

- [local-production-perf.md](./local-production-perf.md)
- [pwa-manifest-and-app-icon.md](./pwa-manifest-and-app-icon.md)
- [frontend-platform.md](./frontend-platform.md) — version reload + toast
- [testing.md](./testing.md)
