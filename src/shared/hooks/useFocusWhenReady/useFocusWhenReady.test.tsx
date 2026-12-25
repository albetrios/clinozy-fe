import { render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it } from 'vitest';

import { useFocusWhenReady } from './useFocusWhenReady.ts';

function Harness({ pending, turn }: { pending: boolean; turn: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  useFocusWhenReady(formRef, { pending, turn });
  return (
    <form ref={formRef}>
      <input aria-label="Code" disabled={pending} />
      <button type="button">Other</button>
    </form>
  );
}

describe('useFocusWhenReady', () => {
  it('focuses the first field on arrival', () => {
    render(<Harness pending={false} turn="code" />);
    expect(screen.getByLabelText('Code')).toHaveFocus();
  });

  it('waits for the field to be enabled again, then focuses it', () => {
    const { rerender } = render(<Harness pending turn="code" />);
    expect(screen.getByLabelText('Code')).not.toHaveFocus();
    rerender(<Harness pending={false} turn="code:wrong" />);
    expect(screen.getByLabelText('Code')).toHaveFocus();
  });

  it('focuses again when the form asks for something else', () => {
    const { rerender } = render(<Harness pending={false} turn="code" />);
    screen.getByRole('button').focus();
    rerender(<Harness pending={false} turn="recovery" />);
    expect(screen.getByLabelText('Code')).toHaveFocus();
  });

  it('leaves focus alone when nothing changed', () => {
    const { rerender } = render(<Harness pending={false} turn="code" />);
    screen.getByRole('button').focus();
    rerender(<Harness pending={false} turn="code" />);
    expect(screen.getByRole('button')).toHaveFocus();
  });
});
