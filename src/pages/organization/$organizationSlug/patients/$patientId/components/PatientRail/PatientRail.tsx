import { cn } from '@/lib/utils.ts';
import type { PatientAllergies } from '@/shared/api/app/patient-allergies.ts';
import type { PatientFile } from '@/shared/api/app/patient-file-contracts.ts';
import { patientName } from '@/shared/api/app/patients-contracts.ts';

import { PATIENT_RAIL_TEST_ID } from './patient-rail.constants.ts';
import { RailAbout } from './rail-about.tsx';
import { RailAllergies } from './rail-allergies.tsx';
import { RailIdentity } from './rail-identity.tsx';
import { RailReach } from './rail-reach.tsx';
import { type RailMoney, RailUpNext, type RailUpNextActions } from './rail-up-next.tsx';

/** Props of {@link PatientRail}. */
export interface PatientRailProps {
  file: PatientFile;
  /**
   * Identity only — a member who reads the billing sections alone (the
   * Accountant, Q-F1, AMBER A-F14): Reach, About and Up next hide.
   */
  limited?: boolean;
  /** Their allergies as the member may see them — `hidden` draws nothing. */
  allergies: PatientAllergies;
  /** The member reads the bookings (`appointment:read`) — without it no next visit shows. */
  readsVisits: boolean;
  /** The member reads medical details — without it no Feedback row, how the patient feels (PF26). */
  readsMedical: boolean;
  /**
   * The member holds the review codes (clinozy-be D83 (4)) — without medical details (Marketing,
   * bug 165) the Feedback row still shows, its reviews only.
   */
  readsReviews?: boolean;
  /** "Edit contact" — hidden without Patients edit. */
  onEditContact?: () => void;
  /** Book / Reschedule, Collect and Feedback — each hidden when the member can't. */
  actions: RailUpNextActions;
  /** What she owes, masked with the file — only for a member who sees billing. */
  money?: RailMoney;
  /** The rail's tier rule (the layout's: from `lg` with Activity closed, from `xl` open). */
  className?: string;
}

/**
 * The patient file's rail (KICKOFF §6.6 Rail; H:712–727): 288px at the
 * inline start of the main card, its identity fixed at the top, Reach, the
 * allergies and About scrolling between, Up next fixed at the bottom. Each part shows by
 * its own permission: the person to everyone who reads the file's care, the
 * next visit with the bookings, what she owes with billing, the Feedback row with the medical
 * details (bug 71) or, its reviews only, with the review codes (bug 165). The
 * layout decides when it shows (D23).
 */
export function PatientRail({
  file,
  limited = false,
  allergies,
  readsVisits,
  readsMedical,
  readsReviews = false,
  onEditContact,
  actions,
  money,
  className,
}: PatientRailProps) {
  return (
    <aside
      aria-label={patientName(file.patient)}
      data-testid={PATIENT_RAIL_TEST_ID}
      className={cn(
        'bg-card min-h-0 w-72 flex-none flex-col overflow-hidden border-e',
        className,
      )}
    >
      <RailIdentity patient={file.patient} onEditContact={onEditContact} />
      {limited ? null : (
        <>
          <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
            <RailReach file={file} />
            <RailAllergies allergies={allergies} />
            <RailAbout file={file} />
          </div>
          <RailUpNext
            file={file}
            readsVisits={readsVisits}
            readsMedical={readsMedical}
            readsReviews={readsReviews}
            actions={actions}
            money={money}
          />
        </>
      )}
    </aside>
  );
}
