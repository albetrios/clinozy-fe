import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as contactActivitiesApi from '@/shared/api/app/contact-activities-api.ts';
import type { ChatMessage, ChatPerson } from '@/shared/api/app/messages-contracts.ts';
import { chatPersonKey } from '@/shared/api/app/messages-contracts.ts';
import { clearDrafts } from '@/shared/hooks/useKeptDraft/index.ts';
import { writeDraft } from '@/shared/hooks/useKeptDraft/kept-drafts.ts';
import { resetOutboxes } from '@/shared/hooks/useThread/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';

import { CHAT_COLUMN_TEST_IDS as ids } from './chat-column.constants.ts';
import type { ChatContact } from './chat-composer.ts';
import { ChatColumn, type ChatColumnProps } from './ChatColumn.tsx';

/*
 * The composer's channel while the person's details are still on their way (bug 22): the host
 * shows the thread first, `isContactPending`, and passes the details once they are read.
 */

vi.mock('@/shared/api/app/contact-activities-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof contactActivitiesApi>()),
  fetchContactThread: vi.fn(),
  sendContactActivity: vi.fn(),
  fetchContactMessagingStatus: vi.fn(async () => ({
    whatsappDown: false,
    isConnected: true,
  })),
  fetchContactTemplateValues: vi.fn(async () => ({
    clinicName: 'Cresence Skin',
    address: '',
    mapsLink: '',
    reviewLink: '',
    freeSlots: [],
  })),
}));

const NEHA_STREAM: ChatPerson = {
  kind: 'contact',
  contactId: 'con_neha00000000000000000',
};
/** Neha as the host's record has her — nothing about her channels yet. */
const NEHA: ChatContact = {
  name: 'Neha Patel',
  phone: '+919879521034',
  isPatient: false,
};
/** Her details once read. */
const details = (patch: Partial<ChatContact> = {}): ChatContact => ({
  ...NEHA,
  onWhatsApp: true,
  instagram: null,
  defaultChannel: 'whatsapp',
  preferences: [],
  ...patch,
});
const NOT_ON_WHATSAPP = details({ onWhatsApp: false });

const received = (channel: 'whatsapp' | 'instagram'): ChatMessage => ({
  id: `msg_neha_${channel}`,
  channel,
  direction: 'received',
  body: 'Is Saturday possible?',
  deliveryStatus: 'delivered',
  isSystem: false,
  authorId: null,
  taskId: null,
  sentAt: '2026-10-03T05:10:00.000Z',
});
const threadOf = (messages: ChatMessage[]) =>
  vi
    .mocked(contactActivitiesApi.fetchContactThread)
    .mockResolvedValue({ thread: null, messages, authors: {} });

let client: QueryClient;
/** The chat open on Neha; `show` passes what the host has next. */
async function openChat(first: Partial<ChatColumnProps> = {}) {
  const ui = (props: Partial<ChatColumnProps>) => (
    <QueryClientProvider client={client}>
      <ChatColumn person={NEHA_STREAM} contact={NEHA} {...props} />
    </QueryClientProvider>
  );
  const view = render(ui({ isContactPending: true, ...first }));
  await screen.findByTestId(ids.textarea);
  return {
    user: userEvent.setup(),
    show: (next: Partial<ChatColumnProps>) => view.rerender(ui(next)),
  };
}

const textarea = () => screen.getByTestId(ids.textarea);
const sendButton = () => screen.getByTestId(ids.send);
const shownMode = () => screen.getByTestId(ids.composer).dataset.mode;
const sent = () => vi.mocked(contactActivitiesApi.sendContactActivity);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  signInTestMember();
  resetOutboxes();
  clearDrafts();
  sent().mockReset();
  sent().mockReturnValue(new Promise(() => {}));
  threadOf([]);
});
afterEach(() => {
  cleanup();
  client.clear();
  resetOutboxes();
  clearDrafts();
});

describe('the channel once the details arrive', () => {
  it('opens on Log call the first time for a person who is not on WhatsApp', async () => {
    const { show } = await openChat();
    show({ contact: NOT_ON_WHATSAPP });
    expect(shownMode()).toBe('call');
    expect(sendButton()).toHaveTextContent('Log call');
    expect(sendButton()).toBeEnabled();
  });

  it.each([
    ['call', details({ defaultChannel: 'call' })],
    ['instagram', details({ defaultChannel: 'instagram', instagram: '@neha.p' })],
    ['whatsapp', details()],
  ])('uses the default channel %s the first time', async (mode, contact) => {
    const { show } = await openChat();
    show({ contact });
    expect(shownMode()).toBe(mode);
    expect(sendButton()).toBeEnabled();
  });

  it('chooses again over a draft kept from an earlier visit, and keeps the draft', async () => {
    writeDraft(chatPersonKey(NEHA_STREAM), 'Half a thought');
    const { show } = await openChat();
    show({ contact: details({ defaultChannel: 'call' }) });
    expect(shownMode()).toBe('call');
    expect(textarea()).toHaveValue('Half a thought');
  });

  it('stays where it is when a message on another channel is polled in later', async () => {
    const contact = details({ defaultChannel: 'call', instagram: '@neha.p' });
    const { show } = await openChat();
    show({ contact });
    expect(shownMode()).toBe('call');
    threadOf([received('instagram')]);
    await client.refetchQueries();
    await screen.findByText('Is Saturday possible?');
    expect(shownMode()).toBe('call');
  });

  it('keeps the channel the host asked for', async () => {
    const compose = { mode: 'whatsapp' as const, at: 1 };
    const { show } = await openChat({ compose });
    show({ contact: details({ defaultChannel: 'call' }), compose });
    expect(shownMode()).toBe('whatsapp');
  });

  it('keeps WhatsApp after a starter', async () => {
    const { user, show } = await openChat();
    await user.click(screen.getByRole('button', { name: 'Say hello' }));
    show({ contact: details({ defaultChannel: 'call' }) });
    expect(shownMode()).toBe('whatsapp');
  });

  it('offers no switch to a channel the person does not have', async () => {
    threadOf([received('whatsapp')]);
    const { user } = await openChat({
      isContactPending: false,
      contact: details({
        onWhatsApp: false,
        instagram: '@neha.p',
        defaultChannel: 'instagram',
      }),
    });
    await user.click(screen.getByRole('tab', { name: 'Instagram' }));
    expect(shownMode()).toBe('instagram');
    expect(screen.queryByTestId(ids.mismatch)).not.toBeInTheDocument();
  });
});

