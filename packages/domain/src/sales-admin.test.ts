/**
 * Layered `sales_admin` (feedback Sales Admin 2026-11-18, DECISIONS 2026-11-24)
 * — tes NEGATIF: kapabilitas ini membuka baca klien/kontrak + tulis jendela
 * kontrak SAJA (lihat `contract.test.ts`). Semua gerbang di bawah ini harus
 * memperlakukan sales_admin persis seperti Sales staff biasa.
 */
import { describe, expect, it, vi } from 'vitest';
import { permission, statemachine } from '@cdps/core';
import { client, finance, salesperf } from './index';

const salesAdmin = (): permission.Actor => ({
  employeeId: 'ZZ-SALESADMIN',
  role: permission.makeRole({ division: 'Sales', level: 'staff', salesAdmin: true }),
});
const salesStaff = (): permission.Actor => ({
  employeeId: 'ZZ-SALES',
  role: permission.makeRole({ division: 'Sales', level: 'staff' }),
});

describe('sales_admin TIDAK memberi lebih dari yang diminta', () => {
  it('tidak bisa reassign Sales PIC / PIC Komisi (canReassignPic)', () => {
    expect(client.canReassignPic(salesAdmin())).toBe(false);
    expect(client.canReassignPic(salesStaff())).toBe(false);
  });

  it('tidak bisa mengedit field Account (target GMV / marketing budget)', () => {
    expect(client.canEditAccountRevisable(salesAdmin())).toBe(false);
  });

  it('tidak bisa memverifikasi pembayaran Finance', () => {
    expect(finance.canVerifyPayment(salesAdmin())).toBe(false);
  });

  it('Kinerja Sales tetap own-only, dan tidak bisa mengelola target', () => {
    expect(salesperf.scopeFor(salesAdmin())).toEqual(salesperf.scopeFor(salesStaff()));
    expect(salesperf.scopeFor(salesAdmin())).toEqual({ ownOnly: true });
    expect(salesperf.canManageTargets(salesAdmin())).toBe(false);
  });

  it('approval negosiasi: sm_transition menerima role IDENTIK dengan Sales staff (bukan lead, bukan director)', async () => {
    const seen: unknown[] = [];
    const exec = {
      smTransition: vi.fn(async (args: unknown) => {
        seen.push(args);
        return { ok: true, from: 'x', to: 'y' };
      }),
    } as unknown as statemachine.SmExecutor;
    const req = (actor: permission.Actor) => ({
      machine: 'attempt', entityType: 'attempt', table: 'prospect_attempts',
      entityId: 'ATT-1', to: 'Negotiation - Approved', actor,
    }) as unknown as statemachine.TransitionRequest;
    await statemachine.transition(exec, req(salesAdmin()));
    await statemachine.transition(exec, req(salesStaff()));
    const strip = (a: unknown) => ({ ...(a as Record<string, unknown>), actorEmployeeId: '' });
    expect(strip(seen[0])).toEqual(strip(seen[1]));
    expect((seen[0] as { roleLead: boolean; roleDirector: boolean }).roleLead).toBe(false);
    expect((seen[0] as { roleLead: boolean; roleDirector: boolean }).roleDirector).toBe(false);
  });
});
