'use client';

/**
 * Tim & Kinerja › Tim Lead (alamat tetap `/admin/tim-lead`) — atur anggota tim seorang Lead (keputusan 2026-12-15).
 *
 * Model: SPV = melihat data SE-DIVISI; Lead = hanya melihat anggota tim yang
 * ditugaskan kepadanya (lintas divisi). Halaman ini tempat penugasan itu:
 *   - Direktur: semua Lead, bisa menambah/menonaktifkan anggota.
 *   - SPV: Lead yang SEDIVISI dengannya, bisa menambah/menonaktifkan anggota
 *     (anggota boleh dari divisi mana pun).
 *   - OD / HR: semua Lead, bisa menambah/menonaktifkan anggota (2026-12-26),
 *     kecuali tim Direktur dan timnya sendiri.
 *   - Lead: melihat timnya sendiri (tidak bisa mengubahnya).
 * Server adalah gerbang sebenarnya (`admin.canManageLeadTeam`); tombol di sini
 * hanya disembunyikan sebagai kesopanan.
 *
 * Level Lead/SPV sendiri diaktifkan Direktur, OD, atau HR di Admin › Role Mapping.
 */

import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import EmployeePicker from '@/components/EmployeePicker';
import { useAssignableEmployees } from '@/lib/directory';
import { canManageLeadTeamUi, leadTeamBlockReason, listLeadTeam, listLeads, setLeadTeamMember } from '@/lib/lead-team';
import type { LeadSummary, LeadTeamMember } from '@/lib/types';

export default function TimLeadPage() {
  return (
    <Suspense fallback={<div className="stack"><p className="muted">Memuat...</p></div>}>
      <TimLeadInner />
    </Suspense>
  );
}

