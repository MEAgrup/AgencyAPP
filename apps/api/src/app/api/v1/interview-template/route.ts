/**
 * /api/v1/interview-template — template pertanyaan Interview per jenis jasa.
 *   GET  ?master_service_id=MSV-…  → semua pertanyaan jasa itu (termasuk nonaktif).
 *        Baca: Head of Account / staf Account / OD / Director.
 *   POST { master_service_id, section, label, tipe, hint? } → tambah pertanyaan
 *        kustom (Q-n). Tulis: Head of Account / Director.
 * Tabel RLS default-deny (pola kualifikasi_config) — gerbang ada di domain
 * `interview-template.ts`, jadi `db()` service-role di sini bukan pelebaran.
 */
import { interviewTemplate } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { interviewPertanyaanToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const masterServiceId = new URL(request.url).searchParams.get('master_service_id') ?? '';
    const rows = await interviewTemplate.listTemplate(db(), actor, masterServiceId);
    return json({ data: rows.map(interviewPertanyaanToWire) });
  });
}

interface Body {
  master_service_id?: string;
  section?: string;
  label?: string;
  tipe?: string;
  hint?: string | null;
}

export async function POST(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const b = await readJson<Body>(request);
    const p = await interviewTemplate.createPertanyaan(db(), actor, {
      masterServiceId: b.master_service_id ?? '',
      section: b.section ?? '',
      label: b.label ?? '',
      tipe: b.tipe ?? '',
      hint: b.hint ?? null,
    });
    return json(interviewPertanyaanToWire(p), 201);
  });
}
