// Gerbang UI "Simpan Link Kontrak" (SPK) — cermin `finance.canAttachContract`.
// Layered sales_admin (DECISIONS 2026-11-24): SPK = link dokumen transaksi,
// klien MANA PUN.
import { describe, expect, it } from 'vitest';
import { canAttachContract, type Client } from './clients';

const client = { sales_pic_id: 'EMP-PIC', sales_allocation: [] } as unknown as Client;
const role = (o: Partial<{ division: string; level: string; director: boolean; sales_admin: boolean }>) => ({
  division: '', level: '', od: false, director: false, ...o,
});

describe('canAttachContract (UI)', () => {
  it('sales_admin boleh untuk klien yang bukan miliknya', () => {
    expect(canAttachContract(role({ division: 'Sales', level: 'staff', sales_admin: true }), 'EMP-YUNI', client)).toBe(true);
  });
  it('Sales staff biasa yang bukan PIC/alokasi tetap tidak', () => {
    expect(canAttachContract(role({ division: 'Sales', level: 'staff' }), 'EMP-YUNI', client)).toBe(false);
    expect(canAttachContract(role({ division: 'Sales', level: 'staff', sales_admin: false }), 'EMP-YUNI', client)).toBe(false);
  });
  it('jalur lama tidak berubah: PIC, Sales lead, Director boleh; Finance tidak', () => {
    expect(canAttachContract(role({ division: 'Sales', level: 'staff' }), 'EMP-PIC', client)).toBe(true);
    expect(canAttachContract(role({ division: 'Sales', level: 'lead' }), 'EMP-X', client)).toBe(true);
    expect(canAttachContract(role({ director: true }), 'EMP-X', client)).toBe(true);
    expect(canAttachContract(role({ division: 'Finance', level: 'lead' }), 'EMP-X', client)).toBe(false);
  });
});
