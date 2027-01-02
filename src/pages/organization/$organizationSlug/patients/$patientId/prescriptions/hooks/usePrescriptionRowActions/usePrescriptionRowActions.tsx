import { useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import {
  organizationPrescription,
  organizationPrescriptionEdit,
} from '@/lib/routes/patient-file-builders.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import { patientFileQueryKeys } from '@/shared/api/app/patient-file-api.ts';
import type { PatientFile } from '@/shared/api/app/patient-file-contracts.ts';
import {
  type PrescriptionRecord,
  rxRepeatedItems,
} from '@/shared/api/app/prescriptions-contracts.ts';
import { appCommandNavigation } from '@/shared/app/app-command-targets.ts';
import type { DataTableRowAction } from '@/shared/components/DataTableRowActions/index.ts';
import { useAppNavigate } from '@/shared/hooks/useAppNavigate/index.ts';
import {
  askRemovedRxMedicines,
  useCreatePrescription,
  useFindRemovedRxMedicines,
  useLoadRxFollowUp,
  useLoadRxStore,
  usePrescriptionAccess,
} from '@/shared/hooks/usePrescriptions/index.ts';
import { useSingleFlight } from '@/shared/hooks/useSingleFlight/index.ts';
import { Copy, Eye, PenLine, Printer, Receipt, Trash } from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

import {
  PATIENT_TABLE_KEYS,
  PATIENT_TABLE_NS,
} from '../../../shared/components/PatientSectionTable/index.ts';
import { useRxAllergyCheck } from '../../../shared/hooks/useRxAllergyCheck/index.ts';
import { usePatientFileContext } from '../../../shared/patient-file-context.ts';
import type { PrescriptionDrawerAccess } from '../../components/PrescriptionDrawer/index.ts';
import {
  rxStoreIdsOf,
  withRemovedMedicinesOutside,
} from '../../components/PrescriptionDrawer/rx-form.ts';
import { useRxPrint } from '../../components/RxPrintPreview/index.ts';

const keys = PATIENT_TABLE_KEYS;

/**
 * A prescription row's actions (KICKOFF §6.6 Section tables; H:4753):
 * "Print" (an approved one's A4 sheet straight to the printer — the browser's, §6 #26; bug 70),
 * "Preview" (`prescriptions/$prescriptionId`), "Copy prescription" (today's
 * copy, a new draft — "Prescription copied", or which medicine matches an allergy), "Sell medicines" (an approved
 * one: the sale drawer with the Rx, keeping the section behind it), and on a
 * draft "Edit" and "Delete" — each behind its gate (the section reads the
 * member's access once). An approved prescription is final (Q19): no Edit, no
 * Delete.
 */
export function usePrescriptionRowActions({
  writes,
  approves,
  deletes,
  sells,
  onDelete,
}: PrescriptionDrawerAccess & {
  /** Opens "Delete this prescription?". */
  onDelete: (prescription: PrescriptionRecord) => void;
}): (prescription: PrescriptionRecord) => DataTableRowAction[] {
  const { t } = useTranslation(PATIENT_TABLE_NS);
  const navigate = useAppNavigate();
  const { organizationSlug = '', patientId = '' } = useParams({ strict: false });
  const create = useCreatePrescription();
  const once = useSingleFlight();
  const print = useRxPrint();
  const checkAllergies = useRxAllergyCheck();
  const { readsMedicines } = usePrescriptionAccess();
  const loadStore = useLoadRxStore();
  const findRemoved = useFindRemovedRxMedicines();
  const { patientId: filePatientId, file } = usePatientFileContext();
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const loadFollowUp = useLoadRxFollowUp();

  /**
   * The copied lines, a medicine the store has removed since made outside (bug 97) — its name,
   * dose and remarks kept. The store's read (a copy up to 5 minutes old) only names the suspects:
   * each is asked of the server now ({@link askRemovedRxMedicines}, the drawer's way too), and only
   * its "not found" unlinks the line, so a medicine added
   * after the read stays linked. Unread — no right, no answer, a read cut short — every line goes as
   * written.
   */
  const copiedItems = async (prescription: PrescriptionRecord) => {
    const items = rxRepeatedItems(prescription.items);
    if (!readsMedicines) return items;
    const store = await loadStore().catch(() => undefined);
    const { asked, removed } = askRemovedRxMedicines({
      lines: items,
      storeIds: rxStoreIdsOf(store?.medicines, {
        isRead: store !== undefined,
        isWhole: store?.isWhole ?? false,
      }),
      findRemoved,
    });
    if (asked.length === 0) return items;
    return [...withRemovedMedicinesOutside(items, await removed)];
  };

  // Today's copy of the lines and notes, a draft. A follow-up belongs to its own visit: never the
  // old one's date — a new one's: the first visit booked after today, the bookings asked of the
  // server now, else the file's follow-up (bug 190), the file as the cache holds it now, else the
  // one on screen — as the visit flow's kit reads it; a read that fails or takes too long falls
  // back. A copied medicine that matches an allergy is said: the draft is approved in the
  // drawer, which holds it.
  const copy = (prescription: PrescriptionRecord) =>
    void once(prescription.id, async () => {
      const today = appToday();
      const now =
        queryClient.getQueryData<PatientFile>(
          patientFileQueryKeys.detail(organizationId, filePatientId),
        ) ?? file;
      await create.mutateAsync({
        patientId: prescription.patientId,
        fields: {
          doctorId: prescription.doctorId,
          date: today,
          items: await copiedItems(prescription),
          advice: prescription.advice,
          labReport: prescription.labReport,
          procedureToday: prescription.procedureToday,
          followUpDate: await loadFollowUp({ after: today, file: now }),
        },
      });
      const check = await checkAllergies(prescription.items);
      if (check.state === 'clear') notify.success(t(keys.prescriptions.copied));
      else if (check.state === 'unread') {
        notify.warning(t(keys.prescriptions.copiedUnchecked));
      } else {
        const { medicineName, allergies } = check.match;
        notify.warning(
          t(
            keys.prescriptions.copiedAllergy,
            isolateValues({ medicine: medicineName, allergies: allergies.join(', ') }),
          ),
        );
      }
    });

  return (prescription) => {
    const draft = prescription.status === 'draft';
    const actions: DataTableRowAction[] = [];
    if (!draft) {
      actions.push({
        id: 'print',
        label: t(keys.actions.print),
        icon: Printer,
        onSelect: () => void print(prescription),
      });
    }
    actions.push({
      id: 'preview',
      label: t(keys.actions.preview),
      icon: Eye,
      onSelect: () =>
        void navigate(
          organizationPrescription(organizationSlug, patientId, prescription.id),
        ),
    });
    if (writes) {
      actions.push({
        id: 'copy',
        label: t(keys.actions.copyRx),
        icon: Copy,
        onSelect: () => copy(prescription),
      });
    }
    if (sells && !draft) {
      actions.push({
        id: 'sell',
        label: t(keys.actions.sell),
        icon: Receipt,
        onSelect: () =>
          void navigate(
            appCommandNavigation('newSale', {
              organizationSlug,
              referrer: `patients/${patientId}/prescriptions`,
              // New sale reads the prescription among its patient's (`customer`).
              search: { prescription: prescription.id, customer: prescription.patientId },
            }),
          ),
      });
    }
    if (approves && draft) {
      actions.push({
        id: 'edit',
        label: t(keys.actions.edit),
        icon: PenLine,
        onSelect: () =>
          void navigate(
            organizationPrescriptionEdit(organizationSlug, patientId, prescription.id),
          ),
      });
    }
    if (deletes && draft) {
      actions.push({
        id: 'delete',
        label: t(keys.actions.delete),
        icon: Trash,
        destructive: true,
        onSelect: () => onDelete(prescription),
      });
    }
    return actions;
  };
}
