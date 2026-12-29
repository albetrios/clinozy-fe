import { useState } from 'react';

import {
  type DialogRouteRecord,
  useDialogRouteRecord,
} from '@/shared/hooks/useDialogRouteRecord/index.ts';

/** A dialog route's record, and whether its drawer stands in for it. */
export interface PatientFileRecord<T> extends DialogRouteRecord<T> {
  /**
   * The record's read has failed and it is not here yet: the drawer shows `failure`, and stays —
   * its skeleton — while "Try again" reads it. A record on its way for the first time opens
   * straight into its own drawer instead.
   */
  isUnread: boolean;
}

/**
 * The record a patient-file dialog route names (`useDialogRouteRecord`), for the drawers that
 * open only once their record is here: a read that fails is a drawer too, never a press that
 * opens nothing.
 */
export function usePatientFileRecord<T>(
  options: Parameters<typeof useDialogRouteRecord<T>>[0],
): PatientFileRecord<T> {
  const record = useDialogRouteRecord(options);
  const [failedId, setFailedId] = useState<string | null>(null);
  const id = options.id ?? null;
  if (record.failure && failedId !== id) setFailedId(id);
  return {
    ...record,
    isUnread:
      record.isOpen &&
      record.record === undefined &&
      (record.failure !== null || failedId === id),
  };
}
