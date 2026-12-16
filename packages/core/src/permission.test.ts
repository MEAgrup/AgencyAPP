// Ported 1:1 from archive/backend-go/internal/core/permission/permission_test.go.
import { describe, expect, it } from 'vitest';
import {
  type Actor,
  actorFromClaims,
  actorFromClientContactClaims,
  actorFromVendorClaims,
  canManageAdmin,
  canReadAll,
  canReadDivision,
  canWrite,
  isClientContactActor,
  isSpv,
  isSpvOf,
  inDivision,
  spvDivisions,
  isTeamLead,
  isTeamLeadOf,
  hasDivisionLevel,
  isSalesAdmin,
  isVendorActor,
  makeRole,
} from './permission';

const actor = (employeeId: string, role: Parameters<typeof makeRole>[0]): Actor => ({
  employeeId,
  role: makeRole(role),
});

describe('role matrix', () => {
  const staff = actor('S', { division: 'Creative', level: 'staff' });
  const lead = actor('L', { division: 'Creative', level: 'spv' });
  const od = actor('O', { od: true });
  const director = actor('D', { director: true });
  // Layered case: one employee is Creative Staff AND OD.
  const staffOD = actor('SO', { division: 'Creative', level: 'staff', od: true });

  const cases: Array<{
    name: string;
    a: Actor;
    canWrite: boolean;
    admin: boolean;
    readAll: boolean;
    lead: boolean;
    readOwnDiv: boolean;
    readOtherDiv: boolean;
  }> = [
    { name: 'staff', a: staff, canWrite: true, admin: false, readAll: false, lead: false, readOwnDiv: false, readOtherDiv: false },
    { name: 'lead', a: lead, canWrite: true, admin: false, readAll: false, lead: true, readOwnDiv: true, readOtherDiv: false },
    { name: 'od', a: od, canWrite: false, admin: false, readAll: true, lead: false, readOwnDiv: true, readOtherDiv: true },
    { name: 'director', a: director, canWrite: true, admin: true, readAll: true, lead: true, readOwnDiv: true, readOtherDiv: true },
    { name: 'staff+od', a: staffOD, canWrite: true, admin: false, readAll: true, lead: false, readOwnDiv: true, readOtherDiv: true },
  ];

  it.each(cases)('$name', (c) => {
    expect(canWrite(c.a)).toBe(c.canWrite);
    expect(canManageAdmin(c.a)).toBe(c.admin);
    expect(canReadAll(c.a)).toBe(c.readAll);
    expect(isSpv(c.a, 'Creative')).toBe(c.lead);
    expect(canReadDivision(c.a, 'Creative')).toBe(c.readOwnDiv);
    expect(canReadDivision(c.a, 'Ads')).toBe(c.readOtherDiv);
  });
});

// The layered OD scope must never confer write; only the underlying division
// scope does. A pure OD (no division) cannot write.
describe('layered OD never writes from OD scope', () => {
  it('pure OD is read-only', () => {
    const pureOD = actor('O', { od: true });
    expect(canWrite(pureOD)).toBe(false);
  });

  it('Staff+OD writes from staff scope but is not a lead', () => {
    const staffOD = actor('SO', { division: 'Creative', level: 'staff', od: true });
    expect(canWrite(staffOD)).toBe(true);
    expect(isSpv(staffOD, 'Creative')).toBe(false);
  });
});

// actorFromClaims must mirror employee_claims (SQL) and ResolveActor (Go): the
// same five app_metadata keys mapped identically. These cases pin that parity.
describe('layered sales_admin (DECISIONS 2026-11-24)', () => {
  it('actorFromClaims membaca sales_admin=true jadi role.salesAdmin', () => {
    const a = actorFromClaims({ employee_id: 'EMP-SA', division: 'Sales', level: 'staff', sales_admin: true });
    expect(a.role).toEqual({ division: 'Sales', level: 'staff', od: false, director: false, salesAdmin: true });
    expect(isSalesAdmin(a)).toBe(true);
  });

  it('absen / false / string → TIDAK ada kunci salesAdmin (bentuk Role akun lain tidak berubah)', () => {
    for (const v of [undefined, false, 'true', 1]) {
      const a = actorFromClaims({ employee_id: 'EMP-X', division: 'Sales', level: 'staff', sales_admin: v });
      expect(a.role).toEqual({ division: 'Sales', level: 'staff', od: false, director: false });
      expect(isSalesAdmin(a)).toBe(false);
    }
  });

  it('bukan level dan bukan read-all: isSpv/canReadAll/canReadDivision/canManageAdmin tetap false', () => {
    const a = actorFromClaims({ employee_id: 'EMP-SA', division: 'Sales', level: 'staff', sales_admin: true });
    expect(isSpv(a, 'Sales')).toBe(false);
    expect(canReadAll(a)).toBe(false);
    expect(canReadDivision(a, 'Sales')).toBe(false);
    expect(canManageAdmin(a)).toBe(false);
  });
});

