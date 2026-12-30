import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { displayId } from '@/shared/api/app/app-display-id.ts';
import { PrintPreview } from '@/shared/components/PrintPreview/index.ts';

import { RX_KEYS, RX_NS, RX_TEST_IDS } from '../../prescriptions.constants.ts';
import { type RxPrintable, type RxSheet, rxSheetElement } from './use-rx-sheet.tsx';

/** Props of {@link RxPrintPreview}. */
export interface RxPrintPreviewProps {
  prescription: RxPrintable;
  /** The patient, doctor, clinic and branch the sheet prints. */
  sheet: RxSheet;
  onClose: () => void;
}

/**
 * The prescription viewer — `prescriptions/$prescriptionId/` (`S:36`; KICKOFF
 * §6.6 Print preview; `patient-file.md:301–315`): the shared print preview
 * (820px, "Print preview · Prescription #500", Close and "Print / Save PDF")
 * holding the prescription's A4 sheet as it was read — the browser prints it;
 * there is no server PDF and no share (§6 #26). A draft is looked at, not printed (bug 70): no
 * Print button, "· Draft" in the title, and DRAFT on the sheet itself for the browser's own Print.
 */
export function RxPrintPreview({ prescription, sheet, onClose }: RxPrintPreviewProps) {
  const { t } = useTranslation(RX_NS);
  const approved = prescription.status === 'approved';
  const title = t(RX_KEYS.preview, {
    number: isolateText(displayId.prescription(prescription.seq), 'ltr'),
  });
  return (
    <PrintPreview
      title={approved ? title : `${title} · ${t(RX_KEYS.status.draft)}`}
      printable={approved}
      sheet={rxSheetElement(prescription, sheet)}
      onClose={onClose}
      testId={RX_TEST_IDS.preview}
    />
  );
}
