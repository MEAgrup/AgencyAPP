/**
 * M23 Master Deck AM — builder lampiran L1–L5 (pasar, kompetitor, suara
 * konsumen, performa kanal, promo/retensi/proyeksi). Konvensi sama `slide-a.ts`.
 */
import { angka, butir, hapus, larik, lb, tambah, tinggiBatang, tx, type Ctx } from './saji';

// ---- L1 · Market overview -----------------------------------------------------

export function slideL1(c: Ctx): string {
  const kartu = larik(c, 'l1.kartu')
    .map((_, i) => {
      const p = `l1.kartu.${i}`;
      return `<div class="k l1-k brs"><div class="kpi-l">${tx(c, `${p}.label`)}</div><div class="b o">${tx(c, `${p}.nilai`)}</div><div class="abu">${tx(c, `${p}.ket`)}</div>${hapus(c, 'l1.kartu', i)}</div>`;
    })
    .join('');
  const kata = (path: string, kelasChip = '') =>
    `<div class="kk-daftar">${larik(c, path).map((_, i) => `<span class="kk${kelasChip} brs">${tx(c, `${path}.${i}.t`)}${hapus(c, path, i)}</span>`).join('')}${tambah(c, path, '+')}</div>`;
  const kuadran = (kunci: string, judul: string, ket: string, kelas: string, kelasChip = '') =>
    `<div class="k kw${kelas}"><div class="jk">${lb(c, `l1.h${kunci}`, judul)}</div><div>${lb(c, `l1.k${kunci}`, ket)}</div>${kata(`l1.${kunci}`, kelasChip)}</div>`;
  return `<div class="l1"><div><div class="l1-kartu">${kartu}</div>${tambah(c, 'l1.kartu', '+ kartu')}
<div class="k aks l1-tren"><div class="jk">${lb(c, 'l1.hTren', 'Tren yang perlu kita ikuti')}</div><div>${tx(c, 'l1.tren')}</div></div></div>
<div><div class="abu l1-y">${lb(c, 'l1.sumbuY', '↑ Relevansi dengan produk klien')}</div>
<div class="l1-kw">${kuadran('longtail', 'Long-tail', 'Relevan · volume kecil', ' pucat')}${kuadran('utama', 'Peluang utama', 'Relevan · volume tinggi', ' tua', ' gelap')}${kuadran('abaikan', 'Abaikan', 'Kurang relevan · volume kecil', '')}${kuadran('hindari', 'Hindari', 'Kurang relevan · volume tinggi', ' aks')}</div>
<div class="abu l1-x">${lb(c, 'l1.sumbuX', 'Volume pencarian →')}</div>
<div class="k l1-pakai"><b>${lb(c, 'l1.hPakai', 'Pakai untuk:')}</b> ${lb(c, 'l1.pakai', 'judul produk (peluang utama) · deskripsi & hashtag (long-tail) · hook konten')}</div></div></div>`;
}

// ---- L2 · Competitor benchmark ------------------------------------------------

export function slideL2(c: Ctx): string {
  const kolom = larik(c, 'l2.kolom');
  const kepala = kolom.map((_, i) => `<th${i === kolom.length - 1 ? ' class="klien"' : ''}>${tx(c, `l2.kolom.${i}.t`)}</th>`).join('');
  const baris = larik(c, 'l2.baris')
    .map((_, i) => {
      const p = `l2.baris.${i}`;
      return `<tr class="brs"><td>${tx(c, `${p}.dimensi`)}</td><td>${tx(c, `${p}.a`)}</td><td>${tx(c, `${p}.b`)}</td><td>${tx(c, `${p}.c`)}</td><td class="klien b o">${tx(c, `${p}.klien`)}${hapus(c, 'l2.baris', i)}</td></tr>`;
    })
    .join('');
  return `<table class="tb l2-tb"><thead><tr><th style="width:15%">${lb(c, 'l2.thDimensi', 'Dimensi')}</th>${kepala}</tr></thead><tbody>${baris}</tbody></table>${tambah(c, 'l2.baris')}
<div class="g3 l2-kartu"><div class="k pucat"><div class="jk">${lb(c, 'l2.hTiru', 'Yang bisa kita tiru')}</div><div>${tx(c, 'l2.tiru')}</div></div>
<div class="k tua"><div class="jk">${lb(c, 'l2.hCelah', 'Celah yang bisa kita isi')}</div><div>${tx(c, 'l2.celah')}</div></div>
<div class="k aks"><div class="jk">${lb(c, 'l2.hWaspada', 'Yang perlu diwaspadai')}</div><div>${tx(c, 'l2.waspada')}</div></div></div>`;
}