describe('actorFromClaims (JWT app_metadata → Actor)', () => {
  it('maps a mapped staff', () => {
    const a = actorFromClaims({ employee_id: 'EMP-1', division: 'Creative', level: 'staff', od: false, director: false });
    expect(a).toEqual({ employeeId: 'EMP-1', role: { division: 'Creative', level: 'staff', od: false, director: false } });
    expect(canWrite(a)).toBe(true);
    expect(isSpv(a, 'Creative')).toBe(false);
  });

  it('maps a division lead', () => {
    const a = actorFromClaims({ employee_id: 'EMP-2', division: 'Ads', level: 'spv' });
    expect(isSpv(a, 'Ads')).toBe(true);
    expect(isSpv(a, 'Creative')).toBe(false);
  });

  it('maps a pure Director (no mapping) — director true, empty division/level', () => {
    const a = actorFromClaims({ employee_id: 'EMP-3', division: '', level: '', od: false, director: true });
    expect(a.role).toEqual({ division: '', level: '', od: false, director: true });
    expect(canManageAdmin(a)).toBe(true);
    expect(canReadAll(a)).toBe(true);
    expect(isSpv(a, 'Whatever')).toBe(true); // director carries lead authority everywhere
  });

  it('maps a layered Staff+OD', () => {
    const a = actorFromClaims({ employee_id: 'EMP-4', division: 'Creative', level: 'staff', od: true });
    expect(canReadAll(a)).toBe(true);
    expect(canWrite(a)).toBe(true); // writes from the underlying division scope
  });

  it('coalesces missing division/level to empty (never elevated)', () => {
    const a = actorFromClaims({ employee_id: 'EMP-5' });
    expect(a.role).toEqual({ division: '', level: '', od: false, director: false });
  });

  it('rejects an unknown level to empty scope (no privilege inference)', () => {
    const a = actorFromClaims({ employee_id: 'EMP-6', level: 'superadmin' });
    expect(a.role.level).toBe('');
  });

  it('coerces non-boolean od/director to false', () => {
    const a = actorFromClaims({ employee_id: 'EMP-7', od: 'true', director: 1 });
    expect(a.role.od).toBe(false);
    expect(a.role.director).toBe(false);
  });

  it('throws when employee_id is missing or empty (unresolved actor)', () => {
    expect(() => actorFromClaims({})).toThrow(/employee_id missing/);
    expect(() => actorFromClaims({ employee_id: '' })).toThrow(/employee_id missing/);
    expect(() => actorFromClaims(null)).toThrow(/employee_id missing/);
    expect(() => actorFromClaims(undefined)).toThrow(/employee_id missing/);
  });
});

// LT-61: the second, structurally separate auth realm — a vendor Actor is a
// no-op everywhere except the vendorId-aware gates in livestream.ts.
describe('actorFromVendorClaims (LT-61 vendor JWT app_metadata → Actor)', () => {
  it('builds a vendor Actor with employeeId=vendorId and an all-empty Role', () => {
    const a = actorFromVendorClaims({ vendor_id: 'VND-202608-0001' });
    expect(a).toEqual<Actor>({
      employeeId: 'VND-202608-0001',
      vendorId: 'VND-202608-0001',
      role: makeRole({}),
    });
    expect(isVendorActor(a)).toBe(true);
  });

  it('throws when vendor_id is missing or empty (unresolved vendor actor)', () => {
    expect(() => actorFromVendorClaims({})).toThrow(/vendor_id missing/);
    expect(() => actorFromVendorClaims({ vendor_id: '' })).toThrow(/vendor_id missing/);
    expect(() => actorFromVendorClaims(null)).toThrow(/vendor_id missing/);
    expect(() => actorFromVendorClaims(undefined)).toThrow(/vendor_id missing/);
  });

  it('isVendorActor is false for a normal employee Actor', () => {
    expect(isVendorActor(actorFromClaims({ employee_id: 'EMP-1' }))).toBe(false);
  });
});

