import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import { displayId } from '@/shared/api/app/app-display-id.ts';
import type { ContactProfile } from '@/shared/api/app/contacts-contracts.ts';
import type { PatientRecord } from '@/shared/api/app/patients-contracts.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useRestorePatient } from '@/shared/hooks/usePatients/index.ts';
import { notify } from '@/shared/notify/index.ts';

import { PATIENT_DRAWER_KEYS, PATIENT_DRAWER_NS } from './patient-drawer.constants.ts';

const K = PATIENT_DRAWER_KEYS.removedFile;

/** A person whose patient file was deleted, as the sentence names them. */
type RemovedFilePerson = Pick<ContactProfile, 'removedPatientNumber'> & { name: string };

/**
 * A person's deleted patient file, wherever a new one is about to be made — New patient and the
 * patient field's quick add: the sentence about it, whether this member may bring it back
 * (`patient:delete`), the write and its toast. Until the member's codes have answered, the
 * sentence says neither.
 */
export function useRemovedFile() {
  const { t } = useTranslation(PATIENT_DRAWER_NS);
  const access = useAppAccess();
  const restore = useRestorePatient();
  const canReopen = access.isResolved && access.can('patients', 'delete');
  const mustAsk = access.isResolved && !canReopen;
  return {
    canReopen,
    restore,
    /** "Kavya Trivedi had patient file #2, which was deleted · a new file keeps …". */
    sentence: ({ name, removedPatientNumber: number }: RemovedFilePerson) =>
      t(
        mustAsk ? K.askToReopen : K.deleted,
        isolateValues({ name, id: number === null ? '' : displayId.patient(number) }),
      ),
    /** "Patient #2 reopened". */
    announce: (patient: PatientRecord) =>
      notify.success(
        t(K.reopened, isolateValues({ id: displayId.patient(patient.seq) })),
      ),
  };
}
