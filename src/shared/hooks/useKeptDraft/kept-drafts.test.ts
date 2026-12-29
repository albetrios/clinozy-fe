import { afterEach, describe, expect, it } from 'vitest';

import { hasUnfinishedWork } from '@/lib/unfinished-work.ts';

import { clearDrafts, giveBackDraft, readDraft, writeDraft } from './kept-drafts.ts';

afterEach(() => clearDrafts());

describe('composer drafts', () => {
  it('keeps each thread’s unsent text apart', () => {
    writeDraft('lead:a', 'Hi Anaya');
    writeDraft('lead:b', 'Hi Kabir');
    expect(readDraft('lead:a')).toBe('Hi Anaya');
    expect(readDraft('lead:b')).toBe('Hi Kabir');
    expect(readDraft('patient:c')).toBe('');
  });

  it('forgets a thread’s draft when its text is cleared', () => {
    writeDraft('lead:a', 'Hi');
    writeDraft('lead:a', '');
    expect(readDraft('lead:a')).toBe('');
  });

  it('gives refused text back before what was typed since', () => {
    giveBackDraft('note:a', 'Allergic to penicillin');
    expect(readDraft('note:a')).toBe('Allergic to penicillin');
    writeDraft('note:a', 'Call');
    giveBackDraft('note:a', 'Allergic to penicillin');
    expect(readDraft('note:a')).toBe('Allergic to penicillin, Call');
  });

  it('21-b: half-typed chat or note text holds an update until every box is empty', () => {
    writeDraft('lead:a', '  ');
    expect(hasUnfinishedWork()).toBe(false);
    writeDraft('lead:a', 'Hi Anaya');
    writeDraft('note:b', 'Allergic to');
    writeDraft('lead:a', '');
    expect(hasUnfinishedWork()).toBe(true);
    writeDraft('note:b', '');
    expect(hasUnfinishedWork()).toBe(false);
  });

  it('forgets everything on clear', () => {
    writeDraft('lead:a', 'Hi');
    clearDrafts();
    expect(readDraft('lead:a')).toBe('');
  });
});
