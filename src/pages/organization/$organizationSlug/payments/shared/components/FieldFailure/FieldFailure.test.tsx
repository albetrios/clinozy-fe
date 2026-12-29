import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import { FieldFailure } from './FieldFailure.tsx';

const BILLS = 'Couldn’t load the open bills';

describe('FieldFailure', () => {
  it('says what the field could not load, with Retry — held while it reads again', async () => {
    const onRetry = vi.fn();
    const failure = { message: 'Could not load data.', onRetry };
    const { container, rerender } = render(
      <FieldFailure failure={failure} message={BILLS} testId="bill" />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(BILLS);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(await axe(container)).toHaveNoViolations();

    rerender(
      <FieldFailure
        failure={{ ...failure, isRetrying: true }}
        message={BILLS}
        testId="bill"
      />,
    );
    // Never `disabled`: a disabled button drops the keyboard's focus.
    const retry = screen.getByTestId('bill-retry');
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('gives a refusal’s own reason, with no button', () => {
    render(
      <FieldFailure
        failure={{ message: 'This page isn’t open to your role' }}
        message={BILLS}
        testId="bill"
      />,
    );
    expect(screen.getByTestId('bill')).toHaveTextContent(
      'This page isn’t open to your role',
    );
    expect(screen.queryByText(BILLS)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
