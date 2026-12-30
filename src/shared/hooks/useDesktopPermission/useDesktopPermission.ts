import { useSyncExternalStore } from 'react';

import {
  type DesktopPermission,
  getDesktopPermission,
  subscribeDesktopPermission,
} from '@/shared/notifications/desktop.ts';

/** What this browser allows desktop messages, live: it follows an answer to the browser's prompt. */
export function useDesktopPermission(): DesktopPermission {
  return useSyncExternalStore(
    subscribeDesktopPermission,
    getDesktopPermission,
    () => 'unsupported',
  );
}
