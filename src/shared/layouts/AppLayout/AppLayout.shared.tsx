import { Link, Outlet } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { platformConfig } from '@/core/config/env.ts';
import { PageTransition } from '@/lib/animations/PageTransition.tsx';
import { isApplePlatform } from '@/lib/apple-platform.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { cn } from '@/lib/utils.ts';
import { TONE_CLASSES } from '@/shared/app/app-tones.ts';
import { preloadCommandPalette } from '@/shared/components/CommandPalette/index.ts';
import { WeightStableLabel } from '@/shared/components/WeightStableLabel/index.ts';
import { SectionErrorBoundary } from '@/shared/components/WidgetErrorBoundary/index.ts';
import type { AppNavEntry } from '@/shared/hooks/useAppNav/index.ts';
import { Compass, Search } from '@/shared/icons/index.ts';
import type {
  SectionBarEntry,
  SectionBarNav,
} from '@/shared/layouts/AppLayout/section-bar-nav.ts';
import { LAYOUT_KEYS, LAYOUT_NS } from '@/shared/layouts/layout.constants.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useUIStore } from '@/shared/store/useUIStore/index.ts';
import {
  layoutMainClassName,
  resolveEffectiveLayoutWidth,
} from '@/shared/theme/layout-width.ts';

/** The nav entries a shell draws (`useAppNav`). */
export type NavItems = readonly AppNavEntry[];

/** "Skip to main content" — the shell's first focus stop. */
export function SkipLink() {
  const { t } = useTranslation(LAYOUT_NS);
  return (
    <a
      href="#main-content"
      className="focus:bg-background focus:text-foreground focus:z-page sr-only focus:not-sr-only focus:absolute focus:p-4 focus:underline"
    >
      {t(LAYOUT_KEYS.a11y.skipToMain)}
    </a>
  );
}

/**
 * The section bar's ⌘K search (slot 6, `shell.md:23`; H:541): a 240px field
 * from `md`, a 36px icon button on a phone.
 *
 * Its name is its text, so the name holds what is shown (WCAG 2.5.3 Label in
 * Name): from `md` the field's words ("Search patients, leads…"), on a phone —
 * where only the icon shows — the screen-reader words "Search or jump to". The
 * shortcut is `aria-keyshortcuts`, its key cap hidden from the name.
 */
