import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';

import {
  organizationCheckInEdit,
  organizationReviewEdit,
} from '@/lib/routes/patient-file-builders.ts';
import type { FeedbackItem } from '@/shared/api/app/feedback-contracts.ts';
import { patientName } from '@/shared/api/app/patients-contracts.ts';

import { usePatientFileContext } from '../../patient-file-context.ts';
import { FeedbackCard } from '../FeedbackCard/index.ts';
import { LogFeedbackPicker } from '../LogFeedbackPicker/index.ts';
import { useFeedbackAccess } from './use-feedback-access.ts';

/** Props of {@link PatientFeedback}. */
export interface PatientFeedbackProps {
  /** The section it sits on — the drawers it opens keep it behind them (`?from=`). */
  from: 'overview' | 'timeline';
}

/**
 * The patient's Feedback (KICKOFF §6.6 Feedback): the Feedback card, the Log feedback picker its
 * "Log feedback ⌄" opens, and a card's Edit — its check-in or review drawer over this section.
 * On Clinical notes, and on the Overview for a member who logs reviews but may not open Clinical
 * notes (bug 165, VC9 — `feedbackSectionOf`).
 */
export function PatientFeedback({ from }: PatientFeedbackProps) {
  const { organizationSlug = '' } = useParams({ strict: false });
  const navigate = useNavigate();
  const { patientId, file } = usePatientFileContext();
  const access = useFeedbackAccess();
  const [logging, setLogging] = useState(false);

  const edit = (item: FeedbackItem) =>
    void navigate({
      ...(item.kind === 'checkIn'
        ? organizationCheckInEdit(organizationSlug, patientId, item.id)
        : organizationReviewEdit(organizationSlug, patientId, item.id)),
      search: { from },
    });

  return (
    <>
      <FeedbackCard
        patientId={patientId}
        access={access}
        onLog={() => setLogging(true)}
        onEdit={edit}
      />
      {logging && file ? (
        <LogFeedbackPicker
          patientId={patientId}
          patientName={patientName(file.patient)}
          from={from}
          access={access}
          onClose={() => setLogging(false)}
        />
      ) : null}
    </>
  );
}
