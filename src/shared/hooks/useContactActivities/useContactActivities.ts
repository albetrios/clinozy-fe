import { useMemo } from 'react';

import {
  type ContactActivityEntry,
  type ContactActivityFilter,
  contactActivityQueryKeys,
  listContactActivities,
} from '@/shared/api/app/contact-activities-api.ts';
import type { ChatPerson } from '@/shared/api/app/messages-contracts.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useCursorList } from '@/shared/hooks/useCursorList/index.ts';
import { useKeptDraft } from '@/shared/hooks/useKeptDraft/index.ts';
import { useSendMessage, useThreadOutbox } from '@/shared/hooks/useThread/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/** {@link useContactActivities}: the pages read so far, the server's total, the paging. */
export interface ContactActivityList {
  /** Every entry of the pages read so far, newest first. */
  entries: ContactActivityEntry[];
  /** The entries the filter matches, as the server counts them; null until it answers. */
  total: number | null;
  /** The first page is out. */
  isPending: boolean;
  isSuccess: boolean;
  isError: boolean;
  error: Error | null;
  errorUpdateCount: number;
  isFetching: boolean;
  /** The entries on screen are another filter's while this one loads. */
  isRefreshing: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  /** Read the next page — once at a time, however often it is pressed. */
  fetchNextPage: () => void;
  refetch: () => void;
}

/**
 * A person's stream for a filter, newest first, `limit` entries a page — "Load more" reads the
 * next (`GET /app/contacts/:contact_id/activities`; §6 #2, #3). Idle without a contact or an
 * organization, or with `enabled` false (the member's `contact_activity:read`,
 * {@link useContactActivityAccess}). A failed read raises no toast: the screen says so in place
 * and offers Retry.
 */
export function useContactActivities(
  contactId: string | null | undefined,
  filter: ContactActivityFilter,
  { limit, enabled = true }: { limit: number; enabled?: boolean },
): ContactActivityList {
  const organizationId = useOrganizationId();
  const contact = contactId ?? '';
  const { rows, firstPage, ...list } = useCursorList({
    queryKey: contactActivityQueryKeys.list(organizationId, contact, filter, limit),
    queryFn: (after) =>
      listContactActivities({ contactId: contact, filter, limit, after }),
    // The screen renders this failure itself (see above).
    notifyOnError: false,
    enabled: enabled && organizationId !== null && contact !== '',
  });
  return { ...list, entries: rows, total: firstPage?.total ?? null };
}

/** What the member may do with a person's stream. */
export interface ContactActivityAccess {
  /** Read it (`contact_activity:read`): the Overview's timeline, Team notes. */
  reads: boolean;
  /** Add a team note (`contact_activity:create`). */
  writes: boolean;
}

/**
 * The member's stream access, from the codes in force (a View-as preview's too). Both false
 * until the access has answered.
 */
export function useContactActivityAccess(): ContactActivityAccess {
  const access = useAppAccess();
  return useMemo(() => {
    if (!access.isResolved) return { reads: false, writes: false };
    return {
      reads: access.canCode('contact_activity:read'),
      writes: access.canCode('contact_activity:create'),
    };
  }, [access]);
}

/** A note's most: the composer's 500 (H:834, H:778), inside the route's 1,000. */
export const CONTACT_NOTE_MAX = 500;

/** Where a person's half-typed team note is kept (`useKeptDraft`). */
const noteDraftKey = (contactId: string) => `note:${contactId}`;

/** A team note on its way, as the notes list shows one, and where it stands. */
export interface UnsentNote {
  note: ContactActivityEntry;
  state: 'sending' | 'failed';
  /** Send it again; none while it is on its way. */
  retry?: () => void;
  /** Give it up; none while it is on its way. */
  discard?: () => void;
}

/** {@link useNoteComposer}: the box, "Add", and the notes the server does not have yet. */
export interface NoteComposer {
  text: string;
  setText: (text: string) => void;
  /** Send what is typed; a blank note sends nothing. */
  submit: () => void;
  /** Newest first, to show over the saved ones. */
  unsent: UnsentNote[];
}

/**
 * Write team notes on a person's stream (`POST …/activities/add-note`; §6 #3), through the chat's
 * outbox ({@link useSendMessage}): a note reads "Sending…" until the server has it, then "Not
 * sent" with Retry if it was refused — it is never shown as saved before it is, and typing the
 * next one takes nothing from it. The half-typed text is the person's, kept while the member
 * looks elsewhere, and one for every screen with a composer. There is no delete and no Undo: the
 * API has no way back for a note (G4).
 */
export function useNoteComposer(contactId: string | null | undefined): NoteComposer {
  const contact = contactId ?? '';
  const person = useMemo<ChatPerson>(
    () => ({ kind: 'contact', contactId: contact }),
    [contact],
  );
  const [text, setText] = useKeptDraft(noteDraftKey(contact));
  const { send, retry, discard } = useSendMessage(person, { notifyOnError: true });
  const outbox = useThreadOutbox(person);
  const unsent = outbox
    .filter((message) => message.channel === 'note')
    .map((message): UnsentNote => ({
      note: {
        id: message.clientId,
        type: 'note',
        group: 'messages',
        body: message.body,
        occurredAt: message.at,
        // The signed-in member (`useStaffLookup`).
        authorId: '',
        link: null,
      },
      state: message.state,
      ...(message.state === 'failed' && {
        retry: () => retry(message.clientId),
        discard: () => discard(message.clientId),
      }),
    }))
    .reverse();
  return {
    text,
    setText,
    submit: () => {
      if (!(contact && text.trim())) return;
      send('note', text);
      setText('');
    },
    unsent,
  };
}
