import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type { Prescription, PrescriptionItem } from '@/shared/api/app/app-schema.ts';
import {
  appFixtures,
  clinicOrganization,
  resetAppFixtures,
} from '@/shared/api/app/fixtures/world.fixtures.ts';
import {
  prescriptionWire,
  toPrescriptionRecord,
} from '@/shared/api/app/prescriptions-contracts.ts';
import { PRINT_TEMPLATE_TEST_IDS } from '@/shared/components/PrintTemplate/print-template.constants.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

import { PrescriptionPrint, type PrescriptionPrintProps } from './PrescriptionPrint.tsx';

/** The fixture records behind one printed prescription, as a screen would pass them. */
function propsFor(
  seq: number,
  overrides: Partial<Prescription & PrescriptionPrintProps['prescription']> = {},
): PrescriptionPrintProps {
  const found = appFixtures.prescriptions.snapshot((row) => row.seq === seq)[0];
  if (!found) throw new Error(`Rx #${seq}`);
  const prescription = { status: 'approved' as const, ...found, ...overrides };
  const patient = appFixtures.patients.snapshot(
    (row) => row.id === prescription.patientId,
  )[0];
  const branch = appFixtures.branches.snapshot((row) => row.isMain)[0];
  if (!(patient && branch)) throw new Error(`records of Rx #${seq}`);
  return {
    prescription,
    patient,
    doctor:
      appFixtures.staff.snapshot((row) => row.id === prescription.doctorId)[0] ?? null,
    organization: clinicOrganization(),
    branch,
  };
}

const line = (overrides: Partial<PrescriptionItem>): PrescriptionItem => ({
  medicineId: null,
  medicineName: 'Tretinoin 0.025% cream 20 g',
  doseMorning: 0,
  doseAfternoon: 0,
  doseNight: 0,
  sos: false,
  meal: null,
  timing: null,
  timingText: null,
  bodyPart: null,
  bodyPartText: null,
  days: null,
  qty: 1,
  remarks: null,
  ...overrides,
});

const field = (label: string) => screen.getByText(label).nextElementSibling;

/** Each row of the medicines table as its cells' text. */
function tableRows() {
  return within(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.prescriptionItems))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
}

