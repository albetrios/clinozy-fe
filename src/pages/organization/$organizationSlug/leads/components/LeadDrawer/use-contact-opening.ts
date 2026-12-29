import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { readNow } from '@/core/http/queryClient.ts';
import { contactQueryKeys, fetchContact } from '@/shared/api/app/contacts-api.ts';
import type { Contact } from '@/shared/api/app/contacts-contracts.ts';
import { notifyError } from '@/shared/errors/errorHandler.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/** One "Edit contact": its number keys the editor, its contact is `null` while it is read. */
interface ContactOpening {
  number: number;
  contact: Contact | null;
}

/** What {@link useContactOpening} hands the lead drawer. */
export interface ContactOpenings {
  /** The last opening; none before the first, or after a read that was left or failed. */
  opening: ContactOpening | null;
  open: boolean;
  /** Opens on the cached contact, or on a new read when that one is old. */
  edit: (cached: Contact) => Promise<void>;
  close: () => void;
}

/**
 * The openings of "Edit contact". A copy known to be old — marked so by a save that failed or
 * whose answer was lost, or past its fresh time — is read again before the editor opens on it:
 * else the desk's own landed save would come back as someone else's change. A failed read says why
 * and opens nothing. The last opening stays mounted while its drawer slides out; the next one
 * starts afresh.
 */
export function useContactOpening({ isStale }: { isStale: boolean }): ContactOpenings {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const [opening, setOpening] = useState<ContactOpening | null>(null);
  const [open, setOpen] = useState(false);
  /** The opening asked for last; a read that answers a closed one opens nothing. */
  const current = useRef(0);

  const close = () => {
    current.current += 1;
    setOpen(false);
    setOpening((last) => (last?.contact ? last : null));
  };

  const edit = async (cached: Contact): Promise<void> => {
    current.current += 1;
    const number = current.current;
    setOpen(true);
    if (!isStale) {
      setOpening({ number, contact: cached });
      return;
    }
    setOpening({ number, contact: null });
    try {
      const contact = await readNow(queryClient, {
        queryKey: contactQueryKeys.one(organizationId, cached.id),
        queryFn: () => fetchContact(cached.id),
        staleTime: 0,
      });
      if (current.current === number) setOpening({ number, contact });
    } catch (error) {
      if (current.current !== number) return;
      notifyError(error);
      close();
    }
  };

  return { opening, open, edit, close };
}
