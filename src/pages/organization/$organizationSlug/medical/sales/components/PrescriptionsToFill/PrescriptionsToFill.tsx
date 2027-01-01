import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { displayId } from '@/shared/api/app/app-display-id.ts';
import { Picker, type PickerOption } from '@/shared/components/Picker/index.ts';
import { RoomViewAction } from '@/shared/components/RoomToolbar/index.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';
import { Pill } from '@/shared/icons/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

import {
  MEDICAL_KEYS,
  MEDICAL_NS,
  MEDICAL_TABLE_IDS,
} from '../../../medical.constants.ts';
import { useMedicalDates } from '../../../shared/components/MedicalCells/medical-dates.ts';
import { usePrescriptionsToFill } from '../../../shared/hooks/useMedicalFlows/index.ts';
import {
  listPrescriptionsToFill,
  medicalQueryKeys,
} from '../../../shared/medical-api.ts';
import type { PrescriptionToFill } from '../../../shared/medical-contracts.ts';
import {
  MEDICAL_DRAWER_KEYS,
  MEDICAL_DRAWER_TEST_IDS,
  MEDICAL_DRAWERS_NS,
} from '../../../shared/medical-drawers.constants.ts';

/** Props of {@link PrescriptionsToFill}. */
export interface PrescriptionsToFillProps {
  /** A prescription picked: New sale opens on it. */
  onPick: (prescription: PrescriptionToFill) => void;
}

/**
 * "Prescriptions to fill" (KICKOFF §6.7 Popups; `medical.md:417–431`): Sales'
 * view action with Status All — a 340px list under the button (a bottom sheet
 * on a phone) of the approved prescriptions no sale has filled, newest first
 * (`GET /app/patient-prescriptions?status=approved&is_filled=false`, MD29): the
 * patient, "Rx #500 · 17 Sep · Flubolt 400, Clonix-B Lotion". The button and the
 * search row count every one waiting (the search row where the button is its
 * icon alone — a phone); the list reads 50 at a time as it scrolls and searches
 * the server by patient name, mobile or Rx number, so none is out of reach. Picking
 * one opens New sale on it — its patient and the prescription. Hidden while
 * every prescription is filled.
 */
export function PrescriptionsToFill({ onPick }: PrescriptionsToFillProps) {
  const { t } = useTranslation(MEDICAL_NS);
  const { t: tDrawer } = useTranslation(MEDICAL_DRAWERS_NS);
  const { formatNumber } = useLocaleFormat();
  const dates = useMedicalDates();
  const organizationId = useOrganizationId();
  const firstPage = usePrescriptionsToFill().data;
  // An older server without the count: the first page is what is known, and
  // while more pages follow it is a floor ("20+"), never told as all of them.
  const count = firstPage?.total ?? firstPage?.rows.length ?? 0;
  if (!firstPage || (count === 0 && firstPage.rows.length === 0)) return null;
  const atLeast = firstPage.total == null && firstPage.next != null;
  const number = `${formatNumber(count)}${atLeast ? '+' : ''}`;
  const label = t(MEDICAL_KEYS.viewActions.prescriptions, { count, number });
  const optionOf = (rx: PrescriptionToFill): PickerOption<PrescriptionToFill> => ({
    key: rx.id,
    label: rx.patientName,
    sub: tDrawer(MEDICAL_DRAWER_KEYS.prescriptions.sub, {
      rx: displayId.prescription(rx.seq),
      date: isolateText(dates.day(rx.date)),
      medicines: rx.medicines.join(', '),
    }),
    leading: { kind: 'icon', icon: Pill },
    tone: 'blush',
    data: rx,
  });
  return (
    <Picker<PrescriptionToFill>
      menu
      searchable
      label={label}
      searchPlaceholder={tDrawer(MEDICAL_DRAWER_KEYS.prescriptions.search, {
        count,
        number,
      })}
      value={null}
      loadOptionsKey={medicalQueryKeys.prescriptionsToFill(organizationId)}
      loadOptions={async (query, cursor) => {
        const page = await listPrescriptionsToFill({ q: query, after: cursor });
        return {
          rows: page.rows.map(optionOf),
          next: page.next,
          hasMore: page.next !== null,
        };
      }}
      onChange={(_id, option) => {
        if (option?.data) onPick(option.data);
      }}
      minWidth={340}
      testId={MEDICAL_DRAWER_TEST_IDS.prescriptions}
      className="flex flex-none"
      renderTrigger={() => (
        <RoomViewAction
          actionId="prescriptions"
          tableId={MEDICAL_TABLE_IDS.sales}
          icon={Pill}
          label={label}
        />
      )}
    />
  );
}
