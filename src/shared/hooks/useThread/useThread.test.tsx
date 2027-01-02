import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ContactActivitiesApiModule from '@/shared/api/app/contact-activities-api.ts';
import {
  fetchContactMessagingStatus,
  fetchContactTemplateValues,
  fetchContactThread,
  resendContactActivity,
  sendContactActivity,
} from '@/shared/api/app/contact-activities-api.ts';
import { messageQueryKeys } from '@/shared/api/app/messages-api.ts';
import type {
  ChatMessage,
  ChatPerson,
  ChatThreadRead,
} from '@/shared/api/app/messages-contracts.ts';
import { TODAY_REFETCH_MS } from '@/shared/api/app/today-contracts.ts';
import { notify } from '@/shared/notify/index.ts';
import { unsentWork } from '@/shared/tenancy/unsent-work.ts';

import { resetOutboxes } from './thread-outbox.ts';
import {
  useMessagingStatus,
  useResendMessage,
  useSendMessage,
  useTemplateValues,
  useThread,
  useThreadOutbox,
} from './useThread.ts';

vi.mock('@/shared/api/app/contact-activities-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof ContactActivitiesApiModule>()),
  fetchContactThread: vi.fn(),
  sendContactActivity: vi.fn(),
  resendContactActivity: vi.fn(),
  fetchContactMessagingStatus: vi.fn(),
  fetchContactTemplateValues: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

/** A person on clinozy-be: their stream is `/app/contacts/:contact_id/activities`. */
const CONTACT_ID = 'con_anaya0000000000000000';
const CONTACT: ChatPerson = { kind: 'contact', contactId: CONTACT_ID };
/** A second contact, for what a person keeps while the column shows someone else. */
const OTHER: ChatPerson = { kind: 'contact', contactId: 'con_kabir0000000000000000' };

/** One entry of a contact's stream, as the chat column reads it. */
const streamEntry = (id: string, patch: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  channel: 'whatsapp',
  direction: 'received',
  body: 'Is the peel available?',
  deliveryStatus: 'delivered',
  isSystem: false,
  authorId: null,
  taskId: null,
  sentAt: '2026-10-03T04:00:00.000Z',
  ...patch,
});

/** The contact's stream on the mocked clinozy-be. */
let stream: ChatMessage[] = [];

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/**
 * The thread, its outbox and the send hook of one person, sharing one cache.
 * The thread's fields are read during render, as a component would: TanStack
 * re-renders only for the fields a render read.
 */
function renderChat(person: ChatPerson, onSent?: () => void) {
  return renderHook(
    () => {
      const { data, isSuccess, isFetching } = useThread(person);
      return {
        thread: { data, isSuccess, isFetching },
        outbox: useThreadOutbox(person),
        chat: useSendMessage(person, { onSent }),
      };
    },
    { wrapper },
  );
}

beforeEach(() => {
  // 15:00 in the clinic (IST): after every seeded message of the day, whenever the suite runs.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-03T09:30:00Z'));
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(notify.error).mockClear();
  resetOutboxes();
  stream = [streamEntry('act_first')];
  vi.mocked(fetchContactThread).mockImplementation(async () => ({
    thread: null,
    messages: [...stream],
    authors: {},
  }));
  vi.mocked(sendContactActivity).mockImplementation(async ({ channel, body }) => {
    const sent = streamEntry(`act_sent_${stream.length}`, {
      channel,
      direction: 'sent',
      body,
      deliveryStatus: 'queued',
    });
    stream = [...stream, sent];
    return sent;
  });
  vi.mocked(resendContactActivity).mockImplementation(async ({ activityId }) => {
    stream = stream.map((entry) =>
      entry.id === activityId ? { ...entry, deliveryStatus: 'queued' } : entry,
    );
    const queued = stream.find((entry) => entry.id === activityId);
    if (!queued) throw new Error(`no activity ${activityId}`);
    return queued;
  });
  vi.mocked(fetchContactMessagingStatus).mockResolvedValue({
    whatsappDown: false,
    isConnected: false,
  });
  vi.mocked(fetchContactTemplateValues).mockResolvedValue({
    clinicName: 'Cresence Skin Clinic',
    address: '',
    mapsLink: '',
    reviewLink: '',
    freeSlots: [],
  });
});
afterEach(() => {
  // Unmount before the stores reset, so no hook re-renders on the way out.
  cleanup();
  vi.useRealTimers();
  vi.mocked(fetchContactThread).mockReset();
  vi.mocked(sendContactActivity).mockReset();
  vi.mocked(resendContactActivity).mockReset();
  vi.mocked(fetchContactMessagingStatus).mockReset();
  vi.mocked(fetchContactTemplateValues).mockReset();
  client.clear();
  resetOutboxes();
});

