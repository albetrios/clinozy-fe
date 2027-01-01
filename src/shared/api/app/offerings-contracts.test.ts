import { describe, expect, it } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';
import {
  INVOICE_TEST_OFFERINGS,
  TEST_CONSULTATION_ID,
} from '@/tests/utils/invoice-doubles.ts';
import { offeringRecord, offerRecord } from '@/tests/utils/offering-doubles.ts';

import {
  isOfferCodeInUse,
  isOfferingNameTaken,
  OFFER_DEFAULTS,
  offerChangeOf,
  OFFERING_DEFAULTS,
  offeringChangeOf,
  offeringsFor,
  soldAtBranch,
} from './offerings-contracts.ts';

/** A refusal as the fetch client raises it. */
const refusal = (status: number, error: Record<string, unknown>) =>
  new HttpError('refused', status, '/app/offerings', 'POST', { error });

describe('the conflicts a save reads (D81)', () => {
  it('reads a taken name from its reason, or from a 409 that carries none', () => {
    expect(isOfferingNameTaken(refusal(409, { reason: 'offering_name_taken' }))).toBe(
      true,
    );
    // clinozy-be before D81: "A record with these details already exists", no reason.
    expect(isOfferingNameTaken(refusal(409, { code: 'conflict' }))).toBe(true);
    expect(isOfferingNameTaken(refusal(409, { reason: 'record_changed' }))).toBe(false);
    expect(isOfferingNameTaken(refusal(400, { code: 'validation_error' }))).toBe(false);
    expect(isOfferingNameTaken(new Error('offline'))).toBe(false);
  });

  it('reads a code in use the same way', () => {
    expect(isOfferCodeInUse(refusal(409, { reason: 'offer_code_in_use' }))).toBe(true);
    expect(isOfferCodeInUse(refusal(409, { code: 'conflict' }))).toBe(true);
    expect(isOfferCodeInUse(refusal(409, { reason: 'offering_name_taken' }))).toBe(false);
    expect(isOfferCodeInUse(refusal(409, { reason: 'record_changed' }))).toBe(false);
  });
});

describe('what a change sends', () => {
  it('sends a new offering’s defaults as a full change against an old record', () => {
    const change = offeringChangeOf(
      offeringRecord({ category: 'package', tone: 'lav', sessions: 6 }),
      { ...OFFERING_DEFAULTS, name: 'Research Peel', price: 2000 },
      { canSetLowestPrice: true },
    );
    expect(change).toEqual({
      category: 'treatment',
      tone: 'sage',
      branch_ids: [],
      offer_price: null,
      sessions: 1,
      search_terms: [],
      description: null,
    });
  });

  it('sends nothing when only the code’s case differs', () => {
    expect(
      offerChangeOf(offerRecord(), {
        ...OFFER_DEFAULTS,
        name: 'Research Diwali glow',
        code: 'Diwali25',
        value: 15,
        offeringIds: offerRecord().offeringIds,
      }),
    ).toBeNull();
  });
});

describe('what an invoice lists (KICKOFF §6.9 Items)', () => {
  it('lists active offerings of the type: consultations alone for a consultation invoice', () => {
    const inactive = offeringRecord({ id: 'off_gone', name: 'Gone', isActive: false });
    const clinic = offeringsFor([...INVOICE_TEST_OFFERINGS, inactive], 'clinic', null);
    expect(clinic.map((row) => row.name)).toEqual(['Research Peel', 'LHR Full Face']);
    expect(
      offeringsFor(INVOICE_TEST_OFFERINGS, 'consultation', null).map((row) => row.id),
    ).toEqual([TEST_CONSULTATION_ID]);
  });

  it('lists only what a branch sells once one is picked', () => {
    const elsewhere = offeringsFor(
      [offeringRecord({ branchIds: ['brn_other'] })],
      'clinic',
      'brn_this',
    );
    expect(elsewhere).toEqual([]);
  });
});

describe('where an offering is sold (bug 198)', () => {
  it('sells one without branches everywhere, one with branches only there', () => {
    const everywhere = offeringRecord({ branchIds: [] });
    const vesu = offeringRecord({ branchIds: ['brn_vesu0000000000000000'] });
    expect(soldAtBranch(everywhere, 'brn_main0000000000000000')).toBe(true);
    expect(soldAtBranch(vesu, 'brn_vesu0000000000000000')).toBe(true);
    expect(soldAtBranch(vesu, 'brn_main0000000000000000')).toBe(false);
    // No branch known yet holds nothing back.
    expect(soldAtBranch(vesu, null)).toBe(true);
  });
});
