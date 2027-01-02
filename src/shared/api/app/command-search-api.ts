import { z } from 'zod';

import { api } from '@/core/http/api.ts';

import type {
  CommandSearchPeople,
  CommandSearchResult,
} from './command-search-contracts.ts';
import { contactQueryKeys, isContactSearchable } from './contacts-api.ts';
import { contactNameOf, contactRowWire } from './contacts-contracts.ts';

/*
 * ⌘K's search (`commandSearch`; api-integration §5.11, §6 #1; D158) on clinozy-be: the people
 * `GET /app/contacts?q=` finds — 3+ letters of a name or handle, 4+ digits of a number, or a
 * whole contact number — best match first. Patients, leads and invoices are no longer searched
 * apart: a person opens their patient file or their open lead. The server answers only the
 * people the member can open (`is_openable=true`) — never eight leads they may not open in place
 * of the patient they look for (bug 170).
 */

/** People one search answers with; the menu shows them all. */
export const COMMAND_SEARCH_LIMIT = 8;

/** The filter each kind of people adds to `is_openable=true`. */
const PEOPLE_FILTERS: Record<
  CommandSearchPeople,
  { is_patient?: 'true'; has_open_lead?: 'true' }
> = {
  everyone: {},
  patients: { is_patient: 'true' },
  leads: { has_open_lead: 'true' },
};

/**
 * TanStack Query keys for ⌘K's search, each carrying the organization — under the contacts' keys,
 * so every write that refreshes the people (a lead, a contact, a booking, a patient) refreshes
 * ⌘K's answers too (bug 172). The kind of people asked for is in the key: an answer of every
 * kind never stands in for patients or leads alone, nor the reverse.
 */
export const commandSearchQueryKeys = {
  all: [...contactQueryKeys.all, 'command-search'] as const,
  search: (
    organizationId: string | null,
    query: string,
    people: CommandSearchPeople = 'everyone',
  ) => [...commandSearchQueryKeys.all, organizationId, people, query] as const,
};

/** Whether ⌘K searches what was typed — the contacts search's own rule (CT9). */
export function isCommandSearchQuery(query: string): boolean {
  return isContactSearchable(query);
}

/**
 * The people who match `query` and whom the member can open — a live patient file with
 * `patient:read`, or an open lead in their branches with `lead:read` (`is_openable=true`);
 * patients alone (`is_patient=true`) or people with an open lead alone (`has_open_lead=true`)
 * when `people` says so. The server works `is_openable` out from the signed-in member, so the
 * caller narrows `people` to what the access in force (a View-as role's) can open.
 * None below the search's minimum, unasked.
 */
export async function searchAppCommands(
  query: string,
  { people: kind = 'everyone' }: { people?: CommandSearchPeople } = {},
): Promise<CommandSearchResult> {
  const q = query.trim();
  if (!isCommandSearchQuery(q)) return { people: [], hasMore: false };
  const response = await api.get('/app/contacts', {
    query: {
      q,
      limit: COMMAND_SEARCH_LIMIT,
      is_openable: 'true',
      ...PEOPLE_FILTERS[kind],
    },
  });
  const people = z
    .array(contactRowWire)
    .parse(response.data ?? [])
    .map((row) => ({
      id: row.id,
      name: contactNameOf(row),
      contactNumber: row.contact_number,
      phone: row.primary_phone,
      patientId: row.patient_id,
      patientNumber: row.patient_number,
      openLeadId: row.open_lead_id,
    }));
  return { people, hasMore: response.meta?.pagination?.has_more === true };
}
