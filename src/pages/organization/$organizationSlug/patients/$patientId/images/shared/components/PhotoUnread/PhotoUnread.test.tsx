import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { PhotoUnread, type PhotoUnreadProps } from './PhotoUnread.tsx';

const refetch = vi.fn();

/** The photo's read as its query answers it; what the drawer reads of it. */
const read = (patch: object) =>
  ({
    data: undefined,
    error: null,
    isError: false,
    isPending: false,
    isFetching: false,
    errorUpdateCount: 0,
    refetch,
    ...patch,
  }) as unknown as PhotoUnreadProps['read'];

async function renderUnread(patch: object) {
  const view = renderWithProviders(
    <PhotoUnread
      read={read(patch)}
      title="Photo details"
      testId="patient-photo-details"
      onClose={vi.fn()}
    />,
  );
  await view.router.load();
}

const FAILED = {
  error: new Error('connection dropped'),
  isError: true,
  errorUpdateCount: 1,
};

describe('PhotoUnread', () => {
  it('is nothing while the photo loads for the first time, and for one that is not there', async () => {
    await renderUnread({});
    expect(screen.queryByTestId('patient-photo-details')).toBeNull();
    const error = new HttpError('HTTP 404', 404, '/api/v1/app/patients', 'GET', {});
    await renderUnread({ ...FAILED, error });
    expect(screen.queryByTestId('patient-photo-details')).toBeNull();
  });

  it('says why the photo could not be read, and reads it again', async () => {
    await renderUnread(FAILED);
    const drawer = await screen.findByTestId('patient-photo-details');
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Could not load data.');
    fireEvent.click(within(drawer).getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('stays, its button busy, while the photo is read again', async () => {
    await renderUnread({ errorUpdateCount: 1, isPending: true, isFetching: true });
    expect(await screen.findByRole('button', { name: 'Try again' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });
});
