import { useLocation, useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { APP_MODULES } from '@/core/config/app-modules.ts';
import { isModuleEnabled } from '@/core/security/gates/require-module.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { APP_SECTION_ROUTES } from '@/shared/app/app-home.ts';
import { appSectionForPath, appSectionLanding } from '@/shared/app/app-sections.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { notify } from '@/shared/notify/index.ts';

/**
 * Off a room the access in force can't view (KICKOFF §6.12 View-as; Q-U11):
 * the org layout takes the member to the first room they can view, in nav
 * order after Today — Users → Leads for a Doctor previewed from Roles &
 * access, and the same on "Exit preview" when their own access can't view
 * the room they are on. A viewable room, a path outside the rooms and an
 * unresolved access stay put; a room whose module the deployment turns off is
 * never a destination. The URL is replaced, so Back doesn't return to it,
 * and the hash (an open Settings modal) rides along. Someone who came to the room themselves —
 * a saved or shared link — is told why they are elsewhere: "This page isn’t open to your role".
 * A change of access under a room they were in (a preview) moves them without a word.
 */
export function useRoomLanding(): void {
  const { isResolved, viewableSections } = useAppAccess();
  const pathname = useLocation({ select: (location) => location.pathname });
  const { organizationSlug = '' } = useParams({ strict: false });
  const { t } = useTranslation(ERRORS_NS);
  const navigate = useNavigate();
  const section = appSectionForPath(pathname);
  const landing =
    isResolved && section !== null && !viewableSections.includes(section)
      ? appSectionLanding(
          section,
          viewableSections.filter((open) => isModuleEnabled(APP_MODULES[open])),
        )
      : null;

  /** The last room the member could view: leaving it is the access's doing, not a link's. */
  const viewed = useRef<string | null>(null);
  const viewable = isResolved && section !== null && landing === null;

  useEffect(() => {
    if (viewable) viewed.current = section;
  }, [viewable, section]);

  useEffect(() => {
    if (!(landing && organizationSlug)) return;
    if (viewed.current !== section) {
      notify.info(t(ERRORS_KEYS.route.forbiddenTitle), { id: 'room-not-open' });
    }
    void navigate({
      to: APP_SECTION_ROUTES[landing],
      params: { organizationSlug },
      // The Settings modal is the hash's: it stays open over the new room.
      hash: true,
      replace: true,
    });
  }, [landing, navigate, organizationSlug, section, t]);
}