describe('limit 22-a: Send pressed before the details arrive', () => {
  it('holds a click and Enter, keeps the text, then sends once she is known to be on WhatsApp', async () => {
    const { user, show } = await openChat();
    await user.type(textarea(), 'Hello Neha{Enter}');
    expect(sendButton()).toBeDisabled();
    await user.click(sendButton());
    expect(sent()).not.toHaveBeenCalled();
    expect(textarea()).toHaveValue('Hello Neha');

    show({ contact: details() });
    expect(sendButton()).toBeEnabled();
    await user.click(sendButton());
    await waitFor(() =>
      expect(sent()).toHaveBeenCalledWith(
        expect.objectContaining({ channel: 'whatsapp', body: 'Hello Neha' }),
      ),
    );
  });

  it('holds a starter’s and a template’s message too', async () => {
    const { user } = await openChat();
    await user.click(screen.getByRole('button', { name: 'Say hello' }));
    await user.keyboard('{Enter}');
    await user.clear(textarea());
    await user.type(textarea(), '/after');
    await user.click(await screen.findByTestId(`${ids.template}-aftercare`));
    await user.keyboard('{Enter}');
    expect(sent()).not.toHaveBeenCalled();
    expect(textarea()).not.toHaveValue('');
  });

  it('logs a call meanwhile', async () => {
    const { user } = await openChat();
    await user.click(screen.getByRole('tab', { name: 'Call log' }));
    await user.type(textarea(), 'Spoke to her{Enter}');
    await waitFor(() =>
      expect(sent()).toHaveBeenCalledWith(expect.objectContaining({ channel: 'call' })),
    );
  });
});

describe('limit 22-b: a channel picked or text typed before the details arrive', () => {
  it('keeps the picked channel', async () => {
    const { user, show } = await openChat();
    await user.click(screen.getByRole('tab', { name: 'Note' }));
    show({ contact: details({ defaultChannel: 'call' }) });
    expect(shownMode()).toBe('note');
  });

  it('keeps half-typed text and its channel', async () => {
    const { user, show } = await openChat();
    await user.type(textarea(), 'Saturday at');
    show({ contact: details({ defaultChannel: 'call' }) });
    expect(shownMode()).toBe('whatsapp');
    expect(textarea()).toHaveValue('Saturday at');
  });

  it('leaves a picked WhatsApp the person does not have, with the text', async () => {
    const { user, show } = await openChat();
    await user.click(screen.getByRole('tab', { name: 'WhatsApp' }));
    await user.type(textarea(), 'Saturday at');
    show({ contact: NOT_ON_WHATSAPP });
    expect(shownMode()).toBe('call');
    expect(textarea()).toHaveValue('Saturday at');
  });
});

describe('limit 22-c: the details cannot be read', () => {
  it('offers WhatsApp as before', async () => {
    const { user, show } = await openChat();
    show({ isContactPending: false });
    expect(shownMode()).toBe('whatsapp');
    await user.type(textarea(), 'Hello{Enter}');
    await waitFor(() =>
      expect(sent()).toHaveBeenCalledWith(
        expect.objectContaining({ channel: 'whatsapp' }),
      ),
    );
  });
});

describe('limit 22-d: a colleague changes the number’s mark while the chat is open', () => {
  it('leaves WhatsApp once the number is not on it, and keeps the text', async () => {
    const { user, show } = await openChat({
      isContactPending: false,
      contact: details(),
    });
    await user.click(screen.getByRole('tab', { name: 'WhatsApp' }));
    await user.type(textarea(), 'Saturday at');
    show({ contact: NOT_ON_WHATSAPP });
    expect(shownMode()).toBe('call');
    expect(textarea()).toHaveValue('Saturday at');
    expect(screen.queryByRole('tab', { name: 'WhatsApp' })).not.toBeInTheDocument();
  });

  it('takes Retry off a failed WhatsApp once the number is not on it', async () => {
    const failed: ChatMessage = {
      ...received('whatsapp'),
      direction: 'sent',
      deliveryStatus: 'failed',
    };
    threadOf([failed]);
    const { show } = await openChat({ isContactPending: false, contact: details() });
    expect(screen.getByTestId(ids.retry)).toBeInTheDocument();
    show({ contact: NOT_ON_WHATSAPP });
    expect(screen.queryByTestId(ids.retry)).not.toBeInTheDocument();
  });
});
