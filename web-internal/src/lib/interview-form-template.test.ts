import { describe, expect, it } from 'vitest';
import type { InterviewAnswer, InterviewDetail, InterviewFormGroup, InterviewPertanyaan } from './interview';
import {
  GRUP_SKOR,
  buildTemplateLayout,
  draftFields,
  geserUrutan,
  jawabanDiLuarTemplate,
  specFromPertanyaan,
} from './interview-form-template';
import { INTERVIEW_FIELDS, buildAnswersPayload, draftFromDetail } from './interview-fields';

let nextId = 1;
function q(fieldKey: string, over: Partial<InterviewPertanyaan> = {}): InterviewPertanyaan {
  const base = INTERVIEW_FIELDS.find((f) => f.fieldKey === fieldKey);
  return {
    id: nextId++,
    master_service_id: 'MSV-1',
    section: base?.section ?? 'B5',
    field_key: fieldKey,
    label: base?.label ?? `Pertanyaan ${fieldKey}`,
    tipe: base?.tipe ?? 'teks',
    hint: null,
    urutan: nextId * 10,
    aktif: true,
    terkunci: base?.scored ?? false,
    scored: base?.scored ?? false,
    updated_at: '2026-11-19T00:00:00Z',
    updated_by: 'SYSTEM',
    ...over,
  };
}

/** Template default: seluruh katalog, urut katalog. */
function defaultTemplate(msv: string): InterviewPertanyaan[] {
  return INTERVIEW_FIELDS.map((f, i) => q(f.fieldKey, { master_service_id: msv, urutan: (i + 1) * 10 }));
}

function group(serviceId: string, nama: string, pertanyaan: InterviewPertanyaan[], utama = false): InterviewFormGroup {
  return { service_id: serviceId, master_service_id: pertanyaan[0]?.master_service_id ?? 'MSV-X', nama_layanan: nama, utama, pertanyaan };
}

function answer(fieldKey: string, section: string, over: Partial<InterviewAnswer> = {}): InterviewAnswer {
  return {
    section,
    field_key: fieldKey,
    nilai_teks: null,
    nilai_angka: null,
    nilai_uang: null,
    nilai_bool: null,
    nilai_enum: null,
    nilai_jsonb: null,
    sumber_angka: null,
    dasar_estimasi: null,
    ...over,
  };
}

describe('specFromPertanyaan', () => {
  it('kunci katalog: mewarisi enum/sumber/skor, label & hint dari template', () => {
    const s = specFromPertanyaan(q('B1-4', { label: 'Model bisnis klien', hint: 'Tanya sumber stok' }));
    expect(s.tipe).toBe('enum');
    expect(s.scored).toBe(true);
    expect(s.enumOptions?.length).toBeGreaterThan(0);
    expect(s.label).toBe('Model bisnis klien');
    expect(s.hint).toBe('Tanya sumber stok');
  });

  it('kunci kustom: spec sederhana non-skor; tipe tak dikenal / enum jatuh ke teks', () => {
    expect(specFromPertanyaan(q('Q-7', { tipe: 'money', section: 'B8' }))).toMatchObject({
      fieldKey: 'Q-7', section: 'B8', tipe: 'money', scored: false,
    });
    expect(specFromPertanyaan(q('Q-8', { tipe: 'enum' })).tipe).toBe('teks');
    expect(specFromPertanyaan(q('Q-9', { tipe: 'aneh' })).tipe).toBe('teks');
  });
});

describe('buildTemplateLayout', () => {
  it('satu layanan: render pertanyaan aktif urut template, nonaktif disimpan sebagai label arsip', () => {
    const tpl = defaultTemplate('MSV-A');
    tpl.find((p) => p.field_key === 'B7-1')!.aktif = false;
    tpl.push(q('Q-1', { master_service_id: 'MSV-A', label: 'Kompetitor utama', urutan: 5 }));
    const lay = buildTemplateLayout([group('SVC-A', 'Full Management', tpl, true)]);
    expect(lay.groups).toHaveLength(1);
    const keys = lay.groups[0].fields.map((f) => f.fieldKey);
    expect(keys[0]).toBe('Q-1'); // urutan 5 → paling atas
    expect(keys).not.toContain('B7-1');
    expect(lay.labelArsip.get('B7-1')).toBeDefined();
  });

  it('dua layanan: kunci yang sama hanya dirender sekali (layanan pertama), layanan kedua dapat rujukan', () => {
    const a = defaultTemplate('MSV-A');
    const b = [...defaultTemplate('MSV-B'), q('Q-2', { master_service_id: 'MSV-B', label: 'Budget iklan TikTok' })];
    const lay = buildTemplateLayout([group('SVC-A', 'Shopee FM', a, true), group('SVC-B', 'TikTok Ads', b)]);
    expect(lay.groups.map((g) => g.namaLayanan)).toEqual(['Shopee FM', 'TikTok Ads']);
    expect(lay.groups[0].fields).toHaveLength(INTERVIEW_FIELDS.length);
    expect(lay.groups[1].fields.map((f) => f.fieldKey)).toEqual(['Q-2']);
    expect(lay.groups[1].rujukan).toHaveLength(INTERVIEW_FIELDS.length);
    expect(lay.groups[1].rujukan[0].namaLayanan).toBe('Shopee FM');
    // Tidak ada kunci ganda di daftar render.
    const all = lay.rendered.map((f) => f.fieldKey);
    expect(new Set(all).size).toBe(all.length);
  });

  it('jaring pengaman: field skor yang tak ditanyakan template mana pun dirender di grup tersendiri', () => {
    const tpl = [q('Q-3', { master_service_id: 'MSV-C' })];
    const lay = buildTemplateLayout([group('SVC-C', 'Konsultasi', tpl)]);
    const skor = lay.groups.find((g) => g.serviceId === GRUP_SKOR);
    expect(skor).toBeDefined();
    expect(skor!.fields.every((f) => f.scored)).toBe(true);
    expect(skor!.fields).toHaveLength(INTERVIEW_FIELDS.filter((f) => f.scored).length);
  });

  it('tanpa layanan: tidak ada grup (halaman jatuh ke tata letak katalog)', () => {
    expect(buildTemplateLayout([]).groups).toEqual([]);
  });
});

