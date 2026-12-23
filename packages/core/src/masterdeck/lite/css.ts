/**
 * M23 §2A Master Deck Lite — gaya. Kanvas 1280×720 (sama dengan deck lengkap);
 * posisi, ukuran huruf, dan warna mengikuti berkas contoh tim: oranye #E9712B,
 * kartu #F5F3F0, aksen #FDEEE3, garis #E4E0DB, teks #2B2B2B.
 */
export const LITE_CSS = `
.lt{color:#2B2B2B;font-size:14.67px;line-height:1.22}
.lt .logo{left:1124px;top:673px;width:108px;height:28px}
.lt-kep{position:absolute;left:79px;top:43px;height:29px;line-height:29px;font-size:12px;font-weight:700;color:#E9712B;letter-spacing:.16em;white-space:nowrap}
.lt-jud{position:absolute;left:48px;top:75px;width:1184px;height:58px;display:flex;align-items:center;font-size:16px;font-weight:700;line-height:1.2}
.lt-sbr{position:absolute;left:48px;top:668px;width:998px;height:40px;display:flex;align-items:center;font-size:12px;line-height:1.2;color:#6B6B6B}
.lt-no{position:absolute;left:1066px;top:675px;width:48px;height:29px;line-height:29px;text-align:center;font-size:12px;color:#6B6B6B}
.lt-a{position:absolute}
.lt-k{background:#F5F3F0;border-radius:6px;position:absolute;padding:14px 17px}
.lt-k.aks{background:#FDEEE3}
.lt-h{font-weight:700;margin-bottom:6px}
.lt-o{color:#E9712B}.lt-b{font-weight:700}.lt-s{color:#6B6B6B}
.lt-bl{position:relative;padding-left:21px;margin-top:4px}
.lt-bl::before{content:'•';position:absolute;left:5px}
.lt-dti{position:absolute;left:869px;top:154px;width:363px;height:499px;border:1px solid #E4E0DB;border-radius:6px;padding:23px;background:#fff}
.lt-dti h4{margin:0 0 4px;font-size:12px;letter-spacing:.12em;color:#E9712B}
.lt-dti h4:not(:first-child){margin-top:17px}
.lt-dti .lt-bt+.lt-bt{margin-top:6px}
.lt-bt{position:relative}
table.lt-t{position:absolute;border-collapse:collapse;table-layout:fixed;font-size:13.33px;line-height:1.2}
.lt-t th,.lt-t td{border:1px solid #E4E0DB;padding:3px 7px;text-align:left;vertical-align:middle;position:relative;font-weight:400;overflow-wrap:break-word}
.lt-t th{background:#F5F3F0;font-weight:700}
.lt-t td.lt-b{font-weight:700}
.lt-t.kecil{font-size:12.67px}.lt-t.kecil th,.lt-t.kecil td{padding:3px 5px}.lt-t.mini{font-size:11.5px;line-height:1.12}.lt-t.mini th,.lt-t.mini td{padding:1px 6px}
.lt-t tr.acu td{background:#F5F3F0}
.lt-no1{position:absolute;border-radius:50%;background:#E9712B;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center}
/* sampul */
.lt.lt-sampul{background:#E9712B;color:#fff}
/* SVG, bukan border-radius: kotak yang melewati tepi bawah halaman dipotong saat cetak PDF dan lingkarannya penyok. */
.lt-bulat{position:absolute;left:0;top:0;width:1280px;height:720px;fill:none;stroke:#fff}
.lt .lt-lg{position:absolute;left:58px;top:50px;width:211px;height:54px;filter:brightness(0) invert(1)}
.lt-lg,.lt .logo{background-repeat:no-repeat;background-position:left center;background-size:contain}
.lt-tb{position:absolute;left:58px;top:413px;width:845px;font-size:17.33px;line-height:27px;border-collapse:collapse}
.lt-tb td{padding:0;border:0;vertical-align:top;color:#fff}.lt-tb td:first-child{width:192px;font-weight:700}
/* daftar isi */
.lt-hr{position:absolute;left:58px;width:72px;height:72px;border-radius:50%;background:#F5F3F0;color:#E9712B;font-size:29px;font-weight:700;display:flex;align-items:center;justify-content:center}
.lt-hr.aks{background:#FDEEE3}
/* grafik */
.lt-g{position:absolute;display:flex;flex-direction:column;font-size:12px}
.lt-gj{text-align:center;font-size:14.67px;height:30px;line-height:30px;flex:none}
.lt-gp{position:relative;flex:1;margin:0 0 0 34px;min-height:0}
.lt-gr{position:absolute;left:0;right:0;height:1px;background:#E6E6E6}
.lt-gr.nol{background:#888}
.lt-gt{position:absolute;left:-36px;width:30px;text-align:right;font-size:11px;color:#7A7A7A;transform:translateY(-50%);white-space:nowrap}
.lt-gk{position:absolute;inset:0;display:flex}
.lt-gg{flex:1 1 0;min-width:0;display:flex;align-items:flex-end;justify-content:center;gap:2px;padding:0 6px}
.lt-gb{flex:1 1 0;max-width:42%;min-width:0;display:flex;flex-direction:column;justify-content:flex-end;height:100%;align-items:center;position:relative}
.lt-gb>i{display:block;width:100%}
.lt-gv{font-size:12px;line-height:15px;text-align:center;white-space:nowrap;padding-bottom:2px}
.lt-gv.pd{font-size:9px;white-space:normal;line-height:10px;color:#B45309}
.lt-gx{display:flex;margin-left:34px;flex:none;min-height:34px}
.lt-gx>div{flex:1 1 0;min-width:0;text-align:center;padding:6px 2px 0;line-height:1.15}
.lt-gl{display:flex;justify-content:center;gap:16px;height:22px;flex:none;font-size:12px;align-items:center}
.lt-gl i{display:inline-block;width:9px;height:9px;margin-right:5px}
.lt-gh{position:relative;flex:1;display:flex;flex-direction:column;min-height:0}
.lt-ghb{flex:1 1 0;min-height:0;display:flex;align-items:center;position:relative}
.lt-ghn{flex:none;text-align:right;padding-right:8px;line-height:1.12;overflow-wrap:break-word}
.lt-ghs{flex:1;height:86%;display:flex;flex-direction:column;justify-content:center;border-left:1px solid #888}
.lt-ghr{display:flex;align-items:center;flex:1 1 0;min-height:0;max-height:22px}
.lt-ghr>i{display:block;height:92%;min-height:4px}
.lt-ghr>span{padding-left:4px;white-space:nowrap;font-size:11.5px}
/* gambar */
.lt-gm{position:absolute;border:1px solid #E4E0DB;background:#fff;overflow:hidden}
.lt-gm img{width:100%;height:100%;object-fit:contain;object-position:center top;display:block}
.lt-ks{position:absolute;inset:0;background:#FAF8F6;color:#8A8178;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font-size:12.5px;line-height:1.25;padding:6px;gap:3px}
.lt-gm.cil .lt-ks{font-size:9px;padding:2px;line-height:1.05}
.lt-td{position:absolute;width:29px;height:29px;margin:-14.5px 0 0 -14.5px;border-radius:50%;background:#E9712B;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;z-index:2}
.lt-mt{position:absolute;background:#F5F3F0;border-radius:6px;padding:0 14px;display:flex;flex-direction:column;justify-content:center;line-height:1.25;font-size:13.33px}
.lt-mt.aks{background:#FDEEE3}.lt-mt b{font-size:21.33px;line-height:1.2}
.lt-kn{position:absolute;width:187px;height:240px;border-radius:6px;background:#F5F3F0;padding:17px 10px;text-align:center;font-size:13.33px}
.lt-kn.aks{background:#FDEEE3}
.lt-kn>i{display:flex;width:62px;height:62px;margin:0 auto 12px;border-radius:50%;background:#fff;align-items:center;justify-content:center;font:700 27px Arial,sans-serif;color:#7A7A7A}
.lt-kn.aks>i{background:#F5F3F0;color:#E9712B}
.lt-kn b{display:block;font-size:16px;line-height:1.25}
`;

