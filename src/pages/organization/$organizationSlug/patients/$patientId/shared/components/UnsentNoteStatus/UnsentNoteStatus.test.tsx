import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { UnsentNote } from '@/shared/hooks/useContactActivities/index.ts';

import { UnsentNoteStatus } from './UnsentNoteStatus.tsx';

const note: UnsentNote['note'] = {
  id: 'draft-one',
  type: 'note',
  group: 'messages',
  body: 'Allergic to penicillin',
  occurredAt: '2026-10-03T05:00:00.000Z',
  authorId: '',
  link: null,
};

describe('UnsentNoteStatus', () => {
  it('says "Sending…" with nothing to press while the note is on its way', () => {
    render(<UnsentNoteStatus unsent={{ note, state: 'sending' }} />);
    expect(screen.getByText('Sending…')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says "Not sent", with Retry and Discard', async () => {
    const retry = vi.fn();
    const discard = vi.fn();
    render(<UnsentNoteStatus unsent={{ note, state: 'failed', retry, discard }} />);
    expect(screen.getByText('Not sent')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(discard).toHaveBeenCalledOnce();
  });
});
