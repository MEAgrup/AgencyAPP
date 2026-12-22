/**
 * M23 Master Deck AM — stylesheet deck. Kanvas 1280 × 720 px (16:9, sama dengan
 * deck acuan 13,33 × 7,5 inci @96dpi), huruf Arial 11 pt (14,67 px) dan 14 pt
 * (18,67 px), palet oranye MEA dari deck acuan: #C2410C (utama), #EA580C,
 * #FB923C, #FDBA8C, krem #FFF4EC / #FFE3D0 / #FFEEE2, garis #F2DFD2, teks #333
 * dan #6B5E57.
 */
import { LOGO_MEA_DATA_URI } from './logo';

const DASAR = `
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:#E9E2DC;font-family:Arial,'Liberation Sans',Helvetica,sans-serif;color:#333;-webkit-font-smoothing:antialiased;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.alat{position:sticky;top:0;z-index:20;display:flex;gap:12px;justify-content:space-between;align-items:center;padding:8px 14px;background:#fff;border-bottom:1px solid #F2DFD2;font-size:13px;color:#6B5E57}
.alat button{font:700 13px Arial,sans-serif;padding:7px 16px;border-radius:999px;border:0;background:#C2410C;color:#fff;cursor:pointer}
.deck{padding:14px 0 40px}
.blok{width:min(calc(100% - 24px),1280px);margin:0 auto 18px}
.bingkai{width:100%;aspect-ratio:16/9;overflow:hidden;position:relative;box-shadow:0 1px 5px rgba(67,20,7,.18);background:#fff}
.slide{position:absolute;left:0;top:0;width:1280px;height:720px;transform-origin:0 0;transform:scale(var(--skala,1));background:#fff;overflow:hidden;font-size:14.67px;line-height:1.3}
.slide.krem{background:#FFF8F3}
.slide.sampul{background:#C2410C;color:#fff}
.logo{position:absolute;left:1011px;top:27px;width:184px;height:47px}
.logo,.sp-logo i{background:url(${LOGO_MEA_DATA_URI}) center/contain no-repeat}
.kep{position:absolute;left:85px;top:88px;font-weight:700;color:#C2410C;letter-spacing:.115em;white-space:nowrap}
.mode{position:absolute;right:86px;top:86px;display:flex;gap:8px}
.mode span{height:22px;line-height:19px;padding:0 11px;border:1.5px solid #C2410C;border-radius:11px;font-weight:700;color:#C2410C;white-space:nowrap}
.jud{position:absolute;left:85px;top:114px;font-size:18.67px;font-weight:700;color:#C2410C;white-space:nowrap}
.isi{position:absolute;left:85px;top:156px;width:1109px;height:496px}
.sampul .isi{left:0;top:0;width:1280px;height:720px}
.kaki{position:absolute;left:85px;right:86px;top:660px;display:flex;justify-content:space-between;color:#6B5E57}
.pita{position:absolute;left:50%;top:8px;transform:translateX(-50%);padding:2px 14px;border-radius:999px;background:#431407;color:#FFE3D0;font-size:12px;font-weight:700;letter-spacing:.06em;white-space:nowrap;z-index:5}
.b{font-weight:700}.o{color:#C2410C}.abu{color:#6B5E57}
.k{background:#FFF4EC;border-radius:12px;padding:14px 15px;position:relative}
.k.tua{background:#C2410C;color:#FFF1E8}.k.aks{background:#FFE3D0}.k.pucat{background:#FFEEE2}
.jk{font-size:18.67px;font-weight:700;color:#C2410C;line-height:25px}
.tua .jk{color:#fff}.tua .o{color:#FFE2CC}
.btr{margin-top:5px}
.brs{position:relative}
.g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.cat{color:#6B5E57;margin-top:11px}
.ins{margin-top:14px;padding:11px 19px}
.pil{display:inline-block;padding:0 10px;height:20px;line-height:20px;border-radius:10px;font-weight:700;white-space:nowrap}
.tanda{font-weight:700;padding:0 1px}
.n-baik{background:#D5E8DA;color:#1F5C3E}.n-awas{background:#F6E3B8;color:#6E4F0C}.n-buruk{background:#F3D0C6;color:#8A2E1A}.n-netral{background:#F1ECE8;color:#4A4440}
table.tb{width:100%;border-collapse:collapse;table-layout:fixed}
.tb th{background:#C2410C;color:#fff;font-weight:700;text-align:left;padding:6px 10px;line-height:19px}
.tb td{padding:6px 10px;border-bottom:1px solid #F2DFD2;vertical-align:middle;line-height:19px;position:relative}
.tb td:first-child{font-weight:700;color:#C2410C}
.tb.rapat td{padding:3px 10px;font-size:13px;line-height:16px}
.tb.rapat2 td{padding:2px 10px;font-size:11.5px;line-height:13px}
.tb td.polos{font-weight:400;color:#333}
.donut{position:relative;flex:none}
.donut-tengah{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 38px}
.leg-daftar{display:flex;flex-direction:column;gap:6px}
.leg{display:flex;gap:8px;align-items:flex-start}
.leg i{flex:none;width:15px;height:15px;border-radius:50%;margin-top:2px}
.bt-baris{display:flex;align-items:flex-end;margin-top:auto}
.bt{display:flex;flex-direction:column;align-items:center;text-align:center}
.bt-d,.bt-v{font-weight:700;color:#C2410C;line-height:19px;white-space:nowrap}
.bt-b{width:100%;border-radius:6px 6px 0 0;margin-top:2px}
.bt-l{color:#6B5E57;line-height:20px;margin-top:5px;white-space:nowrap}
`;

