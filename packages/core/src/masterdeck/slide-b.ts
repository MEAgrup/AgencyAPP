/**
 * M23 Master Deck AM — builder slide 10–17 (diagnosis, gap, konten, eksekusi,
 * budget, roadmap, scorecard, risiko). Konvensi sama dengan `slide-a.ts`.
 */
import { angka, atribut, batasi, butir, donut, esc, hapus, larik, lb, lencana, nilai, tambah, tinggiBatang, tx, WARNA_DONUT, type Ctx } from './saji';
import { capaianTeks } from './teks';

// ---- 10 · Business diagnosis --------------------------------------------------

export function slideS10(c: Ctx): string {
  const kotak = (kunci: 's' | 'w' | 'o' | 't', judul: string, kelas: string) =>
    `<div class="k swot${kelas}"><div class="jk">${lb(c, `s10.h${kunci.toUpperCase()}`, judul)}</div>${butir(c, `s10.${kunci}`)}</div>`;
  const akar = larik(c, 's10.akar')
    .map((_, i) => {
      const p = `s10.akar.${i}`;
      return `<tr class="brs"><td>${tx(c, `${p}.temuan`)}</td><td>${tx(c, `${p}.akar`)}</td><td>${tx(c, `${p}.aksi`)}${hapus(c, 's10.akar', i)}</td></tr>`;
    })
    .join('');
  return `<div class="s10"><div class="s10-swot">${kotak('s', 'S · Strengths', ' tua')}${kotak('w', 'W · Weaknesses', ' aks')}${kotak('o', 'O · Opportunities', ' pucat')}${kotak('t', 'T · Threats', '')}</div>
<div><table class="tb"><thead><tr><th style="width:27%">${lb(c, 's10.thTemuan', 'Temuan (data)')}</th><th style="width:39%">${lb(c, 's10.thAkar', 'Akar masalah (hipotesis)')}</th><th>${lb(c, 's10.thAksi', 'Aksi')}</th></tr></thead><tbody>${akar}</tbody></table>${tambah(c, 's10.akar')}
<div class="cat">${lb(c, 's10.catatan', 'Temuan diambil dari data; akar masalah masih dugaan yang kita uji bersama bulan ini.')}</div></div></div>`;
}

// ---- 11 · Gap & priority ------------------------------------------------------

export function slideS11(c: Ctx): string {
  const gap = larik(c, 's11.gap')
    .map((_, i) => {
      const p = `s11.gap.${i}`;
      const cap = capaianTeks(nilai(c, `${p}.kini`), nilai(c, `${p}.target`));
      const persen = cap === null ? 0 : batasi(cap, 0, 1) * 100;
      const warna = cap === null ? '#F4E8E0' : cap >= 0.95 ? '#3E8E63' : cap >= 0.7 ? '#C99A2E' : '#B8442F';
      return `<div class="gp brs"><div class="gp-kep"><span class="b o">${tx(c, `${p}.nama`)}</span><span>${tx(c, `${p}.kini`)} → <b>${tx(c, `${p}.target`)}</b> · ${tx(c, `${p}.gap`)}</span></div>
<div class="gp-rel"><div class="gp-isi" style="width:${persen.toFixed(1)}%;background:${warna}"></div><div class="gp-target"></div></div>${hapus(c, 's11.gap', i)}</div>`;
    })
    .join('');
  const kuadran = (kunci: string, judul: string, ket: string, kelas: string) =>
    `<div class="k mx${kelas}"><div class="jk">${lb(c, `s11.h${kunci}`, judul)}</div><div class="mx-ket">${lb(c, `s11.k${kunci}`, ket)}</div>${butir(c, `s11.${kunci}`)}</div>`;
  return `<div class="s11"><div class="k s11-kiri"><div class="jk">${lb(c, 's11.hGap', 'Seberapa dekat kita dengan target (garis oranye)')}</div>${gap}${tambah(c, 's11.gap', '+ KPI')}</div>
<div class="s11-kanan"><div class="abu s11-y">${lb(c, 's11.sumbuY', 'Dampak ↑')}</div><div class="s11-mx">${kuadran('quick', 'Quick wins', 'Dampak tinggi · usaha rendah', ' tua')}${kuadran('major', 'Major projects', 'Dampak tinggi · usaha tinggi', ' aks')}${kuadran('fill', 'Fill-ins', 'Dampak rendah · usaha rendah', '')}${kuadran('low', 'Low priority', 'Dampak rendah · usaha tinggi', '')}</div>
<div class="abu s11-x">${lb(c, 's11.sumbuX', 'Usaha implementasi →')}</div></div></div>`;
}

