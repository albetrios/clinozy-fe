import {
  type InfiniteData,
  type QueryClient,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback } from 'react';

import {
  CONTACT_NOTES_FILTER,
  type ContactActivityPage,
  contactActivityQueryKeys,
  fetchContactMessagingStatus,
  fetchContactTemplateValues,
  fetchContactThread,
  noteEntryOf,
  resendContactActivity,
  sendContactActivity,
} from '@/shared/api/app/contact-activities-api.ts';
import { contactQueryKeys } from '@/shared/api/app/contacts-api.ts';
import {
  MESSAGE_SIDE_EFFECT_KEYS,
  messageQueryKeys,
} from '@/shared/api/app/messages-api.ts';
import {
  type ChatMessage,
  type ChatPerson,
  chatPersonKey,
  type ChatThreadRead,
  type ComposerMode,
} from '@/shared/api/app/messages-contracts.ts';
import { TODAY_REFETCH_MS } from '@/shared/api/app/today-contracts.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';
import { guardUnsentWork } from '@/shared/tenancy/guard-unsent-work.ts';

import {
  dropOutbox,
  markOutbox,
  type OutboxMessage,
  outboxOf,
  putOutbox,
  useOutbox,
} from './thread-outbox.ts';

/**
 * A contact's stream on clinozy-be (`/app/contacts/:contact_id/activities`) — its messages
 * oldest first and their authors (`getLead`, `S:1589`). The stream has no thread record of its
 * own (`thread: null`): the host passes the lead it shows the chat for.
 *
 * While a column shows it, it is read again on Today's beat, so what a colleague saves on another
 * computer (a payment's system entry, a message) joins it (bug 209); the shown messages stay
 * while it reads. Not while one of the person's messages is still sending: a read landing after
 * the server took it but before its answer would show it twice, beside its "Sending…" — the
 * send's {@link useSendMessage} `accept` reads the thread again itself.
 */
export function useThread(person: ChatPerson) {
  const organizationId = useOrganizationId();
  const personKey = chatPersonKey(person);
  const sending = useOutbox(personKey).some((message) => message.state === 'sending');
  return useAppQuery({
    queryKey: messageQueryKeys.thread(organizationId, personKey),
    queryFn: () => fetchContactThread(person.contactId),
    refetchInterval: sending ? false : TODAY_REFETCH_MS,
    // The chat column shows this failure in place (RetryError), not in a toast.
    notifyOnError: false,
  });
}

/**
 * Whether WhatsApp is down (Q-L10) and whether a messaging service delivers the thread — not yet
 * (backend D87: no request, every message waits `queued`). Fresh for a minute, then read again on
 * the next mount or focus.
 */
export function useMessagingStatus() {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: messageQueryKeys.liveStatus(organizationId),
    queryFn: fetchContactMessagingStatus,
    staleTime: 60_000,
    // An unknown status shows no outage line — the composer still sends.
    notifyOnError: false,
  });
}

/**
 * Queue one message on a contact's stream from outside the chat — the Payment received view's
 * review ask (`feat-payment-celebration` D12): the same `send-message` the composer posts, so it
 * joins their thread (read again) and their stream; clinozy-be queues it in its outbox. A
 * failure is the caller's to show (no toast).
 */
export function useQueueContactMessage(contactId: string) {
  const organizationId = useOrganizationId();
  const threadKey = messageQueryKeys.thread(
    organizationId,
    chatPersonKey({ kind: 'contact', contactId }),
  );
  return useAppMutation<ChatMessage, { channel: ComposerMode; body: string }>({
    mutationFn: ({ channel, body }, action) =>
      sendContactActivity({ contactId, channel, body, ...action }),
    invalidateKeys: [threadKey, ...MESSAGE_SIDE_EFFECT_KEYS, contactQueryKeys.all],
    notifyOnError: false,
  });
}

/** The clinic's name, branch address and links and the free slots the composer fills in. */
export function useTemplateValues(person: ChatPerson) {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: messageQueryKeys.templateValues(organizationId, chatPersonKey(person)),
    queryFn: fetchContactTemplateValues,
  });
}

/** A person's messages sent from here and not accepted yet: "Sending…" or "Not sent". */
export function useThreadOutbox(person: ChatPerson): readonly OutboxMessage[] {
  return useOutbox(chatPersonKey(person));
}

/** Put a team note the server has taken on top of every read of the person's notes. */
function addToNotes(
  queryClient: QueryClient,
  { organizationId, contactId }: { organizationId: string | null; contactId: string },
  sent: ChatMessage,
): void {
  queryClient.setQueriesData<InfiniteData<ContactActivityPage>>(
    {
      queryKey: contactActivityQueryKeys.list(
        organizationId,
        contactId,
        CONTACT_NOTES_FILTER,
      ),
    },
    (read) => {
      const [first, ...rest] = read?.pages ?? [];
      if (!read || !first || first.rows.some((row) => row.id === sent.id)) return read;
      const rows = [noteEntryOf(sent), ...first.rows];
      const total = first.total === null ? null : first.total + 1;
      return { ...read, pages: [{ ...first, rows, total }, ...rest] };
    },
  );
}

interface SendVars {
  /** Whose stream: with the message, since the screen may show someone else by the time it goes. */
  contactId: string;
  clientId: string;
  channel: ComposerMode;
  body: string;
}

