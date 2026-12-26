# 2026-12-16 — Draft Kontrak: Director juga boleh memfinalkan

Keputusan pemilik (Yohan, Direksi), 16 Des 2026: "Direktur JUGA boleh memfinalisasi kontrak (Direview → Final), selain Sales Head (Cena, via tabel setting)."

- `canFinalkan(actor, pihak)` = `actor.role.director || pihak.salesHead` (packages/domain/src/kontrak.ts). Tombol **Finalkan** mengikuti `bolehFinal`/`aksi` dari domain, jadi otomatis muncul untuk Director.
- Gerbang tetap di domain; edge `[Direview]→[Final]` tanpa `require_lead`. RLS tabel kontrak SELECT-only dan Director sudah membaca lewat `jwt_can_read_all()` — tidak ada perubahan RLS.
- Penyimpangan KUNING tetap harus disetujui Director sebelum Final; MERAH tetap ditolak.
- Penerima `m0.kontrak.perlu_review` = Sales Head yang dikonfigurasi + Director aktif (Director saja bila Sales Head belum diatur/nonaktif).
- Pesan: `[hanya Sales Head atau Director yang dapat memfinalkan draft kontrak]`.
- Menggantikan asumsi "Director tidak memfinalkan" di `2026-12-15-draft-kontrak-sales-head-cena.md`.