// ---- L3 · Consumer insight ----------------------------------------------------

export function slideL3(c: Ctx): string {
  const kotak = (kunci: string, judul: string, kelas: string) =>
    `<div class="k l3-k${kelas}"><div class="jk">${lb(c, `l3.h${kunci}`, judul)}</div>${butir(c, `l3.${kunci}`)}</div>`;
  const sku = larik(c, 'l3.sku')
    .map((_, i) => {
      const p = `l3.sku.${i}`;
      return `<tr class="brs"><td>${tx(c, `${p}.sku`)}</td><td>${tx(c, `${p}.masalah`)}</td><td>${tx(c, `${p}.fitur`)}</td><td>${tx(c, `${p}.manfaat`)}</td><td class="b o">${tx(c, `${p}.pesan`)}${hapus(c, 'l3.sku', i)}</td></tr>`;
    })
    .join('');
  const ulasan = larik(c, 'l3.ulasan')
    .map((_, i) => `<tr class="brs"><td class="polos">${tx(c, `l3.ulasan.${i}.ulasan`)}</td><td class="b o">${tx(c, `l3.ulasan.${i}.hook`)}${hapus(c, 'l3.ulasan', i)}</td></tr>`)
    .join('');
  return `<div class="l3"><div class="l3-kiri">${kotak('positif', 'Ulasan positif', ' pucat')}${kotak('negatif', 'Ulasan negatif', ' aks')}${kotak('kebutuhan', 'Kebutuhan yang belum terpenuhi', '')}</div>
<div><table class="tb"><thead><tr><th style="width:21%">${lb(c, 'l3.thSku', 'SKU')}</th><th style="width:17%">${lb(c, 'l3.thMasalah', 'Masalah')}</th><th style="width:17%">${lb(c, 'l3.thFitur', 'Fitur')}</th><th style="width:17%">${lb(c, 'l3.thManfaat', 'Manfaat')}</th><th>${lb(c, 'l3.thPesan', 'Pesan utama')}</th></tr></thead><tbody>${sku}</tbody></table>${tambah(c, 'l3.sku')}
<table class="tb l3-ulasan"><thead><tr><th style="width:45%">${lb(c, 'l3.thUlasan', 'Ulasan konsumen')}</th><th>${lb(c, 'l3.thHook', '(+) hook konten')}</th></tr></thead><tbody>${ulasan}</tbody></table>${tambah(c, 'l3.ulasan')}</div></div>`;
}

// ---- L4 · Channel deep-dive ---------------------------------------------------

export function slideL4(c: Ctx): string {
  const kanal = larik(c, 'l4.kanal');
  const bagian = (i: number) => {
    const p = `l4.kanal.${i}`;
    const metrik = `<div class="l4-m">${larik(c, `${p}.m`).map((_, j) => `<div class="l4-mk brs"><div class="abu">${tx(c, `${p}.m.${j}.label`)}</div><div class="kpi-v">${tx(c, `${p}.m.${j}.nilai`)}</div>${hapus(c, `${p}.m`, j)}</div>`).join('')}${tambah(c, `${p}.m`, '+')}</div>`;
    const catatan = larik(c, `${p}.c`).map((_, j) => `<div class="brs"><b>${tx(c, `${p}.c.${j}.label`)}</b> ${tx(c, `${p}.c.${j}.t`)}${hapus(c, `${p}.c`, j)}</div>`).join('') + tambah(c, `${p}.c`, '+');
    return { judul: `<div class="jk">${tx(c, `${p}.nama`)}</div>`, metrik, catatan, aksi: `<div class="b o l4-aksi">${tx(c, `${p}.aksi`)}</div>`, hapus: hapus(c, 'l4.kanal', i) };
  };
  const atas = kanal
    .slice(0, 3)
    .map((_, i) => {
      const b = bagian(i);
      return `<div class="k l4-a brs">${b.judul}${b.metrik}<div class="l4-garis"></div>${b.catatan}${b.aksi}${b.hapus}</div>`;
    })
    .join('');
  const bawah = kanal
    .slice(3)
    .map((_, k) => {
      const b = bagian(k + 3);
      return `<div class="k l4-b brs"><div class="l4-bk">${b.judul}${b.catatan}${b.aksi}</div>${b.metrik}${b.hapus}</div>`;
    })
    .join('');
  return `<div class="g3 l4-atas">${atas}</div><div class="l4-bawah">${bawah}</div>${tambah(c, 'l4.kanal', '+ kanal')}`;
}

