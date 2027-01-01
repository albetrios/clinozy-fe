import { useTranslation } from 'react-i18next';

import { useMeContext } from '@/shared/hooks/useMeContext/index.ts';

import { LEAVE_CLINIC_KEYS, LEAVE_CLINIC_NS } from './leave-clinic-confirm.constants.ts';

/** The active clinic's name, or "this clinic" while it is unknown or blank. */
export function useClinicName(): string {
  const { t } = useTranslation(LEAVE_CLINIC_NS);
  const clinicName = useMeContext().data?.activeOrganization?.name?.trim();
  return clinicName || t(LEAVE_CLINIC_KEYS.clinicFallback); // NOSONAR(S6606): a blank name falls back too
}
