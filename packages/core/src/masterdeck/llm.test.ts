/**
 * M23 §4.4 — isian narasi oleh model bahasa: mesin murni.
 *
 * Yang dijaga: (1) daftar putih sempit — model TIDAK pernah menulis fakta klien,
 * riset pasar, komitmen, atau angka; (2) keluaran model tidak dipercaya: path di
 * luar daftar, teks kepanjangan, dan angka tanpa sumber ditolak per bidang;
 * (3) usulan AI berstatus `a` — pita DRAF di cetak, dikonfirmasi AM menjadi `i`,
 * tidak ditimpa saat data disegarkan, dan tidak pernah menimpa isian AM;
 * (4) prompt deterministik (prasyarat cache prompt).
 */
import { describe, expect, it } from 'vitest';
import {
  angkaBersumber,
  angkaDalam,
  bidangLlm,
  CARA_PAKAI_KB,
  daun,
  dokTemplat,
  isiDariSumber,
  rakitPromptLlm,
  renderMasterDeckHtml,
  renderSlideHtml,
  ringkasStatus,
  saringIsianLlm,
  segarkanDok,
  terapkanOp,
  tiapDaun,
  validasiOp,
  type MasterDeckDok,
} from './index';
import { sumberContoh } from './klien-contoh.fixture';

const dokBulanan = (): MasterDeckDok => isiDariSumber(dokTemplat('monthly'), sumberContoh('monthly'));

describe('daftar putih bidang (bidangLlm)', () => {
  it('hanya bidang analisa & rekomendasi yang masih berstatus contoh', () => {
    const dok = dokBulanan();
    const b = bidangLlm(dok);
    expect(b.length).toBeGreaterThan(40);
    for (const x of b) {
      expect(daun(dok.isi, x.path)?.status).toBe('c');
      expect(x.batas).toBeGreaterThanOrEqual(10);
      expect(x.arti).not.toContain('{n}');
    }
    const slide = new Set(b.map((x) => x.slide));
    expect([...slide].sort()).toEqual(['l4', 's02', 's07', 's10', 's11', 's13', 's15', 's17']);
  });

  it('TIDAK memuat fakta klien, riset pasar/kompetitor, suara konsumen, komitmen, maupun angka', () => {
    const path = bidangLlm(dokBulanan()).map((x) => x.path);
    const terlarang = [
      /^s03\./, /^s04\./, /^s05\./, /^s06\./, /^s08\./, /^s09\./, /^s12\./, /^s14\./, /^s16\./, /^l1\./, /^l2\./, /^l3\./, /^l5\./,
      /^s13\.kanal\.\d+\.(kpi|status)$/, /^s13\.jadwal\./, /^s13\.catatan$/,
      /^s15\.baris\.5\./, /^s17\.aksi\.\d+\.(pic|tanggal)$/, /^s17\.risiko\./,
    ];
    for (const p of path) for (const re of terlarang) expect(re.test(p), `${p} seharusnya di luar daftar putih`).toBe(false);
  });

  it('slide di luar mode atau yang disembunyikan tidak ikut', () => {
    const mingguan = isiDariSumber(dokTemplat('weekly'), sumberContoh('weekly'));
    expect(new Set(bidangLlm(mingguan).map((x) => x.slide))).toEqual(new Set(['s02', 's07', 's13', 's17', 'l4']));
    const sembunyi = terapkanOp(dokBulanan(), { op: 'sembunyi', slide: 's10', nilai: true });
    expect(bidangLlm(sembunyi).some((x) => x.slide === 's10')).toBe(false);
  });

  it('bidang yang sudah diisi AM atau AI tidak ditawarkan lagi', () => {
    let dok = dokBulanan();
    dok = terapkanOp(dok, { op: 'set', path: 's02.peluang.0.t', nilai: 'Tulisan AM' });
    dok = terapkanOp(dok, { op: 'usul', path: 's02.peluang.1.t', nilai: 'Usulan AI', dasar: 'd' });
    const path = bidangLlm(dok).map((x) => x.path);
    expect(path).not.toContain('s02.peluang.0.t');
    expect(path).not.toContain('s02.peluang.1.t');
    expect(path).toContain('s02.peluang.2.t');
  });

  it('konteks baris ikut: temuan untuk akar masalah, nama baris untuk palang roadmap, tahap untuk AIDA', () => {
    const b = bidangLlm(dokBulanan());
    const akar = b.find((x) => x.path === 's10.akar.0.akar');
    expect(akar?.konteks.temuan).toBeTruthy();
    const palang = b.find((x) => x.path === 's15.baris.2.palang.0.teks');
    expect(palang?.konteks.nama).toBe('Afiliasi');
    expect(b.find((x) => x.path === 's07.aida.2.konten')?.konteks.tahap).toBe('Desire');
  });
});

