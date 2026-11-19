// Badge color mapping for lifecycle-entity statuses (CLAUDE.md / task spec).
// Keys are matched by substring so machine-specific variants (e.g. the M9
// QC labels) still fall into the right bucket without inventing new labels.

export type BadgeTone = 'gray' | 'blue' | 'amber' | 'green' | 'red' | 'purple' | 'darkgray';

const EXACT_MAP: Record<string, BadgeTone> = {
  '[To Do]': 'gray',
  '[In Progress]': 'blue',
  '[Submitted]': 'amber',
  '[In Review]': 'amber',
  '[Approved]': 'green',
  '[Blocked]': 'red',
  '[Revision Requested]': 'purple',
  '[Cancelled — Service Voided]': 'darkgray',
  // Lead yang dihapus lewat ACC Head (M1, keputusan pemilik 2026-07-29).
  // Perlu entri eksplisit: substring 'delete' tidak ada di heuristik bawah,
  // jadi tanpa baris ini `[Deleted]` jatuh ke 'gray' dan terlihat seperti
  // `[To Do]` — state terminal harus terbaca sebagai terminal.
  '[Deleted]': 'darkgray',
  // Penugasan Internal (machine `internal_task`). Explicit for the same reason
  // as `[Deleted]`: the Indonesian labels share no substring with the heuristic
  // below, so without these rows `[Selesai]` and `[Dibatalkan]` would both read
  // gray — indistinguishable from a task nobody has touched yet.
  '[Ditugaskan]': 'gray',
  '[Dikerjakan]': 'blue',
  '[Selesai]': 'green',
  '[Dibatalkan]': 'darkgray',
  // L1 (Revisi Sales/Creative/Performa) — attempt yang menua otomatis (3 hari
  // diam). Substring 'unrespon' tidak cocok heuristik manapun di bawah, jadi
  // tanpa baris ini akan jatuh ke 'gray' — tak terbedakan dari `[To Do]`,
  // padahal ini sinyal butuh-perhatian (belum Not Qualified, tapi mangkrak).
  '[Unrespon]': 'amber',
  // BRIEF-KEMBALI-SIKLUS — status TAMPILAN Brief yang dikembalikan ke AM
  // (`briefDisplayStatus`), bukan state mesin. Merah-ish amber: butuh aksi AM.
  '[Hold]': 'red',
  // M21 Tugas Grok Bot (machine `grok_task`, STATE_MACHINES §26). `[Selesai]`
  // dan `[Dibatalkan]` sudah di atas. Tanpa baris eksplisit ini label BI-nya
  // jatuh ke 'gray' semua: `[Menunggu User]` (butuh aksi pengguna) dan
  // `[Gagal]` (butuh aksi) harus terbaca beda dari `[Antre]`.
  '[Antre]': 'gray',
  '[Diproses]': 'blue',
  '[Menunggu User]': 'amber',
  '[Hasil Siap]': 'green',
  '[Revisi]': 'purple',
  '[Gagal]': 'red',
};

export function badgeTone(status: string): BadgeTone {
  if (EXACT_MAP[status]) return EXACT_MAP[status];
  const lower = status.toLowerCase();
  if (lower.includes('progress')) return 'blue';
  if (lower.includes('review') || lower.includes('submit')) return 'amber';
  if (lower.includes('approve') || lower.includes('pass')) return 'green';
  if (lower.includes('block') || lower.includes('fail') || lower.includes('escalat')) return 'red';
  if (lower.includes('revision')) return 'purple';
  if (lower.includes('cancel') || lower.includes('void') || lower.includes('drop')) return 'darkgray';
  return 'gray';
}
