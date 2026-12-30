import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addAllergies } from '@/shared/api/app/patient-allergies.ts';
import type { PatientRecord } from '@/shared/api/app/patients-contracts.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { usePatientFile } from '@/shared/hooks/usePatientFile/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import {
  patientFile,
  patientRecord,
  TEST_PATIENT_ID,
} from '@/tests/utils/patient-doubles.ts';

const { notifyMock, updateMock, server } = vi.hoisted(() => ({
  notifyMock: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    undo: vi.fn(),
    dismiss: vi.fn(),
  },
  updateMock: vi.fn(),
  server: { patient: null as unknown },
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));
vi.mock('@/shared/api/app/patients-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  updatePatientAllergies: updateMock,
}));
vi.mock('@/shared/api/app/patient-file-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatientFile: vi.fn(async () =>
    patientFile({ patient: server.patient as PatientRecord }),
  ),
}));

import { useRxAllergies } from './use-rx-allergies.ts';

const AS_READ = patientRecord();
/** Priya's file saved again at `minute`, with these allergies. */
const savedAt = (minute: number, ...allergies: string[]) => ({
  ...AS_READ,
  allergies,
  updatedAt: `2026-10-03T04:${String(minute).padStart(2, '0')}:00.000Z`,
});
const changedMeanwhile = () =>
  new HttpError('Conflict', 409, `/app/patients/${TEST_PATIENT_ID}`, 'PATCH', {
    error: { reason: 'record_changed' },
  });

/** The panel's allergies over the file's own read, as the prescription drawer holds them. */
async function openPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  let other: PatientRecord | undefined;
  const view = renderHook(
    () => {
      const file = usePatientFile(TEST_PATIENT_ID);
      return {
        isRead: file.data !== undefined,
        panel: useRxAllergies(other ?? file.data?.patient ?? AS_READ),
      };
    },
    { wrapper },
  );
  await waitFor(() => expect(view.result.current.isRead).toBe(true));
  const panel = () => view.result.current.panel;
  /** What Enter does with `text` in the box. */
  const add = (text: string) =>
    panel().onChange({
      allergies: addAllergies(panel().entry.allergies, text).allergies,
      draft: '',
    });
  const rerenderWith = (patient: PatientRecord) => {
    other = patient;
    view.rerender();
  };
  return { panel, add, rerenderWith };
}

beforeEach(() => {
  vi.resetAllMocks();
  signInTestMember();
  server.patient = AS_READ;
});

describe('useRxAllergies — the Rx check panel’s writes (bug 69)', () => {
  it('shows a colleague’s list after a 409 and gives the typed allergy back', async () => {
    const { panel, add } = await openPanel();
    updateMock.mockImplementationOnce(async () => {
      server.patient = savedAt(31, 'Iodine');
      throw changedMeanwhile();
    });
    act(() => add('Latex'));
    await waitFor(() => expect(panel().allergies).toEqual(['Iodine']));
    expect(panel().entry).toEqual({
      allergies: { state: 'listed', items: ['Iodine'] },
      draft: 'Latex',
    });
    expect(notifyMock.error).toHaveBeenCalledExactlyOnceWith(
      'Someone else changed this patient meanwhile. Check the list, then try again.',
      { id: 'rx-allergies-failed' },
    );

    // Added again, it goes over the colleague's save and keeps their allergy
    updateMock.mockResolvedValueOnce(savedAt(32, 'Iodine', 'Latex'));
    act(() => add('Latex'));
    await waitFor(() => expect(panel().allergies).toEqual(['Iodine', 'Latex']));
    expect(updateMock.mock.lastCall?.[0]).toMatchObject({
      record: { updatedAt: savedAt(31).updatedAt },
      allergies: { state: 'listed', items: ['Iodine', 'Latex'] },
    });
  });

  it('writes one after another, the second over the first one’s save', async () => {
    const { panel, add } = await openPanel();
    let land: ((record: PatientRecord) => void) | undefined;
    updateMock
      .mockImplementationOnce(
        () =>
          new Promise<PatientRecord>((resolve) => {
            land = resolve;
          }),
      )
      .mockResolvedValueOnce(savedAt(32, 'Latex', 'Iodine'));
    act(() => add('Latex'));
    act(() => add('Iodine'));
    // The guard waits for the server; the panel shows what is on its way
    expect(panel().allergies).toEqual([]);
    expect(panel().entry.allergies).toEqual({
      state: 'listed',
      items: ['Latex', 'Iodine'],
    });
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    await act(async () => land?.(savedAt(31, 'Latex')));
    await waitFor(() => expect(panel().allergies).toEqual(['Latex', 'Iodine']));
    expect(updateMock).toHaveBeenCalledTimes(2);
    expect(updateMock.mock.lastCall?.[0]).toMatchObject({
      record: { updatedAt: savedAt(31).updatedAt },
    });
    expect(notifyMock.error).not.toHaveBeenCalled();
  });

  it('never takes another patient’s save for this one’s (review)', async () => {
    const { panel, add, rerenderWith } = await openPanel();
    updateMock.mockResolvedValueOnce(savedAt(59, 'Latex'));
    act(() => add('Latex'));
    await waitFor(() => expect(panel().allergies).toEqual(['Latex']));
    rerenderWith({ ...AS_READ, id: 'pat_bharat000000000000000' });
    expect(panel().allergies).toEqual([]);
  });

  it('puts a chip whose removal failed back, and says so', async () => {
    server.patient = savedAt(30, 'Latex');
    const { panel } = await openPanel();
    updateMock.mockRejectedValueOnce(new Error('offline'));
    act(() => panel().onChange({ allergies: { state: 'notAsked' }, draft: 'Io' }));
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(1));
    expect(panel().entry).toEqual({
      allergies: { state: 'listed', items: ['Latex'] },
      draft: 'Io',
    });
  });
});
