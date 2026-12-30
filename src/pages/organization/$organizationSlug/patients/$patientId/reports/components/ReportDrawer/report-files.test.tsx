import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/core/http/api.ts';
import { ATTACH_ATTEMPTS } from '@/shared/api/app/attach-record-file.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { useUploadQueueStore } from '@/shared/store/useUploadQueueStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { TEST_PATIENT_ID } from '@/tests/utils/patient-doubles.ts';

const { notifyMock, uploadFileMock } = vi.hoisted(() => ({
  notifyMock: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  uploadFileMock: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));
vi.mock('@/core/http/api.ts', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/shared/api/uploads-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  uploadFile: uploadFileMock,
}));

import { newReportForm, type ReportFormValues } from './report-form.ts';
import { useReportSave } from './use-report-save.ts';

const REPORT_ID = 'prep_cbc000000000000000000';
const TOAST = { id: `report-files:${REPORT_ID}` };

/** Each upload in flight, by its file's name. */
let uploads: Map<string, { land: () => void; interrupt: () => void }>;
/** The report's files on the server, and how often it was saved. */
let fileKeys: string[];
let version: number;

const reportRow = () => ({
  id: REPORT_ID,
  patient_id: TEST_PATIENT_ID,
  type: 'lab',
  name: 'CBC',
  report_date: '2026-10-12',
  file_keys: fileKeys,
  files: [],
  notes: null,
  created_at: '2026-10-12T05:00:00.000Z',
  updated_at: `2026-10-12T05:00:00.00${version}Z`,
});

/** Let the promise chains behind a settled upload run to their end. */
const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

async function land(...names: string[]) {
  for (const name of names) {
    uploads.get(name)?.land();
    await flush();
  }
}
async function interrupt(...names: string[]) {
  for (const name of names) {
    uploads.get(name)?.interrupt();
    await flush();
  }
}
const rowOf = (name: string) => {
  const row = useUploadQueueStore.getState().rows.find((one) => one.name === name);
  if (!row) throw new Error(`no row for ${name}`);
  return row;
};
async function retry(name: string) {
  useUploadQueueStore.getState().retry(rowOf(name).id);
  await flush();
}

