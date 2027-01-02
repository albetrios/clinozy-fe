import { readsMedicalDetails } from '@/shared/api/app/patient-allergies.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';

import { useReviewAccess } from '../../hooks/useReviewAccess/index.ts';
import type { FeedbackAccess } from '../FeedbackCard/index.ts';

/**
 * What the member may do with the patient's feedback, by the codes in force (a View-as preview's
 * too — a role changed while the file is open follows them): check-ins by Patients edit
 * (`patient:update`), their removal also by Patients delete (VC8); reviews by their own codes
 * (clinozy-be D83 (4)) — so Marketing logs reviews while the file stays shut to it.
 */
export function useFeedbackAccess(): FeedbackAccess {
  const access = useAppAccess();
  const reviews = useReviewAccess();
  const checkIns = access.isResolved && access.can('patients', 'edit');
  return {
    // How the patient feels is a medical detail (PF26): Marketing reads the reviews only.
    readsCheckIns: access.isResolved && readsMedicalDetails(access),
    checkIns,
    removeCheckIn: checkIns && access.can('patients', 'delete'),
    logReview: reviews.log,
    editReview: reviews.edit,
    removeReview: reviews.remove,
  };
}