export function SearchTrigger({ className }: { className?: string }) {
  const { t } = useTranslation(LAYOUT_NS);
  const isMac = isApplePlatform();
  const open = () => useUIStore.getState().setCommandPaletteOpen(true);
  const keys = LAYOUT_KEYS.app.sectionBar;
  return (
    <button
      type="button"
      onClick={open}
      onMouseEnter={preloadCommandPalette}
      onFocus={preloadCommandPalette}
      aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
      title={t(isMac ? keys.searchTitleMac : keys.searchTitleWindows)}
      data-testid="search-trigger"
      className={cn(
        'bg-card text-muted-foreground hover:bg-muted flex size-9 flex-none cursor-pointer items-center justify-center rounded-lg border transition-colors',
        'md:bg-canvas md:hover:border-border-strong md:text-body md:h-8 md:w-auto md:min-w-8 md:flex-[0_1_15rem] md:justify-start md:gap-2 md:overflow-hidden md:ps-2.25 md:pe-1.5',
        className,
      )}
    >
      <Search className="size-3.75 flex-none" aria-hidden />
      <span className="sr-only md:hidden">{t(keys.searchLabel)}</span>
      <span className="hidden min-w-0 flex-1 truncate text-start md:inline">
        {t(keys.searchPlaceholder)}
      </span>
      {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: a <kbd> takes no focus; the key cap is decoration, announced as the button's aria-keyshortcuts */}
      <kbd
        aria-hidden="true"
        data-slot="kbd"
        className="bg-card text-muted-foreground text-tiny hidden h-5 flex-none items-center rounded-sm border px-1.5 font-mono md:flex"
      >
        {isMac
          ? t(LAYOUT_KEYS.app.searchShortcutMac)
          : t(LAYOUT_KEYS.app.searchShortcutWindows)}
      </kbd>
    </button>
  );
}

/** A slot: icon over label, above the lens; its ink fades with the lens's 240ms glide. */
const tabSlotClassName =
  'relative flex min-w-0 flex-col items-center justify-center transition-colors duration-240 [-webkit-tap-highlight-color:transparent]';
/**
 * Icon over label; `tab-content` is what dips to 95% while the slot is
 * pressed (`index.css`, not under reduced motion).
 */
const tabContentClassName = 'relative flex w-full min-w-0 flex-col items-center gap-0.5';
const tabIconClassName = 'size-5.5 flex-none';
/**
 * The 10.5px label, centred and unpadded — the slot's full width is what fits
 * "Appointments" at 390px; `WeightStableLabel` keeps its 600 width whatever
 * its weight.
 */
const tabLabelClassName = 'text-center text-tiny leading-[1.1]';

/** One tab-bar slot: a 22px icon over a 10.5px label, in the room's tone ink when current. */
function TabBarItem({
  entry,
  current,
  organizationSlug,
}: {
  entry: SectionBarEntry;
  current: boolean;
  organizationSlug: string;
}) {
  const { t } = useTranslation(LAYOUT_NS);
  const tone = TONE_CLASSES[entry.tone];
  return (
    <Link
      to={entry.to}
      params={{ organizationSlug }}
      activeOptions={{ exact: true }}
      aria-current={current ? 'page' : undefined}
      data-slot="nav-item"
      data-testid={`nav-${entry.id}`}
      className={cn(
        tabSlotClassName,
        current ? tone.ink : 'text-muted-foreground-strong',
      )}
    >
      <span data-slot="tab-content" className={tabContentClassName}>
        <entry.icon
          className={cn(tabIconClassName, !current && 'text-muted-foreground')}
          aria-hidden
        />
        <WeightStableLabel
          label={t(entry.labelKey, { ns: entry.labelNs })}
          className={cn(tabLabelClassName, current ? 'font-semibold' : 'font-medium')}
        />
      </span>
    </Link>
  );
}

/**
 * The selection lens: one capsule behind the current slot, in its room's
 * tone. `index.css` places it from `data-lens` — a fifth of the bar per slot,
 * mirrored for right-to-left — and glides it to the next slot when the room
 * changes (240ms, the strong ease-in-out); it fades out when no slot is current.
 * Reduced motion cuts the transition, so it lands at once.
 */
function TabBarLens({ index, tone }: { index: number | null; tone: string | null }) {
  return (
    <span
      aria-hidden
      data-slot="pill"
      data-lens={index ?? 'none'}
      className={cn(
        'pointer-events-none absolute rounded-full',
        index === null && 'opacity-0',
        tone ?? 'bg-muted',
      )}
    />
  );
}

/** The section bar's phone tab bar: the first four pinned rooms and "More" (D30; H:4079–4082). */
function SectionTabBar({
  sections,
  organizationSlug,
}: {
  sections: MobileNavSections;
  organizationSlug: string;
}) {
  const { t } = useTranslation(LAYOUT_NS);
  const { nav, moreOpen, onMore } = sections;
  const slots = nav.pinned.slice(0, 4);
  const elsewhere =
    nav.current !== null && !slots.includes(nav.current) ? nav.current : null;
  const moreTone = elsewhere ? TONE_CLASSES[elsewhere.tone] : null;
  const pinnedIndex = nav.current === null ? -1 : slots.indexOf(nav.current);
  let lensIndex: number | null = null;
  if (elsewhere) lensIndex = 4;
  else if (pinnedIndex !== -1) lensIndex = pinnedIndex;
  const lensTone = nav.current ? TONE_CLASSES[nav.current.tone].bg : null;
  // The slot shows "More", or the room it stands in for; its name starts with that word, then
  // says what it opens (WCAG 2.5.3 Label in Name).
  const moreLabel = elsewhere
    ? t(elsewhere.labelKey, { ns: elsewhere.labelNs })
    : t(LAYOUT_KEYS.app.sectionBar.more);
  return (
    <>
      <TabBarLens index={lensIndex} tone={lensTone} />
      {slots.map((entry) => (
        <TabBarItem
          key={entry.id}
          entry={entry}
          current={entry === nav.current}
          organizationSlug={organizationSlug}
        />
      ))}
      <button
        type="button"
        onClick={onMore}
        aria-label={`${moreLabel} · ${t(LAYOUT_KEYS.app.sectionBar.allSections)}`}
        aria-haspopup="dialog"
        aria-current={elsewhere ? 'page' : undefined}
        data-testid="nav-more-sections"
        className={cn(
          tabSlotClassName,
          'col-start-5',
          moreTone ? moreTone.ink : 'text-muted-foreground-strong',
        )}
      >
        {/* Open from "More" while another room is current: a muted pressed capsule. */}
        {moreOpen && !elsewhere ? (
          <span
            aria-hidden
            data-slot="pill"
            className="bg-muted absolute inset-0 rounded-full"
          />
        ) : null}
        <span data-slot="tab-content" className={tabContentClassName}>
          <Compass
            className={cn(tabIconClassName, !moreTone && 'text-muted-foreground')}
            aria-hidden
          />
          <WeightStableLabel
            label={moreLabel}
            className={cn(tabLabelClassName, elsewhere ? 'font-semibold' : 'font-medium')}
          />
        </span>
      </button>
    </>
  );
}

/** What the section bar hands the tab bar: its nav model and the All sections sheet's state. */
export interface MobileNavSections {
  nav: SectionBarNav;
  moreOpen: boolean;
  onMore: () => void;
}

/**
 * The section bar's bottom tab bar on phones (the header nav hides below
 * `md`): a floating glass capsule in the style of the iPhone tab bar
 * (iteration change-floating-tab-bar) — 62px tall, 12px from the sides (the
 * header's gutter, so the labels keep their width), lifted off the bottom by
 * `--tab-bar-gap`, four pins + "More" (D30) over a sliding lens. A
 * scroll-edge fade under it keeps it legible over a busy room.
 */
export function MobileNav({
  organizationSlug,
  sections,
}: {
  organizationSlug: string;
  sections: MobileNavSections;
}) {
  const { t } = useTranslation(LAYOUT_NS);
  return (
    <nav
      aria-label={t(LAYOUT_KEYS.app.sectionBar.nav)}
      // `mobile-nav` is what `index.css` looks for to lift floating corner
      // surfaces (consent card, feedback trigger, notice pills, the floating
      // "New") clear of this bar, and where it draws the bar: its geometry,
      // the scroll-edge fade (this nav's `::before`) and the capsule's glass.
      // The nav itself takes no taps: only the capsule does.
      data-slot="mobile-nav"
      className="z-shell pointer-events-none fixed inset-x-0 bottom-0 md:hidden"
    >
      {/* `floating-edge`: the Sharp shape squares it, the Elevation axis owns
          its shadow. */}
      <div
        data-slot="floating-edge"
        data-testid="mobile-bottom-bar"
        className="pointer-events-auto absolute inset-x-3 mx-auto grid max-w-md grid-cols-5 overflow-hidden rounded-full p-1"
      >
        <SectionTabBar sections={sections} organizationSlug={organizationSlug} />
      </div>
    </nav>
  );
}

/**
 * Scroll offset carried across a remount of `<main>`.
 *
 * A Retry on the shell's error boundary rebuilds the shell, and with it this
 * `<main>` — the browser has nothing to restore and the user is thrown back to
 * the top of a page they were reading (SHELL-1). Module scope, not state: it
 * must outlive the component that is being replaced.
 *
 * Outliving the component also meant outliving the SESSION. Signing out and
 * signing back in as somebody else left the fresh session being chase-scrolled
 * to the previous user's offset for the whole restore window below, on a page
 * they had never scrolled. A logout now clears it — see
 * {@link bindScrollResetToSession}.
 */
let lastMainScrollTop = 0;

/** How long a restore keeps chasing content that is still rendering in. */
const SCROLL_RESTORE_WINDOW_MS = 1500;

let scrollResetBound = false;

/**
 * Drop the carried offset when the session ends.
 *
 * Every local logout path — the Account menu, a dead/expired session, the
 * cross-tab logout broadcast — funnels through the auth service's
 * `clearLocalAuthState()`, and its one effect observable from here is
 * `useAuthStore.clearAuth()`. Watching that one transition therefore covers all
 * of them without this shell having to know about any of them — a plain
 * subscription to the auth store's transition.
 *
 * Bound once from the first `AppMain` mount and deliberately never unbound. The
 * offset it guards cannot be non-zero unless `AppMain` has mounted, so binding
 * on mount misses nothing; keeping the subscription alive afterwards is what
 * makes it correct, because the logout it has to hear is usually the same event
 * that unmounts `AppMain` (a subscription owned by the effect would be torn
 * down in that same teardown), and a cross-tab logout can arrive while this tab
 * already sits on `/login` with no shell mounted at all.
 */
function bindScrollResetToSession(): void {
  if (scrollResetBound) return;
  scrollResetBound = true;
  useAuthStore.subscribe((state, prev) => {
    if (prev.isAuthenticated && !state.isAuthenticated) lastMainScrollTop = 0;
  });
}

/**
 * The scrolling content region (the routed page). `flush` drops the page
 * padding for screens that lay out their own gutters (the clinic rooms,
 * KICKOFF §3.2) and keeps only the phone tab bar's clearance. The email notice
 * is the shell's, drawn as a pill in its notice stack.
 */
export function AppMain({ flush = false }: { flush?: boolean } = {}) {
  const { t } = useTranslation(ERRORS_NS);
  const mainRef = useRef<HTMLElement>(null);
  const layoutWidth = resolveEffectiveLayoutWidth(platformConfig.layoutWidthForced);

  useEffect(() => {
    bindScrollResetToSession();
    const main = mainRef.current;
    if (!main) return;
    // A flush room scrolls inside its frame, which ends above the tab bar (see below); every
    // other page scrolls `<main>` itself. The offset is carried for whichever one scrolls.
    const el =
      (main.dataset.flush ? (main.firstElementChild as HTMLElement | null) : null) ??
      main;
    const target = lastMainScrollTop;
    let restoring = target > 0;
    let written: number | null = null;
    let observer: ResizeObserver | undefined;
    let frame = 0;
    const deadline = performance.now() + SCROLL_RESTORE_WINDOW_MS;

    const stop = () => {
      restoring = false;
      observer?.disconnect();
    };

    // One assignment is not enough: the routed island remounts with the shell,
    // so at this instant its content can still be short and `scrollTop` clamps
    // back to 0. Re-apply while the content grows into the offset.
    const apply = () => {
      if (!restoring) return;
      // Someone moved it who is not us — the user wins, stop restoring.
      if (written !== null && el.scrollTop !== written) return stop();
      el.scrollTop = target;
      written = el.scrollTop;
      if (written >= target || performance.now() > deadline) stop();
    };

    // Save continuously rather than on unmount: during a remount React can
    // mount the replacement before the outgoing instance's cleanup runs, and a
    // value written then arrives one commit too late to be read. Heard in the
    // capture phase on `<main>` (a scroll does not bubble), from `<main>` or the
    // room frame — whichever scrolls — never from a scroller inside the page.
    const onScroll = (event: Event) => {
      const source = event.target;
      if (source !== main && source !== main.firstElementChild) return;
      if (restoring || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        lastMainScrollTop = (source as HTMLElement).scrollTop;
      });
    };
    main.addEventListener('scroll', onScroll, { capture: true, passive: true });

    apply();
    if (restoring && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(apply);
      observer.observe(el);
      if (el.firstElementChild) observer.observe(el.firstElementChild);
    }

    return () => {
      main.removeEventListener('scroll', onScroll, { capture: true });
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, []);

  return (
    <main
      id="main-content"
      ref={mainRef}
      // `app-main`: index.css extends the bottom padding by the consent card's
      // height on phones. `sm:pb-20` is not redundant — `sm:p-6` resets every
      // side, and the tab bar this padding clears stays until `md`.
      data-slot="app-main"
      className={
        flush
          ? 'flex min-h-0 flex-1 flex-col overflow-y-auto pb-[calc(var(--floating-bottom-offset,0rem)+env(safe-area-inset-bottom))]'
          : '3xl:p-8 flex-1 overflow-y-auto p-4 pb-20 sm:p-6 sm:pb-20 md:pb-6'
      }
      data-testid="main-content"
      data-layout-width={layoutWidth}
      data-flush={flush || undefined}
    >
      {/* A flush room fills `<main>`'s content box exactly — which stops above
          the phone's tab bar, `<main>`'s bottom padding — and scrolls there
          itself: a room taller than the screen (Today on a phone, which has no
          scroller of its own) would otherwise run out of the frame, past the
          padding, under the tab bar, where its last controls could not be
          reached (the padding only follows the frame, not what overflows it).
          A room with its own scroller never overflows the frame, so nothing
          changes for it. The page's 6px rise would push the room past the
          bottom and flash the frame's scrollbar for the length of the motion:
          while the rise plays (`data-replaying`, set by `useReplayedAnimation`)
          the frame hides its vertical overflow instead, and scrolls again the
          moment it settles. `hidden`, not `clip`: the frame stays a scroll
          container, so its scroll offset survives the rise and a restore
          written meanwhile (SHELL-1) lands. */}
      <div
        className={cn(
          layoutMainClassName(layoutWidth),
          flush &&
            'flex min-h-0 flex-1 flex-col overflow-y-auto has-[>[data-replaying]]:overflow-y-hidden',
        )}
      >
        <SectionErrorBoundary
          title={t(ERRORS_KEYS.widget.pageContent)}
          testId="page-content-error"
        >
          <PageTransition className={flush ? 'flex min-h-0 flex-1 flex-col' : undefined}>
            <Outlet />
          </PageTransition>
        </SectionErrorBoundary>
      </div>
    </main>
  );
}
