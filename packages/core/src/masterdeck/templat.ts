/**
 * M23 Master Deck AM — isi TEMPLAT (deck acuan tim Client Operation,
 * "Master Deck Account Manager MEA", 2026-12-18).
 *
 * Teks di sini disalin apa adanya dari deck acuan. Awalan `~` menandai daun
 * berstatus **contoh** (ilustrasi yang wajib diganti per klien: angka, nama,
 * narasi khusus brand). Daun tanpa `~` adalah teks baku metodologi (nama tahap,
 * peta AIDA, alur retensi, …): boleh disunting, tetapi tidak ditagih sebagai
 * "belum diganti". `bangunIsiTemplat()` melepas `~` dan mengisi `_s`.
 */
import type { Butir, IsiDeck, Simpul, St } from './types';

const b = (...t: string[]): Butir[] => t.map((x) => ({ t: x }));
const jadwal = (jam: string, ...sel: string[]) => ({ jam, sel: b(...sel) });
const palang = (teks: string, dari: number, sampai: number, gaya: string) => ({ teks, dari: String(dari), sampai: String(sampai), gaya });
const m = (label: string, nilai: string) => ({ label, nilai });

const TEMPLAT: IsiDeck = {
  s01: { klien: '~[Nama Klien]', platform: '~[TikTok Shop · Shopee]', periode: '~[DD MMM – DD MMM YYYY]', am: '~[Nama AM]' },

  s02: {
    kpi: [
      { label: 'GMV', nilai: '~Rp110,4 jt', ket: '~+195% vs baseline', status: '~On track' },
      { label: 'Pesanan', nilai: '~731', ket: '~+212% vs baseline', status: '~On track' },
      { label: 'Konversi toko', nilai: '~4,36%', ket: '~Target ≥5,25%', status: '~Perhatian' },
      { label: 'AOV', nilai: '~Rp151 rb', ket: '~Stabil, +4%', status: '~On track' },
      { label: 'ROI GMV Max', nilai: '~6,50×', ket: '~Turun dari 8,98×', status: '~Di bawah target' },
      { label: 'Rasio biaya iklan', nilai: '~16,9%', ket: '~Batas ≤13,5%', status: '~Perhatian' },
    ],
    tantangan: b(
      '~Biaya iklan sudah naik 2,2×, namun ROI justru turun dari 8,98× ke 6,50×',
      '~Produktivitas LIVE melemah: GMV per jam turun 43% dari puncaknya',
      '~Baru 1,2% kreator afiliasi yang sudah menghasilkan penjualan',
    ),
    peluang: b(
      '~Rating 4,7★ dan figur ahli/owner jadi modal kepercayaan yang kuat',
      '~Paket sesuai masalah kulit bisa membantu menaikkan AOV',
      '~Shopee masih terbuka untuk dikembangkan sebagai kanal kedua',
    ),
    fokus: b(
      '~Segarkan materi iklan agar ROI kembali ≥7,8×',
      '~Tingkatkan kualitas host LIVE, target ≥Rp645 rb/jam',
      '~Tambah kreator yang aktif menjual, dari 50 ke 80',
    ),
    target: '~Target bersama bulan depan: GMV Rp135 jt (+22%)',
  },

  s03: {
    posisi: '~3',
    tahap: [
      { nama: 'Seeding', ket: 'Produk dirancang', next: 'Validasi pasar' },
      { nama: 'Start-up', ket: 'Order masih sedikit', next: 'Rapikan listing & rating' },
      { nama: 'Growth', ket: 'Omzet naik, mulai melandai', next: 'Efisiensi iklan & LIVE, dorong kreator' },
      { nama: 'Established', ket: 'Pelanggan setia', next: 'Repeat order & lini baru' },
      { nama: 'Decline', ket: 'Omzet turun', next: 'Inovasi atau exit' },
    ],
    profil: [
      m('Kategori', '~[Skincare flek & cerah]'),
      m('Model bisnis', '~[Brand owner · D2C]'),
      m('Harga & AOV', '~[Rp95–278 rb · AOV Rp151 rb]'),
      m('Kanal aktif', '~[TikTok Shop · Shopee · IG]'),
      m('Target market', '~[Perempuan 25–45, menengah atas]'),
      m('USP', '~[Diformulasikan dokter, tanpa merkuri]'),
    ],
    why: '~[Rawat kulit aman & percaya diri]',
    how: '~[Dipandu dokter]',
    what: '~[Skincare flek & cerah]',
  },

  s04: {
    angka: [
      { nilai: '~3 bln', ket: 'Durasi kerja sama' },
      { nilai: '~30 + 70', ket: 'Konten brand + afiliasi / bln' },
      { nilai: '~2 SKU', ket: 'Fokus iklan GMV Max' },
      { nilai: '~USD 1.000', ket: 'Min. budget iklan / bln' },
      { nilai: '~Mingguan', ket: 'Laporan + review bulanan' },
    ],
    scope: [
      { area: 'PDP & toko', agency: '~Rekomendasi judul, foto, banner', brand: '~Data, aset, approval', status: '~Rekomendasi' },
      { area: 'Konten brand', agency: '~Produksi 30 konten / bln', brand: '~Jadwal rekam & approval', status: '~In scope' },
      { area: 'Afiliasi', agency: '~Kurasi, brief, evaluasi 70 konten', brand: '~Sampel & review kreator', status: '~In scope' },
      { area: 'Iklan GMV Max', agency: '~Setup & optimasi', brand: '~Budget & top up saldo', status: '~In scope' },
      { area: 'LIVE', agency: '~Usulan jadwal & SOP', brand: '~Host & pelaksanaan', status: '~Di luar scope' },
      { area: 'Medsos lain', agency: '~—', brand: '~Dikelola tim brand', status: '~Di luar scope' },
    ],
    kesiapan: [
      { item: 'SPK ditandatangani', status: '~Siap' },
      { item: 'Akses akun & data', status: '~Proses' },
      { item: 'Sampel produk diterima', status: '~Proses' },
      { item: 'Brand guideline & batas klaim', status: '~Konfirmasi' },
      { item: 'Aset kreatif & logo', status: '~Pending' },
      { item: 'Saldo iklan ter-top up', status: '~Pending' },
      { item: 'SKU fokus disetujui', status: '~Proses' },
      { item: 'KPI & target disepakati', status: '~Konfirmasi' },
    ],
  },

  s05: {
    indikator: [
      { nama: 'Rating toko', kini: '~4,7★', benchmark: '≥4,5', status: '~Baik' },
      { nama: 'Skor pengalaman toko', kini: '~[cek]', benchmark: '≥4,2', status: '~Perlu data' },
      { nama: 'Respons chat 24 jam', kini: '~92%', benchmark: '≥90%', status: '~Baik' },
      { nama: 'Kirim ≤48 jam', kini: '~87%', benchmark: '≥95%', status: '~Perhatian' },
      { nama: 'Pengembalian dana', kini: '~Rp2,8 jt (+112%)', benchmark: 'Turun', status: '~Perhatian' },
      { nama: 'Pelanggaran akun', kini: '~0 aktif', benchmark: '0', status: '~Baik' },
      { nama: 'Pengikut toko', kini: '~3.733', benchmark: '≥10 rb', status: '~Kurang' },
    ],
    total: '~Rp110,4 jt',
    kanal: [
      { persen: '~57,5%', nama: '~LIVE' },
      { persen: '~20,9%', nama: '~Video brand' },
      { persen: '~14,0%', nama: '~Video afiliasi' },
      { persen: '~7,6%', nama: '~Kartu produk / search' },
    ],
  },

  s06: {
    judul: '~Tren performa: GMV naik 3×, efisiensi iklan turun',
    kepalaGmv: 'GMV per bulan (Rp jt) · % vs bulan sebelumnya',
    gmv: [
      { label: '~Sebelum', nilai: '~37,4', delta: '' },
      { label: '~Agu', nilai: '~75,0', delta: '~+101%' },
      { label: '~Sep', nilai: '~96,1', delta: '~+28%' },
      { label: '~Okt', nilai: '~111,5', delta: '~+16%' },
      { label: '~Nov', nilai: '~110,4', delta: '~−1%' },
    ],
    kepalaBiaya: 'Biaya iklan (Rp jt)',
    biaya: [m('~Agu', '~8,4'), m('~Sep', '~11,1'), m('~Okt', '~15,0'), m('~Nov', '~18,6')],
    kepalaRoi: '~ROI GMV Max · target ≥7,8×',
    roi: [m('~Agu', '~8,98×'), m('~Sep', '~8,43×'), m('~Okt', '~7,79×'), m('~Nov', '~6,50×')],
    insight:
      '~penjualan sudah tumbuh hampir 3×, namun di November biaya iklan naik 2,2× sementara ROI turun 28%. Bulan depan kita fokus menyegarkan materi iklan dan meningkatkan kualitas host LIVE.',
  },

  s07: {
    funnel: [
      { label: 'Impresi produk', nilai: '~485 rb', lolos: '~↓ 3,5% klik ke toko · GAP' },
      { label: 'Kunjungan toko', nilai: '~16,8 rb', lolos: '~↓ 12,5% masuk keranjang' },
      { label: 'Tambah ke keranjang', nilai: '~2,1 rb', lolos: '~↓ 45% lanjut checkout' },
      { label: 'Checkout', nilai: '~940', lolos: '~↓ 78% terbayar' },
      { label: 'Pesanan dibayar', nilai: '~731', lolos: '' },
    ],
    aida: [
      { tahap: 'Awareness', konten: '~Edukasi ahli, POV, video kreator', kpi: 'KPI: Views · reach' },
      { tahap: 'Interest', konten: '~Kandungan, mitos vs fakta, cara pakai', kpi: 'KPI: Watch time · follower' },
      { tahap: 'Desire', konten: '~Testimoni, tanya ahli di LIVE', kpi: 'KPI: Klik · keranjang' },
      { tahap: 'Action', konten: '~Paket per masalah, flash sale, voucher', kpi: 'KPI: CVR · ROI · repeat' },
    ],
  },

  s08: {
    persona: [
      {
        kode: 'P1', nama: '~[Nadia, 25–35 th]', peran: '~Karyawati kantoran',
        masalah: '~flek, tidak pede tanpa makeup tebal',
        pemicu: '~dokter menjelaskan, paket per masalah, payday',
        kanal: '~TikTok LIVE 11–14 & 19–21',
      },
      {
        kode: 'P2', nama: '~[Bu Rina, 33–45 th]', peran: '~Ibu rumah tangga',
        masalah: '~flek pasca hamil, takut krim tak aman',
        pemicu: '~penjelasan mudah, paket hemat, gratis ongkir',
        kanal: '~Facebook, TikTok, grup WhatsApp',
      },
    ],
    titik: [
      { nama: '~Kompetitor A', x: '~10', y: '~23', jenis: 'kompetitor' },
      { nama: '~Kompetitor B', x: '~17', y: '~9', jenis: 'kompetitor' },
      { nama: '~Kompetitor C', x: '~66', y: '~17', jenis: 'kompetitor' },
      { nama: '~Brand premium', x: '~71', y: '~36', jenis: 'kompetitor' },
      { nama: 'Klien saat ini', x: '~35', y: '~35', jenis: 'klien' },
      { nama: 'Target klien', x: '~62', y: '~70', jenis: 'target' },
    ],
    pelajaran: '~SKU dinamai per masalah · owner ikut LIVE · posting & promo rutin',
  },

  s09: {
    kuadran: [
      { nama: 'Margin Puller', ket: 'GMV rendah · margin tinggi', sku: '~[SKU / paket premium]' },
      { nama: 'Hero', ket: 'GMV tinggi · margin tinggi', sku: '~[SKU core, mis. Cream 5%]' },
      { nama: 'Slow Moving', ket: 'GMV rendah · margin rendah', sku: '~[SKU stok lambat]' },
      { nama: 'Traffic Puller', ket: 'GMV tinggi · margin rendah', sku: '~[SKU harga tajam]' },
    ],
    strategi: [
      { kelompok: 'Hero', strategi: 'Nominasi iklan, dipakai afiliasi, pin di puncak LIVE & payday' },
      { kelompok: 'Traffic Puller', strategi: 'Pin di opening LIVE, voucher pembeli baru' },
      { kelompok: 'Potensial', strategi: 'Diskon uji & 2 hook konten; naikkan ke Hero bila tren naik' },
      { kelompok: 'Margin Puller', strategi: 'Bundling & upsell di LIVE' },
      { kelompok: 'Slow Moving', strategi: 'Bundling dengan Margin Puller/Potensial, cek stok' },
    ],
    usulan: '~[Paket Samarkan Flek = Core + Serum + Sunscreen] · [Paket Cerah = Brightening + Moisturizer + Sunscreen]',
  },

  s10: {
    s: b('~Figur ahli/owner yang kredibel', '~Rating 4,7★, 64 rb terjual', '~Respons chat 92%'),
    w: b('~ROI iklan turun 4 bulan berturut', '~Host LIVE belum standar', '~SKU disusun per promo, bukan per masalah'),
    o: b('~Kanal kedua: Shopee & Facebook', '~Edukasi risiko produk tak aman', '~Momen payday & twindate'),
    t: b('~Kompetitor dengan owner di LIVE', '~Perang promo musiman', '~Klaim berlebihan → risiko BPOM'),
    akar: [
      { temuan: '~ROI 8,98× → 6,50×', akar: '~Materi iklan lelah, tidak ada kreatif baru', aksi: '~Refresh 30% kreatif tiap 2 minggu' },
      { temuan: '~GMV LIVE/jam −43%', akar: '~Host & skrip belum standar', aksi: '~Pelatihan host, skrip, evaluasi' },
      { temuan: '~1,2% kreator menjual', akar: '~Seleksi & brief lemah', aksi: '~Seleksi, sampel, follow-up H+3' },
      { temuan: '~CTR kartu produk 3,45%', akar: '~Visual & judul tidak jelas', aksi: '~Perbarui thumbnail & judul' },
    ],
  },

  s11: {
    gap: [
      { nama: 'ROI GMV Max', kini: '~6,50×', target: '~≥7,8×', gap: '~gap +20%' },
      { nama: 'Konversi toko', kini: '~4,36%', target: '~≥5,25%', gap: '~gap +20%' },
      { nama: 'CTR kartu produk', kini: '~3,45%', target: '~≥4,2%', gap: '~gap +22%' },
      { nama: 'GMV LIVE per jam', kini: '~Rp535 rb', target: '~≥Rp645 rb', gap: '~gap +21%' },
      { nama: 'Kreator menjual', kini: '~50', target: '~80', gap: '~gap +60%' },
      { nama: 'Rasio biaya iklan', kini: '~16,9%', target: '~≤13,5%', gap: '~gap −20%' },
    ],
    quick: b('~Thumbnail & judul baru', '~Skrip host LIVE', '~Template minta ulasan'),
    major: b('~Program 100 afiliator', '~Paket per masalah', '~100 konten / bulan'),
    fill: b('~Rapikan etalase', '~Highlight IG'),
    low: b('~Kanal baru di luar scope'),
  },

  s12: {
    kini: '~[Skincare promo murah, SKU disusun per diskon]',
    target: '~[Rawat flek tanpa merkuri, dipandu dokter]',
    kepalaPilar: '~Pilar konten · min. 100 konten / bulan',
    pilar: [
      { jumlah: '~30', nama: '~Edukasi ahli/owner/BA' },
      { jumlah: '~25', nama: '~Demo & solusi produk' },
      { jumlah: '~20', nama: '~Social proof & POV' },
      { jumlah: '~15', nama: '~Promo & hard selling' },
      { jumlah: '~10', nama: '~Hiburan & relatable' },
    ],
    catatanPilar: '~30 brand (MEA) + 70 afiliasi · 70% awareness, 30% selling',
    pesan: '~[Rawat flek tanpa merkuri, diformulasikan dokter]',
    hook: b(
      '~P1: “Udah pakai concealer tebal tiap hari? Cek dulu penyebab fleknya.”',
      '~P2: “Bun, krim tanpa izin edar bisa mengandung merkuri.”',
    ),
    klaim: '~Gunakan “bantu samarkan”, bukan “hilangkan”. Hindari klaim menyembuhkan dan selalu cek aturan BPOM.',
  },

  s13: {
    kanal: [
      { kanal: 'Konten', standar: '~Min. 100/bln · posting ≥1/hari · 2 hook per ide', kpi: '~CTR ≥5% · retensi 3 dtk', status: '~On track' },
      { kanal: 'LIVE', standar: '~Host harian 11–14 & 19–21 · ahli Sen & Kam', kpi: '~GMV/jam ≥Rp645 rb', status: '~Perhatian' },
      { kanal: 'Afiliasi', standar: '~Seleksi → sampel → brief → follow-up H+3 → reward', kpi: '~Kreator menjual ≥80', status: '~Di bawah' },
      { kanal: 'PDP & toko', standar: '~Thumbnail A/B 7 hari · urutan: hero → bukti → cara pakai', kpi: '~CTR kartu ≥4,2%', status: '~Perhatian' },
      { kanal: 'Iklan GMV Max', standar: '~Kreatif CTR ≥5% masuk iklan · review mingguan', kpi: '~ROI ≥7,8×', status: '~Perhatian' },
      { kanal: 'Kanal pendukung', standar: '~IG Story 6 urutan · mirroring FB · Shopee', kpi: '~Klik link LIVE', status: '~On track' },
    ],
    jadwal: [
      jadwal('~08–10', '~Ahli', '~–', '~–', '~Ahli', '~–', '~–', '~–'),
      jadwal('~11–14', '~Host', '~Host', '~Host', '~Host', '~Host', '~Host', '~Host'),
      jadwal('~19–21', '~Host', '~Host', '~Host', '~Host', '~Host', '~Host', '~Host'),
    ],
    catatan: '~Total ±39 jam/minggu. Saat twindate & payday, minimal 3 sesi dengan kehadiran ahli/owner.',
  },

  s14: {
    pita: [
      { syarat: '~ROI < 4,35× (break-even)', aksi: 'Kurangi', ket: 'Bila 2 periode di bawah target, alihkan ke campaign yang sudah terbukti' },
      { syarat: '~4,35× – 7,8×', aksi: 'Tahan & uji', ket: 'GMV naik tapi ROI turun? Segarkan kreatif dulu sebelum menambah budget' },
      { syarat: '~ROI ≥ 7,8× (target) & GMV naik', aksi: 'Naikkan min. +20%', ket: '~Untuk campaign yang terbukti, dengan total iklan tetap ≤13,5% GMV' },
    ],
    impas: [
      { margin: '30%', roi: '7,69×' },
      { margin: '35%', roi: '5,56×' },
      { margin: '40%', roi: '4,35×' },
      { margin: '45%', roi: '3,57×' },
      { margin: '50%', roi: '3,03×' },
    ],
    impasSorot: '~3',
    catatanImpas: '~Contoh: margin kotor 40% menyisakan 23% sebelum iklan, jadi titik impasnya di ROI 4,35×',
    skenario: [
      { roi: '~ROI 7×', gmv: '~Rp105 jt', nama: 'Konservatif', iklan: '~iklan Rp15,0 jt' },
      { roi: '~ROI 7,8×', gmv: '~Rp145 jt', nama: 'Realistis', iklan: '~iklan Rp18,6 jt' },
      { roi: '~ROI 8,5×', gmv: '~Rp190 jt', nama: 'Optimistis', iklan: '~iklan Rp22,3 jt' },
    ],
  },

  s15: {
    bulan: b('Bulan 1 · Foundation', 'Bulan 2 · Optimization', 'Bulan 3 · Scaling'),
    baris: [
      {
        nama: 'Toko & PDP', pic: 'MEA, Klien',
        palang: [palang('~Audit & uji thumbnail', 1, 3, 'tua'), palang('~Penyempurnaan PDP & paket per masalah', 4, 12, 'pucat')],
      },
      { nama: 'Konten', pic: 'MEA, Klien', palang: [palang('~Minimal 100 konten / bulan, 40% menampilkan ahli/owner', 1, 12, 'tua')] },
      {
        nama: 'Afiliasi', pic: 'MEA, Klien',
        palang: [palang('~Seleksi & kirim sampel', 1, 4, 'muda'), palang('~Gelombang 2 + reward', 5, 8, 'tua'), palang('~Jaga top seller', 9, 12, 'oranye')],
      },
      { nama: 'LIVE', pic: 'Klien, MEA', palang: [palang('~SOP & skrip', 1, 2, 'muda'), palang('~LIVE rutin harian + sesi ahli', 3, 12, 'tua')] },
      {
        nama: 'Iklan GMV Max', pic: 'MEA',
        palang: [palang('~Uji coba', 1, 2, 'muda'), palang('~Validasi', 3, 4, 'pucat'), palang('~Optimasi', 5, 8, 'tua'), palang('~Scaling +20%', 9, 12, 'oranye')],
      },
      {
        nama: 'Momen promo', pic: 'Klien, MEA',
        palang: [
          palang('~1.1', 1, 1, 'chip'), palang('~Payday', 4, 4, 'chip'), palang('~2.2', 5, 5, 'chip'),
          palang('~Payday', 8, 8, 'chip'), palang('~3.3', 9, 9, 'chip'), palang('~Payday', 12, 12, 'chip'),
        ],
      },
      {
        nama: 'Review', pic: 'MEA',
        palang: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((w) => (w % 4 === 0 ? palang('Bulanan', w, w, 'chiptua') : palang('Mg', w, w, 'chip'))),
      },
    ],
  },

  s16: {
    kpi: [
      { nama: 'GMV', baseline: '~Rp110,4 jt', target: '~Rp135 jt', aktual: '~Rp121 jt', capaian: '~90%', status: '~Perhatian' },
      { nama: 'Pesanan', baseline: '~731', target: '~900', aktual: '~860', capaian: '~96%', status: '~On track' },
      { nama: 'ROI GMV Max', baseline: '~6,50×', target: '~≥7,8×', aktual: '~7,1×', capaian: '~91%', status: '~Perhatian' },
      { nama: 'Konversi toko', baseline: '~4,36%', target: '~≥5,25%', aktual: '~4,9%', capaian: '~93%', status: '~Perhatian' },
      { nama: 'GMV LIVE / jam', baseline: '~Rp535 rb', target: '~≥Rp645 rb', aktual: '~Rp560 rb', capaian: '~87%', status: '~Perhatian' },
      { nama: 'Kreator menjual', baseline: '~50', target: '~80', aktual: '~58', capaian: '~73%', status: '~Di bawah' },
      { nama: 'Konten tayang', baseline: '~—', target: '~100', aktual: '~98', capaian: '~98%', status: '~On track' },
    ],
    menang: [
      m('Konten winning', '~[Top 3 video + link]'),
      m('Jam LIVE terbaik', '~[19–21]'),
      m('Promo terbaik', '~[Flash sale LIVE 30%]'),
      m('Afiliasi top seller', '~[Top 3 kreator]'),
      m('SKU winning', '~[Top 3 SKU]'),
    ],
  },

  s17: {
    risiko: [
      { judul: '~GMV hanya bergantung pada iklan', akibat: '~Saat budget iklan turun, penjualan ikut turun. Pertumbuhan terbatas dan target berisiko sulit tercapai.', p: '~3', d: '~3' },
      { judul: '~LIVE jarang atau tidak konsisten', akibat: '~Penonton dan algoritma tidak terbangun, momen jualan terlewat, GMV LIVE sulit naik.', p: '~2', d: '~2' },
      { judul: '~Konten hanya dari agency, minim dukungan brand', akibat: '~Konten terasa kurang autentik dan suara owner tidak hadir, kepercayaan audiens lebih lambat terbentuk.', p: '~3', d: '~2' },
      { judul: '~Budget iklan terbatas', akibat: '~Jangkauan iklan dan awareness terbatas, sulit menjangkau calon pembeli baru.', p: '~2', d: '~3' },
      { judul: '~Tidak ada promo', akibat: '~Urgensi membeli kurang terbangun, calon pembeli cenderung menunda checkout.', p: '~1', d: '~2' },
    ],
    aksi: [
      { aksi: '~Kirim rekap data & laporan', pic: '~MEA', tanggal: '~[Senin]' },
      { aksi: '~Produksi kreatif iklan baru', pic: '~MEA', tanggal: '~[DD/MM]' },
      { aksi: '~Kirim sampel ke 30 kreator', pic: '~Brand', tanggal: '~[DD/MM]' },
      { aksi: '~Training host LIVE', pic: '~MEA + Brand', tanggal: '~[DD/MM]' },
    ],
  },

  l1: {
    kartu: [
      { label: 'Ukuran pasar', nilai: '~[Rp__ T · tahun]', ket: '~[sumber riset]' },
      { label: 'Porsi penjualan online', nilai: '~[__% → __%]', ket: '~[periode]' },
      { label: 'Periode', nilai: '~Payday · twindate · Ramadan–Lebaran', ket: 'momen naiknya pencarian' },
      { label: 'Wilayah minat tertinggi', nilai: '~[Top 3 provinsi]', ket: 'dari data pembeli/pencarian' },
    ],
    tren: '~[Perilaku belanja kategori, mis. pembeli makin mencari bukti keamanan & penjelasan ahli sebelum membeli]',
    longtail: b('~skincare flek bpom', '~krim flek dokter'),
    utama: b('~krim flek hitam', '~serum flek'),
    abaikan: b('~[kata kunci lain]'),
    hindari: b('~pemutih instan', '~krim wajah murah'),
  },

  l2: {
    kolom: b('~Kompetitor A', '~Kompetitor B', '~Kompetitor C', 'Klien'),
    baris: [
      { dimensi: 'Positioning', a: '~[Paket per masalah kulit]', b: '~[Harga hemat]', c: '~[Premium klinik]', klien: '~[Dipandu dokter]' },
      { dimensi: 'Hero product', a: '~[SKU]', b: '~[SKU]', c: '~[SKU]', klien: '~[SKU]' },
      { dimensi: 'Harga tampil', a: '~[Rp__]', b: '~[Rp__]', c: '~[Rp__]', klien: '~[Rp__]' },
      { dimensi: 'Terjual · rating', a: '~[__ rb · 4,_★]', b: '~[__ rb · 4,_★]', c: '~[__ rb · 4,_★]', klien: '~64 rb · 4,7★' },
      { dimensi: 'Promo andalan', a: '~[Bundling]', b: '~[Flash sale]', c: '~[Voucher]', klien: '~[Payday sale]' },
      { dimensi: 'Konten & LIVE', a: '~Owner ikut LIVE', b: '~[Kreator]', c: '~[Edukasi]', klien: '~[Ahli 2×/minggu]' },
      { dimensi: 'Keunggulan', a: '~SKU mudah dipahami', b: '~[__]', c: '~[__]', klien: '~Otoritas dokter' },
    ],
    tiru: '~Nama paket sesuai masalah, owner ikut LIVE, promo rutin.',
    celah: '~Belum ada kompetitor yang konsisten menghadirkan edukasi dari dokter.',
    waspada: '~Perang harga di momen besar dan klaim berlebihan dari brand lain.',
  },

  l3: {
    positif: b('~Tekstur ringan, cepat meresap', '~Admin cepat dan ramah'),
    negatif: b('~Hasil terasa lama terlihat', '~Bingung urutan pemakaian'),
    kebutuhan: b('~Panduan pakai langsung dari ahli', '~Paket yang jelas sesuai masalah'),
    sku: [
      { sku: '~[Cream 5%] · Hero', masalah: '~Flek membandel', fitur: '~[Kandungan utama]', manfaat: '~Bantu samarkan flek bertahap', pesan: '~“Flek bandel, rawat aman bareng dokter”' },
      { sku: '~[Serum Flek] · Growth', masalah: '~Kulit tampak kusam', fitur: '~[Kandungan utama]', manfaat: '~Kulit tampak lebih cerah', pesan: '~“Cerah bertahap, tanpa merkuri”' },
      { sku: '~[Paket Samarkan Flek]', masalah: '~Bingung memilih produk', fitur: '~Cream + Serum + Sunscreen', manfaat: '~Rutinitas lengkap 3 langkah', pesan: '~“Satu paket, rutinitas jelas”' },
    ],
    ulasan: [
      { ulasan: '~“Flekku kok nggak hilang-hilang?”', hook: '~“Flek bandel? Cek dulu penyebabnya”' },
      { ulasan: '~“Aman nggak buat kulit sensitif?”', hook: '~“Kulit sensitif boleh pakai? Ini kata dokter”' },
      { ulasan: '~“Kapan kelihatan hasilnya?”', hook: '~“Hari 1 vs hari 28: progres nyata”' },
    ],
  },

  l4: {
    kanal: [
      {
        nama: 'Konten',
        m: [m('GMV video brand', '~Rp23,1 jt'), m('Median views', '~[__ rb]'), m('CTR produk', '~3,45%'), m('Konten tayang', '~98')],
        c: [{ label: 'Terbaik:', t: '~[3 video + link]' }, { label: 'Perlu dievaluasi:', t: '~[3 video]' }],
        aksi: '~Buat 3 variasi dari video terbaik',
      },
      {
        nama: 'LIVE',
        m: [m('GMV LIVE', '~Rp63,5 jt'), m('Jam LIVE', '~118,6'), m('GMV per jam', '~Rp535 rb'), m('CTOR', '~[__%]')],
        c: [{ label: 'Slot terbaik:', t: '~[19–21]' }, { label: 'Host terbaik:', t: '~[nama host]' }],
        aksi: '~Perbanyak sesi di slot terbaik',
      },
      {
        nama: 'Afiliasi',
        m: [m('GMV afiliasi', '~Rp15,5 jt'), m('Kontribusi video', '~[__%]'), m('Kreator menjual', '~50'), m('Afiliator baru', '~100')],
        c: [{ label: 'Top seller:', t: '~[3 kreator]' }, { label: 'Belum posting:', t: '~[jumlah]' }],
        aksi: '~Follow-up H+3 untuk yang belum posting',
      },
      {
        nama: 'Iklan GMV Max',
        m: [m('Biaya iklan', '~Rp18,6 jt'), m('ROI', '~6,50×'), m('GMV iklan', '~Rp120,9 jt'), m('Biaya/pesanan', '~[Rp__ rb]')],
        c: [{ label: 'Kreatif terbaik:', t: '~[3 materi]' }, { label: 'Campaign boros:', t: '~[nama]' }],
        aksi: '~Segarkan 30% materi tiap 2 minggu',
      },
      {
        nama: 'SKU',
        m: [m('Kontribusi Hero', '~[__%]'), m('CVR SKU Hero', '~[__%]'), m('AOV', '~Rp151 rb'), m('Stok aman', '~[__ hari]')],
        c: [{ label: 'Terlaris:', t: '~[Top 3 SKU]' }, { label: 'Lambat:', t: '~[SKU slow moving]' }],
        aksi: '~Dorong SKU Potensial bila CVR naik',
      },
    ],
  },

  l5: {
    promo: [
      { nama: '~Payday · 25–30', t: '~Flash sale LIVE 30% · di luar LIVE 15%' },
      { nama: '~Twindate · 1.1, 2.2, 3.3', t: '~LIVE 25% · di luar LIVE 15%' },
      { nama: '~Harian', t: '~Voucher pembeli baru & follower' },
    ],
    retensi: b('Paket diterima', 'Thank you card + urutan pakai', 'Chat H+3, minta ulasan', 'Voucher repeat order', 'Ajak jadi afiliator (QR)'),
    proyeksi: [m('Bulan 1', '~Rp135 jt'), m('Bulan 2', '~Rp155 jt'), m('Bulan 3', '~Rp180 jt')],
    skenario: [
      { nama: 'Konservatif', iklan: '~Rp45 jt', gmv: '~Rp360 jt', profit: '~Rp37,8 jt' },
      { nama: 'Realistis', iklan: '~Rp56 jt', gmv: '~Rp470 jt', profit: '~Rp52,1 jt' },
      { nama: 'Optimistis', iklan: '~Rp67 jt', gmv: '~Rp600 jt', profit: '~Rp71 jt' },
    ],
  },
};

/** Salin dalam + lepas penanda `~` menjadi `_s[kunci] = 'c'`. */
function olah(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(olah);
  if (x !== null && typeof x === 'object') {
    const keluar: Simpul = {};
    const s: St = {};
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
      if (typeof v === 'string') {
        if (v.startsWith('~')) {
          keluar[k] = v.slice(1);
          s[k] = 'c';
        } else {
          keluar[k] = v;
        }
      } else {
        keluar[k] = olah(v) as Simpul | Simpul[];
      }
    }
    if (Object.keys(s).length > 0) keluar._s = s;
    return keluar;
  }
  return x;
}

/** Isi templat segar (objek baru setiap panggilan — aman dimutasi pengisi). */
export function bangunIsiTemplat(): IsiDeck {
  return olah(TEMPLAT) as IsiDeck;
}
