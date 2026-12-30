import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/core/http/api.ts', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
import { api } from '@/core/http/api.ts';

import { appInstant } from './app-time.ts';
import { contactWire, toContact } from './contacts-contracts.ts';
import { NOT_ASKED_ALLERGIES, type PatientAllergies } from './patient-allergies.ts';
import type { PersonAnswers, SentPersonChange } from './patient-person.ts';
import {
  createPatient,
  deletePatient,
  fetchPatient,
  fetchPatientAllergies,
  listPatients,
  patientListQuery,
  restorePatient,
  updatePatient,
  updatePatientAllergies,
} from './patients-api.ts';
import type { PatientFields } from './patients-contracts.ts';

/** The clinic's day every range here is read on. */
const TODAY = '2026-10-03';
/** Midnight at the start of a clinic day, as the API's instant. */
const midnight = (date: string) => appInstant(date, '00:00');

const PATIENT_ID = 'pat_priya0000000000000000';
const CONTACT_ID = 'con_priya0000000000000000';
const BRANCH_ID = 'brn_main0000000000000000';

/** A patient as clinozy-be answers it. */
const patientWireRow = (patch: Record<string, unknown> = {}) => ({
  id: PATIENT_ID,
  patient_number: 3508,
  contact_id: CONTACT_ID,
  home_branch_id: BRANCH_ID,
  types: ['aesthetic'],
  status: 'new',
  conversion: 'not_converted',
  doctor_membership_id: null,
  follow_up_at: null,
  notes: null,
  lead_id: null,
  has_data_consent: true,
  has_photo_consent: false,
  allergies: [],
  has_no_known_allergies: false,
  contraindications: [],
  created_at: '2026-09-20T05:00:00.000Z',
  updated_at: '2026-10-01T08:00:00.000Z',
  ...patch,
});

/** The patient's person as `GET /app/contacts` answers a row. */
const contactWireRow = (patch: Record<string, unknown> = {}) => ({
  id: CONTACT_ID,
  contact_number: 1188,
  first_name: 'Priya',
  last_name: 'Shah',
  primary_phone: '+919876543210',
  email: null,
  instagram_handles: [],
  default_channel: 'whatsapp',
  preference_tags: [],
  patient_id: PATIENT_ID,
  open_lead_id: null,
  last_activity_at: null,
  last_received_at: null,
  is_awaiting_reply: false,
  updated_at: '2026-10-01T07:00:00.000Z',
  gender: 'female',
  date_of_birth: '1995-10-27',
  date_of_birth_is_approximate: false,
  age: 31,
  address: 'Adajan',
  referral_source: null,
  referred_by_contact_id: null,
  referred_by_name: null,
  has_marketing_consent: true,
  patient_number: 3508,
  ...patch,
});

/** The person with every number, as `GET /app/contacts/:contact_id` answers. */
const contactWithPhones = (patch: Record<string, unknown> = {}) => ({
  ...contactWireRow(),
  phones: [
    { phone: '+919876543210', is_primary: true, is_on_whatsapp: true },
    { phone: '+919876500000', is_primary: false, is_on_whatsapp: false },
  ],
  ...patch,
});

