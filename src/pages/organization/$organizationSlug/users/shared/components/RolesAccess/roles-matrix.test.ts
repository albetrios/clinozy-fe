import { describe, expect, it } from 'vitest';

import {
  APP_PERMISSION_CODES,
  boxChange,
  codeChange,
  MATRIX_ROWS,
  type MatrixRow,
  rowChange,
  rowState,
  SPECIAL_PERMISSIONS,
} from './roles-matrix.ts';

const rowOf = (id: MatrixRow['id']): MatrixRow => {
  const row = MATRIX_ROWS.find((candidate) => candidate.id === id);
  if (!row) throw new Error(`no matrix row ${id}`);
  return row;
};

const sorted = (codes: readonly string[]) => [...codes].sort();

describe('the matrix’s rows — every box is one clinozy-be code', () => {
  it('maps the four actions to read / create / update / delete', () => {
    expect(rowOf('lead').codes).toEqual({
      view: 'lead:read',
      create: 'lead:create',
      edit: 'lead:update',
      delete: 'lead:delete',
    });
  });

  it('leaves out the codes clinozy-be lacks: a treatment’s delete, a review’s and an offering’s read', () => {
    expect(rowOf('patient_treatment').codes.delete).toBeNull();
    expect(rowOf('patient_review').codes.view).toBeNull();
    expect(rowOf('offering').codes.view).toBeNull();
  });

  it('holds every box code and special switch — and no workspace code', () => {
    expect(APP_PERMISSION_CODES.has('lead:read')).toBe(true);
    expect(APP_PERMISSION_CODES.has('offering:lower_price:read')).toBe(true);
    expect(APP_PERMISSION_CODES.has('patient:private_album:read')).toBe(true);
    // The rows' "—" leave no code behind.
    expect(APP_PERMISSION_CODES.has('patient_treatment:delete')).toBe(false);
    expect(APP_PERMISSION_CODES.has('offering:read')).toBe(false);
    expect(APP_PERMISSION_CODES.has('api-key:manage')).toBe(false);
    expect(APP_PERMISSION_CODES.has('audit-log:read')).toBe(false);
  });

  it('lists one export per section and three reads beyond a box', () => {
    const exports = SPECIAL_PERMISSIONS.filter((special) => special.kind === 'export');
    expect(new Set(exports.map((special) => special.section)).size).toBe(exports.length);
    expect(
      SPECIAL_PERMISSIONS.filter((special) => special.kind !== 'export').map(
        (special) => special.code,
      ),
    ).toEqual([
      'offering:lower_price:read',
      'patient:clinical_record:read',
      'patient:private_album:read',
    ]);
  });
});

describe('rowState — the Row pill', () => {
  const lead = rowOf('lead');

  it('reads none, some and full — over the row’s own codes only', () => {
    expect(rowState(lead, new Set())).toBe('none');
    expect(rowState(lead, new Set(['contact:read', 'lead:export']))).toBe('none');
    expect(rowState(lead, new Set(['lead:read']))).toBe('some');
    expect(
      rowState(lead, new Set(['lead:read', 'lead:create', 'lead:update', 'lead:delete'])),
    ).toBe('full');
  });

  it('counts a row with a "—" box full once its real boxes are on', () => {
    expect(
      rowState(
        rowOf('patient_treatment'),
        new Set([
          'patient_treatment:read',
          'patient_treatment:create',
          'patient_treatment:update',
        ]),
      ),
    ).toBe('full');
  });
});

describe('boxChange — one box, never a write blind', () => {
  const lead = rowOf('lead');

  it('brings View along with Create, Edit or Delete, held already or not', () => {
    // Held on this screen says nothing of now: a colleague may have taken it meanwhile.
    for (const codes of [[], ['lead:read']]) {
      expect(boxChange(codes, lead, 'create')).toEqual({
        add: ['lead:create', 'lead:read'],
        remove: [],
      });
    }
  });

  it('turns one write off and names no other box', () => {
    expect(
      boxChange(['lead:read', 'lead:create', 'lead:update'], lead, 'create'),
    ).toEqual({ add: [], remove: ['lead:create'] });
  });

  it('takes the whole row with View off, also what this screen does not know is held', () => {
    expect(boxChange(['lead:read', 'contact:read', 'lead:export'], lead, 'view')).toEqual(
      {
        add: [],
        remove: ['lead:read', 'lead:create', 'lead:update', 'lead:delete'],
      },
    );
  });

  it('turns View on alone', () => {
    expect(boxChange([], lead, 'view')).toEqual({ add: ['lead:read'], remove: [] });
  });

  it('changes nothing for a "—" box, and adds no View a row lacks', () => {
    expect(boxChange([], rowOf('patient_treatment'), 'delete')).toEqual({
      add: [],
      remove: [],
    });
    // A review is read with its patient: creating one brings no read of its own.
    expect(boxChange([], rowOf('patient_review'), 'create')).toEqual({
      add: ['patient_review:create'],
      remove: [],
    });
  });
});

describe('rowChange — the Row pill’s click', () => {
  it('turns every box on from none or some, and every box off from full', () => {
    const lead = rowOf('lead');
    const full = ['lead:read', 'lead:create', 'lead:update', 'lead:delete'];
    expect(rowChange([], lead)).toEqual({ add: full, remove: [] });
    expect(rowChange(['lead:update', 'task:read'], lead)).toEqual({
      add: full,
      remove: [],
    });
    expect(rowChange([...full, 'task:read'], lead)).toEqual({ add: [], remove: full });
  });

  it('turns on only the boxes a row has', () => {
    expect(sorted(rowChange([], rowOf('offering')).add)).toEqual([
      'offering:create',
      'offering:delete',
      'offering:update',
    ]);
  });
});

describe('codeChange — a special or workspace switch', () => {
  it('gives a code missing and takes one held', () => {
    expect(codeChange(['lead:read'], 'lead:export')).toEqual({
      add: ['lead:export'],
      remove: [],
    });
    expect(codeChange(['lead:export', 'lead:read'], 'lead:export')).toEqual({
      add: [],
      remove: ['lead:export'],
    });
  });
});
