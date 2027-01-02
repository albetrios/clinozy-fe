import { useSearch } from '@tanstack/react-router';
import type { SortingState } from '@tanstack/react-table';

import type { DirectoryMember } from '@/shared/api/app/directory-api.ts';
import type { LeadListParams, LeadView } from '@/shared/api/app/leads-contracts.ts';
import {
  sortingFromSearch,
  sortingToSearch,
  useDataTableUrlState,
} from '@/shared/hooks/useDataTableUrlState/index.ts';
import {
  type LeadList,
  useLeadList,
  useUnrepliedLeadCount,
} from '@/shared/hooks/useLeads/index.ts';
import { useMyMembership } from '@/shared/hooks/useMyMembership/index.ts';
import { useTeamDirectory } from '@/shared/hooks/useTeamDirectory/index.ts';

import {
  LEADS_SEARCH_DEFAULTS,
  type LeadsSearch,
  validateLeadsSearch,
} from '../../leads.search.ts';
import { leadListParamsOf } from './lead-list-params.ts';

/**
 * What each search key is: a `filter` the Filters or the search box own, or a key
 * "Clear filters" must `keep` (the tab and the column sort). A `Record` over every
 * key, so a new search key does not type-check until someone decides which it is —
 * it can be neither forgotten as a filter (bug 120: Age was) nor cleared by mistake.
 */
const SEARCH_KEY_ROLE = {
  view: 'keep',
  sort: 'keep',
  q: 'filter',
  status: 'filter',
  source: 'filter',
  hold: 'filter',
  member: 'filter',
  age: 'filter',
  created: 'filter',
  followUp: 'filter',
} as const satisfies Record<keyof LeadsSearch, 'filter' | 'keep'>;

/** A search key the Filters or the search box own. */
export type LeadsFilterKey = {
  [K in keyof typeof SEARCH_KEY_ROLE]: (typeof SEARCH_KEY_ROLE)[K] extends 'filter'
    ? K
    : never;
}[keyof typeof SEARCH_KEY_ROLE];

/** The URL keys the Filters and the search own — what `filtered` reads and "Clear filters" empties. */
export const LEADS_FILTER_KEYS = (
  Object.keys(SEARCH_KEY_ROLE) as (keyof typeof SEARCH_KEY_ROLE)[]
).filter((key): key is LeadsFilterKey => SEARCH_KEY_ROLE[key] === 'filter');

/** Everything the Leads list reads, and the URL writes it makes. */
export interface LeadsListState {
  search: LeadsSearch;
  view: LeadView;
  params: LeadListParams;
  list: LeadList;
  /** The first page is on its way — a caller off the team has no Mine to wait for. */
  loading: boolean;
  /** The signed-in member's membership id; `null` for a caller who is not on the team. */
  viewerId: string | null;
  /** The active members — owners, involved people, the Team filter. */
  members: readonly DirectoryMember[];
  team: ReadonlyMap<string, DirectoryMember>;
  /** When the team was read — the team card's "Updated HH:MM". */
  teamUpdatedAt: string | null;
  /** The Unreplied tab's count. */
  unreplied: number;
  /** A search or a filter applies — the empty line offers "Clear filters". */
  filtered: boolean;
  sorting: SortingState;
  setSorting: (sorting: SortingState) => void;
  setView: (view: LeadView) => void;
  clearFilters: () => void;
}

/**
 * The Leads list's state (KICKOFF §6.3): the URL's view, search, filters and
 * sort (`leads.search.ts`) read against the signed-in member's membership —
 * "Mine" and "Unreplied" wait for it — the cursor-paged list, the team and the
 * Unreplied count; and the URL writes the toolbar and the headers make (in
 * place, hash kept).
 */
export function useLeadsList(): LeadsListState {
  const raw: Record<string, unknown> = useSearch({ strict: false });
  const search = validateLeadsSearch(raw);
  const { patchSearch } = useDataTableUrlState(true);
  const { id: membershipId, failure: membershipFailure } = useMyMembership();
  const viewerId = membershipId ?? null;
  const view = search.view ?? LEADS_SEARCH_DEFAULTS.view;
  const params = leadListParamsOf(search, viewerId);
  // Mine and Unreplied are the viewer's own: they wait for the membership, and a caller off
  // the team (no membership) has none.
  const enabled = view === 'all' || viewerId !== null;
  const leads = useLeadList(params, { enabled });
  // Without the membership there is no Mine to read: its failure is the list's.
  const failure = leads.failure ?? (enabled ? null : membershipFailure);
  const list = failure === leads.failure ? leads : { ...leads, failure };
  const directory = useTeamDirectory();
  const unreplied = useUnrepliedLeadCount(viewerId).data ?? 0;

  return {
    search,
    view,
    params,
    list,
    loading:
      failure === null && list.isPending && (enabled || membershipId === undefined),
    viewerId,
    members: directory.members,
    team: directory.byId,
    teamUpdatedAt: directory.updatedAt,
    unreplied,
    filtered: LEADS_FILTER_KEYS.some((key) => {
      const value = search[key];
      return Array.isArray(value) ? value.length > 0 : value !== undefined;
    }),
    sorting: sortingFromSearch(search.sort),
    setSorting: (sorting) => patchSearch({ sort: sortingToSearch(sorting) }),
    setView: (next) =>
      patchSearch({ view: next === LEADS_SEARCH_DEFAULTS.view ? undefined : next }),
    clearFilters: () =>
      patchSearch(Object.fromEntries(LEADS_FILTER_KEYS.map((key) => [key, undefined]))),
  };
}
