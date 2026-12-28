import { describe, expect, it } from 'vitest';

import {
  canSpendSession,
  type PatientPackageRow,
  purchaseToSpend,
} from './patient-packages-contracts.ts';

const PEEL = 'off_peel0000000000000000';

const purchase = (patch: Partial<PatientPackageRow> = {}): PatientPackageRow => ({
  id: 'poff_first000000000000000',
  offeringId: PEEL,
  name: 'Peel package of 4',
  sessionsTotal: 4,
  sessionsUsed: 1,
  sessionsLeft: 3,
  status: 'active',
  validUntil: null,
  invoiceId: null,
  createdAt: '2026-10-01T05:00:00.000Z',
  updatedAt: '2026-10-01T05:00:00.000Z',
  ...patch,
});
const used = purchase({ sessionsUsed: 4, sessionsLeft: 0, status: 'used_up' });
const renewed = purchase({ id: 'poff_renewed0000000000000' });

describe('canSpendSession', () => {
  it('takes an active purchase with a session left only', () => {
    expect(canSpendSession(purchase())).toBe(true);
    expect(canSpendSession(used)).toBe(false);
    expect(canSpendSession(purchase({ status: 'expired' }))).toBe(false);
  });
});

describe('purchaseToSpend', () => {
  it('stays on the last session’s purchase while it can spend, even when another ends first', () => {
    const rows = [
      purchase({ id: 'poff_soon00000000000000000', validUntil: '2026-10-05' }),
      purchase(),
    ];
    expect(
      purchaseToSpend(rows, { offeringId: PEEL, purchaseId: purchase().id })?.id,
    ).toBe(purchase().id);
  });

  it('moves to the renewed package once the old one is used up or ended (bug 5)', () => {
    for (const old of [used, purchase({ status: 'expired' })]) {
      expect(
        purchaseToSpend([renewed, old], { offeringId: PEEL, purchaseId: old.id })?.id,
      ).toBe(renewed.id);
    }
  });

  it('takes a single treatment paid ahead (bug 2)', () => {
    const single = purchase({ sessionsTotal: 1, sessionsUsed: 0, sessionsLeft: 1 });
    expect(purchaseToSpend([single], { offeringId: PEEL })).toBe(single);
  });

  it('takes the one that ends first, one without an end last, then the oldest', () => {
    const later = purchase({ id: 'poff_later', validUntil: '2027-01-01' });
    const sooner = purchase({ id: 'poff_sooner', validUntil: '2026-11-01' });
    const older = purchase({ id: 'poff_older', createdAt: '2026-09-01T05:00:00.000Z' });
    const ask = { offeringId: PEEL };
    expect(purchaseToSpend([purchase(), later, sooner], ask)).toBe(sooner);
    expect(purchaseToSpend([purchase(), older], ask)).toBe(older);
  });

  it('never takes another offering’s, a spent one, or one for a session with no offering', () => {
    const other = purchase({ offeringId: 'off_other000000000000000' });
    expect(purchaseToSpend([other, used], { offeringId: PEEL })).toBeNull();
    expect(purchaseToSpend([purchase()], { offeringId: null })).toBeNull();
  });
});