function TimLeadInner() {
  const { role, employee } = useAuth();
  const params = useSearchParams();

  const [leads, setLeads] = useState<LeadSummary[] | null>(null);
  const [leadsError, setLeadsError] = useState<string | null>(null);
  const [leadId, setLeadId] = useState<string>(params.get('lead') ?? '');

  const [members, setMembers] = useState<LeadTeamMember[] | null>(null);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [newMember, setNewMember] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadLeads = useCallback(async () => {
    setLeadsError(null);
    try {
      const res = await listLeads();
      setLeads(res.data);
      setLeadId((prev) => prev || res.data[0]?.employee_id || '');
    } catch (err) {
      setLeadsError(errorMessage(err));
      setLeads([]);
    }
  }, []);

  const loadMembers = useCallback(async () => {
    if (leadId === '') {
      setMembers(null);
      return;
    }
    setMembersError(null);
    try {
      const res = await listLeadTeam(leadId);
      setMembers(res.data);
    } catch (err) {
      setMembersError(errorMessage(err));
      setMembers([]);
    }
  }, [leadId]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);
  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const lead = useMemo(() => leads?.find((l) => l.employee_id === leadId) ?? null, [leads, leadId]);
  const blockReason = leadTeamBlockReason(role, employee?.employee_id, lead);
  const canManage = canManageLeadTeamUi(role, lead?.division ?? '') && blockReason === null;

  // Pilihan anggota: seluruh karyawan aktif terpetakan (lintas divisi), minus
  // Lead itu sendiri dan anggota yang sudah aktif.
  const { employees, loading: dirLoading, error: dirError } = useAssignableEmployees(undefined, undefined, canManage);
  const pilihan = useMemo(() => {
    const aktif = new Set((members ?? []).filter((m) => m.aktif).map((m) => m.member_employee_id));
    return (employees ?? []).filter((e) => e.employee_id !== leadId && !aktif.has(e.employee_id));
  }, [employees, members, leadId]);

  async function toggle(memberId: string, aktif: boolean) {
    setBusy(memberId);
    setMsg(null);
    setError(null);
    try {
      await setLeadTeamMember(leadId, memberId, aktif);
      setMsg(aktif ? 'Anggota tim ditambahkan.' : 'Anggota tim dinonaktifkan.');
      await Promise.all([loadMembers(), loadLeads()]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (newMember === '') return;
    await toggle(newMember, true);
    setNewMember('');
  }

  return (
    <div className="stack">
      <div>
        <h1>Tim Lead</h1>
        <p className="muted">
          SPV = melihat data SE-DIVISI. Lead = hanya melihat anggota tim yang ditugaskan kepadanya
          (lintas divisi). Anggota tim diatur oleh Direktur, OD, HR, atau SPV yang
          sedivisi dengan Lead-nya. Level SPV/Lead diaktifkan dan dicabut oleh Direktur, OD, atau HR
          di Admin › Role Mapping. SPV/Head divisi tidak dapat mengangkat atau mencabut SPV/Lead.
        </p>
      </div>

      <section className="card">
        <div className="cardHeader">
          <h2>Pilih Lead</h2>
        </div>
        {leadsError && <div className="alert alertError" role="alert">{leadsError}</div>}
        {leads && leads.length === 0 && !leadsError && (
          <div className="emptyState">
            Belum ada karyawan berlevel Lead yang bisa Anda lihat. Direktur, OD, atau HR mengaktifkan Lead di Admin › Role Mapping.
          </div>
        )}
        {leads && leads.length > 0 && (
          <div className="field">
            <label htmlFor="tim-lead">Lead</label>
            <select id="tim-lead" value={leadId} onChange={(e) => setLeadId(e.target.value)}>
              {leads.map((l) => (
                <option key={l.employee_id} value={l.employee_id}>
                  {l.nama} — {l.division || l.divisi} ({l.jumlah_anggota_tim} anggota)
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      {lead && (
        <section className="card">
          <div className="cardHeader">
            <h2>Anggota Tim {lead.nama}</h2>
          </div>
          {msg && <div className="alert alertSuccess" role="status">{msg}</div>}
          {error && <div className="alert alertError" role="alert">{error}</div>}
          {membersError && <div className="alert alertError" role="alert">{membersError}</div>}

          {canManage && (
            <form className="form" onSubmit={handleAdd} data-testid="tim-lead-tambah">
              <div className="field">
                <EmployeePicker
                  id="tim-lead-anggota"
                  employees={pilihan}
                  loading={dirLoading}
                  error={dirError}
                  value={newMember}
                  onChange={setNewMember}
                  label="Tambah Anggota (lintas divisi)"
                  emptyHint="Tidak ada karyawan aktif terpetakan yang bisa ditambahkan."
                  note="Anggota boleh dari divisi mana pun. Lead akan melihat klien, aktivitas, dan tugas anggota ini."
                />
              </div>
              <button type="submit" className="btn btnPrimary" disabled={newMember === '' || busy !== null}>
                {busy === newMember && newMember !== '' ? 'Menyimpan...' : 'Tambah Anggota'}
              </button>
            </form>
          )}
          {!canManage && (
            <p className="muted" style={{ fontSize: 12 }}>
              Anda hanya dapat melihat tim ini. {blockReason ?? 'Perubahan dilakukan Direktur, OD, HR, atau SPV sedivisi.'}
            </p>
          )}

          {members && members.length === 0 && <div className="emptyState">Belum ada anggota tim.</div>}
          {members && members.length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Nama</th>
                    <th>Divisi CDPS</th>
                    <th>Jabatan</th>
                    <th>Status</th>
                    {canManage && <th>Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.id}>
                      <td>{m.member_employee_id}</td>
                      <td>{m.member_nama}</td>
                      <td>{m.member_division || '—'}</td>
                      <td>{m.member_jabatan}</td>
                      <td>
                        {m.aktif ? (
                          <span className="badge badge-green">Aktif</span>
                        ) : (
                          <span className="badge badge-darkgray">Nonaktif</span>
                        )}
                      </td>
                      {canManage && (
                        <td>
                          <button
                            type="button"
                            className={`btn ${m.aktif ? 'btnSecondary' : 'btnPrimary'}`}
                            disabled={busy !== null}
                            onClick={() => toggle(m.member_employee_id, !m.aktif)}
                          >
                            {busy === m.member_employee_id ? 'Memproses...' : m.aktif ? 'Nonaktifkan' : 'Aktifkan Lagi'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
