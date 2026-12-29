import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { PUBLIC_ID } from '@/lib/routes/search-params.ts';
import { isNotFound } from '@/shared/errors/HttpError.ts';
import { notify } from '@/shared/notify/index.ts';

import {
  PATIENT_PHOTOS_KEYS,
  PATIENT_PHOTOS_NS,
} from '../../../../shared/patient-photos.constants.ts';

/**
 * The photo the URL names is not there (`error`, null while it reads or once it has): a 404 —
 * deleted, unknown, or in an album the member can't open — or an id no photo can have (a cut or
 * mistyped link, never asked for) says "Photo not found · it may have been deleted" (`S:115`),
 * once, then `onLeave` (back to the Photos section). Any other failure is `PhotoUnread`'s.
 */
export function useMissingPhoto(
  imageId: string,
  error: unknown,
  onLeave: () => void,
): void {
  const { t } = useTranslation([PATIENT_PHOTOS_NS, ERRORS_NS]);
  const told = useRef(false);
  const malformed = !PUBLIC_ID.test(imageId);
  const missing = malformed || isNotFound(error);
  useEffect(() => {
    if (!missing || told.current) return;
    told.current = true;
    notify.info(
      t(ERRORS_KEYS.route.recordNotFound, {
        ns: ERRORS_NS,
        record: t(PATIENT_PHOTOS_KEYS.viewer.notFoundRecord),
      }),
    );
    onLeave();
  }, [missing, onLeave, t]);
}
