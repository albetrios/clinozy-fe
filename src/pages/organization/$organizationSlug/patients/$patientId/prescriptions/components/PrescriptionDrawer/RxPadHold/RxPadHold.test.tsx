import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { patientFile } from '@/tests/utils/patient-doubles.ts';

import {
  prescriptionRecord,
  resetRxWorld,
  rxServerApi,
  rxWorld,
} from '../../../__tests__/integration/prescription-doubles.ts';
import {
  prescriptionsUrl,
  renderPrescriptions,
  resetPrescriptionsMember,
} from '../../../__tests__/integration/prescriptions-test-router.tsx';

/*
 * The Rx Pad at a save (bug 158, review M2/M3): text written while the save checks or writes is
 * never lost — the Pad is read-only then — and "Add and save" never promises more lines than the
 * prescription has room for.
 */

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => viewport.tier,
  readViewportTier: () => viewport.tier,
}));
vi.mock('@/shared/hooks/useElementWidth/index.ts', () => ({
  useElementWidth: () => [() => undefined, 0] as const,
}));

const { notifyMock, readAllergies } = vi.hoisted(() => ({
  readAllergies: vi.fn(),
  notifyMock: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    undo: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));
vi.mock('@/shared/components/PrintTemplate/print-document.ts', () => ({
  printDocument: vi.fn(() => Promise.resolve()),
  PRINTING_ATTRIBUTE: 'data-printing',
}));
vi.mock('@/shared/api/app/prescriptions-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...(await import('../../../__tests__/integration/prescription-doubles.ts')).rxServerApi,
}));
vi.mock('@/shared/api/app/patients-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatientAllergies: readAllergies,
}));
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => {
  const { DOCTOR_ARJUN, DOCTOR_NISHA } =
    await import('@/tests/utils/appointment-doubles.ts');
  return {
    ...(await importOriginal<object>()),
    fetchTeamDirectory: vi.fn(async () => [DOCTOR_NISHA, DOCTOR_ARJUN]),
    // The roles the team doubles hold (Doctor): who may be a record's doctor.
    fetchRoleDirectory: (await import('@/tests/utils/app-shell-doubles.ts'))
      .fixtureRoleDirectory,
  };
});
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => 'mem_nisha0000000000000000'),
}));

const GLYCOLAC = {
  id: 'med_glycolac000000000000',
  name: 'Glycolac Cream',
  composition: null,
  stock: 4,
};
const SEPTRAN = {
  id: 'med_septran0000000000000000',
  name: 'Septran DS',
  composition: 'Sulfamethoxazole 800 mg + Trimethoprim 160 mg',
  stock: 6,
};

/** A promise the test settles. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Priya's allergies as the server holds them at the save. */
const nowOnServer = () => ({
  allergies: [],
  hasNoKnownAllergies: true,
  updatedAt: '2026-10-03T04:31:00.000Z',
});

async function openWithPad(text: string, { line = true } = {}) {
  rxWorld.medicines = [GLYCOLAC, SEPTRAN];
  const user = userEvent.setup();
  renderPrescriptions(prescriptionsUrl('/create'), {
    member: { role: 'admin' },
    file: patientFile(),
  });
  const drawer = await screen.findByTestId('rx-drawer');
  await waitFor(() => expect(rxServerApi.listRxMedicines).toHaveBeenCalled());
  if (line) {
    await user.type(
      within(drawer).getByRole('combobox', { name: 'Quick add' }),
      'flubolt',
    );
    await user.keyboard('{Enter}');
  }
  await user.click(within(drawer).getByTestId('rx-pad-toggle'));
  const pad = within(drawer).getByRole('textbox', { name: 'Rx Pad' });
  await waitFor(() => expect(pad).toHaveFocus());
  if (text) await user.paste(text);
  return { user, drawer, pad };
}

const savedNames = () =>
  rxServerApi.createPrescription.mock.lastCall?.[0].fields.items.map(
    (item) => item.medicineName,
  );

beforeEach(() => {
  viewport.tier = 'desktop';
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  readAllergies.mockReset();
  readAllergies.mockRejectedValue(new TypeError('Failed to fetch'));
  for (const fn of Object.values(rxServerApi)) fn.mockClear();
  resetRxWorld({ prescriptions: [prescriptionRecord()] });
});
afterEach(() => resetPrescriptionsMember());