/** The drawer's fields for Priya, as read. */
const priyaFields = (patch: Partial<PatientFields> = {}): PatientFields => ({
  firstName: 'Priya',
  lastName: 'Shah',
  phone: '+919876543210',
  phone2: '+919876500000',
  gender: 'female',
  dateOfBirth: '1995-10-27',
  age: null,
  address: 'Adajan',
  referralSource: null,
  referredByName: null,
  homeBranchId: BRANCH_ID,
  types: ['aesthetic'],
  status: 'new',
  conversion: 'not_converted',
  followUpAt: null,
  notes: null,
  consents: ['data', 'marketing'],
  allergies: NOT_ASKED_ALLERGIES,
  ...patch,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(appInstant(TODAY, '10:00')));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('patientListQuery', () => {
  it('reads newest first, 50 a page, with nothing filtered', () => {
    expect(patientListQuery({ view: 'all' }, TODAY)).toEqual({
      limit: 50,
      q: undefined,
      types: undefined,
      status: undefined,
      conversion: undefined,
      created_from: undefined,
      created_to: undefined,
      follow_up_at_from: undefined,
      follow_up_at_to: undefined,
      sort: undefined,
      order: undefined,
    });
  });

  it("reads an age band as the person's age range (feat-approximate-age)", () => {
    expect(patientListQuery({ view: 'all', age: 'adult' }, TODAY)).toMatchObject({
      age_from: 30,
      age_to: 44,
    });
  });

  it('reads Follow-up due as every follow-up up to the end of today', () => {
    expect(patientListQuery({ view: 'follow' }, TODAY)).toMatchObject({
      follow_up_at_to: midnight('2026-10-04'),
    });
  });

  it('reads Recall as the inactive patients', () => {
    expect(patientListQuery({ view: 'recall', status: 'vip' }, TODAY)).toMatchObject({
      status: 'inactive',
    });
  });

  it('sends the filters and the column sort the API names', () => {
    expect(
      patientListQuery(
        {
          q: 'priya',
          types: ['aesthetic', 'lhr'],
          status: 'regular',
          conversion: 'converted',
          created: 'today',
          followUp: 'tomorrow',
          sort: 'followUp',
          order: 'asc',
        },
        TODAY,
      ),
    ).toMatchObject({
      q: 'priya',
      types: 'aesthetic,lhr',
      status: 'regular',
      conversion: 'converted',
      created_from: midnight(TODAY),
      created_to: midnight('2026-10-04'),
      follow_up_at_from: midnight('2026-10-04'),
      follow_up_at_to: midnight('2026-10-05'),
      sort: 'follow_up_at',
      order: 'asc',
    });
  });

  it('sends no search for an empty one', () => {
    expect(patientListQuery({ q: '' }, TODAY).q).toBeUndefined();
  });
});

describe('listPatients', () => {
  it('reads a page and its people in one more call, by id', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({
        data: [patientWireRow()],
        meta: { pagination: { has_more: true, next: 'cur_2', estimated_total: 61 } },
      } as never)
      .mockResolvedValueOnce({ data: [contactWireRow()] } as never);

    const page = await listPatients({ view: 'all' }, 'cur_1');

    expect(api.get).toHaveBeenNthCalledWith(1, '/app/patients', {
      query: expect.objectContaining({ limit: 50, after: 'cur_1' }),
    });
    expect(api.get).toHaveBeenNthCalledWith(2, '/app/contacts', {
      query: { ids: CONTACT_ID, limit: 1 },
    });
    expect(page.next).toBe('cur_2');
    expect(page.total).toBe(61);
    expect(page.rows[0]).toMatchObject({
      id: PATIENT_ID,
      seq: 3508,
      contactId: CONTACT_ID,
      name: 'Priya Shah',
      phone: '+919876543210',
      gender: 'female',
      dateOfBirth: '1995-10-27',
      consents: ['data', 'marketing'],
      contactUpdatedAt: '2026-10-01T07:00:00.000Z',
      updatedAt: '2026-10-01T08:00:00.000Z',
    });
  });

  it('keeps a row whose person could not be read, nameless', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [patientWireRow()] } as never)
      .mockResolvedValueOnce({ data: [] } as never);

    const page = await listPatients({});

    expect(page.next).toBeNull();
    expect(page.rows[0]).toMatchObject({ seq: 3508, name: '', phone: '' });
  });
});

