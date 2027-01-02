import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';

import type { OfferingCategory } from '@/shared/api/app/app-schema.ts';
import type { AppointmentTreatment } from '@/shared/api/app/appointments-contracts.ts';
import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import { TooltipProvider } from '@/shared/components/ui/tooltip.tsx';
import { DOCTOR_ARJUN, DOCTOR_NISHA } from '@/tests/utils/appointment-doubles.ts';
import { axeLabelInName } from '@/tests/utils/axe-label-in-name.ts';

import { APPOINTMENT_FORM_TEST_IDS as IDS } from './appointment-form.constants.ts';
import {
  applyAppointmentChange,
  type AppointmentDraft,
  emptyDraft,
  offeredCommonTreatments,
  type SavedTreatment,
} from './appointment-form-model.ts';
import { AppointmentDetails } from './AppointmentDetails.tsx';

/** The clinic's active treatments, as `GET /app/offerings?category=treatment` reads them. */
const TREATMENTS: AppointmentTreatment[] = [
  {
    id: 'off_derma000000000000000',
    name: 'Dermaplaning',
    durationMin: 40,
    specialty: 'skin',
    tone: 'mint',
  },
  {
    id: 'off_scalp000000000000000',
    name: 'Scalp PRP',
    durationMin: 0,
    specialty: 'hair',
    tone: 'lav',
  },
  // A common treatment's name — offered once, as the clinic's own.
  {
    id: 'off_peel0000000000000000',
    name: 'peel',
    durationMin: 60,
    specialty: 'skin',
    tone: 'blush',
  },
];

const openBranch = (id: string, name: string): BranchOption => ({
  id,
  name,
  tone: 'mint',
  isMain: false,
  opensAt: '09:00',
  closesAt: '20:00',
  workingDays: [],
  reviewLink: null,
});
const VESU = openBranch('brn_vesu', 'Vesu');
const ADAJAN = openBranch('brn_adajan', 'Adajan');

/** The details with their draft, as the form holds it. */
function Details({
  start,
  consultationPromise,
  branches,
  treatments = TREATMENTS,
  catalogue = treatments.map(({ name }) => ({ name, category: 'treatment' as const })),
  loading = false,
  savedTreatment,
  locked,
}: {
  start: AppointmentDraft;
  branches?: BranchOption[];
  consultationPromise?: 'added' | 'pick' | 'none';
  /** The active treatments "From offerings". */
  treatments?: AppointmentTreatment[];
  /** Every offering's name and category, any state or branch. */
  catalogue?: readonly { name: string; category: OfferingCategory }[];
  /** The catalogue is still on its way. */
  loading?: boolean;
  savedTreatment?: SavedTreatment;
  locked?: boolean;
}) {
  const [draft, setDraft] = useState(start);
  // The Picker reads its options through a query.
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <div className="@container">
          <AppointmentDetails
            draft={draft}
            onChange={(change) =>
              setDraft((current) => applyAppointmentChange(current, change))
            }
            branches={branches}
            staff={[DOCTOR_NISHA, DOCTOR_ARJUN]}
            treatments={treatments}
            commonTreatments={offeredCommonTreatments(loading ? undefined : catalogue)}
            savedTreatment={savedTreatment}
            locked={locked}
            consultationPromise={consultationPromise}
            disabled={false}
            idPrefix="test"
          />
          <output data-testid="draft">{JSON.stringify(draft)}</output>
        </div>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

const draftNow = () =>
  JSON.parse(screen.getByTestId('draft').textContent ?? '{}') as AppointmentDraft;

const user = () => userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });

