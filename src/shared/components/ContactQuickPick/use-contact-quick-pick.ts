import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { type ContactScope, isContactSearchable } from '@/shared/api/app/contacts-api.ts';
import type { ContactHit } from '@/shared/api/app/contacts-contracts.ts';
import {
  type ContactSearch,
  type RecentContacts,
  useContactSearch,
  useRecentContacts,
} from '@/shared/hooks/useContacts/index.ts';
import {
  type SearchAnswer,
  useSearchedList,
} from '@/shared/hooks/useSearchedList/index.ts';

import {
  CONTACT_QUICK_PICK_KEYS,
  CONTACT_QUICK_PICK_NS,
} from './contact-quick-pick.constants.ts';
import { type QuickAddDraft, quickAddDraftOf } from './contact-quick-pick-query.ts';

const K = CONTACT_QUICK_PICK_KEYS;

/** The add row's cmdk value — never a contact id (`con_…`). */
export const QUICK_PICK_ADD_VALUE = 'add';

/** What the list shows for the search as it stands. */
export interface QuickPickView {
  /** Trimmed. */
  typed: string;
  /** The text is a search the API takes (3 letters, 4 digits, a whole `C-12345`). */
  live: boolean;
  /** "Recent", before anything is typed. */
  recent: readonly ContactHit[];
  /** The search's people — the last answer while the next one loads. */
  hits: readonly ContactHit[];
  /** Nothing to show yet while an answer is on its way: the shimmer rows stand in. */
  waiting: boolean;
  /** A new answer is loading over the last: its rows stay, dimmed. */
  refreshing: boolean;
  searching: boolean;
  noMatch: boolean;
  /** The quick add's start. */
  draft: QuickAddDraft;
}

/** The status line: the search under way, then its answer; nothing for Recent. */
function useStatusText(view: QuickPickView): string {
  const { t } = useTranslation(CONTACT_QUICK_PICK_NS);
  if (!view.live) return '';
  if (view.searching) return t(K.searching);
  if (view.noMatch) return t(K.noMatch);
  return view.hits.length > 0 ? t(K.found, { count: view.hits.length }) : '';
}

/** Every row's cmdk value, in order: Recent, the search's people, the add row. */
function rowValuesOf(view: QuickPickView): string[] {
  return [...view.recent, ...view.hits].map((hit) => hit.id).concat(QUICK_PICK_ADD_VALUE);
}

/** What ↵ waits for: the search's answer; with nothing typed, Recent (then it picks nobody). */
function answerOf(
  typed: string,
  search: ContactSearch,
  recent: RecentContacts,
): SearchAnswer {
  if (typed !== '') return search.answer;
  return recent.loading ? 'waiting' : 'idle';
}

/**
 * The contact picker's state: the search text, the quick add (open with its start, or not), the
 * highlight and the keys (`useSearchedList`), and what the list shows — the search (`useContactSearch`) and, before anything is
 * typed, Recent (`useRecentContacts`, read only while it can be seen), among everyone or only
 * patients (`scope`).
 */
export function useContactQuickPick({
  limit,
  disabled,
  scope,
  onPick,
}: {
  limit: number;
  disabled: boolean;
  scope: ContactScope;
  /** A person picked, by the list or by a ↵ that waited for them; the search is cleared. */
  onPick: (hit: ContactHit) => void;
}) {
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState<QuickAddDraft | null>(null);
  const typed = query.trim();
  const live = isContactSearchable(typed);
  const search = useContactSearch(query, scope);
  const recent = useRecentContacts(!disabled && adding === null && typed === '', scope);
  const hits = live ? search.hits.slice(0, limit) : [];

  const view: QuickPickView = {
    typed,
    live,
    recent: typed === '' ? recent.people : [],
    hits,
    waiting:
      (typed === '' && recent.loading) || (live && search.searching && hits.length === 0),
    refreshing: live && search.searching && hits.length > 0,
    searching: search.searching,
    noMatch: search.noMatch,
    draft: quickAddDraftOf(typed),
  };

  const pick = (hit: ContactHit) => {
    onPick(hit);
    setQuery('');
  };
  const list = useSearchedList({
    text: query,
    answer: disabled || adding !== null ? 'idle' : answerOf(typed, search, recent),
    rows: rowValuesOf(view),
    firstAnswer: hits[0]?.id,
    onAnswer: (value) => {
      const hit = hits.find((person) => person.id === value);
      if (hit) pick(hit);
    },
  });

  return {
    query,
    setQuery,
    adding,
    setAdding,
    pick,
    list,
    view,
    status: useStatusText(view),
  };
}