describe('the reads', () => {
  it('reads a contact’s stream, status and template values from clinozy-be', async () => {
    const { result } = renderHook(
      () => ({
        thread: useThread(CONTACT),
        status: useMessagingStatus(),
        values: useTemplateValues(CONTACT),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.thread.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.status.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.values.isSuccess).toBe(true));

    expect(fetchContactThread).toHaveBeenCalledWith(CONTACT_ID);
    expect(result.current.thread.data).toEqual({
      thread: null,
      messages: [streamEntry('act_first')],
      authors: {},
    });
    expect(result.current.status.data).toEqual({
      whatsappDown: false,
      isConnected: false,
    });
    expect(result.current.values.data?.clinicName).toBe('Cresence Skin Clinic');
  });
});

describe('sending', () => {
  it('sends through clinozy-be with the action’s key and moves the message into the thread', async () => {
    const { result } = renderChat(CONTACT);
    await waitFor(() => expect(result.current.thread.isSuccess).toBe(true));

    act(() => result.current.chat.send('call', '  No answer  '));
    expect(result.current.outbox).toEqual([
      expect.objectContaining({ body: 'No answer', channel: 'call', state: 'sending' }),
    ]);

    await waitFor(() => expect(result.current.outbox).toEqual([]));
    expect(sendContactActivity).toHaveBeenCalledWith({
      contactId: CONTACT_ID,
      channel: 'call',
      body: 'No answer',
      idempotencyKey: expect.any(String),
    });
    await waitFor(() =>
      expect(result.current.thread.data?.messages.map((message) => message.body)).toEqual(
        ['Is the peel available?', 'No answer'],
      ),
    );
  });

  it('has the tab ask before it closes, and a clinic switch wait, while a message goes out', async () => {
    const answer = Promise.withResolvers<ChatMessage>();
    vi.mocked(sendContactActivity).mockReturnValueOnce(answer.promise);
    const { result } = renderChat(CONTACT);
    await waitFor(() => expect(result.current.thread.isSuccess).toBe(true));
    act(() => result.current.chat.send('whatsapp', 'On our way'));
    await waitFor(() => expect(sendContactActivity).toHaveBeenCalled());

    const settled = vi.fn();
    const waiting = unsentWork.settle?.(5_000).then(settled);
    await act(async () => undefined);
    expect(settled).not.toHaveBeenCalled();

    await act(async () => {
      answer.resolve(streamEntry('act_sent', { direction: 'sent', body: 'On our way' }));
      await waiting;
    });
    expect(settled).toHaveBeenCalledOnce();
  });

  it('sends nothing for blank text', async () => {
    const { result } = renderChat(CONTACT);
    act(() => result.current.chat.send('whatsapp', '   '));
    expect(result.current.outbox).toEqual([]);
    expect(sendContactActivity).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.thread.isSuccess).toBe(true));
  });

  it('marks a failed send "Not sent" without a toast, and a retry sends it', async () => {
    vi.mocked(sendContactActivity).mockRejectedValueOnce(new Error('offline'));
    const { result } = renderChat(CONTACT);
    await waitFor(() => expect(result.current.thread.isSuccess).toBe(true));

    act(() => result.current.chat.send('instagram', 'Calling at 11'));
    await waitFor(() =>
      expect(result.current.outbox).toEqual([
        expect.objectContaining({ body: 'Calling at 11', state: 'failed' }),
      ]),
    );
    expect(notify.error).not.toHaveBeenCalled();

    const clientId = result.current.outbox[0]?.clientId ?? '';
    act(() => result.current.chat.retry(clientId));
    expect(result.current.outbox[0]?.state).toBe('sending');
    await waitFor(() => expect(result.current.outbox).toEqual([]));
    expect(sendContactActivity).toHaveBeenCalledTimes(2);
    await waitFor(() =>
      expect(result.current.thread.data?.messages.at(-1)?.body).toBe('Calling at 11'),
    );
  });

  it('tells the host once the server took a message — never for a failed send (D81 T7)', async () => {
    const onSent = vi.fn();
    vi.mocked(sendContactActivity).mockRejectedValueOnce(new Error('offline'));
    const { result } = renderChat(CONTACT, onSent);
    await waitFor(() => expect(result.current.thread.isSuccess).toBe(true));

    act(() => result.current.chat.send('whatsapp', 'Hello'));
    await waitFor(() =>
      expect(result.current.outbox).toEqual([
        expect.objectContaining({ body: 'Hello', state: 'failed' }),
      ]),
    );
    expect(onSent).not.toHaveBeenCalled();

    act(() => result.current.chat.send('call', 'Called back'));
    await waitFor(() => expect(onSent).toHaveBeenCalledOnce());
  });

  it('keeps a person’s unsent message while the column shows someone else', async () => {
    vi.mocked(sendContactActivity).mockRejectedValueOnce(new Error('offline'));
    const first = renderChat(CONTACT);
    await waitFor(() => expect(first.result.current.thread.isSuccess).toBe(true));
    act(() => first.result.current.chat.send('instagram', 'Still there?'));
    await waitFor(() => expect(first.result.current.outbox[0]?.state).toBe('failed'));
    first.unmount();

    const other = renderChat(OTHER);
    await waitFor(() => expect(other.result.current.thread.isSuccess).toBe(true));
    expect(other.result.current.outbox).toEqual([]);
    other.unmount();
    const back = renderChat(CONTACT);
    expect(back.result.current.outbox).toEqual([
      expect.objectContaining({ body: 'Still there?', state: 'failed' }),
    ]);
    // Its stale copy refetches on mount; let that land inside the test.
    await waitFor(() => expect(back.result.current.thread.isFetching).toBe(false));
  });
});