describe('pagar angka', () => {
  it('mengenali rupiah, persen, dan kelipatan; bilangan polos diabaikan', () => {
    expect(angkaDalam('GMV Rp812,2 jt naik 11% dengan ROI 25,77× dari 3 kampanye')).toEqual(['rp812,2jt', '11%', '25,77×']);
    expect(angkaDalam('Buat 3 variasi, follow-up H+3')).toEqual([]);
    expect(angkaDalam('target ≥ 30,92 ×.')).toEqual(['30,92×']);
  });

  it('angka sah = angka klien di deck (status d/u/i) + basis pengetahuan', () => {
    let dok = dokBulanan();
    dok = terapkanOp(dok, { op: 'usul', path: 's02.peluang.0.t', nilai: 'Naik 77%', dasar: 'd' });
    const sah = angkaBersumber(dok, [{ judul: 'KB', isi: 'Segarkan 30% materi iklan tiap 2 minggu.' }]);
    expect(sah.has('30%')).toBe(true); // dari KB
    expect(angkaBersumber(dok, []).has('30%')).toBe(false); // di deck hanya ada di tabel titik impas generik (teks tetap templat)
    expect(sah.has('77%')).toBe(false); // usulan AI bukan sumber
    const roi = daun(dok.isi, 's02.kpi.4.nilai')?.nilai as string;
    expect(sah.has(angkaDalam(roi)[0])).toBe(true);
  });
});

describe('saringIsianLlm', () => {
  const kb = [{ judul: 'Iklan', isi: 'Segarkan 30% materi iklan tiap 2 minggu.' }];

  it('yang lolos menjadi operasi usul; sisanya ditolak per bidang dengan alasannya', () => {
    const dok = dokBulanan();
    const roi = daun(dok.isi, 's02.kpi.4.nilai')?.nilai as string;
    const hasil = saringIsianLlm(dok, {
      isian: [
        { path: 's02.peluang.0.t', teks: `ROI iklan ${roi} masih di atas  titik impas`, dasar: 'ROI GMV Max' },
        { path: 'l4.kanal.3.aksi', teks: 'Segarkan 30% materi tiap 2 minggu', dasar: 'KB Iklan' },
        { path: 's02.peluang.1.t', teks: 'Konversi bisa naik ke 99% bulan depan', dasar: 'tebakan' },
        { path: 's03.profil.4.nilai', teks: 'Perempuan 25–45', dasar: 'karangan' },
        { path: 's05.indikator.1.kini', teks: '4,9', dasar: 'karangan' },
        { path: 's10.s.0.t', teks: 'x'.repeat(200), dasar: 'd' },
        { path: 's10.s.1.t', teks: '[isi nanti]', dasar: 'd' },
        { path: 's10.s.2.t', teks: '  ', dasar: 'd' },
        { path: 's02.peluang.0.t', teks: 'Duplikat', dasar: 'd' },
        'bukan objek',
      ],
    }, kb);
    expect(hasil.ops).toEqual([
      { op: 'usul', path: 's02.peluang.0.t', nilai: `ROI iklan ${roi} masih di atas titik impas`, dasar: 'ROI GMV Max' },
      { op: 'usul', path: 'l4.kanal.3.aksi', nilai: 'Segarkan 30% materi tiap 2 minggu', dasar: 'KB Iklan' },
    ]);
    expect(hasil.ditolak).toEqual([
      { path: 's02.peluang.1.t', alasan: 'angka_tanpa_sumber' },
      { path: 's03.profil.4.nilai', alasan: 'bukan_bidang' },
      { path: 's05.indikator.1.kini', alasan: 'bukan_bidang' },
      { path: 's10.s.0.t', alasan: 'terlalu_panjang' },
      { path: 's10.s.1.t', alasan: 'format' },
      { path: 's10.s.2.t', alasan: 'kosong' },
      { path: 's02.peluang.0.t', alasan: 'ganda' },
    ]);
  });

  it('tanpa KB, angka rekomendasi yang tidak ada di deck ditolak', () => {
    const hasil = saringIsianLlm(dokBulanan(), { isian: [{ path: 'l4.kanal.3.aksi', teks: 'Segarkan 30% materi tiap 2 minggu', dasar: 'umum' }] }, []);
    expect(hasil.ops).toEqual([]);
    expect(hasil.ditolak).toEqual([{ path: 'l4.kanal.3.aksi', alasan: 'angka_tanpa_sumber' }]);
  });

  it('bentuk keluaran rusak ⇒ nol operasi, tidak melempar', () => {
    for (const rusak of [null, 'teks', 42, {}, { isian: 'x' }, { isian: [null, 1, {}] }]) {
      expect(saringIsianLlm(dokBulanan(), rusak, []).ops).toEqual([]);
    }
  });

  it('tidak pernah menimpa isian AM', () => {
    const dok = terapkanOp(dokBulanan(), { op: 'set', path: 's02.peluang.0.t', nilai: 'Tulisan AM' });
    const hasil = saringIsianLlm(dok, { isian: [{ path: 's02.peluang.0.t', teks: 'Usulan pengganti', dasar: 'd' }] }, []);
    expect(hasil.ops).toEqual([]);
    expect(hasil.ditolak[0].alasan).toBe('bukan_bidang');
  });
});

