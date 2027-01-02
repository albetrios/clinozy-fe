import { keepPreviousData } from '@tanstack/react-query';
import { useState } from 'react';

import {
  commandSearchQueryKeys,
  isCommandSearchQuery,
  searchAppCommands,
} from '@/shared/api/app/command-search-api.ts';
import type {
  CommandSearchPeople,
  CommandSearchResult,
} from '@/shared/api/app/command-search-contracts.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useDebouncedSearch } from '@/shared/hooks/useDebouncedValue/index.ts';
import {
  type SearchAnswer,
  searchAnswerOf,
} from '@/shared/hooks/useSearchedList/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/** ⌘K waits this long after the last keystroke before it searches (KICKOFF §6.0 Timers, `S:1565`). */
const COMMAND_SEARCH_DEBOUNCE_MS = 250;

/** ⌘K's search as the menu reads it. */
export interface CommandSearch {
  /**
   * The hits on screen: the answer to the query as typed, or — while the next
   * answer is on its way — to an earlier query that one extends or shortens.
   * Undefined below the contacts search's minimum and before any related answer.
   */
  data: CommandSearchResult | undefined;
  /** A search is waiting out the debounce or in flight for the query as typed. */
  isSearching: boolean;
  /** Where the answer to the query as typed stands — `data` may still be a related one's. */
  answer: SearchAnswer;
}

interface Answer {
  /** The clinic that answered: another clinic's people never stand in for this one's. */
  organizationId: string | null;
  /** The kind of people asked for: an answer of another kind never stands in for it. */
  people: CommandSearchPeople;
  query: string;
  result: CommandSearchResult;
}

/** The answer when it is this clinic's and of the kind of people asked for, else none. */
function answerFor(
  data: Answer | undefined,
  { organizationId, people }: Pick<Answer, 'organizationId' | 'people'>,
): Answer | undefined {
  return data?.organizationId === organizationId && data.people === people
    ? data
    : undefined;
}

/**
 * Asking again failed, and the answer on screen is still the one the cache held when the words
 * were last asked — from an earlier opening, or an earlier visit to the same words in this one: it
 * is not the answer (`isFetchedAfterMount` counts a failure too, so the read's own time says it).
 * An answer that landed since then is newer than `cachedWhenAsked`.
 */
function isKeptAndFailed(
  search: { isError: boolean; data: unknown; dataUpdatedAt: number },
  cachedWhenAsked: number,
): boolean {
  return (
    search.isError && search.data !== undefined && search.dataUpdatedAt <= cachedWhenAsked
  );
}

/**
 * The time of the answer the cache held for the ask in force when it was asked — at this menu's
 * opening, and whenever the debounce settles on other words (or the clinic or the kind of people
 * changes): that answer, and only that one, is kept from before.
 */
function useCachedWhenAsked(
  queryKey: readonly unknown[],
  search: { dataUpdatedAt: number },
): number {
  const asked = JSON.stringify(queryKey);
  const [ask, setAsk] = useState(() => ({ asked, cachedAt: search.dataUpdatedAt }));
  if (ask.asked === asked) return ask.cachedAt;
  setAsk({ asked, cachedAt: search.dataUpdatedAt });
  return search.dataUpdatedAt;
}

/** One query extends or shortens the other ("dha" → "dhar", "dhar" → "dha"). */
function isRelated(a: string, b: string): boolean {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  return left.startsWith(right) || right.startsWith(left);
}

/**
 * ⌘K's search (`commandSearch`; D158): the people `GET /app/contacts?q=` finds that the member
 * can open — of the kind `people` names — debounced 250ms, once the query is one the contacts
 * search takes (3+ letters, 4+ digits or a contact number). The previous answer stays up while
 * the next one loads, so the group does not blink on every keystroke — but only when the two
 * queries are related, so "rhe"'s people never stand in for "dha", only from the clinic that is
 * open, and only for the same kind of people. An answer is never taken as fresh: the menu mounts
 * anew at every opening, so it asks again then — a colleague's new person is found (bug 172).
 *
 * An answer kept from before (an earlier opening, or an earlier visit to the same words) stays on
 * screen while it is asked again — the list does not blink — but it is `waiting`, not
 * `answered`, until the fresh answer lands: the menu says no "No matches" on it, and ↵ waits for
 * the fresh answer and picks from that, so a lead deleted meanwhile is never opened. When that
 * fresh request fails, the kept answer is no answer either: the search has `failed` (the read's
 * own toast says so), its rows leave the menu and ↵ picks nobody. "From before" is measured
 * against the moment the words were last asked, not the opening: "dha", "dhar", then back to
 * "dha" with the re-ask failing drops "dha"'s first answer too. An answer that landed after the
 * words were asked keeps standing when a later read of the same words fails.
 */
export function useCommandSearch(
  query: string,
  {
    enabled = true,
    people = 'everyone',
  }: {
    enabled?: boolean;
    /** The people the access in force can open — patients, leads or both (bug 170). */
    people?: CommandSearchPeople;
  } = {},
): CommandSearch {
  const { debounced, isPending } = useDebouncedSearch(query, COMMAND_SEARCH_DEBOUNCE_MS);
  const organizationId = useOrganizationId();
  const typed = query.trim();
  const live = enabled && isCommandSearchQuery(typed);
  const queryKey = commandSearchQueryKeys.search(
    organizationId,
    debounced.toLowerCase(),
    people,
  );
  const search = useAppQuery<Answer>({
    queryKey,
    queryFn: async () => ({
      organizationId,
      people,
      query: debounced,
      result: await searchAppCommands(debounced, { people }),
    }),
    enabled: enabled && isCommandSearchQuery(debounced),
    placeholderData: keepPreviousData,
    // Never fresh: asked again at every opening (and on a return to an earlier query), the
    // cached answer on screen meanwhile.
    staleTime: 0,
  });
  const answer = answerFor(search.data, { organizationId, people });
  // The cached answer of these very words, from before this menu asked for them: on screen, but
  // not the answer until the one being asked lands (`isFetchedAfterMount` counts per query key).
  const keptFromBefore = search.isFetching && !search.isFetchedAfterMount;
  const keptAndFailed = isKeptAndFailed(search, useCachedWhenAsked(queryKey, search));
  return {
    data:
      live && answer && !keptAndFailed && isRelated(answer.query, typed)
        ? answer.result
        : undefined,
    isSearching: live && (isPending || search.isFetching),
    answer: searchAnswerOf({
      live,
      caughtUp: !isPending,
      query: {
        hasData: answer !== undefined,
        isPlaceholderData: search.isPlaceholderData || keptFromBefore,
        isError: search.isError,
        isKeptFromBefore: keptAndFailed,
      },
    }),
  };
}
