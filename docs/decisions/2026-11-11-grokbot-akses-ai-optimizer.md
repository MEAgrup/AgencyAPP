# 2026-11-11 — M21 Tugas Grok Bot: akses tim AI Optimizer

**Disetujui:** Yohan Agustian (pemilik), 2026-11-11, lewat Engineer Bot ("Akses
fitur Tugas Grok Bot … jangan hanya untuk Director. Tambahkan juga untuk tim AI
Optimizer").

## Temuan

Gerbang M21 **tidak** pernah khusus Director. Di semua lapisan, syaratnya
"karyawan ber-divisi dengan hak tulis":

| Lapisan | Gerbang |
|---|---|
| Menu FE (`canUseGrokBot`) | Director ∨ OD ∨ ber-divisi (+ flag `NEXT_PUBLIC_GROKBOT_ENABLED`) |
| Form Buat Tugas (`canCreateGrokTask`) | Director ∨ ber-divisi |
| Domain (`canCreate` / `canView` / `canWriteFeedback` / `canAccept`) | hak tulis; baca = pembuat ∨ kolaborator ∨ lead divisi beku ∨ OD/Director |
| RLS `grok_tasks_select` (4 lengan) | sama dengan domain |
| MCP | tanpa gerbang divisi; gerbang = `run_id` hidup |

Tim AI Optimizer sudah ada di CDPS dengan nama persis **`AI Optimizer`**
(`division_registry.code = 'AI_OPT'`, M17). Data production 2026-11-11: 3
karyawan aktif (divisi HRIS `ACCOUNT`, jabatan `AI OPTIMIZER`; 1 lead, 2 staf),
`role_mappings` → `division='AI Optimizer'`, dan klaim login ketiganya sudah
membawa `division: "AI Optimizer"`. Jadi mereka **sudah** punya akses.

## Keputusan

| # | Keputusan |
|---|---|
| 1 | Tidak ada perubahan gerbang, kode, env, atau migrasi. Akses AI Optimizer dikunci dengan tes eksplisit di domain + RLS, route API, dan menu FE, supaya refaktor gerbang berikutnya tidak bisa diam-diam mencabutnya. |
| 2 | Batas baca **tetap**: staf AI Optimizer hanya melihat tugas buatannya atau tugas yang ia ikuti sebagai kolaborator; lead AI Optimizer membaca tugas divisinya, tetapi tidak menulis catatan kecuali sebagai kolaborator (K-3). |
| 3 | Aturan dokumen untuk Bot (`MCP_ATURAN`: bahan yang tidak bisa diakses atau bukan untuk pemohon ⇒ `kendala`, jangan meringkas) berlaku **sama** untuk semua divisi; tidak ada pengecualian untuk AI Optimizer. Tes mengunci bahwa payload webhook tugas AI Optimizer membawa aturan yang sama. |
| 4 | Fitur ini tidak dipersempit menjadi "Director + AI Optimizer saja"; divisi lain tetap boleh memakainya. Bila pemilik ingin mempersempitnya, itu keputusan terpisah dan menyentuh `canUseGrokBot`, `canCreateGrokTask`, dan domain `canCreate`. |
