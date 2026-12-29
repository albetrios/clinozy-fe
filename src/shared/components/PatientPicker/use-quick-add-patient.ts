import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import type { PatientRecord } from '@/shared/api/app/patients-contracts.ts';
import { defaultBranchId } from '@/shared/app/app-branch.ts';
import { toAppPhone } from '@/shared/app/app-phone.ts';
import {
  CONTACT_QUICK_PICK_KEYS,
  CONTACT_QUICK_PICK_NS,
  findQuickAddMobile,
  type QuickAddDraft,
  type QuickAddQuestion,
} from '@/shared/components/ContactQuickPick/index.ts';
import {
  PATIENT_DRAWER_KEYS,
  PATIENT_DRAWER_NS,
} from '@/shared/components/PatientDrawer/patient-drawer.constants.ts';
import {
  emptyPatientForm,
  patientInputOf,
} from '@/shared/components/PatientDrawer/patient-form.ts';
import { useRemovedFile } from '@/shared/components/PatientDrawer/use-removed-file.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { useCreatePatient } from '@/shared/hooks/usePatients/index.ts';
import { usePreferences } from '@/shared/hooks/usePreferences/index.ts';
import { notify } from '@/shared/notify/index.ts';

import type { PatientPick } from './patient-pick.ts';

const K = CONTACT_QUICK_PICK_KEYS.patient;
const REMOVED = PATIENT_DRAWER_KEYS.removedFile;

/** A patient's record as the field takes it. */
const pickOfRecord = ({ id, contactId, name, phone }: PatientRecord): PatientPick => ({
  id,
  contactId,
  name,
  phone,
});

/**
 * The patient field's quick add (change-contact-quick-pick D23): a patient file from a name and a
 * mobile, as New patient would open it (New, Aesthetic, the header's branch). The mobile is
 * looked up first (`GET /app/contacts?phone=`, the patient drawer's duplicate check): a patient
 * on it already is picked ("… is already a patient · picked"); someone the clinic knows without
 * a file gets one on their own record — asked first when theirs was deleted: "Reopen file" (for
 * who may delete patients), or a new one, which keeps the sessions they bought; anyone else is a
 * new person (`POST /app/patients`). The patient goes to `onPick`. A failure says why and
 * rejects, so the quick add stays open with what was typed.
 */
export function useQuickAddPatient(
  onPick: (patient: PatientPick) => void,
): (draft: QuickAddDraft) => Promise<QuickAddQuestion | undefined> {
  const { t } = useTranslation(CONTACT_QUICK_PICK_NS);
  const { t: tDrawer } = useTranslation(PATIENT_DRAWER_NS);
  const create = useCreatePatient();
  const removedFile = useRemovedFile();
  const { openBranches } = useBranches();
  const { preferences } = usePreferences();
  return async ({ name, phone }) => {
    const mobile = toAppPhone(phone);
    const known = await findQuickAddMobile(mobile);
    if (known?.patientId) {
      notify.info(t(K.existing, isolateValues({ name: known.name })));
      onPick({
        id: known.patientId,
        contactId: known.id,
        name: known.name,
        phone: known.primaryPhone,
      });
      return undefined;
    }
    const fields = patientInputOf(
      emptyPatientForm({ name, phone: mobile ?? undefined }),
      {
        defaultBranchId: defaultBranchId(openBranches, preferences.branchFilter),
      },
    );
    const register = async () => {
      const patient = await create.mutateAsync({
        fields,
        person: known ? { contactId: known.id } : 'new',
      });
      notify.success(t(K.added, isolateValues({ name: patient.name })));
      onPick(pickOfRecord(patient));
    };
    const removedId = known?.removedPatientId;
    if (!(known && removedId)) {
      await register();
      return undefined;
    }
    const reopen = async () => {
      const patient = await removedFile.restore.mutateAsync(removedId);
      removedFile.announce(patient);
      onPick(pickOfRecord(patient));
    };
    return {
      text: removedFile.sentence(known),
      answers: [
        ...(removedFile.canReopen
          ? [{ id: 'reopen', label: tDrawer(REMOVED.reopen), run: reopen }]
          : []),
        { id: 'new-file', label: tDrawer(REMOVED.newFile), run: register },
      ],
    };
  };
}
