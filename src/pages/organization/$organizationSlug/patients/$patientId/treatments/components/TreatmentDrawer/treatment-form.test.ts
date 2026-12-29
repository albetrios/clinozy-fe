import { describe, expect, it } from 'vitest';

import { doneSessionsOf } from '@/shared/api/app/treatment-sessions.ts';
import type { TreatmentRecord } from '@/shared/api/app/treatments-contracts.ts';
import { appointmentRow } from '@/tests/utils/appointment-doubles.ts';

import {
  patientPackage,
  treatmentRecord,
} from '../../__tests__/integration/treatment-doubles.ts';
import {
  newTreatmentForm,
  nextSessionForm,
  onPackageForm,
  rememberTemplate,
  startingTemplate,
  storedTeeth,
  teethOf,
  templateTone,
  treatmentFieldsOf,
  treatmentFormOf,
  treatmentStartOf,
  withTemplate,
} from './treatment-form.ts';

const LHR = treatmentRecord({
  bodyParts: ['face'],
  parameters: {
    type: 'Laser',
    skinType: 'Type IV',
    machine: 'Soprano Ice',
    wavelength: '810',
  },
  doctorId: 'mem_dr',
  therapistId: 'mem_th',
  offeringId: 'off_lhr',
  packageId: 'poff_lhr',
  remark: 'Mild redness',
  aftercareCall: 'in_two_days',
});

/** A new treatment going on from a session. */
const following = (last: TreatmentRecord) => ({
  offeringId: last.offeringId,
  name: last.name,
  last,
  sessionNumber: last.sessionNumber + 1,
});