describe('the Rx Pad while a save checks or writes (bug 158, M2)', () => {
  it('is read-only during the allergy re-check after the answer: nothing typed is lost', async () => {
    const { user, drawer, pad } = await openWithPad('glyco 1-0-1');
    readAllergies.mockResolvedValueOnce(nowOnServer());
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    const check = deferred<ReturnType<typeof nowOnServer>>();
    readAllergies.mockReturnValueOnce(check.promise);
    await user.click(await screen.findByTestId('rx-pad-hold-without'));
    await waitFor(() => expect(readAllergies).toHaveBeenCalledTimes(2));

    expect(pad).toHaveAttribute('readonly');
    expect(within(drawer).getByTestId('rx-pad-add')).toBeDisabled();
    expect(within(drawer).getByTestId('rx-pad-clear')).toBeDisabled();
    await user.type(pad, '\nsept bd');
    expect(pad).toHaveValue('glyco 1-0-1');

    check.resolve(nowOnServer());
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    expect(savedNames()).toEqual(['Flubolt 400']);
  });

  it('is read-only while the write is on its way, and writable again when it fails', async () => {
    const { user, drawer, pad } = await openWithPad('glyco 1-0-1');
    const write = deferred<never>();
    rxServerApi.createPrescription.mockReturnValueOnce(write.promise);
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await user.click(await screen.findByTestId('rx-pad-hold-without'));
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));

    expect(pad).toHaveAttribute('readonly');
    await user.type(pad, '\nsept bd');
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(pad).toHaveValue('glyco 1-0-1');
    expect(within(drawer).getAllByTestId('rx-items-row')).toHaveLength(1);

    write.reject(new TypeError('Failed to fetch'));
    await waitFor(() => expect(pad).not.toHaveAttribute('readonly'));
    expect(within(drawer).getByTestId('rx-pad-add')).toBeEnabled();
    expect(pad).toHaveValue('glyco 1-0-1');
  });
});

describe('“Add and save” and the 30 a prescription holds (bug 158, M3)', () => {
  /** A Pad of `count` lines, each `line`. */
  const lines = (count: number, line: string) =>
    Array.from({ length: count }, () => line).join('\n');

  it('offers only the lines that fit, adds them without saving, and keeps the rest in the Pad', async () => {
    const { user, drawer, pad } = await openWithPad(lines(28, 'glyco 1-0-1'), {
      line: false,
    });
    await user.click(within(drawer).getByTestId('rx-pad-add'));
    expect(within(drawer).getAllByTestId('rx-items-row')).toHaveLength(28);
    await user.click(pad);
    await user.paste(lines(5, 'sept bd'));

    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    const dialog = await screen.findByTestId('rx-pad-hold');
    expect(dialog).toHaveTextContent('5 medicines in the Pad are not added yet');
    expect(within(dialog).getByTestId('rx-pad-hold-fits')).toHaveTextContent(
      'Only 2 of them fit: a prescription holds at most 30 medicines.',
    );
    const add = within(dialog).getByTestId('rx-pad-hold-add');
    expect(add).toHaveTextContent('Add the 2 that fit');
    await user.click(add);

    await waitFor(() => expect(screen.queryByTestId('rx-pad-hold')).toBeNull());
    expect(within(drawer).getAllByTestId('rx-items-row')).toHaveLength(30);
    expect(pad).toHaveValue(lines(3, 'sept bd'));
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    expect(screen.getByTestId('rx-drawer')).toBeInTheDocument();

    // Full now: the question can only save without them — and says why
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    const full = await screen.findByTestId('rx-pad-hold');
    expect(within(full).getByTestId('rx-pad-hold-fits')).toHaveTextContent(
      'None of them fit: the prescription already holds 30 medicines',
    );
    expect(within(full).queryByTestId('rx-pad-hold-add')).toBeNull();
    await user.click(within(full).getByTestId('rx-pad-hold-without'));
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    expect(savedNames()).toHaveLength(30);
  });

  it('keeps “Add and save” when every line fits', async () => {
    const { user, drawer } = await openWithPad('glyco 1-0-1\nsept bd');
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    const dialog = await screen.findByTestId('rx-pad-hold');
    expect(within(dialog).queryByTestId('rx-pad-hold-fits')).toBeNull();
    await user.click(within(dialog).getByTestId('rx-pad-hold-add'));
    await waitFor(() =>
      expect(savedNames()).toEqual(['Flubolt 400', 'Glycolac Cream', 'Septran DS']),
    );
  });
});
