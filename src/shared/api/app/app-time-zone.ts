import { isKnownTimeZone, normalizedTimeZone } from '@/lib/i18n/time-zone.ts';
import { PRODUCT_NAMESPACE } from '@/lib/product-identity.ts';

/**
 * The clinic's timezone. `Asia/Kolkata` is the default — what a clinic reads until its own
 * (Settings › Clinic › Timezone, `GET /tenancy/organization`) has loaded, and what the locale store
 * and the fixtures start from. The real clock, never the prototype's simulated one (D15). In a file
 * of its own, for the locale store reads it on the first paint, where the rest of the clinic clock
 * has no place.
 */
export const APP_TIME_ZONE = 'Asia/Kolkata';

/** Where this device keeps a clinic's last known timezone — one key per organization. */
export const REMEMBERED_CLINIC_TIME_ZONE_KEY = `${PRODUCT_NAMESPACE}:clinic-time-zone`;

let clinicTimeZone = APP_TIME_ZONE;
const listeners = new Set<() => void>();

/**
 * The clinic's timezone in force: the organization's own once its profile has loaded
 * ({@link setAppTimeZone}), else {@link APP_TIME_ZONE}. The clinic clock (`appToday`,
 * `appClockTime`, `appInstant`) reads it at each call, so every room follows the clinic — never
 * the zone of the laptop, whoever is signed in.
 */
export function getAppTimeZone(): string {
  return clinicTimeZone;
}

/**
 * Puts the clinic's timezone in force (the organization layout does, from the clinic profile).
 * A zone the runtime does not know is ignored and the one in force kept; `true` when the zone is
 * the one in force afterwards. Subscribers hear of a change — unless `notify` is `false`: the
 * layout sets a clinic's remembered zone while it renders, before its rooms do, and tells the
 * subscribers after ({@link notifyAppTimeZone}), for no component may be updated mid-render.
 */
export function setAppTimeZone(
  timeZone: string,
  { notify = true }: { notify?: boolean } = {},
): boolean {
  if (!isKnownTimeZone(timeZone)) return false;
  if (timeZone !== clinicTimeZone) {
    clinicTimeZone = timeZone;
    if (notify) notifyAppTimeZone();
  }
  return true;
}

/** Tells every subscriber to read the zone again — each re-renders only if its reading changed. */
export function notifyAppTimeZone(): void {
  for (const listener of listeners) listener();
}

const rememberedKeyOf = (organizationId: string) =>
  `${REMEMBERED_CLINIC_TIME_ZONE_KEY}:${organizationId}`;

/**
 * The timezone this device last read for a clinic ({@link rememberAppTimeZone}), so its first
 * paint and a switch to it run on its own clock before its profile loads; `null` for a first
 * visit, cleared storage or a zone that no longer reads. A hint, never a record.
 */
export function rememberedAppTimeZone(organizationId: string): string | null {
  try {
    const zone = localStorage.getItem(rememberedKeyOf(organizationId));
    return zone === null ? null : normalizedTimeZone(zone);
  } catch {
    return null;
  }
}

/** Keeps a clinic's timezone on this device; storage that refuses (a private window) keeps none. */
export function rememberAppTimeZone(organizationId: string, timeZone: string): void {
  try {
    const zone = normalizedTimeZone(timeZone);
    if (zone !== null) localStorage.setItem(rememberedKeyOf(organizationId), zone);
  } catch {
    /* storage unavailable — the next first paint waits for the profile */
  }
}

/** Hears every change of the clinic's timezone — for `useSyncExternalStore`; returns the unsubscribe. */
export function subscribeAppTimeZone(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