// ---- 12 · Brand & content strategy --------------------------------------------

export function slideS12(c: Ctx): string {
  const pilar = larik(c, 's12.pilar');
  const seg = pilar.map((_, i) => angka(c, `s12.pilar.${i}.jumlah`));
  const legenda = pilar
    .map((_, i) => `<div class="leg brs"><i style="background:${WARNA_DONUT[i % WARNA_DONUT.length]}"></i><span><b>${tx(c, `s12.pilar.${i}.jumlah`)}</b> ${tx(c, `s12.pilar.${i}.nama`)}</span>${hapus(c, 's12.pilar', i)}</div>`)
    .join('');
  return `<div class="s12-pos"><div class="pos-kini"><div class="b abu">${lb(c, 's12.lKini', 'SAAT INI')}</div><div class="b o">${tx(c, 's12.kini')}</div></div><div class="pos-panah">→</div>
<div class="pos-target"><div class="b pos-lt">${lb(c, 's12.lTarget', 'TARGET POSITIONING')}</div><div class="b">${tx(c, 's12.target')}</div></div></div>
<div class="s12"><div class="k s12-kiri"><div class="jk">${tx(c, 's12.kepalaPilar')}</div><div class="s12-donut">${donut(seg, 173)}<div class="leg-daftar">${legenda}${tambah(c, 's12.pilar', '+ pilar')}<div class="abu">${tx(c, 's12.catatanPilar')}</div></div></div></div>
<div class="s12-kanan"><div class="k pucat"><div class="jk">${lb(c, 's12.hPesan', 'Satu pesan utama di semua konten')}</div><div>${tx(c, 's12.pesan')}</div></div>
<div class="k"><div class="jk">${lb(c, 's12.hHook', 'Hook per persona')}</div>${larik(c, 's12.hook').map((_, i) => `<div class="btr brs">${tx(c, `s12.hook.${i}.t`)}${hapus(c, 's12.hook', i)}</div>`).join('')}${tambah(c, 's12.hook', '+ hook')}</div>
<div class="k aks"><div class="jk">${lb(c, 's12.hKlaim', 'Batasan klaim yang aman')}</div><div>${tx(c, 's12.klaim')}</div></div></div></div>`;
}

// ---- 13 · Operational execution -----------------------------------------------

const HARI = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'] as const;

function kelasSel(teks: string): string {
  const t = teks.trim().toLowerCase();
  if (t === '' || t === '–' || t === '-' || t === '—') return 'kosong';
  return t === 'host' ? 'host' : 'lain';
}

export function slideS13(c: Ctx): string {
  const kanal = larik(c, 's13.kanal')
    .map((_, i) => {
      const p = `s13.kanal.${i}`;
      return `<tr class="brs"><td>${tx(c, `${p}.kanal`)}</td><td>${tx(c, `${p}.standar`)}</td><td>${tx(c, `${p}.kpi`)}</td><td>${lencana(c, `${p}.status`, 'tanda')}${hapus(c, 's13.kanal', i)}</td></tr>`;
    })
    .join('');
  const kepala = HARI.map((h, i) => `<div class="jd-h">${lb(c, `s13.hari.${i}`, h)}</div>`).join('');
  const jadwal = larik(c, 's13.jadwal')
    .map((_, i) => {
      const p = `s13.jadwal.${i}`;
      const sel = larik(c, `${p}.sel`).map((__, j) => `<div class="jd-s ${kelasSel(nilai(c, `${p}.sel.${j}.t`))}">${tx(c, `${p}.sel.${j}.t`)}</div>`).join('');
      return `<div class="jd-b brs"><div class="jd-j">${tx(c, `${p}.jam`)}</div>${sel}${hapus(c, 's13.jadwal', i)}</div>`;
    })
    .join('');
  return `<div class="s13"><div><table class="tb"><thead><tr><th style="width:18%">${lb(c, 's13.thKanal', 'Kanal')}</th><th style="width:42%">${lb(c, 's13.thStandar', 'Standar eksekusi')}</th><th style="width:22%">${lb(c, 's13.thKpi', 'KPI kunci')}</th><th>${lb(c, 's13.thStatus', 'Status')}</th></tr></thead><tbody>${kanal}</tbody></table>${tambah(c, 's13.kanal')}</div>
<div class="k s13-kanan"><div class="jk">${lb(c, 's13.hJadwal', 'Jadwal LIVE mingguan')}</div><div class="jd"><div class="jd-b"><div class="jd-j"></div>${kepala}</div>${jadwal}</div>${tambah(c, 's13.jadwal', '+ slot jam')}
<div class="jd-cat">${tx(c, 's13.catatan')}</div></div></div>`;
}