const SLIDE = `
/* 01 sampul */
.sp-logo{position:absolute;left:987px;top:24px;width:208px;height:60px;background:#fff;border-radius:10px;padding:6.5px 12px}
.sp-logo i{display:block;width:184px;height:47px}
.sp-merek{position:absolute;left:85px;top:236px;font-weight:700;color:#FFE2CC;letter-spacing:.115em}
.sp-judul{position:absolute;left:85px;top:259px;font-size:64px;font-weight:700;line-height:76px;color:#fff;white-space:nowrap}
.sp-medan{position:absolute;left:85px;top:392px;width:600px;display:grid;grid-template-columns:307px 293px;row-gap:13px}
.sp-l{color:#FFE0CC;line-height:20px}.sp-v{font-weight:700;color:#fff;line-height:21px}
.sp-kartu{position:absolute;left:725px;top:167px;width:469px;min-height:386px;background:#fff;border-radius:14px;padding:26px 27px;color:#333}
.sp-tiga{font-size:18.67px;font-weight:700;color:#C2410C;padding-bottom:12px}
.sp-mode{border-top:1px solid #F2DFD2;padding:13px 0 10px}
.sp-mode-kep{display:flex;align-items:center;gap:9px;margin-bottom:6px}
.sp-chip{height:22px;line-height:22px;padding:0 12px;border-radius:11px;background:#C2410C;color:#fff;font-weight:700}
.sp-sub{font-weight:700;color:#C2410C}
/* 02 */
.g-kpi{display:grid;grid-template-columns:repeat(var(--n,6),minmax(0,1fr));gap:11px}
.kpi{height:124px;padding:14px 15px}
.kpi-l{font-weight:700;color:#6B5E57;line-height:22px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kpi-v{font-size:18.67px;font-weight:700;color:#C2410C;line-height:24px}
.kpi-k{line-height:23px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kpi-s{margin-top:5px}
.s02-bawah{margin-top:18px}
.s02-bawah .k{min-height:315px;padding:15px 19px}
.s02-bawah .btr{margin-top:8px}
.s02-bawah .butir .btr:first-child{margin-top:6px}
/* 03 */
.s03-kurva{position:absolute;left:-85px;top:-6px}
.s03-tahap{position:absolute;left:0;top:77px;width:1109px;display:grid;grid-template-columns:repeat(var(--n,5),minmax(0,1fr));gap:13.5px}
.thp{height:131px;padding:32px 11px 0 14px;border-top:4px solid #F2DFD2;line-height:19px}
.thp.aktif{background:#FFE3D0;border-top-color:#EA580C}
.thp-pos{position:absolute;left:14px;top:11px;font-weight:700;color:#C2410C}
.s03-bawah{position:absolute;left:0;top:224px;width:1109px;display:grid;grid-template-columns:694px 400px;gap:15px}
.s03-profil{display:grid;grid-template-columns:repeat(3,225px);gap:8px 9.5px;align-content:start}
.prf{min-height:79px;padding:10px 14px;line-height:19px}
.s03-gc{display:flex;gap:15px;align-items:center;min-height:166px;padding:16px}
.gc-b{margin-top:5px}
/* 04 */
.g-ang{display:grid;grid-template-columns:repeat(var(--n,5),minmax(0,1fr));gap:11px}
.ang{height:65px;padding:10px 15px;line-height:21px}
.s04-bawah{display:grid;grid-template-columns:673px 414px;gap:22px;margin-top:17px}
.siap-daftar{margin-top:6px}
.siap{display:flex;justify-content:space-between;align-items:center;height:29.7px;border-bottom:1px solid #F2DFD2}
/* 05 */
.s05{display:grid;grid-template-columns:654px 429px;gap:26px}
.s05-kanan{min-height:310px;padding:16px 19px}
.s05-donut{display:flex;gap:16px;align-items:center;margin:5px 0 0 -9px}
/* 06 */
.s06{display:grid;grid-template-columns:547px 541px;gap:21px}
.s06-kiri{height:378px;padding:16px 19px 43px;display:flex;flex-direction:column}
.s06-kiri .bt-baris{gap:14.7px}
.s06-kanan{display:grid;gap:13px}
.s06-kecil{height:182px;padding:16px 19px 14px;display:flex;flex-direction:column}
.s06-kecil .bt-baris{gap:14.6px}
/* 07 */
.s07{display:grid;grid-template-columns:667px 416px;gap:27px}
.fn-kol{display:flex;flex-direction:column;align-items:center}
.fn{height:35px;border-radius:8px;padding:0 14px;display:flex;justify-content:space-between;align-items:center;font-weight:700;max-width:100%}
.fn-l{height:27px;line-height:27px;color:#6B5E57}
.fn-l.gap{font-weight:700;color:#C2410C}
.s07-kanan{min-height:345px;padding:16px 18px 10px}
.s07-kanan .jk{margin-bottom:11px}
.aida{display:grid;grid-template-columns:129px 1fr;gap:11px;padding:0 0 7px;margin-bottom:8px;border-bottom:1px solid #F2DFD2;line-height:19px}
.aida-t{background:#FFEEE2;border-radius:6px;font-weight:700;color:#C2410C;display:flex;align-items:center;justify-content:center;text-align:center;padding:3px}
/* 08 */
.s08{display:grid;grid-template-columns:507px 581px;gap:21px}
.s08-kiri{display:flex;flex-direction:column;gap:11px}
.prs{min-height:141px;padding:13px 16px;line-height:23px}
.prs-kep{display:flex;gap:9px;align-items:center;margin-bottom:6px;line-height:19px}
.prs-kode{flex:none;width:35px;height:35px;border-radius:50%;background:#C2410C;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center}
.peta{height:280px;padding:0}
.peta-v{position:absolute;left:291px;top:13px;width:2px;height:253px;background:#EBCDB8}
.peta-h{position:absolute;left:14px;top:140px;width:555px;height:2px;background:#EBCDB8}
.peta-gap{position:absolute;left:315px;top:19px;width:245px;height:105px;border:2px dashed #EA580C;border-radius:10px;padding:8px 11px;font-weight:700;color:#C2410C}
.peta-y{position:absolute;left:16px;top:14px}
.peta-x{position:absolute;right:16px;bottom:6px}
.peta-panah{position:absolute;left:0;top:0;pointer-events:none}
.peta-titik{position:absolute;width:0;height:0}
.peta-titik i{position:absolute;left:-8.5px;top:-8.5px;width:17px;height:17px;border-radius:50%;background:#9A8F88}
.peta-titik.j-target i{background:#EA580C}
.peta-titik.j-klien i{left:-8px;top:-8px;width:16px;height:16px;background:#FFF4EC;border:3px solid #C2410C}
.peta-nama{position:absolute;left:15px;top:-10px;white-space:nowrap;font-weight:700;color:#C2410C}
.peta-titik.kiri .peta-nama{left:auto;right:15px}
/* 09 */
.s09{display:grid;grid-template-columns:494px 589px;gap:26px}
.s09-y{line-height:22px;margin-bottom:2px}
.s09-kdr{display:grid;grid-template-columns:repeat(2,243px);gap:8px}
.kdr{height:175px;padding:12px 15px;line-height:22px}
.kdr-sku{margin-top:4px}
.s09-x{text-align:right;margin-top:5px}
.s09-usul{margin-top:12px}
/* 10 */
.s10{display:grid;grid-template-columns:507px 578px;gap:24px}
.s10-swot{display:grid;grid-template-columns:repeat(2,249px);gap:9px;align-content:start}
.swot{min-height:145px;padding:12px 16px;line-height:19px}
/* 11 */
.s11{display:grid;grid-template-columns:573px 506px;gap:30px}
.s11-kiri{min-height:411px;padding:16px 22px}
.gp{margin-top:9px}
.gp-kep{display:flex;justify-content:space-between;gap:8px;line-height:22px}
.gp-rel{position:relative;height:13px;border-radius:7px;background:#F4E8E0;margin:2px 0 14px}
.gp-isi{height:13px;border-radius:7px}
.gp-target{position:absolute;right:0;top:-5px;width:3px;height:24px;background:#EA580C}
.s11-kanan{position:relative}
.s11-y{position:absolute;right:0;top:-3px;font-size:12.5px;z-index:1;padding-right:5px}
.s11-mx{display:grid;grid-template-columns:repeat(2,249px);gap:8px}
.mx{min-height:189px;padding:12px 15px;line-height:19px}
.mx-ket{font-style:italic;line-height:23px;margin-bottom:2px}
.mx .btr{margin-top:3px}
.s11-x{text-align:right;margin-top:6px}
/* 12 */
.s12-pos{display:flex;height:70px}
.pos-kini{flex:1;background:#FFF4EC;border-radius:12px 0 0 12px;padding:15px 19px;line-height:19px}
.pos-panah{width:60px;background:#EA580C;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center}
.pos-target{flex:1;background:#C2410C;color:#fff;border-radius:0 12px 12px 0;padding:15px 19px;line-height:19px}
.pos-lt{color:#FFE2CC}
.s12{display:grid;grid-template-columns:547px 541px;gap:21px;margin-top:16px}
.s12-kiri{min-height:272px;padding:16px 19px}
.s12-donut{display:flex;gap:19px;align-items:flex-start;margin-top:5px}
.s12-donut .leg-daftar{padding-top:6px;gap:2.5px}
.s12-kanan{display:grid;gap:11px;align-content:start}
.s12-kanan .k{padding:11px 16px 12px;line-height:21px}
/* 13 */
.s13{display:grid;grid-template-columns:654px 435px;gap:21px}
.s13-kanan{min-height:332px;padding:13px 15px}
.jd{margin-top:5px}
.jd-b{display:grid;grid-template-columns:60px repeat(7,47px);gap:2.4px;margin-bottom:3px;align-items:center}
.jd-h{font-weight:700;color:#C2410C;text-align:center}
.jd-j{font-weight:700;color:#C2410C}
.jd-s{height:27px;line-height:27px;border-radius:6px;text-align:center;white-space:nowrap;overflow:hidden}
.jd-s.kosong{background:#F4E8E0;color:#6B5E57}.jd-s.host{background:#C2410C;color:#fff}.jd-s.lain{background:#EA580C;color:#fff;font-weight:700}
.jd-cat{margin-top:9px}
/* 14 */
.s14-pita{display:flex;height:109px;border-radius:12px;overflow:hidden}
.pt{padding:11px 16px;line-height:19px}
.pt:nth-child(1){flex:336}.pt:nth-child(2){flex:377}.pt:nth-child(3){flex:397}
.pt.merah{background:#F3D0C6}.pt.merah .pt-s{color:#8A2E1A}
.pt.kuning{background:#F6E3B8}.pt.kuning .pt-s{color:#6E4F0C}
.pt.tua{background:#C2410C;color:#FFF1E8}.pt.tua .pt-s{color:#FFE2CC}.pt.tua .jk{color:#fff}
.s14{display:grid;grid-template-columns:480px 608px;gap:22px;margin-top:17px}
.s14-kiri{min-height:289px;padding:16px 19px}
.s14-kiri .jk{margin-bottom:5px}
.ip{display:flex;align-items:center;gap:10px;height:26.6px}
.ip-m{width:46px}
.ip-b{height:20px;border-radius:5px}
.ip-cat{margin-top:6px}
.s14-kanan{min-height:289px;padding:16px 18px 13px;display:flex;flex-direction:column}
.sk-baris{display:flex;justify-content:space-around;align-items:flex-end;margin-top:auto}
.sk{width:167px;text-align:center;line-height:19px}
.sk-b{border-radius:6px 6px 0 0;margin:3px 0 5px}
/* 15 */
.rm{position:relative}
.rm-kepala{position:relative;height:46px;border-bottom:1px solid #F2DFD2}
.rm-bulan{position:absolute;top:0;width:277px;height:22px;line-height:22px;border-radius:6px;color:#fff;font-weight:700;text-align:center;white-space:nowrap}
.rm-pic-l{position:absolute;left:134px;top:26px}
.rm-mg{position:absolute;top:26px;width:70px;text-align:center;color:#6B5E57}
.rm-baris{height:44px;border-bottom:1px solid #F2DFD2;display:flex;align-items:center}
.rm-nama{width:134px;flex:none}
.rm-pics{width:133px;flex:none;display:flex;gap:3px}
.rm-pic{height:22px;line-height:22px;padding:0 8px;border-radius:6px;font-weight:700;background:#FFE3D0;color:#C2410C}
.rm-pic.mea{background:#C2410C;color:#fff}
.rm-jalur{position:relative;flex:1;height:33px}
.rm-palang{position:absolute;top:0;height:33px;line-height:33px;border-radius:7px;padding:0 10px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rm-palang.tua{background:#C2410C;color:#fff}.rm-palang.oranye{background:#EA580C;color:#fff}.rm-palang.muda{background:#FDBA8C;color:#431407}.rm-palang.pucat{background:#FFEEE2;color:#C2410C}
.rm-chipwrap{position:absolute;top:5px;text-align:center;white-space:nowrap}
.rm-chip{display:inline-block;height:22px;line-height:22px;padding:0 9px;border-radius:6px;font-weight:700;background:#FFE3D0;color:#C2410C}
.rm-chip.chiptua{background:#C2410C;color:#fff}
/* 16 */
.s16{display:grid;grid-template-columns:741px 348px;gap:20px}
.s16-kanan{min-height:370px;padding:14px 17px}
.s16-kanan .jk{margin-bottom:9px}
.mn{padding:6px 0 7px;border-bottom:1px solid #D9541A;line-height:19px}
.mn-l{color:#FFE0CC}
.mn-tutup{color:#FFE2CC;margin-top:9px}
.s16-kaki{position:absolute;left:0;top:443px;width:560px}
/* 17 */
.s17{display:grid;grid-template-columns:318px 412px 359px;gap:10px}
.rs{position:relative;height:300px}
.rs-kisi{position:absolute;left:40px;top:0;width:260px;height:260px}
.rs-sel{position:absolute;width:84px;height:84px;border-radius:8px}
.rs-titik{position:absolute;width:29px;height:29px;margin:-14.5px 0 0 -14.5px;border-radius:50%;background:#C2410C;color:#fff;font-weight:700;text-align:center;line-height:29px}
.rs-x{position:absolute;left:40px;top:269px}
.rs-y{position:absolute;left:-45px;top:123px;width:80px;text-align:center;transform:rotate(-90deg);white-space:nowrap}
.rs-item{margin-bottom:6px;line-height:19px}
/* L1 */
.l1{display:grid;grid-template-columns:467px 619px;gap:24px}
.l1-kartu{display:grid;grid-template-columns:repeat(2,229px);gap:9px}
.l1-k{min-height:89px;padding:12px 16px;line-height:21px}
.l1-tren{margin-top:10px;padding:12px 16px;min-height:89px}
.l1-y{line-height:22px;margin-bottom:2px}
.l1-kw{display:grid;grid-template-columns:repeat(2,305px);gap:8px}
.kw{height:131px;padding:12px 15px;line-height:22px}
.kk-daftar{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px}
.kk{padding:0 8px;height:22px;line-height:22px;border-radius:6px;background:#FFF4EC;color:#C2410C;font-weight:700;white-space:nowrap}
.kk.gelap{background:#D9541A;color:#fff}
.l1-x{text-align:right;margin:4px 0 2px}
.l1-pakai{padding:9px 15px}
/* L2 */
.l2-tb th.klien{background:#EA580C}.l2-tb td.klien{background:#FFE3D0}
.l2-kartu{margin-top:14px}
.l2-kartu .k{min-height:89px;padding:11px 16px;line-height:19px}
/* L3 */
.l3{display:grid;grid-template-columns:373px 714px;gap:22px}
.l3-kiri{display:grid;gap:8px;align-content:start}
.l3-k{min-height:91px;padding:9px 15px;line-height:19px}
.l3-k .btr{margin-top:3px}
.l3-ulasan{margin-top:13px}
/* L4 */
.l4-atas .k{min-height:265px;padding:11px 16px;line-height:21px}
.l4-m{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:6px 0 7px}
.l4-mk{background:#fff;border-radius:8px;padding:5px 10px;min-height:48px;line-height:19px}
.l4-garis{border-top:1px solid #F2DFD2;margin-bottom:4px}
.l4-aksi{margin-top:6px}
.l4-bawah{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:10px}
.l4-b{min-height:141px;padding:11px 16px;display:grid;grid-template-columns:1fr 301px;gap:12px;line-height:21px}
.l4-b .l4-m{margin:0}
.l4-b .l4-aksi{margin-top:3px}
/* L5 */
.l5{display:grid;grid-template-columns:600px 488px;gap:22px}
.l5-promo{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:6px}
.l5-p{min-height:79px;padding:10px 13px;line-height:19px}
.l5-pn{color:#C2410C}.l5-p.tua .l5-pn{color:#fff}
.l5-h2{margin-top:13px}
.l5-retensi{display:grid;grid-template-columns:repeat(var(--n,5),minmax(0,1fr));gap:7px;margin-top:7px}
.l5-r{min-height:90px;padding:6px 8px;line-height:19px}
.l5-kanan{min-height:365px;padding:13px 17px}
.l5-bt{justify-content:center;gap:14px;height:177px;margin-top:6px}
.l5-tb{margin-top:10px}
`;