describe('fetchPatient', () => {
  it('reads the file and its person, every number with it', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: patientWireRow() } as never)
      .mockResolvedValueOnce({ data: contactWithPhones() } as never);

    const patient = await fetchPatient(PATIENT_ID);

    expect(api.get).toHaveBeenNthCalledWith(1, '/app/patients/{patient_id}', {
      params: { patient_id: PATIENT_ID },
    });
    expect(api.get).toHaveBeenNthCalledWith(2, '/app/contacts/{contact_id}', {
      params: { contact_id: CONTACT_ID },
    });
    expect(patient.phone2).toBe('+919876500000');
    expect(patient.phones).toHaveLength(2);
  });

  it('reads a file whose medical details are hidden from the caller as null, not as none (D83)', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({
        data: patientWireRow({ allergies: null, contraindications: null, notes: null }),
      } as never)
      .mockResolvedValueOnce({ data: contactWithPhones() } as never);

    const patient = await fetchPatient(PATIENT_ID);

    expect(patient.allergies).toBeNull();
    expect(patient.contraindications).toBeNull();
    expect(patient.notes).toBeNull();
  });

  it('keeps an empty list as none recorded', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({
        data: patientWireRow({ allergies: ['Penicillin'] }),
      } as never)
      .mockResolvedValueOnce({ data: contactWithPhones() } as never);

    const patient = await fetchPatient(PATIENT_ID);

    expect(patient.allergies).toEqual(['Penicillin']);
    expect(patient.contraindications).toEqual([]);
  });
});

describe('createPatient', () => {
  it('creates a new person with the file — the first number the primary', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: patientWireRow() } as never);
    vi.mocked(api.get).mockResolvedValueOnce({ data: contactWithPhones() } as never);

    await createPatient({
      fields: priyaFields(),
      person: 'new',
      idempotencyKey: 'key-1',
    });

    expect(api.post).toHaveBeenCalledWith('/app/patients', {
      body: {
        contact: {
          first_name: 'Priya',
          last_name: 'Shah',
          phones: [
            { phone: '+919876543210', is_primary: true, is_on_whatsapp: true },
            { phone: '+919876500000', is_primary: false, is_on_whatsapp: true },
          ],
          gender: 'female',
          date_of_birth: '1995-10-27',
          address: 'Adajan',
          referral_source: null,
          referred_by_name: null,
          has_marketing_consent: true,
        },
        home_branch_id: BRANCH_ID,
        types: ['aesthetic'],
        status: 'new',
        conversion: 'not_converted',
        follow_up_at: null,
        notes: null,
        has_data_consent: true,
        has_photo_consent: false,
      },
      idempotencyKey: 'key-1',
    });
  });

  it('opens the file on a person the clinic knows, and a cleared conversion as Not converted', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: patientWireRow() } as never);
    vi.mocked(api.get).mockResolvedValueOnce({ data: contactWithPhones() } as never);

    await createPatient({
      fields: priyaFields({ conversion: null }),
      person: { contactId: CONTACT_ID },
      idempotencyKey: 'key-2',
    });

    const [, init] = vi.mocked(api.post).mock.calls[0] ?? [];
    expect(init).toMatchObject({
      body: { contact_id: CONTACT_ID, conversion: 'not_converted' },
    });
    expect((init as { body: Record<string, unknown> }).body).not.toHaveProperty(
      'contact',
    );
  });
});

