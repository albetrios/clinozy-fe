import { useLocation, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useCallback } from 'react';

import { organizationPatients } from '@/lib/routes/patients-builders.ts';
import type { PatientDrawerPrefill } from '@/shared/components/PatientDrawer/index.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useCreateRefusal } from '@/shared/hooks/useCreateRefusal/index.ts';
import { useIsStillAt } from '@/shared/hooks/useIsStillAt/index.ts';

import { validatePatientCreateSearch } from '../../patients.dialog-search.ts';
import { validatePatientsSearch } from '../../patients.search.ts';

/** The dialog the Patients URL opens over the list (KICKOFF §4, D24). */
export type PatientsDialogRoute =
  | { kind: 'none' }
  /** `/patients/create` — New patient, prefilled from `?name=&phone=&fromLead=` (`S:31`). */
  | { kind: 'create'; prefill: PatientDrawerPrefill };

/** The dialog, and how it closes: back to the list with the list's own params. */
export interface PatientsDialogRouteState {
  dialog: PatientsDialogRoute;
  close: () => void;
}

const CREATE_PATH = /\/patients\/create\/?$/;

/**
 * Which dialog the URL opens over the Patients list — the room's dialog route
 * renders nothing, so the page reads it here. A member without Create who
 * follows a create link lands back on the list with the permission toast.
 * `close` returns to the list with its view, search, filters and sort, and
 * nothing of the drawer's: the prefill's name and mobile leave the URL with it.
 */
export function usePatientsDialogRoute(): PatientsDialogRouteState {
  const { organizationSlug = '' } = useParams({ strict: false });
  const pathname = useLocation({ select: (location) => location.pathname });
  const search: Record<string, unknown> = useSearch({ strict: false });
  const navigate = useNavigate();
  const isStillAt = useIsStillAt();
  const access = useAppAccess();

  const close = useCallback(() => {
    if (!isStillAt()) return;
    void navigate({
      ...organizationPatients(organizationSlug),
      search: (current: Record<string, unknown>) => validatePatientsSearch(current),
      hash: true,
      replace: true,
    });
  }, [isStillAt, navigate, organizationSlug]);

  const isCreate = CREATE_PATH.test(pathname);
  const refused = useCreateRefusal({
    path: isCreate ? pathname : null,
    allowed: access.isResolved ? access.can('patients', 'create') : undefined,
    close,
  });

  if (!isCreate || refused) return { dialog: { kind: 'none' }, close };
  // The prefill is parsed again here: from the list's own match the router
  // hands back the URL's raw values, not the create route's.
  const { name, phone, fromLead } = validatePatientCreateSearch(search);
  return {
    dialog: { kind: 'create', prefill: { name, phone, leadId: fromLead } },
    close,
  };
}