// ---- L5 · Promo, retention & projection ---------------------------------------

export function slideL5(c: Ctx): string {
  const kelasPromo = [' tua', ' aks', ''];
  const promo = larik(c, 'l5.promo')
    .map((_, i) => `<div class="k l5-p${kelasPromo[Math.min(i, 2)]} brs"><div class="b l5-pn">${tx(c, `l5.promo.${i}.nama`)}</div><div>${tx(c, `l5.promo.${i}.t`)}</div>${hapus(c, 'l5.promo', i)}</div>`)
    .join('');
  const retensi = larik(c, 'l5.retensi')
    .map((_, i) => `<div class="k pucat l5-r brs"><div class="b o">${i + 1}</div><div>${tx(c, `l5.retensi.${i}.t`)}</div>${hapus(c, 'l5.retensi', i)}</div>`)
    .join('');
  const proy = larik(c, 'l5.proyeksi');
  const tinggi = tinggiBatang(proy.map((_, i) => angka(c, `l5.proyeksi.${i}.nilai`)), 120);
  const batang = proy
    .map((_, i) => `<div class="bt brs" style="width:124px"><div class="bt-v">${tx(c, `l5.proyeksi.${i}.nilai`)}</div><div class="bt-b" style="height:${tinggi[i]}px;background:${i === proy.length - 1 ? '#EA580C' : '#FDBA8C'}"></div><div class="bt-l">${tx(c, `l5.proyeksi.${i}.label`)}</div>${hapus(c, 'l5.proyeksi', i)}</div>`)
    .join('');
  const skenario = larik(c, 'l5.skenario')
    .map((_, i) => {
      const p = `l5.skenario.${i}`;
      return `<tr class="brs"><td>${tx(c, `${p}.nama`)}</td><td>${tx(c, `${p}.iklan`)}</td><td>${tx(c, `${p}.gmv`)}</td><td>${tx(c, `${p}.profit`)}${hapus(c, 'l5.skenario', i)}</td></tr>`;
    })
    .join('');
  return `<div class="l5"><div><div class="jk">${lb(c, 'l5.hPromo', 'Tangga promo')}</div><div class="l5-promo">${promo}</div>${tambah(c, 'l5.promo', '+ promo')}
<div class="cat">${lb(c, 'l5.catatanPromo', 'Diskon dikunci setelah margin & stok dicek bersama klien (H−7).')}</div>
<div class="jk l5-h2">${lb(c, 'l5.hRetensi', 'Alur retensi: dari pembeli jadi pelanggan setia')}</div><div class="l5-retensi" style="--n:${Math.max(1, larik(c, 'l5.retensi').length)}">${retensi}</div>${tambah(c, 'l5.retensi', '+ langkah')}
<div class="cat">${lb(c, 'l5.kpiRetensi', 'KPI: repeat order rate · rating ≥4,5 · jumlah ulasan baru')}</div></div>
<div class="k l5-kanan"><div class="jk">${lb(c, 'l5.hProyeksi', 'Proyeksi GMV toko · skenario realistis')}</div><div class="bt-baris l5-bt">${batang}</div>${tambah(c, 'l5.proyeksi', '+ bulan')}
<table class="tb l5-tb"><thead><tr><th style="width:26%">${lb(c, 'l5.thSkenario', '3 bulan')}</th><th style="width:19%">${lb(c, 'l5.thIklan', 'Iklan')}</th><th style="width:21%">${lb(c, 'l5.thGmv', 'GMV')}</th><th>${lb(c, 'l5.thProfit', 'Profit kontribusi')}</th></tr></thead><tbody>${skenario}</tbody></table>${tambah(c, 'l5.skenario')}</div></div>`;
}