describe('draft + simpan dengan field template', () => {
  it('draftFields = katalog ∪ kustom; payload simpan memuat jawaban kustom', () => {
    const lay = buildTemplateLayout([
      group('SVC-A', 'FM', [...defaultTemplate('MSV-A'), q('Q-4', { master_service_id: 'MSV-A', tipe: 'money', section: 'B8' })]),
    ]);
    const fields = draftFields(lay);
    expect(fields.map((f) => f.fieldKey)).toContain('Q-4');
    for (const f of INTERVIEW_FIELDS) expect(fields.map((x) => x.fieldKey)).toContain(f.fieldKey);
    expect(draftFields(null)).toBe(INTERVIEW_FIELDS);

    const detail = {
      answers: [answer('Q-4', 'B8', { nilai_uang: '250000000' }), answer('B7-9', 'B7', { nilai_teks: 'Akses toko' })],
    } as unknown as InterviewDetail;
    const draft = draftFromDetail(detail, fields);
    expect(draft['Q-4'].raw).toBe('2500000');
    const payload = buildAnswersPayload(draft, fields);
    expect(payload.find((r) => r.field_key === 'Q-4')).toMatchObject({ section: 'B8', nilai_uang: '250000000' });
    expect(payload.find((r) => r.field_key === 'B7-9')?.nilai_teks).toBe('Akses toko');
  });
});

describe('jawabanDiLuarTemplate', () => {
  it('jawaban lama untuk pertanyaan nonaktif tetap terbaca dengan label template', () => {
    const tpl = [...defaultTemplate('MSV-A'), q('Q-5', { master_service_id: 'MSV-A', label: 'Budget lama', aktif: false })];
    const lay = buildTemplateLayout([group('SVC-A', 'FM', tpl)]);
    const arsip = jawabanDiLuarTemplate(
      [
        answer('Q-5', 'B8', { nilai_uang: '100000000' }),
        answer('B7-9', 'B7', { nilai_teks: 'masih ditanyakan' }),
        answer('B5-1', 'B5', { nilai_teks: 'dari form lama' }),
      ],
      lay,
    );
    expect(arsip.map((a) => a.fieldKey)).toEqual(['Q-5', 'B5-1']);
    expect(arsip[0]).toMatchObject({ label: 'Budget lama', nilai: 'Rp. 1.000.000,00' });
    expect(arsip[1]).toMatchObject({ label: 'B5-1', nilai: 'dari form lama' });
  });

  it('nilai enum ditampilkan dengan label BI-nya', () => {
    const lay = buildTemplateLayout([group('SVC-A', 'FM', [q('Q-6', { master_service_id: 'MSV-A' })])]);
    // B1-4 dirender oleh grup jaring pengaman → bukan arsip; pakai kunci katalog non-skor nonaktif.
    const arsip = jawabanDiLuarTemplate([answer('B1-4', 'B1', { nilai_enum: 'dropship' })], {
      ...lay,
      rendered: lay.rendered.filter((f) => f.fieldKey !== 'B1-4'),
    });
    expect(arsip[0].nilai).toMatch(/Dropship/);
  });
});

describe('geserUrutan', () => {
  it('menukar dengan tetangga; di batas tidak berubah', () => {
    expect(geserUrutan([1, 2, 3], 2, -1)).toEqual([2, 1, 3]);
    expect(geserUrutan([1, 2, 3], 2, 1)).toEqual([1, 3, 2]);
    expect(geserUrutan([1, 2, 3], 1, -1)).toEqual([1, 2, 3]);
    expect(geserUrutan([1, 2, 3], 3, 1)).toEqual([1, 2, 3]);
    expect(geserUrutan([1, 2, 3], 9, 1)).toEqual([1, 2, 3]);
  });
});
