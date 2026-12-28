import { act } from '@testing-library/react';
import type { Mock } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';

/** clinozy-be's answer to a save over someone else's (`409 record_changed`). */
export const staleRefusal = () =>
  new HttpError('HTTP 409', 409, '/app/medical', 'PATCH', {
    error: {
      type: 'request_error',
      code: 'conflict',
      reason: 'record_changed',
      detail: 'This record was changed by usr_x at 2026-10-10T07:30:00.000Z',
    },
  });

/** A toast's options with an action — the stale save's "Reload". */
type ToastWithAction = { action: { label: string; onClick: () => void } };

/** Press the action of the last failure toast that has one; answers its label ("Reload"). */
export async function pressToastAction(error: Mock): Promise<string> {
  const options = error.mock.calls
    .map(([, given]) => given as Partial<ToastWithAction> | undefined)
    .filter((given) => given?.action !== undefined)
    .at(-1);
  if (!options?.action) throw new Error('no toast with an action');
  const { label, onClick } = options.action;
  await act(async () => onClick());
  return label;
}