describe('createPatient on someone the clinic knows', () => {
  const LEAD_SEEN = '2026-10-01T07:00:00.000Z';
  /** Priya while she is only a lead's person: a name and a number. */
  const lead = (patch: Record<string, unknown> = {}) =>
    contactWithPhones({
      patient_id: null,
      patient_number: null,
      gender: null,
      date_of_birth: null,
      age: null,
      address: null,
      has_marketing_consent: false,
      phones: [{ phone: '+919876543210', is_primary: true, is_on_whatsapp: false }],
      ...patch,
    });
  const known = (seen: Record<string, unknown> = {}, answers: PersonAnswers = {}) => ({
    contactId: CONTACT_ID,
    known: { seen: toContact(contactWire.parse(lead(seen))), answers },
  });
  const answerContact = (row: unknown) =>
    vi.mocked(api.get).mockResolvedValueOnce({ data: row } as never);
  const sentToContact = () => vi.mocked(api.patch).mock.calls.at(-1)?.[1];

  it('fills what their contact had empty before opening the file — nothing typed is dropped', async () => {
    answerContact(lead());
    answerContact(contactWithPhones());
    vi.mocked(api.post).mockResolvedValueOnce({ data: patientWireRow() } as never);

    await createPatient({
      fields: priyaFields({ dateOfBirth: null, age: 34, referralSource: 'instagram' }),
      person: known(),
      idempotencyKey: 'key-9',
    });

    expect(api.patch).toHaveBeenCalledWith('/app/contacts/{contact_id}', {
      params: { contact_id: CONTACT_ID },
      body: {
        phones: [
          { phone: '+919876543210', is_primary: true, is_on_whatsapp: false },
          { phone: '+919876500000', is_primary: false, is_on_whatsapp: true },
        ],
        has_marketing_consent: true,
        address: 'Adajan',
        gender: 'female',
        age: 34,
        referral_source: 'instagram',
        referred_by_contact_id: null,
        expected_updated_at: LEAD_SEEN,
      },
      idempotencyKey: expect.stringMatching(
        /^key-9:contact:2026-10-01T07:00:00\.000Z:phones\./,
      ),
    });
    expect(api.post).toHaveBeenCalledWith(
      '/app/patients',
      expect.objectContaining({
        body: expect.objectContaining({ contact_id: CONTACT_ID }),
      }),
    );
  });

  it('writes a differing detail only when the desk picked the typed one', async () => {
    const saved = { address: '5 Old Road', gender: 'male' };
    answerContact(lead(saved));
    answerContact(contactWithPhones());
    vi.mocked(api.post).mockResolvedValueOnce({ data: patientWireRow() } as never);

    await createPatient({
      fields: priyaFields(),
      person: known(saved, { address: 'typed', gender: 'saved' }),
      idempotencyKey: 'key-10',
    });

    const body = (sentToContact() as { body: Record<string, unknown> }).body;
    expect(body).toMatchObject({ address: 'Adajan' });
    expect(body).not.toHaveProperty('gender');
  });

  it('sends nothing to a contact that holds it all, and a missing last name to one without', async () => {
    const same = {
      gender: 'female',
      date_of_birth: '1995-10-27',
      age: 30,
      address: ' adajan',
      has_marketing_consent: true,
    };
    answerContact(lead(same));
    answerContact(contactWithPhones());
    vi.mocked(api.post).mockResolvedValue({ data: patientWireRow() } as never);
    await createPatient({
      fields: priyaFields({ phone2: null }),
      person: known(same),
      idempotencyKey: 'key-11',
    });
    expect(api.patch).not.toHaveBeenCalled();

    answerContact(lead({ ...same, last_name: null }));
    answerContact(contactWithPhones());
    await createPatient({
      fields: priyaFields({ phone2: null }),
      person: known({ ...same, last_name: null }),
      idempotencyKey: 'key-12',
    });
    expect(sentToContact()).toMatchObject({ body: { last_name: 'Shah' } });
  });

  it('goes on from its own half after a cut save, with what was corrected meanwhile', async () => {
    const sent: SentPersonChange[] = [];
    const person = known();
    answerContact(lead());
    vi.mocked(api.post).mockRejectedValueOnce(new Error('offline'));
    await expect(
      createPatient({ fields: priyaFields(), person, sent, idempotencyKey: 'key-13' }),
    ).rejects.toThrow('offline');

    // The contact took the first try's details; the desk corrects the address.
    const LANDED = '2026-10-03T04:31:00.000Z';
    answerContact(
      contactWithPhones({ patient_id: null, patient_number: null, updated_at: LANDED }),
    );
    answerContact(contactWithPhones());
    vi.mocked(api.post).mockResolvedValueOnce({ data: patientWireRow() } as never);
    await createPatient({
      fields: priyaFields({ address: '14 Law Garden' }),
      person,
      sent,
      idempotencyKey: 'key-14',
    });
    expect(sentToContact()).toMatchObject({
      body: { address: '14 Law Garden', expected_updated_at: LANDED },
    });
  });

  it('is refused when a colleague changed the person since they were seen', async () => {
    answerContact(lead({ address: 'Theirs', updated_at: '2026-10-03T04:31:00.000Z' }));
    answerContact(contactWithPhones());
    vi.mocked(api.post).mockResolvedValueOnce({ data: patientWireRow() } as never);
    await createPatient({
      fields: priyaFields(),
      person: known(),
      idempotencyKey: 'key-15',
    });
    // The old time stamp: clinozy-be answers `409 record_changed`.
    expect(sentToContact()).toMatchObject({ body: { expected_updated_at: LEAD_SEEN } });
  });

  it('opens a new person in the household of the one on the number', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: patientWireRow() } as never);
    answerContact(contactWithPhones());
    await createPatient({
      fields: priyaFields({ firstName: 'Aarav' }),
      person: { householdOf: CONTACT_ID },
      idempotencyKey: 'key-16',
    });
    expect(vi.mocked(api.post).mock.calls[0]?.[1]).toMatchObject({
      body: { contact: { first_name: 'Aarav', household_contact_id: CONTACT_ID } },
    });
  });
});

