<!-- Open — M21 Tugas Grok Bot: mitigasi isolasi akses dokumen (K-11, B5) -->

| # | Item | Needed from | Blocking? |
|---|---|---|---|
| K-11 | Mitigasi B5 di sisi akun Grok Bot | Yohan (pemilik akun Bot) | **Ya untuk menyalakan flag di production** |

## Pertanyaan

Akun Google connector Bot bisa membaca file yang pembuat tugas tidak berhak; CDPS
tidak memverifikasi hak baca (K-2). Mitigasi mana yang dipakai?

- (a) Batasi akun/folder yang connector Bot pegang (akun Google khusus dengan
  folder kerja terbatas).
- (b) Cursor user tersendiri untuk beban kerja CDPS (fakta vendor F10: "give it its
  own Cursor user").
- (c) Keduanya.

## Default yang dipakai sementara

Kode dibangun di balik flag mati. Instruksi routine (lihat
`docs/integrations/GROK_BOT_SETUP.md`) mewajibkan Bot mengirim `kendala`, bukan
ringkasan, bila bahan tampak bukan untuk pemohon. Hasil di CDPS dibatasi RLS 4-arm
(divisi beku + kolaborator eksplisit). **Flag production tidak dinyalakan** sebelum
PoC langkah 5 lulus (0 kebocoran dari ≥5 percobaan).

## Siapa yang memutuskan

Yohan Agustian.
