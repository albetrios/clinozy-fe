import { useEffect, useMemo, useRef } from 'react';

import {
  desktopCategories,
  type Notification,
} from '@/shared/api/notification-contracts.ts';
import { useDesktopPermission } from '@/shared/hooks/useDesktopPermission/index.ts';
import {
  useLatestNotifications,
  useNotificationPreferences,
} from '@/shared/hooks/useNotifications/index.ts';
import { showDesktopNotification } from '@/shared/notifications/desktop.ts';
import {
  claimNotice,
  holdWhileLookedAt,
  isClinicLookedAt,
} from '@/shared/notifications/looked-at-lock.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

/** What was in the inbox when the watch began, and everything seen since. */
interface Watch {
  /** The newest notice at the start: nothing older than that is news. */
  since: string;
  seen: Set<string>;
}

/**
 * Shows a desktop message for each new notice of the open clinic (bug 42), while the app is open in
 * a tab the person is not looking at. Mount it once, in the app shell.
 *
 * It costs nothing until this browser may show messages and the person has Desktop on for a kind of
 * notice whose In-app is on too. Then it reads the newest notices every half minute, in the
 * background as well. "New" is measured from the first answer after it starts — on load, on another
 * clinic, on turning Desktop on — so an old notice is never announced; one that arrives while the
 * person looks counts as seen.
 *
 * @param options - `onOpen`: the person clicked a message; the window is in front again.
 */
export function useDesktopNotifications({
  onOpen,
}: {
  onOpen: (item: Notification) => void;
}): void {
  const organizationId = useOrganizationStore((s) => s.organizationId);
  const allowed = useDesktopPermission() === 'granted' && organizationId !== null;
  const { data: preferences } = useNotificationPreferences({ enabled: allowed });
  const categories = useMemo(
    () => (preferences ? desktopCategories(preferences) : []),
    [preferences],
  );
  const isWatching = allowed && categories.length > 0;
  const { data: latest, dataUpdatedAt } = useLatestNotifications({ enabled: isWatching });

  // A message outlives the render that raised it: its click runs what is current then.
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);
  const categoriesRef = useRef(categories);
  useEffect(() => {
    categoriesRef.current = categories;
  }, [categories]);

  const startedAtRef = useRef(0);
  const watchRef = useRef<Watch | null>(null);
  useEffect(() => {
    if (!(isWatching && organizationId)) return;
    startedAtRef.current = Date.now();
    watchRef.current = null;
    const letGo = holdWhileLookedAt(organizationId);
    return () => {
      watchRef.current = null;
      letGo();
    };
  }, [isWatching, organizationId]);

  useEffect(() => {
    // An answer kept from before the watch began would make what came in between look new.
    if (!(isWatching && organizationId && latest)) return;
    if (dataUpdatedAt < startedAtRef.current) return;
    const watch = watchRef.current;
    if (!watch) {
      watchRef.current = {
        since: latest[0]?.createdAt ?? '',
        seen: new Set(latest.map((item) => item.id)),
      };
      return;
    }
    // Finding out who is looking takes a moment: by then the watch may be over, or another clinic's,
    // or this kind of notice switched off.
    const isStillWanted = (item: Notification) =>
      watchRef.current === watch && categoriesRef.current.includes(item.category);
    // An older notice moves onto this page when a newer one is deleted: `since` keeps it quiet.
    const news = latest.filter(
      (item) => !watch.seen.has(item.id) && item.createdAt >= watch.since,
    );
    for (const item of latest) watch.seen.add(item.id);
    const due = news.filter((item) => !item.isRead && categories.includes(item.category));
    if (due.length === 0) return;
    void isClinicLookedAt(organizationId).then(async (isLookedAt) => {
      if (isLookedAt) return;
      // Oldest first, so the newest message ends up on top.
      for (const item of [...due].reverse()) {
        if (!isStillWanted(item)) continue;
        // Another tab of the clinic may have it on screen already, or had it dismissed.
        if (!(await claimNotice(item.id)) || !isStillWanted(item)) continue;
        showDesktopNotification({
          title: item.title,
          body: item.body,
          tag: item.id,
          onOpen: () => onOpenRef.current(item),
        });
      }
    });
  }, [isWatching, organizationId, latest, dataUpdatedAt, categories]);
}
