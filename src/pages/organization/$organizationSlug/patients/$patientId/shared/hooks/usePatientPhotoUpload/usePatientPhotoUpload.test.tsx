import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ImagesApiModule from '@/shared/api/app/patient-images-api.ts';
import { attachPatientImage } from '@/shared/api/app/patient-images-api.ts';
import type { UploadBatchOutcome } from '@/shared/store/useUploadQueueStore/index.ts';

import { usePatientPhotoUpload } from './usePatientPhotoUpload.ts';

vi.mock('@/shared/api/app/patient-images-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof ImagesApiModule>()),
  attachPatientImage: vi.fn(async () => ({})),
}));

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: { success: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));
vi.mock('@/shared/notify/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  notify: notifyMock,
}));

/** The tray, landing each file in turn once the test lets it, and settling as the real one does. */
const tray = vi.hoisted(() => ({
  pending: [] as (() => Promise<unknown>)[],
  settle: (_outcome: Partial<UploadBatchOutcome>) => {},
}));
vi.mock('@/shared/hooks/useUploadQueue/index.ts', () => ({
  useUploadQueue: () => ({
    enqueue: (
      files: readonly File[],
      target: {
        onUploaded: (key: string, file: File) => unknown;
        onSettled: (outcome: UploadBatchOutcome) => void;
      },
    ) => {
      const list = Array.from(files);
      let uploaded = 0;
      tray.settle = (outcome) =>
        target.onSettled({
          total: list.length,
          uploaded,
          failed: 0,
          removed: 0,
          ...outcome,
        });
      for (const file of list) {
        tray.pending.push(async () => {
          await target.onUploaded(`uploads/${file.name}`, file);
          uploaded += 1;
          if (uploaded === list.length) tray.settle({});
        });
      }
      return { accepted: list.length, skipped: 0 };
    },
  }),
}));

const PATIENT_ID = 'pat_priya0000000000000000';
const image = (name: string, type = 'image/jpeg') => new File(['x'], name, { type });

function makeWrapper() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  return {
    invalidate,
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
}

beforeEach(() => {
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  vi.mocked(attachPatientImage).mockClear();
  tray.pending = [];
});

describe('usePatientPhotoUpload', () => {
  it('files each JPG and PNG in the album as it lands, and says so once the last has', async () => {
    const { wrapper, invalidate } = makeWrapper();
    const { result } = renderHook(() => usePatientPhotoUpload(PATIENT_ID), { wrapper });
    act(() =>
      result.current.upload(
        [
          image('IMG_1.jpg'),
          image('notes.pdf', 'application/pdf'),
          image('IMG_2.webp', 'image/webp'),
          image('IMG_3.png', 'image/png'),
          // A Windows JPG: the browser reads the ending as image/jpeg (bug 67).
          image('WhatsApp face.jfif'),
        ],
        'lhr',
      ),
    );
    expect(tray.pending).toHaveLength(3);
    await act(() => tray.pending[0]?.());
    expect(notifyMock.success).not.toHaveBeenCalled();
    await act(() => tray.pending[1]?.());
    await act(() => tray.pending[2]?.());
    expect(notifyMock.success).toHaveBeenCalledWith('3 photos uploaded to LHR');
    expect(attachPatientImage).toHaveBeenCalledWith({
      patientId: PATIENT_ID,
      fileKey: 'uploads/IMG_1.jpg',
      fileName: 'IMG_1.jpg',
      album: 'lhr',
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['app', 'patients', 'images'],
    });
  });

  it('claims nothing while a photo failed or was given up, and says so once a retry lands it', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => usePatientPhotoUpload(PATIENT_ID), { wrapper });
    act(() => result.current.upload([image('a.jpg'), image('b.jpg')], 'general'));
    await act(() => tray.pending[0]?.());
    act(() => tray.settle({ failed: 1 }));
    act(() => tray.settle({ removed: 1 }));
    expect(notifyMock.success).not.toHaveBeenCalled();
    await act(() => tray.pending[1]?.());
    expect(notifyMock.success.mock.calls).toEqual([['2 photos uploaded to General']]);
  });

  it('turns away a drop with no JPG or PNG in it', () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => usePatientPhotoUpload(PATIENT_ID), { wrapper });
    act(() =>
      result.current.upload(
        [image('notes.pdf', 'application/pdf'), image('a.webp', 'image/webp')],
        'general',
      ),
    );
    expect(notifyMock.info).toHaveBeenCalledWith('Drop image files');
    expect(tray.pending).toHaveLength(0);
  });

  it('opens the picker for an album and uploads what it hands back there', async () => {
    const { wrapper } = makeWrapper();
    function Probe() {
      const upload = usePatientPhotoUpload(PATIENT_ID);
      return (
        <>
          <input {...upload.inputProps} />
          <button type="button" onClick={() => upload.pick('lhr')}>
            Pick
          </button>
        </>
      );
    }
    const click = vi
      .spyOn(HTMLInputElement.prototype, 'click')
      .mockImplementation(() => {});
    const { getByRole, getByTestId } = render(<Probe />, { wrapper });
    fireEvent.click(getByRole('button', { name: 'Pick' }));
    expect(click).toHaveBeenCalledOnce();
    click.mockRestore();
    const input = getByTestId('patient-photos-input');
    expect(input).toHaveAttribute('accept', 'image/jpeg,image/png');
    fireEvent.change(input, { target: { files: [image('IMG_3.png', 'image/png')] } });
    await act(() => tray.pending[0]?.());
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('1 photo uploaded to LHR'),
    );
  });

  it('opens the camera for an album and files the shot there', async () => {
    const { wrapper } = makeWrapper();
    function Probe() {
      const upload = usePatientPhotoUpload(PATIENT_ID);
      return (
        <>
          <input {...upload.cameraInputProps} />
          <button type="button" onClick={() => upload.capture('private')}>
            Take
          </button>
        </>
      );
    }
    const click = vi
      .spyOn(HTMLInputElement.prototype, 'click')
      .mockImplementation(() => {});
    const { getByRole, getByTestId } = render(<Probe />, { wrapper });
    fireEvent.click(getByRole('button', { name: 'Take' }));
    expect(click).toHaveBeenCalledOnce();
    click.mockRestore();
    const camera = getByTestId('patient-photos-camera');
    expect(camera).toHaveAttribute('capture', 'environment');
    expect(camera).not.toHaveAttribute('multiple');
    fireEvent.change(camera, { target: { files: [image('shot.jpg', 'image/jpeg')] } });
    await act(() => tray.pending[0]?.());
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('1 photo uploaded to Private'),
    );
  });
});
