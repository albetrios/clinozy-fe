import { useNavigate } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import { useId, useState } from 'react';
import { useForm, type UseFormReturn, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { organizationAppointments } from '@/lib/routes/appointments-builders.ts';
import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import { SECTION_TONES } from '@/shared/app/app-tones.ts';
import type { DrawerStep } from '@/shared/components/DrawerSteps/index.ts';
import {
  RecordDrawer,
  RecordDrawerPending,
} from '@/shared/components/RecordDrawer/index.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import { useFormValues } from '@/shared/hooks/useFormValues/index.ts';
import { type HoursFormat, useHoursFormat } from '@/shared/hooks/useHoursFormat/index.ts';
import { useOpenedOnce } from '@/shared/hooks/useOpenedOnce/index.ts';
import { usePreferences } from '@/shared/hooks/usePreferences/index.ts';
import {
  type RoleDirectory,
  useRoleDirectory,
} from '@/shared/hooks/useRoleDirectory/index.ts';
import { notify, TOAST_DURATION_MS } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import {
  BRANCH_DRAWER_TEST_ID,
  BRANCHES_KEYS,
  BRANCHES_NS,
} from '../../branches.constants.ts';
import type { BranchRow } from '../../hooks/useBranchRows/index.ts';
import { useBranchDrawerView } from './branch-drawer-view.ts';
import {
  type BranchDrawerStepId,
  branchFormOf,
  type BranchFormValues,
  emptyBranchForm,
  missingPlaceFields,
} from './branch-form.ts';
import {
  type BranchPlacesAccess,
  isInlineEditEscape,
  type PlaceDraftReport,
  READ_ONLY_PLACES,
  usePlaceDrafts,
} from './branch-places-form.ts';
import { type BranchPlacesView, useBranchPlacesView } from './branch-places-view.ts';
import {
  BranchContactFields,
  BranchPeopleFields,
  BranchPlaceFields,
} from './BranchDrawerFields.tsx';
import { BranchPlacesFields } from './BranchPlacesFields.tsx';
import {
  type BranchSaveOutcome,
  type LeftWithVisits,
  useBranchSave,
} from './use-branch-save.ts';

const K = BRANCHES_KEYS.drawer;

/** The Branches room's section tone: the open step's circle. */
const BRANCHES_TONE = SECTION_TONES.branches;

/** Twenty-one fields, chip groups and people pickers among them: the everyday 680px. */
const CONTENT_PROFILE = { fieldCount: 21, hasHeavyField: true } as const;

/** What the page decides about the drawer: who may write. */
export interface BranchDrawerAccess {
  /** The access is known; until it is the drawer shows its skeleton. */
  resolved: boolean;
  /** New: "New branch" is allowed; edit: the branch may be edited. Else view only. */
  canWrite: boolean;
  /**
   * Edit only: what "Places & days" offers — add (`branch:create`), rename and switch off
   * (`branch:update`), remove (`branch:delete`). Absent: the lists, read only.
   */
  places?: BranchPlacesAccess;
}

interface BranchDrawerBaseProps {
  open: boolean;
  /** Every exit, once the dirty guard has let it through. */
  onClose: () => void;
  access: BranchDrawerAccess;
  /** Every branch's row, for the main branch's City and State and the next tone. */
  rows: readonly BranchRow[];
  /** The Team — who may work here. */
  members: readonly TeamMember[];
  /** The rows and the Team have loaded. */
  ready: boolean;
  /** They could not be read: the reason and "Try again" stand in the form's place. */
  failure?: LoadFailure | null;
}

/** New branch (`branches/create/`). */
export interface BranchCreateDrawerProps extends BranchDrawerBaseProps {
  mode: 'create';
  onCreated: () => void;
}

/** Edit branch (`branches/$branchId/edit/`). */
export interface BranchEditDrawerProps extends BranchDrawerBaseProps {
  mode: 'edit';
  /** Undefined while the list is still loading — the drawer shows its skeleton. */
  row: BranchRow | undefined;
  onSaved: () => void;
  /** The step to open on (`?step=`; Payment received's "Add the link" → Contact), else Branch. */
  startStep?: BranchDrawerStepId;
}

/** Props of {@link BranchDrawer}. */
export type BranchDrawerProps = BranchCreateDrawerProps | BranchEditDrawerProps;

/** The branch an edit shows, else null (a new branch, or the list still loading). */
const editedRow = (props: BranchDrawerProps): BranchRow | null =>
  props.mode === 'edit' ? (props.row ?? null) : null;

/** The people who may work at a branch: the active Team, you first. */
function teamCandidates(members: readonly TeamMember[]): TeamMember[] {
  return members
    .filter((member) => member.status === 'active')
    .sort((a, b) => Number(b.isSelf) - Number(a.isSelf));
}

/** A new branch's form, or the edited one's. */
function startingForm(props: BranchDrawerProps, row: BranchRow | null): BranchFormValues {
  if (row) {
    return branchFormOf(
      row.branch,
      row.team.map((member) => member.membershipId),
    );
  }
  const self = props.members.find((member) => member.isSelf);
  return emptyBranchForm({
    branchCount: props.rows.length,
    main: props.rows.find((candidate) => candidate.branch.isMain)?.branch ?? null,
    selfMembershipId: self?.membershipId ?? null,
  });
}

/** The missing-fields toast: the name first, then the address, then the contact. */
function missingKey(values: BranchFormValues): string {
  if (!values.name.trim()) return K.nameMissing;
  return missingPlaceFields(values).length > 0 ? K.addressMissing : K.contactMissing;
}

/**
 * After a save took people off the branch (#202): one notice for each who still has visits to
 * come there, as the doctor or the therapist — "Dr. Nitin still has 3 coming visits at Vesu …", with a link to the Appointments
 * list of that doctor at that branch — for a doctor only: the list cannot find a therapist's visits (the header's branch filter set to it, saved as a pick there
 * is). Nobody with none. One notice per person: a replayed answer replaces it.
 */
function useComingVisitsNotice() {
  const { t } = useTranslation(BRANCHES_NS);
  const navigate = useNavigate();
  const organizationSlug = useOrganizationStore((state) => state.organizationSlug) ?? '';
  const { openBranches } = useBranches();
  const { update } = usePreferences();
  return (branch: string, left: readonly LeftWithVisits[]) => {
    for (const person of left) {
      const message = t(K.comingVisits.message, {
        count: person.count,
        name: person.name ?? t(K.comingVisits.someone),
        branch,
      });
      notify.warning(message, {
        id: `branch-coming-visits-${person.branchId}-${person.membershipId}`,
        duration: TOAST_DURATION_MS.error,
        // The list finds visits by doctor only: no link for someone who cannot be one.
        ...(person.isDoctor && {
          action: {
            label: t(K.comingVisits.see),
            onClick: () => {
              // The list is the header's branches too: show the branch they left, as a pick there does.
              update({ branchFilter: openBranches.length > 1 ? [person.branchId] : [] });
              void navigate({
                ...organizationAppointments(organizationSlug),
                search: { doctor: person.membershipId },
              });
            },
          },
        }),
      });
    }
  };
}

/** What follows a save: its toast, then the caller's hand-off — or the row that was refused. */
function useSaveOutcome(props: BranchDrawerProps, onRowsLeft: () => void) {
  const { t } = useTranslation(BRANCHES_NS);
  const sayComingVisits = useComingVisitsNotice();
  return (outcome: BranchSaveOutcome) => {
    if (outcome.kind === 'saved')
      sayComingVisits(outcome.name, outcome.leftWithVisits ?? []);
    if (outcome.kind === 'saved' && outcome.rowsLeft) {
      onRowsLeft();
      notify.warning(t(K.places.notAdded, { name: outcome.name }));
      return;
    }
    notify.success(
      outcome.kind === 'added'
        ? t(K.added, { name: outcome.name })
        : t(K.saved, { name: outcome.name }),
    );
    if (props.mode === 'edit') props.onSaved();
    else props.onCreated();
  };
}

/** The drawer's three form steps (`users.md:281–288`); "Places & days" follows on an edit. */
function branchDrawerSteps({
  form,
  values,
  view,
  format,
  directory,
  people,
  readOnly,
  idPrefix,
  t,
}: {
  form: UseFormReturn<BranchFormValues>;
  values: BranchFormValues;
  view: ReturnType<typeof useBranchDrawerView>;
  format: HoursFormat;
  directory: RoleDirectory;
  people: readonly TeamMember[];
  readOnly: boolean;
  idPrefix: string;
  t: TFunction;
}): DrawerStep[] {
  return [
    {
      id: 'place',
      title: t(K.steps.place),
      ...view.place,
      content: (
        <BranchPlaceFields
          form={form}
          values={values}
          idPrefix={idPrefix}
          testId={BRANCH_DRAWER_TEST_ID}
          readOnly={readOnly}
        />
      ),
    },
    {
      id: 'contact',
      title: t(K.steps.contact),
      ...view.contact,
      content: (
        <BranchContactFields
          form={form}
          values={values}
          idPrefix={idPrefix}
          testId={BRANCH_DRAWER_TEST_ID}
          readOnly={readOnly}
          format={format}
        />
      ),
    },
    {
      id: 'people',
      title: t(K.steps.people),
      ...view.people,
      content: (
        <BranchPeopleFields
          form={form}
          values={values}
          idPrefix={idPrefix}
          testId={BRANCH_DRAWER_TEST_ID}
          readOnly={readOnly}
          people={people}
          directory={directory}
        />
      ),
    },
  ];
}

/**
 * "Places & days" — the fourth step, on an existing branch only (KICKOFF §6.6, D23): each row
 * saves on its own, and the footer's Save takes along what is typed and not added yet.
 */
function placesSteps({
  branchId,
  view,
  access,
  drafts,
  t,
}: {
  branchId: string | null;
  view: BranchPlacesView;
  access: BranchPlacesAccess;
  drafts: { dirty: boolean; report: PlaceDraftReport };
  t: TFunction;
}): DrawerStep[] {
  if (branchId === null) return [];
  return [
    {
      id: 'places',
      title: t(K.steps.places),
      summary: view.summary,
      peek: view.peek,
      // Opening another step must not lose what is typed here.
      keepMounted: drafts.dirty,
      content: (
        <BranchPlacesFields
          branchId={branchId}
          view={view}
          access={access}
          onDraft={drafts.report}
          testId={BRANCH_DRAWER_TEST_ID}
        />
      ),
    },
  ];
}

/** The drawer's words and mode-only parts (`users.md:228–236`). */
function drawerChrome(props: BranchDrawerProps, t: TFunction) {
  const create = props.mode === 'create';
  return {
    title: create ? t(K.title.create) : t(K.title.edit),
    saveLabel: create ? t(K.save.create) : t(K.save.edit),
    readOnly: !props.access.canWrite,
  };
}

/** One opening of the drawer: the form, its checks and its save. */
function BranchDrawerSession(props: BranchDrawerProps) {
  const { t } = useTranslation(BRANCHES_NS);
  const row = editedRow(props);
  const chrome = drawerChrome(props, t);
  const { readOnly } = chrome;
  const idPrefix = `branch-${useId().replace(/:/g, '')}`;
  const format = useHoursFormat();
  const directory = useRoleDirectory();
  const people = teamCandidates(props.members);
  const [initial] = useState(() => startingForm(props, row));
  const form = useForm<BranchFormValues>({ defaultValues: initial });
  const values = useFormValues(form);
  const { isDirty } = useFormState({ control: form.control });
  const [openStep, setOpenStep] = useState<BranchDrawerStepId>(
    (props.mode === 'edit' && props.startStep) || 'place',
  );
  const readouts = useBranchDrawerView({ values, members: props.members, format });
  // The fourth step's rows save on their own; text typed there and not added yet goes with Save.
  const drafts = usePlaceDrafts();
  const placesId = row?.branch.id ?? null;
  const placesView = useBranchPlacesView(placesId);
  /** A row left half filled holds the whole save back, shown where it is. */
  const holdUnfinished = async () => {
    if (await drafts.check()) return false;
    setOpenStep('places');
    notify.warning(t(K.places.unfinished));
    return true;
  };
  const { saveState, save } = useBranchSave({
    form,
    // A new branch has nobody yet: its whole team is sent with it.
    edited: row ? { branch: row.branch, teamIds: initial.teamIds } : null,
    members: props.members,
    presetOf: directory.preset,
    onStep: setOpenStep,
    onDone: useSaveOutcome(props, () => setOpenStep('places')),
    rows: { ...drafts, holdBack: () => drafts.dirty && holdUnfinished() },
  });
  return (
    <RecordDrawer
      open={props.open}
      onClose={props.onClose}
      title={chrome.title}
      tag={row ? row.branch.name : undefined}
      sub={t(K.sub)}
      badges={readouts.badges}
      content={CONTENT_PROFILE}
      tone={BRANCHES_TONE}
      steps={[
        ...branchDrawerSteps({
          form,
          values,
          view: readouts,
          format,
          directory,
          people,
          readOnly,
          idPrefix,
          t,
        }),
        ...placesSteps({
          branchId: placesId,
          view: placesView,
          access: props.access.places ?? READ_ONLY_PLACES,
          drafts,
          t,
        }),
      ]}
      openStep={openStep}
      onOpenStepChange={(step) => setOpenStep(step as BranchDrawerStepId)}
      onMissing={() => notify.warning(t(missingKey(values)))}
      summary={readouts.summary}
      readOnly={readOnly}
      saveLabel={chrome.saveLabel}
      onSave={() => void save()}
      saveState={saveState}
      dirty={isDirty || drafts.dirty}
      onEscapeKeyDown={(event) => {
        // An open rename in "Places & days" cancels on Esc; the drawer stays.
        if (isInlineEditEscape(event)) event.preventDefault();
      }}
      testId={BRANCH_DRAWER_TEST_ID}
    />
  );
}

/**
 * The branch drawer (KICKOFF §6.12 Branch drawer; `users.md:176–198, 226–236`)
 * on the shared record drawer: New branch and Edit branch, three steps —
 * "Branch & address", "Contact & opening hours", "People" — for every role
 * and viewport, and on an existing branch a fourth, "Places & days" (KICKOFF
 * §6.6, D23): its rooms, machines and holidays, each row saved on its own, or with Save when typed and not added. New starts not main, Open, Mon–Sat 10:00–19:00 in the next
 * tone, City and State from the main branch, you on its team. Save never
 * disables: an empty required field — Name, the address, Area, City, PIN code,
 * Phone, Email — opens its step. A branch is closed, never deleted: Status
 * "Closed". Without the right to write it is view only. Every opening starts a fresh form, once the list
 * and the Team are known.
 */
export function BranchDrawer(props: BranchDrawerProps) {
  const { t } = useTranslation(BRANCHES_NS);
  const { session } = useDrawerSession(props.open);
  const row = editedRow(props);
  // The form starts from what is known: a fresh one once the list, the Team
  // and the access (a new branch's defaults) or the branch (an edit) arrive.
  const ready = useOpenedOnce(
    props.ready && props.access.resolved && (props.mode === 'create' || row !== null),
    session,
  );
  if (!ready || (props.mode === 'edit' && row === null)) {
    return (
      <RecordDrawerPending
        open={props.open}
        onClose={props.onClose}
        title={drawerChrome(props, t).title}
        sub={t(K.sub)}
        recordLabel={t(BRANCHES_KEYS.record)}
        content={CONTENT_PROFILE}
        failure={props.failure}
        testId={BRANCH_DRAWER_TEST_ID}
      />
    );
  }
  return <BranchDrawerSession key={`${session}-${row?.branch.id ?? ''}`} {...props} />;
}
