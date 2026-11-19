/**
 * Template pertanyaan Interview per jenis jasa → tata letak form (2026-11-19).
 *
 * Murni (tanpa React, tanpa fetch) supaya bisa dites per kasus. Tiga tugas:
 *
 *  1. **FieldSpec dari template.** Pertanyaan bawaan (kunci katalog: B1-4, B2-7,
 *     …) memakai spec katalog `INTERVIEW_FIELDS` — opsi enum, `sumber_angka`,
 *     tanda skor — dengan label/hint dari template (yang bisa diedit Head of
 *     Account). Pertanyaan tambahan (`Q-n`) jadi spec sederhana non-skor.
 *  2. **Satu kunci = satu kotak isian.** Jawaban berkunci per INTERVIEW
 *     (`interview_answer (section, field_key)`), bukan per layanan. Klien dengan
 *     dua layanan yang sama-sama menanyakan B1-4 tetap hanya punya satu jawaban
 *     B1-4, jadi kotaknya muncul di layanan PERTAMA yang menanyakannya; layanan
 *     berikutnya menampilkan rujukan "sudah ditanyakan di …".
 *  3. **Jawaban lama tetap terbaca.** Jawaban yang kuncinya tidak ditanyakan
 *     lagi (pertanyaan dinonaktifkan, atau layanan berubah) dikumpulkan sebagai
 *     daftar read-only — tidak pernah hilang dari layar, dan tidak pernah
 *     ditimpa (payload simpan hanya memuat kunci yang ada di form).
 *
 * Kalau klien tidak punya layanan / endpoint form gagal, halaman jatuh kembali
 * ke tata letak katalog per section yang lama — form tidak pernah kosong.
 */

import type { InterviewAnswer, InterviewFormGroup, InterviewPertanyaan } from './interview';
import { INTERVIEW_FIELDS, minorToRupiah, type FieldSpec, type FieldTipe } from './interview-fields';
import { formatIDR } from './money';

const TIPE: readonly FieldTipe[] = ['enum', 'money', 'persen', 'angka', 'teks'];

const KATALOG = new Map(INTERVIEW_FIELDS.map((f) => [f.fieldKey, f]));

/** FieldSpec untuk satu pertanyaan template. */
export function specFromPertanyaan(p: InterviewPertanyaan): FieldSpec {
  const base = KATALOG.get(p.field_key);
  if (base) {
    return { ...base, label: p.label, hint: p.hint ?? base.hint };
  }
  const tipe = (TIPE as readonly string[]).includes(p.tipe) ? (p.tipe as FieldTipe) : 'teks';
  return {
    section: p.section,
    fieldKey: p.field_key,
    label: p.label,
    // Kunci kustom tidak pernah enum (ck_itv_tpl_kustom_tipe) — enum tanpa opsi
    // tidak bisa diisi, jadi jatuh ke teks kalau data tak terduga muncul.
    tipe: tipe === 'enum' ? 'teks' : tipe,
    scored: false,
    hint: p.hint ?? undefined,
  };
}

/** Kunci yang sudah dirender di layanan sebelumnya. */
export interface Rujukan {
  fieldKey: string;
  label: string;
  namaLayanan: string;
}

export interface LayoutGroup {
  serviceId: string;
  namaLayanan: string;
  utama: boolean;
  /** Kotak isian yang dirender di grup ini (urut template). */
  fields: FieldSpec[];
  /** Pertanyaan grup ini yang kotaknya sudah ada di layanan lebih awal. */
  rujukan: Rujukan[];
}

export interface TemplateLayout {
  groups: LayoutGroup[];
  /** Semua field yang dirender (union semua grup, tanpa duplikat). */
  rendered: FieldSpec[];
  /** Label dari SEMUA pertanyaan template (termasuk nonaktif) — untuk jawaban lama. */
  labelArsip: Map<string, string>;
}

