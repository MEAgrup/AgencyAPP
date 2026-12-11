/**
 * Pencarian + pagination sisi-klien yang dipakai bersama oleh tabel antrean.
 *
 * Lahir dari feedback Yulianti (Head of Account, 6 Des 2026): Antrean Intake
 * (Belum Ditugaskan) dan Antrean Layanan Klien di `/account` tidak punya kotak
 * cari maupun pagination, jadi klien harus ditelusuri dengan scroll manual.
 * Kedua endpoint (`GET /account/intake`, `GET /services`) sudah mengembalikan
 * daftar penuh yang ter-scope per role, dan volumenya masih ratusan — maka
 * filter + potong halaman cukup dilakukan di sini, tanpa mengubah kontrak API.
 *
 * Semua fungsi di berkas ini MURNI (tanpa React, tanpa DOM) supaya perilakunya
 * bisa dikunci dengan unit test dan identik di setiap tabel yang memakainya.
 */

/** Pilihan jumlah baris per halaman (feedback 6 Des 2026: 10 / 50 / 100). */
export const PAGE_SIZE_OPTIONS = [10, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZE_OPTIONS)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 10;

/** Jeda ketik sebelum kata kunci diterapkan (ms). */
export const SEARCH_DEBOUNCE_MS = 250;

/** Kata kunci → bentuk pembanding: trim, rapatkan spasi, huruf kecil. */
export function normalizeSearch(q: string | null | undefined): string {
  return (q ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('id-ID');
}

/**
 * True bila salah satu `fields` memuat kata kunci (substring, tanpa beda huruf
 * besar/kecil). Kata kunci kosong ⇒ selalu cocok. Field null/undefined diabaikan.
 */
export function matchesSearch(
  fields: ReadonlyArray<string | null | undefined>,
  query: string | null | undefined,
): boolean {
  const q = normalizeSearch(query);
  if (q === '') return true;
  return fields.some((f) => f != null && normalizeSearch(f).includes(q));
}

/** Validasi ukuran halaman; nilai asing ⇒ default. */
export function toPageSize(value: unknown): PageSize {
  const n = typeof value === 'string' ? Number(value) : value;
  return (PAGE_SIZE_OPTIONS as readonly unknown[]).includes(n) ? (n as PageSize) : DEFAULT_PAGE_SIZE;
}

export interface PageView<T> {
  /** Isi halaman aktif. */
  items: T[];
  /** Halaman aktif SETELAH di-clamp ke [1, totalPages]. */
  page: number;
  /** Minimal 1 — tabel kosong tetap "Hal. 1 dari 1". */
  totalPages: number;
  /** Jumlah seluruh item (setelah filter). */
  total: number;
  /** Nomor urut item pertama di halaman ini (1-based); 0 bila kosong. */
  start: number;
  /** Nomor urut item terakhir di halaman ini; 0 bila kosong. */
  end: number;
}

/** Jumlah halaman untuk `total` item; minimal 1. */
export function totalPagesFor(total: number, pageSize: number): number {
  if (pageSize <= 0) return 1;
  return Math.max(1, Math.ceil(total / pageSize));
}

/**
 * Memotong `items` ke halaman `page` (1-based). Halaman di luar batas di-clamp —
 * mis. sesudah Assign AM daftar intake mengecil dan halaman 3 tidak ada lagi,
 * tampilan mundur ke halaman terakhir yang valid alih-alih kosong.
 */
export function paginate<T>(items: readonly T[], page: number, pageSize: number): PageView<T> {
  const total = items.length;
  const totalPages = totalPagesFor(total, pageSize);
  const safePage = Number.isFinite(page) ? Math.min(Math.max(1, Math.floor(page)), totalPages) : 1;
  if (total === 0) return { items: [], page: 1, totalPages, total, start: 0, end: 0 };
  const from = (safePage - 1) * pageSize;
  const slice = items.slice(from, from + pageSize);
  return { items: slice, page: safePage, totalPages, total, start: from + 1, end: from + slice.length };
}

/** "Menampilkan 1–10 dari 37 klien" / "Menampilkan 0 dari 0 klien". */
export function pageSummary(view: Pick<PageView<unknown>, 'start' | 'end' | 'total'>, unit = 'klien'): string {
  if (view.total === 0) return `Menampilkan 0 dari 0 ${unit}`;
  return `Menampilkan ${view.start}–${view.end} dari ${view.total} ${unit}`;
}

/** Pesan kosong saat pencarian tidak menemukan apa pun. */
export function noSearchMatchMessage(query: string): string {
  return `Tidak ada klien yang cocok dengan "${query.trim()}".`;
}

// ---------------------------------------------------------------------------
// State satu tabel (dipakai `useTableControls` lewat useReducer)
// ---------------------------------------------------------------------------

export interface TableState {
  /** Isi kotak cari apa adanya. */
  input: string;
  /** Kata kunci yang sudah diterapkan (sesudah debounce / Enter). */
  query: string;
  page: number;
  pageSize: PageSize;
}

export type TableAction =
  | { type: 'input'; value: string }
  | { type: 'apply' }
  | { type: 'clear' }
  | { type: 'page'; page: number }
  | { type: 'size'; size: PageSize }
  /** Filter lain di luar tabel berubah (mis. toggle Perlu Dikelola/Semua). */
  | { type: 'resetPage' };

export const INITIAL_TABLE_STATE: TableState = {
  input: '',
  query: '',
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
};

/**
 * Aturan: kata kunci berubah, ukuran halaman berubah, atau filter luar berubah
 * ⇒ kembali ke halaman 1. Kata kunci TIDAK pernah dihapus oleh ganti toggle /
 * ukuran halaman / reload data — hanya oleh `clear`.
 */
export function tableReducer(state: TableState, action: TableAction): TableState {
  switch (action.type) {
    case 'input':
      return { ...state, input: action.value };
    case 'apply':
      if (state.input === state.query) return state;
      return { ...state, query: state.input, page: 1 };
    case 'clear':
      return { ...state, input: '', query: '', page: 1 };
    case 'page':
      return { ...state, page: Math.max(1, Math.floor(action.page) || 1) };
    case 'size':
      return { ...state, pageSize: toPageSize(action.size), page: 1 };
    case 'resetPage':
      return state.page === 1 ? state : { ...state, page: 1 };
  }
}