describe('AppointmentDetails — step 1 (H:2764–2773)', () => {
  it('words each type’s line and hint; a type sets its service and length', async () => {
    const u = user();
    const { container } = render(<Details start={emptyDraft('2026-10-05')} />);
    expect(
      screen.getByText('Consultation fee is added to the invoice at checkout'),
    ).toBeVisible();
    expect(screen.getByTestId(`${IDS.type}-follow_up`)).toHaveAttribute(
      'title',
      'Short review after a treatment or Rx',
    );
    await u.click(screen.getByTestId(`${IDS.type}-follow_up`));
    expect(
      screen.getByText('Usually free · no invoice unless something is added'),
    ).toBeVisible();
    expect(draftNow()).toMatchObject({ type: 'follow_up', durationMin: 15 });
    expect(screen.getByTestId(`${IDS.length}-15`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      await axe(container, { rules: { region: { enabled: false } } }),
    ).toHaveNoViolations();
  });

  it('says to pick the fee when checkout cannot tell which — on a consultation alone', async () => {
    const u = user();
    render(<Details start={emptyDraft('2026-10-05')} consultationPromise="pick" />);
    expect(
      screen.getByText('Pick the consultation fee on the bill at checkout'),
    ).toBeVisible();
    await u.click(screen.getByTestId(`${IDS.type}-follow_up`));
    expect(
      screen.getByText('Usually free · no invoice unless something is added'),
    ).toBeVisible();
  });

  it('books a Package session with no package to pick — the length stays', async () => {
    const u = user();
    render(<Details start={{ ...emptyDraft('2026-10-05'), durationMin: 30 }} />);
    await u.click(screen.getByTestId(`${IDS.type}-package_session`));
    expect(draftNow()).toMatchObject({
      type: 'package_session',
      serviceLabel: 'Package session',
      durationMin: 30,
    });
    expect(screen.queryByTestId(IDS.treatment)).not.toBeInTheDocument();
    // No package list, no sessions count, and no line under the chips.
    expect(screen.queryByText(/active package|session \d+ of/)).not.toBeInTheDocument();
    expect(
      screen.queryByText('Consultation fee is added to the invoice at checkout'),
    ).not.toBeInTheDocument();
  });

  it('picks a treatment from the common ones or from the clinic’s offerings', async () => {
    const u = user();
    render(<Details start={emptyDraft('2026-10-05')} />);
    expect(screen.queryByTestId(IDS.treatment)).not.toBeInTheDocument();
    await u.click(screen.getByTestId(`${IDS.type}-treatment`));
    expect(draftNow()).toMatchObject({ serviceLabel: 'Treatment', durationMin: 60 });
    await u.click(screen.getByTestId(IDS.treatment));
    await u.click(
      await screen.findByTestId(`${IDS.treatment}-option-common:Hydrafacial`),
    );
    expect(draftNow()).toMatchObject({
      type: 'treatment',
      serviceLabel: 'Hydrafacial',
      offeringId: null,
      durationMin: 45,
    });
    await u.click(screen.getByTestId(IDS.treatment));
    expect(screen.getByText('From offerings')).toBeVisible();
    const dermaplaning = await screen.findByTestId(
      `${IDS.treatment}-option-off_derma000000000000000`,
    );
    // Its specialty under the name, its length beside it.
    expect(dermaplaning).toHaveTextContent('Skin');
    expect(dermaplaning).toHaveTextContent('40 min');
    // A treatment with a common name is offered once, as the clinic's own.
    expect(
      screen.queryByTestId(`${IDS.treatment}-option-common:Peel`),
    ).not.toBeInTheDocument();
    await u.click(dermaplaning);
    expect(draftNow()).toMatchObject({
      serviceLabel: 'Dermaplaning',
      offeringId: 'off_derma000000000000000',
      durationMin: 45,
    });
  });

  it('books the clinic’s own treatment of a common name, with its offering and length', async () => {
    const u = user();
    // A booking saved with the common "Peel" names the clinic's own too.
    const start: AppointmentDraft = {
      ...emptyDraft('2026-10-05'),
      type: 'treatment',
      serviceLabel: 'Peel',
    };
    render(<Details start={start} />);
    expect(screen.getByTestId(IDS.treatment)).toHaveTextContent('peel');
    await u.click(screen.getByTestId(IDS.treatment));
    await u.click(
      await screen.findByTestId(`${IDS.treatment}-option-off_peel0000000000000000`),
    );
    expect(draftNow()).toMatchObject({
      serviceLabel: 'peel',
      offeringId: 'off_peel0000000000000000',
      durationMin: 60,
    });
  });

  it('books an offering without a length for 30 minutes', async () => {
    const u = user();
    render(<Details start={{ ...emptyDraft('2026-10-05'), type: 'treatment' }} />);
    await u.click(screen.getByTestId(IDS.treatment));
    const scalp = await screen.findByTestId(
      `${IDS.treatment}-option-off_scalp000000000000000`,
    );
    expect(scalp).toHaveTextContent('30 min');
    await u.click(scalp);
    expect(draftNow()).toMatchObject({
      serviceLabel: 'Scalp PRP',
      offeringId: 'off_scalp000000000000000',
      durationMin: 30,
    });
  });

  it('offers the team as doctors by name, and a pick clears the time', async () => {
    const u = user();
    render(
      <Details
        start={{ ...emptyDraft('2026-10-05'), doctorId: DOCTOR_NISHA.id, time: '11:00' }}
      />,
    );
    expect(screen.getByTestId(IDS.doctor)).toHaveAccessibleName(/Nisha Shah/);
    await u.click(screen.getByTestId(IDS.doctor));
    const arjun = await screen.findByTestId(`${IDS.doctor}-option-${DOCTOR_ARJUN.id}`);
    // The name and the initials' avatar — no role or presence line under it.
    expect(arjun).toHaveTextContent(/^AR\s*Arjun Rao$/);
    await u.click(arjun);
    expect(draftNow()).toMatchObject({ doctorId: DOCTOR_ARJUN.id, time: null });
    expect(screen.getByTestId(IDS.doctor)).toHaveAccessibleName(/Arjun Rao/);
  });

  it('moves a booking to another branch, clearing its time (bug 30)', async () => {
    const u = user();
    render(
      <Details
        branches={[VESU, ADAJAN]}
        start={{ ...emptyDraft('2026-10-05'), branchId: ADAJAN.id, time: '11:00' }}
      />,
    );
    expect(screen.getByTestId(IDS.branch)).toHaveTextContent('Adajan');
    await u.click(screen.getByTestId(IDS.branch));
    await u.click(await screen.findByTestId(`${IDS.branch}-option-${VESU.id}`));
    expect(draftNow()).toMatchObject({ branchId: VESU.id, time: null });
  });

  it('says a booking’s branch off the open list can’t be booked, and offers the open ones (bug 30)', async () => {
    const u = user();
    render(
      <Details
        branches={[VESU]}
        start={{ ...emptyDraft('2026-10-05'), branchId: 'brn_closed', time: '11:00' }}
      />,
    );
    expect(screen.getByTestId(IDS.branch)).toHaveTextContent('Can’t book here');
    expect(
      screen.getByText(
        'This branch isn’t open to you for booking · pick another to move the visit',
      ),
    ).toBeInTheDocument();
    // It cannot tell closed from not the member's: it claims neither.
    expect(screen.getByTestId(IDS.branch)).not.toHaveTextContent(/closed|your/i);
    expect(screen.queryByText(/is closed|don’t work/i)).toBeNull();
    await u.click(screen.getByTestId(IDS.branch));
    await u.click(await screen.findByTestId(`${IDS.branch}-option-${VESU.id}`));
    expect(draftNow().branchId).toBe(VESU.id);
    expect(screen.queryByText(/isn’t open to you/)).toBeNull();
  });

  it('offers no Branch where there is no other branch to go to', () => {
    render(<Details start={emptyDraft('2026-10-05')} />);
    expect(screen.queryByTestId(IDS.branch)).toBeNull();
  });

  it('names the doctor trigger by its words, never an aria-label over the initials (WCAG 2.5.3)', async () => {
    const { container } = render(
      <Details start={{ ...emptyDraft('2026-10-05'), doctorId: DOCTOR_NISHA.id }} />,
    );
    const trigger = screen.getByTestId(IDS.doctor);
    expect(trigger).not.toHaveAttribute('aria-label');
    expect(trigger).toHaveAccessibleName('Doctor · Nisha Shah');
    expect(await axeLabelInName(container)).toHaveNoViolations();
  });

  it('the label-in-name check has teeth: an aria-label over shown initials fails it', async () => {
    const { container } = render(
      <button type="button" aria-label="Doctor · Nisha Shah">
        <span aria-hidden="true">NS</span>
        <span>Nisha Shah</span>
      </button>,
    );
    expect(await axeLabelInName(container)).not.toHaveNoViolations();
  });

  it('asks for a doctor when none is picked', () => {
    render(<Details start={emptyDraft('2026-10-05')} />);
    expect(screen.getByTestId(IDS.doctor)).toHaveAccessibleName(/Pick a doctor/);
  });

  it('picks the length, the reason and the notes', async () => {
    const u = user();
    render(<Details start={emptyDraft('2026-10-05')} />);
    await u.click(screen.getByTestId(`${IDS.length}-45`));
    await u.type(screen.getByTestId(IDS.reason), 'Pigmentation');
    await u.type(screen.getByTestId(IDS.notes), 'Prefers mornings');
    expect(draftNow()).toMatchObject({
      durationMin: 45,
      reason: 'Pigmentation',
      notes: 'Prefers mornings',
    });
    expect(screen.getByLabelText('Reason')).toBe(screen.getByTestId(IDS.reason));
    expect(screen.getByLabelText('Notes')).toBe(screen.getByTestId(IDS.notes));
  });

  describe('the clinic’s own treatment of a common name (bug 105)', () => {
    const HYDRAFACIAL: AppointmentTreatment = {
      id: 'off_hydra000000000000000',
      name: 'Hydrafacial',
      durationMin: 90,
      specialty: 'skin',
      tone: 'mint',
    };
    const treatmentDraft = { ...emptyDraft('2026-10-05'), type: 'treatment' as const };

    it('books its own Hydrafacial for 90 minutes, linked — the name shown once', async () => {
      const u = user();
      render(<Details start={treatmentDraft} treatments={[HYDRAFACIAL]} />);
      await u.click(screen.getByTestId(IDS.treatment));
      const own = await screen.findByTestId(`${IDS.treatment}-option-${HYDRAFACIAL.id}`);
      expect(own).toHaveTextContent('90 min');
      expect(screen.getAllByRole('option', { name: /Hydrafacial/ })).toHaveLength(1);
      await u.click(own);
      expect(draftNow()).toMatchObject({
        serviceLabel: 'Hydrafacial',
        offeringId: HYDRAFACIAL.id,
        durationMin: 90,
      });
    });

    it('never offers the built-in twin of one switched off or sold at another branch', async () => {
      const u = user();
      render(
        <Details
          start={treatmentDraft}
          treatments={[]}
          catalogue={[{ name: 'Hydrafacial', category: 'treatment' }]}
        />,
      );
      await u.click(screen.getByTestId(IDS.treatment));
      await screen.findByTestId(`${IDS.treatment}-option-common:Peel`);
      expect(
        screen.queryByTestId(`${IDS.treatment}-option-common:Hydrafacial`),
      ).not.toBeInTheDocument();
    });

    it('offers no built-in while the clinic’s list loads', async () => {
      const u = user();
      render(<Details start={treatmentDraft} treatments={[]} loading />);
      await u.click(screen.getByTestId(IDS.treatment));
      await act(async () => undefined);
      expect(
        screen.queryByTestId(`${IDS.treatment}-option-common:Hydrafacial`),
      ).not.toBeInTheDocument();
    });

    it('finds both kinds in one search: the clinic’s own and a built-in it does not sell', async () => {
      const u = user();
      const CHEMICAL_PEEL: AppointmentTreatment = {
        id: 'off_chempeel00000000000',
        name: 'Chemical peel',
        durationMin: 50,
        specialty: 'skin',
        tone: 'blush',
      };
      render(
        <Details start={treatmentDraft} treatments={[HYDRAFACIAL, CHEMICAL_PEEL]} />,
      );
      await u.click(screen.getByTestId(IDS.treatment));
      await u.type(await screen.findByTestId(`${IDS.treatment}-search`), 'peel');
      // The clinic's own "Chemical peel" and the built-in "Peel" the clinic does not sell.
      expect(
        await screen.findByTestId(`${IDS.treatment}-option-${CHEMICAL_PEEL.id}`),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId(`${IDS.treatment}-option-common:Peel`),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId(`${IDS.treatment}-option-${HYDRAFACIAL.id}`),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId(`${IDS.treatment}-option-common:LHR Treatment`),
      ).not.toBeInTheDocument();
    });

    it('offers the four built-ins to a new clinic with no offerings', async () => {
      const u = user();
      render(<Details start={treatmentDraft} treatments={[]} catalogue={[]} />);
      await u.click(screen.getByTestId(IDS.treatment));
      for (const label of ['Treatment', 'LHR Treatment', 'Peel', 'Hydrafacial']) {
        expect(
          await screen.findByTestId(`${IDS.treatment}-option-common:${label}`),
        ).toBeInTheDocument();
      }
    });
  });

  it('shows a booked treatment that is no longer sold by its saved name (bug 203)', () => {
    const saved = {
      label: 'Milk facial',
      offeringId: 'off_milk0000000000000000',
      minutes: 45,
    };
    render(
      <Details
        start={{
          ...emptyDraft('2026-10-05'),
          type: 'treatment',
          serviceLabel: saved.label,
          offeringId: saved.offeringId,
          durationMin: 45,
        }}
        savedTreatment={saved}
      />,
    );
    expect(screen.getByTestId(IDS.treatment)).toHaveTextContent(
      'Milk facial (not sold any more)',
    );
    expect(draftNow()).toMatchObject({ offeringId: saved.offeringId, durationMin: 45 });
  });

  it('keeps a new visit’s pick empty rather than offer a treatment no longer sold (bug 203)', () => {
    render(
      <Details
        start={{
          ...emptyDraft('2026-10-05'),
          type: 'treatment',
          serviceLabel: 'Milk facial',
          offeringId: 'off_milk0000000000000000',
        }}
      />,
    );
    expect(screen.getByTestId(IDS.treatment)).toHaveTextContent('Pick a treatment');
  });

  it('fixes the branch of a checked-in visit and says why, like the doctor (review of bug 156)', async () => {
    const u = user();
    render(
      <Details
        locked
        branches={[VESU, ADAJAN]}
        start={{
          ...emptyDraft('2026-10-05'),
          branchId: ADAJAN.id,
          doctorId: DOCTOR_NISHA.id,
          time: '09:30',
          status: 'checked_in',
        }}
      />,
    );
    const reasonId = screen.getByTestId(IDS.detailsLocked).id;
    const branch = screen.getByTestId(IDS.branch);
    expect(branch).toBeDisabled();
    expect(branch.getAttribute('aria-describedby')?.split(' ')).toContain(reasonId);
    await u.click(branch);
    expect(screen.queryByTestId(`${IDS.branch}-option-${VESU.id}`)).toBeNull();
    expect(draftNow().branchId).toBe(ADAJAN.id);
  });

  it('locks type, treatment, doctor and length after check-in and says why — reason and notes stay open (bug 156)', async () => {
    const u = user();
    render(
      <Details
        locked
        start={{
          ...emptyDraft('2026-10-05'),
          type: 'treatment',
          serviceLabel: 'Peel',
          doctorId: DOCTOR_NISHA.id,
          time: '09:30',
          status: 'checked_in',
        }}
      />,
    );
    expect(screen.getByTestId(IDS.detailsLocked)).toHaveTextContent(
      'This visit has started · type, treatment, doctor and length can no longer change',
    );
    // The reason is announced with each fixed control.
    const reasonId = screen.getByTestId(IDS.detailsLocked).id;
    expect(reasonId).not.toBe('');
    for (const control of [
      screen.getByTestId(IDS.type),
      screen.getByTestId(IDS.treatment),
      screen.getByTestId(IDS.doctor),
      screen.getByTestId(IDS.length),
    ]) {
      expect(control.getAttribute('aria-describedby')?.split(' ')).toContain(reasonId);
    }
    expect(screen.getByTestId(`${IDS.type}-consultation`)).toBeDisabled();
    expect(screen.getByTestId(IDS.treatment)).toBeDisabled();
    expect(screen.getByTestId(IDS.doctor)).toBeDisabled();
    expect(screen.getByTestId(`${IDS.length}-60`)).toBeDisabled();
    await u.type(screen.getByTestId(IDS.notes), 'Wants a peel');
    expect(draftNow()).toMatchObject({
      notes: 'Wants a peel',
      doctorId: DOCTOR_NISHA.id,
      time: '09:30',
    });
  });

  it('leaves every field open before check-in (bug 156)', () => {
    render(
      <Details start={{ ...emptyDraft('2026-10-05'), doctorId: DOCTOR_NISHA.id }} />,
    );
    expect(screen.queryByTestId(IDS.detailsLocked)).toBeNull();
    expect(screen.getByTestId(`${IDS.type}-treatment`)).toBeEnabled();
    expect(screen.getByTestId(IDS.doctor)).toBeEnabled();
    expect(screen.getByTestId(`${IDS.length}-60`)).toBeEnabled();
  });

  describe('the Treatment type chip (bug 105)', () => {
    const OWN_TREATMENT: AppointmentTreatment = {
      id: 'off_treat00000000000000',
      name: 'Treatment',
      durationMin: 90,
      specialty: 'skin',
      tone: 'sage',
    };

    it('books the clinic’s own "Treatment" — 90 minutes, linked', async () => {
      const u = user();
      render(<Details start={emptyDraft('2026-10-05')} treatments={[OWN_TREATMENT]} />);
      await u.click(screen.getByTestId(`${IDS.type}-treatment`));
      expect(draftNow()).toMatchObject({
        serviceLabel: 'Treatment',
        offeringId: OWN_TREATMENT.id,
        durationMin: 90,
      });
    });

    it('asks for a treatment when the clinic’s own "Treatment" is switched off', async () => {
      const u = user();
      render(
        <Details
          start={emptyDraft('2026-10-05')}
          treatments={[]}
          catalogue={[{ name: 'Treatment', category: 'treatment' }]}
        />,
      );
      await u.click(screen.getByTestId(`${IDS.type}-treatment`));
      expect(draftNow()).toMatchObject({ serviceLabel: '', offeringId: null });
      expect(screen.getByTestId(IDS.treatment)).toHaveTextContent('Pick a treatment');
    });

    it('keeps a product called "Peel" from hiding the built-in Peel', async () => {
      const u = user();
      render(
        <Details
          start={{ ...emptyDraft('2026-10-05'), type: 'treatment' }}
          treatments={[]}
          catalogue={[{ name: 'Peel', category: 'product' }]}
        />,
      );
      await u.click(screen.getByTestId(IDS.treatment));
      expect(
        await screen.findByTestId(`${IDS.treatment}-option-common:Peel`),
      ).toBeInTheDocument();
    });
  });

  it('shows an old built-in visit by its own name and length — never the clinic’s (bug 105, 203)', () => {
    const saved = { label: 'Hydrafacial', offeringId: null, minutes: 45 };
    render(
      <Details
        start={{
          ...emptyDraft('2026-10-05'),
          type: 'treatment',
          serviceLabel: 'Hydrafacial',
          durationMin: 45,
        }}
        treatments={[
          {
            id: 'off_hydra000000000000000',
            name: 'Hydrafacial',
            durationMin: 90,
            specialty: 'skin',
            tone: 'mint',
          },
        ]}
        savedTreatment={saved}
      />,
    );
    const trigger = screen.getByTestId(IDS.treatment);
    expect(trigger).toHaveTextContent('Hydrafacial');
    expect(trigger).toHaveTextContent('45 min');
    expect(trigger).not.toHaveTextContent('90 min');
    expect(trigger).not.toHaveTextContent('not sold any more');
  });
});
