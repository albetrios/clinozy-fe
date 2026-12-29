import { useCallback } from 'react';

import { appToday } from '@/shared/api/app/app-time.ts';
import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import type {
  OfferingRecord,
  OfferRecord,
} from '@/shared/api/app/offerings-contracts.ts';
import { pricingBranch } from '@/shared/api/app/offerings-pricing.ts';
import { unansweredFailures } from '@/shared/errors/load-failure.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { useBranchFilter } from '@/shared/hooks/useBranchFilter/index.ts';
import { useOfferings } from '@/shared/hooks/useOfferings/index.ts';
import { useOffers } from '@/shared/hooks/useOffers/index.ts';

const NO_OFFERINGS: readonly OfferingRecord[] = [];
const NO_OFFERS: readonly OfferRecord[] = [];

/** What both Offerings tabs read: the catalogue, its offers and the clinic around them. */
export interface OfferingsCatalogue {
  /** Every offering, active or not (the whole catalogue, KICKOFF §6.11 Lists). Money in rupees. */
  offerings: readonly OfferingRecord[];
  /** Every offer, in any status, in the server's order (live, scheduled, paused, ended). */
  offers: readonly OfferRecord[];
  /** The open branches, the main branch first. */
  branches: readonly BranchOption[];
  /** Two or more open branches: only then do the Branches cells and filters show. */
  isMultiBranch: boolean;
  /** The branch prices are worked out for — the header's, when it names exactly one (H:5453). */
  pricingBranchId: string | null;
  /** The clinic-local day (`YYYY-MM-DD`) — "Ends in 3 days", the date lists' window. */
  today: string;
  /** Either list has not answered yet. */
  isPending: boolean;
  /** Either list failed — the tab keeps the last copy, or says why in place (`useListLoadError`). */
  isError: boolean;
  /** Why the first of them failed; null while neither did. */
  error: Error | null;
  errorUpdateCount: number;
  /** Either list is being read, a retry included. */
  isFetching: boolean;
  /** Read both lists again ("Try again"). */
  refetch: () => void;
}

/**
 * The Offerings family's reads in one place (KICKOFF §6.11 Data): the whole catalogue and
 * every offer from clinozy-be — read up front, searched, filtered and sorted in place — the
 * open branches and the header's pricing branch. No "Updated by": the API names no one on a
 * record (G10), so the Updated cells show the time alone. Failures are the room's to show
 * (`useListLoadError`), so the reads stay quiet.
 */
export function useOfferingsCatalogue(): OfferingsCatalogue {
  const offerings = useOfferings({ notifyOnError: false });
  const offers = useOffers({ notifyOnError: false });
  const { openBranches, isMultiBranch } = useBranches();
  const { branchIds } = useBranchFilter();

  const { refetch: refetchOfferings } = offerings;
  const { refetch: refetchOffers } = offers;
  const refetch = useCallback(() => {
    void refetchOfferings();
    void refetchOffers();
  }, [refetchOfferings, refetchOffers]);

  return {
    offerings: offerings.data ?? NO_OFFERINGS,
    offers: offers.data ?? NO_OFFERS,
    branches: openBranches,
    isMultiBranch,
    pricingBranchId: pricingBranch(branchIds),
    today: appToday(),
    isPending: offerings.isPending || offers.isPending,
    isError: offerings.isError || offers.isError,
    error: offerings.error ?? offers.error,
    errorUpdateCount: unansweredFailures(offerings, offers),
    isFetching: offerings.isFetching || offers.isFetching,
    refetch,
  };
}
