/**
 * Desktop (OS) notifications via the Web Notification API.
 *
 * Thin, defensive wrapper: every entry point no-ops when the API is unsupported
 * or permission isn't granted, so callers never need to feature-detect. The
 * permission request must be user-initiated (browsers reject it otherwise) — it
 * is wired to the Settings → Notifications toggle (FE-65), never called on load.
 */

/**
 * A phone or a tablet. Its browser offers `Notification` but refuses the message a page makes
 * itself (Chrome on Android throws), and stops a tab in the background — so nothing would arrive.
 * An iPad calls itself a Macintosh; a Mac has no touch screen.
 */
function isHandheld(): boolean {
  if (typeof navigator === 'undefined') return false;
  const { userAgent, maxTouchPoints } = navigator;
  return (
    /Android|iPhone|iPad|iPod/.test(userAgent) ||
    (userAgent.includes('Macintosh') && maxTouchPoints > 1)
  );
}

export type DesktopPermission = NotificationPermission | 'unsupported';

interface NotificationCtor {
  permission: NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  new (title: string, options?: NotificationOptions): Notification;
}

function ctor(): NotificationCtor | null {
  if (typeof window === 'undefined' || isHandheld()) return null;
  const candidate = (window as { Notification?: unknown }).Notification;
  return (candidate as NotificationCtor | undefined) ?? null;
}

/** True if this browser can show a page's own desktop message. */
export function isDesktopSupported(): boolean {
  return ctor() !== null;
}

/** Current permission, or `'unsupported'` if the API is unavailable. */
export function getDesktopPermission(): DesktopPermission {
  const N = ctor();
  return N ? N.permission : 'unsupported';
}

/**
 * Request permission (user-initiated). Short-circuits when already
 * granted/denied so we never re-prompt, and resolves `'unsupported'` /
 * `'denied'` instead of throwing.
 */
export async function requestDesktopPermission(): Promise<DesktopPermission> {
  const N = ctor();
  if (!N) return 'unsupported';
  if (N.permission === 'granted' || N.permission === 'denied') return N.permission;
  try {
    return await N.requestPermission();
  } catch {
    return 'denied';
  } finally {
    for (const listener of permissionListeners) listener();
  }
}

/** Who reads the permission live; the browser tells a page of its own answer nowhere else. */
const permissionListeners = new Set<() => void>();

/**
 * Calls `onChange` when the permission may have changed: answered here, or in the browser's own
 * settings, which the person comes back from by focusing the window.
 */
export function subscribeDesktopPermission(onChange: () => void): () => void {
  permissionListeners.add(onChange);
  window.addEventListener('focus', onChange);
  return () => {
    permissionListeners.delete(onChange);
    window.removeEventListener('focus', onChange);
  };
}

/**
 * Whether the person is looking at this tab: it is visible and has the focus. Visible alone is not
 * looking — a window behind the one they work in stays visible (bug 42).
 */
export function isTabLookedAt(): boolean {
  return document.visibilityState === 'visible' && document.hasFocus();
}

/** One desktop message. */
export interface DesktopNotice {
  title: string;
  body?: string;
  /** One message per tag: a second tab that raises the same one replaces it. */
  tag?: string;
  /** The person clicked it; this window has just been brought to the front. */
  onOpen?: () => void;
}

/**
 * Raise an OS notification for a new item — but only when permission is granted
 * AND the person is not looking at this tab (they already see the in-app bell).
 * Returns whether a notification was shown.
 */
export function showDesktopNotification({
  title,
  body,
  tag,
  onOpen,
}: DesktopNotice): boolean {
  const N = ctor();
  if (N?.permission !== 'granted' || isTabLookedAt()) return false;
  try {
    const shown = new N(title, { body, tag, icon: '/pwa-192x192.png' });
    shown.onclick = () => {
      window.focus();
      shown.close();
      onOpen?.();
    };
    return true;
  } catch {
    return false;
  }
}