describe('resending a stored failed message', () => {
  it('resends a failed entry through clinozy-be and refetches the stream', async () => {
    stream = [streamEntry('act_failed', { direction: 'sent', deliveryStatus: 'failed' })];
    const { result } = renderHook(
      () => {
        const { data, isSuccess } = useThread(CONTACT);
        return { thread: { data, isSuccess }, resend: useResendMessage(CONTACT) };
      },
      { wrapper },
    );
    await waitFor(() => expect(result.current.thread.isSuccess).toBe(true));

    await act(() => result.current.resend.mutateAsync('act_failed'));

    expect(resendContactActivity).toHaveBeenCalledWith({
      contactId: CONTACT_ID,
      activityId: 'act_failed',
      idempotencyKey: expect.any(String),
    });
    await waitFor(() =>
      expect(result.current.thread.data?.messages[0]?.deliveryStatus).toBe('queued'),
    );
  });

  it('reads the person’s lead again — the resend can put its sender on the lead’s team (L-e)', async () => {
    stream = [streamEntry('act_failed', { direction: 'sent', deliveryStatus: 'failed' })];
    const LEAD = ['app', 'leads', 'org_test', 'detail', 'lead_anaya0000000000000000'];
    client.setQueryData(LEAD, { id: 'lead_anaya0000000000000000' });
    const { result } = renderHook(() => useResendMessage(CONTACT), { wrapper });
    await act(() => result.current.mutateAsync('act_failed'));
    expect(client.getQueryState(LEAD)?.isInvalidated).toBe(true);
  });
});

describe('the edges of a send', () => {
  it('sends again only a message that is "Not sent" — one still sending, or unknown, is left alone', async () => {
    let finish: ((message: ChatMessage) => void) | undefined;
    vi.mocked(sendContactActivity).mockImplementationOnce(
      () =>
        new Promise<ChatMessage>((resolve) => {
          finish = resolve;
        }),
    );
    const { result } = renderChat(CONTACT);
    await waitFor(() => expect(result.current.thread.isSuccess).toBe(true));

    act(() => result.current.chat.send('whatsapp', 'On my way'));
    const clientId = result.current.outbox[0]?.clientId ?? '';
    expect(result.current.outbox[0]?.state).toBe('sending');
    await waitFor(() => expect(sendContactActivity).toHaveBeenCalledOnce());

    act(() => result.current.chat.retry(clientId));
    act(() => result.current.chat.retry('no-such-message'));
    await act(async () => Promise.resolve());
    expect(sendContactActivity).toHaveBeenCalledOnce();
    expect(result.current.outbox[0]?.state).toBe('sending');

    finish?.(streamEntry('msg_on_my_way', { direction: 'sent', body: 'On my way' }));
    await waitFor(() => expect(result.current.outbox).toEqual([]));
  });
});