describe('the treatment form', () => {
  it('starts a new treatment on session 1 with the next-day call', () => {
    expect(
      newTreatmentForm('dental', { doctorId: 'mem_dr', therapistId: null }),
    ).toMatchObject({
      template: 'dental',
      sessionNumber: 1,
      doctorId: 'mem_dr',
      therapistId: null,
      packageId: null,
      aftercareCall: 'next_day',
    });
  });

  it('continues the last treatment: its name, areas and the next session (H:4811)', () => {
    const staff = { doctorId: 'mem_other', therapistId: null };
    expect(
      newTreatmentForm('skin', staff, following({ ...LHR, sessionNumber: 3 })),
    ).toMatchObject({
      template: 'skin',
      name: 'LHR Full Face',
      offeringId: 'off_lhr',
      packageId: null,
      areas: ['face'],
      parameters: {},
      sessionNumber: 4,
      doctorId: 'mem_other',
    });
    // Another template keeps the name and session, not the areas.
    expect(newTreatmentForm('physio', staff, following(LHR))).toMatchObject({
      template: 'physio',
      name: 'LHR Full Face',
      areas: [],
      sessionNumber: 2,
    });
  });

  it('opens a saved treatment with its chips from its body parts', () => {
    expect(treatmentFormOf(LHR)).toMatchObject({
      areas: ['face'],
      parameters: {
        type: 'Laser',
        skinType: 'Type IV',
        machine: 'Soprano Ice',
        wavelength: '810',
      },
      packageId: 'poff_lhr',
      remark: 'Mild redness',
      aftercareCall: 'in_two_days',
    });
  });

  it('maps the area chips onto the API’s body parts and keeps their exact list', () => {
    const values = {
      ...newTreatmentForm('skin', { doctorId: null, therapistId: null }),
      name: 'Upper lip LHR',
      areas: ['upperLip', 'chin', 'underarm', 'fullBody'],
    };
    const fields = treatmentFieldsOf(values, 'Treatment');
    expect(fields.bodyParts).toEqual(['upper_lip', 'chin', 'underarm', 'full_body']);
    expect(fields.parameters.areas).toBe('Upper lip, Chin, Underarm, Full body');
    expect(
      treatmentFormOf(treatmentRecord({ ...fields, parameters: fields.parameters }))
        .areas,
    ).toEqual(['upperLip', 'chin', 'underarm', 'fullBody']);
  });

  it('names Physio’s neck and back as body parts, the joints only in the list', () => {
    const values = {
      ...newTreatmentForm('physio', { doctorId: null, therapistId: null }),
      areas: ['neck', 'knee', 'back'],
    };
    const fields = treatmentFieldsOf(values, 'Treatment');
    expect(fields.bodyParts).toEqual(['neck', 'back']);
    expect(fields.parameters.areas).toBe('Neck, Back, Knee');
  });

  it('clears the areas and fields when the template switches', () => {
    const values = { ...treatmentFormOf(LHR), name: 'Peel' };
    expect(withTemplate(values, 'dental')).toMatchObject({
      template: 'dental',
      name: 'Peel',
      areas: [],
      parameters: {},
    });
  });

  it('saves a blank name as “Treatment” and drops blank fields (A-F11)', () => {
    const values = {
      ...newTreatmentForm('general', { doctorId: null, therapistId: null }),
      parameters: { area: '  ', parameters: 'Dose: 2 ml' },
    };
    expect(treatmentFieldsOf(values, 'Treatment')).toMatchObject({
      name: 'Treatment',
      parameters: { parameters: 'Dose: 2 ml' },
      bodyParts: [],
      remark: null,
    });
  });

  it('fills the next session of the last treatment, on its package while it has a session', () => {
    const current = newTreatmentForm('dental', { doctorId: null, therapistId: null });
    const last = { ...LHR, sessionNumber: 2 };
    const open = patientPackage({ id: 'poff_lhr' });
    expect(
      nextSessionForm(last, current, { sessions: [last], purchases: [open], sold: null }),
    ).toMatchObject({
      template: 'skin',
      name: 'LHR Full Face',
      sessionNumber: 3,
      packageId: 'poff_lhr',
      doctorId: 'mem_dr',
      therapistId: 'mem_th',
      areas: ['face'],
    });
    const usedUp = patientPackage({ id: 'poff_lhr', status: 'used_up', sessionsLeft: 0 });
    expect(
      nextSessionForm(last, current, {
        sessions: [last],
        purchases: [usedUp],
        sold: null,
      }).packageId,
    ).toBeNull();
  });

  it('counts the next session on from the highest one, when the last holds a freed number', () => {
    const current = newTreatmentForm('skin', { doctorId: null, therapistId: null });
    const last = { ...LHR, sessionNumber: 2 };
    const third = { ...LHR, id: 'trt_third', sessionNumber: 3 };
    const reads = { sessions: [last, third], purchases: [], sold: null };
    expect(nextSessionForm(last, current, reads).sessionNumber).toBe(4);
    expect(treatmentStartOf(null, { ...reads, names: [] })?.sessionNumber).toBe(4);
  });

  it('puts a session on a package: its name, offering and id (the server numbers it)', () => {
    const current = newTreatmentForm('skin', { doctorId: null, therapistId: null });
    const row = patientPackage();
    expect(onPackageForm(current, row, [])).toMatchObject({
      name: row.name,
      offeringId: row.offeringId,
      packageId: row.id,
    });
  });

  it('fills the next session on a renewed package, never on another offering’s (bug 5)', () => {
    const current = newTreatmentForm('skin', { doctorId: null, therapistId: null });
    const usedUp = patientPackage({ id: 'poff_lhr', status: 'used_up', sessionsLeft: 0 });
    const renewed = patientPackage({ id: 'poff_new', offeringId: 'off_lhr' });
    const other = patientPackage({ id: 'poff_other', offeringId: 'off_other' });
    expect(
      nextSessionForm(LHR, current, {
        sessions: [LHR],
        purchases: [other, renewed, usedUp],
        sold: null,
      }).packageId,
    ).toBe('poff_new');
    expect(
      nextSessionForm(LHR, current, {
        sessions: [LHR],
        purchases: [other, usedUp],
        sold: null,
      }),
    ).toMatchObject({
      packageId: null,
      offeringId: 'off_lhr',
    });
  });

  it('starts a new treatment on the purchase that pays its last session’s offering', () => {
    const staff = { doctorId: null, therapistId: null };
    const single = patientPackage({ id: 'poff_single', offeringId: 'off_lhr' });
    const purchases = [single, patientPackage({ id: 'poff_lhr' })];
    // The last session's own purchase first, while it can spend.
    expect(newTreatmentForm('skin', staff, following(LHR), purchases).packageId).toBe(
      'poff_lhr',
    );
    expect(newTreatmentForm('skin', staff, following(LHR), [single]).packageId).toBe(
      'poff_single',
    );
  });

  describe('treatmentStartOf (bug 3)', () => {
    const names = [
      { id: 'off_tight', name: 'Skin tightening' },
      { id: 'off_peel', name: 'Peel' },
      { id: 'off_lhr', name: 'LHR Full Face' },
    ];
    const visit = (booking: Parameters<typeof appointmentRow>[0]) => ({
      appointmentId: 'appt_now',
      booking: appointmentRow({
        type: 'treatment',
        offeringId: 'off_tight',
        serviceLabel: 'Tightening, face',
        ...booking,
      }),
    });
    const sold = new Set([...names.map(({ id }) => id), 'off_package']);
    const reads = { sessions: [LHR], names, sold, purchases: [] };
    const onLast = { offeringId: 'off_lhr', name: 'LHR Full Face', last: LHR };

    it('is the booked offering by its own name, else its purchase’s, else the booking’s', () => {
      expect(treatmentStartOf(visit({}), reads)).toMatchObject({
        offeringId: 'off_tight',
        name: 'Skin tightening',
        last: undefined,
      });
      const pack = patientPackage();
      const booked = visit({ type: 'package_session', offeringId: pack.offeringId });
      expect(treatmentStartOf(booked, { ...reads, purchases: [pack] })).toMatchObject({
        offeringId: pack.offeringId,
        name: pack.name,
      });
      expect(treatmentStartOf(visit({}), { ...reads, names: null })).toMatchObject({
        offeringId: 'off_tight',
        name: 'Tightening, face',
      });
    });

    it('links a booking with no offering by its words, else starts on them unlinked', () => {
      // The form's built-in "Peel" carries no offering.
      const peel = visit({ offeringId: null, serviceLabel: 'Peel' });
      expect(treatmentStartOf(peel, reads)).toMatchObject({ offeringId: 'off_peel' });
      const hydra = visit({ offeringId: null, serviceLabel: 'Hydrafacial' });
      expect(treatmentStartOf(hydra, reads)).toMatchObject({
        offeringId: null,
        name: 'Hydrafacial',
        last: undefined,
      });
    });

    it('is the last session for generic words, another booking, or none', () => {
      for (const serviceLabel of ['Treatment', 'LHR Treatment', 'Package session', ' ']) {
        const booked = visit({ offeringId: null, serviceLabel });
        expect(treatmentStartOf(booked, reads)).toMatchObject(onLast);
      }
      expect(treatmentStartOf(visit({ type: 'consultation' }), reads)).toMatchObject(
        onLast,
      );
      expect(treatmentStartOf(null, reads)).toMatchObject(onLast);
      expect(treatmentStartOf(null, { ...reads, sessions: [] })).toBeUndefined();
    });

    it('is the last session once the booked one is done at this visit', () => {
      const atVisit = (patch: Parameters<typeof treatmentRecord>[0]) => ({
        ...reads,
        sessions: doneSessionsOf(
          [
            LHR,
            treatmentRecord({
              offeringId: 'off_tight',
              appointmentId: 'appt_now',
              ...patch,
            }),
          ],
          names,
        ),
      });
      expect(treatmentStartOf(visit({}), atVisit({}))).toMatchObject(onLast);
      expect(treatmentStartOf(visit({}), atVisit({ status: 'reversed' }))).toMatchObject({
        offeringId: 'off_tight',
        last: undefined,
      });
      expect(
        treatmentStartOf(
          visit({}),
          atVisit({ appointmentId: 'appt_before', sessionNumber: 3 }),
        ),
      ).toMatchObject({ offeringId: 'off_tight', last: { sessionNumber: 3 } });
      const byName = atVisit({ offeringId: null, name: 'Hydrafacial' });
      const hydra = visit({ offeringId: null, serviceLabel: 'Hydrafacial' });
      expect(treatmentStartOf(hydra, byName)).toMatchObject(onLast);
    });

    it('keeps only the name of an offering off the list that no purchase pays for', () => {
      const off = { ...reads, sold: new Set(['off_peel']) };
      expect(treatmentStartOf(null, off)).toMatchObject({
        offeringId: null,
        name: 'LHR Full Face',
      });
      expect(treatmentStartOf(visit({ offeringId: 'off_retired' }), off)).toMatchObject({
        offeringId: null,
        name: 'Tightening, face',
      });
      const paid = [patientPackage({ offeringId: 'off_lhr' })];
      expect(treatmentStartOf(null, { ...off, purchases: paid })).toMatchObject(onLast);
      // Nothing is dropped on a read that failed.
      expect(treatmentStartOf(null, { ...off, sold: null })).toMatchObject(onLast);
      expect(treatmentStartOf(null, { ...off, purchases: null })).toMatchObject(onLast);
    });

    it('keeps a used-up package the clinic still sells, so its next session can be billed (bug 5)', () => {
      const spent = { ...LHR, offeringId: 'off_package', name: 'Peel package of 4' };
      const purchases = [
        patientPackage({ offeringId: 'off_package', status: 'used_up', sessionsLeft: 0 }),
      ];
      expect(
        treatmentStartOf(null, { ...reads, sessions: [spent], purchases }),
      ).toMatchObject({
        offeringId: 'off_package',
        name: 'Peel package of 4',
        last: spent,
      });
    });
  });

  it('stores teeth as their FDI codes back to back', () => {
    expect(storedTeeth([21, 18, 11])).toBe('111821');
    expect(teethOf('111821')).toEqual([11, 18, 21]);
    expect(teethOf(undefined)).toEqual([]);
    const all = [
      11, 12, 13, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28, 31, 32, 33, 34, 35,
      36, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48,
    ];
    expect(storedTeeth(all).length).toBeLessThanOrEqual(80);
  });

  it('starts from the patient’s last template, else the one saved last', () => {
    expect(startingTemplate({ ...LHR, template: 'physio' })).toBe('physio');
    rememberTemplate('gynac');
    expect(startingTemplate(undefined)).toBe('gynac');
  });

  it('gives each template its tone', () => {
    expect(templateTone('skin')).toBe('lav');
    expect(templateTone('general')).toBe('stone');
  });
});