describe('status usulan AI (a)', () => {
  const usul = (dok: MasterDeckDok): MasterDeckDok => terapkanOp(dok, validasiOp({ op: 'usul', path: 's02.peluang.0.t', nilai: 'Peluang dari data', dasar: 'GMV naik' }));

  it('operasi usul menulis nilai berstatus a dan dihitung di ringkasan', () => {
    const dok = usul(dokBulanan());
    expect(daun(dok.isi, 's02.peluang.0.t')).toMatchObject({ nilai: 'Peluang dari data', status: 'a' });
    const s02 = ringkasStatus(dok).find((r) => r.kunci === 's02');
    expect(s02?.a).toBe(1);
    expect(s02?.c).toBe(2);
  });

  it('tampilan cetak: pita DRAF menyebut usulan AI yang belum ditinjau; hilang setelah dikonfirmasi', () => {
    let dok = usul(dokBulanan());
    for (const p of ['s02.peluang.1.t', 's02.peluang.2.t']) dok = terapkanOp(dok, { op: 'usul', path: p, nilai: 'Peluang lain', dasar: 'd' });
    expect(renderSlideHtml(dok, 's02')).toContain('DRAF · 3 usulan AI belum ditinjau');
    const campur = terapkanOp(usul(dokBulanan()), { op: 'usul', path: 's02.peluang.1.t', nilai: 'Peluang lain', dasar: 'd' });
    expect(renderSlideHtml(campur, 's02')).toContain('DRAF · 1 teks masih contoh · 2 usulan AI belum ditinjau');
    const beres = terapkanOp(dok, { op: 'konfirmasi', slide: 's02' });
    expect(daun(beres.isi, 's02.peluang.0.t')?.status).toBe('i');
    expect(renderSlideHtml(beres, 's02')).not.toContain('class="pita"');
  });

  it('mode sunting: bilah menghitung usulan AI dan tombol konfirmasi ikut mencakupnya', () => {
    const html = renderMasterDeckHtml(usul(dokBulanan()), { sunting: true });
    expect(html).toContain('1 usulan AI');
    expect(html).toContain('data-s="a"');
    expect(html).toContain('Tandai 3 teks sudah benar');
  });

  it('segarkan data: usulan AI dipertahankan (tetap a), teks contoh lain mengikuti dokumen baru', () => {
    const lama = usul(dokBulanan());
    const hasil = segarkanDok(lama, dokBulanan());
    expect(daun(hasil.isi, 's02.peluang.0.t')).toMatchObject({ nilai: 'Peluang dari data', status: 'a' });
    expect(daun(hasil.isi, 's02.peluang.1.t')?.status).toBe('c');
  });

  it('AM menyunting usulan AI ⇒ menjadi isian AM', () => {
    const dok = terapkanOp(usul(dokBulanan()), { op: 'set', path: 's02.peluang.0.t', nilai: 'Versi AM' });
    expect(daun(dok.isi, 's02.peluang.0.t')?.status).toBe('i');
  });
});