describe('updatePatient after a cut save', () => {
  const READ_AT = '2026-10-01T07:00:00.000Z';
  const LANDED = '2026-10-03T04:31:00.000Z';

  /** Priya as read, then the patient as they stand at the next read. */
  async function editPriya(now: {
    file?: Record<string, unknown>;
    person?: Record<string, unknown>;
  }) {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: patientWireRow() } as never)
      .mockResolvedValueOnce({ data: contactWithPhones() } as never);
    const record = await fetchPatient(PATIENT_ID);
    vi.mocked(api.get).mockImplementation((async (path: string) =>
      path.startsWith('/app/patients')
        ? { data: patientWireRow(now.file) }
        : { data: contactWithPhones(now.person) }) as never);
    return record;
  }
  const calls = (path: string) =>
    vi.mocked(api.patch).mock.calls.filter(([called]) => called === path);

  it('goes through with a corrected address once its own first half had landed (bug 26)', async () => {
    const record = await editPriya({
      person: { address: '12 Law Garden', updated_at: LANDED },
    });
    const sent: PatientFields[] = [];
    vi.mocked(api.patch)
      .mockResolvedValueOnce({ data: {} } as never)
      .mockRejectedValueOnce(new Error('offline'));
    const typed = { address: '12 Law Garden', notes: 'Prefers mornings' };
    await expect(
      updatePatient({
        record,
        fields: priyaFields(typed),
        sent,
        idempotencyKey: 'try-1',
      }),
    ).rejects.toThrow('offline');

    vi.mocked(api.patch).mockResolvedValue({ data: {} } as never);
    await updatePatient({
      record,
      fields: priyaFields({ ...typed, address: '14 Law Garden' }),
      sent,
      idempotencyKey: 'try-2',
    });
    expect(calls('/app/contacts/{contact_id}').at(-1)?.[1]).toMatchObject({
      body: { address: '14 Law Garden', expected_updated_at: LANDED },
    });
    expect(calls('/app/patients/{patient_id}').at(-1)?.[1]).toMatchObject({
      body: {
        notes: 'Prefers mornings',
        expected_updated_at: '2026-10-01T08:00:00.000Z',
      },
    });
  });

  it('sends only the missing half when nothing was changed for the retry', async () => {
    const record = await editPriya({
      person: { address: '12 Law Garden', updated_at: LANDED },
    });
    await updatePatient({
      record,
      fields: priyaFields({ address: '12 Law Garden', notes: 'Prefers mornings' }),
      sent: [priyaFields({ address: '12 Law Garden', notes: 'Prefers mornings' })],
      idempotencyKey: 'try-2',
    });
    expect(calls('/app/contacts/{contact_id}')).toHaveLength(0);
    expect(calls('/app/patients/{patient_id}')).toHaveLength(1);
  });

  describe('with a third number', () => {
    const entry = (phone: string, isPrimary = false) => ({
      phone,
      is_primary: isPrimary,
      is_on_whatsapp: true,
    });
    const FIRST = '+919876543210';
    const SECOND = '+919876500000';
    const THIRD = '+919800000003';
    /** Edit three numbers; the first try landed as `landed`, its answer lost. */
    async function retry(landed: string[], first: string | null, then: string | null) {
      const record = await editPriya({
        person: {
          phones: landed.map((phone, index) => entry(phone, index === 0)),
          updated_at: LANDED,
        },
      });
      await updatePatient({
        record: {
          ...record,
          phones: [FIRST, SECOND, THIRD].map((phone, index) => ({
            phone,
            isPrimary: index === 0,
            isOnWhatsapp: true,
          })),
        },
        fields: priyaFields({ phone2: then, notes: 'x' }),
        sent: [priyaFields({ phone2: first, notes: 'x' })],
        idempotencyKey: 'try-2',
      });
      const [, init] = calls('/app/contacts/{contact_id}').at(-1) ?? [];
      return (init as { body: { phones: { phone: string }[] } } | undefined)?.body;
    }

    it('keeps it after a cleared Mobile 2 — nothing is sent again', async () => {
      expect(await retry([FIRST, THIRD], null, null)).toBeUndefined();
    });

    it('sends nothing again after a replaced one, whatever order the server lists', async () => {
      const ninth = '+919811111119';
      expect(await retry([FIRST, THIRD, ninth], ninth, ninth)).toBeUndefined();
    });

    it('takes the first try’s number off when Mobile 2 is corrected again', async () => {
      const body = await retry(
        [FIRST, THIRD, '+919811111119'],
        '+919811111119',
        '+919822222222',
      );
      expect(body).toMatchObject({ expected_updated_at: LANDED });
      expect(body?.phones.map((phone) => phone.phone)).toEqual([
        FIRST,
        '+919822222222',
        THIRD,
      ]);
    });
  });

  it('still lets the server refuse a colleague’s change made meanwhile', async () => {
    const record = await editPriya({
      person: { address: 'Theirs', updated_at: LANDED },
      file: { notes: 'Theirs', updated_at: LANDED },
    });
    await updatePatient({
      record,
      fields: priyaFields({ address: '14 Law Garden', notes: 'Mine' }),
      sent: [priyaFields({ address: '12 Law Garden', notes: 'Mine' })],
      idempotencyKey: 'try-2',
    });
    expect(calls('/app/contacts/{contact_id}')[0]?.[1]).toMatchObject({
      body: { expected_updated_at: READ_AT },
    });
    expect(calls('/app/patients/{patient_id}')[0]?.[1]).toMatchObject({
      body: { expected_updated_at: '2026-10-01T08:00:00.000Z' },
    });
  });
});