// Bug 209: what a colleague saves on another computer joins the open column on Today's beat.
describe('the open thread reads again on its own', () => {
  /** Let the fetches and the renders they cause land, on the faked clock. */
  // TanStack hands its renders to a real `setTimeout` (only the beat's interval is faked).
  const settle = () =>
    act(async () => {
      let ticks = 3;
      while (ticks > 0) {
        ticks -= 1;
        await vi.advanceTimersByTimeAsync(0);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });
  const bodies = (messages: ChatMessage[] | undefined) =>
    messages?.map((message) => message.body);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  });

  it('shows a server-side new entry after one beat, keeping the shown messages meanwhile', async () => {
    const { result, unmount } = renderChat(CONTACT);
    await settle();
    expect(bodies(result.current.thread.data?.messages)).toEqual([
      'Is the peel available?',
    ]);

    stream = [
      ...stream,
      streamEntry('act_payment', { isSystem: true, body: 'Payment received: ₹4,130.00' }),
    ];
    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS - 1));
    expect(fetchContactThread).toHaveBeenCalledTimes(1);
    expect(bodies(result.current.thread.data?.messages)).toEqual([
      'Is the peel available?',
    ]);

    await act(() => vi.advanceTimersByTimeAsync(1));
    await settle();
    expect(fetchContactThread).toHaveBeenCalledTimes(2);
    expect(bodies(result.current.thread.data?.messages)).toEqual([
      'Is the peel available?',
      'Payment received: ₹4,130.00',
    ]);

    // Only while a column shows it.
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS * 2));
    expect(fetchContactThread).toHaveBeenCalledTimes(2);
  });

  it('waits while a message is sending — a beat mid-send neither drops nor doubles it', async () => {
    const answer = Promise.withResolvers<ChatMessage>();
    const sent = streamEntry('act_sent', { direction: 'sent', body: 'On our way' });
    vi.mocked(sendContactActivity).mockReturnValueOnce(answer.promise);
    const { result } = renderChat(CONTACT);
    await settle();

    act(() => result.current.chat.send('whatsapp', 'On our way'));
    // The server has taken it; its answer is still on the way.
    stream = [...stream, sent];
    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS * 2));
    expect(fetchContactThread).toHaveBeenCalledTimes(1);
    expect(result.current.outbox).toEqual([
      expect.objectContaining({ body: 'On our way', state: 'sending' }),
    ]);

    await act(async () => answer.resolve(sent));
    await settle();
    expect(result.current.outbox).toEqual([]);
    expect(bodies(result.current.thread.data?.messages)).toEqual([
      'Is the peel available?',
      'On our way',
    ]);

    // The beat is back once nothing is sending.
    stream = [...stream, streamEntry('act_reply', { body: 'Thanks' })];
    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS));
    await settle();
    expect(bodies(result.current.thread.data?.messages)).toEqual([
      'Is the peel available?',
      'On our way',
      'Thanks',
    ]);
  });

  it('never adds a sent message twice when a read since the server took it holds it', async () => {
    const answer = Promise.withResolvers<ChatMessage>();
    const sent = streamEntry('act_sent', { direction: 'sent', body: 'On our way' });
    vi.mocked(sendContactActivity).mockReturnValueOnce(answer.promise);
    const { result } = renderChat(CONTACT);
    await settle();
    act(() => result.current.chat.send('whatsapp', 'On our way'));

    // Another save (a payment) reads the thread again after the server took the message.
    stream = [...stream, sent];
    await act(() => client.refetchQueries({ queryKey: messageQueryKeys.all }));
    // The send's own read again after it is taken stays on the way.
    vi.mocked(fetchContactThread).mockReturnValueOnce(new Promise(() => undefined));

    await act(async () => answer.resolve(sent));
    await settle();
    expect(result.current.outbox).toEqual([]);
    const [thread] = client.getQueryCache().findAll({ queryKey: messageQueryKeys.all });
    expect(
      (thread?.state.data as ChatThreadRead | undefined)?.messages.map(
        (message) => message.id,
      ),
    ).toEqual(['act_first', 'act_sent']);
  });

  it('drops a read already on the way when a send starts — the message never shows twice', async () => {
    const answer = Promise.withResolvers<ChatMessage>();
    const sent = streamEntry('act_sent', { direction: 'sent', body: 'On our way' });
    vi.mocked(sendContactActivity).mockReturnValueOnce(answer.promise);
    const { result } = renderChat(CONTACT);
    await settle();

    // A read starts (another save refreshes the thread) and answers only after the server
    // took the message.
    const late = Promise.withResolvers<ChatThreadRead>();
    vi.mocked(fetchContactThread).mockReturnValueOnce(late.promise);
    void client.refetchQueries({ queryKey: messageQueryKeys.all });
    await settle();
    act(() => result.current.chat.send('whatsapp', 'On our way'));
    await act(async () =>
      late.resolve({ thread: null, messages: [...stream, sent], authors: {} }),
    );
    await settle();
    expect(bodies(result.current.thread.data?.messages)).toEqual([
      'Is the peel available?',
    ]);
    expect(result.current.outbox).toHaveLength(1);

    stream = [...stream, sent];
    await act(async () => answer.resolve(sent));
    await settle();
    expect(result.current.outbox).toEqual([]);
    expect(bodies(result.current.thread.data?.messages)).toEqual([
      'Is the peel available?',
      'On our way',
    ]);
  });
});