describe('rakitPromptLlm', () => {
  it('deterministik: masukan sama ⇒ byte sama', () => {
    const a = rakitPromptLlm({ dok: dokBulanan(), sumber: sumberContoh('monthly'), kb: [] });
    const b = rakitPromptLlm({ dok: dokBulanan(), sumber: sumberContoh('monthly'), kb: [] });
    expect(a.system).toBe(b.system);
    expect(a.user).toBe(b.user);
  });

  it('system = aturan + KB (tanpa data klien); user = data klien + daftar bidang', () => {
    const s = sumberContoh('monthly');
    const p = rakitPromptLlm({ dok: dokBulanan(), sumber: s, kb: [{ judul: 'Standar LIVE', isi: 'Minimal 2 sesi per hari.' }] });
    expect(p.system).toContain('## BASIS PENGETAHUAN');
    expect(p.system).toContain('Standar LIVE');
    expect(p.system).not.toContain(s.klien.nama);
    expect(p.user).toContain(s.klien.nama);
    expect(p.user).toContain('## BIDANG');
    for (const b of p.bidang) expect(p.user).toContain(`"path":"${b.path}"`);
  });

  it('minimalisasi data: nama AM tidak dikirim ke model', () => {
    const s = sumberContoh('monthly');
    expect(s.klien.am).toBeTruthy();
    const dok = dokBulanan();
    expect(daun(dok.isi, 's01.am')?.nilai).toBe(s.klien.am);
    const p = rakitPromptLlm({ dok, sumber: s, kb: [] });
    expect(p.user).not.toContain(s.klien.am as string);
    expect(p.system).not.toContain(s.klien.am as string);
  });

  it('tanpa KB, prompt menyatakannya terang-terangan', () => {
    const p = rakitPromptLlm({ dok: dokBulanan(), sumber: sumberContoh('monthly'), kb: [] });
    expect(p.system).toContain('Belum ada basis pengetahuan yang disambungkan');
    expect(p.system).not.toContain(CARA_PAKAI_KB);
  });

  it('dengan KB, pengantar cara pakai mendahului potongan (KB = kaidah umum, bukan fakta toko)', () => {
    const p = rakitPromptLlm({ dok: dokBulanan(), sumber: sumberContoh('monthly'), kb: [{ judul: 'TikTok Shop — LIVE', isi: '- Butir. (sumber: tts-live-001)' }] });
    expect(p.system).not.toContain('Belum ada basis pengetahuan');
    expect(p.system.indexOf(CARA_PAKAI_KB)).toBeGreaterThan(p.system.indexOf('## BASIS PENGETAHUAN'));
    expect(p.system.indexOf('### 1. TikTok Shop — LIVE')).toBeGreaterThan(p.system.indexOf(CARA_PAKAI_KB));
    // Pengantar tidak boleh menambah angka sah: pagar angka hanya dari deck + isi potongan.
    expect(angkaDalam(CARA_PAKAI_KB)).toEqual([]);
  });

  it('ISI DECK untuk model tidak memuat teks contoh templat maupun usulan AI terdahulu', () => {
    const dok = terapkanOp(dokBulanan(), { op: 'usul', path: 's02.peluang.0.t', nilai: 'USULAN-AI-LAMA', dasar: 'd' });
    const p = rakitPromptLlm({ dok, sumber: sumberContoh('monthly'), kb: [] });
    const isiDeck = p.user.split('## DATA TOKO')[0];
    expect(isiDeck).not.toContain('USULAN-AI-LAMA');
    let contoh = '';
    tiapDaun(dok.isi, (path, nilai, st) => { if (st === 'c' && path === 's12.kini') contoh = nilai; });
    expect(contoh).not.toBe('');
    expect(isiDeck).not.toContain(contoh);
  });
});