describe('PrescriptionPrint', () => {
  beforeEach(() => {
    // On the prototype's own day, so every seed carries the prototype's dates.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-27T06:30:00Z'));
    resetAppFixtures();
    useLocaleStore.setState({ formatLocale: 'en-IN' });
  });

  afterEach(() => {
    vi.useRealTimers();
    resetAppFixtures();
    useLocaleStore.setState({ formatLocale: 'en-US' });
  });

  it('says DRAFT on a draft — a banner, and a mark down the whole sheet (bug 70)', async () => {
    const { container } = render(
      <PrescriptionPrint {...propsFor(500, { status: 'draft' })} />,
    );
    const sheet = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.prescription);
    const banner = within(sheet).getByTestId(PRINT_TEMPLATE_TEST_IDS.prescriptionDraft);
    expect(banner).toHaveTextContent('DRAFT');
    expect(banner).toHaveTextContent('Not approved by a doctor yet');
    // Drawn with a border and dark words: a print without background colours keeps them.
    expect(banner).toHaveClass('border-foreground', 'text-foreground');
    // Black on paper even where the screen is dark; important, as the main utilities outrank a sheet.
    expect(banner).toHaveClass('print:border-[black]!', 'print:text-[black]!');
    expect(banner.className).not.toMatch(/\bbg-/);
    // The mark repeats, so any part of the sheet that prints carries the word.
    const mark = within(sheet).getByTestId(PRINT_TEMPLATE_TEST_IDS.draftMark);
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark).toHaveClass('print:text-[black]');
    expect(mark.textContent).toMatch(/^(DRAFT){3,}$/);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('prints an approved one without the word (bug 70)', () => {
    render(<PrescriptionPrint {...propsFor(500, { status: 'approved' })} />);
    const sheet = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.prescription);
    expect(sheet).not.toHaveTextContent(/draft/i);
    expect(
      within(sheet).queryByTestId(PRINT_TEMPLATE_TEST_IDS.draftMark),
    ).not.toBeInTheDocument();
  });

  it('prints the patient and the prescription details (H:457–468)', () => {
    render(<PrescriptionPrint {...propsFor(500)} />);
    expect(screen.getByText('Patient Information')).toBeInTheDocument();
    expect(field('Name:')).toHaveTextContent('Arpita Kachhadiya');
    expect(field('Patient ID:')).toHaveTextContent('PT-3499');
    // Born 17 Jul 1998: 28 on the prescription's day.
    expect(field('Age:')).toHaveTextContent('28 years');
    expect(screen.getByText('Prescription Details')).toBeInTheDocument();
    expect(field('Date:')).toHaveTextContent('17/09/2026');
    expect(field('Prescription #:')).toHaveTextContent('#500');
    expect(field('Doctor:')).toHaveTextContent('Dr. Drashti Moradiya');
  });

  it('prints each medicine with its dosage, when, where, quantity and remark (H:469–476)', () => {
    render(<PrescriptionPrint {...propsFor(500)} />);
    expect(screen.getByText('Medicines & Dosage')).toBeInTheDocument();
    expect(tableRows()).toEqual([
      ['Medicine', 'Dosage', 'When', 'Where', 'Qty.', 'Remark'],
      ['Flubolt 400', '0 - 0 - 1', 'After meal', '', '8', '1 sun, 1 thu'],
      ['Clonix-B Lotion', '', 'Morning & night', 'Scalp', '1', ''],
      ['Densyl-AD Shampoo', '', 'Thrice a week', '', '1', ''],
    ]);
  });

  it('marks a draft in the paper’s own language from an Arabic screen too (bugs 41, 70)', () => {
    useLocaleStore.setState({ locale: 'ar', formatLocale: 'ar-SA' });
    render(
      <div dir="rtl">
        <PrescriptionPrint {...propsFor(500, { status: 'draft' })} />
      </div>,
    );
    const mark = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.draftMark);
    expect(mark.textContent).toMatch(/^(DRAFT){3,}$/);
    expect(
      screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.prescriptionDraft),
    ).toHaveTextContent('DRAFTNot approved by a doctor yet');
    expect(mark.closest('[dir]')).toHaveAttribute('dir', 'ltr');
    useLocaleStore.setState({ locale: 'en' });
  });

  it('prints a dose left to right with the digits 0-9 from an Arabic screen', () => {
    useLocaleStore.setState({ locale: 'ar', formatLocale: 'ar-SA' });
    render(
      <div dir="rtl">
        <PrescriptionPrint
          {...propsFor(500, {
            items: [
              line({ doseMorning: 1, doseNight: 2, remarks: '٧ أيام' }),
              line({ doseMorning: 2, doseAfternoon: 1, qty: 10 }),
            ],
          })}
        />
      </div>,
    );
    const [, first, second] = tableRows();
    expect([first?.[1], second?.[1], second?.[4]]).toEqual([
      '1 - 0 - 2',
      '2 - 1 - 0',
      '10',
    ]);
    expect(screen.getByText('1 - 0 - 2')).toHaveAttribute('dir', 'ltr');
    // An old note stays in the language it was written in.
    expect(first?.[5]).toBe('٧ أيام');
    expect(field('Date:')).toHaveTextContent('17/09/2026');
    useLocaleStore.setState({ locale: 'en' });
  });

  it('spells out SOS, a meal with a timing, and a place of its own', () => {
    render(
      <PrescriptionPrint
        {...propsFor(500, {
          items: [
            line({
              doseMorning: 1,
              doseNight: 1,
              sos: true,
              meal: 'before',
              timing: 'night',
            }),
            line({
              bodyPart: 'other',
              bodyPartText: 'Under eyes',
              timingText: '10 days',
            }),
          ],
        })}
      />,
    );
    const [, first, second] = tableRows();
    expect(first?.slice(1, 4)).toEqual(['1 - 0 - 1 · SOS', 'Before meal · Night', '']);
    expect(second?.slice(1, 4)).toEqual(['', '10 days', 'Under eyes']);
  });

  it('lets SOS go under the doses, which stay on one line: the column holds one of the two', () => {
    render(
      <PrescriptionPrint
        {...propsFor(500, { items: [line({ doseNight: 1, sos: true })] })}
      />,
    );
    const daily = screen.getByText('0 - 0 - 1');
    expect(daily).toHaveClass('whitespace-nowrap');
    expect(daily.closest('td')).toHaveTextContent('0 - 0 - 1 · SOS');
    expect(daily.closest('td')).not.toHaveClass('whitespace-nowrap');
  });

  it('prints the notes, greyed where there are none (H:478–489)', () => {
    render(<PrescriptionPrint {...propsFor(497)} />);
    expect(screen.getByText('No lab reports')).toHaveClass('text-muted-foreground');
    expect(screen.getByText('Chemical peel')).not.toHaveClass('text-muted-foreground');
    expect(screen.getByText('Avoid sun 48h')).not.toHaveClass('text-muted-foreground');
  });

  it('says so when there is no advice or procedure, and prints no follow-up line without a date (bug 190)', () => {
    render(<PrescriptionPrint {...propsFor(500, { followUpDate: null })} />);
    expect(screen.getByText('No additional advice')).toHaveClass('text-muted-foreground');
    expect(screen.getByText('No procedures')).toHaveClass('text-muted-foreground');
    expect(screen.queryByText('Follow-up Date:')).not.toBeInTheDocument();
    expect(screen.queryByText('Follow-up Details')).not.toBeInTheDocument();
    expect(screen.queryByText('Not scheduled')).not.toBeInTheDocument();
    // No follow-up box at all: the signature's box stands alone in the sheet's last row, on its right.
    const signatureBox = screen.getByText("Doctor's Signature").parentElement;
    expect(signatureBox).toHaveClass('col-start-2');
    expect(signatureBox?.parentElement?.children).toHaveLength(1);
  });

  it('prints an approved prescription’s saved follow-up date like the sheet’s other dates (bug 190)', () => {
    render(
      <PrescriptionPrint
        {...propsFor(500, { status: 'approved', followUpDate: '2027-01-11' })}
      />,
    );
    expect(field('Follow-up Date:')).toHaveTextContent('11/01/2027');
    expect(field('Date:')).toHaveTextContent(/\d{2}\/\d{2}\/\d{4}/);
    // The follow-up's own box sits beside the signature's.
    const lastRow = screen.getByText("Doctor's Signature").parentElement?.parentElement;
    expect(lastRow?.children).toHaveLength(2);
    expect(lastRow?.firstElementChild).toHaveTextContent('Follow-up Details');
  });

  it('prints the follow-up date and leaves space for the signature (H:491–503)', () => {
    render(<PrescriptionPrint {...propsFor(500, { followUpDate: '2026-10-12' })} />);
    expect(field('Follow-up Date:')).toHaveTextContent('12/10/2026');
    expect(screen.getByText("Doctor's Signature")).toBeInTheDocument();
    expect(screen.getByText("Doctor's signature here")).toHaveClass(
      'text-muted-foreground',
    );
  });

  it("leaves age and doctor blank when they aren't known", () => {
    const props = propsFor(500);
    render(
      <PrescriptionPrint
        {...props}
        patient={{ ...props.patient, dateOfBirth: null }}
        doctor={null}
      />,
    );
    expect(field('Age:')).toHaveTextContent('—');
    expect(field('Doctor:')).toHaveTextContent('—');
  });

  it("prints the clinic's footer from the organization and the branch (H:510–511)", () => {
    render(<PrescriptionPrint {...propsFor(500)} />);
    const footer = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.footer);
    expect(footer).toHaveTextContent(
      'Thank you for choosing Cresence Skin for your skin care needs',
    );
    expect(footer).toHaveTextContent(
      'For any queries, please contact us at +91 74900 20099',
    );
    expect(footer).toHaveTextContent('GSTIN 24AAKFC4821M1Z6');
  });

  it('has no axe violations', async () => {
    const { container } = render(<PrescriptionPrint {...propsFor(500)} />);
    vi.useRealTimers();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('prints the days before the note, in the paper’s English (48, 50)', () => {
    render(
      <PrescriptionPrint
        {...propsFor(500, {
          items: [
            line({ days: 10, remarks: 'With water' }),
            line({ days: 1 }),
            line({ remarks: 'Avoid sun' }),
          ],
        })}
      />,
    );
    const remarks = tableRows()
      .slice(1)
      .map((cells) => cells.at(-1));
    expect(remarks).toEqual(['10 days · With water', '1 day', 'Avoid sun']);
  });
});