const SUNTING = `
.ed{outline:1px dashed transparent;outline-offset:1px;border-radius:3px;cursor:text;min-width:10px}
.ed:hover{outline-color:#2563EB}
.ed:focus{outline:2px solid #2563EB;background:#fff !important;color:#111 !important;white-space:normal}
.ed:empty::before{content:'ketik…';color:#B8A89C;font-weight:400;font-style:italic}
.ed[data-s="c"]{box-shadow:inset 0 -2px 0 #F59E0B}
.ed[data-s="p"]{box-shadow:inset 0 -2px 0 #DC2626}
.ed[data-s="d"]{box-shadow:inset 0 -2px 0 #16A34A}
.ed[data-s="u"]{box-shadow:inset 0 -2px 0 #7C3AED}
.ed[data-s="a"]{box-shadow:inset 0 -2px 0 #0D9488;background:rgba(153,246,228,.28)}
.atur{display:inline-flex;gap:3px;align-items:center;font:400 11px Arial,sans-serif;color:#475569;background:#E2E8F0;border-radius:4px;padding:1px 5px;margin:2px 0 2px 4px;white-space:nowrap;vertical-align:middle;position:relative;z-index:3}
.atur .ed{box-shadow:none;font-weight:700;color:#0F172A;background:#fff;padding:0 3px;border-radius:2px}
.tb-tambah{font:700 11px Arial,sans-serif;color:#2563EB;background:#EFF6FF;border:1px dashed #93C5FD;border-radius:5px;padding:1px 8px;margin:4px 4px 0 0;cursor:pointer;position:relative;z-index:3}
.tb-hapus{position:absolute;right:-7px;top:-7px;width:17px;height:17px;line-height:15px;padding:0;border-radius:50%;border:1px solid #FCA5A5;background:#FEF2F2;color:#B91C1C;font:700 12px Arial,sans-serif;cursor:pointer;display:none;z-index:4}
.brs:hover>.tb-hapus,td:hover>.tb-hapus,.atur>.tb-hapus{display:block}
.tb .tb-hapus{display:block;right:2px;top:2px;opacity:.6}
.tb .tb-hapus:hover,.tb .tb-hapus:focus{opacity:1}
.atur>.tb-hapus{position:static;display:inline-block;margin-left:3px}
.rm-atur{position:absolute;right:2px;top:-11px;margin:0}
.rm-palang{overflow:visible}
.rm-pic-ed{font-weight:700;color:#C2410C}
.bilah{display:flex;gap:10px;align-items:center;flex-wrap:wrap;font:400 12.5px Arial,sans-serif;color:#475569;padding:6px 2px}
.bilah b{color:#0F172A}
.bilah .tag{padding:1px 8px;border-radius:999px;font-weight:700;font-size:11.5px}
.bilah .t-c{background:#FEF3C7;color:#92400E}.bilah .t-p{background:#FEE2E2;color:#991B1B}.bilah .t-d{background:#DCFCE7;color:#166534}.bilah .t-u{background:#EDE9FE;color:#5B21B6}.bilah .t-a{background:#CCFBF1;color:#115E59}.bilah .t-x{background:#E2E8F0;color:#334155}
.bilah button{font:700 11.5px Arial,sans-serif;padding:3px 10px;border-radius:999px;border:1px solid #CBD5E1;background:#fff;color:#0F172A;cursor:pointer}
.bilah details{flex-basis:100%;font-size:12px;color:#475569}
.bilah summary{cursor:pointer;color:#2563EB}
.blok.luar .bingkai{opacity:.55}
`;

const CETAK = `
@media print{
 @page{size:1280px 720px;margin:0}
 body{background:none}
 .alat,.bilah{display:none !important}
 .deck{padding:0}
 .blok{width:1280px;margin:0;break-after:page;page-break-after:always}
 .blok:last-child{break-after:auto;page-break-after:auto}
 .bingkai{width:1280px;height:720px !important;aspect-ratio:auto !important;box-shadow:none;overflow:hidden}
 .slide{transform:none}
}`;

/** Dasar bersama (kanvas, bingkai, logo) + cetak, dipakai juga deck Lite. */
export const CSS_DASAR_DECK = DASAR;
export const CSS_CETAK_DECK = CETAK;
export const MASTER_DECK_CSS = DASAR + SLIDE + CETAK;
export const MASTER_DECK_CSS_SUNTING = SUNTING;