describe('updatePatient', () => {
  async function readPriya() {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: patientWireRow() } as never)
      .mockResolvedValueOnce({ data: contactWithPhones() } as never);
    const record = await fetchPatient(PATIENT_ID);
    vi.mocked(api.get).mockReset();
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: patientWireRow() } as never)
      .mockResolvedValueOnce({ data: contactWithPhones() } as never);
    return record;
  }

  it('writes only the person when only the person changed, with its read and its own key', async () => {
    const record = await readPriya();

    await updatePatient({
      record,
      fields: priyaFields({ firstName: 'Priyanka' }),
      idempotencyKey: 'key-3',
    });

    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith('/app/contacts/{contact_id}', {
      params: { contact_id: CONTACT_ID },
      body: expect.objectContaining({
        first_name: 'Priyanka',
        expected_updated_at: '2026-10-01T07:00:00.000Z',
      }),
      idempotencyKey: 'key-3:contact:2026-10-01T07:00:00.000Z',
    });
  });

  it('writes only the file when only the file changed', async () => {
    const record = await readPriya();

    await updatePatient({
      record,
      fields: priyaFields({ status: 'vip', consents: ['data', 'photos', 'marketing'] }),
      idempotencyKey: 'key-4',
    });

    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith('/app/patients/{patient_id}', {
      params: { patient_id: PATIENT_ID },
      body: expect.objectContaining({
        status: 'vip',
        has_photo_consent: true,
        expected_updated_at: '2026-10-01T08:00:00.000Z',
      }),
      idempotencyKey: 'key-4:patient:2026-10-01T08:00:00.000Z',
    });
  });

  it('keeps the numbers past the second, after the two the drawer edits', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: patientWireRow() } as never)
      .mockResolvedValueOnce({
        data: contactWithPhones({
          phones: [
            { phone: '+919876543210', is_primary: true, is_on_whatsapp: true },
            { phone: '+919876500000', is_primary: false, is_on_whatsapp: false },
            { phone: '+919800000003', is_primary: false, is_on_whatsapp: false },
          ],
        }),
      } as never);
    const record = await fetchPatient(PATIENT_ID);
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: patientWireRow() } as never)
      .mockResolvedValueOnce({ data: contactWithPhones() } as never);

    await updatePatient({
      record,
      fields: priyaFields({ phone2: '+919811111111' }),
      idempotencyKey: 'key-5',
    });

    expect(api.patch).toHaveBeenCalledWith(
      '/app/contacts/{contact_id}',
      expect.objectContaining({
        body: expect.objectContaining({
          phones: [
            { phone: '+919876543210', is_primary: true, is_on_whatsapp: true },
            { phone: '+919811111111', is_primary: false, is_on_whatsapp: true },
            { phone: '+919800000003', is_primary: false, is_on_whatsapp: false },
          ],
        }),
      }),
    );
  });

  it('writes nothing when nothing changed, and answers the patient as read again', async () => {
    const record = await readPriya();

    const saved = await updatePatient({
      record,
      fields: priyaFields(),
      idempotencyKey: 'key-6',
    });

    expect(api.patch).not.toHaveBeenCalled();
    expect(saved.id).toBe(PATIENT_ID);
  });
});

