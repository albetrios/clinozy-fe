import { useQueryClient } from '@tanstack/react-query';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';

import { appToday } from '@/shared/api/app/app-time.ts';
import {
  APP_TIME_ZONE,
  getAppTimeZone,
  notifyAppTimeZone,
  rememberAppTimeZone,
  rememberedAppTimeZone,
  setAppTimeZone,
  subscribeAppTimeZone,
} from '@/shared/api/app/app-time-zone.ts';
import { reportError } from '@/shared/errors/errorHandler.ts';
import { useClinicProfile } from '@/shared/hooks/useClinicProfile/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

/** Zones already reported as unknown — each once per page, however often the profile is read. */
const reportedUnknownZones = new Set<string>();

/** A clinic zone the runtime cannot read keeps the clock where it is — and is reported, once. */
function reportUnknownTimeZone(timeZone: string): void {
  if (reportedUnknownZones.has(timeZone)) return;
  reportedUnknownZones.add(timeZone);
  reportError(new Error('The clinic timezone is not one this browser knows'), {
    timezone: timeZone,
  });
}

/** The clinic's remembered zone, put in force quietly — the layout is rendering. */
function applyRememberedZone(organizationId: string | null): void {
  const remembered = organizationId ? rememberedAppTimeZone(organizationId) : null;
  // No zone remembered: keep the one in force (a clinic switch never falls back to India).
  if (remembered) setAppTimeZone(remembered, { notify: false });
}

/** An organization's public id, as the clinic reads carry it in their keys (`org_…`). */
const isOrganizationId = (part: unknown): part is string =>
  typeof part === 'string' && part.startsWith('org_');

/**
 * Every read of this clinic keyed on a day — all under `['app']` but the profile itself — reads
 * again. A read of another clinic (its key carries another organization) is left alone.
 */
const readsADay = (queryKey: readonly unknown[], organizationId: string) =>
  queryKey[0] === 'app' &&
  queryKey[1] !== 'clinic' &&
  queryKey.filter(isOrganizationId).every((part) => part === organizationId);

/**
 * Puts the clinic's own timezone (Settings › Clinic › Timezone, `GET /tenancy/organization`) in
 * force for the clinic clock — now, today and a passed start read in it, for every member whatever
 * their role or the zone of their laptop. Mounted once, by the organization layout.
 *
 * - The zone this device last read for the clinic is in force before the rooms render (first
 *   paint, a clinic switch); while a clinic's profile loads the zone in force is kept — never a
 *   fallback to {@link APP_TIME_ZONE}.
 * - The profile's zone then applies and is remembered; a zone changed in Settings applies as soon
 *   as the profile is read again, with no reload, and every clinic read (`['app', …]`) is fetched
 *   again, so a list keyed on the old day reads the new one.
 * - A zone the browser does not know keeps the clock where it is, and is reported once.
 * - Leaving the clinic area puts the default back.
 */
export function useClinicTimeZone(): void {
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const queryClient = useQueryClient();
  const profileZone = useClinicProfile().data?.timezone;

  // Before the rooms render: on mount, and on a switch to another clinic (derived state).
  const [appliedFor, setAppliedFor] = useState(() => {
    applyRememberedZone(organizationId);
    return organizationId;
  });
  if (appliedFor !== organizationId) {
    applyRememberedZone(organizationId);
    setAppliedFor(organizationId);
  }
  // On (re)mount and a clinic switch, before the paint: the remembered zone again — a StrictMode
  // remount runs the cleanup below first — and a subscriber that did not render hears of it.
  useLayoutEffect(() => {
    applyRememberedZone(appliedFor);
    notifyAppTimeZone();
  }, [appliedFor]);
  // Leaving the clinic area puts the default back.
  useLayoutEffect(
    () => () => {
      setAppTimeZone(APP_TIME_ZONE);
    },
    [],
  );

  useEffect(() => {
    if (profileZone === undefined || organizationId === null) return;
    const before = getAppTimeZone();
    if (!setAppTimeZone(profileZone)) {
      reportUnknownTimeZone(profileZone);
      return;
    }
    rememberAppTimeZone(organizationId, profileZone);
    if (before !== profileZone) {
      void queryClient.invalidateQueries({
        predicate: (query) => readsADay(query.queryKey, organizationId),
      });
    }
  }, [organizationId, profileZone, queryClient]);
}

/**
 * The clinic's timezone in force, re-rendering its reader when it changes — what a memoised clock
 * (`useAppClock`) or a remembered "today" keys on so now and today move with a zone changed in
 * Settings.
 */
export function useAppTimeZone(): string {
  return useSyncExternalStore(subscribeAppTimeZone, getAppTimeZone, getAppTimeZone);
}

/**
 * Today's clinic-local date (`YYYY-MM-DD`), read when the reader mounts and again when the
 * clinic's timezone changes — for a form or drawer that keeps one "today" while it is open.
 */
export function useAppToday(): string {
  const timeZone = useAppTimeZone();
  return useMemo(() => appToday(new Date(), timeZone), [timeZone]);
}
