import { useTranslation } from 'react-i18next';

import { fetchPatient, patientQueryKeys } from '@/shared/api/app/patients-api.ts';
import {
  PATIENT_DRAWER_KEYS,
  PATIENT_DRAWER_NS,
  PATIENT_DRAWER_TEST_ID,
  PatientDrawer,
} from '@/shared/components/PatientDrawer/index.ts';
import {
  PERSON_CARD_KEYS,
  PERSON_CARD_NS,
} from '@/shared/components/PersonCard/index.ts';
import { RecordDrawerPending } from '@/shared/components/RecordDrawer/index.ts';
import { useCrossRoomDialog } from '@/shared/hooks/useCrossRoomDialog/index.ts';
import { useDialogRouteRecord } from '@/shared/hooks/useDialogRouteRecord/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

const nowhere = () => undefined;

/**
 * Edit patient over the Patients list (bug 68; A-P1): the list's pencil names the list as `from`,
 * and the app's cross-room host renders this over it — the list stays mounted, its filters, pages
 * and scroll as they were, and Save, Cancel, Esc, × and Delete all come back to it. The same form
 * from inside the file is `$patientId/edit/`, over the file's section.
 */
export function PatientEditOverList() {
  const { t } = useTranslation([PATIENT_DRAWER_NS, PERSON_CARD_NS]);
  const dialog = useCrossRoomDialog();
  const close = dialog?.close ?? nowhere;
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const { record, isOpen, failure } = useDialogRouteRecord({
    id: dialog?.params.patientId,
    queryKey: (id) => patientQueryKeys.detail(organizationId, id),
    fetchRecord: fetchPatient,
    recordLabel: t(PERSON_CARD_KEYS.kind.patient),
    onMissing: close,
  });
  if (!isOpen) return null;
  if (!record) {
    return (
      <RecordDrawerPending
        open
        onClose={close}
        title={t(PATIENT_DRAWER_KEYS.title.edit)}
        recordLabel={t(PERSON_CARD_KEYS.kind.patient)}
        failure={failure}
        testId={PATIENT_DRAWER_TEST_ID}
      />
    );
  }
  return (
    <PatientDrawer
      mode="edit"
      open
      patient={record}
      onClose={close}
      onSaved={close}
      onDeleted={close}
    />
  );
}