// M15-C2: the third, structurally separate auth realm — a client-contact
// Actor is a no-op everywhere except the isClientContactActor-aware gates.
describe('actorFromClientContactClaims (M15-C2 client-contact JWT app_metadata → Actor)', () => {
  it('builds a client-contact Actor with employeeId=clientContactId, clientId set, and an all-empty Role', () => {
    const a = actorFromClientContactClaims({
      client_contact_id: '11111111-1111-1111-1111-111111111111',
      client_id: 'CLI-202608-0001',
    });
    expect(a).toEqual<Actor>({
      employeeId: '11111111-1111-1111-1111-111111111111',
      clientContactId: '11111111-1111-1111-1111-111111111111',
      clientId: 'CLI-202608-0001',
      role: makeRole({}),
    });
    expect(isClientContactActor(a)).toBe(true);
  });

  it('throws when client_contact_id or client_id is missing or empty', () => {
    expect(() => actorFromClientContactClaims({})).toThrow(/client_contact_id\/client_id missing/);
    expect(() =>
      actorFromClientContactClaims({ client_contact_id: 'x' }),
    ).toThrow(/client_contact_id\/client_id missing/);
    expect(() =>
      actorFromClientContactClaims({ client_id: 'CLI-202608-0001' }),
    ).toThrow(/client_contact_id\/client_id missing/);
    expect(() => actorFromClientContactClaims(null)).toThrow(/client_contact_id\/client_id missing/);
    expect(() => actorFromClientContactClaims(undefined)).toThrow(/client_contact_id\/client_id missing/);
  });

  it('isClientContactActor is false for a normal employee or vendor Actor', () => {
    expect(isClientContactActor(actorFromClaims({ employee_id: 'EMP-1' }))).toBe(false);
    expect(isClientContactActor(actorFromVendorClaims({ vendor_id: 'VND-202608-0001' }))).toBe(false);
  });
});

describe('keputusan 2026-12-15: Lead = tim, SPV = se-divisi', () => {
  it('actorFromClaims menerima spv dan lead', () => {
    expect(actorFromClaims({ employee_id: 'E', division: 'Account', level: 'spv' }).role.level).toBe('spv');
    expect(actorFromClaims({ employee_id: 'E', division: 'Account', level: 'lead' }).role.level).toBe('lead');
    expect(actorFromClaims({ employee_id: 'E', division: 'Account', level: 'boss' }).role.level).toBe('');
  });

  it('SPV = se-divisi; Lead TIDAK lagi se-divisi', () => {
    const spv = actorFromClaims({ employee_id: 'S', division: 'Account', level: 'spv' });
    const lead = actorFromClaims({ employee_id: 'L', division: 'Account', level: 'lead' });
    expect(isSpv(spv, 'Account')).toBe(true);
    expect(isSpv(spv, 'KOL')).toBe(false);
    expect(canReadDivision(spv, 'Account')).toBe(true);
    expect(isSpv(lead, 'Account')).toBe(false);
    expect(canReadDivision(lead, 'Account')).toBe(false);
    expect(isTeamLead(lead)).toBe(true);
    expect(isTeamLead(spv)).toBe(false);
  });

  it('SPV berdivisi kosong tidak cocok dengan divisi kosong', () => {
    const spv = actorFromClaims({ employee_id: 'S', division: '', level: 'spv' });
    expect(isSpv(spv, '')).toBe(false);
  });

  it('isTeamLeadOf: fail-closed tanpa tim dimuat; lintas divisi bila anggota', () => {
    const lead = actorFromClaims({ employee_id: 'L', division: 'Account', level: 'lead' });
    expect(isTeamLeadOf(lead, 'KOL-1')).toBe(false);
    const loaded = { ...lead, teamMemberIds: ['KOL-1', 'SO-1'] };
    expect(isTeamLeadOf(loaded, 'KOL-1')).toBe(true);
    expect(isTeamLeadOf(loaded, 'SO-1')).toBe(true);
    expect(isTeamLeadOf(loaded, 'AM-X')).toBe(false);
    expect(isTeamLeadOf(loaded, '')).toBe(false);
    const spv = { ...actorFromClaims({ employee_id: 'S', division: 'Account', level: 'spv' }), teamMemberIds: ['KOL-1'] };
    expect(isTeamLeadOf(spv, 'KOL-1')).toBe(false);
  });

  it('hasDivisionLevel: staff, lead, spv', () => {
    for (const level of ['staff', 'lead', 'spv']) {
      expect(hasDivisionLevel(actorFromClaims({ employee_id: 'E', division: 'KOL', level }))).toBe(true);
    }
    expect(hasDivisionLevel(actorFromClaims({ employee_id: 'E', division: 'KOL', level: '' }))).toBe(false);
  });
});

