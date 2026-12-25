import './public-canvas.css';

import type { ComponentProps, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { LOCALE_KEYS, LOCALE_NS } from '@/lib/i18n/locale.constants.ts';
import { cn } from '@/lib/utils.ts';
import { BrandLogo } from '@/shared/components/ProductMark/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { LAYOUT_KEYS, LAYOUT_NS } from '@/shared/layouts/layout.constants.ts';
import { useConsentStore } from '@/shared/store/useConsentStore/index.ts';

/** Props for {@link PublicFrame}. */
export interface PublicFrameProps {
  children: ReactNode;
  /** Controls at the header's inline end — the language picker, the theme toggle. */
  controls?: ReactNode;
  /** The `<main>` id its skip link targets. */
  mainId?: string;
  /** Test id of the frame root (`auth-layout`, `public-layout`, or a page's own). */
  testId?: string;
  /** Classes for `<main>`, which centres its content by default. */
  className?: string;
}

/**
 * The signed-out frame (L-65). The design has no sign-in screen of its own; its
 * nearest is the "Signed out" screen (H:515) — the canvas (`--z50`) with one
 * 12px card on it — so every page before the clinic shell is that: the canvas, a
 * header at the app header's metrics (52px on a phone, 60px from `md`, sides
 * `--room-header-pad-x`) with the logo exactly where the section bar draws it
 * (`shell.md:18`) — so it does not move when the user signs in — and the
 * controls at the end, then a `<main>` that centres its content on the
 * viewport, then a footer of the header's height (so the centring holds) with
 * claude.com's "Privacy choices": it reopens the cookie card, so a signed-out
 * visitor can change their answer (D12; signed in, Settings › Privacy does).
 *
 * The canvas is the "agent glow" (`public-canvas.css`): the pastel base under
 * {@link PublicAurora}, so every signed-out page shares one backdrop with the
 * sign-in screen. `bg-canvas` stays as the fallback paint before that sheet.
 */
export function PublicFrame({
  children,
  controls,
  mainId = 'main-content',
  testId,
  className,
}: PublicFrameProps) {
  return (
    <div
      data-testid={testId}
      className="public-canvas bg-canvas text-foreground flex min-h-dvh flex-col"
    >
      <PublicAurora />
      <PublicSkipLink mainId={mainId} />
      <header className="flex min-h-13 flex-none items-center justify-between gap-3 px-(--room-header-pad-x) md:min-h-15">
        <BrandLogo wordmark="always" />
        {controls ? (
          <div
            className="public-controls flex min-w-0 items-center gap-2"
            data-testid="public-frame-controls"
          >
            {controls}
          </div>
        ) : null}
      </header>
      <main
        id={mainId}
        className={cn(
          'flex flex-1 flex-col items-center justify-center px-4 py-2',
          className,
        )}
      >
        {children}
      </main>
      <footer className="flex min-h-13 flex-none items-center justify-center px-(--room-header-pad-x) md:min-h-15">
        <PublicPrivacyChoices />
      </footer>
    </div>
  );
}

/** The aurora's blobs, back to front (`public-canvas.css` places and tints each). */
const AURORA_HUES = ['lavender', 'sky', 'peach', 'mint', 'butter'] as const;

/**
 * The signed-out canvas's backdrop: five pastel blobs drifting behind a dot
 * grid that fades out from the centre. Fixed behind the page, decorative
 * (`aria-hidden`), still under reduced motion. Styled by `public-canvas.css`,
 * so a page that renders it inside {@link PublicFrame} or the sign-in layout
 * gets the canvas with it.
 */
export function PublicAurora() {
  return (
    <div aria-hidden="true" className="public-aurora" data-testid="public-aurora">
      {AURORA_HUES.map((hue) => (
        <span key={hue} className="public-aurora-blob" data-hue={hue} />
      ))}
      <span className="public-aurora-grid" />
    </div>
  );
}

/** Props for {@link AgentOrb}. */
export interface AgentOrbProps {
  /** `md` is 40px; `lg` is 56px (a page's heading). */
  size?: 'md' | 'lg';
  className?: string;
}

/**
 * The agent orb: a small sphere of the pastel spectrum that turns slowly and
 * breathes — and quickens while an action in its glass card is in flight
 * (`public-canvas.css`). Decorative: it says nothing a screen reader needs.
 */
export function AgentOrb({ size = 'md', className }: AgentOrbProps) {
  return (
    <span
      aria-hidden="true"
      data-slot="agent-orb"
      data-size={size}
      data-testid="agent-orb"
      className={cn('agent-orb', className)}
    />
  );
}

/**
 * The signed-out frame's skip link — hidden until focused, then the first
 * thing on the page — to the `<main>` whose id it is given.
 */
export function PublicSkipLink({ mainId = 'main-content' }: { mainId?: string }) {
  const { t } = useTranslation(LAYOUT_NS);
  return (
    <a
      href={`#${mainId}`}
      className="focus:bg-background focus:text-foreground focus:z-page sr-only focus:not-sr-only focus:absolute focus:p-4 focus:underline"
    >
      {t(LAYOUT_KEYS.a11y.skipToMain)}
    </a>
  );
}

/**
 * claude.com's "Privacy choices" link in the signed-out frame's footer: it
 * reopens the cookie card, so a signed-out visitor can change their answer (D12).
 */
export function PublicPrivacyChoices() {
  const { t } = useTranslation(LOCALE_NS);
  const openPreferences = useConsentStore((s) => s.openPreferences);
  return (
    <Button
      variant="link"
      size="xs"
      onClick={openPreferences}
      className="text-muted-foreground hover:text-foreground text-xs font-normal"
      data-testid="privacy-choices"
    >
      {t(LOCALE_KEYS.consentPrivacyChoices)}
    </Button>
  );
}

/**
 * The card widths: `auth` is the "Signed out" card's 360px (sign-in, MFA, an
 * invitation, the organization list); `wizard` is 480px, the delete confirm's
 * width — the widest single-column form the design draws outside a drawer.
 */
const CARD_WIDTHS = {
  auth: 'max-w-90',
  wizard: 'max-w-120',
} as const;

/** Props for {@link PublicCard}: a `div`'s, plus its width. */
export type PublicCardProps = ComponentProps<'div'> & {
  width?: keyof typeof CARD_WIDTHS;
};

/**
 * A page's content on the signed-out canvas — no longer a box. Full width up to
 * 360px (or 480px), 28px top and bottom, the drawer's side inset
 * (`--drawer-pad-x`: 24 · 20 · 16px); no edge, no fill, no lift: it floats on
 * the aurora with an edgeless pool of light behind it (`public-stage`,
 * `public-canvas.css`). While one of its buttons is busy the pool warms and
 * breathes, the orb quickens, and every other button on it dims and stops
 * taking the pointer, so only one action runs at a time. (The name stays
 * `PublicCard` for its callers; the "Signed out" card's metrics, H:515.)
 */
export function PublicCard({ width = 'auth', className, ...props }: PublicCardProps) {
  return (
    <div
      data-slot="public-stage"
      className={cn(
        'public-stage flex w-full flex-col gap-5 px-(--drawer-pad-x) py-7',
        CARD_WIDTHS[width],
        className,
      )}
      {...props}
    />
  );
}

/**
 * The heading sizes: `card` is the drawer title's 18px/600; `display` is the
 * sign-in screen's — 24px, 30px from `xl`, where the form owns a whole panel.
 */
const CARD_HEADER_SIZES = {
  card: 'text-lg leading-[1.2] tracking-[-0.01em]',
  display: 'text-2xl leading-[1.15] tracking-[-0.025em] xl:text-3xl',
} as const;

/** Props for {@link PublicCardHeader}. */
export interface PublicCardHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Test id on the heading itself. */
  titleTestId?: string;
  /** `card` (default) or `display` — the sign-in screen's larger heading. */
  size?: keyof typeof CARD_HEADER_SIZES;
  /** The {@link AgentOrb} above the title — on by default; off for a step inside a flow. */
  orb?: boolean;
  className?: string;
}

/**
 * A public card's heading — the page's `h1` — in the drawer title's anatomy
 * (18px/600, −0.01em, line height 1.2) with the 13px muted sub line under it
 * (`preset.md` Typography). The sign-in screens draw it at `display` size.
 * The {@link AgentOrb} sits above the title, so every public card opens on it.
 */
export function PublicCardHeader({
  title,
  description,
  titleTestId,
  size = 'card',
  orb = true,
  className,
}: PublicCardHeaderProps) {
  return (
    <header
      className={cn('flex flex-col gap-1.5', size === 'display' && 'gap-2', className)}
    >
      {orb ? <AgentOrb size="lg" className="mb-4" /> : null}
      <h1
        data-testid={titleTestId}
        className={cn('font-semibold text-balance', CARD_HEADER_SIZES[size])}
      >
        {title}
      </h1>
      {description ? (
        <p className="text-body text-muted-foreground text-pretty">{description}</p>
      ) : null}
    </header>
  );
}
