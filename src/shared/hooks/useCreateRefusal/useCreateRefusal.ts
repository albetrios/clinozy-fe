import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { useRightLostNotice } from '@/shared/hooks/useRightLostNotice/index.ts';
import { notify } from '@/shared/notify/index.ts';

/** Options of {@link useCreateRefusal}. */
export interface CreateRefusalOptions {
  /** The path of the form the URL opens; null while it opens none. */
  path: string | null;
  /** Whether the member may open it; undefined while their access is not known. */
  allowed: boolean | undefined;
  /** Back to the page behind the form. */
  close: () => void;
  /** Default `true`. `false` where the form says itself, in its own words, that the right is gone. */
  saysLost?: boolean;
}

/**
 * Whether a form the URL opens is refused. A member who follows its link without the right goes
 * back with the permission toast, once per link. One who loses the right with the form already
 * open keeps it, with everything typed there, and is told it can no longer be saved: the server
 * refuses the save.
 */
export function useCreateRefusal({
  path,
  allowed,
  close,
  saysLost = true,
}: CreateRefusalOptions): boolean {
  const { t } = useTranslation(ERRORS_NS);
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  if (path === null && openedAt !== null) setOpenedAt(null);
  if (path !== null && allowed && openedAt !== path) setOpenedAt(path);
  const isOpen = path !== null && openedAt === path;
  const refused = path !== null && allowed === false && !isOpen;

  const refusedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!refused || refusedFor.current === path) return;
    refusedFor.current = path;
    notify.info(t(ERRORS_KEYS.api.http403));
    close();
  }, [refused, path, close, t]);

  useRightLostNotice(
    isOpen && saysLost ? allowed : undefined,
    t(ERRORS_KEYS.route.rightLost),
  );
  return refused;
}
