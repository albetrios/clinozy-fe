import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';

import { useFormValues } from '@/shared/hooks/useFormValues/index.ts';

import { newRxForm, rxFieldsOf, type RxFormValues } from './rx-form.ts';
import { RxPrescriptionFields } from './rx-steps.tsx';

vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => 'desktop',
}));
/** The doctor picker reads the team: not this test's part. */
vi.mock('../../../shared/components/PatientStaffPicker/index.ts', () => ({
  PatientStaffPicker: () => null,
}));

const TODAY = '2027-01-01';

/** Step 1 over a live form; `onForm` hands the form out. */
function Step({
  start,
  readOnly = false,
  onForm,
}: {
  start: RxFormValues;
  readOnly?: boolean;
  onForm: (form: UseFormReturn<RxFormValues>) => void;
}) {
  const form = useForm<RxFormValues>({ defaultValues: start });
  const values = useFormValues(form);
  onForm(form);
  return (
    <RxPrescriptionFields form={form} values={values} readOnly={readOnly} today={TODAY} />
  );
}

function renderStep(start: RxFormValues, readOnly = false) {
  const holder: { form?: UseFormReturn<RxFormValues> } = {};
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Step
        start={start}
        readOnly={readOnly}
        onForm={(form) => {
          holder.form = form;
        }}
      />
    </QueryClientProvider>,
  );
  const form = () => {
    if (!holder.form) throw new Error('no form');
    return holder.form;
  };
  return { user: userEvent.setup(), form };
}

const followUp = () => screen.getByTestId('rx-drawer-follow-up-date');

describe('RxPrescriptionFields — the follow-up date (bug 190)', () => {
  it('shows the date beside the prescription’s own, and saves the one the member picks', async () => {
    const { user, form } = renderStep(newRxForm(TODAY, 'dr'));
    expect(followUp()).toHaveAccessibleName(/^Follow-up date/);
    await user.click(followUp());
    const nextDay = await screen.findByTestId(
      'rx-drawer-follow-up-date-option-2027-01-02',
    );
    // The prescription's own day is offered too: the server allows a same-day follow-up (M1).
    expect(
      screen.getByTestId('rx-drawer-follow-up-date-option-2027-01-01'),
    ).toBeInTheDocument();
    await user.click(nextDay);
    expect(form().getValues('followUpDate')).toBe('2027-01-02');
    expect(form().getFieldState('followUpDate').isDirty).toBe(true);
    expect(form().getFieldState('followUpDate').isTouched).toBe(true);
    expect(rxFieldsOf(form().getValues()).followUpDate).toBe('2027-01-02');
  });

  it('clears a date back to none', async () => {
    const { user, form } = renderStep({
      ...newRxForm(TODAY, 'dr'),
      followUpDate: '2027-01-11',
    });
    await user.click(screen.getByTestId('rx-drawer-follow-up-date-clear'));
    expect(form().getValues('followUpDate')).toBeNull();
    expect(form().getFieldState('followUpDate').isTouched).toBe(true);
  });

  it('is read only on an approved prescription, its saved date shown', () => {
    renderStep({ ...newRxForm(TODAY, 'dr'), followUpDate: '2027-01-11' }, true);
    expect(followUp()).toBeDisabled();
    expect(followUp()).toHaveAccessibleName(/11 Jan/);
  });

  it('points at no description while nothing is wrong (n1)', () => {
    renderStep({ ...newRxForm(TODAY, 'dr'), followUpDate: '2027-01-11' });
    expect(followUp()).not.toHaveAttribute('aria-describedby');
    expect(followUp()).not.toHaveAttribute('aria-invalid');
  });

  it('takes the focus once per held save — not again when step 1 is opened again (n2)', () => {
    const holder: { form?: UseFormReturn<RxFormValues> } = {};
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    /** Step 1 over a form that outlives it, as in the drawer: closing the step unmounts it. */
    const keep = (form: UseFormReturn<RxFormValues>) => {
      holder.form = form;
    };
    function Drawer({
      open,
      onForm,
    }: {
      open: boolean;
      onForm: (form: UseFormReturn<RxFormValues>) => void;
    }) {
      const form = useForm<RxFormValues>({
        defaultValues: { ...newRxForm('2027-01-15', 'dr'), followUpDate: '2027-01-11' },
      });
      const values = useFormValues(form);
      onForm(form);
      return open ? (
        <RxPrescriptionFields
          form={form}
          values={values}
          readOnly={false}
          today={TODAY}
        />
      ) : (
        <button type="button">elsewhere</button>
      );
    }
    const view = render(
      <QueryClientProvider client={client}>
        <Drawer open onForm={keep} />
      </QueryClientProvider>,
    );
    const hold = () =>
      act(() =>
        holder.form?.setError('followUpDate', {
          type: 'client',
          message: 'The follow-up can’t be before the prescription date',
        }),
      );
    const rerender = (open: boolean) =>
      view.rerender(
        <QueryClientProvider client={client}>
          <Drawer open={open} onForm={keep} />
        </QueryClientProvider>,
      );
    hold();
    expect(followUp()).toHaveFocus();
    rerender(false);
    screen.getByRole('button', { name: 'elsewhere' }).focus();
    rerender(true);
    expect(followUp()).toHaveAttribute('aria-invalid', 'true');
    expect(followUp()).not.toHaveFocus();
    // A new save held back again takes it.
    hold();
    expect(followUp()).toHaveFocus();
  });

  it('says under the field why a follow-up not after the prescription’s day holds the save (M1)', () => {
    const { form } = renderStep({
      ...newRxForm(TODAY, 'dr'),
      followUpDate: '2027-01-11',
    });
    act(() =>
      form().setError('followUpDate', {
        type: 'client',
        message: 'The follow-up can’t be before the prescription date',
      }),
    );
    expect(followUp()).toHaveAttribute('aria-invalid', 'true');
    expect(followUp()).toHaveAccessibleDescription(
      'The follow-up can’t be before the prescription date',
    );
    // Held back by the save: the focus lands on it.
    expect(followUp()).toHaveFocus();
  });

  it('flags the dates while they are moved without taking the focus', () => {
    const { form } = renderStep({
      ...newRxForm(TODAY, 'dr'),
      followUpDate: '2027-01-11',
    });
    act(() =>
      form().setError('followUpDate', {
        type: 'followUpBeforeDate',
        message: 'The follow-up can’t be before the prescription date',
      }),
    );
    expect(followUp()).toHaveAttribute('aria-invalid', 'true');
    expect(followUp()).not.toHaveFocus();
  });

  it('sits beside the prescription’s date, the two the same width (n1)', () => {
    renderStep(newRxForm(TODAY, 'dr'));
    const cell = (testId: string) =>
      screen.getByTestId(testId).closest('[class*="col-span-"]');
    const date = cell('rx-drawer-date');
    const next = cell('rx-drawer-follow-up-date');
    expect(date?.nextElementSibling).toBe(next);
    expect(next?.className.match(/col-span-\d/)?.[0]).toBe(
      date?.className.match(/col-span-\d/)?.[0],
    );
  });
});
