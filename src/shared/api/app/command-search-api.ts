import { z } from 'zod';

import { api } from '@/core/http/api.ts';

import type { CommandSearchResult } from './command-search-contracts.ts';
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

/**
 * TanStack Query keys for ⌘K's search, each carrying the organization — under the contacts' keys,
 * so every write that refreshes the people (a lead, a contact, a booking, a patient) refreshes
 * ⌘K's answers too (bug 172). Patients only is in the key: an answer of both kinds never stands
 * in for it.
 */
export const commandSearchQueryKeys = {
  all: [...contactQueryKeys.all, 'command-search'] as const,
  search: (organizationId: string | null, query: string, patientsOnly = false) =>
    [
      ...commandSearchQueryKeys.all,
      organizationId,
      patientsOnly ? 'patients' : 'everyone',
      query,
    ] as const,
};

/** Whether ⌘K searches what was typed — the contacts search's own rule (CT9). */
export function isCommandSearchQuery(query: string): boolean {
  return isContactSearchable(query);
}

/**
 * The people who match `query` and whom the member can open — a live patient file with
 * `patient:read`, or an open lead in their branches with `lead:read` (`is_openable=true`);
 * patients alone when `patientsOnly` (the Write prescription finder, a member without Leads).
 * None below the search's minimum, unasked.
 */
export async function searchAppCommands(
  query: string,
  { patientsOnly = false }: { patientsOnly?: boolean } = {},
): Promise<CommandSearchResult> {
  const q = query.trim();
  if (!isCommandSearchQuery(q)) return { people: [], hasMore: false };
  const response = await api.get('/app/contacts', {
    query: {
      q,
      limit: COMMAND_SEARCH_LIMIT,
      is_openable: 'true',
      ...(patientsOnly ? { is_patient: 'true' as const } : {}),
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