/** Bangun tata letak per layanan dari respons `GET /interview/{id}/form`. */
export function buildTemplateLayout(groups: InterviewFormGroup[]): TemplateLayout {
  const pemilik = new Map<string, string>(); // fieldKey → namaLayanan yang merender
  const rendered: FieldSpec[] = [];
  const labelArsip = new Map<string, string>();
  const out: LayoutGroup[] = [];

  for (const g of groups) {
    const fields: FieldSpec[] = [];
    const rujukan: Rujukan[] = [];
    const aktif = [...g.pertanyaan].sort((a, b) => a.urutan - b.urutan || a.id - b.id);
    for (const p of aktif) {
      if (!labelArsip.has(p.field_key)) labelArsip.set(p.field_key, p.label);
      if (!p.aktif) continue;
      const sudah = pemilik.get(p.field_key);
      if (sudah !== undefined) {
        rujukan.push({ fieldKey: p.field_key, label: p.label, namaLayanan: sudah });
        continue;
      }
      const spec = specFromPertanyaan(p);
      pemilik.set(p.field_key, g.nama_layanan);
      fields.push(spec);
      rendered.push(spec);
    }
    out.push({ serviceId: g.service_id, namaLayanan: g.nama_layanan, utama: g.utama, fields, rujukan });
  }
  // Jaring pengaman: Blok C butuh ke-15 field skor. Template menguncinya aktif,
  // tapi kalau tetap ada yang tak terender (data tak terduga), tampilkan di
  // grup tersendiri alih-alih membuat skor mustahil dihitung.
  if (out.length > 0) {
    const keys = new Set(rendered.map((f) => f.fieldKey));
    const sisa = INTERVIEW_FIELDS.filter((f) => f.scored && !keys.has(f.fieldKey));
    if (sisa.length > 0) {
      out.push({ serviceId: GRUP_SKOR, namaLayanan: 'Field skor kualifikasi', utama: false, fields: sisa, rujukan: [] });
      rendered.push(...sisa);
    }
  }
  return { groups: out, rendered, labelArsip };
}

/** `serviceId` grup jaring pengaman field skor (bukan layanan sungguhan). */
export const GRUP_SKOR = '__skor__';

/**
 * Field untuk model draft: katalog statis ∪ field template. Katalog selalu ikut
 * supaya pratinjau skor dan payload simpan tetap utuh walau template sebuah jasa
 * belum memuat semua field skor (mis. data lama); field template menimpa label.
 */
export function draftFields(layout: TemplateLayout | null): FieldSpec[] {
  if (!layout) return INTERVIEW_FIELDS;
  const byKey = new Map<string, FieldSpec>(INTERVIEW_FIELDS.map((f) => [f.fieldKey, f]));
  for (const f of layout.rendered) byKey.set(f.fieldKey, f);
  return [...byKey.values()];
}

/** Satu jawaban tersimpan yang pertanyaannya tidak ditanyakan lagi. */
export interface JawabanArsip {
  fieldKey: string;
  section: string;
  label: string;
  nilai: string;
}

function tampilkanNilai(a: InterviewAnswer): string {
  if (a.nilai_uang != null) return formatIDR(minorToRupiah(a.nilai_uang));
  if (a.nilai_angka != null) return String(a.nilai_angka);
  if (a.nilai_enum != null) {
    const opsi = KATALOG.get(a.field_key)?.enumOptions?.find((o) => o.value === a.nilai_enum);
    return opsi?.label ?? a.nilai_enum;
  }
  if (a.nilai_bool != null) return a.nilai_bool ? 'Ya' : 'Tidak';
  if (a.nilai_teks != null) return a.nilai_teks;
  if (a.nilai_jsonb != null) return JSON.stringify(a.nilai_jsonb);
  return '—';
}

/**
 * Jawaban tersimpan yang kuncinya TIDAK dirender form saat ini — ditampilkan
 * read-only supaya data lama tidak pernah "hilang" dari layar.
 */
export function jawabanDiLuarTemplate(answers: InterviewAnswer[], layout: TemplateLayout): JawabanArsip[] {
  const rendered = new Set(layout.rendered.map((f) => f.fieldKey));
  return answers
    .filter((a) => !rendered.has(a.field_key))
    .map((a) => ({
      fieldKey: a.field_key,
      section: a.section,
      label: layout.labelArsip.get(a.field_key) ?? KATALOG.get(a.field_key)?.label ?? a.field_key,
      nilai: tampilkanNilai(a),
    }));
}

/** Geser satu id satu langkah (-1 naik, +1 turun); batas daftar → tidak berubah. */
export function geserUrutan(ids: readonly number[], id: number, arah: -1 | 1): number[] {
  const out = [...ids];
  const i = out.indexOf(id);
  const j = i + arah;
  if (i < 0 || j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** Label tipe isian untuk pertanyaan tambahan (enum hanya katalog bawaan). */
export const TIPE_KUSTOM_LABELS: { value: string; label: string }[] = [
  { value: 'teks', label: 'Teks bebas' },
  { value: 'angka', label: 'Angka' },
  { value: 'persen', label: 'Persen (%)' },
  { value: 'money', label: 'Rupiah' },
];