export const LITE_CSS_SUNTING = `
.blok.lt-blok{width:min(calc(100% - 24px),1700px);display:grid;grid-template-columns:minmax(0,1fr) 340px;column-gap:12px;align-items:start}
.lt-blok>.bilah{grid-column:1/-1}
.ctt{background:#FFFBEB;border:1px solid #FDE68A;border-radius:8px;padding:10px 12px;font:400 13px/1.4 Arial,sans-serif;color:#1F2937;max-height:min(100%,72vh);overflow:auto}
.ctt h5{margin:10px 0 3px;font-size:11.5px;letter-spacing:.06em;color:#92400E}
.ctt .kunci{font-weight:700;font-size:11.5px;color:#92400E}
.ctt .brs{padding:2px 20px 2px 0}
.ctt .tb-hapus{display:block;right:0;top:2px;opacity:.55}
@media (max-width:1150px){.blok.lt-blok{grid-template-columns:minmax(0,1fr)}.ctt{margin-top:8px;max-height:none}}
@media print{.ctt{display:none !important}.blok.lt-blok{display:block;width:1280px}}
.lt-gm[data-slot]{cursor:pointer}
.lt-gm[data-slot]:hover,.lt-gm[data-slot]:focus,.lt-gm.incar{outline:2px solid #2563EB;outline-offset:-2px}
.lt-gm.muat::after{content:'Mengunggah…';position:absolute;inset:0;background:rgba(255,255,255,.82);display:flex;align-items:center;justify-content:center;font-weight:700;color:#2563EB;z-index:6}
.lt-al{position:absolute;left:4px;bottom:4px;display:flex;gap:4px;z-index:5}
@media(hover:hover){.lt-gm.cil .lt-al{display:none}.lt-gm.cil:hover .lt-al,.lt-gm.cil:focus-within .lt-al{display:flex}}
.lt-al button{font:700 11px Arial,sans-serif;padding:2px 8px;border-radius:999px;border:1px solid #CBD5E1;background:#fff;cursor:pointer}
.lt-gm.cil .lt-al{left:0;bottom:0;flex-direction:column;gap:1px}.lt-gm.cil .lt-al button{font-size:8.5px;padding:0 3px;border-radius:3px}
.lt-td[data-tanda]{cursor:grab;touch-action:none}
.lt-t .tb-hapus{display:none}.lt-t tr:hover .tb-hapus{display:block;right:1px;top:1px}
`;

/** Cetakan catatan internal: A4, satu halaman per slide (slide kecil + catatannya). */
export const LITE_CSS_CATATAN = `
body{background:#E9E2DC}
.cp{width:794px;margin:14px auto;background:#fff;padding:36px 45px;box-shadow:0 1px 5px rgba(67,20,7,.18);font:400 12.5px/1.42 Arial,sans-serif;color:#1F2937}
.cp-kep{display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:#92400E;border-bottom:1px solid #FDE68A;padding-bottom:6px;margin-bottom:10px}
.cp .bingkai{width:704px;height:396px;aspect-ratio:auto;border:1px solid #E4E0DB;box-shadow:none}
.cp .slide{--skala:.55}
.cp h5{margin:12px 0 3px;font-size:11.5px;letter-spacing:.06em;color:#C2410C}
.cp ol,.cp ul{margin:0;padding-left:20px}.cp li{margin:2px 0;overflow-wrap:anywhere}
@media print{@page{size:A4;margin:10mm}body{background:none}.alat{display:none !important}.cp{width:auto;margin:0;padding:0;box-shadow:none;break-after:page}.cp:last-child{break-after:auto}.cp .bingkai{break-inside:avoid}}
`;