describe('a patient’s allergies (bug 69)', () => {
  const READ_AT = '2026-10-01T08:00:00.000Z';
  const LANDED = '2026-10-03T04:31:00.000Z';
  const listed = (...items: string[]): PatientAllergies => ({ state: 'listed', items });

  /** Priya as read, then as she stands at every later read. */
  async function readPriya(
    asRead: Record<string, unknown> = {},
    now: Record<string, unknown> = asRead,
  ) {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: patientWireRow(asRead) } as never)
      .mockResolvedValueOnce({ data: contactWithPhones() } as never);
    const record = await fetchPatient(PATIENT_ID);
    vi.mocked(api.get).mockImplementation((async (path: string) =>
      path.startsWith('/app/patients')
        ? { data: patientWireRow(now) }
        : { data: contactWithPhones() }) as never);
    vi.mocked(api.patch).mockResolvedValue({ data: {} } as never);
    return record;
  }
  const bodies = () =>
    vi
      .mocked(api.patch)
      .mock.calls.map(([, init]) => (init as { body: Record<string, unknown> }).body);

  it('reads a server without the mark, and still saves a list there', async () => {
    const record = await readPriya({ has_no_known_allergies: undefined });
    expect(record.hasNoKnownAllergies).toBeNull();
    await updatePatient({
      record,
      fields: priyaFields({ allergies: listed('Latex') }),
      idempotencyKey: 'key',
    });
    expect(bodies()[0]).toMatchObject({ allergies: ['Latex'] });
    expect(bodies()[0]).not.toHaveProperty('has_no_known_allergies');
  });

  it('never sends them with another field, nor for a member who may not see them', async () => {
    const record = await readPriya({ allergies: ['Latex'] });
    await updatePatient({
      record,
      fields: priyaFields({ status: 'vip', allergies: listed('Latex') }),
      idempotencyKey: 'key',
    });
    const hidden = await readPriya({ allergies: null, has_no_known_allergies: null });
    await updatePatient({
      record: hidden,
      fields: priyaFields({ status: 'vip', allergies: { state: 'hidden' } }),
      idempotencyKey: 'key',
    });
    expect(bodies()).toHaveLength(2);
    for (const body of bodies()) {
      expect(body).toMatchObject({ status: 'vip' });
      expect(body).not.toHaveProperty('allergies');
      expect(body).not.toHaveProperty('has_no_known_allergies');
    }
  });

  it('neither repeats nor undoes a drawer save whose answer was lost', async () => {
    const record = await readPriya({}, { allergies: ['Latex'], updated_at: LANDED });
    const first = priyaFields({ allergies: listed('Latex') });
    await updatePatient({ record, fields: first, sent: [first], idempotencyKey: 'key' });
    expect(api.patch).not.toHaveBeenCalled();

    await updatePatient({
      record,
      fields: priyaFields({ allergies: listed('Latex', 'Iodine') }),
      sent: [first],
      idempotencyKey: 'key',
    });
    expect(bodies()[0]).toMatchObject({
      allergies: ['Latex', 'Iodine'],
      expected_updated_at: LANDED,
    });
  });

  it('sends a new file’s allergies, and leaves the word out when nobody asked', async () => {
    await readPriya();
    vi.mocked(api.post).mockResolvedValue({ data: patientWireRow() } as never);
    const create = (allergies: PatientAllergies) =>
      createPatient({
        fields: priyaFields({ allergies }),
        person: 'new',
        idempotencyKey: 'key',
      });
    await create(listed('Latex'));
    await create({ state: 'noneKnown' });
    await create(NOT_ASKED_ALLERGIES);
    const [some, none, unasked] = vi
      .mocked(api.post)
      .mock.calls.map(([, init]) => (init as { body: Record<string, unknown> }).body);
    expect(some).toMatchObject({ allergies: ['Latex'] });
    expect(some).not.toHaveProperty('has_no_known_allergies');
    expect(none).toMatchObject({ has_no_known_allergies: true });
    expect(none).not.toHaveProperty('allergies');
    expect(unasked).not.toHaveProperty('allergies');
    expect(unasked).not.toHaveProperty('has_no_known_allergies');
  });

  it('reads the allergies alone in one request', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: patientWireRow({ allergies: ['Latex'], updated_at: LANDED }),
    } as never);
    expect(await fetchPatientAllergies(PATIENT_ID)).toEqual({
      allergies: ['Latex'],
      hasNoKnownAllergies: false,
      updatedAt: LANDED,
    });
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  describe('updatePatientAllergies — the allergies alone, as the Rx check panel writes them', () => {
    it('sends them alone, over the file as read', async () => {
      const record = await readPriya();
      await updatePatientAllergies({
        record,
        allergies: listed('Latex'),
        idempotencyKey: 'key',
      });
      expect(api.patch).toHaveBeenCalledTimes(1);
      expect(api.patch).toHaveBeenCalledWith('/app/patients/{patient_id}', {
        params: { patient_id: PATIENT_ID },
        body: { allergies: ['Latex'], expected_updated_at: READ_AT },
        idempotencyKey: `key:allergies:${READ_AT}`,
      });
    });

    it('sends nothing again when its lost try had landed', async () => {
      const record = await readPriya({}, { allergies: ['Latex'], updated_at: LANDED });
      const saved = await updatePatientAllergies({
        record,
        allergies: listed('Latex'),
        sent: [listed('Latex')],
        idempotencyKey: 'key',
      });
      expect(api.patch).not.toHaveBeenCalled();
      expect(saved.allergies).toEqual(['Latex']);
    });

    it('lets the server refuse it over a colleague’s change', async () => {
      const record = await readPriya({}, { allergies: ['Iodine'], updated_at: LANDED });
      await updatePatientAllergies({
        record,
        allergies: listed('Latex'),
        sent: [listed('Latex')],
        idempotencyKey: 'key',
      });
      expect(bodies()[0]).toEqual({ allergies: ['Latex'], expected_updated_at: READ_AT });
    });
  });
});

describe('deletePatient and restorePatient', () => {
  it('deletes with the reason and note the confirm picked', async () => {
    vi.mocked(api.delete).mockResolvedValueOnce({ data: undefined } as never);

    await deletePatient({ patientId: PATIENT_ID, reason: 'other', note: 'Moved city' });

    expect(api.delete).toHaveBeenCalledWith('/app/patients/{patient_id}', {
      params: { patient_id: PATIENT_ID },
      reason: 'other',
      note: 'Moved city',
    });
  });

  it('restores with the action key and reads the person back', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: patientWireRow() } as never);
    vi.mocked(api.get).mockResolvedValueOnce({ data: contactWithPhones() } as never);

    const patient = await restorePatient(PATIENT_ID, 'key-7');

    expect(api.post).toHaveBeenCalledWith('/app/patients/{patient_id}/restore', {
      params: { patient_id: PATIENT_ID },
      idempotencyKey: 'key-7',
    });
    expect(patient.name).toBe('Priya Shah');
  });
});