// ---- 14 · Budget & advertising ------------------------------------------------

export function slideS14(c: Ctx): string {
  const kelasPita = ['merah', 'kuning', 'tua'];
  const pita = larik(c, 's14.pita')
    .map((_, i) => {
      const p = `s14.pita.${i}`;
      return `<div class="pt ${kelasPita[Math.min(i, 2)]}"><div class="b pt-s">${tx(c, `${p}.syarat`)}</div><div class="jk">${tx(c, `${p}.aksi`)}</div><div>${tx(c, `${p}.ket`)}</div></div>`;
    })
    .join('');
  const impas = larik(c, 's14.impas');
  const sorot = Math.round(angka(c, 's14.impasSorot') ?? 0);
  const roi = impas.map((_, i) => angka(c, `s14.impas.${i}.roi`));
  const maks = Math.max(0, ...roi.map((v) => v ?? 0));
  const barisImpas = impas
    .map((_, i) => {
      const lebar = roi[i] === null || maks === 0 ? 0 : Math.max(6, Math.round(((roi[i] as number) / maks) * 225));
      return `<div class="ip brs"><span class="b o ip-m">${tx(c, `s14.impas.${i}.margin`)}</span><span class="ip-b" style="width:${lebar}px;background:${i === sorot - 1 ? '#EA580C' : '#FDBA8C'}"></span><span>${tx(c, `s14.impas.${i}.roi`)}</span>${hapus(c, 's14.impas', i)}</div>`;
    })
    .join('');
  const sk = larik(c, 's14.skenario');
  const tinggi = tinggiBatang(sk.map((_, i) => angka(c, `s14.skenario.${i}.gmv`)), 133);
  const tengah = Math.floor(sk.length / 2);
  const skenario = sk
    .map((_, i) => {
      const p = `s14.skenario.${i}`;
      return `<div class="sk brs"><div class="b o">${tx(c, `${p}.roi`)}</div><div class="b o">${tx(c, `${p}.gmv`)}</div><div class="sk-b" style="height:${tinggi[i]}px;background:${i === tengah && sk.length > 1 ? '#EA580C' : '#FDBA8C'}"></div><div class="abu">${tx(c, `${p}.nama`)}</div><div class="abu">${tx(c, `${p}.iklan`)}</div>${hapus(c, 's14.skenario', i)}</div>`;
    })
    .join('');
  return `<div class="s14-pita">${pita}</div>
<div class="s14"><div class="k s14-kiri"><div class="jk">${lb(c, 's14.hImpas', 'Break-even ROI per margin kotor')}</div>${barisImpas}${tambah(c, 's14.impas')}${atribut(c, 's14.impasSorot', 'Baris margin klien yang disorot (nomor):')}
<div class="abu ip-cat">${tx(c, 's14.catatanImpas')}</div></div>
<div class="k s14-kanan"><div class="jk">${lb(c, 's14.hSkenario', 'Skenario budget / bulan · proyeksi GMV iklan')}</div><div class="sk-baris">${skenario}</div>${tambah(c, 's14.skenario', '+ skenario')}</div></div>`;
}

// ---- 15 · 90-day roadmap ------------------------------------------------------

const LEBAR_MINGGU = 70.2;
const GAYA_PALANG = new Set(['tua', 'oranye', 'muda', 'pucat', 'chip', 'chiptua']);