/**
 * Send on a contact's stream (`sendMessage`, `S:1595`, optimistic): the message
 * shows at once as "Sending…", joins the thread when the server accepts it,
 * and turns "Not sent" with a Retry when it fails — no toast, unless `notifyOnError`. The send
 * finishes even if the column moves to another person meanwhile, and switching clinic waits for it
 * (`guardUnsentWork`) while closing the tab asks for as long as it is in the outbox: its text
 * lives in this tab only. A message keeps one idempotency key for life, so a Retry — from any
 * screen — never writes it twice. A team note also joins the person's notes. `onSent` runs once
 * the server has taken it (the task drawer reads its task again after the rules run, D81 T7).
 */
export function useSendMessage(
  person: ChatPerson,
  {
    onSent,
    notifyOnError = false,
  }: {
    onSent?: () => void;
    /** Also say why in a toast — for a screen the member may leave before it fails. */
    notifyOnError?: boolean;
  } = {},
) {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const { contactId } = person;
  const personKey = chatPersonKey(person);
  const { mutate } = useAppMutation<ChatMessage, SendVars>({
    mutationFn: ({ contactId: to, clientId, channel, body }) => {
      const sending = sendContactActivity({
        contactId: to,
        channel,
        body,
        idempotencyKey: clientId,
      });
      guardUnsentWork(sending);
      return sending;
    },
    // Offline it stays "Sending…" and goes by itself; a form's save fails at once instead.
    waitsForInternet: true,
    // A failed send is told where it shows ("Not sent" + "Retry").
    notifyOnError,
  });

  /** The server has a message: into the reads first, then out of the outbox — no frame without it. */
  const accept = useCallback(
    async (message: OutboxMessage, sent: ChatMessage) => {
      const threadKey = messageQueryKeys.thread(organizationId, personKey);
      const notesKey = contactActivityQueryKeys.contact(organizationId, contactId);
      // A read asked for before the write would answer without it, and count as fresh.
      await Promise.all([
        queryClient.cancelQueries({ queryKey: threadKey }),
        queryClient.cancelQueries({ queryKey: notesKey }),
      ]);
      if (message.channel === 'note') {
        addToNotes(queryClient, { organizationId, contactId }, sent);
      }
      queryClient.setQueryData<ChatThreadRead>(threadKey, (read) => {
        // A thread nobody has opened is read whole when they do; one read since the server took
        // the message already holds it — never twice.
        if (!read || read.messages.some((message) => message.id === sent.id)) return read;
        return { ...read, messages: [...read.messages, sent] };
      });
      dropOutbox(personKey, message.clientId);
      const refreshed = [
        threadKey,
        notesKey,
        ...MESSAGE_SIDE_EFFECT_KEYS,
        contactQueryKeys.all,
      ];
      for (const queryKey of refreshed) {
        void queryClient.invalidateQueries({ queryKey });
      }
      onSent?.();
    },
    [organizationId, contactId, personKey, queryClient, onSent],
  );

  const deliver = useCallback(
    (message: OutboxMessage) => {
      // A read already on the way could land after the server took the message but before its
      // answer — the message twice, beside its "Sending…". Drop it (the shown thread stays);
      // `accept` reads the thread again. A thread not read yet keeps its first read.
      const threadKey = messageQueryKeys.thread(organizationId, personKey);
      if (queryClient.getQueryData(threadKey) !== undefined) {
        void queryClient.cancelQueries({ queryKey: threadKey });
      }
      mutate(
        {
          contactId,
          clientId: message.clientId,
          channel: message.channel,
          body: message.body,
        },
        {
          onSuccess: (sent) => void accept(message, sent),
          onError: () => markOutbox(personKey, message.clientId, 'failed'),
        },
      );
    },
    [mutate, contactId, personKey, accept, organizationId, queryClient],
  );

  /** Send a message; blank text sends nothing. */
  const send = useCallback(
    (channel: ComposerMode, body: string) => {
      const text = body.trim();
      if (!text) return;
      const message: OutboxMessage = {
        clientId: crypto.randomUUID(),
        channel,
        body: text,
        at: new Date().toISOString(),
        state: 'sending',
      };
      putOutbox(personKey, message);
      deliver(message);
    },
    [deliver, personKey],
  );

  /** Send a "Not sent" message again. */
  const retry = useCallback(
    (clientId: string) => {
      const message = outboxOf(personKey).find(
        (candidate) => candidate.clientId === clientId,
      );
      if (message?.state !== 'failed') return;
      markOutbox(personKey, clientId, 'sending');
      deliver(message);
    },
    [deliver, personKey],
  );

  /** Give up a "Not sent" message: it is gone, and the tab may close again. */
  const discard = useCallback(
    (clientId: string) => {
      const message = outboxOf(personKey).find(
        (candidate) => candidate.clientId === clientId,
      );
      if (message?.state === 'failed') dropOutbox(personKey, clientId);
    },
    [personKey],
  );

  return { send, retry, discard };
}

/**
 * Resend a message its provider could not deliver ("Not sent" on a stored
 * message) on clinozy-be (`…/resend`). The thread refetches when it is queued
 * again.
 */
export function useResendMessage(person: ChatPerson) {
  const organizationId = useOrganizationId();
  return useAppMutation<ChatMessage, string>({
    mutationFn: (messageId, action) =>
      resendContactActivity({
        contactId: person.contactId,
        activityId: messageId,
        ...action,
      }),
    // A message sent puts its sender on the person's lead and moves the lead's `updated_at`:
    // the lead is read again, so the drawer's next move sends the fresh stamp (L-e).
    invalidateKeys: [
      messageQueryKeys.thread(organizationId, chatPersonKey(person)),
      ...MESSAGE_SIDE_EFFECT_KEYS,
    ],
  });
}
