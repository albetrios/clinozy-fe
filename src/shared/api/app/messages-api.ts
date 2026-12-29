/*
 * The messaging domain's query keys. Every chat column reads a contact's
 * stream on clinozy-be (`contact-activities-api.ts`); the fixture world's
 * lead and patient threads are test support only
 * (`fixtures/chat.fixtures.ts`), never imported by shipped code —
 * `pnpm build:check` fails a build that carries a fixture chunk.
 */

/** TanStack Query keys for the messaging domain, per organization and person (`chatPersonKey`). */
export const messageQueryKeys = {
  all: ['app', 'messages'] as const,
  thread: (organizationId: string | null, personKey: string) =>
    [...messageQueryKeys.all, organizationId, 'thread', personKey] as const,
  templateValues: (organizationId: string | null, personKey: string) =>
    [...messageQueryKeys.all, organizationId, 'template-values', personKey] as const,
  status: (organizationId: string | null) =>
    [...messageQueryKeys.all, organizationId, 'status'] as const,
  /** clinozy-be's messaging status — a contact's chat (`contact-activities-api.ts`). */
  liveStatus: (organizationId: string | null) =>
    [...messageQueryKeys.status(organizationId), 'live'] as const,
};

/**
 * The reads a send can change besides the thread, by the `['app', <domain>]`
 * prefix each room keeps its queries under: the lead (status, last touch,
 * involved people, unread — the Leads room and drawer), the rule tasks a reply
 * closes (Tasks, Today) and a patient's new contact thread.
 */
export const MESSAGE_SIDE_EFFECT_KEYS = [
  ['app', 'leads'],
  ['app', 'tasks'],
  ['app', 'contact-threads'],
] as const;