export function slideS15(c: Ctx): string {
  const warnaBulan = ['#C2410C', '#E0661C', '#EA580C'];
  const bulan = larik(c, 's15.bulan')
    .slice(0, 3)
    .map((_, i) => `<div class="rm-bulan" style="left:${(267 + i * 4 * LEBAR_MINGGU).toFixed(1)}px;background:${warnaBulan[i]}">${tx(c, `s15.bulan.${i}.t`)}</div>`)
    .join('');
  const minggu = Array.from({ length: 12 }, (_, i) => `<div class="rm-mg" style="left:${(267 + i * LEBAR_MINGGU).toFixed(1)}px">M${i + 1}</div>`).join('');
  const baris = larik(c, 's15.baris')
    .map((_, i) => {
      const p = `s15.baris.${i}`;
      const pic = nilai(c, `${p}.pic`).split(',').map((x) => x.trim()).filter(Boolean);
      const picHtml = c.sunting
        ? `<span class="rm-pic-ed">${tx(c, `${p}.pic`)}</span>`
        : pic.map((x) => `<span class="rm-pic${x.toUpperCase() === 'MEA' ? ' mea' : ''}">${esc(x)}</span>`).join('');
      const palang = larik(c, `${p}.palang`)
        .map((__, j) => {
          const q = `${p}.palang.${j}`;
          const dari = batasi(Math.round(angka(c, `${q}.dari`) ?? 1), 1, 12);
          const sampai = batasi(Math.round(angka(c, `${q}.sampai`) ?? dari), dari, 12);
          const g = nilai(c, `${q}.gaya`);
          const gaya = GAYA_PALANG.has(g) ? g : 'tua';
          const chip = gaya === 'chip' || gaya === 'chiptua';
          const kiri = (dari - 1) * LEBAR_MINGGU;
          const lebar = (sampai - dari + 1) * LEBAR_MINGGU - 5;
          const atur = c.sunting
            ? `<span class="atur rm-atur">M ${tx(c, `${q}.dari`)}–${tx(c, `${q}.sampai`)} · ${tx(c, `${q}.gaya`)}${hapus(c, `${p}.palang`, j)}</span>`
            : '';
          return chip
            ? `<div class="rm-chipwrap brs" style="left:${kiri.toFixed(1)}px;width:${(lebar + 5).toFixed(1)}px"><span class="rm-chip ${gaya}">${tx(c, `${q}.teks`)}</span>${atur}</div>`
            : `<div class="rm-palang ${gaya} brs" style="left:${kiri.toFixed(1)}px;width:${lebar.toFixed(1)}px">${tx(c, `${q}.teks`)}${atur}</div>`;
        })
        .join('');
      return `<div class="rm-baris brs"><div class="rm-nama b o">${tx(c, `${p}.nama`)}</div><div class="rm-pics">${picHtml}</div><div class="rm-jalur">${palang}${tambah(c, `${p}.palang`, '+')}</div>${hapus(c, 's15.baris', i)}</div>`;
    })
    .join('');
  return `<div class="rm"><div class="rm-kepala">${bulan}<div class="rm-pic-l b o">${lb(c, 's15.lPic', 'PIC')}</div>${minggu}</div>${baris}${tambah(c, 's15.baris', '+ jalur kerja')}</div>`;
}

// ---- 16 · KPI scorecard -------------------------------------------------------

export function slideS16(c: Ctx): string {
  const kpi = larik(c, 's16.kpi')
    .map((_, i) => {
      const p = `s16.kpi.${i}`;
      return `<tr class="brs"><td>${tx(c, `${p}.nama`)}</td><td>${tx(c, `${p}.baseline`)}</td><td>${tx(c, `${p}.target`)}</td><td class="b o">${tx(c, `${p}.aktual`)}</td><td>${tx(c, `${p}.capaian`)}</td><td>${lencana(c, `${p}.status`, 'tanda')}${hapus(c, 's16.kpi', i)}</td></tr>`;
    })
    .join('');
  const menang = larik(c, 's16.menang')
    .map((_, i) => `<div class="mn brs"><div class="mn-l">${tx(c, `s16.menang.${i}.label`)}</div><div class="b">${tx(c, `s16.menang.${i}.nilai`)}</div>${hapus(c, 's16.menang', i)}</div>`)
    .join('');
  return `<div class="s16"><div><table class="tb"><thead><tr><th style="width:22%">${lb(c, 's16.thKpi', 'KPI')}</th><th style="width:16%">${lb(c, 's16.thBaseline', 'Baseline')}</th><th style="width:16%">${lb(c, 's16.thTarget', 'Target')}</th><th style="width:14%">${lb(c, 's16.thAktual', 'Aktual')}</th><th style="width:14%">${lb(c, 's16.thCapaian', 'Capaian')}</th><th>${lb(c, 's16.thStatus', 'Status')}</th></tr></thead><tbody>${kpi}</tbody></table>${tambah(c, 's16.kpi', '+ KPI')}
<div class="cat">${lb(c, 's16.catatan', 'Cara membaca status: On track ≥95% · Perhatian 85–94% · Di bawah <85% dari target')}</div></div>
<div class="k tua s16-kanan"><div class="jk">${lb(c, 's16.hMenang', 'Yang berhasil periode ini')}</div>${menang}${tambah(c, 's16.menang')}<div class="b mn-tutup">${lb(c, 's16.tutup', '→ Kita ulangi & kembangkan di periode berikutnya')}</div></div></div>
<div class="abu s16-kaki">${lb(c, 's16.kaki', 'Target & KPI berlaku selama operasional normal, di luar kendala eksternal dan force majeure.')}</div>`;
}