// Keputusan 2026-12-16 (migrasi 20270101100000): SPV multi-divisi.
describe('SPV multi-divisi', () => {
  const multi = actorFromClaims({
    employee_id: 'Y', division: 'Account', level: 'spv',
    spv_divisi_tambahan: ['KOL', 'Store Operation', 'Account', '', 7],
  });
  const single = actorFromClaims({ employee_id: 'S', division: 'Account', level: 'spv' });

  it('actorFromClaims: membaca divisi tambahan, buang utama/kosong/non-string', () => {
    expect(multi.role.spvDivisiTambahan).toEqual(['KOL', 'Store Operation']);
    expect(spvDivisions(multi)).toEqual(['Account', 'KOL', 'Store Operation']);
  });

  it('SPV dua divisi: gate SPV & keanggotaan berlaku di semua divisi yang dicakup', () => {
    for (const d of ['Account', 'KOL', 'Store Operation']) {
      expect(isSpv(multi, d)).toBe(true);
      expect(isSpvOf(multi, d)).toBe(true);
      expect(inDivision(multi, d)).toBe(true);
      expect(canReadDivision(multi, d)).toBe(true);
    }
    expect(isSpv(multi, 'Creative')).toBe(false);
    expect(inDivision(multi, 'Creative')).toBe(false);
    expect(isSpvOf(multi, '')).toBe(false);
  });

  it('SPV satu divisi TIDAK berubah: bentuk Role & hasil gate identik', () => {
    expect(single.role).toEqual({ division: 'Account', level: 'spv', od: false, director: false });
    expect(isSpv(single, 'Account')).toBe(true);
    expect(isSpv(single, 'KOL')).toBe(false);
    expect(inDivision(single, 'KOL')).toBe(false);
    expect(spvDivisions(single)).toEqual(['Account']);
  });

  it('klaim tambahan diabaikan untuk staff/lead/divisi kosong/non-array', () => {
    for (const c of [
      { employee_id: 'E', division: 'Account', level: 'staff', spv_divisi_tambahan: ['KOL'] },
      { employee_id: 'E', division: 'Account', level: 'lead', spv_divisi_tambahan: ['KOL'] },
      { employee_id: 'E', division: '', level: 'spv', spv_divisi_tambahan: ['KOL'] },
      { employee_id: 'E', division: 'Account', level: 'spv', spv_divisi_tambahan: 'KOL' },
    ]) {
      const a = actorFromClaims(c);
      expect(a.role.spvDivisiTambahan).toBeUndefined();
      expect(inDivision(a, 'KOL')).toBe(false);
      expect(isSpvOf(a, 'KOL')).toBe(false);
    }
  });

  it('inDivision tanpa divisi tambahan = kesamaan persis (termasuk string kosong)', () => {
    const unmapped = actorFromClaims({ employee_id: 'E', division: '', level: '' });
    expect(inDivision(unmapped, '')).toBe(true);
    expect(inDivision(single, 'Account')).toBe(true);
  });

  it('Director tetap SPV di mana pun; isSpvOf tidak memberi Director', () => {
    const dir = actor('D', { director: true });
    expect(isSpv(dir, 'KOL')).toBe(true);
    expect(isSpvOf(dir, 'KOL')).toBe(false);
  });
});
