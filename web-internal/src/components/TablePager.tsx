'use client';

/**
 * Kotak cari + pager reusable untuk tabel antrean (feedback Yulianti 6 Des 2026:
 * Antrean Intake & Antrean Layanan Klien di `/account`). Logika murninya ada di
 * `@/lib/table-pager`; berkas ini hanya state React + markup.
 */
import { useCallback, useEffect, useReducer, type FormEvent } from 'react';
import {
  INITIAL_TABLE_STATE,
  PAGE_SIZE_OPTIONS,
  pageSummary,
  SEARCH_DEBOUNCE_MS,
  tableReducer,
  toPageSize,
  type PageSize,
  type PageView,
} from '@/lib/table-pager';

export interface TableControls {
  /** Isi kotak cari apa adanya (yang sedang diketik). */
  input: string;
  setInput: (v: string) => void;
  /** Kata kunci yang sudah diterapkan (sesudah debounce / Enter). */
  query: string;
  /** Terapkan isi kotak cari sekarang juga (Enter). */
  applyNow: () => void;
  /** Kosongkan kotak cari dan kata kunci. */
  clear: () => void;
  page: number;
  setPage: (p: number) => void;
  /** Kembali ke halaman 1 tanpa menyentuh kata kunci (filter luar berubah). */
  resetPage: () => void;
  pageSize: PageSize;
  setPageSize: (s: PageSize) => void;
}

/**
 * State satu tabel: kata kunci ber-debounce, halaman, ukuran halaman. Aturan
 * transisinya ada di `tableReducer` (murni, teruji). Ukuran halaman diingat per
 * tabel di localStorage (`storageKey`) — dibaca sesudah mount supaya HTML server
 * dan klien tidak berbeda.
 */
export function useTableControls(storageKey?: string): TableControls {
  const [state, dispatch] = useReducer(tableReducer, INITIAL_TABLE_STATE);

  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved !== null) dispatch({ type: 'size', size: toPageSize(saved) });
    } catch {
      // localStorage tidak tersedia (mode privat dsb.) — pakai default.
    }
  }, [storageKey]);

  useEffect(() => {
    if (state.input === state.query) return;
    const t = window.setTimeout(() => dispatch({ type: 'apply' }), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [state.input, state.query]);

  const setPageSize = useCallback(
    (size: PageSize) => {
      dispatch({ type: 'size', size });
      if (!storageKey) return;
      try {
        window.localStorage.setItem(storageKey, String(size));
      } catch {
        // abaikan
      }
    },
    [storageKey],
  );

  return {
    input: state.input,
    setInput: useCallback((value: string) => dispatch({ type: 'input', value }), []),
    query: state.query,
    applyNow: useCallback(() => dispatch({ type: 'apply' }), []),
    clear: useCallback(() => dispatch({ type: 'clear' }), []),
    page: state.page,
    setPage: useCallback((page: number) => dispatch({ type: 'page', page }), []),
    resetPage: useCallback(() => dispatch({ type: 'resetPage' }), []),
    pageSize: state.pageSize,
    setPageSize,
  };
}

export function TableSearchBox({
  id,
  controls,
  placeholder = 'Cari nama klien / toko / PIC...',
  ariaLabel = 'Cari klien berdasarkan nama klien, toko, atau PIC',
}: {
  id: string;
  controls: TableControls;
  placeholder?: string;
  ariaLabel?: string;
}) {
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    controls.applyNow();
  }
  return (
    <form className="row" role="search" style={{ gap: 6, flexWrap: 'wrap' }} onSubmit={onSubmit}>
      <input
        id={id}
        type="search"
        className="input"
        style={{ maxWidth: 320 }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        value={controls.input}
        onChange={(e) => controls.setInput(e.target.value)}
      />
      {controls.input !== '' && (
        <button
          type="button"
          className="btn btnSecondary btnSm"
          aria-label="Hapus kata kunci pencarian"
          title="Hapus kata kunci"
          onClick={controls.clear}
        >
          &times;
        </button>
      )}
    </form>
  );
}

export function TablePager({
  id,
  view,
  pageSize,
  onPageChange,
  onPageSizeChange,
  unit = 'klien',
}: {
  id: string;
  view: PageView<unknown>;
  pageSize: PageSize;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: PageSize) => void;
  unit?: string;
}) {
  const selectId = `${id}-size`;
  return (
    <div
      className="row"
      style={{ gap: 12, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}
    >
      <span className="muted" style={{ fontSize: 13 }} aria-live="polite">
        {pageSummary(view, unit)}
      </span>
      <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <label htmlFor={selectId} className="muted" style={{ fontSize: 13 }}>
          Tampilkan
        </label>
        <select
          id={selectId}
          className="input"
          style={{ width: 'auto' }}
          aria-label={`Jumlah ${unit} per halaman`}
          value={pageSize}
          onChange={(e) => onPageSizeChange(toPageSize(e.target.value))}
        >
          {PAGE_SIZE_OPTIONS.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <span className="muted" style={{ fontSize: 13 }}>
          per halaman
        </span>
        <button
          type="button"
          className="btn btnSecondary btnSm"
          disabled={view.page <= 1}
          onClick={() => onPageChange(view.page - 1)}
        >
          Sebelumnya
        </button>
        <span style={{ fontSize: 13 }}>
          Hal. {view.page} dari {view.totalPages}
        </span>
        <button
          type="button"
          className="btn btnSecondary btnSm"
          disabled={view.page >= view.totalPages}
          onClick={() => onPageChange(view.page + 1)}
        >
          Berikutnya
        </button>
      </div>
    </div>
  );
}