// ---- 17 · Risk & next steps ---------------------------------------------------

const WARNA_SEL = [
  ['#F6E3B8', '#F3D0C6', '#F3D0C6'],
  ['#FFEEE2', '#F6E3B8', '#F3D0C6'],
  ['#FFEEE2', '#FFEEE2', '#F6E3B8'],
] as const;

export function slideS17(c: Ctx): string {
  const risiko = larik(c, 's17.risiko').map((_, i) => {
    const p = `s17.risiko.${i}`;
    return { i, p, prob: batasi(Math.round(angka(c, `${p}.p`) ?? 2), 1, 3), dampak: batasi(Math.round(angka(c, `${p}.d`) ?? 2), 1, 3) };
  });
  const sel = WARNA_SEL.map((baris, r) => baris.map((w, k) => `<div class="rs-sel" style="left:${k * 88}px;top:${r * 88}px;background:${w}"></div>`).join('')).join('');
  // Titik berbagi sel digeser diagonal supaya nomor tidak bertumpuk.
  const hitung = new Map<string, number>();
  const jumlah = new Map<string, number>();
  for (const r of risiko) jumlah.set(`${r.prob}-${r.dampak}`, (jumlah.get(`${r.prob}-${r.dampak}`) ?? 0) + 1);
  const titik = risiko
    .map((r) => {
      const kunci = `${r.prob}-${r.dampak}`;
      const urut = hitung.get(kunci) ?? 0;
      hitung.set(kunci, urut + 1);
      const n = jumlah.get(kunci) ?? 1;
      const geser = n === 1 ? 0 : (urut - (n - 1) / 2) * 30;
      const x = (r.prob - 1) * 88 + 42 + geser;
      const y = (3 - r.dampak) * 88 + 42 + (n === 1 ? 0 : geser * 0.45);
      return `<div class="rs-titik" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px">${r.i + 1}</div>`;
    })
    .join('');
  const daftar = risiko
    .map((r) => `<div class="rs-item brs"><div class="b">${r.i + 1} · ${tx(c, `${r.p}.judul`)}${c.sunting ? ` <span class="atur">P ${tx(c, `${r.p}.p`)} D ${tx(c, `${r.p}.d`)}</span>` : ''}</div><div class="abu">→ ${tx(c, `${r.p}.akibat`)}</div>${hapus(c, 's17.risiko', r.i)}</div>`)
    .join('');
  const aksi = larik(c, 's17.aksi')
    .map((_, i) => {
      const p = `s17.aksi.${i}`;
      return `<tr class="brs"><td class="polos">${tx(c, `${p}.aksi`)}</td><td class="b o">${tx(c, `${p}.pic`)}</td><td>${tx(c, `${p}.tanggal`)}${hapus(c, 's17.aksi', i)}</td></tr>`;
    })
    .join('');
  return `<div class="s17"><div class="rs"><div class="rs-y abu">${lb(c, 's17.sumbuY', 'Dampak →')}</div><div class="rs-kisi">${sel}${titik}</div><div class="rs-x abu">${lb(c, 's17.sumbuX', 'Probabilitas →')}</div></div>
<div class="rs-daftar">${daftar}${tambah(c, 's17.risiko', '+ risiko')}</div>
<div><table class="tb"><thead><tr><th style="width:50%">${lb(c, 's17.thAksi', 'Aksi')}</th><th style="width:28%">${lb(c, 's17.thPic', 'PIC')}</th><th>${lb(c, 's17.thTanggal', 'Date')}</th></tr></thead><tbody>${aksi}</tbody></table>${tambah(c, 's17.aksi', '+ aksi')}</div></div>`;
}
