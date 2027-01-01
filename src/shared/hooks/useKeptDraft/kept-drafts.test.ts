import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/auth/token.ts', () => ({ getAccessToken: () => 'a-token' }));

import { hasUnfinishedWork } from '@/lib/unfinished-work.ts';
import { guardUnsentWork } from '@/shared/tenancy/guard-unsent-work.ts';

import { clearDrafts, giveBackDraft, readDraft, writeDraft } from './kept-drafts.ts';

afterEach(() => clearDrafts());

/** Whether reloading or closing the tab would ask first. */
function asksBeforeLeaving(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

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

  it('asks before a reload or close while a box holds kept words, as they live in memory only (bug 102)', () => {
    expect(asksBeforeLeaving()).toBe(false);
    giveBackDraft('note:a', 'Hair fall 2 months');
    expect(asksBeforeLeaving()).toBe(true);
    writeDraft('note:b', 'PRP');
    writeDraft('note:a', '');
    expect(asksBeforeLeaving()).toBe(true);
    writeDraft('note:b', '   ');
    expect(asksBeforeLeaving()).toBe(false);
  });

  it('keeps asking after a write on its way settles while a box still holds words (bug 102)', async () => {
    const sending = Promise.withResolvers<void>();
    guardUnsentWork(sending.promise);
    writeDraft('note:a', 'typed during the save');
    sending.resolve();
    await sending.promise;
    await Promise.resolve();
    expect(asksBeforeLeaving()).toBe(true);
    writeDraft('note:a', '');
    expect(asksBeforeLeaving()).toBe(false);
  });
});