/** The running line every page after the first prints, as its page rules carry it. */
const runningLineOf = (container: HTMLElement) =>
  /@top-left \{ content: "([^"]*)"/.exec(
    container.querySelector('style[data-slot="print-page-rules"]')?.textContent ?? '',
  )?.[1];

describe('PrescriptionPrint — a prescription saved before iteration 18 (160)', () => {
  beforeEach(() => {
    useLocaleStore.setState({ formatLocale: 'en-IN' });
  });

  afterEach(() => {
    useLocaleStore.setState({ formatLocale: 'en-US' });
  });

  /**
   * An approved prescription as the server answers it for a row written before the follow-up
   * and the days had fields: no follow-up date, lines typed in by hand (`medicine_id` null, or
   * left out with every other field the old write skipped), the days still inside the remark.
   */
  const oldPrescription = toPrescriptionRecord(
    prescriptionWire.parse({
      id: 'rx_old0000000000000000000',
      prescription_number: 41,
      patient_id: 'pat_old0000000000000000000',
      appointment_id: null,
      doctor_membership_id: 'mem_gone000000000000000000',
      prescription_date: '2025-03-14',
      items: [
        {
          medicine_name: 'Tretinoin 0.025% cream 20 g',
          medicine_id: null,
          dose_night: 1,
          remarks: '7 days, Apply a thin layer',
        },
        { medicine_name: 'Sunscreen SPF 50', quantity: 2 },
      ],
      advice: null,
      lab_report: null,
      procedure_today: null,
      follow_up_date: null,
      status: 'approved',
      approved_at: '2025-03-14T06:30:00.000Z',
      approved_by_membership_id: null,
      created_at: '2025-03-14T06:20:00.000Z',
      updated_at: '2025-03-14T06:30:00.000Z',
    }),
  );

  /** A patient with a first name only and no date of birth; their doctor has left the team. */
  const props: PrescriptionPrintProps = {
    prescription: oldPrescription,
    patient: { firstName: 'Asha', lastName: null, seq: 88, dateOfBirth: null },
    doctor: null,
    organization: { name: 'Cresence Skin', specialties: ['skin'] },
    branch: { phone: '+917490020099', gstNumber: null },
  };

  it('prints it whole: the running line names the patient, never "undefined" or "null"', () => {
    const { container } = render(<PrescriptionPrint {...props} />);
    expect(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.prescription)).toBeInTheDocument();
    expect(runningLineOf(container)).toBe('Asha · #41 · 14/03/2025 (continued)');
    expect(container.textContent).not.toMatch(/undefined|null|NaN/);
    expect(field('Name:')).toHaveTextContent('Asha');
  });

  it('prints its hand-typed lines and no follow-up box for a follow-up it never had', () => {
    const { container } = render(<PrescriptionPrint {...props} />);
    const rows = tableRows().slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.[0]).toBe('Tretinoin 0.025% cream 20 g');
    expect(rows[0]?.at(-1)).toBe('7 days · Apply a thin layer');
    expect(rows[1]?.[0]).toBe('Sunscreen SPF 50');
    expect(screen.queryByText('Follow-up Details')).toBeNull();
    expect(screen.queryByText('Follow-up Date:')).toBeNull();
    expect(screen.getByText('No lab reports')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/undefined|null|NaN/);
  });
});
