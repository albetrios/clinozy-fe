import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { organizationLead } from '@/lib/routes/leads-builders.ts';
import {
  OfferingSuggestions,
  usePlanCard,
} from '@/shared/components/OfferingSuggestions/index.ts';
import { RetryError } from '@/shared/components/RetryError/index.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import {
  type AppIcon,
  Compass,
  MessageSquare,
  Sparkles,
  Stethoscope,
} from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';

import { PatientFeedback } from '../shared/components/PatientFeedback/index.ts';
import { PatientSection } from '../shared/components/PatientSection/index.ts';
import {
  clinicalDraftKey,
  useClinicalLists,
} from '../shared/hooks/useClinicalLists/index.ts';
import {
  CLINICAL_LISTS,
  type ClinicalChip,
  type ClinicalField,
} from '../shared/patient-clinical.ts';
import { usePatientFileContext } from '../shared/patient-file-context.ts';
import { ClinicalChipCard } from './components/ClinicalChipCard/index.ts';
import { CLINICAL_KEYS, CLINICAL_NS, OVERVIEW_TEST_IDS } from './overview.constants.ts';
import { manifest } from './overview.manifest.ts';

/**
 * The plan card on the file's patient (Offering suggestions): idle until the file is read; its
 * chat link opens the patient's lead.
 */
function useFilePlanCard(canEdit: boolean) {
  const { organizationSlug = '' } = useParams({ strict: false });
  const navigate = useNavigate();
  const { patientId, file } = usePatientFileContext();
  return usePlanCard({
    patientId: file ? patientId : '',
    contactId: file?.patient.contactId ?? null,
    leadId: file?.patient.leadId ?? null,
    firstName: file?.patient.firstName ?? '',
    canEdit,
    onOpenChat: (leadId) => void navigate(organizationLead(organizationSlug, leadId)),
  });
}

/**
 * Each clinical card's empty-state glyph (change-empty-states C2–C5): the
 * patient's words, the diagnosis, a treatment to suggest, a plan ahead.
 */
const CLINICAL_EMPTY_ICONS: Readonly<Record<ClinicalField, AppIcon>> = {
  complaints: MessageSquare,
  diagnosis: Stethoscope,
  treatmentSuggestions: Sparkles,
  futureSuggestions: Compass,
};

/**
 * Patient file › Clinical notes (KICKOFF §6.6; H:780–826;
 * `patient-file.md:48–57`): a 12-column grid that measures its own width —
 * the four chip cards span it, then half from 620px, then a quarter from
 * 980px (`@container`, F8) — over Offering suggestions and Feedback, both
 * collapsed at first. Each chip is a clinical note (api-integration §5.4):
 * Patients edit adds one per chip and logs feedback; Patients delete on top
 * removes one with "<chip> removed" and Undo (Q24), and removes a check-in
 * (VC8); the check-in and review drawers open over this section by their
 * routes. Notes that cannot be read say why in the four
 * cards' place, with "Try again".
 */
export function PatientOverviewPage() {
  const { t } = useTranslation(CLINICAL_NS);
  const { patientId, file } = usePatientFileContext();
  const access = useAppAccess();
  const canEdit = access.isResolved && access.can('patients', 'edit');
  // Removing a note or a check-in (and its Undo) takes Patients delete too — the server stays
  // strict (VC8), so Doctor, Therapist and Counsellor add and edit but do not remove.
  const canRemove = canEdit && access.can('patients', 'delete');
  const lists = useClinicalLists(file?.patient);
  const [pricesShown, setPricesShown] = useState(false);
  const plan = useFilePlanCard(canEdit);

  const removeChip = async (chip: ClinicalChip) => {
    if (!(await lists.remove(chip))) return;
    notify.undo(t(CLINICAL_KEYS.removed, { name: chip.text }), {
      onUndo: () => lists.restore(chip),
    });
  };

  return (
    <PatientSection section="overview" data-testid={manifest.testId}>
      <div className="@container grid grid-cols-12 gap-2.5 px-(--table-pad-x) pt-3 pb-(--table-pad-x)">
        {lists.failure ? (
          <div data-slot="card" className="bg-card col-span-12 rounded-xl border">
            <RetryError {...lists.failure} />
          </div>
        ) : (
          CLINICAL_LISTS.map(({ field, tone }) => (
            <ClinicalChipCard
              key={field}
              title={t(CLINICAL_KEYS.titles[field])}
              tone={tone}
              icon={CLINICAL_EMPTY_ICONS[field]}
              items={lists.items(field)}
              loading={lists.isLoading}
              onAdd={(text) => lists.add(field, text)}
              onRemove={(chip) => void removeChip(chip)}
              canEdit={canEdit && Boolean(file)}
              canRemove={canRemove && Boolean(file)}
              draftKey={clinicalDraftKey(patientId, field)}
              testId={OVERVIEW_TEST_IDS.chipCard(field)}
              className="col-span-12 @min-[620px]:col-span-6 @min-[980px]:col-span-3"
            />
          ))
        )}
        <div className="col-span-12 flex min-w-0 flex-col gap-2.5">
          {plan.failure ? (
            <div data-slot="card" className="bg-card rounded-xl border">
              <RetryError {...plan.failure} />
            </div>
          ) : null}
          {plan.props ? (
            <OfferingSuggestions
              variant="file"
              pricesShown={pricesShown}
              onPricesShownChange={setPricesShown}
              {...plan.props}
            />
          ) : null}
          {/* Reviews have their own codes (clinozy-be D83 (4)): Marketing and the front desk, who
              may not open this section, have the card on the Overview (bug 165, VC9). */}
          <PatientFeedback from="overview" />
        </div>
      </div>
    </PatientSection>
  );
}
