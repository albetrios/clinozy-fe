# Dependency upgrades and audits

Use this as the **operational checklist** when triaging versions and security reports.

## Commands

| Command           | Purpose                                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `pnpm deps:check` | Lists outdated direct dependencies (`pnpm outdated`). Exit code `1` when anything is outdated — expected during triage. |
| `pnpm deps:audit` | Reports known vulnerabilities (`tooling/ci/bulk-audit.mjs` against npm's bulk advisory endpoint; high+ fails).          |
| `pnpm validate`   | Run after bumping packages: lint, type-check, unit tests.                                                               |

## Dependabot

Weekly npm updates are configured in [`.github/dependabot.yml`](../../.github/dependabot.yml), grouped **by risk** (same shape as clinozy-be):

| Group              | Contents                       | Merge path                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm-non-major`    | patch + minor, prod + dev deps | **Approval-triggered auto-merge**: approve the PR and [`dependabot-auto-merge.yml`](../../.github/workflows/dependabot-auto-merge.yml) arms squash auto-merge; it lands when PR CI goes green. A PR that changes `package.json`, `pnpm-lock.yaml` or `pnpm-workspace.yaml` arms only once its @smoke e2e against the backend image is green. |
| `npm-major`        | major upgrades                 | Manual review + merge.                                                                                                                                                                                                                                                                                                                       |
| `security-updates` | Dependabot security PRs        | Manual review + merge (prioritize per `SECURITY.md`).                                                                                                                                                                                                                                                                                        |
| `actions`          | github-actions bumps           | Manual review + merge.                                                                                                                                                                                                                                                                                                                       |

The approval is the manual gate — `main` requires 0 approvals (solo-maintained; an author can't approve their own PRs, but a maintainer can approve Dependabot's), so approving a low-risk group PR is the explicit opt-in signal. Failed CI on any Dependabot PR opens a triage issue via [`dependabot-ci-triage.yml`](../../.github/workflows/dependabot-ci-triage.yml), which closes once that PR is green, merged or closed. The `@tanstack/react-router` minor/major pin below is enforced via a Dependabot `ignore` rule.

**Prefer merging Dependabot PRs** over ad-hoc bumps, then run `pnpm validate` on the branch.

A group PR that moves `radix-ui`, `vaul` or `cmdk` usually needs `pnpm dedupe` pushed to its
branch before its unit lane can pass: Dependabot's lockfile leaves older copies of the Radix
dialog stack behind, and a ci-policy guard fails on them (see [One copy of Radix](#one-copy-of-radix)).

## Node.js (runtime)

- **`package.json` → `engines.node`:** `>=24.15` — **Active LTS** only (currently the **24.x** line). Do not target odd/current non-LTS releases for CI or deploy defaults.
- **`.nvmrc`** (the one Node pin): `24.23.0` (latest 24 LTS) — use `nvm install` / your version manager so local, CI (`actions/setup-node` reads `.nvmrc`) and agent sandboxes run the same release. A bump also moves `NODE_VERSION` and its `NODE_SHA256_*` checksums in `tooling/setup/agent/tool-versions.sh` (the cloud installer refuses a tarball that does not match; `tests/ci/pinned-installs.policy.test.ts` holds the two versions equal).

## pnpm overrides (transitive CVEs)

[`pnpm-workspace.yaml`](../../pnpm-workspace.yaml) defines `overrides` to force patched versions where upstream has not yet bumped (pnpm 11+ ignores the old `pnpm.overrides` field in `package.json`):

| Override                           | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `protobufjs` **>=7.6.4 <8**        | `posthog-js` → OpenTelemetry OTLP stack pulls it transitively (tree-shaken out of the shipped bundle). Floors past the `<=7.5.7` unbounded-recursion DoS advisory; bounded to the 7.x line (the `<8` ceiling keeps the same-major intent while letting patches flow).                                                                                                                                                                                                                                                                                                    |
| `basic-ftp` **>=5.3.1 <6**         | Originally for `@size-limit/preset-app` → puppeteer → `get-uri`, which pulled an older `basic-ftp` (path traversal / DoS advisories). **That path was removed** (see the decisions log), so nothing in the tree resolves `basic-ftp` today and the floor is currently inert. Retained deliberately as defence-in-depth: it costs one line, it re-arms automatically if any future dependency pulls `basic-ftp` back in, and it is pinned by `tests/security/static-security-config.security.test.ts`. Bounded floor on the 5.x line — allows patches, not the 6.x major. |
| `minimatch` **>=11.0.25 <12**      | `eslint-plugin-sonarjs` v3 first pulled a vulnerable `minimatch@10.1.x` (ReDoS); the 10.x line is in turn hit by GHSA-g3hv-75wg-m249 (globparts amplification DoS), fixed only in 11.0.1, and the 11.0 line by GHSA-cf2h-pxjq-68xw (HIGH), fixed in 11.0.8, GHSA-69rp-mmxg-f33g (DFA cache eviction bypass, fixed 11.0.23 and in `@isaacs/nonrecursive-glob-match` 1.1.11) and GHSA-p9q2-3w37-w9wr (compile-time CPU DoS), fixed in **11.0.25**. Bounded to the 11.x line; every consumer (eslint, typescript-eslint, typedoc, glob) passes lint and tests on it.        |
| `@opentelemetry/core` **>=2.8.0**  | `netlify-cli` → `@netlify/blobs` → `@netlify/otel` pulled `@opentelemetry/core@2.7.1`, hit by GHSA-8988-4f7v-96qf (unbounded memory allocation). Dev/deploy CLI only — never shipped to clients — and below the `--audit-level=high` gate, so this is a floor rather than an exact pin.                                                                                                                                                                                                                                                                                  |
| `@fastify/static` **>=10.1.2 <11** | `netlify-cli` pulled `@fastify/static@9.1.3`, hit by GHSA-83w8-p2f5-377r (route-guard bypass via path traversal) and GHSA-8pvw-jcv7-9cmj (authorization bypass via non-canonical URL paths — fixed only in **10.1.2**). Dev-only CLI; bounded to the 10.x line.                                                                                                                                                                                                                                                                                                          |
| `brace-expansion` **>=5.0.8 <6**   | Reached through the `minimatch` override's 11.x line; `<5.0.8` is hit by GHSA-mh99-v99m-4gvg (unbounded expansion → OOM DoS). Bounded floor on the 5.x line.                                                                                                                                                                                                                                                                                                                                                                                                             |
| `fast-uri` **>=3.1.4 <4**          | `netlify-cli` → `fastify` / `ajv` pulled `fast-uri@3.1.2`–`3.1.3`, hit by GHSA-v2hh-gcrm-f6hx and GHSA-4c8g-83qw-93j6 (host confusion). Bounded to 3.x — the 4.x major is a separate upgrade.                                                                                                                                                                                                                                                                                                                                                                            |
| `find-my-way` **>=9.7.0 <10**      | `netlify-cli` → `fastify@5` pulled `find-my-way@9.6.0`, hit by GHSA-c96f-x56v-gq3h (HTTP/2 DDoS). Bounded floor on the 9.x line.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `js-yaml@4` **>=4.3.3 <5**         | `@commitlint/cli` (→ `cosmiconfig`) and `openapi-typescript` (→ `@redocly/openapi-core`) resolved `js-yaml@4.3.2`, hit by GHSA-2xrw-5p2q-h55j (HIGH, uncontrolled resource consumption). Scoped to the **4.x** selector — a patch inside the `^4` both declare.                                                                                                                                                                                                                                                                                                          |
| `js-yaml@5` **>=5.2.2 <6**         | `markdownlint-cli2` pulled `js-yaml@5.2.1`, hit by GHSA-pm4m-ph32-ghv5 (exponential flow-collection parsing → DoS). Scoped to the **5.x** selector so the `js-yaml@4` tree keeps its own floor (the row above).                                                                                                                                                                                                                                                                                                                                                          |
| `postcss` **>=8.5.18 <9**          | A stale `postcss@8.5.14` remained in the dev tree, hit by GHSA-r28c-9q8g-f849 (path traversal in `sourceMappingURL` auto-loading). Bounded floor on the 8.x line.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `sharp` **>=0.35.1 <0.36**         | `netlify-cli` → `@netlify/images` → `ipx` pulled `sharp@0.34.5`, which inherits the libvips CVEs in GHSA-f88m-g3jw-g9cj. Dev-only image pipeline; bounded to the 0.35.x line.                                                                                                                                                                                                                                                                                                                                                                                            |
| `svgo` **>=4.0.2 <5**              | `netlify-cli` pulled `svgo@4.0.1`, hit by GHSA-2p49-hgcm-8545 (`removeScripts` leaves executable scripts intact). Bounded floor on the 4.x line.                                                                                                                                                                                                                                                                                                                                                                                                                         |

Revisit these when Dependabot or direct dependency upgrades remove the need.

## Test DOM compatibility

`jsdom` stays pinned to an exact version in `package.json` (`31.3.0` today), so it moves
only through a reviewed bump. The old hold at `30.0.1` is over: the tree moved to `30.1.x`
and then to `31.3.0`.

`jsdom` 31 computes real styles, so a closing drawer's `animation-name` reached Radix Presence,
which waits for an `animationend` jsdom never fires; `tests/utils/setup.ts` turns every animation
off for the tests.

That hold recorded a symptom from PR #290 (2026-09-20) that was never diagnosed:
`30.1.0` failed 14 menu-interaction tests, and a test could pass alone yet fail after a
preceding menu opened and unmounted. The same shape came back on Dependabot's
npm-non-major PRs #47 and #50, and there the cause was the lockfile, not the DOM: two
copies of the Radix dialog stack (below). With `jsdom` 30.1.2 on both sides,
`pnpm dedupe` alone turned every failure green. PR #290's failure most likely had the
same cause.

## One copy of Radix

`radix-ui` (every shadcn primitive), `vaul` (the phone sheets, `ConfirmDialog` among
them) and `cmdk` (the pickers and the command menu) all build on
`@radix-ui/react-dialog` and the modules under it: `react-dismissable-layer`,
`react-focus-scope`, `react-focus-guards`, `react-portal`, `react-presence`, and the
scroll-lock and `aria-hidden` helpers. Those modules keep **module-level** state (the
stack of open layers, the `<body>` `pointer-events` value saved when a modal layer opens,
the focus-scope stack) and React contexts. Two versions in the lockfile means two copies
of that state, each blind to the other.

An incremental lockfile update, which is what Dependabot writes, never re-resolves a
sub-dependency whose range is still satisfied. When the npm-non-major group moved
`radix-ui` 1.6.7 → 1.8.0 (onto `react-dialog` 1.3.0 and `react-dismissable-layer` 1.2.0),
`vaul` stayed on 1.1.23 / 1.1.19 and `cmdk` on 1.1.15 / 1.1.11. When a Radix menu opens
the vaul confirm sheet at phone width, closing the sheet restores the menu's saved
`pointer-events: none` and **the page stops taking clicks**. That is a real phone bug,
and on #50 it failed 19 tests in three suites:

```bash
pnpm exec vitest run --project unit \
  src/shared/components/SettingsModal/organization/OrganizationRolesPanel.test.tsx \
  src/shared/components/SettingsModal/organization/OrganizationMembersPanel.test.tsx \
  'src/pages/organization/$organizationSlug/tasks/components/NewTaskDrawer/NewTaskDrawer.test.tsx'
```

- **Fix:** `pnpm dedupe`, then commit `pnpm-lock.yaml`. It moves every copy onto the
  newest version each range accepts (`vaul` takes `^1.1.1`, `cmdk` `^1.1.6`), adds no
  package version and only drops duplicates. On a Dependabot PR, push it to the PR's
  branch as a normal commit.
- **Guard:** `tests/ci/lockfile-single-radix.policy.test.ts` (ci-policy project, run by
  `pnpm test:ci`) fails when any `@radix-ui/*` package or dialog-stack helper resolves to
  more than one version. Its message names each duplicate and its versions and says to
  run `pnpm dedupe`. If a duplicate survives the dedupe, `pnpm why <package>` names the
  dependency pinning an incompatible range.

## Pins and known constraints

### Upgrade Verification Contract

Treat compatibility, unused-export cleanup, and startup performance as separate
checks. Reproduce failures on the actual installed graph and inventory all callers
before removing an export, including fixtures and source-reading tooling. Keep a
runtime schema when it validates values; a private declaration used only for type
inference can become an equivalent TypeScript type after compatibility checks.

For loading changes, keep available shell controls visible, wait for the required
translation namespaces, and verify delayed or failed chunks without losing
notification actions or errors. Measure production startup bytes and browser
behavior; an eager dynamic import does not remove work from startup. Preserve
budgets and coverage thresholds, regenerate affected docs, run normal hooks, and
report any existing skipped test separately from verified fixes.

The shared procedures are maintained in the
[fe-dependency-management](../../agent-os/skills/fe-dependency-management/SKILL.md),
[fe-platform-hygiene](../../agent-os/skills/fe-platform-hygiene/SKILL.md), and
[fe-bundle-performance](../../agent-os/skills/fe-bundle-performance/SKILL.md) skills.

### Dependency Constraints

- **`@tanstack/react-router`** is pinned to the **1.170.x** line (`~1.170.17` in [`package.json`](../../package.json)). The earlier **1.169** minors that caused unhandled navigation rejections and maximum update depth in guard tests are resolved as of **1.170.17** — verified against the full guard + unit suite (96 guard tests, 1291 unit tests, build + `build:check` all green) in the 1.160→1.170 bump. Minor/major bumps on this fast-moving router still go through a **deliberate spike** (Dependabot `ignore` keeps them off auto-merge); patches within `~1.170.x` flow normally.
- **React 19**, **Vite 8**, **ESLint 10**, **lucide-react 1.x**, and similar **majors** are intentionally **not** part of routine bumps — schedule separately with full `pnpm validate` and E2E. **`netlify-cli`** is kept current on the **v27** line (dev-only CLI; moved off v26 in the npm-major group bump — v27 drops Node 20 and requires 22.13+, which the repo's `engines.node >=24` already satisfies).

## Audit noise

`pnpm deps:audit` (npm bulk advisory endpoint — the legacy `pnpm audit` endpoints
were retired by the registry in July 2026; pnpm ships bulk support only from v11)
should report **no high/critical** after overrides; **moderate** issues may remain
in dev-only trees. Treat **production `dependencies`** first (`pnpm deps:audit:prod`
audits the prod-reachable graph only). An advisory with no patched version
published is accepted, not silenced — see [Accepted risk](#accepted-risk--no-fixed-version-published).

### CI posture — which audit blocks a merge

The `Security audit` lane runs both, in this order:

| Step                          |   Blocking    | Why                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------- | :-----------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm deps:audit:prod`        |    **Yes**    | These packages ship to users. Runs **first** so it is always reported — when the full-tree sweep ran first and failed, this step was skipped, so the audit that matters was never evaluated.                                                                                                                                         |
| `pnpm deps:audit` (full tree) | No — advisory | Accepted advisories (below) already pass it, so what can still fail here is drift that says nothing about the PR in hand: a dev-only advisory published this week, or an acceptance whose fix just shipped. Failures stay visible in the job log, and `scheduled-deps-audit.yml` re-runs the full tree weekly as a **blocking** job. |

### Accepted risk — no fixed version published

One rule, shared with clinozy-be: an advisory with a published fix is **fixed** — an
`overrides` entry in `pnpm-workspace.yaml`, or a bump. Only an advisory with **no fixed
version** is accepted, in `auditConfig.ignoreGhsas` in the same file: one entry per GHSA,
under a comment naming its `Package:`, `Path:`, `No fix:` and `Remove when:`. That is the
list `pnpm audit` honours, and `tooling/ci/bulk-audit.mjs` reads it too — there is no
second list:

- an accepted advisory is still **reported** (`accepted (no fix published; newest <package> is <version>)`) but does not fail the run;
- it **expires on its own**: each run puts the package's newest published version back to
  the bulk advisory endpoint, and once the advisory no longer applies to it (or names
  `patched_versions`), the run fails until the entry is removed and the package
  overridden or bumped:
  `GHSA-… now has a fix (x.y.z) — remove it from auditConfig.ignoreGhsas and override/bump instead`;
- an entry no locked package reports any more fails the full-tree run, and an entry
  without its four comment labels, or with a malformed id, fails every run;
- every other advisory at or above `high` fails exactly as before.

The table below lists the same GHSA ids as `auditConfig.ignoreGhsas`
(`tests/ci/audit-accepted-advisories.policy.test.ts` keeps them equal).

| Advisory                                | Path | Why accepted |
| --------------------------------------- | ---- | ------------ |
| _None — no advisory is accepted today._ |      |              |

`image-size` <=2.0.2 (GHSA-w3rx-r6r6-pgpr, GHSA-5p2g-fcmc-qvqq) and `extract-zip` <=2.0.1
(GHSA-jmr9-qjv8-65gv), the two earlier entries, left the tree with later `netlify-cli`
releases — neither is in `pnpm-lock.yaml` any more. `braces` <=3.0.3 (GHSA-vfj7-8cjw-p6xm)
left the accepted list on 2026-10-24: the advisory endpoint no longer reports the locked 3.0.3,
so the full-tree run failed the entry as unused. `node-forge` <=1.4.0 (GHSA-86w9-cpqp-85rv) left on
2026-11-03 the same way: no locked package reports it any more, and 1.4.2 carries the fix.
`deepmerge` <=4.3.1 (GHSA-gcqx-w48m-w2h4) left on 2026-12-25: the registry no longer reports it.
`patches/deepmerge@4.3.1.patch` stays, because 4.3.1 is still the newest release and the patch
closes the bug.

The weekly `scheduled-deps-audit.yml` run is blocking on both steps, because a scheduled
run blocks no merge and a red run is how a finding stays visible: a new advisory, or an
accepted one that now has a fix.

## Upgrade decisions log

### Advisory floors — glob 15, js-yaml, tar, minimatch (2027-01-01) — ADOPTED

- **What:** new advisories failed the audit gate: `js-yaml` <4.3.3 (HIGH GHSA-2xrw-5p2q-h55j, under
  `@commitlint/cli` and `openapi-typescript`), `glob` <15.0.14 (moderate GHSA-ph72-6qx5-m2gq, low
  GHSA-w4g8-mp59-hhc3), `tar` <8.2.2 (low GHSA-q375-c72j-q2hj, GHSA-h4px-73qx-fmc4, under
  `netlify-cli`), `minimatch` <11.0.25 (moderate GHSA-p9q2-3w37-w9wr, GHSA-69rp-mmxg-f33g) and
  `@isaacs/nonrecursive-glob-match` <=1.1.10 (moderate GHSA-69rp-mmxg-f33g, under eslint and typedoc).
  All dev or build only. The same sweep as clinozy-be's.
- **Floors:** `js-yaml@4` >=4.3.3 (new), `tar` >=8.2.2, `minimatch` >=11.0.25 (its patched releases
  declare `@isaacs/nonrecursive-glob-match` ^1.1.14, so that package needs no entry of its own) and
  the four confined `glob` entries (`workbox-build`, `@fastify/static`, `@vercel/nft`,
  `@sentry/bundler-plugins`) >=15.0.14 <16 — no 14.x fix exists.
- **glob 15:** drops the stream APIs and moves to path-scurry 4; the four parents call only `glob`,
  `globSync` and `escape`, with `cwd`/`ignore`/`follow`/`nodir`/`absolute`/`dot`/`mark` options. Their
  call shapes return the same files on glob 14 and 15 over `dist/`; `pnpm build --env local` builds
  and workbox precaches the shell.
- **Result:** `pnpm audit` — 0 advisories.

### `tailwindcss-mcp-server` removed (2026-12-26) — ADOPTED

- **What:** the optional `tailwindcss` MCP server left `.mcp.example.json` and `devDependencies`. It was
  the only path to `cheerio`, and so to `domutils` <=4.0.2 (2 high, 4 moderate) and `css-what` <8.1.0
  (3 moderate), which kept the weekly full-tree audit red (clinozy-fe#252).
- **Why removed, not lifted:** the fixes ship only on majors that break `cheerio` 1.2, the newest
  release, and `tailwindcss-mcp-server` 0.1.1 is its newest. `fe-context7` answers Tailwind
  documentation questions.
- **Existing `.mcp.json` files:** `pnpm mcp:setup` never deletes an entry, so delete the `tailwindcss`
  one by hand where it was scaffolded.
- **Result:** `pnpm audit` — 0 advisories.

### Advisory sweep, non-major and major groups (2026-12-25) — ADOPTED

- **What:** `pnpm deps:audit:prod` failed on `dompurify` (HIGH GHSA-hrxw-jjj6-2g2j, shipped through
  `posthog-js`) and `pnpm deps:audit` on 36 findings, among them the critical `vite` dev-server
  advisory. Direct dependencies moved in the same sweep.
- **Direct:** `vite` **^8.4.2** (CRITICAL GHSA-p4f5-76q4-ffq7), the npm-non-major group, pnpm 12.30.1.
- **Majors:** `i18next` 27, `react-i18next` 18, `@hookform/resolvers` 7, `@stripe/react-stripe-js` 8,
  `@testing-library/jest-dom` 8, `jsdom` 31.
- **Floors raised:** `dompurify` >=3.5.0, `ws` >=8.23.0, `http-proxy-middleware` >=4.2.2,
  `minimatch` >=11.0.8, `hono` >=4.13.26, `@hono/node-server` >=2.1.6, `axios` >=1.22.0 and the four
  confined `glob` entries >=14.0.6.
- **Floors added:** `cross-spawn` >=7.1.1 (CRITICAL GHSA-ghv9-86vm-4v8m, Windows), `es-toolkit`
  > =1.53.1, `terser` >=5.51.3, `postcss-selector-parser@7` >=7.1.8 and `semver` 6.3.2 / 7.8.6.
- **Across a parent's major (dev only):** `tar` >=8.0.2 (22 high, under `netlify-cli`) and `parse5`
  8.1.1 or newer (under `jsdom`, and `cheerio` ← `tailwindcss-mcp-server`). No fix exists on the older
  lines.
- **Not lifted (dev only):** `domutils` <=4.0.2 (2 high) and `css-what` <8.1.0 (3 moderate), under
  `cheerio` ← `tailwindcss-mcp-server`. Their fixes ship only on majors that break `cheerio` 1.2, the
  newest release: every selector throws. They reach no build and no shipped code, so the weekly
  full-tree audit reports them until `cheerio` moves; the production audit is clean.
- **Accepted list:** `deepmerge` removed, so the list is empty; its local patch stays.
- **Code the majors needed:** `i18next` 27 no longer assigns a `TFunction` to a hand-written
  `(key, values?) => string`, and refuses an `undefined` options argument: a helper that takes `t`
  types it `TFunction`. `jsdom` 31: see [Test DOM compatibility](#test-dom-compatibility).
- **One copy of Radix:** `pnpm dedupe` ran after the bumps (see [One copy of Radix](#one-copy-of-radix)).

### Advisory floors — @hono/node-server, qs, glob, minimatch; deepmerge accepted (2026-11-05) — ADOPTED

- **What:** a full-tree `pnpm audit` reported four moderate advisories and one low, all in the
  dev/build tree (`pnpm deps:audit:prod` was already clean). `overrides` in `pnpm-workspace.yaml`:
  - `@hono/node-server` **>=2.1.3 <3** (was `>=2.0.5`) — GHSA-rmxm-3fg6-px4f (`serveStatic`
    double-decodes the path), through `@modelcontextprotocol/sdk` (dev MCP servers).
  - `qs@6` **>=6.16.1 <7** — GHSA-6pq8-jhm2-2vcw (`stringify` DoS), through `express` ←
    `@modelcontextprotocol/sdk`; as in clinozy-be.
  - `workbox-build>glob`, `@fastify/static>glob`, `@vercel/nft>glob`, `@sentry/bundler-plugins>glob`
    **>=14.0.2 <15** — GHSA-3g3m-2fjr-6pw4 (walk continues after its AbortSignal fires). No 11.x/13.x
    fix exists, so the major jump is confined to those parents; each calls only `glob`/`globSync`,
    both kept in 14. The production-tree pair matches clinozy-be.
  - `minimatch` **>=11.0.1 <12** (was `>=10.2.5 <11`) — GHSA-g3hv-75wg-m249 (globparts DoS).
    clinozy-be accepts this one for its dev tools; here every consumer runs on 11, so it is fixed.
- **Accepted list:** `deepmerge` GHSA-gcqx-w48m-w2h4 (low) — no patched release exists.
- **Patched (same day):** `patches/deepmerge@4.3.1.patch` drops a `__proto__` key in `mergeObject()`,
  which otherwise replaced the result's prototype when the target had none (`Object.create(null)`,
  reproduced). Normal merges are byte-identical before and after; the GHSA stays in
  `auditConfig.ignoreGhsas` only because `pnpm audit` matches by version.
- **Result:** `pnpm audit` — 0 open (1 accepted low); `pnpm deps:audit:prod` — 0 advisories.

### Advisory floors — follow-redirects, systeminformation, re2js, seroval (2026-11-03) — ADOPTED

- **What:** the weekly full-tree audit failed (clinozy-fe#225) on three HIGH advisories and an
  accepted entry that no longer applied. `overrides` floors in `pnpm-workspace.yaml`:
  - `follow-redirects` **>=1.16.2 <2** — HIGH GHSA-mrwp-f3q8-3g9p, through `axios` ←
    `tailwindcss-mcp-server` and `http-proxy` ← `netlify-cli` (dev only).
  - `systeminformation` **>=5.33.16 <6** — HIGH GHSA-3f7j-7jwc-fxfj (Windows only), low
    GHSA-4vjg-vx72-qq4g, moderate GHSA-7648-jmwf-vw7j, through `@dotenvx/dotenvx` ← `shadcn`.
  - `markdownlint>re2js` **>=2.8.7 <2.9** — HIGH GHSA-gg6h-894w-4m9c. `markdownlint` 0.42.0 pins
    `re2js` 2.8.6 exactly, so the patch is confined to that parent, as in clinozy-be.
  - `seroval` **>=1.6.11 <2** (was `>=1.6.3`) — moderate GHSA-f86p-h4j2-7qgj / GHSA-9wx9-5pv9-3349,
    in the shipped bundle through `@tanstack/router-core` (`^1.6.7`); resolves 1.7.6.
- **Accepted list:** `node-forge` removed — no locked package reports it, and 1.4.2 is fixed.
  `auditConfig.ignoreGhsas` is empty, so `pnpm-workspace.yaml` keeps only the rule's comment.
- **Result:** `pnpm deps:audit` — none at high+; `pnpm deps:audit:prod` — 0 advisories.

### Advisory floors — undici, body-parser, fast-uri, hono, fastify, serialize-javascript, katex (2026-10-24) — ADOPTED

- **What:** `overrides` floors in `pnpm-workspace.yaml` for the advisories published between
  15 and 22 October (the same undici, body-parser and fast-uri advisories reached clinozy-be):
  - `undici@7` **^7.30.1** (was `^7.28.0`) — HIGH GHSA-xjj6-f33q-929c, moderate
    GHSA-4qv8-2p9j-2685 / GHSA-f72v-6w45-q472, through `@upstash/context7-mcp` and `shadcn` →
    `@dotenvx/dotenvx`.
  - `body-parser@2` **>=2.4.0 <3** — HIGH GHSA-27r3-jxmh-p828, through `express` (in
    `@upstash/context7-mcp` and `netlify-cli`), which declares `^2.2.1`.
  - `fast-uri` **>=3.1.9 <4** (was `>=3.1.8`) — moderate GHSA-w74x-v6f9-j3xg / GHSA-wjr9-j795-jxcr,
    low GHSA-xhq7-xmqj-769h / GHSA-333x-w4r6-6crp, through `ajv` ← `@commitlint`.
  - `hono` **>=4.13.11 <5** (was `>=4.12.34`) — moderate GHSA-5r4p-p66f-jhc7, through
    `@modelcontextprotocol/node` ← `@upstash/context7-mcp`.
  - `fastify` **>=5.12.6 <6** — low GHSA-389g-gv7q-r4x8, through `netlify-cli` (`^5.8.5`).
  - `serialize-javascript` **>=7.1.3 <8** — low GHSA-m5mm-p8h7-m29v, through
    `@rollup/plugin-terser` ← `workbox-build` (`^7.0.3`).
  - `micromark-extension-math>katex` **>=0.18.2 <1** — low GHSA-238p-pmpm-9mq7. The parent caps
    `^0.16` and no 0.16 fix exists, so the jump is confined to it, as in clinozy-be.
- **Accepted list:** `braces` removed (see the accepted-risk table); `node-forge` stays.
- **Result:** `pnpm deps:audit` reports only the accepted `node-forge`; `pnpm deps:audit:prod`
  reports 0 advisories; `pnpm audit` shows none beyond the one ignored.

### npm-non-major group — 29 updates, `pnpm dedupe` again, first-paint JS limit 240.1 → 250 kB (2026-10-20) — ADOPTED

- **What:** Dependabot's npm-non-major group (#119, 29 updates): `react`/`react-dom` 19.3.1,
  `radix-ui` 1.8.1, `i18next` 26.5.2, `react-i18next` 17.1.0, `@sentry/react` 11.8.0,
  `lucide-react` 1.59, `zod` 4.6.7, patches across TanStack, `vitest` 5.0.5, `eslint` 10.13,
  `jsdom` 30.1.3 and the dev tooling.
- **Broke:** the unit lane and the ci-policy lane, the same way as #50 — `radix-ui` 1.8.1
  moved onto `@radix-ui/react-dialog` 1.3.1, `react-dismissable-layer` 1.2.1 and
  `react-focus-scope` 1.3.1 while `vaul` and `cmdk` kept the 1.3.0 / 1.2.0 / 1.3.0 copies, so
  35 interaction tests failed on a `<body>` left at `pointer-events: none`, and
  `tests/ci/lockfile-single-radix.policy.test.ts` named the three duplicates.
- **Fixed:** `pnpm dedupe` (+11 −9 packages: the Radix copies collapsed, and the
  `typescript-eslint` 8.71.1 / `axe-core` 4.13 leftovers Dependabot's incremental update kept
  went with them). All 35 tests pass on the deduped lockfile.
- **Bundle:** first-paint JS 239.99 kB on main and 240.15 kB here, 46 B over the 240.1 kB
  limit. Attributed through the hidden source maps: `i18next` (+443 B raw) and
  `react-i18next` (+476 B raw) in the entry, a few dozen bytes of TanStack patches in `query`
  and `vendor`; the app's own code is byte-identical, so there was nothing to trim. The owner
  raised the limit to **250 kB** (`tooling/ci/run-size-limit.mjs`) — ~9.85 kB of headroom
  for the upcoming work, to be lowered again per the ratchet rule once it lands.

### npm-major group — `@sentry/vite-plugin` 5.4.1 → 11.8.0 (2026-10-20) — ADOPTED

- **What:** Dependabot's npm-major group (#120): the four Sentry bundler plugins now release
  from the SDK repository, so `@sentry/vite-plugin` jumps from 5.4.1 to the SDK's 11.8.0 and
  re-exports `@sentry/bundler-plugins`. Dev-only — the plugin runs at build time, and only
  when a build asks for the upload (`SENTRY_UPLOAD_SOURCEMAPS=true` on a deploy, `pnpm build
--sentry` locally); nothing of it ships in the bundle.
- **Breaking changes, none of which reach this repo:** Node ≥ 20.19 (`engines.node >=24`);
  the webpack 5.1 floor (Vite here); the Vercel `VERCEL_TARGET_ENV` deploy environment
  (Netlify here); and the upload now goes through the `sentry` CLI SDK (`sentry@0.45.0` in the
  lockfile) instead of `@sentry/cli` — Sentry SaaS, no self-hosted floor to meet. The plugin
  options are unchanged, so `vite.config.ts` is untouched.
- **Broke:** only the `Static sync` lane, and not from the bump — the branch predated the
  generated-not-committed `docs/reference/project-tree.txt` (#118), so its tree check compared
  a stale committed file. Merging `main` into the branch made it pass.
- Verified by the full `Quality gate`. The first deploy after this merge is the first real
  source-map upload through the new CLI; `docs/integrations/sentry-sourcemaps.md` says how to
  check the release in Sentry.

### npm-non-major group with radix-ui 1.8 — `pnpm dedupe` and a duplicate-copy guard (2026-10-13) — ADOPTED

- **What:** Dependabot's npm-non-major group (#50, 26 updates, after #47 closed): patch and
  minor bumps across TanStack, i18next, `radix-ui` 1.6.7 → 1.8.0, `react-hook-form`, `zod`,
  Playwright 1.64, Vite 8.3.4, `jsdom` 30.1.2 and the dev tooling.
- **Broke:** the unit lane. The lockfile Dependabot wrote kept `vaul` and `cmdk` on older
  copies of the Radix dialog stack, and a menu-opened vaul sheet left `<body>` unclickable
  (see [One copy of Radix](#one-copy-of-radix)).
- **Fixed:** `pnpm dedupe`, which removed 81 duplicate versions (31 of them `@radix-ui`
  copies) and added none.
- **Guarded** by `tests/ci/lockfile-single-radix.policy.test.ts`. Against the lockfile
  Dependabot wrote it fails, listing 17 duplicated packages; against the deduped one it
  passes.
- **Bundle:** first-paint JS 243.75 kB before the dedupe and 243.73 kB after, under the
  243.8 kB limit, which is unchanged.

### Advisory floors — seroval, source-map-js, MCP SDK (2026-10-13) — ADOPTED

- **What:** three `overrides` floors in `pnpm-workspace.yaml`, all dev/tooling paths
  (`pnpm deps:audit:prod` was already clean):
  - `seroval` **>=1.6.3 <2** — CRITICAL GHSA-p6vx-979v-rg4c (`>=0.12.0 <=1.6.0`) and HIGH
    GHSA-jp82-f5mq-hwhp (`<=1.6.2`). The vulnerable 1.5.6 came through `solid-js` 1.9.15 ←
    `@tanstack/query-devtools`; the router's own copy was already 1.6.8. `solid-js` 1.9.15
    declares `~1.5.4`, but only its SSR entry (`solid-js/web/dist/server.js`) imports
    `seroval` — the client-side devtools never load it.
  - `source-map-js` **>=1.2.2 <2** — HIGH GHSA-68fv-2mgg-jv7q (`>=1.0.0 <1.2.2`), through
    `@tailwindcss/node` and `postcss`; both declare `^1.2.1`, so 1.2.2 is in range.
  - `@modelcontextprotocol/sdk` **>=1.31.0 <2** (was `>=1.30.0`) — HIGH GHSA-6qxp-vccf-f47h
    (`>=1.12.0 <1.31.0`), through `shadcn` and `tailwindcss-mcp-server`. Bounded below the
    next major like the other floors.
- **Accepted, not fixed:** `braces` and `node-forge` — no patched version is published;
  see the accepted-risk table above.
- **Lockfile side effects** of the re-resolution `pnpm install` performs when `overrides`
  change: `web-vitals` 6.2.2 → 6.2.3 (patch, within `^6.2.2`, deduped onto the copy
  `@sentry/browser` already used), the stray `@types/node` 24.19.0 peer copies deduped onto
  the declared 24.19.1, and the `libc` fields pnpm 12.8.1 writes for the `@rollup/*` native
  binaries restored.
- **Pinned** by `tests/security/static-security-config.security.test.ts`.

### `@size-limit/preset-app` removed — drops the puppeteer subtree (2026-08-18) — ADOPTED

- **What:** dropped the `@size-limit/preset-app` devDependency. The preset is only
  `@size-limit/file` + `@size-limit/time` + `size-limit`, and **all three of those were
  already declared directly** in `package.json` — so its sole unique contribution was
  `@size-limit/time`.
- **Why it was safe:** `@size-limit/time` was never used. The runner
  (`tooling/ci/run-size-limit.mjs`) measures file size only and explicitly set
  `running: false`; there has never been a `time` budget in this repo.
- **Security payoff:** `@size-limit/time` → `estimo` → `find-chrome-bin` /
  `puppeteer-core` → `@puppeteer/browsers` was one of the two paths pulling
  **`extract-zip`** (GHSA-jmr9-qjv8-65gv). That path is gone; only the `netlify-cli`
  path remains, and it cannot be removed. The alert itself therefore stays open — this
  shrinks exposure, it does not close the finding.
- **`basic-ftp` override kept, not removed.** It existed solely for `preset-app` →
  puppeteer → `get-uri`, so with that subtree gone it is now inert. It stays anyway: a
  CVE floor is one line, it re-arms if anything pulls `basic-ftp` back in, and
  `tests/security/static-security-config.security.test.ts` pins it. Dropping a
  protective floor as collateral of a tooling cleanup is the wrong trade — prune inert
  overrides deliberately, as their own change, not as a side effect.
- **`running: false` had to go too.** It is an option _contributed by_
  `@size-limit/time`; without the plugin, size-limit hard-fails with
  `Config option running needs @size-limit/time plugin`. Removed from both
  `run-size-limit.mjs` and `.size-limit.json`, with a comment so it is not re-added.
- **Measured** (against `main` at the npm-non-major bump, #248): lockfile
  **1783 → 1760 packages** (23 removed). `pnpm size` after a full build:
  **JS 220.28 kB / 225 kB**, **CSS 22.41 kB / 25 kB** — budgets unchanged and still
  green.

### npm-major group — web-vitals 6, jest-dom 7, netlify-cli 27, size-limit 13 (2026-08-01) — ADOPTED

- **`web-vitals` 5.3 → 6.0** is the only **production** dependency in the group.
  `src/app/observability/performance.ts` imports `onCLS`/`onFCP`/`onINP`/`onLCP`/`onTTFB`
  from the **standard** entry point — all five survive v6 unchanged. The two breaking
  changes do not reach this codebase: the `includeProcessedEventEntries` default flip
  affects only the **attribution** build (not imported here), and the
  `verbatimModuleSyntax` module cleanup is covered by the type-check lane
  (`import type { Metric }` still resolves). Soft-Navigation support is opt-in.
- **`@testing-library/jest-dom` 6.9 → 7.0** now requires `@testing-library/dom` as a
  real peer (already direct via `@testing-library/react`) and Node ≥ 22 — satisfied by
  `engines.node >=24`.
- **`netlify-cli` 26 → 27** and **`size-limit` 12 → 13** are dev-only; both drop Node 20,
  which this repo never targeted.
- Verified by the full `Quality gate` (1651 unit tests, build + preload/size budget,
  lint/biome/tsc, security lanes). **E2E was not run** — that lane is local-only and
  needs clinozy-be on `:3000`.

### React 19 + React Compiler (2026-06-12) — ADOPTED

- `react`/`react-dom` 18.3 → 19.2 with `@types/react*` 19: **zero** type or
  test changes needed (plain-function components, no `forwardRef`, strict
  types throughout made the codebase forward-compatible).
- **React Compiler** enabled in `vite.config.ts` via
  `babel-plugin-react-compiler` — automatic memoization at build time;
  verified active (`useMemoCache` present in the production bundle). The
  `eslint-plugin-react-hooks` v7 rules already lint for compiler
  compatibility (`react-hooks/incompatible-library` warnings on TanStack
  Table test harnesses are expected — those components skip compilation).
- **Deliberately NOT enabled in `vitest.config.ts`**: the compiler's
  synthetic memo-cache checks tripled the branch denominator
  (1,240 → 3,750) and made the coverage ratchet measure compiler internals
  instead of source. Unit coverage stays on source semantics; compiled
  output is exercised by the e2e suite (20 specs) and the production build.
- Coverage ratchet raised on the upgrade's real gains: functions 52 → 56,
  lines 57 → 60, statements 57 → 59 (branches hold at 53).
