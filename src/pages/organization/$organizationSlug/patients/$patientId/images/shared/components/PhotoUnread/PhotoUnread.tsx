import { useTranslation } from 'react-i18next';

import { RecordDrawerPending } from '@/shared/components/RecordDrawer/index.ts';
import { isNotFound } from '@/shared/errors/HttpError.ts';
import { loadFailureOf } from '@/shared/errors/load-failure.ts';
import type { usePatientPhoto } from '@/shared/hooks/usePatientPhotos/index.ts';

import {
  PATIENT_PHOTOS_KEYS,
  PATIENT_PHOTOS_NS,
} from '../../../../shared/patient-photos.constants.ts';

/** Props of {@link PhotoUnread}. */
export interface PhotoUnreadProps {
  /** The photo's own read (`usePatientPhoto`). */
  read: ReturnType<typeof usePatientPhoto>;
  /** The drawer it stands in for; "Photo" for the viewer. */
  title?: string;
  testId: string;
  onClose: () => void;
}

/**
 * The photo the URL names could not be read: the drawer's shell says why, with "Try again", and
 * stays while it is read again. Nothing for a photo on its way for the first time, one that is
 * read, or one that is not there (`useMissingPhoto` leaves for the section).
 */
export function PhotoUnread({ read, title, testId, onClose }: PhotoUnreadProps) {
  const { t } = useTranslation(PATIENT_PHOTOS_NS);
  const record = t(PATIENT_PHOTOS_KEYS.viewer.notFoundRecord);
  if (read.data || read.errorUpdateCount === 0 || isNotFound(read.error)) return null;
  return (
    <RecordDrawerPending
      open
      onClose={onClose}
      title={title ?? record}
      recordLabel={record}
      content={{ fieldCount: 6 }}
      failure={
        read.isError
          ? loadFailureOf({
              error: read.error,
              onRetry: () => void read.refetch(),
              isRetrying: read.isFetching,
            })
          : null
      }
      testId={testId}
    />
  );
}