/** Save a report with these files picked, in this order. */
async function saveReport(...names: string[]) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const values: ReportFormValues = {
    ...newReportForm('2026-10-12'),
    name: 'CBC',
    files: names.map((name) => ({
      id: name,
      file: new File(['x'], name, { type: 'application/pdf' }),
    })),
  };
  const { result, unmount } = renderHook(
    () =>
      useReportSave({
        form: useForm<ReportFormValues>({ defaultValues: values }),
        patientId: TEST_PATIENT_ID,
        onStep: vi.fn(),
        onDone: vi.fn(),
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  await act(async () => {
    const saving = result.current.save();
    await vi.advanceTimersByTimeAsync(0);
    await saving;
  });
  // The drawer is gone; the tray goes on.
  unmount();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  useUploadQueueStore.getState().clear();
  signInTestMember();
  uploads = new Map();
  fileKeys = [];
  version = 1;
  uploadFileMock.mockImplementation(
    ({ file }: { file: File }) =>
      new Promise((resolve, reject) => {
        uploads.set(file.name, {
          land: () => resolve({ key: `org/${file.name}` }),
          interrupt: () => reject(new HttpError('HTTP 503', 503, '/uploads', 'POST')),
        });
      }),
  );
  vi.mocked(api.post).mockImplementation(async () => ({ data: reportRow() }) as never);
  vi.mocked(api.get).mockImplementation(async () => ({ data: reportRow() }) as never);
  vi.mocked(api.patch).mockImplementation(async (_path, init) => {
    fileKeys = (init as { body: { file_keys: string[] } }).body.file_keys;
    version += 1;
    return { data: reportRow() } as never;
  });
  return () => {
    useUploadQueueStore.getState().clear();
    vi.useRealTimers();
  };
});

describe('a new report’s files, through the real tray', () => {
  it('keeps the pages in the order they were picked, whatever lands first', async () => {
    await saveReport('p1.pdf', 'p2.pdf', 'p3.pdf', 'p4.pdf', 'p5.pdf');
    await land('p2.pdf', 'p3.pdf', 'p5.pdf', 'p4.pdf', 'p1.pdf');
    expect(fileKeys).toEqual([
      'org/p1.pdf',
      'org/p2.pdf',
      'org/p3.pdf',
      'org/p4.pdf',
      'org/p5.pdf',
    ]);
  });

  it('puts a failed first page first when it is retried last', async () => {
    await saveReport('p1.pdf', 'p2.pdf', 'p3.pdf');
    await interrupt('p1.pdf');
    await land('p3.pdf', 'p2.pdf');
    await retry('p1.pdf');
    await land('p1.pdf');
    expect(fileKeys).toEqual(['org/p1.pdf', 'org/p2.pdf', 'org/p3.pdf']);
  });

  it('says "Report saved" at once, and "Report uploaded" only when every file is in', async () => {
    await saveReport('p1.pdf', 'p2.pdf');
    expect(notifyMock.success.mock.calls).toEqual([['Report saved', TOAST]]);
    await land('p1.pdf');
    expect(notifyMock.success).toHaveBeenCalledOnce();
    await land('p2.pdf');
    expect(notifyMock.success).toHaveBeenCalledTimes(2);
    expect(notifyMock.success).toHaveBeenLastCalledWith('Report uploaded', TOAST);
    expect(notifyMock.warning).not.toHaveBeenCalled();
  });

  it('says once how many files are missing, then "Report uploaded" when a retry lands them', async () => {
    await saveReport('p1.pdf', 'p2.pdf', 'p3.pdf');
    await interrupt('p1.pdf', 'p2.pdf');
    expect(notifyMock.warning).not.toHaveBeenCalled();
    await land('p3.pdf');
    expect(notifyMock.warning.mock.calls).toEqual([
      [
        expect.stringMatching(/CBC.* · 2 files missing · See why in the upload box/),
        TOAST,
      ],
    ]);
    expect(notifyMock.success).toHaveBeenCalledOnce();

    await retry('p1.pdf');
    await retry('p2.pdf');
    await land('p1.pdf', 'p2.pdf');
    expect(notifyMock.warning).toHaveBeenCalledOnce();
    expect(notifyMock.success).toHaveBeenLastCalledWith('Report uploaded', TOAST);
  });

  it('never claims "Report uploaded" for a file the user gave up on', async () => {
    await saveReport('p1.pdf', 'p2.pdf');
    await interrupt('p1.pdf');
    useUploadQueueStore.getState().dismiss(rowOf('p1.pdf').id);
    await land('p2.pdf');
    expect(fileKeys).toEqual(['org/p2.pdf']);
    expect(notifyMock.success.mock.calls).toEqual([['Report saved', TOAST]]);
    expect(notifyMock.warning).not.toHaveBeenCalled();
  });

  it('says "Report saved" and no more with no file picked', async () => {
    await saveReport();
    expect(notifyMock.success.mock.calls).toEqual([['Report saved', TOAST]]);
  });

  it('says nothing more about a report whose uploads a workspace switch dropped', async () => {
    await saveReport('p1.pdf', 'p2.pdf');
    await land('p1.pdf');
    act(() => useOrganizationStore.setState({ organizationId: 'org_other' }));
    await interrupt('p2.pdf');
    expect(notifyMock.success.mock.calls).toEqual([['Report saved', TOAST]]);
    expect(notifyMock.warning).not.toHaveBeenCalled();
  });

  it('fails the file’s row when the report keeps changing under it', async () => {
    vi.mocked(api.patch).mockImplementation(async () => {
      version += 1;
      throw new HttpError('HTTP 409', 409, '/x', 'PATCH', {
        error: { reason: 'record_changed' },
      });
    });
    await saveReport('p1.pdf');
    await land('p1.pdf');
    expect(rowOf('p1.pdf')).toMatchObject({ status: 'failed', failedStep: 'attach' });
    expect(notifyMock.warning).toHaveBeenCalledWith(
      expect.stringContaining('1 file missing'),
      TOAST,
    );
  });

  // Bug 67: the attach reads the report again, so another try can go through — without the bytes.
  it('one Retry attaches a stored file once after every automatic try met a changed report', async () => {
    const save = vi.mocked(api.patch).getMockImplementation();
    if (!save) throw new Error('no save to fall back to');
    vi.mocked(api.patch).mockImplementation(async () => {
      version += 1;
      throw new HttpError('HTTP 409', 409, '/x', 'PATCH', {
        error: { reason: 'record_changed' },
      });
    });
    await saveReport('p1.pdf');
    await land('p1.pdf');
    expect(api.patch).toHaveBeenCalledTimes(ATTACH_ATTEMPTS);
    expect(rowOf('p1.pdf').failure?.canRetry).toBe(true);
    expect(fileKeys).toEqual([]);

    vi.mocked(api.patch).mockClear().mockImplementation(save);
    await retry('p1.pdf');
    expect(fileKeys).toEqual(['org/p1.pdf']);
    expect(api.patch).toHaveBeenCalledOnce();
    expect(uploadFileMock).toHaveBeenCalledOnce();
    expect(rowOf('p1.pdf').status).toBe('done');
  });
});
