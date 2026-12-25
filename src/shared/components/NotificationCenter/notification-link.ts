import { defaultParseSearch } from '@tanstack/react-router';

import { isSafeRedirectPath } from '@/shared/auth/redirect-safety.ts';
import { settingsHash } from '@/shared/components/SettingsModal/settings-hash-grammar.ts';

/**
 * What a bell notice opens: a page of this website (an in-app href — path, search and hash), or
 * Settings on one panel over the page already open (the settings hash, without `#`).
 */
export type NotificationLinkTarget =
  { kind: 'page'; href: string } | { kind: 'settings'; hash: string };

/** A path inside a clinic: `/organization/<slug>` and anything under it. */
const CLINIC_PATH = /^\/organization\/[^/]+(?:\/|$)/;

/** The bare paths that stand for one Settings panel. */
const SETTINGS_PATHS: ReadonlyMap<string, string> = new Map([
  ['settings/members', settingsHash('organization', 'members')],
  ['billing', settingsHash('account', 'billing')],
]);

/** The rooms a bare path may name; what follows the room (`/patients/<id>`) is kept. */
const ROOM_PATHS: ReadonlySet<string> = new Set([
  'appointments',
  'invoices',
  'leads',
  'patients',
  'payments',
  'tasks',
]);

/**
 * What a link on this website opens: a bare path (one that does not name its clinic) opens its
 * Settings panel or that room of the open clinic, and any other path stays as it is. `null` when
 * a room has no clinic to open in.
 */
function inAppTarget(
  url: URL,
  organizationSlug: string | null,
): NotificationLinkTarget | null {
  const segments = url.pathname.split('/').filter(Boolean);
  const hash = SETTINGS_PATHS.get(segments.join('/'));
  if (hash) return { kind: 'settings', hash };
  const rest = `${url.search}${url.hash}`;
  if (!ROOM_PATHS.has(segments[0] ?? '')) {
    return { kind: 'page', href: `${url.pathname}${rest}` };
  }
  if (!organizationSlug) return null;
  const clinic = `/organization/${encodeURIComponent(organizationSlug)}`;
  return { kind: 'page', href: `${clinic}/${segments.join('/')}${rest}` };
}

/**
 * What a bell notice's link opens inside this website, or `null` when it opens nothing here.
 *
 * @remarks
 * - A link on this website's own origin opens as it is: it names its clinic
 *   (`<FRONTEND_URL>/organization/<slug>/today#settings/organization/members`), and a
 *   `#settings/…` hash opens Settings on that panel over the page.
 * - An `http(s)` link on another origin opens only when its path is inside a clinic — a deploy
 *   preview, a local website against the hosted API, `www` against the apex — and then only its
 *   path, search and hash, never the other origin.
 * - A bare path (`/settings/members`, `/tasks`) opens in the clinic already open.
 * - Anything else on another origin, and every other scheme (`javascript:`, `data:`, `mailto:`),
 *   is never followed; a page href must pass {@link isSafeRedirectPath}.
 */
export function notificationLinkTarget({
  href,
  origin,
  organizationSlug,
}: {
  /** The notice's link (`action_url`), or `null` for a notice without one. */
  href: string | null;
  /** This website's origin (`window.location.origin`). */
  origin: string;
  /** The open clinic's slug, from the URL; `null` outside a clinic. */
  organizationSlug: string | null;
}): NotificationLinkTarget | null {
  if (!href) return null;
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) {
    const isWeb = url.protocol === 'https:' || url.protocol === 'http:';
    if (!(isWeb && CLINIC_PATH.test(url.pathname))) return null;
  }
  const target = inAppTarget(url, organizationSlug);
  if (target?.kind === 'page' && !isSafeRedirectPath(target.href)) return null;
  return target;
}

/**
 * A page href as a router `<Link>`'s location: the path, the search parsed the way the router
 * parses it, and the hash without `#`.
 */
export function pageLinkLocation(href: string): {
  to: string;
  search: Record<string, unknown>;
  hash: string | undefined;
} {
  const url = new URL(href, 'https://in-app.invalid');
  return {
    to: url.pathname,
    search: defaultParseSearch(url.search),
    hash: url.hash ? url.hash.slice(1) : undefined,
  };
}
